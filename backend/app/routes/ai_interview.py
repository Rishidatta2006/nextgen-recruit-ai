"""
routes/ai_interview.py
-----------------------
AI Interview module REST endpoints — v3.0 (Enterprise).

Applicant Endpoints:
  POST   /ai-interview/start                         — start session, generate question pool
  POST   /ai-interview/{session_id}/submit-answer    — upload audio + all monitoring metrics
  POST   /ai-interview/{session_id}/warning          — record a behavioral warning
  GET    /ai-interview/{session_id}/status           — current session state
  POST   /ai-interview/{session_id}/finish           — force-complete + generate summary
  GET    /ai-interview/{session_id}/summary          — get final summary
  GET    /ai-interview/my-sessions                   — applicant's session list

Recruiter Endpoints:
  GET    /ai-interview/recruiter/sessions            — all completed sessions with trust scores
  POST   /ai-interview/recruiter/session/{session_id}/decision — select or reject a candidate

v3.0 changes:
  - /start: generates full question pool (20-30 Qs) at session start
  - /submit-answer: accepts new monitoring fields, uses pool-based adaptive selection
  - /warning: NEW — logs warning, auto-terminates at 3 warnings
  - Summary includes trust_score + hiring_signal
"""

import json
import logging
import math
import os
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.user import User
from app.models.applicant import ApplicantProfile
from app.models.application import Application
from app.models.audit_log import AuditLog
from app.models.job import Job
from app.models.recruiter import RecruiterProfile
from app.models.ai_interview_session import AIInterviewSession, AIInterviewAnswer
from app.utils.application_status import lock_application_for_update
from app.utils.security import get_current_user
from app.utils.dependencies import check_ai_interview_eligibility
from app.config.assessment_config import (
    require_ai_interview_enabled,
    require_legacy_monitoring_disabled,
)
from app.config.ai_interview_config import (
    AI_INTERVIEW_MAX_QUESTIONS,
    MAX_WARNINGS_BEFORE_TERMINATION,
)
from app.services import ollama_service
from app.services import decision_engine as de_service

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/ai-interview", tags=["AI Interview"])

MAX_TEXT_ANSWER_LENGTH = 10000

_SCORE_KEYS = (
    "score",
    "confidence_score",
    "skill_match_score",
    "clarity_score",
    "reasoning_score",
    "consistency_score",
)

_UNAVAILABLE_FEEDBACK = (
    "Answer recorded. Automated AI evaluation is currently unavailable; "
    "a human recruiter will review this response."
)

# ─────────────────────────────────────────────────────────────────────────────
# MANDATORY OPENING QUESTIONS — always asked first, in order
# ─────────────────────────────────────────────────────────────────────────────
MANDATORY_QUESTIONS = [
    {
        "question":      "Tell me about yourself.",
        "question_type": "behavioral",
        "difficulty":    "simple",
        "time_allowed_s": 60,
        "topic_area":    "introduction",
        "mandatory":     True,
    },
    {
        "question":      "What job role did you apply for, and why are you interested in this role?",
        "question_type": "behavioral",
        "difficulty":    "simple",
        "time_allowed_s": 60,
        "topic_area":    "motivation",
        "mandatory":     True,
    },
]


# ─────────────────────────────────────────────────────────────────────────────
# INTERNAL HELPERS
# ─────────────────────────────────────────────────────────────────────────────

def _get_applicant_profile(db: Session, user: User) -> ApplicantProfile:
    profile = db.query(ApplicantProfile).filter(
        ApplicantProfile.user_id == user.user_id
    ).first()
    if not profile:
        raise HTTPException(status_code=404, detail="Applicant profile not found.")
    return profile


def _ai_interview_disclosure() -> dict:
    """Clear candidate-facing disclosure for safe text-based AI interviews."""
    support_email = os.getenv("SUPPORT_EMAIL", "").strip()
    support_contact = (
        f"Contact {support_email} or your recruitment team for assistance or accommodations."
        if support_email
        else "Contact the recruitment team or platform support for assistance or accommodations."
    )
    return {
        "input_mode": "text",
        "monitoring_enabled": False,
        "camera_required": False,
        "microphone_required": False,
        "ai_processing": (
            "This interview is text-based. Your written responses may be processed by an optional "
            "automated AI system solely to assist with structured feedback."
        ),
        "ai_limitations": (
            "Automated AI feedback is optional, may be unavailable or imperfect, and is never treated "
            "as a hiring, rejection, or integrity decision. Service errors never count against you."
        ),
        "human_review": (
            "A human recruiter reviews completed interviews and makes all final hiring decisions."
        ),
        "support": support_contact,
    }


def _optional_float(val) -> Optional[float]:
    """Convert numeric values to float while preserving 0.0 and turning invalid/missing into None."""
    if val is None or isinstance(val, bool):
        return None
    try:
        num = float(val)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(num):
        return None
    return max(0.0, min(100.0, num))


def _filter_safe_pool(pool: list) -> list[dict]:
    """Remove malformed entries and disabled false-premise trap questions."""
    safe: list[dict] = []
    for item in pool:
        if not isinstance(item, dict):
            continue
        text = str(item.get("question", "")).strip()
        if not text:
            continue
        q_type = str(item.get("question_type", "technical")).strip()
        if q_type.lower() == "authenticity_check":
            continue
        safe.append({
            "question": text,
            "question_type": q_type or "technical",
            "difficulty": str(item.get("difficulty", "medium") or "medium").lower(),
            "time_allowed_s": int(item.get("time_allowed_s", 90) or 90),
            "topic_area": str(item.get("topic_area", "") or ""),
        })
    return safe


def _find_question_meta(pool: list[dict], question_text: str) -> dict:
    """Look up authoritative metadata for a question text from the session pool or mandatory list."""
    target = (question_text or "").strip()
    for item in MANDATORY_QUESTIONS + pool:
        if str(item.get("question", "")).strip() == target:
            return item
    return {
        "question": target,
        "question_type": "technical",
        "difficulty": "medium",
        "time_allowed_s": 90,
    }


def _unavailable_evaluation() -> dict:
    """Neutral evaluation returned whenever optional AI evaluation is unavailable."""
    return {
        "evaluation_available": False,
        "score": None,
        "confidence_score": None,
        "skill_match_score": None,
        "clarity_score": None,
        "reasoning_score": None,
        "consistency_score": None,
        "behavioral_risk_flag": False,
        "feedback": _UNAVAILABLE_FEEDBACK,
        "strength": "",
        "weakness": "",
    }


def _normalize_evaluation(raw_eval) -> dict:
    """Ensure AI evaluation never fabricates scores or loses legitimate 0.0 values."""
    if not isinstance(raw_eval, dict):
        return _unavailable_evaluation()
    normalized = {key: _optional_float(raw_eval.get(key)) for key in _SCORE_KEYS}
    eval_available = any(normalized[key] is not None for key in _SCORE_KEYS)
    raw_feedback = raw_eval.get("feedback")
    feedback = (
        str(raw_feedback).strip()[:1000]
        if raw_feedback is not None and str(raw_feedback).strip()
        else _UNAVAILABLE_FEEDBACK
    )
    return {
        "evaluation_available": eval_available,
        **normalized,
        "behavioral_risk_flag": False,
        "feedback": feedback,
        "strength": str(raw_eval.get("strength", "") or "")[:500],
        "weakness": str(raw_eval.get("weakness", "") or "")[:500],
    }


