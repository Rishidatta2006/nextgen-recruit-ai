from pydantic import BaseModel
from typing import List, Optional


class QuestionForExam(BaseModel):
    question_id: int
    question_text: str
    skill_tag: str
    difficulty_level: str
    question_type: str
    option_a: Optional[str]
    option_b: Optional[str]
    option_c: Optional[str]
    option_d: Optional[str]

    class Config:
        from_attributes = True


class ExamStartResponse(BaseModel):
    exam_id: int
    application_id: int
    total_questions: int
    questions: List[QuestionForExam]


class AnswerItem(BaseModel):
    question_id: int
    answer: str   # "A", "B", "C", or "D"


class ExamSubmitRequest(BaseModel):
    answers: List[AnswerItem]


class ExamResultResponse(BaseModel):
    exam_id: int
    score: int
    total_questions: int
    percentage: float
    status: str           # "pass" or "fail"
    shortlisted: bool = False
    message: Optional[str] = None


class ExamSessionResponse(BaseModel):
    """Returned when an applicant resumes an existing in-progress exam."""
    exam_id: int
    application_id: int
    status: str           # "in_progress" | "submitted"
    total_questions: int
    questions: List[QuestionForExam]
