"""
routes/behavioral.py
---------------------
All behavioral tracking & cheating detection endpoints.

Endpoints
---------
POST   /behavioral/events               — ingest event batch (rate-limited)
POST   /behavioral/process              — trigger explicit metric recompute
GET    /behavioral/metrics/{exam_id}    — full metrics (recruiter/admin)
GET    /behavioral/score/{exam_id}      — lightweight score (recruiter/admin)
GET    /behavioral/score/{user_id}/{exam_id} — user-scoped score lookup
WS     /behavioral/ws/{exam_id}         — real-time alerts stream
"""

import logging
import time
from datetime import datetime
from collections import defaultdict

from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect, Request
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.user import User
from app.utils.security import get_current_user
from app.schemas.behavioral_schema import (
    BehavioralEventBatch,
    BatchIngestResponse,
    BehavioralMetricsResponse,
    CheatScoreResponse,
    ProcessRequest,
    ProcessResponse,
)
from app.services.behavioral_service import (
    process_event_batch,
    compute_metrics,
    ws_manager,
)
from app.models.cheating_score import ExamBehavioralMetrics

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/behavioral", tags=["Behavioral Tracking & Cheating Detection"])


# ── Simple in-process rate limiter (no external dep required) ─────────────────
#   Tracks request counts per IP in a sliding 60-second window.

_rate_buckets: dict = defaultdict(list)
RATE_LIMIT_REQUESTS = 30       # max requests per window
RATE_LIMIT_WINDOW   = 60       # seconds

def _check_rate_limit(request: Request):
    ip = request.client.host if request.client else "unknown"
    now = time.time()

    # Purge old entries
    _rate_buckets[ip] = [ts for ts in _rate_buckets[ip] if now - ts < RATE_LIMIT_WINDOW]

    if len(_rate_buckets[ip]) >= RATE_LIMIT_REQUESTS:
        logger.warning(f"[RATE-LIMIT] IP {ip} exceeded limit for /behavioral/events")
        raise HTTPException(
            status_code=429,
            detail=f"Too many requests. Max {RATE_LIMIT_REQUESTS} per {RATE_LIMIT_WINDOW}s.",
            headers={"Retry-After": str(RATE_LIMIT_WINDOW)},
        )

    _rate_buckets[ip].append(now)


# ── 1. Batch Ingest (high-frequency, rate-limited) ────────────────────────────

@router.post("/events", response_model=BatchIngestResponse)
async def ingest_events(
    request: Request,
    batch: BehavioralEventBatch,
    db: Session = Depends(get_db),
):
    """
    Accepts a batch of behavioral events from the exam frontend.
    Buffers via Redis → Celery (falls back to direct DB write if unavailable).
    Rate-limited to 30 req/min per IP.
    """
    _check_rate_limit(request)

    try:
        result = await process_event_batch(batch, db)
        return BatchIngestResponse(**result)
    except Exception as exc:
        logger.error(f"[BEHAVIORAL] Batch processing failed: {exc}", exc_info=True)
        raise HTTPException(status_code=500, detail="Failed to process behavioral events")


# ── 2. Explicit Process / Recompute ───────────────────────────────────────────

