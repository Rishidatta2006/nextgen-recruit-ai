"""
services/decision_engine.py
----------------------------
Decision Engine — enterprise-grade hiring recommendation system.

Combines three layers:
  1. Structured Scoring Layer   — weighted category scores from raw interview data
  2. Rule-Based Risk Layer      — deterministic risk trigger detection
  3. AI Reasoning Layer         — Ollama-generated narrative explanation

Outputs per candidate (all stored in ai_interview_sessions):
  ┌─────────────────────────────────────────────────────────────────┐
  │ performance_score  (0–100)   — weighted answer quality          │
  │ suspicious_percentage (0–100) — behavioral concern level        │
  │ trust_score        (0–100)   — overall trustworthiness          │
  │ risk_level         LOW|MEDIUM|HIGH                              │
  │ hiring_signal      Strong Hire / Hire with Review /             │
  │                    Further Review Needed / Do Not Hire          │
  │ score_breakdown    JSON — per-category scores                   │
  │ risk_triggers      JSON — list of triggered risk rules          │
  │ decision_summary   Text — short AI narrative                    │
  │ recommendation_reason Text — detailed AI explanation            │
  │ strengths          JSON — list of candidate strengths           │
  │ weaknesses         JSON — list of improvement areas             │
  └─────────────────────────────────────────────────────────────────┘

Explainability: every score computation step is logged at INFO level
so decisions can be reproduced from stored interview data.

v1.0 — Initial enterprise implementation
"""

import json
import logging
import re
import time
from typing import Any, Optional

import httpx

from app.config.ai_interview_config import (
    OLLAMA_BASE_URL, OLLAMA_MODEL, OLLAMA_TIMEOUT,
    OLLAMA_MAX_RETRIES, OLLAMA_RETRY_DELAY,
)
from app.config import decision_config as DC
from app.config.decision_prompts import DECISION_SUMMARY_PROMPT

logger = logging.getLogger(__name__)


# ─────────────────────────────────────────────────────────────────────────────
# INTERNAL HELPERS
# ─────────────────────────────────────────────────────────────────────────────

def _clamp(val: Any, lo: float = 0.0, hi: float = 100.0, default: float = 50.0) -> float:
    """Safely clamp value to [lo, hi], returning default on failure."""
    try:
        return max(lo, min(hi, float(val)))
    except (TypeError, ValueError):
        return default


def _safe_avg(values: list, default: float = 0.0) -> float:
    """Average a list, returning default for empty/None."""
    clean = [float(v) for v in values if v is not None]
    return round(sum(clean) / len(clean), 2) if clean else default


def _extract_json_safe(raw: str) -> Optional[dict]:
    """Multi-strategy JSON extraction from raw LLM output."""
    if not raw:
        return None
    # Strategy 1: direct parse
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        pass
    # Strategy 2: markdown block
    md = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", raw, re.DOTALL)
    if md:
        try:
            return json.loads(md.group(1))
        except json.JSONDecodeError:
            pass
    # Strategy 3: first { ... } block
    brace = re.search(r"\{.*\}", raw, re.DOTALL)
    if brace:
        try:
            return json.loads(brace.group(0))
        except json.JSONDecodeError:
            pass
    logger.warning("[DECISION-ENGINE] JSON parse failed. Raw preview: %s", raw[:400])
    return None


# ─────────────────────────────────────────────────────────────────────────────
# LAYER 1 — STRUCTURED SCORING
# ─────────────────────────────────────────────────────────────────────────────

