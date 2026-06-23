from sqlalchemy import Column, Integer, String, Text, ForeignKey, TIMESTAMP
from sqlalchemy.sql import func
from app.database import Base


class Interview(Base):
    __tablename__ = "interviews"

    interview_id = Column(Integer, primary_key=True, autoincrement=True)
    application_id = Column(Integer, ForeignKey("applications.application_id"), nullable=False)
    meeting_link = Column(String(300), nullable=False)
    scheduled_time = Column(TIMESTAMP, nullable=False)

    # "scheduled" | "completed" | "cancelled"
    status = Column(String(20), default="scheduled")

    # JSON-encoded list of interview questions generated per candidate + job
    # Format: '["Question 1", "Question 2", ...]'
    interview_questions = Column(Text, nullable=True)

    # Recruiter notes recorded during or after interview
    notes = Column(Text, nullable=True)

    # "selected" | "rejected" | "pending"
    decision = Column(String(50), nullable=True)

    # Detailed feedback from the recruiter
    feedback = Column(Text, nullable=True)

    created_at = Column(TIMESTAMP, server_default=func.now())
