import logging
from sqlalchemy.orm import Session
from app.models.notification import Notification

logger = logging.getLogger(__name__)


def create_notification(user_id: int, message: str, db: Session) -> bool:
    """
    Create a notification for a user AFTER primary mutation commit.
    Returns True if persisted, False on failure. Logs sanitized error class
    only so notification failures never roll back or misreport the primary mutation.
    """
    try:
        notif = Notification(user_id=user_id, message=message)
        db.add(notif)
        db.commit()
        return True
    except Exception as exc:
        db.rollback()
        logger.warning(
            "[NOTIFICATION] Failed to persist notification for user_id=%s (%s).",
            user_id,
            type(exc).__name__,
        )
        return False
