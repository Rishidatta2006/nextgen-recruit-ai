"""
routes/recruiter.py
-------------------
Recruiter module — all routes require role='recruiter'.

Key fix: GET /recruiter/applicants/{job_id} now ONLY returns candidates who have
passed both ATS screening AND the exam. Use ?filter= query param to refine further.
"""

import json
import logging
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
from app.utils.interview_time import (
    ensure_interview_time_elapsed,
    ensure_scheduled_time_is_future,
    format_naive_minute,
    get_authoritative_db_timezone,
    parse_strict_naive_scheduled_time,
)
from app.utils.security import get_current_user
from app.config.ats_config import ATS_SCORE_THRESHOLD, EXAM_PASS_THRESHOLD, SHORTLIST_ATS_THRESHOLD, SHORTLIST_EXAM_THRESHOLD

from app.services.interview_service import generate_meeting_link, generate_interview_questions
from app.services.notification_service import create_notification
from app.schemas.interview_schema import RecruiterScheduleRequest, RecruiterResultRequest, RecruiterRescheduleRequest

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/recruiter", tags=["Recruiter"])


# ── GET /recruiter/profile ────────────────────────────────────────────────────

_PROFILE_STATUS_MAP = {0: "pending_verification", 1: "approved", 2: "rejected"}


def _serialize_recruiter_profile(profile: RecruiterProfile) -> dict:
    return {
        "recruiter_id": profile.recruiter_id,
        "company_name": profile.company_name,
        "company_email": profile.company_email,
        "company_size": profile.company_size,
        "verification_status": _PROFILE_STATUS_MAP.get(
            profile.verification_status, "pending_verification"
        ),
    }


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

    return {
        "success": True,
        "data": _serialize_recruiter_profile(profile),
    }


# ── POST /recruiter/profile ───────────────────────────────────────────────────

@router.post("/profile")
def create_recruiter_profile(
    data: RecruiterProfileCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Create company profile for recruiter (starts as pending_verification).

    Application-level serialization (no schema migration):
      Locks the parent User row via SELECT FOR UPDATE after ending the implicit
      authentication read transaction so cooperating profile-creation requests
      for the same user serialize cleanly. Lock order: User -> RecruiterProfile.

    Limitation:
      Does not replace a durable database UNIQUE(user_id) constraint against
      non-cooperating writers or legacy scripts.
    """
    caller_role = current_user.role
    caller_user_id = current_user.user_id
    if caller_role != "recruiter":
        raise HTTPException(status_code=403, detail="Only recruiters allowed.")

    db.rollback()

    locked_user = (
        db.query(User)
        .filter(User.user_id == caller_user_id)
        .with_for_update()
        .populate_existing()
        .first()
    )
    if not locked_user:
        db.rollback()
        raise HTTPException(status_code=401, detail="User not found.")
    if locked_user.role != "recruiter":
        db.rollback()
        raise HTTPException(status_code=403, detail="Only recruiters allowed.")

    existing_profiles = (
        db.query(RecruiterProfile)
        .filter(RecruiterProfile.user_id == caller_user_id)
        .all()
    )
    if len(existing_profiles) > 1:
        logger.error(
            "[RECRUITER] Integrity violation: %d recruiter profiles found for user_id=%s.",
            len(existing_profiles),
            caller_user_id,
        )
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Multiple recruiter profiles exist for this account. Contact platform support.",
        )
    if len(existing_profiles) == 1:
        db.rollback()
        raise HTTPException(status_code=400, detail="Profile already exists. Use PUT to update.")

    new_profile = RecruiterProfile(
        user_id=caller_user_id,
        company_name=data.company_name,
        company_email=str(data.company_email),
        company_size=data.company_size,
        verification_status=0
    )
    try:
        db.add(new_profile)
        db.flush()
        serialized = _serialize_recruiter_profile(new_profile)
        response_body = {
            "success": True,
            "message": "Company profile submitted for admin verification.",
            "data": serialized,
        }
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.error("[RECRUITER] Failed to create profile for user_id=%s (%s).", caller_user_id, type(exc).__name__)
        raise HTTPException(status_code=500, detail="Failed to create company profile.")

    return response_body


# ── PUT /recruiter/profile ────────────────────────────────────────────────────

@router.put("/profile")
def update_recruiter_profile(
    data: RecruiterProfileUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Update company profile with verification-reset semantics:
      - Omitted fields remain unchanged; explicit null is rejected for
        required fields (company_name, company_email) and clears company_size.
      - Material changes (company_name or company_email) reset an approved (1)
        or rejected (2) profile back to pending_verification (0) for admin review.
      - Company-size-only changes preserve existing verification_status.
      - No-op submissions never reset verification_status.
      - Existing job approval statuses are never silently altered.
    """
    caller_role = current_user.role
    caller_user_id = current_user.user_id
    if caller_role != "recruiter":
        raise HTTPException(status_code=403, detail="Only recruiters allowed.")

    fields_set = data.model_fields_set
    if "company_name" in fields_set and data.company_name is None:
        raise HTTPException(status_code=400, detail="company_name cannot be null.")
    if "company_email" in fields_set and data.company_email is None:
        raise HTTPException(status_code=400, detail="company_email cannot be null.")

    # End pre-lock read snapshot before acquiring RecruiterProfile row lock so
    # updates serialize cleanly with admin approval/rejection and POST /jobs/.
    db.rollback()

    profiles = (
        db.query(RecruiterProfile)
        .filter(RecruiterProfile.user_id == caller_user_id)
        .with_for_update()
        .populate_existing()
        .all()
    )
    if len(profiles) > 1:
        logger.error(
            "[RECRUITER] Integrity violation: %d recruiter profiles found for user_id=%s.",
            len(profiles),
            caller_user_id,
        )
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Multiple recruiter profiles exist for this account. Contact platform support.",
        )
    if not profiles:
        db.rollback()
        raise HTTPException(status_code=404, detail="Profile not found.")
    profile = profiles[0]

    old_name = (profile.company_name or "").strip()
    old_email = (profile.company_email or "").strip().lower()
    old_size = (profile.company_size or "").strip() or None

    new_name = data.company_name if "company_name" in fields_set else old_name
    new_email = str(data.company_email) if "company_email" in fields_set else old_email
    new_size = data.company_size if "company_size" in fields_set else old_size

    material_changed = (new_name != old_name) or (new_email != old_email)
    size_changed = new_size != old_size

    if not material_changed and not size_changed:
        db.rollback()
        return {
            "success": True,
            "message": "No profile changes detected.",
            "data": _serialize_recruiter_profile(profile),
        }

    previous_status = profile.verification_status
    verification_reset = False

    profile.company_name = new_name
    profile.company_email = new_email
    profile.company_size = new_size

    if material_changed and previous_status in (1, 2):
        profile.verification_status = 0
        verification_reset = True

    if verification_reset and previous_status == 1:
        msg = "Profile updated. Material company changes require admin re-verification."
    elif verification_reset and previous_status == 2:
        msg = "Profile updated and resubmitted for admin verification."
    else:
        msg = "Profile updated successfully."

    response_body = {
        "success": True,
        "message": msg,
        "data": _serialize_recruiter_profile(profile),
    }

    try:
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.error("[RECRUITER] Failed to update profile for user_id=%s (%s).", caller_user_id, type(exc).__name__)
        raise HTTPException(status_code=500, detail="Failed to update company profile.")

    return response_body


