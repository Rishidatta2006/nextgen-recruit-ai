"""
routes/exam_coding_routes.py
-----------------------------
Integrated coding exam endpoints — all under /exam prefix.

Step 9B-2.1 minimal lifecycle completion:
  - Uses durable ExamSession.assigned_coding_question_id (no separate table):
    once bound to an exam, refresh/resume always fetches that exact question
    even if the question pool changes later; missing/invalid bound questions
    fail closed with HTTP 503 (never silently swapped).
  - Enforces phase transitions via ExamSession.assessment_phase:
      * 'mcq' with assigned ExamQuestion rows -> HTTP 409 until MCQ completes
      * 'coding' (or direct coding-only session with zero ExamQuestion rows) -> permitted
      * 'completed' or non-in_progress status -> HTTP 409 (403 if blocked)
  - Enforces server-authoritative ExamSession.expires_at deadline (transitions
    to expired without auto-grading or fake scores; recoverable via superadmin
    POST /exam/{exam_id}/extend-deadline).
  - Finalizes the entire assessment (assessment_phase='completed',
    status=submitted, end_time=now_utc, neutral AuditLog) ONLY when valid
    evaluation evidence is persisted. Technical errors leave the session
    in_progress in the coding phase with zero DB writes.
"""

import logging
import os
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import update
from sqlalchemy.orm import Session

from app.config.assessment_config import require_coding_assessment_enabled
from app.database import get_db
from app.exam_database import get_exam_db
from app.models.applicant import ApplicantProfile
from app.models.audit_log import AuditLog
from app.models.coding_question import CodingQuestion
from app.models.coding_submission import CodingStatus, CodingSubmission
from app.models.exam import ExamSession, ExamStatus
from app.models.exam_question import ExamQuestion
from app.models.user import User
from app.schemas.coding_schema import (
    CodingQuestionPublic,
    ExamCodeSubmitRequest,
    ExamCodeSubmitResponse,
    NextQuestionResponse,
    RunCodeRequest,
    RunCodeResponse,
)
from app.services.judge0_service import (
    run_code_judge0,
    submit_code_judge0,
    validate_coding_question_config,
    validate_requested_language,
)
from app.utils.application_status import lock_application_for_update
from app.utils.dependencies import verify_applicant_owns_exam
from app.utils.rate_limit import rate_limit_check
from app.utils.security import get_current_user

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/exam", tags=["Integrated Coding Exam"])


def _sanitize_hidden_test_results(results: list) -> list:
    """Strip stdout/stderr/compile_output from hidden test case results."""
    return [
        {
            "id": r.get("id"),
            "passed": bool(r.get("passed")),
            "status": r.get("status"),
            "time": r.get("time"),
            "memory": r.get("memory"),
        }
        for r in (results or [])
    ]


def _status_message(eval_status: str, passed: int, total: int) -> str:
    if eval_status == "passed":
        return f"All {total} test cases passed."
    if eval_status == "partial":
        return f"{passed} of {total} test cases passed."
    if eval_status == "compile_error":
        return "Compilation error during evaluation."
    if eval_status == "runtime_error":
        return "Runtime error during evaluation."
    return f"{passed} of {total} test cases passed."


def _is_deadline_elapsed(session: ExamSession, now_utc: datetime) -> bool:
    return session.expires_at is not None and now_utc > session.expires_at


