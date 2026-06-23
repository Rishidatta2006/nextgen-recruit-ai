"""
services/rejection_explanation_service.py
------------------------------------------
AI-powered rejection explanation generator for the NextGenRecruit platform.

Generates detailed, candidate-friendly rejection explanations using Ollama
for all hiring pipeline stages:
  - ATS    : profile/resume vs job skill mismatch
  - EXAM   : technical assessment score breakdown
  - INTERVIEW: AI interview performance analysis
  - RISK   : integrity monitoring signals (non-accusatory)
  - FINAL  : combined multi-stage decision

Features:
  - Stage-specific Ollama prompts via rejection_prompts.py
  - JSON parsing with 3-strategy extraction
  - Auto-retry once on parse failure
  - Rich structured fallback if Ollama is unavailable
  - Respectful, actionable, candidate-friendly language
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
from app.config.rejection_prompts import (
    ATS_REJECTION_PROMPT,
    EXAM_REJECTION_PROMPT,
    INTERVIEW_REJECTION_PROMPT,
    RISK_REJECTION_PROMPT,
    FINAL_REJECTION_PROMPT,
)

logger = logging.getLogger(__name__)

# Valid rejection stages
VALID_STAGES = {"ATS", "EXAM", "INTERVIEW", "RISK", "FINAL"}


# ─────────────────────────────────────────────────────────────────────────────
# LOW-LEVEL OLLAMA CLIENT
# ─────────────────────────────────────────────────────────────────────────────

def _call_ollama(prompt: str) -> str:
    """Send prompt to Ollama, return raw response text or ''."""
    endpoint = f"{OLLAMA_BASE_URL}/api/generate"
    payload: dict[str, Any] = {
        "model": OLLAMA_MODEL,
        "prompt": prompt,
        "stream": False,
        "format": "json",
    }
    logger.debug("[REJECTION] → Ollama | model=%s | prompt_len=%d", OLLAMA_MODEL, len(prompt))
    try:
        with httpx.Client(timeout=OLLAMA_TIMEOUT) as client:
            resp = client.post(endpoint, json=payload)
            resp.raise_for_status()
            data = resp.json()
            raw = data.get("response", "").strip()
            logger.debug("[REJECTION] ← %d chars | preview: %s", len(raw), raw[:200])
            return raw
    except httpx.ConnectError:
        logger.error("[REJECTION] Cannot connect to Ollama at %s", OLLAMA_BASE_URL)
        return ""
    except httpx.TimeoutException:
        logger.error("[REJECTION] Ollama request timed out after %ds", OLLAMA_TIMEOUT)
        return ""
    except Exception as exc:
        logger.error("[REJECTION] Ollama unexpected error: %s", exc, exc_info=True)
        return ""


def _call_ollama_with_retry(prompt: str, max_retries: int = 2) -> str:
    """Call Ollama with exponential backoff retry. Returns '' if all fail."""
    for attempt in range(1, max_retries + 1):
        raw = _call_ollama(prompt)
        if raw:
            return raw
        if attempt < max_retries:
            wait = OLLAMA_RETRY_DELAY * (2 ** (attempt - 1))
            logger.warning("[REJECTION] Attempt %d/%d failed — retrying in %.1fs", attempt, max_retries, wait)
            time.sleep(wait)
    logger.error("[REJECTION] All %d Ollama attempts failed.", max_retries)
    return ""


# ─────────────────────────────────────────────────────────────────────────────
# JSON EXTRACTION
# ─────────────────────────────────────────────────────────────────────────────

def _extract_json_safe(raw: str) -> Optional[dict]:
    """
    Robustly extract a JSON object from raw Ollama output.
    Strategy 1: Direct parse
    Strategy 2: Markdown code block
    Strategy 3: First { ... } block via regex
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
    logger.warning("[REJECTION] JSON extraction failed. Raw preview: %s", raw[:400])
    return None