# ── GET /recruiter/jobs ───────────────────────────────────────────────────────

@router.get("/jobs")
def get_recruiter_jobs(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Return all jobs posted by this recruiter with batched, deterministic metrics.

    Metric semantics:
      - `total_applicants`: all applications submitted to the job.
      - `ats_passed_applicants`: eligibility_status == 1 AND ats_score >= ATS_SCORE_THRESHOLD
        (matches GET /recruiter/applicants/{job_id}?filter=all_passed).
      - `qualified_applicants`: ATS passed AND latest exam result status == 'pass'
        (matches GET /recruiter/applicants/{job_id}?filter=qualified).
    """
    if current_user.role != "recruiter":
        raise HTTPException(status_code=403, detail="Only recruiters allowed.")

    recruiter_profile = db.query(RecruiterProfile).filter(
        RecruiterProfile.user_id == current_user.user_id
    ).first()
    if not recruiter_profile:
        return {"success": True, "data": []}

    jobs = (
        db.query(Job)
        .filter(Job.recruiter_id == recruiter_profile.recruiter_id)
        .order_by(Job.created_at.desc(), Job.job_id.desc())
        .all()
    )
    if not jobs:
        return {"success": True, "data": []}

    job_ids = [j.job_id for j in jobs]
    applications = db.query(Application).filter(Application.job_id.in_(job_ids)).all()
    sessions_by_app, results_by_exam, _ = load_latest_application_records(
        db, [a.application_id for a in applications]
    )

    total_by_job: dict[int, int] = {jid: 0 for jid in job_ids}
    ats_passed_by_job: dict[int, int] = {jid: 0 for jid in job_ids}
    qualified_by_job: dict[int, int] = {jid: 0 for jid in job_ids}

    for app in applications:
        total_by_job[app.job_id] += 1
        ats_passed = (
            app.eligibility_status == 1
            and app.ats_score is not None
            and app.ats_score >= ATS_SCORE_THRESHOLD
        )
        if ats_passed:
            ats_passed_by_job[app.job_id] += 1
            exam_session = sessions_by_app.get(app.application_id)
            exam_result = results_by_exam.get(exam_session.exam_id) if exam_session else None
            if exam_result is not None and exam_result.status == "pass":
                qualified_by_job[app.job_id] += 1

    status_map = {0: "Pending Approval", 1: "Approved", 2: "Rejected", 3: "Closed"}

    result = [
        {
            "job_id": job.job_id,
            "title": job.title,
            "status": status_map.get(job.status, "Unknown"),
            "total_applicants": total_by_job[job.job_id],
            "ats_passed_applicants": ats_passed_by_job[job.job_id],
            "qualified_applicants": qualified_by_job[job.job_id],
            "location": job.location,
            "job_type": job.job_type,
            "last_date": str(job.last_date) if job.last_date else None,
            "created_at": str(job.created_at) if job.created_at else None,
        }
        for job in jobs
    ]

    return {"success": True, "data": result}


@router.put("/jobs/{job_id}/close")
def close_recruiter_job(
    job_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Close an approved job posting owned by the authenticated recruiter.

    Only Approved (1) -> Closed (3) transitions are permitted. Serializes with
    concurrent POST /applicant/apply/{job_id} via FOR UPDATE on the Job row.
    Preserves historical applications and ongoing candidate workflows.

    Audit limitation: AuditLog requires an application_id foreign key, so
    job-level closures do not fabricate application-level audit rows.
    """
    if current_user.role != "recruiter":
        raise HTTPException(status_code=403, detail="Only recruiters can close jobs.")

    recruiter_profile = db.query(RecruiterProfile).filter(
        RecruiterProfile.user_id == current_user.user_id
    ).first()
    if not recruiter_profile:
        raise HTTPException(status_code=404, detail="Recruiter profile not found.")
    recruiter_id = recruiter_profile.recruiter_id

    db.rollback()
    job = (
        db.query(Job)
        .filter(Job.job_id == job_id)
        .with_for_update()
        .populate_existing()
        .first()
    )
    if not job:
        db.rollback()
        raise HTTPException(status_code=404, detail="Job not found.")
    if job.recruiter_id != recruiter_id:
        db.rollback()
        raise HTTPException(status_code=403, detail="This job does not belong to your account.")
    if job.status == 3:
        db.rollback()
        raise HTTPException(status_code=409, detail="Job is already closed.")
    if job.status != 1:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Only approved job postings can be closed.",
        )

    job.status = 3
    try:
        db.commit()
    except Exception:
        db.rollback()
        logger.error("[RECRUITER] Failed to close job_id=%d", job_id)
        raise HTTPException(status_code=500, detail="Failed to close job posting.")

    return {
        "success": True,
        "message": "Job closed. Existing applications and ongoing workflows are preserved.",
        "data": {"job_id": job_id, "status": "Closed"},
    }