def _require_active_coding_session(
    db: Session,
    session: ExamSession,
    *,
    now_utc: datetime | None = None,
    already_locked: bool = False,
    allow_expired_if_ontime: bool = False,
) -> None:
    """
    Validate status, server-authoritative deadline, and coding phase eligibility.
    If deadline elapsed while in_progress, expires the session atomically
    without creating any grade or submission.
    """
    now = now_utc or datetime.utcnow()
    status_val = session.status.value if hasattr(session.status, "value") else str(session.status)

    if status_val == "blocked":
        if already_locked:
            db.rollback()
        support_email = os.getenv("SUPPORT_EMAIL", "").strip()
        contact = f"Contact {support_email}" if support_email else "Contact platform support"
        raise HTTPException(
            status_code=403,
            detail=f"Exam blocked due to excessive violations. {contact}",
        )

    if status_val == "in_progress" and _is_deadline_elapsed(session, now):
        if already_locked:
            session.status = ExamStatus.expired
            session.end_time = now
            db.commit()
        else:
            updated = (
                db.query(ExamSession)
                .filter(
                    ExamSession.exam_id == session.exam_id,
                    ExamSession.status == ExamStatus.in_progress,
                )
                .update({"status": ExamStatus.expired, "end_time": now}, synchronize_session=False)
            )
            if updated == 1:
                db.commit()
            else:
                db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Exam deadline has elapsed. Contact platform support for technical interruptions or accommodations.",
        )

    if status_val != "in_progress":
        can_finalize_ontime_expired = (
            allow_expired_if_ontime
            and status_val == "expired"
            and now_utc is not None
            and not _is_deadline_elapsed(session, now)
        )
        if not can_finalize_ontime_expired:
            if already_locked:
                db.rollback()
            raise HTTPException(
                status_code=409,
                detail=f"Exam session is closed (status='{status_val}'). Coding actions are not permitted.",
            )

    phase_val = session.assessment_phase or "mcq"
    if phase_val == "completed":
        if already_locked:
            db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Assessment is already completed. Coding actions are not permitted.",
        )

    if phase_val == "mcq":
        mcq_count = db.query(ExamQuestion).filter(ExamQuestion.exam_id == session.exam_id).count()
        if mcq_count > 0:
            if already_locked:
                db.rollback()
            raise HTTPException(
                status_code=409,
                detail="Complete the MCQ phase before accessing the coding phase.",
            )


def _select_lowest_usable_coding_question(
    exam_db: Session,
) -> tuple[CodingQuestion | None, dict | None]:
    candidates = exam_db.query(CodingQuestion).order_by(CodingQuestion.id.asc()).all()
    for q in candidates:
        ok, cfg, _ = validate_coding_question_config(q)
        if ok and cfg is not None:
            return q, cfg
    return None, None


def _resolve_durable_coding_assignment(
    db: Session,
    exam_db: Session,
    session: ExamSession,
    *,
    persist_if_missing: bool = False,
) -> tuple[CodingQuestion | None, dict | None]:
    """
    Resolve the single durable coding question bound to session.

    - If assigned_coding_question_id is already set, ONLY that exact question
      is accepted. Missing or malformed bound questions raise HTTP 503 rather
      than silently swapping to another question.
    - If unset (legacy/coding-only test session), selects the lowest-ID usable
      question and optionally persists the binding once onto ExamSession.
    """
    if session.assigned_coding_question_id is not None:
        bound_id = session.assigned_coding_question_id
        q = exam_db.query(CodingQuestion).filter(CodingQuestion.id == bound_id).first()
        if not q:
            raise HTTPException(
                status_code=503,
                detail="The assigned coding question is unavailable for evaluation.",
            )
        ok, cfg, err = validate_coding_question_config(q)
        if not ok or cfg is None:
            raise HTTPException(
                status_code=503,
                detail=err or "The assigned coding question is not properly configured.",
            )
        return q, cfg

    q, cfg = _select_lowest_usable_coding_question(exam_db)
    if q is None or cfg is None:
        return None, None

    if persist_if_missing:
        updated = (
            db.query(ExamSession)
            .filter(
                ExamSession.exam_id == session.exam_id,
                ExamSession.assigned_coding_question_id.is_(None),
            )
            .update({"assigned_coding_question_id": q.id}, synchronize_session=False)
        )
        if updated == 1:
            db.commit()
            db.refresh(session)
        else:
            db.rollback()
            db.refresh(session)
            if session.assigned_coding_question_id is not None:
                return _resolve_durable_coding_assignment(db, exam_db, session, persist_if_missing=False)

    return q, cfg


def _get_coding_question_for_exam(
    exam_id: int,
    db: Session,
    exam_db: Session,
    session: ExamSession,
) -> tuple[bool, CodingQuestion | None, dict | None]:
    existing = db.query(CodingSubmission).filter(
        CodingSubmission.exam_id == exam_id
    ).first()
    if existing:
        return True, None, None

    q, cfg = _resolve_durable_coding_assignment(db, exam_db, session, persist_if_missing=True)
    return False, q, cfg


