import base64
import hashlib
import hmac
import json
import logging
import re
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.application import Application
from app.models.interview import Interview
from app.models.job import Job
from app.models.recruiter import RecruiterProfile
from app.models.user import User
from app.routes.job import is_job_deadline_expired
from app.utils.application_status import (
    load_latest_application_records,
    resolve_application_outcome,
)
from app.utils.security import SECRET_KEY, get_current_user

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/admin", tags=["Admin"])

_REVIEW_REVISION_DOMAIN = "nextgen-recruit:recruiter-review-revision:v1"
_REVIEW_REVISION_PREFIX = "rv1."

_JOB_REVIEW_REVISION_DOMAIN = "nextgen-recruit:job-review-revision:v1"
_JOB_REVIEW_REVISION_PREFIX = "jv1."

_JOB_STATUS_LABELS: dict[int, str] = {
    0: "Pending Approval",
    1: "Approved",
    2: "Rejected",
    3: "Closed",
}


class RecruiterReviewActionRequest(BaseModel):
    """Requires the opaque review revision returned by the admin listing."""

    review_revision: str = Field(..., min_length=16, max_length=128)


class JobReviewActionRequest(BaseModel):
    """Requires the opaque job review revision returned by GET /admin/pending-jobs."""

    review_revision: str = Field(..., min_length=16, max_length=128)


