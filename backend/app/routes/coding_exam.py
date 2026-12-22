"""
routes/coding_exam.py
---------------------
Standalone coding exam endpoints (legacy prefix /coding-exam).

Step 9B-1.1 hardening:
  - Default-disabled server-side activation guard (ASSESSMENT_CODING_ENABLED).
  - Removes cross-account behavioral metric lookup (previously passed user_id as
    exam_id) and all behavioral penalties / deductions.
  - Validates question config (hidden test cases, time_limit, allowed_languages)
    and requested language before invoking Judge0.
  - Returns HTTP 503 without persisting a submission or grade when no usable
    question exists or when code evaluation fails technically.
  - Valid grades represent verified test correctness on a 0–100 scale only;
    unsupported component columns (efficiency/quality/ai/behavior/final) are
    explicitly stored as NULL.
  - Historical/incomplete rows without reconciled test-count evidence return
    score=None with score_basis='unavailable'.
"""

import logging
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import update
from sqlalchemy.orm import Session
from sqlalchemy.sql import func

from app.config.assessment_config import require_coding_assessment_enabled
from app.database import get_db
from app.exam_database import get_exam_db
from app.models.coding_question import CodingQuestion
from app.models.coding_submission import CodingStatus, CodingSubmission
from app.models.user import User
from app.schemas.coding_schema import CodeSubmissionOut, CodeSubmit, CodingQuestionPublic
from app.services.judge0_service import (
    submit_code_judge0,
    validate_coding_question_config,
    validate_requested_language,
)
from app.utils.dependencies import verify_recruiter_or_admin_exam_access
from app.utils.security import get_current_user

router = APIRouter(prefix="/coding-exam", tags=["Coding Exam"])
logger = logging.getLogger(__name__)


def _sanitize_hidden_test_results(results: list) -> list:
    """
    Strip execution outputs (stdout/stderr/compile_output) from confidential
    hidden test case results so candidates cannot probe hidden inputs or
    expected outputs while preserving pass/fail status, timing, and memory.
    """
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


def _serialize_submission_out(
    sub: CodingSubmission,
    *,
    test_results: Optional[list] = None,
    override_message: Optional[str] = None,
) -> CodeSubmissionOut:
    raw_status = sub.status.value if hasattr(sub.status, "value") else str(sub.status)
    status_enum = sub.status if isinstance(sub.status, CodingStatus) else CodingStatus(raw_status)

    verified = False
    if raw_status not in ("error", "evaluating"):
        if (
            sub.passed_tests is not None
            and sub.total_tests is not None
            and sub.total_tests > 0
            and sub.score is not None
        ):
            expected_pct = round((sub.passed_tests / sub.total_tests) * 100.0, 2)
            if abs(float(sub.score) - expected_pct) <= 0.1:
                verified = True

    if verified:
        score_val: Optional[float] = round(float(sub.score), 2)
        passed_val: Optional[int] = sub.passed_tests
        total_val: Optional[int] = sub.total_tests
        score_basis = "verified_test_correctness"
        msg = override_message
    else:
        score_val = None
        passed_val = None
        total_val = None
        score_basis = "unavailable"
        msg = (
            override_message
            or "Verified test-correctness score is unavailable for this historical or incomplete record."
        )

    return CodeSubmissionOut(
        id=sub.id,
        user_id=sub.user_id,
        question_id=sub.question_id,
        code=sub.code,
        language=sub.language,
        status=status_enum,
        score=score_val,
        passed_tests=passed_val,
        total_tests=total_val,
        score_basis=score_basis,
        execution_time=sub.execution_time,
        memory_used=sub.memory_used,
        created_at=sub.created_at,
        test_results=test_results,
        message=msg,
    )


@router.get("/question", response_model=CodingQuestionPublic)
def get_assigned_coding_question(
    exam_db: Session = Depends(get_exam_db),
    current_user: User = Depends(get_current_user),
):
    """
    Fetch a usable coding question using the applicant-safe CodingQuestionPublic
    schema (excludes hidden_test_cases, legacy language CSV, and created_at).
    Returns HTTP 503 when disabled or when no usable coding question exists.
    """
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants can fetch coding exams.")

    require_coding_assessment_enabled()

    candidates = exam_db.query(CodingQuestion).order_by(func.rand()).all()
    selected = None
    selected_cfg = None
    for q in candidates:
        ok, cfg, _ = validate_coding_question_config(q)
        if ok and cfg is not None:
            selected = q
            selected_cfg = cfg
            break

    if selected is None or selected_cfg is None:
        raise HTTPException(
            status_code=503,
            detail="No usable coding questions are currently available for evaluation.",
        )

    return CodingQuestionPublic(
        id=selected.id,
        title=selected.title,
        description=selected.description,
        difficulty=(
            selected.difficulty.value
            if hasattr(selected.difficulty, "value")
            else str(selected.difficulty)
        ),
        allowed_languages=selected_cfg["allowed_languages"],
        input_format=selected.input_format,
        output_format=selected.output_format,
        constraints=selected.constraints,
        sample_input=selected.sample_input,
        sample_output=selected.sample_output,
        time_limit=selected_cfg["time_limit"],
        question_number=1,
        total_questions=1,
    )


