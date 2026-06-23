from pydantic import BaseModel
from typing import Optional

class ApplicantProfileCreate(BaseModel):
    education: str
    skills: str
    certifications: Optional[str] = None
    experience: str

class ApplicantProfileUpdate(BaseModel):
    education: Optional[str] = None
    skills: Optional[str] = None
    certifications: Optional[str] = None
    experience: Optional[str] = None