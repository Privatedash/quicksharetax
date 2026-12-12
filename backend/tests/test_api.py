from __future__ import annotations

import os
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

_TEST_DB = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_TEST_DB.close()
os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{_TEST_DB.name}"
os.environ["DEV_LOGIN"] = "true"
os.environ["JWT_SECRET"] = "test-only-random-jwt-secret-value-123456"

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.main import app


@pytest.fixture(autouse=True)
def reset_db():
    import asyncio
    from app.database import AsyncSessionLocal, Base, engine
    from app.rate_limit import auth_limiter, chat_limiter, write_limiter
    from seed import seed_hubs

    auth_limiter.reset()
    write_limiter.reset()
    chat_limiter.reset()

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
    with (
        TestClient(app) as owner_client,
        TestClient(app) as rider_client,
        TestClient(app) as stranger_client,
    ):
        # 1. Dev login owner, rider, stranger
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
        owner_ws_token = r1.json()["ws_token"]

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
        rider_ws_token = r2.json()["ws_token"]

        r3 = stranger_client.post(
            "/api/auth/dev-login",
            json={"email": "rahul@example.com", "name": "Rahul", "gender": "MALE"},
        )
        assert r3.status_code == 200

        # ws_token must NOT work as a REST Bearer token
        assert (
            stranger_client.get(
                "/api/auth/me",
                headers={"Authorization": f"Bearer {owner_ws_token}"},
            ).status_code
            == 200
        )  # cookie wins if present; test fresh client with ws_token only:
        with TestClient(app) as bare_client:
            assert (
                bare_client.get(
                    "/api/auth/me",
                    headers={"Authorization": f"Bearer {owner_ws_token}"},
                ).status_code
                == 401
            )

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
        assert ride["participants"][0]["phone_shared"] is False
        assert ride["participants"][0]["shared_phone"] is None

        # 3. Stranger sees ONLY minimal creator info (name, no phone/email/gender/avatar/workplace/participants)
        public_detail = stranger_client.get(f"/api/rides/{ride_id}").json()
        assert public_detail["chat_unlocked"] is False
        assert public_detail["participants"] == []
        creator_keys = set(public_detail["creator"].keys())
        assert creator_keys == {"id", "name", "work_email_verified", "completed_rides"}
        assert "phone_whatsapp" not in public_detail["creator"]
        assert "email" not in public_detail["creator"]
        assert "gender" not in public_detail["creator"]
        assert "avatar_url" not in public_detail["creator"]

        req_male = stranger_client.post(f"/api/rides/{ride_id}/request")
        assert req_male.status_code == 403

        # Unauthenticated & unapproved WebSocket connections to private ride room MUST be rejected
        with TestClient(app) as anon_client:
            with pytest.raises(WebSocketDisconnect):
                with anon_client.websocket_connect(f"/ws/rides/{ride_id}") as ws:
                    ws.receive_json()

        with pytest.raises(WebSocketDisconnect):
            with stranger_client.websocket_connect(f"/ws/rides/{ride_id}") as ws:
                ws.receive_json()

        # 4. Female rider requests seat; chat & participants still locked
        req_res = rider_client.post(f"/api/rides/{ride_id}/request")
        assert req_res.status_code == 200
        assert req_res.json()["my_status"] == "REQUESTED"
        assert len(req_res.json()["participants"]) == 1  # only self
        assert req_res.json()["participants"][0]["user_id"] == rider_id
        assert rider_client.get(f"/api/messages/ride/{ride_id}").status_code == 403

        with pytest.raises(WebSocketDisconnect):
            with rider_client.websocket_connect(
                f"/ws/rides/{ride_id}?token={rider_ws_token}"
            ) as ws:
                ws.receive_json()

        # 5. Owner approves rider -> chat unlocks, BUT phone numbers stay HIDDEN until Share Number is clicked
        app_res = owner_client.post(
            f"/api/rides/{ride_id}/participants/{rider_id}/respond",
            json={"action": "APPROVE"},
        )
        assert app_res.status_code == 200
        assert app_res.json()["seats_filled"] == 2
        assert app_res.json()["per_person_fare"] == 125

        rider_detail = rider_client.get(f"/api/rides/{ride_id}").json()
        assert rider_detail["chat_unlocked"] is True
        owner_entry = next(
            p for p in rider_detail["participants"] if p["role"] == "OWNER"
        )
        assert owner_entry["phone_shared"] is False
        assert owner_entry["shared_phone"] is None

        # 5b. Owner explicitly clicks Share Number -> now approved rider can see owner's shared_phone
        share_res = owner_client.post(
            f"/api/rides/{ride_id}/share-number", json={"share": True}
        )
        assert share_res.status_code == 200
        rider_detail_after_share = rider_client.get(f"/api/rides/{ride_id}").json()
        owner_entry_after = next(
            p for p in rider_detail_after_share["participants"] if p["role"] == "OWNER"
        )
        assert owner_entry_after["phone_shared"] is True
        assert owner_entry_after["shared_phone"] == "+919876543210"

        # Stranger still cannot see anyone's phone number
        stranger_view = stranger_client.get(f"/api/rides/{ride_id}").json()
        assert stranger_view["participants"] == []

        # Owner can also hide number again
        hide_res = owner_client.post(
            f"/api/rides/{ride_id}/share-number", json={"share": False}
        )
        assert hide_res.status_code == 200
        owner_entry_hidden = next(
            p
            for p in rider_client.get(f"/api/rides/{ride_id}").json()["participants"]
            if p["role"] == "OWNER"
        )
        assert owner_entry_hidden["phone_shared"] is False
        assert owner_entry_hidden["shared_phone"] is None

        # Re-share so we verify auto-revocation on completion below
        assert (
            owner_client.post(
                f"/api/rides/{ride_id}/share-number", json={"share": True}
            ).status_code
            == 200
        )

        # 6. Private Ride chat works via REST & first-frame authenticated WebSocket
        with rider_client.websocket_connect(f"/ws/rides/{ride_id}") as ws:
            ws.send_json({"type": "auth", "token": rider_ws_token})
            chat_post = owner_client.post(
                f"/api/messages/ride/{ride_id}",
                json={"content": "Reaching Platform 1 exit in 2 mins!"},
            )
            assert chat_post.status_code == 201
            ws_msg = ws.receive_json()
            assert ws_msg["type"] == "chat_message"
            assert ws_msg["message"]["content"] == "Reaching Platform 1 exit in 2 mins!"
            assert "phone_whatsapp" not in ws_msg["message"]["sender"]

        chat_list = owner_client.get(f"/api/messages/ride/{ride_id}").json()
        assert len(chat_list) == 1

        # 7. Rider checks in -> transitions OPEN -> READY_TO_BOOK
        chk_res = rider_client.post(f"/api/rides/{ride_id}/checkin")
        assert chk_res.status_code == 200
        assert chk_res.json()["my_status"] == "CHECKED_IN"
        assert chk_res.json()["status"] == "READY_TO_BOOK"

        # Owner cannot retroactively decline an already CHECKED_IN rider
        bad_respond = owner_client.post(
            f"/api/rides/{ride_id}/participants/{rider_id}/respond",
            json={"action": "DECLINE"},
        )
        assert bad_respond.status_code == 400

        # 8. Owner books cab -> vehicle_number hidden from stranger, visible to participants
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
        assert stranger_client.get(f"/api/rides/{ride_id}").status_code == 404

        # 9. Complete Ride -> increments completed_rides, revokes phone sharing, hides from strangers, locks chat writes
        comp_res = owner_client.post(f"/api/rides/{ride_id}/complete")
        assert comp_res.status_code == 200
        comp = comp_res.json()
        assert comp["ride"]["status"] == "COMPLETED"
        assert comp["final_per_person_fare"] == 125
        assert comp["checked_in_participants"] == 2

        # Past ride inaccessible to strangers & unauthenticated users
        assert stranger_client.get(f"/api/rides/{ride_id}").status_code == 404
        with TestClient(app) as anon_client:
            assert anon_client.get(f"/api/rides/{ride_id}").status_code == 404

        # Phone numbers auto-hidden after ride completion even for participants
        post_complete_rider_view = rider_client.get(f"/api/rides/{ride_id}").json()
        for p in post_complete_rider_view["participants"]:
            assert p["phone_shared"] is False
            assert p["shared_phone"] is None

        # Private ride chat writes locked after completion
        assert (
            rider_client.post(
                f"/api/messages/ride/{ride_id}", json={"content": "Thanks!"}
            ).status_code
            == 403
        )

        me_owner = owner_client.get("/api/auth/me").json()
        me_rider = rider_client.get("/api/auth/me").json()
        assert me_owner["completed_rides"] == 1
        assert me_rider["completed_rides"] == 1


