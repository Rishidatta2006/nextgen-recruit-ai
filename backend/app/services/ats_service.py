"""
services/ats_service.py
-----------------------
ATS pipeline — two entry points:

1. run_ats()
   Original profile-text based scoring (kept intact for backwards compat).

2. run_ats_from_resume()
   Resume-PDF based semantic scoring (preferred, new).
   Falls back to run_ats() when no resume_path is set on the profile.

Both functions are designed to be dispatched via FastAPI BackgroundTasks so
the HTTP response is never blocked.
"""

import logging
import os
import shutil
from sqlalchemy.orm import Session

from app.config.ats_config import (
    ATS_THRESHOLD,
    WEIGHT_SKILLS,
    WEIGHT_EXPERIENCE,
    WEIGHT_EDUCATION,
    RESUME_STORAGE_DIR,
    SELECTED_RESUMES_DIR,
    REJECTED_RESUMES_DIR,
)
from app.ml.embed import embed, cosine_similarity
from app.utils.text_processing import build_candidate_text, build_job_text
from app.utils.resume_parser import extract_resume_text
from app.services.notification_service import create_notification
from app.models.applicant import ApplicantProfile
from app.config.ats_config import ATS_THRESHOLD

logger = logging.getLogger(__name__)


# ══════════════════════════════════════════════════════════════════════════════
# SECTION A — Original profile-text ATS  (unchanged)
# ══════════════════════════════════════════════════════════════════════════════

def _feature_similarity(candidate_text: str, job_text: str) -> float:
    """Embed both strings and return cosine similarity. Returns 0.0 for empty."""
    if not candidate_text.strip() or not job_text.strip():
        logger.debug("Empty feature text detected — defaulting similarity to 0.0")
        return 0.0
    vec_candidate = embed(candidate_text)
    vec_job = embed(job_text)
    return cosine_similarity(vec_candidate, vec_job)


def _compute_composite_score(candidate_texts: dict, job_texts: dict) -> float:
    """
    Weighted composite ATS score from three feature pairs.
    Weights: skills=0.50, experience=0.30, education=0.20
    Returns float in [0.0, 1.0].
    """
    sim_skills     = _feature_similarity(candidate_texts["skills"],     job_texts["skills"])
    sim_experience = _feature_similarity(candidate_texts["experience"], job_texts["experience"])
    sim_education  = _feature_similarity(candidate_texts["education"],  job_texts["education"])

    logger.debug(
        "Feature similarities — skills: %.4f, experience: %.4f, education: %.4f",
        sim_skills, sim_experience, sim_education,
    )

    composite = (
        WEIGHT_SKILLS      * sim_skills
        + WEIGHT_EXPERIENCE  * sim_experience
        + WEIGHT_EDUCATION   * sim_education
    )
    return round(max(0.0, min(1.0, composite)), 6)


def _determine_eligibility(score: float) -> int:
    """Return 1 (Eligible) if score >= ATS_THRESHOLD, else 2 (Not Eligible)."""
    return 1 if score >= ATS_THRESHOLD else 2


