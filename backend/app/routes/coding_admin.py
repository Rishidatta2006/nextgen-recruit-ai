"""
routes/coding_admin.py
----------------------
Superadmin coding question administration endpoints (exam_db.coding_questions).

Interim policy (Step 8B-1.3):
  - Superadmins only (database-backed role verification before resource lookup).
  - Create validated coding questions (now persists allowed_languages alongside
    legacy language CSV; single-process in-memory rate limit applied).
  - List (deterministic id ASC) and retrieve coding questions including
    confidential hidden_test_cases (superadmin only; legacy malformed rows
    remain visible).
  - Hard deletion and content-changing edits are temporarily disabled
    (HTTP 409 for existing records, HTTP 404 for missing records) because
    hiring_db.coding_submissions references exam_db.coding_questions logically
    without cross-database foreign keys or versioning.

Note: Does not execute code or contact Judge0. Dedicated coding-question audit
logging, archival/versioning, and distributed rate limiting remain deferred.
"""

import logging
from typing import List

from fastapi import APIRouter, Depends, HTTPException, Path, Request, status
from sqlalchemy.orm import Session

from app.exam_database import get_exam_db
from app.models.coding_question import CodingQuestion
from app.models.user import User
from app.schemas.coding_schema import (
    CodingQuestionCreate,
    CodingQuestionOut,
    CodingQuestionUpdate,
)
from app.utils.dependencies import require_role
from app.utils.rate_limit import rate_limit_check

router = APIRouter(prefix="/coding-questions", tags=["Coding Questions Admin"])
logger = logging.getLogger(__name__)

CODING_QUESTION_CREATE_LIMIT = 20
CODING_QUESTION_CREATE_WINDOW_SECONDS = 60


def _serialize_coding_out(question: CodingQuestion) -> CodingQuestionOut:
    return CodingQuestionOut.model_validate(question, from_attributes=True)


@router.post("", response_model=CodingQuestionOut, status_code=status.HTTP_201_CREATED)
def create_coding_question(
    request: Request,
    question_in: CodingQuestionCreate,
    db: Session = Depends(get_exam_db),
    current_user: User = Depends(require_role("superadmin")),
):
    """
    Superadmin API to create a validated coding question in exam_db.coding_questions.

    Persists both allowed_languages JSON and legacy language CSV consistently.
    Does not execute code or test cases.
    """
    caller_user_id = int(current_user.user_id)
    rate_limit_check(
        request,
        limit=CODING_QUESTION_CREATE_LIMIT,
        window=CODING_QUESTION_CREATE_WINDOW_SECONDS,
        resource=f"coding-create:{caller_user_id}",
    )

    hidden_cases = [tc.model_dump() for tc in question_in.hidden_test_cases]

    new_question = CodingQuestion(
        title=question_in.title,
        description=question_in.description,
        difficulty=question_in.difficulty.value,
        language=question_in.language,
        allowed_languages=list(question_in.allowed_languages or []),
        input_format=question_in.input_format,
        output_format=question_in.output_format,
        constraints=question_in.constraints,
        sample_input=question_in.sample_input,
        sample_output=question_in.sample_output,
        hidden_test_cases=hidden_cases,
        time_limit=question_in.time_limit,
    )

    try:
        db.add(new_question)
        db.flush()
        # Load DB-generated created_at before commit to avoid post-commit refresh errors.
        db.refresh(new_question, attribute_names=["created_at"])
        response_model = _serialize_coding_out(new_question)
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.error(
            "[CODING-ADMIN] Failed to create coding question (user_id=%s, error=%s).",
            caller_user_id,
            type(exc).__name__,
        )
        raise HTTPException(
            status_code=500,
            detail="Failed to create coding question.",
        )

    return response_model


@router.get("", response_model=List[CodingQuestionOut])
def list_coding_questions(
    db: Session = Depends(get_exam_db),
    current_user: User = Depends(require_role("superadmin")),
):
    """
    Superadmin API to list all coding questions ordered deterministically by
    id ascending, including confidential hidden test cases and legacy records.
    """
    return db.query(CodingQuestion).order_by(CodingQuestion.id.asc()).all()


@router.get("/{id}", response_model=CodingQuestionOut)
def get_coding_question(
    id: int = Path(..., ge=1),
    db: Session = Depends(get_exam_db),
    current_user: User = Depends(require_role("superadmin")),
):
    """Superadmin API to fetch a single coding question."""
    question = db.query(CodingQuestion).filter(CodingQuestion.id == id).first()
    if not question:
        raise HTTPException(status_code=404, detail="Coding question not found")
    return question


@router.put("/{id}", response_model=CodingQuestionOut)
def update_coding_question(
    question_in: CodingQuestionUpdate,
    id: int = Path(..., ge=1),
    db: Session = Depends(get_exam_db),
    current_user: User = Depends(require_role("superadmin")),
):
    """
    Interim immutability guard: content-changing edits to existing coding
    questions are disabled (HTTP 409) until safe versioning is supported,
    because historical submissions reference coding_questions without
    cross-database foreign keys or version snapshots.

    Superadmin authorization runs before existence lookup.
    """
    _ = question_in  # Parsed strictly (extra='forbid'); never applied.
    exists = db.query(CodingQuestion.id).filter(CodingQuestion.id == id).first()
    if not exists:
        raise HTTPException(status_code=404, detail="Coding question not found")

    raise HTTPException(
        status_code=409,
        detail=(
            "Editing existing coding questions is currently disabled until safe "
            "versioning is supported, because historical assessment and submission "
            "records reference coding questions across databases without versioning."
        ),
    )


@router.delete("/{id}")
def delete_coding_question(
    id: int = Path(..., ge=1),
    db: Session = Depends(get_exam_db),
    current_user: User = Depends(require_role("superadmin")),
):
    """
    Interim deletion protection: physical deletion is disabled for all existing
    coding questions (HTTP 409) until safe archival or versioning is supported,
    because hiring_db.coding_submissions references coding_questions without
    cross-database foreign keys or atomic transactions.

    Superadmin authorization runs before existence lookup.
    """
    exists = db.query(CodingQuestion.id).filter(CodingQuestion.id == id).first()
    if not exists:
        raise HTTPException(status_code=404, detail="Coding question not found")

    raise HTTPException(
        status_code=409,
        detail=(
            "Coding question deletion is currently disabled until safe archival or "
            "versioning is supported, because assessment submission records reference "
            "coding questions across databases without foreign-key enforcement."
        ),
    )
