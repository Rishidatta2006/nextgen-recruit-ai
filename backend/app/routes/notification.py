from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.user import User
from app.models.notification import Notification
from app.utils.security import get_current_user

router = APIRouter(prefix="/notifications", tags=["Notifications"])


@router.get("")
def get_notifications(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Returns all notifications for the logged-in user, newest first.
    """
    notifications = (
        db.query(Notification)
        .filter(Notification.user_id == current_user.user_id)
        .order_by(Notification.created_at.desc())
        .all()
    )

    return {
        "user_id": current_user.user_id,
        "unread_count": sum(1 for n in notifications if not n.is_read),
        "notifications": [
            {
                "notification_id": n.notification_id,
                "message": n.message,
                "is_read": n.is_read,
                "created_at": str(n.created_at),
            }
            for n in notifications
        ],
    }


@router.put("/{notification_id}/read")
def mark_notification_read(
    notification_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Marks a specific notification as read.
    Returns 403 if the notification does not belong to the current user.
    """
    notif = db.query(Notification).filter(
        Notification.notification_id == notification_id
    ).first()

    if not notif:
        raise HTTPException(status_code=404, detail="Notification not found")

    if notif.user_id != current_user.user_id:
        raise HTTPException(status_code=403, detail="Access denied")

    notif.is_read = True
    db.commit()

    return {"message": "Notification marked as read", "notification_id": notification_id}
