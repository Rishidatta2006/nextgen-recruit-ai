"""
services/judge0_service.py
---------------------------
HTTP client for Judge0 CE (local code execution sandbox).

ACTION 2.4 FIX — Concurrent test case execution:
  submit_code_judge0() now runs ALL test cases concurrently via asyncio.gather()
  instead of sequentially. This reduces execution time from:
    N × avg_latency  →  max(individual_latencies)
  For 10 test cases @ 2s each: 20s → ~2s.

Also fixes hardcoded JUDGE0_BASE_URL → reads from environment variable.
"""

import asyncio
import logging
import os
from typing import Any, Dict, List

import httpx

logger = logging.getLogger(__name__)

# Judge0 language ID mapping
LANGUAGE_MAP: dict[str, int] = {
    "python":     71,   # Python (3.8.1)
    "java":       62,   # Java (OpenJDK 13.0.1)
    "cpp":        54,   # C++ (GCC 9.2.0)
    "javascript": 63,   # Node.js (12.14.0)
    "c":          50,   # C (GCC 9.2.0)
}

LANGUAGE_DISPLAY: dict[str, str] = {
    "python":     "Python 3",
    "java":       "Java",
    "cpp":        "C++",
    "javascript": "JavaScript (Node)",
    "c":          "C",
}

# Read Judge0 base URL from environment — no hardcoded values
JUDGE0_BASE_URL: str = os.environ.get("JUDGE0_BASE_URL", "http://localhost:2358")


