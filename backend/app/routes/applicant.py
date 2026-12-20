from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks, UploadFile, File, Query
import json
import logging
import os
import shutil
from typing import Optional
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.user import User
from app.models.applicant import ApplicantProfile
from app.models.application import Application
from app.models.job import Job
from app.models.exam import ExamSession
from app.models.result import ExamResult
from app.models.interview import Interview
from app.models.recruiter import RecruiterProfile
from app.schemas.applicant_schema import ApplicantProfileCreate, ApplicantProfileUpdate
from app.utils.application_status import (
    load_latest_application_records,
    resolve_application_outcome,
)
from app.utils.security import get_current_user
from app.services.ats_service import run_ats_for_application
from app.config.ats_config import RESUME_STORAGE_DIR

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/applicant", tags=["Applicant"])


@router.get("/dashboard")
def get_applicant_dashboard(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Return accurate, deduplicated applicant dashboard stats and chart data."""
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants allowed")

    applicant_profile = db.query(ApplicantProfile).filter(
        ApplicantProfile.user_id == current_user.user_id
    ).first()

    available_jobs = db.query(Job).filter(Job.status == 1).count()

    if not applicant_profile:
        return {
            "success": True,
            "data": {
                "available_jobs": available_jobs,
                "applications_submitted": 0,
                "shortlisted": 0,
                "interviews_scheduled": 0,
                "selected": 0,
                "rejected": 0,
                "application_status_chart": [],
                "exam_scores_chart": []
            }
        }

    applications = db.query(Application).filter(
        Application.applicant_id == applicant_profile.applicant_id
    ).all()

    selected = 0
    rejected = 0
    shortlisted = 0
    interviews_scheduled = 0
    status_counts: dict[str, int] = {}
    exam_scores = []

    sessions_by_app, results_by_exam, latest_interviews_by_app = load_latest_application_records(
        db, [app.application_id for app in applications]
    )

    for app in applications:
        exam_session = sessions_by_app.get(app.application_id)
        exam_result = results_by_exam.get(exam_session.exam_id) if exam_session else None
        if exam_result:
            exam_scores.append(exam_result.percentage or 0)

        latest_interview = latest_interviews_by_app.get(app.application_id)
        outcome = resolve_application_outcome(app, exam_result, latest_interview)

        status_counts[outcome.status_label] = status_counts.get(outcome.status_label, 0) + 1

        if outcome.final_outcome == "selected":
            selected += 1
        elif outcome.final_outcome == "rejected" or app.eligibility_status == 2:
            rejected += 1

        if outcome.is_shortlisted:
            shortlisted += 1

        if outcome.interview_scheduled:
            interviews_scheduled += 1

    status_chart = [
        {"status": label, "count": count}
        for label, count in status_counts.items()
    ]

    return {
        "success": True,
        "data": {
            "available_jobs": available_jobs,
            "applications_submitted": len(applications),
            "shortlisted": shortlisted,
            "interviews_scheduled": interviews_scheduled,
            "selected": selected,
            "rejected": rejected,
            "application_status_chart": status_chart,
            "exam_scores_chart": exam_scores
        }
    }


@router.get("/profile")
def get_applicant_profile(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Fetch current applicant's profile."""
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants allowed")

    profile = db.query(ApplicantProfile).filter(
        ApplicantProfile.user_id == current_user.user_id
    ).first()

    if not profile:
        return {"success": True, "data": None}

    return {
        "success": True,
        "data": {
            "applicant_id": profile.applicant_id,
            "education": profile.education,
            "skills": profile.skills,
            "certifications": profile.certifications,
            "experience": profile.experience,
            "resume_path": profile.resume_path
        }
    }


@router.post("/profile")
def create_applicant_profile(
    profile: ApplicantProfileCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Create applicant profile."""
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants allowed")

    existing_profile = db.query(ApplicantProfile).filter(
        ApplicantProfile.user_id == current_user.user_id
    ).first()

    if existing_profile:
        raise HTTPException(status_code=400, detail="Profile already exists. Use PUT to update.")

    new_profile = ApplicantProfile(
        user_id=current_user.user_id,
        education=profile.education,
        skills=profile.skills,
        certifications=profile.certifications,
        experience=profile.experience
    )

    db.add(new_profile)
    db.commit()
    db.refresh(new_profile)

    return {"success": True, "message": "Applicant profile created successfully"}


@router.put("/profile")
def update_applicant_profile(
    profile: ApplicantProfileUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Update existing applicant profile."""
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants allowed")

    existing_profile = db.query(ApplicantProfile).filter(
        ApplicantProfile.user_id == current_user.user_id
    ).first()

    if not existing_profile:
        raise HTTPException(status_code=404, detail="Profile not found. Create a profile first.")

    if profile.education is not None:
        existing_profile.education = profile.education
    if profile.skills is not None:
        existing_profile.skills = profile.skills
    if profile.certifications is not None:
        existing_profile.certifications = profile.certifications
    if profile.experience is not None:
        existing_profile.experience = profile.experience

    db.commit()
    return {"success": True, "message": "Profile updated successfully"}


@router.post("/upload-resume")
async def upload_resume(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Upload PDF resume for the applicant. SEC-09: validates magic bytes + size."""
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants can upload resumes")

    applicant_profile = db.query(ApplicantProfile).filter(
        ApplicantProfile.user_id == current_user.user_id
    ).first()

    if not applicant_profile:
        raise HTTPException(
            status_code=400,
            detail="Create your profile first before uploading a resume."
        )

    # SEC-09 FIX: validate extension + size + magic bytes (no extension spoofing)
    from app.utils.file_validation import validate_upload_file
    content = await validate_upload_file(file, allowed_types={"pdf"}, max_mb=5.0)

    os.makedirs(RESUME_STORAGE_DIR, exist_ok=True)

    # Use only applicant_id in filename — never trust original filename for path
    safe_filename = f"{applicant_profile.applicant_id}_resume.pdf"
    save_path = os.path.join(RESUME_STORAGE_DIR, safe_filename)

    if applicant_profile.resume_path and os.path.isfile(applicant_profile.resume_path):
        try:
            os.remove(applicant_profile.resume_path)
        except Exception:
            pass

    try:
        with open(save_path, "wb") as buffer:
            buffer.write(content)
    except OSError as exc:
        logger.error("Failed to save resume for applicant_id=%s: %s", applicant_profile.applicant_id, type(exc).__name__)
        raise HTTPException(status_code=500, detail="Failed to save resume.")

    applicant_profile.resume_path = save_path
    db.commit()

    return {
        "success": True,
        "message": "Resume uploaded successfully",
        "data": {"resume_path": save_path}
    }



@router.post("/apply/{job_id}")
def apply_for_job(
    job_id: int,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Apply for a job — triggers ATS scoring in background."""
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants can apply")

    applicant_profile = db.query(ApplicantProfile).filter(
        ApplicantProfile.user_id == current_user.user_id
    ).first()

    if not applicant_profile:
        raise HTTPException(status_code=400, detail="Create your profile first before applying")

    job = db.query(Job).filter(Job.job_id == job_id).first()

    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    if job.status != 1:
        raise HTTPException(status_code=400, detail="Job is not currently accepting applications")

    existing_application = db.query(Application).filter(
        Application.applicant_id == applicant_profile.applicant_id,
        Application.job_id == job_id
    ).first()

    if existing_application:
        raise HTTPException(status_code=400, detail="You have already applied for this job")

    new_application = Application(
        applicant_id=applicant_profile.applicant_id,
        job_id=job_id,
        ats_score=0.0,
        eligibility_status=0
    )

    db.add(new_application)
    db.commit()
    db.refresh(new_application)

    background_tasks.add_task(
        run_ats_for_application,
        new_application.application_id,
        applicant_profile.applicant_id,
        job.job_id,
    )

    return {
        "success": True,
        "message": "Application submitted. ATS evaluation is in progress.",
        "data": {"application_id": new_application.application_id}
    }


@router.get("/applications")
def get_my_applications(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Return all applications for the logged-in applicant with full details."""
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants allowed")

    applicant_profile = db.query(ApplicantProfile).filter(
        ApplicantProfile.user_id == current_user.user_id
    ).first()

    if not applicant_profile:
        return {"success": True, "data": []}

    applications = db.query(Application).filter(
        Application.applicant_id == applicant_profile.applicant_id
    ).all()

    sessions_by_app, results_by_exam, latest_interviews_by_app = load_latest_application_records(
        db, [app.application_id for app in applications]
    )

    result_list = []
    for app in applications:
        job = db.query(Job).filter(Job.job_id == app.job_id).first()
        job_title = job.title if job else "Unknown"

        # Get company name from recruiter
        company = "Unknown"
        if job:
            recruiter = db.query(RecruiterProfile).filter(
                RecruiterProfile.recruiter_id == job.recruiter_id
            ).first()
            if recruiter:
                company = recruiter.company_name

        exam_session = sessions_by_app.get(app.application_id)
        exam_result = results_by_exam.get(exam_session.exam_id) if exam_session else None
        exam_percentage = exam_result.percentage if exam_result else None

        latest_interview = latest_interviews_by_app.get(app.application_id)
        outcome = resolve_application_outcome(app, exam_result, latest_interview)
        final_outcome = outcome.final_outcome
        status_str = outcome.status_label
        shortlisted = outcome.is_shortlisted

        rejection_reason = None
        rejection_explanation = None

        # Parse stored AI-generated rejection explanation if available
        if app.rejection_explanation_json:
            try:
                rejection_explanation = json.loads(app.rejection_explanation_json)
                rejection_reason = rejection_explanation.get("main_reason", None)
            except (json.JSONDecodeError, TypeError):
                pass

        # Fallback to legacy hardcoded reason strings
        if not rejection_reason:
            if status_str == "Rejected" and app.eligibility_status == 2:
                rejection_reason = "Your profile did not meet the ATS screening threshold. View full feedback for details."
            elif final_outcome == "rejected":
                rejection_reason = "Rejected after interview evaluation. View full feedback for details."

        result_list.append({
            "application_id": app.application_id,
            "job_title": job_title,
            "company": company,
            "ats_score": app.ats_score,
            "exam_score": exam_percentage,
            "status": status_str,
            "shortlisted": shortlisted,
            "rejection_reason": rejection_reason,
            "has_rejection_feedback": rejection_explanation is not None,
            "rejection_stage": rejection_explanation.get("rejection_stage") if rejection_explanation else None,
            "applied_at": str(app.applied_at) if app.applied_at else None
        })


    return {"success": True, "data": result_list}


@router.get("/application/{application_id}/rejection-feedback")
def get_rejection_feedback(
    application_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Return the full AI-generated rejection explanation for an application.
    Only accessible by the applicant who owns this application.
    """
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants can access rejection feedback.")

    applicant_profile = db.query(ApplicantProfile).filter(
        ApplicantProfile.user_id == current_user.user_id
    ).first()
    if not applicant_profile:
        raise HTTPException(status_code=404, detail="Applicant profile not found.")

    application = db.query(Application).filter(
        Application.application_id == application_id
    ).first()
    if not application:
        raise HTTPException(status_code=404, detail="Application not found.")
    if application.applicant_id != applicant_profile.applicant_id:
        raise HTTPException(status_code=403, detail="Access denied.")

    # Get job details
    job = db.query(Job).filter(Job.job_id == application.job_id).first()
    job_title = job.title if job else "Unknown"
    required_skills = [s.strip() for s in (job.required_skills or "").split(",") if s.strip()] if job else []

    # Get recruiter / company
    company = "Unknown"
    if job:
        recruiter = db.query(RecruiterProfile).filter(
            RecruiterProfile.recruiter_id == job.recruiter_id
        ).first()
        if recruiter:
            company = recruiter.company_name

    # Get exam score if available
    exam_session = db.query(ExamSession).filter(
        ExamSession.application_id == application_id
    ).first()
    exam_result = None
    if exam_session:
        exam_result = db.query(ExamResult).filter(
            ExamResult.exam_id == exam_session.exam_id
        ).first()

    # Parse rejection explanation
    rejection_explanation = None
    if application.rejection_explanation_json:
        try:
            rejection_explanation = json.loads(application.rejection_explanation_json)
        except (json.JSONDecodeError, TypeError):
            pass

    if not rejection_explanation:
        raise HTTPException(
            status_code=404,
            detail="No rejection feedback available for this application yet."
        )

    return {
        "success": True,
        "data": {
            "application_id": application_id,
            "job_title": job_title,
            "company": company,
            "required_skills": required_skills,
            "ats_score": application.ats_score,
            "exam_score": exam_result.percentage if exam_result else None,
            "eligibility_status": application.eligibility_status,
            "applied_at": str(application.applied_at) if application.applied_at else None,
            "rejection_explanation": rejection_explanation,
        }
    }


@router.get("/interviews")
def get_my_interviews(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Return all scheduled interviews for the logged-in applicant."""
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants allowed")

    applicant_profile = db.query(ApplicantProfile).filter(
        ApplicantProfile.user_id == current_user.user_id
    ).first()

    if not applicant_profile:
        return {"success": True, "data": []}

    applications = db.query(Application).filter(
        Application.applicant_id == applicant_profile.applicant_id
    ).all()

    interviews_list = []
    for app in applications:
        interview = db.query(Interview).filter(
            Interview.application_id == app.application_id
        ).first()

        if interview:
            job = db.query(Job).filter(Job.job_id == app.job_id).first()
            job_title = job.title if job else "Unknown"

            company = "Unknown"
            if job:
                recruiter = db.query(RecruiterProfile).filter(
                    RecruiterProfile.recruiter_id == job.recruiter_id
                ).first()
                if recruiter:
                    company = recruiter.company_name

            interviews_list.append({
                "application_id": app.application_id,
                "interview_id": interview.interview_id,
                "job_title": job_title,
                "company_name": company,
                "scheduled_time": str(interview.scheduled_time),
                "meeting_link": interview.meeting_link,
                "status": interview.status
            })


    return {"success": True, "data": interviews_list}
