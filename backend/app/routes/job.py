from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import or_
from sqlalchemy.orm import Session
from typing import Optional
from datetime import date


def is_job_deadline_expired(last_date: Optional[date], today: Optional[date] = None) -> bool:
    """
    Return True only when a date-only application deadline has strictly passed.
    Applications remain open through the stated deadline date (business-date convention).
    Jobs without a deadline (None) never expire.
    """
    if last_date is None:
        return False
    return last_date < (today or date.today())

from app.database import get_db
from app.models.user import User
from app.models.recruiter import RecruiterProfile
from app.models.job import Job
from app.schemas.job_schema import JobCreate
from app.utils.security import get_current_user

router = APIRouter(prefix="/jobs", tags=["Jobs"])


@router.post("/")
def create_job(
    job: JobCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Recruiter posts a new job. Status starts as Pending (0)."""
    caller_role = current_user.role
    caller_user_id = current_user.user_id
    if caller_role != "recruiter":
        raise HTTPException(status_code=403, detail="Only recruiters can post jobs")

    # Validate deadline before opening the locking transaction.
    # Current date is allowed; strictly past dates are rejected.
    last_date_obj = None
    if job.last_date:
        try:
            last_date_obj = date.fromisoformat(job.last_date)
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid last_date format. Use YYYY-MM-DD")
        if is_job_deadline_expired(last_date_obj):
            raise HTTPException(
                status_code=400,
                detail="Application deadline cannot be in the past.",
            )

    # End the implicit read snapshot started by get_current_user() so the
    # RecruiterProfile FOR UPDATE reads current committed approval state and
    # serializes with concurrent profile updates or admin verification changes.
    db.rollback()

    recruiter_profile = (
        db.query(RecruiterProfile)
        .filter(RecruiterProfile.user_id == caller_user_id)
        .with_for_update()
        .populate_existing()
        .first()
    )

    if not recruiter_profile:
        db.rollback()
        raise HTTPException(status_code=400, detail="Create your company profile first")

    if recruiter_profile.verification_status != 1:
        db.rollback()
        raise HTTPException(status_code=403, detail="Your recruiter profile is not verified yet")

    new_job = Job(
        recruiter_id=recruiter_profile.recruiter_id,
        title=job.title,
        description=job.description,
        required_skills=job.required_skills,
        required_skill_level=job.required_skill_level,
        experience_required=job.experience_required,
        salary=job.salary,
        location=job.location,
        job_type=job.job_type,
        last_date=last_date_obj,
        status=0  # Pending
    )

    try:
        db.add(new_job)
        db.flush()
        created_job_id = int(new_job.job_id)
        db.commit()
    except Exception:
        db.rollback()
        raise HTTPException(status_code=500, detail="Failed to create job posting.")

    return {
        "success": True,
        "message": "Job posted successfully. Awaiting admin approval.",
        "data": {"job_id": created_job_id}
    }


@router.get("/approved")
def get_approved_jobs(
    db: Session = Depends(get_db),
    skill: Optional[str] = Query(None),
    location: Optional[str] = Query(None),
    experience: Optional[str] = Query(None),
    job_type: Optional[str] = Query(None),
):
    """Return all approved, non-expired jobs with full details, supports filtering."""
    today = date.today()
    query = db.query(Job).filter(
        Job.status == 1,
        or_(Job.last_date.is_(None), Job.last_date >= today),
    )

    if skill:
        query = query.filter(Job.required_skills.ilike(f"%{skill}%"))
    if location:
        query = query.filter(Job.location.ilike(f"%{location}%"))
    if experience:
        query = query.filter(Job.experience_required.ilike(f"%{experience}%"))
    if job_type:
        query = query.filter(Job.job_type == job_type)

    jobs = query.all()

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
            "description": job.description,
            "required_skills": job.required_skills,
            "required_skill_level": job.required_skill_level,
            "experience_required": job.experience_required,
            "salary": job.salary,
            "location": job.location,
            "job_type": job.job_type,
            "last_date": str(job.last_date) if job.last_date else None,
            "created_at": str(job.created_at) if job.created_at else None
        })

    return {"success": True, "data": result}