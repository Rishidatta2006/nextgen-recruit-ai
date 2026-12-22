"""
routes/interview.py
-------------------
Interview module:
  POST /interview/schedule/{application_id}        — recruiter schedules interview + generates questions
  POST /interview/result/{application_id}          — recruiter records final decision (selected/rejected)
  GET  /interview/questions/{application_id}       — recruiter fetches per-candidate questions
  GET  /interview/my-interview/{application_id}    — applicant views their scheduled interview
  GET  /interview/applicant/{applicant_id}         — recruiter: all interviews for one applicant (job-filtered)
"""

import json
import logging
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from datetime import datetime

logger = logging.getLogger(__name__)

from app.database import get_db
from app.models.user import User
from app.models.recruiter import RecruiterProfile
from app.models.job import Job
from app.models.application import Application
from app.models.applicant import ApplicantProfile
from app.models.interview import Interview
from app.models.result import ExamResult
from app.models.exam import ExamSession
from app.models.audit_log import AuditLog
from app.schemas.interview_schema import (
    InterviewScheduleRequest,
    InterviewScheduleResponse,
    InterviewResultRequest,
    InterviewQuestionsResponse,
    RecruiterDecisionRequest,
)
from app.services.interview_service import generate_meeting_link, generate_interview_questions
from app.services.notification_service import create_notification
from app.utils.application_status import (
    has_recorded_final_decision,
    load_latest_application_records,
    lock_application_for_update,
)
from app.utils.interview_time import (
    ensure_interview_time_elapsed,
    ensure_scheduled_time_is_future,
    format_naive_minute,
    parse_strict_naive_scheduled_time,
)
from app.utils.security import get_current_user

router = APIRouter(prefix="/interview", tags=["Interview"])


# ── Helpers ───────────────────────────────────────────────────────────────────

def _get_recruiter_profile(db: Session, current_user: User) -> RecruiterProfile:
    """Get recruiter profile or raise 404."""
    profile = db.query(RecruiterProfile).filter(
        RecruiterProfile.user_id == current_user.user_id
    ).first()
    if not profile:
        raise HTTPException(status_code=404, detail="Recruiter profile not found.")
    return profile


def _verify_application_ownership(
    db: Session, application_id: int, recruiter_id: int
) -> tuple[Application, Job]:
    """
    Ensure the application belongs to one of the recruiter's job postings.
    Returns (application, job) on success.
    """
    application = db.query(Application).filter(
        Application.application_id == application_id
    ).first()
    if not application:
        raise HTTPException(status_code=404, detail="Application not found.")

    job = db.query(Job).filter(
        Job.job_id == application.job_id,
        Job.recruiter_id == recruiter_id
    ).first()
    if not job:
        raise HTTPException(
            status_code=403,
            detail="This application does not belong to your job posting."
        )
    return application, job


# ── POST /interview/schedule/{application_id} ─────────────────────────────────

