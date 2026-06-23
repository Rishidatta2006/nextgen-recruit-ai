from pydantic import BaseModel
from typing import Optional


class ExamLogRequest(BaseModel):
    exam_session_id: int
    event_type: str      # e.g. "tab_switch", "MOBILE_DETECTED", "AUDIO_DETECTED"
    timestamp: str       # ISO format: "2026-04-10T10:05:00"
    metadata: Optional[dict] = None


class NotificationResponse(BaseModel):
    notification_id: int
    message: str
    is_read: bool
    created_at: Optional[str] = None