def _compute_hmac_revision(prefix: str, payload: dict) -> str:
    canonical = json.dumps(
        payload,
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    digest = hmac.new(
        SECRET_KEY.encode("utf-8"),
        canonical,
        hashlib.sha256,
    ).digest()
    encoded = base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")
    return f"{prefix}{encoded}"


def compute_recruiter_review_revision(profile: RecruiterProfile) -> str:
    """
    Compute a domain-separated opaque HMAC-SHA256 revision token bound to
    recruiter_id, normalized material company identity fields, and current
    verification_status.

    Limitation (no DB version column migration):
    Content-derived revisions detect changes to those fields between review and
    decision, but cannot detect A -> B -> A reversions to identical values.
    Durable monotonically increasing revision counters remain deferred.
    """
    return _compute_hmac_revision(
        _REVIEW_REVISION_PREFIX,
        {
            "domain": _REVIEW_REVISION_DOMAIN,
            "recruiter_id": int(profile.recruiter_id),
            "company_name": (profile.company_name or "").strip(),
            "company_email": (profile.company_email or "").strip().lower(),
            "verification_status": int(profile.verification_status or 0),
        },
    )


def compute_job_review_revision(job: Job, recruiter: Optional[RecruiterProfile]) -> str:
    """
    Compute a domain-separated opaque HMAC-SHA256 revision token bound to job
    identity, material job review fields, current job status, associated
    recruiter identity fields, and recruiter verification_status.

    Uses prefix 'jv1.' and a distinct domain separator so recruiter revisions
    ('rv1.') cannot be reused as job review revisions.

    Limitation (no DB version column migration):
    Content-derived revisions cannot detect A -> B -> A reversions to identical
    values. Durable monotonically increasing revision counters remain deferred.
    """
    return _compute_hmac_revision(
        _JOB_REVIEW_REVISION_PREFIX,
        {
            "domain": _JOB_REVIEW_REVISION_DOMAIN,
            "job_id": int(job.job_id),
            "recruiter_id": int(job.recruiter_id) if job.recruiter_id is not None else None,
            "status": int(job.status) if job.status is not None else None,
            "title": (job.title or "").strip(),
            "description": (job.description or "").strip(),
            "required_skills": (job.required_skills or "").strip(),
            "required_skill_level": (job.required_skill_level or "").strip(),
            "experience_required": (job.experience_required or "").strip(),
            "salary": (job.salary or "").strip(),
            "location": (job.location or "").strip(),
            "job_type": (job.job_type or "").strip(),
            "last_date": job.last_date.isoformat() if job.last_date is not None else None,
            "company_name": (recruiter.company_name or "").strip() if recruiter is not None else None,
            "company_email": (
                (recruiter.company_email or "").strip().lower() if recruiter is not None else None
            ),
            "recruiter_verification_status": (
                int(recruiter.verification_status)
                if recruiter is not None and recruiter.verification_status is not None
                else None
            ),
        },
    )


_REVISION_DIGEST_RE = re.compile(r"^[A-Za-z0-9_-]{43}$")


def _is_canonical_revision_token(prefix: str, token: str) -> bool:
    """
    Strictly validate an opaque HMAC-SHA256 revision token format:
    exact prefix + 43-char canonical unpadded URL-safe base64 (32 decoded bytes).
    """
    if not token.startswith(prefix):
        return False
    body = token[len(prefix):]
    if not _REVISION_DIGEST_RE.match(body):
        return False
    try:
        decoded = base64.urlsafe_b64decode(body + "=")
    except Exception:
        return False
    if len(decoded) != 32:
        return False
    reencoded = base64.urlsafe_b64encode(decoded).decode("ascii").rstrip("=")
    return reencoded == body


def _verify_review_revision(profile: RecruiterProfile, supplied: str) -> None:
    token = supplied.strip()
    if not _is_canonical_revision_token(_REVIEW_REVISION_PREFIX, token):
        raise HTTPException(
            status_code=400,
            detail="Malformed review_revision format. Refresh the pending recruiter list.",
        )
    expected = compute_recruiter_review_revision(profile)
    if not hmac.compare_digest(expected, token):
        raise HTTPException(
            status_code=409,
            detail=(
                "Company profile information or verification status changed after your review. "
                "Refresh the recruiter list and review the latest details before deciding."
            ),
        )


def _verify_job_review_revision(
    job: Job,
    recruiter: Optional[RecruiterProfile],
    supplied: str,
) -> None:
    token = supplied.strip()
    if not _is_canonical_revision_token(_JOB_REVIEW_REVISION_PREFIX, token):
        raise HTTPException(
            status_code=400,
            detail="Malformed review_revision format. Refresh the pending jobs list.",
        )
    expected = compute_job_review_revision(job, recruiter)
    if not hmac.compare_digest(expected, token):
        raise HTTPException(
            status_code=409,
            detail=(
                "Job details, status, or associated company verification information changed "
                "after your review. Refresh the pending jobs list before deciding."
            ),
        )


def _require_admin(current_user: User) -> int:
    if current_user.role != "superadmin":
        raise HTTPException(status_code=403, detail="Access denied")
    return int(current_user.user_id)


# ──────────────────────────────────────────────
#  RECRUITER MANAGEMENT
# ──────────────────────────────────────────────


@router.get("/pending-recruiters")
def get_pending_recruiters(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    List pending recruiter profiles (verification_status == 0) ordered
    deterministically by recruiter_id ascending using batched User lookup.
    Missing associated User records are represented as null rather than
    fabricating account identities.
    """
    _require_admin(current_user)

    pending = (
        db.query(RecruiterProfile)
        .filter(RecruiterProfile.verification_status == 0)
        .order_by(RecruiterProfile.recruiter_id.asc())
        .all()
    )

    user_ids = sorted({r.user_id for r in pending if r.user_id is not None})
    users_by_id: dict[int, User] = {}
    if user_ids:
        for u in db.query(User).filter(User.user_id.in_(user_ids)).all():
            users_by_id[u.user_id] = u

    result = []
    for r in pending:
        user = users_by_id.get(r.user_id) if r.user_id is not None else None
        result.append({
            "recruiter_id": r.recruiter_id,
            "name": user.name if user else None,
            "email": user.email if user else None,
            "company": r.company_name,
            "company_email": r.company_email,
            "company_size": r.company_size,
            "review_revision": compute_recruiter_review_revision(r),
        })

    return {"success": True, "data": result}


@router.get("/recruiters")
def get_all_recruiters(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    List currently verified (approved) recruiter profiles (verification_status == 1),
    ordered deterministically by recruiter_id ascending using batched User lookup.

    Note: The legacy 'status': 'Active' field is preserved solely for backward
    compatibility and reflects a verified recruiter profile (verification_status == 1),
    NOT an independently tracked account activation or suspension state.
    """
    _require_admin(current_user)

    recruiters = (
        db.query(RecruiterProfile)
        .filter(RecruiterProfile.verification_status == 1)
        .order_by(RecruiterProfile.recruiter_id.asc())
        .all()
    )

    user_ids = sorted({r.user_id for r in recruiters if r.user_id is not None})
    users_by_id: dict[int, User] = {}
    if user_ids:
        for u in db.query(User).filter(User.user_id.in_(user_ids)).all():
            users_by_id[u.user_id] = u

    result = []
    for r in recruiters:
        user = users_by_id.get(r.user_id) if r.user_id is not None else None
        result.append({
            "recruiter_id": r.recruiter_id,
            "name": user.name if user else None,
            "email": user.email if user else None,
            "company": r.company_name,
            "company_email": r.company_email,
            "company_size": r.company_size,
            "verification_status": r.verification_status,
            "status": "Active",
            "review_revision": compute_recruiter_review_revision(r),
        })

    return {"success": True, "data": result}


@router.put("/approve-recruiter/{recruiter_id}")
def approve_recruiter(
    recruiter_id: int,
    payload: RecruiterReviewActionRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Approve a pending recruiter profile (verification_status 0 -> 1).

    Requires a matching HMAC review_revision and pending status. Non-pending
    profiles cannot be re-approved or transitioned via this endpoint (HTTP 409).
    Note: No AuditLog row is written because audit_logs requires application_id.
    No email or in-app notification is sent by this endpoint.
    """
    _require_admin(current_user)

    # End the implicit read snapshot started by get_current_user() so the
    # RecruiterProfile row lock serializes cleanly with recruiter profile edits
    # and job posting/approval verification checks.
    db.rollback()

    recruiter = (
        db.query(RecruiterProfile)
        .filter(RecruiterProfile.recruiter_id == recruiter_id)
        .with_for_update()
        .populate_existing()
        .first()
    )

    if not recruiter:
        db.rollback()
        raise HTTPException(status_code=404, detail="Recruiter not found")

    try:
        _verify_review_revision(recruiter, payload.review_revision)
    except HTTPException:
        db.rollback()
        raise

    if recruiter.verification_status != 0:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail=(
                "Only pending recruiter profiles can be approved. "
                "Refresh the recruiter list to inspect the latest verification status."
            ),
        )

    recruiter.verification_status = 1
    response_body = {"success": True, "message": "Recruiter approved successfully"}
    try:
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.error(
            "[ADMIN] Failed to approve recruiter_id=%s (%s).",
            recruiter_id,
            type(exc).__name__,
        )
        raise HTTPException(status_code=500, detail="Failed to approve recruiter.")

    return response_body


@router.put("/reject-recruiter/{recruiter_id}")
def reject_recruiter(
    recruiter_id: int,
    payload: RecruiterReviewActionRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Reject a pending recruiter profile (verification_status 0 -> 2).

    Requires a matching HMAC review_revision and pending status. Already
    verified or rejected profiles cannot be transitioned via this endpoint
    (HTTP 409). Dedicated verification revocation remains deferred.
    Note: No AuditLog row is written because audit_logs requires application_id.
    No email or in-app notification is sent by this endpoint.
    """
    _require_admin(current_user)

    # End the implicit read snapshot started by get_current_user() before locking.
    db.rollback()

    recruiter = (
        db.query(RecruiterProfile)
        .filter(RecruiterProfile.recruiter_id == recruiter_id)
        .with_for_update()
        .populate_existing()
        .first()
    )

    if not recruiter:
        db.rollback()
        raise HTTPException(status_code=404, detail="Recruiter not found")

    try:
        _verify_review_revision(recruiter, payload.review_revision)
    except HTTPException:
        db.rollback()
        raise

    if recruiter.verification_status != 0:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail=(
                "Only pending recruiter profiles can be rejected. "
                "Refresh the recruiter list to inspect the latest verification status."
            ),
        )

    recruiter.verification_status = 2
    response_body = {"success": True, "message": "Recruiter rejected"}
    try:
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.error(
            "[ADMIN] Failed to reject recruiter_id=%s (%s).",
            recruiter_id,
            type(exc).__name__,
        )
        raise HTTPException(status_code=500, detail="Failed to reject recruiter.")

    return response_body


# ──────────────────────────────────────────────
#  JOB MANAGEMENT
# ──────────────────────────────────────────────


@router.get("/pending-jobs")
def get_pending_jobs(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    List all pending job postings (status == 0) ordered deterministically by
    job_id ascending using batched RecruiterProfile lookup.

    Includes expired pending jobs and pending jobs belonging to currently
    unverified recruiters so administrators can review and reject them.
    Missing recruiter profile fields are returned as null rather than fabricated.
    """
    _require_admin(current_user)

    jobs = (
        db.query(Job)
        .filter(Job.status == 0)
        .order_by(Job.job_id.asc())
        .all()
    )

    recruiter_ids = sorted({j.recruiter_id for j in jobs if j.recruiter_id is not None})
    recruiters_by_id: dict[int, RecruiterProfile] = {}
    if recruiter_ids:
        for rp in (
            db.query(RecruiterProfile)
            .filter(RecruiterProfile.recruiter_id.in_(recruiter_ids))
            .all()
        ):
            recruiters_by_id[rp.recruiter_id] = rp

    result = []
    for job in jobs:
        recruiter = (
            recruiters_by_id.get(job.recruiter_id)
            if job.recruiter_id is not None
            else None
        )
        result.append({
            "job_id": job.job_id,
            "recruiter_id": job.recruiter_id,
            "title": job.title,
            "description": job.description,
            "company": recruiter.company_name if recruiter else None,
            "company_email": recruiter.company_email if recruiter else None,
            "required_skills": job.required_skills,
            "required_skill_level": job.required_skill_level,
            "experience_required": job.experience_required,
            "salary": job.salary,
            "location": job.location,
            "job_type": job.job_type,
            "last_date": job.last_date.isoformat() if job.last_date is not None else None,
            "created_at": job.created_at.isoformat() if job.created_at is not None else None,
            "status": job.status,
            "recruiter_verification_status": (
                recruiter.verification_status if recruiter else None
            ),
            "review_revision": compute_job_review_revision(job, recruiter),
        })

    return {"success": True, "data": result}


def _lock_job_and_recruiter(
    db: Session,
    job_id: int,
) -> tuple[Job, Optional[RecruiterProfile]]:
    """
    Acquire row locks in canonical parent-first order (RecruiterProfile -> Job)
    matching job creation (POST /jobs/) and recruiter profile updates.

    Ends the preliminary unlocked read snapshot before locking so MySQL
    REPEATABLE READ sees committed state. Revalidates job.recruiter_id after
    both locks are acquired.
    """
    db.rollback()

    prelim = db.query(Job.job_id, Job.recruiter_id).filter(Job.job_id == job_id).first()
    if prelim is None:
        db.rollback()
        raise HTTPException(status_code=404, detail="Job not found")

    prelim_recruiter_id = (
        int(prelim.recruiter_id) if prelim.recruiter_id is not None else None
    )

    # End preliminary read snapshot before acquiring parent-first row locks.
    db.rollback()

    recruiter: Optional[RecruiterProfile] = None
    if prelim_recruiter_id is not None:
        recruiter = (
            db.query(RecruiterProfile)
            .filter(RecruiterProfile.recruiter_id == prelim_recruiter_id)
            .with_for_update()
            .populate_existing()
            .first()
        )

    job = (
        db.query(Job)
        .filter(Job.job_id == job_id)
        .with_for_update()
        .populate_existing()
        .first()
    )
    if job is None:
        db.rollback()
        raise HTTPException(status_code=404, detail="Job not found")

    locked_recruiter_id = (
        int(job.recruiter_id) if job.recruiter_id is not None else None
    )
    if locked_recruiter_id != prelim_recruiter_id:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail=(
                "Job recruiter association changed concurrently. "
                "Refresh the pending jobs list before deciding."
            ),
        )

    return job, recruiter


@router.put("/approve-job/{job_id}")
def approve_job(
    job_id: int,
    payload: JobReviewActionRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Approve a pending job posting (status 0 -> 1).

    Requires:
      - Valid matching jv1. review_revision
      - Pending job status (0)
      - Existing, currently verified associated recruiter profile (verification_status == 1)
      - Non-expired deadline (null or >= server-local date.today())

    Note: No AuditLog row is written because audit_logs requires application_id.
    No email or in-app notification is sent by this endpoint.
    """
    _require_admin(current_user)

    job, recruiter = _lock_job_and_recruiter(db, job_id)

    try:
        _verify_job_review_revision(job, recruiter, payload.review_revision)
    except HTTPException:
        db.rollback()
        raise

    if job.status != 0:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail=(
                "Only pending jobs can be approved. "
                "Refresh the pending jobs list to inspect the latest job status."
            ),
        )

    if recruiter is None:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Cannot approve job because the associated recruiter profile does not exist.",
        )

    if recruiter.verification_status != 1:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail=(
                "Cannot approve job because the recruiter profile is not currently verified."
            ),
        )

    if is_job_deadline_expired(job.last_date):
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Cannot approve job because its application deadline has passed.",
        )

    job.status = 1
    response_body = {"success": True, "message": "Job approved successfully"}
    try:
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.error("[ADMIN] Failed to approve job_id=%s (%s).", job_id, type(exc).__name__)
        raise HTTPException(status_code=500, detail="Failed to approve job.")

    return response_body


