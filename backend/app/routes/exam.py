"""
routes/exam.py
--------------
Exam module:
  POST /exam/start/{application_id}   — start a new exam session
  GET  /exam/session/{application_id} — resume / check an existing session
  POST /exam/submit/{exam_id}         — submit answers and get result
  POST /exam/log                      — proctor log event
  GET  /exam/logs/{exam_id}           — recruiter / admin view proctoring logs
"""

import json
import logging
import os
from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)


def _support_contact_message() -> str:
    support_email = os.getenv("SUPPORT_EMAIL", "").strip()
    return f"Contact {support_email}" if support_email else "Contact platform support"

from app.database import get_db
from app.exam_database import get_exam_db
from app.models.user import User
from app.models.application import Application
from app.models.job import Job
from app.models.exam import ExamSession, ExamStatus
from app.models.exam_question import ExamQuestion
from app.models.result import ExamResult
from app.models.audit_log import AuditLog
from app.models.exam_log import ExamLog
from app.models.question_bank import QuestionBank
from app.schemas.exam_schema import (
    ExamStartResponse,
    ExamSessionResponse,
    QuestionForExam,
    ExamSubmitRequest,
    ExamResultResponse,
)
from app.schemas.notification_schema import ExamLogRequest
from app.services.exam_service import get_questions_for_exam, calculate_result
from app.services.notification_service import create_notification
from app.utils.security import get_current_user
from app.utils.dependencies import (
    check_ats_eligibility,
    verify_applicant_owns_exam,
    verify_recruiter_or_admin_exam_access,
)
from app.config.ats_config import (
    SHORTLIST_ATS_THRESHOLD,
    SHORTLIST_EXAM_THRESHOLD,
)

router = APIRouter(prefix="/exam", tags=["Exam"])


# ── Helper: rebuild question list from stored exam_questions ─────────────────

def _build_question_list_from_session(
    exam_id: int, db: Session, exam_db: Session
) -> list[QuestionForExam]:
    """
    Re-fetch the question objects for a stored exam session.
    Used by both the start endpoint (after creation) and the GET /session endpoint.
    """
    exam_questions = db.query(ExamQuestion).filter(
        ExamQuestion.exam_id == exam_id
    ).all()

    if not exam_questions:
        return []

    question_ids = [eq.question_id for eq in exam_questions]
    db_questions = exam_db.query(QuestionBank).filter(
        QuestionBank.question_id.in_(question_ids)
    ).all()

    q_map = {q.question_id: q for q in db_questions}

    result = []
    for eq in exam_questions:
        q = q_map.get(eq.question_id)
        if q:
            result.append(
                QuestionForExam(
                    question_id=q.question_id,
                    question_text=q.question_text,
                    skill_tag=q.skill_tag,
                    difficulty_level=q.difficulty_level.value,
                    question_type=q.question_type.value,
                    option_a=q.option_a,
                    option_b=q.option_b,
                    option_c=q.option_c,
                    option_d=q.option_d,
                )
            )
    return result


# ── POST /exam/start/{application_id} ────────────────────────────────────────

