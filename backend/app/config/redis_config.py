"""
config/redis_config.py
-----------------------
Redis connection with full graceful degradation.
If Redis is unavailable the rest of the application keeps working —
events are written directly to MySQL instead of buffered.
"""

import os
import logging
from urllib.parse import urlsplit

logger = logging.getLogger(__name__)

REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379/0")


def sanitize_redis_url(raw_url: str) -> str:
    """Return a credential-free Redis endpoint description for safe logging."""
    try:
        parts = urlsplit(raw_url)
        scheme = parts.scheme or "redis"
        host = parts.hostname or "<unset-host>"
        port = f":{parts.port}" if parts.port else ""
        db_path = parts.path or ""
        return f"{scheme}://{host}{port}{db_path}"
    except Exception:
        return "<unparseable-redis-target>"


_SAFE_REDIS_TARGET = sanitize_redis_url(REDIS_URL)

# Optional import — app still starts without redis installed
try:
    import redis as redis_lib

    _pool = redis_lib.ConnectionPool.from_url(
        REDIS_URL,
        max_connections=20,
        socket_connect_timeout=2,
        socket_timeout=2,
    )

    def get_redis():
        """Return a Redis client, or None if Redis is unreachable."""
        try:
            client = redis_lib.Redis(connection_pool=_pool)
            client.ping()
            return client
        except Exception as exc:
            logger.warning(
                "[Redis] Unavailable (%s) — falling back to direct DB writes.",
                type(exc).__name__,
            )
            return None

    REDIS_AVAILABLE = True
    logger.info("[Redis] Pool created -> %s", _SAFE_REDIS_TARGET)

except ImportError:
    logger.warning("[Redis] redis package not installed — running in fallback mode.")
    REDIS_AVAILABLE = False

    def get_redis():
        return None


# ── Key helpers ─────────────────────────────────────────────────────────────

def event_buffer_key(exam_id: int) -> str:
    """Redis list key for buffering raw behavioral events before DB flush."""
    return f"behavioral:buffer:{exam_id}"


def score_cache_key(exam_id: int) -> str:
    """Redis hash key for caching the latest computed cheating score."""
    return f"behavioral:score:{exam_id}"


EVENT_BUFFER_TTL = 3600   # 1 hour — auto-expire buffer if exam never closed
SCORE_CACHE_TTL  = 300    # 5 minutes — score cache validity
