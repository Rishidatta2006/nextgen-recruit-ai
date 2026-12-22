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
from datetime import datetime, timedelta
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
from app.models.coding_question import CodingQuestion
from app.models.coding_submission import CodingSubmission
from app.schemas.exam_schema import (
    ExamMcqSummary,
    ExamStartResponse,
    ExamSessionResponse,
    ExtendDeadlineRequest,
    ExtendDeadlineResponse,
    QuestionForExam,
    ExamSubmitRequest,
    ExamResultResponse,
)
from app.services.judge0_service import validate_coding_question_config
from app.schemas.notification_schema import ExamLogRequest
from app.services.exam_service import (
    TOTAL_EXAM_QUESTIONS,
    get_questions_for_exam,
    calculate_result,
)
from app.services.notification_service import create_notification
from app.schemas.question_schema import validate_stored_mcq_question
from app.utils.application_status import lock_application_for_update
from app.utils.security import get_current_user
from app.utils.dependencies import (
    require_role,
    verify_applicant_owns_exam,
    verify_recruiter_or_admin_exam_access,
)
from app.config.assessment_config import (
    DEFAULT_EXAM_DURATION_MINUTES,
    is_coding_assessment_enabled,
    require_legacy_monitoring_disabled,
    require_mcq_exam_enabled,
)
from app.config.ats_config import ATS_SCORE_THRESHOLD

router = APIRouter(prefix="/exam", tags=["Exam"])


def _format_utc_iso(dt: datetime | None) -> str | None:
    if dt is None:
        return None
    return dt.replace(microsecond=0).isoformat() + "Z"


def _is_deadline_elapsed(session: ExamSession, now_utc: datetime) -> bool:
    if session.expires_at is None:
        return False
    return now_utc > session.expires_at


def _expire_session_if_elapsed(db: Session, session: ExamSession, now_utc: datetime) -> bool:
    """
    If session is in_progress and its server-authoritative deadline elapsed,
    atomically transition status to expired without grading or creating results.
    """
    status_val = session.status.value if hasattr(session.status, "value") else str(session.status)
    if status_val != "in_progress" or not _is_deadline_elapsed(session, now_utc):
        return False
    updated = (
        db.query(ExamSession)
        .filter(
            ExamSession.exam_id == session.exam_id,
            ExamSession.status == ExamStatus.in_progress,
        )
        .update({"status": ExamStatus.expired, "end_time": now_utc}, synchronize_session=False)
    )
    if updated == 1:
        db.commit()
        return True
    db.rollback()
    return False


def _select_durable_coding_question_id(exam_db: Session) -> int | None:
    """Pick the lowest-ID usable coding question to bind durably to a session."""
    candidates = exam_db.query(CodingQuestion).order_by(CodingQuestion.id.asc()).all()
    for q in candidates:
        ok, _, _ = validate_coding_question_config(q)
        if ok:
            return q.id
    return None


