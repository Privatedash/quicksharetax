from __future__ import annotations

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
    User,
)
from app.schemas import MessageCreate, MessageOut
from app.serializers import ACTIVE_SEAT_STATUSES, message_to_out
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
    db: AsyncSession, ride_id: int, user_id: int
) -> bool:
    res = await db.execute(
        select(RideParticipant).where(
            RideParticipant.ride_id == ride_id,
            RideParticipant.user_id == user_id,
        )
    )
    participant = res.scalar_one_or_none()
    if participant is None:
        return False
    return (
        participant.role == ParticipantRole.OWNER
        or participant.status in ACTIVE_SEAT_STATUSES
    )


async def _authenticate_ws(websocket: WebSocket, token: Optional[str]) -> Optional[User]:
    raw_token = token or websocket.cookies.get(settings.COOKIE_NAME)
    if not raw_token:
        return None
    user_id = decode_session_token(raw_token)
    if user_id is None:
        return None
    async with AsyncSessionLocal() as db:
        res = await db.execute(select(User).where(User.id == user_id))
        return res.scalar_one_or_none()


@router.get(
    "/api/messages/corridor/{origin_hub_id}/{destination_hub_id}",
    response_model=list[MessageOut],
)
async def get_corridor_messages(
    origin_hub_id: int,
    destination_hub_id: int,
    db: AsyncSession = Depends(get_db),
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

    if not await _verify_ride_chat_access(db, ride_id, current_user.id):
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
    if not await _verify_ride_chat_access(db, ride_id, current_user.id):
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
    key = _corridor_key(origin_hub_id, destination_hub_id)
    room = f"corridor:{key}"
    user = await _authenticate_ws(websocket, token)
    await ws_manager.connect(room, websocket)
    try:
        while True:
            data = await websocket.receive_json()
            content = str(data.get("content", "")).strip()
            if not content:
                continue
            if user is None:
                await websocket.send_json(
                    {"type": "error", "detail": "Sign in to send messages."}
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
    room = f"ride:{ride_id}"
    user = await _authenticate_ws(websocket, token)
    await ws_manager.connect(room, websocket)
    try:
        while True:
            data = await websocket.receive_json()
            content = str(data.get("content", "")).strip()
            if not content:
                continue
            if user is None:
                await websocket.send_json(
                    {"type": "error", "detail": "Authentication required."}
                )
                continue

            async with AsyncSessionLocal() as db:
                allowed = await _verify_ride_chat_access(db, ride_id, user.id)
                if not allowed:
                    await websocket.send_json(
                        {
                            "type": "error",
                            "detail": "Chat unlocks once approved on this ride.",
                        }
                    )
                    continue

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

