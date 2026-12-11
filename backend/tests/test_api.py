from __future__ import annotations

import os
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
import sys

import pytest
from fastapi.testclient import TestClient

_TEST_DB = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_TEST_DB.close()
os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{_TEST_DB.name}"

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.main import app


@pytest.fixture(autouse=True)
def reset_db(tmp_path, monkeypatch):
    # Use an isolated SQLite file per test via overwriting database engine URL?
    # Since engine is created at import time, we use a clean fresh file in tests or reset tables.
    import asyncio
    from app.database import AsyncSessionLocal, Base, engine
    from seed import seed_hubs

    async def _reset():
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.drop_all)
            await conn.run_sync(Base.metadata.create_all)
        async with AsyncSessionLocal() as session:
            await seed_hubs(session)

    asyncio.run(_reset())
    yield


def test_seed_hubs_exact_10():
    with TestClient(app) as client:
        res = client.get("/api/hubs")
        assert res.status_code == 200
        hubs = res.json()
        assert len(hubs) == 10
        names = [h["name"] for h in hubs]
        assert "Kozhikode Railway Station – Platform 1 Exit" in names
        assert "UL CyberPark (Nellikode)" in names
        assert "HiLITE Business Park / HiLITE City" in names


def test_full_ride_state_machine_and_privacy():
    with TestClient(app) as owner_client, TestClient(app) as rider_client, TestClient(app) as stranger_client:
        # 1. Dev login owner & rider
        r1 = owner_client.post(
            "/api/auth/dev-login",
            json={
                "email": "aisha@cyberpark.in",
                "name": "Aisha K",
                "gender": "FEMALE",
                "phone_whatsapp": "+919876543210",
                "work_email_verified": True,
            },
        )
        assert r1.status_code == 200
        owner_id = r1.json()["user"]["id"]

        r2 = rider_client.post(
            "/api/auth/dev-login",
            json={
                "email": "meera@ulcyberpark.in",
                "name": "Meera Nair",
                "gender": "FEMALE",
                "phone_whatsapp": "+919123456789",
            },
        )
        assert r2.status_code == 200
        rider_id = r2.json()["user"]["id"]

        r3 = stranger_client.post(
            "/api/auth/dev-login",
            json={"email": "rahul@example.com", "name": "Rahul", "gender": "MALE"},
        )
        assert r3.status_code == 200

        hubs = owner_client.get("/api/hubs").json()
        plat1 = hubs[0]["id"]
        ul_cyber = hubs[7]["id"]

        # 2. Create Women-Only Auto ride
        dep = (datetime.now(timezone.utc) + timedelta(minutes=30)).isoformat()
        create_res = owner_client.post(
            "/api/rides",
            json={
                "origin_hub_id": plat1,
                "destination_hub_id": ul_cyber,
                "departure_time": dep,
                "train_or_bus_note": "Morning train from Vadakara",
                "vehicle_type": "AUTO_3",
                "estimated_total_fare": 250,
                "gender_preference": "WOMEN_ONLY",
            },
        )
        assert create_res.status_code == 201
        ride = create_res.json()
        ride_id = ride["id"]
        assert ride["total_seats"] == 3
        assert ride["seats_filled"] == 1
        assert ride["per_person_fare"] == 250
        assert ride["participants"][0]["role"] == "OWNER"
        assert ride["participants"][0]["status"] == "CHECKED_IN"

        # 3. Stranger (MALE) blocked from Women-Only ride & cannot see WhatsApp
        public_detail = stranger_client.get(f"/api/rides/{ride_id}").json()
        assert public_detail["creator"]["phone_whatsapp"] is None
        assert public_detail["chat_unlocked"] is False
        req_male = stranger_client.post(f"/api/rides/{ride_id}/request")
        assert req_male.status_code == 403

        # 4. Female rider requests seat; chat still locked and WhatsApp still hidden
        req_res = rider_client.post(f"/api/rides/{ride_id}/request")
        assert req_res.status_code == 200
        assert req_res.json()["my_status"] == "REQUESTED"
        assert req_res.json()["creator"]["phone_whatsapp"] is None
        assert rider_client.get(f"/api/messages/ride/{ride_id}").status_code == 403

        # 5. Owner approves rider -> fare splits 250/2 = 125, WhatsApp & chat unlock
        app_res = owner_client.post(
            f"/api/rides/{ride_id}/participants/{rider_id}/respond",
            json={"action": "APPROVE"},
        )
        assert app_res.status_code == 200
        assert app_res.json()["seats_filled"] == 2
        assert app_res.json()["per_person_fare"] == 125

        rider_detail = rider_client.get(f"/api/rides/{ride_id}").json()
        assert rider_detail["chat_unlocked"] is True
        assert rider_detail["creator"]["phone_whatsapp"] == "+919876543210"

        # 6. Private Ride chat works now
        chat_post = rider_client.post(
            f"/api/messages/ride/{ride_id}",
            json={"content": "Reaching Platform 1 exit in 2 mins!"},
        )
        assert chat_post.status_code == 201
        chat_list = owner_client.get(f"/api/messages/ride/{ride_id}").json()
        assert len(chat_list) == 1
        assert chat_list[0]["content"] == "Reaching Platform 1 exit in 2 mins!"

        # 7. Rider checks in ("I'm at Pickup") -> transitions OPEN -> READY_TO_BOOK
        chk_res = rider_client.post(f"/api/rides/{ride_id}/checkin")
        assert chk_res.status_code == 200
        assert chk_res.json()["my_status"] == "CHECKED_IN"
        assert chk_res.json()["status"] == "READY_TO_BOOK"

        # 8. Owner clicks "Everyone Here — Book Cab" & saves vehicle/pickup spot
        book_res = owner_client.post(
            f"/api/rides/{ride_id}/book",
            json={
                "vehicle_number": "KL-11-XX-1234",
                "pickup_spot_note": "Auto parked near Platform 1 prepaid counter",
            },
        )
        assert book_res.status_code == 200
        assert book_res.json()["status"] == "BOOKED"
        assert book_res.json()["vehicle_number"] == "KL-11-XX-1234"

        # 9. Complete Ride -> increments completed_rides for both CHECKED_IN users
        comp_res = owner_client.post(f"/api/rides/{ride_id}/complete")
        assert comp_res.status_code == 200
        comp = comp_res.json()
        assert comp["ride"]["status"] == "COMPLETED"
        assert comp["final_per_person_fare"] == 125
        assert comp["checked_in_participants"] == 2

        me_owner = owner_client.get("/api/auth/me").json()
        me_rider = rider_client.get("/api/auth/me").json()
        assert me_owner["completed_rides"] == 1
        assert me_rider["completed_rides"] == 1