def compute_weighted_scores(answers: list[dict]) -> dict:
    """
    Compute normalized per-category scores from all answer-level signals.

    Returns score_breakdown dict (all values 0–100) plus a weighted
    performance_score.

    Parameters
    ----------
    answers : list of dicts — each dict is one AIInterviewAnswer row,
              expected keys: score, confidence_score, skill_match_score,
              clarity_score, reasoning_score, consistency_score,
              behavior_signal_score, time_expired
    """
    if not answers:
        logger.warning("[DECISION-ENGINE] compute_weighted_scores: no answers — returning zeros")
        return {
            "technical_performance": 0.0,
            "reasoning":             0.0,
            "communication":         0.0,
            "skill_validation":      0.0,
            "consistency":           0.0,
            "integrity_monitoring":  0.0,
            "weighted_performance":  0.0,
        }

    n = len(answers)

    # ── Technical Performance ─────────────────────────────────────────────────
    # Primary signal: correctness score (score field) + skill_match_score
    raw_scores      = [a.get("score") for a in answers]
    skill_scores    = [a.get("skill_match_score") for a in answers]
    score_avg       = _safe_avg(raw_scores, 0.0)
    skill_match_avg = _safe_avg(skill_scores, score_avg)
    technical_performance = round((score_avg * 0.65) + (skill_match_avg * 0.35), 2)

    # ── Reasoning ────────────────────────────────────────────────────────────
    # Primary: reasoning_score; secondary: confidence_score
    reasoning_scores    = [a.get("reasoning_score") for a in answers]
    confidence_scores   = [a.get("confidence_score") for a in answers]
    reasoning_avg       = _safe_avg(reasoning_scores, score_avg)
    confidence_avg      = _safe_avg(confidence_scores, score_avg)
    reasoning = round((reasoning_avg * 0.70) + (confidence_avg * 0.30), 2)

    # ── Communication ─────────────────────────────────────────────────────────
    # Primary: clarity_score. Also reward adequate word count.
    clarity_scores = [a.get("clarity_score") for a in answers]
    word_counts    = [a.get("word_count", 0) or 0 for a in answers]
    clarity_avg    = _safe_avg(clarity_scores, score_avg)
    avg_words      = sum(word_counts) / n if n else 0
    # Word count bonus: penalty if avg words < 20, bonus up to 10 if avg words > 80
    word_bonus     = max(-15.0, min(10.0, (avg_words - 20) * 0.25))
    communication  = round(_clamp(clarity_avg + word_bonus), 2)

    # ── Skill Validation ──────────────────────────────────────────────────────
    # Compare skill_match_score vs overall score — larger gap = mismatch
    if skill_scores and len([s for s in skill_scores if s is not None]) >= 1:
        skill_validation_scores = [float(s) for s in skill_scores if s is not None]
        skill_base  = _safe_avg(skill_validation_scores)
        # Cross-check: if score avg is significantly higher than skill_match, flag mismatch
        mismatch_gap = max(0.0, score_avg - skill_base)
        mismatch_penalty = min(20.0, mismatch_gap * 0.3)  # up to -20 for big mismatch
        skill_validation = round(_clamp(skill_base - mismatch_penalty), 2)
    else:
        skill_validation = round(score_avg, 2)

    # ── Consistency ───────────────────────────────────────────────────────────
    # Primary: consistency_score. Also measure std dev of scores — high variance = less consistent.
    consistency_scores   = [a.get("consistency_score") for a in answers]
    consistency_avg      = _safe_avg(consistency_scores, 50.0)
    if len(raw_scores) >= 2:
        clean_scores    = [float(s) for s in raw_scores if s is not None]
        mean_s          = sum(clean_scores) / len(clean_scores)
        variance        = sum((s - mean_s) ** 2 for s in clean_scores) / len(clean_scores)
        std_dev         = variance ** 0.5
        # High std dev (> 30) means inconsistent → penalize
        std_penalty     = min(20.0, max(0, (std_dev - 15) * 0.5))
    else:
        std_penalty = 0.0
    consistency = round(_clamp(consistency_avg - std_penalty), 2)

    # ── Integrity / Monitoring ────────────────────────────────────────────────
    # Use behavior_signal_score (already computed per-answer), inversely penalized by flags
    beh_scores = [a.get("behavior_signal_score") for a in answers]
    beh_avg    = _safe_avg(beh_scores, 80.0)
    # Time expiry penalty: each timed-out question deducts points
    timeouts   = sum(1 for a in answers if a.get("time_expired"))
    timeout_ratio = timeouts / n if n else 0.0
    timeout_penalty = min(30.0, timeout_ratio * 60.0)
    integrity_monitoring = round(_clamp(beh_avg - timeout_penalty), 2)

    # ── Weighted Performance Score ────────────────────────────────────────────
    weighted_performance = round(
        technical_performance * DC.WEIGHT_TECHNICAL_PERFORMANCE +
        reasoning             * DC.WEIGHT_REASONING             +
        communication         * DC.WEIGHT_COMMUNICATION         +
        skill_validation      * DC.WEIGHT_SKILL_VALIDATION       +
        consistency           * DC.WEIGHT_CONSISTENCY            +
        integrity_monitoring  * DC.WEIGHT_INTEGRITY,
        2
    )

    score_breakdown = {
        "technical_performance": _clamp(technical_performance),
        "reasoning":             _clamp(reasoning),
        "communication":         _clamp(communication),
        "skill_validation":      _clamp(skill_validation),
        "consistency":           _clamp(consistency),
        "integrity_monitoring":  _clamp(integrity_monitoring),
        "weighted_performance":  _clamp(weighted_performance),
    }

    logger.info(
        "[DECISION-ENGINE] Score breakdown — tech=%.1f reasoning=%.1f comm=%.1f "
        "skill=%.1f consist=%.1f integrity=%.1f → weighted=%.1f",
        technical_performance, reasoning, communication,
        skill_validation, consistency, integrity_monitoring,
        weighted_performance,
    )
    return score_breakdown