@router.post("/start/{application_id}", response_model=ExamStartResponse)
def start_exam(
    application_id: int,
    db: Session = Depends(get_db),
    exam_db: Session = Depends(get_exam_db),
    current_user: User = Depends(get_current_user),
):
    """
    Applicant starts an exam for a given application.
    - ATS eligibility enforced via check_ats_eligibility()
    - Fetches job required_skills
    - Randomly selects 2 easy + 4 medium + 2 hard questions from question_bank
    - Creates exam_session and exam_questions records
    - Blocks duplicate attempts (one per application)
    """
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants can start exams.")

    # Enforce ATS eligibility for all users — no bypasses
    application = check_ats_eligibility(application_id, db)

    logger.info(
        "[EXAM-ROUTE] ATS CHECK PASSED — application_id=%d | ats_score=%.2f%% | "
        "eligibility_status=%d | user_id=%d",
        application_id,
        application.ats_score or 0.0,
        application.eligibility_status,
        current_user.user_id,
    )

    # ── Verify this application belongs to the current user ────────────────────
    from app.models.applicant import ApplicantProfile
    applicant_profile = db.query(ApplicantProfile).filter(
        ApplicantProfile.user_id == current_user.user_id
    ).first()

    if not applicant_profile or applicant_profile.applicant_id != application.applicant_id:
        raise HTTPException(
            status_code=403,
            detail="This application does not belong to your account."
        )

    logger.info(
        "[EXAM-ROUTE] APPLICANT CONFIRMED — applicant_id=%d | application_id=%d",
        applicant_profile.applicant_id, application_id,
    )

    # ── Prevent duplicate exam sessions ─────────────────────────────────
    existing_session = db.query(ExamSession).filter(
        ExamSession.application_id == application_id
    ).first()

    if existing_session:
        logger.warning(
            "[EXAM-ROUTE] DUPLICATE SESSION BLOCKED — applicant_id=%d | "
            "application_id=%d | existing_exam_id=%d",
            applicant_profile.applicant_id, application_id, existing_session.exam_id,
        )
        raise HTTPException(
            status_code=409,
            detail=(
                f"An exam session already exists for this application. "
                f"Use GET /exam/session/{application_id} to resume. "
                f"Exam ID: {existing_session.exam_id}"
            )
        )

    # ── Fetch job & required skills ─────────────────────────────────────
    job = db.query(Job).filter(Job.job_id == application.job_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Associated job not found.")

    raw_skills = job.required_skills or ""
    skills = [s.strip() for s in raw_skills.split(",") if s.strip()]
    job_title = job.title or ""

    logger.info(
        "[EXAM-ROUTE] JOB SKILLS — job_id=%d | title='%s' | required_skills=%s | applicant_id=%d",
        job.job_id, job_title, skills, applicant_profile.applicant_id,
    )

    # NOTE: We no longer raise 400 for empty skills — exam_service v2 handles
    # synonym expansion + role-based fallback + any-approved fallback gracefully.
    if not skills:
        logger.warning(
            "[EXAM-ROUTE] No required_skills on job_id=%d title='%s' — using role-based fallback",
            job.job_id, job_title,
        )

    # ── Select random questions from examdatabase (DB-driven, NOT static array) ──
    logger.info(
        "[EXAM-ROUTE] STARTING DB QUESTION SELECTION v2 — source=examdatabase | "
        "applicant_id=%d | skills=%s | job_title='%s'",
        applicant_profile.applicant_id, skills, job_title,
    )
    selected_questions = get_questions_for_exam(
        skills, exam_db,
        applicant_id=applicant_profile.applicant_id,
        job_title=job_title,
    )

    if not selected_questions:
        logger.error(
            "[EXAM-ROUTE] EMPTY QUESTION POOL (all tiers failed) — applicant_id=%d | skills=%s "
            "job_title='%s' — examdatabase.question_bank has NO approved questions at all!",
            applicant_profile.applicant_id, skills, job_title,
        )
        raise HTTPException(
            status_code=404,
            detail=(
                "No exam questions are available yet. "
                "Please ask an administrator to run the question bank seed script."
            )
        )

    # ── Create exam session (ONCE per application — no regeneration on refresh) ──
    exam_session = ExamSession(application_id=application_id)
    db.add(exam_session)
    db.commit()
    db.refresh(exam_session)

    logger.info(
        "[EXAM-ROUTE] SESSION CREATED — exam_id=%d | application_id=%d | applicant_id=%d",
        exam_session.exam_id, application_id, applicant_profile.applicant_id,
    )

    # ── Persist question assignments (saved ONCE, never regenerated) ──────────
    for q in selected_questions:
        eq = ExamQuestion(
            exam_id=exam_session.exam_id,
            question_id=q.question_id,
            candidate_answer=None,
            is_correct=None,
        )
        db.add(eq)
    db.commit()

    logger.info(
        "[EXAM-ROUTE] QUESTIONS STORED — exam_id=%d | question_ids=%s | applicant_id=%d",
        exam_session.exam_id,
        [q.question_id for q in selected_questions],
        applicant_profile.applicant_id,
    )

    # ── Build response (correct_answer never exposed) ─────────────────────────
    question_list = [
        QuestionForExam(
            question_id=q.question_id,
            question_text=q.question_text,
            skill_tag=q.skill_tag,
            difficulty_level=q.difficulty_level.value,
            question_type=q.question_type.value,
            option_a=q.option_a,
            option_b=q.option_b,
            option_c=q.option_c,
            option_d=q.option_d,
        )
        for q in selected_questions
    ]

    return ExamStartResponse(
        exam_id=exam_session.exam_id,
        application_id=application_id,
        total_questions=len(question_list),
        questions=question_list,
    )


# ── GET /exam/session/{application_id} ───────────────────────────────────────

@router.get("/session/{application_id}", response_model=ExamSessionResponse)
def get_exam_session(
    application_id: int,
    db: Session = Depends(get_db),
    exam_db: Session = Depends(get_exam_db),
    current_user: User = Depends(get_current_user),
):
    """
    [NEW] Resume or inspect an existing exam session.
    - Returns full question list if status is in_progress
    - Returns summary (no questions) if already submitted
    - Returns 404 if no session exists — frontend should call POST /start/
    This prevents the duplicate-session confusion when the page refreshes.
    """
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants can view exam sessions.")

    # Verify ownership
    from app.models.applicant import ApplicantProfile
    applicant_profile = db.query(ApplicantProfile).filter(
        ApplicantProfile.user_id == current_user.user_id
    ).first()

    application = db.query(Application).filter(
        Application.application_id == application_id
    ).first()

    if not application:
        raise HTTPException(status_code=404, detail="Application not found.")

    if not applicant_profile or applicant_profile.applicant_id != application.applicant_id:
        raise HTTPException(
            status_code=403,
            detail="This application does not belong to your account."
        )

    exam_session = db.query(ExamSession).filter(
        ExamSession.application_id == application_id
    ).first()

    if not exam_session:
        raise HTTPException(
            status_code=404,
            detail=(
                "No exam session found for this application. "
                "Use POST /exam/start/{application_id} to begin."
            )
        )

    # If submitted, return result summary instead of questions
    status_val = exam_session.status.value if hasattr(exam_session.status, "value") else str(exam_session.status)

    if status_val == "submitted":
        exam_result = db.query(ExamResult).filter(
            ExamResult.exam_id == exam_session.exam_id
        ).first()
        return ExamSessionResponse(
            exam_id=exam_session.exam_id,
            application_id=application_id,
            status="submitted",
            total_questions=exam_result.total_questions if exam_result else 0,
            questions=[],  # No questions returned after submission
        )

    # In-progress — re-fetch question list from DB (NO regeneration — same questions every time)
    logger.info(
        "[EXAM-ROUTE] SESSION RESUMED — exam_id=%d | application_id=%d | "
        "user_id=%d | source=exam_questions_table (DB, not regenerated)",
        exam_session.exam_id, application_id, current_user.user_id,
    )
    question_list = _build_question_list_from_session(exam_session.exam_id, db, exam_db)

    return ExamSessionResponse(
        exam_id=exam_session.exam_id,
        application_id=application_id,
        status="in_progress",
        total_questions=len(question_list),
        questions=question_list,
    )


# ── UTILITIES ─────────────────────────────────────────────────────────────────

def check_violation_limit(
    exam_id: int,
    user_id: int,
    db: Session,
    commit: bool = True,
    notify: bool = True,
) -> bool:
    """Checks if an exam has hit 5 violations. If so, conditionally blocks the exam."""
    violation_count = db.query(ExamLog).filter(
        ExamLog.exam_id == exam_id,
        ExamLog.violation_flag == True
    ).count()

    if violation_count >= 5:
        updated = (
            db.query(ExamSession)
            .filter(
                ExamSession.exam_id == exam_id,
                ExamSession.status == ExamStatus.in_progress,
            )
            .update({"status": ExamStatus.blocked}, synchronize_session=False)
        )
        if updated != 1:
            return False

        if commit:
            db.commit()

        if notify and commit:
            try:
                from app.models.notification import Notification
                new_notif = Notification(
                    user_id=user_id,
                    message=f"Your exam has been blocked due to excessive violations. {_support_contact_message()}"
                )
                db.add(new_notif)
                db.commit()
            except Exception:
                db.rollback()
        return True
    return False


# ── POST /exam/log ────────────────────────────────────────────────────────────

@router.post("/log")
def log_exam_event(
    payload: ExamLogRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Used by frontend to log proctoring events during an exam (webcam/mic/browser).
    Auto-triggers strike system. Returns warning detail in response.
    """
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants can log exam events.")

    verify_applicant_owns_exam(payload.exam_session_id, current_user, db)

    try:
        log_time = datetime.fromisoformat(payload.timestamp.replace("Z", "+00:00"))
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid timestamp format. Use ISO 8601.")

    # Serialize status check, log insert, and optional block transition on ExamSession.
    # Note: MySQL InnoDB enforces FOR UPDATE; SQLite ignores it.
    session_obj = (
        db.query(ExamSession)
        .filter(ExamSession.exam_id == payload.exam_session_id)
        .with_for_update()
        .populate_existing()
        .first()
    )
    if not session_obj:
        raise HTTPException(status_code=404, detail="Exam session not found.")

    status_val = session_obj.status.value if hasattr(session_obj.status, "value") else str(session_obj.status)
    if status_val != "in_progress":
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail=f"Cannot record exam events for a closed assessment (status='{status_val}').",
        )

    # Determine if it is a critical violation
    critical_events = {
        "NO_FACE", "MULTIPLE_FACES", "MOBILE_DETECTED",
        "AUDIO_DETECTED", "MULTIPLE_VOICES_SUSPECTED",
        "TAB_SWITCH", "FULLSCREEN_EXIT"
    }
    is_violation = payload.event_type.upper() in critical_events

    # Human-readable reason map for applicant-facing display
    REASON_MAP = {
        "NO_FACE":                    "Face not detected in camera frame",
        "MULTIPLE_FACES":             "Multiple faces detected in camera view",
        "MOBILE_DETECTED":            "Mobile device detected in camera view",
        "AUDIO_DETECTED":             "Suspicious background audio detected",
        "MULTIPLE_VOICES_SUSPECTED":  "Multiple voices detected in audio",
        "TAB_SWITCH":                 "Tab switch or window focus lost",
        "FULLSCREEN_EXIT":            "Fullscreen mode was exited",
    }
    warning_reason = REASON_MAP.get(payload.event_type.upper(), payload.event_type)

    # Compute current warning count for this exam (before this log)
    current_count = db.query(ExamLog).filter(
        ExamLog.exam_id == payload.exam_session_id,
        ExamLog.violation_flag == True,
    ).count()
    new_warning_count = (current_count + 1) if is_violation else current_count

    # Determine action
    action = "terminated" if new_warning_count >= 5 else ("warning" if is_violation else "logged")

    new_log = ExamLog(
        exam_id=payload.exam_session_id,
        event_type=payload.event_type,
        timestamp=log_time,
        log_metadata=payload.metadata,
        violation_flag=is_violation,
        warning_count=new_warning_count if is_violation else None,
        warning_reason=warning_reason if is_violation else None,
        action_taken=action if is_violation else None,
        context="exam",
    )
    db.add(new_log)

    is_blocked = False
    if is_violation and new_warning_count >= 5:
        updated = (
            db.query(ExamSession)
            .filter(
                ExamSession.exam_id == payload.exam_session_id,
                ExamSession.status == ExamStatus.in_progress,
            )
            .update({"status": ExamStatus.blocked}, synchronize_session=False)
        )
        if updated != 1:
            db.rollback()
            raise HTTPException(
                status_code=409,
                detail="Cannot record exam events because the assessment was finalized concurrently.",
            )
        is_blocked = True

    try:
        db.commit()
    except Exception:
        db.rollback()
        logger.error("[EXAM-ROUTE] Failed to commit exam event for exam_id=%d", payload.exam_session_id)
        raise HTTPException(status_code=500, detail="Failed to record exam event.")

    if is_blocked:
        try:
            from app.models.notification import Notification
            db.add(Notification(
                user_id=current_user.user_id,
                message=f"Your exam has been blocked due to excessive violations. {_support_contact_message()}",
            ))
            db.commit()
        except Exception:
            db.rollback()

    return {
        "message":        "Event logged successfully",
        "is_violation":   is_violation,
        "warning_count":  new_warning_count,
        "warning_reason": warning_reason if is_violation else None,
        "violation_type": payload.event_type if is_violation else None,
        "action_taken":   action,
        "is_blocked":     is_blocked,
        "remaining_warnings": max(0, 5 - new_warning_count) if is_violation else None,
    }

# ── GET /exam/violations/{exam_id} ────────────────────────────────────────────

@router.get("/violations/{exam_id}")
def get_exam_violations(
    exam_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Fetches the current number of flagged violations for an exam."""
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants can fetch this.")

    session_obj, _, _ = verify_applicant_owns_exam(exam_id, current_user, db)

    count = db.query(ExamLog).filter(
        ExamLog.exam_id == exam_id,
        ExamLog.violation_flag == True
    ).count()

    is_blocked = (session_obj.status == ExamStatus.blocked) if session_obj else False

    return {
        "total_violations": count,
        "is_blocked": is_blocked
    }


# ── GET /exam/logs/{exam_id} ──────────────────────────────────────────────────

@router.get("/logs/{exam_id}")
def get_exam_logs(
    exam_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Recruiters or Admins view proctoring logs for a specific exam.
    """
    if current_user.role not in ["recruiter", "superadmin"]:
        raise HTTPException(status_code=403, detail="Access denied.")

    verify_recruiter_or_admin_exam_access(exam_id, current_user, db)

    logs = db.query(ExamLog).filter(ExamLog.exam_id == exam_id).all()
    return logs


# ── POST /exam/submit/{exam_id} ───────────────────────────────────────────────

@router.post("/submit/{exam_id}", response_model=ExamResultResponse)
def submit_exam(
    exam_id: int,
    payload: ExamSubmitRequest,
    db: Session = Depends(get_db),
    exam_db: Session = Depends(get_exam_db),
    current_user: User = Depends(get_current_user),
):
    """
    Applicant submits answers for an exam.
    - Validates exam exists and is in_progress
    - Looks up correct answers from examdatabase
    - Marks each answer correct/incorrect
    - Saves result to results table
    - Automatically shortlists if ATS >= 60 AND exam% >= 70
    - Locks exam after submission (cannot re-submit)
    """
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants can submit exams.")

    # ── Verify existence & ownership before revealing session status ──────────
    _, application, _ = verify_applicant_owns_exam(exam_id, current_user, db)

    # ── Lock and reload ExamSession for atomic finalization ───────────────────
    exam_session = (
        db.query(ExamSession)
        .filter(ExamSession.exam_id == exam_id)
        .with_for_update()
        .populate_existing()
        .first()
    )
    if not exam_session:
        db.rollback()
        raise HTTPException(status_code=404, detail="Exam session not found.")

    status_val = exam_session.status.value if hasattr(exam_session.status, "value") else str(exam_session.status)
    if status_val == "blocked":
        db.rollback()
        raise HTTPException(
            status_code=403,
            detail=f"Exam blocked due to excessive violations. {_support_contact_message()}"
        )
    elif status_val != "in_progress":
        db.rollback()
        raise HTTPException(
            status_code=400,
            detail=f"Exam is already '{status_val}'. Cannot re-submit a completed exam."
        )

    existing_result = db.query(ExamResult).filter(ExamResult.exam_id == exam_id).first()
    if existing_result:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Exam result has already been recorded for this session."
        )

    # ── Fetch assigned questions ──────────────────────────────────────────────
    exam_questions = db.query(ExamQuestion).filter(
        ExamQuestion.exam_id == exam_id
    ).all()

    if not exam_questions:
        db.rollback()
        raise HTTPException(status_code=404, detail="No questions found for this exam.")

    # ── Build answer lookup: question_id → submitted answer ──────────────────
    answer_map = {item.question_id: item.answer.upper() for item in payload.answers}

    # ── Fetch correct answers from examdatabase ───────────────────────────────
    question_ids = [eq.question_id for eq in exam_questions]
    db_questions = exam_db.query(QuestionBank).filter(
        QuestionBank.question_id.in_(question_ids)
    ).all()
    correct_map = {q.question_id: (q.correct_answer or "").upper() for q in db_questions}

    # ── Score each question (staged in same transaction — no partial commit) ──
    scored = []
    for eq in exam_questions:
        candidate_ans = answer_map.get(eq.question_id, "")
        correct_ans_val = correct_map.get(eq.question_id, "")
        is_correct = (candidate_ans == correct_ans_val) if candidate_ans else False

        eq.candidate_answer = candidate_ans if candidate_ans else None
        eq.is_correct = is_correct
        scored.append({"is_correct": is_correct})

    # ── Calculate result ──────────────────────────────────────────────────────
    result_data = calculate_result(scored)

    # ── Shortlisting logic ────────────────────────────────────────────────────
    ats_score = application.ats_score if application else 0.0
    exam_percentage = result_data["percentage"]
    application_id_val = exam_session.application_id

    is_shortlisted = (
        ats_score >= SHORTLIST_ATS_THRESHOLD
        and exam_percentage >= SHORTLIST_EXAM_THRESHOLD
    )

    # ── Stage result, conditional lock transition, and audit atomically ───────
    now_utc = datetime.utcnow()
    exam_result = ExamResult(
        exam_id=exam_id,
        score=result_data["score"],
        total_questions=result_data["total_questions"],
        percentage=result_data["percentage"],
        status=result_data["status"],
        shortlisted=is_shortlisted,
        submitted_at=now_utc,
    )
    db.add(exam_result)

    transitioned = (
        db.query(ExamSession)
        .filter(
            ExamSession.exam_id == exam_id,
            ExamSession.status == ExamStatus.in_progress,
        )
        .update(
            {"status": ExamStatus.submitted, "end_time": now_utc},
            synchronize_session=False,
        )
    )
    if transitioned != 1:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Exam session state changed concurrently and could not be submitted.",
        )

    shortlist_label = "shortlisted" if is_shortlisted else "not_shortlisted"
    audit = AuditLog(
        application_id=application_id_val,
        decision=shortlist_label,
        reason=f"ATS: {ats_score:.1f}%, Exam: {exam_percentage:.1f}%",
        timestamp=now_utc,
    )
    db.add(audit)

    try:
        db.commit()
    except Exception:
        db.rollback()
        logger.error("[EXAM-ROUTE] Failed to commit exam submission for exam_id=%d", exam_id)
        raise HTTPException(status_code=500, detail="Failed to submit exam.")

    db.refresh(exam_result)

    # Notifications (after commit only)
    if is_shortlisted:
        create_notification(
            current_user.user_id,
            (
                f"Congratulations! You have been shortlisted for the position "
                f"(Application ID: {application_id_val}). "
                f"A recruiter will contact you soon."
            ),
            db
        )
    elif result_data["status"] == "pass":
        create_notification(
            current_user.user_id,
            (
                f"You passed the exam for Application ID: {application_id_val}. "
                f"Score: {exam_percentage:.1f}%. Please wait for recruiter review."
            ),
            db
        )
    else:
        create_notification(
            current_user.user_id,
            (
                f"You did not pass the exam for Application ID: {application_id_val}. "
                f"Score: {exam_percentage:.1f}%. Keep improving and try other openings!"
            ),
            db
        )
        # ── Generate rejection explanation on exam fail ────────────────
        try:
            from app.services.rejection_explanation_service import generate_rejection_explanation
            import json as _json

            _job = db.query(Job).filter(Job.job_id == application.job_id).first()
            _required_skills = [s.strip() for s in (_job.required_skills or "").split(",") if s.strip()] if _job else []
            _job_title = _job.title if _job else "the applied role"

            from app.models.applicant import ApplicantProfile
            _profile = db.query(ApplicantProfile).filter(
                ApplicantProfile.applicant_id == application.applicant_id
            ).first()
            _resume_skills = [s.strip() for s in (_profile.skills or "").split(",") if s.strip()] if _profile else []
            _candidate_profile = ""
            if _profile:
                _parts = []
                if _profile.skills: _parts.append(f"Skills: {_profile.skills}")
                if _profile.experience: _parts.append(f"Experience: {_profile.experience}")
                if _profile.education: _parts.append(f"Education: {_profile.education}")
                _candidate_profile = " | ".join(_parts)

            explanation = generate_rejection_explanation(
                stage="EXAM",
                candidate_profile=_candidate_profile,
                resume_skills=_resume_skills,
                job_title=_job_title,
                job_description=_job.description if _job else "",
                required_skills=_required_skills,
                score=round(exam_percentage, 1),
                threshold=SHORTLIST_EXAM_THRESHOLD,
                failure_reasons=[
                    f"Exam score {exam_percentage:.1f}% is below the required {SHORTLIST_EXAM_THRESHOLD}% threshold",
                    f"Total questions: {result_data['total_questions']}, correct: {result_data['score']}",
                ],
                evaluation_data={
                    "score": result_data["score"],
                    "total_questions": result_data["total_questions"],
                    "percentage": exam_percentage,
                    "status": result_data["status"],
                },
            )
            application.rejection_explanation_json = _json.dumps(explanation)
            db.commit()
            logger.info(
                "[EXAM-ROUTE] Rejection explanation generated for application_id=%d",
                application_id_val,
            )
        except Exception as _exc:
            db.rollback()
            logger.warning(
                "[EXAM-ROUTE] Could not generate rejection explanation: %s", type(_exc).__name__
            )

    return ExamResultResponse(
        exam_id=exam_id,
        score=result_data["score"],
        total_questions=result_data["total_questions"],
        percentage=result_data["percentage"],
        status=result_data["status"],
        shortlisted=is_shortlisted,
        message=None,
    )
