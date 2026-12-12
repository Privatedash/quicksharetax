from __future__ import annotations

import asyncio
from typing import Optional

from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Query,
    WebSocket,
    WebSocketDisconnect,
    status,
)
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth import decode_session_token, get_current_user
from app.config import settings
from app.database import AsyncSessionLocal, get_db
from app.models import (
    ChannelType,
    Hub,
    Message,
    ParticipantRole,
    Ride,
    RideParticipant,
    RideStatus,
    User,
)
from app.rate_limit import chat_limiter
from app.schemas import MessageCreate, MessageOut
from app.serializers import ACTIVE_RIDE_STATUSES, ACTIVE_SEAT_STATUSES, message_to_out
from app.ws import ws_manager

router = APIRouter(tags=["chat"])


def _corridor_key(origin_hub_id: int, destination_hub_id: int) -> str:
    return f"{origin_hub_id}:{destination_hub_id}"


async def _verify_corridor_hubs(
    db: AsyncSession, origin_hub_id: int, destination_hub_id: int
) -> None:
    if origin_hub_id == destination_hub_id:
        raise HTTPException(status_code=400, detail="Origin and destination hubs must differ.")
    res = await db.execute(
        select(Hub).where(Hub.id.in_([origin_hub_id, destination_hub_id]), Hub.is_active == True)
    )
    if len(res.scalars().all()) < 2:
        raise HTTPException(status_code=404, detail="Corridor hub not found.")


async def _verify_ride_chat_access(
    db: AsyncSession,
    ride_id: int,
    user_id: int,
    allow_inactive_ride: bool = False,
) -> bool:
    res = await db.execute(
        select(Ride.status, RideParticipant.role, RideParticipant.status)
        .join(RideParticipant, RideParticipant.ride_id == Ride.id)
        .where(
            Ride.id == ride_id,
            RideParticipant.user_id == user_id,
        )
    )
    row = res.first()
    if row is None:
        return False
    ride_status, participant_role, participant_status = row
    if not allow_inactive_ride and ride_status not in ACTIVE_RIDE_STATUSES:
        return False
    return (
        participant_role == ParticipantRole.OWNER
        or participant_status in ACTIVE_SEAT_STATUSES
    )


def _is_allowed_ws_origin(websocket: WebSocket) -> bool:
    origin = websocket.headers.get("origin")
    if not origin:
        return True
    return origin.rstrip("/") in settings.allowed_origins()


async def _load_user_from_token(raw_token: str, expected_purpose: str) -> Optional[User]:
    user_id = decode_session_token(raw_token, expected_purpose=expected_purpose)
    if user_id is None:
        return None
    async with AsyncSessionLocal() as db:
        res = await db.execute(select(User).where(User.id == user_id))
        return res.scalar_one_or_none()


async def _authenticate_ws_connection(
    websocket: WebSocket,
    query_token: Optional[str],
) -> tuple[Optional[User], bool]:
    """
    Authenticate WebSocket via query token (`purpose='ws'`), HttpOnly cookie (`purpose='session'`),
    or first-frame `{type: 'auth', token: ...}` (`purpose='ws'`).
    Returns `(user, already_accepted)`.
    """
    if not _is_allowed_ws_origin(websocket):
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return None, False

    if query_token:
        user = await _load_user_from_token(query_token, expected_purpose="ws")
        if user is None:
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
            return None, False
        return user, False

    cookie_token = websocket.cookies.get(settings.COOKIE_NAME)
    if cookie_token:
        user = await _load_user_from_token(cookie_token, expected_purpose="session")
        if user is not None:
            return user, False

    # Fall back to first-frame auth so browsers don't have to place tokens in URLs.
    await websocket.accept()
    try:
        frame = await asyncio.wait_for(websocket.receive_json(), timeout=5.0)
    except Exception:
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return None, True

    if not isinstance(frame, dict) or frame.get("type") != "auth" or not frame.get("token"):
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return None, True

    user = await _load_user_from_token(str(frame["token"]), expected_purpose="ws")
    if user is None:
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return None, True
    return user, True