def compute_suspicious_percentage(
    answers: list[dict],
    session_data: dict,
) -> tuple[float, list[str]]:
    """
    Compute a transparent suspicious_percentage (0–100) and a list of
    human-readable risk_triggers from behavioral + monitoring data.

    Parameters
    ----------
    answers      : list[dict] — answer-level behavioral fields
    session_data : dict — session-level signals:
                    total_warnings, status, total_tab_switches,
                    total_copy_paste, avg_face_visible_pct,
                    multi_voice_answers, total_face_missing, total_looking_away,
                    total_inactivity, avg_behavior_score, high_noise_answers

    Returns
    -------
    (suspicious_percentage, risk_triggers_list)
    """
    triggers: list[str] = []
    component_scores: dict[str, float] = {}  # named components for transparency

    warnings      = session_data.get("total_warnings", 0) or 0
    status        = session_data.get("status", "completed")
    total_tabs    = session_data.get("total_tab_switches", 0) or 0
    total_cp      = session_data.get("total_copy_paste", 0) or 0
    avg_face      = session_data.get("avg_face_visible_pct")
    multi_voice   = session_data.get("multi_voice_answers", 0) or 0
    face_missing  = session_data.get("total_face_missing", 0) or 0
    high_noise    = session_data.get("high_noise_answers", 0) or 0
    avg_beh       = session_data.get("avg_behavior_score", 100.0) or 100.0

    n = len(answers) if answers else 1
    timeouts = sum(1 for a in answers if (answers and a.get("time_expired")))
    timeout_ratio = timeouts / n

    # ── Warning component (0–100) ─────────────────────────────────────────────
    if status == "terminated":
        warn_score = 100.0
        triggers.append("Interview terminated due to policy violations")
    elif warnings >= DC.SUSP_WARNINGS_HIGH:
        warn_score = min(100, 40 + warnings * 15)
        triggers.append(f"{warnings} monitoring warnings issued during interview")
    elif warnings >= DC.SUSP_WARNINGS_MED:
        warn_score = 25.0
        triggers.append(f"{warnings} monitoring warning(s) issued")
    else:
        warn_score = 0.0
    component_scores["warnings"] = warn_score

    # ── Tab switch component (0–100) ──────────────────────────────────────────
    if total_tabs >= DC.SUSP_TAB_SWITCH_HIGH:
        tab_score = min(100, 50 + (total_tabs - DC.SUSP_TAB_SWITCH_HIGH) * 5)
        triggers.append(f"Frequent tab/focus switches detected ({total_tabs} events)")
    elif total_tabs >= DC.SUSP_TAB_SWITCH_MED:
        tab_score = 60.0
        triggers.append(f"Multiple tab switches detected ({total_tabs} events)")
    elif total_tabs >= DC.SUSP_TAB_SWITCH_LOW:
        tab_score = 25.0
        triggers.append(f"Tab switches detected ({total_tabs} events)")
    else:
        tab_score = 0.0
    component_scores["tab_switches"] = tab_score

    # ── Copy-paste component (0–100) ──────────────────────────────────────────
    if total_cp >= DC.SUSP_COPYPASTE_HIGH:
        cp_score = min(100, 60 + (total_cp - DC.SUSP_COPYPASTE_HIGH) * 8)
        triggers.append(f"Significant copy-paste activity ({total_cp} events)")
    elif total_cp >= DC.SUSP_COPYPASTE_ANY:
        cp_score = 35.0
        triggers.append(f"Copy-paste events detected ({total_cp} events)")
    else:
        cp_score = 0.0
    component_scores["copy_paste"] = cp_score

    # ── Face presence component (0–100) ───────────────────────────────────────
    if avg_face is not None:
        if avg_face < DC.SUSP_FACE_MISSING_HIGH:
            face_score = min(100, 60 + (DC.SUSP_FACE_MISSING_HIGH - avg_face) * 1.5)
            triggers.append(f"Face frequently absent from camera ({avg_face:.0f}% presence)")
        elif avg_face < DC.SUSP_FACE_MISSING_MED:
            face_score = 35.0
            triggers.append(f"Reduced face presence during interview ({avg_face:.0f}%)")
        else:
            face_score = 0.0
    else:
        face_score = 0.0
    component_scores["face_presence"] = face_score

    # ── Multiple voices component (0–100) ─────────────────────────────────────
    if multi_voice >= DC.SUSP_MULTI_VOICE_HIGH:
        voice_score = min(100, 50 + (multi_voice - DC.SUSP_MULTI_VOICE_HIGH) * 10)
        triggers.append(f"Multiple voices detected in {multi_voice} answers (possible coaching)")
    elif multi_voice >= DC.SUSP_MULTI_VOICE_ANY:
        voice_score = 40.0
        triggers.append(f"Additional voice detected during interview ({multi_voice} answer(s))")
    else:
        voice_score = 0.0
    component_scores["multiple_voices"] = voice_score

    # ── Timeout / non-response component (0–100) ──────────────────────────────
    if timeout_ratio >= DC.SUSP_TIMEOUT_RATIO_HIGH:
        tout_score = min(100, 70 + timeout_ratio * 30)
        triggers.append(f"{timeouts}/{n} questions timed out or unanswered ({timeout_ratio:.0%})")
    elif timeout_ratio >= DC.SUSP_TIMEOUT_RATIO_MED:
        tout_score = 50.0
        triggers.append(f"{timeouts}/{n} questions timed out ({timeout_ratio:.0%})")
    else:
        tout_score = 0.0
    component_scores["timeouts"] = tout_score

    # ── Behavior score component (0–100, inverted) ─────────────────────────────
    # Low avg behavior score = more suspicious
    beh_gap = max(0.0, 70.0 - avg_beh)  # gap below threshold of 70
    beh_score = min(100, beh_gap * 1.5)
    component_scores["behavior_signal"] = beh_score

    # ── Weighted composite suspicious_percentage ──────────────────────────────
    suspicious_percentage = (
        component_scores["warnings"]       * DC.SUSP_WEIGHT_WARNINGS  +
        component_scores["tab_switches"]   * DC.SUSP_WEIGHT_TABS      +
        component_scores["copy_paste"]     * DC.SUSP_WEIGHT_COPYPASTE +
        component_scores["face_presence"]  * DC.SUSP_WEIGHT_FACE      +
        component_scores["multiple_voices"]* DC.SUSP_WEIGHT_VOICE     +
        component_scores["timeouts"]       * DC.SUSP_WEIGHT_TIMEOUTS  +
        component_scores["behavior_signal"]* DC.SUSP_WEIGHT_BEHAVIOR
    )
    suspicious_percentage = round(_clamp(suspicious_percentage), 2)

    logger.info(
        "[DECISION-ENGINE] Suspicious%=%.1f | components=%s | triggers=%d",
        suspicious_percentage,
        {k: round(v, 1) for k, v in component_scores.items()},
        len(triggers),
    )
    return suspicious_percentage, triggers


