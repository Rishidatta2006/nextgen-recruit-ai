"""
main.py
-------
NextGenRecruit API — FastAPI application entry point.

Security hardening applied:
  - CORS: Explicit origin whitelist from environment (no wildcard regex)
  - Docs: Disabled in production (ENVIRONMENT=production)
  - Health + Readiness endpoints
  - Security headers middleware
  - Startup dependency validation
"""

import logging
import os

# ── Configure server-side logging ────────────────────────────────────────────
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s  %(levelname)-8s  %(name)s  %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
logger = logging.getLogger(__name__)
logger.info("NextGenRecruit backend starting — logging level: INFO")

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.openapi.utils import get_openapi
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware
from sqlalchemy import text

from app.database import Base, engine, get_db, SessionLocal
from app.exam_database import ExamBase, exam_engine

# Import all models to register them with SQLAlchemy
from app.models.user import User
from app.models.recruiter import RecruiterProfile
from app.models.applicant import ApplicantProfile
from app.models.job import Job
from app.models.application import Application
from app.models.exam import ExamSession
from app.models.exam_question import ExamQuestion
from app.models.result import ExamResult
from app.models.question_bank import QuestionBank
from app.models.audit_log import AuditLog
from app.models.token import EmailVerificationToken
from app.models.interview import Interview
from app.models.notification import Notification
from app.models.exam_log import ExamLog
from app.models.coding_question import CodingQuestion
from app.models.coding_submission import CodingSubmission
from app.models.behavioral_event import BehavioralEvent
from app.models.cheating_score import ExamBehavioralMetrics
from app.models.ai_interview_session import AIInterviewSession, AIInterviewAnswer

# Import routes
from app.routes import (
    auth, recruiter, admin, job, applicant, exam,
    question_admin, interview, dashboard, notification,
    behavioral, coding_admin, coding_exam,
)
from app.routes import exam_coding_routes
from app.routes import ai_interview

# ── Environment ───────────────────────────────────────────────────────────────
ENVIRONMENT = os.environ.get("ENVIRONMENT", "development").lower()
IS_PRODUCTION = ENVIRONMENT == "production"

# ── CORS — explicit origins only (SEC-05 fix) ─────────────────────────────────
# In development: defaults to localhost:5173 (Vite dev server)
# In production: set ALLOWED_ORIGINS=https://app.yourdomain.com
_raw_origins = os.environ.get("ALLOWED_ORIGINS", "http://localhost:5173,http://localhost:3000")
ALLOWED_ORIGINS = [origin.strip() for origin in _raw_origins.split(",") if origin.strip()]
logger.info("[CORS] Allowed origins: %s", ALLOWED_ORIGINS)

# ── Auto-create tables ────────────────────────────────────────────────────────
Base.metadata.create_all(bind=engine)
ExamBase.metadata.create_all(bind=exam_engine)

# ── Safe startup migration ────────────────────────────────────────────────────
try:
    with engine.connect() as _conn:
        _conn.execute(
            text("ALTER TABLE applications ADD COLUMN rejection_explanation_json TEXT")
        )
        _conn.commit()
        logger.info("Migration: added 'rejection_explanation_json' column to applications table.")
except Exception as _mig_err:
    _err_str = str(_mig_err).lower()
    if "duplicate column" in _err_str or "already exists" in _err_str:
        logger.debug("Migration: 'rejection_explanation_json' column already exists — skipping.")
    else:
        logger.warning("Migration warning (non-fatal): %s", _mig_err)

# ── FastAPI app ───────────────────────────────────────────────────────────────
# SEC-14 fix: Docs disabled in production
app = FastAPI(
    title="NextGenRecruit API",
    description="Recruitment automation platform backend API",
    version="3.0.0",
    docs_url=None if IS_PRODUCTION else "/docs",
    redoc_url=None if IS_PRODUCTION else "/redoc",
    openapi_url=None if IS_PRODUCTION else "/openapi.json",
    swagger_ui_parameters={
        "persistAuthorization": True,
        "tryItOutEnabled": True,
    },
)