def _update_application(
    application_id: int,
    ats_score: float,
    eligibility_status: int,
    db: Session,
    job=None,
    applicant_profile_obj=None,
    expected_applicant_id: int | None = None,
    expected_job_id: int | None = None,
) -> bool:
    """
    Conditionally persist computed ATS score and eligibility status.

    Executes an atomic conditional UPDATE restricted to pending, undecided
    applications (`eligibility_status == 0 AND recruiter_decision IS NULL`),
    preventing delayed or duplicate background tasks from overwriting newer
    ATS results or human recruitment decisions without holding row locks
    during slow PDF parsing or ML processing.

    Returns True only when exactly one row was updated; side effects
    (notifications and resume archival) must run only when True.
    """
    from app.models.application import Application

    # Fast unlocked read before generating optional explanation text
    application = db.query(Application).filter(
        Application.application_id == application_id
    ).first()

    if application is None:
        logger.error(
            "ATS update skipped: application_id=%d not found in DB.", application_id
        )
        return False

    if (
        (expected_applicant_id is not None and application.applicant_id != expected_applicant_id)
        or (expected_job_id is not None and application.job_id != expected_job_id)
    ):
        logger.warning(
            "ATS update skipped: relationship mismatch for application_id=%d.",
            application_id,
        )
        return False

    if application.eligibility_status != 0 or application.recruiter_decision is not None:
        logger.info(
            "ATS update skipped: application_id=%d already evaluated or decided.",
            application_id,
        )
        return False

    owner_applicant_id = application.applicant_id

    # ── Generate rejection explanation if ATS rejects (no lock held) ─────────
    rejection_explanation_json = None
    if eligibility_status == 2:
        try:
            from app.services.rejection_explanation_service import generate_rejection_explanation
            import json

            candidate_profile = ""
            resume_skills = []
            job_title = ""
            job_desc = ""
            required_skills = []

            if applicant_profile_obj:
                parts = []
                if applicant_profile_obj.skills:
                    parts.append(f"Skills: {applicant_profile_obj.skills}")
                    resume_skills = [s.strip() for s in applicant_profile_obj.skills.split(",") if s.strip()]
                if applicant_profile_obj.experience:
                    parts.append(f"Experience: {applicant_profile_obj.experience}")
                if applicant_profile_obj.education:
                    parts.append(f"Education: {applicant_profile_obj.education}")
                candidate_profile = " | ".join(parts)

            if job:
                job_title = job.title or ""
                job_desc = job.description or ""
                required_skills = [s.strip() for s in (job.required_skills or "").split(",") if s.strip()]

            explanation = generate_rejection_explanation(
                stage="ATS",
                candidate_profile=candidate_profile,
                resume_skills=resume_skills,
                job_title=job_title,
                job_description=job_desc,
                required_skills=required_skills,
                score=round(ats_score, 1),
                threshold=round(ATS_THRESHOLD * 100, 1),
                failure_reasons=[f"ATS score {ats_score:.1f}% is below the required {ATS_THRESHOLD * 100:.0f}% threshold"],
                evaluation_data={},
            )
            rejection_explanation_json = json.dumps(explanation)
            logger.info(
                "[ATS] Rejection explanation generated for application_id=%d", application_id
            )
        except Exception as exc:
            logger.warning(
                "[ATS] Could not generate rejection explanation for application_id=%d: %s",
                application_id, type(exc).__name__,
            )

    update_values = {
        "ats_score": ats_score,
        "eligibility_status": eligibility_status,
    }
    if rejection_explanation_json is not None:
        update_values["rejection_explanation_json"] = rejection_explanation_json

    filters = [
        Application.application_id == application_id,
        Application.eligibility_status == 0,
        Application.recruiter_decision.is_(None),
    ]
    if expected_applicant_id is not None:
        filters.append(Application.applicant_id == expected_applicant_id)
    if expected_job_id is not None:
        filters.append(Application.job_id == expected_job_id)

    try:
        updated_rows = (
            db.query(Application)
            .filter(*filters)
            .update(update_values, synchronize_session=False)
        )
        if updated_rows != 1:
            db.rollback()
            logger.info(
                "ATS conditional update skipped for application_id=%d (rowcount=%d); "
                "application state changed concurrently.",
                application_id, updated_rows,
            )
            return False

        db.commit()
    except Exception as exc:
        db.rollback()
        logger.error(
            "ATS conditional update commit failed for application_id=%d: %s",
            application_id, type(exc).__name__,
        )
        return False

    logger.info(
        "ATS completed — application_id=%d | score=%.4f | eligibility=%d",
        application_id, ats_score, eligibility_status,
    )

    # Trigger notification only after successful conditional commit
    if eligibility_status == 1:
        applicant_profile = db.query(ApplicantProfile).filter(
            ApplicantProfile.applicant_id == owner_applicant_id
        ).first()

        if applicant_profile:
            create_notification(
                applicant_profile.user_id,
                f"Your application (ID: {application_id}) has passed the ATS screening! You can now take the exam.",
                db
            )

    return True