def test_corridor_websocket_and_time_filters():
    with TestClient(app) as client:
        login = client.post(
            "/api/auth/dev-login",
            json={"email": "commuter@kozhikode.in", "name": "Dev Commuter"},
        )
        assert login.status_code == 200
        ws_token = login.json()["ws_token"]

        hubs = client.get("/api/hubs").json()
        h1, h8 = hubs[0]["id"], hubs[7]["id"]

        # WebSocket corridor chat
        with client.websocket_connect(f"/ws/corridor/{h1}/{h8}?token={ws_token}") as ws:
            ws.send_json({"content": "3 of us at Plat. 1 waiting for 1 more to UL CyberPark"})
            msg = ws.receive_json()
            assert msg["type"] == "chat_message"
            assert msg["message"]["content"] == "3 of us at Plat. 1 waiting for 1 more to UL CyberPark"

        history = client.get(f"/api/messages/corridor/{h1}/{h8}").json()
        assert len(history) == 1

        # Create ride at 8:30 AM IST (03:00 UTC) and 5:30 PM IST (12:00 UTC)
        today = datetime.now(timezone.utc).date() + timedelta(days=1)
        morning_utc = datetime(today.year, today.month, today.day, 3, 0, tzinfo=timezone.utc)
        evening_utc = datetime(today.year, today.month, today.day, 12, 0, tzinfo=timezone.utc)

        client.post(
            "/api/rides",
            json={
                "origin_hub_id": h1,
                "destination_hub_id": h8,
                "departure_time": morning_utc.isoformat(),
                "vehicle_type": "CAB_4",
                "estimated_total_fare": 320,
            },
        )
        client.post(
            "/api/rides",
            json={
                "origin_hub_id": h1,
                "destination_hub_id": h8,
                "departure_time": evening_utc.isoformat(),
                "vehicle_type": "AUTO_3",
                "estimated_total_fare": 240,
            },
        )

        morning_list = client.get("/api/rides?time_window=morning_rush").json()
        assert len(morning_list) == 1
        assert morning_list[0]["total_seats"] == 4

        evening_list = client.get("/api/rides?time_window=evening_rush").json()
        assert len(evening_list) == 1
        assert evening_list[0]["total_seats"] == 3