def test_corridor_websocket_and_time_filters():
    with TestClient(app) as client, TestClient(app) as anon_client:
        login = client.post(
            "/api/auth/dev-login",
            json={"email": "commuter@kozhikode.in", "name": "Dev Commuter"},
        )
        assert login.status_code == 200
        ws_token = login.json()["ws_token"]

        hubs = client.get("/api/hubs").json()
        h1, h8 = hubs[0]["id"], hubs[7]["id"]

        # Unauthenticated corridor chat read and WebSocket are blocked
        assert anon_client.get(f"/api/messages/corridor/{h1}/{h8}").status_code == 401
        with pytest.raises(WebSocketDisconnect):
            with anon_client.websocket_connect(f"/ws/corridor/{h1}/{h8}") as ws:
                ws.receive_json()

        # Authenticated WebSocket corridor chat
        with client.websocket_connect(f"/ws/corridor/{h1}/{h8}?token={ws_token}") as ws:
            ws.send_json({"content": "3 of us at Plat. 1 waiting for 1 more to UL CyberPark"})
            msg = ws.receive_json()
            assert msg["type"] == "chat_message"
            assert msg["message"]["content"] == "3 of us at Plat. 1 waiting for 1 more to UL CyberPark"

        history = client.get(f"/api/messages/corridor/{h1}/{h8}").json()
        assert len(history) == 1
        assert set(history[0]["sender"].keys()) == {
            "id",
            "name",
            "work_email_verified",
            "completed_rides",
        }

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


