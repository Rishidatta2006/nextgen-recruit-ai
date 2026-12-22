import json
import math
from datetime import datetime
from typing import Any, List, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.models.coding_question import CodingDifficulty
from app.models.coding_submission import CodingStatus

# Confirmed supported languages matching backend/app/services/judge0_service.py LANGUAGE_MAP
SUPPORTED_CODING_LANGUAGES: tuple[str, ...] = ("python", "java", "cpp", "javascript", "c")
_SUPPORTED_LANG_SET: frozenset[str] = frozenset(SUPPORTED_CODING_LANGUAGES)

# Explicit finite bounds reconciled with exam_db.coding_questions and Judge0 timeout (20s):
#   title:         VARCHAR(255) NOT NULL (app bound 150 chars)
#   description:   TEXT NOT NULL (app bound 10,000 chars)
#   language:      VARCHAR(100) NULL (legacy CSV derived from allowed_languages)
#   input_format:  TEXT NULL (app bound 5,000 chars)
#   output_format: TEXT NULL (app bound 5,000 chars)
#   constraints:   TEXT NULL (app bound 5,000 chars)
#   sample_input / sample_output: TEXT NULL (app bound 10,000 chars; whitespace preserved)
#   hidden_test_cases: JSON NULL (max 50 cases, 10,000 chars/field, 100,000 UTF-8 bytes total)
#   time_limit:    FLOAT NULL default 1.0 (seconds, 0.1..15.0 matching Judge0 20s HTTP timeout)
MAX_CODING_TITLE_LENGTH = 150
MAX_CODING_DESCRIPTION_LENGTH = 10000
MAX_CODING_FORMAT_LENGTH = 5000
MAX_CODING_CONSTRAINTS_LENGTH = 5000
MAX_CODING_SAMPLE_LENGTH = 10000
MAX_CODING_LANGUAGE_CSV_LENGTH = 100
MAX_HIDDEN_TEST_CASES = 50
MAX_TEST_CASE_FIELD_LENGTH = 10000
MAX_HIDDEN_TEST_CASES_JSON_BYTES = 100000
MIN_TIME_LIMIT_SECONDS = 0.1
MAX_TIME_LIMIT_SECONDS = 15.0


def _enum_or_str(value: Any) -> Optional[str]:
    if value is None:
        return None
    return value.value if hasattr(value, "value") else str(value)


def _validate_required_prose(value: Any, label: str, max_length: int) -> str:
    if not isinstance(value, str):
        raise ValueError(f"{label} must be a string.")
    trimmed = value.strip()
    if not trimmed:
        raise ValueError(f"{label} must not be empty.")
    if len(trimmed) > max_length:
        raise ValueError(f"{label} must be {max_length} characters or fewer.")
    return trimmed


def _validate_optional_prose(value: Any, label: str, max_length: int) -> Optional[str]:
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValueError(f"{label} must be a string or null.")
    trimmed = value.strip()
    if not trimmed:
        return None
    if len(trimmed) > max_length:
        raise ValueError(f"{label} must be {max_length} characters or fewer.")
    return trimmed


def _validate_raw_text(value: Any, label: str, max_length: int) -> Optional[str]:
    """Validate sample input/output without stripping meaningful whitespace."""
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValueError(f"{label} must be a string or null.")
    if len(value) > max_length:
        raise ValueError(f"{label} must be {max_length} characters or fewer.")
    return value


def _validate_difficulty(value: Any) -> str:
    if isinstance(value, CodingDifficulty):
        return value.value
    if not isinstance(value, str):
        raise ValueError("difficulty must be 'easy', 'medium', or 'hard'.")
    cleaned = value.strip().lower()
    if cleaned not in ("easy", "medium", "hard"):
        raise ValueError("difficulty must be 'easy', 'medium', or 'hard'.")
    return cleaned


def _validate_time_limit(value: Any) -> Optional[float]:
    if value is None:
        return 1.0
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError("time_limit must be a finite number in seconds.")
    val = float(value)
    if not math.isfinite(val):
        raise ValueError("time_limit must be a finite number in seconds.")
    if val < MIN_TIME_LIMIT_SECONDS or val > MAX_TIME_LIMIT_SECONDS:
        raise ValueError(
            f"time_limit must be between {MIN_TIME_LIMIT_SECONDS} and {MAX_TIME_LIMIT_SECONDS} seconds."
        )
    return val


