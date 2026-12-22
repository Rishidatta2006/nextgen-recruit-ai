"""
services/interview_service.py
------------------------------
Generates per-candidate, role-specific interview questions using a
template library (no external API). Each session gets a unique combination
based on the job's required_skills and the applicant's profile skills.

Each call MUST produce questions that are:
  1. Stored in the interviews table (not regenerated on refresh)
  2. Linked to the specific application_id (not reused across applicants)
  3. Logged with applicant_id + job_id for auditability
"""

import random
import logging
import secrets
from typing import List, Optional

from app.config.interview_config import (
    SKILL_QUESTIONS,
    BEHAVIORAL_QUESTIONS,
    FALLBACK_TECHNICAL_QUESTIONS,
    MAX_INTERVIEW_QUESTIONS,
    MIN_INTERVIEW_QUESTIONS,
)

logger = logging.getLogger(__name__)


def generate_meeting_link(application_id: int) -> str:
    """
    Generates a Jitsi meeting link with a random 128-bit token suffix to
    prevent room enumeration for newly scheduled interviews.

    NOTE: Public meet.jit.si links are NOT authenticated room admission.
    Production deployments requiring strict room access control must adopt
    self-hosted Jitsi with JWT auth or a token-gated video provider.
    """
    room_token = secrets.token_urlsafe(16)
    return f"https://meet.jit.si/NextGenRecruit_{application_id}_{room_token}"


def _parse_skills(raw_skills: Optional[str]) -> List[str]:
    """Normalize a comma-separated skills string into a lowercase list."""
    if not raw_skills:
        return []
    return [s.strip().lower() for s in raw_skills.split(",") if s.strip()]


def generate_interview_questions(
    job,
    applicant_profile,
    application_id: int = 0,   # passed in for logging only
) -> List[str]:
    """
    Generate a UNIQUE set of interview questions tailored per candidate.

    Why unique per applicant
    ------------------------
    - job.required_skills drives the technical question pool
    - applicant_profile.skills cross-references to enrich the pool
    - random.sample() ensures each candidate sees a DIFFERENT subset
    - Results are stored ONCE in interviews.interview_questions (JSON) so
      refreshing does NOT regenerate them

    Algorithm
    ---------
    1. Parse job required_skills → match against SKILL_QUESTIONS templates.
    2. Collect matched technical questions, deduplicate.
    3. Randomly sample up to (MAX_INTERVIEW_QUESTIONS - 2) technical questions.
    4. Always append 2 randomly selected behavioral questions.
    5. If no skill match found, fall back to FALLBACK_TECHNICAL_QUESTIONS.

    Returns a list of question strings (MIN 5, MAX 8).

    DEBUG LOGS
    ----------
    Logs: applicant_id, job_id, job_skills, applicant_skills,
          matched skill keys, pool size, and final selected questions.
    """
    job_skills       = _parse_skills(getattr(job, "required_skills", ""))
    applicant_skills = _parse_skills(getattr(applicant_profile, "skills", ""))
    job_id           = getattr(job, "job_id", "?")

    # ── MANDATORY DEBUG LOG — confirm per-applicant execution ────────────────
    logger.info(
        "[INTERVIEW-SERVICE] GENERATING QUESTIONS — applicant_id=%d | job_id=%s | "
        "job_skills=%s | applicant_skills=%s",
        application_id, job_id, job_skills, applicant_skills,
    )

    # Combine both skill sets (job-priority first, then applicant)
    all_skills = list(dict.fromkeys(job_skills + applicant_skills))  # deduplicated, ordered

    technical_pool: List[str] = []
    matched_skill_keys: List[str] = []

    for skill in all_skills:
        # Try exact match first
        if skill in SKILL_QUESTIONS:
            technical_pool.extend(SKILL_QUESTIONS[skill])
            matched_skill_keys.append(skill)
        else:
            # Partial match — e.g. "react.js" → "react"
            for template_skill, questions in SKILL_QUESTIONS.items():
                if template_skill in skill or skill in template_skill:
                    technical_pool.extend(questions)
                    matched_skill_keys.append(template_skill)
                    break

    logger.info(
        "[INTERVIEW-SERVICE] SKILL MATCH — applicant_id=%d | matched_keys=%s | pool_size=%d",
        application_id, matched_skill_keys, len(technical_pool),
    )

    # Deduplicate while preserving order
    seen = set()
    unique_technical: List[str] = []
    for q in technical_pool:
        if q not in seen:
            seen.add(q)
            unique_technical.append(q)

    # If no skill-specific questions found, use fallback
    if not unique_technical:
        logger.warning(
            "[INTERVIEW-SERVICE] NO SKILL MATCH — applicant_id=%d | job_id=%s | "
            "job_skills=%s — using FALLBACK questions.",
            application_id, job_id, job_skills,
        )
        unique_technical = FALLBACK_TECHNICAL_QUESTIONS.copy()

    # How many technical questions to pick
    max_technical = MAX_INTERVIEW_QUESTIONS - 2   # reserve 2 slots for behavioral
    n_technical   = min(max_technical, len(unique_technical))
    n_technical   = max(n_technical, MIN_INTERVIEW_QUESTIONS - 2)

    selected_technical  = random.sample(unique_technical, n_technical)
    selected_behavioral = random.sample(
        BEHAVIORAL_QUESTIONS,
        min(2, len(BEHAVIORAL_QUESTIONS))
    )

    # Interleave: 1 behavioral → technical → 1 behavioral
    final_questions = (
        selected_behavioral[:1]
        + selected_technical
        + selected_behavioral[1:]
    )

    # ── MANDATORY DEBUG LOG — confirm unique output per applicant ────────────
    logger.info(
        "[INTERVIEW-SERVICE] FINAL QUESTIONS — applicant_id=%d | job_id=%s | "
        "count=%d | questions=%s",
        application_id, job_id, len(final_questions), final_questions,
    )

    return final_questions
