"""
routes/recruiter.py
-------------------
Recruiter module — all routes require role='recruiter'.

Key fix: GET /recruiter/applicants/{job_id} now ONLY returns candidates who have
passed both ATS screening AND the exam. Use ?filter= query param to refine further.
"""

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from typing import Optional
from datetime import datetime

from app.database import get_db
from app.models.user import User
from app.models.recruiter import RecruiterProfile
from app.models.job import Job
from app.models.application import Application
from app.models.applicant import ApplicantProfile
from app.models.exam import ExamSession
from app.models.result import ExamResult
from app.models.coding_submission import CodingSubmission
from app.models.audit_log import AuditLog
from app.models.interview import Interview
from app.schemas.recruiter_schema import RecruiterProfileCreate, RecruiterProfileUpdate
from app.schemas.interview_schema import RecruiterDecisionRequest
from app.utils.application_status import (
    has_recorded_final_decision,
    load_latest_application_records,
    lock_application_for_update,
    resolve_application_outcome,
)
from app.utils.security import get_current_user
from app.config.ats_config import ATS_SCORE_THRESHOLD, EXAM_PASS_THRESHOLD, SHORTLIST_ATS_THRESHOLD, SHORTLIST_EXAM_THRESHOLD

from app.services.interview_service import generate_meeting_link, generate_interview_questions
from app.services.notification_service import create_notification
from app.schemas.interview_schema import RecruiterScheduleRequest, RecruiterResultRequest, RecruiterRescheduleRequest
import json
router = APIRouter(prefix="/recruiter", tags=["Recruiter"])


# ── GET /recruiter/profile ────────────────────────────────────────────────────

