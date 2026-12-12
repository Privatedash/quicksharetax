# Privacy Documentation — Kozhikode QuickShare

Kozhikode QuickShare is designed around **data minimization** and **progressive disclosure**: commuters should be able to discover rides across Kozhikode hubs without exposing personal contact details, email addresses, gender, or reliability penalties to strangers.

---

## 1. Personal Data Collected (`backend/app/models.py`)

| Field (`users` table) | Source | Visibility Scope |
| :--- | :--- | :--- |
| `id`, `name`, `work_email_verified`, `completed_rides` | Google OAuth / profile / ride completions | Exposed in `UserPublic` (ride cards, chat sender, participant list) |
| `email`, `avatar_url` | Google OAuth / dev login | **Private (`UserMe` only)** — returned only to the authenticated user via `/api/auth/*` |
| `gender` | User profile (`UNSPECIFIED` by default) | **Private (`UserMe` only)** — used server-side to enforce `WOMEN_ONLY` eligibility |
| `no_show_count` | Incremented on owner `NO_SHOW` mark | **Private (`UserMe` only)** — never exposed in `UserPublic` |
| `workplace_hub_id` | User profile | **Private (`UserMe` only)** |
| `phone_whatsapp` | User profile or share-number prompt | **Private by default**; conditionally revealed as `shared_phone` only under strict active-ride opt-in rules |

---

## 2. Public vs. Private User Schemas (`backend/app/schemas.py`, `backend/app/serializers.py`)

- **`UserPublic`**: Contains only `id`, `name`, `work_email_verified`, and `completed_rides`. It **never** includes `email`, `avatar_url`, `gender`, `phone_whatsapp`, `workplace_hub_id`, or `no_show_count`.
- **`UserMe`**: Extends `UserPublic` with private fields and is returned exclusively to the authenticated owner (`GET /api/auth/me`, `PATCH /api/auth/me`, `POST /api/auth/google`, `POST /api/auth/dev-login`).

---

## 3. Progressive Disclosure on Rides (`backend/app/serializers.py`)

### Ride Summary (`RideOut`)
For viewers who are **not** unlocked on the ride (`is_chat_unlocked(ride, viewer) == False`, i.e., not `OWNER` and not `APPROVED`/`CHECKED_IN`):
- `vehicle_number` is masked as `None`.
- `pickup_spot_note` is masked as `None`.

### Ride Detail & Participant List (`ride_to_detail_out`)
1. **Non-active / past / full rides (`GET /api/rides/{ride_id}`)**:
   - If the viewer has **no** `RideParticipant` row on the ride and `_is_publicly_listable(ride, now_utc)` is `False` (the ride is `BOOKED`, `COMPLETED`, `CANCELLED`, full, or past departure), the API returns `404 Ride not found` so strangers cannot enumerate historical or private rides.
2. **Participant list filtering**:
   - **Unapproved / non-participant / `REQUESTED` / `DECLINED` / `NO_SHOW` viewer (`unlocked == False`)**: Sees **at most their own** `RideParticipant` record (`is_self`), never other riders.
   - **Approved / checked-in co-rider (`unlocked == True`, not owner)**: Sees only active group members (`status in {APPROVED, CHECKED_IN}`) plus self — pending `REQUESTED`, `DECLINED`, and `NO_SHOW` users are hidden.
   - **Ride owner (`is_owner == True`)**: Sees all participant records on their ride to manage approvals and check-ins.

---

## 4. WhatsApp Number Sharing & Automatic Revocation

WhatsApp phone numbers (`phone_whatsapp`) are protected by explicit opt-in consent and automatic lifecycle revocation:

1. **Opt-in per ride (`POST /api/rides/{ride_id}/share-number`)**:
   - Only `OWNER` or `{APPROVED, CHECKED_IN}` participants on an active ride (`OPEN`, `READY_TO_BOOK`, `BOOKED`) can toggle `phone_shared`.
   - Phone numbers are normalized and validated (`10` to `15` digits, optional leading `+`).
2. **Strict reveal condition (`can_see_shared_phone` in `ride_to_detail_out`)**:
   `shared_phone` is populated **only when all 4 conditions hold**:
   - The ride is active (`ride.status in {OPEN, READY_TO_BOOK, BOOKED}`),
   - The viewer is unlocked on the ride (`OWNER` or `APPROVED`/`CHECKED_IN`),
   - The target participant is an active participant (`OWNER` or `APPROVED`/`CHECKED_IN`), AND
   - The target participant explicitly opted in (`p.phone_shared == True`).
3. **Automatic revocation triggers**:
   - **Ride completion (`POST /api/rides/{id}/complete`)**: Sets `phone_shared = False` for all participants.
   - **Ride cancellation (`POST /api/rides/{id}/cancel`)**: Sets `phone_shared = False` for all participants.
   - **Declined (`respond` -> `DECLINE`) or No-Show (`mark_no_show`)**: Sets `target.phone_shared = False`.
   - **User clears phone number (`PATCH /api/auth/me` with `phone_whatsapp: null` or `""`)**: Bulk-updates all `RideParticipant` rows for that user to `phone_shared = False`.
   - **User revokes on ride (`share-number` with `share=false`)**: Sets `participant.phone_shared = False`.

---

## 5. Chat Privacy (`backend/app/routers/chat.py`)

- **Private Ride Chat (`/api/messages/ride/{ride_id}`, `/ws/rides/{ride_id}`)**:
  - Inaccessible (`403` REST / `1008` WS close) to strangers, `REQUESTED`, `DECLINED`, and `NO_SHOW` users.
  - Unlocks only for `OWNER` or `{APPROVED, CHECKED_IN}` participants.
  - Once a ride is `COMPLETED` or `CANCELLED`, new messages are blocked (`403`) and live WebSocket connections are closed, while prior approved participants can still read the archived thread (`GET /api/messages/ride/{ride_id}`).
- **Corridor Chat (`/api/messages/corridor/{o}/{d}`)**:
  - Public to authenticated commuters on that hub pair; sender identity is restricted to `UserPublic`.

---

## 6. User Rights: Profile Control & Account Deletion

- **Profile editing (`PATCH /api/auth/me`)**: Users can update `name`, `phone_whatsapp` (including clearing it), `workplace_hub_id`, and `gender` (blocked only while actively participating in an active `WOMEN_ONLY` ride to prevent bypassing safety filters mid-ride).
- **Account deletion (`DELETE /api/auth/me`)**:
  - Deletes the `User` row and cascades deletion (`ON DELETE CASCADE`) to rides created by the user, all `RideParticipant` entries for the user, and all `Message` rows sent by the user (verified with SQLite `PRAGMA foreign_keys=ON` and PostgreSQL FK constraints).
  - Clears the `qst_session` cookie immediately.
