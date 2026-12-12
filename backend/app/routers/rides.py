from __future__ import annotations

import math
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth import get_current_user, get_optional_user
from app.database import get_db
from app.models import (
    Gender,
    GenderPreference,
    Hub,
    ParticipantRole,
    ParticipantStatus,
    Ride,
    RideParticipant,
    RideStatus,
    User,
    VehicleType,
)
from app.rate_limit import write_limiter
from app.schemas import (
    BookingDetailsUpdate,
    BookRideRequest,
    CompleteRideResponse,
    ParticipantRespond,
    RideCreate,
    RideDetailOut,
    RideOut,
    ShareNumberRequest,
    ensure_utc,
)
from app.serializers import (
    ACTIVE_RIDE_STATUSES,
    ACTIVE_SEAT_STATUSES,
    ride_to_detail_out,
    ride_to_out,
)
from app.ws import ws_manager

router = APIRouter(prefix="/api/rides", tags=["rides"])

IST = timezone(timedelta(hours=5, minutes=30))


async def _get_ride_or_404(db: AsyncSession, ride_id: int) -> Ride:
    stmt = (
        select(Ride)
        .where(Ride.id == ride_id)
        .options(
            selectinload(Ride.creator),
            selectinload(Ride.origin_hub),
            selectinload(Ride.destination_hub),
            selectinload(Ride.participants).selectinload(RideParticipant.user),
        )
        .execution_options(populate_existing=True)
    )
    res = await db.execute(stmt)
    ride = res.scalar_one_or_none()
    if ride is None:
        raise HTTPException(status_code=404, detail="Ride not found")
    return ride


async def _broadcast_ride_update(ride_id: int, event_type: str = "ride_updated") -> None:
    await ws_manager.broadcast(
        f"ride:{ride_id}",
        {"type": event_type, "ride_id": ride_id},
    )


def _matches_time_window(
    departure_time: datetime,
    time_window: Optional[str],
    now_utc: Optional[datetime] = None,
) -> bool:
    if not time_window or time_window == "all":
        return True
    dep_utc = ensure_utc(departure_time)
    now_utc = now_utc or datetime.now(timezone.utc)

    if time_window == "next_2h":
        return (now_utc - timedelta(minutes=15)) <= dep_utc <= (now_utc + timedelta(hours=2))

    dep_ist = dep_utc.astimezone(IST)
    minutes = dep_ist.hour * 60 + dep_ist.minute
    if time_window == "morning_rush":
        # 7:00 AM to 11:00 AM IST
        return 7 * 60 <= minutes <= 11 * 60
    if time_window == "evening_rush":
        # 4:00 PM to 8:00 PM IST
        return 16 * 60 <= minutes <= 20 * 60
    return True


def _is_publicly_listable(ride: Ride, now_utc: datetime) -> bool:
    if ride.status not in {RideStatus.OPEN, RideStatus.READY_TO_BOOK}:
        return False
    if ensure_utc(ride.departure_time) <= now_utc:
        return False
    seats_filled = sum(1 for p in ride.participants if p.status in ACTIVE_SEAT_STATUSES)
    return seats_filled < ride.total_seats


