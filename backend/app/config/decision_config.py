"""
config/decision_config.py
--------------------------
Decision Engine configuration — all weights, thresholds, and tunable
parameters in a single config file for easy adjustment.

Category weights must sum to 1.0.
All thresholds are inclusive boundaries.
"""

import os

# ─────────────────────────────────────────────────────────────────────────────
# CATEGORY WEIGHTS (must sum to 1.0)
# ─────────────────────────────────────────────────────────────────────────────

WEIGHT_TECHNICAL_PERFORMANCE: float  = float(os.getenv("DE_W_TECHNICAL",    "0.25"))
WEIGHT_REASONING:              float  = float(os.getenv("DE_W_REASONING",    "0.20"))
WEIGHT_COMMUNICATION:          float  = float(os.getenv("DE_W_COMMUNICATION","0.15"))
WEIGHT_SKILL_VALIDATION:       float  = float(os.getenv("DE_W_SKILL",        "0.15"))
WEIGHT_CONSISTENCY:            float  = float(os.getenv("DE_W_CONSISTENCY",  "0.10"))
WEIGHT_INTEGRITY:              float  = float(os.getenv("DE_W_INTEGRITY",    "0.15"))

# ─────────────────────────────────────────────────────────────────────────────
# SUSPICIOUS EVENT THRESHOLDS
# ─────────────────────────────────────────────────────────────────────────────

# Tab switches per session
SUSP_TAB_SWITCH_LOW:     int = int(os.getenv("DE_SUSP_TAB_LOW",  "2"))   # minor
SUSP_TAB_SWITCH_MED:     int = int(os.getenv("DE_SUSP_TAB_MED",  "5"))   # moderate
SUSP_TAB_SWITCH_HIGH:    int = int(os.getenv("DE_SUSP_TAB_HIGH", "8"))   # severe

# Copy-paste events per session
SUSP_COPYPASTE_ANY:      int = int(os.getenv("DE_SUSP_CP_ANY",   "1"))   # triggers flag
SUSP_COPYPASTE_HIGH:     int = int(os.getenv("DE_SUSP_CP_HIGH",  "4"))   # severe

# Face missing % (avg_face_visible_pct)
SUSP_FACE_MISSING_MED:   float = float(os.getenv("DE_SUSP_FACE_MED",  "50.0"))  # below 50% = medium warning
SUSP_FACE_MISSING_HIGH:  float = float(os.getenv("DE_SUSP_FACE_HIGH", "25.0"))  # below 25% = severe

# Multiple voices detections over session
SUSP_MULTI_VOICE_ANY:    int = int(os.getenv("DE_SUSP_VOICE_ANY", "1"))
SUSP_MULTI_VOICE_HIGH:   int = int(os.getenv("DE_SUSP_VOICE_HIGH","3"))

# Maximum warnings before session is flagged at HIGH risk
SUSP_WARNINGS_MED:       int = int(os.getenv("DE_SUSP_WARN_MED",  "1"))
SUSP_WARNINGS_HIGH:      int = int(os.getenv("DE_SUSP_WARN_HIGH", "2"))

# Timeout / non-response ratio
SUSP_TIMEOUT_RATIO_MED:  float = float(os.getenv("DE_SUSP_TOUT_MED",  "0.30"))  # 30%+ timed-out
SUSP_TIMEOUT_RATIO_HIGH: float = float(os.getenv("DE_SUSP_TOUT_HIGH", "0.50"))  # 50%+ timed-out

# ─────────────────────────────────────────────────────────────────────────────
# RISK LEVEL THRESHOLDS
# ─────────────────────────────────────────────────────────────────────────────

# RISK = HIGH if >= RISK_HIGH_POINTS accumulated; MEDIUM if >= RISK_MED_POINTS
RISK_HIGH_POINTS: int = int(os.getenv("DE_RISK_HIGH_PTS", "3"))
RISK_MED_POINTS:  int = int(os.getenv("DE_RISK_MED_PTS",  "1"))

# Performance cutoff that contributes to HIGH risk
RISK_PERF_LOW_THRESHOLD:  float = float(os.getenv("DE_RISK_PERF_LOW",  "40.0"))
RISK_PERF_GOOD_THRESHOLD: float = float(os.getenv("DE_RISK_PERF_GOOD", "65.0"))

# Trust cutoff that contributes to HIGH risk
RISK_TRUST_LOW_THRESHOLD: float = float(os.getenv("DE_RISK_TRUST_LOW",  "40.0"))
RISK_TRUST_MED_THRESHOLD: float = float(os.getenv("DE_RISK_TRUST_MED",  "60.0"))

