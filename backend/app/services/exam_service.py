"""
services/exam_service.py
--------------------------
Exam question selection service — v2.0.

v2.0 changes:
  - SKILL_SYNONYMS: maps common job-description phrases to canonical skill_tag values
  - expand_skills(): synonym expansion + deduplication
  - extract_role_skills(): derives skill set from job title alone as a safety net
  - get_questions_for_exam(): now uses ilike (case-insensitive) matching + expansion
  - Fallback tiers: (1) exact, (2) synonym-expanded, (3) role-based, (4) any approved
  - Minimum question guarantee: never returns 0 if ANY approved question exists
"""

import random
import re
import logging
from typing import List, Optional
from sqlalchemy.orm import Session
from sqlalchemy import or_

from app.models.question_bank import QuestionBank, DifficultyLevel, ValidationStatus
from app.config.ats_config import EXAM_PASS_THRESHOLD

logger = logging.getLogger(__name__)

# ─── Question distribution per exam session ───────────────────────────────────
EASY_COUNT   = 2
MEDIUM_COUNT = 4
HARD_COUNT   = 2

# ─── Skill synonym map ────────────────────────────────────────────────────────
# Keys: lowercased fragments from job descriptions / required_skills CSV
# Values: list of canonical skill_tag values stored in question_bank
SKILL_SYNONYMS: dict[str, list[str]] = {
    # Python / backend
    "python":               ["python", "Python"],
    "python3":              ["python", "Python"],
    "django":               ["django", "Django", "python"],
    "flask":                ["flask", "Flask", "python"],
    "fastapi":              ["fastapi", "FastAPI", "python"],
    "backend":              ["python", "backend", "sql", "api", "rest api"],
    "backend software":     ["python", "backend", "sql", "api", "rest api"],
    "backend engineer":     ["python", "backend", "sql", "api", "rest api"],
    "software engineer":    ["python", "backend", "sql", "data structures", "git"],
    "software developer":   ["python", "backend", "sql", "data structures", "git"],
    "full stack":           ["python", "javascript", "sql", "api", "html", "css"],
    "fullstack":            ["python", "javascript", "sql", "api", "html", "css"],

    # API / REST
    "api":                  ["api", "rest api", "REST API", "fastapi"],
    "api development":      ["api", "rest api", "REST API", "fastapi", "python"],
    "rest":                 ["rest api", "REST API", "api"],
    "rest api":             ["rest api", "REST API", "api"],
    "restful":              ["rest api", "REST API", "api"],
    "graphql":              ["api", "rest api"],
    "microservices":        ["backend", "api", "rest api", "docker", "system design"],
    "web services":         ["api", "rest api", "backend"],

    # Databases / SQL
    "sql":                  ["sql", "SQL", "database", "postgresql", "mysql"],
    "database":             ["sql", "SQL", "database", "postgresql"],
    "postgresql":           ["sql", "SQL", "postgresql", "database"],
    "mysql":                ["sql", "SQL", "mysql", "database"],
    "mongodb":              ["database", "nosql", "sql"],
    "nosql":                ["database", "nosql", "sql"],
    "orm":                  ["sql", "database", "python"],
    "sqlalchemy":           ["sql", "python", "database"],

    # System design / scalability
    "scalable":             ["system design", "backend", "api", "scalability"],
    "scalability":          ["system design", "scalability", "backend"],
    "system design":        ["system design", "scalability", "backend", "api"],
    "distributed":          ["system design", "scalability", "backend"],
    "architecture":         ["system design", "backend", "scalability"],
    "high performance":     ["system design", "scalability", "backend"],
    "design":               ["system design", "backend"],

    # Data structures / algorithms
    "data structures":      ["data structures", "algorithms", "python"],
    "algorithms":           ["algorithms", "data structures"],
    "dsa":                  ["data structures", "algorithms"],

    # DevOps / tooling
    "git":                  ["git", "version control"],
    "github":               ["git", "version control"],
    "docker":               ["docker", "devops", "containers"],
    "kubernetes":           ["docker", "devops", "containers"],
    "devops":               ["docker", "devops", "git"],
    "ci/cd":                ["git", "devops", "docker"],
    "linux":                ["backend", "devops"],

    # Auth / security
    "authentication":       ["authentication", "security", "api"],
    "authorization":        ["authentication", "security", "api"],
    "jwt":                  ["authentication", "api", "security"],
    "oauth":                ["authentication", "api", "security"],
    "security":             ["security", "authentication", "api"],
    "debugging":            ["debugging", "python", "backend"],

    # UI / Frontend
    "ui developer":         ["html", "css", "javascript", "react", "ui/ux"],
    "ui":                   ["html", "css", "javascript", "react"],
    "frontend":             ["html", "css", "javascript", "react"],
    "front-end":            ["html", "css", "javascript", "react"],
    "html":                 ["html", "HTML"],
    "css":                  ["css", "CSS"],
    "javascript":           ["javascript", "JavaScript", "js"],
    "js":                   ["javascript", "JavaScript", "js"],
    "typescript":           ["javascript", "TypeScript", "react"],
    "react":                ["react", "React", "javascript"],
    "angular":              ["javascript", "react", "angular"],
    "vue":                  ["javascript", "vue"],
    "responsive":           ["css", "html", "ui/ux", "responsive design"],
    "accessibility":        ["accessibility", "html", "ui/ux"],
    "ui/ux":                ["ui/ux", "html", "css"],
    "ux":                   ["ui/ux", "html", "css"],
    "web development":      ["html", "css", "javascript", "react"],

    # General
    "collaborate":          ["python", "backend", "git"],
    "efficient":            ["python", "algorithms", "data structures"],
    "code":                 ["python", "backend", "data structures"],
    "engineer":             ["python", "backend", "sql", "git"],
}

