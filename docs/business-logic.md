# Business Logic — Kozhikode QuickShare

Kozhikode QuickShare coordinates last-mile and rush-hour shared rides between fixed Kozhikode transit hubs and workplaces, enforcing capacity, gender safety, check-in accountability, and fair fare splitting.

---

## 1. Phase 1 Hubs (`backend/seed.py`)

Ten hubs are idempotently seeded on startup (`seed_hubs`) and via `python seed.py`:

| Category | Count | Hubs |
| :--- | :---: | :--- |
| `TRANSIT` | 7 | Kozhikode Railway Station – Platform 1 Exit, Kozhikode Railway Station – Platform 4 Exit, Kozhikode KSRTC Bus Stand (Mavoor Road), Mananchira Square, Kozhikode Medical College Bus Stand, Thondayad Bypass Junction, Palazhi Junction |
| `WORKPLACE` | 3 | UL CyberPark (Nellikode), Govt. Cyberpark Kozhikode, HiLITE Business Park / HiLITE City |

- Only hubs with `is_active = True` can be used for rides, user `workplace_hub_id`, or corridor chat.
- A ride's `origin_hub_id` and `destination_hub_id` must refer to two **distinct** active hubs (`schemas.py` `RideCreate.hubs_must_differ`).

---

## 2. Ride Creation & Vehicle Capacities (`backend/app/routers/rides.py`)

When `POST /api/rides` is called by an authenticated user:
1. **Rate limit**: Checked via `write_limiter` (`ride-create:{user_id}`, 40 requests / 60s).
2. **Women-Only check**: If `gender_preference == WOMEN_ONLY`, `current_user.gender` **must** be `FEMALE` (otherwise `403 Forbidden`).
3. **Departure time**: Normalized to UTC via `ensure_utc`; must be at least `now_utc - 1 minute` (otherwise `400 Bad Request`).
4. **Fare bounds**: `estimated_total_fare` is an integer with `0 < estimated_total_fare <= 10000` (INR).
5. **Vehicle seat mapping**:
   - `AUTO_3` -> `total_seats = 3`
   - `CAB_4` -> `total_seats = 4`
6. **Automatic owner seat**: The ride starts in `RideStatus.OPEN` and immediately creates a `RideParticipant` record for the creator with `role = OWNER`, `status = CHECKED_IN`, and `phone_shared = False`.

---

## 3. Discovery Feed & Time Windows (`GET /api/rides`)

### Public Discovery (`mine=false`)
A ride is publicly listable (`_is_publicly_listable`) only when **all** of the following hold:
1. `ride.status` is `OPEN` or `READY_TO_BOOK`.
2. `ensure_utc(ride.departure_time) > now_utc` (past departures are hidden from public feeds and non-participant `GET /api/rides/{id}`).
3. `seats_filled < ride.total_seats`, where `seats_filled` counts participants in `ACTIVE_SEAT_STATUSES` (`{APPROVED, CHECKED_IN}`).

### Personal Rides (`mine=true`)
- Requires authentication (`401` if anonymous).
- Returns all rides where the current user has a `RideParticipant` record (any role or status, including `COMPLETED`, `CANCELLED`, or past departures), ordered by `departure_time ASC`.

### Time-Window Filters (`_matches_time_window`)
Evaluated in UTC (`next_2h`) or **IST (`UTC+05:30`)** (`morning_rush`, `evening_rush`):
- `all` (default): No time filter.
- `next_2h`: `now_utc - 15m <= departure_time <= now_utc + 2h`.
- `morning_rush`: `07:00` to `11:00` IST (`420 <= minutes <= 660`).
- `evening_rush`: `16:00` to `20:00` IST (`960 <= minutes <= 1200`).

---

## 4. Ride & Participant State Machines

### Participant Lifecycle (`ParticipantStatus`)

```text
  [Join Request] ---> REQUESTED ---> APPROVED ---> CHECKED_IN
                          |             |
                          v             v
                      DECLINED       NO_SHOW (only >= dep_time - 15m; increments user.no_show_count)
```

Rules (`backend/app/routers/rides.py`):
- **Request seat (`POST /api/rides/{id}/request`)**:
  - Ride must be `OPEN` or `READY_TO_BOOK` and `departure_time > now_utc`.
  - Owner cannot request their own ride.
  - `WOMEN_ONLY` rides reject users whose `gender != FEMALE` (`403`).
  - One `RideParticipant` row per `(ride_id, user_id)` (`uq_ride_user`); duplicate requests return `409 Conflict`.
  - Rejected (`400`) if `active_count >= total_seats`.
  - Creates `RIDER` with `status = REQUESTED`.
- **Owner respond (`POST /api/rides/{id}/participants/{user_id}/respond`)**:
  - Owner only (`403` otherwise); ride cannot be `COMPLETED` or `CANCELLED`; target must be a `RIDER` in `REQUESTED` state.
  - `APPROVE`: Checks `active_count < total_seats`, sets `APPROVED`, and if `ride.status == READY_TO_BOOK`, reverts `ride.status` back to `OPEN` because the newly approved rider hasn't checked in yet.
  - `DECLINE`: Sets `DECLINED` and `phone_shared = False`, then evicts user from WebSocket room `ride:{id}`.
