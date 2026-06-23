from sqlalchemy import Column, BigInteger, Integer, String, DateTime, JSON, TIMESTAMP
from sqlalchemy.sql import func
from app.database import Base


class BehavioralEvent(Base):
    """
    High-frequency raw event log.

    One row per event emitted by the frontend tracker.
    Designed for bulk inserts — no FK constraints so inserts never block.

    event_type values
    -----------------
    keystroke       — user pressed a key (payload: {wpm_sample, interval_ms})
    paste           — Ctrl+V or right-click paste detected (payload: {char_count})
    large_insert    — answer delta exceeded LARGE_INSERT_CHAR_THRESHOLD
    tab_switch      — document.hidden became true
    window_blur     — window lost focus
    fullscreen_exit — exam left fullscreen
    idle_detected   — no activity for IDLE_GAP_SECONDS seconds
    answer_change   — MCQ option selected (payload: {question_id, old_idx, new_idx})
    """
    __tablename__ = "behavioral_events"

    event_id  = Column(BigInteger, primary_key=True, autoincrement=True)
    exam_id   = Column(Integer, nullable=False, index=True)
    user_id   = Column(Integer, nullable=True, index=True)   # applicant user_id

    # What happened
    event_type = Column(String(40), nullable=False)

    # Flexible per-event metadata (wpm, char_count, etc.)
    payload   = Column(JSON, nullable=True)

    # client_ts: reported by browser — used for ordering & delta computation
    # server_ts: set by backend at receipt — ground truth for anti-spoof checks
    client_ts = Column(DateTime, nullable=True)
    server_ts = Column(DateTime, server_default=func.now(), nullable=False)

    created_at = Column(TIMESTAMP, server_default=func.now())