def run_ats(
    application_id: int,
    applicant_profile,
    job,
    db: Session,
    expected_applicant_id: int | None = None,
    expected_job_id: int | None = None,
) -> bool:
    """
    Profile-text based ATS pipeline (original, preserved for compatibility).
    Uses skills/experience/education text fields from the applicant profile.
    Score is stored as 0.0–100.0 percentage (normalized).

    Technical processing failures never mark the applicant as rejected; they
    roll back, log a safe diagnostic, and leave the application pending (0)
    for authorized retry/review.
    """
    logger.info("ATS (profile) started — application_id=%d", application_id)

    try:
        candidate_texts = build_candidate_text(applicant_profile)
        job_texts = build_job_text(job)

        composite_score = _compute_composite_score(candidate_texts, job_texts)
        eligibility_status = _determine_eligibility(composite_score)

        # Normalize to percentage (0–100) for DB consistency
        ats_score_pct = round(composite_score * 100, 2)
        return _update_application(
            application_id,
            ats_score_pct,
            eligibility_status,
            db,
            job=job,
            applicant_profile_obj=applicant_profile,
            expected_applicant_id=expected_applicant_id,
            expected_job_id=expected_job_id,
        )

    except Exception as exc:
        db.rollback()
        logger.error(
            "ATS (profile) technical error for application_id=%d: %s — leaving application pending for retry/review.",
            application_id, type(exc).__name__,
        )
        return False


# ══════════════════════════════════════════════════════════════════════════════
# SECTION B — Resume-PDF based ATS  (new)
# ══════════════════════════════════════════════════════════════════════════════

def _copy_resume_to_folder(resume_path: str, eligibility_status: int) -> None:
    """
    Copy the resume PDF into selected_resumes/ or rejected_resumes/.
    The original file in storage/resumes/ is never deleted.
    """
    if not resume_path or not os.path.isfile(resume_path):
        logger.warning("Cannot copy resume — file not found: %s", resume_path)
        return

    target_dir = SELECTED_RESUMES_DIR if eligibility_status == 1 else REJECTED_RESUMES_DIR
    os.makedirs(target_dir, exist_ok=True)

    filename = os.path.basename(resume_path)
    dest = os.path.join(target_dir, filename)

    try:
        shutil.copy2(resume_path, dest)
        folder_label = "selected_resumes" if eligibility_status == 1 else "rejected_resumes"
        logger.info("Resume copied to %s: %s", folder_label, dest)
    except Exception as exc:
        logger.error("Failed to copy resume to %s: %s", target_dir, exc)


