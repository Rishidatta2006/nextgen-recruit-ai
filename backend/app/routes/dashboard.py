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

    Important metric semantics:
      - `shortlisted_candidates`, `interviews_scheduled`, and `selected_candidates`
        preserve historical milestone/active definitions and MAY OVERLAP (e.g. a
        candidate can be both shortlisted and currently scheduled or selected).
      - `stage_counts` is mutually exclusive (derived from resolve_application_outcome)
        and always sums exactly to `total_applicants`.
      - `job_status_counts` is mutually exclusive and always sums exactly to
        `total_jobs_posted`.
      - Recruiters without a company profile receive HTTP 200 with zeroed counts
        and `has_profile: false`.
    """
    if current_user.role != "recruiter":
        raise HTTPException(status_code=403, detail="Only recruiters can access this dashboard")

    empty_stage_counts = {
        "Pending": 0,
        "ATS Passed": 0,
        "Shortlisted": 0,
        "Selected": 0,
        "Rejected": 0,
    }
    empty_job_status_counts = {
        "Pending Approval": 0,
        "Approved": 0,
        "Rejected": 0,
        "Closed": 0,
    }

    recruiter_profile = db.query(RecruiterProfile).filter(
        RecruiterProfile.user_id == current_user.user_id
    ).first()

    if not recruiter_profile:
        return {
            "has_profile": False,
            "recruiter_name": current_user.name,
            "total_jobs_posted": 0,
            "total_applicants": 0,
            "shortlisted_candidates": 0,
            "interviews_scheduled": 0,
            "selected_candidates": 0,
            "stage_counts": empty_stage_counts,
            "job_status_counts": empty_job_status_counts,
        }

    jobs = db.query(Job).filter(
        Job.recruiter_id == recruiter_profile.recruiter_id
    ).all()

    total_jobs_posted = len(jobs)
    job_ids = [j.job_id for j in jobs]

    job_status_map = {
        0: "Pending Approval",
        1: "Approved",
        2: "Rejected",
        3: "Closed",
    }
    job_status_counts = dict(empty_job_status_counts)
    for job in jobs:
        label = job_status_map.get(job.status, "Unknown")
        job_status_counts[label] = job_status_counts.get(label, 0) + 1

    if not job_ids:
        return {
            "has_profile": True,
            "recruiter_name": current_user.name,
            "total_jobs_posted": 0,
            "total_applicants": 0,
            "shortlisted_candidates": 0,
            "interviews_scheduled": 0,
            "selected_candidates": 0,
            "stage_counts": empty_stage_counts,
            "job_status_counts": job_status_counts,
        }

    applications = db.query(Application).filter(
        Application.job_id.in_(job_ids)
    ).all()

    total_applicants = len(applications)
    app_ids = [a.application_id for a in applications]

    if not app_ids:
        return {
            "has_profile": True,
            "recruiter_name": current_user.name,
            "total_jobs_posted": total_jobs_posted,
            "total_applicants": 0,
            "shortlisted_candidates": 0,
            "interviews_scheduled": 0,
            "selected_candidates": 0,
            "stage_counts": empty_stage_counts,
            "job_status_counts": job_status_counts,
        }

    # ── Batch queries (keep latest session/result/interview per application) ──
    sessions_map, results_map, latest_interviews_map = load_latest_application_records(
        db, app_ids
    )

    # ── Deduplicated per-application tally ────────────────────────────────────
    shortlisted_count = 0
    interviews_scheduled = 0
    selected_count = 0
    stage_counts = dict(empty_stage_counts)

    for app in applications:
        session = sessions_map.get(app.application_id)
        result = results_map.get(session.exam_id) if session else None
        latest_iv = latest_interviews_map.get(app.application_id)
        outcome = resolve_application_outcome(app, result, latest_iv)

        stage_counts[outcome.status_label] = stage_counts.get(outcome.status_label, 0) + 1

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
        "has_profile": True,
        "recruiter_name": current_user.name,
        "total_jobs_posted": total_jobs_posted,
        "total_applicants": total_applicants,
        "shortlisted_candidates": shortlisted_count,
        "interviews_scheduled": interviews_scheduled,
        "selected_candidates": selected_count,
        "stage_counts": stage_counts,
        "job_status_counts": job_status_counts,
    }
