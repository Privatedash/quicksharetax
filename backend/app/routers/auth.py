from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import (
    clear_session_cookie,
    create_session_token,
    create_ws_token,
    get_current_user,
    set_session_cookie,
    verify_google_token,
)
from app.config import settings
from app.database import get_db
from app.models import (
    GenderPreference,
    Hub,
    ParticipantRole,
    ParticipantStatus,
    Ride,
    RideParticipant,
    RideStatus,
    User,
)
from app.rate_limit import auth_limiter, client_ip
from app.schemas import (
    AuthResponse,
    DevLoginRequest,
    GoogleAuthRequest,
    UserMe,
    UserProfileUpdate,
)
from app.serializers import user_to_me

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/google", response_model=AuthResponse)
async def google_login(
    payload: GoogleAuthRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    await auth_limiter.check(f"google:{client_ip(request)}")
    idinfo = verify_google_token(payload.id_token)
    email = idinfo["email"].lower().strip()
    name = idinfo.get("name") or email.split("@")[0]
    avatar_url = idinfo.get("picture")

    result = await db.execute(select(User).where(User.email == email))
    user = result.scalar_one_or_none()
    if user is None:
        user = User(email=email, name=name, avatar_url=avatar_url)
        db.add(user)
    else:
        if not user.name:
            user.name = name
        if avatar_url:
            user.avatar_url = avatar_url

    await db.commit()
    await db.refresh(user)

    session_token = create_session_token(user.id)
    set_session_cookie(response, session_token)
    return AuthResponse(user=user_to_me(user), ws_token=create_ws_token(user.id))


@router.post("/dev-login", response_model=AuthResponse)
async def dev_login(
    payload: DevLoginRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    if not settings.DEV_LOGIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="DEV_LOGIN is disabled",
        )

    await auth_limiter.check(f"dev:{client_ip(request)}")
    email = payload.email.lower().strip()
    result = await db.execute(select(User).where(User.email == email))
    user = result.scalar_one_or_none()
    if user is None:
        user = User(
            email=email,
            name=payload.name.strip(),
            gender=payload.gender,
            phone_whatsapp=payload.phone_whatsapp,
            workplace_hub_id=payload.workplace_hub_id,
            work_email_verified=payload.work_email_verified,
        )
        db.add(user)
    else:
        user.name = payload.name.strip()
        if payload.gender:
            user.gender = payload.gender
        if payload.phone_whatsapp is not None:
            user.phone_whatsapp = payload.phone_whatsapp
        if payload.workplace_hub_id is not None:
            user.workplace_hub_id = payload.workplace_hub_id
        if payload.work_email_verified:
            user.work_email_verified = True

    await db.commit()
    await db.refresh(user)

    session_token = create_session_token(user.id)
    set_session_cookie(response, session_token)
    return AuthResponse(user=user_to_me(user), ws_token=create_ws_token(user.id))


@router.post("/logout")
async def logout(response: Response):
    clear_session_cookie(response)
    return {"ok": True}


@router.get("/me", response_model=UserMe)
async def get_me(current_user: User = Depends(get_current_user)):
    return user_to_me(current_user)


@router.get("/ws-token")
async def get_ws_token(current_user: User = Depends(get_current_user)):
    return {"ws_token": create_ws_token(current_user.id)}


@router.patch("/me", response_model=UserMe)
async def update_me(
    payload: UserProfileUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if payload.name is not None:
        current_user.name = payload.name.strip()

    if payload.gender is not None and payload.gender != current_user.gender:
        active_women_ride = await db.execute(
            select(RideParticipant.id)
            .join(Ride, Ride.id == RideParticipant.ride_id)
            .where(
                RideParticipant.user_id == current_user.id,
                Ride.gender_preference == GenderPreference.WOMEN_ONLY,
                Ride.status.in_(
                    [RideStatus.OPEN, RideStatus.READY_TO_BOOK, RideStatus.BOOKED]
                ),
                (
                    (RideParticipant.role == ParticipantRole.OWNER)
                    | (
                        RideParticipant.status.in_(
                            [
                                ParticipantStatus.REQUESTED,
                                ParticipantStatus.APPROVED,
                                ParticipantStatus.CHECKED_IN,
                            ]
                        )
                    )
                ),
            )
            .limit(1)
        )
        if active_women_ride.scalar_one_or_none() is not None:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Cannot change gender while participating in an active Women-Only ride.",
            )
        current_user.gender = payload.gender

    if "phone_whatsapp" in payload.model_fields_set:
        current_user.phone_whatsapp = payload.phone_whatsapp
        if payload.phone_whatsapp is None:
            await db.execute(
                update(RideParticipant)
                .where(RideParticipant.user_id == current_user.id)
                .values(phone_shared=False)
            )

    if "workplace_hub_id" in payload.model_fields_set:
        if payload.workplace_hub_id is None:
            current_user.workplace_hub_id = None
        else:
            hub_res = await db.execute(
                select(Hub).where(
                    Hub.id == payload.workplace_hub_id, Hub.is_active == True
                )
            )
            if hub_res.scalar_one_or_none() is None:
                raise HTTPException(status_code=404, detail="Workplace hub not found")
            current_user.workplace_hub_id = payload.workplace_hub_id

    await db.commit()
    await db.refresh(current_user)
    return user_to_me(current_user)


@router.delete("/me")
async def delete_me(
    response: Response,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await db.delete(current_user)
    await db.commit()
    clear_session_cookie(response)
    return {"ok": True}
