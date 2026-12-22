"""
services/judge0_service.py
---------------------------
HTTP client and fail-closed validation/classification helpers for Judge0 CE.

Step 9B-1.1 changes:
  - Strict hidden test-case validation (missing, empty, non-array legacy JSON,
    malformed objects, invalid types, duplicates, conflicting outputs, and
    invalid time_limit values) while preserving meaningful empty strings.
  - Conservative allowed-language validation against SUPPORTED_CODING_LANGUAGES
    and legacy CSV / JSON fields (never silently substitutes a different language).
  - Strict technical-error classification: HTTP 429/500/503/other non-200/201,
    connection errors, timeouts, malformed JSON, missing fields, queued/incomplete
    states, Judge0 internal/exec-format errors, unknown status IDs, and internal
    exceptions are NEVER converted into candidate failures.
  - If ANY required test evaluation is unavailable, the overall evaluation
    status is "error" and score_percentage / passed_tests are None.
  - Error messages never echo raw HTTP bodies, submitted code, hidden test cases,
    or exception details.
  - External Judge0 language IDs are preserved unchanged pending Step 9B-2
    verification against a real execution instance.
"""

import asyncio
import logging
import math
import os
from typing import Any, Dict, List, Optional, Tuple

import httpx

logger = logging.getLogger(__name__)

# Judge0 language ID mapping — preserved unchanged pending live instance check (Step 9B-2)
LANGUAGE_MAP: dict[str, int] = {
    "python": 71,      # Python (3.8.1)
    "java": 62,        # Java (OpenJDK 13.0.1)
    "cpp": 54,         # C++ (GCC 9.2.0)
    "javascript": 63,  # Node.js (12.14.0)
    "c": 50,           # C (GCC 9.2.0)
}

SUPPORTED_CODING_LANGUAGES: tuple[str, ...] = tuple(LANGUAGE_MAP.keys())
_SUPPORTED_LANG_SET: frozenset[str] = frozenset(SUPPORTED_CODING_LANGUAGES)

LANGUAGE_DISPLAY: dict[str, str] = {
    "python": "Python 3",
    "java": "Java",
    "cpp": "C++",
    "javascript": "JavaScript (Node)",
    "c": "C",
}

MIN_TIME_LIMIT_SECONDS = 0.1
MAX_TIME_LIMIT_SECONDS = 15.0

# Read Judge0 base URL from environment — no hardcoded secrets
JUDGE0_BASE_URL: str = os.environ.get("JUDGE0_BASE_URL", "http://localhost:2358")

# Canonical Judge0 CE status IDs
_STATUS_ACCEPTED = 3
_STATUS_WRONG_ANSWER = 4
_STATUS_TIME_LIMIT_EXCEEDED = 5
_STATUS_COMPILATION_ERROR = 6
_STATUS_RUNTIME_ERRORS: frozenset[int] = frozenset({7, 8, 9, 10, 11, 12})
_STATUS_INCOMPLETE: frozenset[int] = frozenset({1, 2})  # In Queue / Processing
_STATUS_ENGINE_ERRORS: frozenset[int] = frozenset({13, 14})  # Internal Error / Exec Format Error

_CANONICAL_STATUS_DESCRIPTIONS: dict[int, str] = {
    3: "Accepted",
    4: "Wrong Answer",
    5: "Time Limit Exceeded",
    6: "Compilation Error",
    7: "Runtime Error (SIGSEGV)",
    8: "Runtime Error (SIGXFSZ)",
    9: "Runtime Error (SIGFPE)",
    10: "Runtime Error (SIGABRT)",
    11: "Runtime Error (NZEC)",
    12: "Runtime Error (Other)",
}

_SAFE_ENGINE_ERROR_MSG = (
    "Code evaluation is temporarily unavailable. Your submission was not graded or recorded."
)


def _error_eval(error_kind: str, message: str = _SAFE_ENGINE_ERROR_MSG, total_tests: Optional[int] = None) -> Dict[str, Any]:
    """Return a canonical unavailable evaluation result with zero fabricated numeric scores."""
    return {
        "error": message,
        "error_kind": error_kind,
        "status": "error",
        "passed_tests": None,
        "total_tests": total_tests,
        "score_percentage": None,
        "total_time": None,
        "max_memory": None,
        "results": [],
    }