# ─────────────────────────────────────────────────────────────────────────────
# PROMPT SELECTOR
# ─────────────────────────────────────────────────────────────────────────────

def _get_prompt(
    stage: str,
    candidate_profile: str,
    resume_skills: list,
    job_title: str,
    job_description: str,
    required_skills: list,
    score: Any,
    threshold: Any,
    failure_reasons: list,
    evaluation_data: dict,
) -> str:
    """Select and format the appropriate prompt for the given stage."""
    skills_str = ", ".join(required_skills) if required_skills else "general technical skills"
    resume_skills_str = ", ".join(resume_skills) if resume_skills else "Not specified"
    failure_str = "\n".join(f"- {r}" for r in failure_reasons) if failure_reasons else "Score below threshold."
    eval_str = json.dumps(evaluation_data, indent=2) if evaluation_data else "No detailed evaluation data available."

    stage = stage.upper()
    if stage == "ATS":
        return ATS_REJECTION_PROMPT.format(
            candidate_profile=candidate_profile or "Not provided",
            resume_skills=resume_skills_str,
            job_title=job_title or "the applied role",
            job_description=job_description or "Not provided",
            required_skills=skills_str,
            score=score,
            threshold=threshold,
            failure_reasons=failure_str,
        )
    elif stage == "EXAM":
        return EXAM_REJECTION_PROMPT.format(
            candidate_profile=candidate_profile or "Not provided",
            job_title=job_title or "the applied role",
            required_skills=skills_str,
            score=score,
            threshold=threshold,
            failure_reasons=failure_str,
            evaluation_data=eval_str,
        )
    elif stage == "INTERVIEW":
        return INTERVIEW_REJECTION_PROMPT.format(
            candidate_profile=candidate_profile or "Not provided",
            job_title=job_title or "the applied role",
            required_skills=skills_str,
            score=score,
            threshold=threshold,
            failure_reasons=failure_str,
            evaluation_data=eval_str,
        )
    elif stage == "RISK":
        return RISK_REJECTION_PROMPT.format(
            candidate_profile=candidate_profile or "Not provided",
            job_title=job_title or "the applied role",
            score=score,
            threshold=threshold,
            failure_reasons=failure_str,
            evaluation_data=eval_str,
        )
    else:  # FINAL
        return FINAL_REJECTION_PROMPT.format(
            candidate_profile=candidate_profile or "Not provided",
            job_title=job_title or "the applied role",
            required_skills=skills_str,
            score=score,
            failure_reasons=failure_str,
            evaluation_data=eval_str,
        )


# ─────────────────────────────────────────────────────────────────────────────
# FALLBACK GENERATOR
# ─────────────────────────────────────────────────────────────────────────────