def _lock_and_verify_active_session(
    db: Session,
    exam_id: int,
    application_id: int,
    user_id: int,
    *,
    effective_now_utc: datetime | None = None,
) -> ExamSession:
    """
    Acquire canonical Application -> ExamSession row locks, verify applicant
    ownership, active status, deadline, and coding phase eligibility.
    """
    db.rollback()
    locked_app = lock_application_for_update(db, application_id)
    if not locked_app:
        db.rollback()
        raise HTTPException(status_code=404, detail="Application not found.")

    caller_profile = db.query(ApplicantProfile).filter(
        ApplicantProfile.user_id == user_id
    ).first()
    if not caller_profile or caller_profile.applicant_id != locked_app.applicant_id:
        db.rollback()
        raise HTTPException(status_code=403, detail="This exam does not belong to your account.")

    locked_session = (
        db.query(ExamSession)
        .filter(
            ExamSession.exam_id == exam_id,
            ExamSession.application_id == locked_app.application_id,
        )
        .with_for_update()
        .populate_existing()
        .first()
    )
    if not locked_session:
        db.rollback()
        raise HTTPException(status_code=404, detail="Exam session not found.")

    _require_active_coding_session(
        db,
        locked_session,
        now_utc=effective_now_utc,
        already_locked=True,
        allow_expired_if_ontime=(effective_now_utc is not None),
    )
    return locked_session


# ─────────────────────────────────────────────────────────────────────────────
# GET /exam/{exam_id}/next-question
# ─────────────────────────────────────────────────────────────────────────────

