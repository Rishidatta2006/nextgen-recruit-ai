from sqlalchemy import Column, Integer, String, Text, Float, TIMESTAMP, ForeignKey, Enum
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.database import Base
import enum

class CodingStatus(enum.Enum):
    passed = "passed"
    failed = "failed"
    error = "error"
    evaluating = "evaluating"

class CodingSubmission(Base):
    __tablename__ = "coding_submissions"

    id = Column(Integer, primary_key=True, autoincrement=True)
    user_id = Column(Integer, ForeignKey("users.user_id", ondelete="CASCADE"), nullable=False)
    question_id = Column(Integer, nullable=False)  # Cross-DB reference to examdatabase.coding_questions
    exam_id = Column(Integer, nullable=True)        # Links to hiringdatabase.exam_sessions.exam_id
    question_number = Column(Integer, nullable=True)  # Ordinal 1-N within the exam
    code = Column(Text, nullable=False)
    language = Column(String(50), nullable=False)
    status = Column(Enum(CodingStatus), default="evaluating")
    score = Column(Float, default=0.0)
    execution_time = Column(Float, nullable=True)   # seconds
    memory_used = Column(Float, nullable=True)       # KB
    memory_usage = Column(Float, nullable=True)      # alias column for API compatibility
    passed_tests = Column(Integer, nullable=True)
    total_tests = Column(Integer, nullable=True)
    
    # Expert-level Evaluation Components
    efficiency_score = Column(Float, default=0.0)
    quality_score = Column(Float, default=0.0)
    ai_score = Column(Float, default=0.0)
    behavior_score = Column(Float, default=0.0)
    final_score = Column(Float, default=0.0)
    rank = Column(Integer, nullable=True)
    ai_review_summary = Column(Text, nullable=True)

    created_at = Column(TIMESTAMP, server_default=func.now())

    user = relationship("User", backref="coding_submissions")