def _generate_fallback(
    stage: str,
    job_title: str,
    required_skills: list,
    resume_skills: list,
    score: Any,
    threshold: Any,
    failure_reasons: list,
) -> dict:
    """
    Generate a structured fallback explanation when Ollama is unavailable.
    Uses available data (scores, skills) to produce meaningful, non-generic feedback.
    Never returns empty or placeholder-only content.
    """
    stage = stage.upper()
    skills_str = ", ".join(required_skills[:5]) if required_skills else "the required technical skills"
    resume_str = ", ".join(resume_skills[:5]) if resume_skills else "general skills"

    # Compute missing skills (required - resume)
    req_lower = {s.lower() for s in required_skills}
    res_lower = {s.lower() for s in resume_skills}
    missing = [s for s in required_skills if s.lower() not in res_lower]
    if not missing:
        missing = required_skills[:3] if required_skills else ["Required technical skills"]

    stage_labels = {
        "ATS": "Resume Screening",
        "EXAM": "Technical Assessment",
        "INTERVIEW": "AI Interview",
        "RISK": "Integrity Assessment",
        "FINAL": "Final Decision",
    }
    stage_label = stage_labels.get(stage, stage)

    if stage == "ATS":
        main_reason = (
            f"Your current profile does not strongly match the requirements for the {job_title} role. "
            f"The screening requires at least {threshold}% relevance, and your resume scored {score}%."
        )
        detailed_reason = (
            f"The ATS screening system compares your profile and resume against the job's required skills and description. "
            f"For the {job_title} role, the key requirements include: {skills_str}. "
            f"Your resume currently highlights: {resume_str}. "
            f"There is a gap between what the role demands and what your current profile demonstrates. "
            f"This does not mean you lack capability — it means your resume and profile may need to better highlight "
            f"skills relevant to this specific role. Updating your resume to reflect relevant projects, certifications, "
            f"and experience in the required areas can significantly improve your match score."
        )
        suggestions = [
            f"Add specific projects or experience with {missing[0] if missing else skills_str}",
            f"Use keywords from the job description in your resume (e.g., '{required_skills[0] if required_skills else 'required skills'}')",
            "Restructure your skills section to list the most relevant skills first",
            "Add measurable outcomes to your experience descriptions (e.g., 'built X resulting in Y% improvement')",
            "Consider adding relevant certifications to your profile",
        ]
        roadmap = [
            f"Step 1: Learn or strengthen {missing[0] if missing else 'the primary required skill'}",
            "Step 2: Build 1-2 portfolio projects using the required technologies",
            "Step 3: Update your resume to highlight these new skills and projects",
            "Step 4: Reapply with your updated profile",
        ]
        resume_suggestions = [
            "Rewrite your skills section to mirror the job's required skills",
            "Add a 'Projects' section showcasing work with relevant technologies",
            "Quantify your experience with specific metrics and outcomes",
        ]
        reapply_advice = (
            f"After strengthening your profile in the areas listed above — particularly {missing[0] if missing else skills_str} — "
            f"you are encouraged to reapply. Aim to reach a stronger match score before your next application."
        )
        friendly_message = (
            f"Thank you for your interest in the {job_title} role. While your current profile did not meet the automated screening threshold, "
            f"this is based on keyword and skill matching — not a reflection of your overall potential. "
            f"Use the suggestions above to strengthen your profile, and we encourage you to apply again."
        )

    elif stage == "EXAM":
        main_reason = (
            f"The technical assessment score of {score}% did not meet the required threshold of {threshold}% for the {job_title} role."
        )
        detailed_reason = (
            f"The technical assessment for the {job_title} role tested knowledge in: {skills_str}. "
            f"Your overall score of {score}% indicates that some of these areas may benefit from additional preparation. "
            f"Exam performance reflects readiness in specific technical topics, and some areas showed weaker performance "
            f"compared to what the role requires. This is a common outcome and can be addressed with focused study. "
            f"Reviewing the core concepts and practicing with sample problems in the relevant areas is the best path forward."
        )
        suggestions = [
            f"Review fundamentals of {required_skills[0] if required_skills else 'core technical concepts'}",
            "Practice with online coding challenges and technical quizzes",
            f"Focus specifically on {required_skills[1] if len(required_skills) > 1 else 'applied problem solving'}",
            "Take timed practice assessments to improve speed and accuracy",
        ]
        roadmap = [
            "Step 1: Identify the weakest topic areas from your exam performance",
            "Step 2: Study those areas systematically using structured resources",
            f"Step 3: Complete practice projects applying {skills_str}",
            "Step 4: Retake similar assessments until you consistently score above the threshold",
        ]
        resume_suggestions = [
            "Add any new certifications or courses you complete during preparation",
            "Include technical projects that demonstrate the required skill areas",
            "Highlight specific tools and technologies from the job requirements",
        ]
        reapply_advice = (
            f"After completing focused preparation in the required technical areas, "
            f"you are encouraged to reapply. Aim to achieve above {threshold}% on similar assessments consistently."
        )
        friendly_message = (
            f"Thank you for taking the technical assessment for the {job_title} role. "
            f"Your current score shows promise, and with targeted preparation in the areas above, "
            f"you have a strong opportunity to succeed in future applications. Keep learning!"
        )

    elif stage == "INTERVIEW":
        main_reason = (
            f"The AI interview evaluation for the {job_title} role did not reach the hiring threshold. "
            f"Performance score: {score}%."
        )
        detailed_reason = (
            f"The AI interview for the {job_title} role assessed multiple dimensions: technical knowledge, "
            f"communication clarity, reasoning depth, and role understanding. "
            f"The overall performance score of {score}% indicates that one or more of these dimensions "
            f"did not meet the required standard. This could reflect the depth of technical explanations provided, "
            f"the clarity of communication, or the degree to which answers demonstrated role-specific knowledge. "
            f"Interview performance is highly improvable with targeted preparation and practice."
        )
        suggestions = [
            "Practice the STAR method (Situation, Task, Action, Result) for behavioral questions",
            f"Prepare deeper technical explanations for {required_skills[0] if required_skills else 'key role skills'}",
            "Record yourself answering mock interview questions to improve clarity",
            "Research the role requirements deeply before the next interview",
            "Practice thinking aloud to demonstrate reasoning clearly",
        ]
        roadmap = [
            "Step 1: Review technical concepts for the role's core requirements",
            "Step 2: Practice 20+ mock interview questions in the relevant domain",
            "Step 3: Focus on answer structure — be concise, specific, and use examples",
            "Step 4: Record and review practice answers for clarity improvements",
        ]
        resume_suggestions = [
            "Ensure your resume reflects real projects you can speak to in depth",
            "Add specific technical achievements you can explain clearly in interviews",
        ]
        reapply_advice = (
            "Focused interview preparation — especially practicing structured, detailed answers — "
            "will significantly improve your performance. We encourage you to practice and reapply."
        )
        friendly_message = (
            f"Thank you for completing the AI interview for the {job_title} role. "
            f"Interview skills improve significantly with practice, and the feedback above gives you a clear roadmap. "
            f"We look forward to seeing your growth in a future application."
        )

    elif stage == "RISK":
        main_reason = (
            "The automated integrity monitoring system detected signals during your session that affected the evaluation outcome."
        )
        detailed_reason = (
            "Our AI interview platform uses automated monitoring to ensure a fair assessment environment for all candidates. "
            "During your session, the system detected certain signals — such as browser focus changes, environmental factors, "
            "or behavioral patterns — that affected the integrity score of your evaluation. "
            "This is an automated process and is not a direct accusation of any specific action. "
            "Ensuring a controlled, distraction-free environment is important for the assessment to evaluate your skills fairly. "
            "We encourage you to review the platform guidelines and reapply with a properly configured environment."
        )
        suggestions = [
            "Ensure you are in a quiet, distraction-free room during the assessment",
            "Keep the browser tab and window in focus throughout the entire session",
            "Ensure your face is clearly and consistently visible to the camera",
            "Avoid background noise, other voices, or interruptions",
            "Close all unrelated tabs and applications before starting",
        ]
        roadmap = [
            "Step 1: Review the platform's assessment and environment guidelines",
            "Step 2: Set up a proper interview environment — quiet room, good lighting, stable internet",
            "Step 3: Test your camera and microphone before the session",
            "Step 4: Reapply and complete the assessment in a compliant environment",
        ]
        resume_suggestions = [
            "Your profile and skills are not the primary concern here — focus on environment setup"
        ]
        reapply_advice = (
            "You are encouraged to reapply. Ensure your assessment environment is properly set up "
            "according to the platform guidelines for a fair and complete evaluation of your skills."
        )
        friendly_message = (
            "We appreciate your interest in this role and the time you invested in the interview process. "
            "Our monitoring system flagged some environmental signals during your session. "
            "We encourage you to review the guidelines and try again — we look forward to evaluating your full potential."
        )

    else:  # FINAL
        main_reason = (
            f"After evaluating your complete application for the {job_title} role, "
            f"the combined assessment score did not meet the final hiring threshold."
        )
        detailed_reason = (
            f"Your application for the {job_title} role went through the complete hiring pipeline including "
            f"resume screening, technical assessment, and AI interview evaluation. "
            f"While you progressed through the pipeline, the combined evaluation across all dimensions — "
            f"including technical performance, communication quality, and overall skill match — "
            f"resulted in a score of {score}%, which did not reach the final selection bar. "
            f"The role requires strong proficiency in: {skills_str}. "
            f"The feedback below outlines the specific areas where further development would strengthen your candidacy."
        )
        suggestions = [
            f"Strengthen technical skills in: {missing[0] if missing else skills_str}",
            "Build portfolio projects that demonstrate the role's required technologies",
            "Practice structured technical interviews with focus on depth and clarity",
            "Obtain relevant certifications in the core skill areas",
            "Apply for junior-level roles in the same domain to build more experience",
        ]
        roadmap = [
            f"Phase 1 (1-2 months): Focus on learning {missing[0] if missing else 'core required skills'}",
            "Phase 2 (2-3 months): Build and publish 2-3 relevant projects",
            "Phase 3 (3-4 months): Practice interviews and assessments regularly",
            "Phase 4: Reapply with a significantly updated profile and portfolio",
        ]
        resume_suggestions = [
            "Restructure resume to highlight the most relevant skills and projects first",
            "Add quantified achievements (e.g., 'improved performance by X%')",
            "Include new skills, courses, or certifications obtained during preparation",
        ]
        reapply_advice = (
            f"After completing the recommended improvement steps above — particularly building stronger experience in "
            f"{missing[0] if missing else skills_str} — you are encouraged to reapply. "
            f"This role has high standards, but your progress through the full pipeline shows real potential."
        )
        friendly_message = (
            f"Thank you for going through our complete hiring process for the {job_title} role. "
            f"Reaching the final evaluation stage is a significant achievement, and the detailed feedback above "
            f"gives you a clear roadmap to strengthen your candidacy. We look forward to reviewing your application again."
        )

    return {
        "rejection_stage": stage,
        "main_reason": main_reason,
        "detailed_reason": detailed_reason,
        "missing_skills": missing[:6],
        "weak_areas": [f"Skills in {skills_str}" if stage == "ATS" else "Technical depth and specificity"],
        "improvement_suggestions": suggestions,
        "learning_roadmap": roadmap,
        "resume_suggestions": resume_suggestions,
        "reapply_advice": reapply_advice,
        "candidate_friendly_message": friendly_message,
    }