@router.get(
    "/api/messages/corridor/{origin_hub_id}/{destination_hub_id}",
    response_model=list[MessageOut],
)
async def get_corridor_messages(
    origin_hub_id: int,
    destination_hub_id: int,
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(get_current_user),
):
    await _verify_corridor_hubs(db, origin_hub_id, destination_hub_id)
    key = _corridor_key(origin_hub_id, destination_hub_id)
    stmt = (
        select(Message)
        .where(Message.channel_type == ChannelType.CORRIDOR, Message.corridor_key == key)
        .options(selectinload(Message.sender))
        .order_by(Message.created_at.desc())
        .limit(60)
    )
    res = await db.execute(stmt)
    msgs = list(reversed(res.scalars().all()))
    return [message_to_out(m) for m in msgs]


@router.post(
    "/api/messages/corridor/{origin_hub_id}/{destination_hub_id}",
    response_model=MessageOut,
    status_code=status.HTTP_201_CREATED,
)
async def post_corridor_message(
    origin_hub_id: int,
    destination_hub_id: int,
    payload: MessageCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    await chat_limiter.check(f"corridor:{current_user.id}")
    await _verify_corridor_hubs(db, origin_hub_id, destination_hub_id)
    key = _corridor_key(origin_hub_id, destination_hub_id)
    msg = Message(
        channel_type=ChannelType.CORRIDOR,
        corridor_key=key,
        sender_id=current_user.id,
        content=payload.content.strip(),
    )
    db.add(msg)
    await db.commit()

    res = await db.execute(
        select(Message).where(Message.id == msg.id).options(selectinload(Message.sender))
    )
    saved = res.scalar_one()
    out = message_to_out(saved)
    await ws_manager.broadcast(
        f"corridor:{key}",
        {"type": "chat_message", "message": out.model_dump(mode="json")},
    )
    return out


@router.get("/api/messages/ride/{ride_id}", response_model=list[MessageOut])
async def get_ride_messages(
    ride_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ride_res = await db.execute(select(Ride.id).where(Ride.id == ride_id))
    if ride_res.scalar_one_or_none() is None:
        raise HTTPException(status_code=404, detail="Ride not found")

    if not await _verify_ride_chat_access(
        db, ride_id, current_user.id, allow_inactive_ride=True
    ):
        raise HTTPException(
            status_code=403,
            detail="Private ride chat unlocks once you are approved on this ride.",
        )

    stmt = (
        select(Message)
        .where(Message.channel_type == ChannelType.RIDE, Message.ride_id == ride_id)
        .options(selectinload(Message.sender))
        .order_by(Message.created_at.asc())
        .limit(100)
    )
    res = await db.execute(stmt)
    return [message_to_out(m) for m in res.scalars().all()]


@router.post(
    "/api/messages/ride/{ride_id}",
    response_model=MessageOut,
    status_code=status.HTTP_201_CREATED,
)
async def post_ride_message(
    ride_id: int,
    payload: MessageCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    await chat_limiter.check(f"ride-chat:{current_user.id}")
    ride_res = await db.execute(select(Ride.status).where(Ride.id == ride_id))
    ride_status = ride_res.scalar_one_or_none()
    if ride_status is None:
        raise HTTPException(status_code=404, detail="Ride not found")
    if ride_status not in ACTIVE_RIDE_STATUSES:
        raise HTTPException(
            status_code=403,
            detail="Private ride chat is closed because this ride has ended.",
        )

    if not await _verify_ride_chat_access(
        db, ride_id, current_user.id, allow_inactive_ride=False
    ):
        raise HTTPException(
            status_code=403,
            detail="Private ride chat unlocks once you are approved on this ride.",
        )

    msg = Message(
        channel_type=ChannelType.RIDE,
        ride_id=ride_id,
        sender_id=current_user.id,
        content=payload.content.strip(),
    )
    db.add(msg)
    await db.commit()

    res = await db.execute(
        select(Message).where(Message.id == msg.id).options(selectinload(Message.sender))
    )
    saved = res.scalar_one()
    out = message_to_out(saved)
    await ws_manager.broadcast(
        f"ride:{ride_id}",
        {"type": "chat_message", "message": out.model_dump(mode="json")},
    )
    return out


@router.websocket("/ws/corridor/{origin_hub_id}/{destination_hub_id}")
async def ws_corridor(
    websocket: WebSocket,
    origin_hub_id: int,
    destination_hub_id: int,
    token: Optional[str] = Query(default=None),
):
    user, accepted = await _authenticate_ws_connection(websocket, token)
    if user is None:
        return

    async with AsyncSessionLocal() as db:
        try:
            await _verify_corridor_hubs(db, origin_hub_id, destination_hub_id)
        except HTTPException:
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
            return

    if not accepted:
        await websocket.accept()

    key = _corridor_key(origin_hub_id, destination_hub_id)
    room = f"corridor:{key}"
    await ws_manager.join(room, websocket, user.id)
    try:
        while True:
            data = await websocket.receive_json()
            if not isinstance(data, dict):
                continue
            content = str(data.get("content", "")).strip()
            if not content:
                continue

            try:
                await chat_limiter.check(f"ws-corridor:{user.id}")
            except HTTPException:
                await websocket.send_json(
                    {"type": "error", "detail": "Slow down — too many messages."}
                )
                continue

            async with AsyncSessionLocal() as db:
                msg = Message(
                    channel_type=ChannelType.CORRIDOR,
                    corridor_key=key,
                    sender_id=user.id,
                    content=content[:1000],
                )
                db.add(msg)
                await db.commit()
                res = await db.execute(
                    select(Message)
                    .where(Message.id == msg.id)
                    .options(selectinload(Message.sender))
                )
                saved = res.scalar_one()
                out = message_to_out(saved)

            await ws_manager.broadcast(
                room,
                {"type": "chat_message", "message": out.model_dump(mode="json")},
            )
    except WebSocketDisconnect:
        await ws_manager.disconnect(room, websocket)


@router.websocket("/ws/rides/{ride_id}")
async def ws_ride(
    websocket: WebSocket,
    ride_id: int,
    token: Optional[str] = Query(default=None),
):
    user, accepted = await _authenticate_ws_connection(websocket, token)
    if user is None:
        return

    async with AsyncSessionLocal() as db:
        allowed = await _verify_ride_chat_access(
            db, ride_id, user.id, allow_inactive_ride=False
        )
    if not allowed:
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return

    if not accepted:
        await websocket.accept()

    room = f"ride:{ride_id}"
    await ws_manager.join(room, websocket, user.id)
    try:
        while True:
            data = await websocket.receive_json()
            if not isinstance(data, dict):
                continue
            content = str(data.get("content", "")).strip()
            if not content:
                continue

            try:
                await chat_limiter.check(f"ws-ride:{user.id}")
            except HTTPException:
                await websocket.send_json(
                    {"type": "error", "detail": "Slow down — too many messages."}
                )
                continue

            async with AsyncSessionLocal() as db:
                allowed = await _verify_ride_chat_access(
                    db, ride_id, user.id, allow_inactive_ride=False
                )
                if not allowed:
                    await websocket.send_json(
                        {
                            "type": "error",
                            "detail": "Private ride chat is unavailable for this ride.",
                        }
                    )
                    await ws_manager.disconnect(room, websocket)
                    await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
                    return

                msg = Message(
                    channel_type=ChannelType.RIDE,
                    ride_id=ride_id,
                    sender_id=user.id,
                    content=content[:1000],
                )
                db.add(msg)
                await db.commit()
                res = await db.execute(
                    select(Message)
                    .where(Message.id == msg.id)
                    .options(selectinload(Message.sender))
                )
                saved = res.scalar_one()
                out = message_to_out(saved)

            await ws_manager.broadcast(
                room,
                {"type": "chat_message", "message": out.model_dump(mode="json")},
            )
    except WebSocketDisconnect:
        await ws_manager.disconnect(room, websocket)
