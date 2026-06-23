from sqlalchemy import Column, Integer, String, DateTime, ForeignKey
from app.database import Base

class EmailVerificationToken(Base):
    __tablename__ = "email_verification_tokens"

    token_id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.user_id"))
    token = Column(String(255))
    expires_at = Column(DateTime)