def _safe_non_negative_float(value: Any) -> Tuple[bool, Optional[float]]:
    """
    Parse optional numeric execution telemetry (time/memory).
    Accepts None, int, float, or numeric string representing a finite value >= 0.
    Rejects booleans, NaN, Inf, negatives, or non-numeric strings.
    """
    if value is None:
        return True, None
    if isinstance(value, bool):
        return False, None
    if isinstance(value, (int, float)):
        parsed = float(value)
    elif isinstance(value, str):
        stripped = value.strip()
        if not stripped:
            return True, None
        try:
            parsed = float(stripped)
        except ValueError:
            return False, None
    else:
        return False, None

    if not math.isfinite(parsed) or parsed < 0.0:
        return False, None
    return True, parsed


def validate_time_limit(time_limit: Any) -> Tuple[bool, Optional[float], Optional[str]]:
    """
    Validate a coding question's time_limit in seconds.
    Rejects None, booleans, non-numeric values, NaN/Inf, and values outside
    [MIN_TIME_LIMIT_SECONDS, MAX_TIME_LIMIT_SECONDS].
    """
    if time_limit is None or isinstance(time_limit, bool) or not isinstance(time_limit, (int, float)):
        return False, None, "Question time limit is missing or invalid."
    val = float(time_limit)
    if not math.isfinite(val):
        return False, None, "Question time limit must be a finite number."
    if val < MIN_TIME_LIMIT_SECONDS or val > MAX_TIME_LIMIT_SECONDS:
        return False, None, "Question time limit is outside the permitted evaluation range."
    return True, val, None


def validate_test_cases_detail(test_cases: Any) -> Tuple[bool, Optional[str]]:
    """
    Validate hidden test cases for evaluation safety.

    Rejects:
      - None or non-list legacy JSON
      - Empty lists
      - Non-dict entries or entries missing 'input' / 'expected_output'
      - Non-string 'input' / 'expected_output' values
      - Duplicate (input, expected_output) entries
      - Conflicting expected_output values for identical input

    Preserves meaningful empty-string inputs and expected outputs ("").
    Does NOT enforce an unapproved minimum count beyond non-empty.
    """
    if not isinstance(test_cases, list) or len(test_cases) == 0:
        return False, "This coding question has no usable hidden test cases configured for evaluation."

    seen_inputs: dict[str, str] = {}
    for tc in test_cases:
        if not isinstance(tc, dict):
            return False, "This coding question contains malformed hidden test case configuration."
        if "input" not in tc or "expected_output" not in tc:
            return False, "This coding question contains incomplete hidden test case configuration."
        tc_in = tc["input"]
        tc_out = tc["expected_output"]
        if not isinstance(tc_in, str) or not isinstance(tc_out, str):
            return False, "This coding question contains invalid hidden test case data types."
        if tc_in in seen_inputs:
            if seen_inputs[tc_in] == tc_out:
                return False, "This coding question contains duplicate hidden test case configuration."
            return False, "This coding question contains conflicting hidden test case configuration."
        seen_inputs[tc_in] = tc_out

    return True, None


def validate_usable_test_cases(test_cases: Any) -> bool:
    """Boolean wrapper around validate_test_cases_detail() for callers."""
    ok, _ = validate_test_cases_detail(test_cases)
    return ok


