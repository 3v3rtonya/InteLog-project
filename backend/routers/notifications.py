"""
notifications.py - Notification bell endpoints for all roles.
"""
import asyncio
import json
from datetime import datetime

from fastapi import APIRouter, Depends, Query, HTTPException, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from typing import List
from uuid import UUID
import math

from jose import JWTError

from backend.database import get_db, SessionLocal
from backend.models import Notification, User
from backend.schemas import NotificationResponse
from backend.dependencies import get_current_user
from backend.services.auth_service import decode_token

router = APIRouter(prefix="/notifications", tags=["notifications"])


@router.get("", response_model=List[NotificationResponse])
def get_notifications(
    unread_only: bool = Query(False),
    limit: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get notifications for the current user (latest first)."""
    q = db.query(Notification).filter(Notification.user_id == current_user.id)
    if unread_only:
        q = q.filter(Notification.is_read == False)
    notifications = q.order_by(Notification.created_at.desc()).limit(limit).all()
    return notifications


@router.get("/count")
def get_unread_count(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get count of unread notifications — used for the bell badge."""
    count = db.query(Notification).filter(
        Notification.user_id == current_user.id,
        Notification.is_read == False,
    ).count()
    return {"unread": count}


@router.post("/{notification_id}/read")
def mark_read(
    notification_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Mark a single notification as read."""
    n = db.query(Notification).filter(
        Notification.id == notification_id,
        Notification.user_id == current_user.id,
    ).first()
    if n:
        n.is_read = True
        db.commit()
    return {"ok": True}


@router.post("/read-all")
def mark_all_read(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Mark all notifications as read."""
    db.query(Notification).filter(
        Notification.user_id == current_user.id,
        Notification.is_read == False,
    ).update({"is_read": True})
    db.commit()
    return {"ok": True}


@router.get("/history")
def get_history(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Full paginated notification history."""
    q = db.query(Notification).filter(Notification.user_id == current_user.id)
    total = q.count()
    items = q.order_by(Notification.created_at.desc()).offset((page - 1) * page_size).limit(page_size).all()
    return {
        "items": [NotificationResponse.model_validate(n) for n in items],
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": math.ceil(total / page_size) if total > 0 else 1,
    }


@router.get("/stream")
async def notification_stream(token: str = Query(...)):
    """
    SSE endpoint for real-time notifications.
    Accepts Bearer token via ?token= query param because EventSource
    cannot set custom headers.
    """
    # Validate the token manually (can't use Depends here because we need
    # to return a StreamingResponse before the generator runs).
    from backend.routers.auth import _revoked_tokens

    try:
        payload = decode_token(token)
        user_id: str = payload.get("sub")
        token_type: str = payload.get("type")
        if user_id is None or token_type != "access":
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")

        jti = payload.get("jti") or (
            str(payload.get("sub", "")) + str(payload.get("iat", ""))
        )
        if str(jti) in _revoked_tokens:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token has been revoked")
    except HTTPException:
        raise
    except JWTError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc))

    db = SessionLocal()
    try:
        user = db.query(User).filter(User.id == UUID(user_id)).first()
        if user is None:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")
        if user.status in ("suspended", "shell"):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account not active")
        current_user_id = user.id
    finally:
        db.close()

    async def event_generator():
        connected_at = datetime.utcnow()
        try:
            while True:
                await asyncio.sleep(5)
                session = SessionLocal()
                try:
                    rows = (
                        session.query(Notification)
                        .filter(
                            Notification.user_id == current_user_id,
                            Notification.created_at > connected_at,
                            Notification.is_read == False,
                        )
                        .order_by(Notification.created_at.asc())
                        .all()
                    )
                    for n in rows:
                        payload_data = json.dumps({
                            "id": str(n.id),
                            "type": n.type,
                            "title": n.title,
                            "body": n.body,
                            "created_at": n.created_at.isoformat(),
                        })
                        yield f"data: {payload_data}\n\n"
                finally:
                    session.close()
                yield ": keepalive\n\n"
        except (asyncio.CancelledError, GeneratorExit):
            return

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