# ─── Role → default skill tags (last-resort fallback) ────────────────────────
ROLE_DEFAULT_SKILLS: dict[str, list[str]] = {
    "backend":      ["python", "sql", "api", "rest api", "git", "data structures"],
    "frontend":     ["html", "css", "javascript", "react", "ui/ux"],
    "ui":           ["html", "css", "javascript", "react", "ui/ux"],
    "fullstack":    ["python", "javascript", "sql", "api", "html", "css"],
    "software":     ["python", "sql", "data structures", "git", "backend"],
    "data":         ["python", "sql", "data structures", "algorithms"],
    "devops":       ["docker", "git", "devops", "backend"],
    "default":      ["python", "sql", "data structures", "git", "backend"],
}


# ─── Public helpers ───────────────────────────────────────────────────────────

def expand_skills(skills: List[str], job_title: str = "") -> List[str]:
    """
    Expand a raw skills list (from job.required_skills CSV) with synonym
    mapping to increase the question match surface area.

    Also extracts additional keywords from job_title.

    Returns a deduplicated flat list of canonical skill_tag values.
    """
    combined_tokens: list[str] = []

    # Include original skills
    combined_tokens.extend(skills)

    # Expand each skill token against synonym map
    for raw in skills:
        key = raw.strip().lower()
        if key in SKILL_SYNONYMS:
            combined_tokens.extend(SKILL_SYNONYMS[key])
        # Also try sub-phrase matching
        for synonym_key, synonym_vals in SKILL_SYNONYMS.items():
            if synonym_key in key or key in synonym_key:
                combined_tokens.extend(synonym_vals)

    # Also extract keywords from job_title
    if job_title:
        title_lower = job_title.lower()
        for synonym_key, synonym_vals in SKILL_SYNONYMS.items():
            if synonym_key in title_lower:
                combined_tokens.extend(synonym_vals)

    # Deduplicate while preserving order (case-insensitive dedup)
    seen_lower: set[str] = set()
    result: list[str] = []
    for token in combined_tokens:
        t = token.strip()
        if t and t.lower() not in seen_lower:
            seen_lower.add(t.lower())
            result.append(t)

    return result