@router.get("", response_model=list[RideOut])
async def list_rides(
    origin_hub_id: Optional[int] = Query(default=None),
    destination_hub_id: Optional[int] = Query(default=None),
    time_window: Optional[str] = Query(
        default="all",
        pattern="^(next_2h|morning_rush|evening_rush|all)$",
    ),
    mine: bool = Query(default=False),
    db: AsyncSession = Depends(get_db),
    current_user: Optional[User] = Depends(get_optional_user),
):
    stmt = (
        select(Ride)
        .options(
            selectinload(Ride.creator),
            selectinload(Ride.origin_hub),
            selectinload(Ride.destination_hub),
            selectinload(Ride.participants).selectinload(RideParticipant.user),
        )
        .order_by(Ride.departure_time.asc())
    )

    if origin_hub_id is not None:
        stmt = stmt.where(Ride.origin_hub_id == origin_hub_id)
    if destination_hub_id is not None:
        stmt = stmt.where(Ride.destination_hub_id == destination_hub_id)

    if mine:
        if current_user is None:
            raise HTTPException(status_code=401, detail="Authentication required")
        stmt = stmt.join(RideParticipant).where(RideParticipant.user_id == current_user.id)
    else:
        stmt = stmt.where(
            Ride.status.in_([RideStatus.OPEN, RideStatus.READY_TO_BOOK])
        )

    res = await db.execute(stmt)
    rides = res.scalars().unique().all()

    now_utc = datetime.now(timezone.utc)
    filtered = [
        r
        for r in rides
        if (mine or _is_publicly_listable(r, now_utc))
        and _matches_time_window(r.departure_time, time_window, now_utc)
    ]
    return [ride_to_out(r, current_user) for r in filtered]


@router.post("", response_model=RideDetailOut, status_code=status.HTTP_201_CREATED)
async def create_ride(
    payload: RideCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    await write_limiter.check(f"ride-create:{current_user.id}")

    if payload.gender_preference == GenderPreference.WOMEN_ONLY and current_user.gender != Gender.FEMALE:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Women-Only rides can only be posted by commuters with Female set in their profile.",
        )

    hubs_res = await db.execute(
        select(Hub).where(
            Hub.id.in_([payload.origin_hub_id, payload.destination_hub_id]),
            Hub.is_active == True,
        )
    )
    hubs = {h.id: h for h in hubs_res.scalars().all()}
    if payload.origin_hub_id not in hubs or payload.destination_hub_id not in hubs:
        raise HTTPException(status_code=404, detail="Origin or destination hub not found")

    dep_utc = ensure_utc(payload.departure_time)
    if dep_utc < datetime.now(timezone.utc) - timedelta(minutes=1):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Departure time must be in the future.",
        )

    total_seats = 3 if payload.vehicle_type == VehicleType.AUTO_3 else 4
    ride = Ride(
        creator_id=current_user.id,
        origin_hub_id=payload.origin_hub_id,
        destination_hub_id=payload.destination_hub_id,
        departure_time=dep_utc,
        train_or_bus_note=payload.train_or_bus_note.strip()
        if payload.train_or_bus_note
        else None,
        vehicle_type=payload.vehicle_type,
        total_seats=total_seats,
        estimated_total_fare=payload.estimated_total_fare,
        gender_preference=payload.gender_preference,
        status=RideStatus.OPEN,
    )
    db.add(ride)
    await db.flush()

    owner_participant = RideParticipant(
        ride_id=ride.id,
        user_id=current_user.id,
        role=ParticipantRole.OWNER,
        status=ParticipantStatus.CHECKED_IN,
        phone_shared=False,
    )
    db.add(owner_participant)
    await db.commit()

    created_ride = await _get_ride_or_404(db, ride.id)
    return ride_to_detail_out(created_ride, current_user)


@router.get("/{ride_id}", response_model=RideDetailOut)
async def get_ride(
    ride_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: Optional[User] = Depends(get_optional_user),
):
    ride = await _get_ride_or_404(db, ride_id)
    my_participant = (
        next((p for p in ride.participants if current_user and p.user_id == current_user.id), None)
        if current_user
        else None
    )
    now_utc = datetime.now(timezone.utc)

    # Prevent others/strangers from viewing past, completed, cancelled, booked, or full rides.
    if my_participant is None and not _is_publicly_listable(ride, now_utc):
        raise HTTPException(status_code=404, detail="Ride not found")

    return ride_to_detail_out(ride, current_user)