def compute_trust_score(
    performance_score: float,
    suspicious_percentage: float,
    risk_triggers: list[str],
    answers: list[dict],
    session_data: dict,
) -> float:
    """
    Compute trust_score (0–100) using performance as baseline and
    applying deterministic trust penalties for each risk condition.

    Explainability: each deduction is logged with its reason.
    """
    # Base trust starts from performance
    base_trust = performance_score
    total_deduction = 0.0
    deduction_log: list[str] = []

    warnings  = session_data.get("total_warnings", 0) or 0
    status    = session_data.get("status", "completed")
    total_cp  = session_data.get("total_copy_paste", 0) or 0
    total_tabs = session_data.get("total_tab_switches", 0) or 0
    avg_face  = session_data.get("avg_face_visible_pct")
    multi_voice = session_data.get("multi_voice_answers", 0) or 0
    n         = len(answers) if answers else 1
    timeouts  = sum(1 for a in answers if (answers and a.get("time_expired")))
    timeout_ratio = timeouts / n

    # Penalty: interview terminated
    if status == "terminated":
        d = DC.TRUST_PENALTY_TERMINATION
        total_deduction += d
        deduction_log.append(f"Interview terminated due to violations: -{d:.0f}")

    # Penalty: monitoring warnings
    if warnings > 0:
        d = min(30.0, warnings * DC.TRUST_PENALTY_PER_WARNING)
        total_deduction += d
        deduction_log.append(f"{warnings} warning(s): -{d:.0f}")

    # Penalty: high tab switching
    if total_tabs >= DC.SUSP_TAB_SWITCH_MED:
        d = DC.TRUST_PENALTY_HIGH_TABS
        total_deduction += d
        deduction_log.append(f"Frequent tab switches ({total_tabs}): -{d:.0f}")
    elif total_tabs >= DC.SUSP_TAB_SWITCH_LOW:
        d = DC.TRUST_PENALTY_HIGH_TABS * 0.4
        total_deduction += d
        deduction_log.append(f"Tab switches ({total_tabs}): -{d:.0f}")

    # Penalty: copy-paste
    if total_cp >= DC.SUSP_COPYPASTE_HIGH:
        d = DC.TRUST_PENALTY_COPYPASTE_SEVERE
        total_deduction += d
        deduction_log.append(f"Severe copy-paste ({total_cp} events): -{d:.0f}")
    elif total_cp >= DC.SUSP_COPYPASTE_ANY:
        d = DC.TRUST_PENALTY_COPYPASTE
        total_deduction += d
        deduction_log.append(f"Copy-paste detected ({total_cp}): -{d:.0f}")

    # Penalty: face camera absence
    if avg_face is not None and avg_face < DC.SUSP_FACE_MISSING_MED:
        d = DC.TRUST_PENALTY_FACE_MISSING
        total_deduction += d
        deduction_log.append(f"Low face presence ({avg_face:.0f}%): -{d:.0f}")

    # Penalty: multiple voices
    if multi_voice >= DC.SUSP_MULTI_VOICE_ANY:
        d = DC.TRUST_PENALTY_MULTI_VOICE
        total_deduction += d
        deduction_log.append(f"Multiple voices detected ({multi_voice} answer(s)): -{d:.0f}")

    # Penalty: high timeout ratio
    if timeout_ratio >= DC.SUSP_TIMEOUT_RATIO_MED:
        d = DC.TRUST_PENALTY_TIMEOUT_RATIO
        total_deduction += d
        deduction_log.append(f"High timeout rate ({timeout_ratio:.0%}): -{d:.0f}")

    # Penalty: low consistency
    consistency_vals = [a.get("consistency_score") for a in answers if a.get("consistency_score") is not None]
    if consistency_vals:
        avg_consist = sum(float(v) for v in consistency_vals) / len(consistency_vals)
        if avg_consist < 40:
            d = DC.TRUST_PENALTY_CONSISTENCY_LOW
            total_deduction += d
            deduction_log.append(f"Low answer consistency (avg={avg_consist:.0f}): -{d:.0f}")

    # Penalty: skill mismatch (raw score much higher than skill_match)
    raw_scores   = [float(a.get("score", 0)) for a in answers if a.get("score") is not None]
    skill_scores = [float(a.get("skill_match_score", 0)) for a in answers if a.get("skill_match_score") is not None]
    if raw_scores and skill_scores:
        avg_raw   = sum(raw_scores) / len(raw_scores)
        avg_skill = sum(skill_scores) / len(skill_scores)
        if (avg_raw - avg_skill) > DC.SKILL_MISMATCH_GAP:
            d = DC.TRUST_PENALTY_SKILL_MISMATCH
            total_deduction += d
            deduction_log.append(
                f"Skill mismatch: answer score ({avg_raw:.0f}) >> skill match ({avg_skill:.0f}): -{d:.0f}"
            )

    trust_score = round(_clamp(base_trust - total_deduction), 2)

    logger.info(
        "[DECISION-ENGINE] Trust score: base=%.1f deductions=[%s] → trust=%.1f",
        base_trust,
        "; ".join(deduction_log) if deduction_log else "none",
        trust_score,
    )
    return trust_score


