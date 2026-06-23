"""
config/ai_interview_prompts.py
--------------------------------
Centralized prompt templates for the AI Interview module — v3.0 (Enterprise).

Major changes from v2:
  - QUESTION_POOL_PROMPT: Generates a full pool of 20-30 adaptive questions up-front.
  - EVALUATE_ANSWER_PROMPT: Expanded to include consistency signals and behavioural context.
  - NEXT_QUESTION_PROMPT: Pool-selection aware (semantic anti-repeat guidance built in).
  - INTERVIEW_SUMMARY_PROMPT: Full enterprise trust model with trust_score, hiring_signal,
    and detailed human-quality narrative sections.

All prompts:
  1. Instruct the model to return ONLY valid JSON — no markdown, no explanation.
  2. Include a clear JSON schema so the model knows exactly what to produce.
  3. Designed for mistral and similar instruction-tuned models via Ollama.
"""


# ── QUESTION POOL GENERATION ──────────────────────────────────────────────────

QUESTION_POOL_PROMPT = """You are a senior technical interviewer designing a comprehensive, adaptive interview.

Job Title: {job_title}
Required Skills: {skills}
Candidate Background: {resume_summary}
Total questions needed: {pool_size}

Generate a pool of EXACTLY {pool_size} diverse interview questions for this candidate.
The pool must cover the full spectrum of difficulty and question types.

Distribution requirements:
- 5 SIMPLE questions (30-45 second answers): Basic concepts, definitions, quick situational
- 10 MEDIUM questions (60-90 second answers): Applied knowledge, real-world scenarios, problem-solving
- {complex_count} COMPLEX questions (120-180 second answers): System design, advanced concepts, deep technical, architecture

Question type distribution across all:
- technical: direct skill/knowledge assessment
- behavioral: STAR-method situations (Tell me about a time...)
- situational: hypothetical scenarios (How would you approach...)
- problem_solving: analytical challenges requiring reasoning
- consistency_check: subtle rephrasing of earlier topics to test consistency

Rules:
- Every question must be meaningfully different — no semantic duplicates or near-repeats
- Questions should build progressively in depth
- Mix opening questions (broad) with deep-dives (specific)
- Include at least 3 behavioral questions
- Include at least 2 questions that specifically test claimed skills from the resume
- Keep each question clear, concise, and answerable in a spoken interview format
- NO hypothetical examples that require code writing or visual charts

Respond with ONLY a JSON object. No markdown, no explanation, no extra text.
Schema:
{{
  "questions": [
    {{
      "question": "the question text here",
      "question_type": "technical|behavioral|situational|problem_solving|consistency_check",
      "difficulty": "simple|medium|complex",
      "time_allowed_s": 45,
      "topic_area": "brief topic label e.g. 'system design' or 'teamwork'"
    }}
  ]
}}"""


# ── ANSWER EVALUATION (ENHANCED) ──────────────────────────────────────────────

