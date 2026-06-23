from pydantic import BaseModel, Field, validator
from typing import Optional, List, Any, Dict
from datetime import datetime


# ── Inbound: single event from frontend ──────────────────────────────────────

class BehavioralEventItem(BaseModel):
    event_type: str = Field(..., description="Type: paste|keystroke|tab_switch|large_insert|idle_detected|window_blur|fullscreen_exit|answer_change")
    payload:    Optional[Dict[str, Any]] = None
    client_ts:  Optional[str] = None   # ISO 8601 from browser

    @validator("event_type")
    def valid_event_type(cls, v):
        allowed = {
            "paste", "keystroke", "tab_switch", "large_insert",
            "idle_detected", "window_blur", "fullscreen_exit", "answer_change",
        }
        if v not in allowed:
            raise ValueError(f"Unknown event_type '{v}'. Must be one of: {sorted(allowed)}")
        return v


# ── Inbound: batch of events (sent every 5s by frontend) ─────────────────────

class BehavioralEventBatch(BaseModel):
    exam_id:  int
    user_id:  Optional[int] = None          # applicant user_id (optional for backwards compat)
    events:   List[BehavioralEventItem] = Field(..., min_items=1, max_items=200)


# ── Inbound: explicit process / recompute request ────────────────────────────

class ProcessRequest(BaseModel):
    exam_id:  int
    user_id:  Optional[int] = None


# ── Outbound: acknowledgement after batch ingest ─────────────────────────────

class BatchIngestResponse(BaseModel):
    success:         bool
    events_stored:   int
    buffered_redis:  bool = False           # True when events went to Redis buffer
    current_score:   Optional[float] = None
    risk_level:      Optional[str]   = None
    alert_triggered: bool = False


# ── Outbound: process/recompute result ───────────────────────────────────────

class ProcessResponse(BaseModel):
    exam_id:       int
    cheating_score: float
    risk_level:    str
    flags:         List[str]
    recomputed_at: str


# ── Outbound: full metrics breakdown ─────────────────────────────────────────

class BehavioralMetricsResponse(BaseModel):
    exam_id:              int
    user_id:              Optional[int] = None
    total_keystrokes:     int
    paste_count:          int
    large_insert_count:   int
    tab_switch_count:     int
    window_blur_count:    int
    idle_events_count:    int
    avg_typing_speed_wpm: float
    total_active_seconds: float
    idle_seconds:         float
    idle_ratio:           float
    editing_ratio:        float

    paste_score:          float
    idle_score:           float
    insertion_score:      float
    speed_anomaly_score:  float
    cheating_score:       float
    risk_level:           str
    flags:                List[str]
    computed_at:          Optional[str] = None


# ── Outbound: score-only response (lightweight) ───────────────────────────────

class CheatScoreResponse(BaseModel):
    exam_id:        int
    user_id:        Optional[int] = None
    cheating_score: float
    risk_level:     str    # safe | suspicious | high_risk
    flags:          List[str]
    paste_count:    int
    tab_switches:   int


# ── WebSocket alert message ───────────────────────────────────────────────────

class WSAlertMessage(BaseModel):
    type:           str = "alert"
    exam_id:        int
    user_id:        Optional[int] = None
    event:          str
    severity:       str    # high | medium
    current_score:  float
    risk_level:     str
    message:        str
    timestamp:      str