def _validate_allowed_languages(value: Any) -> List[str]:
    if value is None:
        return list(SUPPORTED_CODING_LANGUAGES)
    if not isinstance(value, list):
        raise ValueError("allowed_languages must be a list of supported language identifiers.")
    if len(value) == 0:
        raise ValueError("allowed_languages must contain at least one supported language.")
    if len(value) > len(SUPPORTED_CODING_LANGUAGES):
        raise ValueError(
            f"allowed_languages may contain at most {len(SUPPORTED_CODING_LANGUAGES)} languages."
        )
    seen: set[str] = set()
    normalized: List[str] = []
    for item in value:
        if not isinstance(item, str):
            raise ValueError("Each entry in allowed_languages must be a string.")
        lang = item.strip().lower()
        if lang not in _SUPPORTED_LANG_SET:
            raise ValueError("Unsupported programming language in allowed_languages.")
        if lang in seen:
            raise ValueError("Duplicate languages are not allowed in allowed_languages.")
        seen.add(lang)
        normalized.append(lang)
    return normalized


def _validate_legacy_language_csv(value: Any) -> Optional[str]:
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValueError("language must be a comma-separated string or null.")
    trimmed = value.strip()
    if not trimmed:
        return None
    if len(trimmed) > MAX_CODING_LANGUAGE_CSV_LENGTH:
        raise ValueError(f"language must be {MAX_CODING_LANGUAGE_CSV_LENGTH} characters or fewer.")
    parts = [p.strip().lower() for p in trimmed.split(",")]
    if any(not p for p in parts):
        raise ValueError("language CSV contains an empty language entry.")
    seen: set[str] = set()
    cleaned: List[str] = []
    for p in parts:
        if p not in _SUPPORTED_LANG_SET:
            raise ValueError("Unsupported programming language in language field.")
        if p in seen:
            raise ValueError("Duplicate languages are not allowed in language field.")
        seen.add(p)
        cleaned.append(p)
    return ",".join(cleaned)


# ── Test Case ──────────────────────────────────────────────────────────────────


class TestCaseSchema(BaseModel):
    """
    Strict test-case schema preserving exact input and expected_output strings
    (including empty strings, indentation, trailing spaces, and newlines).
    """

    model_config = ConfigDict(extra="forbid")

    input: str
    expected_output: str

    @field_validator("input", mode="before")
    @classmethod
    def validate_input(cls, v: Any) -> str:
        if not isinstance(v, str):
            raise ValueError("Test case input must be a string.")
        if len(v) > MAX_TEST_CASE_FIELD_LENGTH:
            raise ValueError(
                f"Test case input must be {MAX_TEST_CASE_FIELD_LENGTH} characters or fewer."
            )
        return v

    @field_validator("expected_output", mode="before")
    @classmethod
    def validate_expected_output(cls, v: Any) -> str:
        if not isinstance(v, str):
            raise ValueError("Test case expected_output must be a string.")
        if len(v) > MAX_TEST_CASE_FIELD_LENGTH:
            raise ValueError(
                f"Test case expected_output must be {MAX_TEST_CASE_FIELD_LENGTH} characters or fewer."
            )
        return v


# ── Question Schemas ───────────────────────────────────────────────────────────