def _get_session_owned_by(db: Session, session_id: int, applicant_id: int) -> AIInterviewSession:
    session = db.query(AIInterviewSession).filter(
        AIInterviewSession.session_id == session_id
    ).first()
    if not session:
        raise HTTPException(status_code=404, detail="AI interview session not found.")
    if session.applicant_id != applicant_id:
        raise HTTPException(status_code=403, detail="Access denied to this interview session.")
    return session


def _get_recruiter_profile(db: Session, user: User) -> RecruiterProfile:
    profile = db.query(RecruiterProfile).filter(
        RecruiterProfile.user_id == user.user_id
    ).first()
    if not profile:
        raise HTTPException(status_code=404, detail="Recruiter profile not found.")
    return profile


def _load_pool(session: AIInterviewSession) -> list[dict]:
    """Load safe question pool from session JSON (filtering out any legacy trap items)."""
    try:
        pool = json.loads(session.question_pool_json or "[]")
        return _filter_safe_pool(pool) if isinstance(pool, list) else []
    except (json.JSONDecodeError, TypeError):
        logger.error("[AI-INTERVIEW] Failed to parse question_pool_json for session_id=%d", session.session_id)
        return []


def _load_asked(session: AIInterviewSession) -> list[str]:
    """Load list of already-asked question texts."""
    try:
        asked = json.loads(session.questions_asked_json or "[]")
        return asked if isinstance(asked, list) else []
    except (json.JSONDecodeError, TypeError):
        return []


def _build_history(db: Session, session_id: int) -> list[dict]:
    """Build ordered Q&A history for optional evaluation context (no surveillance signals)."""
    answers = (
        db.query(AIInterviewAnswer)
        .filter(AIInterviewAnswer.session_id == session_id)
        .order_by(AIInterviewAnswer.question_number)
        .all()
    )
    return [
        {
            "question":            a.question_text or "",
            "transcript":          a.transcript or "",
            "score":               _optional_float(a.score),
            "confidence_score":    _optional_float(a.confidence_score),
            "clarity_score":       _optional_float(a.clarity_score),
            "reasoning_score":     _optional_float(a.reasoning_score),
            "consistency_score":   _optional_float(a.consistency_score),
            "feedback":            a.feedback or "",
            "question_type":       a.question_type or "technical",
            "question_difficulty": a.question_difficulty or "medium",
            "word_count":          a.word_count or 0,
        }
        for a in answers
    ]


def _build_prior_context(history: list[dict], max_items: int = 3) -> str:
    """Build a short prior-context string for optional AI evaluation."""
    if not history:
        return "No prior answers — this is the first question."
    recent = history[-max_items:]
    lines = []
    for i, h in enumerate(recent):
        score_text = f"{h['score']:.0f}/100" if h["score"] is not None else "Not evaluated"
        lines.append(
            f"Q{i+1}: {h['question'][:200]}\n"
            f"A: {h['transcript'][:250]}\n"
            f"Score: {score_text}"
        )
    return "\n\n".join(lines)


def _complete_session(db: Session, session: AIInterviewSession) -> dict:
    """
    Finalize a text-based AI interview session for human recruiter review.

    Does NOT run behavioral surveillance aggregation, automated hiring/risk scoring,
    or automatic rejection explanation generation.
    """
    answers_raw = (
        db.query(AIInterviewAnswer)
        .filter(AIInterviewAnswer.session_id == session.session_id)
        .order_by(AIInterviewAnswer.question_number)
        .all()
    )
    scored_values = [
        float(a.score)
        for a in answers_raw
        if a.score is not None and math.isfinite(float(a.score))
    ]
    overall_score = (
        round(sum(scored_values) / len(scored_values), 1)
        if scored_values
        else None
    )

    disclosure = _ai_interview_disclosure()
    summary = {
        "input_mode": "text",
        "monitoring_enabled": False,
        "human_review_required": True,
        "overall_score": overall_score,
        "performance_score": overall_score,
        "total_answers": len(answers_raw),
        "evaluated_answers": len(scored_values),
        "ai_evaluation_available": bool(scored_values),
        "ai_disclosure": disclosure,
        "summary": (
            f"Text-based interview completed with {len(answers_raw)} recorded response(s). "
            "Awaiting human recruiter review."
        ),
    }

    session.status                  = "completed"
    session.overall_score           = overall_score
    session.performance_score       = overall_score
    session.trust_score             = None
    session.suspicious_percentage   = None
    session.risk_level              = None
    session.hiring_signal           = None
    session.summary_json            = json.dumps(summary)
    session.score_breakdown_json    = None
    session.risk_triggers_json      = None
    session.decision_summary        = "Interview completed. Awaiting human recruiter review."
    session.recommendation_reason   = None
    session.strengths_json          = json.dumps([])
    session.weaknesses_json         = json.dumps([])
    session.major_risk_factors_json = None

    try:
        db.commit()
    except Exception:
        db.rollback()
        logger.error("[AI-INTERVIEW] Failed to commit completion for session_id=%d", session.session_id)
        raise HTTPException(status_code=500, detail="Failed to finalize interview session.")

    logger.info(
        "[AI-INTERVIEW] Session completed — id=%d answers=%d evaluated=%d overall=%s (human review required)",
        session.session_id,
        len(answers_raw),
        len(scored_values),
        overall_score,
    )
    return summary



# ─────────────────────────────────────────────────────────────────────────────
# POST /ai-interview/start
# ─────────────────────────────────────────────────────────────────────────────

def _resume_payload(existing: AIInterviewSession, db: Session, candidate_name: str) -> dict:
    """Build deterministic resume payload without shifting the active pending question."""
    pool = _load_pool(existing)
    asked = _load_asked(existing)
    answered_count = existing.total_questions or 0

    next_q: Optional[dict] = None
    if len(asked) > answered_count:
        next_q = _find_question_meta(pool, asked[answered_count])
    elif pool:
        selected = ollama_service._rule_based_select(pool, last_score=None, asked_questions=asked)
        if selected:
            next_q = selected
            asked.append(selected["question"])
            existing.questions_asked_json = json.dumps(asked)
            db.commit()

    first_q_text = next_q["question"] if next_q else "Welcome back! Please continue your text interview."
    time_allowed = int(next_q.get("time_allowed_s", 90) or 90) if next_q else 90
    difficulty = str(next_q.get("difficulty", "medium") or "medium") if next_q else "medium"
    question_type = str(next_q.get("question_type", "technical") or "technical") if next_q else "technical"

    logger.info("[AI-INTERVIEW] Resuming session_id=%d", existing.session_id)
    return {
        "success":             True,
        "session_id":          existing.session_id,
        "question_number":     answered_count + 1,
        "max_questions":       existing.max_questions,
        "first_question":      first_q_text,
        "time_allowed_s":      time_allowed,
        "question_difficulty": difficulty,
        "question_type":       question_type,
        "status":              "resumed",
        "job_title":           existing.job_title,
        "candidate_name":      candidate_name,
        "input_mode":          "text",
        "monitoring_enabled":  False,
        "ai_disclosure":       _ai_interview_disclosure(),
    }


