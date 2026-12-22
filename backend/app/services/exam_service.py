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

from app.models.question_bank import QuestionBank, DifficultyLevel, QuestionType, ValidationStatus
from app.schemas.question_schema import validate_stored_mcq_question
from app.config.ats_config import EXAM_PASS_THRESHOLD

logger = logging.getLogger(__name__)

# ─── Question distribution per exam session ───────────────────────────────────
EASY_COUNT   = 2
MEDIUM_COUNT = 4
HARD_COUNT   = 2
TOTAL_EXAM_QUESTIONS = EASY_COUNT + MEDIUM_COUNT + HARD_COUNT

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

def _escape_like(value: str) -> str:
    """Escape SQL LIKE wildcard characters so skill tags match literally."""
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _is_valid_approved_mcq(question: QuestionBank) -> bool:
    """Return True only for approved MCQ rows passing stored-content validation."""
    raw_status = question.validation_status
    status_val = raw_status.value if hasattr(raw_status, "value") else raw_status
    if status_val != ValidationStatus.approved.value:
        return False
    raw_type = question.question_type
    type_val = raw_type.value if hasattr(raw_type, "value") else raw_type
    if type_val != QuestionType.MCQ.value:
        return False
    return validate_stored_mcq_question(question) is None


def _fetch_by_difficulty_and_tags(
    exam_db: Session,
    tags: List[str],
    difficulty_enum: DifficultyLevel,
    applicant_id: int = 0,
) -> List[QuestionBank]:
    """
    Fetch approved, valid MCQ questions matching ANY tag literally
    (case-insensitive, SQL LIKE wildcards escaped) for the given difficulty.
    """
    cleaned_tags = [t.strip() for t in tags if isinstance(t, str) and t.strip()]
    if not cleaned_tags:
        return []

    ilike_conditions = [
        QuestionBank.skill_tag.ilike(_escape_like(tag), escape="\\")
        for tag in cleaned_tags
    ]

    rows = (
        exam_db.query(QuestionBank)
        .filter(
            or_(*ilike_conditions),
            QuestionBank.validation_status == ValidationStatus.approved,
            QuestionBank.question_type == QuestionType.MCQ,
            QuestionBank.difficulty_level == difficulty_enum,
        )
        .all()
    )
    results = [q for q in rows if _is_valid_approved_mcq(q)]

    logger.debug(
        "[EXAM-SERVICE] ilike query — difficulty=%s | tags=%s | pool_size=%d | applicant_id=%d",
        difficulty_enum.value, cleaned_tags[:5], len(results), applicant_id,
    )
    return results


def _safe_sample(
    pool: List[QuestionBank],
    n: int,
    exclude_ids: Optional[set[int]] = None,
) -> List[QuestionBank]:
    """Random sample up to n unique items from pool excluding already-selected IDs."""
    if n <= 0:
        return []
    seen: set[int] = set(exclude_ids or ())
    eligible: List[QuestionBank] = []
    for q in pool:
        if q.question_id not in seen:
            seen.add(q.question_id)
            eligible.append(q)
    return random.sample(eligible, min(n, len(eligible)))


# ─── Main public function ─────────────────────────────────────────────────────

