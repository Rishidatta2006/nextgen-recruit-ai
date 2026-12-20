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
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.user import User
from app.models.applicant import ApplicantProfile
from app.models.application import Application
from app.models.job import Job
from app.models.recruiter import RecruiterProfile
from app.models.ai_interview_session import AIInterviewSession, AIInterviewAnswer
from app.utils.security import get_current_user
from app.utils.dependencies import check_ai_interview_eligibility
from app.config.ai_interview_config import (
    AI_INTERVIEW_MAX_QUESTIONS,
    MAX_AUDIO_SIZE_MB,
    ALLOWED_AUDIO_TYPES,
    MAX_WARNINGS_BEFORE_TERMINATION,
)
from app.services import whisper_service, ollama_service, behavior_service
from app.services import decision_engine as de_service

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/ai-interview", tags=["AI Interview"])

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
    """Load question pool from session JSON."""
    try:
        pool = json.loads(session.question_pool_json or "[]")
        return pool if isinstance(pool, list) else []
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
    """Build ordered Q&A history for evaluation context."""
    answers = (
        db.query(AIInterviewAnswer)
        .filter(AIInterviewAnswer.session_id == session_id)
        .order_by(AIInterviewAnswer.question_number)
        .all()
    )
    return [
        {
            "question":          a.question_text or "",
            "transcript":        a.transcript or "No answer provided.",
            "score":             float(a.score or 0),
            "confidence_score":  float(a.confidence_score or 0),
            "clarity_score":     float(a.clarity_score or 0),
            "reasoning_score":   float(a.reasoning_score or 0),
            "consistency_score": float(a.consistency_score or 50),
            "feedback":          a.feedback or "",
            "question_type":     a.question_type or "technical",
            "question_difficulty": a.question_difficulty or "medium",
            "word_count":        a.word_count or 0,
            "tab_switch_count":  a.tab_switch_count or 0,
            "copy_paste_events": a.copy_paste_events or 0,
            "face_visible_pct":  a.face_visible_pct,
            "behavior_signal_score": a.behavior_signal_score,
            "multiple_voices_detected": a.multiple_voices_detected or False,
            "background_noise_level": a.background_noise_level,
        }
        for a in answers
    ]


def _build_prior_context(history: list[dict], max_items: int = 3) -> str:
    """Build a short prior-context string for the evaluation prompt."""
    if not history:
        return "No prior answers — this is the first question."
    recent = history[-max_items:]
    lines = []
    for i, h in enumerate(recent):
        lines.append(
            f"Q{i+1}: {h['question'][:200]}\n"
            f"A: {h['transcript'][:250]}\n"
            f"Score: {h['score']:.0f}/100"
        )
    return "\n\n".join(lines)


