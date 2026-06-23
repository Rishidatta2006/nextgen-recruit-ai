from pydantic import BaseModel
from typing import Optional

class JobCreate(BaseModel):
    title: str
    description: str
    required_skills: str
    required_skill_level: Optional[str] = "Intermediate"
    experience_required: str
    salary: Optional[str] = None
    location: Optional[str] = None
    job_type: Optional[str] = "Full-time"
    last_date: Optional[str] = None   # Accept as string "YYYY-MM-DD"