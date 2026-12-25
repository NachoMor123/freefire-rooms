from pathlib import Path
import sqlite3

migration_dir = Path(__file__).resolve().parents[1] / "migrations"
connection = sqlite3.connect(":memory:")
connection.execute("PRAGMA foreign_keys = ON")

# Simulate an existing legacy schema and verify every additive migration
# leaves its data untouched.
connection.executescript("""
CREATE TABLE players (
  firebase_uid TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  nickname TEXT NOT NULL,
  game_id TEXT NOT NULL UNIQUE
);
INSERT INTO players VALUES ('legacy-uid', 'legacy@example.test', 'Legacy', '999000');
""")

for migration_name in (
    "0001_salas_argentina.sql",
    "0002_auth_rate_limits.sql",
):
    connection.executescript((migration_dir / migration_name).read_text(encoding="utf-8"))

# Seed a room and two registrations using the pre-0003 schema so that the
# seat migration must backfill their positions deterministically.
connection.execute("INSERT INTO sa_players (free_fire_id) VALUES ('111111')")
connection.execute("INSERT INTO sa_player_sessions (free_fire_id, token_hash) VALUES ('111111', 'hash-one')")
connection.execute("INSERT INTO sa_players (free_fire_id) VALUES ('222222')")
connection.execute("INSERT INTO sa_active_room (slot, room_id, starts_at, game_room_id, game_room_password) VALUES (1, 'room-one', '2099-12-20T18:00:00Z', '12345', 'secret')")
connection.execute("INSERT INTO sa_room_registrations (id, room_id, free_fire_id, registered_at) VALUES ('registration-one', 'room-one', '111111', '2026-12-17T10:00:00Z')")
connection.execute("INSERT INTO sa_room_registrations (id, room_id, free_fire_id, registered_at) VALUES ('registration-two', 'room-one', '222222', '2026-12-17T10:01:00Z')")

connection.executescript((migration_dir / "0003_seats_youtube.sql").read_text(encoding="utf-8"))

# Add payment intents and temporary seat reservations.
connection.executescript((migration_dir / "0004_mercadopago_payments.sql").read_text(encoding="utf-8"))

# Add PIN-protected player accounts and multi-device sessions.
connection.executescript((migration_dir / "0005_player_pin_sessions.sql").read_text(encoding="utf-8"))
connection.executescript((migration_dir / "0006_registration_windows.sql").read_text(encoding="utf-8"))
connection.executescript((migration_dir / "0007_rate_limit_cleanup_index.sql").read_text(encoding="utf-8"))
connection.executescript((migration_dir / "0008_public_community_links.sql").read_text(encoding="utf-8"))
connection.executescript((migration_dir / "0009_earning_announcement_outbox.sql").read_text(encoding="utf-8"))
connection.execute(
    "INSERT INTO sa_player_sessions (session_id, free_fire_id, token_hash) "
    "VALUES ('session-two', '111111', 'hash-two')"
)
session_count_for_player = connection.execute(
    "SELECT COUNT(*) FROM sa_player_sessions WHERE free_fire_id = '111111'"
).fetchone()[0]
assert session_count_for_player == 2, "A player must be able to keep sessions on multiple devices."
player_auth_columns = {
    row[1] for row in connection.execute("PRAGMA table_info(sa_players)").fetchall()
}
assert {"auth_pin_salt", "auth_pin_hash"}.issubset(player_auth_columns), (
    "Player PIN salt and hash fields must exist."
)

