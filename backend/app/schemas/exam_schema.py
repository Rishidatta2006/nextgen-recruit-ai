from typing import Any, List, Optional

from pydantic import BaseModel, ConfigDict, field_validator, model_validator

VALID_MCQ_ANSWERS: frozenset[str] = frozenset({"A", "B", "C", "D"})


class QuestionForExam(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    question_id: int
    question_text: str
    skill_tag: str
    difficulty_level: str
    question_type: str
    option_a: Optional[str]
    option_b: Optional[str]
    option_c: Optional[str]
    option_d: Optional[str]


class ExamStartResponse(BaseModel):
    exam_id: int
    application_id: int
    total_questions: int
    questions: List[QuestionForExam]
    assessment_phase: str = "mcq"
    has_coding_phase: bool = False
    expires_at: Optional[str] = None


class AnswerItem(BaseModel):
    question_id: int
    answer: str  # "A", "B", "C", or "D"

    @field_validator("question_id", mode="before")
    @classmethod
    def validate_question_id(cls, v: Any) -> int:
        if isinstance(v, bool) or not isinstance(v, int) or v < 1:
            raise ValueError("question_id must be a positive integer.")
        return v

    @field_validator("answer", mode="before")
    @classmethod
    def validate_answer(cls, v: Any) -> str:
        if not isinstance(v, str):
            raise ValueError("answer must be 'A', 'B', 'C', or 'D'.")
        normalized = v.strip().upper()
        if normalized not in VALID_MCQ_ANSWERS:
            raise ValueError("answer must be 'A', 'B', 'C', or 'D'.")
        return normalized


class ExamSubmitRequest(BaseModel):
    answers: List[AnswerItem]

    @model_validator(mode="after")
    def reject_duplicate_question_ids(self) -> "ExamSubmitRequest":
        seen: set[int] = set()
        for item in self.answers:
            if item.question_id in seen:
                raise ValueError("Duplicate question_id values are not allowed in answers.")
            seen.add(item.question_id)
        return self


class ExamResultResponse(BaseModel):
    exam_id: int
    score: int
    total_questions: int
    percentage: float
    status: str  # "pass" or "fail"
    shortlisted: bool = False
    assessment_phase: str = "completed"
    message: Optional[str] = None


class ExamMcqSummary(BaseModel):
    """Recorded MCQ summary restored on session reload without exposing answers."""

    score: int
    total_questions: int
    percentage: float
    status: str  # "pass" or "fail"


class ExamSessionResponse(BaseModel):
    """Returned when an applicant resumes an existing in-progress exam."""

    exam_id: int
    application_id: int
    status: str  # "in_progress" | "submitted" | "expired"
    assessment_phase: str = "mcq"
    has_coding_phase: bool = False
    expires_at: Optional[str] = None
    total_questions: int
    questions: List[QuestionForExam]
    mcq_result: Optional[ExamMcqSummary] = None


class ExtendDeadlineRequest(BaseModel):
    minutes: int
    reason: str
    is_accommodation: bool = False

    @field_validator("minutes", mode="before")
    @classmethod
    def validate_minutes(cls, v: Any) -> int:
        if isinstance(v, bool) or not isinstance(v, int) or v < 1 or v > 240:
            raise ValueError("minutes must be an integer between 1 and 240.")
        return v

    @field_validator("reason", mode="before")
    @classmethod
    def validate_reason(cls, v: Any) -> str:
        if not isinstance(v, str):
            raise ValueError("reason must be a non-empty string.")
        trimmed = v.strip()
        if not trimmed or len(trimmed) > 300:
            raise ValueError("reason must be between 1 and 300 characters.")
        return trimmed


class ExtendDeadlineResponse(BaseModel):
    exam_id: int
    status: str
    assessment_phase: str
    expires_at: str
    extra_time_minutes: int
    message: str
