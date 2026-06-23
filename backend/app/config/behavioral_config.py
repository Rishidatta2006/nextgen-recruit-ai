"""
config/behavioral_config.py
----------------------------
All tunable weights and thresholds for the Behavioral Tracking &
Cheating Detection System.

Change values here to adjust sensitivity — no code changes required.
"""

# ── Scoring Weights (must sum to 1.0) ─────────────────────────────────────────
WEIGHT_PASTE        = 0.35   # paste events carry the most signal
WEIGHT_IDLE         = 0.25   # long inactivity before submitting is suspicious
WEIGHT_LARGE_INSERT = 0.25   # sudden large code blocks = red flag
WEIGHT_SPEED_ANOMALY = 0.15  # unrealistic typing speed

# ── Paste Score ────────────────────────────────────────────────────────────────
PASTE_SCORE_PER_EVENT: float = 15.0   # points added per paste event
PASTE_SCORE_MAX:       float = 100.0

# ── Idle Score ─────────────────────────────────────────────────────────────────
IDLE_SCORE_MULTIPLIER: float = 1.2    # amplify idle ratio
IDLE_SCORE_MAX:        float = 100.0
IDLE_GAP_SECONDS:      float = 30.0   # keystroke gap > this is "idle"

# ── Large Insert Score ─────────────────────────────────────────────────────────
LARGE_INSERT_SCORE_PER_EVENT: float = 25.0
LARGE_INSERT_SCORE_MAX:       float = 100.0
LARGE_INSERT_CHAR_THRESHOLD:  int   = 80   # # chars added in a single paste/insert

# ── Speed Anomaly ──────────────────────────────────────────────────────────────
MAX_HUMAN_WPM: float = 200.0   # avg_wpm > this → speed anomaly flag
SPEED_ANOMALY_SCORE: float = 100.0

# ── Risk Level Boundaries ──────────────────────────────────────────────────────
RISK_SAFE_MAX:       float = 30.0
RISK_SUSPICIOUS_MAX: float = 70.0
# above 70 → high_risk

# ── WebSocket Alert Thresholds ─────────────────────────────────────────────────
# Only broadcast WS alerts for events with severity >= these levels
HIGH_SEVERITY_EVENTS = {
    "paste",
    "large_insert",
    "tab_switch",
    "fullscreen_exit",
}
MEDIUM_SEVERITY_EVENTS = {
    "window_blur",
    "idle_detected",
}

# ── Frontend Batch Settings ───────────────────────────────────────────────────
MAX_EVENTS_PER_BATCH: int = 200    # reject batches larger than this (anti-flood)
MAX_EVENT_AGE_SECONDS: float = 60.0  # client_ts older than this is suspicious

# ── Pattern Detection ──────────────────────────────────────────────────────────
# Used by detect_patterns() to flag behavioral anomalies
PATTERN_PASTE_ONLY_THRESHOLD:      int   = 200  # chars with 0 keystrokes = copy-only
PATTERN_NO_EDIT_RATIO_THRESHOLD:   float = 0.05 # editing ratio below 5% = no real coding
PATTERN_SUDDEN_COMPLETE_THRESHOLD: int   = 3    # large inserts with few prior keystrokes
