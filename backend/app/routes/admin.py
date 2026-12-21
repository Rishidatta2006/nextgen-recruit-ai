import base64
import hashlib
import hmac
import json
import logging
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.user import User
from app.models.recruiter import RecruiterProfile
from app.utils.security import SECRET_KEY, get_current_user
from app.models.job import Job
from app.models.application import Application
from app.models.interview import Interview
from app.models.question_bank import QuestionBank
from app.utils.application_status import (
    load_latest_application_records,
    resolve_application_outcome,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/admin", tags=["Admin"])

_REVIEW_REVISION_DOMAIN = "nextgen-recruit:recruiter-review-revision:v1"
_REVIEW_REVISION_PREFIX = "rv1."


class RecruiterReviewActionRequest(BaseModel):
    """Requires the opaque review revision returned by the admin listing."""
    review_revision: str = Field(..., min_length=16, max_length=128)


def compute_recruiter_review_revision(profile: RecruiterProfile) -> str:
    """
    Compute a domain-separated opaque HMAC-SHA256 revision token bound to
    recruiter_id, normalized material company identity fields, and current
    verification_status.

    Limitation (no DB version column migration in Step 7C-1.1):
    Content-derived revisions detect changes to those fields between review and
    decision, but cannot detect A -> B -> A reversions to identical values.
    """
    canonical = json.dumps(
        {
            "domain": _REVIEW_REVISION_DOMAIN,
            "recruiter_id": int(profile.recruiter_id),
            "company_name": (profile.company_name or "").strip(),
            "company_email": (profile.company_email or "").strip().lower(),
            "verification_status": int(profile.verification_status or 0),
        },
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    digest = hmac.new(
        SECRET_KEY.encode("utf-8"),
        canonical,
        hashlib.sha256,
    ).digest()
    encoded = base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")
    return f"{_REVIEW_REVISION_PREFIX}{encoded}"


def _verify_review_revision(profile: RecruiterProfile, supplied: str) -> None:
    token = supplied.strip()
    if not token.startswith(_REVIEW_REVISION_PREFIX):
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


def _require_admin(current_user: User):
    if current_user.role != "superadmin":
        raise HTTPException(status_code=403, detail="Access denied")


# ──────────────────────────────────────────────
#  RECRUITER MANAGEMENT
# ──────────────────────────────────────────────

@router.get("/pending-recruiters")
def get_pending_recruiters(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    _require_admin(current_user)

    pending = db.query(RecruiterProfile).filter(
        RecruiterProfile.verification_status == 0
    ).all()

    result = []
    for r in pending:
        user = db.query(User).filter(User.user_id == r.user_id).first()
        result.append({
            "recruiter_id": r.recruiter_id,
            "name": user.name if user else "Unknown",
            "email": user.email if user else "Unknown",
            "company": r.company_name,
            "company_email": r.company_email,
            "company_size": r.company_size,
            "review_revision": compute_recruiter_review_revision(r),
        })

    return {"success": True, "data": result}


@router.get("/recruiters")
def get_all_recruiters(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """List all verified (approved) recruiters."""
    _require_admin(current_user)

    recruiters = db.query(RecruiterProfile).filter(
        RecruiterProfile.verification_status == 1
    ).all()

    result = []
    for r in recruiters:
        user = db.query(User).filter(User.user_id == r.user_id).first()
        result.append({
            "recruiter_id": r.recruiter_id,
            "name": user.name if user else "Unknown",
            "email": user.email if user else "Unknown",
            "company": r.company_name,
            "status": "Active",
            "review_revision": compute_recruiter_review_revision(r),
        })

    return {"success": True, "data": result}


@router.put("/approve-recruiter/{recruiter_id}")
def approve_recruiter(
    recruiter_id: int,
    payload: RecruiterReviewActionRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    _require_admin(current_user)

    # End the implicit read snapshot started by get_current_user() so the
    # RecruiterProfile row lock serializes cleanly with recruiter profile edits
    # and job posting verification checks.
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

    recruiter.verification_status = 1
    response_body = {"success": True, "message": "Recruiter approved successfully"}
    try:
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.error("[ADMIN] Failed to approve recruiter_id=%s (%s).", recruiter_id, type(exc).__name__)
        raise HTTPException(status_code=500, detail="Failed to approve recruiter.")

    return response_body


@router.put("/reject-recruiter/{recruiter_id}")
def reject_recruiter(
    recruiter_id: int,
    payload: RecruiterReviewActionRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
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

    recruiter.verification_status = 2
    response_body = {"success": True, "message": "Recruiter rejected"}
    try:
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.error("[ADMIN] Failed to reject recruiter_id=%s (%s).", recruiter_id, type(exc).__name__)
        raise HTTPException(status_code=500, detail="Failed to reject recruiter.")

    return response_body


# ──────────────────────────────────────────────
#  JOB MANAGEMENT
# ──────────────────────────────────────────────

@router.get("/pending-jobs")
def get_pending_jobs(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    _require_admin(current_user)

    jobs = db.query(Job).filter(Job.status == 0).all()

    result = []
    for job in jobs:
        company = "Unknown"
        recruiter = db.query(RecruiterProfile).filter(
            RecruiterProfile.recruiter_id == job.recruiter_id
        ).first()
        if recruiter:
            company = recruiter.company_name

        result.append({
            "job_id": job.job_id,
            "title": job.title,
            "company": company,
            "required_skills": job.required_skills,
            "location": job.location,
            "job_type": job.job_type
        })

    return {"success": True, "data": result}


@router.put("/approve-job/{job_id}")
def approve_job(
    job_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    _require_admin(current_user)

    job = db.query(Job).filter(Job.job_id == job_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    job.status = 1
    db.commit()

    return {"success": True, "message": "Job approved successfully"}


@router.put("/reject-job/{job_id}")
def reject_job(
    job_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    _require_admin(current_user)

    job = db.query(Job).filter(Job.job_id == job_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    job.status = 2
    db.commit()

    return {"success": True, "message": "Job rejected"}


# ──────────────────────────────────────────────
#  USERS MANAGEMENT
# ──────────────────────────────────────────────

@router.get("/users")
def get_all_users(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    _require_admin(current_user)

    users = db.query(User).filter(User.role != "superadmin").all()

    result = []
    for u in users:
        result.append({
            "user_id": u.user_id,
            "name": u.name,
            "email": u.email,
            "role": u.role,
            "status": "Active"
        })

    return {"success": True, "data": result}


# ──────────────────────────────────────────────
#  ANALYTICS
# ──────────────────────────────────────────────

@router.get("/analytics")
def get_admin_analytics(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    _require_admin(current_user)

    total_users = db.query(User).count()
    total_applicants = db.query(User).filter(User.role == "applicant").count()
    total_recruiters = db.query(User).filter(User.role == "recruiter").count()
    total_jobs = db.query(Job).count()
    applications = db.query(Application).all()
    total_applications = len(applications)
    total_interviews = db.query(Interview).count()

    sessions_by_app, results_by_exam, latest_interviews_by_app = (
        load_latest_application_records(db, [a.application_id for a in applications])
    )
    total_selected = 0
    for application in applications:
        session = sessions_by_app.get(application.application_id)
        exam_result = results_by_exam.get(session.exam_id) if session else None
        latest_interview = latest_interviews_by_app.get(application.application_id)
        outcome = resolve_application_outcome(application, exam_result, latest_interview)
        if outcome.final_outcome == "selected":
            total_selected += 1

    return {
        "success": True,
        "data": {
            "total_users": total_users,
            "total_applicants": total_applicants,
            "total_recruiters": total_recruiters,
            "total_jobs": total_jobs,
            "total_applications": total_applications,
            "total_interviews": total_interviews,
            "total_hires": total_selected
        }
    }