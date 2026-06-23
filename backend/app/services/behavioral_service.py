"""
services/behavioral_service.py
--------------------------------
Core behavioral tracking business logic.

Architecture:
  ┌─────────────────────────────────────────────────────────────┐
  │  Frontend                                                   │
  │  ─ batches events every 5 s → POST /behavioral/events       │
  └───────────────────────────┬─────────────────────────────────┘
                              │
                    ┌─────────▼──────────┐
                    │  process_event_batch│
                    │  (this module)      │
                    └────┬──────────┬────┘
                 Redis   │          │  No Redis / Celery
                 avail.  │          │  (fallback)
           ┌────────────▼─┐    ┌───▼───────────┐
           │ Push to Redis │    │ Direct DB     │
           │ buffer        │    │ write + sync  │
           │ Dispatch      │    │ compute       │
           │ Celery task   │    └───────────────┘
           └───────────────┘
"""

import json
import logging
from typing import List, Dict, Any, Optional
from datetime import datetime, timezone, timedelta

from sqlalchemy.orm import Session
from sqlalchemy import func

from app.models.behavioral_event import BehavioralEvent
from app.models.cheating_score import ExamBehavioralMetrics
from app.schemas.behavioral_schema import BehavioralEventBatch

from app.config.behavioral_config import (
    WEIGHT_PASTE, WEIGHT_IDLE, WEIGHT_LARGE_INSERT, WEIGHT_SPEED_ANOMALY,
    PASTE_SCORE_MAX, PASTE_SCORE_PER_EVENT,
    IDLE_GAP_SECONDS, IDLE_SCORE_MULTIPLIER, IDLE_SCORE_MAX,
    LARGE_INSERT_SCORE_PER_EVENT, LARGE_INSERT_SCORE_MAX,
    LARGE_INSERT_CHAR_THRESHOLD, MAX_HUMAN_WPM, SPEED_ANOMALY_SCORE,
    RISK_SAFE_MAX, RISK_SUSPICIOUS_MAX,
    HIGH_SEVERITY_EVENTS, MEDIUM_SEVERITY_EVENTS,
    PATTERN_PASTE_ONLY_THRESHOLD, PATTERN_NO_EDIT_RATIO_THRESHOLD,
    PATTERN_SUDDEN_COMPLETE_THRESHOLD, MAX_EVENT_AGE_SECONDS,
)
from app.config.redis_config import get_redis, event_buffer_key, score_cache_key, SCORE_CACHE_TTL

logger = logging.getLogger(__name__)


# ── WebSocket Connection Manager ─────────────────────────────────────────────

class ConnectionManager:
    def __init__(self):
        self.active_connections: Dict[int, List[Any]] = {}

    async def connect(self, websocket: Any, exam_id: int):
        await websocket.accept()
        if exam_id not in self.active_connections:
            self.active_connections[exam_id] = []
        self.active_connections[exam_id].append(websocket)
        logger.info(f"[WS] Client connected for exam_id={exam_id}  total={len(self.active_connections[exam_id])}")

    def disconnect(self, websocket: Any, exam_id: int):
        if exam_id in self.active_connections and websocket in self.active_connections[exam_id]:
            self.active_connections[exam_id].remove(websocket)
            if not self.active_connections[exam_id]:
                del self.active_connections[exam_id]

    async def broadcast_alert(self, exam_id: int, message: dict):
        if exam_id not in self.active_connections:
            return
        dead = []
        for conn in self.active_connections[exam_id]:
            try:
                await conn.send_text(json.dumps(message))
            except Exception as exc:
                logger.warning(f"[WS] Dead connection removed: {exc}")
                dead.append(conn)
        for c in dead:
            self.disconnect(c, exam_id)


ws_manager = ConnectionManager()


# ── Anti-spoof validation ────────────────────────────────────────────────────