def get_questions_for_exam(
    skills: List[str],
    exam_db: Session,
    applicant_id: int = 0,
    job_title: str = "",
) -> List[QuestionBank]:
    """
    Randomly select TOTAL_EXAM_QUESTIONS unique, approved, valid MCQ questions.

    Every tier strictly restricts to approved, valid MCQ questions and escapes
    SQL LIKE wildcards. Priority order:
      Tier 1 — exact skill match
      Tier 2 — synonym-expanded skill list
      Tier 3 — role-based default skills derived from job title
      Tier 4 — any approved valid MCQ question

    Target distribution: 2 easy + 4 medium + 2 hard (deduplicated across tiers).
    If fewer than TOTAL_EXAM_QUESTIONS valid approved MCQs exist in total,
    returns [] so the caller fails closed with HTTP 503.
    """
    logger.info(
        "[EXAM-SERVICE] DB QUERY — applicant_id=%d | raw_skills=%s | job_title='%s' | source=examdatabase.question_bank",
        applicant_id, skills, job_title,
    )

    selected: List[QuestionBank] = []
    selected_ids: set[int] = set()
    needed = {
        DifficultyLevel.easy: EASY_COUNT,
        DifficultyLevel.medium: MEDIUM_COUNT,
        DifficultyLevel.hard: HARD_COUNT,
    }

    def _fill_from_pools(pools: dict[DifficultyLevel, List[QuestionBank]], tier_name: str) -> None:
        logger.info(
            "[EXAM-SERVICE] %s valid MCQ pools — easy=%d, medium=%d, hard=%d",
            tier_name,
            len(pools[DifficultyLevel.easy]),
            len(pools[DifficultyLevel.medium]),
            len(pools[DifficultyLevel.hard]),
        )
        # First satisfy per-difficulty targets without duplicates.
        for diff in (DifficultyLevel.easy, DifficultyLevel.medium, DifficultyLevel.hard):
            if needed[diff] <= 0:
                continue
            picked = _safe_sample(pools[diff], needed[diff], exclude_ids=selected_ids)
            for q in picked:
                selected.append(q)
                selected_ids.add(q.question_id)
                needed[diff] -= 1

    def _try_tier(tag_list: List[str], tier_name: str) -> None:
        if len(selected) >= TOTAL_EXAM_QUESTIONS or not tag_list:
            return
        pools = {
            diff: _fetch_by_difficulty_and_tags(exam_db, tag_list, diff, applicant_id)
            for diff in (DifficultyLevel.easy, DifficultyLevel.medium, DifficultyLevel.hard)
        }
        _fill_from_pools(pools, tier_name)

    # Tier 1: exact skills (escaped ilike)
    _try_tier(skills, "TIER-1[exact]")

    # Tier 2: synonym-expanded skills
    if len(selected) < TOTAL_EXAM_QUESTIONS:
        expanded = expand_skills(skills, job_title)
        if expanded != skills:
            _try_tier(expanded, "TIER-2[expanded]")

    # Tier 3: role-based defaults from job title
    if len(selected) < TOTAL_EXAM_QUESTIONS:
        role_skills = extract_role_skills(job_title)
        _try_tier(role_skills, "TIER-3[role-based]")

    # Tier 4: any approved valid MCQ (first matching remaining difficulty targets,
    # then topping up any remaining slots from unused approved valid MCQs)
    if len(selected) < TOTAL_EXAM_QUESTIONS:
        all_rows = (
            exam_db.query(QuestionBank)
            .filter(
                QuestionBank.validation_status == ValidationStatus.approved,
                QuestionBank.question_type == QuestionType.MCQ,
            )
            .all()
        )
        valid_all = [q for q in all_rows if _is_valid_approved_mcq(q)]
        tier4_pools = {
            diff: [q for q in valid_all if q.difficulty_level == diff]
            for diff in (DifficultyLevel.easy, DifficultyLevel.medium, DifficultyLevel.hard)
        }
        _fill_from_pools(tier4_pools, "TIER-4[any-approved-mcq]")

        remaining = TOTAL_EXAM_QUESTIONS - len(selected)
        if remaining > 0:
            extra = _safe_sample(valid_all, remaining, exclude_ids=selected_ids)
            for q in extra:
                selected.append(q)
                selected_ids.add(q.question_id)

    if len(selected) < TOTAL_EXAM_QUESTIONS:
        logger.warning(
            "[EXAM-SERVICE] INSUFFICIENT VALID MCQ POOL — found=%d required=%d",
            len(selected),
            TOTAL_EXAM_QUESTIONS,
        )
        return []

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
