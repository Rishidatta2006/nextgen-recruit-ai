from sqlalchemy import Column, Integer, String, Text, ForeignKey
from app.database import Base

class ApplicantProfile(Base):
    __tablename__ = "applicant_profiles"

    applicant_id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.user_id"))
    education = Column(String(200))
    skills = Column(Text)
    certifications = Column(Text, nullable=True)
    experience = Column(String(100))
    resume_path = Column(String(255))
