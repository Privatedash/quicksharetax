from __future__ import annotations

from datetime import datetime
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator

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


class HubOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    category: HubCategory
    landmark_note: str
    is_active: bool


class UserPublic(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    avatar_url: Optional[str] = None
    gender: Gender
    workplace_hub_id: Optional[int] = None
    work_email_verified: bool
    completed_rides: int
    no_show_count: int
    # Populated ONLY when requester shares an APPROVED/CHECKED_IN ride with this user (or is self)
    phone_whatsapp: Optional[str] = None


class UserMe(UserPublic):
    email: str
    workplace_hub: Optional[HubOut] = None
    created_at: datetime


class UserProfileUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=150)
    gender: Optional[Gender] = None
    phone_whatsapp: Optional[str] = Field(default=None, max_length=32)
    workplace_hub_id: Optional[int] = None
    work_email_verified: Optional[bool] = None


class GoogleAuthRequest(BaseModel):
    id_token: str = Field(min_length=10)


class DevLoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=255)
    name: str = Field(min_length=1, max_length=150)
    gender: Gender = Gender.UNSPECIFIED
    phone_whatsapp: Optional[str] = Field(default=None, max_length=32)
    workplace_hub_id: Optional[int] = None
    work_email_verified: bool = False


class AuthResponse(BaseModel):
    user: UserMe
    ws_token: str


class RideCreate(BaseModel):
    origin_hub_id: int
    destination_hub_id: int
    departure_time: datetime
    train_or_bus_note: Optional[str] = Field(default=None, max_length=200)
    vehicle_type: VehicleType
    estimated_total_fare: int = Field(gt=0, le=50000)
    gender_preference: GenderPreference = GenderPreference.ANY
    phone_whatsapp: Optional[str] = Field(default=None, max_length=32)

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
    updated_at: datetime
    user: UserPublic


class RideOut(BaseModel):
    id: int
    creator_id: int
    origin_hub_id: int
    destination_hub_id: int
    departure_time: datetime
    train_or_bus_note: Optional[str] = None
    vehicle_type: VehicleType
    total_seats: int
    estimated_total_fare: int
    gender_preference: GenderPreference
    status: RideStatus
    vehicle_number: Optional[str] = None
    pickup_spot_note: Optional[str] = None
    created_at: datetime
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
    created_at: datetime
    sender: UserPublic

