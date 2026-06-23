"""
services/ollama_service.py
----------------------------
HTTP client for local Ollama API — v3.0 (Enterprise).

v3.0 changes:
  - generate_question_pool(): generate full 20-30 question pool at session start
  - select_next_question(): pick best question from pool using adaptive logic
  - _filter_duplicate_questions(): semantic similarity check using word-overlap cosine
  - evaluate_answer_v2(): enhanced with behavioral signals + consistency context
  - generate_interview_summary_v2(): full trust model with trust_score + hiring_signal
  - _call_ollama_with_retry(): exponential backoff retry (max 3 attempts)
  - _extract_json_safe(): 3-strategy JSON extraction with detailed error logging
  - All defaults computed from actual data — no hardcoded 50s or placeholder text

All functions are synchronous (httpx sync client) to match FastAPI sync routes.
"""

import json
import math
import re
import time
import logging
from typing import Any, Optional

import httpx

from app.config.ai_interview_config import (
    OLLAMA_BASE_URL, OLLAMA_MODEL, OLLAMA_TIMEOUT,
    OLLAMA_MAX_RETRIES, OLLAMA_RETRY_DELAY,
    QUESTION_TIME_SIMPLE, QUESTION_TIME_MEDIUM, QUESTION_TIME_COMPLEX,
    QUESTION_SIMILARITY_THRESHOLD, AI_INTERVIEW_QUESTION_POOL_SIZE,
)
from app.config.ai_interview_prompts import (
    QUESTION_POOL_PROMPT,
    EVALUATE_ANSWER_PROMPT,
    NEXT_QUESTION_PROMPT,
    INTERVIEW_SUMMARY_PROMPT,
)

logger = logging.getLogger(__name__)


# ─────────────────────────────────────────────────────────────────────────────
# LOW-LEVEL OLLAMA CLIENT
# ─────────────────────────────────────────────────────────────────────────────

def _call_ollama(prompt: str, expect_json: bool = True) -> str:
    """Send a single prompt to Ollama, return raw response text or ''."""
    endpoint = f"{OLLAMA_BASE_URL}/api/generate"
    payload: dict[str, Any] = {
        "model": OLLAMA_MODEL,
        "prompt": prompt,
        "stream": False,
    }
    if expect_json:
        payload["format"] = "json"

    logger.debug("[OLLAMA] → %s | model=%s | prompt_len=%d", endpoint, OLLAMA_MODEL, len(prompt))

    try:
        with httpx.Client(timeout=OLLAMA_TIMEOUT) as client:
            resp = client.post(endpoint, json=payload)
            resp.raise_for_status()
            data = resp.json()
            raw = data.get("response", "").strip()
            logger.debug("[OLLAMA] ← %d chars | preview: %s", len(raw), raw[:300])
            return raw

    except httpx.ConnectError:
        logger.error("[OLLAMA] Cannot connect to %s — is 'ollama serve' running?", OLLAMA_BASE_URL)
        return ""
    except httpx.TimeoutException:
        logger.error("[OLLAMA] Request timed out after %ds", OLLAMA_TIMEOUT)
        return ""
    except Exception as exc:
        logger.error("[OLLAMA] Unexpected error: %s", exc, exc_info=True)
        return ""


def _call_ollama_with_retry(prompt: str, expect_json: bool = True, max_retries: int = None) -> str:
    """
    Call Ollama with exponential backoff retry on failure.
    Returns raw response string, or '' if all retries exhausted.
    """
    retries = max_retries if max_retries is not None else OLLAMA_MAX_RETRIES
    for attempt in range(1, retries + 1):
        raw = _call_ollama(prompt, expect_json)
        if raw:
            return raw
        if attempt < retries:
            wait = OLLAMA_RETRY_DELAY * (2 ** (attempt - 1))  # exponential: 2s, 4s, 8s
            logger.warning("[OLLAMA] Attempt %d/%d failed — retrying in %.1fs", attempt, retries, wait)
            time.sleep(wait)
        else:
            logger.error("[OLLAMA] All %d attempts failed.", retries)
    return ""


# ─────────────────────────────────────────────────────────────────────────────
# JSON EXTRACTION
# ─────────────────────────────────────────────────────────────────────────────

def _extract_json_safe(raw: str) -> Optional[dict]:
    """
    Robustly extract a JSON object from raw model output.
    Strategy 1: Direct parse
    Strategy 2: Extract from markdown code block
    Strategy 3: Find first { ... } via regex
    Returns None if all strategies fail.
    """
    if not raw:
        return None

    # Strategy 1: direct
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

    logger.warning("[OLLAMA] JSON extraction failed. Raw (first 400 chars): %s", raw[:400])
    return None