# ─────────────────────────────────────────────────────────────────────────────
# LAYER 2 — RULE-BASED RISK DETERMINATION
# ─────────────────────────────────────────────────────────────────────────────

def determine_risk_level(
    performance_score: float,
    trust_score: float,
    suspicious_percentage: float,
    risk_triggers: list[str],
    session_data: dict,
    answers: list[dict],
) -> tuple[str, list[str]]:
    """
    Deterministic, explainable risk classification.

    Returns (risk_level: "LOW"|"MEDIUM"|"HIGH", risk_points_log: list[str])

    Risk points accumulate; once >= RISK_HIGH_POINTS → HIGH risk.
    """
    risk_points = 0
    risk_detail: list[str] = []

    status = session_data.get("status", "completed")
    warnings = session_data.get("total_warnings", 0) or 0
    total_cp = session_data.get("total_copy_paste", 0) or 0
    multi_voice = session_data.get("multi_voice_answers", 0) or 0
    n = len(answers) if answers else 1
    timeouts = sum(1 for a in answers if a.get("time_expired"))

    # Hard-coded HIGH triggers (each = 2 points to fast-track HIGH)
    if status == "terminated":
        risk_points += 2
        risk_detail.append("Interview terminated (policy violations) — automatic HIGH risk")

    if performance_score < DC.RISK_PERF_LOW_THRESHOLD:
        risk_points += 2
        risk_detail.append(f"Performance score critically low ({performance_score:.0f}/100)")

    if trust_score < DC.RISK_TRUST_LOW_THRESHOLD:
        risk_points += 2
        risk_detail.append(f"Trust score critically low ({trust_score:.0f}/100)")

    if suspicious_percentage >= DC.RISK_SUSP_HIGH_THRESHOLD:
        risk_points += 2
        risk_detail.append(f"Suspicious activity at {suspicious_percentage:.0f}% — HIGH threshold")

    if warnings >= DC.SUSP_WARNINGS_HIGH:
        risk_points += 1
        risk_detail.append(f"{warnings} monitoring warnings issued")

    if multi_voice >= DC.SUSP_MULTI_VOICE_HIGH:
        risk_points += 2
        risk_detail.append(f"Multiple voices detected in {multi_voice} answers (possible coaching)")

    # Medium-concern triggers (1 point each)
    if performance_score < DC.RISK_PERF_GOOD_THRESHOLD:
        risk_points += 1
        risk_detail.append(f"Below-average performance ({performance_score:.0f}/100)")

    if trust_score < DC.RISK_TRUST_MED_THRESHOLD:
        risk_points += 1
        risk_detail.append(f"Below-average trust score ({trust_score:.0f}/100)")

    if suspicious_percentage >= DC.RISK_SUSP_MED_THRESHOLD:
        risk_points += 1
        risk_detail.append(f"Elevated suspicious activity ({suspicious_percentage:.0f}%)")

    if total_cp >= DC.SUSP_COPYPASTE_HIGH:
        risk_points += 1
        risk_detail.append(f"Significant copy-paste events ({total_cp})")

    timeout_ratio = timeouts / n if n > 0 else 0
    if timeout_ratio >= DC.SUSP_TIMEOUT_RATIO_HIGH:
        risk_points += 1
        risk_detail.append(f"High question timeout rate ({timeout_ratio:.0%})")

    # Classify
    if risk_points >= DC.RISK_HIGH_POINTS:
        risk = "HIGH"
    elif risk_points >= DC.RISK_MED_POINTS:
        risk = "MEDIUM"
    else:
        risk = "LOW"

    logger.info(
        "[DECISION-ENGINE] Risk classification: %s | points=%d | triggers: %s",
        risk, risk_points, "; ".join(risk_detail) if risk_detail else "none",
    )
    return risk, risk_detail


def determine_hiring_signal(
    performance_score: float,
    trust_score: float,
    risk_level: str,
    suspicious_percentage: float,
) -> str:
    """
    Map scores + risk to hiring signal.

    Strong Hire     → high performance, low risk, high trust
    Hire with Review → good performance, medium concerns
    Further Review  → average performance, unclear trust
    Do Not Hire     → high risk or poor performance
    """
    # Absolute DO NOT HIRE conditions
    if risk_level == "HIGH":
        return "Do Not Hire"

    # Strong Hire
    if (
        performance_score >= DC.HIRE_STRONG_PERF_MIN and
        trust_score       >= DC.HIRE_STRONG_TRUST_MIN and
        risk_level        == "LOW" and
        suspicious_percentage < DC.RISK_SUSP_MED_THRESHOLD
    ):
        return "Strong Hire"

    # Hire with Review — good performance but some concerns
    if (
        performance_score >= DC.HIRE_REVIEW_PERF_MIN and
        trust_score       >= DC.HIRE_REVIEW_TRUST_MIN
    ):
        # Downgrade to Further Review if suspicious activity is elevated
        if suspicious_percentage >= DC.RISK_SUSP_MED_THRESHOLD:
            return "Further Review Needed"
        return "Hire with Review"

    # Further Review Needed
    if performance_score >= DC.HIRE_FURTHER_PERF_MIN:
        return "Further Review Needed"

    # Everything else
    return "Do Not Hire"


# ─────────────────────────────────────────────────────────────────────────────
# LAYER 3 — AI REASONING LAYER
# ─────────────────────────────────────────────────────────────────────────────

