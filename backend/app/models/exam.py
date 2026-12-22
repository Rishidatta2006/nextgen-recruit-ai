import enum

from sqlalchemy import Column, Enum, Integer, String, TIMESTAMP
from sqlalchemy.sql import func

from app.database import Base


class ExamStatus(enum.Enum):
    in_progress = "in_progress"
    submitted = "submitted"
    expired = "expired"
    blocked = "blocked"


class ExamSession(Base):
    __tablename__ = "exam_sessions"

    exam_id = Column(Integer, primary_key=True, autoincrement=True)
    application_id = Column(Integer, nullable=False)
    start_time = Column(TIMESTAMP, server_default=func.now())
    end_time = Column(TIMESTAMP, nullable=True)
    status = Column(Enum(ExamStatus), default="in_progress")

    # Step 9B-2.1 minimal additive lifecycle fields (migration required before MySQL use):
    #   - assigned_coding_question_id: durable single coding question per exam (cross-DB ref)
    #   - assessment_phase: 'mcq' | 'coding' | 'completed' (keeps ExamStatus enum unchanged)
    #   - expires_at: server-authoritative UTC deadline
    #   - extra_time_minutes: explicit accommodation / interruption extension minutes
    assigned_coding_question_id = Column(Integer, nullable=True)
    assessment_phase = Column(String(20), nullable=False, default="mcq")
    expires_at = Column(TIMESTAMP, nullable=True)
    extra_time_minutes = Column(Integer, nullable=False, default=0)
