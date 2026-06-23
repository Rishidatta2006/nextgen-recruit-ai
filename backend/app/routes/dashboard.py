"""
routes/dashboard.py
--------------------
Dashboard endpoints for applicants and recruiters.

Performance optimisation: N+1 queries replaced with batched IN-clause queries
and in-memory lookups (ACTION 1.5 fix).
"""

import logging
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.user import User
from app.models.applicant import ApplicantProfile
from app.models.recruiter import RecruiterProfile
from app.models.job import Job
from app.models.application import Application
from app.models.exam import ExamSession
from app.models.result import ExamResult
from app.models.interview import Interview
from app.utils.security import get_current_user

logger = logging.getLogger(__name__)

router = APIRouter(tags=["Dashboard"])


@router.get("/applicant/applications")
def applicant_dashboard(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Applicant views all their applications and full pipeline progress.
    Returns: job_title, ATS_score, exam_score, shortlisted,
             interview_status, interview_meeting_link, final_result.

    N+1 FIX: All sub-entity lookups are now batched via IN queries
              rather than one DB query per application row.
    """
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants can access this dashboard")

    applicant_profile = db.query(ApplicantProfile).filter(
        ApplicantProfile.user_id == current_user.user_id
    ).first()

    if not applicant_profile:
        raise HTTPException(status_code=404, detail="Applicant profile not found")

    applications = db.query(Application).filter(
        Application.applicant_id == applicant_profile.applicant_id
    ).all()

    if not applications:
        return {"applicant_name": current_user.name, "total_applications": 0, "applications": []}

    app_ids = [a.application_id for a in applications]
    job_ids = list({a.job_id for a in applications})

    # ── Batch queries (replaces N+1 per-row queries) ──────────────────────────
    jobs_map: dict = {
        j.job_id: j
        for j in db.query(Job).filter(Job.job_id.in_(job_ids)).all()
    }

    sessions_map: dict = {
        s.application_id: s
        for s in db.query(ExamSession).filter(ExamSession.application_id.in_(app_ids)).all()
    }

    session_ids = [s.exam_id for s in sessions_map.values()]
    results_map: dict = {}
    if session_ids:
        results_map = {
            r.exam_id: r
            for r in db.query(ExamResult).filter(ExamResult.exam_id.in_(session_ids)).all()
        }

    interviews_map: dict = {
        i.application_id: i
        for i in db.query(Interview).filter(Interview.application_id.in_(app_ids)).all()
    }

    # ── Assemble response from in-memory maps (zero additional DB calls) ──────
    result_list = []
    for app in applications:
        job = jobs_map.get(app.job_id)
        job_title = job.title if job else "Unknown"

        exam_score = exam_percentage = final_result = None
        shortlisted = False

        session = sessions_map.get(app.application_id)
        if session:
            exam_result = results_map.get(session.exam_id)
            if exam_result:
                exam_score = exam_result.score
                exam_percentage = exam_result.percentage
                shortlisted = exam_result.shortlisted
                final_result = exam_result.interview_decision

        interview = interviews_map.get(app.application_id)
        interview_status = interview.status if interview else None
        interview_meeting_link = interview.meeting_link if interview else None

        result_list.append({
            "application_id": app.application_id,
            "job_title": job_title,
            "ATS_score": app.ats_score,
            "application_status": app.eligibility_status,
            "exam_score": exam_score,
            "exam_percentage": exam_percentage,
            "shortlisted": shortlisted,
            "recruiter_decision": app.recruiter_decision,
            "interview_status": interview_status,
            "interview_meeting_link": interview_meeting_link,
            "final_result": final_result,
        })

    return {
        "applicant_name": current_user.name,
        "total_applications": len(result_list),
        "applications": result_list,
    }


@router.get("/recruiter/dashboard")
def recruiter_dashboard(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Recruiter views aggregated analytics for all their job postings.

    N+1 FIX: All sub-entity lookups now use batched IN queries
              instead of per-application queries in a loop.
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

    # ── Batch queries ─────────────────────────────────────────────────────────
    sessions_map: dict = {
        s.application_id: s
        for s in db.query(ExamSession).filter(ExamSession.application_id.in_(app_ids)).all()
    }

    session_ids = [s.exam_id for s in sessions_map.values()]
    results_map: dict = {}
    if session_ids:
        results_map = {
            r.exam_id: r
            for r in db.query(ExamResult).filter(ExamResult.exam_id.in_(session_ids)).all()
        }

    # Count interviews via a single query
    interviews_scheduled = db.query(Interview).filter(
        Interview.application_id.in_(app_ids)
    ).count()

    # ── Tally from in-memory maps ─────────────────────────────────────────────
    shortlisted_count = 0
    selected_count = 0

    for app in applications:
        session = sessions_map.get(app.application_id)
        if session:
            result = results_map.get(session.exam_id)
            if result:
                if result.shortlisted:
                    shortlisted_count += 1
                if result.interview_decision == "selected":
                    selected_count += 1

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