def test_profile_security_guards_and_account_deletion():
    with TestClient(app) as client:
        login = client.post(
            "/api/auth/dev-login",
            json={
                "email": "priya@kozhikode.in",
                "name": "Priya",
                "gender": "FEMALE",
                "work_email_verified": False,
            },
        )
        assert login.status_code == 200
        assert login.json()["user"]["work_email_verified"] is False

        # Cannot self-assert work_email_verified via PATCH /api/auth/me
        patch_res = client.patch(
            "/api/auth/me",
            json={"work_email_verified": True, "phone_whatsapp": "+91 98765 43210"},
        )
        assert patch_res.status_code == 200
        assert patch_res.json()["work_email_verified"] is False
        assert patch_res.json()["phone_whatsapp"] == "+919876543210"

        # Invalid phone rejected
        bad_phone = client.patch(
            "/api/auth/me", json={"phone_whatsapp": "not-a-phone"}
        )
        assert bad_phone.status_code == 422

        # Create Women-Only ride -> cannot change gender while active on it
        hubs = client.get("/api/hubs").json()
        dep = (datetime.now(timezone.utc) + timedelta(minutes=30)).isoformat()
        ride_res = client.post(
            "/api/rides",
            json={
                "origin_hub_id": hubs[0]["id"],
                "destination_hub_id": hubs[7]["id"],
                "departure_time": dep,
                "vehicle_type": "AUTO_3",
                "estimated_total_fare": 240,
                "gender_preference": "WOMEN_ONLY",
            },
        )
        assert ride_res.status_code == 201
        assert client.patch("/api/auth/me", json={"gender": "MALE"}).status_code == 403

        # Delete account clears session
        del_res = client.delete("/api/auth/me")
        assert del_res.status_code == 200
        assert client.get("/api/auth/me").status_code == 401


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

        # Create three future AUTO_3 rides (3 seats total, 1 taken by owner)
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

        # 2. Fill all 3 seats on ride_full_id -> disappears from public list & hidden from browser detail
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
        assert browser_client.get(f"/api/rides/{ride_full_id}").status_code == 404

        # 3. Start/book ride_booked_id -> disappears from public list & hidden from browser detail
        assert owner_client.post(f"/api/rides/{ride_booked_id}/book").status_code == 200
        assert browser_client.get(f"/api/rides/{ride_booked_id}").status_code == 404

        # 4. Move ride_past_id departure_time into the past -> disappears from public list & hidden from browser detail
        async def _backdate_ride():
            async with AsyncSessionLocal() as session:
                await session.execute(
                    update(Ride)
                    .where(Ride.id == ride_past_id)
                    .values(departure_time=datetime.now(timezone.utc) - timedelta(minutes=5))
                )
                await session.commit()

        asyncio.run(_backdate_ride())

        # Public listing should now be empty & browser cannot inspect past ride
        assert browser_client.get("/api/rides").json() == []
        assert browser_client.get(f"/api/rides/{ride_past_id}").status_code == 404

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