def generate_ai_decision_summary(
    candidate_name: str,
    job_title: str,
    job_skills: str,
    total_questions: int,
    performance_score: float,
    trust_score: float,
    suspicious_percentage: float,
    risk_level: str,
    hiring_signal: str,
    score_breakdown: dict,
    risk_triggers: list[str],
    answers: list[dict],
    session_data: dict,
) -> dict:
    """
    Call Ollama to generate recruiter-friendly narrative.

    Returns dict with keys:
      short_decision_summary, recommendation_reason,
      strengths, weaknesses, major_risk_factors

    On failure: returns safe, structured fallback (no placeholders).
    """
    if not DC.DE_AI_ENABLED:
        logger.info("[DECISION-ENGINE] AI summary disabled via config — using computed fallback")
        return _fallback_ai_summary(
            performance_score, trust_score, risk_level,
            hiring_signal, answers, risk_triggers,
        )

    # ── Build performance narrative from answer data ───────────────────────────
    perf_lines: list[str] = []
    strength_mentions: list[str] = []
    weakness_mentions: list[str] = []
    for i, a in enumerate(answers[:10]):  # cap to 10 for prompt length
        s = a.get("strength", "")
        w = a.get("weakness", "")
        score_val = a.get("score")
        q_type = a.get("question_type", "technical")
        if s and len(s.strip()) > 5:
            strength_mentions.append(s.strip()[:150])
        if w and len(w.strip()) > 5:
            weakness_mentions.append(w.strip()[:150])
        if score_val is not None:
            perf_lines.append(
                f"Q{i+1} [{q_type}][{a.get('question_difficulty','medium')}]: "
                f"score={float(score_val):.0f}/100 clarity={a.get('clarity_score',0):.0f} "
                f"reasoning={a.get('reasoning_score',0):.0f} skill_match={a.get('skill_match_score',0):.0f}"
            )

    performance_narrative = "\n".join(perf_lines) or "No individual scores available."
    consistency_trend = _compute_trend_text(answers)
    behavioral_summary = _format_behavioral_for_prompt(session_data)
    triggers_text = (
        "\n".join(f"⚠ {t}" for t in risk_triggers) if risk_triggers
        else "No significant risk triggers detected."
    )

    prompt = DECISION_SUMMARY_PROMPT.format(
        candidate_name   = candidate_name or "Candidate",
        job_title        = job_title or "the applied role",
        job_skills       = job_skills or "required skills",
        total_questions  = total_questions,
        performance_score= round(performance_score, 1),
        trust_score      = round(trust_score, 1),
        suspicious_percentage = round(suspicious_percentage, 1),
        risk_level       = risk_level,
        hiring_signal    = hiring_signal,
        score_technical  = round(score_breakdown.get("technical_performance", 0), 1),
        score_reasoning  = round(score_breakdown.get("reasoning", 0), 1),
        score_communication = round(score_breakdown.get("communication", 0), 1),
        score_skill_validation = round(score_breakdown.get("skill_validation", 0), 1),
        score_consistency= round(score_breakdown.get("consistency", 0), 1),
        score_integrity  = round(score_breakdown.get("integrity_monitoring", 0), 1),
        risk_triggers_text = triggers_text,
        performance_narrative = performance_narrative,
        behavioral_summary = behavioral_summary,
        consistency_trend = consistency_trend,
    )

    logger.info("[DECISION-ENGINE] Calling Ollama for decision narrative (signal=%s)", hiring_signal)

    raw = ""
    for attempt in range(1, DC.DE_AI_MAX_RETRIES + 1):
        try:
            with httpx.Client(timeout=OLLAMA_TIMEOUT) as client:
                resp = client.post(
                    f"{OLLAMA_BASE_URL}/api/generate",
                    json={"model": OLLAMA_MODEL, "prompt": prompt, "stream": False, "format": "json"},
                )
                resp.raise_for_status()
                raw = resp.json().get("response", "").strip()
                if raw:
                    break
        except Exception as exc:
            logger.warning("[DECISION-ENGINE] Ollama attempt %d/%d failed: %s", attempt, DC.DE_AI_MAX_RETRIES, exc)
            if attempt < DC.DE_AI_MAX_RETRIES:
                time.sleep(OLLAMA_RETRY_DELAY * attempt)

    if not raw:
        logger.error("[DECISION-ENGINE] All Ollama attempts failed — using computed fallback summary")
        return _fallback_ai_summary(
            performance_score, trust_score, risk_level,
            hiring_signal, answers, risk_triggers,
        )

    data = _extract_json_safe(raw)
    if not data:
        logger.error("[DECISION-ENGINE] Ollama response not parseable — using computed fallback")
        return _fallback_ai_summary(
            performance_score, trust_score, risk_level,
            hiring_signal, answers, risk_triggers,
        )

    # Validate and sanitize output
    def _safe_text(key: str, min_len: int = 20, fallback: str = "") -> str:
        val = str(data.get(key, "")).strip()
        bad = ["assessment unavailable", "n/a", "no data", "please review"]
        if len(val) < min_len or any(b in val.lower() for b in bad):
            return fallback
        return val[:2000]

    def _safe_list(key: str, min_items: int = 1) -> list:
        val = data.get(key, [])
        if isinstance(val, list) and len(val) >= min_items:
            return [str(item).strip()[:300] for item in val if str(item).strip()]
        return []

    short_summary = _safe_text("short_decision_summary", 20,
        _default_short_summary(performance_score, trust_score, risk_level, hiring_signal))
    rec_reason = _safe_text("recommendation_reason", 20,
        _default_recommendation_reason(performance_score, trust_score, hiring_signal, score_breakdown))

    strengths   = _safe_list("strengths", 1) or _default_strengths(answers, performance_score)
    weaknesses  = _safe_list("weaknesses", 1) or _default_weaknesses(answers, performance_score)
    risk_factors = _safe_list("major_risk_factors") or (risk_triggers[:3] if risk_level != "LOW" else [])

    logger.info("[DECISION-ENGINE] AI summary generated successfully (signal=%s)", hiring_signal)
    return {
        "short_decision_summary": short_summary,
        "recommendation_reason":  rec_reason,
        "strengths":              strengths,
        "weaknesses":             weaknesses,
        "major_risk_factors":     risk_factors,
    }


