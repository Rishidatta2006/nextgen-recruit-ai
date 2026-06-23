from pydantic import BaseModel
from typing import Optional, List, Any
from datetime import datetime
from app.models.coding_question import CodingDifficulty
from app.models.coding_submission import CodingStatus


# ── Test Case ──────────────────────────────────────────────────────────────────

class TestCaseSchema(BaseModel):
    input: str
    expected_output: str


# ── Question Schemas ───────────────────────────────────────────────────────────

class CodingQuestionBase(BaseModel):
    title: str
    description: str
    difficulty: CodingDifficulty = CodingDifficulty.medium
    language: Optional[str] = "python,java,cpp,javascript,c"
    allowed_languages: Optional[List[str]] = ["python", "java", "cpp", "javascript", "c"]
    input_format: Optional[str] = None
    output_format: Optional[str] = None
    constraints: Optional[str] = None
    sample_input: Optional[str] = None
    sample_output: Optional[str] = None
    hidden_test_cases: Optional[List[TestCaseSchema]] = []
    time_limit: Optional[float] = 1.0


class CodingQuestionCreate(CodingQuestionBase):
    pass


class CodingQuestionUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    difficulty: Optional[CodingDifficulty] = None
    language: Optional[str] = None
    allowed_languages: Optional[List[str]] = None
    input_format: Optional[str] = None
    output_format: Optional[str] = None
    constraints: Optional[str] = None
    sample_input: Optional[str] = None
    sample_output: Optional[str] = None
    hidden_test_cases: Optional[List[TestCaseSchema]] = None
    time_limit: Optional[float] = None


class CodingQuestionOut(CodingQuestionBase):
    id: int
    created_at: datetime

    class Config:
        orm_mode = True
        from_attributes = True


# ── Candidate-facing question (hides hidden_test_cases) ───────────────────────

class CodingQuestionPublic(BaseModel):
    """Stripped-down question returned to candidates — no hidden test cases."""
    id: int
    title: str
    description: str
    difficulty: str
    allowed_languages: Optional[List[str]] = ["python", "java", "cpp", "javascript", "c"]
    input_format: Optional[str] = None
    output_format: Optional[str] = None
    constraints: Optional[str] = None
    sample_input: Optional[str] = None
    sample_output: Optional[str] = None
    time_limit: Optional[float] = 1.0
    question_number: Optional[int] = 1
    total_questions: Optional[int] = 1

    class Config:
        orm_mode = True
        from_attributes = True


# ── Run Code (no submission) ───────────────────────────────────────────────────

class RunCodeRequest(BaseModel):
    code: str
    language: str           # 'python' | 'java' | 'cpp' | 'javascript' | 'c'
    custom_input: Optional[str] = ""


class RunCodeResponse(BaseModel):
    stdout: Optional[str] = None
    stderr: Optional[str] = None
    compile_output: Optional[str] = None
    execution_time: Optional[float] = None
    status: str             # 'success' | 'error' | 'compile_error' | 'timeout'
    status_description: Optional[str] = None


# ── Exam-flow Submit Code ──────────────────────────────────────────────────────

class ExamCodeSubmitRequest(BaseModel):
    exam_id: int
    question_id: int
    code: str
    language: str


class ExamCodeSubmitResponse(BaseModel):
    submission_id: int
    passed_tests: int
    total_tests: int
    score: float            # 0–100 percentage
    status: str             # 'passed' | 'failed' | 'partial' | 'error'
    execution_time: Optional[float] = None
    has_next_question: bool = False
    message: Optional[str] = None
    test_results: Optional[List[Any]] = None


# ── Legacy submit (kept for backward compat) ──────────────────────────────────

class CodeSubmit(BaseModel):
    question_id: int
    code: str
    language: str


class CodeSubmissionOut(BaseModel):
    id: int
    user_id: int
    question_id: int
    code: str
    language: str
    status: CodingStatus
    score: float
    execution_time: Optional[float] = None
    memory_used: Optional[float] = None
    created_at: Optional[datetime] = None
    test_results: Optional[List[Any]] = None
    message: Optional[str] = None

    class Config:
        orm_mode = True
        from_attributes = True


# ── Next Question Response ─────────────────────────────────────────────────────

class NextQuestionResponse(BaseModel):
    has_next: bool
    message: str
    question: Optional[CodingQuestionPublic] = None
