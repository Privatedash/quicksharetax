from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Annotated, Optional

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, field_validator


def ensure_utc(dt: datetime) -> datetime:
    """Normalize naive or offset-aware datetimes to timezone-aware UTC."""
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


UTCDateTime = Annotated[datetime, AfterValidator(ensure_utc)]

from app.models import (
    ChannelType,
    Gender,
    GenderPreference,
    HubCategory,
    ParticipantRole,
    ParticipantStatus,
    RideStatus,
    VehicleType,
)

_PHONE_CLEAN_RE = re.compile(r"[\s\-().]+")
_PHONE_VALID_RE = re.compile(r"^\+?[0-9]{10,15}$")


def normalize_phone_number(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    cleaned = _PHONE_CLEAN_RE.sub("", value.strip())
    if not cleaned:
        return None
    if not _PHONE_VALID_RE.match(cleaned):
        raise ValueError("Enter a valid phone number (10 to 15 digits, optional leading +).")
    return cleaned


class HubOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    category: HubCategory
    landmark_note: str
    is_active: bool


class UserPublic(BaseModel):
    """Minimal public commuter identity: only display name & coarse platform stats."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    work_email_verified: bool
    completed_rides: int


class UserMe(UserPublic):
    """Private authenticated user profile (never exposed to other users)."""

    email: str
    avatar_url: Optional[str] = None
    gender: Gender
    phone_whatsapp: Optional[str] = None
    workplace_hub_id: Optional[int] = None
    workplace_hub: Optional[HubOut] = None
    no_show_count: int
    created_at: UTCDateTime


class UserProfileUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=150)
    gender: Optional[Gender] = None
    phone_whatsapp: Optional[str] = Field(default=None, max_length=32)
    workplace_hub_id: Optional[int] = None

    @field_validator("phone_whatsapp")
    @classmethod
    def valid_phone(cls, v: Optional[str]) -> Optional[str]:
        return normalize_phone_number(v)


class GoogleAuthRequest(BaseModel):
    id_token: str = Field(min_length=10)


class DevLoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=255)
    name: str = Field(min_length=1, max_length=150)
    gender: Gender = Gender.UNSPECIFIED
    phone_whatsapp: Optional[str] = Field(default=None, max_length=32)
    workplace_hub_id: Optional[int] = None
    work_email_verified: bool = False

    @field_validator("phone_whatsapp")
    @classmethod
    def valid_phone(cls, v: Optional[str]) -> Optional[str]:
        return normalize_phone_number(v)


class AuthResponse(BaseModel):
    user: UserMe
    ws_token: str


class RideCreate(BaseModel):
    origin_hub_id: int
    destination_hub_id: int
    departure_time: UTCDateTime
    train_or_bus_note: Optional[str] = Field(default=None, max_length=200)
    vehicle_type: VehicleType
    estimated_total_fare: int = Field(gt=0, le=10000)
    gender_preference: GenderPreference = GenderPreference.ANY

    @field_validator("destination_hub_id")
    @classmethod
    def hubs_must_differ(cls, v: int, info):
        origin = info.data.get("origin_hub_id")
        if origin is not None and v == origin:
            raise ValueError("Origin and destination hubs must be different")
        return v


class ParticipantRespond(BaseModel):
    action: str  # "APPROVE" | "DECLINE"

    @field_validator("action")
    @classmethod
    def valid_action(cls, v: str) -> str:
        upper = v.upper()
        if upper not in {"APPROVE", "DECLINE"}:
            raise ValueError("Action must be APPROVE or DECLINE")
        return upper


class ShareNumberRequest(BaseModel):
    share: bool = True
    phone_whatsapp: Optional[str] = Field(default=None, max_length=32)

    @field_validator("phone_whatsapp")
    @classmethod
    def valid_phone(cls, v: Optional[str]) -> Optional[str]:
        return normalize_phone_number(v)


class BookRideRequest(BaseModel):
    vehicle_number: Optional[str] = Field(default=None, max_length=64)
    pickup_spot_note: Optional[str] = Field(default=None, max_length=300)


class BookingDetailsUpdate(BaseModel):
    vehicle_number: str = Field(min_length=2, max_length=64)
    pickup_spot_note: str = Field(min_length=2, max_length=300)


class ParticipantOut(BaseModel):
    id: int
    ride_id: int
    user_id: int
    role: ParticipantRole
    status: ParticipantStatus
    updated_at: UTCDateTime
    user: UserPublic
    phone_shared: bool = False
    shared_phone: Optional[str] = None


class RideOut(BaseModel):
    id: int
    creator_id: int
    origin_hub_id: int
    destination_hub_id: int
    departure_time: UTCDateTime
    train_or_bus_note: Optional[str] = None
    vehicle_type: VehicleType
    total_seats: int
    estimated_total_fare: int
    gender_preference: GenderPreference
    status: RideStatus
    vehicle_number: Optional[str] = None
    pickup_spot_note: Optional[str] = None
    created_at: UTCDateTime
    origin_hub: HubOut
    destination_hub: HubOut
    creator: UserPublic
    seats_filled: int
    checked_in_count: int
    per_person_fare: int
    my_status: Optional[ParticipantStatus] = None
    my_role: Optional[ParticipantRole] = None


class RideDetailOut(RideOut):
    participants: list[ParticipantOut]
    chat_unlocked: bool


class CompleteRideResponse(BaseModel):
    ride: RideDetailOut
    final_per_person_fare: int
    checked_in_participants: int


class MessageCreate(BaseModel):
    content: str = Field(min_length=1, max_length=1000)


class MessageOut(BaseModel):
    id: int
    channel_type: ChannelType
    corridor_key: Optional[str] = None
    ride_id: Optional[int] = None
    sender_id: int
    content: str
    created_at: UTCDateTime
    sender: UserPublic