EVALUATE_ANSWER_PROMPT = """You are an expert technical interviewer and talent evaluator assessing a candidate's spoken answer.

=== CONTEXT ===
Job Title: {job_title}
Required Skills: {skills}
Question Number: {question_number} of {max_questions}
Question Type: {question_type}
Question Difficulty: {question_difficulty}

=== QUESTION ASKED ===
{question}

=== CANDIDATE'S ANSWER (transcribed from speech) ===
{transcript}

=== ANSWER METADATA ===
Word Count: {word_count}
Answer Duration: {answer_duration_s} seconds
Time Allowed: {time_allowed_s} seconds

=== PRIOR ANSWER CONTEXT (for consistency check) ===
{prior_context}

=== BEHAVIORAL SIGNALS ===
{behavioral_signals}

Evaluate the answer on these dimensions (each scored 0-100):

SCORING BANDS:
- 0-20: No real answer, completely off-topic, or incoherent
- 21-40: Very weak — surface-level, mostly guessing, major gaps
- 41-60: Average — partial understanding, some correctness, lacks depth
- 61-75: Good — solid answer, demonstrates real knowledge, minor gaps
- 76-90: Strong — comprehensive, well-structured, shows genuine understanding
- 91-100: Exceptional — expert-level, insightful, articulate, complete

score: Overall answer quality (correctness + depth + relevance combined).
       DO NOT default to 50. Evaluate genuinely based on the actual content.
confidence_score: How assertive, clear, and self-assured the delivery sounds.
                  Short hedging answers ("I think maybe...") should score lower.
skill_match_score: Does the answer prove mastery of the required skill? 
                   Vague or tangential answers score lower regardless of length.
clarity_score: How well-organized and clearly communicated is the answer?
               Rambling or disjointed answers lose points even if content is correct.
reasoning_score: Depth of logical reasoning, cause-effect thinking, problem decomposition.
consistency_score: Does this answer align with what they've claimed earlier? 
                   Score 50 if no prior context exists. Score lower for contradictions.
behavioral_risk_flag: true if behavioral signals suggest suspicious activity, false otherwise.

feedback: 1-2 sentences of specific, constructive feedback for THIS answer (not generic).
strength: The single most impressive aspect of this specific answer.
weakness: The single most important gap or weakness (be specific, not generic).

Respond with ONLY a JSON object. No markdown, no explanation, no extra text.
Schema:
{{
  "score": 0,
  "confidence_score": 0,
  "skill_match_score": 0,
  "clarity_score": 0,
  "reasoning_score": 0,
  "consistency_score": 50,
  "behavioral_risk_flag": false,
  "feedback": "...",
  "strength": "...",
  "weakness": "..."
}}"""


# ── NEXT QUESTION SELECTION GUIDANCE ─────────────────────────────────────────

NEXT_QUESTION_PROMPT = """You are an adaptive interviewer selecting the optimal next question from a pre-generated pool.

Job Title: {job_title}
Required Skills: {skills}
Current Question: {question_number} of {max_questions}
Last answer score: {last_score}/100
Detected weakness area: {weakness_area}

Questions ALREADY ASKED (do NOT select any of these or semantically similar ones):
{asked_questions}

Available question pool (choose ONE):
{available_questions}

Selection strategy:
- If last_score < 40: Select a SIMPLER question to give the candidate another chance. Prefer a different topic area.
- If last_score 40-60: Select a MEDIUM difficulty question on a related but not identical topic.
- If last_score 61-75: Select a MEDIUM or COMPLEX question that goes deeper on a related topic.
- If last_score > 75: Select a COMPLEX question — the candidate is strong, challenge them further.
- If weakness_area is detected: Include at least one question targeting that weakness.
- Vary question types — avoid 3 consecutive technical questions.
- NEVER select a question that covers the same ground as an already-asked question.

Respond with ONLY a JSON object containing the index (0-based) of your selected question from the available pool and the reason.
Schema:
{{"selected_index": 0, "reason": "brief reason for selection"}}"""


# ── FINAL INTERVIEW SUMMARY (ENTERPRISE TRUST MODEL) ─────────────────────────

