from sqlalchemy import Column, Integer, String, DateTime, TIMESTAMP, JSON, Boolean, Text
from sqlalchemy.sql import func
from app.database import Base


class ExamLog(Base):
    __tablename__ = "exam_logs"

    log_id         = Column(Integer, primary_key=True, autoincrement=True)
    exam_id        = Column(Integer, nullable=False)        # matches exam_sessions.exam_id
    event_type     = Column(String(50), nullable=False)     # "tab_switch", "face_not_detected", …
    timestamp      = Column(DateTime, nullable=False)
    log_metadata   = Column("metadata", JSON, nullable=True)
    violation_flag = Column(Boolean, default=False)         # True if strike-worthy
    created_at     = Column(TIMESTAMP, server_default=func.now())

    # ── Warning detail fields (v2.0) ─────────────────────────────────────────
    warning_count  = Column(Integer, nullable=True)         # which warning number (1/2/3)
    warning_reason = Column(Text, nullable=True)            # human-readable reason string
    action_taken   = Column(String(50), nullable=True)      # "warning" | "terminated"
    context        = Column(String(20), nullable=True)      # "exam" | "interview"