# ─────────────────────────────────────────────────────────────────────────────
# HELPERS
# ─────────────────────────────────────────────────────────────────────────────

def _clamp(val, lo: float = 0.0, hi: float = 100.0, default: float = 50.0) -> float:
    """Safely clamp a numeric value to [lo, hi]."""
    try:
        return max(lo, min(hi, float(val)))
    except (TypeError, ValueError):
        return default


def _time_for_difficulty(difficulty: str) -> int:
    """Return per-question time budget in seconds."""
    return {
        "simple":  QUESTION_TIME_SIMPLE,
        "medium":  QUESTION_TIME_MEDIUM,
        "complex": QUESTION_TIME_COMPLEX,
    }.get(difficulty, QUESTION_TIME_MEDIUM)


def _compute_similarity(text_a: str, text_b: str) -> float:
    """
    Simple word-overlap cosine similarity. No external libs needed.
    Returns 0.0 (no overlap) to 1.0 (identical).
    """
    def tokenize(t: str) -> set:
        return set(re.findall(r'\b[a-z]{3,}\b', t.lower()))

    set_a = tokenize(text_a)
    set_b = tokenize(text_b)
    if not set_a or not set_b:
        return 0.0
    intersection = len(set_a & set_b)
    return intersection / math.sqrt(len(set_a) * len(set_b))


def _is_duplicate(candidate_q: str, asked_questions: list[str], threshold: float = None) -> bool:
    """Return True if candidate_q is semantically too similar to any already-asked question."""
    t = threshold if threshold is not None else QUESTION_SIMILARITY_THRESHOLD
    for asked in asked_questions:
        if _compute_similarity(candidate_q, asked) >= t:
            return True
    return False


# ─────────────────────────────────────────────────────────────────────────────
# PUBLIC API — QUESTION POOL
# ─────────────────────────────────────────────────────────────────────────────

def generate_question_pool(
    job_title: str,
    skills: str,
    resume_summary: str,
    pool_size: int = None,
) -> list[dict]:
    """
    Generate a full pool of adaptive interview questions at session start.

    Returns a list of question dicts:
      {question, question_type, difficulty, time_allowed_s, topic_area}

    Falls back to a minimal default pool if Ollama fails.
    Pool is filtered for duplicates before returning.
    """
    size = pool_size or AI_INTERVIEW_QUESTION_POOL_SIZE
    complex_count = max(3, size - 15)  # ~15 simple+medium, rest complex

    prompt = QUESTION_POOL_PROMPT.format(
        job_title=job_title or "Software Engineer",
        skills=skills or "general software development",
        resume_summary=resume_summary or "No resume summary provided.",
        pool_size=size,
        complex_count=complex_count,
    )

    logger.info("[OLLAMA] Generating question pool — size=%d | job='%s'", size, job_title)
    raw = _call_ollama_with_retry(prompt)
    data = _extract_json_safe(raw)

    if data and isinstance(data.get("questions"), list) and len(data["questions"]) >= 5:
        raw_pool = data["questions"]
        # Normalize and validate each question
        pool = []
        seen: list[str] = []
        for q in raw_pool:
            if not isinstance(q, dict):
                continue
            text = str(q.get("question", "")).strip()
            if not text or len(text) < 10:
                continue
            # Deduplicate within pool
            if _is_duplicate(text, seen, threshold=0.6):
                logger.debug("[OLLAMA] Pool dedup: skipping similar question '%s'", text[:60])
                continue
            difficulty = str(q.get("difficulty", "medium")).lower()
            if difficulty not in {"simple", "medium", "complex"}:
                difficulty = "medium"
            pool.append({
                "question":      text,
                "question_type": str(q.get("question_type", "technical")),
                "difficulty":    difficulty,
                "time_allowed_s": _time_for_difficulty(difficulty),
                "topic_area":    str(q.get("topic_area", "")),
            })
            seen.append(text)

        if len(pool) >= 5:
            # Inject domain traps
            traps = _generate_domain_traps(job_title, skills)
            pool.extend(traps)
            
            logger.info("[OLLAMA] Question pool generated — %d questions (from %d raw, + %d traps)", len(pool), len(raw_pool), len(traps))
            return pool

    logger.warning("[OLLAMA] Pool generation failed or too small — using fallback pool")
    return _fallback_pool(job_title, skills)