# ─────────────────────────────────────────────────────────────────────────────
# RESPONSE VALIDATOR
# ─────────────────────────────────────────────────────────────────────────────

def _validate_and_normalize(data: dict, stage: str) -> dict:
    """
    Ensure all required fields exist and are non-empty.
    Replaces missing or placeholder values with meaningful defaults.
    """
    def safe_str(key: str, default: str) -> str:
        v = str(data.get(key, "")).strip()
        bad = ["n/a", "none", "not available", "no data"]
        if not v or any(b in v.lower() for b in bad) or len(v) < 10:
            return default
        return v[:2000]

    def safe_list(key: str, default: list) -> list:
        v = data.get(key, [])
        if isinstance(v, list) and len(v) >= 1:
            return [str(i).strip() for i in v if str(i).strip()][:10]
        return default

    stage = stage.upper()
    return {
        "rejection_stage": stage,
        "main_reason": safe_str("main_reason",
            f"Your application did not meet the required threshold at the {stage} stage."),
        "detailed_reason": safe_str("detailed_reason",
            f"Your application was evaluated at the {stage} stage and did not meet the required criteria."),
        "missing_skills": safe_list("missing_skills", ["Required technical skills"]),
        "weak_areas": safe_list("weak_areas", ["Skill match with job requirements"]),
        "improvement_suggestions": safe_list("improvement_suggestions",
            ["Build projects in the required skill areas", "Study the role's core technologies"]),
        "learning_roadmap": safe_list("learning_roadmap",
            ["Step 1: Identify skill gaps", "Step 2: Study and practice", "Step 3: Reapply"]),
        "resume_suggestions": safe_list("resume_suggestions",
            ["Highlight relevant skills prominently", "Add projects demonstrating required technologies"]),
        "reapply_advice": safe_str("reapply_advice",
            "We encourage you to strengthen the areas above and reapply in the future."),
        "candidate_friendly_message": safe_str("candidate_friendly_message",
            "Thank you for applying. We encourage you to use this feedback to grow and apply again."),
    }


