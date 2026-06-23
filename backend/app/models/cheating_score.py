from sqlalchemy import Column, Integer, Float, String, JSON, TIMESTAMP, UniqueConstraint
from sqlalchemy.sql import func
from app.database import Base


class ExamBehavioralMetrics(Base):
    """
    Aggregated behavioral metrics + cheating risk score per exam session.

    Computed by behavioral_service.compute_cheating_score() when:
      a) A HIGH severity event arrives (real-time update), OR
      b) The exam is submitted (final snapshot), OR
      c) POST /behavioral/process is called explicitly.

    risk_level values: 'safe' | 'suspicious' | 'high_risk'

    flags: JSON list of human-readable pattern detections, e.g.:
      ["paste_only_solution", "unrealistic_typing_speed", "no_incremental_coding"]
    """
    __tablename__ = "exam_behavioral_metrics"
    __table_args__ = (UniqueConstraint("exam_id", name="uq_exam_behavioral_metrics_exam"),)

    metric_id   = Column(Integer, primary_key=True, autoincrement=True)
    exam_id     = Column(Integer, nullable=False, unique=True, index=True)
    user_id     = Column(Integer, nullable=True, index=True)   # applicant user_id

    # ── Raw counters ───────────────────────────────────────────────────────────
    total_keystrokes    = Column(Integer, default=0)
    paste_count         = Column(Integer, default=0)
    large_insert_count  = Column(Integer, default=0)
    tab_switch_count    = Column(Integer, default=0)
    window_blur_count   = Column(Integer, default=0)
    idle_events_count   = Column(Integer, default=0)
    answer_changes      = Column(Integer, default=0)

    # ── Computed metrics ───────────────────────────────────────────────────────
    avg_typing_speed_wpm  = Column(Float, default=0.0)   # words per minute
    total_active_seconds  = Column(Float, default=0.0)   # time with activity
    idle_seconds          = Column(Float, default=0.0)   # time with no input
    editing_ratio         = Column(Float, default=0.0)   # unique edits / keystrokes

    # ── Score & classification ─────────────────────────────────────────────────
    paste_score         = Column(Float, default=0.0)
    idle_score          = Column(Float, default=0.0)
    insertion_score     = Column(Float, default=0.0)
    speed_anomaly_score = Column(Float, default=0.0)
    cheating_score      = Column(Float, default=0.0)     # 0–100
    risk_level          = Column(String(15), default="safe")

    # ── Pattern detection flags ────────────────────────────────────────────────
    flags = Column(JSON, default=list)

    computed_at = Column(TIMESTAMP, server_default=func.now(), onupdate=func.now())
    created_at  = Column(TIMESTAMP, server_default=func.now())
