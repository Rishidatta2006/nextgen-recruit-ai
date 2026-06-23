from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from sqlalchemy.sql import func
from app.database import get_db
from app.exam_database import get_exam_db
from app.models.user import User
from app.models.coding_question import CodingQuestion
from app.models.coding_submission import CodingSubmission, CodingStatus
from app.schemas.coding_schema import CodingQuestionOut, CodeSubmit, CodeSubmissionOut
from app.utils.security import get_current_user
from app.services.judge0_service import submit_code_judge0
from app.services.behavioral_service import compute_metrics
import logging

router = APIRouter(prefix="/coding-exam", tags=["Coding Exam"])
logger = logging.getLogger(__name__)

@router.get("/question", response_model=CodingQuestionOut)
def get_assigned_coding_question(
    exam_db: Session = Depends(get_exam_db),
    current_user: User = Depends(get_current_user)
):
    """
    Fetch a coding question for the candidate.
    For simplicity, picks a random active coding question.
    """
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants can fetch coding exams.")
        
    question = exam_db.query(CodingQuestion).order_by(func.rand()).first()
    if not question:
        raise HTTPException(status_code=404, detail="No coding questions available.")
    
    # Hide test cases from the response payload for candidates
    # We will clear it out from the return dict but Pydantic out schema might expose it
    # We should ensure 'hidden_test_cases' is empty
    question_dict = question.__dict__.copy()
    question_dict["hidden_test_cases"] = [] 
    
    return question_dict

@router.post("/submit", response_model=CodeSubmissionOut)
async def submit_coding_exam(
    payload: CodeSubmit,
    db: Session = Depends(get_db),
    exam_db: Session = Depends(get_exam_db),
    current_user: User = Depends(get_current_user)
):
    """
    Candidate submits code for execution.
    Sends code to Judge0, evaluates results, factors in behavioral cheating score, and returns final score.
    """
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants can submit code.")
        
    question = exam_db.query(CodingQuestion).filter(CodingQuestion.id == payload.question_id).first()
    if not question:
        raise HTTPException(status_code=404, detail="Coding question not found.")
        
    test_cases = question.hidden_test_cases or []
    if not test_cases:
        # If no test cases, we just default to success block
        eval_result = {
            "passed_tests": 1,
            "total_tests": 1,
            "score_percentage": 100.0,
            "total_time": 0.0,
            "max_memory": 0.0,
            "results": [],
            "status": "passed"
        }
    else:
        # Run against Judge0
        eval_result = await submit_code_judge0(
            code=payload.code,
            language=payload.language,
            test_cases=test_cases,
            time_limit=question.time_limit
        )

    # Calculate final score penalty out of behavioral metrics
    # We use user_id as a proxy for exam_id in behavior tracking for standalone coding tests
    metrics = compute_metrics(current_user.user_id, db)
    cheating_score = metrics.cheating_score if metrics else 0.0
    
    # Final Score = Code execution score - Behavioral penalties
    raw_code_score = eval_result["score_percentage"]
    final_score = max(0.0, raw_code_score - (cheating_score / 2)) # Arbitrary penalty scaling
    
    sub_id = -1
    # Persist submission
    sub = CodingSubmission(
        user_id=current_user.user_id,
        question_id=payload.question_id,
        code=payload.code,
        language=payload.language,
        status=CodingStatus.passed if eval_result["status"] == "passed" else CodingStatus.failed,
        score=final_score,
        execution_time=eval_result["total_time"],
        memory_used=eval_result["max_memory"]
    )

    db.add(sub)
    db.commit()
    db.refresh(sub)
    sub_id = sub.id

    logger.info(
        "[LEGACY-CODING] Submission recorded — user_id=%d | question_id=%d | score=%.1f",
        current_user.user_id, payload.question_id, final_score
    )

    # Bundle details for response
    out_dict = {
        "id": sub_id,
        "user_id": current_user.user_id,
        "question_id": payload.question_id,
        "code": payload.code,
        "language": payload.language,
        "status": CodingStatus.passed if eval_result["status"] == "passed" else CodingStatus.failed,
        "score": final_score,
        "execution_time": eval_result.get("total_time"),
        "memory_used": eval_result.get("max_memory"),
        "created_at": None,
        "test_results": eval_result.get("results", []),
        "message": None
    }

    return out_dict

@router.get("/submission/{id}", response_model=CodeSubmissionOut)
def get_submission_result(
    id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    sub = db.query(CodingSubmission).filter(CodingSubmission.id == id).first()
    if not sub:
        raise HTTPException(status_code=404, detail="Submission not found")
        
    if current_user.role == "applicant" and sub.user_id != current_user.user_id:
        raise HTTPException(status_code=403, detail="Not authorized to view this submission")
        
    return sub
