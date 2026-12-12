from __future__ import annotations

import enum
from datetime import datetime
from typing import Optional

from sqlalchemy import (
    Boolean,
    DateTime,
    Enum,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


class Gender(str, enum.Enum):
    MALE = "MALE"
    FEMALE = "FEMALE"
    OTHER = "OTHER"
    UNSPECIFIED = "UNSPECIFIED"


class HubCategory(str, enum.Enum):
    TRANSIT = "TRANSIT"
    WORKPLACE = "WORKPLACE"


class VehicleType(str, enum.Enum):
    AUTO_3 = "AUTO_3"
    CAB_4 = "CAB_4"


class GenderPreference(str, enum.Enum):
    ANY = "ANY"
    WOMEN_ONLY = "WOMEN_ONLY"


class RideStatus(str, enum.Enum):
    OPEN = "OPEN"
    READY_TO_BOOK = "READY_TO_BOOK"
    BOOKED = "BOOKED"
    COMPLETED = "COMPLETED"
    CANCELLED = "CANCELLED"


class ParticipantRole(str, enum.Enum):
    OWNER = "OWNER"
    RIDER = "RIDER"


class ParticipantStatus(str, enum.Enum):
    REQUESTED = "REQUESTED"
    APPROVED = "APPROVED"
    DECLINED = "DECLINED"
    CHECKED_IN = "CHECKED_IN"
    NO_SHOW = "NO_SHOW"


class ChannelType(str, enum.Enum):
    CORRIDOR = "CORRIDOR"
    RIDE = "RIDE"


class Hub(Base):
    __tablename__ = "hubs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(200), unique=True, nullable=False)
    category: Mapped[HubCategory] = mapped_column(Enum(HubCategory), nullable=False)
    landmark_note: Mapped[str] = mapped_column(String(300), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    avatar_url: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    gender: Mapped[Gender] = mapped_column(
        Enum(Gender), default=Gender.UNSPECIFIED, nullable=False
    )
    phone_whatsapp: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    workplace_hub_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("hubs.id", ondelete="SET NULL"), nullable=True
    )
    work_email_verified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    completed_rides: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    no_show_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    workplace_hub: Mapped[Optional[Hub]] = relationship("Hub", lazy="selectin")


class Ride(Base):
    __tablename__ = "rides"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    creator_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    origin_hub_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("hubs.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    destination_hub_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("hubs.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    departure_time: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, index=True
    )
    train_or_bus_note: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    vehicle_type: Mapped[VehicleType] = mapped_column(Enum(VehicleType), nullable=False)
    total_seats: Mapped[int] = mapped_column(Integer, nullable=False)
    estimated_total_fare: Mapped[int] = mapped_column(Integer, nullable=False)
    gender_preference: Mapped[GenderPreference] = mapped_column(
        Enum(GenderPreference), default=GenderPreference.ANY, nullable=False
    )
    status: Mapped[RideStatus] = mapped_column(
        Enum(RideStatus), default=RideStatus.OPEN, nullable=False, index=True
    )
    vehicle_number: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    pickup_spot_note: Mapped[Optional[str]] = mapped_column(String(300), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    creator: Mapped[User] = relationship("User", foreign_keys=[creator_id], lazy="selectin")
    origin_hub: Mapped[Hub] = relationship("Hub", foreign_keys=[origin_hub_id], lazy="selectin")
    destination_hub: Mapped[Hub] = relationship(
        "Hub", foreign_keys=[destination_hub_id], lazy="selectin"
    )
    participants: Mapped[list[RideParticipant]] = relationship(
        "RideParticipant",
        back_populates="ride",
        cascade="all, delete-orphan",
        lazy="selectin",
    )


class RideParticipant(Base):
    __tablename__ = "ride_participants"
    __table_args__ = (UniqueConstraint("ride_id", "user_id", name="uq_ride_user"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    ride_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("rides.id", ondelete="CASCADE"), nullable=False, index=True
    )
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    role: Mapped[ParticipantRole] = mapped_column(Enum(ParticipantRole), nullable=False)
    status: Mapped[ParticipantStatus] = mapped_column(Enum(ParticipantStatus), nullable=False)
    phone_shared: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    ride: Mapped[Ride] = relationship("Ride", back_populates="participants")
    user: Mapped[User] = relationship("User", lazy="selectin")


class Message(Base):
    __tablename__ = "messages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    channel_type: Mapped[ChannelType] = mapped_column(Enum(ChannelType), nullable=False)
    corridor_key: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True)
    ride_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("rides.id", ondelete="CASCADE"), nullable=True, index=True
    )
    sender_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    content: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    sender: Mapped[User] = relationship("User", lazy="selectin")

