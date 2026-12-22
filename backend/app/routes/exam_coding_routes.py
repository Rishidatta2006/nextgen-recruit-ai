"""
routes/exam_coding_routes.py
-----------------------------
Integrated coding exam endpoints — all under /exam prefix.

Endpoints
---------
GET  /exam/{exam_id}/next-question   — fetch next coding question for this session
POST /exam/run-code                  — run code without submitting (custom stdin)
POST /exam/submit-code               — submit code against hidden test cases
POST /exam/{exam_id}/next            — advance to next coding question (or signal exam end)
"""

import logging
import os
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session
from sqlalchemy.sql import func

from app.database import get_db
from app.exam_database import get_exam_db
from app.models.user import User
from app.models.exam import ExamSession
from app.models.coding_question import CodingQuestion
from app.models.coding_submission import CodingSubmission, CodingStatus
from app.schemas.coding_schema import (
    CodingQuestionPublic,
    RunCodeRequest,
    RunCodeResponse,
    ExamCodeSubmitRequest,
    ExamCodeSubmitResponse,
    NextQuestionResponse,
)
from app.utils.security import get_current_user
from app.utils.dependencies import verify_applicant_owns_exam
from app.utils.rate_limit import rate_limit_check
from app.services.judge0_service import run_code_judge0, submit_code_judge0, validate_usable_test_cases
from app.services.behavioral_service import compute_metrics
from app.services.code_analysis_service import analyze_code_structure
from app.services.ai_review_service import get_ai_code_review

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/exam", tags=["Integrated Coding Exam"])


def _sanitize_hidden_test_results(results: list) -> list:
    """
    Remove stdout/stderr/compile_output from hidden test case results so
    candidates cannot exfiltrate confidential inputs or expected outputs.
    Public sample-test execution remains available via POST /exam/run-code.
    """
    return [
        {
            "id": r.get("id"),
            "passed": bool(r.get("passed")),
            "status": r.get("status"),
            "time": r.get("time", 0.0),
            "memory": r.get("memory", 0.0),
        }
        for r in (results or [])
    ]


# ─────────────────────────────────────────────────────────────────────────────
# Helper: resolve coding question for an exam session
# ─────────────────────────────────────────────────────────────────────────────

