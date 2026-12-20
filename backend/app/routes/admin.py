from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.user import User
from app.models.recruiter import RecruiterProfile
from app.utils.security import get_current_user
from app.models.job import Job
from app.models.application import Application
from app.models.interview import Interview
from app.models.question_bank import QuestionBank
from app.utils.application_status import (
    load_latest_application_records,
    resolve_application_outcome,
)

router = APIRouter(prefix="/admin", tags=["Admin"])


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
            "company_size": r.company_size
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
            "status": "Active"
        })

    return {"success": True, "data": result}


@router.put("/approve-recruiter/{recruiter_id}")
def approve_recruiter(
    recruiter_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    _require_admin(current_user)

    recruiter = db.query(RecruiterProfile).filter(
        RecruiterProfile.recruiter_id == recruiter_id
    ).first()

    if not recruiter:
        raise HTTPException(status_code=404, detail="Recruiter not found")

    recruiter.verification_status = 1
    db.commit()

    return {"success": True, "message": "Recruiter approved successfully"}


@router.put("/reject-recruiter/{recruiter_id}")
def reject_recruiter(
    recruiter_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    _require_admin(current_user)

    recruiter = db.query(RecruiterProfile).filter(
        RecruiterProfile.recruiter_id == recruiter_id
    ).first()

    if not recruiter:
        raise HTTPException(status_code=404, detail="Recruiter not found")

    recruiter.verification_status = 2
    db.commit()

    return {"success": True, "message": "Recruiter rejected"}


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