# Suspicious percentage that constitutes HIGH risk
RISK_SUSP_HIGH_THRESHOLD: float = float(os.getenv("DE_RISK_SUSP_HIGH", "60.0"))
RISK_SUSP_MED_THRESHOLD:  float = float(os.getenv("DE_RISK_SUSP_MED",  "35.0"))

# Skill mismatch detection sensitivity (score gap between claimed and actual)
SKILL_MISMATCH_GAP: float = float(os.getenv("DE_SKILL_MISMATCH_GAP", "25.0"))

# ─────────────────────────────────────────────────────────────────────────────
# TRUST SCORE PENALTIES (applied per rule trigger)
# ─────────────────────────────────────────────────────────────────────────────

TRUST_PENALTY_PER_WARNING:       float = float(os.getenv("DE_TRUST_WARN",      "8.0"))
TRUST_PENALTY_TERMINATION:       float = float(os.getenv("DE_TRUST_TERM",      "25.0"))
TRUST_PENALTY_HIGH_TABS:         float = float(os.getenv("DE_TRUST_TABS",      "12.0"))
TRUST_PENALTY_COPYPASTE:         float = float(os.getenv("DE_TRUST_CP",        "8.0"))
TRUST_PENALTY_COPYPASTE_SEVERE:  float = float(os.getenv("DE_TRUST_CP_SEV",    "20.0"))
TRUST_PENALTY_FACE_MISSING:      float = float(os.getenv("DE_TRUST_FACE",      "10.0"))
TRUST_PENALTY_MULTI_VOICE:       float = float(os.getenv("DE_TRUST_VOICE",     "12.0"))
TRUST_PENALTY_TIMEOUT_RATIO:     float = float(os.getenv("DE_TRUST_TIMEOUT",   "15.0"))
TRUST_PENALTY_CONSISTENCY_LOW:   float = float(os.getenv("DE_TRUST_CONSIST",   "10.0"))
TRUST_PENALTY_SKILL_MISMATCH:    float = float(os.getenv("DE_TRUST_SKILL",     "10.0"))

# ─────────────────────────────────────────────────────────────────────────────
# HIRING SIGNAL THRESHOLDS
# ─────────────────────────────────────────────────────────────────────────────

# Strong Hire: perf >= X AND trust >= Y AND risk = LOW
HIRE_STRONG_PERF_MIN:  float = float(os.getenv("DE_HIRE_STRONG_PERF",  "75.0"))
HIRE_STRONG_TRUST_MIN: float = float(os.getenv("DE_HIRE_STRONG_TRUST", "75.0"))

# Hire with Review: perf >= X AND trust >= Y
HIRE_REVIEW_PERF_MIN:  float = float(os.getenv("DE_HIRE_REVIEW_PERF",  "60.0"))
HIRE_REVIEW_TRUST_MIN: float = float(os.getenv("DE_HIRE_REVIEW_TRUST", "55.0"))

# Further Review Needed: perf >= X OR trust >= Y (but not strong enough for Hire)
HIRE_FURTHER_PERF_MIN: float = float(os.getenv("DE_HIRE_FURTHER_PERF", "42.0"))

# Do Not Hire: everything below Further Review or HIGH risk

# ─────────────────────────────────────────────────────────────────────────────
# SUSPICIOUS PERCENTAGE COMPUTATION WEIGHTS
# These determine how much each behavioral factor contributes to susp %
# ─────────────────────────────────────────────────────────────────────────────

SUSP_WEIGHT_WARNINGS:    float = float(os.getenv("DE_SW_WARNINGS",    "0.25"))
SUSP_WEIGHT_TABS:        float = float(os.getenv("DE_SW_TABS",        "0.20"))
SUSP_WEIGHT_COPYPASTE:   float = float(os.getenv("DE_SW_COPYPASTE",   "0.15"))
SUSP_WEIGHT_FACE:        float = float(os.getenv("DE_SW_FACE",        "0.15"))
SUSP_WEIGHT_VOICE:       float = float(os.getenv("DE_SW_VOICE",       "0.10"))
SUSP_WEIGHT_TIMEOUTS:    float = float(os.getenv("DE_SW_TIMEOUTS",    "0.10"))
SUSP_WEIGHT_BEHAVIOR:    float = float(os.getenv("DE_SW_BEHAVIOR",    "0.05"))

# ─────────────────────────────────────────────────────────────────────────────
# AI SUMMARY CONFIG
# ─────────────────────────────────────────────────────────────────────────────

DE_AI_ENABLED:     bool = os.getenv("DE_AI_ENABLED", "true").lower() in ("1", "true", "yes")
DE_AI_MAX_RETRIES: int  = int(os.getenv("DE_AI_MAX_RETRIES", "2"))
