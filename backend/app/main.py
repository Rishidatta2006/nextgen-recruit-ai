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
from contextlib import asynccontextmanager

# ── Configure server-side logging ────────────────────────────────────────────
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s  %(levelname)-8s  %(name)s  %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
logger = logging.getLogger(__name__)
logger.info("NextGenRecruit backend starting — logging level: INFO")

from fastapi import FastAPI, Request
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.openapi.utils import get_openapi
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from app.database import engine, get_db, SessionLocal
from app.exam_database import exam_engine
from app.utils.db_readiness import register_all_models, validate_startup_schemas
from app.utils.validation_errors import (
    is_confidential_question_admin_path,
    sanitize_question_admin_validation_errors,
)

# Register all authoritative ORM models without executing DDL
register_all_models()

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

# ── Lifespan: read-only schema readiness check (NO automatic DDL) ─────────────
@asynccontextmanager
async def lifespan(_app: FastAPI):
    """
    Validate database reachability and schema compatibility on startup using
    read-only queries only. Automatic create_all and ALTER TABLE are disabled;
    initialize empty dev databases explicitly with backend/scripts/init_db.py.
    """
    try:
        report = validate_startup_schemas(engine, exam_engine)
        if report["ready"]:
            logger.info("[STARTUP] Database schema readiness checks passed.")
        else:
            for key in ("hiring_db", "exam_db"):
                item = report[key]
                if item["status"] != "compatible":
                    logger.warning("[STARTUP] %s", item["diagnostic"])
    except Exception as exc:
        logger.warning(
            "[STARTUP] Database readiness check could not complete (%s).",
            type(exc).__name__,
        )
    yield


# ── FastAPI app ───────────────────────────────────────────────────────────────
# SEC-14 fix: Docs disabled in production
app = FastAPI(
    title="NextGenRecruit API",
    description="Recruitment automation platform backend API",
    version="3.0.0",
    lifespan=lifespan,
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


@app.exception_handler(RequestValidationError)
async def scoped_question_admin_validation_handler(
    request: Request,
    exc: RequestValidationError,
):
    """
    Strip confidential submitted values (`input`, `ctx`, `url`, dynamic `msg`)
    strictly on MCQ and coding-question administration endpoints while
    delegating all other routes to FastAPI's default validation handler.
    """
    if is_confidential_question_admin_path(request.url.path):
        return JSONResponse(
            status_code=422,
            content={"detail": sanitize_question_admin_validation_errors(exc.errors())},
        )
    return await request_validation_exception_handler(request, exc)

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
    Readiness probe — verifies database reachability and schema compatibility
    without mutating schemas or exposing credentials / raw exception strings.
    Returns 200 if both databases are reachable and compatible, 503 otherwise.
    """
    schema_report = validate_startup_schemas(engine, exam_engine)
    env_name = os.environ.get("ENVIRONMENT", ENVIRONMENT).lower()
    is_prod = env_name == "production"

    # Check Redis (optional — degraded mode acceptable)
    redis_status = "unavailable (degraded mode)"
    try:
        from app.config.redis_config import get_redis
        r = get_redis()
        if r:
            r.ping()
            redis_status = "ok"
    except Exception:
        redis_status = "unavailable (degraded mode)"

    is_healthy = bool(schema_report["ready"])

    if is_prod:
        checks: dict = {
            "database": "ok" if schema_report["hiring_db"]["status"] == "compatible" else "unavailable",
            "exam_database": "ok" if schema_report["exam_db"]["status"] == "compatible" else "unavailable",
            "redis": "ok" if redis_status == "ok" else "degraded",
        }
    else:
        checks = {
            "database": schema_report["hiring_db"]["status"],
            "exam_database": schema_report["exam_db"]["status"],
            "hiring_db_detail": {
                "target": schema_report["hiring_db"]["target"],
                "missing_tables": schema_report["hiring_db"]["missing_tables"],
                "missing_columns": schema_report["hiring_db"]["missing_columns"],
            },
            "exam_db_detail": {
                "target": schema_report["exam_db"]["target"],
                "missing_tables": schema_report["exam_db"]["missing_tables"],
                "missing_columns": schema_report["exam_db"]["missing_columns"],
            },
            "redis": redis_status,
        }

    return JSONResponse(
        status_code=200 if is_healthy else 503,
        content={
            "ready": is_healthy,
            "environment": env_name,
            "checks": checks,
        },
    )