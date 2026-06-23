from sqlalchemy import Column, Integer, String, Text, Enum, TIMESTAMP
from sqlalchemy.sql import func
from app.exam_database import ExamBase
import enum


class DifficultyLevel(enum.Enum):
    easy = "easy"
    medium = "medium"
    hard = "hard"


class QuestionType(enum.Enum):
    MCQ = "MCQ"
    coding = "coding"


class ValidationStatus(enum.Enum):
    pending = "pending"
    approved = "approved"


class QuestionBank(ExamBase):
    __tablename__ = "question_bank"

    question_id = Column(Integer, primary_key=True, autoincrement=True)
    question_text = Column(Text, nullable=False)
    skill_tag = Column(String(100), nullable=False)
    topic = Column(String(100))
    difficulty_level = Column(Enum(DifficultyLevel), nullable=False)
    question_type = Column(Enum(QuestionType), nullable=False, default="MCQ")
    option_a = Column(Text)
    option_b = Column(Text)
    option_c = Column(Text)
    option_d = Column(Text)
    correct_answer = Column(String(10))
    validation_status = Column(Enum(ValidationStatus), default="pending")
    created_by = Column(Integer)
    created_at = Column(TIMESTAMP, server_default=func.now())
