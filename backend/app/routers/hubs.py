from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import Hub
from app.schemas import HubOut

router = APIRouter(prefix="/api/hubs", tags=["hubs"])


@router.get("", response_model=list[HubOut])
async def list_hubs(db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(Hub).where(Hub.is_active == True).order_by(Hub.id.asc()))
    return [HubOut.model_validate(h) for h in result.scalars().all()]

