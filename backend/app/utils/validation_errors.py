"""
utils/validation_errors.py
--------------------------
Scoped sanitization of FastAPI RequestValidationError responses strictly for
question-administration endpoints (/admin/questions and /coding-questions) so
submitted question text, answer keys, and hidden test-case values are never
echoed back in Pydantic v2 `input`, `ctx`, or dynamic `msg` payloads.

Preserves field `loc`, error `type`, and generic safe messages compatible with
frontend field-error mappers (adminMcqService.ts and adminCodingService.ts).
"""

from typing import Any, Iterable

CONFIDENTIAL_QUESTION_ADMIN_PREFIXES: tuple[str, ...] = (
    "/admin/questions",
    "/coding-questions",
)

# Strict allow-list mapping from lowercase substring markers to static generic copy.
# Never passes through original Pydantic message text that could embed input values.
_SAFE_MESSAGE_RULES: tuple[tuple[str, str], ...] = (
    ("conflicting expected_output", "Conflicting expected_output values for identical hidden test case input."),
    ("duplicate hidden test", "Duplicate hidden test cases are not allowed."),
    ("serialized payload", "hidden_test_cases serialized payload exceeds the maximum byte limit."),
    ("hidden_test_cases may contain at most", "hidden_test_cases exceeds the maximum permitted entry count."),
    ("all four mcq options must be distinct", "All four MCQ options must be distinct."),
    ("only question_type 'mcq'", "Only question_type 'MCQ' is accepted on this endpoint."),
    ("extra inputs are not permitted", "Extra inputs are not permitted."),
    ("must not be empty", "Value must not be empty."),
    ("characters or fewer", "Value must have fewer characters than the maximum allowed."),
    ("at least one supported language", "allowed_languages must contain at least one supported language."),
    ("duplicate languages", "Duplicate languages are not allowed."),
    ("unsupported programming language", "Unsupported programming language."),
    ("same languages", "language CSV and allowed_languages must contain the same languages."),
    ("time_limit must be", "time_limit must be a finite number within the permitted range."),
    ("field required", "Field required."),
)


def is_confidential_question_admin_path(path: str) -> bool:
    for prefix in CONFIDENTIAL_QUESTION_ADMIN_PREFIXES:
        if path == prefix or path.startswith(prefix + "/"):
            return True
    return False


def _sanitize_error_message(raw_msg: str, err_type: str) -> str:
    if err_type == "missing":
        return "Field required."
    if err_type == "extra_forbidden":
        return "Extra inputs are not permitted."
    low = raw_msg.lower()
    for needle, safe_copy in _SAFE_MESSAGE_RULES:
        if needle in low:
            return safe_copy
    return "Invalid value."


def _sanitize_error_loc(raw_loc: Any, err_type: str) -> list[str | int]:
    """
    Preserve safe schema location tokens while preventing attacker-controlled
    extra-field names from being echoed back in `extra_forbidden` errors.
    """
    if not isinstance(raw_loc, (list, tuple)):
        return []
    loc = [p for p in raw_loc if isinstance(p, (str, int))]
    if err_type == "extra_forbidden" and loc:
        loc[-1] = "<unexpected_field>"
    return loc


def sanitize_question_admin_validation_errors(errors: Iterable[Any]) -> list[dict[str, Any]]:
    sanitized: list[dict[str, Any]] = []
    for err in errors:
        if not isinstance(err, dict):
            continue
        err_type = str(err.get("type", "value_error"))
        raw_msg = str(err.get("msg", ""))
        sanitized.append(
            {
                "type": err_type,
                "loc": _sanitize_error_loc(err.get("loc", ()), err_type),
                "msg": _sanitize_error_message(raw_msg, err_type),
            }
        )
    return sanitized