@router.get("/profile")
def get_recruiter_profile(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Get the current recruiter's company profile."""
    if current_user.role != "recruiter":
        raise HTTPException(status_code=403, detail="Only recruiters allowed.")

    profile = db.query(RecruiterProfile).filter(
        RecruiterProfile.user_id == current_user.user_id
    ).first()

    if not profile:
        return {"success": True, "data": None}

    status_map = {0: "pending_verification", 1: "approved", 2: "rejected"}

    return {
        "success": True,
        "data": {
            "recruiter_id": profile.recruiter_id,
            "company_name": profile.company_name,
            "company_email": profile.company_email,
            "company_size": profile.company_size,
            "verification_status": status_map.get(profile.verification_status, "pending_verification"),
        }
    }


# ── POST /recruiter/profile ───────────────────────────────────────────────────

@router.post("/profile")
def create_recruiter_profile(
    data: RecruiterProfileCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Create company profile for recruiter (starts as pending_verification)."""
    if current_user.role != "recruiter":
        raise HTTPException(status_code=403, detail="Only recruiters allowed.")

    existing = db.query(RecruiterProfile).filter(
        RecruiterProfile.user_id == current_user.user_id
    ).first()
    if existing:
        raise HTTPException(status_code=400, detail="Profile already exists. Use PUT to update.")

    new_profile = RecruiterProfile(
        user_id=current_user.user_id,
        company_name=data.company_name,
        company_email=data.company_email,
        company_size=data.company_size,
        verification_status=0
    )
    db.add(new_profile)
    db.commit()
    db.refresh(new_profile)

    return {"success": True, "message": "Company profile submitted for admin verification."}


# ── PUT /recruiter/profile ────────────────────────────────────────────────────

@router.put("/profile")
def update_recruiter_profile(
    data: RecruiterProfileUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Update company profile."""
    if current_user.role != "recruiter":
        raise HTTPException(status_code=403, detail="Only recruiters allowed.")

    profile = db.query(RecruiterProfile).filter(
        RecruiterProfile.user_id == current_user.user_id
    ).first()
    if not profile:
        raise HTTPException(status_code=404, detail="Profile not found.")

    if data.company_name is not None:
        profile.company_name = data.company_name
    if data.company_email is not None:
        profile.company_email = data.company_email
    if data.company_size is not None:
        profile.company_size = data.company_size

    db.commit()
    return {"success": True, "message": "Profile updated successfully."}


# ── GET /recruiter/jobs ───────────────────────────────────────────────────────

@router.get("/jobs")
def get_recruiter_jobs(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Return all jobs posted by this recruiter with applicant stats."""
    if current_user.role != "recruiter":
        raise HTTPException(status_code=403, detail="Only recruiters allowed.")

    recruiter_profile = db.query(RecruiterProfile).filter(
        RecruiterProfile.user_id == current_user.user_id
    ).first()
    if not recruiter_profile:
        return {"success": True, "data": []}

    jobs = db.query(Job).filter(
        Job.recruiter_id == recruiter_profile.recruiter_id
    ).all()

    status_map = {0: "Pending Approval", 1: "Approved", 2: "Rejected", 3: "Closed"}

    result = []
    for job in jobs:
        total_applicants = db.query(Application).filter(
            Application.job_id == job.job_id
        ).count()

        # Count only pipeline-qualified applicants (ATS passed)
        qualified = db.query(Application).filter(
            Application.job_id == job.job_id,
            Application.eligibility_status == 1,
            Application.ats_score >= ATS_SCORE_THRESHOLD,
        ).count()

        result.append({
            "job_id": job.job_id,
            "title": job.title,
            "status": status_map.get(job.status, "Pending Approval"),
            "total_applicants": total_applicants,
            "qualified_applicants": qualified,
            "location": job.location,
            "job_type": job.job_type,
            "created_at": str(job.created_at) if job.created_at else None,
        })

    return {"success": True, "data": result}


# ── GET /recruiter/applicants/{job_id} ───────────────────────────────────────
# CRITICAL FIX: Filters applicants by pipeline stage. Only qualified candidates shown.

@router.get("/applicants/{job_id}")
def get_applicants_for_job(
    job_id: int,
    filter: Optional[str] = Query(
        default="qualified",
        description=(
            "Filter applicants by pipeline stage:\n"
            "  qualified     — ATS passed AND exam passed (default)\n"
            "  shortlisted   — ATS passed AND exam passed AND shortlisted\n"
            "  interview     — interview has been scheduled\n"
            "  all_passed    — ATS passed only (exam not required)\n"
            "  all           — every applicant regardless of status (raw view)"
        )
    ),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Recruiter views applicants for one of their job postings.

    DEFAULT (filter=qualified): Only returns candidates who:
      ✅ ATS score >= threshold (60%)
      ✅ Have a completed exam session
      ✅ Exam result status == 'pass'

    This enforces the hiring pipeline and removes noise from the dashboard.
    Use filter=all only for debugging/auditing purposes.
    """
    if current_user.role != "recruiter":
        raise HTTPException(status_code=403, detail="Only recruiters can view applicants.")

    recruiter_profile = db.query(RecruiterProfile).filter(
        RecruiterProfile.user_id == current_user.user_id
    ).first()
    if not recruiter_profile:
        raise HTTPException(status_code=404, detail="Recruiter profile not found.")

    job = db.query(Job).filter(
        Job.job_id == job_id,
        Job.recruiter_id == recruiter_profile.recruiter_id
    ).first()
    if not job:
        raise HTTPException(
            status_code=404,
            detail="Job not found or does not belong to your account."
        )

    # ── Validate filter parameter ─────────────────────────────────────────────
    valid_filters = {"qualified", "shortlisted", "interview", "all_passed", "all"}
    if filter not in valid_filters:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid filter '{filter}'. Must be one of: {sorted(valid_filters)}."
        )

    # ── Fetch all applications for this job ───────────────────────────────────
    all_applications = db.query(Application).filter(
        Application.job_id == job_id
    ).all()

    sessions_by_app, results_by_exam, latest_interviews_by_app = load_latest_application_records(
        db, [app.application_id for app in all_applications]
    )

    result_list = []

    for app in all_applications:
        # ── Collect pipeline data ─────────────────────────────────────────────
        ats_passed = (
            app.eligibility_status == 1
            and app.ats_score >= ATS_SCORE_THRESHOLD
        )

        exam_session = sessions_by_app.get(app.application_id)
        exam_result = results_by_exam.get(exam_session.exam_id) if exam_session else None

        exam_score = exam_result.score if exam_result else None
        exam_percentage = exam_result.percentage if exam_result else None
        exam_passed = (exam_result.status == "pass") if exam_result else False
        interview_decision = exam_result.interview_decision if exam_result else None
        coding_sub = None

        if exam_session:
            coding_sub = db.query(CodingSubmission).filter(
                CodingSubmission.exam_id == exam_session.exam_id
            ).first()

        interview = latest_interviews_by_app.get(app.application_id)
        outcome = resolve_application_outcome(app, exam_result, interview)
        shortlisted = outcome.is_shortlisted
        interview_scheduled = outcome.interview_scheduled
        effective_decision = outcome.final_outcome

        # ── Determine pipeline stage label ────────────────────────────────────
        if effective_decision == "selected":
            pipeline_stage = "selected"
        elif effective_decision == "rejected":
            pipeline_stage = "interview_rejected"
        elif interview_scheduled:
            pipeline_stage = "interview_scheduled"
        elif shortlisted:
            pipeline_stage = "shortlisted"
        elif exam_passed:
            pipeline_stage = "exam_passed"
        elif ats_passed:
            pipeline_stage = "ats_passed"
        elif app.eligibility_status == 0:
            pipeline_stage = "ats_pending"
        else:
            pipeline_stage = "ats_failed"

        # ── Apply filter ──────────────────────────────────────────────────────
        include = False

        if filter == "all":
            # Raw view — no filter (audit/debug only)
            include = True

        elif filter == "all_passed":
            # ATS passed only — exam not required
            include = ats_passed

        elif filter == "qualified":
            # DEFAULT — ATS passed AND exam passed
            include = ats_passed and exam_passed

        elif filter == "shortlisted":
            # Shortlisted (ATS >= 60 AND exam >= 70)
            include = shortlisted

        elif filter == "interview":
            # Interview has been scheduled
            include = interview_scheduled

        if not include:
            continue

        # ── Fetch applicant info ──────────────────────────────────────────────
        applicant_profile = db.query(ApplicantProfile).filter(
            ApplicantProfile.applicant_id == app.applicant_id
        ).first()

        applicant_user = None
        if applicant_profile:
            applicant_user = db.query(User).filter(
                User.user_id == applicant_profile.user_id
            ).first()

        result_list.append({
            "application_id": app.application_id,
            "applicant_name": applicant_user.name if applicant_user else "Unknown",
            "email": applicant_user.email if applicant_user else None,
            "ats_score": round(app.ats_score, 1) if app.ats_score else 0.0,
            "ats_passed": ats_passed,
            "exam_percentage": round(exam_percentage, 1) if exam_percentage else None,
            "exam_passed": exam_passed,
            "shortlisted": shortlisted,
            "pipeline_stage": pipeline_stage,
            "interview_scheduled": interview_scheduled,
            "interview_link": interview.meeting_link if interview else None,
            "interview_time": str(interview.scheduled_time) if interview else None,
            "interview_decision": interview_decision,
            "recruiter_decision": app.recruiter_decision,
            "resume_path": applicant_profile.resume_path if applicant_profile else None,
            "applied_at": str(app.applied_at) if app.applied_at else None,
            
            # Expert Evaluation properties
            "final_score": coding_sub.final_score if coding_sub else None,
            "efficiency_score": coding_sub.efficiency_score if coding_sub else None,
            "quality_score": coding_sub.quality_score if coding_sub else None,
            "ai_score": coding_sub.ai_score if coding_sub else None,
            "behavior_score": coding_sub.behavior_score if coding_sub else None,
            "ai_review_summary": coding_sub.ai_review_summary if coding_sub else None,
            "test_case_score": coding_sub.score if coding_sub else None, # base completion percentage tracking
        })

    # Optional: We calculate dynamic ranking if candidates reached coding stage
    result_list.sort(key=lambda x: x.get("final_score") or 0.0, reverse=True)
    rank_counter = 1
    for res in result_list:
        if res.get("final_score") is not None:
            res["rank"] = rank_counter
            rank_counter += 1
        else:
            res["rank"] = None

    return {
        "success": True,
        "data": {
            "job_id": job_id,
            "job_title": job.title,
            "filter_applied": filter,
            "ats_threshold": ATS_SCORE_THRESHOLD,
            "exam_pass_threshold": EXAM_PASS_THRESHOLD,
            "total_shown": len(result_list),
            "applicants": result_list,
        }
    }


# ── POST /recruiter/decision/{application_id} ─────────────────────────────────

@router.post("/decision/{application_id}")
def recruiter_decision(
    application_id: int,
    payload: RecruiterDecisionRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Recruiter makes a decision: 'interview' or 'reject'."""
    if current_user.role != "recruiter":
        raise HTTPException(status_code=403, detail="Only recruiters can make decisions.")

    valid_decisions = ["interview", "reject"]
    if payload.decision not in valid_decisions:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid decision. Must be one of: {valid_decisions}."
        )

    recruiter_profile = db.query(RecruiterProfile).filter(
        RecruiterProfile.user_id == current_user.user_id
    ).first()
    if not recruiter_profile:
        raise HTTPException(status_code=404, detail="Recruiter profile not found.")

    application = db.query(Application).filter(
        Application.application_id == application_id
    ).first()
    if not application:
        raise HTTPException(status_code=404, detail="Application not found.")

    job = db.query(Job).filter(
        Job.job_id == application.job_id,
        Job.recruiter_id == recruiter_profile.recruiter_id
    ).first()
    if not job:
        raise HTTPException(
            status_code=403,
            detail="This application does not belong to your job posting."
        )

    locked_app = lock_application_for_update(db, application_id)
    if not locked_app:
        db.rollback()
        raise HTTPException(status_code=404, detail="Application not found.")

    sessions_by_app, results_by_exam, latest_interviews_by_app = (
        load_latest_application_records(db, [application_id], for_update=True)
    )
    exam_session = sessions_by_app.get(application_id)
    exam_result = results_by_exam.get(exam_session.exam_id) if exam_session else None
    latest_interview = latest_interviews_by_app.get(application_id)

    if has_recorded_final_decision(locked_app, exam_result, latest_interview):
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="A final decision has already been recorded for this application."
        )
    if (
        payload.decision == "interview"
        and latest_interview is not None
        and latest_interview.status == "completed"
    ):
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Cannot reopen a completed interview."
        )

    locked_app.recruiter_decision = payload.decision

    audit = AuditLog(
        application_id=application_id,
        decision=f"recruiter_{payload.decision}",
        reason=f"Recruiter decision: {payload.decision}.",
        timestamp=datetime.utcnow(),
    )
    db.add(audit)

    try:
        db.commit()
    except Exception:
        db.rollback()
        raise HTTPException(status_code=500, detail="Failed to record recruiter decision.")

    return {
        "success": True,
        "message": f"Decision '{payload.decision}' recorded for application {application_id}.",
        "data": {
            "application_id": application_id,
            "decision": payload.decision,
        }
    }


# ── POST /recruiter/interview/schedule [NEW] ─────────────────────────────────

@router.post("/interview/schedule")
def schedule_interview_explicit(
    payload: RecruiterScheduleRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role != "recruiter":
        raise HTTPException(status_code=403, detail="Only recruiters can schedule interviews.")

    recruiter_profile = db.query(RecruiterProfile).filter(RecruiterProfile.user_id == current_user.user_id).first()
    if not recruiter_profile:
        raise HTTPException(status_code=404, detail="Recruiter profile not found.")

    application = db.query(Application).filter(Application.application_id == payload.application_id).first()
    if not application:
        raise HTTPException(status_code=404, detail="Application not found.")

    job = db.query(Job).filter(Job.job_id == application.job_id, Job.recruiter_id == recruiter_profile.recruiter_id).first()
    if not job:
        raise HTTPException(status_code=403, detail="This application does not belong to your job posting.")

    try:
        scheduled_dt = datetime.strptime(payload.scheduled_time, "%Y-%m-%d %H:%M")
    except ValueError:
        try:
            # Fallback for ISO format or full string if frontend sends JS Date
            scheduled_dt = datetime.fromisoformat(payload.scheduled_time.replace("Z", "+00:00"))
        except (ValueError, TypeError):
            raise HTTPException(status_code=400, detail="Invalid time format.")

    # Fast pre-check before question generation (no lock held)
    pre_sessions, pre_results, pre_interviews = load_latest_application_records(db, [payload.application_id])
    pre_session = pre_sessions.get(payload.application_id)
    pre_result = pre_results.get(pre_session.exam_id) if pre_session else None
    pre_latest_iv = pre_interviews.get(payload.application_id)

    if has_recorded_final_decision(application, pre_result, pre_latest_iv):
        raise HTTPException(
            status_code=409,
            detail="Cannot schedule an interview for an application with a final decision.",
        )
    if pre_latest_iv is not None and pre_latest_iv.status == "completed":
        raise HTTPException(status_code=409, detail="Cannot reopen a completed interview.")

    existing = (
        db.query(Interview)
        .filter(
            Interview.application_id == payload.application_id,
            Interview.status == "scheduled",
        )
        .first()
    )
    if existing:
        raise HTTPException(status_code=409, detail="Interview already scheduled.")

    meeting_link = generate_meeting_link(payload.application_id)

    applicant_profile = db.query(ApplicantProfile).filter(ApplicantProfile.applicant_id == application.applicant_id).first()
    questions_list = generate_interview_questions(job, applicant_profile, application_id=payload.application_id)
    questions_json = json.dumps(questions_list)

    # Acquire canonical row locks and re-verify before atomic write
    locked_app = lock_application_for_update(db, payload.application_id)
    if not locked_app:
        db.rollback()
        raise HTTPException(status_code=404, detail="Application not found.")

    sessions_by_app, results_by_exam, latest_interviews_by_app = (
        load_latest_application_records(db, [payload.application_id], for_update=True)
    )
    exam_session = sessions_by_app.get(payload.application_id)
    exam_result = results_by_exam.get(exam_session.exam_id) if exam_session else None
    latest_iv = latest_interviews_by_app.get(payload.application_id)

    if has_recorded_final_decision(locked_app, exam_result, latest_iv):
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Cannot schedule an interview for an application with a final decision.",
        )
    if latest_iv is not None and latest_iv.status == "completed":
        db.rollback()
        raise HTTPException(status_code=409, detail="Cannot reopen a completed interview.")

    existing_locked = (
        db.query(Interview)
        .filter(
            Interview.application_id == payload.application_id,
            Interview.status == "scheduled",
        )
        .with_for_update()
        .first()
    )
    if existing_locked:
        db.rollback()
        raise HTTPException(status_code=409, detail="Interview already scheduled.")

    interview = Interview(
        application_id=payload.application_id,
        meeting_link=meeting_link,
        scheduled_time=scheduled_dt,
        status="scheduled",
        interview_questions=questions_json,
        decision="pending",
        notes=payload.notes,
    )
    db.add(interview)
    locked_app.recruiter_decision = "interview"

    try:
        db.commit()
    except Exception:
        db.rollback()
        raise HTTPException(status_code=500, detail="Failed to schedule interview.")
    db.refresh(interview)

    if applicant_profile:
        create_notification(
            applicant_profile.user_id,
            f"Your interview has been scheduled for {payload.scheduled_time}. Meeting Link: {meeting_link}",
            db
        )

    return {
        "success": True,
        "message": "Interview scheduled successfully.",
        "data": {
            "application_id": payload.application_id,
            "meeting_link": meeting_link,
            "scheduled_time": payload.scheduled_time
        }
    }


# ── GET /recruiter/interviews [NEW] ──────────────────────────────────────────

@router.get("/interviews")
def get_recruiter_interviews(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role != "recruiter":
        raise HTTPException(status_code=403, detail="Only recruiters allowed.")

    recruiter_profile = db.query(RecruiterProfile).filter(RecruiterProfile.user_id == current_user.user_id).first()
    if not recruiter_profile:
        return {"success": True, "data": []}

    job_ids = [j.job_id for j in db.query(Job).filter(Job.recruiter_id == recruiter_profile.recruiter_id).all()]
    if not job_ids:
        return {"success": True, "data": []}

    applications = db.query(Application).filter(Application.job_id.in_(job_ids)).all()
    app_dict = {a.application_id: a for a in applications}
    
    if not applications:
        return {"success": True, "data": []}

    interviews = db.query(Interview).filter(Interview.application_id.in_(list(app_dict.keys()))).all()
    
    result = []
    for iv in interviews:
        app = app_dict[iv.application_id]
        job = db.query(Job).filter(Job.job_id == app.job_id).first()
        ap_profile = db.query(ApplicantProfile).filter(ApplicantProfile.applicant_id == app.applicant_id).first()
        ap_user = db.query(User).filter(User.user_id == ap_profile.user_id).first() if ap_profile else None
        
        result.append({
            "interview_id": iv.interview_id,
            "application_id": iv.application_id,
            "applicant_name": ap_user.name if ap_user else "Unknown",
            "job_title": job.title if job else "Unknown",
            "time": str(iv.scheduled_time),
            "meeting_link": iv.meeting_link,
            "status": iv.status,
            "decision": iv.decision
        })

    return {"success": True, "data": result}


# ── POST /recruiter/interview/result [NEW] ───────────────────────────────────

@router.post("/interview/result")
def submit_interview_result_explicit(
    payload: RecruiterResultRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role != "recruiter":
        raise HTTPException(status_code=403, detail="Only recruiters allowed.")

    if payload.decision not in ("selected", "rejected"):
        raise HTTPException(
            status_code=400,
            detail="Invalid decision. Must be 'selected' or 'rejected'.",
        )

    recruiter_profile = db.query(RecruiterProfile).filter(RecruiterProfile.user_id == current_user.user_id).first()
    if not recruiter_profile:
        raise HTTPException(status_code=404, detail="Recruiter profile not found.")
    
    application = db.query(Application).filter(Application.application_id == payload.application_id).first()
    if not application:
        raise HTTPException(status_code=404, detail="Application not found.")

    job = db.query(Job).filter(Job.job_id == application.job_id, Job.recruiter_id == recruiter_profile.recruiter_id).first()
    if not job:
        raise HTTPException(status_code=403, detail="Application not owned by recruiter.")

    locked_app = lock_application_for_update(db, payload.application_id)
    if not locked_app:
        db.rollback()
        raise HTTPException(status_code=404, detail="Application not found.")

    sessions_by_app, results_by_exam, latest_interviews_by_app = (
        load_latest_application_records(db, [payload.application_id], for_update=True)
    )
    interview = latest_interviews_by_app.get(payload.application_id)
    if not interview:
        db.rollback()
        raise HTTPException(status_code=404, detail="Interview not found.")
    if interview.status == "cancelled":
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Cannot record a result for a cancelled interview.",
        )

    exam_session = sessions_by_app.get(payload.application_id)
    exam_result = results_by_exam.get(exam_session.exam_id) if exam_session else None

    if (
        interview.status == "completed"
        or has_recorded_final_decision(locked_app, exam_result, interview)
    ):
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="A final decision has already been recorded for this application or interview.",
        )

    interview.decision = payload.decision
    interview.status = "completed"
    if payload.feedback:
        interview.feedback = payload.feedback

    locked_app.recruiter_decision = payload.decision

    if exam_result:
        exam_result.interview_decision = payload.decision

    try:
        db.commit()
    except Exception:
        db.rollback()
        raise HTTPException(status_code=500, detail="Failed to save interview result.")

    applicant_profile = db.query(ApplicantProfile).filter(ApplicantProfile.applicant_id == application.applicant_id).first()
    if applicant_profile:
        msg = f"Your interview result is out: {payload.decision.upper()}"
        create_notification(applicant_profile.user_id, msg, db)

    return {
        "success": True,
        "message": "Interview result saved.",
        "data": {
            "application_id": payload.application_id,
            "status": interview.status,
            "decision": interview.decision
        }
    }


# ── POST /recruiter/interview/reschedule [NEW] ───────────────────────────────

@router.post("/interview/reschedule")
def reschedule_interview_explicit(
    payload: RecruiterRescheduleRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role != "recruiter":
        raise HTTPException(status_code=403, detail="Only recruiters allowed.")

    recruiter_profile = db.query(RecruiterProfile).filter(RecruiterProfile.user_id == current_user.user_id).first()
    if not recruiter_profile:
        raise HTTPException(status_code=404, detail="Recruiter profile not found.")

    application = db.query(Application).filter(Application.application_id == payload.application_id).first()
    if not application:
        raise HTTPException(status_code=404, detail="Application not found.")

    job = db.query(Job).filter(Job.job_id == application.job_id, Job.recruiter_id == recruiter_profile.recruiter_id).first()
    if not job:
        raise HTTPException(status_code=403, detail="Not authorized.")

    try:
        scheduled_dt = datetime.strptime(payload.scheduled_time, "%Y-%m-%d %H:%M")
    except ValueError:
        try:
            scheduled_dt = datetime.fromisoformat(payload.scheduled_time.replace("Z", "+00:00"))
        except (ValueError, TypeError):
            raise HTTPException(status_code=400, detail="Invalid time format.")

    locked_app = lock_application_for_update(db, payload.application_id)
    if not locked_app:
        db.rollback()
        raise HTTPException(status_code=404, detail="Application not found.")

    sessions_by_app, results_by_exam, latest_interviews_by_app = (
        load_latest_application_records(db, [payload.application_id], for_update=True)
    )
    interview = latest_interviews_by_app.get(payload.application_id)
    if not interview:
        db.rollback()
        raise HTTPException(status_code=404, detail="Interview not found.")
    if interview.status in ("cancelled", "completed"):
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail=f"Cannot reschedule an interview with status '{interview.status}'.",
        )

    exam_session = sessions_by_app.get(payload.application_id)
    exam_result = results_by_exam.get(exam_session.exam_id) if exam_session else None
    if has_recorded_final_decision(locked_app, exam_result, interview):
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Cannot reschedule an interview after a final decision has been recorded.",
        )

    interview.scheduled_time = scheduled_dt
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise HTTPException(status_code=500, detail="Failed to reschedule interview.")

    applicant_profile = db.query(ApplicantProfile).filter(ApplicantProfile.applicant_id == application.applicant_id).first()
    if applicant_profile:
        msg = f"Your interview has been rescheduled to {payload.scheduled_time}. Meeting Link: {interview.meeting_link}"
        create_notification(applicant_profile.user_id, msg, db)

    return {
        "success": True,
        "message": "Interview rescheduled.",
        "data": {
            "application_id": payload.application_id,
            "scheduled_time": payload.scheduled_time
        }
    }