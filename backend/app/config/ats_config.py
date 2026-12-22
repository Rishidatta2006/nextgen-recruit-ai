# ============================================================
# ATS Configuration — tune these values without touching code
# ============================================================

# Sentence-Transformer model to use for embedding
MODEL_NAME: str = "sentence-transformers/all-MiniLM-L6-v2"

# ── Raw cosine threshold used during ATS scoring pipeline ──────────────────
# composite_score (0.0–1.0) >= ATS_THRESHOLD → Eligible (eligibility_status=1)
ATS_THRESHOLD: float = 0.60

# ── Percentage thresholds used for filtering & shortlisting ────────────────
# ATS score is always stored as 0.0–100.0 percentage in the DB.
# Applicants must meet ATS_SCORE_THRESHOLD to pass screening.
ATS_SCORE_THRESHOLD: float = 60.0       # percentage

# Exam pass mark (percentage). Must score >= this to pass the exam.
EXAM_PASS_THRESHOLD: float = 50.0       # percentage

# Shortlisting thresholds (used in exam submit route)
SHORTLIST_ATS_THRESHOLD: float = 60.0   # percentage
SHORTLIST_EXAM_THRESHOLD: float = 70.0  # percentage

# Feature weights — MUST sum to 1.0
WEIGHT_SKILLS: float = 0.50
WEIGHT_EXPERIENCE: float = 0.30
WEIGHT_EDUCATION: float = 0.20

# Human-readable rejection / eligibility messages (returned in API response)
MSG_ELIGIBLE: str = "Congratulations! Your profile matches the job requirements."
MSG_NOT_ELIGIBLE: str = (
    "Unfortunately, your profile does not closely match the job requirements. "
    "Please update your skills and experience and try other openings."
)

import os

# ── Storage paths (relative to backend/ working directory unless overridden) ─
RESUME_STORAGE_DIR: str   = os.environ.get("RESUME_STORAGE_DIR", "storage/resumes").strip() or "storage/resumes"
SELECTED_RESUMES_DIR: str = os.environ.get("SELECTED_RESUMES_DIR", "storage/selected_resumes").strip() or "storage/selected_resumes"
REJECTED_RESUMES_DIR: str = os.environ.get("REJECTED_RESUMES_DIR", "storage/rejected_resumes").strip() or "storage/rejected_resumes"