def run_ats_from_resume(
    application_id: int,
    applicant_profile,
    job,
    db: Session,
    expected_applicant_id: int | None = None,
    expected_job_id: int | None = None,
) -> bool:
    """
    Resume-PDF semantic ATS pipeline.

    Steps
    -----
    1. Read resume_path from applicant_profile.
       If missing → fall back to run_ats() (profile-text scoring).
    2. Extract and clean text from the PDF.
    3. Build job text = description + " " + required_skills.
    4. Compute cosine similarity between resume embedding and job embedding.
    5. Convert to percentage score (0–100).
    6. Determine eligibility against ATS_THRESHOLD (default 0.60 → 60%).
    7. Conditionally persist ats_score and eligibility_status to DB (only when
       eligibility_status == 0 and recruiter_decision IS NULL).
    8. Copy resume to selected_resumes/ or rejected_resumes/ only if the
       conditional update succeeded.

    Technical processing failures roll back safely and leave the application in
    pending state (eligibility_status == 0) instead of assigning a false
    rejection score of 0 / status 2.
    """
    logger.info("ATS (resume) started — application_id=%d", application_id)

    # ── 1. Check resume_path ─────────────────────────────────────────────────
    resume_path: str = getattr(applicant_profile, "resume_path", None) or ""

    if not resume_path or not os.path.isfile(resume_path):
        logger.warning(
            "Resume not found for applicant_id=%d — falling back to profile-text ATS.",
            applicant_profile.applicant_id,
        )
        return run_ats(
            application_id,
            applicant_profile,
            job,
            db,
            expected_applicant_id=expected_applicant_id,
            expected_job_id=expected_job_id,
        )

    try:
        # ── 2. Extract text from PDF ─────────────────────────────────────────
        resume_text: str = extract_resume_text(resume_path)

        if not resume_text.strip():
            logger.warning(
                "Empty resume text for application_id=%d — falling back to profile-text ATS.",
                application_id,
            )
            return run_ats(
                application_id,
                applicant_profile,
                job,
                db,
                expected_applicant_id=expected_applicant_id,
                expected_job_id=expected_job_id,
            )

        # ── 3. Build job text ────────────────────────────────────────────────
        job_text: str = " ".join(filter(None, [
            job.description or "",
            job.required_skills or "",
            job.experience_required or "",
        ])).strip().lower()

        # ── 4 & 5. Embed and compute similarity (as percentage) ──────────────
        vec_resume = embed(resume_text)
        vec_job    = embed(job_text)
        raw_score  = cosine_similarity(vec_resume, vec_job)
        ats_score  = round(raw_score * 100, 2)   # 0.0 – 100.0 %

        # ── 6. Determine eligibility ─────────────────────────────────────────
        eligibility_status = 1 if raw_score >= ATS_THRESHOLD else 2

        logger.debug(
            "ATS (resume) — application_id=%d | raw=%.6f | score=%.2f%% | eligibility=%d",
            application_id, raw_score, ats_score, eligibility_status,
        )

        # ── 7. Conditionally persist to DB ───────────────────────────────────
        updated = _update_application(
            application_id,
            ats_score,
            eligibility_status,
            db,
            job=job,
            applicant_profile_obj=applicant_profile,
            expected_applicant_id=expected_applicant_id,
            expected_job_id=expected_job_id,
        )

        # ── 8. Copy resume only when the conditional write succeeded ─────────
        if updated:
            _copy_resume_to_folder(resume_path, eligibility_status)

        return updated

    except Exception as exc:
        db.rollback()
        logger.error(
            "ATS (resume) technical error for application_id=%d: %s — leaving application pending for retry/review.",
            application_id, type(exc).__name__,
        )
        return False


def run_ats_for_application(
    application_id: int,
    applicant_id: int,
    job_id: int,
) -> None:
    """
    BackgroundTasks-safe entry point owning its own SQLAlchemy session.

    Accepts primitive IDs only (never a request-scoped session or detached ORM
    instances). Reloads and verifies relationships before scoring, skips
    stale/duplicate executions that would overwrite newer decisions, rolls back
    on failure, and always closes the session.
    """
    from app.database import SessionLocal
    from app.models.application import Application
    from app.models.job import Job

    db = SessionLocal()
    try:
        application = db.query(Application).filter(
            Application.application_id == application_id
        ).first()
        if not application:
            logger.warning("[ATS-BG] Application %d not found — skipping.", application_id)
            return

        if application.applicant_id != applicant_id or application.job_id != job_id:
            logger.warning(
                "[ATS-BG] Relationship mismatch for application_id=%d — skipping.",
                application_id,
            )
            return

        # Prevent delayed or duplicate tasks from overwriting newer decisions
        if application.eligibility_status != 0 or application.recruiter_decision is not None:
            logger.info(
                "[ATS-BG] Application %d already evaluated or decided — skipping.",
                application_id,
            )
            return

        applicant_profile = db.query(ApplicantProfile).filter(
            ApplicantProfile.applicant_id == applicant_id
        ).first()
        job = db.query(Job).filter(Job.job_id == job_id).first()

        if not applicant_profile or not job:
            logger.warning(
                "[ATS-BG] Missing applicant/job record for application_id=%d — skipping.",
                application_id,
            )
            return

        run_ats_from_resume(
            application_id,
            applicant_profile,
            job,
            db,
            expected_applicant_id=applicant_id,
            expected_job_id=job_id,
        )
    except Exception as exc:
        db.rollback()
        logger.error(
            "[ATS-BG] Background ATS task failed for application_id=%d: %s",
            application_id, type(exc).__name__,
        )
    finally:
        db.close()
