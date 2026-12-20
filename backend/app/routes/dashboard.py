"""
routes/dashboard.py
--------------------
Recruiter dashboard endpoint.

Note: Shadowed duplicate GET /applicant/applications handler removed;
GET /applicant/applications is served canonically by routes/applicant.py.
"""

import logging
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.user import User
from app.models.recruiter import RecruiterProfile
from app.models.job import Job
from app.models.application import Application
from app.utils.application_status import (
    load_latest_application_records,
    resolve_application_outcome,
)
from app.utils.security import get_current_user

logger = logging.getLogger(__name__)

router = APIRouter(tags=["Dashboard"])


@router.get("/recruiter/dashboard")
def recruiter_dashboard(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Recruiter views aggregated analytics for all their job postings.

    Uses batched IN queries and deterministic per-application deduplication
    matching GET /applicant/dashboard (counts final decisions even when no
    ExamResult row exists, and counts only active scheduled latest interviews).
    """
    if current_user.role != "recruiter":
        raise HTTPException(status_code=403, detail="Only recruiters can access this dashboard")

    recruiter_profile = db.query(RecruiterProfile).filter(
        RecruiterProfile.user_id == current_user.user_id
    ).first()

    if not recruiter_profile:
        raise HTTPException(status_code=404, detail="Recruiter profile not found")

    jobs = db.query(Job).filter(
        Job.recruiter_id == recruiter_profile.recruiter_id
    ).all()

    total_jobs_posted = len(jobs)
    job_ids = [j.job_id for j in jobs]

    if not job_ids:
        return {
            "recruiter_name": current_user.name,
            "total_jobs_posted": 0,
            "total_applicants": 0,
            "shortlisted_candidates": 0,
            "interviews_scheduled": 0,
            "selected_candidates": 0,
        }

    applications = db.query(Application).filter(
        Application.job_id.in_(job_ids)
    ).all()

    total_applicants = len(applications)
    app_ids = [a.application_id for a in applications]

    if not app_ids:
        return {
            "recruiter_name": current_user.name,
            "total_jobs_posted": total_jobs_posted,
            "total_applicants": 0,
            "shortlisted_candidates": 0,
            "interviews_scheduled": 0,
            "selected_candidates": 0,
        }

    # ── Batch queries (keep latest session/result/interview per application) ──
    sessions_map, results_map, latest_interviews_map = load_latest_application_records(
        db, app_ids
    )

    # ── Deduplicated per-application tally ────────────────────────────────────
    shortlisted_count = 0
    interviews_scheduled = 0
    selected_count = 0

    for app in applications:
        session = sessions_map.get(app.application_id)
        result = results_map.get(session.exam_id) if session else None
        latest_iv = latest_interviews_map.get(app.application_id)
        outcome = resolve_application_outcome(app, result, latest_iv)

        if outcome.is_shortlisted:
            shortlisted_count += 1

        if outcome.final_outcome == "selected":
            selected_count += 1

        if outcome.interview_scheduled:
            interviews_scheduled += 1

    logger.info(
        "[DASHBOARD] Recruiter %d — jobs=%d | applicants=%d | shortlisted=%d | "
        "interviews=%d | selected=%d",
        current_user.user_id, total_jobs_posted, total_applicants,
        shortlisted_count, interviews_scheduled, selected_count,
    )

    return {
        "recruiter_name": current_user.name,
        "total_jobs_posted": total_jobs_posted,
        "total_applicants": total_applicants,
        "shortlisted_candidates": shortlisted_count,
        "interviews_scheduled": interviews_scheduled,
        "selected_candidates": selected_count,
    }
