"""
models/ai_interview_session.py
--------------------------------
SQLAlchemy models for the AI Interview module — v3.0 (Enterprise).

Tables:
  - ai_interview_sessions : one row per interview session
  - ai_interview_answers  : one row per question/answer pair within a session

v3.0 additions:
  AIInterviewSession: trust_score, hiring_signal, question_pool_json,
                      questions_asked_json, total_warnings
  AIInterviewAnswer:  question_difficulty, time_allowed_s, time_used_s,
                      time_expired, copy_paste_events, inactivity_events,
                      background_noise_level, multiple_voices_detected,
                      consistency_score

Decision Engine additions (v4.0):
  AIInterviewSession: score_breakdown_json, risk_triggers_json,
                      decision_summary, recommendation_reason,
                      strengths_json, weaknesses_json, major_risk_factors_json
"""

from sqlalchemy import (
    Column, Integer, String, Text, Float, Boolean,
    ForeignKey, TIMESTAMP
)
from sqlalchemy.sql import func
from app.database import Base


class AIInterviewSession(Base):
    __tablename__ = "ai_interview_sessions"

    session_id      = Column(Integer, primary_key=True, autoincrement=True)

    application_id  = Column(Integer, ForeignKey("applications.application_id"), nullable=False)
    applicant_id    = Column(Integer, ForeignKey("applicant_profiles.applicant_id"), nullable=False)
    job_id          = Column(Integer, nullable=True)

    candidate_name  = Column(String(200), nullable=True)
    job_title       = Column(String(300), nullable=True)
    job_skills      = Column(Text, nullable=True)

    status          = Column(String(30), default="in_progress", nullable=False)

    total_questions  = Column(Integer, default=0)
    max_questions    = Column(Integer, default=20)

    # Pre-generated question pool (JSON list of question dicts)
    question_pool_json    = Column(Text, nullable=True)
    # Ordered list of question texts already asked (JSON list of strings)
    questions_asked_json  = Column(Text, nullable=True)

    # Final results
    overall_score         = Column(Float, nullable=True)
    performance_score     = Column(Float, nullable=True)
    trust_score           = Column(Float, nullable=True)       # NEW v3.0
    suspicious_percentage = Column(Float, nullable=True)
    risk_level            = Column(String(10), nullable=True)
    hiring_signal         = Column(String(50), nullable=True)  # NEW v3.0
    summary_json          = Column(Text, nullable=True)

    # ── Decision Engine output fields (v4.0) ─────────────────────────────────
    # Structured score breakdown (JSON: {technical_performance, reasoning, ...})
    score_breakdown_json       = Column(Text, nullable=True)
    # Deterministic risk triggers list (JSON: ["...", ...])
    risk_triggers_json         = Column(Text, nullable=True)
    # AI-generated narrative fields
    decision_summary           = Column(Text, nullable=True)   # short 2–3 sentence summary
    recommendation_reason      = Column(Text, nullable=True)   # recruiter-facing reason
    strengths_json             = Column(Text, nullable=True)   # JSON list of strengths
    weaknesses_json            = Column(Text, nullable=True)   # JSON list of weaknesses
    major_risk_factors_json    = Column(Text, nullable=True)   # JSON list of risk factors

    # Monitoring
    total_warnings        = Column(Integer, default=0)         # NEW v3.0

    recruiter_decision  = Column(String(20), nullable=True)

    created_at  = Column(TIMESTAMP, server_default=func.now())
    updated_at  = Column(TIMESTAMP, server_default=func.now(), onupdate=func.now())


class AIInterviewAnswer(Base):
    __tablename__ = "ai_interview_answers"

    answer_id       = Column(Integer, primary_key=True, autoincrement=True)
    session_id      = Column(Integer, ForeignKey("ai_interview_sessions.session_id",
                                                  ondelete="CASCADE"), nullable=False)

    question_number = Column(Integer, nullable=False)
    question_text   = Column(Text, nullable=False)
    question_type   = Column(String(50), nullable=True)
    question_difficulty = Column(String(20), nullable=True)   # NEW v3.0: simple|medium|complex
    time_allowed_s  = Column(Integer, nullable=True)          # NEW v3.0
    time_used_s     = Column(Integer, nullable=True)          # NEW v3.0
    time_expired    = Column(Boolean, default=False)          # NEW v3.0

    transcript      = Column(Text, nullable=True)
    audio_filename  = Column(String(300), nullable=True)

    # Evaluation scores
    score               = Column(Float, nullable=True)
    confidence_score    = Column(Float, nullable=True)
    skill_match_score   = Column(Float, nullable=True)
    clarity_score       = Column(Float, nullable=True)
    reasoning_score     = Column(Float, nullable=True)
    consistency_score   = Column(Float, nullable=True)        # NEW v3.0

    # Audio/timing behavioral signals
    response_delay_ms   = Column(Integer, nullable=True)
    answer_duration_ms  = Column(Integer, nullable=True)
    word_count          = Column(Integer, nullable=True)
    tab_switch_count    = Column(Integer, default=0)
    copy_paste_events   = Column(Integer, default=0)          # NEW v3.0
    inactivity_events   = Column(Integer, default=0)          # NEW v3.0

    # Visual presence signals (from CameraMonitor / face-api.js)
    face_visible_pct    = Column(Float, nullable=True)
    looking_away_events = Column(Integer, nullable=True)
    face_missing_events = Column(Integer, nullable=True)
    engagement_level    = Column(String(10), nullable=True)

    # Audio environment signals
    background_noise_level    = Column(String(10), nullable=True)  # NEW v3.0: low|medium|high
    multiple_voices_detected  = Column(Boolean, default=False)     # NEW v3.0

    # Behavior signal score (combined audio + visual)
    behavior_signal_score = Column(Float, nullable=True)

    # Ollama feedback
    feedback        = Column(Text, nullable=True)
    strength        = Column(Text, nullable=True)
    weakness        = Column(Text, nullable=True)

    next_question   = Column(Text, nullable=True)

    created_at = Column(TIMESTAMP, server_default=func.now())