@router.post("/process", response_model=ProcessResponse)
def process_metrics(
    body: ProcessRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Aggregates all buffered events and recomputes the cheating score on demand.
    Recruiter / admin only.
    """
    if current_user.role not in ["recruiter", "admin", "superadmin"]:
        raise HTTPException(status_code=403, detail="Access denied")

    metrics = compute_metrics(body.exam_id, db, user_id=body.user_id)
    return ProcessResponse(
        exam_id=metrics.exam_id,
        cheating_score=metrics.cheating_score,
        risk_level=metrics.risk_level,
        flags=metrics.flags or [],
        recomputed_at=datetime.utcnow().isoformat(),
    )


# ── 3. Full Metrics (detailed breakdown) ──────────────────────────────────────

@router.get("/metrics/{exam_id}", response_model=BehavioralMetricsResponse)
def get_detailed_metrics(
    exam_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Returns full behavioral metrics for an exam. Recruiter / admin only."""
    if current_user.role not in ["recruiter", "admin", "superadmin"]:
        raise HTTPException(status_code=403, detail="Access denied")

    metrics = compute_metrics(exam_id, db)
    if not metrics:
        raise HTTPException(status_code=404, detail="No behavioral data found for this exam")

    active = metrics.total_active_seconds or 1.0
    return BehavioralMetricsResponse(
        exam_id=metrics.exam_id,
        user_id=metrics.user_id,
        total_keystrokes=metrics.total_keystrokes,
        paste_count=metrics.paste_count,
        large_insert_count=metrics.large_insert_count,
        tab_switch_count=metrics.tab_switch_count,
        window_blur_count=metrics.window_blur_count,
        idle_events_count=metrics.idle_events_count,
        avg_typing_speed_wpm=metrics.avg_typing_speed_wpm,
        total_active_seconds=metrics.total_active_seconds,
        idle_seconds=metrics.idle_seconds,
        idle_ratio=metrics.idle_seconds / active,
        editing_ratio=metrics.editing_ratio,
        paste_score=metrics.paste_score,
        idle_score=metrics.idle_score,
        insertion_score=metrics.insertion_score,
        speed_anomaly_score=metrics.speed_anomaly_score,
        cheating_score=metrics.cheating_score,
        risk_level=metrics.risk_level,
        flags=metrics.flags or [],
        computed_at=str(metrics.computed_at),
    )


# ── 4. Score by exam_id (quick lookup) ────────────────────────────────────────

@router.get("/score/{exam_id}", response_model=CheatScoreResponse)
def get_score_by_exam(
    exam_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Lightweight cheating score for a given exam. Recruiter / admin only."""
    if current_user.role not in ["recruiter", "admin", "superadmin"]:
        raise HTTPException(status_code=403, detail="Access denied")

    metrics = db.query(ExamBehavioralMetrics).filter(
        ExamBehavioralMetrics.exam_id == exam_id
    ).first()
    if not metrics:
        raise HTTPException(status_code=404, detail="No behavioral data found")

    return CheatScoreResponse(
        exam_id=metrics.exam_id,
        user_id=metrics.user_id,
        cheating_score=metrics.cheating_score,
        risk_level=metrics.risk_level,
        flags=metrics.flags or [],
        paste_count=metrics.paste_count,
        tab_switches=metrics.tab_switch_count,
    )


# ── 5. Score by user_id + exam_id (user-scoped) ───────────────────────────────

@router.get("/score/{user_id}/{exam_id}", response_model=CheatScoreResponse)
def get_score_by_user_exam(
    user_id: int,
    exam_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Score lookup scoped to a specific user + exam pair.
    Returns 404 if no behavioral data exists yet (exam still in progress).
    """
    if current_user.role not in ["recruiter", "admin", "superadmin"]:
        raise HTTPException(status_code=403, detail="Access denied")

    metrics = db.query(ExamBehavioralMetrics).filter(
        ExamBehavioralMetrics.exam_id == exam_id,
        ExamBehavioralMetrics.user_id == user_id,
    ).first()

    if not metrics:
        # Try by exam_id alone (user_id may not be stored yet)
        metrics = db.query(ExamBehavioralMetrics).filter(
            ExamBehavioralMetrics.exam_id == exam_id
        ).first()

    if not metrics:
        raise HTTPException(status_code=404, detail="No behavioral data found for this user/exam")

    return CheatScoreResponse(
        exam_id=metrics.exam_id,
        user_id=metrics.user_id,
        cheating_score=metrics.cheating_score,
        risk_level=metrics.risk_level,
        flags=metrics.flags or [],
        paste_count=metrics.paste_count,
        tab_switches=metrics.tab_switch_count,
    )


# ── 6. WebSocket — Real-Time Recruiter Alerts ──────────────────────────────────

@router.websocket("/ws/{exam_id}")
async def websocket_behavioral_alerts(
    websocket: WebSocket,
    exam_id: int,
    token: str = None,
):
    """
    SEC-06 FIX: Authenticated real-time alert stream for recruiters/admins.

    Authentication: pass ?token=<jwt> as a query parameter.
    Only recruiters and superadmins are permitted. Unauthenticated
    or unauthorized connections are rejected before being accepted.

    Message schema:
    {
      "type": "alert",
      "exam_id": 42,
      "user_id": 7,
      "event": "paste",
      "severity": "high",
      "current_score": 65.4,
      "risk_level": "suspicious",
      "message": "Paste event detected...",
      "timestamp": "2026-03-30T11:30:00"
    }
    """
    # ── Extract token from query parameters ───────────────────────────────────
    token = websocket.query_params.get("token")
    if not token:
        logger.warning("[WS] Connection rejected — no token provided for exam_id=%d", exam_id)
        await websocket.close(code=4001, reason="Authentication required")
        return

    # ── Validate JWT token ─────────────────────────────────────────────────────
    try:
        from app.utils.security import decode_token
        from app.database import SessionLocal
        from app.models.user import User

        payload = decode_token(token)
        user_id = payload.get("user_id")
        role = payload.get("role", "")

        if not user_id or role not in ("recruiter", "superadmin"):
            logger.warning(
                "[WS] Connection rejected — insufficient role '%s' for exam_id=%d",
                role, exam_id,
            )
            await websocket.close(code=4003, reason="Insufficient permissions")
            return

        logger.info(
            "[WS] Authenticated connection — user_id=%d | role=%s | exam_id=%d",
            user_id, role, exam_id,
        )
    except Exception as exc:
        logger.warning("[WS] Connection rejected — invalid token for exam_id=%d: %s", exam_id, exc)
        await websocket.close(code=4001, reason="Invalid token")
        return

    await ws_manager.connect(websocket, exam_id)
    try:
        await websocket.send_text('{"type":"connected","message":"Monitoring active"}')
        while True:
            _ = await websocket.receive_text()
    except WebSocketDisconnect:
        ws_manager.disconnect(websocket, exam_id)
        logger.info("[WS] Client disconnected from exam_id=%d", exam_id)