def resolve_allowed_languages(
    allowed_languages: Any,
    legacy_language: Any = None,
) -> Tuple[bool, Optional[List[str]], Optional[str]]:
    """
    Conservatively resolve allowed languages from JSON and legacy CSV fields.

    Fails closed on:
      - Missing configuration (both fields absent/blank)
      - Non-list allowed_languages JSON (e.g., legacy string "pascal")
      - Empty list, non-string entries, duplicate languages, or unsupported names
      - Empty CSV segments, duplicates, or unsupported names in legacy language
      - Disagreement between allowed_languages JSON and legacy language CSV
    """
    json_langs: Optional[List[str]] = None
    if allowed_languages is not None:
        if not isinstance(allowed_languages, list) or len(allowed_languages) == 0:
            return False, None, "Question allowed-languages configuration is invalid."
        seen: set[str] = set()
        cleaned: List[str] = []
        for entry in allowed_languages:
            if not isinstance(entry, str):
                return False, None, "Question allowed-languages configuration is invalid."
            lang = entry.strip().lower()
            if not lang or lang not in _SUPPORTED_LANG_SET or lang in seen:
                return False, None, "Question allowed-languages configuration is unsupported or ambiguous."
            seen.add(lang)
            cleaned.append(lang)
        json_langs = cleaned

    csv_langs: Optional[List[str]] = None
    if legacy_language is not None:
        if not isinstance(legacy_language, str):
            return False, None, "Question legacy language configuration is invalid."
        trimmed = legacy_language.strip()
        if trimmed:
            if trimmed.lower() == "all":
                csv_langs = list(SUPPORTED_CODING_LANGUAGES)
            else:
                parts = [p.strip().lower() for p in trimmed.split(",")]
                seen_csv: set[str] = set()
                cleaned_csv: List[str] = []
                for p in parts:
                    if not p or p not in _SUPPORTED_LANG_SET or p in seen_csv:
                        return False, None, "Question legacy language configuration is unsupported or ambiguous."
                    seen_csv.add(p)
                    cleaned_csv.append(p)
                csv_langs = cleaned_csv

    if json_langs is None and csv_langs is None:
        return False, None, "Question allowed languages are not configured."
    if json_langs is not None and csv_langs is not None:
        if set(json_langs) != set(csv_langs):
            return False, None, "Question language configuration is inconsistent."
        return True, json_langs, None
    return True, (json_langs if json_langs is not None else csv_langs), None


def validate_requested_language(
    requested_language: Any,
    allowed_languages: List[str],
) -> Tuple[bool, Optional[str], Optional[str]]:
    """Validate requested coding language against supported and question-allowed sets."""
    if not isinstance(requested_language, str):
        return False, None, "Requested programming language is invalid."
    normalized = requested_language.strip().lower()
    if not normalized or normalized not in _SUPPORTED_LANG_SET:
        return False, None, "Requested programming language is not supported."
    if normalized not in {lang.lower() for lang in allowed_languages}:
        return False, None, "Requested programming language is not allowed for this question."
    return True, normalized, None


def validate_coding_question_config(
    question: Any,
) -> Tuple[bool, Optional[Dict[str, Any]], Optional[str]]:
    """
    Validate all evaluation-critical fields of a CodingQuestion record.
    Returns (True, {"test_cases", "time_limit", "allowed_languages"}, None)
    when usable, or (False, None, safe_message) otherwise.
    """
    if question is None:
        return False, None, "Coding question is unavailable."

    tc_ok, tc_err = validate_test_cases_detail(getattr(question, "hidden_test_cases", None))
    if not tc_ok:
        return False, None, tc_err

    tl_ok, tl_val, tl_err = validate_time_limit(getattr(question, "time_limit", None))
    if not tl_ok:
        return False, None, tl_err

    lang_ok, allowed, lang_err = resolve_allowed_languages(
        getattr(question, "allowed_languages", None),
        getattr(question, "language", None),
    )
    if not lang_ok:
        return False, None, lang_err

    return (
        True,
        {
            "test_cases": question.hidden_test_cases,
            "time_limit": tl_val,
            "allowed_languages": allowed,
        },
        None,
    )


