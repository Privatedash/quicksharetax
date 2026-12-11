from __future__ import annotations

import asyncio
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import AsyncSessionLocal, Base, engine
from app.models import Hub, HubCategory

PHASE_1_HUBS = [
    {
        "name": "Kozhikode Railway Station – Platform 1 Exit",
        "category": HubCategory.TRANSIT,
        "landmark_note": "Main front exit near auto stand",
    },
    {
        "name": "Kozhikode Railway Station – Platform 4 Exit",
        "category": HubCategory.TRANSIT,
        "landmark_note": "East side exit toward Link Road / Palayam",
    },
    {
        "name": "Kozhikode KSRTC Bus Stand (Mavoor Road)",
        "category": HubCategory.TRANSIT,
        "landmark_note": "Main terminal exit",
    },
    {
        "name": "Mananchira Square",
        "category": HubCategory.TRANSIT,
        "landmark_note": "Near Town Hall / LIC corner bus stop",
    },
    {
        "name": "Kozhikode Medical College Bus Stand",
        "category": HubCategory.TRANSIT,
        "landmark_note": "Main gate junction",
    },
    {
        "name": "Thondayad Bypass Junction",
        "category": HubCategory.TRANSIT,
        "landmark_note": "NH-66 bus stop toward Cyberpark/Palazhi",
    },
    {
        "name": "Palazhi Junction",
        "category": HubCategory.TRANSIT,
        "landmark_note": "Near HiLITE City entrance",
    },
    {
        "name": "UL CyberPark (Nellikode)",
        "category": HubCategory.WORKPLACE,
        "landmark_note": "Main security gate on NH-66 bypass",
    },
    {
        "name": "Govt. Cyberpark Kozhikode",
        "category": HubCategory.WORKPLACE,
        "landmark_note": "Main entrance gate",
    },
    {
        "name": "HiLITE Business Park / HiLITE City",
        "category": HubCategory.WORKPLACE,
        "landmark_note": "Tower 1 / Mall drop-off point",
    },
]


async def seed_hubs(session: AsyncSession) -> int:
    """Idempotently populate Phase 1 Kozhikode hubs. Returns count of newly inserted hubs."""
    result = await session.execute(select(Hub))
    existing_by_name = {hub.name: hub for hub in result.scalars().all()}

    inserted = 0
    for item in PHASE_1_HUBS:
        hub = existing_by_name.get(item["name"])
        if hub is None:
            session.add(
                Hub(
                    name=item["name"],
                    category=item["category"],
                    landmark_note=item["landmark_note"],
                    is_active=True,
                )
            )
            inserted += 1
        else:
            hub.category = item["category"]
            hub.landmark_note = item["landmark_note"]
            hub.is_active = True

    await session.commit()
    return inserted


async def init_and_seed() -> None:
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    async with AsyncSessionLocal() as session:
        count = await seed_hubs(session)
        print(f"Seeded Phase 1 Kozhikode hubs (inserted={count}, total={len(PHASE_1_HUBS)}).")


if __name__ == "__main__":
    asyncio.run(init_and_seed())