class CodingQuestionCreate(BaseModel):
    """
    Strict creation schema matching exam_db.coding_questions.

    Rejects unknown and server-controlled fields (id, created_at, etc.).
    Preserves meaningful whitespace in sample_input, sample_output, and
    hidden_test_cases. Does not execute code or test cases.
    """

    model_config = ConfigDict(extra="forbid")

    title: str
    description: str
    difficulty: CodingDifficulty = CodingDifficulty.medium
    language: Optional[str] = None
    allowed_languages: Optional[List[str]] = Field(
        default_factory=lambda: list(SUPPORTED_CODING_LANGUAGES)
    )
    input_format: Optional[str] = None
    output_format: Optional[str] = None
    constraints: Optional[str] = None
    sample_input: Optional[str] = None
    sample_output: Optional[str] = None
    hidden_test_cases: List[TestCaseSchema] = Field(default_factory=list)
    time_limit: Optional[float] = 1.0

    @field_validator("title", mode="before")
    @classmethod
    def validate_title(cls, v: Any) -> str:
        return _validate_required_prose(v, "title", MAX_CODING_TITLE_LENGTH)

    @field_validator("description", mode="before")
    @classmethod
    def validate_description(cls, v: Any) -> str:
        return _validate_required_prose(v, "description", MAX_CODING_DESCRIPTION_LENGTH)

    @field_validator("difficulty", mode="before")
    @classmethod
    def validate_difficulty_field(cls, v: Any) -> str:
        return _validate_difficulty(v)

    @field_validator("language", mode="before")
    @classmethod
    def validate_language_field(cls, v: Any) -> Optional[str]:
        return _validate_legacy_language_csv(v)

    @field_validator("allowed_languages", mode="before")
    @classmethod
    def validate_allowed_languages_field(cls, v: Any) -> List[str]:
        return _validate_allowed_languages(v)

    @field_validator("input_format", mode="before")
    @classmethod
    def validate_input_format(cls, v: Any) -> Optional[str]:
        return _validate_optional_prose(v, "input_format", MAX_CODING_FORMAT_LENGTH)

    @field_validator("output_format", mode="before")
    @classmethod
    def validate_output_format(cls, v: Any) -> Optional[str]:
        return _validate_optional_prose(v, "output_format", MAX_CODING_FORMAT_LENGTH)

    @field_validator("constraints", mode="before")
    @classmethod
    def validate_constraints(cls, v: Any) -> Optional[str]:
        return _validate_optional_prose(v, "constraints", MAX_CODING_CONSTRAINTS_LENGTH)

    @field_validator("sample_input", mode="before")
    @classmethod
    def validate_sample_input(cls, v: Any) -> Optional[str]:
        return _validate_raw_text(v, "sample_input", MAX_CODING_SAMPLE_LENGTH)

    @field_validator("sample_output", mode="before")
    @classmethod
    def validate_sample_output(cls, v: Any) -> Optional[str]:
        return _validate_raw_text(v, "sample_output", MAX_CODING_SAMPLE_LENGTH)

    @field_validator("hidden_test_cases", mode="before")
    @classmethod
    def validate_hidden_test_cases_container(cls, v: Any) -> Any:
        if v is None:
            return []
        if not isinstance(v, list):
            raise ValueError("hidden_test_cases must be a list of test case objects.")
        if len(v) > MAX_HIDDEN_TEST_CASES:
            raise ValueError(
                f"hidden_test_cases may contain at most {MAX_HIDDEN_TEST_CASES} entries."
            )
        return v

    @field_validator("time_limit", mode="before")
    @classmethod
    def validate_time_limit_field(cls, v: Any) -> Optional[float]:
        return _validate_time_limit(v)

    @model_validator(mode="after")
    def validate_cross_field_consistency(self) -> "CodingQuestionCreate":
        # Reconcile legacy CSV language with allowed_languages JSON list.
        if self.language is None:
            allowed = self.allowed_languages or list(SUPPORTED_CODING_LANGUAGES)
            self.allowed_languages = allowed
            self.language = ",".join(allowed)
        elif "allowed_languages" not in self.model_fields_set:
            self.allowed_languages = self.language.split(",")
        else:
            csv_set = set(self.language.split(","))
            list_set = set(self.allowed_languages or [])
            if csv_set != list_set:
                raise ValueError("language CSV and allowed_languages must contain the same languages.")

        # Validate exact duplicate/conflicting hidden test cases and aggregate JSON size.
        seen_inputs: dict[str, str] = {}
        for tc in self.hidden_test_cases:
            if tc.input in seen_inputs:
                if seen_inputs[tc.input] == tc.expected_output:
                    raise ValueError("Duplicate hidden test cases are not allowed.")
                raise ValueError(
                    "Conflicting expected_output values for identical hidden test case input."
                )
            seen_inputs[tc.input] = tc.expected_output

        serialized_bytes = len(
            json.dumps(
                [tc.model_dump() for tc in self.hidden_test_cases],
                ensure_ascii=False,
                separators=(",", ":"),
            ).encode("utf-8")
        )
        if serialized_bytes > MAX_HIDDEN_TEST_CASES_JSON_BYTES:
            raise ValueError(
                f"hidden_test_cases serialized payload must be {MAX_HIDDEN_TEST_CASES_JSON_BYTES} bytes or fewer."
            )

        return self