def _complete_session(db: Session, session: AIInterviewSession) -> dict:
    """
    Generate final summary + run Decision Engine.
    Called when max_questions reached, explicit finish, or warning termination.

    Flow:
      1. Build Q&A history from DB
      2. Aggregate behavioral signals
      3. Run Ollama interview summary (backward-compatible narrative)
      4. Run Decision Engine (structured scoring + rule-based risk + AI reasoning)
      5. Persist all results to session record
    """
    history = _build_history(db, session.session_id)

    # -- Build aggregated behavioral signals ----------------------------------
    answers_raw = (
        db.query(AIInterviewAnswer)
        .filter(AIInterviewAnswer.session_id == session.session_id)
        .all()
    )
    answers_dicts = [
        {
            "word_count":               a.word_count,
            "response_delay_ms":        a.response_delay_ms,
            "tab_switch_count":         a.tab_switch_count,
            "copy_paste_events":        a.copy_paste_events,
            "inactivity_events":        a.inactivity_events,
            "face_visible_pct":         a.face_visible_pct,
            "looking_away_events":      a.looking_away_events,
            "face_missing_events":      a.face_missing_events,
            "engagement_level":         a.engagement_level,
            "background_noise_level":   a.background_noise_level,
            "multiple_voices_detected": a.multiple_voices_detected,
            "behavior_signal_score":    a.behavior_signal_score,
        }
        for a in answers_raw
    ]
    behavioral_signals = behavior_service.aggregate_session_behavior(
        answers_dicts, total_warnings=session.total_warnings or 0
    )

    # -- Build monitoring summary text ----------------------------------------
    warns = session.total_warnings or 0
    tabs  = behavioral_signals.get("total_tab_switches", 0)
    cp    = behavioral_signals.get("total_copy_paste", 0)
    monitoring_summary = (
        f"Total warnings issued: {warns}. "
        f"Tab/focus switches: {tabs}. "
        f"Copy-paste events: {cp}. "
        f"Average face presence: {behavioral_signals.get('avg_face_visible_pct', 'N/A')}%."
    )

    logger.info(
        "[AI-INTERVIEW] Generating summary + Decision Engine — session_id=%d | questions=%d | warnings=%d",
        session.session_id, len(history), warns,
    )

    # -- Step 1: Ollama interview summary (rich narrative, backward-compat) ----
    summary = ollama_service.generate_interview_summary(
        job_title=session.job_title or "",
        skills=session.job_skills or "",
        total_questions=len(history),
        answers=history,
        behavioral_signals=behavioral_signals,
        monitoring_summary=monitoring_summary,
    )

    # -- Step 2: Decision Engine (structured scoring + rule + AI reasoning) ----
    # Build full answer dicts for Decision Engine (needs score signals + behavior)
    de_answers = [
        {
            "score":                  float(a.score or 0),
            "confidence_score":       float(a.confidence_score or 0),
            "skill_match_score":      float(a.skill_match_score or 0),
            "clarity_score":          float(a.clarity_score or 0),
            "reasoning_score":        float(a.reasoning_score or 0),
            "consistency_score":      float(a.consistency_score or 50),
            "behavior_signal_score":  float(a.behavior_signal_score or 80),
            "word_count":             a.word_count or 0,
            "time_expired":           bool(a.time_expired),
            "question_type":          a.question_type or "technical",
            "question_difficulty":    a.question_difficulty or "medium",
            "strength":               a.strength or "",
            "weakness":               a.weakness or "",
        }
        for a in answers_raw
    ]
    # session_data for Decision Engine
    de_session_data = {
        "status":               session.status if session.status != "in_progress" else "completed",
        "total_warnings":       session.total_warnings or 0,
        "total_tab_switches":   behavioral_signals.get("total_tab_switches", 0),
        "total_copy_paste":     behavioral_signals.get("total_copy_paste", 0),
        "avg_face_visible_pct": behavioral_signals.get("avg_face_visible_pct"),
        "multi_voice_answers":  behavioral_signals.get("multi_voice_answers", 0),
        "total_face_missing":   behavioral_signals.get("total_face_missing", 0),
        "total_looking_away":   behavioral_signals.get("total_looking_away", 0),
        "avg_behavior_score":   behavioral_signals.get("avg_behavior_score", 80.0),
        "high_noise_answers":   behavioral_signals.get("high_noise_answers", 0),
    }

    try:
        de_result = de_service.run_decision_engine(
            session_id    = session.session_id,
            candidate_name= session.candidate_name or "",
            job_title     = session.job_title or "",
            job_skills    = session.job_skills or "",
            answers       = de_answers,
            session_data  = de_session_data,
        )
    except Exception as exc:
        logger.error(
            "[AI-INTERVIEW] Decision Engine failed for session_id=%d: %s — using Ollama summary scores",
            session.session_id, exc, exc_info=True,
        )
        de_result = None

    # -- Persist results -------------------------------------------------------
    # Decision Engine scores take priority when available; fall back to Ollama summary
    if de_result:
        performance_score    = de_result["performance_score"]
        trust_score          = de_result["trust_score"]
        suspicious_pct       = de_result["suspicious_percentage"]
        risk_level           = de_result["risk_level"]
        hiring_signal        = de_result["hiring_signal"]
        score_breakdown_json = json.dumps(de_result["score_breakdown"])
        risk_triggers_json   = json.dumps(de_result["risk_triggers"])
        decision_summary     = de_result["short_decision_summary"]
        recommendation_reason= de_result["recommendation_reason"]
        strengths_json       = json.dumps(de_result["strengths"])
        weaknesses_json      = json.dumps(de_result["weaknesses"])
        major_rf_json        = json.dumps(de_result["major_risk_factors"])
    else:
        performance_score    = summary.get("performance_score", 0.0)
        trust_score          = summary.get("trust_score", 0.0)
        suspicious_pct       = summary.get("suspicious_percentage", 0.0)
        risk_level           = summary.get("risk_level", "HIGH")
        hiring_signal        = summary.get("hiring_signal", "Do Not Hire")
        score_breakdown_json = None
        risk_triggers_json   = None
        decision_summary     = summary.get("summary", "")
        recommendation_reason= None
        strengths_json       = json.dumps(summary.get("strengths", []))
        weaknesses_json      = json.dumps(summary.get("areas_for_improvement", []))
        major_rf_json        = None

    session.status                  = "completed"
    session.overall_score           = summary.get("overall_score", performance_score)
    session.performance_score       = performance_score
    session.trust_score             = trust_score
    session.suspicious_percentage   = suspicious_pct
    session.risk_level              = risk_level
    session.hiring_signal           = hiring_signal
    session.summary_json            = json.dumps(summary)
    # Decision Engine extended fields
    session.score_breakdown_json    = score_breakdown_json
    session.risk_triggers_json      = risk_triggers_json
    session.decision_summary        = decision_summary
    session.recommendation_reason   = recommendation_reason
    session.strengths_json          = strengths_json
    session.weaknesses_json         = weaknesses_json
    session.major_risk_factors_json = major_rf_json
    db.commit()

    logger.info(
        "[AI-INTERVIEW] Session completed — id=%d perf=%.1f trust=%.1f susp=%.1f risk=%s signal=%s",
        session.session_id,
        session.performance_score,
        session.trust_score or 0,
        session.suspicious_percentage,
        session.risk_level,
        session.hiring_signal,
    )

    # ── Generate rejection explanation if candidate is rejected ───────────────
    is_rejected = (hiring_signal == "Do Not Hire") or (risk_level == "HIGH")
    if is_rejected:
        try:
            from app.services.rejection_explanation_service import generate_rejection_explanation
            from app.models.application import Application

            _app = db.query(Application).filter(
                Application.application_id == session.application_id
            ).first()

            if _app:
                _job = db.query(Job).filter(Job.job_id == session.job_id).first() if session.job_id else None
                _required_skills = [s.strip() for s in ((_job.required_skills or "") if _job else "").split(",") if s.strip()]
                _job_desc = _job.description if _job else ""

                # Build candidate profile from session data
                _candidate_profile = f"Candidate for {session.job_title or 'the role'}."

                # Determine stage based on reason for rejection
                if risk_level == "HIGH":
                    _stage = "RISK"
                    _failure_reasons = de_result.get("risk_triggers", []) if de_result else ["High risk level detected"]
                    _score = round(suspicious_pct, 1)
                    _threshold = "LOW risk required"
                else:
                    # Performance-based rejection: use FINAL if went through full pipeline, else INTERVIEW
                    _stage = "FINAL"
                    _failure_reasons = [
                        f"Performance score: {round(performance_score, 1)}/100",
                        f"Trust score: {round(trust_score, 1)}/100",
                        f"Hiring signal: {hiring_signal}",
                    ]
                    if de_result and de_result.get("weaknesses"):
                        _failure_reasons.extend(de_result["weaknesses"][:3])
                    _score = round(performance_score, 1)
                    _threshold = "70+ required for selection"

                _eval_data = {
                    "performance_score": round(performance_score, 1),
                    "trust_score": round(trust_score, 1),
                    "suspicious_percentage": round(suspicious_pct, 1),
                    "risk_level": risk_level,
                    "hiring_signal": hiring_signal,
                }
                if de_result:
                    _eval_data["score_breakdown"] = de_result.get("score_breakdown", {})
                    _eval_data["major_risk_factors"] = de_result.get("major_risk_factors", [])

                explanation = generate_rejection_explanation(
                    stage=_stage,
                    candidate_profile=_candidate_profile,
                    resume_skills=[],
                    job_title=session.job_title or "",
                    job_description=_job_desc,
                    required_skills=_required_skills,
                    score=_score,
                    threshold=_threshold,
                    failure_reasons=_failure_reasons,
                    evaluation_data=_eval_data,
                )
                _app.rejection_explanation_json = json.dumps(explanation)
                db.commit()
                logger.info(
                    "[AI-INTERVIEW] Rejection explanation generated — application_id=%d stage=%s",
                    session.application_id, _stage,
                )
        except Exception as _exc:
            logger.warning(
                "[AI-INTERVIEW] Could not generate rejection explanation for session_id=%d: %s",
                session.session_id, _exc,
            )

    # Merge Decision Engine output into summary dict for caller convenience
    if de_result:
        summary["score_breakdown"]       = de_result["score_breakdown"]
        summary["risk_triggers"]         = de_result["risk_triggers"]
        summary["decision_summary"]      = de_result["short_decision_summary"]
        summary["recommendation_reason"] = de_result["recommendation_reason"]
        summary["strengths"]             = de_result["strengths"]
        summary["areas_for_improvement"] = de_result["weaknesses"]
        summary["major_risk_factors"]    = de_result["major_risk_factors"]
        # Override scores with Decision Engine values
        summary["performance_score"]     = performance_score
        summary["trust_score"]           = trust_score
        summary["suspicious_percentage"] = suspicious_pct
        summary["risk_level"]            = risk_level
        summary["hiring_signal"]         = hiring_signal

    return summary



