# ════════════════════════════════════════════════════════════════════════════════
# NextGenRecruit Backend — Production Dockerfile
# ════════════════════════════════════════════════════════════════════════════════
#
# Multi-stage build:
#   Stage 1 (builder): install Python dependencies in an isolated layer
#   Stage 2 (runtime): minimal runtime image with only what's needed
#
# Build:  docker build -t nextgenrecruit-backend .
# Run:    docker run -p 8000:8000 --env-file .env nextgenrecruit-backend
# ════════════════════════════════════════════════════════════════════════════════

# ── Stage 1: Dependency builder ───────────────────────────────────────────────
FROM python:3.11-slim AS builder

WORKDIR /build

# Install system build deps (for packages with C extensions)
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    libssl-dev \
    libffi-dev \
    pkg-config \
    && rm -rf /var/lib/apt/lists/*

# Copy and install Python dependencies first (Docker layer cache optimization)
COPY requirements.txt .
RUN pip install --upgrade pip && \
    pip install --no-cache-dir --prefix=/install -r requirements.txt

# ── Stage 2: Minimal runtime image ───────────────────────────────────────────
FROM python:3.11-slim AS runtime

# Security: run as non-root user
RUN groupadd --gid 1001 appgroup && \
    useradd --uid 1001 --gid appgroup --shell /bin/bash --create-home appuser

WORKDIR /app

# Copy installed packages from builder stage
COPY --from=builder /install /usr/local

# Copy application code
COPY --chown=appuser:appgroup . .

# Create storage directories with correct ownership
RUN mkdir -p storage/resumes storage/ai_interview_audio && \
    chown -R appuser:appgroup storage/

# Switch to non-root user
USER appuser

# Expose API port
EXPOSE 8000

# Health check — used by Docker/Kubernetes orchestrators
HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --retries=3 \
    CMD python -c "import httpx; httpx.get('http://localhost:8000/health').raise_for_status()"

# ── Entrypoint ─────────────────────────────────────────────────────────────────
# Uses gunicorn with uvicorn workers for production-grade concurrency.
# For development, override: docker run ... python start.py
CMD ["python", "-m", "gunicorn", \
     "app.main:app", \
     "--workers", "4", \
     "--worker-class", "uvicorn.workers.UvicornWorker", \
     "--bind", "0.0.0.0:8000", \
     "--timeout", "120", \
     "--log-level", "info", \
     "--access-logfile", "-"]