@router.put("/reject-job/{job_id}")
def reject_job(
    job_id: int,
    payload: JobReviewActionRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Reject a pending job posting (status 0 -> 2).

    Requires a valid matching jv1. review_revision and pending job status (0).
    Expired pending jobs and pending jobs from currently unverified or missing
    recruiter profiles may still be rejected.

    Note: No AuditLog row is written because audit_logs requires application_id.
    No email or in-app notification is sent by this endpoint.
    """
    _require_admin(current_user)

    job, recruiter = _lock_job_and_recruiter(db, job_id)

    try:
        _verify_job_review_revision(job, recruiter, payload.review_revision)
    except HTTPException:
        db.rollback()
        raise

    if job.status != 0:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail=(
                "Only pending jobs can be rejected. "
                "Refresh the pending jobs list to inspect the latest job status."
            ),
        )

    job.status = 2
    response_body = {"success": True, "message": "Job rejected"}
    try:
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.error("[ADMIN] Failed to reject job_id=%s (%s).", job_id, type(exc).__name__)
        raise HTTPException(status_code=500, detail="Failed to reject job.")

    return response_body


# ──────────────────────────────────────────────
#  USERS MANAGEMENT (READ-ONLY)
# ──────────────────────────────────────────────


@router.get("/users")
def get_all_users(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Read-only directory of non-superadmin user accounts ordered deterministically
    by user_id ascending. Never exposes password hashes or tokens.

    Notes:
      - 'email_verified' reflects email verification only, NOT account activation.
      - Legacy 'status': 'Active' is preserved for backward compatibility only;
        the users table has no suspension or deactivation column.
    """
    _require_admin(current_user)

    users = (
        db.query(User)
        .filter(or_(User.role != "superadmin", User.role.is_(None)))
        .order_by(User.user_id.asc())
        .all()
    )

    result = []
    for u in users:
        result.append({
            "user_id": u.user_id,
            "name": u.name,
            "email": u.email,
            "role": u.role,
            "email_verified": bool(u.email_verified) if u.email_verified is not None else None,
            "created_at": u.created_at.isoformat() if u.created_at is not None else None,
            "status": "Active",
        })

    return {"success": True, "data": result}


# ──────────────────────────────────────────────
#  ANALYTICS
# ──────────────────────────────────────────────


@router.get("/analytics")
def get_admin_analytics(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Aggregate platform counts for superadmins.

    Preserved legacy keys:
      - total_users: all rows in users (includes superadmins and any legacy roles).
      - total_applicants: user accounts with role='applicant' (not profiles).
      - total_recruiters: user accounts with role='recruiter' (not profiles).
      - total_jobs: all rows in jobs across all statuses.
      - total_applications: all rows in applications (not unique people).
      - total_interviews: all historical rows in interviews (includes cancelled/
        completed/rescheduled rows).
      - total_hires: selected APPLICATION records (NOT confirmed employees or
        unique people), preserved for backward compatibility.

    Additive keys:
      - total_superadmins: user accounts with role='superadmin'.
      - other_users: user accounts with null or unexpected roles (reconciles
        role breakdown to total_users).
      - pending_recruiters: recruiter_profiles with verification_status == 0.
      - pending_jobs: jobs with status == 0 (includes expired or unverified-
        recruiter pending jobs awaiting review/rejection).
      - active_scheduled_interviews: applications whose authoritative latest
        interview has status='scheduled' and no final decision (matches
        applicant/recruiter dashboards; includes past scheduled_time rows still
        marked 'scheduled' without a recorded final decision).
      - selected_applications: accurate alias for total_hires.
      - job_status_counts: mutually exclusive counts matching total_jobs
        (includes 'Unknown' only when unexpected/null stored statuses exist).
      - application_stage_counts: mutually exclusive canonical counts from
        resolve_application_outcome() matching total_applications.

    Scaling limitation:
      Deriving canonical application outcomes currently loads Application rows
      in memory alongside batched ExamSession/ExamResult/Interview lookups.
    """
    _require_admin(current_user)

    role_counts_rows = db.query(User.role, func.count(User.user_id)).group_by(User.role).all()
    total_users = 0
    total_applicants = 0
    total_recruiters = 0
    total_superadmins = 0
    other_users = 0
    for role_val, cnt in role_counts_rows:
        n = int(cnt or 0)
        total_users += n
        if role_val == "applicant":
            total_applicants += n
        elif role_val == "recruiter":
            total_recruiters += n
        elif role_val == "superadmin":
            total_superadmins += n
        else:
            other_users += n

    pending_recruiters = int(
        db.query(func.count(RecruiterProfile.recruiter_id))
        .filter(RecruiterProfile.verification_status == 0)
        .scalar()
        or 0
    )

    job_status_counts: dict[str, int] = {
        "Pending Approval": 0,
        "Approved": 0,
        "Rejected": 0,
        "Closed": 0,
    }
    total_jobs = 0
    unknown_job_count = 0
    for status_val, cnt in db.query(Job.status, func.count(Job.job_id)).group_by(Job.status).all():
        n = int(cnt or 0)
        total_jobs += n
        label = _JOB_STATUS_LABELS.get(status_val)
        if label is not None:
            job_status_counts[label] += n
        else:
            unknown_job_count += n
    if unknown_job_count > 0:
        job_status_counts["Unknown"] = unknown_job_count

    pending_jobs = job_status_counts["Pending Approval"]

    total_interviews = int(db.query(func.count(Interview.interview_id)).scalar() or 0)

    applications = db.query(Application).all()
    total_applications = len(applications)

    application_stage_counts: dict[str, int] = {
        "Pending": 0,
        "ATS Passed": 0,
        "Shortlisted": 0,
        "Selected": 0,
        "Rejected": 0,
    }
    total_selected = 0
    active_scheduled_interviews = 0

    if applications:
        sessions_by_app, results_by_exam, latest_interviews_by_app = (
            load_latest_application_records(db, [a.application_id for a in applications])
        )
        for application in applications:
            session = sessions_by_app.get(application.application_id)
            exam_result = results_by_exam.get(session.exam_id) if session else None
            latest_interview = latest_interviews_by_app.get(application.application_id)
            outcome = resolve_application_outcome(application, exam_result, latest_interview)
            application_stage_counts[outcome.status_label] = (
                application_stage_counts.get(outcome.status_label, 0) + 1
            )
            if outcome.final_outcome == "selected":
                total_selected += 1
            if outcome.interview_scheduled:
                active_scheduled_interviews += 1

    return {
        "success": True,
        "data": {
            "total_users": total_users,
            "total_applicants": total_applicants,
            "total_recruiters": total_recruiters,
            "total_superadmins": total_superadmins,
            "other_users": other_users,
            "pending_recruiters": pending_recruiters,
            "pending_jobs": pending_jobs,
            "total_jobs": total_jobs,
            "job_status_counts": job_status_counts,
            "total_applications": total_applications,
            "application_stage_counts": application_stage_counts,
            "total_interviews": total_interviews,
            "active_scheduled_interviews": active_scheduled_interviews,
            "total_hires": total_selected,
            "selected_applications": total_selected,
        },
    }
