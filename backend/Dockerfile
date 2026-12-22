# ════════════════════════════════════════════════════════════════════════════════
# NextGenRecruit Backend — Production Container (Single-Worker Core Runtime)
# ════════════════════════════════════════════════════════════════════════════════
# Matches verified Python 3.12 runtime and installs requirements-core.txt only.
# Uses single-worker Uvicorn so bounded in-process rate limiting (rate_limit.py)
# stays authoritative within one process. Leave proxy header overwriting off at
# Uvicorn so rate_limit.py validates the reverse proxy peer IP directly.
# ════════════════════════════════════════════════════════════════════════════════

FROM python:3.12-slim AS builder

WORKDIR /build

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    libssl-dev \
    libffi-dev \
    pkg-config \
    && rm -rf /var/lib/apt/lists/*

COPY requirements-core.txt .
RUN pip install --upgrade pip && \
    pip install --no-cache-dir --prefix=/install -r requirements-core.txt

FROM python:3.12-slim AS runtime

RUN groupadd --gid 1001 appgroup && \
    useradd --uid 1001 --gid appgroup --shell /bin/bash --create-home appuser

WORKDIR /app

COPY --from=builder /install /usr/local
COPY --chown=appuser:appgroup app ./app
COPY --chown=appuser:appgroup scripts ./scripts

RUN mkdir -p storage/resumes storage/rejected_resumes storage/selected_resumes && \
    chown -R appuser:appgroup storage

USER appuser

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 \
    CMD python -c "import httpx; httpx.get('http://127.0.0.1:8000/health', timeout=5.0).raise_for_status()"

CMD ["python", "-m", "uvicorn", "app.main:app", \
     "--host", "0.0.0.0", \
     "--port", "8000", \
     "--no-proxy-headers", \
     "--log-level", "info"]
