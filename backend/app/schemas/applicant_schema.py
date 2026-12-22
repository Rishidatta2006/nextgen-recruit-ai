from typing import Optional
from pydantic import BaseModel, field_validator


def _require_non_blank(v: Optional[str], field_name: str) -> Optional[str]:
    if v is None:
        return None
    cleaned = v.strip()
    if not cleaned:
        raise ValueError(f"{field_name} cannot be empty or blank.")
    return cleaned


class ApplicantProfileCreate(BaseModel):
    education: str
    skills: str
    certifications: Optional[str] = None
    experience: str

    @field_validator("education", "skills", "experience")
    @classmethod
    def validate_required_fields(cls, v: str, info) -> str:
        return _require_non_blank(v, info.field_name) or ""


class ApplicantProfileUpdate(BaseModel):
    education: Optional[str] = None
    skills: Optional[str] = None
    certifications: Optional[str] = None
    experience: Optional[str] = None

    @field_validator("education", "skills", "experience")
    @classmethod
    def validate_optional_fields(cls, v: Optional[str], info) -> Optional[str]:
        return _require_non_blank(v, info.field_name)