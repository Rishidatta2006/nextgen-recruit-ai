"""
tasks/behavioral_tasks.py
--------------------------
Celery tasks for async behavioral event processing.

Tasks:
  flush_event_buffer   — drain Redis buffer → MySQL for a given exam
  recompute_metrics    — recalculate cheating score from DB events
"""

import json
import logging
from datetime import datetime

logger = logging.getLogger(__name__)


# ── Lazy imports so the task module can be imported without DB/Redis at startup ──

def _get_db_session():
    """Return a fresh SQLAlchemy session."""
    from app.database import SessionLocal
    return SessionLocal()


def _get_redis():
    from app.config.redis_config import get_redis
    return get_redis()


# ── Tasks ────────────────────────────────────────────────────────────────────

try:
    from app.tasks.celery_app import celery

    @celery.task(
        name="app.tasks.behavioral_tasks.flush_event_buffer",
        bind=True,
        max_retries=3,
        default_retry_delay=5,
    )
    def flush_event_buffer(self, exam_id: int, user_id: int = None):
        """
        Drain the Redis list `behavioral:buffer:{exam_id}` and write
        all pending events to MySQL in a single bulk INSERT.
        """
        from app.config.redis_config import event_buffer_key
        from app.models.behavioral_event import BehavioralEvent

        redis = _get_redis()
        if not redis:
            logger.warning(f"[CELERY] flush_event_buffer: Redis unavailable for exam_id={exam_id}")
            return {"flushed": 0}

        key = event_buffer_key(exam_id)
        # Atomically pop all buffered events
        pipe = redis.pipeline()
        pipe.lrange(key, 0, -1)
        pipe.delete(key)
        raw_events, _ = pipe.execute()

        if not raw_events:
            return {"flushed": 0}

        db = _get_db_session()
        try:
            records = []
            for raw in raw_events:
                data = json.loads(raw)
                client_ts = None
                if data.get("client_ts"):
                    try:
                        client_ts = datetime.fromisoformat(data["client_ts"].replace("Z", "+00:00"))
                    except Exception:
                        pass

                records.append(BehavioralEvent(
                    exam_id=exam_id,
                    user_id=user_id or data.get("user_id"),
                    event_type=data["event_type"],
                    payload=data.get("payload"),
                    client_ts=client_ts,
                ))

            db.add_all(records)
            db.commit()
            logger.info(f"[CELERY] flush_event_buffer: flushed {len(records)} events for exam_id={exam_id}")
            return {"flushed": len(records)}

        except Exception as exc:
            db.rollback()
            logger.error(f"[CELERY] flush_event_buffer failed: {exc}")
            raise self.retry(exc=exc)
        finally:
            db.close()


    @celery.task(
        name="app.tasks.behavioral_tasks.recompute_metrics",
        bind=True,
        max_retries=3,
        default_retry_delay=10,
    )
    def recompute_metrics(self, exam_id: int):
        """
        Recompute cheating score from all DB events for an exam.
        Called after flush_event_buffer completes, or on demand.
        """
        from app.services.behavioral_service import compute_metrics

        db = _get_db_session()
        try:
            metrics = compute_metrics(exam_id, db)
            logger.info(
                f"[CELERY] recompute_metrics: exam_id={exam_id} "
                f"score={metrics.cheating_score:.1f} risk={metrics.risk_level}"
            )
            return {
                "exam_id": exam_id,
                "cheating_score": metrics.cheating_score,
                "risk_level": metrics.risk_level,
            }
        except Exception as exc:
            db.rollback()
            logger.error(f"[CELERY] recompute_metrics failed: {exc}")
            raise self.retry(exc=exc)
        finally:
            db.close()

except ImportError:
    logger.warning("[CELERY] Celery not installed — task stubs loaded.")

    def flush_event_buffer(exam_id: int, user_id: int = None):
        logger.info(f"[CELERY-STUB] flush_event_buffer called for exam_id={exam_id}")

    def recompute_metrics(exam_id: int):
        logger.info(f"[CELERY-STUB] recompute_metrics called for exam_id={exam_id}")