- **Check in (`POST /api/rides/{id}/checkin`)**:
  - Available while ride is `OPEN`, `READY_TO_BOOK`, or `BOOKED`.
  - Participant must be in `ACTIVE_SEAT_STATUSES` (`APPROVED` or `CHECKED_IN`).
  - Sets `participant.status = CHECKED_IN`.
  - **Auto-ready transition**: If `ride.status == OPEN`, no other `APPROVED` (un-checked-in) riders remain, and at least `2` participants are now `CHECKED_IN`, `ride.status` automatically advances to `READY_TO_BOOK`.
- **Mark no-show (`POST /api/rides/{id}/participants/{user_id}/no-show`)**:
  - Owner only; ride must be in `ACTIVE_RIDE_STATUSES` (`{OPEN, READY_TO_BOOK, BOOKED}`).
  - **Time guard**: Allowed only when `now_utc >= departure_time - 15 minutes`.
  - Target must be a `RIDER` currently in `APPROVED` status (cannot mark owner or already checked-in rider).
  - Sets `NO_SHOW`, revokes `phone_shared = False`, increments `target.user.no_show_count += 1`, and evicts user from WebSocket room `ride:{id}`.

### Ride Lifecycle (`RideStatus`)

```text
  OPEN <----(approve new rider)---- READY_TO_BOOK
   |                                      |
   +----(book / patch booking-details)----+---> BOOKED
   |                                              |
   +-----------------(complete)-------------------+---> COMPLETED
   |                                              |
   +------------------(cancel)--------------------+---> CANCELLED
```

- **Book (`POST /api/rides/{id}/book`)**: Owner only; ride must be `OPEN` or `READY_TO_BOOK`; requires at least 1 `CHECKED_IN` participant; sets `status = BOOKED` and optionally saves `vehicle_number` and `pickup_spot_note`.
- **Update booking details (`PATCH /api/rides/{id}/booking-details`)**: Owner only; requires non-empty `vehicle_number` (2–64 chars) and `pickup_spot_note` (2–300 chars); cannot edit `COMPLETED` or `CANCELLED` rides; transitions `OPEN` / `READY_TO_BOOK` to `BOOKED`.
- **Complete (`POST /api/rides/{id}/complete`)**: Owner only; ride cannot already be `COMPLETED` or `CANCELLED`.
  - Increments `user.completed_rides += 1` for every `CHECKED_IN` participant (including owner).
  - Sets `phone_shared = False` for all participants.
  - Sets `ride.status = COMPLETED` and closes WebSocket room `ride:{id}`.
  - Computes `final_per_person_fare = math.ceil(estimated_total_fare / max(1, len(checked_in)))`.
- **Cancel (`POST /api/rides/{id}/cancel`)**: Owner only; sets `phone_shared = False` for all participants, sets `ride.status = CANCELLED`, and closes WebSocket room `ride:{id}`.

---

## 5. Fare Splitting Formula (`backend/app/serializers.py`)

`compute_ride_metrics(ride)` computes `(seats_filled, checked_in_count, per_person_fare)`:
- `active_participants` = participants with `status` in `{APPROVED, CHECKED_IN}`.
- `checked_in` = participants with `status == CHECKED_IN`.
- `seats_filled = len(active_participants)`.
- **Divisor**:
  - If `ride.status == COMPLETED` and `len(checked_in) > 0`: `divisor = len(checked_in)` (no-shows and non-checked-in riders are excluded from final split).
  - Otherwise: `divisor = max(1, len(active_participants))`.
- `per_person_fare = math.ceil(ride.estimated_total_fare / divisor)` (always rounded up to the nearest rupee).

---

## 6. Corridor & Private Ride Chat (`backend/app/routers/chat.py`)

1. **Corridor Chat (`ChannelType.CORRIDOR`)**:
   - Keyed by `corridor_key = "{origin_hub_id}:{destination_hub_id}"` between any two distinct active hubs.
   - Any authenticated user can read history (`GET /api/messages/corridor/{o}/{d}`, latest 60 messages) and send via REST (`POST`) or WebSocket (`/ws/corridor/{o}/{d}`).
   - Message content is trimmed and capped at `1000` characters (`MessageCreate` in `schemas.py`; WS handler slices `content[:1000]`).
2. **Private Ride Chat (`ChannelType.RIDE`)**:
   - Access (`_verify_ride_chat_access`) requires the user to be `OWNER` or have `status` in `{APPROVED, CHECKED_IN}`.
   - `GET /api/messages/ride/{ride_id}` allows reading up to 100 messages even after the ride is `COMPLETED` or `CANCELLED` (`allow_inactive_ride=True`), provided the user was an approved/checked-in participant or owner.
   - Posting (`POST /api/messages/ride/{ride_id}` and `/ws/rides/{ride_id}`) requires the ride to be in `ACTIVE_RIDE_STATUSES` (`allow_inactive_ride=False`). On every WebSocket message, access is re-verified against the DB before persisting and broadcasting.
