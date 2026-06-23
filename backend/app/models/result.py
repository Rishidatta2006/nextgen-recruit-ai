from sqlalchemy import Column, Integer, Float, String, Boolean, TIMESTAMP
from sqlalchemy.sql import func
from app.database import Base


class ExamResult(Base):
    __tablename__ = "results"

    result_id = Column(Integer, primary_key=True, autoincrement=True)
    exam_id = Column(Integer, nullable=False)
    score = Column(Integer, default=0)
    total_questions = Column(Integer, default=0)
    percentage = Column(Float, default=0.0)
    status = Column(String(10))          # "pass" or "fail"
    shortlisted = Column(Boolean, default=False)   # True if ATS >= 60 AND exam % >= 70
    interview_decision = Column(String(20), nullable=True)  # "selected" / "rejected" after interview
    submitted_at = Column(TIMESTAMP, server_default=func.now())