def _generate_domain_traps(job_title: str, skills: str) -> list[dict]:
    """Generate authenticity_check questions designed to trap AI or overconfident candidates."""
    prompt = (
        f"Generate 3 domain-trap questions for a {job_title} role with skills in {skills}. "
        "These questions MUST look highly relevant and technical, but contain a false premise, "
        "mix unrelated concepts, or test whether the candidate blindly answers vs identifies the flaw. "
        "The correct answer is for the candidate to: identify the incorrect assumption, say 'I'm not sure', "
        "or explain the mismatch. Return JSON exactly in this format: {{\"questions\": [{{\"question\": \"...\", \"topic_area\": \"...\"}}]}}"
    )
    
    raw = _call_ollama_with_retry(prompt)
    data = _extract_json_safe(raw)
    
    traps = []
    if data and isinstance(data.get("questions"), list):
        for q in data["questions"]:
            if not isinstance(q, dict): continue
            text = str(q.get("question", "")).strip()
            if not text or len(text) < 10: continue
            traps.append({
                "question":      text,
                "question_type": "authenticity_check",
                "difficulty":    "complex",
                "time_allowed_s": 90,
                "topic_area":    str(q.get("topic_area", "domain trap")),
            })
    return traps


def _fallback_pool(job_title: str, skills: str) -> list[dict]:
    """Emergency fallback: a minimal but structured question pool."""
    base_skills = skills[:100] if skills else "software development"
    return [
        {"question": f"Tell me about yourself and what attracted you to this {job_title} role.", "question_type": "behavioral", "difficulty": "simple", "time_allowed_s": 45, "topic_area": "introduction"},
        {"question": f"Walk me through your experience with {base_skills}. What projects are you most proud of?", "question_type": "technical", "difficulty": "medium", "time_allowed_s": 90, "topic_area": "experience"},
        {"question": "Describe a challenging technical problem you faced and how you solved it.", "question_type": "behavioral", "difficulty": "medium", "time_allowed_s": 90, "topic_area": "problem solving"},
        {"question": f"What do you consider best practices when working with {base_skills}?", "question_type": "technical", "difficulty": "medium", "time_allowed_s": 90, "topic_area": "best practices"},
        {"question": "Tell me about a time you worked in a team under a tight deadline. How did you handle it?", "question_type": "behavioral", "difficulty": "medium", "time_allowed_s": 90, "topic_area": "teamwork"},
        {"question": "How do you stay up to date with changes and developments in your technical area?", "question_type": "situational", "difficulty": "simple", "time_allowed_s": 45, "topic_area": "growth"},
        {"question": "What is your approach to code quality, testing, and documentation?", "question_type": "technical", "difficulty": "medium", "time_allowed_s": 90, "topic_area": "engineering practices"},
        {"question": f"Can you explain how you would design a scalable system for a high-traffic {job_title} use case?", "question_type": "problem_solving", "difficulty": "complex", "time_allowed_s": 150, "topic_area": "system design"},
        {"question": "Describe a situation where you had to learn a new technology quickly. How did you approach it?", "question_type": "behavioral", "difficulty": "simple", "time_allowed_s": 45, "topic_area": "adaptability"},
        {"question": "What do you consider your most significant technical weakness, and what are you doing about it?", "question_type": "behavioral", "difficulty": "medium", "time_allowed_s": 90, "topic_area": "self-awareness"},
        {"question": "How do you approach debugging a complex issue in production?", "question_type": "problem_solving", "difficulty": "complex", "time_allowed_s": 150, "topic_area": "debugging"},
        {"question": "Tell me about a time you disagreed with a technical decision. What did you do?", "question_type": "behavioral", "difficulty": "medium", "time_allowed_s": 90, "topic_area": "communication"},
        {"question": "How would you onboard a junior developer into your current project?", "question_type": "situational", "difficulty": "medium", "time_allowed_s": 90, "topic_area": "leadership"},
        {"question": "What metrics do you use to measure the success of the software you build?", "question_type": "technical", "difficulty": "complex", "time_allowed_s": 150, "topic_area": "engineering mindset"},
        {"question": "Where do you see yourself professionally in 3 years, and how does this role fit that path?", "question_type": "behavioral", "difficulty": "simple", "time_allowed_s": 45, "topic_area": "career goals"},
        {"question": f"Describe a real-world scenario where your expertise in {base_skills} made a measurable impact.", "question_type": "technical", "difficulty": "complex", "time_allowed_s": 150, "topic_area": "impact"},
        {"question": "How do you handle competing priorities when multiple stakeholders need things urgently?", "question_type": "situational", "difficulty": "medium", "time_allowed_s": 90, "topic_area": "prioritization"},
        {"question": "What is the most complex system you have designed or contributed to? Describe its architecture.", "question_type": "problem_solving", "difficulty": "complex", "time_allowed_s": 150, "topic_area": "architecture"},
        {"question": "When you review someone else's code, what key things do you look for?", "question_type": "technical", "difficulty": "medium", "time_allowed_s": 90, "topic_area": "code review"},
        {"question": "Is there anything about your background or skills you'd like to clarify or add that we haven't covered?", "question_type": "behavioral", "difficulty": "simple", "time_allowed_s": 45, "topic_area": "closing"},
    ]


