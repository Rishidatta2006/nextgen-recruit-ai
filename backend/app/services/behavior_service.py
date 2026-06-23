"""
services/behavior_service.py
------------------------------
Behavioral signal analysis for AI interviews — v3.0 (Enterprise).

IMPORTANT: This module computes observable behavioral SIGNALS only.
It does NOT claim to detect emotions, psychological states, or definitive cheating.
All outputs are described as "risk indicators" and "suspicious behavior signals."

v3.0 additions:
  - copy_paste_events, inactivity_events tracking
  - background_noise_level, multiple_voices_detected signals
  - compute_trust_contribution(): maps behavior → trust deduction
  - aggregate_session_behavior(): full-session rollup for summary prompt
"""

import logging
from typing import Optional

logger = logging.getLogger(__name__)


# ─────────────────────────────────────────────────────────────────────────────
# WORD COUNT
# ─────────────────────────────────────────────────────────────────────────────

def compute_word_count(transcript: str) -> int:
    """Count words in a transcript. Returns 0 for empty/None."""
    if not transcript:
        return 0
    return len(transcript.strip().split())


# ─────────────────────────────────────────────────────────────────────────────
# PER-ANSWER BEHAVIOR ANALYSIS
# ─────────────────────────────────────────────────────────────────────────────

def analyze_behavior(
    transcript: str,
    response_delay_ms:        Optional[int]   = None,
    answer_duration_ms:       Optional[int]   = None,
    tab_switch_count:         Optional[int]   = None,
    copy_paste_events:        Optional[int]   = None,
    inactivity_events:        Optional[int]   = None,
    # Visual signals — from CameraMonitor (face-api.js)
    face_visible_pct:         Optional[float] = None,
    looking_away_events:      Optional[int]   = None,
    face_missing_events:      Optional[int]   = None,
    engagement_level:         Optional[str]   = None,
    # Audio environment signals
    background_noise_level:   Optional[str]   = None,  # "low"|"medium"|"high"
    multiple_voices_detected: Optional[bool]  = None,
) -> dict:
    """
    Compute per-answer behavioral risk indicators.

    Returns a dict with behavior_signal_score (0-100) and categorized flags.
    Higher score = more engaged, lower = more risk indicators.

    NOTE: These are SIGNALS, not proof of misconduct.
    """
    word_count   = compute_word_count(transcript)
    delay_ms     = response_delay_ms  if response_delay_ms  is not None else 0
    duration_ms  = answer_duration_ms if answer_duration_ms is not None else 0
    tab_switches = tab_switch_count   if tab_switch_count   is not None else 0
    cp_events    = copy_paste_events  if copy_paste_events  is not None else 0
    inac_events  = inactivity_events  if inactivity_events  is not None else 0

    has_visual   = face_visible_pct is not None
    face_pct     = float(face_visible_pct)  if has_visual else None
    away_evts    = int(looking_away_events) if looking_away_events  is not None else None
    miss_evts    = int(face_missing_events) if face_missing_events  is not None else None
    eng_lvl      = str(engagement_level)    if engagement_level     is not None else None
    bg_noise     = str(background_noise_level).lower() if background_noise_level else None
    multi_voice  = bool(multiple_voices_detected) if multiple_voices_detected is not None else False

    flags: list[str] = []
    suspicious_flags: list[str] = []  # higher-severity flags
    score_deductions = 0.0

    # ── Answer length ─────────────────────────────────────────────────────────
    if word_count == 0:
        flags.append("no_answer_detected")
        score_deductions += 40
    elif word_count < 10:
        flags.append("very_short_answer")
        score_deductions += 20
    elif word_count < 25:
        flags.append("brief_answer")
        score_deductions += 5

    # ── Response delay ────────────────────────────────────────────────────────
    if delay_ms > 30_000:
        flags.append("excessive_response_delay")
        score_deductions += 20
    elif delay_ms > 15_000:
        flags.append("long_response_delay")
        score_deductions += 10
    elif delay_ms > 8_000:
        flags.append("moderate_response_delay")
        score_deductions += 5

    # ── Answer duration ───────────────────────────────────────────────────────
    if 0 < duration_ms < 5_000:
        flags.append("very_brief_recording")
        score_deductions += 10

    # ── Tab / focus switches ──────────────────────────────────────────────────
    if tab_switches >= 5:
        suspicious_flags.append("frequent_tab_switches")
        score_deductions += 25
    elif tab_switches >= 3:
        suspicious_flags.append("multiple_tab_switches")
        score_deductions += 15
    elif tab_switches >= 1:
        flags.append("tab_switched_once")
        score_deductions += 5

    # ── Copy-paste events (NEW v3.0) ──────────────────────────────────────────
    if cp_events >= 3:
        suspicious_flags.append("multiple_copy_paste_detected")
        score_deductions += 20
    elif cp_events >= 1:
        suspicious_flags.append("copy_paste_detected")
        score_deductions += 10

    # ── Inactivity (NEW v3.0) ─────────────────────────────────────────────────
    if inac_events >= 3:
        flags.append("repeated_inactivity")
        score_deductions += 10
    elif inac_events >= 1:
        flags.append("brief_inactivity")
        score_deductions += 3

    # ── Visual signals ────────────────────────────────────────────────────────
    if has_visual and face_pct is not None:
        if face_pct < 20:
            suspicious_flags.append("face_mostly_absent")
            score_deductions += 25
        elif face_pct < 50:
            flags.append("face_frequently_absent")
            score_deductions += 15
        elif face_pct < 70:
            flags.append("face_partially_absent")
            score_deductions += 8
        elif face_pct >= 85:
            flags.append("face_consistently_present")  # positive signal

        if away_evts is not None:
            if away_evts >= 8:
                suspicious_flags.append("frequently_looking_away")
                score_deductions += 15
            elif away_evts >= 4:
                flags.append("repeatedly_looking_away")
                score_deductions += 8
            elif away_evts >= 2:
                flags.append("occasionally_looking_away")
                score_deductions += 4

        if miss_evts is not None:
            if miss_evts >= 4:
                suspicious_flags.append("face_missing_multiple_times")
                score_deductions += 18
            elif miss_evts >= 2:
                flags.append("face_missing_multiple_times")
                score_deductions += 10
            elif miss_evts >= 1:
                flags.append("face_missing_briefly")
                score_deductions += 4

        if eng_lvl == "low":
            flags.append("low_visual_engagement")
            score_deductions += 8
        elif eng_lvl == "high":
            score_deductions = max(0, score_deductions - 5)  # small positive signal

    # ── Audio environment (NEW v3.0) ──────────────────────────────────────────
    if bg_noise == "high":
        suspicious_flags.append("high_background_noise")
        score_deductions += 8
    elif bg_noise == "medium":
        flags.append("moderate_background_noise")
        score_deductions += 3

    if multi_voice:
        suspicious_flags.append("multiple_voices_detected")
        score_deductions += 15

    # ── Final score ───────────────────────────────────────────────────────────
    behavior_signal_score = max(0.0, min(100.0, 100.0 - score_deductions))

    # ── Signal label ──────────────────────────────────────────────────────────
    if behavior_signal_score >= 75:
        signal_label = "engaged"
    elif behavior_signal_score >= 50:
        signal_label = "neutral"
    elif behavior_signal_score >= 25:
        signal_label = "low_engagement"
    else:
        signal_label = "high_risk"

    # ── Risk level ────────────────────────────────────────────────────────────
    n_suspicious = len(suspicious_flags)
    if n_suspicious >= 3 or score_deductions >= 60:
        risk_label = "HIGH"
    elif n_suspicious >= 1 or score_deductions >= 30:
        risk_label = "MEDIUM"
    else:
        risk_label = "LOW"

    result = {
        "word_count":             word_count,
        "response_delay_ms":      delay_ms,
        "answer_duration_ms":     duration_ms,
        "tab_switch_count":       tab_switches,
        "copy_paste_events":      cp_events,
        "inactivity_events":      inac_events,
        "face_visible_pct":       face_pct,
        "looking_away_events":    away_evts,
        "face_missing_events":    miss_evts,
        "engagement_level":       eng_lvl,
        "background_noise_level": bg_noise,
        "multiple_voices":        multi_voice,
        "behavior_signal_score":  round(behavior_signal_score, 1),
        "signal_label":           signal_label,
        "risk_label":             risk_label,
        "flags":                  flags,
        "suspicious_flags":       suspicious_flags,
    }

    logger.info(
        "[BEHAVIOR] q#? | words=%d delay=%dms dur=%dms tabs=%d cp=%d inac=%d "
        "face=%s away=%s missing=%s noise=%s voices=%s "
        "score=%.1f label=%s risk=%s suspflags=%s",
        word_count, delay_ms, duration_ms, tab_switches, cp_events, inac_events,
        f"{face_pct:.0f}%" if face_pct is not None else "n/a",
        away_evts, miss_evts, bg_noise, multi_voice,
        behavior_signal_score, signal_label, risk_label, suspicious_flags,
    )

    return result