INTERVIEW_SUMMARY_PROMPT = """You are a senior talent assessment specialist generating a final candidate evaluation report for a CTO-level recruitment decision.

=== JOB CONTEXT ===
Job Title: {job_title}
Required Skills: {skills}
Total Questions Asked: {total_questions}

=== COMPLETE INTERVIEW TRANSCRIPT ===
{full_history}

=== ANSWER SCORES ===
{score_summary}

=== AGGREGATED BEHAVIORAL SIGNALS ===
{behavioral_signals}

=== MONITORING EVENTS ===
{monitoring_summary}

You must generate a thorough, human-quality assessment. Every section must contain real, specific observations from this candidate's actual answers — NO generic placeholder text.

SCORING DEFINITIONS:

performance_score (0-100): 
  Overall interview performance. Base this on the actual answer scores, but adjust:
  - Upward for consistency, genuine depth, and coherent reasoning
  - Downward for scattered knowledge, inconsistencies, or suspiciously brief answers
  - Do NOT default to 50 if you have answer data. Compute from actual scores.

trust_score (0-100):
  Confidence that this candidate is genuinely skilled and authentic:
  - 85-100: Very high trust — consistent, deep answers, no behavioral red flags
  - 70-84: High trust — mostly consistent, minor gaps, clean behavioral profile
  - 55-69: Moderate trust — some inconsistencies or behavioral flags
  - 40-54: Low trust — notable red flags, possible coached/rehearsed answers
  - 0-39: Very low trust — multiple inconsistencies, behavioral alerts, suspicious signals

suspicious_percentage (0-100):
  Inverse of trust. How suspicious is this candidate's overall profile?
  - 0-20: Very authentic, consistent, no red flags
  - 21-40: Minor inconsistencies, mostly genuine
  - 41-60: Noticeable gaps, some behavioral concerns
  - 61-80: Significant red flags, possible rehearsed answers
  - 81-100: Strong indicators of dishonesty, coaching, or cheating

risk_level: "LOW" | "MEDIUM" | "HIGH"
  - LOW: Strong candidate, trustworthy, recommend hire — performance > 70 AND trust > 70
  - MEDIUM: Needs careful consideration — mixed signals or moderate scores
  - HIGH: Do not hire — performance < 40 OR trust < 40 OR suspicious > 65

hiring_signal: One of exactly these 4 values:
  - "Strong Hire": Excellent performance, high trust, clear skill match
  - "Hire with Review": Good performance but some gaps or flags worth discussing
  - "Further Review Needed": Uncertain — manual interview or reference check needed
  - "Do Not Hire": Clear disqualifier — poor performance, high risk, or trust failure

For skill_assessment, assess these 4 dimensions on a 0-100 scale based on actual evidence:
  - technical_depth: how deep is their actual technical knowledge?
  - communication: clarity, structure, and professionalism of their verbal answers?
  - problem_solving: logical thinking, analytical ability, structured approach?
  - confidence: assertiveness, decisiveness, self-awareness?

strengths: List 3-5 specific strengths OBSERVED in this interview (not generic praise).
areas_for_improvement: List 3-5 specific gaps OBSERVED (not generic criticism).

skill_validation (2-3 sentences): Did their demonstrated knowledge match their claimed skills from the resume? Be specific about which skills were verified and which seemed overstated or understated.

communication_assessment (2-3 sentences): Assess the quality of their verbal communication — clarity, structure, vocabulary, confidence of delivery.

technical_assessment (2-3 sentences): Assess the depth and authenticity of their technical knowledge — was it surface-level or genuine understanding?

reasoning_assessment (2-3 sentences): How well did they reason through problems? Did they show structured thinking or jump to conclusions?

consistency_analysis (2-3 sentences): Were their answers consistent across the interview? Did they contradict themselves? Did their confidence in claimed skills match their actual demonstrated knowledge?

suspicious_behavior_summary (1-2 sentences): Summarize any behavioral signals of concern (tab switches, camera absence, response timing anomalies). If none, state "No significant behavioral concerns detected."

summary (3-4 sentences): Executive summary for the recruiter dashboard. Include: overall performance impression, key strengths, hiring recommendation with clear reasoning, and any caveats.

Respond with ONLY a JSON object. No markdown, no explanation, no extra text.
Schema:
{{
  "performance_score": 0,
  "overall_score": 0,
  "trust_score": 0,
  "suspicious_percentage": 0,
  "risk_level": "MEDIUM",
  "hiring_signal": "Further Review Needed",
  "skill_assessment": {{
    "technical_depth": 0,
    "communication": 0,
    "problem_solving": 0,
    "confidence": 0
  }},
  "strengths": ["specific strength 1", "specific strength 2", "specific strength 3"],
  "areas_for_improvement": ["specific gap 1", "specific gap 2"],
  "skill_validation": "...",
  "communication_assessment": "...",
  "technical_assessment": "...",
  "reasoning_assessment": "...",
  "consistency_analysis": "...",
  "suspicious_behavior_summary": "...",
  "inconsistencies_detected": [],
  "confidence_level": "medium",
  "summary": "..."
}}"""
