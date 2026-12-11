from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import (
    clear_session_cookie,
    create_session_token,
    get_current_user,
    set_session_cookie,
    verify_google_token,
)
from app.config import settings
from app.database import get_db
from app.models import Hub, User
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
    response: Response,
    db: AsyncSession = Depends(get_db),
):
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

    token = create_session_token(user.id)
    set_session_cookie(response, token)
    return AuthResponse(user=user_to_me(user), ws_token=token)


@router.post("/dev-login", response_model=AuthResponse)
async def dev_login(
    payload: DevLoginRequest,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    if not settings.DEV_LOGIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="DEV_LOGIN is disabled",
        )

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

    token = create_session_token(user.id)
    set_session_cookie(response, token)
    return AuthResponse(user=user_to_me(user), ws_token=token)


@router.post("/logout")
async def logout(response: Response):
    clear_session_cookie(response)
    return {"ok": True}


@router.get("/me", response_model=UserMe)
async def get_me(current_user: User = Depends(get_current_user)):
    return user_to_me(current_user)


@router.get("/ws-token")
async def get_ws_token(current_user: User = Depends(get_current_user)):
    return {"ws_token": create_session_token(current_user.id, expires_minutes=60 * 12)}


@router.patch("/me", response_model=UserMe)
async def update_me(
    payload: UserProfileUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if payload.name is not None:
        current_user.name = payload.name.strip()
    if payload.gender is not None:
        current_user.gender = payload.gender
    if payload.phone_whatsapp is not None:
        cleaned = payload.phone_whatsapp.strip()
        current_user.phone_whatsapp = cleaned or None
    if payload.workplace_hub_id is not None:
        hub_res = await db.execute(
            select(Hub).where(Hub.id == payload.workplace_hub_id, Hub.is_active == True)
        )
        if hub_res.scalar_one_or_none() is None:
            raise HTTPException(status_code=404, detail="Workplace hub not found")
        current_user.workplace_hub_id = payload.workplace_hub_id
    if payload.work_email_verified is not None:
        current_user.work_email_verified = payload.work_email_verified

    await db.commit()
    await db.refresh(current_user)
    return user_to_me(current_user)