async def run_code_judge0(code: str, language: str, stdin: str = "") -> Dict[str, Any]:
    """
    Run code once against a custom stdin input without checking expected output.
    Used by the 'Run' button — returns raw stdout/stderr/time.
    """
    lang_id = LANGUAGE_MAP.get(language.lower())
    if not lang_id:
        return {
            "stdout": None,
            "stderr": f"Unsupported language: {language}. Supported: {', '.join(LANGUAGE_MAP)}",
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

            if response.status_code in (200, 201):
                data = response.json()
                status_id = data.get("status", {}).get("id", 0)
                status_desc = data.get("status", {}).get("description", "Unknown")

                run_status = {3: "success", 6: "compile_error", 5: "timeout"}.get(status_id, "error")

                return {
                    "stdout": data.get("stdout"),
                    "stderr": data.get("stderr"),
                    "compile_output": data.get("compile_output"),
                    "execution_time": float(data.get("time") or 0.0),
                    "status": run_status,
                    "status_description": status_desc,
                }
            else:
                return {
                    "stdout": None,
                    "stderr": f"Judge0 API returned HTTP {response.status_code}",
                    "compile_output": None,
                    "execution_time": None,
                    "status": "error",
                    "status_description": "API Error",
                }

    except Exception as exc:
        logger.error("[Judge0] run_code_judge0 failed: %s", exc)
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
    Run a single test case against Judge0 and return a result dict.
    Designed to be called concurrently via asyncio.gather().
    """
    payload = {
        "source_code": code,
        "language_id": lang_id,
        "stdin": test_case.get("input", ""),
        "expected_output": test_case.get("expected_output", ""),
        "cpu_time_limit": time_limit,
    }
    url = f"{JUDGE0_BASE_URL}/submissions?base64_encoded=false&wait=true"

    try:
        response = await client.post(url, json=payload, timeout=20.0)

        if response.status_code in (200, 201):
            data = response.json()
            status_id = data.get("status", {}).get("id")
            is_passed = (status_id == 3)  # 3 = Accepted

            t_time = float(data.get("time") or 0.0)
            t_mem  = float(data.get("memory") or 0.0)

            return {
                "id":             index,
                "passed":         is_passed,
                "status":         data.get("status", {}).get("description"),
                "time":           t_time,
                "memory":         t_mem,
                "stdout":         data.get("stdout"),
                "stderr":         data.get("stderr"),
                "compile_output": data.get("compile_output"),
            }
        else:
            logger.warning("[Judge0] Test %d: HTTP %d", index, response.status_code)
            return {
                "id":     index,
                "passed": False,
                "status": f"Judge0 HTTP {response.status_code}",
                "time": 0.0,
                "memory": 0.0,
            }

    except Exception as exc:
        logger.error("[Judge0] Test case %d failed: %s", index, exc)
        return {
            "id":     index,
            "passed": False,
            "status": "Execution Engine Unreachable",
            "time": 0.0,
            "memory": 0.0,
        }


def validate_usable_test_cases(test_cases: Any) -> bool:
    """
    Return True only when test_cases is a non-empty list of dicts each holding
    string 'input' and 'expected_output' keys. Prevents empty/malformed test
    cases from silently auto-passing.
    """
    if not isinstance(test_cases, list) or len(test_cases) == 0:
        return False
    for tc in test_cases:
        if (
            not isinstance(tc, dict)
            or not isinstance(tc.get("input"), str)
            or not isinstance(tc.get("expected_output"), str)
        ):
            return False
    return True


async def submit_code_judge0(
    code: str,
    language: str,
    test_cases: List[Dict[str, str]],
    time_limit: float = 2.0,
) -> Dict[str, Any]:
    """
    Submit code to Judge0 against hidden test cases.

    ACTION 2.4 FIX: All test cases are executed CONCURRENTLY via asyncio.gather().
    Performance improvement: 10 tests × 2s = 20s → ~2s wall clock time.

    Returns total passed tests, per-test results, total time, max memory, and overall status.
    """
    if not validate_usable_test_cases(test_cases):
        return {
            "error": "No usable hidden test cases configured.",
            "status": "error",
            "passed_tests": 0,
            "total_tests": 0,
            "score_percentage": 0.0,
            "total_time": 0.0,
            "max_memory": 0.0,
            "results": [],
        }

    lang_id = LANGUAGE_MAP.get(language.lower())
    if not lang_id:
        return {
            "error": f"Unsupported language: {language}",
            "status": "error",
            "passed_tests": 0,
            "total_tests": len(test_cases),
            "score_percentage": 0.0,
            "total_time": 0.0,
            "max_memory": 0.0,
            "results": [],
        }

    total_tests = len(test_cases)

    # ── CONCURRENT EXECUTION ─────────────────────────────────────────────────
    # All test cases are submitted simultaneously — latency is max() not sum()
    async with httpx.AsyncClient() as client:
        tasks = [
            _run_single_test(client, code, lang_id, tc, time_limit, i + 1)
            for i, tc in enumerate(test_cases)
        ]
        results: list = await asyncio.gather(*tasks, return_exceptions=True)

    # Handle any unexpected exceptions from gather
    safe_results = []
    for i, r in enumerate(results):
        if isinstance(r, Exception):
            logger.error("[Judge0] gather exception for test %d: %s", i + 1, r)
            safe_results.append({"id": i + 1, "passed": False, "status": "Internal Error", "time": 0.0, "memory": 0.0})
        else:
            safe_results.append(r)

    passed_tests = sum(1 for r in safe_results if r.get("passed"))
    total_time   = sum(r.get("time", 0.0) for r in safe_results)
    max_memory   = max((r.get("memory", 0.0) for r in safe_results), default=0.0)

    overall_status = (
        "passed"  if passed_tests == total_tests
        else "partial" if passed_tests > 0
        else "failed"
    )

    logger.info(
        "[Judge0] submit_code_judge0 complete — %d/%d passed | total_time=%.2fs | status=%s",
        passed_tests, total_tests, total_time, overall_status,
    )

    return {
        "total_tests":      total_tests,
        "passed_tests":     passed_tests,
        "score_percentage": (passed_tests / total_tests * 100) if total_tests > 0 else 0.0,
        "total_time":       total_time,
        "max_memory":       max_memory,
        "results":          safe_results,
        "status":           overall_status,
    }
