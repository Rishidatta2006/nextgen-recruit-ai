"""
utils/application_status.py
---------------------------
Shared, deterministic application outcome and status derivation helper.

Authoritative existing schema fields (no Application.status column exists):
  - Interview.status / Interview.decision
      ordered by (created_at DESC, interview_id DESC)
  - ExamResult.interview_decision / ExamResult.shortlisted
      ordered by result_id DESC on latest ExamSession (exam_id DESC)
  - Application.recruiter_decision / Application.eligibility_status

Chronology limitation (no schema changes made in Step 3B):
  Neither `applications`, `results`, nor `interviews` stores a decision
  timestamp (`updated_at` / `decided_at`). Therefore, when historical rows
  disagree across tables, the schema cannot reliably establish which human
  decision occurred most recently. This module applies deterministic precedence,
  ignores cancelled interviews, logs conflicts without applicant PII, and never
  mutates database records.
"""

from dataclasses import dataclass
import logging
from typing import Optional, Sequence

from sqlalchemy.orm import Session

from app.models.application import Application
from app.models.exam import ExamSession
from app.models.interview import Interview
from app.models.result import ExamResult

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class ApplicationOutcome:
    final_outcome: Optional[str]      # "selected" | "rejected" | None
    status_label: str                 # "Selected" | "Rejected" | "Shortlisted" | "ATS Passed" | "Pending"
    is_shortlisted: bool              # Milestone from latest ExamResult.shortlisted
    interview_scheduled: bool         # True only when latest interview is active ("scheduled") and undecided
    has_conflict: bool                # True when non-cancelled sources disagree on selected vs rejected


def normalize_final_decision(value: Optional[str]) -> Optional[str]:
    """Normalize persisted final decision tokens to 'selected', 'rejected', or None."""
    if value == "selected":
        return "selected"
    if value in ("rejected", "reject"):
        return "rejected"
    return None


def resolve_application_outcome(
    application: Application,
    exam_result: Optional[ExamResult],
    latest_interview: Optional[Interview],
) -> ApplicationOutcome:
    """
    Deterministically derive application outcome and display status without
    double-counting or mutating database records.

    Mutually exclusive final_outcome precedence (cancelled interviews excluded):
      1. Non-cancelled latest Interview.decision in ("selected", "rejected", "reject")
      2. Latest ExamResult.interview_decision in ("selected", "rejected", "reject")
      3. Application.recruiter_decision in ("selected", "rejected", "reject")

    Logs conflicts using application_id and normalized decision tokens only (no PII).
    """
    iv_dec = (
        normalize_final_decision(latest_interview.decision)
        if latest_interview is not None and latest_interview.status != "cancelled"
        else None
    )
    exam_dec = (
        normalize_final_decision(exam_result.interview_decision)
        if exam_result is not None
        else None
    )
    rec_dec = normalize_final_decision(application.recruiter_decision)

    non_null = [d for d in (iv_dec, exam_dec, rec_dec) if d is not None]
    has_conflict = len(set(non_null)) > 1
    if has_conflict:
        logger.warning(
            "[STATUS] Conflicting historical decision records on application_id=%s "
            "(interview=%s, exam_result=%s, recruiter_decision=%s); using deterministic precedence.",
            application.application_id, iv_dec, exam_dec, rec_dec,
        )

    final_outcome = iv_dec or exam_dec or rec_dec
    is_shortlisted = bool(exam_result and exam_result.shortlisted)
    interview_scheduled = (
        latest_interview is not None
        and latest_interview.status == "scheduled"
        and final_outcome is None
    )

    if final_outcome == "selected":
        status_label = "Selected"
    elif final_outcome == "rejected" or application.eligibility_status == 2:
        status_label = "Rejected"
    elif is_shortlisted:
        status_label = "Shortlisted"
    elif application.eligibility_status == 1:
        status_label = "ATS Passed"
    else:
        status_label = "Pending"

    return ApplicationOutcome(
        final_outcome=final_outcome,
        status_label=status_label,
        is_shortlisted=is_shortlisted,
        interview_scheduled=interview_scheduled,
        has_conflict=has_conflict,
    )


def has_recorded_final_decision(
    application: Application,
    exam_result: Optional[ExamResult],
    latest_interview: Optional[Interview],
) -> bool:
    """
    Return True if any authoritative non-cancelled record already holds a final
    decision ('selected', 'rejected', or legacy 'reject').

    Cancelled interviews are intentionally excluded so historical cancellations
    do not block legitimate new interviews or decisions.
    """
    if normalize_final_decision(application.recruiter_decision) is not None:
        return True
    if (
        exam_result is not None
        and normalize_final_decision(exam_result.interview_decision) is not None
    ):
        return True
    if (
        latest_interview is not None
        and latest_interview.status != "cancelled"
        and normalize_final_decision(latest_interview.decision) is not None
    ):
        return True
    return False


def lock_application_for_update(
    db: Session,
    application_id: int,
) -> Optional[Application]:
    """
    Acquire the canonical parent row lock on Application before reading or
    locking child records (ExamResult -> Interview -> AIInterviewSession).

    Uses populate_existing() so SQLAlchemy refreshes columns after waiting on
    a lock. Note: MySQL InnoDB enforces FOR UPDATE; SQLite ignores it.
    """
    return (
        db.query(Application)
        .filter(Application.application_id == application_id)
        .with_for_update()
        .populate_existing()
        .first()
    )


def load_latest_application_records(
    db: Session,
    application_ids: Sequence[int],
    for_update: bool = False,
) -> tuple[dict[int, ExamSession], dict[int, ExamResult], dict[int, Interview]]:
    """
    Batch-load latest ExamSession, ExamResult, and Interview rows per application ID.

    Ordering rules (matching single-application DESC queries; NULLs sort first in ASC):
      - ExamSession: highest exam_id per application_id
      - ExamResult: highest result_id per exam_id (on the latest ExamSession)
      - Interview: highest (created_at, interview_id) per application_id

    When for_update=True, acquires row locks in canonical order
    (ExamSession -> ExamResult -> Interview) after the caller locks Application.
    """
    if not application_ids:
        return {}, {}, {}

    sessions_q = (
        db.query(ExamSession)
        .filter(ExamSession.application_id.in_(application_ids))
        .order_by(ExamSession.exam_id.asc())
    )
    if for_update:
        sessions_q = sessions_q.with_for_update().populate_existing()

    sessions_by_app: dict[int, ExamSession] = {}
    for session in sessions_q.all():
        sessions_by_app[session.application_id] = session

    session_ids = [s.exam_id for s in sessions_by_app.values()]
    results_by_exam: dict[int, ExamResult] = {}
    if session_ids:
        results_q = (
            db.query(ExamResult)
            .filter(ExamResult.exam_id.in_(session_ids))
            .order_by(ExamResult.result_id.asc())
        )
        if for_update:
            results_q = results_q.with_for_update().populate_existing()
        for result in results_q.all():
            results_by_exam[result.exam_id] = result

    interviews_q = (
        db.query(Interview)
        .filter(Interview.application_id.in_(application_ids))
        .order_by(Interview.created_at.asc(), Interview.interview_id.asc())
    )
    if for_update:
        interviews_q = interviews_q.with_for_update().populate_existing()

    latest_interviews_by_app: dict[int, Interview] = {}
    for interview in interviews_q.all():
        latest_interviews_by_app[interview.application_id] = interview

    return sessions_by_app, results_by_exam, latest_interviews_by_app