def _build_verified_mcq_summary(db: Session, exam_id: int) -> ExamMcqSummary | None:
    """
    Build a persisted MCQ summary only when exactly one valid ExamResult row
    exists for exam_id. Preserves legitimate zero scores and omits ambiguous or
    incomplete rows without exposing answer keys.
    """
    rows = db.query(ExamResult).filter(ExamResult.exam_id == exam_id).all()
    if len(rows) != 1:
        return None
    er = rows[0]
    if (
        er.score is None
        or er.total_questions is None
        or er.total_questions <= 0
        or er.score < 0
        or er.score > er.total_questions
        or er.percentage is None
        or er.status not in ("pass", "fail")
    ):
        return None
    return ExamMcqSummary(
        score=er.score,
        total_questions=er.total_questions,
        percentage=er.percentage,
        status=er.status,
    )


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
    seen_qids: set[int] = set()
    for eq in exam_questions:
        if eq.question_id in seen_qids:
            raise HTTPException(
                status_code=503,
                detail="Assigned exam questions contain duplicates and cannot be loaded safely.",
            )
        seen_qids.add(eq.question_id)
        q = q_map.get(eq.question_id)
        if not q or validate_stored_mcq_question(q) is not None:
            raise HTTPException(
                status_code=503,
                detail="An assigned exam question is unavailable or invalid for evaluation.",
            )
        diff_val = q.difficulty_level.value if hasattr(q.difficulty_level, "value") else str(q.difficulty_level)
        type_val = q.question_type.value if hasattr(q.question_type, "value") else str(q.question_type)
        result.append(
            QuestionForExam(
                question_id=q.question_id,
                question_text=q.question_text,
                skill_tag=q.skill_tag,
                difficulty_level=diff_val,
                question_type=type_val,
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

    # Verify application existence and ownership before exposing disabled state
    from app.models.applicant import ApplicantProfile
    applicant_profile = db.query(ApplicantProfile).filter(
        ApplicantProfile.user_id == current_user.user_id
    ).first()
    app_row = db.query(Application).filter(
        Application.application_id == application_id
    ).first()
    if not app_row:
        raise HTTPException(status_code=404, detail="Application not found.")
    if not applicant_profile or applicant_profile.applicant_id != app_row.applicant_id:
        raise HTTPException(
            status_code=403,
            detail="This application does not belong to your account."
        )

    require_mcq_exam_enabled()

    # End preliminary read snapshot before acquiring canonical Application lock.
    db.rollback()
    application = lock_application_for_update(db, application_id)
    if not application:
        db.rollback()
        raise HTTPException(status_code=404, detail="Application not found.")

    applicant_profile = db.query(ApplicantProfile).filter(
        ApplicantProfile.user_id == current_user.user_id
    ).first()
    if not applicant_profile or applicant_profile.applicant_id != application.applicant_id:
        db.rollback()
        raise HTTPException(
            status_code=403,
            detail="This application does not belong to your account."
        )

    if (
        application.eligibility_status != 1
        or application.ats_score is None
        or application.ats_score < ATS_SCORE_THRESHOLD
    ):
        db.rollback()
        raise HTTPException(
            status_code=403,
            detail="Application is not eligible to start this exam.",
        )

    # Prevent duplicate sessions under the locked Application row (no schema
    # unique constraint added so authorized future retakes remain possible).
    existing_sessions = (
        db.query(ExamSession)
        .filter(ExamSession.application_id == application_id)
        .with_for_update()
        .populate_existing()
        .all()
    )
    if existing_sessions:
        existing_session = existing_sessions[-1]
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail=(
                f"An exam session already exists for this application. "
                f"Use GET /exam/session/{application_id} to resume. "
                f"Exam ID: {existing_session.exam_id}"
            )
        )

    job = db.query(Job).filter(Job.job_id == application.job_id).first()
    if not job:
        db.rollback()
        raise HTTPException(status_code=404, detail="Associated job not found.")

    raw_skills = job.required_skills or ""
    skills = [s.strip() for s in raw_skills.split(",") if s.strip()]
    job_title = job.title or ""

    selected_questions = get_questions_for_exam(
        skills, exam_db,
        applicant_id=applicant_profile.applicant_id,
        job_title=job_title,
    )
    unique_ids = {q.question_id for q in selected_questions}
    if len(selected_questions) < TOTAL_EXAM_QUESTIONS or len(unique_ids) != len(selected_questions):
        db.rollback()
        logger.warning(
            "[EXAM-ROUTE] Insufficient valid MCQ pool — found=%d unique=%d required=%d application_id=%d",
            len(selected_questions), len(unique_ids), TOTAL_EXAM_QUESTIONS, application_id,
        )
        raise HTTPException(
            status_code=503,
            detail="Insufficient valid approved MCQ questions are currently available to start this exam.",
        )

    # Select one durable usable coding question when coding is enabled (fail closed
    # so coding-required assessments cannot silently downgrade to MCQ-only).
    assigned_coding_id = _select_durable_coding_question_id(exam_db)
    if is_coding_assessment_enabled() and assigned_coding_id is None:
        db.rollback()
        logger.warning(
            "[EXAM-ROUTE] Coding enabled but no usable coding question exists (application_id=%d).",
            application_id,
        )
        raise HTTPException(
            status_code=503,
            detail="No usable coding questions are currently available to start this assessment.",
        )
    now_utc = datetime.utcnow()
    expires_at = now_utc + timedelta(minutes=DEFAULT_EXAM_DURATION_MINUTES)

    # Create ExamSession and ExamQuestion assignments in ONE atomic transaction
    exam_session = ExamSession(
        application_id=application_id,
        start_time=now_utc,
        expires_at=expires_at,
        status=ExamStatus.in_progress,
        assessment_phase="mcq",
        assigned_coding_question_id=assigned_coding_id,
        extra_time_minutes=0,
    )
    try:
        db.add(exam_session)
        db.flush()

        for q in selected_questions:
            db.add(
                ExamQuestion(
                    exam_id=exam_session.exam_id,
                    question_id=q.question_id,
                    candidate_answer=None,
                    is_correct=None,
                )
            )

        db.commit()
        db.refresh(exam_session)
    except Exception as exc:
        db.rollback()
        logger.error(
            "[EXAM-ROUTE] Failed to start exam atomically (application_id=%d, error=%s).",
            application_id,
            type(exc).__name__,
        )
        raise HTTPException(status_code=500, detail="Failed to start exam session.")

    logger.info(
        "[EXAM-ROUTE] SESSION CREATED — exam_id=%d | application_id=%d | total=%d | coding_q=%s",
        exam_session.exam_id, application_id, len(selected_questions), assigned_coding_id,
    )

    question_list = [
        QuestionForExam(
            question_id=q.question_id,
            question_text=q.question_text,
            skill_tag=q.skill_tag,
            difficulty_level=(
                q.difficulty_level.value
                if hasattr(q.difficulty_level, "value")
                else str(q.difficulty_level)
            ),
            question_type=(
                q.question_type.value
                if hasattr(q.question_type, "value")
                else str(q.question_type)
            ),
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
        assessment_phase="mcq",
        has_coding_phase=assigned_coding_id is not None,
        expires_at=_format_utc_iso(exam_session.expires_at),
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

    require_mcq_exam_enabled()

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
    phase_val = exam_session.assessment_phase or "mcq"
    has_coding = exam_session.assigned_coding_question_id is not None

    if status_val == "in_progress" and _expire_session_if_elapsed(db, exam_session, datetime.utcnow()):
        raise HTTPException(
            status_code=409,
            detail="Exam deadline has elapsed. Contact platform support for technical interruptions or accommodations.",
        )

    if status_val == "expired":
        return ExamSessionResponse(
            exam_id=exam_session.exam_id,
            application_id=application_id,
            status="expired",
            assessment_phase=phase_val,
            has_coding_phase=has_coding,
            expires_at=_format_utc_iso(exam_session.expires_at),
            total_questions=0,
            questions=[],
        )

    if status_val == "submitted" or phase_val == "completed":
        mcq_summary = _build_verified_mcq_summary(db, exam_session.exam_id)
        return ExamSessionResponse(
            exam_id=exam_session.exam_id,
            application_id=application_id,
            status="submitted",
            assessment_phase="completed",
            has_coding_phase=has_coding,
            expires_at=_format_utc_iso(exam_session.expires_at),
            total_questions=mcq_summary.total_questions if mcq_summary else 0,
            questions=[],  # No questions returned after submission
            mcq_result=mcq_summary,
        )

    if phase_val == "coding":
        mcq_summary = _build_verified_mcq_summary(db, exam_session.exam_id)
        return ExamSessionResponse(
            exam_id=exam_session.exam_id,
            application_id=application_id,
            status="in_progress",
            assessment_phase="coding",
            has_coding_phase=True,
            expires_at=_format_utc_iso(exam_session.expires_at),
            total_questions=0,
            questions=[],  # MCQ already completed; proceed to coding phase
            mcq_result=mcq_summary,
        )

    # In-progress MCQ phase — re-fetch validated assigned questions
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
        assessment_phase="mcq",
        has_coding_phase=has_coding,
        expires_at=_format_utc_iso(exam_session.expires_at),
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
    require_legacy_monitoring_disabled("Exam monitoring event logging")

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
    require_legacy_monitoring_disabled("Exam violation tracking")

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
    require_legacy_monitoring_disabled("Proctoring logs")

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

    # ── Verify existence & ownership before revealing session/activation status
    _, initial_app, _ = verify_applicant_owns_exam(exam_id, current_user, db)
    require_mcq_exam_enabled()

    app_id_val = initial_app.application_id

    # End preliminary snapshot and acquire canonical lock order:
    # Application -> ExamSession
    db.rollback()
    locked_app = lock_application_for_update(db, app_id_val)
    if not locked_app:
        db.rollback()
        raise HTTPException(status_code=404, detail="Application not found.")

    from app.models.applicant import ApplicantProfile
    caller_profile = db.query(ApplicantProfile).filter(
        ApplicantProfile.user_id == current_user.user_id
    ).first()
    if not caller_profile or caller_profile.applicant_id != locked_app.applicant_id:
        db.rollback()
        raise HTTPException(status_code=403, detail="This exam does not belong to your account.")

    exam_session = (
        db.query(ExamSession)
        .filter(ExamSession.exam_id == exam_id, ExamSession.application_id == locked_app.application_id)
        .with_for_update()
        .populate_existing()
        .first()
    )
    if not exam_session:
        db.rollback()
        raise HTTPException(status_code=404, detail="Exam session not found.")

    now_utc = datetime.utcnow()
    status_val = exam_session.status.value if hasattr(exam_session.status, "value") else str(exam_session.status)
    if status_val == "blocked":
        db.rollback()
        raise HTTPException(
            status_code=403,
            detail=f"Exam blocked due to excessive violations. {_support_contact_message()}"
        )
    if status_val == "in_progress" and _is_deadline_elapsed(exam_session, now_utc):
        exam_session.status = ExamStatus.expired
        exam_session.end_time = now_utc
        db.commit()
        raise HTTPException(
            status_code=409,
            detail="Exam deadline has elapsed. Contact platform support for technical interruptions or accommodations.",
        )
    elif status_val == "expired":
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Exam deadline has elapsed. Contact platform support for technical interruptions or accommodations.",
        )
    elif status_val != "in_progress":
        db.rollback()
        raise HTTPException(
            status_code=400,
            detail=f"Exam is already '{status_val}'. Cannot re-submit a completed exam."
        )

    phase_val = exam_session.assessment_phase or "mcq"
    if phase_val != "mcq":
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="MCQ phase has already been submitted for this exam session.",
        )

    existing_result = db.query(ExamResult).filter(ExamResult.exam_id == exam_id).first()
    if existing_result:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Exam result has already been recorded for this session."
        )

    # Fetch assigned questions and verify uniqueness before reading/grading
    exam_questions = db.query(ExamQuestion).filter(
        ExamQuestion.exam_id == exam_id
    ).all()

    if not exam_questions:
        db.rollback()
        raise HTTPException(status_code=404, detail="No questions found for this exam.")

    question_ids = [eq.question_id for eq in exam_questions]
    assigned_ids = set(question_ids)
    if len(assigned_ids) != len(question_ids):
        db.rollback()
        raise HTTPException(
            status_code=503,
            detail="Assigned exam questions contain duplicate records. Your exam was not graded or submitted.",
        )

    # Validate submitted answers belong strictly to assigned questions
    answer_map: dict[int, str] = {}
    for item in payload.answers:
        if item.question_id not in assigned_ids:
            db.rollback()
            raise HTTPException(
                status_code=400,
                detail="Submitted answer references a question that is not assigned to this exam.",
            )
        answer_map[item.question_id] = item.answer

    # Fetch and validate ALL assigned QuestionBank rows BEFORE staging any writes
    db_questions = exam_db.query(QuestionBank).filter(
        QuestionBank.question_id.in_(question_ids)
    ).all()
    q_map = {q.question_id: q for q in db_questions}

    correct_map: dict[int, str] = {}
    for qid in question_ids:
        q = q_map.get(qid)
        if q is None:
            db.rollback()
            logger.error("[EXAM-ROUTE] Missing QuestionBank row question_id=%d for exam_id=%d", qid, exam_id)
            raise HTTPException(
                status_code=503,
                detail="An assigned exam question is unavailable for evaluation. Your exam was not submitted or graded.",
            )
        if validate_stored_mcq_question(q) is not None:
            db.rollback()
            logger.error("[EXAM-ROUTE] Invalid QuestionBank row question_id=%d for exam_id=%d", qid, exam_id)
            raise HTTPException(
                status_code=503,
                detail="An assigned exam question has invalid evaluation configuration. Your exam was not submitted or graded.",
            )
        correct_map[qid] = q.correct_answer.strip().upper()

    # Score each assigned question (genuinely unanswered -> candidate_answer=None, is_correct=False)
    scored = []
    for eq in exam_questions:
        candidate_ans = answer_map.get(eq.question_id)
        correct_ans_val = correct_map[eq.question_id]
        is_correct = (candidate_ans == correct_ans_val) if candidate_ans is not None else False

        eq.candidate_answer = candidate_ans
        eq.is_correct = is_correct
        scored.append({"is_correct": is_correct})

    result_data = calculate_result(scored)
    exam_percentage = result_data["percentage"]
    application_id_val = locked_app.application_id

    # Stage result, phase transition, and neutral audit atomically.
    # If a coding question is assigned, advance assessment_phase -> 'coding'
    # and KEEP ExamSession.status = in_progress (do not prematurely close!).
    has_coding_phase = exam_session.assigned_coding_question_id is not None
    next_phase = "coding" if has_coding_phase else "completed"
    next_status = ExamStatus.in_progress if has_coding_phase else ExamStatus.submitted
    next_end_time = None if has_coding_phase else now_utc
    audit_decision = "mcq_submitted" if has_coding_phase else "exam_submitted"
    audit_reason = (
        f"MCQ completed ({result_data['score']}/{result_data['total_questions']}); advancing to coding phase."
        if has_coding_phase
        else f"Exam completed ({result_data['score']}/{result_data['total_questions']}); awaiting recruiter review."
    )

    exam_result = ExamResult(
        exam_id=exam_id,
        score=result_data["score"],
        total_questions=result_data["total_questions"],
        percentage=exam_percentage,
        status=result_data["status"],
        shortlisted=False,
        submitted_at=now_utc,
    )
    db.add(exam_result)

    transitioned = (
        db.query(ExamSession)
        .filter(
            ExamSession.exam_id == exam_id,
            ExamSession.status == ExamStatus.in_progress,
            ExamSession.assessment_phase == "mcq",
        )
        .update(
            {
                "status": next_status,
                "assessment_phase": next_phase,
                "end_time": next_end_time,
            },
            synchronize_session=False,
        )
    )
    if transitioned != 1:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Exam session state changed concurrently and could not be submitted.",
        )

    audit = AuditLog(
        application_id=application_id_val,
        decision=audit_decision,
        reason=audit_reason,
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

    # Neutral post-commit notification (no automatic shortlist or rejection claim)
    notif_msg = (
        f"MCQ phase submitted for Application ID: {application_id_val}. Proceed to the coding phase."
        if has_coding_phase
        else (
            f"Your exam submission for Application ID: {application_id_val} has been recorded "
            f"(Score: {exam_percentage:.1f}%). It is awaiting recruiter review."
        )
    )
    create_notification(current_user.user_id, notif_msg, db)

    return ExamResultResponse(
        exam_id=exam_id,
        score=result_data["score"],
        total_questions=result_data["total_questions"],
        percentage=result_data["percentage"],
        status=result_data["status"],
        shortlisted=False,
        assessment_phase=next_phase,
        message=(
            "MCQ phase submitted. Proceed to the coding phase."
            if has_coding_phase
            else "Exam submitted and awaiting recruiter review."
        ),
    )


# ── GET /exam/sessions (superadmin-only read-only lifecycle listing) ─────────

@router.get("/sessions")
def list_exam_sessions_for_admin(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("superadmin")),
):
    """
    Superadmin-only read-only listing of assessment sessions for deadline
    extension and accommodation management. Excludes private accommodation
    reasons, answer keys, and candidate surveillance fields.
    """
    _ = current_user
    sessions = db.query(ExamSession).order_by(ExamSession.exam_id.desc()).all()
    return {
        "success": True,
        "data": [
            {
                "exam_id": s.exam_id,
                "application_id": s.application_id,
                "status": s.status.value if hasattr(s.status, "value") else str(s.status),
                "assessment_phase": s.assessment_phase or "mcq",
                "has_coding_phase": s.assigned_coding_question_id is not None,
                "expires_at": _format_utc_iso(s.expires_at),
                "extra_time_minutes": s.extra_time_minutes or 0,
            }
            for s in sessions
        ],
    }