@router.post("/start")
def start_ai_interview(
    application_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Start or resume a candidate-controlled, text-based AI interview session.

    Uses canonical application locking to prevent duplicate active sessions while
    avoiding holding DB locks during optional question-pool generation.
    """
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants can start AI interviews.")

    applicant_profile = _get_applicant_profile(db, current_user)
    applicant_id = applicant_profile.applicant_id
    candidate_name = current_user.name
    resume_parts = []
    if applicant_profile.skills:
        resume_parts.append(f"Skills: {applicant_profile.skills}")
    if applicant_profile.experience:
        resume_parts.append(f"Experience: {applicant_profile.experience}")
    if applicant_profile.education:
        resume_parts.append(f"Education: {applicant_profile.education}")
    resume_summary = " | ".join(resume_parts) or "No resume data available."

    # Release initial read snapshot before acquiring canonical lock
    db.rollback()
    locked_app = lock_application_for_update(db, application_id)
    if not locked_app:
        db.rollback()
        raise HTTPException(status_code=404, detail="Application not found.")
    if locked_app.applicant_id != applicant_id:
        db.rollback()
        raise HTTPException(status_code=403, detail="This application does not belong to your account.")

    require_ai_interview_enabled()
    check_ai_interview_eligibility(application_id, db)

    existing = (
        db.query(AIInterviewSession)
        .filter(
            AIInterviewSession.application_id == application_id,
            AIInterviewSession.status == "in_progress",
        )
        .with_for_update()
        .populate_existing()
        .first()
    )
    if existing:
        try:
            return _resume_payload(existing, db, candidate_name)
        except Exception:
            db.rollback()
            raise HTTPException(status_code=500, detail="Failed to resume interview session.")

    job = db.query(Job).filter(Job.job_id == locked_app.job_id).first()
    job_id = locked_app.job_id
    job_title = job.title if job else "Software Engineer"
    job_skills = job.required_skills if job else ""

    # Release DB lock before calling optional external Ollama service
    db.rollback()

    logger.info(
        "[AI-INTERVIEW] Starting — applicant_id=%d | app_id=%d | job='%s'",
        applicant_id, application_id, job_title,
    )

    try:
        raw_pool = ollama_service.generate_question_pool(
            job_title=job_title,
            skills=job_skills,
            resume_summary=resume_summary,
        )
    except Exception as exc:
        logger.warning("[AI-INTERVIEW] Question pool generation failed: %s — using mandatory questions", exc)
        raw_pool = []

    ai_pool = _filter_safe_pool(raw_pool if isinstance(raw_pool, list) else [])
    mandatory_texts = [q["question"] for q in MANDATORY_QUESTIONS]
    ai_pool = [
        q for q in ai_pool
        if not ollama_service._is_duplicate(q["question"], mandatory_texts, threshold=0.5)
    ]

    pool = MANDATORY_QUESTIONS + ai_pool
    first_q = MANDATORY_QUESTIONS[0]
    asked_json = json.dumps([first_q["question"]])

    # Re-acquire canonical lock, revalidate eligibility, and check for concurrent creation
    locked_app = lock_application_for_update(db, application_id)
    if not locked_app:
        db.rollback()
        raise HTTPException(status_code=404, detail="Application not found.")
    if locked_app.applicant_id != applicant_id:
        db.rollback()
        raise HTTPException(status_code=403, detail="This application does not belong to your account.")

    check_ai_interview_eligibility(application_id, db)

    existing = (
        db.query(AIInterviewSession)
        .filter(
            AIInterviewSession.application_id == application_id,
            AIInterviewSession.status == "in_progress",
        )
        .with_for_update()
        .populate_existing()
        .first()
    )
    if existing:
        try:
            return _resume_payload(existing, db, candidate_name)
        except Exception:
            db.rollback()
            raise HTTPException(status_code=500, detail="Failed to resume interview session.")

    session = AIInterviewSession(
        application_id       = application_id,
        applicant_id         = applicant_id,
        job_id               = job_id,
        candidate_name       = candidate_name,
        job_title            = job_title,
        job_skills           = job_skills,
        status               = "in_progress",
        total_questions      = 0,
        max_questions        = AI_INTERVIEW_MAX_QUESTIONS,
        question_pool_json   = json.dumps(pool),
        questions_asked_json = asked_json,
        total_warnings       = 0,
    )
    db.add(session)
    try:
        db.commit()
        db.refresh(session)
    except Exception:
        db.rollback()
        logger.error("[AI-INTERVIEW] Failed to create session for application_id=%d", application_id)
        raise HTTPException(status_code=500, detail="Failed to start interview session.")

    logger.info(
        "[AI-INTERVIEW] Session created — id=%d total_pool=%d (mandatory=%d + ai=%d)",
        session.session_id, len(pool), len(MANDATORY_QUESTIONS), len(ai_pool),
    )

    return {
        "success":             True,
        "session_id":          session.session_id,
        "question_number":     1,
        "max_questions":       session.max_questions,
        "first_question":      first_q["question"],
        "time_allowed_s":      first_q.get("time_allowed_s", 60),
        "question_difficulty": first_q.get("difficulty", "simple"),
        "question_type":       first_q.get("question_type", "behavioral"),
        "status":              "started",
        "job_title":           job_title,
        "candidate_name":      candidate_name,
        "input_mode":          "text",
        "monitoring_enabled":  False,
        "ai_disclosure":       _ai_interview_disclosure(),
    }


# ─────────────────────────────────────────────────────────────────────────────
# POST /ai-interview/{session_id}/submit-answer
# ─────────────────────────────────────────────────────────────────────────────

@router.post("/{session_id}/submit-answer")
def submit_answer(
    session_id: int,
    response_text:       str   = Form(default=""),
    audio:               Optional[UploadFile] = File(default=None),
    question_text:       str   = Form(default=""),
    question_number:     int   = Form(default=1),
    time_used_s:         int   = Form(default=0),
    time_expired:        bool  = Form(default=False),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Submit a text-based answer for the active interview question.

    Audio uploads, microphone/camera signals, and behavioral monitoring are disabled.
    Optional AI evaluation failures never fail the candidate or fabricate scores.
    """
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants can submit answers.")

    require_ai_interview_enabled()

    if audio is not None:
        raise HTTPException(
            status_code=400,
            detail="Audio, microphone, camera, and behavioral monitoring inputs are disabled for this interview.",
        )

    cleaned_text = (response_text or "").strip()
    if not cleaned_text:
        raise HTTPException(status_code=400, detail="Text response cannot be empty.")
    if len(cleaned_text) > MAX_TEXT_ANSWER_LENGTH:
        raise HTTPException(
            status_code=400,
            detail=f"Text response exceeds maximum length of {MAX_TEXT_ANSWER_LENGTH} characters.",
        )
    if question_number < 1:
        raise HTTPException(status_code=400, detail="Question number must be at least 1.")

    applicant_profile = _get_applicant_profile(db, current_user)
    applicant_id = applicant_profile.applicant_id
    session = _get_session_owned_by(db, session_id, applicant_id)
    application_id = session.application_id

    # Release initial read snapshot before canonical locking
    db.rollback()
    locked_app = lock_application_for_update(db, application_id)
    if not locked_app:
        db.rollback()
        raise HTTPException(status_code=404, detail="Application not found.")

    locked_session = (
        db.query(AIInterviewSession)
        .filter(AIInterviewSession.session_id == session_id)
        .with_for_update()
        .populate_existing()
        .first()
    )
    if not locked_session:
        db.rollback()
        raise HTTPException(status_code=404, detail="AI interview session not found.")
    if locked_session.applicant_id != applicant_id:
        db.rollback()
        raise HTTPException(status_code=403, detail="Access denied to this interview session.")
    if locked_session.status != "in_progress":
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail=f"Session is '{locked_session.status}'. Cannot submit more answers.",
        )

    # Check duplicate submission first (409 Conflict)
    duplicate = (
        db.query(AIInterviewAnswer)
        .filter(
            AIInterviewAnswer.session_id == session_id,
            AIInterviewAnswer.question_number == question_number,
        )
        .first()
    )
    if duplicate:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail=f"An answer has already been submitted for question {question_number}.",
        )

    expected_q_num = (locked_session.total_questions or 0) + 1
    if question_number != expected_q_num:
        db.rollback()
        raise HTTPException(
            status_code=400,
            detail=f"Expected answer for question {expected_q_num}.",
        )

    pool = _load_pool(locked_session)
    asked = _load_asked(locked_session)
    if len(asked) >= question_number:
        expected_q_text = asked[question_number - 1]
    elif pool:
        fallback_next = ollama_service._rule_based_select(pool, last_score=None, asked_questions=asked)
        if not fallback_next:
            db.rollback()
            raise HTTPException(status_code=409, detail="No active question available for this session.")
        expected_q_text = fallback_next["question"]
    else:
        db.rollback()
        raise HTTPException(status_code=409, detail="No active question available for this session.")

    if question_text.strip() and question_text.strip() != expected_q_text.strip():
        db.rollback()
        raise HTTPException(
            status_code=400,
            detail="Submitted question does not match the active assigned question.",
        )

    q_meta = _find_question_meta(pool, expected_q_text)
    active_question_text = expected_q_text
    active_question_type = str(q_meta.get("question_type", "technical") or "technical")
    active_question_difficulty = str(q_meta.get("difficulty", "medium") or "medium")
    active_time_allowed_s = int(q_meta.get("time_allowed_s", 90) or 90)
    job_title = locked_session.job_title or ""
    job_skills = locked_session.job_skills or ""
    max_questions = locked_session.max_questions or AI_INTERVIEW_MAX_QUESTIONS

    history = _build_history(db, session_id)
    prior_context = _build_prior_context(history)

    # Release DB lock before calling optional external AI evaluation
    db.rollback()

    word_count = len(cleaned_text.split())
    try:
        raw_eval = ollama_service.evaluate_answer(
            question=active_question_text,
            transcript=cleaned_text,
            word_count=word_count,
            answer_duration_s=float(max(0, time_used_s)),
            job_title=job_title,
            skills=job_skills,
            question_number=question_number,
            max_questions=max_questions,
            question_type=active_question_type,
            question_difficulty=active_question_difficulty,
            time_allowed_s=active_time_allowed_s,
            prior_context=prior_context,
            behavioral_signals="",
        )
        evaluation = _normalize_evaluation(raw_eval)
    except Exception as exc:
        logger.warning(
            "[AI-INTERVIEW] Optional AI evaluation failed for session=%d q=%d: %s",
            session_id, question_number, exc,
        )
        evaluation = _unavailable_evaluation()

    # Re-acquire canonical lock before persisting answer & advancing session
    locked_app = lock_application_for_update(db, application_id)
    if not locked_app:
        db.rollback()
        raise HTTPException(status_code=404, detail="Application not found.")

    locked_session = (
        db.query(AIInterviewSession)
        .filter(AIInterviewSession.session_id == session_id)
        .with_for_update()
        .populate_existing()
        .first()
    )
    if not locked_session:
        db.rollback()
        raise HTTPException(status_code=404, detail="AI interview session not found.")
    if locked_session.applicant_id != applicant_id:
        db.rollback()
        raise HTTPException(status_code=403, detail="Access denied to this interview session.")
    if locked_session.status != "in_progress":
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail=f"Session is '{locked_session.status}'. Cannot submit more answers.",
        )

    duplicate = (
        db.query(AIInterviewAnswer)
        .filter(
            AIInterviewAnswer.session_id == session_id,
            AIInterviewAnswer.question_number == question_number,
        )
        .first()
    )
    if duplicate:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail=f"An answer has already been submitted for question {question_number}.",
        )
    if question_number != (locked_session.total_questions or 0) + 1:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Interview session state changed while recording your answer. Please refresh and try again.",
        )

    answer_record = AIInterviewAnswer(
        session_id               = session_id,
        question_number          = question_number,
        question_text            = active_question_text,
        question_type            = active_question_type,
        question_difficulty      = active_question_difficulty,
        time_allowed_s           = active_time_allowed_s,
        time_used_s              = max(0, time_used_s),
        time_expired             = bool(time_expired),
        transcript               = cleaned_text,
        audio_filename           = None,
        score                    = evaluation["score"],
        confidence_score         = evaluation["confidence_score"],
        skill_match_score        = evaluation["skill_match_score"],
        clarity_score            = evaluation["clarity_score"],
        reasoning_score          = evaluation["reasoning_score"],
        consistency_score        = evaluation["consistency_score"],
        response_delay_ms        = None,
        answer_duration_ms       = None,
        word_count               = word_count,
        tab_switch_count         = 0,
        copy_paste_events        = 0,
        inactivity_events        = 0,
        face_visible_pct         = None,
        looking_away_events      = None,
        face_missing_events      = None,
        engagement_level         = None,
        background_noise_level   = None,
        multiple_voices_detected = False,
        behavior_signal_score    = None,
        feedback                 = evaluation["feedback"],
        strength                 = evaluation["strength"],
        weakness                 = evaluation["weakness"],
    )
    db.add(answer_record)
    locked_session.total_questions = question_number

    disclosure = _ai_interview_disclosure()

    # Check max questions — commit answer + completion atomically
    if question_number >= locked_session.max_questions:
        db.flush()
        summary = _complete_session(db, locked_session)
        return {
            "success":            True,
            "session_id":         session_id,
            "question_number":    question_number,
            "transcript":         cleaned_text,
            "response_text":      cleaned_text,
            "input_mode":         "text",
            "monitoring_enabled": False,
            "ai_disclosure":      disclosure,
            "evaluation":         evaluation,
            "behavior_metrics":   None,
            "interview_complete": True,
            "summary":            summary,
            "next_question":      None,
        }

    # Deterministically select next non-trap, non-duplicate question from pool
    pool = _load_pool(locked_session)
    asked = _load_asked(locked_session)
    next_q: Optional[dict] = None
    if question_number == 1 and len(MANDATORY_QUESTIONS) > 1:
        mandatory_q2 = MANDATORY_QUESTIONS[1]
        if not ollama_service._is_duplicate(mandatory_q2["question"], asked, threshold=0.5):
            next_q = mandatory_q2

    if next_q is None:
        next_q = ollama_service._rule_based_select(
            pool,
            last_score=evaluation["score"],
            asked_questions=asked,
        )

    if next_q is None:
        db.flush()
        summary = _complete_session(db, locked_session)
        return {
            "success":            True,
            "session_id":         session_id,
            "question_number":    question_number,
            "transcript":         cleaned_text,
            "response_text":      cleaned_text,
            "input_mode":         "text",
            "monitoring_enabled": False,
            "ai_disclosure":      disclosure,
            "evaluation":         evaluation,
            "behavior_metrics":   None,
            "interview_complete": True,
            "summary":            summary,
            "next_question":      None,
        }

    asked.append(next_q["question"])
    locked_session.questions_asked_json = json.dumps(asked)
    locked_session.question_pool_json = json.dumps(pool)
    answer_record.next_question = next_q["question"]

    try:
        db.commit()
    except Exception:
        db.rollback()
        logger.error("[AI-INTERVIEW] Failed to store answer for session=%d q=%d", session_id, question_number)
        raise HTTPException(status_code=500, detail="Failed to store interview answer.")

    return {
        "success":                  True,
        "session_id":               session_id,
        "question_number":          question_number,
        "transcript":               cleaned_text,
        "response_text":            cleaned_text,
        "input_mode":               "text",
        "monitoring_enabled":       False,
        "ai_disclosure":            disclosure,
        "evaluation":               evaluation,
        "behavior_metrics":         None,
        "interview_complete":       False,
        "next_question":            next_q["question"],
        "next_question_type":       next_q.get("question_type", "technical"),
        "next_question_difficulty": next_q.get("difficulty", "medium"),
        "next_question_time":       next_q.get("time_allowed_s", 90),
        "next_question_number":     question_number + 1,
        "questions_remaining":      locked_session.max_questions - question_number,
    }