@router.get("/{exam_id}/next-question", response_model=CodingQuestionPublic)
def get_next_coding_question(
    exam_id: int,
    db: Session = Depends(get_db),
    exam_db: Session = Depends(get_exam_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants can fetch exam questions.")

    session, _, _ = verify_applicant_owns_exam(exam_id, current_user, db)
    require_coding_assessment_enabled()
    _require_active_coding_session(db, session)

    already_done, question, cfg = _get_coding_question_for_exam(exam_id, db, exam_db, session)
    if already_done:
        raise HTTPException(
            status_code=404,
            detail="No more coding questions for this exam. Coding phase complete.",
        )
    if question is None or cfg is None:
        raise HTTPException(
            status_code=503,
            detail="No usable coding questions are currently available for evaluation.",
        )

    return CodingQuestionPublic(
        id=question.id,
        title=question.title,
        description=question.description,
        difficulty=(
            question.difficulty.value
            if hasattr(question.difficulty, "value")
            else str(question.difficulty)
        ),
        allowed_languages=cfg["allowed_languages"],
        input_format=question.input_format,
        output_format=question.output_format,
        constraints=question.constraints,
        sample_input=question.sample_input,
        sample_output=question.sample_output,
        time_limit=cfg["time_limit"],
        question_number=1,
        total_questions=1,
    )


# ─────────────────────────────────────────────────────────────────────────────
# POST /exam/run-code
# ─────────────────────────────────────────────────────────────────────────────

@router.post("/run-code", response_model=RunCodeResponse)
async def run_exam_code(
    request: Request,
    payload: RunCodeRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants can run code.")

    session, _, _ = verify_applicant_owns_exam(payload.exam_id, current_user, db)
    require_coding_assessment_enabled()
    _require_active_coding_session(db, session)

    rate_limit_check(
        request,
        limit=20,
        window=60,
        resource=f"run-code:{current_user.user_id}",
    )

    result = await run_code_judge0(
        code=payload.code,
        language=payload.language,
        stdin=payload.custom_input or "",
    )

    return RunCodeResponse(
        stdout=result.get("stdout"),
        stderr=result.get("stderr"),
        compile_output=result.get("compile_output"),
        execution_time=result.get("execution_time"),
        status=result.get("status", "error"),
        status_description=result.get("status_description"),
    )


# ─────────────────────────────────────────────────────────────────────────────
# POST /exam/submit-code
# ─────────────────────────────────────────────────────────────────────────────

@router.post("/submit-code", response_model=ExamCodeSubmitResponse)
async def submit_exam_code(
    payload: ExamCodeSubmitRequest,
    db: Session = Depends(get_db),
    exam_db: Session = Depends(get_exam_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants can submit code.")

    session, initial_app, _ = verify_applicant_owns_exam(payload.exam_id, current_user, db)
    require_coding_assessment_enabled()
    _require_active_coding_session(db, session)

    app_id = initial_app.application_id

    existing = db.query(CodingSubmission).filter(
        CodingSubmission.exam_id == payload.exam_id
    ).first()
    if existing:
        raise HTTPException(
            status_code=409,
            detail="You have already submitted code for this exam.",
        )

    question = exam_db.query(CodingQuestion).filter(
        CodingQuestion.id == payload.question_id
    ).first()
    if not question:
        raise HTTPException(status_code=404, detail="Coding question not found.")

    assigned_q, assigned_cfg = _resolve_durable_coding_assignment(
        db, exam_db, session, persist_if_missing=False
    )
    if assigned_q is not None and question.id != assigned_q.id:
        raise HTTPException(
            status_code=400,
            detail="Submitted coding question is not assigned to this exam session.",
        )

    if assigned_q is not None and assigned_cfg is not None:
        cfg = assigned_cfg
    else:
        cfg_ok, cfg, cfg_err = validate_coding_question_config(question)
        if not cfg_ok or cfg is None:
            raise HTTPException(
                status_code=503,
                detail=cfg_err or "This coding question is not properly configured for evaluation.",
            )

    lang_ok, lang_norm, lang_err = validate_requested_language(
        payload.language, cfg["allowed_languages"]
    )
    if not lang_ok or lang_norm is None:
        raise HTTPException(status_code=400, detail=lang_err or "Unsupported programming language.")

    # Capture receipt time BEFORE external Judge0 I/O so evaluation latency near
    # the deadline never unfairly expires an on-time submission.
    submission_received_utc = datetime.utcnow()

    # Release preliminary snapshot before external Judge0 I/O
    db.rollback()

    eval_result = await submit_code_judge0(
        code=payload.code,
        language=lang_norm,
        test_cases=cfg["test_cases"],
        time_limit=cfg["time_limit"],
    )

    eval_status = eval_result.get("status")
    if eval_status not in ("passed", "partial", "failed", "compile_error", "runtime_error"):
        # Recoverable technical failure: zero DB writes; coding phase stays open
        base_err = eval_result.get("error") or (
            "Code evaluation is temporarily unavailable. Your submission was not graded or recorded."
        )
        raise HTTPException(
            status_code=503,
            detail=f"{base_err} If your deadline was affected, contact platform support for an extension.",
        )

    # Re-acquire canonical Application -> ExamSession locks and revalidate state
    # against the on-time submission receipt timestamp.
    locked_session = _lock_and_verify_active_session(
        db,
        payload.exam_id,
        app_id,
        current_user.user_id,
        effective_now_utc=submission_received_utc,
    )

    if (
        locked_session.assigned_coding_question_id is not None
        and locked_session.assigned_coding_question_id != payload.question_id
    ):
        db.rollback()
        raise HTTPException(
            status_code=400,
            detail="Submitted coding question does not match the assigned question for this exam.",
        )

    duplicate_after = (
        db.query(CodingSubmission)
        .filter(CodingSubmission.exam_id == payload.exam_id)
        .first()
    )
    if duplicate_after:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="You have already submitted code for this exam.",
        )

    now_utc = datetime.utcnow()
    passed_tests = eval_result["passed_tests"]
    total_tests = eval_result["total_tests"]
    verified_score = eval_result["score_percentage"]
    db_status = CodingStatus.passed if eval_status == "passed" else CodingStatus.failed

    sub = CodingSubmission(
        user_id=current_user.user_id,
        question_id=payload.question_id,
        exam_id=payload.exam_id,
        question_number=1,
        code=payload.code,
        language=lang_norm,
        status=db_status,
        score=verified_score,
        execution_time=eval_result.get("total_time"),
        memory_used=eval_result.get("max_memory"),
        passed_tests=passed_tests,
        total_tests=total_tests,
        efficiency_score=None,
        quality_score=None,
        ai_score=None,
        behavior_score=None,
        final_score=None,
        ai_review_summary=None,
        rank=None,
    )

    try:
        db.add(sub)
        db.flush()
        # Explicitly NULL out unsupported component columns inside the same
        # transaction because the existing ORM model defines Python-side default=0.0.
        db.execute(
            update(CodingSubmission)
            .where(CodingSubmission.id == sub.id)
            .values(
                efficiency_score=None,
                quality_score=None,
                ai_score=None,
                behavior_score=None,
                final_score=None,
                ai_review_summary=None,
                rank=None,
            )
        )

        # Finalize the entire assessment atomically once valid coding evidence is saved.
        if locked_session.assigned_coding_question_id is None:
            locked_session.assigned_coding_question_id = payload.question_id
        locked_session.assessment_phase = "completed"
        locked_session.status = ExamStatus.submitted
        locked_session.end_time = now_utc

        db.add(
            AuditLog(
                application_id=app_id,
                decision="assessment_completed",
                reason=f"Coding phase submitted ({passed_tests}/{total_tests} tests passed); awaiting recruiter review.",
                timestamp=now_utc,
            )
        )
        db.commit()
        db.refresh(sub)
    except Exception as exc:
        db.rollback()
        logger.error(
            "[EXAM-CODING] Failed to finalize coding submission (exam_id=%d, question_id=%d, error=%s).",
            payload.exam_id,
            payload.question_id,
            type(exc).__name__,
        )
        raise HTTPException(status_code=500, detail="Failed to record coding submission.")

    logger.info(
        "[EXAM-CODING] Assessment completed — exam_id=%d | question_id=%d | score=%.2f | status=%s",
        payload.exam_id,
        payload.question_id,
        verified_score,
        eval_status,
    )

    return ExamCodeSubmitResponse(
        submission_id=sub.id,
        passed_tests=passed_tests,
        total_tests=total_tests,
        score=verified_score,
        status=eval_status,
        execution_time=eval_result.get("total_time"),
        has_next_question=False,
        message=_status_message(eval_status, passed_tests, total_tests),
        test_results=_sanitize_hidden_test_results(eval_result.get("results", [])),
        error_kind=None,
    )


# ─────────────────────────────────────────────────────────────────────────────
# POST /exam/{exam_id}/next
# ─────────────────────────────────────────────────────────────────────────────

@router.post("/{exam_id}/next", response_model=NextQuestionResponse)
def advance_to_next_question(
    exam_id: int,
    db: Session = Depends(get_db),
    exam_db: Session = Depends(get_exam_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants can advance exam questions.")

    session, _, _ = verify_applicant_owns_exam(exam_id, current_user, db)
    require_coding_assessment_enabled()
    _require_active_coding_session(db, session)

    already_done, question, cfg = _get_coding_question_for_exam(exam_id, db, exam_db, session)
    if already_done:
        return NextQuestionResponse(
            has_next=False,
            message="Coding exam complete. All questions answered.",
            question=None,
        )
    if question is None or cfg is None:
        raise HTTPException(
            status_code=503,
            detail="No usable coding questions are currently available for evaluation.",
        )

    return NextQuestionResponse(
        has_next=True,
        message="Next question loaded.",
        question=CodingQuestionPublic(
            id=question.id,
            title=question.title,
            description=question.description,
            difficulty=(
                question.difficulty.value
                if hasattr(question.difficulty, "value")
                else str(question.difficulty)
            ),
            allowed_languages=cfg["allowed_languages"],
            input_format=question.input_format,
            output_format=question.output_format,
            constraints=question.constraints,
            sample_input=question.sample_input,
            sample_output=question.sample_output,
            time_limit=cfg["time_limit"],
            question_number=1,
            total_questions=1,
        ),
    )
