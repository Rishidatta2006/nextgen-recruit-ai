from sqlalchemy import Column, Integer, String, Boolean
from app.database import Base


class ExamQuestion(Base):
    __tablename__ = "exam_questions"

    id = Column(Integer, primary_key=True, autoincrement=True)
    exam_id = Column(Integer, nullable=False)
    question_id = Column(Integer, nullable=False)   # references examdatabase.question_bank (no cross-DB FK)
    candidate_answer = Column(String(10), nullable=True)
    is_correct = Column(Boolean, nullable=True)