def _validate_client_ts(client_ts_str: Optional[str]) -> Optional[datetime]:
    """
    Parse and sanity-check a client-supplied timestamp.
    Returns None (treat as missing) if the timestamp is suspiciously old or future.
    """
    if not client_ts_str:
        return None
    try:
        ts = datetime.fromisoformat(client_ts_str.replace("Z", "+00:00"))
        now = datetime.now(timezone.utc)
        # Reject events timestamped more than MAX_EVENT_AGE_SECONDS in the past
        if (now - ts).total_seconds() > MAX_EVENT_AGE_SECONDS:
            logger.warning(f"[ANTISPOOF] Event timestamp too old: {client_ts_str}")
            return None
        # Reject future-dated events (clock skew tolerance: 30 s)
        if (ts - now).total_seconds() > 30:
            logger.warning(f"[ANTISPOOF] Event timestamp in future: {client_ts_str}")
            return None
        return ts
    except (ValueError, TypeError):
        return None


# ── Core pipeline ─────────────────────────────────────────────────────────────

async def process_event_batch(batch: BehavioralEventBatch, db: Session) -> dict:
    """
    Ingests a raw batch of events from the frontend.

    Flow:
      1. Validate each event's client timestamp (anti-spoof).
      2. Try to push raw events to Redis buffer → dispatch Celery flush task.
         If Redis/Celery unavailable → write directly to MySQL and compute sync.
      3. For HIGH severity events broadcast a WS alert regardless of path.
    """
    exam_id = batch.exam_id
    user_id = batch.user_id
    trigger_alert = False
    highest_severity_event = None

    # ── 1. Classify severity & validate timestamps ────────────────────────────
    validated_events = []
    for item in batch.events:
        client_ts = _validate_client_ts(item.client_ts)
        validated_events.append((item, client_ts))

        if item.event_type in HIGH_SEVERITY_EVENTS:
            trigger_alert = True
            highest_severity_event = item.event_type
        elif item.event_type in MEDIUM_SEVERITY_EVENTS and not trigger_alert:
            highest_severity_event = item.event_type

    # ── 2a. Try Redis buffer path ─────────────────────────────────────────────
    redis = get_redis()
    buffered_redis = False

    if redis:
        try:
            key = event_buffer_key(exam_id)
            pipe = redis.pipeline()
            for item, client_ts in validated_events:
                doc = {
                    "event_type": item.event_type,
                    "payload": item.payload,
                    "client_ts": client_ts.isoformat() if client_ts else None,
                    "user_id": user_id,
                }
                pipe.rpush(key, json.dumps(doc))
            pipe.expire(key, 3600)
            pipe.execute()
            buffered_redis = True

            # Dispatch Celery flush task (fire-and-forget)
            try:
                from app.tasks.behavioral_tasks import flush_event_buffer, recompute_metrics
                flush_event_buffer.apply_async(
                    args=[exam_id, user_id],
                    link=recompute_metrics.si(exam_id),
                )
                logger.info(f"[BEHAVIORAL] Celery tasks dispatched for exam_id={exam_id}")
            except Exception as celery_exc:
                logger.warning(f"[BEHAVIORAL] Celery unavailable, flushing synchronously: {celery_exc}")
                _flush_buffer_sync(exam_id, user_id, validated_events, db)

        except Exception as redis_exc:
            logger.warning(f"[BEHAVIORAL] Redis write failed, falling back to direct DB: {redis_exc}")
            _flush_buffer_sync(exam_id, user_id, validated_events, db)
    else:
        # ── 2b. Fallback: direct DB write ────────────────────────────────────
        _flush_buffer_sync(exam_id, user_id, validated_events, db)

    # ── 3. Compute metrics (sync, may use cached score) ───────────────────────
    metrics = _get_or_compute_metrics(exam_id, user_id, db, redis)

    # ── 4. Broadcast WS alert for high-severity events ────────────────────────
    if highest_severity_event:
        severity = "high" if highest_severity_event in HIGH_SEVERITY_EVENTS else "medium"
        alert_payload = {
            "type": "alert",
            "exam_id": exam_id,
            "user_id": user_id,
            "event": highest_severity_event,
            "severity": severity,
            "current_score": metrics.cheating_score,
            "risk_level": metrics.risk_level,
            "message": _build_alert_message(highest_severity_event),
            "timestamp": datetime.utcnow().isoformat(),
        }
        await ws_manager.broadcast_alert(exam_id, alert_payload)

    return {
        "success": True,
        "events_stored": len(validated_events),
        "buffered_redis": buffered_redis,
        "current_score": metrics.cheating_score,
        "risk_level": metrics.risk_level,
        "alert_triggered": trigger_alert,
    }


