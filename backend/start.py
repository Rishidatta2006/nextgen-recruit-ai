"""
start.py
--------
Production-safe application startup script.

Responsibilities:
  1. Load environment variables from .env file (if present)
  2. Validate that all required environment variables are set
  3. Start the FastAPI application via uvicorn

Usage:
  Development:  python start.py
  Production:   ENVIRONMENT=production python start.py
                (or use gunicorn: gunicorn app.main:app -k uvicorn.workers.UvicornWorker)
"""

import os
import sys

# ── Load .env BEFORE any app imports (so env vars are available to all modules) ──
try:
    from dotenv import load_dotenv
    env_file = os.path.join(os.path.dirname(__file__), ".env")
    if os.path.exists(env_file):
        load_dotenv(env_file)
        print(f"[START] Loaded environment from {env_file}")
    else:
        print("[START] No .env file found — using system environment variables only")
except ImportError:
    print("[START] WARNING: python-dotenv not installed. Install with: pip install python-dotenv")
    print("[START] Continuing with system environment variables only")

# ── Validate required environment variables ───────────────────────────────────
REQUIRED_VARS = [
    "SECRET_KEY",
    "DATABASE_URL",
    "EXAM_DATABASE_URL",
]

missing = [var for var in REQUIRED_VARS if not os.environ.get(var)]
if missing:
    print(f"\n[STARTUP ERROR] Missing required environment variables: {missing}")
    print("Please set these in your .env file or system environment.")
    print("See .env.example for documentation on each variable.")
    sys.exit(1)

# Warn about weak SECRET_KEY
secret_key = os.environ.get("SECRET_KEY", "")
if len(secret_key) < 32:
    print("[STARTUP ERROR] SECRET_KEY is too short (minimum 32 characters).")
    print('Generate a strong key: python -c "import secrets; print(secrets.token_urlsafe(64))"')
    sys.exit(1)

if secret_key in ("supersecretkey", "secret", "changeme", "CHANGE_ME", "REPLACE_WITH_GENERATED_SECRET_KEY_MINIMUM_32_CHARS_DO_NOT_USE_IN_PRODUCTION"):
    env = os.environ.get("ENVIRONMENT", "development")
    if env == "production":
        print("[STARTUP ERROR] Insecure default SECRET_KEY detected in production!")
        sys.exit(1)
    else:
        print("[STARTUP WARNING] Using insecure default SECRET_KEY. Update your .env file!")

print("[START] Environment validation passed ✓")

# ── Start uvicorn ─────────────────────────────────────────────────────────────
if __name__ == "__main__":
    import uvicorn

    environment = os.environ.get("ENVIRONMENT", "development")
    is_dev = environment != "production"

    uvicorn.run(
        "app.main:app",
        host="0.0.0.0",
        port=int(os.environ.get("PORT", "8000")),
        reload=is_dev,           # --reload only in development
        log_level=os.environ.get("LOG_LEVEL", "info").lower(),
        access_log=not is_dev,   # Disable default access log in dev (app handles logging)
    )
