from sqlalchemy import Column, Integer, String, ForeignKey
from app.database import Base


class RecruiterProfile(Base):
    __tablename__ = "recruiter_profiles"

    recruiter_id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.user_id"))
    company_name = Column(String(150))
    company_email = Column(String(150))
    company_size = Column(String(50))

    # 0 = Pending
    # 1 = Verified
    # 2 = Rejected
    verification_status = Column(Integer, default=0)