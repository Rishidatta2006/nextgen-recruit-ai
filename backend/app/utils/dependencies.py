"""
utils/dependencies.py
---------------------
Reusable FastAPI dependency factories and backend middleware guards.

All authorization checks here are BACKEND-ENFORCED.
Frontend validation is NEVER trusted or relied upon.
"""

import logging
from fastapi import Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.user import User
from app.models.application import Application
from app.utils.security import get_current_user
from app.config.ats_config import ATS_SCORE_THRESHOLD, EXAM_PASS_THRESHOLD

logger = logging.getLogger(__name__)

# ───────────────────────────────────────────────────────────────────────────────
# ATS MIDDLEWARE — BACKEND ENFORCED (not relying on frontend)
# ATS_THRESHOLD = 60%  (matches ATS_SCORE_THRESHOLD in ats_config.py)
# Any applicant with ats_score < 60 or eligibility_status != 1 CANNOT access the exam.
# DO NOT bypass this check from any frontend route.
# ───────────────────────────────────────────────────────────────────────────────
ATS_THRESHOLD: float = 60.0   # percentage — source of truth for exam eligibility


# ── Role guard ──────────────────────────────────────────────────────────────────

def require_role(*roles: str):
    """
    Dependency factory: raises HTTP 403 if the current user's role is not
    in the allowed roles list.

    Usage:
        @router.get("/endpoint")
        def my_route(current_user: User = Depends(require_role("recruiter"))):
            ...
    """
    def _check(current_user: User = Depends(get_current_user)) -> User:
        if current_user.role not in roles:
            allowed = " or ".join(f'"{r}"' for r in roles)
            raise HTTPException(
                status_code=403,
                detail=f"Access denied. This endpoint requires role: {allowed}."
            )
        return current_user
    return _check


# ── ATS Eligibility Middleware (checkATSEligibility) ──────────────────────────────

def check_ats_eligibility(application_id: int, db: Session) -> Application:
    """
    checkATSEligibility — BACKEND MIDDLEWARE (not frontend)
    -------------------------------------------------------
    Validates that the given application has passed ATS screening.

    Rules
    -----
    1. Application must exist in DB (404 if not).
    2. eligibility_status == 0  → ATS still processing → HTTP 403 (try again).
    3. eligibility_status != 1  → ATS FAILED → HTTP 403 (blocked).
    4. ats_score < ATS_THRESHOLD (60.0%)  → HTTP 403 (blocked).

    IMPORTANT: This check is performed on EVERY exam start request.
    Frontend is NEVER trusted. Even if a UI bug skips the check, this
    middleware will block ineligible applicants at the API layer.

    Raises:
        HTTP 404 if application not found.
        HTTP 403 if ATS pending, failed, or below threshold.

    Returns:
        Application ORM object on success (ATS passed).
    """
    application = db.query(Application).filter(
        Application.application_id == application_id
    ).first()

    if not application:
        logger.warning(
            "[ATS-MIDDLEWARE] APPLICATION NOT FOUND — application_id=%d",
            application_id,
        )
        raise HTTPException(status_code=404, detail="Application not found.")

    ats_score  = application.ats_score or 0.0
    elig_status = application.eligibility_status

    # ── MANDATORY DEBUG LOG — always log the ATS decision ──────────────────────
    logger.info(
        "[ATS-MIDDLEWARE] EVALUATING — application_id=%d | ats_score=%.2f%% | "
        "eligibility_status=%d | threshold=%.1f%%",
        application_id, ats_score, elig_status, ATS_THRESHOLD,
    )

    if elig_status == 0:
        logger.warning(
            "[ATS-MIDDLEWARE] BLOCKED (pending) — application_id=%d | "
            "ats_score=%.2f%% | status=pending (0)",
            application_id, ats_score,
        )
        raise HTTPException(
            status_code=403,
            detail=(
                "Your ATS evaluation is still in progress. "
                "Please wait a few moments and try again."
            )
        )

    if elig_status != 1:
        logger.warning(
            "[ATS-MIDDLEWARE] BLOCKED (not eligible) — application_id=%d | "
            "ats_score=%.2f%% | eligibility_status=%d | threshold=%.1f%%",
            application_id, ats_score, elig_status, ATS_THRESHOLD,
        )
        raise HTTPException(
            status_code=403,
            detail=(
                f"You are not eligible for this exam. "
                f"Your ATS score ({ats_score:.1f}%) did not meet the "
                f"minimum threshold of {ATS_THRESHOLD:.0f}%. "
                "Please apply to other positions that better match your profile."
            )
        )

    # Double-check numeric score even if eligibility_status is set to 1
    if ats_score < ATS_THRESHOLD:
        logger.warning(
            "[ATS-MIDDLEWARE] BLOCKED (score below threshold despite status=1) — "
            "application_id=%d | ats_score=%.2f%% < threshold=%.1f%%",
            application_id, ats_score, ATS_THRESHOLD,
        )
        raise HTTPException(
            status_code=403,
            detail=(
                f"Your ATS score ({ats_score:.1f}%) is below the required "
                f"{ATS_THRESHOLD:.0f}% threshold. Exam access denied."
            )
        )

    logger.info(
        "[ATS-MIDDLEWARE] PASSED — application_id=%d | ats_score=%.2f%% ≥ %.1f%% | "
        "eligibility_status=1 — exam access GRANTED",
        application_id, ats_score, ATS_THRESHOLD,
    )
    return application


def check_exam_passed(application_id: int, db: Session) -> bool:
    """
    Helper to check if an applicant has passed the exam for a given application.
    Returns True if exam passed, False otherwise.
    Does NOT raise — callers decide error handling.
    """
    from app.models.exam import ExamSession
    from app.models.result import ExamResult

    session = db.query(ExamSession).filter(
        ExamSession.application_id == application_id
    ).first()

    if not session:
        return False

    result = db.query(ExamResult).filter(
        ExamResult.exam_id == session.exam_id
    ).first()

    if not result:
        return False

    return result.percentage >= EXAM_PASS_THRESHOLD
