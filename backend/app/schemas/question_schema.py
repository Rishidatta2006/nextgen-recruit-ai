from datetime import datetime
from enum import Enum
from typing import Any, Optional

from pydantic import BaseModel, ConfigDict, field_validator, model_validator

# Explicit application-level input bounds reconciled with exam_db.question_bank:
#   question_text: TEXT (app bound 5,000 chars)
#   skill_tag:     VARCHAR(100) NOT NULL
#   topic:         VARCHAR(100) NULL
#   option_a..d:   TEXT (app bound 1,000 chars each)
#   correct_answer: VARCHAR(10) NULL (only A, B, C, or D accepted for MCQs)
# Note: Field-length validation does not replace deployment-level request-body limits.
MAX_QUESTION_TEXT_LENGTH = 5000
MAX_SKILL_TAG_LENGTH = 100
MAX_TOPIC_LENGTH = 100
MAX_OPTION_LENGTH = 1000
VALID_CORRECT_ANSWERS: frozenset[str] = frozenset({"A", "B", "C", "D"})


class DifficultyLevel(str, Enum):
    easy = "easy"
    medium = "medium"
    hard = "hard"


class QuestionType(str, Enum):
    MCQ = "MCQ"
    coding = "coding"


def _enum_or_str(value: Any) -> Optional[str]:
    if value is None:
        return None
    return value.value if hasattr(value, "value") else str(value)


def _check_required_text(value: Any, field_label: str, max_length: int) -> str:
    if not isinstance(value, str):
        raise ValueError(f"{field_label} must be a string.")
    trimmed = value.strip()
    if not trimmed:
        raise ValueError(f"{field_label} must not be empty.")
    if len(trimmed) > max_length:
        raise ValueError(f"{field_label} must be {max_length} characters or fewer.")
    return trimmed


class QuestionCreate(BaseModel):
    """
    Strict MCQ creation schema.

    - Rejects unknown/server-controlled fields (extra='forbid'), including
      question_id, created_by, created_at, and validation_status.
    - Accepts only question_type='MCQ'.
    - Normalizes difficulty_level to lowercase and correct_answer to uppercase
      (A, B, C, or D).
    - Requires all four options and rejects duplicates after trimming and
      case-folding.
    """

    model_config = ConfigDict(extra="forbid")

    question_text: str
    skill_tag: str
    topic: Optional[str] = None
    difficulty_level: DifficultyLevel
    question_type: QuestionType = QuestionType.MCQ
    option_a: str
    option_b: str
    option_c: str
    option_d: str
    correct_answer: str

    @field_validator("question_text", mode="before")
    @classmethod
    def validate_question_text(cls, v: Any) -> str:
        return _check_required_text(v, "question_text", MAX_QUESTION_TEXT_LENGTH)

    @field_validator("skill_tag", mode="before")
    @classmethod
    def validate_skill_tag(cls, v: Any) -> str:
        return _check_required_text(v, "skill_tag", MAX_SKILL_TAG_LENGTH)

    @field_validator("topic", mode="before")
    @classmethod
    def validate_topic(cls, v: Any) -> Optional[str]:
        if v is None:
            return None
        if not isinstance(v, str):
            raise ValueError("topic must be a string or null.")
        trimmed = v.strip()
        if not trimmed:
            return None
        if len(trimmed) > MAX_TOPIC_LENGTH:
            raise ValueError(f"topic must be {MAX_TOPIC_LENGTH} characters or fewer.")
        return trimmed

    @field_validator("difficulty_level", mode="before")
    @classmethod
    def normalize_difficulty(cls, v: Any) -> str:
        if isinstance(v, DifficultyLevel):
            return v.value
        if not isinstance(v, str):
            raise ValueError("difficulty_level must be 'easy', 'medium', or 'hard'.")
        cleaned = v.strip().lower()
        if cleaned not in ("easy", "medium", "hard"):
            raise ValueError("difficulty_level must be 'easy', 'medium', or 'hard'.")
        return cleaned

    @field_validator("question_type", mode="before")
    @classmethod
    def restrict_question_type_to_mcq(cls, v: Any) -> str:
        raw = v.value if isinstance(v, QuestionType) else v
        if not isinstance(raw, str) or raw.strip() != QuestionType.MCQ.value:
            raise ValueError("Only question_type 'MCQ' is accepted on this endpoint.")
        return QuestionType.MCQ.value

    @field_validator("option_a", "option_b", "option_c", "option_d", mode="before")
    @classmethod
    def validate_option(cls, v: Any, info) -> str:
        return _check_required_text(v, info.field_name, MAX_OPTION_LENGTH)

    @field_validator("correct_answer", mode="before")
    @classmethod
    def validate_correct_answer(cls, v: Any) -> str:
        if not isinstance(v, str):
            raise ValueError("correct_answer must be 'A', 'B', 'C', or 'D'.")
        normalized = v.strip().upper()
        if normalized not in VALID_CORRECT_ANSWERS:
            raise ValueError("correct_answer must be 'A', 'B', 'C', or 'D'.")
        return normalized

    @model_validator(mode="after")
    def validate_unique_options(self) -> "QuestionCreate":
        opts = [self.option_a, self.option_b, self.option_c, self.option_d]
        normalized = [opt.strip().casefold() for opt in opts]
        if len(set(normalized)) != 4:
            raise ValueError("All four MCQ options must be distinct.")
        return self


