from pydantic import BaseModel
from typing import Optional

class RecruiterProfileCreate(BaseModel):
    company_name: str
    company_email: str
    company_size: Optional[str] = None

class RecruiterProfileUpdate(BaseModel):
    company_name: Optional[str] = None
    company_email: Optional[str] = None
    company_size: Optional[str] = None