def _flush_buffer_sync(exam_id: int, user_id, validated_events: list, db: Session):
    """Synchronous bulk-insert of events directly to MySQL."""
    records = [
        BehavioralEvent(
            exam_id=exam_id,
            user_id=user_id,
            event_type=item.event_type,
            payload=item.payload,
            client_ts=client_ts,
        )
        for item, client_ts in validated_events
    ]
    db.add_all(records)
    db.commit()
    logger.info(f"[BEHAVIORAL] Direct DB write: {len(records)} events for exam_id={exam_id}")


def _get_or_compute_metrics(
    exam_id: int, user_id, db: Session, redis=None
) -> ExamBehavioralMetrics:
    """Return cached score if fresh, else recompute."""
    if redis:
        try:
            cache_key = score_cache_key(exam_id)
            cached = redis.hgetall(cache_key)
            if cached:
                # Return a lightweight proxy object from cache
                m = ExamBehavioralMetrics()
                m.exam_id        = exam_id
                m.cheating_score = float(cached.get(b"cheating_score", 0))
                m.risk_level     = cached.get(b"risk_level", b"safe").decode()
                m.flags          = json.loads(cached.get(b"flags", b"[]"))
                return m
        except Exception:
            pass  # fall through to compute

    return compute_metrics(exam_id, db, user_id=user_id)


def _build_alert_message(event_type: str) -> str:
    messages = {
        "paste":           "Paste event detected — candidate pasted content into the editor",
        "large_insert":    "Large code block inserted instantly — possible external source",
        "tab_switch":      "Tab switch detected — candidate navigated away from exam",
        "fullscreen_exit": "Fullscreen exited — candidate left the secure exam window",
        "window_blur":     "Window lost focus — candidate switched applications",
        "idle_detected":   "Extended idle period detected — no activity for 30+ seconds",
    }
    return messages.get(event_type, f"Suspicious event detected: {event_type}")


# ── Metric computation ────────────────────────────────────────────────────────

def compute_metrics(exam_id: int, db: Session, user_id=None) -> ExamBehavioralMetrics:
    """
    Full aggregate recompute from all raw DB events for an exam.
    Always writes the result to exam_behavioral_metrics (upsert).
    """
    events = (
        db.query(BehavioralEvent)
        .filter(BehavioralEvent.exam_id == exam_id)
        .order_by(BehavioralEvent.server_ts.asc())
        .all()
    )

    metrics = db.query(ExamBehavioralMetrics).filter(
        ExamBehavioralMetrics.exam_id == exam_id
    ).first()

    if not metrics:
        metrics = ExamBehavioralMetrics(exam_id=exam_id, user_id=user_id)
        db.add(metrics)
    elif user_id and not metrics.user_id:
        metrics.user_id = user_id

    # Reset counters
    metrics.total_keystrokes   = 0
    metrics.paste_count        = 0
    metrics.large_insert_count = 0
    metrics.tab_switch_count   = 0
    metrics.window_blur_count  = 0
    metrics.idle_events_count  = 0
    metrics.answer_changes     = 0
    metrics.idle_seconds       = 0.0

    total_wpm  = 0.0
    wpm_samples = 0
    first_ts = last_ts = None

    for evt in events:
        pt = evt.server_ts
        if not first_ts:
            first_ts = pt
        last_ts = pt

        if evt.event_type == "keystroke":
            metrics.total_keystrokes += 1
            if evt.payload and "wpm_sample" in evt.payload:
                sample = float(evt.payload["wpm_sample"])
                # Ignore unrealistic samples for averaging (anti-spoof)
                if 0 < sample <= MAX_HUMAN_WPM * 1.5:
                    total_wpm += sample
                    wpm_samples += 1

        elif evt.event_type == "paste":
            metrics.paste_count += 1
            if evt.payload and evt.payload.get("char_count", 0) > LARGE_INSERT_CHAR_THRESHOLD:
                metrics.large_insert_count += 1

        elif evt.event_type == "large_insert":
            metrics.large_insert_count += 1

        elif evt.event_type == "tab_switch":
            metrics.tab_switch_count += 1

        elif evt.event_type == "window_blur":
            metrics.window_blur_count += 1

        elif evt.event_type == "idle_detected":
            metrics.idle_events_count += 1
            if evt.payload and "idle_duration" in evt.payload:
                metrics.idle_seconds += float(evt.payload["idle_duration"])

        elif evt.event_type == "answer_change":
            metrics.answer_changes += 1

    # ── Derived stats ─────────────────────────────────────────────────────────
    metrics.avg_typing_speed_wpm = total_wpm / wpm_samples if wpm_samples > 0 else 0.0
    metrics.total_active_seconds = (
        (last_ts - first_ts).total_seconds() if first_ts and last_ts else 0.0
    )

    return _compute_cheating_score(metrics, db)