def _get_coding_question_for_exam(
    exam_id: int,
    db: Session,
    exam_db: Session,
) -> CodingQuestion | None:
    """
    Returns the coding question assigned to this exam.

    Strategy:
    1. Check if any submission already exists for this exam → question is done, return None.
    2. Otherwise pick a random active coding question (same approach as legacy endpoint).
       In a richer schema you'd store the assignment; here we pick once and it's consistent
       because the question_id is stored in the first submission record.
    """
    # If a submission exists for this exam, the coding phase is complete.
    existing = db.query(CodingSubmission).filter(
        CodingSubmission.exam_id == exam_id
    ).first()

    if existing:
        return None  # already submitted

    # Pick a random question from the pool
    # Note: MySQL uses RAND() not RANDOM()
    question = exam_db.query(CodingQuestion).order_by(func.rand()).first()
    return question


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
    """
    Fetch the next pending coding question for this exam session.
    Returns 404 when no questions remain (coding phase is complete).
    """
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants can fetch exam questions.")

    # Validate session exists and belongs to the authenticated applicant
    verify_applicant_owns_exam(exam_id, current_user, db)

    question = _get_coding_question_for_exam(exam_id, db, exam_db)
    if not question:
        raise HTTPException(
            status_code=404,
            detail="No more coding questions for this exam. Coding phase complete."
        )

    allowed = question.allowed_languages
    if not allowed:
        # Fall back to legacy language field
        if question.language and question.language.lower() != "all":
            allowed = [l.strip() for l in question.language.split(",") if l.strip()]
        else:
            allowed = ["python", "java", "cpp", "javascript", "c"]

    return CodingQuestionPublic(
        id=question.id,
        title=question.title,
        description=question.description,
        difficulty=question.difficulty.value if hasattr(question.difficulty, "value") else str(question.difficulty),
        allowed_languages=allowed,
        input_format=question.input_format,
        output_format=question.output_format,
        constraints=question.constraints,
        sample_input=question.sample_input,
        sample_output=question.sample_output,
        time_limit=question.time_limit or 2.0,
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
    current_user: User = Depends(get_current_user),
):
    """
    Execute code against a custom stdin input WITHOUT submitting.
    Powers the 'Run' button in the exam UI (sample / custom input only).
    """
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants can run code.")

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
    """
    Submit code for evaluation against hidden test cases.
    - Runs all hidden test cases via Judge0
    - Applies behavioral penalty from cheating score
    - Stores CodingSubmission row linked to exam_id
    - Returns score + per-test results
    """
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants can submit code.")

    # Validate exam session exists and belongs to the authenticated applicant
    session, _, _ = verify_applicant_owns_exam(payload.exam_id, current_user, db)

    status_val = session.status.value if hasattr(session.status, "value") else str(session.status)
    if status_val == "blocked":
        support_email = os.getenv("SUPPORT_EMAIL", "").strip()
        contact = f"Contact {support_email}" if support_email else "Contact platform support"
        raise HTTPException(
            status_code=403,
            detail=f"Exam blocked due to excessive violations. {contact}"
        )

    # Prevent duplicate submission for same exam + question
    existing = db.query(CodingSubmission).filter(
        CodingSubmission.exam_id == payload.exam_id,
        CodingSubmission.question_id == payload.question_id,
    ).first()
    if existing:
        raise HTTPException(
            status_code=409,
            detail="You have already submitted code for this question in this exam."
        )

    # Fetch question (for hidden test cases)
    question = exam_db.query(CodingQuestion).filter(
        CodingQuestion.id == payload.question_id
    ).first()
    if not question:
        raise HTTPException(status_code=404, detail="Coding question not found.")

    test_cases = question.hidden_test_cases

    if not validate_usable_test_cases(test_cases):
        # Fail closed — never assign a passing/failing score or persist a submission
        # when usable hidden test cases are unavailable.
        raise HTTPException(
            status_code=503,
            detail="This coding question has no usable hidden test cases configured for evaluation.",
        )

    eval_result = await submit_code_judge0(
        code=payload.code,
        language=payload.language,
        test_cases=test_cases,
        time_limit=question.time_limit or 2.0,
    )

    # Apply behavioral penalty
    metrics = compute_metrics(payload.exam_id, db)
    cheating_score = metrics.cheating_score if metrics else 0.0
    behavior_score = max(0.0, 100.0 - cheating_score)

    test_case_score = eval_result["score_percentage"]
    
    # Calculate Efficiency Score (heuristic based on total execution time across tests)
    total_time = eval_result.get("total_time") or 0.0
    efficiency_score = max(0.0, min(100.0, 100.0 - (total_time * 15.0)))
    
    # Run AST Analysis
    code_analysis = analyze_code_structure(payload.code, payload.language)
    quality_score = code_analysis.get('quality_score', 0.0)

    # Run AI Review (Ollama)
    ai_review = await get_ai_code_review(payload.code, payload.language)
    ai_score = ai_review.get('expert_score', 0.0)
    ai_review_summary = ai_review.get('review_summary', '')

    # Compute Expert-Level FINAL SCORE (scaled 0-1000)
    base_final = (test_case_score * 0.4) + (efficiency_score * 0.2) + (quality_score * 0.15) + (ai_score * 0.15) + (behavior_score * 0.1)
    final_score = base_final * 10.0

    # Map status
    eval_status = eval_result.get("status", "failed")
    if eval_status not in ("passed", "partial", "failed", "error"):
        eval_status = "failed"


    # Persist submission
    sub = CodingSubmission(
        user_id=current_user.user_id,
        question_id=payload.question_id,
        exam_id=payload.exam_id,
        question_number=1,
        code=payload.code,
        language=payload.language,
        status=CodingStatus.passed if eval_status == "passed" else (
            CodingStatus.failed if eval_status in ("failed", "partial") else CodingStatus.error
        ),
        score=test_case_score,
        execution_time=eval_result.get("total_time"),
        memory_used=eval_result.get("max_memory"),
        passed_tests=eval_result["passed_tests"],
        total_tests=eval_result["total_tests"],
        efficiency_score=efficiency_score,
        quality_score=quality_score,
        ai_score=ai_score,
        behavior_score=behavior_score,
        final_score=final_score,
        ai_review_summary=ai_review_summary
    )
    db.add(sub)
    db.commit()
    db.refresh(sub)
    sub_id = sub.id

    logger.info(
        "[EXAM-CODING] Submission recorded — exam_id=%d | question_id=%d | "
        "test_score=%.1f | final_score=%.1f | ai_score=%.1f",
        payload.exam_id, payload.question_id, test_case_score, final_score, ai_score
    )

    passed_label = (
        "\u2705 All" if eval_result["passed_tests"] == eval_result["total_tests"]
        else f"\u26a0\ufe0f {eval_result['passed_tests']}/{eval_result['total_tests']}"
    )
    return ExamCodeSubmitResponse(
        submission_id=sub_id,
        passed_tests=eval_result["passed_tests"],
        total_tests=eval_result["total_tests"],
        score=round(final_score, 2),
        status=eval_status,
        execution_time=eval_result.get("total_time"),
        has_next_question=False,
        message=f"{passed_label} test cases passed. Expert Score: {round(final_score, 1)} / 1000",
        test_results=_sanitize_hidden_test_results(eval_result.get("results", [])),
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
    """
    Signal that the candidate is done with the current coding question and
    wants to advance. Returns the next question if available, otherwise
    signals exam completion.
    """
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants can advance exam questions.")

    verify_applicant_owns_exam(exam_id, current_user, db)

    # Check how many coding submissions exist for this exam
    submission_count = db.query(CodingSubmission).filter(
        CodingSubmission.exam_id == exam_id
    ).count()

    # For single-question exams — signal completion
    # (extend comparison here when supporting multi-question coding exams)
    if submission_count >= 1:
        return NextQuestionResponse(
            has_next=False,
            message="Coding exam complete. All questions answered.",
            question=None,
        )

    # If somehow no submission yet, return the current question again
    question = _get_coding_question_for_exam(exam_id, db, exam_db)
    if not question:
        return NextQuestionResponse(
            has_next=False,
            message="No more coding questions.",
            question=None,
        )

    allowed = question.allowed_languages or ["python", "java", "cpp", "javascript", "c"]

    return NextQuestionResponse(
        has_next=True,
        message="Next question loaded.",
        question=CodingQuestionPublic(
            id=question.id,
            title=question.title,
            description=question.description,
            difficulty=question.difficulty.value if hasattr(question.difficulty, "value") else str(question.difficulty),
            allowed_languages=allowed,
            input_format=question.input_format,
            output_format=question.output_format,
            constraints=question.constraints,
            sample_input=question.sample_input,
            sample_output=question.sample_output,
            time_limit=question.time_limit or 2.0,
            question_number=1,
            total_questions=1,
        ),
    )