def extract_role_skills(job_title: str) -> List[str]:
    """
    Derive a default skill set from the job title alone.
    Used as a tertiary fallback when synonym expansion still yields nothing.
    """
    title_lower = (job_title or "").lower()
    for role_key, skills in ROLE_DEFAULT_SKILLS.items():
        if role_key in title_lower:
            logger.info(
                "[EXAM-SERVICE] Role-based skill fallback — job_title='%s' → role_key='%s' | tags=%s",
                job_title, role_key, skills,
            )
            return skills
    return ROLE_DEFAULT_SKILLS["default"]


# ─── Internal DB helpers ─────────────────────────────────────────────────────

def _fetch_by_difficulty_and_tags(
    exam_db: Session,
    tags: List[str],
    difficulty_enum: DifficultyLevel,
    applicant_id: int = 0,
) -> List[QuestionBank]:
    """
    Fetch approved questions matching ANY of the tags (case-insensitive) for
    the given difficulty. Uses ilike for each tag to avoid case-mismatch failures.
    """
    if not tags:
        return []

    # Build OR condition with ilike for each tag
    ilike_conditions = [
        QuestionBank.skill_tag.ilike(tag) for tag in tags
    ]

    results = (
        exam_db.query(QuestionBank)
        .filter(
            or_(*ilike_conditions),
            QuestionBank.validation_status == ValidationStatus.approved,
            QuestionBank.difficulty_level  == difficulty_enum,
        )
        .all()
    )

    logger.debug(
        "[EXAM-SERVICE] ilike query — difficulty=%s | tags=%s | pool_size=%d | applicant_id=%d",
        difficulty_enum.value, tags[:5], len(results), applicant_id,
    )
    return results


def _safe_sample(pool: List[QuestionBank], n: int) -> List[QuestionBank]:
    """Random sample up to n items from pool (no error if pool < n)."""
    return random.sample(pool, min(n, len(pool)))


# ─── Main public function ─────────────────────────────────────────────────────