def _compute_cheating_score(metrics: ExamBehavioralMetrics, db: Session) -> ExamBehavioralMetrics:
    """Apply weighted formula and classify risk level."""

    # 1. Paste Score
    p_score = min(PASTE_SCORE_MAX, metrics.paste_count * PASTE_SCORE_PER_EVENT)
    metrics.paste_score = p_score

    # 2. Idle Score
    if metrics.total_active_seconds > 0:
        idle_ratio = metrics.idle_seconds / metrics.total_active_seconds
        i_score = min(IDLE_SCORE_MAX, (idle_ratio * 100) * IDLE_SCORE_MULTIPLIER)
    else:
        i_score = 0.0
    metrics.idle_score = i_score

    # 3. Large Insert Score
    l_score = min(LARGE_INSERT_SCORE_MAX, metrics.large_insert_count * LARGE_INSERT_SCORE_PER_EVENT)
    metrics.insertion_score = l_score

    # 4. Speed Anomaly (only flag if WPM samples exist)
    s_score = SPEED_ANOMALY_SCORE if (
        metrics.avg_typing_speed_wpm > MAX_HUMAN_WPM and metrics.total_keystrokes > 10
    ) else 0.0
    metrics.speed_anomaly_score = s_score

    # Weighted total
    final_score = (
        p_score * WEIGHT_PASTE +
        i_score * WEIGHT_IDLE +
        l_score * WEIGHT_LARGE_INSERT +
        s_score * WEIGHT_SPEED_ANOMALY
    )
    metrics.cheating_score = min(100.0, final_score)

    # Classification
    if metrics.cheating_score <= RISK_SAFE_MAX:
        metrics.risk_level = "safe"
    elif metrics.cheating_score <= RISK_SUSPICIOUS_MAX:
        metrics.risk_level = "suspicious"
    else:
        metrics.risk_level = "high_risk"

    # Pattern flags
    flags = []
    if metrics.paste_count > 0 and metrics.total_keystrokes < (metrics.paste_count * 5):
        flags.append("paste_heavy_low_typing")
    if metrics.avg_typing_speed_wpm > MAX_HUMAN_WPM and metrics.total_keystrokes > 10:
        flags.append("unrealistic_typing_speed")
    if metrics.large_insert_count >= PATTERN_SUDDEN_COMPLETE_THRESHOLD:
        flags.append("sudden_large_insertions")
    if metrics.tab_switch_count > 3:
        flags.append("frequent_tab_switching")
    if metrics.window_blur_count > 5:
        flags.append("frequent_window_switching")
    if metrics.total_keystrokes == 0 and metrics.paste_count > 0:
        flags.append("paste_only_solution")

    metrics.flags = flags

    db.commit()

    # Cache in Redis if available
    _cache_score(metrics)

    return metrics


def _cache_score(metrics: ExamBehavioralMetrics):
    """Write latest score to Redis cache for fast subsequent reads."""
    redis = get_redis()
    if not redis:
        return
    try:
        cache_key = score_cache_key(metrics.exam_id)
        redis.hset(cache_key, mapping={
            "cheating_score": metrics.cheating_score,
            "risk_level":     metrics.risk_level,
            "flags":          json.dumps(metrics.flags or []),
        })
        redis.expire(cache_key, SCORE_CACHE_TTL)
    except Exception as exc:
        logger.debug(f"[BEHAVIORAL] Redis score cache write failed: {exc}")
