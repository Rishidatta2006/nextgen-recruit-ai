from sqlalchemy.orm import Session
from app.models.notification import Notification


def create_notification(user_id: int, message: str, db: Session) -> None:
    """
    Create a notification for a user.
    Called from multiple places (ATS, exam submit, interview schedule/result).
    Silently swallows errors so it never breaks the calling pipeline.
    """
    try:
        notif = Notification(user_id=user_id, message=message)
        db.add(notif)
        db.commit()
    except Exception:
        db.rollback()