def test_ride_discovery_unlists_full_booked_and_past_rides():
    import asyncio
    from sqlalchemy import update
    from app.database import AsyncSessionLocal
    from app.models import Ride

    with (
        TestClient(app) as owner_client,
        TestClient(app) as rider1_client,
        TestClient(app) as rider2_client,
        TestClient(app) as browser_client,
    ):
        owner = owner_client.post(
            "/api/auth/dev-login",
            json={"email": "owner@kozhikode.in", "name": "Owner"},
        ).json()["user"]
        r1 = rider1_client.post(
            "/api/auth/dev-login",
            json={"email": "r1@kozhikode.in", "name": "Rider 1"},
        ).json()["user"]
        r2 = rider2_client.post(
            "/api/auth/dev-login",
            json={"email": "r2@kozhikode.in", "name": "Rider 2"},
        ).json()["user"]
        browser_client.post(
            "/api/auth/dev-login",
            json={"email": "searcher@kozhikode.in", "name": "Searcher"},
        )

        hubs = owner_client.get("/api/hubs").json()
        h1, h8 = hubs[0]["id"], hubs[7]["id"]

        # 1. Reject creating a ride in the past
        past_dep = (datetime.now(timezone.utc) - timedelta(minutes=10)).isoformat()
        bad_create = owner_client.post(
            "/api/rides",
            json={
                "origin_hub_id": h1,
                "destination_hub_id": h8,
                "departure_time": past_dep,
                "vehicle_type": "AUTO_3",
                "estimated_total_fare": 210,
            },
        )
        assert bad_create.status_code == 400

        # Create two future AUTO_3 rides (3 seats total, 1 taken by owner)
        future_dep = (datetime.now(timezone.utc) + timedelta(minutes=45)).isoformat()
        ride_full_id = owner_client.post(
            "/api/rides",
            json={
                "origin_hub_id": h1,
                "destination_hub_id": h8,
                "departure_time": future_dep,
                "vehicle_type": "AUTO_3",
                "estimated_total_fare": 240,
            },
        ).json()["id"]
        ride_booked_id = owner_client.post(
            "/api/rides",
            json={
                "origin_hub_id": h1,
                "destination_hub_id": h8,
                "departure_time": future_dep,
                "vehicle_type": "AUTO_3",
                "estimated_total_fare": 240,
            },
        ).json()["id"]
        ride_past_id = owner_client.post(
            "/api/rides",
            json={
                "origin_hub_id": h1,
                "destination_hub_id": h8,
                "departure_time": future_dep,
                "vehicle_type": "AUTO_3",
                "estimated_total_fare": 240,
            },
        ).json()["id"]

        # Initially all 3 rides are listed publicly
        listed_ids = {r["id"] for r in browser_client.get("/api/rides").json()}
        assert listed_ids == {ride_full_id, ride_booked_id, ride_past_id}

        # 2. Fill all 3 seats on ride_full_id -> disappears from public list
        assert rider1_client.post(f"/api/rides/{ride_full_id}/request").status_code == 200
        assert rider2_client.post(f"/api/rides/{ride_full_id}/request").status_code == 200
        assert (
            owner_client.post(
                f"/api/rides/{ride_full_id}/participants/{r1['id']}/respond",
                json={"action": "APPROVE"},
            ).status_code
            == 200
        )
        assert (
            owner_client.post(
                f"/api/rides/{ride_full_id}/participants/{r2['id']}/respond",
                json={"action": "APPROVE"},
            ).status_code
            == 200
        )

        # 3. Start/book ride_booked_id -> disappears from public list even with open seats
        assert owner_client.post(f"/api/rides/{ride_booked_id}/book").status_code == 200

        # 4. Move ride_past_id departure_time into the past -> disappears from public list
        async def _backdate_ride():
            async with AsyncSessionLocal() as session:
                await session.execute(
                    update(Ride)
                    .where(Ride.id == ride_past_id)
                    .values(departure_time=datetime.now(timezone.utc) - timedelta(minutes=5))
                )
                await session.commit()

        asyncio.run(_backdate_ride())

        # Public listing should now be empty
        assert browser_client.get("/api/rides").json() == []

        # New member cannot request seat on past-departure ride via direct link
        late_req = browser_client.post(f"/api/rides/{ride_past_id}/request")
        assert late_req.status_code == 400

        # Owner still sees all 3 in "My Rides" and can manually complete past ride
        my_ids = {r["id"] for r in owner_client.get("/api/rides?mine=true").json()}
        assert my_ids == {ride_full_id, ride_booked_id, ride_past_id}
        comp = owner_client.post(f"/api/rides/{ride_past_id}/complete")
        assert comp.status_code == 200
        assert comp.json()["ride"]["status"] == "COMPLETED"
        assert owner["id"] == owner_client.get("/api/auth/me").json()["id"]


def test_normalize_database_url_for_managed_postgres():
    from app.database import _normalize_database_url

    url, args = _normalize_database_url(
        "postgres://user:pass@ep-cool-host.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require"
    )
    assert url == "postgresql+asyncpg://user:pass@ep-cool-host.ap-southeast-1.aws.neon.tech/neondb"
    assert args == {"ssl": "require"}

    sb_url, sb_args = _normalize_database_url(
        "postgresql://postgres.ref:pw@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?sslmode=verify-full&pgbouncer=true"
    )
    assert sb_url == "postgresql+asyncpg://postgres.ref:pw@aws-0-ap-south-1.pooler.supabase.com:6543/postgres"
    assert sb_args == {"ssl": True, "statement_cache_size": 0}