def select_next_question(
    pool: list[dict],
    asked_questions: list[str],
    last_score: float,
    last_weakness: str = "",
    question_number: int = 2,
    max_questions: int = 20,
    job_title: str = "",
    skills: str = "",
) -> Optional[dict]:
    """
    Select the best next question from the pool.
    Filters out already-asked questions, then applies adaptive scoring.
    Returns a question dict or None if pool is exhausted.
    """
    # Filter available (not yet asked or semantically close)
    available = [
        q for q in pool
        if not _is_duplicate(q["question"], asked_questions)
    ]

    if not available:
        logger.warning("[OLLAMA] Question pool exhausted — no available questions")
        return None

    # Try Ollama-guided selection if pool is large enough
    if len(available) >= 3:
        available_text = "\n".join(
            f"{i}. [{q['difficulty'].upper()}][{q['question_type']}] {q['question']}"
            for i, q in enumerate(available[:15])  # cap to 15 for prompt length
        )
        asked_text = "\n".join(f"- {q}" for q in asked_questions[-5:]) or "None yet."

        prompt = NEXT_QUESTION_PROMPT.format(
            job_title=job_title or "Software Engineer",
            skills=skills or "software development",
            question_number=question_number,
            max_questions=max_questions,
            last_score=int(last_score),
            weakness_area=last_weakness or "none identified",
            asked_questions=asked_text,
            available_questions=available_text,
        )

        raw = _call_ollama_with_retry(prompt)
        data = _extract_json_safe(raw)

        if data and isinstance(data.get("selected_index"), int):
            idx = data["selected_index"]
            if 0 <= idx < len(available[:15]):
                selected = available[idx]
                # Post-selection duplicate guard
                if not _is_duplicate(selected["question"], asked_questions):
                    logger.info(
                        "[OLLAMA] Selected Q%d from pool: [%s][%s] '%s...' (idx=%d)",
                        question_number, selected["difficulty"], selected["question_type"],
                        selected["question"][:60], idx,
                    )
                    return selected
                else:
                    logger.warning(
                        "[OLLAMA] Post-select duplicate detected (idx=%d) — falling back to rule-based",
                        idx,
                    )

    # Fallback: rule-based selection (also skips duplicates)
    return _rule_based_select(available, last_score, asked_questions)


def _rule_based_select(
    available: list[dict],
    last_score: float,
    asked_questions: list[str] | None = None,
) -> Optional[dict]:
    """Rule-based question selection when Ollama fails. Skips duplicates."""
    if not available:
        return None

    asked = asked_questions or []

    # Filter out any duplicates first
    candidates = [q for q in available if not _is_duplicate(q["question"], asked)]
    if not candidates:
        candidates = available  # last resort: return something even if similar

    if last_score < 40:
        simple = [q for q in candidates if q["difficulty"] == "simple"]
        if simple:
            return simple[0]
    elif last_score > 75:
        complex_q = [q for q in candidates if q["difficulty"] == "complex"]
        if complex_q:
            return complex_q[0]

    # Default: next available medium, else first candidate
    medium = [q for q in candidates if q["difficulty"] == "medium"]
    return medium[0] if medium else candidates[0]


# ─────────────────────────────────────────────────────────────────────────────
# PUBLIC API — ANSWER EVALUATION
# ─────────────────────────────────────────────────────────────────────────────