@router.post("/schedule/{application_id}", response_model=InterviewScheduleResponse)
def schedule_interview(
    application_id: int,
    payload: InterviewScheduleRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Recruiter schedules an interview for a shortlisted applicant.
    - Generates Jitsi meeting link automatically
    - Generates per-candidate, role-specific interview questions and stores them
    - Sends notification to the applicant
    """
    caller_role = current_user.role
    caller_user_id = current_user.user_id
    if caller_role != "recruiter":
        raise HTTPException(status_code=403, detail="Only recruiters can schedule interviews.")

    recruiter_profile = (
        db.query(RecruiterProfile)
        .filter(RecruiterProfile.user_id == caller_user_id)
        .first()
    )
    if not recruiter_profile:
        raise HTTPException(status_code=404, detail="Recruiter profile not found.")
    pre_recruiter_id = recruiter_profile.recruiter_id
    application, job = _verify_application_ownership(
        db, application_id, pre_recruiter_id
    )

    # ── Parse & validate scheduled time strictly (no silent offset stripping) ─
    scheduled_dt = parse_strict_naive_scheduled_time(payload.scheduled_time)
    tz_label = ensure_scheduled_time_is_future(scheduled_dt, db)
    formatted_scheduled_time = format_naive_minute(scheduled_dt)

    # ── Fast pre-check before question generation (no lock held) ──────────────
    pre_session_map, pre_results_map, pre_interviews = load_latest_application_records(db, [application_id])
    pre_session = pre_session_map.get(application_id)
    pre_result = pre_results_map.get(pre_session.exam_id) if pre_session else None
    pre_latest_iv = pre_interviews.get(application_id)

    if has_recorded_final_decision(application, pre_result, pre_latest_iv):
        raise HTTPException(
            status_code=409,
            detail="Cannot schedule an interview for an application with a final decision."
        )
    if pre_latest_iv is not None and pre_latest_iv.status == "completed":
        raise HTTPException(
            status_code=409,
            detail="Cannot reopen a completed interview."
        )
    existing_active = (
        db.query(Interview)
        .filter(
            Interview.application_id == application_id,
            Interview.status == "scheduled",
        )
        .first()
    )
    if existing_active:
        raise HTTPException(
            status_code=409,
            detail=(
                f"Interview already scheduled for application {application_id}. "
                f"Interview ID: {existing_active.interview_id}"
            )
        )

    # ── Generate meeting link & questions (outside row lock) ──────────────────
    meeting_link = generate_meeting_link(application_id)

    applicant_profile = db.query(ApplicantProfile).filter(
        ApplicantProfile.applicant_id == application.applicant_id
    ).first()

    logger.info(
        "[INTERVIEW-ROUTE] GENERATING QUESTIONS — application_id=%d | "
        "applicant_id=%s | job_id=%d | recruiter_id=%d",
        application_id,
        application.applicant_id,
        application.job_id,
        pre_recruiter_id,
    )

    questions_list = generate_interview_questions(
        job, applicant_profile, application_id=application_id
    )
    questions_json = json.dumps(questions_list)
    questions_count = len(questions_list)

    logger.info(
        "[INTERVIEW-ROUTE] QUESTIONS READY — application_id=%d | count=%d",
        application_id, questions_count,
    )

    # ── End pre-lock read transaction (discard all pre-lock ORM objects) ──────
    db.rollback()

    # ── Revalidate profile & ownership and lock in canonical order ────────────
    auth_recruiter = (
        db.query(RecruiterProfile)
        .filter(RecruiterProfile.user_id == caller_user_id)
        .first()
    )
    if not auth_recruiter:
        db.rollback()
        raise HTTPException(status_code=404, detail="Recruiter profile not found.")
    auth_recruiter_id = auth_recruiter.recruiter_id

    locked_app = lock_application_for_update(db, application_id)
    if not locked_app:
        db.rollback()
        raise HTTPException(status_code=404, detail="Application not found.")

    owned_job = (
        db.query(Job)
        .filter(Job.job_id == locked_app.job_id, Job.recruiter_id == auth_recruiter_id)
        .first()
    )
    if not owned_job:
        db.rollback()
        raise HTTPException(
            status_code=403,
            detail="This application does not belong to your job posting."
        )
    locked_applicant_id = locked_app.applicant_id

    sessions_by_app, results_by_exam, latest_interviews_by_app = (
        load_latest_application_records(db, [application_id], for_update=True)
    )
    exam_session = sessions_by_app.get(application_id)
    exam_result = results_by_exam.get(exam_session.exam_id) if exam_session else None
    latest_iv = latest_interviews_by_app.get(application_id)

    if has_recorded_final_decision(locked_app, exam_result, latest_iv):
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Cannot schedule an interview for an application with a final decision."
        )
    if latest_iv is not None and latest_iv.status == "completed":
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Cannot reopen a completed interview."
        )
    active_iv = (
        db.query(Interview)
        .filter(
            Interview.application_id == application_id,
            Interview.status == "scheduled",
        )
        .with_for_update()
        .populate_existing()
        .first()
    )
    if active_iv:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail=(
                f"Interview already scheduled for application {application_id}. "
                f"Interview ID: {active_iv.interview_id}"
            )
        )

    # ── Persist interview, recruiter_decision, and audit atomically ───────────
    interview = Interview(
        application_id=application_id,
        meeting_link=meeting_link,
        scheduled_time=scheduled_dt,
        status="scheduled",
        interview_questions=questions_json,
        decision="pending",
        notes=payload.notes,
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
        application_id=application_id,
        decision="interview_scheduled",
        reason=(
            f"Actor user_id={caller_user_id}, meeting={meeting_link}, "
            f"time={formatted_scheduled_time} ({tz_label}), questions={questions_count}"
        ),
        timestamp=datetime.utcnow(),
    )
    db.add(audit)

    try:
        db.flush()
        created_interview_id = int(interview.interview_id)
        response_obj = InterviewScheduleResponse(
            interview_id=created_interview_id,
            meeting_link=meeting_link,
            scheduled_time=formatted_scheduled_time,
            questions_generated=questions_count,
        )
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.error(
            "[INTERVIEW-ROUTE] Failed to commit scheduled interview for application_id=%d (%s)",
            application_id,
            type(exc).__name__,
        )
        raise HTTPException(status_code=500, detail="Failed to schedule interview.")

    # ── Notify applicant AFTER commit (isolated from primary mutation) ────────
    if ap_user_id:
        try:
            create_notification(
                ap_user_id,
                (
                    f"Your interview has been scheduled for {formatted_scheduled_time} ({tz_label}). "
                    f"Meeting Link: {meeting_link}. Please be prepared!"
                ),
                db,
            )
        except Exception as exc:
            logger.warning(
                "[INTERVIEW-ROUTE] Post-commit notification error for application_id=%d (%s)",
                application_id,
                type(exc).__name__,
            )

    return response_obj


# ── POST /interview/result/{application_id} ───────────────────────────────────

@router.post("/result/{application_id}")
def submit_interview_result(
    application_id: int,
    payload: InterviewResultRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Recruiter records the final result after an interview.
    Valid decisions: 'selected' or 'rejected'
    """
    caller_role = current_user.role
    caller_user_id = current_user.user_id
    if caller_role != "recruiter":
        raise HTTPException(status_code=403, detail="Only recruiters can submit interview results.")

    valid_decisions = ["selected", "rejected"]
    if payload.decision not in valid_decisions:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid decision '{payload.decision}'. Must be one of: {valid_decisions}."
        )

    # ── End pre-lock read transaction before acquiring canonical row locks ────
    db.rollback()

    recruiter_profile = (
        db.query(RecruiterProfile)
        .filter(RecruiterProfile.user_id == caller_user_id)
        .first()
    )
    if not recruiter_profile:
        db.rollback()
        raise HTTPException(status_code=404, detail="Recruiter profile not found.")
    recruiter_id = recruiter_profile.recruiter_id

    locked_app = lock_application_for_update(db, application_id)
    if not locked_app:
        db.rollback()
        raise HTTPException(status_code=404, detail="Application not found.")

    job = (
        db.query(Job)
        .filter(Job.job_id == locked_app.job_id, Job.recruiter_id == recruiter_id)
        .first()
    )
    if not job:
        db.rollback()
        raise HTTPException(
            status_code=403,
            detail="This application does not belong to your job posting."
        )
    locked_applicant_id = locked_app.applicant_id

    sessions_by_app, results_by_exam, latest_interviews_by_app = (
        load_latest_application_records(db, [application_id], for_update=True)
    )
    interview = latest_interviews_by_app.get(application_id)
    if not interview:
        db.rollback()
        raise HTTPException(
            status_code=404,
            detail="No interview found for this application. Schedule an interview first."
        )
    if interview.status == "cancelled":
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Cannot record a result for a cancelled interview."
        )

    exam_session = sessions_by_app.get(application_id)
    exam_result = results_by_exam.get(exam_session.exam_id) if exam_session else None

    if (
        interview.status == "completed"
        or has_recorded_final_decision(locked_app, exam_result, interview)
    ):
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="A final decision has already been recorded for this application or interview."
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

    # ── Update related records + audit log atomically in one transaction ──────
    interview.status = "completed"
    interview.decision = payload.decision
    if payload.notes:
        interview.notes = payload.notes

    locked_app.recruiter_decision = payload.decision

    if exam_result is not None:
        exam_result.interview_decision = payload.decision

    audit = AuditLog(
        application_id=application_id,
        decision=f"interview_{payload.decision}",
        reason=f"Actor user_id={caller_user_id}, interview_id={interview.interview_id}, final decision: {payload.decision} ({tz_label}).",
        timestamp=datetime.utcnow(),
    )
    db.add(audit)

    response_body = {
        "success": True,
        "message": f"Interview result '{payload.decision}' recorded for application {application_id}.",
        "data": {
            "application_id": application_id,
            "decision": payload.decision,
        }
    }

    try:
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.error(
            "[INTERVIEW-ROUTE] Failed to commit interview result for application_id=%d (%s)",
            application_id,
            type(exc).__name__,
        )
        raise HTTPException(status_code=500, detail="Failed to save interview result.")

    # ── Notify applicant AFTER commit (isolated from primary mutation) ────────
    if ap_user_id:
        if payload.decision == "selected":
            msg = (
                "Congratulations! You have been SELECTED for the position. "
                "HR will contact you with the offer details."
            )
        else:
            msg = (
                "Thank you for interviewing with us. "
                "Unfortunately, we will not be moving forward with your application at this time. "
                "We encourage you to apply to other positions."
            )
        try:
            create_notification(ap_user_id, msg, db)
        except Exception as exc:
            logger.warning(
                "[INTERVIEW-ROUTE] Post-commit notification error for application_id=%d (%s)",
                application_id,
                type(exc).__name__,
            )

    return response_body