# ─────────────────────────────────────────────────────────────────────────────
# TRUST CONTRIBUTION (used in summary trust model)
# ─────────────────────────────────────────────────────────────────────────────

def compute_trust_contribution(behavior: dict) -> float:
    """
    Map a single answer's behavioral signals to a trust deduction (0-35).
    Used by the summary generator to compute session-wide trust_score.
    """
    deduction = 0.0
    n_susp = len(behavior.get("suspicious_flags", []))
    score  = behavior.get("behavior_signal_score", 100)
    # More suspicious flags → higher trust deduction for this answer
    deduction += n_susp * 5
    if score < 40:
        deduction += 10
    elif score < 60:
        deduction += 5
    return min(35.0, deduction)


# ─────────────────────────────────────────────────────────────────────────────
# SESSION AGGREGATE (used in summary generation)
# ─────────────────────────────────────────────────────────────────────────────

def aggregate_session_behavior(answers_data: list[dict], total_warnings: int = 0) -> dict:
    """
    Aggregate behavioral signals across all answers for final summary prompt.

    Parameters
    ----------
    answers_data : list[dict]
        List of AIInterviewAnswer-derived dicts (each has behavior fields).
    total_warnings : int
        Total monitoring warning events issued during the session.

    Returns
    -------
    dict
        Aggregated metrics used in summary generation.
    """
    if not answers_data:
        return {"total_warnings": total_warnings}

    total_words   = sum(a.get("word_count", 0) or 0 for a in answers_data)
    total_tabs    = sum(a.get("tab_switch_count", 0) or 0 for a in answers_data)
    total_cp      = sum(a.get("copy_paste_events", 0) or 0 for a in answers_data)
    total_inac    = sum(a.get("inactivity_events", 0) or 0 for a in answers_data)

    delays        = [a["response_delay_ms"] for a in answers_data if (a.get("response_delay_ms") or 0) > 0]
    avg_delay     = round(sum(delays) / len(delays), 0) if delays else 0

    face_pcts     = [a["face_visible_pct"] for a in answers_data if a.get("face_visible_pct") is not None]
    avg_face_pct  = round(sum(face_pcts) / len(face_pcts), 1) if face_pcts else None

    away_events   = sum(a.get("looking_away_events", 0) or 0 for a in answers_data)
    missing_events = sum(a.get("face_missing_events", 0) or 0 for a in answers_data)

    multi_voice_count = sum(1 for a in answers_data if a.get("multiple_voices_detected"))
    high_noise_count  = sum(1 for a in answers_data if a.get("background_noise_level") == "high")

    eng_levels    = [a["engagement_level"] for a in answers_data if a.get("engagement_level")]
    dominant_eng  = max(set(eng_levels), key=eng_levels.count) if eng_levels else None

    behavior_scores = [a["behavior_signal_score"] for a in answers_data if a.get("behavior_signal_score") is not None]
    avg_behavior_score = round(sum(behavior_scores) / len(behavior_scores), 1) if behavior_scores else 100.0

    return {
        "total_word_count":       total_words,
        "total_tab_switches":     total_tabs,
        "total_copy_paste":       total_cp,
        "total_inactivity":       total_inac,
        "avg_response_delay_ms":  avg_delay,
        "answer_count":           len(answers_data),
        "avg_face_visible_pct":   avg_face_pct,
        "total_looking_away":     away_events,
        "total_face_missing":     missing_events,
        "dominant_engagement":    dominant_eng,
        "multi_voice_answers":    multi_voice_count,
        "high_noise_answers":     high_noise_count,
        "avg_behavior_score":     avg_behavior_score,
        "total_warnings":         total_warnings,
    }