def _classify_judge0_payload(data: Any) -> Dict[str, Any]:
    """
    Strictly validate and classify a single Judge0 submission response payload.
    Never converts missing fields, malformed JSON, incomplete queue states,
    engine errors, or unknown status IDs into candidate failures.
    """
    if not isinstance(data, dict):
        return {"category": "infrastructure_error", "error_kind": "malformed_response"}

    status_obj = data.get("status")
    if not isinstance(status_obj, dict):
        return {"category": "infrastructure_error", "error_kind": "malformed_response"}

    status_id = status_obj.get("id")
    if isinstance(status_id, bool) or not isinstance(status_id, int):
        return {"category": "infrastructure_error", "error_kind": "malformed_response"}

    time_ok, t_time = _safe_non_negative_float(data.get("time"))
    mem_ok, t_mem = _safe_non_negative_float(data.get("memory"))
    if not time_ok or not mem_ok:
        return {"category": "infrastructure_error", "error_kind": "malformed_response"}

    if status_id in _STATUS_INCOMPLETE:
        return {"category": "infrastructure_error", "error_kind": "incomplete_execution"}
    if status_id in _STATUS_ENGINE_ERRORS:
        return {"category": "infrastructure_error", "error_kind": "execution_engine_error"}

    if status_id not in _CANONICAL_STATUS_DESCRIPTIONS:
        return {"category": "infrastructure_error", "error_kind": "unknown_status"}

    raw_desc = status_obj.get("description")
    description = (
        raw_desc.strip()[:100]
        if isinstance(raw_desc, str) and raw_desc.strip()
        else _CANONICAL_STATUS_DESCRIPTIONS[status_id]
    )

    if status_id == _STATUS_ACCEPTED:
        category = "passed"
    elif status_id == _STATUS_WRONG_ANSWER:
        category = "wrong_answer"
    elif status_id == _STATUS_TIME_LIMIT_EXCEEDED:
        category = "timeout"
    elif status_id == _STATUS_COMPILATION_ERROR:
        category = "compile_error"
    else:
        category = "runtime_error"

    return {
        "category": category,
        "error_kind": None,
        "passed": status_id == _STATUS_ACCEPTED,
        "status": description,
        "time": t_time,
        "memory": t_mem,
        "stdout": data.get("stdout") if isinstance(data.get("stdout"), str) or data.get("stdout") is None else None,
        "stderr": data.get("stderr") if isinstance(data.get("stderr"), str) or data.get("stderr") is None else None,
        "compile_output": (
            data.get("compile_output")
            if isinstance(data.get("compile_output"), str) or data.get("compile_output") is None
            else None
        ),
    }


def _classify_http_status(status_code: int) -> str:
    if status_code == 429:
        return "rate_limited"
    return "http_error"


async def run_code_judge0(code: str, language: str, stdin: str = "") -> Dict[str, Any]:
    """
    Run code once against custom stdin without grading expected output.
    Returns sanitized technical errors without echoing raw external bodies or exceptions.
    """
    if not isinstance(language, str):
        return {
            "stdout": None,
            "stderr": "Requested programming language is invalid.",
            "compile_output": None,
            "execution_time": None,
            "status": "error",
            "status_description": "Unsupported Language",
        }
    lang_norm = language.strip().lower()
    lang_id = LANGUAGE_MAP.get(lang_norm)
    if not lang_id:
        return {
            "stdout": None,
            "stderr": f"Unsupported language. Supported: {', '.join(SUPPORTED_CODING_LANGUAGES)}",
            "compile_output": None,
            "execution_time": None,
            "status": "error",
            "status_description": "Unsupported Language",
        }

    payload = {
        "source_code": code,
        "language_id": lang_id,
        "stdin": stdin or "",
    }

    try:
        async with httpx.AsyncClient() as client:
            url = f"{JUDGE0_BASE_URL}/submissions?base64_encoded=false&wait=true"
            response = await client.post(url, json=payload, timeout=20.0)

            if response.status_code not in (200, 201):
                logger.warning("[Judge0] run_code_judge0 HTTP %d", response.status_code)
                err_desc = "Execution Rate Limited" if response.status_code == 429 else "Execution Service Error"
                return {
                    "stdout": None,
                    "stderr": "Code execution engine is currently unavailable. Please try again shortly.",
                    "compile_output": None,
                    "execution_time": None,
                    "status": "error",
                    "status_description": err_desc,
                }

            try:
                data = response.json()
            except ValueError:
                logger.warning("[Judge0] run_code_judge0 malformed JSON response.")
                return {
                    "stdout": None,
                    "stderr": "Code execution engine returned an invalid response.",
                    "compile_output": None,
                    "execution_time": None,
                    "status": "error",
                    "status_description": "Malformed Response",
                }

            classified = _classify_judge0_payload(data)
            if classified["category"] == "infrastructure_error":
                logger.warning("[Judge0] run_code_judge0 unavailable (%s).", classified["error_kind"])
                return {
                    "stdout": None,
                    "stderr": "Code execution engine is currently unavailable. Please try again shortly.",
                    "compile_output": None,
                    "execution_time": None,
                    "status": "error",
                    "status_description": "Execution Engine Unavailable",
                }

            cat = classified["category"]
            run_status = {
                "passed": "success",
                "compile_error": "compile_error",
                "timeout": "timeout",
                "runtime_error": "error",
                "wrong_answer": "error",
            }.get(cat, "error")

            return {
                "stdout": classified["stdout"],
                "stderr": classified["stderr"],
                "compile_output": classified["compile_output"],
                "execution_time": classified["time"],
                "status": run_status,
                "status_description": classified["status"],
            }

    except httpx.TimeoutException:
        logger.warning("[Judge0] run_code_judge0 timed out.")
        return {
            "stdout": None,
            "stderr": "Code execution request timed out. Please try again shortly.",
            "compile_output": None,
            "execution_time": None,
            "status": "error",
            "status_description": "Execution Timeout",
        }
    except Exception as exc:
        logger.error("[Judge0] run_code_judge0 failed (%s).", type(exc).__name__)
        return {
            "stdout": None,
            "stderr": "Code execution engine is currently unavailable. Please try again shortly.",
            "compile_output": None,
            "execution_time": None,
            "status": "error",
            "status_description": "Execution Engine Unreachable",
        }


