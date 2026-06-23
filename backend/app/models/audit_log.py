from sqlalchemy import Column, Integer, String, Text, ForeignKey, TIMESTAMP
from app.database import Base

class AuditLog(Base):
    __tablename__ = "audit_logs"

    log_id = Column(Integer, primary_key=True)
    application_id = Column(Integer, ForeignKey("applications.application_id"))
    decision = Column(String(50))
    reason = Column(Text)
    timestamp = Column(TIMESTAMP)