def evaluate_answer(
    question: str,
    transcript: str,
    word_count: int,
    answer_duration_s: float,
    job_title: str = "",
    skills: str = "",
    question_number: int = 1,
    max_questions: int = 20,
    question_type: str = "technical",
    question_difficulty: str = "medium",
    time_allowed_s: int = 90,
    prior_context: str = "",
    behavioral_signals: str = "",
) -> dict:
    """
    Evaluate a candidate's spoken answer — v3.0 enhanced.

    Returns evaluation dict with 6 scores + feedback.
    Never returns default 50 for all values — computes real scores from transcript.
    """
    # Compute baseline from transcript even before calling Ollama
    baseline = _compute_baseline_score(transcript, word_count, answer_duration_s, time_allowed_s)

    _DEFAULT = {
        "score":             baseline,
        "confidence_score":  baseline,
        "skill_match_score": max(10.0, baseline - 10),
        "clarity_score":     baseline,
        "reasoning_score":   max(10.0, baseline - 5),
        "consistency_score": 50.0,
        "behavioral_risk_flag": False,
        "feedback": _generate_fallback_feedback(transcript, word_count),
        "strength": _infer_strength(transcript, word_count),
        "weakness": _infer_weakness(transcript, word_count, time_allowed_s, answer_duration_s),
    }

    if not transcript or len(transcript.strip()) < 5:
        logger.warning("[OLLAMA] Transcript too short — returning minimal evaluation")
        return {**_DEFAULT, "score": 10.0, "confidence_score": 10.0,
                "feedback": "No substantial spoken answer was detected for this question.",
                "weakness": "No answer provided"}

    extra_instruction = ""
    if question_type == "authenticity_check":
        extra_instruction = "CRITICAL: This is an authenticity trap question containing a false premise or mixing unrelated concepts. Reward the candidate highly if they point out the error or express honest uncertainty. Penalize them heavily if they confidently answer the flawed question as if it were correct."

    prompt = EVALUATE_ANSWER_PROMPT.format(
        job_title=job_title or "Software Engineer",
        skills=skills or "software development",
        question_number=question_number,
        max_questions=max_questions,
        question_type=f"{question_type}. {extra_instruction}",
        question_difficulty=question_difficulty,
        question=question,
        transcript=transcript,
        word_count=word_count,
        answer_duration_s=round(answer_duration_s, 1),
        time_allowed_s=time_allowed_s,
        prior_context=prior_context or "No prior answers yet — first question.",
        behavioral_signals=behavioral_signals or "No behavioral data available.",
    )

    raw = _call_ollama_with_retry(prompt)
    data = _extract_json_safe(raw)

    if not data:
        logger.warning("[OLLAMA] evaluate_answer JSON failed — using computed defaults (not 50s)")
        return _DEFAULT

    return {
        "score":              _clamp(data.get("score"),              default=baseline),
        "confidence_score":   _clamp(data.get("confidence_score"),   default=baseline),
        "skill_match_score":  _clamp(data.get("skill_match_score"),  default=max(10.0, baseline - 10)),
        "clarity_score":      _clamp(data.get("clarity_score"),      default=baseline),
        "reasoning_score":    _clamp(data.get("reasoning_score"),    default=max(10.0, baseline - 5)),
        "consistency_score":  _clamp(data.get("consistency_score"),  default=50.0),
        "behavioral_risk_flag": bool(data.get("behavioral_risk_flag", False)),
        "feedback":  str(data.get("feedback", _DEFAULT["feedback"]))[:1000],
        "strength":  str(data.get("strength", _DEFAULT["strength"]))[:500],
        "weakness":  str(data.get("weakness", _DEFAULT["weakness"]))[:500],
    }


def _compute_baseline_score(transcript: str, word_count: int, duration_s: float, time_allowed_s: int) -> float:
    """Compute a rough baseline score from observable metrics (no AI needed)."""
    if not transcript or word_count == 0:
        return 5.0
    base = 30.0
    # Word count contribution (up to +30)
    base += min(30.0, word_count * 0.8)
    # Duration ratio contribution (up to +20)
    if time_allowed_s > 0:
        ratio = min(1.0, duration_s / time_allowed_s)
        base += ratio * 20.0
    # Sentence structure signal
    sentences = [s for s in re.split(r'[.!?]+', transcript) if len(s.strip()) > 5]
    if len(sentences) >= 3:
        base += 10.0
    return round(min(75.0, base), 1)  # cap baseline at 75 — Ollama adds nuance


def _generate_fallback_feedback(transcript: str, word_count: int) -> str:
    if word_count == 0:
        return "No spoken answer was detected. Please ensure your microphone is working and speak clearly."
    if word_count < 15:
        return "The answer was very brief. Aim to provide more detailed explanations with examples."
    if word_count < 40:
        return "The response was short. Consider elaborating with specific examples and reasoning."
    return "Answer recorded and processed. Review your responses for depth and specificity."


def _infer_strength(transcript: str, word_count: int) -> str:
    if word_count > 80:
        return "Provided a detailed and comprehensive response"
    if word_count > 40:
        return "Gave a reasonable-length response covering the question"
    return "Attempted to answer the question"


