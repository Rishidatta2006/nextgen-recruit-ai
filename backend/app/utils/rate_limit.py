"""
utils/rate_limit.py
--------------------
Simple in-process rate limiting for sensitive endpoints.

Uses a sliding window token bucket approach backed by Python dicts.
No Redis required for basic rate limiting — suitable for single-process deployments.

For multi-process/multi-instance deployments, switch to slowapi + Redis backend.

Usage:
    from app.utils.rate_limit import rate_limit_check

    @router.post("/login")
    def login(request: Request, ...):
        rate_limit_check(request, limit=10, window=60)
        ...
"""

import logging
import os
import time
from collections import defaultdict, deque
from fastapi import Request, HTTPException

logger = logging.getLogger(__name__)

# In-memory store: IP -> deque of timestamps within the current window
_request_log: dict[str, deque] = defaultdict(deque)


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
    Enforce a sliding-window rate limit on the calling IP.

    Args:
        request:  The FastAPI Request object (provides client IP).
        limit:    Maximum number of requests allowed within the window.
        window:   Window size in seconds.
        resource: Optional label for log messages (e.g. 'login', 'register').

    Raises:
        HTTPException 429 if the limit is exceeded.
    """
    ip = _get_client_ip(request)
    key = f"{ip}:{resource or request.url.path}"
    now = time.monotonic()
    cutoff = now - window

    log = _request_log[key]

    # Remove timestamps outside the current window
    while log and log[0] < cutoff:
        log.popleft()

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

    Usage:
        @router.post("/login", dependencies=[Depends(rate_limit_dependency(10, 60, "login"))])
        def login(...):
            ...
    """
    def _check(request: Request):
        rate_limit_check(request, limit=limit, window=window, resource=resource)

    return _check