async def _run_single_test(
    client: httpx.AsyncClient,
    code: str,
    lang_id: int,
    test_case: Dict[str, str],
    time_limit: float,
    index: int,
) -> Dict[str, Any]:
    """
    Run a single test case against Judge0 and return a classified result dict.
    Infrastructure/protocol/schema errors return category='infrastructure_error'
    and never pose as candidate test failures.
    """
    payload = {
        "source_code": code,
        "language_id": lang_id,
        "stdin": test_case["input"],
        "expected_output": test_case["expected_output"],
        "cpu_time_limit": time_limit,
    }
    url = f"{JUDGE0_BASE_URL}/submissions?base64_encoded=false&wait=true"

    try:
        response = await client.post(url, json=payload, timeout=20.0)

        if response.status_code not in (200, 201):
            err_kind = _classify_http_status(response.status_code)
            logger.warning("[Judge0] Test %d returned HTTP %d (%s).", index, response.status_code, err_kind)
            return {
                "id": index,
                "category": "infrastructure_error",
                "error_kind": err_kind,
            }

        try:
            data = response.json()
        except ValueError:
            logger.warning("[Judge0] Test %d returned malformed JSON.", index)
            return {
                "id": index,
                "category": "infrastructure_error",
                "error_kind": "malformed_response",
            }

        classified = _classify_judge0_payload(data)
        if classified["category"] == "infrastructure_error":
            logger.warning("[Judge0] Test %d unavailable (%s).", index, classified["error_kind"])
            return {
                "id": index,
                "category": "infrastructure_error",
                "error_kind": classified["error_kind"],
            }

        return {
            "id": index,
            "category": classified["category"],
            "error_kind": None,
            "passed": classified["passed"],
            "status": classified["status"],
            "time": classified["time"],
            "memory": classified["memory"],
            "stdout": classified["stdout"],
            "stderr": classified["stderr"],
            "compile_output": classified["compile_output"],
        }

    except httpx.TimeoutException:
        logger.warning("[Judge0] Test %d timed out.", index)
        return {
            "id": index,
            "category": "infrastructure_error",
            "error_kind": "timeout",
        }
    except httpx.RequestError as exc:
        logger.warning("[Judge0] Test %d connection error (%s).", index, type(exc).__name__)
        return {
            "id": index,
            "category": "infrastructure_error",
            "error_kind": "connection_error",
        }
    except Exception as exc:
        logger.error("[Judge0] Test %d internal error (%s).", index, type(exc).__name__)
        return {
            "id": index,
            "category": "infrastructure_error",
            "error_kind": "internal_error",
        }


