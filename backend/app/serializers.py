from __future__ import annotations

import math
from typing import Optional

from app.models import (
    Message,
    ParticipantRole,
    ParticipantStatus,
    Ride,
    RideStatus,
    User,
)
from app.schemas import (
    HubOut,
    MessageOut,
    ParticipantOut,
    RideDetailOut,
    RideOut,
    UserMe,
    UserPublic,
)

ACTIVE_SEAT_STATUSES = {ParticipantStatus.APPROVED, ParticipantStatus.CHECKED_IN}
ACTIVE_RIDE_STATUSES = {RideStatus.OPEN, RideStatus.READY_TO_BOOK, RideStatus.BOOKED}


def user_to_public(user: User) -> UserPublic:
    return UserPublic(
        id=user.id,
        name=user.name,
        work_email_verified=user.work_email_verified,
        completed_rides=user.completed_rides,
    )


def user_to_me(user: User) -> UserMe:
    return UserMe(
        id=user.id,
        email=user.email,
        name=user.name,
        avatar_url=user.avatar_url,
        gender=user.gender,
        workplace_hub_id=user.workplace_hub_id,
        work_email_verified=user.work_email_verified,
        completed_rides=user.completed_rides,
        no_show_count=user.no_show_count,
        phone_whatsapp=user.phone_whatsapp,
        workplace_hub=HubOut.model_validate(user.workplace_hub)
        if user.workplace_hub
        else None,
        created_at=user.created_at,
    )


def compute_ride_metrics(ride: Ride) -> tuple[int, int, int]:
    active_participants = [
        p for p in ride.participants if p.status in ACTIVE_SEAT_STATUSES
    ]
    checked_in = [
        p for p in ride.participants if p.status == ParticipantStatus.CHECKED_IN
    ]
    if ride.status == RideStatus.COMPLETED and len(checked_in) > 0:
        divisor = len(checked_in)
    else:
        divisor = max(1, len(active_participants))
    seats_filled = len(active_participants)
    per_person_fare = math.ceil(ride.estimated_total_fare / divisor)
    return seats_filled, len(checked_in), per_person_fare


def is_chat_unlocked(ride: Ride, viewer: Optional[User]) -> bool:
    if viewer is None:
        return False
    for p in ride.participants:
        if p.user_id == viewer.id and (
            p.role == ParticipantRole.OWNER or p.status in ACTIVE_SEAT_STATUSES
        ):
            return True
    return False


def ride_to_out(ride: Ride, viewer: Optional[User]) -> RideOut:
    seats_filled, checked_in_count, per_person_fare = compute_ride_metrics(ride)
    my_participant = (
        next((p for p in ride.participants if viewer and p.user_id == viewer.id), None)
        if viewer
        else None
    )
    unlocked = is_chat_unlocked(ride, viewer)

    return RideOut(
        id=ride.id,
        creator_id=ride.creator_id,
        origin_hub_id=ride.origin_hub_id,
        destination_hub_id=ride.destination_hub_id,
        departure_time=ride.departure_time,
        train_or_bus_note=ride.train_or_bus_note,
        vehicle_type=ride.vehicle_type,
        total_seats=ride.total_seats,
        estimated_total_fare=ride.estimated_total_fare,
        gender_preference=ride.gender_preference,
        status=ride.status,
        vehicle_number=ride.vehicle_number if unlocked else None,
        pickup_spot_note=ride.pickup_spot_note if unlocked else None,
        created_at=ride.created_at,
        origin_hub=HubOut.model_validate(ride.origin_hub),
        destination_hub=HubOut.model_validate(ride.destination_hub),
        creator=user_to_public(ride.creator),
        seats_filled=seats_filled,
        checked_in_count=checked_in_count,
        per_person_fare=per_person_fare,
        my_status=my_participant.status if my_participant else None,
        my_role=my_participant.role if my_participant else None,
    )


def ride_to_detail_out(ride: Ride, viewer: Optional[User]) -> RideDetailOut:
    base = ride_to_out(ride, viewer)
    unlocked = is_chat_unlocked(ride, viewer)
    is_owner = viewer is not None and viewer.id == ride.creator_id
    ride_active = ride.status in ACTIVE_RIDE_STATUSES

    visible_participants: list[ParticipantOut] = []
    for p in ride.participants:
        is_self = viewer is not None and p.user_id == viewer.id

        # Non-participants / pending / declined / no-show viewers never see other riders.
        if not unlocked and not is_self:
            continue

        # Approved co-riders only see active group members (not pending/declined/no-show others).
        if not is_owner and p.status not in ACTIVE_SEAT_STATUSES and not is_self:
            continue

        # Phone numbers stay hidden unless:
        # 1) The ride is still active (not COMPLETED/CANCELLED),
        # 2) The viewer is an approved/owner participant on the ride, AND
        # 3) The target participant explicitly clicked Share Number (phone_shared=True).
        can_see_shared_phone = (
            ride_active
            and unlocked
            and p.phone_shared
            and (p.role == ParticipantRole.OWNER or p.status in ACTIVE_SEAT_STATUSES)
        )

        visible_participants.append(
            ParticipantOut(
                id=p.id,
                ride_id=p.ride_id,
                user_id=p.user_id,
                role=p.role,
                status=p.status,
                updated_at=p.updated_at,
                user=user_to_public(p.user),
                phone_shared=bool(p.phone_shared and ride_active),
                shared_phone=p.user.phone_whatsapp if can_see_shared_phone else None,
            )
        )

    return RideDetailOut(
        **base.model_dump(),
        participants=visible_participants,
        chat_unlocked=unlocked,
    )


def message_to_out(msg: Message) -> MessageOut:
    return MessageOut(
        id=msg.id,
        channel_type=msg.channel_type,
        corridor_key=msg.corridor_key,
        ride_id=msg.ride_id,
        sender_id=msg.sender_id,
        content=msg.content,
        created_at=msg.created_at,
        sender=user_to_public(msg.sender),
    )
