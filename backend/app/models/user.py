from sqlalchemy import Column, Integer, String, Boolean, TIMESTAMP, text
from app.database import Base

class User(Base):
    __tablename__ = "users"

    user_id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100))
    email = Column(String(150), unique=True)
    password = Column(String(255))
    role = Column(String(20))

    email_verified = Column(
        Boolean,
        server_default=text("0")
    )

    created_at = Column(
        TIMESTAMP,
        server_default=text("CURRENT_TIMESTAMP")
    )
