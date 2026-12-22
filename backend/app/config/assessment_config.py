"""
config/assessment_config.py
---------------------------
Default-disabled, fail-closed server-side activation guards for applicant
assessment execution and AI interview workflows (Step 9B-1.1).

Design rules:
  - Default configuration disables every applicant assessment workflow.
  - Missing, empty, or invalid environment values strictly fail closed (False).
  - Only the exact value "true" (case-insensitive after stripping whitespace)
    enables an individual assessment capability via server-side environment
    configuration. There is NO public HTTP activation endpoint or client toggle.
  - Legacy behavioral ingestion, punitive warning counters, proctoring logs,
    and automated surveillance/decision-scoring paths have NO activation switch
    and remain unconditionally unavailable (HTTP 503 / WS close).
  - Do NOT enable these flags in development until all Stage 9 activation
    gates are satisfied and approved.
"""

import logging
import os

from fastapi import HTTPException, status

logger = logging.getLogger(__name__)

ENV_MCQ_ENABLED = "ASSESSMENT_MCQ_ENABLED"
ENV_CODING_ENABLED = "ASSESSMENT_CODING_ENABLED"
ENV_AI_INTERVIEW_ENABLED = "ASSESSMENT_AI_INTERVIEW_ENABLED"

# Server-authoritative exam deadline defaults (minutes)
DEFAULT_EXAM_DURATION_MINUTES = 60
MAX_DEADLINE_EXTENSION_MINUTES = 240


def _parse_strict_flag(env_name: str) -> bool:
    """
    Fail-closed boolean parser for server-side assessment activation flags.

    Accepts only "true" to enable and "false" (or unset/empty) to disable.
    Any unexpected/invalid value logs a warning and returns False.
    """
    raw = os.getenv(env_name)
    if raw is None:
        return False
    normalized = raw.strip().lower()
    if normalized == "" or normalized == "false":
        return False
    if normalized == "true":
        return True
    logger.warning(
        "[ASSESSMENT-GATE] Invalid value for %s; failing closed (disabled).",
        env_name,
    )
    return False


def is_mcq_exam_enabled() -> bool:
    return _parse_strict_flag(ENV_MCQ_ENABLED)


def is_coding_assessment_enabled() -> bool:
    return _parse_strict_flag(ENV_CODING_ENABLED)


def is_ai_interview_enabled() -> bool:
    return _parse_strict_flag(ENV_AI_INTERVIEW_ENABLED)


def require_mcq_exam_enabled() -> None:
    if not is_mcq_exam_enabled():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="MCQ assessments are currently disabled pending review and activation.",
        )


def require_coding_assessment_enabled() -> None:
    if not is_coding_assessment_enabled():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Coding assessments are currently disabled pending review and activation.",
        )


def require_ai_interview_enabled() -> None:
    if not is_ai_interview_enabled():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="AI interviews are currently disabled pending review and activation.",
        )


def require_legacy_monitoring_disabled(feature: str = "Automated monitoring") -> None:
    """
    Unconditional fail-closed guard for legacy behavioral tracking, proctoring
    event ingestion, punitive warnings, and automated decision re-scoring.
    Has no environment override or activation switch.
    """
    raise HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail=f"{feature} is disabled and unavailable.",
    )
