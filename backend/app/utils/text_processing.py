"""
utils/text_processing.py
------------------------
Helpers for cleaning raw text and assembling structured feature texts
from ApplicantProfile and Job ORM objects.

Keeping text construction here keeps ats_service.py clean and testable.
"""

import re
from typing import Dict


# ── Low-level cleaner ─────────────────────────────────────────────────────────

def clean_text(text: str) -> str:
    """
    Normalise a raw string:
    - Strip leading / trailing whitespace
    - Collapse internal whitespace runs to a single space
    - Lowercase

    Parameters
    ----------
    text : str

    Returns
    -------
    str
        Cleaned, lowercased text. Returns empty string for None / empty input.
    """
    if not text:
        return ""
    text = text.strip().lower()
    text = re.sub(r"\s+", " ", text)
    return text


# ── Feature-text builders ─────────────────────────────────────────────────────

def build_candidate_text(profile) -> Dict[str, str]:
    """
    Build a dict of feature texts from an ApplicantProfile ORM instance.

    Keys
    ----
    skills      : profile.skills
    experience  : profile.experience
    education   : profile.education

    Returns
    -------
    dict[str, str]
        All values are cleaned via `clean_text`.
    """
    return {
        "skills":     clean_text(profile.skills or ""),
        "experience": clean_text(profile.experience or ""),
        "education":  clean_text(profile.education or ""),
    }


def build_job_text(job) -> Dict[str, str]:
    """
    Build a dict of feature texts from a Job ORM instance.

    Keys
    ----
    skills      : job.required_skills
    experience  : job.experience_required
    education   : job.description  (proxy — general job context)

    Returns
    -------
    dict[str, str]
        All values are cleaned via `clean_text`.
    """
    return {
        "skills":     clean_text(job.required_skills or ""),
        "experience": clean_text(job.experience_required or ""),
        "education":  clean_text(job.description or ""),
    }