def get_questions_for_exam(
    skills: List[str],
    exam_db: Session,
    applicant_id: int = 0,
    job_title: str = "",
) -> List[QuestionBank]:
    """
    [DB-DRIVEN v2] Randomly select questions from `question_bank` in examdatabase.

    Selection tiers (stops at first tier with enough questions):
      Tier 1 — exact skill match (original skills list, ilike)
      Tier 2 — synonym-expanded skill list
      Tier 3 — role-based default skills derived from job title
      Tier 4 — any approved question (last resort, never returns empty)

    Distribution per tier: 2 easy + 4 medium + 2 hard (falls back if fewer exist).
    """
    logger.info(
        "[EXAM-SERVICE] v2 DB QUERY — applicant_id=%d | raw_skills=%s | job_title='%s' | source=examdatabase.question_bank",
        applicant_id, skills, job_title,
    )

    def _try_fetch(tag_list: List[str], tier_name: str) -> Optional[List[QuestionBank]]:
        """Attempt question fetch for a given tag list. Returns combined list or None if too few."""
        easy   = _fetch_by_difficulty_and_tags(exam_db, tag_list, DifficultyLevel.easy,   applicant_id)
        medium = _fetch_by_difficulty_and_tags(exam_db, tag_list, DifficultyLevel.medium, applicant_id)
        hard   = _fetch_by_difficulty_and_tags(exam_db, tag_list, DifficultyLevel.hard,   applicant_id)

        logger.info(
            "[EXAM-SERVICE] %s pool sizes — easy=%d, medium=%d, hard=%d | tags=%s",
            tier_name, len(easy), len(medium), len(hard), tag_list[:6],
        )

        total = len(easy) + len(medium) + len(hard)
        if total == 0:
            return None

        selected = (
            _safe_sample(easy,   EASY_COUNT) +
            _safe_sample(medium, MEDIUM_COUNT) +
            _safe_sample(hard,   HARD_COUNT)
        )
        return selected if selected else None

    # ── Tier 1: exact skills (ilike) ─────────────────────────────────────────
    selected = _try_fetch(skills, "TIER-1[exact]")
    if selected:
        logger.info(
            "[EXAM-SERVICE] TIER-1 SUCCESS — question_ids=%s | total=%d | applicant_id=%d",
            [q.question_id for q in selected], len(selected), applicant_id,
        )
        return selected

    logger.warning(
        "[EXAM-SERVICE] TIER-1 failed (exact match) — attempting TIER-2 synonym expansion | skills=%s",
        skills,
    )

    # ── Tier 2: synonym-expanded skills ──────────────────────────────────────
    expanded = expand_skills(skills, job_title)
    if expanded != skills:
        selected = _try_fetch(expanded, "TIER-2[expanded]")
        if selected:
            logger.info(
                "[EXAM-SERVICE] TIER-2 SUCCESS (synonym expansion) — question_ids=%s | total=%d | expanded_tags=%s",
                [q.question_id for q in selected], len(selected), expanded[:8],
            )
            return selected

    logger.warning(
        "[EXAM-SERVICE] TIER-2 failed — attempting TIER-3 role-based skills | job_title='%s'",
        job_title,
    )

    # ── Tier 3: role-based defaults from job title ───────────────────────────
    role_skills = extract_role_skills(job_title)
    selected = _try_fetch(role_skills, "TIER-3[role-based]")
    if selected:
        logger.info(
            "[EXAM-SERVICE] TIER-3 SUCCESS (role defaults) — question_ids=%s | total=%d | role_tags=%s",
            [q.question_id for q in selected], len(selected), role_skills,
        )
        return selected

    logger.warning(
        "[EXAM-SERVICE] TIER-3 failed — TIER-4: fetching any approved questions as last resort",
    )

    # ── Tier 4: any approved question (absolute fallback) ────────────────────
    any_easy   = exam_db.query(QuestionBank).filter(
        QuestionBank.validation_status == ValidationStatus.approved,
        QuestionBank.difficulty_level  == DifficultyLevel.easy,
    ).all()
    any_medium = exam_db.query(QuestionBank).filter(
        QuestionBank.validation_status == ValidationStatus.approved,
        QuestionBank.difficulty_level  == DifficultyLevel.medium,
    ).all()
    any_hard   = exam_db.query(QuestionBank).filter(
        QuestionBank.validation_status == ValidationStatus.approved,
        QuestionBank.difficulty_level  == DifficultyLevel.hard,
    ).all()

    selected = (
        _safe_sample(any_easy,   EASY_COUNT) +
        _safe_sample(any_medium, MEDIUM_COUNT) +
        _safe_sample(any_hard,   HARD_COUNT)
    )

    if selected:
        logger.warning(
            "[EXAM-SERVICE] TIER-4 fallback used — returning any %d approved questions. "
            "Consider adding skill-specific questions to question_bank.",
            len(selected),
        )
    else:
        logger.error(
            "[EXAM-SERVICE] CRITICAL — question_bank has NO approved questions at all! "
            "Run seed_question_bank.py to populate the database.",
        )

    return selected


def calculate_result(exam_questions_with_answers: List[dict]) -> dict:
    """
    Given a list of dicts with key `is_correct`.
    Returns score, total_questions, percentage, and pass/fail status.
    """
    total      = len(exam_questions_with_answers)
    score      = sum(1 for q in exam_questions_with_answers if q["is_correct"])
    percentage = round((score / total) * 100, 2) if total > 0 else 0.0
    status     = "pass" if percentage >= EXAM_PASS_THRESHOLD else "fail"

    logger.info(
        "[EXAM-SERVICE] RESULT — score=%d/%d | percentage=%.2f%% | status=%s",
        score, total, percentage, status,
    )

    return {
        "score":           score,
        "total_questions": total,
        "percentage":      percentage,
        "status":          status,
    }