# ─────────────────────────────────────────────────────────────────────────────
# POST /ai-interview/{session_id}/warning   [NEW v3.0]
# ─────────────────────────────────────────────────────────────────────────────

@router.post("/{session_id}/warning")
def record_warning(
    session_id: int,
    warning_type: str = Form(..., description="Type of violation: tab_switch|camera|copy_paste|inactivity"),
    warning_message: str = Form(default=""),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Record a behavioral warning event.
    Automatically terminates the interview session after MAX_WARNINGS.
    """
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants can report warnings against their own session.")

    applicant_profile = _get_applicant_profile(db, current_user)
    session = _get_session_owned_by(db, session_id, applicant_profile.applicant_id)
    require_legacy_monitoring_disabled("Automated interview warnings")

    session.total_warnings = (session.total_warnings or 0) + 1
    current_warnings = session.total_warnings

    logger.warning(
        "[AI-INTERVIEW] Warning #%d — session=%d type=%s msg='%s'",
        current_warnings, session_id, warning_type, warning_message[:100],
    )

    terminated = False
    summary = None
    if current_warnings >= MAX_WARNINGS_BEFORE_TERMINATION:
        logger.warning("[AI-INTERVIEW] MAX WARNINGS reached — terminating session=%d", session_id)
        summary = _complete_session(db, session)
        # Mark as terminated for recruiter visibility
        session.status = "terminated"
        db.commit()
        terminated = True
    else:
        db.commit()

    return {
        "success":          True,
        "session_id":       session_id,
        "warning_number":   current_warnings,
        "max_warnings":     MAX_WARNINGS_BEFORE_TERMINATION,
        "session_terminated": terminated,
        "summary":          summary,
        "message": (
            f"Warning #{current_warnings} recorded. "
            f"{'Interview has been terminated.' if terminated else f'{MAX_WARNINGS_BEFORE_TERMINATION - current_warnings} warning(s) remaining.'}"
        ),
    }


# ─────────────────────────────────────────────────────────────────────────────
# GET /ai-interview/{session_id}/status
# ─────────────────────────────────────────────────────────────────────────────

@router.get("/{session_id}/status")
def get_session_status(
    session_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Return current session state, progress, and scores."""
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants can view session status.")

    applicant_profile = _get_applicant_profile(db, current_user)
    session = _get_session_owned_by(db, session_id, applicant_profile.applicant_id)
    require_ai_interview_enabled()

    last_answer = (
        db.query(AIInterviewAnswer)
        .filter(AIInterviewAnswer.session_id == session_id)
        .order_by(AIInterviewAnswer.question_number.desc())
        .first()
    )

    asked = _load_asked(session)
    answered_count = session.total_questions or 0
    pending_question = None
    if session.status == "in_progress" and len(asked) > answered_count:
        pending_question = asked[answered_count]
    elif last_answer:
        pending_question = last_answer.next_question

    return {
        "success":            True,
        "session_id":         session_id,
        "status":             session.status,
        "total_questions":    answered_count,
        "max_questions":      session.max_questions,
        "job_title":          session.job_title,
        "candidate_name":     session.candidate_name,
        "overall_score":      session.overall_score,
        "performance_score":  session.performance_score,
        "trust_score":        None,
        "total_warnings":     None,
        "next_question":      pending_question,
        "input_mode":         "text",
        "monitoring_enabled": False,
        "ai_disclosure":      _ai_interview_disclosure(),
    }


# ─────────────────────────────────────────────────────────────────────────────
# POST /ai-interview/{session_id}/finish
# ─────────────────────────────────────────────────────────────────────────────

@router.post("/{session_id}/finish")
def finish_session(
    session_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Complete a session early at the candidate's request for human recruiter review."""
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants can finish their sessions.")

    applicant_profile = _get_applicant_profile(db, current_user)
    applicant_id = applicant_profile.applicant_id
    session = _get_session_owned_by(db, session_id, applicant_id)
    application_id = session.application_id
    require_ai_interview_enabled()

    db.rollback()
    locked_app = lock_application_for_update(db, application_id)
    if not locked_app:
        db.rollback()
        raise HTTPException(status_code=404, detail="Application not found.")

    locked_session = (
        db.query(AIInterviewSession)
        .filter(AIInterviewSession.session_id == session_id)
        .with_for_update()
        .populate_existing()
        .first()
    )
    if not locked_session:
        db.rollback()
        raise HTTPException(status_code=404, detail="AI interview session not found.")
    if locked_session.applicant_id != applicant_id:
        db.rollback()
        raise HTTPException(status_code=403, detail="Access denied to this interview session.")
    if locked_session.status in {"completed", "terminated"}:
        db.rollback()
        raise HTTPException(status_code=409, detail=f"Session is already '{locked_session.status}'.")

    summary = _complete_session(db, locked_session)

    return {
        "success":            True,
        "session_id":         session_id,
        "status":             "completed",
        "input_mode":         "text",
        "monitoring_enabled": False,
        "ai_disclosure":      _ai_interview_disclosure(),
        "summary":            summary,
    }


# ─────────────────────────────────────────────────────────────────────────────
# GET /ai-interview/{session_id}/summary
# ─────────────────────────────────────────────────────────────────────────────

@router.get("/{session_id}/summary")
def get_session_summary(
    session_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Return the full summary for a completed AI interview session."""
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants can view their summaries.")

    applicant_profile = _get_applicant_profile(db, current_user)
    session = _get_session_owned_by(db, session_id, applicant_profile.applicant_id)
    require_ai_interview_enabled()

    if session.status not in {"completed", "terminated"}:
        raise HTTPException(status_code=400, detail="Interview is not yet completed.")

    try:
        summary = json.loads(session.summary_json) if session.summary_json else {}
    except (json.JSONDecodeError, TypeError):
        summary = {}

    answers = (
        db.query(AIInterviewAnswer)
        .filter(AIInterviewAnswer.session_id == session_id)
        .order_by(AIInterviewAnswer.question_number)
        .all()
    )

    sanitized_summary = {
        k: v
        for k, v in summary.items()
        if k not in {
            "trust_score",
            "suspicious_percentage",
            "risk_level",
            "hiring_signal",
            "suspicious_behavior_summary",
            "inconsistencies_detected",
        }
    }

    answer_details = [
        {
            "question_number":   a.question_number,
            "question":          a.question_text,
            "question_type":     a.question_type,
            "question_difficulty": a.question_difficulty,
            "time_allowed_s":    a.time_allowed_s,
            "time_used_s":       a.time_used_s,
            "time_expired":      a.time_expired,
            "transcript":        a.transcript,
            "score":             a.score,
            "confidence_score":  a.confidence_score,
            "skill_match_score": a.skill_match_score,
            "clarity_score":     a.clarity_score,
            "reasoning_score":   a.reasoning_score,
            "consistency_score": a.consistency_score,
            "feedback":          a.feedback,
            "strength":          a.strength,
            "weakness":          a.weakness,
            # Surveillance/monitoring metrics withheld at backend boundary
            "behavior_metrics":  None,
        }
        for a in answers
    ]

    return {
        "success":               True,
        "session_id":            session_id,
        "candidate_name":        session.candidate_name,
        "job_title":             session.job_title,
        "overall_score":         session.overall_score,
        "performance_score":     session.performance_score,
        # Automated hiring/surveillance signals withheld
        "trust_score":           None,
        "suspicious_percentage": None,
        "risk_level":            None,
        "hiring_signal":         None,
        "total_questions":       session.total_questions,
        "total_warnings":        None,
        "input_mode":            "text",
        "monitoring_enabled":    False,
        "ai_disclosure":         _ai_interview_disclosure(),
        "summary":               sanitized_summary,
        "answers":               answer_details,
    }


# ─────────────────────────────────────────────────────────────────────────────
# GET /ai-interview/my-sessions
# ─────────────────────────────────────────────────────────────────────────────

@router.get("/my-sessions")
def get_my_sessions(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """List all AI interview sessions for the current applicant."""
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants can view their sessions.")

    applicant_profile = _get_applicant_profile(db, current_user)

    sessions = (
        db.query(AIInterviewSession)
        .filter(AIInterviewSession.applicant_id == applicant_profile.applicant_id)
        .order_by(AIInterviewSession.created_at.desc())
        .all()
    )

    return {
        "success": True,
        "total":   len(sessions),
        "sessions": [
            {
                "session_id":            s.session_id,
                "application_id":        s.application_id,
                "job_title":             s.job_title,
                "status":                s.status,
                "total_questions":       s.total_questions,
                "max_questions":         s.max_questions,
                "overall_score":         s.overall_score,
                "performance_score":     s.performance_score,
                "trust_score":           None,
                "suspicious_percentage": None,
                "risk_level":            None,
                "hiring_signal":         None,
                "total_warnings":        None,
                "input_mode":            "text",
                "monitoring_enabled":    False,
                "created_at":            str(s.created_at),
            }
            for s in sessions
        ],
    }


# ─────────────────────────────────────────────────────────────────────────────
# GET /ai-interview/recruiter/sessions
# ─────────────────────────────────────────────────────────────────────────────

@router.get("/recruiter/sessions")
def get_recruiter_sessions(
    sort_by: str = Query(default="performance_score",
                         description="Sort: performance_score|trust_score|suspicious_percentage|risk_level|created_at"),
    sort_order: str = Query(default="desc"),
    job_id: Optional[int] = Query(default=None),
    risk_filter: Optional[str] = Query(default=None, description="LOW|MEDIUM|HIGH"),
    search: Optional[str] = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Return all completed/terminated AI interview sessions for this recruiter's jobs.
    Includes trust_score and hiring_signal in v3.0.
    """
    if current_user.role != "recruiter":
        raise HTTPException(status_code=403, detail="Only recruiters can view candidate performance.")

    recruiter_profile = _get_recruiter_profile(db, current_user)

    recruiter_jobs = db.query(Job).filter(
        Job.recruiter_id == recruiter_profile.recruiter_id
    ).all()
    recruiter_job_ids = {j.job_id for j in recruiter_jobs}

    if not recruiter_job_ids:
        return {"success": True, "total": 0, "sessions": [], "stats": {}}

    if job_id is not None:
        if job_id not in recruiter_job_ids:
            raise HTTPException(status_code=403, detail="Job does not belong to your account.")
        target_job_ids = {job_id}
    else:
        target_job_ids = recruiter_job_ids

    applications = db.query(Application).filter(
        Application.job_id.in_(list(target_job_ids))
    ).all()
    app_ids = [a.application_id for a in applications]

    if not app_ids:
        return {"success": True, "total": 0, "sessions": [], "stats": {}}

    query = db.query(AIInterviewSession).filter(
        AIInterviewSession.application_id.in_(app_ids),
        AIInterviewSession.status.in_(["completed", "terminated"]),
    )

    # Surveillance risk_filter is withheld and ignored
    _ = risk_filter

    if search:
        query = query.filter(AIInterviewSession.candidate_name.ilike(f"%{search}%"))

    sessions = query.limit(limit).all()

    result = []
    for s in sessions:
        try:
            summary_data = json.loads(s.summary_json) if s.summary_json else {}
        except (json.JSONDecodeError, TypeError):
            summary_data = {}


        result.append({
            "session_id":               s.session_id,
            "application_id":           s.application_id,
            "candidate_name":           s.candidate_name or "Unknown",
            "job_title":                s.job_title or "Unknown Role",
            "job_id":                   s.job_id,
            "performance_score":        None,
            "overall_score":            None,
            "trust_score":              None,
            "suspicious_percentage":    None,
            "risk_level":               None,
            "hiring_signal":            None,
            "total_questions":          s.total_questions or 0,
            "max_questions":            s.max_questions or 0,
            "total_warnings":           None,
            "status":                   s.status,
            "recruiter_decision":       s.recruiter_decision,
            "created_at":               str(s.created_at),
            # AI/surveillance narrative and automated hiring fields withheld
            "ai_summary":               "",
            "strengths":                [],
            "areas_for_improvement":    [],
            "skill_validation":         "",
            "communication_assessment": "",
            "technical_assessment":     "",
            "reasoning_assessment":     "",
            "consistency_analysis":     "",
            "suspicious_behavior_summary": "",
            "inconsistencies_detected": [],
            "confidence_level":         None,
            "skill_assessment":         {},
            "score_breakdown":          {},
            "risk_triggers":            [],
            "decision_summary":         "",
            "recommendation_reason":    "",
            "major_risk_factors":       [],
            "has_decision_engine":      False,
        })

    # Sort safely without relying on withheld surveillance/hiring signals
    if sort_by != "created_at":
        sort_by = "created_at"

    result.sort(key=lambda item: item.get("created_at") or "", reverse=(sort_order.lower() == "desc"))

    total = len(result)

    return {
        "success": True,
        "total":   total,
        "stats": {
            "avg_performance_score": None,
            "avg_trust_score":       None,
            "high_risk_count":       None,
            "low_risk_count":        None,
            "medium_risk_count":     None,
            "strong_hire_count":     None,
        },
        "sessions": result,
    }


# JSON PARSE HELPERS

def _parse_json_list(raw):
    if not raw:
        return []
    try:
        import json as _j
        val = _j.loads(raw)
        return val if isinstance(val, list) else []
    except Exception:
        return []


def _parse_json_obj(raw):
    if not raw:
        return {}
    try:
        import json as _j
        val = _j.loads(raw)
        return val if isinstance(val, dict) else {}
    except Exception:
        return {}


# POST /ai-interview/recruiter/session/{session_id}/decision

@router.post("/recruiter/session/{session_id}/decision")
def recruiter_session_decision(
    session_id: int,
    decision: str = Form(..., description="selected or rejected"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role != "recruiter":
        raise HTTPException(status_code=403, detail="Only recruiters can make decisions.")
    if decision not in {"selected", "rejected"}:
        raise HTTPException(status_code=400, detail="Decision must be selected or rejected.")
    recruiter_profile = _get_recruiter_profile(db, current_user)
    session = db.query(AIInterviewSession).filter(AIInterviewSession.session_id == session_id).first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found.")
    application = db.query(Application).filter(Application.application_id == session.application_id).first()
    if not application:
        raise HTTPException(status_code=404, detail="Application not found.")
    job = db.query(Job).filter(
        Job.job_id == application.job_id,
        Job.recruiter_id == recruiter_profile.recruiter_id,
    ).first()
    if not job:
        raise HTTPException(status_code=403, detail="Session does not belong to your job posting.")
    from app.utils.application_status import (
        has_recorded_final_decision,
        load_latest_application_records,
        lock_application_for_update,
        normalize_final_decision,
    )

    # Canonical lock order: Application -> ExamSession/ExamResult -> Interview -> AIInterviewSession
    locked_app = lock_application_for_update(db, application.application_id)
    if not locked_app:
        db.rollback()
        raise HTTPException(status_code=404, detail="Application not found.")

    sessions_by_app, results_by_exam, latest_interviews_by_app = (
        load_latest_application_records(db, [locked_app.application_id], for_update=True)
    )
    exam_session = sessions_by_app.get(locked_app.application_id)
    exam_result = results_by_exam.get(exam_session.exam_id) if exam_session else None
    latest_interview = latest_interviews_by_app.get(locked_app.application_id)

    locked_session = (
        db.query(AIInterviewSession)
        .filter(AIInterviewSession.session_id == session_id)
        .with_for_update()
        .populate_existing()
        .first()
    )
    if not locked_session:
        db.rollback()
        raise HTTPException(status_code=404, detail="Session not found.")

    if (
        normalize_final_decision(locked_session.recruiter_decision) is not None
        or has_recorded_final_decision(locked_app, exam_result, latest_interview)
    ):
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="A final decision has already been recorded for this application or interview session.",
        )

    locked_session.recruiter_decision = decision
    locked_app.recruiter_decision = decision

    # Sync existing authoritative records atomically without creating fake rows
    if exam_result:
        exam_result.interview_decision = decision

    if (
        latest_interview
        and latest_interview.status != "cancelled"
        and normalize_final_decision(latest_interview.decision) is None
    ):
        latest_interview.decision = decision

    db.add(
        AuditLog(
            application_id=locked_app.application_id,
            decision=f"ai_interview_{decision}",
            reason=(
                f"Human recruiter (user_id={current_user.user_id}) recorded '{decision}' "
                f"for AI interview session {session_id}."
            ),
            timestamp=datetime.now(timezone.utc).replace(tzinfo=None),
        )
    )

    try:
        db.commit()
    except Exception:
        db.rollback()
        logger.error("[AI-INTERVIEW] Failed to commit recruiter decision for session=%d", session_id)
        raise HTTPException(status_code=500, detail="Failed to record recruiter decision.")
    logger.info("[AI-INTERVIEW] Decision -- session=%d decision=%s recruiter=%d",
                session_id, decision, current_user.user_id)
    return {
        "success": True, "session_id": session_id, "decision": decision,
        "message": f"Candidate marked as '{decision}' successfully.",
    }


# GET /ai-interview/recruiter/session/{session_id}/decision-detail [NEW]

@router.get("/recruiter/session/{session_id}/decision-detail")
def get_decision_detail(
    session_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role != "recruiter":
        raise HTTPException(status_code=403, detail="Only recruiters can view decision details.")
    recruiter_profile = _get_recruiter_profile(db, current_user)
    session = db.query(AIInterviewSession).filter(AIInterviewSession.session_id == session_id).first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found.")
    application = db.query(Application).filter(Application.application_id == session.application_id).first()
    job = db.query(Job).filter(
        Job.job_id == (application.job_id if application else -1),
        Job.recruiter_id == recruiter_profile.recruiter_id,
    ).first() if application else None
    if not job:
        raise HTTPException(status_code=403, detail="Session does not belong to your job posting.")
    try:
        summary_data = json.loads(session.summary_json) if session.summary_json else {}
    except Exception:
        summary_data = {}
    answers = (
        db.query(AIInterviewAnswer)
        .filter(AIInterviewAnswer.session_id == session_id)
        .order_by(AIInterviewAnswer.question_number)
        .all()
    )
    evaluated_answers = sum(1 for a in answers if a.score is not None)
    total_answers = len(answers)
    if total_answers == 0 or evaluated_answers == 0:
        evaluation_coverage = "unavailable"
    elif evaluated_answers < total_answers:
        evaluation_coverage = "partial"
    else:
        evaluation_coverage = "complete"

    answer_details = [
        {
            "question_number": a.question_number, "question": a.question_text,
            "question_type": a.question_type, "question_difficulty": a.question_difficulty,
            "transcript": a.transcript,
            "evaluation_available": a.score is not None,
            "scores": {
                "overall": None, "confidence": None,
                "skill_match": None, "clarity": None,
                "reasoning": None, "consistency": None,
                "behavior": None,
            },
            "feedback": a.feedback, "strength": a.strength, "weakness": a.weakness,
            "monitoring": None,
        }
        for a in answers
    ]
    return {
        "success": True, "session_id": session_id,
        "candidate_name": session.candidate_name, "job_title": session.job_title,
        "status": session.status, "total_questions": session.total_questions or 0,
        "total_answers": total_answers,
        "evaluated_answers": evaluated_answers,
        "evaluation_coverage": evaluation_coverage,
        "total_warnings": None,
        "performance_score": None,
        "trust_score": None,
        "suspicious_percentage": None,
        "risk_level": None,
        "hiring_signal": None,
        "score_breakdown": {},
        "risk_triggers": [],
        "decision_summary": "",
        "recommendation_reason": "",
        "strengths": [],
        "weaknesses": [],
        "major_risk_factors": [],
        "has_decision_engine": False,
        "answers": answer_details,
        "score_trend": [],
        "ollama_summary": {
            "skill_validation": "",
            "communication_assessment": "",
            "technical_assessment": "",
            "reasoning_assessment": "",
            "consistency_analysis": "",
            "suspicious_behavior_summary": "",
            "skill_assessment": {},
        },
        "recruiter_decision": session.recruiter_decision,
        "created_at": str(session.created_at),
    }


# POST /ai-interview/recruiter/session/{session_id}/rerun-decision [NEW]

@router.post("/recruiter/session/{session_id}/rerun-decision")
def rerun_decision_engine(
    session_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role != "recruiter":
        raise HTTPException(status_code=403, detail="Only recruiters can trigger decision re-runs.")
    recruiter_profile = _get_recruiter_profile(db, current_user)
    session = db.query(AIInterviewSession).filter(AIInterviewSession.session_id == session_id).first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found.")
    if session.status not in {"completed", "terminated"}:
        raise HTTPException(status_code=400, detail=f"Session is {session.status!r}. Re-run only on completed sessions.")
    application = db.query(Application).filter(Application.application_id == session.application_id).first()
    job = db.query(Job).filter(
        Job.job_id == (application.job_id if application else -1),
        Job.recruiter_id == recruiter_profile.recruiter_id,
    ).first() if application else None
    if not job:
        raise HTTPException(status_code=403, detail="Session does not belong to your job posting.")
    require_legacy_monitoring_disabled("Automated AI decision scoring")
    answers_raw = (
        db.query(AIInterviewAnswer)
        .filter(AIInterviewAnswer.session_id == session_id)
        .order_by(AIInterviewAnswer.question_number)
        .all()
    )
    if not answers_raw:
        raise HTTPException(status_code=400, detail="No answers found. Cannot compute decision.")
    de_answers = [
        {
            "score": float(a.score or 0), "confidence_score": float(a.confidence_score or 0),
            "skill_match_score": float(a.skill_match_score or 0), "clarity_score": float(a.clarity_score or 0),
            "reasoning_score": float(a.reasoning_score or 0), "consistency_score": float(a.consistency_score or 50),
            "behavior_signal_score": float(a.behavior_signal_score or 80), "word_count": a.word_count or 0,
            "time_expired": bool(a.time_expired), "question_type": a.question_type or "technical",
            "question_difficulty": a.question_difficulty or "medium",
            "strength": a.strength or "", "weakness": a.weakness or "",
        }
        for a in answers_raw
    ]
    beh_dicts = [
        {
            "word_count": a.word_count, "response_delay_ms": a.response_delay_ms,
            "tab_switch_count": a.tab_switch_count, "copy_paste_events": a.copy_paste_events,
            "inactivity_events": a.inactivity_events, "face_visible_pct": a.face_visible_pct,
            "looking_away_events": a.looking_away_events, "face_missing_events": a.face_missing_events,
            "engagement_level": a.engagement_level, "background_noise_level": a.background_noise_level,
            "multiple_voices_detected": a.multiple_voices_detected, "behavior_signal_score": a.behavior_signal_score,
        }
        for a in answers_raw
    ]
    from app.services import behavior_service as bsvc
    beh = bsvc.aggregate_session_behavior(beh_dicts, total_warnings=session.total_warnings or 0)
    de_session_data = {
        "status": session.status, "total_warnings": session.total_warnings or 0,
        "total_tab_switches": beh.get("total_tab_switches", 0), "total_copy_paste": beh.get("total_copy_paste", 0),
        "avg_face_visible_pct": beh.get("avg_face_visible_pct"),
        "multi_voice_answers": beh.get("multi_voice_answers", 0),
        "total_face_missing": beh.get("total_face_missing", 0),
        "total_looking_away": beh.get("total_looking_away", 0),
        "avg_behavior_score": beh.get("avg_behavior_score", 80.0),
        "high_noise_answers": beh.get("high_noise_answers", 0),
    }
    logger.info("[AI-INTERVIEW] Recruiter re-run Decision Engine -- session_id=%d", session_id)
    try:
        de_result = de_service.run_decision_engine(
            session_id=session_id, candidate_name=session.candidate_name or "",
            job_title=session.job_title or "", job_skills=session.job_skills or "",
            answers=de_answers, session_data=de_session_data,
        )
    except Exception as exc:
        logger.error("[AI-INTERVIEW] Decision Engine re-run failed: %s", exc, exc_info=True)
        raise HTTPException(status_code=500, detail="Decision Engine failed. Please try again later.")
    session.performance_score       = de_result["performance_score"]
    session.trust_score             = de_result["trust_score"]
    session.suspicious_percentage   = de_result["suspicious_percentage"]
    session.risk_level              = de_result["risk_level"]
    session.hiring_signal           = de_result["hiring_signal"]
    session.score_breakdown_json    = json.dumps(de_result["score_breakdown"])
    session.risk_triggers_json      = json.dumps(de_result["risk_triggers"])
    session.decision_summary        = de_result["short_decision_summary"]
    session.recommendation_reason   = de_result["recommendation_reason"]
    session.strengths_json          = json.dumps(de_result["strengths"])
    session.weaknesses_json         = json.dumps(de_result["weaknesses"])
    session.major_risk_factors_json = json.dumps(de_result["major_risk_factors"])
    db.commit()
    logger.info("[AI-INTERVIEW] Re-run complete -- session_id=%d perf=%.1f risk=%s signal=%s",
                session_id, de_result["performance_score"], de_result["risk_level"], de_result["hiring_signal"])
    return {
        "success": True, "session_id": session_id,
        "message": "Decision Engine re-run completed successfully.",
        "result": {
            "performance_score": de_result["performance_score"],
            "trust_score": de_result["trust_score"],
            "suspicious_percentage": de_result["suspicious_percentage"],
            "risk_level": de_result["risk_level"],
            "hiring_signal": de_result["hiring_signal"],
            "score_breakdown": de_result["score_breakdown"],
            "risk_triggers": de_result["risk_triggers"],
            "decision_summary": de_result["short_decision_summary"],
            "recommendation_reason": de_result["recommendation_reason"],
            "strengths": de_result["strengths"],
            "weaknesses": de_result["weaknesses"],
            "major_risk_factors": de_result["major_risk_factors"],
        },
    }