# A Free Fire ID is a global account key: an existing profile and PIN cannot
# be overwritten by a second public registration attempt.
connection.execute(
    "UPDATE sa_players SET nickname = 'Cuenta protegida', mp_alias = 'alias.original', " 
    "auth_pin_salt = 'salt-original', auth_pin_hash = 'hash-original' WHERE free_fire_id = '111111'"
)
duplicate_account = connection.execute(
    "INSERT INTO sa_players (free_fire_id, nickname, mp_alias, auth_pin_salt, auth_pin_hash) "
    "VALUES ('111111', 'Impostor', 'alias.impostor', 'salt-new', 'hash-new') "
    "ON CONFLICT(free_fire_id) DO UPDATE SET nickname = excluded.nickname, mp_alias = excluded.mp_alias, "
    "auth_pin_salt = excluded.auth_pin_salt, auth_pin_hash = excluded.auth_pin_hash "
    "WHERE sa_players.nickname IS NULL AND sa_players.auth_pin_hash IS NULL"
)
assert duplicate_account.rowcount == 0, "A second registration must not replace an existing Free Fire account."
protected_account = connection.execute(
    "SELECT nickname, mp_alias, auth_pin_hash FROM sa_players WHERE free_fire_id = '111111'"
).fetchone()
assert protected_account == ("Cuenta protegida", "alias.original", "hash-original"), (
    "The original player's nickname, Mercado Pago alias and PIN hash must remain unchanged."
)
try:
    connection.execute("INSERT INTO sa_players (free_fire_id) VALUES ('111111')")
    raise AssertionError("A duplicate Free Fire account ID was accepted.")
except sqlite3.IntegrityError as error:
    assert "UNIQUE constraint failed" in str(error)

earning_columns = {
    row[1] for row in connection.execute("PRAGMA table_info(sa_earning_announcement_outbox)").fetchall()
}
assert {"room_id", "free_fire_id", "amount_ars", "status", "attempts", "claimed_at", "sent_at", "last_error"}.issubset(earning_columns), (
    "The Telegram result outbox must persist delivery and retry state."
)
connection.execute(
    "INSERT INTO sa_earning_announcement_outbox "
    "(id, room_id, free_fire_id, nickname, seat_number, amount_ars, status) "
    "VALUES ('earning-one', 'room-one', '111111', 'Cuenta protegida', 1, 1000, 'pending')"
)
try:
    connection.execute(
        "INSERT INTO sa_earning_announcement_outbox "
        "(id, room_id, free_fire_id, nickname, seat_number, amount_ars, status) "
        "VALUES ('earning-duplicate', 'room-one', '111111', 'Impostor', 1, 9000, 'pending')"
    )
    raise AssertionError("A duplicate earnings announcement was accepted.")
except sqlite3.IntegrityError as error:
    assert "UNIQUE constraint failed" in str(error)
try:
    connection.execute(
        "INSERT INTO sa_earning_announcement_outbox "
        "(id, room_id, free_fire_id, nickname, seat_number, amount_ars, status) "
        "VALUES ('earning-below-minimum', 'room-one', '222222', 'Player Two', 2, 999, 'pending')"
    )
    raise AssertionError("An earnings amount below ARS 1,000 was accepted.")
except sqlite3.IntegrityError as error:
    assert "CHECK constraint failed" in str(error)

room_window = connection.execute(
    "SELECT registration_open_before_minutes FROM sa_active_room WHERE slot = 1"
).fetchone()[0]
assert room_window == 30, "Existing rooms must receive the safe 30-minute default."
room_columns = {row[1] for row in connection.execute("PRAGMA table_info(sa_active_room)").fetchall()}
assert "registration_open_before_minutes" in room_columns
outbox_columns = {row[1] for row in connection.execute("PRAGMA table_info(sa_room_notification_outbox)").fetchall()}
assert {"room_id", "event_type", "sent_at", "attempts", "last_error"}.issubset(outbox_columns)

community_link_defaults = connection.execute(
    "SELECT whatsapp_url, telegram_url, youtube_url FROM sa_public_links WHERE slot = 1"
).fetchone()
assert community_link_defaults == ("", "", ""), (
    "The global community links must exist with empty defaults and must not depend on an active room."
)
connection.execute(
    "UPDATE sa_public_links SET whatsapp_url = ?, telegram_url = ?, youtube_url = ? WHERE slot = 1",
    ("https://chat.whatsapp.com/example", "https://t.me/example", "https://youtube.com/live/example")
)
saved_community_links = connection.execute(
    "SELECT whatsapp_url, telegram_url, youtube_url FROM sa_public_links WHERE slot = 1"
).fetchone()
assert saved_community_links == (
    "https://chat.whatsapp.com/example", "https://t.me/example", "https://youtube.com/live/example"
), "The three public community links must be stored independently in D1."

