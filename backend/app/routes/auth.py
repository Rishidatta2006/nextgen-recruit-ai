"""
routes/auth.py
--------------
Authentication endpoints: register, login, /me.
"""

import logging
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.database import get_db
from app.schemas.user_schema import UserRegister
from app.models.user import User
from app.utils.security import hash_password
from app.schemas.user_schema import UserLogin
from app.utils.security import verify_password, create_access_token, get_current_user
from app.utils.rate_limit import rate_limit_check

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.post("/register")
def register_user(request: Request, user: UserRegister, db: Session = Depends(get_db)):
    """Register a new user (applicant or recruiter). Superadmin cannot self-register."""
    # SEC-11: Rate limit — 5 registrations per hour per IP
    rate_limit_check(request, limit=5, window=3600, resource="register")
    # Superadmin cannot self-register — must be created via DB seeding
    if user.role == "superadmin":
        raise HTTPException(status_code=403, detail="Super admin cannot self-register")

    existing_user = db.query(User).filter(User.email == user.email).first()
    if existing_user:
        raise HTTPException(status_code=400, detail="Email already registered")

    new_user = User(
        name=user.name,
        email=user.email,
        password=hash_password(user.password),
        role=user.role,
        email_verified=False
    )

    db.add(new_user)
    db.commit()
    db.refresh(new_user)

    logger.info("[AUTH] New user registered — user_id=%d | role=%s", new_user.user_id, new_user.role)

    return {
        "success": True,
        "message": "User registered successfully.",
        "data": {
            "user_id": new_user.user_id,
            "name": new_user.name,
            "role": new_user.role
        }
    }


@router.post("/login")
def login(request: Request, user: UserLogin, db: Session = Depends(get_db)):
    """Authenticate a user and return a JWT access token."""
    # SEC-11: Rate limit — 10 login attempts per minute per IP
    rate_limit_check(request, limit=10, window=60, resource="login")
    clean_email = user.email.strip().lower()

    # SEC-04 FIX: NEVER log passwords. Use only non-sensitive identifiers.
    logger.info("[AUTH] Login attempt — email=%s", clean_email)

    db_user = db.query(User).filter(User.email == clean_email).first()

    # SEC-24 FIX: Return the same generic message for both 'not found' and 'wrong password'
    # to prevent email enumeration.
    if not db_user or not verify_password(user.password, db_user.password):
        logger.warning("[AUTH] Login failed — email=%s", clean_email)
        raise HTTPException(status_code=401, detail="Invalid email or password")

    logger.info("[AUTH] Login successful — user_id=%d | role=%s", db_user.user_id, db_user.role)

    token = create_access_token({
        "user_id": db_user.user_id,
        "role": db_user.role
    })

    return {
        "success": True,
        "message": "Login successful",
        "data": {
            "access_token": token,
            "token_type": "bearer",
            "user_id": db_user.user_id,
            "user_name": db_user.name,
            "role": db_user.role
        }
    }


@router.get("/me")
def get_current_user_info(current_user: User = Depends(get_current_user)):
    """Return the authenticated user's profile information."""
    return {
        "success": True,
        "data": {
            "user_id": current_user.user_id,
            "name": current_user.name,
            "email": current_user.email,
            "role": current_user.role
        }
    }