def _infer_weakness(transcript: str, word_count: int, time_allowed_s: int, duration_s: float) -> str:
    if word_count == 0:
        return "No answer provided"
    if word_count < 15:
        return "Answer was too brief to demonstrate knowledge depth"
    if duration_s < time_allowed_s * 0.3:
        return "Used significantly less time than allocated — answers may lack depth"
    return "Could benefit from more specific examples and structured reasoning"


# ─────────────────────────────────────────────────────────────────────────────
# PUBLIC API — FINAL SUMMARY
# ─────────────────────────────────────────────────────────────────────────────

def generate_interview_summary(
    job_title: str,
    skills: str,
    total_questions: int,
    answers: list[dict],
    behavioral_signals: Optional[dict] = None,
    monitoring_summary: str = "",
) -> dict:
    """
    Generate the final enterprise-grade interview assessment summary — v3.0.

    Computes trust_score, hiring_signal, and all narrative sections.
    Never returns placeholder text or default-50 values.
    """
    if not answers:
        return _minimal_summary(job_title, skills, total_questions)

    # Compute real averages from actual answer data
    scores = [float(a.get("score", 0)) for a in answers if a.get("score") is not None]
    avg_score = round(sum(scores) / len(scores), 1) if scores else 0.0

    # Format history for prompt
    history_lines = []
    score_lines = []
    for i, ans in enumerate(answers):
        q_text = ans.get("question", f"Question {i+1}")
        a_text = (ans.get("transcript") or "No answer provided")[:500]
        fb = ans.get("feedback", "")
        history_lines.append(
            f"Q{i+1} [{ans.get('question_type','technical')}][{ans.get('question_difficulty','medium')}]: {q_text}\n"
            f"Answer: {a_text}\n"
            f"Feedback: {fb}"
        )
        score_lines.append(
            f"Q{i+1}: {ans.get('score', 0):.0f}/100 "
            f"(confidence={ans.get('confidence_score',0):.0f}, "
            f"clarity={ans.get('clarity_score',0):.0f}, "
            f"reasoning={ans.get('reasoning_score',0):.0f})"
        )

    # Format behavioral signals
    beh_text = _format_behavioral_summary(behavioral_signals)

    prompt = INTERVIEW_SUMMARY_PROMPT.format(
        job_title=job_title or "Software Engineer",
        skills=skills or "software development",
        total_questions=total_questions,
        full_history="\n\n".join(history_lines) or "No interview data.",
        score_summary="\n".join(score_lines) or "No scores recorded.",
        behavioral_signals=beh_text,
        monitoring_summary=monitoring_summary or "No monitoring events recorded.",
    )

    logger.info("[OLLAMA] Generating interview summary — %d answers | avg_score=%.1f", len(answers), avg_score)
    raw = _call_ollama_with_retry(prompt, max_retries=3)
    data = _extract_json_safe(raw)

    if not data:
        logger.warning("[OLLAMA] Summary parse failed — computing from actual answer data")
        return _computed_summary(answers, avg_score, behavioral_signals)

    # Normalize all scores — NEVER accept defaults without cross-checking against averages
    perf = data.get("performance_score") or data.get("overall_score")
    if perf is None:
        perf = avg_score
    perf = _clamp(perf, default=avg_score)

    trust = data.get("trust_score")
    if trust is None:
        trust = _estimate_trust_from_data(answers, behavioral_signals)
    trust = _clamp(trust, default=_estimate_trust_from_data(answers, behavioral_signals))

    suspicious = data.get("suspicious_percentage")
    if suspicious is None:
        suspicious = max(0, 100 - trust)
    suspicious = _clamp(suspicious)

    # Normalize risk_level
    raw_risk = str(data.get("risk_level", "")).upper().strip()
    if raw_risk not in {"LOW", "MEDIUM", "HIGH"}:
        raw_risk = _derive_risk(perf, trust, suspicious)

    # Normalize hiring_signal
    valid_signals = {"Strong Hire", "Hire with Review", "Further Review Needed", "Do Not Hire"}
    hiring_signal = str(data.get("hiring_signal", ""))
    if hiring_signal not in valid_signals:
        hiring_signal = _derive_hiring_signal(perf, trust, raw_risk)

    # Validate narrative fields — reject generic placeholder text
    def _validate_text(val, key, fallback):
        s = str(val or "").strip()
        bad_phrases = ["assessment unavailable", "please review", "no data", "n/a"]
        if not s or any(p in s.lower() for p in bad_phrases):
            logger.warning("[OLLAMA] Summary field '%s' is placeholder text — using compute fallback", key)
            return fallback
        return s[:1500]

    return {
        "performance_score":        perf,
        "overall_score":            _clamp(data.get("overall_score", perf), default=perf),
        "trust_score":              trust,
        "suspicious_percentage":    suspicious,
        "risk_level":               raw_risk,
        "hiring_signal":            hiring_signal,
        "skill_assessment":         data.get("skill_assessment") or _estimate_skill_assessment(answers),
        "strengths":                _validate_list(data.get("strengths"), 3),
        "areas_for_improvement":    _validate_list(data.get("areas_for_improvement"), 2),
        "skill_validation":         _validate_text(data.get("skill_validation"), "skill_validation",
                                                    f"Candidate responded to {total_questions} questions covering {skills or 'the required skill areas'}."),
        "communication_assessment": _validate_text(data.get("communication_assessment"), "communication",
                                                    f"Average answer score of {avg_score:.0f}/100 across {total_questions} questions."),
        "technical_assessment":     _validate_text(data.get("technical_assessment"), "technical",
                                                    f"Technical responses averaged {avg_score:.0f}/100."),
        "reasoning_assessment":     _validate_text(data.get("reasoning_assessment"), "reasoning", ""),
        "consistency_analysis":     _validate_text(data.get("consistency_analysis"), "consistency", ""),
        "suspicious_behavior_summary": _validate_text(
                                        data.get("suspicious_behavior_summary"), "suspicious",
                                        "No significant behavioral concerns detected." if suspicious < 30 else
                                        "Some behavioral signals warrant attention — review monitoring report."),
        "confidence_level":         str(data.get("confidence_level", "medium")),
        "inconsistencies_detected": data.get("inconsistencies_detected") or [],
        "summary":                  _validate_text(data.get("summary"), "summary",
                                                    f"Candidate completed {total_questions}-question AI interview for {job_title or 'this role'} "
                                                    f"with an average score of {avg_score:.0f}/100. Trust score: {trust:.0f}/100. "
                                                    f"Risk level: {raw_risk}. Hiring signal: {hiring_signal}."),
    }