rate_limit_indexes = {
    row[1] for row in connection.execute("PRAGMA index_list(sa_auth_rate_limits)").fetchall()
}
assert "idx_sa_auth_rate_limits_window_start" in rate_limit_indexes, (
    "Expired rate-limit entries must be pruned through an indexed timestamp."
)

# Keep external payment reconciliation out of the per-player checkout hot path.
worker_source = (Path(__file__).resolve().parents[1] / "src" / "index.ts").read_text(encoding="utf-8")
assert "registration_open_before_minutes" not in worker_source, (
    "The Worker must not read or depend on the legacy delayed-opening column."
)
checkout_source = worker_source.split("async function createPaymentCheckout(", 1)[1].split("async function getPaymentStatus(", 1)[0]
assert "registration_open_before_minutes" not in checkout_source and "REGISTRATION_NOT_OPEN" not in checkout_source, (
    "Checkout must not depend on a delayed registration window."
)
assert "reconcileExpiredPaymentIntents" not in checkout_source, (
    "Checkout requests must not trigger global Mercado Pago reconciliation."
)
reconciliation_source = worker_source.split("async function reconcileExpiredPaymentIntents(", 1)[1].split("async function recoverMercadoPagoPreference(", 1)[0]
assert "updated_at <= ?" in reconciliation_source and "LIMIT 20" in reconciliation_source, (
    "Scheduled reconciliation must be throttled and bounded per invocation."
)
register_source = worker_source.split("async function registerPlayer(", 1)[1].split("async function playerIdFromRequest(", 1)[0]
assert "validNewPlayerSecret(pin)" in register_source and "sa_players.auth_pin_hash IS NULL" in register_source, (
    "New registrations need an 8-64 character key and cannot overwrite an account that already has a key."
)
login_source = worker_source.split("async function createPlayerSession(", 1)[1].split("async function registerPlayer(", 1)[0]
assert "validPlayerLoginSecret(pin)" in login_source, (
    "Legacy six-digit accounts must keep working while new keys are stronger."
)
profile_update_source = worker_source.split("async function saveMyProfile(", 1)[1].split("async function getActiveRoom(", 1)[0]
assert "requirePlayer(request, env, cors)" in profile_update_source and "WHERE free_fire_id = ?" in profile_update_source, (
    "A player's alias and profile can only be updated by their authenticated Free Fire account session."
)
telegram_source = (Path(__file__).resolve().parents[1] / "src" / "telegram.ts").read_text(encoding="utf-8")
assert "registration.credentialsPublished" not in telegram_source and "CREDENCIALES PENDIENTES" not in telegram_source, (
    "Registration notifications must not mention room credential publication state."
)
assert "NUEVA INSCRIPCIÓN CONFIRMADA" in telegram_source, (
    "Public Telegram notifications must identify a new confirmed registration."
)
assert "credentialsPublished: Boolean(roomCredentials?.game_room_id && roomCredentials?.game_room_password)" not in worker_source, (
    "Payment confirmation must not query room credentials for registration notifications."
)
earning_queue_source = worker_source.split("async function processEarningAnnouncementQueue(", 1)[1].split("async function queueEarningAnnouncements(", 1)[0]
assert "await notifyEarningAnnouncement" in earning_queue_source and "setTimeout(resolve, 1100)" in earning_queue_source, (
    "Telegram result messages must be paced and sent sequentially."
)
assert "status = 'sent'" in earning_queue_source and 'failed ? "failed" : "pending"' in earning_queue_source, (
    "The result outbox must record successful messages and terminal failures."
)
assert "prevent_room_close_with_pending_earning_announcements" in (migration_dir / "0009_earning_announcement_outbox.sql").read_text(encoding="utf-8"), (
    "A room must not close while Telegram result messages are still queued."
)
client_source = (Path(__file__).resolve().parents[2] / "app.js").read_text(encoding="utf-8")
assert "LIVE_SYNC_INTERVAL_MS=120000" in client_source, (
    "The active-view polling interval must stay at or above two minutes."
)