# ─────────────────────────────────────────────────────────────────────────────
# MAIN ORCHESTRATOR
# ─────────────────────────────────────────────────────────────────────────────

def run_decision_engine(
    session_id: int,
    candidate_name: str,
    job_title: str,
    job_skills: str,
    answers: list[dict],
    session_data: dict,
) -> dict:
    """
    Full Decision Engine pipeline.

    Parameters
    ----------
    session_id     : int — for logging
    candidate_name : str
    job_title      : str
    job_skills     : str
    answers        : list[dict] — all AIInterviewAnswer rows as dicts
    session_data   : dict — session-level signals including:
                       total_warnings, status, total_tab_switches,
                       total_copy_paste, avg_face_visible_pct,
                       multi_voice_answers, total_face_missing,
                       avg_behavior_score, high_noise_answers

    Returns
    -------
    Full decision result dict (ready to be stored in ai_interview_sessions)
    """
    logger.info(
        "[DECISION-ENGINE] Starting — session_id=%d candidate='%s' answers=%d",
        session_id, candidate_name, len(answers),
    )

    # ── Layer 1: Structured Scoring ──────────────────────────────────────────
    score_breakdown = compute_weighted_scores(answers)
    performance_score = score_breakdown["weighted_performance"]

    # ── Layer 1b: Suspicious percentage + triggers ───────────────────────────
    suspicious_percentage, risk_triggers = compute_suspicious_percentage(answers, session_data)

    # ── Layer 1c: Trust score ────────────────────────────────────────────────
    trust_score = compute_trust_score(
        performance_score, suspicious_percentage, risk_triggers, answers, session_data
    )

    # ── Layer 2: Risk level (rule-based) ─────────────────────────────────────
    risk_level, risk_detail = determine_risk_level(
        performance_score, trust_score, suspicious_percentage, risk_triggers, session_data, answers
    )

    # ── Layer 2b: Hiring signal ───────────────────────────────────────────────
    hiring_signal = determine_hiring_signal(
        performance_score, trust_score, risk_level, suspicious_percentage
    )

    # Merge detailed risk info into triggers (de-duplicate)
    all_triggers = list(dict.fromkeys(risk_triggers + risk_detail))

    # ── Layer 3: AI Reasoning ─────────────────────────────────────────────────
    total_questions = len(answers)
    ai_output = generate_ai_decision_summary(
        candidate_name       = candidate_name,
        job_title            = job_title,
        job_skills           = job_skills,
        total_questions      = total_questions,
        performance_score    = performance_score,
        trust_score          = trust_score,
        suspicious_percentage= suspicious_percentage,
        risk_level           = risk_level,
        hiring_signal        = hiring_signal,
        score_breakdown      = score_breakdown,
        risk_triggers        = all_triggers,
        answers              = answers,
        session_data         = session_data,
    )

    result = {
        # Primary metrics
        "performance_score":      performance_score,
        "suspicious_percentage":  suspicious_percentage,
        "trust_score":            trust_score,
        "risk_level":             risk_level,
        "hiring_signal":          hiring_signal,
        # Explainability
        "score_breakdown":        score_breakdown,
        "risk_triggers":          all_triggers,
        # AI narratives
        "short_decision_summary": ai_output["short_decision_summary"],
        "recommendation_reason":  ai_output["recommendation_reason"],
        "strengths":              ai_output["strengths"],
        "weaknesses":             ai_output["weaknesses"],
        "major_risk_factors":     ai_output["major_risk_factors"],
    }

    logger.info(
        "[DECISION-ENGINE] Complete — session_id=%d perf=%.1f trust=%.1f susp=%.1f "
        "risk=%s signal='%s' triggers=%d",
        session_id, performance_score, trust_score, suspicious_percentage,
        risk_level, hiring_signal, len(all_triggers),
    )
    return result


# ─────────────────────────────────────────────────────────────────────────────
# INTERNAL HELPERS — FALLBACKS & FORMATTING
# ─────────────────────────────────────────────────────────────────────────────

