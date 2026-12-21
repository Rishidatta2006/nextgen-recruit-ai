from typing import Optional

from pydantic import BaseModel, EmailStr, field_validator


def _normalize_company_name(value: str) -> str:
    cleaned = value.strip()
    if len(cleaned) < 2:
        raise ValueError("Company name must be at least 2 characters.")
    if len(cleaned) > 150:
        raise ValueError("Company name must be 150 characters or fewer.")
    return cleaned


def _normalize_company_email(value: object) -> object:
    if isinstance(value, str):
        cleaned = value.strip().lower()
        if len(cleaned) > 150:
            raise ValueError("Company email must be 150 characters or fewer.")
        return cleaned
    return value


def _normalize_company_size(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    if len(cleaned) > 50:
        raise ValueError("Company size must be 50 characters or fewer.")
    return cleaned


class RecruiterProfileCreate(BaseModel):
    company_name: str
    company_email: EmailStr
    company_size: Optional[str] = None

    @field_validator("company_name")
    @classmethod
    def validate_company_name(cls, value: str) -> str:
        return _normalize_company_name(value)

    @field_validator("company_email", mode="before")
    @classmethod
    def normalize_company_email(cls, value: object) -> object:
        return _normalize_company_email(value)

    @field_validator("company_size")
    @classmethod
    def validate_company_size(cls, value: Optional[str]) -> Optional[str]:
        return _normalize_company_size(value)


class RecruiterProfileUpdate(BaseModel):
    company_name: Optional[str] = None
    company_email: Optional[EmailStr] = None
    company_size: Optional[str] = None

    @field_validator("company_name")
    @classmethod
    def validate_company_name(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        return _normalize_company_name(value)

    @field_validator("company_email", mode="before")
    @classmethod
    def normalize_company_email(cls, value: object) -> object:
        if value is None:
            return None
        return _normalize_company_email(value)

    @field_validator("company_size")
    @classmethod
    def validate_company_size(cls, value: Optional[str]) -> Optional[str]:
        return _normalize_company_size(value)