# ── Security Headers Middleware (SEC-23 fix) ──────────────────────────────────
class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["X-XSS-Protection"] = "1; mode=block"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        if IS_PRODUCTION:
            response.headers["Strict-Transport-Security"] = (
                "max-age=31536000; includeSubDomains; preload"
            )
        return response

app.add_middleware(SecurityHeadersMiddleware)

# ── CORS Middleware (SEC-05 fix) ──────────────────────────────────────────────
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"],
    allow_headers=["Authorization", "Content-Type", "X-Request-ID"],
)

# ── Custom OpenAPI schema with Bearer auth ────────────────────────────────────
def custom_openapi():
    if app.openapi_schema:
        return app.openapi_schema

    openapi_schema = get_openapi(
        title="NextGenRecruit API",
        version="3.0.0",
        description="Recruitment automation platform backend API",
        routes=app.routes,
    )

    openapi_schema["components"]["securitySchemes"] = {
        "BearerAuth": {
            "type": "http",
            "scheme": "bearer",
            "bearerFormat": "JWT",
        }
    }

    for path_data in openapi_schema["paths"].values():
        for operation in path_data.values():
            if isinstance(operation, dict) and "tags" in operation:
                if "Authentication" not in operation.get("tags", []):
                    operation["security"] = [{"BearerAuth": []}]

    app.openapi_schema = openapi_schema
    return app.openapi_schema

if not IS_PRODUCTION:
    app.openapi = custom_openapi

# ── Register all routers ──────────────────────────────────────────────────────
app.include_router(auth.router)
app.include_router(recruiter.router)
app.include_router(admin.router)
app.include_router(job.router)
app.include_router(applicant.router)
app.include_router(exam.router)
app.include_router(question_admin.router)
app.include_router(interview.router)
app.include_router(dashboard.router)
app.include_router(notification.router)
app.include_router(behavioral.router)
app.include_router(coding_admin.router)
app.include_router(coding_exam.router)
app.include_router(exam_coding_routes.router)
app.include_router(ai_interview.router)


# ── Health / Readiness endpoints ──────────────────────────────────────────────

@app.get("/", tags=["Health"])
def home():
    return {"message": "NextGenRecruit backend running", "version": "3.0.0", "env": ENVIRONMENT}


@app.get("/health", tags=["Health"])
def health():
    """Liveness probe — returns 200 if the process is alive."""
    return {"status": "ok"}


@app.get("/ready", tags=["Health"])
def readiness():
    """
    Readiness probe — verifies that critical dependencies are reachable.
    Returns 200 if all checks pass, 503 if any critical check fails.
    """
    checks: dict = {}

    # Check primary database
    try:
        db = SessionLocal()
        db.execute(text("SELECT 1"))
        db.close()
        checks["database"] = "ok"
    except Exception as exc:
        checks["database"] = f"error: {type(exc).__name__}"
        logger.error("[READY] Primary database unreachable: %s", exc)

    # Check exam database
    try:
        from app.exam_database import ExamSessionLocal
        exam_db = ExamSessionLocal()
        exam_db.execute(text("SELECT 1"))
        exam_db.close()
        checks["exam_database"] = "ok"
    except Exception as exc:
        checks["exam_database"] = f"error: {type(exc).__name__}"
        logger.error("[READY] Exam database unreachable: %s", exc)

    # Check Redis (optional — degraded mode acceptable)
    try:
        from app.config.redis_config import get_redis
        r = get_redis()
        if r:
            r.ping()
            checks["redis"] = "ok"
        else:
            checks["redis"] = "unavailable (degraded mode)"
    except Exception:
        checks["redis"] = "unavailable (degraded mode)"

    is_healthy = all(
        v == "ok" for k, v in checks.items()
        if k in ("database", "exam_database")
    )

    return JSONResponse(
        status_code=200 if is_healthy else 503,
        content={
            "ready": is_healthy,
            "environment": ENVIRONMENT,
            "checks": checks,
        },
    )