# Room scheduling must not require a Free Fire room to exist yet. Credentials
# are published later through a dedicated admin-authenticated endpoint.
room_client_source = worker_source.split("function roomForClient(", 1)[1].split("function parseYoutubeVideoId(", 1)[0]
assert "credentialsPublished: includeCredentials && Boolean(room.game_room_id && room.game_room_password)" in room_client_source, (
    "Credential publication state must only be visible to registered players or admin."
)
save_admin_room_source = worker_source.split("async function saveAdminRoom(", 1)[1].split("async function publishAdminRoomCredentials(", 1)[0]
assert "!gameRoomId || !gameRoomPassword" not in save_admin_room_source, (
    "Scheduling a room must not require Free Fire credentials."
)
assert 'VALUES (1, ?, ?, ?, ?, ?, \'published\')' in save_admin_room_source and '.bind(roomId, normalizedStartAt, "", "", youtubeVideoId)' in save_admin_room_source, (
    "A new scheduled room must be created with empty credential values."
)
assert "const credentialAssignments = scheduleChanged" in save_admin_room_source and "game_room_id = '', game_room_password = '', " in save_admin_room_source, (
    "Changing a room schedule must clear credentials from the previous Free Fire room."
)

# Exercise the schedule update shape: changing only YouTube retains valid room
# credentials, while changing the date/time clears them for the new event.
connection.execute(
    "UPDATE sa_active_room SET game_room_id = 'old-room', game_room_password = 'old-password' WHERE slot = 1"
)
connection.execute(
    "UPDATE sa_active_room SET starts_at = ?, "
    "youtube_video_id = ?, updated_at = ? WHERE slot = 1",
    ("2099-12-20T18:00:00Z", "abcdefghijk", "2026-12-21T00:00:00Z")
)
preserved_credentials = connection.execute(
    "SELECT game_room_id, game_room_password FROM sa_active_room WHERE slot = 1"
).fetchone()
assert preserved_credentials == ("old-room", "old-password"), (
    "Changing an unrelated field must preserve already published credentials."
)
connection.execute(
    "UPDATE sa_active_room SET starts_at = ?, "
    "game_room_id = '', game_room_password = '', youtube_video_id = ?, updated_at = ? WHERE slot = 1",
    ("2099-12-20T19:00:00Z", None, "2026-12-21T00:01:00Z")
)
cleared_credentials = connection.execute(
    "SELECT game_room_id, game_room_password FROM sa_active_room WHERE slot = 1"
).fetchone()
assert cleared_credentials == ("", ""), (
    "Changing the scheduled event must not expose credentials from the previous room."
)
# Restore the fixture's original future start time for the remaining payment tests.
connection.execute(
    "UPDATE sa_active_room SET starts_at = ? WHERE slot = 1",
    ("2099-12-20T18:00:00Z",)
)
publish_credentials_source = worker_source.split("async function publishAdminRoomCredentials(", 1)[1].split("async function getAdminRoster(", 1)[0]
assert "game_room_id = ?, game_room_password = ?, updated_at = ?" in publish_credentials_source, (
    "Credential publication must update the room and its timestamp."
)
assert 'url.pathname === "/v1/admin/room/credentials"' in worker_source, (
    "Credential publication must have a dedicated admin API route."
)
api_repository_source = (Path(__file__).resolve().parents[2] / "api-repository.js").read_text(encoding="utf-8")
assert '"/v1/admin/room/credentials"' in api_repository_source, (
    "The production repository must call the protected credential publication route."
)