# ─────────────────────────────────────────────────────────────────────────────
# POST /ai-interview/start
# ─────────────────────────────────────────────────────────────────────────────

@router.post("/start")
def start_ai_interview(
    application_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Start an AI interview session.

    Generates a full question pool (20-30 questions) via Ollama at session start.
    Returns the first question with its time_allowed_s and question_difficulty.
    """
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants can start AI interviews.")

    applicant_profile = _get_applicant_profile(db, current_user)

    application = db.query(Application).filter(
        Application.application_id == application_id
    ).first()
    if not application:
        raise HTTPException(status_code=404, detail="Application not found.")
    if application.applicant_id != applicant_profile.applicant_id:
        raise HTTPException(status_code=403, detail="This application does not belong to your account.")

    # Enforce existing ATS eligibility plus shortlist or explicit recruiter invite
    check_ai_interview_eligibility(application_id, db)

    # Return existing in-progress session
    existing = db.query(AIInterviewSession).filter(
        AIInterviewSession.application_id == application_id,
        AIInterviewSession.status == "in_progress",
    ).first()
    if existing:
        pool = _load_pool(existing)
        asked = _load_asked(existing)
        # Get the next question from pool
        next_q = None
        if pool:
            next_q = ollama_service.select_next_question(
                pool=pool,
                asked_questions=asked,
                last_score=60.0,
                question_number=existing.total_questions + 1,
                max_questions=existing.max_questions,
            )
        first_q_text = next_q["question"] if next_q else "Welcome back! Please continue your AI interview."
        time_allowed = next_q["time_allowed_s"] if next_q else 90
        difficulty   = next_q["difficulty"] if next_q else "medium"
        logger.info("[AI-INTERVIEW] Resuming session_id=%d", existing.session_id)
        return {
            "success":            True,
            "session_id":         existing.session_id,
            "question_number":    existing.total_questions + 1,
            "max_questions":      existing.max_questions,
            "first_question":     first_q_text,
            "time_allowed_s":     time_allowed,
            "question_difficulty": difficulty,
            "question_type":      next_q.get("question_type", "technical") if next_q else "technical",
            "status":             "resumed",
            "job_title":          existing.job_title,
            "candidate_name":     current_user.name,
        }

    # Load job context
    job = db.query(Job).filter(Job.job_id == application.job_id).first()
    job_title  = job.title if job else "Software Engineer"
    job_skills = job.required_skills if job else ""

    # Build resume summary
    resume_parts = []
    if applicant_profile.skills:
        resume_parts.append(f"Skills: {applicant_profile.skills}")
    if applicant_profile.experience:
        resume_parts.append(f"Experience: {applicant_profile.experience}")
    if applicant_profile.education:
        resume_parts.append(f"Education: {applicant_profile.education}")
    resume_summary = " | ".join(resume_parts) or "No resume data available."

    logger.info(
        "[AI-INTERVIEW] Starting — applicant_id=%d | app_id=%d | job='%s'",
        applicant_profile.applicant_id, application_id, job_title,
    )

    # Generate AI question pool (role-specific questions ONLY — no intros)
    ai_pool = ollama_service.generate_question_pool(
        job_title=job_title,
        skills=job_skills,
        resume_summary=resume_summary,
    )

    # Filter out any AI pool question that duplicates a mandatory question
    mandatory_texts = [q["question"] for q in MANDATORY_QUESTIONS]
    ai_pool = [
        q for q in ai_pool
        if not ollama_service._is_duplicate(q["question"], mandatory_texts, threshold=0.5)
    ]

    # Full pool = mandatory questions first, then AI-generated pool
    pool = MANDATORY_QUESTIONS + ai_pool

    # First question is always MANDATORY_QUESTIONS[0]
    first_q = MANDATORY_QUESTIONS[0]

    # Create session — first mandatory question already "asked"
    asked_json = json.dumps([first_q["question"]])
    session = AIInterviewSession(
        application_id       = application_id,
        applicant_id         = applicant_profile.applicant_id,
        job_id               = application.job_id,
        candidate_name       = current_user.name,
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
    db.commit()
    db.refresh(session)

    logger.info(
        "[AI-INTERVIEW] Session created — id=%d total_pool=%d (mandatory=%d + ai=%d) first='%s'",
        session.session_id, len(pool), len(MANDATORY_QUESTIONS), len(ai_pool),
        first_q["question"],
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
        "candidate_name":      current_user.name,
    }


# ─────────────────────────────────────────────────────────────────────────────
# POST /ai-interview/{session_id}/submit-answer
# ─────────────────────────────────────────────────────────────────────────────

@router.post("/{session_id}/submit-answer")
async def submit_answer(
    session_id: int,
    audio: UploadFile = File(...),
    # --- Core fields ---
    response_delay_ms:   int   = Form(default=0),
    answer_duration_ms:  int   = Form(default=0),
    question_text:       str   = Form(default=""),
    question_number:     int   = Form(default=1),
    question_type:       str   = Form(default="technical"),
    question_difficulty: str   = Form(default="medium"),
    time_allowed_s:      int   = Form(default=90),
    time_used_s:         int   = Form(default=0),
    time_expired:        bool  = Form(default=False),
    # --- Browser behavior ---
    tab_switch_count:    int   = Form(default=0),
    copy_paste_events:   int   = Form(default=0),
    inactivity_events:   int   = Form(default=0),
    # --- Camera signals ---
    face_visible_pct:    Optional[float] = Form(default=None),
    looking_away_events: Optional[int]   = Form(default=None),
    face_missing_events: Optional[int]   = Form(default=None),
    engagement_level:    Optional[str]   = Form(default=None),
    # --- Audio environment ---
    background_noise_level:   Optional[str]  = Form(default=None),
    multiple_voices_detected: Optional[bool] = Form(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Submit a recorded audio answer for the current question.

    Flow:
      1. Validate session + audio
      2. Transcribe audio via Whisper
      3. Analyze behavioral signals (browser + camera + audio env)
      4. Evaluate answer via Ollama (with prior context + behavioral context)
      5. Store AIInterviewAnswer
      6. If max_questions → complete session, return summary
      7. Else → select next question from pool (adaptive), return it
    """
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants can submit answers.")

    applicant_profile = _get_applicant_profile(db, current_user)
    session = _get_session_owned_by(db, session_id, applicant_profile.applicant_id)

    if session.status != "in_progress":
        raise HTTPException(
            status_code=409,
            detail=f"Session is '{session.status}'. Cannot submit more answers.",
        )

    # Audio validation
    audio_bytes = await audio.read()
    size_mb = len(audio_bytes) / (1024 * 1024)
    if size_mb > MAX_AUDIO_SIZE_MB:
        raise HTTPException(status_code=413, detail=f"Audio too large ({size_mb:.1f}MB). Max {MAX_AUDIO_SIZE_MB}MB.")
    if len(audio_bytes) < 100:
        raise HTTPException(status_code=400, detail="Audio file is empty or too small.")

    logger.info("[AI-INTERVIEW] Answer — session=%d q=%d size=%.2fMB expired=%s",
                session_id, question_number, size_mb, time_expired)

    # Transcribe
    transcript = whisper_service.transcribe_audio(
        audio_bytes, filename=audio.filename or "audio.webm"
    )

    # Save audio for audit
    audio_filepath = whisper_service.save_audio_file(
        audio_bytes, session_id, question_number, audio.filename or "audio.webm"
    )

    # Behavioral analysis
    word_count = behavior_service.compute_word_count(transcript)
    beh = behavior_service.analyze_behavior(
        transcript=transcript,
        response_delay_ms=response_delay_ms,
        answer_duration_ms=answer_duration_ms,
        tab_switch_count=tab_switch_count,
        copy_paste_events=copy_paste_events,
        inactivity_events=inactivity_events,
        face_visible_pct=face_visible_pct,
        looking_away_events=looking_away_events,
        face_missing_events=face_missing_events,
        engagement_level=engagement_level,
        background_noise_level=background_noise_level,
        multiple_voices_detected=multiple_voices_detected,
    )

    # Build evaluation context
    history = _build_history(db, session_id)
    prior_context = _build_prior_context(history)

    beh_signal_text = (
        f"Tab switches: {tab_switch_count or 0} | "
        f"Copy-paste: {copy_paste_events or 0} | "
        f"Face presence: {f'{face_visible_pct:.0f}%' if face_visible_pct is not None else 'N/A'} | "
        f"Looking away: {looking_away_events or 0} events | "
        f"Background noise: {background_noise_level or 'unknown'} | "
        f"Multiple voices: {multiple_voices_detected or False}"
    )

    # Evaluate answer
    answer_duration_s = answer_duration_ms / 1000.0 if answer_duration_ms else 0.0
    evaluation = ollama_service.evaluate_answer(
        question=question_text or "Interview question",
        transcript=transcript,
        word_count=word_count,
        answer_duration_s=answer_duration_s,
        job_title=session.job_title or "",
        skills=session.job_skills or "",
        question_number=question_number,
        max_questions=session.max_questions,
        question_type=question_type,
        question_difficulty=question_difficulty,
        time_allowed_s=time_allowed_s,
        prior_context=prior_context,
        behavioral_signals=beh_signal_text,
    )

    # Store answer
    answer_record = AIInterviewAnswer(
        session_id              = session_id,
        question_number         = question_number,
        question_text           = question_text or "No question text provided",
        question_type           = question_type,
        question_difficulty     = question_difficulty,
        time_allowed_s          = time_allowed_s,
        time_used_s             = time_used_s,
        time_expired            = time_expired,
        transcript              = transcript,
        audio_filename          = audio_filepath,
        score                   = evaluation["score"],
        confidence_score        = evaluation["confidence_score"],
        skill_match_score       = evaluation["skill_match_score"],
        clarity_score           = evaluation["clarity_score"],
        reasoning_score         = evaluation["reasoning_score"],
        consistency_score       = evaluation.get("consistency_score", 50.0),
        response_delay_ms       = response_delay_ms,
        answer_duration_ms      = answer_duration_ms,
        word_count              = word_count,
        tab_switch_count        = tab_switch_count,
        copy_paste_events       = copy_paste_events,
        inactivity_events       = inactivity_events,
        face_visible_pct        = face_visible_pct,
        looking_away_events     = looking_away_events,
        face_missing_events     = face_missing_events,
        engagement_level        = engagement_level,
        background_noise_level  = background_noise_level,
        multiple_voices_detected= multiple_voices_detected or False,
        behavior_signal_score   = beh.get("behavior_signal_score"),
        feedback                = evaluation["feedback"],
        strength                = evaluation["strength"],
        weakness                = evaluation["weakness"],
    )
    db.add(answer_record)
    session.total_questions = question_number
    db.commit()
    db.refresh(answer_record)

    logger.info("[AI-INTERVIEW] Stored — session=%d q=%d score=%.1f words=%d",
                session_id, question_number, evaluation["score"], word_count)

    # Check max questions
    if question_number >= session.max_questions:
        logger.info("[AI-INTERVIEW] Max questions (%d) reached — completing session=%d",
                    question_number, session_id)
        summary = _complete_session(db, session)
        return {
            "success":            True,
            "session_id":         session_id,
            "question_number":    question_number,
            "transcript":         transcript,
            "evaluation":         evaluation,
            "behavior_metrics":   beh,
            "interview_complete": True,
            "summary":            summary,
            "next_question":      None,
        }

    # Select next question from pool — with anti-repetition retry loop
    pool  = _load_pool(session)
    asked = _load_asked(session)

    # If this is question 1 (mandatory Q1 just answered), next must be mandatory Q2
    next_q = None
    if question_number == 1:
        # Force mandatory Q2 as next
        mandatory_q2 = MANDATORY_QUESTIONS[1]
        if not ollama_service._is_duplicate(mandatory_q2["question"], asked, threshold=0.5):
            next_q = mandatory_q2
            logger.info("[AI-INTERVIEW] Forcing mandatory Q2 after Q1")

    if next_q is None:
        # Anti-repetition: try up to 3 times, reject duplicates
        last_weakness = evaluation.get("weakness", "")
        for attempt in range(1, 4):
            candidate = ollama_service.select_next_question(
                pool=pool,
                asked_questions=asked,
                last_score=evaluation["score"],
                last_weakness=last_weakness,
                question_number=question_number + 1,
                max_questions=session.max_questions,
                job_title=session.job_title or "",
                skills=session.job_skills or "",
            )
            if candidate is None:
                break
            # Strict duplicate check before accepting
            if not ollama_service._is_duplicate(candidate["question"], asked, threshold=0.55):
                next_q = candidate
                if attempt > 1:
                    logger.info(
                        "[AI-INTERVIEW] Anti-repeat: accepted question on attempt %d for session=%d q=%d",
                        attempt, session_id, question_number + 1,
                    )
                break
            else:
                logger.warning(
                    "[AI-INTERVIEW] Anti-repeat: duplicate detected on attempt %d (session=%d) — retrying",
                    attempt, session_id,
                )
                # Remove the duplicate from pool to prevent re-selection
                pool = [q for q in pool if q["question"] != candidate["question"]]

    if next_q is None:
        # Pool truly exhausted — complete early
        logger.warning("[AI-INTERVIEW] Pool exhausted at q=%d — completing session=%d early",
                       question_number + 1, session_id)
        summary = _complete_session(db, session)
        return {
            "success":            True,
            "session_id":         session_id,
            "question_number":    question_number,
            "transcript":         transcript,
            "evaluation":         evaluation,
            "behavior_metrics":   beh,
            "interview_complete": True,
            "summary":            summary,
            "next_question":      None,
        }

    # Update asked list and (if pool was modified) persist updated pool
    asked.append(next_q["question"])
    session.questions_asked_json = json.dumps(asked)
    session.question_pool_json   = json.dumps(pool)   # persist pruned pool
    answer_record.next_question  = next_q["question"]
    db.commit()

    logger.info("[AI-INTERVIEW] Next Q%d: [%s][%s] '%s...'",
                question_number + 1, next_q["difficulty"], next_q["question_type"],
                next_q["question"][:70])

    return {
        "success":              True,
        "session_id":           session_id,
        "question_number":      question_number,
        "transcript":           transcript,
        "evaluation":           evaluation,
        "behavior_metrics":     beh,
        "interview_complete":   False,
        "next_question":        next_q["question"],
        "next_question_type":   next_q.get("question_type", "technical"),
        "next_question_difficulty": next_q.get("difficulty", "medium"),
        "next_question_time":   next_q.get("time_allowed_s", 90),
        "next_question_number": question_number + 1,
        "questions_remaining":  session.max_questions - question_number,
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

    if session.status != "in_progress":
        raise HTTPException(status_code=409, detail="Session is not active.")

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

    last_answer = (
        db.query(AIInterviewAnswer)
        .filter(AIInterviewAnswer.session_id == session_id)
        .order_by(AIInterviewAnswer.question_number.desc())
        .first()
    )

    return {
        "success":            True,
        "session_id":         session_id,
        "status":             session.status,
        "total_questions":    session.total_questions,
        "max_questions":      session.max_questions,
        "job_title":          session.job_title,
        "candidate_name":     session.candidate_name,
        "overall_score":      session.overall_score,
        "performance_score":  session.performance_score,
        "trust_score":        session.trust_score,
        "total_warnings":     session.total_warnings or 0,
        "next_question":      last_answer.next_question if last_answer else None,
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
    """Force-complete a session (candidate chose to end early)."""
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants can finish their sessions.")

    applicant_profile = _get_applicant_profile(db, current_user)
    session = _get_session_owned_by(db, session_id, applicant_profile.applicant_id)

    if session.status in {"completed", "terminated"}:
        raise HTTPException(status_code=409, detail=f"Session is already '{session.status}'.")

    summary = _complete_session(db, session)

    return {
        "success":    True,
        "session_id": session_id,
        "status":     "completed",
        "summary":    summary,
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
            "behavior_metrics":  {
                "response_delay_ms":        a.response_delay_ms,
                "answer_duration_ms":       a.answer_duration_ms,
                "word_count":               a.word_count,
                "tab_switch_count":         a.tab_switch_count,
                "copy_paste_events":        a.copy_paste_events,
                "inactivity_events":        a.inactivity_events,
                "face_visible_pct":         a.face_visible_pct,
                "looking_away_events":      a.looking_away_events,
                "face_missing_events":      a.face_missing_events,
                "background_noise_level":   a.background_noise_level,
                "multiple_voices_detected": a.multiple_voices_detected,
                "behavior_signal_score":    a.behavior_signal_score,
            },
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
        "trust_score":           session.trust_score,
        "suspicious_percentage": session.suspicious_percentage,
        "risk_level":            session.risk_level,
        "hiring_signal":         session.hiring_signal,
        "total_questions":       session.total_questions,
        "total_warnings":        session.total_warnings or 0,
        "summary":               summary,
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
                "trust_score":           s.trust_score,
                "suspicious_percentage": s.suspicious_percentage,
                "risk_level":            s.risk_level,
                "hiring_signal":         s.hiring_signal,
                "total_warnings":        s.total_warnings or 0,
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

    if risk_filter and risk_filter.upper() in {"LOW", "MEDIUM", "HIGH"}:
        query = query.filter(AIInterviewSession.risk_level == risk_filter.upper())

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
            "performance_score":        round(s.performance_score or 0, 1),
            "overall_score":            round(s.overall_score or 0, 1),
            "trust_score":              round(s.trust_score or 0, 1),
            "suspicious_percentage":    round(s.suspicious_percentage or 0, 1),
            "risk_level":               s.risk_level or "MEDIUM",
            "hiring_signal":            s.hiring_signal or "Further Review Needed",
            "total_questions":          s.total_questions or 0,
            "max_questions":            s.max_questions or 0,
            "total_warnings":           s.total_warnings or 0,
            "status":                   s.status,
            "recruiter_decision":       s.recruiter_decision,
            "created_at":               str(s.created_at),
            # AI Summary fields
            "ai_summary":               s.decision_summary or summary_data.get("summary", ""),
            "strengths":                _parse_json_list(s.strengths_json) or summary_data.get("strengths", []),
            "areas_for_improvement":    _parse_json_list(s.weaknesses_json) or summary_data.get("areas_for_improvement", []),
            "skill_validation":         summary_data.get("skill_validation", ""),
            "communication_assessment": summary_data.get("communication_assessment", ""),
            "technical_assessment":     summary_data.get("technical_assessment", ""),
            "reasoning_assessment":     summary_data.get("reasoning_assessment", ""),
            "consistency_analysis":     summary_data.get("consistency_analysis", ""),
            "suspicious_behavior_summary": summary_data.get("suspicious_behavior_summary", ""),
            "inconsistencies_detected": summary_data.get("inconsistencies_detected", []),
            "confidence_level":         summary_data.get("confidence_level", "medium"),
            "skill_assessment":         summary_data.get("skill_assessment", {}),
            # Decision Engine explainability fields
            "score_breakdown":          _parse_json_obj(s.score_breakdown_json),
            "risk_triggers":            _parse_json_list(s.risk_triggers_json),
            "decision_summary":         s.decision_summary or "",
            "recommendation_reason":    s.recommendation_reason or "",
            "major_risk_factors":       _parse_json_list(s.major_risk_factors_json),
            "has_decision_engine":      s.score_breakdown_json is not None,
        })

    # Sort
    valid_sorts = {"performance_score", "trust_score", "suspicious_percentage", "created_at", "risk_level"}
    if sort_by not in valid_sorts:
        sort_by = "performance_score"

    risk_order = {"LOW": 0, "MEDIUM": 1, "HIGH": 2}

    def sort_key(item):
        if sort_by == "risk_level":
            return risk_order.get(item.get("risk_level", "MEDIUM"), 1)
        val = item.get(sort_by, 0)
        return val if val is not None else 0

    result.sort(key=sort_key, reverse=(sort_order.lower() == "desc"))

    total = len(result)
    avg_perf  = round(sum(r["performance_score"] for r in result) / total, 1) if total else 0
    avg_trust = round(sum(r["trust_score"] for r in result) / total, 1) if total else 0
    high_risk  = sum(1 for r in result if r["risk_level"] == "HIGH")
    low_risk   = sum(1 for r in result if r["risk_level"] == "LOW")
    strong_hire = sum(1 for r in result if r["hiring_signal"] == "Strong Hire")

    return {
        "success": True,
        "total":   total,
        "stats": {
            "avg_performance_score": avg_perf,
            "avg_trust_score":       avg_trust,
            "high_risk_count":       high_risk,
            "low_risk_count":        low_risk,
            "medium_risk_count":     total - high_risk - low_risk,
            "strong_hire_count":     strong_hire,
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
    answer_details = [
        {
            "question_number": a.question_number, "question": a.question_text,
            "question_type": a.question_type, "question_difficulty": a.question_difficulty,
            "time_allowed_s": a.time_allowed_s, "time_used_s": a.time_used_s,
            "time_expired": a.time_expired, "transcript": a.transcript,
            "scores": {
                "overall": round(a.score or 0, 1), "confidence": round(a.confidence_score or 0, 1),
                "skill_match": round(a.skill_match_score or 0, 1), "clarity": round(a.clarity_score or 0, 1),
                "reasoning": round(a.reasoning_score or 0, 1), "consistency": round(a.consistency_score or 0, 1),
                "behavior": round(a.behavior_signal_score or 0, 1),
            },
            "feedback": a.feedback, "strength": a.strength, "weakness": a.weakness,
            "monitoring": {
                "tab_switches": a.tab_switch_count or 0, "copy_paste_events": a.copy_paste_events or 0,
                "inactivity_events": a.inactivity_events or 0, "face_visible_pct": a.face_visible_pct,
                "looking_away_events": a.looking_away_events or 0, "face_missing_events": a.face_missing_events or 0,
                "background_noise": a.background_noise_level, "multiple_voices": a.multiple_voices_detected or False,
            },
        }
        for a in answers
    ]
    return {
        "success": True, "session_id": session_id,
        "candidate_name": session.candidate_name, "job_title": session.job_title,
        "status": session.status, "total_questions": session.total_questions or 0,
        "total_warnings": session.total_warnings or 0,
        "performance_score": round(session.performance_score or 0, 1),
        "trust_score": round(session.trust_score or 0, 1),
        "suspicious_percentage": round(session.suspicious_percentage or 0, 1),
        "risk_level": session.risk_level or "MEDIUM",
        "hiring_signal": session.hiring_signal or "Further Review Needed",
        "score_breakdown": _parse_json_obj(session.score_breakdown_json),
        "risk_triggers": _parse_json_list(session.risk_triggers_json),
        "decision_summary": session.decision_summary or summary_data.get("summary", ""),
        "recommendation_reason": session.recommendation_reason or "",
        "strengths": _parse_json_list(session.strengths_json) or summary_data.get("strengths", []),
        "weaknesses": _parse_json_list(session.weaknesses_json) or summary_data.get("areas_for_improvement", []),
        "major_risk_factors": _parse_json_list(session.major_risk_factors_json),
        "has_decision_engine": session.score_breakdown_json is not None,
        "answers": answer_details,
        "score_trend": [{"question": a.question_number, "score": round(a.score or 0, 1)} for a in answers],
        "ollama_summary": {
            "skill_validation": summary_data.get("skill_validation", ""),
            "communication_assessment": summary_data.get("communication_assessment", ""),
            "technical_assessment": summary_data.get("technical_assessment", ""),
            "reasoning_assessment": summary_data.get("reasoning_assessment", ""),
            "consistency_analysis": summary_data.get("consistency_analysis", ""),
            "suspicious_behavior_summary": summary_data.get("suspicious_behavior_summary", ""),
            "skill_assessment": summary_data.get("skill_assessment", {}),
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
