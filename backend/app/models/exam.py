from sqlalchemy import Column, Integer, String, Enum, TIMESTAMP
from sqlalchemy.sql import func
from app.database import Base
import enum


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