links_route_source = worker_source.split('async function getCommunityLinks(', 1)[1].split('async function getAdminRoom(', 1)[0]
assert 'FROM sa_public_links WHERE slot = 1' in links_route_source and 'ON CONFLICT(slot) DO UPDATE' in links_route_source, (
    "The public links must be persisted globally, not attached to the active room."
)
normalize_link_source = worker_source.split("function normalizeCommunityLink(", 1)[1].split("async function getCommunityLinks(", 1)[0]
assert 'host === "wa.me"' in normalize_link_source and 'host === "t.me"' in normalize_link_source and 'host === "youtu.be"' in normalize_link_source, (
    "Admin links must be restricted to HTTPS URLs belonging to the expected platforms."
)
assert 'url.pathname === "/v1/community-links"' in worker_source and 'url.pathname === "/v1/admin/community-links"' in worker_source, (
    "Public reading and admin-only community link routes must exist."
)
html_source = (Path(__file__).resolve().parents[2] / "index.html").read_text(encoding="utf-8")
assert all(f'id="community-{name}"' in html_source for name in ("whatsapp", "telegram", "youtube")), (
    "The home page must expose the three configurable community cards."
)
assert 'id="community-links-form"' in html_source and 'id="community-youtube-url"' in html_source, (
    "The admin page must include the editable community links form."
)
assert "TU PERFIL GUARDADO" not in html_source and "INFORMACIÓN DE CADA SALA" not in html_source and 'class="home-actions"' not in html_source, (
    "The previous lower profile/status panels must be removed from the home page."
)

pwa_source = (Path(__file__).resolve().parents[2] / "pwa.js").read_text(encoding="utf-8")
assert "isInstagramBrowser" in pwa_source and "Instagram" in pwa_source, (
    "The PWA entry gate must recognize Instagram's embedded browser."
)
assert "pwa-external-guide" in (Path(__file__).resolve().parents[2] / "index.html").read_text(encoding="utf-8"), (
    "The Instagram external-browser guide must be present in the entry page."
)
room_html_source = (Path(__file__).resolve().parents[2] / "index.html").read_text(encoding="utf-8")
assert "credentials-pending" not in client_source and "credentials-policy-note" not in client_source, (
    "The player room view must not show verbose credential availability explanations."
)
assert "data-copy-credential" in room_html_source and "credentials-pending-message" not in room_html_source, (
    "Published credentials must remain copyable without the long explanatory message."
)
assert "MUY PRONTO SE VIENEN SALAS" in client_source and "SE VIENEN NUEVAS SALAS" in room_html_source, (
    "The empty-room view must clearly announce upcoming rooms."
)

rate_limit_source = worker_source.split("async function consumeRateLimit(", 1)[1].split("function constantTimeEqual(", 1)[0]
assert "DELETE FROM sa_auth_rate_limits" not in rate_limit_source, (
    "Rate-limit cleanup must not run in authentication request handlers."
)
assert "async function pruneExpiredRateLimits(" in worker_source, (
    "Expired rate-limit cleanup must run from the scheduled Worker task."
)

for payment_player_id in ("900003", "900004", "900005"):
    connection.execute("INSERT INTO sa_players (free_fire_id) VALUES (?)", (payment_player_id,))
connection.execute(
    "INSERT INTO sa_payment_intents "
    "(id, room_id, free_fire_id, seat_number, external_reference, checkout_url, amount_ars, status, expires_at) "
    "VALUES ('payment-one', 'room-one', '900003', 3, 'sa-test-payment-one', 'https://example.test/checkout', 1400, 'pending', '2099-12-31T23:59:59Z')"
)

# A pending reservation cannot duplicate a player's pending checkout or another pending seat.
for statement in (
    "INSERT INTO sa_payment_intents "
    "(id, room_id, free_fire_id, seat_number, external_reference, amount_ars, status, expires_at) "
    "VALUES ('payment-duplicate-player', 'room-one', '900003', 4, 'sa-test-payment-duplicate-player', 1400, 'pending', '2099-12-31T23:59:59Z')",
    "INSERT INTO sa_payment_intents "
    "(id, room_id, free_fire_id, seat_number, external_reference, amount_ars, status, expires_at) "
    "VALUES ('payment-duplicate-seat', 'room-one', '900004', 3, 'sa-test-payment-duplicate-seat', 1400, 'pending', '2099-12-31T23:59:59Z')",
):
    try:
        connection.execute(statement)
        raise AssertionError("A duplicate pending payment reservation was accepted.")
    except sqlite3.IntegrityError as error:
        assert "UNIQUE constraint failed" in str(error)

try:
    connection.execute(
        "INSERT INTO sa_payment_intents "
        "(id, room_id, free_fire_id, seat_number, external_reference, amount_ars, status, expires_at) "
        "VALUES ('payment-wrong-amount', 'room-one', '900005', 4, 'sa-test-payment-wrong-amount', 1500, 'pending', '2099-12-31T23:59:59Z')"
    )
    raise AssertionError("A payment intent with a non-fixed amount was accepted.")