@router.post("/{ride_id}/request", response_model=RideDetailOut)
async def request_seat(
    ride_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    await write_limiter.check(f"ride-req:{current_user.id}")
    ride = await _get_ride_or_404(db, ride_id)

    if ride.status not in {RideStatus.OPEN, RideStatus.READY_TO_BOOK}:
        raise HTTPException(
            status_code=400,
            detail="This ride is no longer accepting seat requests.",
        )

    if ensure_utc(ride.departure_time) <= datetime.now(timezone.utc):
        raise HTTPException(
            status_code=400,
            detail="This ride's scheduled departure time has passed.",
        )

    if ride.creator_id == current_user.id:
        raise HTTPException(status_code=400, detail="You are the owner of this ride.")

    if ride.gender_preference == GenderPreference.WOMEN_ONLY and current_user.gender != Gender.FEMALE:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This is a Women-Only ride. Set your profile gender to Female to join.",
        )

    existing = next((p for p in ride.participants if p.user_id == current_user.id), None)
    if existing is not None:
        raise HTTPException(
            status_code=409,
            detail=f"You already have a participant record on this ride ({existing.status.value}).",
        )

    active_count = sum(1 for p in ride.participants if p.status in ACTIVE_SEAT_STATUSES)
    if active_count >= ride.total_seats:
        raise HTTPException(status_code=400, detail="This ride is already full.")

    db.add(
        RideParticipant(
            ride_id=ride.id,
            user_id=current_user.id,
            role=ParticipantRole.RIDER,
            status=ParticipantStatus.REQUESTED,
            phone_shared=False,
        )
    )
    await db.commit()
    await _broadcast_ride_update(ride_id)

    updated = await _get_ride_or_404(db, ride_id)
    return ride_to_detail_out(updated, current_user)


@router.post("/{ride_id}/participants/{user_id}/respond", response_model=RideDetailOut)
async def respond_to_request(
    ride_id: int,
    user_id: int,
    payload: ParticipantRespond,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ride = await _get_ride_or_404(db, ride_id)
    if ride.creator_id != current_user.id:
        raise HTTPException(status_code=403, detail="Only the ride owner can respond to requests.")

    if ride.status in {RideStatus.COMPLETED, RideStatus.CANCELLED}:
        raise HTTPException(status_code=400, detail="Ride is already finished or cancelled.")

    target = next((p for p in ride.participants if p.user_id == user_id), None)
    if target is None or target.role == ParticipantRole.OWNER:
        raise HTTPException(status_code=404, detail="Rider request not found.")

    if target.status != ParticipantStatus.REQUESTED:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot respond to rider in {target.status.value} state.",
        )

    if payload.action == "APPROVE":
        active_count = sum(1 for p in ride.participants if p.status in ACTIVE_SEAT_STATUSES)
        if active_count >= ride.total_seats:
            raise HTTPException(status_code=400, detail="No empty seats remaining.")
        target.status = ParticipantStatus.APPROVED
        if ride.status == RideStatus.READY_TO_BOOK:
            ride.status = RideStatus.OPEN
    else:
        target.status = ParticipantStatus.DECLINED
        target.phone_shared = False

    await db.commit()
    await _broadcast_ride_update(ride_id)
    if payload.action == "DECLINE":
        await ws_manager.evict_user(f"ride:{ride_id}", user_id)

    updated = await _get_ride_or_404(db, ride_id)
    return ride_to_detail_out(updated, current_user)


