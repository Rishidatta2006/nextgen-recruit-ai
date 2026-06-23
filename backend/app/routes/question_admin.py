from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from typing import List

from app.exam_database import get_exam_db
from app.models.user import User
from app.models.question_bank import QuestionBank
from app.schemas.question_schema import QuestionCreate, QuestionOut
from app.utils.security import get_current_user

router = APIRouter(prefix="/admin/questions", tags=["Admin - Questions"])


@router.post("", response_model=QuestionOut)
def add_question(
    payload: QuestionCreate,
    exam_db: Session = Depends(get_exam_db),
    current_user: User = Depends(get_current_user),
):
    """
    Add a new question to the question bank.
    Recruiters and superadmins can add questions.
    New questions default to validation_status=pending.
    """
    if current_user.role not in ("superadmin", "recruiter"):
        raise HTTPException(status_code=403, detail="Access denied")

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
        validation_status="pending",
        created_by=current_user.user_id,
    )

    exam_db.add(question)
    exam_db.commit()
    exam_db.refresh(question)

    return question


@router.get("", response_model=List[QuestionOut])
def list_questions(
    exam_db: Session = Depends(get_exam_db),
    current_user: User = Depends(get_current_user),
):
    """
    List all questions in the question bank.
    Only superadmin can see all questions (including pending).
    """
    if current_user.role != "superadmin":
        raise HTTPException(status_code=403, detail="Access denied")

    return exam_db.query(QuestionBank).all()


@router.put("/{question_id}/approve", response_model=QuestionOut)
def approve_question(
    question_id: int,
    exam_db: Session = Depends(get_exam_db),
    current_user: User = Depends(get_current_user),
):
    """
    Approve a question (set validation_status = approved).
    Only superadmin can approve.
    """
    if current_user.role != "superadmin":
        raise HTTPException(status_code=403, detail="Only superadmin can approve questions")

    question = exam_db.query(QuestionBank).filter(
        QuestionBank.question_id == question_id
    ).first()

    if not question:
        raise HTTPException(status_code=404, detail="Question not found")

    question.validation_status = "approved"
    exam_db.commit()
    exam_db.refresh(question)

    return question


@router.delete("/{question_id}")
def delete_question(
    question_id: int,
    exam_db: Session = Depends(get_exam_db),
    current_user: User = Depends(get_current_user),
):
    """
    Hard delete a question from the question bank.
    Only superadmin can delete.
    """
    if current_user.role != "superadmin":
        raise HTTPException(status_code=403, detail="Only superadmin can delete questions")

    question = exam_db.query(QuestionBank).filter(
        QuestionBank.question_id == question_id
    ).first()

    if not question:
        raise HTTPException(status_code=404, detail="Question not found")

    exam_db.delete(question)
    exam_db.commit()

    return {"message": f"Question {question_id} deleted successfully"}
