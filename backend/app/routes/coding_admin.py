from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from app.exam_database import get_exam_db
from app.models.coding_question import CodingQuestion
from app.models.user import User
from app.schemas.coding_schema import CodingQuestionCreate, CodingQuestionUpdate, CodingQuestionOut
from app.utils.dependencies import require_role
import logging
from typing import List

router = APIRouter(prefix="/coding-questions", tags=["Coding Questions Admin"])
logger = logging.getLogger(__name__)

@router.post("", response_model=CodingQuestionOut, status_code=status.HTTP_201_CREATED)
def create_coding_question(
    question_in: CodingQuestionCreate,
    db: Session = Depends(get_exam_db),
    current_user: User = Depends(require_role("superadmin")),
):
    """Superadmin API to create a coding question."""
    try:
        new_question = CodingQuestion(
            title=question_in.title,
            description=question_in.description,
            difficulty=question_in.difficulty.value,
            language=question_in.language,
            input_format=question_in.input_format,
            output_format=question_in.output_format,
            constraints=question_in.constraints,
            sample_input=question_in.sample_input,
            sample_output=question_in.sample_output,
            hidden_test_cases=[tc.model_dump() for tc in question_in.hidden_test_cases] if question_in.hidden_test_cases else [],
            time_limit=question_in.time_limit
        )
        db.add(new_question)
        db.commit()
        db.refresh(new_question)
        return new_question
    except Exception as e:
        logger.error(f"Failed to create coding question: {e}")
        db.rollback()
        raise HTTPException(status_code=500, detail="Internal server error")

@router.get("", response_model=List[CodingQuestionOut])
def list_coding_questions(
    db: Session = Depends(get_exam_db),
    current_user: User = Depends(require_role("superadmin")),
):
    """Superadmin API to list all coding questions including confidential test cases."""
    questions = db.query(CodingQuestion).all()
    return questions

@router.get("/{id}", response_model=CodingQuestionOut)
def get_coding_question(
    id: int,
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
    id: int,
    question_in: CodingQuestionUpdate,
    db: Session = Depends(get_exam_db),
    current_user: User = Depends(require_role("superadmin")),
):
    """Superadmin API to update a coding question."""
    question = db.query(CodingQuestion).filter(CodingQuestion.id == id).first()
    if not question:
        raise HTTPException(status_code=404, detail="Coding question not found")
    
    update_data = question_in.model_dump(exclude_unset=True)
    if "difficulty" in update_data and update_data["difficulty"]:
        update_data["difficulty"] = update_data["difficulty"].value
    
    for key, value in update_data.items():
        setattr(question, key, value)
        
    db.commit()
    db.refresh(question)
    return question

@router.delete("/{id}")
def delete_coding_question(
    id: int,
    db: Session = Depends(get_exam_db),
    current_user: User = Depends(require_role("superadmin")),
):
    """Superadmin API to delete a coding question."""
    question = db.query(CodingQuestion).filter(CodingQuestion.id == id).first()
    if not question:
        raise HTTPException(status_code=404, detail="Coding question not found")
    
    db.delete(question)
    db.commit()
    return {"message": "Coding question deleted successfully"}