# ── POST /exam/{exam_id}/extend-deadline (accommodations / interruptions) ────

@router.post("/{exam_id}/extend-deadline", response_model=ExtendDeadlineResponse)
def extend_exam_deadline(
    exam_id: int,
    payload: ExtendDeadlineRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("superadmin")),
):
    """
    Superadmin-only recovery for technical interruptions and accessibility
    accommodations. Extends expires_at under canonical Application -> ExamSession
    locking without altering scores, decisions, or monitoring state.
    Never reopens completed/submitted or blocked sessions.
    """
    _ = current_user
    initial = db.query(ExamSession).filter(ExamSession.exam_id == exam_id).first()
    if not initial:
        raise HTTPException(status_code=404, detail="Exam session not found.")

    app_id = initial.application_id
    db.rollback()

    locked_app = lock_application_for_update(db, app_id)
    if not locked_app:
        db.rollback()
        raise HTTPException(status_code=404, detail="Application not found.")

    session = (
        db.query(ExamSession)
        .filter(ExamSession.exam_id == exam_id, ExamSession.application_id == locked_app.application_id)
        .with_for_update()
        .populate_existing()
        .first()
    )
    if not session:
        db.rollback()
        raise HTTPException(status_code=404, detail="Exam session not found.")

    status_val = session.status.value if hasattr(session.status, "value") else str(session.status)
    phase_val = session.assessment_phase or "mcq"
    if status_val in ("submitted", "blocked") or phase_val == "completed":
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail=f"Cannot extend deadline for a session with status='{status_val}' and phase='{phase_val}'.",
        )

    # Guard against reopening an expired session that already holds final coding evidence
    if db.query(CodingSubmission).filter(CodingSubmission.exam_id == exam_id).first():
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Cannot reopen an exam session that already has a recorded coding submission.",
        )

    now_utc = datetime.utcnow()
    base_time = session.expires_at if (session.expires_at and session.expires_at > now_utc) else now_utc
    new_expires_at = base_time + timedelta(minutes=payload.minutes)

    session.expires_at = new_expires_at
    if payload.is_accommodation:
        session.extra_time_minutes = (session.extra_time_minutes or 0) + payload.minutes
    if status_val == "expired":
        session.status = ExamStatus.in_progress
        session.end_time = None

    audit = AuditLog(
        application_id=locked_app.application_id,
        decision="exam_deadline_extended",
        reason=f"Extended by {payload.minutes}m (accommodation={payload.is_accommodation}): {payload.reason}",
        timestamp=now_utc,
    )
    db.add(audit)

    try:
        db.commit()
        db.refresh(session)
    except Exception:
        db.rollback()
        logger.error("[EXAM-ROUTE] Failed to extend deadline for exam_id=%d", exam_id)
        raise HTTPException(status_code=500, detail="Failed to extend exam deadline.")

    return ExtendDeadlineResponse(
        exam_id=session.exam_id,
        status=session.status.value if hasattr(session.status, "value") else str(session.status),
        assessment_phase=session.assessment_phase or "mcq",
        expires_at=_format_utc_iso(session.expires_at) or "",
        extra_time_minutes=session.extra_time_minutes or 0,
        message=f"Deadline extended by {payload.minutes} minutes.",
    )
