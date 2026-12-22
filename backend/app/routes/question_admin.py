"""
routes/question_admin.py
------------------------
MCQ Question Bank administration endpoints (stored in exam_db.question_bank).

Interim policy (Step 8B-1.2):
  - Superadmins: create (starts pending), list all (including historical rows),
    and approve valid pending MCQ questions.
  - Recruiters: submit validated MCQ questions for pending review only
    (single-process in-memory rate limit applied).
  - Applicants: denied on all operations.
  - Hard deletion is disabled (HTTP 409 for existing records) because
    hiring_db.exam_questions references exam_db.question_bank logically without
    cross-database foreign keys or atomic transactions.

Note: Dedicated non-application question audit logging, archival/versioning,
and distributed rate limiting remain deferred pending schema/infra work.
"""

import logging
from typing import List

from fastapi import APIRouter, Depends, HTTPException, Path, Request
from sqlalchemy.orm import Session

from app.exam_database import get_exam_db
from app.models.question_bank import QuestionBank, ValidationStatus
from app.models.user import User
from app.schemas.question_schema import (
    QuestionCreate,
    QuestionOut,
    validate_stored_mcq_question,
)
from app.utils.rate_limit import rate_limit_check
from app.utils.security import get_current_user

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/admin/questions", tags=["Admin - Questions"])

RECRUITER_QUESTION_SUBMIT_LIMIT = 20
RECRUITER_QUESTION_SUBMIT_WINDOW_SECONDS = 60


def _serialize_question_out(question: QuestionBank) -> QuestionOut:
    return QuestionOut.model_validate(question, from_attributes=True)


@router.post("", response_model=QuestionOut)
def add_question(
    request: Request,
    payload: QuestionCreate,
    exam_db: Session = Depends(get_exam_db),
    current_user: User = Depends(get_current_user),
):
    """
    Submit a validated MCQ question to exam_db.question_bank.

    Recruiters and superadmins may submit. Server always assigns
    validation_status='pending' and created_by from the authenticated user.
    Recruiter submissions are subject to a conservative single-process
    in-memory rate limit (not distributed).
    """
    caller_role = current_user.role
    caller_user_id = int(current_user.user_id)
    if caller_role not in ("superadmin", "recruiter"):
        raise HTTPException(status_code=403, detail="Access denied")

    if caller_role == "recruiter":
        rate_limit_check(
            request,
            limit=RECRUITER_QUESTION_SUBMIT_LIMIT,
            window=RECRUITER_QUESTION_SUBMIT_WINDOW_SECONDS,
            resource=f"mcq-submit:{caller_user_id}",
        )

    question = QuestionBank(
        question_text=payload.question_text,
        skill_tag=payload.skill_tag,
        topic=payload.topic,
        difficulty_level=payload.difficulty_level.value,
        question_type=payload.question_type.value,
        option_a=payload.option_a,
        option_b=payload.option_b,
        option_c=payload.option_c,
        option_d=payload.option_d,
        correct_answer=payload.correct_answer,
        validation_status=ValidationStatus.pending.value,
        created_by=caller_user_id,
    )

    try:
        exam_db.add(question)
        exam_db.flush()
        # Load DB-generated created_at before committing to avoid post-commit refresh errors.
        exam_db.refresh(question, attribute_names=["created_at"])
        response_model = _serialize_question_out(question)
        exam_db.commit()
    except Exception as exc:
        exam_db.rollback()
        logger.error(
            "[QUESTION-ADMIN] Failed to create question (user_id=%s, role=%s, error=%s).",
            caller_user_id,
            caller_role,
            type(exc).__name__,
        )
        raise HTTPException(status_code=500, detail="Failed to create question.")

    return response_model


@router.get("", response_model=List[QuestionOut])
def list_questions(
    exam_db: Session = Depends(get_exam_db),
    current_user: User = Depends(get_current_user),
):
    """
    List all questions in exam_db.question_bank ordered deterministically by
    question_id ascending. Superadmin only.

    Includes historical records even if they would fail new creation rules so
    administrators retain visibility without silent omission.
    """
    if current_user.role != "superadmin":
        raise HTTPException(status_code=403, detail="Access denied")

    return (
        exam_db.query(QuestionBank)
        .order_by(QuestionBank.question_id.asc())
        .all()
    )


@router.put("/{question_id}/approve", response_model=QuestionOut)
def approve_question(
    question_id: int = Path(..., ge=1),
    exam_db: Session = Depends(get_exam_db),
    current_user: User = Depends(get_current_user),
):
    """
    Approve a valid pending MCQ question (validation_status pending -> approved).
    Superadmin only.

    Acquires a row lock on the target question in exam_db, requires pending
    status, and revalidates stored MCQ content before approving.
    Content is immutable via current API routes; durable question versioning
    and database-level immutability remain deferred.
    """
    if current_user.role != "superadmin":
        raise HTTPException(status_code=403, detail="Only superadmin can approve questions")

    # End any preliminary snapshot on exam_db before locking.
    exam_db.rollback()

    question = (
        exam_db.query(QuestionBank)
        .filter(QuestionBank.question_id == question_id)
        .with_for_update()
        .populate_existing()
        .first()
    )

    if not question:
        exam_db.rollback()
        raise HTTPException(status_code=404, detail="Question not found")

    raw_status = question.validation_status
    status_val = raw_status.value if hasattr(raw_status, "value") else raw_status
    if status_val != ValidationStatus.pending.value:
        exam_db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Only pending questions can be approved.",
        )

    validation_error = validate_stored_mcq_question(question)
    if validation_error is not None:
        exam_db.rollback()
        raise HTTPException(
            status_code=409,
            detail=validation_error,
        )

    try:
        question.validation_status = ValidationStatus.approved.value
        exam_db.flush()
        response_model = _serialize_question_out(question)
        exam_db.commit()
    except Exception as exc:
        exam_db.rollback()
        logger.error(
            "[QUESTION-ADMIN] Failed to approve question_id=%s (%s).",
            question_id,
            type(exc).__name__,
        )
        raise HTTPException(status_code=500, detail="Failed to approve question.")

    return response_model


@router.delete("/{question_id}")
def delete_question(
    question_id: int = Path(..., ge=1),
    exam_db: Session = Depends(get_exam_db),
    current_user: User = Depends(get_current_user),
):
    """
    Interim deletion protection: physical deletion is disabled for all existing
    MCQ questions (HTTP 409) until safe archival or versioning is supported,
    because hiring_db.exam_questions references question_bank without
    cross-database foreign keys or atomic transactions.

    Superadmin only (authorization runs before existence lookup).
    """
    if current_user.role != "superadmin":
        raise HTTPException(status_code=403, detail="Only superadmin can delete questions")

    exists = (
        exam_db.query(QuestionBank.question_id)
        .filter(QuestionBank.question_id == question_id)
        .first()
    )
    if not exists:
        raise HTTPException(status_code=404, detail="Question not found")

    raise HTTPException(
        status_code=409,
        detail=(
            "Question deletion is currently disabled until safe archival or versioning "
            "is supported, because examination records reference questions across "
            "databases without foreign-key enforcement."
        ),
    )