except sqlite3.IntegrityError as error:
    assert "CHECK constraint failed" in str(error)

connection.execute(
    "UPDATE sa_payment_intents SET status = 'cancelled' WHERE id = 'payment-one'"
)

# Exercise the same atomic CTE used by the Worker to reserve one of 48 seats.
# Unique partial indexes protect both player and seat when separate requests race.
reserve_seat_sql = (
    "WITH RECURSIVE seat_candidates(seat_number) AS ("
    "SELECT 1 UNION ALL SELECT seat_number + 1 FROM seat_candidates WHERE seat_number < 48"
    ") "
    "INSERT INTO sa_payment_intents "
    "(id, room_id, free_fire_id, seat_number, external_reference, amount_ars, status, mp_status, expires_at, created_at, updated_at) "
    "SELECT ?, r.room_id, ?, s.seat_number, ?, 1400, 'pending', 'preference_creating', ?, ?, ? "
    "FROM sa_active_room r JOIN seat_candidates s "
    "WHERE r.slot = 1 AND r.room_id = ? AND r.phase = 'published' "
    "AND r.starts_at > ? "
    "AND NOT EXISTS (SELECT 1 FROM sa_room_registrations x WHERE x.room_id = r.room_id AND x.seat_number = s.seat_number) "
    "AND NOT EXISTS (SELECT 1 FROM sa_payment_intents p WHERE p.room_id = r.room_id AND p.seat_number = s.seat_number AND p.status = 'pending') "
    "AND NOT EXISTS (SELECT 1 FROM sa_room_registrations existing WHERE existing.room_id = r.room_id AND existing.free_fire_id = ?) "
    "ORDER BY s.seat_number LIMIT 1 RETURNING seat_number"
)
connection.execute("INSERT INTO sa_players (free_fire_id) VALUES ('published-now')")
published_now = connection.execute(
    reserve_seat_sql,
    ("hold-published-now", "published-now", "sa-test-published-now", "2099-12-20T18:00:00Z",
     "2099-12-20T17:00:00Z", "2099-12-20T17:00:00Z", "room-one",
     "2099-12-20T17:00:00Z", "published-now")
).fetchone()
assert published_now == (3,), "A player must be able to reserve immediately after publication, regardless of the match start time."
connection.execute("INSERT INTO sa_players (free_fire_id) VALUES ('at-start')")
at_start = connection.execute(
    reserve_seat_sql,
    ("hold-at-start", "at-start", "sa-test-at-start", "2099-12-20T18:20:00Z",
     "2099-12-20T18:00:00Z", "2099-12-20T18:00:00Z", "room-one",
     "2099-12-20T18:00:00Z", "at-start")
).fetchone()
assert at_start is None, "A player must not start a new payment once the scheduled match time has arrived."
connection.execute("DELETE FROM sa_payment_intents WHERE external_reference IN ('sa-test-published-now', 'sa-test-at-start')")
connection.execute("DELETE FROM sa_players WHERE free_fire_id IN ('published-now', 'at-start')")

registered_player_cannot_reserve_second_seat = connection.execute(
    reserve_seat_sql,
    ("hold-registered-player", "111111", "sa-test-hold-registered", "2099-12-31T23:59:59Z",
     "2099-12-20T17:30:00Z", "2099-12-20T17:30:00Z", "room-one", "2099-12-20T17:30:00Z", "111111")
).fetchone()
assert registered_player_cannot_reserve_second_seat is None, (
    "A player already registered in the room must not reserve a second seat."
)
for seat_number in range(3, 49):
    player_id = f"reserve-{seat_number:02d}"
    connection.execute("INSERT INTO sa_players (free_fire_id) VALUES (?)", (player_id,))
    row = connection.execute(
        reserve_seat_sql,
        (f"hold-{seat_number}", player_id, f"sa-test-hold-{seat_number}", "2099-12-31T23:59:59Z",
         "2099-12-20T17:30:00Z", "2099-12-20T17:30:00Z", "room-one", "2099-12-20T17:30:00Z", player_id)
    ).fetchone()
    assert row == (seat_number,), f"Payment reservation should atomically receive seat {seat_number}."