def validate_stored_mcq_question(question: Any) -> Optional[str]:
    """
    Revalidate an existing persisted QuestionBank record against MCQ rules
    before allowing pending -> approved transition.

    Returns None when valid, or a sanitized human-readable error string
    (never containing question text, options, or correct_answer).
    """
    q_type = _enum_or_str(getattr(question, "question_type", None))
    if q_type != QuestionType.MCQ.value:
        return "Only MCQ questions can be approved via this endpoint."

    diff = _enum_or_str(getattr(question, "difficulty_level", None))
    if diff not in ("easy", "medium", "hard"):
        return "Stored difficulty_level is invalid for approval."

    try:
        q_text = _check_required_text(
            getattr(question, "question_text", None),
            "question_text",
            MAX_QUESTION_TEXT_LENGTH,
        )
        _check_required_text(
            getattr(question, "skill_tag", None),
            "skill_tag",
            MAX_SKILL_TAG_LENGTH,
        )
        topic = getattr(question, "topic", None)
        if topic is not None:
            if not isinstance(topic, str) or len(topic.strip()) > MAX_TOPIC_LENGTH:
                return "Stored topic exceeds permitted length or type."
        opts = [
            _check_required_text(getattr(question, name, None), name, MAX_OPTION_LENGTH)
            for name in ("option_a", "option_b", "option_c", "option_d")
        ]
    except ValueError as exc:
        return f"Stored question content is invalid for approval: {exc}"

    if not q_text or len({opt.casefold() for opt in opts}) != 4:
        return "Stored MCQ options must all be distinct and non-empty."

    ans = getattr(question, "correct_answer", None)
    if not isinstance(ans, str) or ans.strip().upper() not in VALID_CORRECT_ANSWERS:
        return "Stored correct_answer must be 'A', 'B', 'C', or 'D'."

    return None


class QuestionOut(BaseModel):
    """
    Authorized question-administration response schema (includes correct_answer).
    Never expose this schema directly to applicants.

    Permissive optional fields preserve visibility of historical legacy records
    without silently omitting them from GET /admin/questions.
    """

    model_config = ConfigDict(from_attributes=True)

    question_id: int
    question_text: str
    skill_tag: str
    topic: Optional[str] = None
    difficulty_level: str
    question_type: str
    option_a: Optional[str] = None
    option_b: Optional[str] = None
    option_c: Optional[str] = None
    option_d: Optional[str] = None
    correct_answer: Optional[str] = None
    validation_status: Optional[str] = None
    created_by: Optional[int] = None
    created_at: Optional[datetime] = None

    @field_validator("difficulty_level", "question_type", "validation_status", mode="before")
    @classmethod
    def coerce_enum_value(cls, v: Any) -> Optional[str]:
        return _enum_or_str(v)