@router.post("/submit", response_model=CodeSubmissionOut)
async def submit_coding_exam(
    payload: CodeSubmit,
    db: Session = Depends(get_db),
    exam_db: Session = Depends(get_exam_db),
    current_user: User = Depends(get_current_user),
):
    """
    Submit standalone code for verified hidden-test-case evaluation only.
    Does not read or write behavioral metrics and never applies penalties.
    Returns HTTP 503 without persisting a submission on technical or
    configuration errors.
    """
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants can submit code.")

    require_coding_assessment_enabled()

    question = exam_db.query(CodingQuestion).filter(CodingQuestion.id == payload.question_id).first()
    if not question:
        raise HTTPException(status_code=404, detail="Coding question not found.")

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

    eval_result = await submit_code_judge0(
        code=payload.code,
        language=lang_norm,
        test_cases=cfg["test_cases"],
        time_limit=cfg["time_limit"],
    )

    eval_status = eval_result.get("status")
    if eval_status not in ("passed", "partial", "failed", "compile_error", "runtime_error"):
        # Fail closed: never create a failed/passing submission or misleading grade
        # when evaluation infrastructure or responses are unavailable.
        raise HTTPException(
            status_code=503,
            detail=eval_result.get("error")
            or "Code evaluation is temporarily unavailable. Your submission was not graded or recorded.",
        )

    passed_tests = eval_result["passed_tests"]
    total_tests = eval_result["total_tests"]
    verified_score = eval_result["score_percentage"]
    db_status = CodingStatus.passed if eval_status == "passed" else CodingStatus.failed

    sub = CodingSubmission(
        user_id=current_user.user_id,
        question_id=payload.question_id,
        code=payload.code,
        language=lang_norm,
        status=db_status,
        score=verified_score,
        passed_tests=passed_tests,
        total_tests=total_tests,
        execution_time=eval_result.get("total_time"),
        memory_used=eval_result.get("max_memory"),
        # Unsupported components explicitly stored as NULL (no fabricated 0.0 defaults)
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
        # transaction because the existing ORM model defines Python-side
        # default=0.0 (no DB migration in Step 9B-1.1).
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
        db.commit()
        db.refresh(sub)
    except Exception as exc:
        db.rollback()
        logger.error(
            "[LEGACY-CODING] Failed to persist submission (user_id=%d, question_id=%d, error=%s).",
            current_user.user_id,
            payload.question_id,
            type(exc).__name__,
        )
        raise HTTPException(status_code=500, detail="Failed to record coding submission.")

    logger.info(
        "[LEGACY-CODING] Submission recorded — user_id=%d | question_id=%d | score=%.2f | status=%s",
        current_user.user_id,
        payload.question_id,
        verified_score,
        eval_status,
    )

    return _serialize_submission_out(
        sub,
        test_results=_sanitize_hidden_test_results(eval_result.get("results", [])),
        override_message=_status_message(eval_status, passed_tests, total_tests),
    )


@router.get("/submission/{id}", response_model=CodeSubmissionOut)
def get_submission_result(
    id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    sub = db.query(CodingSubmission).filter(CodingSubmission.id == id).first()
    if not sub:
        raise HTTPException(status_code=404, detail="Submission not found")

    if current_user.role == "superadmin":
        return _serialize_submission_out(sub)

    if current_user.role == "applicant":
        if sub.user_id != current_user.user_id:
            raise HTTPException(status_code=403, detail="Not authorized to view this submission")
        return _serialize_submission_out(sub)

    if current_user.role == "recruiter":
        if sub.exam_id is None:
            raise HTTPException(
                status_code=403,
                detail="Not authorized to view standalone coding submissions.",
            )
        verify_recruiter_or_admin_exam_access(sub.exam_id, current_user, db)
        return _serialize_submission_out(sub)

    raise HTTPException(status_code=403, detail="Not authorized to view this submission")
