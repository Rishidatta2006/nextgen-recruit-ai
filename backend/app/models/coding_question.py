from sqlalchemy import Column, Integer, String, Text, Enum, JSON, Float, TIMESTAMP
from sqlalchemy.sql import func
from app.exam_database import ExamBase
import enum

class CodingDifficulty(enum.Enum):
    easy = "easy"
    medium = "medium"
    hard = "hard"

class CodingQuestion(ExamBase):
    __tablename__ = "coding_questions"

    id = Column(Integer, primary_key=True, autoincrement=True)
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=False)
    difficulty = Column(Enum(CodingDifficulty), nullable=False, default="medium")
    language = Column(String(100), nullable=True) # Legacy: 'python,java,cpp' or empty for all
    allowed_languages = Column(JSON, nullable=True)  # New: ["python", "java", "cpp", "javascript", "c"]
    input_format = Column(Text, nullable=True)
    output_format = Column(Text, nullable=True)
    constraints = Column(Text, nullable=True)
    sample_input = Column(Text, nullable=True)
    sample_output = Column(Text, nullable=True)
    hidden_test_cases = Column(JSON, nullable=True)
    time_limit = Column(Float, default=1.0) # seconds
    created_at = Column(TIMESTAMP, server_default=func.now())
