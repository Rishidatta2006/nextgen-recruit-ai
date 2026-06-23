from pydantic import BaseModel
from typing import Optional
from enum import Enum


class DifficultyLevel(str, Enum):
    easy = "easy"
    medium = "medium"
    hard = "hard"


class QuestionType(str, Enum):
    MCQ = "MCQ"
    coding = "coding"


class QuestionCreate(BaseModel):
    question_text: str
    skill_tag: str
    topic: Optional[str] = None
    difficulty_level: DifficultyLevel
    question_type: QuestionType = QuestionType.MCQ
    option_a: Optional[str] = None
    option_b: Optional[str] = None
    option_c: Optional[str] = None
    option_d: Optional[str] = None
    correct_answer: Optional[str] = None


class QuestionOut(BaseModel):
    question_id: int
    question_text: str
    skill_tag: str
    topic: Optional[str]
    difficulty_level: str
    question_type: str
    option_a: Optional[str]
    option_b: Optional[str]
    option_c: Optional[str]
    option_d: Optional[str]
    correct_answer: Optional[str]
    validation_status: str
    created_by: Optional[int]

    class Config:
        from_attributes = True