@router.get("/applications/{application_id}/resume")
def download_candidate_resume(
    application_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Authorized attachment download of a candidate's PDF resume.
    Restricted strictly to recruiters who own the job applied to.
    """
    if current_user.role != "recruiter":
        raise HTTPException(status_code=403, detail="Only recruiters can download candidate resumes.")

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
        Job.recruiter_id == recruiter_profile.recruiter_id,
    ).first()
    if not job:
        raise HTTPException(status_code=403, detail="This application does not belong to your job posting.")

    applicant_profile = db.query(ApplicantProfile).filter(
        ApplicantProfile.applicant_id == application.applicant_id
    ).first()
    if not applicant_profile or not applicant_profile.resume_path:
        raise HTTPException(status_code=404, detail="No resume is on file for this candidate.")

    from app.config import ats_config
    from app.utils.file_validation import build_safe_resume_download_response
    return build_safe_resume_download_response(
        resume_path=applicant_profile.resume_path,
        storage_dir=ats_config.RESUME_STORAGE_DIR,
        download_filename=f"application_{application_id}_resume.pdf",
    )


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

    # ── Fetch all applications for this job deterministically ─────────────────
    all_applications = (
        db.query(Application)
        .filter(Application.job_id == job_id)
        .order_by(Application.applied_at.desc(), Application.application_id.desc())
        .all()
    )

    sessions_by_app, results_by_exam, latest_interviews_by_app = load_latest_application_records(
        db, [app.application_id for app in all_applications]
    )

    applicant_ids = list({a.applicant_id for a in all_applications if a.applicant_id is not None})
    profiles_by_id = (
        {
            p.applicant_id: p
            for p in db.query(ApplicantProfile).filter(ApplicantProfile.applicant_id.in_(applicant_ids)).all()
        }
        if applicant_ids
        else {}
    )
    user_ids = list({p.user_id for p in profiles_by_id.values() if p.user_id is not None})
    users_by_id = (
        {
            u.user_id: u
            for u in db.query(User).filter(User.user_id.in_(user_ids)).all()
        }
        if user_ids
        else {}
    )

    exam_ids = list({s.exam_id for s in sessions_by_app.values()})
    latest_coding_by_exam_user: dict[tuple[int, int], CodingSubmission] = {}
    coding_count_by_exam_user: dict[tuple[int, int], int] = {}
    if exam_ids:
        # Deterministic ordering: highest (question_number, id) per (exam_id, user_id).
        # NULL question_number sorts first when coerced via (question_number or 0).
        coding_rows = (
            db.query(CodingSubmission)
            .filter(CodingSubmission.exam_id.in_(exam_ids))
            .order_by(CodingSubmission.id.asc())
            .all()
        )
        coding_rows.sort(key=lambda row: (row.exam_id or 0, row.question_number or 0, row.id))
        for row in coding_rows:
            key = (row.exam_id, row.user_id)
            coding_count_by_exam_user[key] = coding_count_by_exam_user.get(key, 0) + 1
            latest_coding_by_exam_user[key] = row

    result_list = []

    for app in all_applications:
        # ── Collect pipeline data ─────────────────────────────────────────────
        ats_passed = (
            app.eligibility_status == 1
            and app.ats_score is not None
            and app.ats_score >= ATS_SCORE_THRESHOLD
        )

        exam_session = sessions_by_app.get(app.application_id)
        exam_result = results_by_exam.get(exam_session.exam_id) if exam_session else None

        exam_percentage = exam_result.percentage if exam_result else None
        exam_passed = (exam_result.status == "pass") if exam_result else False
        exam_status = exam_result.status if exam_result else None

        applicant_profile = profiles_by_id.get(app.applicant_id)
        applicant_user = users_by_id.get(applicant_profile.user_id) if applicant_profile else None

        coding_sub = None
        coding_submissions_count = 0
        if exam_session and applicant_profile and applicant_profile.user_id is not None:
            coding_key = (exam_session.exam_id, applicant_profile.user_id)
            coding_sub = latest_coding_by_exam_user.get(coding_key)
            coding_submissions_count = coding_count_by_exam_user.get(coding_key, 0)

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
            include = True
        elif filter == "all_passed":
            include = ats_passed
        elif filter == "qualified":
            include = ats_passed and exam_passed
        elif filter == "shortlisted":
            include = shortlisted
        elif filter == "interview":
            include = interview_scheduled

        if not include:
            continue

        coding_status_val = None
        coding_score_val = None
        coding_passed_val = None
        coding_total_val = None
        if coding_sub is not None:
            raw_cs = (
                coding_sub.status.value
                if hasattr(coding_sub.status, "value")
                else str(coding_sub.status)
            ) if coding_sub.status is not None else None
            if raw_cs in ("error", "evaluating"):
                # Unavailable/incomplete evaluations must not surface as failure,
                # verified success, or a meaningful numeric grade.
                coding_status_val = raw_cs
                coding_score_val = None
                coding_passed_val = None
                coding_total_val = None
            elif (
                coding_sub.passed_tests is None
                or coding_sub.total_tests is None
                or coding_sub.total_tests <= 0
                or coding_sub.score is None
            ):
                # Historical/unverified rows lacking test-count evidence cannot be
                # presented as verified test correctness.
                coding_status_val = "unavailable"
                coding_score_val = None
                coding_passed_val = None
                coding_total_val = None
            else:
                expected_pct = round((coding_sub.passed_tests / coding_sub.total_tests) * 100.0, 2)
                if abs(float(coding_sub.score) - expected_pct) > 0.1:
                    # Do not reinterpret inconsistent/penalized legacy scores as test correctness.
                    coding_status_val = "unavailable"
                    coding_score_val = None
                    coding_passed_val = None
                    coding_total_val = None
                else:
                    coding_status_val = raw_cs
                    coding_score_val = round(float(coding_sub.score), 1)
                    coding_passed_val = coding_sub.passed_tests
                    coding_total_val = coding_sub.total_tests

        result_list.append({
            "application_id": app.application_id,
            "applicant_name": applicant_user.name if applicant_user else "Unknown",
            "email": applicant_user.email if applicant_user else None,
            # Preserve genuine numeric 0.0; distinguish missing (None) vs evaluated (0.0)
            "ats_score": round(float(app.ats_score), 1) if app.ats_score is not None else None,
            "eligibility_status": app.eligibility_status,
            "ats_passed": ats_passed,
            "exam_percentage": (
                round(float(exam_percentage), 1) if exam_percentage is not None else None
            ),
            "exam_passed": exam_passed,
            "exam_status": exam_status,
            "shortlisted": shortlisted,
            "pipeline_stage": pipeline_stage,
            "latest_interview_id": interview.interview_id if interview else None,
            "interview_scheduled": interview_scheduled,
            "interview_status": interview.status if interview else None,
            "interview_link": interview.meeting_link if interview else None,
            "interview_time": str(interview.scheduled_time) if interview else None,
            # Canonical outcome across Interview / ExamResult / Application
            "interview_decision": effective_decision,
            "recruiter_decision": app.recruiter_decision,
            # Never expose raw server filesystem resume paths
            "resume_path": None,
            "has_resume": bool(applicant_profile and applicant_profile.resume_path),
            "applied_at": str(app.applied_at) if app.applied_at else None,

            # Privacy boundary: unsupported behavioral, LLM, blended, and derived rank
            # fields are withheld at the backend boundary (nullable keys preserved for compatibility).
            "final_score": None,
            "efficiency_score": None,
            "quality_score": None,
            "ai_score": None,
            "behavior_score": None,
            "ai_review_summary": None,
            "rank": None,

            # Transparent, job-relevant coding test-case evidence (no hidden test inputs/outputs)
            "test_case_score": coding_score_val,
            "coding_passed_tests": coding_passed_val,
            "coding_total_tests": coding_total_val,
            "coding_status": coding_status_val,
            "coding_submissions_count": coding_submissions_count,
        })

    _, tz_label = get_authoritative_db_timezone(db)

    return {
        "success": True,
        "data": {
            "job_id": job_id,
            "job_title": job.title,
            "filter_applied": filter,
            "ats_threshold": ATS_SCORE_THRESHOLD,
            "exam_pass_threshold": EXAM_PASS_THRESHOLD,
            "interview_timezone": tz_label,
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
    """
    Recruiter makes a pre-interview decision: 'interview' or 'reject'.

    Strict first-writer-wins policy:
      - Returns HTTP 409 for any existing terminal decision (selected/rejected/reject).
      - Returns HTTP 409 when an existing 'interview' invitation would be overwritten
        by 'reject' or repeated by 'interview' (prevents duplicate audit logs).
        An explicit cancellation/withdrawal workflow requires separate approval.
      - Returns HTTP 409 when an active scheduled or completed interview exists.
      - Historical cancelled interviews with recruiter_decision=None remain eligible.
    """
    caller_role = current_user.role
    caller_user_id = current_user.user_id
    if caller_role != "recruiter":
        raise HTTPException(status_code=403, detail="Only recruiters can make decisions.")

    valid_decisions = ["interview", "reject"]
    if payload.decision not in valid_decisions:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid decision. Must be one of: {valid_decisions}."
        )

    # End the implicit read transaction started by get_current_user() so
    # canonical locking reads never sit behind a stale pre-lock snapshot.
    db.rollback()

    recruiter_profile = db.query(RecruiterProfile).filter(
        RecruiterProfile.user_id == caller_user_id
    ).first()
    if not recruiter_profile:
        db.rollback()
        raise HTTPException(status_code=404, detail="Recruiter profile not found.")
    recruiter_id = recruiter_profile.recruiter_id

    locked_app = lock_application_for_update(db, application_id)
    if not locked_app:
        db.rollback()
        raise HTTPException(status_code=404, detail="Application not found.")

    job = db.query(Job).filter(
        Job.job_id == locked_app.job_id,
        Job.recruiter_id == recruiter_id
    ).first()
    if not job:
        db.rollback()
        raise HTTPException(
            status_code=403,
            detail="This application does not belong to your job posting."
        )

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
    if latest_interview is not None and latest_interview.status == "scheduled":
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Cannot change pre-interview decision while an interview is scheduled. Record the interview result instead."
        )
    if latest_interview is not None and latest_interview.status == "completed":
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Cannot change pre-interview decision for a completed interview."
        )
    if locked_app.recruiter_decision == "interview":
        db.rollback()
        if payload.decision == "interview":
            raise HTTPException(
                status_code=409,
                detail="Interview invitation decision has already been recorded for this application."
            )
        raise HTTPException(
            status_code=409,
            detail="Cannot overwrite an existing interview invitation with a rejection. Explicit cancellation is required."
        )

    locked_app.recruiter_decision = payload.decision

    audit = AuditLog(
        application_id=application_id,
        decision=f"recruiter_{payload.decision}",
        reason=f"Actor user_id={caller_user_id}, recruiter decision: {payload.decision}.",
        timestamp=datetime.utcnow(),
    )
    db.add(audit)

    response_body = {
        "success": True,
        "message": f"Decision '{payload.decision}' recorded for application {application_id}.",
        "data": {
            "application_id": application_id,
            "decision": payload.decision,
        }
    }

    try:
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.error("[RECRUITER] Failed to commit decision for application_id=%s (%s).", application_id, type(exc).__name__)
        raise HTTPException(status_code=500, detail="Failed to record recruiter decision.")

    return response_body


# ── POST /recruiter/interview/schedule [NEW] ─────────────────────────────────

@router.post("/interview/schedule")
def schedule_interview_explicit(
    payload: RecruiterScheduleRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    caller_role = current_user.role
    caller_user_id = current_user.user_id
    target_application_id = payload.application_id
    target_scheduled_time = payload.scheduled_time
    target_notes = payload.notes

    if caller_role != "recruiter":
        raise HTTPException(status_code=403, detail="Only recruiters can schedule interviews.")

    scheduled_dt = parse_strict_naive_scheduled_time(target_scheduled_time)
    tz_label = ensure_scheduled_time_is_future(scheduled_dt, db)
    formatted_scheduled_time = format_naive_minute(scheduled_dt)

    recruiter_profile = db.query(RecruiterProfile).filter(
        RecruiterProfile.user_id == caller_user_id
    ).first()
    if not recruiter_profile:
        raise HTTPException(status_code=404, detail="Recruiter profile not found.")
    pre_recruiter_id = recruiter_profile.recruiter_id

    application = db.query(Application).filter(
        Application.application_id == target_application_id
    ).first()
    if not application:
        raise HTTPException(status_code=404, detail="Application not found.")

    job = db.query(Job).filter(
        Job.job_id == application.job_id,
        Job.recruiter_id == pre_recruiter_id,
    ).first()
    if not job:
        raise HTTPException(status_code=403, detail="This application does not belong to your job posting.")

    # Fast pre-check before question generation (no lock held)
    pre_sessions, pre_results, pre_interviews = load_latest_application_records(db, [target_application_id])
    pre_session = pre_sessions.get(target_application_id)
    pre_result = pre_results.get(pre_session.exam_id) if pre_session else None
    pre_latest_iv = pre_interviews.get(target_application_id)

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
            Interview.application_id == target_application_id,
            Interview.status == "scheduled",
        )
        .first()
    )
    if existing:
        raise HTTPException(status_code=409, detail="Interview already scheduled.")

    meeting_link = generate_meeting_link(target_application_id)
    applicant_profile = db.query(ApplicantProfile).filter(
        ApplicantProfile.applicant_id == application.applicant_id
    ).first()
    questions_list = generate_interview_questions(
        job, applicant_profile, application_id=target_application_id
    )
    questions_json = json.dumps(questions_list)
    questions_count = len(questions_list)

    # End pre-lock read transaction so zero stale ORM objects remain across locking
    db.rollback()

    auth_recruiter = db.query(RecruiterProfile).filter(
        RecruiterProfile.user_id == caller_user_id
    ).first()
    if not auth_recruiter:
        db.rollback()
        raise HTTPException(status_code=404, detail="Recruiter profile not found.")
    auth_recruiter_id = auth_recruiter.recruiter_id

    locked_app = lock_application_for_update(db, target_application_id)
    if not locked_app:
        db.rollback()
        raise HTTPException(status_code=404, detail="Application not found.")

    owned_job = db.query(Job).filter(
        Job.job_id == locked_app.job_id,
        Job.recruiter_id == auth_recruiter_id,
    ).first()
    if not owned_job:
        db.rollback()
        raise HTTPException(status_code=403, detail="This application does not belong to your job posting.")
    locked_applicant_id = locked_app.applicant_id

    sessions_by_app, results_by_exam, latest_interviews_by_app = (
        load_latest_application_records(db, [target_application_id], for_update=True)
    )
    exam_session = sessions_by_app.get(target_application_id)
    exam_result = results_by_exam.get(exam_session.exam_id) if exam_session else None
    latest_iv = latest_interviews_by_app.get(target_application_id)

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
            Interview.application_id == target_application_id,
            Interview.status == "scheduled",
        )
        .with_for_update()
        .populate_existing()
        .first()
    )
    if existing_locked:
        db.rollback()
        raise HTTPException(status_code=409, detail="Interview already scheduled.")

    interview = Interview(
        application_id=target_application_id,
        meeting_link=meeting_link,
        scheduled_time=scheduled_dt,
        status="scheduled",
        interview_questions=questions_json,
        decision="pending",
        notes=target_notes,
    )
    db.add(interview)
    if locked_app.recruiter_decision != "interview":
        locked_app.recruiter_decision = "interview"

    ap_user_row = (
        db.query(ApplicantProfile.user_id)
        .filter(ApplicantProfile.applicant_id == locked_applicant_id)
        .first()
    )
    ap_user_id = int(ap_user_row[0]) if ap_user_row and ap_user_row[0] else None

    audit = AuditLog(
        application_id=target_application_id,
        decision="interview_scheduled",
        reason=(
            f"Actor user_id={caller_user_id}, meeting={meeting_link}, "
            f"time={formatted_scheduled_time} ({tz_label}), questions={questions_count}"
        ),
        timestamp=datetime.utcnow(),
    )
    db.add(audit)

    response_body = {
        "success": True,
        "message": "Interview scheduled successfully.",
        "data": {
            "application_id": target_application_id,
            "meeting_link": meeting_link,
            "scheduled_time": formatted_scheduled_time,
        }
    }

    try:
        db.flush()
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.error("[RECRUITER] Failed to commit scheduled interview for application_id=%s (%s).", target_application_id, type(exc).__name__)
        raise HTTPException(status_code=500, detail="Failed to schedule interview.")

    if ap_user_id:
        try:
            create_notification(
                ap_user_id,
                f"Your interview has been scheduled for {formatted_scheduled_time} ({tz_label}). Meeting Link: {meeting_link}",
                db,
            )
        except Exception as exc:
            logger.warning("[RECRUITER] Post-commit notification error for application_id=%s (%s).", target_application_id, type(exc).__name__)

    return response_body


# ── GET /recruiter/interviews [NEW] ──────────────────────────────────────────

@router.get("/interviews")
def get_recruiter_interviews(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Return all recruiter interviews (including historical records) in deterministic order."""
    if current_user.role != "recruiter":
        raise HTTPException(status_code=403, detail="Only recruiters allowed.")

    recruiter_profile = db.query(RecruiterProfile).filter(RecruiterProfile.user_id == current_user.user_id).first()
    if not recruiter_profile:
        return {"success": True, "data": []}

    jobs = db.query(Job).filter(Job.recruiter_id == recruiter_profile.recruiter_id).all()
    if not jobs:
        return {"success": True, "data": []}
    jobs_by_id = {j.job_id: j for j in jobs}

    applications = db.query(Application).filter(Application.job_id.in_(list(jobs_by_id.keys()))).all()
    if not applications:
        return {"success": True, "data": []}
    app_dict = {a.application_id: a for a in applications}

    applicant_ids = list({a.applicant_id for a in applications if a.applicant_id is not None})
    profiles_by_id = (
        {
            p.applicant_id: p
            for p in db.query(ApplicantProfile).filter(ApplicantProfile.applicant_id.in_(applicant_ids)).all()
        }
        if applicant_ids
        else {}
    )
    user_ids = list({p.user_id for p in profiles_by_id.values() if p.user_id is not None})
    users_by_id = (
        {
            u.user_id: u
            for u in db.query(User).filter(User.user_id.in_(user_ids)).all()
        }
        if user_ids
        else {}
    )

    interviews = (
        db.query(Interview)
        .filter(Interview.application_id.in_(list(app_dict.keys())))
        .order_by(
            Interview.scheduled_time.desc(),
            Interview.created_at.desc(),
            Interview.interview_id.desc(),
        )
        .all()
    )

    result = []
    for iv in interviews:
        app = app_dict[iv.application_id]
        job = jobs_by_id.get(app.job_id)
        ap_profile = profiles_by_id.get(app.applicant_id)
        ap_user = users_by_id.get(ap_profile.user_id) if ap_profile else None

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
    caller_role = current_user.role
    caller_user_id = current_user.user_id
    target_application_id = payload.application_id
    target_decision = payload.decision
    target_feedback = payload.feedback

    if caller_role != "recruiter":
        raise HTTPException(status_code=403, detail="Only recruiters allowed.")

    if target_decision not in ("selected", "rejected"):
        raise HTTPException(
            status_code=400,
            detail="Invalid decision. Must be 'selected' or 'rejected'.",
        )

    db.rollback()

    recruiter_profile = db.query(RecruiterProfile).filter(
        RecruiterProfile.user_id == caller_user_id
    ).first()
    if not recruiter_profile:
        db.rollback()
        raise HTTPException(status_code=404, detail="Recruiter profile not found.")
    recruiter_id = recruiter_profile.recruiter_id

    locked_app = lock_application_for_update(db, target_application_id)
    if not locked_app:
        db.rollback()
        raise HTTPException(status_code=404, detail="Application not found.")

    job = db.query(Job).filter(
        Job.job_id == locked_app.job_id,
        Job.recruiter_id == recruiter_id,
    ).first()
    if not job:
        db.rollback()
        raise HTTPException(status_code=403, detail="Application not owned by recruiter.")
    locked_applicant_id = locked_app.applicant_id

    sessions_by_app, results_by_exam, latest_interviews_by_app = (
        load_latest_application_records(db, [target_application_id], for_update=True)
    )
    interview = latest_interviews_by_app.get(target_application_id)
    if not interview:
        db.rollback()
        raise HTTPException(status_code=404, detail="Interview not found.")
    if interview.status == "cancelled":
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Cannot record a result for a cancelled interview.",
        )

    exam_session = sessions_by_app.get(target_application_id)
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

    try:
        tz_label = ensure_interview_time_elapsed(interview.scheduled_time, db)
    except HTTPException:
        db.rollback()
        raise

    ap_user_row = (
        db.query(ApplicantProfile.user_id)
        .filter(ApplicantProfile.applicant_id == locked_applicant_id)
        .first()
    )
    ap_user_id = int(ap_user_row[0]) if ap_user_row and ap_user_row[0] else None

    interview.decision = target_decision
    interview.status = "completed"
    if target_feedback:
        interview.feedback = target_feedback

    locked_app.recruiter_decision = target_decision

    if exam_result is not None:
        exam_result.interview_decision = target_decision

    audit = AuditLog(
        application_id=target_application_id,
        decision=f"interview_{target_decision}",
        reason=f"Actor user_id={caller_user_id}, interview_id={interview.interview_id}, final decision: {target_decision} ({tz_label}).",
        timestamp=datetime.utcnow(),
    )
    db.add(audit)

    response_body = {
        "success": True,
        "message": "Interview result saved.",
        "data": {
            "application_id": target_application_id,
            "status": "completed",
            "decision": target_decision,
        }
    }

    try:
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.error("[RECRUITER] Failed to commit interview result for application_id=%s (%s).", target_application_id, type(exc).__name__)
        raise HTTPException(status_code=500, detail="Failed to save interview result.")

    if ap_user_id:
        msg = f"Your interview result is out: {target_decision.upper()}"
        try:
            create_notification(ap_user_id, msg, db)
        except Exception as exc:
            logger.warning("[RECRUITER] Post-commit notification error for application_id=%s (%s).", target_application_id, type(exc).__name__)

    return response_body