def _compute_trend_text(answers: list[dict]) -> str:
    """Describe score trend across the interview."""
    scores = [float(a.get("score", 0)) for a in answers if a.get("score") is not None]
    if len(scores) < 3:
        return "Insufficient data for trend analysis."
    first_half  = scores[:len(scores)//2]
    second_half = scores[len(scores)//2:]
    avg_first  = sum(first_half)  / len(first_half)
    avg_second = sum(second_half) / len(second_half)
    delta = avg_second - avg_first
    if delta > 10:
        return f"Improving trend: started at {avg_first:.0f}/100, improved to {avg_second:.0f}/100 in second half."
    elif delta < -10:
        return f"Declining trend: started at {avg_first:.0f}/100, declined to {avg_second:.0f}/100 in second half."
    else:
        return f"Consistent performance throughout: first half avg={avg_first:.0f}, second half avg={avg_second:.0f}."


def _format_behavioral_for_prompt(session_data: dict) -> str:
    """Format session behavioral data for AI prompt."""
    parts = [
        f"Tab switches: {session_data.get('total_tab_switches', 0)}",
        f"Copy-paste events: {session_data.get('total_copy_paste', 0)}",
        f"Monitoring warnings: {session_data.get('total_warnings', 0)}",
        f"Multiple voice detections: {session_data.get('multi_voice_answers', 0)} answer(s)",
        f"High noise answers: {session_data.get('high_noise_answers', 0)}",
    ]
    fp = session_data.get("avg_face_visible_pct")
    if fp is not None:
        parts.append(f"Average face presence: {fp:.0f}%")
    parts.append(f"Session status: {session_data.get('status', 'completed')}")
    return " | ".join(parts)


def _fallback_ai_summary(
    performance_score: float,
    trust_score: float,
    risk_level: str,
    hiring_signal: str,
    answers: list[dict],
    risk_triggers: list[str],
) -> dict:
    """Structured fallback when AI generation fails — no placeholder text."""
    n = len(answers)
    high_q = [a for a in answers if (a.get("score") or 0) >= 70]
    low_q  = [a for a in answers if (a.get("score") or 0) < 40]

    summary = (
        f"Candidate completed {n} AI interview question(s) with a performance score of "
        f"{performance_score:.0f}/100 and a trust score of {trust_score:.0f}/100. "
        f"Risk level assessed as {risk_level}. Hiring recommendation: {hiring_signal}."
    )

    if hiring_signal == "Strong Hire":
        reason = (
            f"The candidate demonstrated strong overall performance ({performance_score:.0f}/100) "
            f"with a high trust score ({trust_score:.0f}/100) and no significant risk indicators. "
            f"Performance was consistent across {n} questions. Recommended for hire."
        )
    elif hiring_signal == "Hire with Review":
        reason = (
            f"The candidate showed good performance ({performance_score:.0f}/100) with some areas "
            f"requiring review. Trust score is {trust_score:.0f}/100. A human recruiter review "
            f"is recommended before final decision."
        )
    elif hiring_signal == "Further Review Needed":
        reason = (
            f"Performance ({performance_score:.0f}/100) and trust ({trust_score:.0f}/100) indicate "
            f"mixed results. {len(risk_triggers)} risk indicator(s) detected. "
            f"Additional evaluation is recommended."
        )
    else:
        reason = (
            f"The candidate did not meet the minimum hiring bar due to low performance "
            f"({performance_score:.0f}/100), low trust ({trust_score:.0f}/100), or HIGH risk level. "
            f"Hiring is not recommended at this stage."
        )

    strengths = _default_strengths(answers, performance_score)
    weaknesses = _default_weaknesses(answers, performance_score)
    risk_factors = risk_triggers[:3] if risk_level != "LOW" else []

    return {
        "short_decision_summary": summary,
        "recommendation_reason":  reason,
        "strengths":              strengths,
        "weaknesses":             weaknesses,
        "major_risk_factors":     risk_factors,
    }


def _default_short_summary(perf: float, trust: float, risk: str, signal: str) -> str:
    return (
        f"Candidate achieved a performance score of {perf:.0f}/100 with a trust score of "
        f"{trust:.0f}/100. Risk level: {risk}. Final hiring signal: {signal}."
    )


def _default_recommendation_reason(perf: float, trust: float, signal: str, breakdown: dict) -> str:
    top_category = max(
        ["technical_performance", "reasoning", "communication", "skill_validation", "consistency"],
        key=lambda k: breakdown.get(k, 0)
    )
    return (
        f"Hiring signal '{signal}' is based on a weighted analysis of {perf:.0f}/100 overall "
        f"performance and {trust:.0f}/100 trust score. Strongest area: "
        f"{top_category.replace('_', ' ').title()} ({breakdown.get(top_category, 0):.0f}/100). "
        f"Recruiter discretion advised for final decision."
    )


def _default_strengths(answers: list[dict], perf: float) -> list[str]:
    strengths = []
    # Pull from answer-level strength fields
    seen: set = set()
    for a in answers:
        s = str(a.get("strength", "")).strip()
        if s and len(s) > 10 and s not in seen:
            strengths.append(s[:200])
            seen.add(s)
        if len(strengths) >= 3:
            break
    if not strengths:
        if perf >= 60:
            strengths.append("Demonstrated reasonable technical knowledge across interview questions")
        if perf >= 50:
            strengths.append("Completed the full interview session")
        strengths.append("Provided substantive responses to most questions")
    return strengths[:4]


def _default_weaknesses(answers: list[dict], perf: float) -> list[str]:
    weaknesses = []
    seen: set = set()
    for a in answers:
        w = str(a.get("weakness", "")).strip()
        if w and len(w) > 10 and w not in seen:
            weaknesses.append(w[:200])
            seen.add(w)
        if len(weaknesses) >= 3:
            break
    if not weaknesses:
        if perf < 60:
            weaknesses.append("Answer depth and technical specificity need improvement")
        weaknesses.append("Could benefit from more structured and detailed responses")
    return weaknesses[:4]