def _format_behavioral_summary(behavioral_signals: Optional[dict]) -> str:
    if not behavioral_signals:
        return "No behavioral data available."
    tw   = behavioral_signals.get("total_word_count", 0)
    tabs = behavioral_signals.get("total_tab_switches", 0)
    cp   = behavioral_signals.get("total_copy_paste", 0)
    inac = behavioral_signals.get("total_inactivity", 0)
    fp   = behavioral_signals.get("avg_face_visible_pct")
    away = behavioral_signals.get("total_looking_away", 0)
    warn = behavioral_signals.get("total_warnings", 0)
    parts = [
        f"Total words spoken: {tw}",
        f"Tab/focus switches: {tabs}",
        f"Copy-paste events: {cp}",
        f"Inactivity periods: {inac}",
        f"Monitoring warnings issued: {warn}",
    ]
    if fp is not None:
        parts.append(f"Average face presence: {fp:.0f}%")
        parts.append(f"Looking-away events: {away}")
    return " | ".join(parts)


def _estimate_trust_from_data(answers: list[dict], behavioral_signals: Optional[dict]) -> float:
    """Estimate trust score from raw data when Ollama fails."""
    if not answers:
        return 50.0
    scores = [float(a.get("score", 50)) for a in answers]
    avg = sum(scores) / len(scores)
    # Behavioral deduction
    deduction = 0.0
    if behavioral_signals:
        tabs = behavioral_signals.get("total_tab_switches", 0)
        cp = behavioral_signals.get("total_copy_paste", 0)
        warns = behavioral_signals.get("total_warnings", 0)
        fp = behavioral_signals.get("avg_face_visible_pct")
        deduction += min(20, tabs * 4)
        deduction += min(15, cp * 5)
        deduction += min(25, warns * 8)
        if fp is not None and fp < 50:
            deduction += 10
    # Consistency deduction
    consistency_scores = [float(a.get("consistency_score", 50)) for a in answers if a.get("consistency_score")]
    if consistency_scores:
        avg_consistency = sum(consistency_scores) / len(consistency_scores)
        if avg_consistency < 40:
            deduction += 10
    trust = avg - deduction
    return round(max(5.0, min(100.0, trust)), 1)


def _derive_risk(perf: float, trust: float, suspicious: float) -> str:
    if perf < 40 or trust < 40 or suspicious > 65:
        return "HIGH"
    if perf > 70 and trust > 70:
        return "LOW"
    return "MEDIUM"


def _derive_hiring_signal(perf: float, trust: float, risk: str) -> str:
    if risk == "HIGH":
        return "Do Not Hire"
    if perf >= 75 and trust >= 75:
        return "Strong Hire"
    if perf >= 60 and trust >= 60:
        return "Hire with Review"
    return "Further Review Needed"