class CodingQuestionUpdate(BaseModel):
    """
    Request schema retained for PUT /coding-questions/{id}.
    Content-changing edits are temporarily disabled (HTTP 409) until safe
    question versioning is supported.
    """

    model_config = ConfigDict(extra="forbid")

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


class CodingQuestionOut(BaseModel):
    """
    Authorized superadmin coding-question response schema (includes hidden_test_cases).
    Permissive read types preserve visibility of legacy/malformed historical rows.
    """

    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    description: str
    difficulty: str
    language: Optional[str] = None
    allowed_languages: Any = None
    input_format: Optional[str] = None
    output_format: Optional[str] = None
    constraints: Optional[str] = None
    sample_input: Optional[str] = None
    sample_output: Optional[str] = None
    hidden_test_cases: Any = None
    time_limit: Optional[float] = None
    created_at: Optional[datetime] = None

    @field_validator("difficulty", mode="before")
    @classmethod
    def coerce_difficulty(cls, v: Any) -> Optional[str]:
        return _enum_or_str(v)


# ── Candidate-facing question (hides hidden_test_cases) ───────────────────────


class CodingQuestionPublic(BaseModel):
    """Stripped-down question returned to candidates — no hidden test cases."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    description: str
    difficulty: str
    allowed_languages: Optional[List[str]] = list(SUPPORTED_CODING_LANGUAGES)
    input_format: Optional[str] = None
    output_format: Optional[str] = None
    constraints: Optional[str] = None
    sample_input: Optional[str] = None
    sample_output: Optional[str] = None
    time_limit: Optional[float] = 1.0
    question_number: Optional[int] = 1
    total_questions: Optional[int] = 1


# ── Run Code (no submission) ───────────────────────────────────────────────────


class RunCodeRequest(BaseModel):
    exam_id: int
    code: str
    language: str           # 'python' | 'java' | 'cpp' | 'javascript' | 'c'
    custom_input: Optional[str] = ""

    @field_validator("exam_id", mode="before")
    @classmethod
    def validate_exam_id(cls, v: Any) -> int:
        if isinstance(v, bool) or not isinstance(v, int) or v < 1:
            raise ValueError("exam_id must be a positive integer.")
        return v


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

    @field_validator("exam_id", "question_id", mode="before")
    @classmethod
    def validate_positive_ids(cls, v: Any, info) -> int:
        if isinstance(v, bool) or not isinstance(v, int) or v < 1:
            raise ValueError(f"{info.field_name} must be a positive integer.")
        return v


class ExamCodeSubmitResponse(BaseModel):
    submission_id: Optional[int] = None
    passed_tests: Optional[int] = None
    total_tests: Optional[int] = None
    score: Optional[float] = None  # Verified test correctness on 0–100 scale; None when unavailable
    status: str  # 'passed' | 'partial' | 'failed' | 'compile_error' | 'runtime_error' | 'error'
    execution_time: Optional[float] = None
    has_next_question: bool = False
    message: Optional[str] = None
    test_results: Optional[List[Any]] = None
    error_kind: Optional[str] = None


# ── Legacy submit (kept for backward compat) ──────────────────────────────────


class CodeSubmit(BaseModel):
    question_id: int
    code: str
    language: str


class CodeSubmissionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    question_id: int
    code: str
    language: str
    status: CodingStatus
    score: Optional[float] = None  # Verified test correctness 0–100; None when unavailable/withheld
    passed_tests: Optional[int] = None
    total_tests: Optional[int] = None
    score_basis: Optional[str] = None
    execution_time: Optional[float] = None
    memory_used: Optional[float] = None
    created_at: Optional[datetime] = None
    test_results: Optional[List[Any]] = None
    message: Optional[str] = None


# ── Next Question Response ─────────────────────────────────────────────────────


class NextQuestionResponse(BaseModel):
    has_next: bool
    message: str
    question: Optional[CodingQuestionPublic] = None