# ── GET /interview/questions/{application_id} [NEW] ───────────────────────────

@router.get("/questions/{application_id}", response_model=InterviewQuestionsResponse)
def get_interview_questions(
    application_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    [NEW] Recruiter fetches the per-candidate generated interview questions.
    Each candidate gets a unique set tailored to the job's required_skills
    and their own profile skills.
    """
    if current_user.role != "recruiter":
        raise HTTPException(status_code=403, detail="Only recruiters can view interview questions.")

    recruiter_profile = _get_recruiter_profile(db, current_user)
    application, job = _verify_application_ownership(
        db, application_id, recruiter_profile.recruiter_id
    )

    # ── Fetch interview record ────────────────────────────────────────────────
    _, _, latest_interviews_by_app = load_latest_application_records(db, [application_id])
    interview = latest_interviews_by_app.get(application_id)
    if not interview:
        raise HTTPException(
            status_code=404,
            detail="No interview scheduled for this application. Schedule an interview first."
        )

    # ── Parse stored questions ────────────────────────────────────────────────
    try:
        questions = json.loads(interview.interview_questions) if interview.interview_questions else []
    except (json.JSONDecodeError, TypeError):
        questions = []

    # ── Fetch applicant name ──────────────────────────────────────────────────
    applicant_profile = db.query(ApplicantProfile).filter(
        ApplicantProfile.applicant_id == application.applicant_id
    ).first()

    from app.models.user import User as UserModel
    applicant_user = None
    if applicant_profile:
        applicant_user = db.query(UserModel).filter(
            UserModel.user_id == applicant_profile.user_id
        ).first()

    applicant_name = applicant_user.name if applicant_user else "Unknown Applicant"

    return InterviewQuestionsResponse(
        interview_id=interview.interview_id,
        application_id=application_id,
        applicant_name=applicant_name,
        job_title=job.title,
        meeting_link=interview.meeting_link,
        scheduled_time=str(interview.scheduled_time),
        questions=questions,
        notes=interview.notes,
    )


# ── GET /interview/my-interview/{application_id} [NEW] ────────────────────────

@router.get("/my-interview/{application_id}")
def get_my_interview(
    application_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    [NEW] Applicant views their scheduled interview details for a given application.
    Returns meeting link, scheduled time, and interview status.
    """
    if current_user.role != "applicant":
        raise HTTPException(status_code=403, detail="Only applicants can view their interviews.")

    # Verify ownership
    applicant_profile = db.query(ApplicantProfile).filter(
        ApplicantProfile.user_id == current_user.user_id
    ).first()

    application = db.query(Application).filter(
        Application.application_id == application_id
    ).first()

    if not application:
        raise HTTPException(status_code=404, detail="Application not found.")

    if not applicant_profile or applicant_profile.applicant_id != application.applicant_id:
        raise HTTPException(
            status_code=403,
            detail="This application does not belong to your account."
        )

    _, _, latest_interviews_by_app = load_latest_application_records(db, [application_id])
    interview = latest_interviews_by_app.get(application_id)

    if not interview:
        raise HTTPException(
            status_code=404,
            detail="No interview has been scheduled for this application yet."
        )

    job = db.query(Job).filter(Job.job_id == application.job_id).first()

    return {
        "success": True,
        "data": {
            "interview_id": interview.interview_id,
            "application_id": application_id,
            "job_title": job.title if job else "Unknown",
            "meeting_link": interview.meeting_link,
            "scheduled_time": str(interview.scheduled_time),
            "status": interview.status,
        }
    }


# ── GET /interview/applicant/{applicant_id} [BUG 2 FIX] ────────────────────────────

@router.get("/applicant/{applicant_id}")
def get_interviews_for_applicant(
    applicant_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    [BUG 2 FIX] Recruiter fetches ALL scheduled interviews for a specific applicant.

    STRICT FILTER: Only returns interviews for applications belonging to jobs
    posted by THIS recruiter. Recruiters CANNOT see interviews from other
    recruiters' job postings.

    Route: GET /interview/applicant/{applicant_id}

    Returns:
        List of interview records, each containing:
          - interview_id
          - application_id
          - job_id, job_title
          - applicant_id, applicant_name
          - meeting_link, scheduled_time, status
          - questions (list of strings stored at schedule time)
          - notes
    """
    if current_user.role != "recruiter":
        raise HTTPException(status_code=403, detail="Only recruiters can view applicant interviews.")

    recruiter_profile = _get_recruiter_profile(db, current_user)

    logger.info(
        "[INTERVIEW-ROUTE] FETCH INTERVIEWS — applicant_id=%d | "
        "recruiter_id=%d | filtering by recruiter's jobs only",
        applicant_id, recruiter_profile.recruiter_id,
    )

    # ── Fetch ALL applications for this applicant, then filter to recruiter's jobs ──
    # This enforces: recruiter ONLY sees interviews for their own job postings
    applications = db.query(Application).filter(
        Application.applicant_id == applicant_id
    ).all()

    if not applications:
        raise HTTPException(
            status_code=404,
            detail=f"No applications found for applicant_id={applicant_id}."
        )

    # Recruiter's job IDs — only consider applications for these
    recruiter_job_ids = {
        j.job_id for j in db.query(Job).filter(
            Job.recruiter_id == recruiter_profile.recruiter_id
        ).all()
    }

    logger.debug(
        "[INTERVIEW-ROUTE] recruiter_id=%d owns job_ids=%s",
        recruiter_profile.recruiter_id, list(recruiter_job_ids),
    )

    owned_apps = sorted(
        (app for app in applications if app.job_id in recruiter_job_ids),
        key=lambda app: app.application_id,
    )
    _, _, latest_interviews_by_app = load_latest_application_records(
        db, [app.application_id for app in owned_apps]
    )

    jobs_by_id = {
        j.job_id: j
        for j in db.query(Job).filter(Job.job_id.in_(list({a.job_id for a in owned_apps}))).all()
    } if owned_apps else {}

    results = []
    for app in owned_apps:
        interview = latest_interviews_by_app.get(app.application_id)

        if interview:
            job = jobs_by_id.get(app.job_id)

            # Parse stored questions (never re-generated)
            try:
                questions = json.loads(interview.interview_questions) if interview.interview_questions else []
            except (json.JSONDecodeError, TypeError):
                questions = []

            results.append({
                "interview_id":    interview.interview_id,
                "application_id":  app.application_id,
                "job_id":          app.job_id,
                "job_title":       job.title if job else "Unknown",
                "applicant_id":    applicant_id,
                "meeting_link":    interview.meeting_link,
                "scheduled_time":  str(interview.scheduled_time),
                "status":          interview.status,
                "decision":        interview.decision,
                "questions":       questions,
                "questions_count": len(questions),
                "notes":           interview.notes,
            })

    logger.info(
        "[INTERVIEW-ROUTE] RESULT — applicant_id=%d | recruiter_id=%d | "
        "interviews_found=%d",
        applicant_id, recruiter_profile.recruiter_id, len(results),
    )

    # Fetch applicant display name
    ap_profile = db.query(ApplicantProfile).filter(
        ApplicantProfile.applicant_id == applicant_id
    ).first()
    applicant_user = None
    if ap_profile:
        applicant_user = db.query(User).filter(
            User.user_id == ap_profile.user_id
        ).first()

    return {
        "success": True,
        "data": {
            "applicant_id":   applicant_id,
            "applicant_name": applicant_user.name if applicant_user else "Unknown",
            "recruiter_id":   recruiter_profile.recruiter_id,
            "total_found":    len(results),
            "interviews":     results,
        }
    }