def test_api_timestamps_always_include_utc_timezone():
    with TestClient(app) as client:
        login = client.post(
            "/api/auth/dev-login",
            json={"email": "tz@kozhikode.in", "name": "TZ User"},
        )
        assert login.status_code == 200
        user_created = login.json()["user"]["created_at"]
        assert user_created.endswith("Z") or user_created.endswith("+00:00")

        hubs = client.get("/api/hubs").json()
        h1, h8 = hubs[0]["id"], hubs[7]["id"]

        # Submit an IST (+05:30) future departure time (8:30 AM IST -> 03:00 UTC)
        tomorrow_ist = (datetime.now(timezone(timedelta(hours=5, minutes=30))) + timedelta(days=1)).date()
        ist_dep = f"{tomorrow_ist.isoformat()}T08:30:00+05:30"
        create_res = client.post(
            "/api/rides",
            json={
                "origin_hub_id": h1,
                "destination_hub_id": h8,
                "departure_time": ist_dep,
                "vehicle_type": "AUTO_3",
                "estimated_total_fare": 240,
            },
        )
        assert create_res.status_code == 201
        ride = create_res.json()
        assert ride["departure_time"].endswith("Z") or ride["departure_time"].endswith("+00:00")
        assert datetime.fromisoformat(ride["departure_time"].replace("Z", "+00:00")) == datetime(
            tomorrow_ist.year, tomorrow_ist.month, tomorrow_ist.day, 3, 0, tzinfo=timezone.utc
        )
        assert ride["created_at"].endswith("Z") or ride["created_at"].endswith("+00:00")
        assert ride["participants"][0]["updated_at"].endswith("Z") or ride["participants"][0]["updated_at"].endswith("+00:00")

        # Morning rush filter (7:00 AM - 11:00 AM IST) matches 8:30 AM IST ride
        morning_rides = client.get("/api/rides?time_window=morning_rush").json()
        assert any(r["id"] == ride["id"] for r in morning_rides)

        # Chat message created_at also includes UTC offset
        msg_res = client.post(
            f"/api/messages/ride/{ride['id']}",
            json={"content": "See you at Platform 1"},
        )
        assert msg_res.status_code == 201
        msg_created = msg_res.json()["created_at"]
        assert msg_created.endswith("Z") or msg_created.endswith("+00:00")
