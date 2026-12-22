from typing import Optional

from pydantic import BaseModel, field_validator

ALLOWED_JOB_TYPES = frozenset({"Full-time", "Part-time", "Contract", "Internship"})
ALLOWED_SKILL_LEVELS = frozenset({"Beginner", "Intermediate", "Advanced"})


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

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 3:
            raise ValueError("Job title must be at least 3 characters.")
        if len(cleaned) > 150:
            raise ValueError("Job title must be 150 characters or fewer.")
        return cleaned

    @field_validator("description")
    @classmethod
    def validate_description(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 20:
            raise ValueError("Job description must be at least 20 characters.")
        if len(cleaned) > 5000:
            raise ValueError("Job description must be 5000 characters or fewer.")
        return cleaned

    @field_validator("required_skills")
    @classmethod
    def validate_required_skills(cls, value: str) -> str:
        cleaned = value.strip()
        skills = [s.strip() for s in cleaned.split(",") if s.strip()]
        if not skills:
            raise ValueError("Provide at least one required skill.")
        normalized = ", ".join(skills)
        if len(normalized) > 2000:
            raise ValueError("Required skills must be 2000 characters or fewer.")
        return normalized

    @field_validator("required_skill_level", mode="before")
    @classmethod
    def validate_required_skill_level(cls, value: object) -> str:
        if value is None:
            return "Intermediate"
        if not isinstance(value, str):
            raise ValueError("Invalid required_skill_level.")
        cleaned = value.strip()
        if not cleaned:
            return "Intermediate"
        if cleaned not in ALLOWED_SKILL_LEVELS:
            raise ValueError(
                f"Invalid required_skill_level '{cleaned}'. Must be one of: {sorted(ALLOWED_SKILL_LEVELS)}."
            )
        return cleaned

    @field_validator("experience_required")
    @classmethod
    def validate_experience_required(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Experience requirement is required.")
        if len(cleaned) > 100:
            raise ValueError("Experience requirement must be 100 characters or fewer.")
        return cleaned

    @field_validator("salary")
    @classmethod
    def validate_salary(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        if len(cleaned) > 100:
            raise ValueError("Salary must be 100 characters or fewer.")
        return cleaned

    @field_validator("location")
    @classmethod
    def validate_location(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        if len(cleaned) > 150:
            raise ValueError("Location must be 150 characters or fewer.")
        return cleaned

    @field_validator("job_type", mode="before")
    @classmethod
    def validate_job_type(cls, value: object) -> str:
        if value is None:
            return "Full-time"
        if not isinstance(value, str):
            raise ValueError("Invalid job_type.")
        cleaned = value.strip()
        if not cleaned:
            return "Full-time"
        if cleaned not in ALLOWED_JOB_TYPES:
            raise ValueError(
                f"Invalid job_type '{cleaned}'. Must be one of: {sorted(ALLOWED_JOB_TYPES)}."
            )
        return cleaned

    @field_validator("last_date")
    @classmethod
    def validate_last_date(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None