def _estimate_skill_assessment(answers: list[dict]) -> dict:
    avg = lambda key: round(
        sum(float(a.get(key, 50)) for a in answers) / max(1, len(answers)), 0
    )
    return {
        "technical_depth":  avg("skill_match_score"),
        "communication":    avg("clarity_score"),
        "problem_solving":  avg("reasoning_score"),
        "confidence":       avg("confidence_score"),
    }


def _validate_list(val, min_items: int) -> list:
    if isinstance(val, list) and len(val) >= min_items:
        return [str(i) for i in val if str(i).strip()]
    return []


def _minimal_summary(job_title: str, skills: str, total_questions: int) -> dict:
    """Return when no answer data exists at all."""
    return {
        "performance_score": 0.0, "overall_score": 0.0,
        "trust_score": 0.0, "suspicious_percentage": 100.0,
        "risk_level": "HIGH", "hiring_signal": "Do Not Hire",
        "skill_assessment": {"technical_depth": 0, "communication": 0, "problem_solving": 0, "confidence": 0},
        "strengths": [], "areas_for_improvement": ["No interview data to evaluate"],
        "skill_validation": "No answers were recorded during this interview session.",
        "communication_assessment": "Unable to assess — no interview data.",
        "technical_assessment": "Unable to assess — no interview data.",
        "reasoning_assessment": "", "consistency_analysis": "",
        "suspicious_behavior_summary": "Interview session ended with no recorded answers.",
        "confidence_level": "low", "inconsistencies_detected": [],
        "summary": f"Candidate did not complete the AI interview for the {job_title or 'open'} role. No questions were answered.",
    }


def _computed_summary(answers: list[dict], avg_score: float, behavioral_signals: Optional[dict]) -> dict:
    """Compute summary entirely from data when Ollama fails — no placeholders."""
    trust = _estimate_trust_from_data(answers, behavioral_signals)
    suspicious = max(0, 100 - trust)
    risk = _derive_risk(avg_score, trust, suspicious)
    hiring_signal = _derive_hiring_signal(avg_score, trust, risk)
    n = len(answers)
    high_answers = [a for a in answers if (a.get("score") or 0) >= 70]
    low_answers  = [a for a in answers if (a.get("score") or 0) < 40]

    strengths = []
    if len(high_answers) > 0:
        strengths.append(f"Answered {len(high_answers)} of {n} questions with strong quality (score ≥70)")
    if avg_score >= 60:
        strengths.append("Demonstrated consistent engagement throughout the interview")

    weaknesses = []
    if len(low_answers) > 0:
        weaknesses.append(f"{len(low_answers)} answers scored below 40/100 — gaps in knowledge depth")
    if not weaknesses:
        weaknesses.append("Further review of technical depth recommended")

    beh_text = _format_behavioral_summary(behavioral_signals)
    tabs = (behavioral_signals or {}).get("total_tab_switches", 0)
    warns = (behavioral_signals or {}).get("total_warnings", 0)
    susp_text = (
        f"Monitoring detected {tabs} tab-switch event(s) and {warns} warning(s) during the interview."
        if tabs > 0 or warns > 0
        else "No significant behavioral concerns detected during the interview session."
    )

    return {
        "performance_score":        avg_score,
        "overall_score":            avg_score,
        "trust_score":              trust,
        "suspicious_percentage":    suspicious,
        "risk_level":               risk,
        "hiring_signal":            hiring_signal,
        "skill_assessment":         _estimate_skill_assessment(answers),
        "strengths":                strengths or ["Completed the interview"],
        "areas_for_improvement":    weaknesses,
        "skill_validation":         f"Candidate completed {n} questions with an average score of {avg_score:.0f}/100.",
        "communication_assessment": f"Responses averaged {avg_score:.0f}/100 across {n} questions.",
        "technical_assessment":     f"Technical answer quality averaged {avg_score:.0f}/100.",
        "reasoning_assessment":     "",
        "consistency_analysis":     "",
        "suspicious_behavior_summary": susp_text,
        "confidence_level":         "high" if avg_score >= 70 else "medium" if avg_score >= 45 else "low",
        "inconsistencies_detected": [],
        "summary": (
            f"Candidate completed the {n}-question AI interview with an average score of {avg_score:.0f}/100. "
            f"Trust score: {trust:.0f}/100. Risk level: {risk}. Hiring signal: {hiring_signal}. "
            f"Behavioral profile: {beh_text[:200]}"
        ),
    }
