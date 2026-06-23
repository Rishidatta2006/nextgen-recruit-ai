from sqlalchemy import Column, Integer, String, Text, ForeignKey, TIMESTAMP, Date
from sqlalchemy.sql import func
from app.database import Base


class Job(Base):
    __tablename__ = "jobs"

    job_id = Column(Integer, primary_key=True, index=True)
    recruiter_id = Column(Integer, ForeignKey("recruiter_profiles.recruiter_id"))

    title = Column(String(150))
    description = Column(Text)
    required_skills = Column(Text)
    required_skill_level = Column(String(50), default="Intermediate") # Beginner, Intermediate, Advanced
    experience_required = Column(String(100))
    salary = Column(String(100))
    location = Column(String(150))
    job_type = Column(String(50))   # Full-time, Part-time, Contract, Internship
    last_date = Column(Date, nullable=True)

    # 0 = Pending
    # 1 = Approved
    # 2 = Rejected
    # 3 = Closed
    status = Column(Integer, default=0)

    created_at = Column(TIMESTAMP, server_default=func.now())