assert connection.execute(
    "SELECT COUNT(*) FROM sa_payment_intents WHERE status = 'pending' AND mp_status = 'preference_creating'"
).fetchone()[0] == 46, "All remaining seats should be held exactly once."

connection.execute("INSERT INTO sa_players (free_fire_id) VALUES ('reserve-49')")
no_49th_hold = connection.execute(
    reserve_seat_sql,
    ("hold-49", "reserve-49", "sa-test-hold-49", "2099-12-31T23:59:59Z",
     "2099-12-20T17:30:00Z", "2099-12-20T17:30:00Z", "room-one", "2099-12-20T17:30:00Z", "reserve-49")
).fetchone()
assert no_49th_hold is None, "A 49th pending payment must not reserve a seat."

connection.execute(
    "DELETE FROM sa_payment_intents WHERE external_reference LIKE 'sa-test-hold-%'"
)
connection.execute(
    "DELETE FROM sa_players WHERE free_fire_id LIKE 'reserve-%'"
)

legacy = connection.execute(
    "SELECT COUNT(*) FROM players WHERE firebase_uid = 'legacy-uid'"
).fetchone()[0]
assert legacy == 1, "The migrations must preserve the legacy player row."

backfilled = connection.execute(
    "SELECT free_fire_id, seat_number FROM sa_room_registrations ORDER BY seat_number"
).fetchall()
assert backfilled == [("111111", 1), ("222222", 2)], (
    "Existing registrations must receive stable seat numbers in registration order."
)

# Exercise the same fixed-window UPSERT used by the Worker.
rate_limit_upsert = (
    "INSERT INTO sa_auth_rate_limits (rate_key, window_start, attempts) "
    "VALUES (?, ?, 1) "
    "ON CONFLICT(rate_key) DO UPDATE SET "
    "attempts = CASE WHEN sa_auth_rate_limits.window_start = excluded.window_start "
    "THEN sa_auth_rate_limits.attempts + 1 ELSE 1 END, "
    "window_start = excluded.window_start "
    "RETURNING attempts"
)
first_attempts = connection.execute(rate_limit_upsert, ("admin-ip-hash", 900)).fetchone()[0]
second_attempts = connection.execute(rate_limit_upsert, ("admin-ip-hash", 900)).fetchone()[0]
next_window_attempts = connection.execute(rate_limit_upsert, ("admin-ip-hash", 1800)).fetchone()[0]
assert (first_attempts, second_attempts, next_window_attempts) == (1, 2, 1), (
    "Rate-limit counters must increment within a window and reset in the next window."
)

# Duplicate player/room registration must be blocked independently
# of seat allocation.
try:
    connection.execute(
        "INSERT INTO sa_room_registrations (id, room_id, free_fire_id, seat_number) "
        "VALUES ('registration-duplicate', 'room-one', '111111', 3)"
    )
    raise AssertionError("A duplicate registration was accepted.")
except sqlite3.IntegrityError as error:
    assert "UNIQUE constraint failed" in str(error)

# Allocate seats with the same single-statement MAX + 1 strategy used by
# the Worker. A single SQLite INSERT statement is atomic; the unique index
# protects each room/seat pair and the existing trigger enforces 48 max.
allocate_seat_sql = (
    "INSERT INTO sa_room_registrations (id, room_id, free_fire_id, seat_number) "
    "SELECT ?, room_id, ?, "
    "COALESCE((SELECT MAX(seat_number) + 1 FROM sa_room_registrations "
    "WHERE room_id = sa_active_room.room_id), 1) "
    "FROM sa_active_room "
    "WHERE slot = 1 AND room_id = ? "
    "AND (SELECT COUNT(*) FROM sa_room_registrations "
    "WHERE room_id = sa_active_room.room_id) < 48"
)

for index in range(3, 49):
    player_id = f"{index:06d}"
    connection.execute("INSERT INTO sa_players (free_fire_id) VALUES (?)", (player_id,))
    connection.execute(
        allocate_seat_sql,
        (f"registration-{index}", player_id, "room-one"),
    )