# ── POST /recruiter/interview/reschedule [NEW] ───────────────────────────────

@router.post("/interview/reschedule")
def reschedule_interview_explicit(
    payload: RecruiterRescheduleRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Reschedule the authoritative latest scheduled interview with explicit identity
    and timestamp freshness checks (no legacy bypass).

    Limitation (no schema version column migration in Step 7C-1.1):
      Timestamp freshness detects concurrent edits to a different scheduled time,
      but cannot detect A -> B -> A reversions to identical minutes.
    """
    caller_role = current_user.role
    caller_user_id = current_user.user_id
    target_application_id = payload.application_id
    expected_interview_id = payload.expected_interview_id
    expected_scheduled_time = payload.expected_scheduled_time
    target_scheduled_time = payload.scheduled_time

    if caller_role != "recruiter":
        raise HTTPException(status_code=403, detail="Only recruiters allowed.")
    if target_application_id <= 0 or expected_interview_id <= 0:
        raise HTTPException(status_code=400, detail="Invalid application or interview identifier.")

    expected_dt = parse_strict_naive_scheduled_time(
        expected_scheduled_time, field_label="expected_scheduled_time"
    )
    scheduled_dt = parse_strict_naive_scheduled_time(
        target_scheduled_time, field_label="scheduled_time"
    )
    tz_label = ensure_scheduled_time_is_future(scheduled_dt, db)
    expected_minute_str = format_naive_minute(expected_dt)
    new_minute_str = format_naive_minute(scheduled_dt)

    if new_minute_str == expected_minute_str:
        raise HTTPException(
            status_code=400,
            detail="New scheduled_time must differ from the current scheduled time.",
        )

    db.rollback()

    recruiter_profile = db.query(RecruiterProfile).filter(
        RecruiterProfile.user_id == caller_user_id
    ).first()
    if not recruiter_profile:
        db.rollback()
        raise HTTPException(status_code=404, detail="Recruiter profile not found.")
    recruiter_id = recruiter_profile.recruiter_id

    locked_app = lock_application_for_update(db, target_application_id)
    if not locked_app:
        db.rollback()
        raise HTTPException(status_code=404, detail="Application not found.")

    job = db.query(Job).filter(
        Job.job_id == locked_app.job_id,
        Job.recruiter_id == recruiter_id,
    ).first()
    if not job:
        db.rollback()
        raise HTTPException(status_code=403, detail="Not authorized.")
    locked_applicant_id = locked_app.applicant_id

    sessions_by_app, results_by_exam, latest_interviews_by_app = (
        load_latest_application_records(db, [target_application_id], for_update=True)
    )
    interview = latest_interviews_by_app.get(target_application_id)
    if not interview:
        db.rollback()
        raise HTTPException(status_code=404, detail="Interview not found.")
    if interview.interview_id != expected_interview_id:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="The active interview for this application has changed. Refresh and review before rescheduling.",
        )
    if interview.status in ("cancelled", "completed"):
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail=f"Cannot reschedule an interview with status '{interview.status}'.",
        )

    exam_session = sessions_by_app.get(target_application_id)
    exam_result = results_by_exam.get(exam_session.exam_id) if exam_session else None
    if has_recorded_final_decision(locked_app, exam_result, interview):
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Cannot reschedule an interview after a final decision has been recorded.",
        )

    current_minute_str = format_naive_minute(interview.scheduled_time)
    if current_minute_str != expected_minute_str:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="This interview's scheduled time changed since you loaded it. Refresh and review before rescheduling.",
        )
    if current_minute_str == new_minute_str:
        db.rollback()
        raise HTTPException(
            status_code=400,
            detail="New scheduled_time must differ from the current scheduled time.",
        )

    ap_user_row = (
        db.query(ApplicantProfile.user_id)
        .filter(ApplicantProfile.applicant_id == locked_applicant_id)
        .first()
    )
    ap_user_id = int(ap_user_row[0]) if ap_user_row and ap_user_row[0] else None

    meeting_link = interview.meeting_link
    target_interview_id = int(interview.interview_id)
    interview.scheduled_time = scheduled_dt

    audit = AuditLog(
        application_id=target_application_id,
        decision="interview_rescheduled",
        reason=(
            f"Actor user_id={caller_user_id}, interview_id={target_interview_id}, "
            f"from={current_minute_str}, to={new_minute_str} ({tz_label})"
        ),
        timestamp=datetime.utcnow(),
    )
    db.add(audit)

    response_body = {
        "success": True,
        "message": "Interview rescheduled.",
        "data": {
            "application_id": target_application_id,
            "interview_id": target_interview_id,
            "scheduled_time": new_minute_str,
        }
    }

    try:
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.error("[RECRUITER] Failed to commit reschedule for application_id=%s (%s).", target_application_id, type(exc).__name__)
        raise HTTPException(status_code=500, detail="Failed to reschedule interview.")

    if ap_user_id:
        msg = f"Your interview has been rescheduled to {new_minute_str} ({tz_label}). Meeting Link: {meeting_link}"
        try:
            create_notification(ap_user_id, msg, db)
        except Exception as exc:
            logger.warning("[RECRUITER] Post-commit notification error for application_id=%s (%s).", target_application_id, type(exc).__name__)

    return response_body