async def submit_code_judge0(
    code: str,
    language: str,
    test_cases: List[Dict[str, str]],
    time_limit: float = 2.0,
) -> Dict[str, Any]:
    """
    Submit code to Judge0 against validated hidden test cases.

    If ANY test evaluation is unavailable due to infrastructure failure, HTTP
    error, timeout, malformed response, unknown status, or internal exception,
    the entire evaluation is marked status='error' with score_percentage=None and
    passed_tests=None. Incomplete evidence is never averaged into a grade.
    """
    tc_ok, tc_err = validate_test_cases_detail(test_cases)
    if not tc_ok:
        return _error_eval("invalid_configuration", tc_err or _SAFE_ENGINE_ERROR_MSG, total_tests=None)

    tl_ok, tl_val, tl_err = validate_time_limit(time_limit)
    if not tl_ok:
        return _error_eval("invalid_configuration", tl_err or _SAFE_ENGINE_ERROR_MSG, total_tests=None)

    if not isinstance(language, str):
        return _error_eval("unsupported_language", "Requested programming language is invalid.", total_tests=len(test_cases))
    lang_norm = language.strip().lower()
    lang_id = LANGUAGE_MAP.get(lang_norm)
    if not lang_id:
        return _error_eval("unsupported_language", "Requested programming language is not supported.", total_tests=len(test_cases))

    total_tests = len(test_cases)

    try:
        async with httpx.AsyncClient() as client:
            tasks = [
                _run_single_test(client, code, lang_id, tc, tl_val, i + 1)
                for i, tc in enumerate(test_cases)
            ]
            results: list = await asyncio.gather(*tasks, return_exceptions=True)
    except Exception as exc:
        logger.error("[Judge0] submit_code_judge0 execution error (%s).", type(exc).__name__)
        return _error_eval("internal_error", _SAFE_ENGINE_ERROR_MSG, total_tests=total_tests)

    safe_results: List[Dict[str, Any]] = []
    unavailable_kinds: List[str] = []

    for i, r in enumerate(results):
        if isinstance(r, BaseException):
            logger.error("[Judge0] gather exception for test %d (%s).", i + 1, type(r).__name__)
            unavailable_kinds.append("internal_error")
            continue
        if not isinstance(r, dict) or r.get("category") == "infrastructure_error":
            kind = r.get("error_kind", "internal_error") if isinstance(r, dict) else "malformed_response"
            unavailable_kinds.append(str(kind or "internal_error"))
            continue
        safe_results.append(r)

    if unavailable_kinds or len(safe_results) != total_tests:
        unique_kinds = list(dict.fromkeys(unavailable_kinds))
        primary_kind = (
            "partial_unavailable"
            if len(safe_results) > 0
            else (unique_kinds[0] if len(unique_kinds) == 1 else "execution_unavailable")
        )
        logger.warning(
            "[Judge0] Incomplete/unavailable evaluation — valid=%d/%d error_kind=%s",
            len(safe_results),
            total_tests,
            primary_kind,
        )
        return _error_eval(primary_kind, _SAFE_ENGINE_ERROR_MSG, total_tests=total_tests)

    passed_tests = sum(1 for r in safe_results if r.get("passed") is True)
    score_percentage = round((passed_tests / total_tests) * 100.0, 2)

    times = [r["time"] for r in safe_results if r.get("time") is not None]
    total_time = round(sum(times), 4) if len(times) == total_tests else None

    memories = [r["memory"] for r in safe_results if r.get("memory") is not None]
    max_memory = max(memories) if memories else None

    categories = {r.get("category") for r in safe_results}
    if passed_tests == total_tests:
        overall_status = "passed"
    elif passed_tests > 0:
        overall_status = "partial"
    elif categories == {"compile_error"}:
        overall_status = "compile_error"
    elif categories == {"runtime_error"}:
        overall_status = "runtime_error"
    else:
        overall_status = "failed"

    logger.info(
        "[Judge0] Evaluation complete — %d/%d passed | score=%.2f | status=%s",
        passed_tests,
        total_tests,
        score_percentage,
        overall_status,
    )

    return {
        "error": None,
        "error_kind": None,
        "total_tests": total_tests,
        "passed_tests": passed_tests,
        "score_percentage": score_percentage,
        "total_time": total_time,
        "max_memory": max_memory,
        "results": safe_results,
        "status": overall_status,
    }
