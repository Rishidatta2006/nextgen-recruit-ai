"""
Focused isolated regression tests for Step 11B release-readiness corrections:
  1. Production GET /ready minimizes response (omits DB targets, schema names,
     missing tables/columns) while preserving HTTP 200/503 status codes and
     development diagnostics.
  2. Bounded, thread-safe rate_limit_check: prunes expired keys, never evicts
     active keys, fails closed with HTTP 429 on active-key capacity exhaustion,
     and preserves trusted-proxy protections.

Never contacts real MySQL, Redis, or external services.
"""

import os
import secrets
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import pytest
from fastapi import HTTPException
from fastapi.responses import JSONResponse

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("DATABASE_URL", "mysql+pymysql://unused:unused@127.0.0.1:1/unused_primary")
os.environ.setdefault("EXAM_DATABASE_URL", "mysql+pymysql://unused:unused@127.0.0.1:1/unused_exam")
os.environ.setdefault("SECRET_KEY", secrets.token_urlsafe(48))
os.environ.setdefault("ENVIRONMENT", "test")

from app import main as app_main  # noqa: E402
from app.utils import rate_limit  # noqa: E402


def _fake_request(ip: str = "203.0.113.1", xff: str | None = None):
    headers = {"X-Forwarded-For": xff} if xff else {}
    return SimpleNamespace(
        client=SimpleNamespace(host=ip),
        headers=headers,
        url=SimpleNamespace(path="/auth/login"),
    )


def _fake_schema_report(ready: bool):
    status = "compatible" if ready else "missing_tables"
    return {
        "ready": ready,
        "hiring_db": {
            "status": status,
            "target": "mysql+pymysql://secret-host:3306/nextgen_hiring_prod",
            "missing_tables": [] if ready else ["secret_table"],
            "missing_columns": [] if ready else ["secret_col"],
        },
        "exam_db": {
            "status": "compatible",
            "target": "mysql+pymysql://secret-host:3306/nextgen_exam_prod",
            "missing_tables": [],
            "missing_columns": [],
        },
    }


def test_ready_production_minimizes_payload_and_preserves_status(monkeypatch):
    monkeypatch.setenv("ENVIRONMENT", "production")

    with (
        patch.object(app_main, "validate_startup_schemas", return_value=_fake_schema_report(True)),
        patch("app.config.redis_config.get_redis", return_value=None),
    ):
        resp_ok: JSONResponse = app_main.readiness()
    assert resp_ok.status_code == 200
    body_ok = resp_ok.body.decode("utf-8")
    assert '"ready":true' in body_ok
    assert "nextgen_hiring_prod" not in body_ok
    assert "secret-host" not in body_ok
    assert "hiring_db_detail" not in body_ok
    assert "missing_tables" not in body_ok

    with (
        patch.object(app_main, "validate_startup_schemas", return_value=_fake_schema_report(False)),
        patch("app.config.redis_config.get_redis", return_value=None),
    ):
        resp_bad: JSONResponse = app_main.readiness()
    assert resp_bad.status_code == 503
    body_bad = resp_bad.body.decode("utf-8")
    assert '"ready":false' in body_bad
    assert "secret_table" not in body_bad
    assert "secret_col" not in body_bad
    assert "nextgen_hiring_prod" not in body_bad

    # Development mode preserves diagnostics
    monkeypatch.setenv("ENVIRONMENT", "development")
    with (
        patch.object(app_main, "validate_startup_schemas", return_value=_fake_schema_report(False)),
        patch("app.config.redis_config.get_redis", return_value=None),
    ):
        resp_dev: JSONResponse = app_main.readiness()
    assert resp_dev.status_code == 503
    body_dev = resp_dev.body.decode("utf-8")
    assert "hiring_db_detail" in body_dev
    assert "secret_table" in body_dev


def test_rate_limit_bounded_never_evicts_active_and_thread_safe(monkeypatch):
    monkeypatch.setattr(rate_limit, "MAX_RATE_LIMIT_KEYS", 2)
    monkeypatch.setenv("TRUST_PROXY_HEADERS", "false")
    with rate_limit._lock:
        rate_limit._request_log.clear()

    # Fill capacity with 2 active keys
    rate_limit.rate_limit_check(_fake_request("10.0.0.1"), limit=2, window=60, resource="login")
    rate_limit.rate_limit_check(_fake_request("10.0.0.2"), limit=2, window=60, resource="login")

    # 3rd distinct IP must fail closed with 429 and MUST NOT evict active keys
    with pytest.raises(HTTPException) as exc:
        rate_limit.rate_limit_check(_fake_request("10.0.0.3"), limit=2, window=60, resource="login")
    assert exc.value.status_code == 429
    assert "10.0.0.1:login" in rate_limit._request_log
    assert "10.0.0.2:login" in rate_limit._request_log

    # Active key limit still enforced (2nd ok, 3rd -> 429)
    rate_limit.rate_limit_check(_fake_request("10.0.0.1"), limit=2, window=60, resource="login")
    with pytest.raises(HTTPException) as exc2:
        rate_limit.rate_limit_check(_fake_request("10.0.0.1"), limit=2, window=60, resource="login")
    assert exc2.value.status_code == 429

    # Expired key gets pruned cleanly to admit a new key
    with rate_limit._lock:
        rate_limit._request_log["10.0.0.2:login"][0].clear()
        rate_limit._request_log["10.0.0.2:login"][0].append(time.monotonic() - 120)
    rate_limit.rate_limit_check(_fake_request("10.0.0.3"), limit=2, window=60, resource="login")
    assert "10.0.0.2:login" not in rate_limit._request_log
    assert "10.0.0.3:login" in rate_limit._request_log

    # Concurrent calls on one key enforce exact limit safely
    with rate_limit._lock:
        rate_limit._request_log.clear()
    barrier = threading.Barrier(5)

    def _hit(_):
        barrier.wait()
        try:
            rate_limit.rate_limit_check(_fake_request("10.0.0.9"), limit=2, window=60, resource="login")
            return 200
        except HTTPException as e:
            return e.status_code

    with ThreadPoolExecutor(max_workers=5) as pool:
        codes = sorted(pool.map(_hit, range(5)))
    assert codes == [200, 200, 429, 429, 429]

    # Cleanup global state
    with rate_limit._lock:
        rate_limit._request_log.clear()