# ─────────────────────────────────────────────────────────────────────────────
# PUBLIC API
# ─────────────────────────────────────────────────────────────────────────────

def generate_rejection_explanation(
    stage: str,
    candidate_profile: str = "",
    resume_skills: list = None,
    job_title: str = "",
    job_description: str = "",
    required_skills: list = None,
    score: Any = 0,
    threshold: Any = 60,
    failure_reasons: list = None,
    evaluation_data: dict = None,
) -> dict:
    """
    Generate a detailed, AI-powered rejection explanation for a candidate.

    Parameters
    ----------
    stage            : "ATS" | "EXAM" | "INTERVIEW" | "RISK" | "FINAL"
    candidate_profile: Text summary of candidate's education, experience, skills
    resume_skills    : List of skills extracted from resume/profile
    job_title        : Title of the job being applied for
    job_description  : Full job description text
    required_skills  : List of required skills for the job
    score            : Score achieved (0-100)
    threshold        : Minimum score required (0-100)
    failure_reasons  : List of specific failure reason strings
    evaluation_data  : Additional evaluation data dict (exam results, interview scores, etc.)

    Returns
    -------
    dict with keys:
      rejection_stage, main_reason, detailed_reason, missing_skills,
      weak_areas, improvement_suggestions, learning_roadmap,
      resume_suggestions, reapply_advice, candidate_friendly_message
    """
    if resume_skills is None:
        resume_skills = []
    if required_skills is None:
        required_skills = []
    if failure_reasons is None:
        failure_reasons = []
    if evaluation_data is None:
        evaluation_data = {}

    stage = stage.upper()
    if stage not in VALID_STAGES:
        logger.warning("[REJECTION] Unknown stage '%s' — defaulting to FINAL", stage)
        stage = "FINAL"

    logger.info(
        "[REJECTION] Generating explanation — stage=%s | job='%s' | score=%s | threshold=%s",
        stage, job_title, score, threshold,
    )

    # Build stage-specific prompt
    prompt = _get_prompt(
        stage=stage,
        candidate_profile=candidate_profile,
        resume_skills=resume_skills,
        job_title=job_title,
        job_description=job_description,
        required_skills=required_skills,
        score=score,
        threshold=threshold,
        failure_reasons=failure_reasons,
        evaluation_data=evaluation_data,
    )

    # Call Ollama with retry
    raw = _call_ollama_with_retry(prompt, max_retries=2)
    data = _extract_json_safe(raw) if raw else None

    if data:
        logger.info("[REJECTION] Ollama explanation generated successfully for stage=%s", stage)
        return _validate_and_normalize(data, stage)

    # Fallback: generate from available data without Ollama
    logger.warning(
        "[REJECTION] Ollama failed for stage=%s — using structured fallback explanation", stage
    )
    fallback = _generate_fallback(
        stage=stage,
        job_title=job_title,
        required_skills=required_skills,
        resume_skills=resume_skills,
        score=score,
        threshold=threshold,
        failure_reasons=failure_reasons,
    )
    return fallback
