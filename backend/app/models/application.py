from sqlalchemy import Column, Integer, Float, String, Text, ForeignKey, TIMESTAMP
from sqlalchemy.sql import func
from app.database import Base


class Application(Base):
    __tablename__ = "applications"

    application_id = Column(Integer, primary_key=True, index=True)
    applicant_id = Column(Integer, ForeignKey("applicant_profiles.applicant_id"))
    job_id = Column(Integer, ForeignKey("jobs.job_id"))

    ats_score = Column(Float, default=0.0)

    # 0 = Pending
    # 1 = Eligible
    # 2 = Not Eligible
    eligibility_status = Column(Integer, default=0)

    # Recruiter decision after shortlisting
    # None = No decision yet, "interview" = Schedule interview, "reject" = Rejected
    recruiter_decision = Column(String(20), nullable=True)

    # AI-generated rejection explanation JSON (stored when applicant is rejected at any stage)
    # Structure: { rejection_stage, main_reason, detailed_reason, missing_skills,
    #              weak_areas, improvement_suggestions, learning_roadmap,
    #              resume_suggestions, reapply_advice, candidate_friendly_message }
    rejection_explanation_json = Column(Text, nullable=True)

    applied_at = Column(TIMESTAMP, server_default=func.now())