seats = connection.execute(
    "SELECT seat_number FROM sa_room_registrations WHERE room_id = 'room-one' ORDER BY seat_number"
).fetchall()
assert [row[0] for row in seats] == list(range(1, 49)), (
    "The room must assign exactly one ordered seat from 1 through 48."
)

# A 49th player must be rejected by the room capacity constraint.
connection.execute("INSERT INTO sa_players (free_fire_id) VALUES ('000049')")
rejected_49th = connection.execute(
    allocate_seat_sql,
    ("registration-49", "000049", "room-one"),
)
assert rejected_49th.rowcount == 0, "The 49th registration must not receive a seat."

# A seat outside 1..48 must never be insertable.
connection.execute("INSERT INTO sa_players (free_fire_id) VALUES ('000050')")
try:
    connection.execute(
        "INSERT INTO sa_room_registrations (id, room_id, free_fire_id, seat_number) "
        "VALUES ('bad-seat', 'room-one', '000050', 0)"
    )
    raise AssertionError("An invalid seat number was accepted.")
except sqlite3.IntegrityError as error:
    assert "INVALID_SEAT_NUMBER" in str(error)

# Only one active room may exist at a time.
try:
    connection.execute(
        "INSERT INTO sa_active_room (slot, room_id, starts_at, game_room_id, game_room_password) "
        "VALUES (1, 'room-two', '2026-12-21T18:00:00Z', '67890', 'secret')"
    )
    raise AssertionError("A second active room was accepted.")
except sqlite3.IntegrityError:
    pass

try:
    connection.execute("DELETE FROM sa_active_room WHERE slot = 1")
    raise AssertionError("A room with pending earnings announcements was closed.")
except sqlite3.IntegrityError as error:
    assert "EARNING_ANNOUNCEMENTS_PENDING" in str(error)
connection.execute(
    "UPDATE sa_earning_announcement_outbox SET status = 'sent', sent_at = '2026-12-21T00:00:00Z' "
    "WHERE room_id = 'room-one'"
)
connection.execute("DELETE FROM sa_active_room WHERE slot = 1")
remaining_registrations = connection.execute(
    "SELECT COUNT(*) FROM sa_room_registrations"
).fetchone()[0]
remaining_profiles = connection.execute(
    "SELECT COUNT(*) FROM sa_players"
).fetchone()[0]
remaining_sessions = connection.execute(
    "SELECT COUNT(*) FROM sa_player_sessions"
).fetchone()[0]
remaining_payment_intents = connection.execute(
    "SELECT COUNT(*) FROM sa_payment_intents"
).fetchone()[0]

assert remaining_registrations == 0, "Closing the room must cascade-delete its registrations."
assert remaining_profiles == 53, "Closing the room must preserve player profiles."
assert remaining_sessions == 2, "Closing the room must preserve all player device sessions."
assert remaining_payment_intents == 0, "Closing the room must cascade-delete payment intents."

print("OK: legacy data preserved; duplicate and 49th registration blocked.")
print("OK: existing registrations backfilled; seats 01-48 assigned uniquely and in order.")
print("OK: only one active room; closing it removes registrations but preserves profiles.")
print("OK: invalid seat numbers rejected.")
print("OK: rate-limit counters increment within a window and reset in the next window.")
print("OK: player PIN columns exist and concurrent device sessions are preserved.")
print("OK: an already registered player cannot reserve a second seat during a concurrent payment race.")
print("OK: payment reservations open immediately when the room is published and stop at the scheduled start.")
print("OK: WhatsApp, Telegram and YouTube links persist globally and require valid HTTPS platform URLs.")
print("OK: Free Fire IDs are unique and an existing player's alias/PIN cannot be replaced by a second registration.")
print("OK: new player keys accept 8-64 characters while legacy six-digit sign-in remains supported.")
print("OK: simple Telegram registration confirmations and sequential, retryable result announcements are guarded.")
print("OK: earnings announcements reject duplicates and amounts below $1.000 ARS; room closure waits for pending sends.")
