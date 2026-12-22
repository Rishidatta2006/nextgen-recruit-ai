"""
utils/rate_limit.py
--------------------
Bounded, thread-safe in-process rate limiting for sensitive endpoints.

Uses a sliding-window timestamp log protected by a module-level Lock and
opportunistic expired-key cleanup. Suitable ONLY for single-process
deployments (each Uvicorn/Gunicorn worker maintains an independent table).

For multi-worker or multi-instance production deployments, enforce shared
rate limiting at the reverse proxy or switch to Redis-backed slowapi.

Capacity safety:
  - Expired keys are evicted before inserting a new key when the store reaches
    MAX_RATE_LIMIT_KEYS (default 10000).
  - Active keys with live timestamps are NEVER evicted (prevents attackers from
    flushing legitimate or active limits).
  - If all slots are occupied by active keys, new distinct keys fail closed
    with HTTP 429 until expired windows drain.
"""

import logging
import os
import threading
import time
from collections import deque
from fastapi import Request, HTTPException

logger = logging.getLogger(__name__)

MAX_RATE_LIMIT_KEYS: int = int(os.getenv("MAX_RATE_LIMIT_KEYS", "10000"))

_lock = threading.Lock()
# In-memory store: key -> (deque[float], window_seconds)
_request_log: dict[str, tuple[deque[float], int]] = {}


def _prune_expired_keys_locked(now: float) -> None:
    """Remove expired timestamps and delete completely empty keys (caller holds _lock)."""
    empty_keys: list[str] = []
    for key, (log, window) in _request_log.items():
        cutoff = now - window
        while log and log[0] < cutoff:
            log.popleft()
        if not log:
            empty_keys.append(key)
    for key in empty_keys:
        del _request_log[key]


def _get_client_ip(request: Request) -> str:
    """
    Extract client IP without trusting spoofable forwarded headers by default.

    X-Forwarded-For is honored ONLY when TRUST_PROXY_HEADERS=true AND
    TRUSTED_PROXY_IPS contains the direct peer IP. Walks right-to-left to
    select the rightmost untrusted hop so client-injected headers are ignored.
    """
    direct_ip = request.client.host if request.client else "unknown"
    if os.getenv("TRUST_PROXY_HEADERS", "false").lower() != "true":
        return direct_ip

    trusted_raw = os.getenv("TRUSTED_PROXY_IPS", "")
    trusted_ips = {ip.strip() for ip in trusted_raw.split(",") if ip.strip()}
    if not trusted_ips or direct_ip not in trusted_ips:
        return direct_ip

    forwarded_for = request.headers.get("X-Forwarded-For")
    if forwarded_for:
        hops = [ip.strip() for ip in forwarded_for.split(",") if ip.strip()]
        for hop in reversed(hops):
            if hop not in trusted_ips:
                return hop
    return direct_ip


def rate_limit_check(
    request: Request,
    limit: int = 10,
    window: int = 60,
    resource: str = "",
) -> None:
    """
    Enforce a bounded, thread-safe sliding-window rate limit on the calling IP.
    Raises HTTP 429 when the limit is exceeded or active-key capacity is full.
    """
    ip = _get_client_ip(request)
    key = f"{ip}:{resource or request.url.path}"
    now = time.monotonic()
    cutoff = now - window

    with _lock:
        entry = _request_log.get(key)
        if entry is None:
            if len(_request_log) >= MAX_RATE_LIMIT_KEYS:
                _prune_expired_keys_locked(now)
            if len(_request_log) >= MAX_RATE_LIMIT_KEYS:
                logger.warning(
                    "[RATE-LIMIT] Active-key capacity (%d) exhausted — rejecting new key for resource=%s",
                    MAX_RATE_LIMIT_KEYS,
                    resource or request.url.path,
                )
                raise HTTPException(
                    status_code=429,
                    detail="Too many requests. Please slow down and try again shortly.",
                    headers={"Retry-After": str(window)},
                )
            log: deque[float] = deque()
            _request_log[key] = (log, window)
        else:
            log, _ = entry
            while log and log[0] < cutoff:
                log.popleft()
            _request_log[key] = (log, window)

        if len(log) >= limit:
            logger.warning(
                "[RATE-LIMIT] Limit %d/%ds exceeded — ip=%s | resource=%s",
                limit, window, ip, resource or request.url.path,
            )
            raise HTTPException(
                status_code=429,
                detail=f"Too many requests. Limit: {limit} per {window} seconds. Please slow down.",
                headers={"Retry-After": str(window)},
            )

        log.append(now)


def rate_limit_dependency(limit: int = 10, window: int = 60, resource: str = ""):
    """
    Returns a FastAPI dependency function that enforces rate limiting.
    """
    def _check(request: Request):
        rate_limit_check(request, limit=limit, window=window, resource=resource)

    return _check