@router.post("/{ride_id}/share-number", response_model=RideDetailOut)
async def share_phone_number(
    ride_id: int,
    payload: ShareNumberRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    await write_limiter.check(f"share-num:{current_user.id}")
    ride = await _get_ride_or_404(db, ride_id)
    if ride.status not in ACTIVE_RIDE_STATUSES:
        raise HTTPException(
            status_code=400,
            detail="Phone sharing is only available on active rides.",
        )

    participant = next((p for p in ride.participants if p.user_id == current_user.id), None)
    if participant is None or (
        participant.role != ParticipantRole.OWNER
        and participant.status not in ACTIVE_SEAT_STATUSES
    ):
        raise HTTPException(
            status_code=403,
            detail="Only approved ride participants can share their number.",
        )

    if payload.share:
        if payload.phone_whatsapp:
            current_user.phone_whatsapp = payload.phone_whatsapp
        if not current_user.phone_whatsapp:
            raise HTTPException(
                status_code=400,
                detail="Please enter your WhatsApp number before sharing.",
            )
        participant.phone_shared = True
    else:
        participant.phone_shared = False

    await db.commit()
    await _broadcast_ride_update(ride_id)

    updated = await _get_ride_or_404(db, ride_id)
    return ride_to_detail_out(updated, current_user)


@router.post("/{ride_id}/checkin", response_model=RideDetailOut)
async def checkin_at_pickup(
    ride_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ride = await _get_ride_or_404(db, ride_id)
    if ride.status not in {RideStatus.OPEN, RideStatus.READY_TO_BOOK, RideStatus.BOOKED}:
        raise HTTPException(status_code=400, detail="Ride is not active for check-in.")

    participant = next((p for p in ride.participants if p.user_id == current_user.id), None)
    if participant is None or participant.status not in ACTIVE_SEAT_STATUSES:
        raise HTTPException(
            status_code=403,
            detail="Only approved participants can check in at the pickup spot.",
        )

    participant.status = ParticipantStatus.CHECKED_IN

    remaining_approved = [
        p
        for p in ride.participants
        if p.user_id != current_user.id and p.status == ParticipantStatus.APPROVED
    ]
    checked_in_now = [
        p
        for p in ride.participants
        if p.user_id == current_user.id or p.status == ParticipantStatus.CHECKED_IN
    ]
    if ride.status == RideStatus.OPEN and not remaining_approved and len(checked_in_now) >= 2:
        ride.status = RideStatus.READY_TO_BOOK

    await db.commit()
    await _broadcast_ride_update(ride_id)

    updated = await _get_ride_or_404(db, ride_id)
    return ride_to_detail_out(updated, current_user)


@router.post("/{ride_id}/participants/{user_id}/no-show", response_model=RideDetailOut)
async def mark_no_show(
    ride_id: int,
    user_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ride = await _get_ride_or_404(db, ride_id)
    if ride.creator_id != current_user.id:
        raise HTTPException(status_code=403, detail="Only the ride owner can mark a no-show.")

    if ride.status not in ACTIVE_RIDE_STATUSES:
        raise HTTPException(status_code=400, detail="Ride is already finished or cancelled.")

    if datetime.now(timezone.utc) < ensure_utc(ride.departure_time) - timedelta(minutes=15):
        raise HTTPException(
            status_code=400,
            detail="No-show can only be marked within 15 minutes of departure or later.",
        )

    target = next((p for p in ride.participants if p.user_id == user_id), None)
    if target is None or target.role == ParticipantRole.OWNER:
        raise HTTPException(status_code=404, detail="Rider not found.")

    if target.status != ParticipantStatus.APPROVED:
        raise HTTPException(
            status_code=400,
            detail="Only approved riders who have not checked in can be marked as no-show.",
        )

    target.status = ParticipantStatus.NO_SHOW
    target.phone_shared = False
    target.user.no_show_count += 1

    await db.commit()
    await _broadcast_ride_update(ride_id)
    await ws_manager.evict_user(f"ride:{ride_id}", user_id)

    updated = await _get_ride_or_404(db, ride_id)
    return ride_to_detail_out(updated, current_user)


@router.post("/{ride_id}/book", response_model=RideDetailOut)
async def book_ride(
    ride_id: int,
    payload: Optional[BookRideRequest] = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ride = await _get_ride_or_404(db, ride_id)
    if ride.creator_id != current_user.id:
        raise HTTPException(status_code=403, detail="Only the ride owner can trigger booking.")

    if ride.status not in {RideStatus.OPEN, RideStatus.READY_TO_BOOK}:
        raise HTTPException(status_code=400, detail=f"Cannot book ride in {ride.status.value} state.")

    checked_in = [p for p in ride.participants if p.status == ParticipantStatus.CHECKED_IN]
    if not checked_in:
        raise HTTPException(status_code=400, detail="At least one participant must be checked in.")

    ride.status = RideStatus.BOOKED
    if payload:
        if payload.vehicle_number:
            ride.vehicle_number = payload.vehicle_number.strip()
        if payload.pickup_spot_note:
            ride.pickup_spot_note = payload.pickup_spot_note.strip()

    await db.commit()
    await _broadcast_ride_update(ride_id)

    updated = await _get_ride_or_404(db, ride_id)
    return ride_to_detail_out(updated, current_user)


@router.patch("/{ride_id}/booking-details", response_model=RideDetailOut)
async def update_booking_details(
    ride_id: int,
    payload: BookingDetailsUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ride = await _get_ride_or_404(db, ride_id)
    if ride.creator_id != current_user.id:
        raise HTTPException(status_code=403, detail="Only the ride owner can update vehicle details.")

    if ride.status in {RideStatus.COMPLETED, RideStatus.CANCELLED}:
        raise HTTPException(status_code=400, detail="Cannot update completed or cancelled ride.")

    ride.vehicle_number = payload.vehicle_number.strip()
    ride.pickup_spot_note = payload.pickup_spot_note.strip()
    if ride.status in {RideStatus.OPEN, RideStatus.READY_TO_BOOK}:
        ride.status = RideStatus.BOOKED

    await db.commit()
    await _broadcast_ride_update(ride_id)

    updated = await _get_ride_or_404(db, ride_id)
    return ride_to_detail_out(updated, current_user)


@router.post("/{ride_id}/complete", response_model=CompleteRideResponse)
async def complete_ride(
    ride_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ride = await _get_ride_or_404(db, ride_id)
    if ride.creator_id != current_user.id:
        raise HTTPException(status_code=403, detail="Only the ride owner can complete the ride.")

    if ride.status in {RideStatus.COMPLETED, RideStatus.CANCELLED}:
        raise HTTPException(status_code=400, detail="Ride is already finished or cancelled.")

    checked_in = [p for p in ride.participants if p.status == ParticipantStatus.CHECKED_IN]
    for p in checked_in:
        p.user.completed_rides += 1

    # Revoke phone sharing on ride completion.
    for p in ride.participants:
        p.phone_shared = False

    ride.status = RideStatus.COMPLETED
    await db.commit()
    await _broadcast_ride_update(ride_id)
    await ws_manager.close_room(f"ride:{ride_id}")

    updated = await _get_ride_or_404(db, ride_id)
    divisor = max(1, len(checked_in))
    final_split = math.ceil(updated.estimated_total_fare / divisor)
    return CompleteRideResponse(
        ride=ride_to_detail_out(updated, current_user),
        final_per_person_fare=final_split,
        checked_in_participants=len(checked_in),
    )


@router.post("/{ride_id}/cancel", response_model=RideDetailOut)
async def cancel_ride(
    ride_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ride = await _get_ride_or_404(db, ride_id)
    if ride.creator_id != current_user.id:
        raise HTTPException(status_code=403, detail="Only the ride owner can cancel the ride.")

    if ride.status in {RideStatus.COMPLETED, RideStatus.CANCELLED}:
        raise HTTPException(status_code=400, detail="Ride is already completed or cancelled.")

    for p in ride.participants:
        p.phone_shared = False

    ride.status = RideStatus.CANCELLED
    await db.commit()
    await _broadcast_ride_update(ride_id)
    await ws_manager.close_room(f"ride:{ride_id}")

    updated = await _get_ride_or_404(db, ride_id)
    return ride_to_detail_out(updated, current_user)
