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
connection.executescript((migration_dir / "0010_manual_rooms_history.sql").read_text(encoding="utf-8"))
connection.executescript((migration_dir / "0011_operator_controls.sql").read_text(encoding="utf-8"))
connection.executescript((migration_dir / "0012_instagram_profiles.sql").read_text(encoding="utf-8"))

# The active v1 room and every current registration must be copied into v2 history.
legacy_v2_room = connection.execute(
    "SELECT room_name, entry_fee_ars, reward_per_kill_ars FROM sa_rooms WHERE room_id = 'room-one'"
).fetchone()
assert legacy_v2_room == ("Sala anterior", 1400, 1000), "The existing room must be archived with its original fee."
legacy_v2_entries = connection.execute(
    "SELECT free_fire_id, nickname, whatsapp, mp_alias, seat_number FROM sa_room_entries "
    "WHERE room_id = 'room-one' ORDER BY seat_number"
).fetchall()
assert legacy_v2_entries == [
    ("111111", "Jugador 111111", None, None, 1),
    ("222222", "Jugador 222222", None, None, 2)
], "Existing player details and seat assignments must be preserved in the new history tables."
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
assert "INSCRIPCIÓN CONFIRMADA" in telegram_source and "TELEGRAM_PUBLIC_CHAT_ID" not in telegram_source, (
    "Telegram notifications must only go to the private administrator chat."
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
assert "LIVE_SYNC_INTERVAL_MS=18000" in client_source, (
    "The public dashboard must refresh frequently enough to reflect current room and ranking changes."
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
manual_source = (Path(__file__).resolve().parents[1] / "src" / "manual.ts").read_text(encoding="utf-8")
public_roster_route = manual_source.split("export async function handleManualPublicWithRoster(", 1)[1].split("export async function handleManualAdmin(", 1)[0]
public_room_dto = manual_source.split("function manualRoomDto(", 1)[1].split("async function loadEntries(", 1)[0]
assert "rank:index+1" in public_room_dto and "whatsappUrl:" in public_room_dto and "amountArs:Number(entry.amount_ars)" in public_room_dto, (
    "The public room cards must expose a ranked roster with validated WhatsApp links and ARS results."
)
public_player_dto = public_room_dto.split("rank:index+1",1)[1]
assert "freeFireId" not in public_player_dto and "mpAlias:" not in public_player_dto, (
    "The public roster must not expose Free Fire IDs or Mercado Pago aliases."
)
assert "seatNumber" not in public_room_dto and "seat_number" not in public_roster_route, (
    "Seat numbers must not appear in the public roster."
)
assert "whatsappUrl:" in public_roster_route and "instagramUrl:" in public_roster_route and "SELECT nickname, whatsapp, instagram_username, kills, amount_ars" in public_roster_route, (
    "The standalone public roster must use validated WhatsApp links and rank data, never raw phone numbers."
)
migration_0011 = (migration_dir / "0011_operator_controls.sql").read_text(encoding="utf-8")
assert "DROP TRIGGER IF EXISTS trg_sa_rooms_limit_two_insert" in migration_0011 and "DROP TRIGGER IF EXISTS trg_sa_rooms_limit_two_update" in migration_0011, (
    "The operator migration must remove the former two-open-room limit."
)
assert "registration_open" in migration_0011 and "sa_app_settings" in migration_0011, (
    "The operator migration must persist manual registration switches and global WhatsApp settings."
)
columns_v3 = {row[1] for row in connection.execute("PRAGMA table_info(sa_rooms)").fetchall()}
assert "registration_open" in columns_v3, "Every room must store a manual registration-open flag."
assert connection.execute("SELECT registration_open FROM sa_rooms WHERE room_id='room-one'").fetchone()[0] == 1, (
    "Existing imported rooms must default to registrations open."
)
assert connection.execute("SELECT setting_value FROM sa_app_settings WHERE setting_key='registration_whatsapp'").fetchone()[0] == "5492617177417", (
    "The default WhatsApp destination must be stored in the database and be editable by administration."
)
assert connection.execute("SELECT COUNT(*) FROM sqlite_master WHERE type='trigger' AND name IN ('trg_sa_rooms_limit_two_insert','trg_sa_rooms_limit_two_update')").fetchone()[0] == 0, (
    "There must be no database trigger limiting concurrent rooms to two."
)
api_repository_source = (Path(__file__).resolve().parents[2] / "api-repository.js").read_text(encoding="utf-8")
html_source = (Path(__file__).resolve().parents[2] / "index.html").read_text(encoding="utf-8")
client_source = (Path(__file__).resolve().parents[2] / "app.js").read_text(encoding="utf-8")
telegram_source = (Path(__file__).resolve().parents[1] / "src" / "telegram.ts").read_text(encoding="utf-8")
worker_source = (Path(__file__).resolve().parents[1] / "src" / "index.ts").read_text(encoding="utf-8")
assert 'url.pathname === "/v2/rooms"' in worker_source and 'url.pathname.startsWith("/v2/admin/")' in worker_source, (
    "The Worker must expose public rooms and protected manual administration routes."
)
assert "sa_rooms" in manual_source and "sa_room_entries" in manual_source and "ROOM_FULL" in manual_source, (
    "Room history must support unlimited rooms and enforce the 48-player capacity."
)
assert "DUPLICATE_PLAYER" in manual_source and "deleteRoom" not in manual_source, (
    "Duplicate registrations must be blocked and room cancellation must be a protected server operation."
)
assert "registration_open" in manual_source and "registrationOpen" in manual_source, (
    "The administrator must control registration availability independently of the room phase."
)
assert "VALUES(?,?,?,?, 'published',0,?,?,?,?)" in manual_source, (
    "New rooms must begin with registration closed until the administrator opens it manually."
)
assert 'SET phase=?' in manual_source and '["published","playing","processing_payments","finished","cancelled"]' in manual_source, (
    "All room phases must be changeable manually without relying on the schedule."
)
assert "starts_at > ?" not in manual_source and "UPDATE sa_rooms SET phase = 'playing'" not in worker_source, (
    "Room phase and registration state must not change automatically when the scheduled hour arrives."
)
assert "PAYOUT_LIMIT_EXCEEDED" in manual_source and "max_kills" in manual_source, (
    "Changing the reward per kill must validate the total payout before updating any player result."
)
assert "searchAdminPlayers" in manual_source and "LIMIT 20" in manual_source and "/v2/admin/players/search" in api_repository_source, (
    "Admin player lookup must be on-demand by ID or WhatsApp and return a bounded result set."
)
assert "savePublicProfile" in manual_source and "/v2/player/profile" in api_repository_source and "PROFILE_RATE_LIMIT" in manual_source, (
    "Players who save their details must become centrally searchable without a player account, with rate limiting."
)
assert "auth_pin_hash IS NULL" in manual_source, (
    "Public profile saves must not overwrite existing protected player PIN accounts."
)
assert "cancelRoom" in manual_source and "historyPreserved:true" in manual_source and "removeRoomPlayer" in manual_source and "profilePreserved:true" in manual_source, (
    "Room cancellation must preserve its history and player removal must preserve the global profile."
)
assert "whatsappUrl:" in public_room_dto and "https://wa.me/549" in public_room_dto and "mpAlias:" in public_room_dto, (
    "Public DTOs may contain a validated WhatsApp link but must keep Mercado Pago aliases in admin-only DTOs."
)
assert "Access-Control-Allow-Methods" in worker_source and "DELETE" in worker_source, (
    "Browser preflight must allow the new protected DELETE operations."
)
assert "ON CONFLICT(free_fire_id) DO UPDATE SET nickname = excluded.nickname" in manual_source, (
    "A manually registered player must remain a reusable admin profile without player login."
)
assert "PLAYER_TOKEN_KEY" not in api_repository_source and "createCheckoutForRoom" not in api_repository_source, (
    "The player-facing client must not use player sessions or automated checkout."
)
assert "sa.local.profile.v1" in client_source and "repository.savePublicProfile" in client_source, (
    "Player details must be stored locally and saved to the central reusable profile directory."
)
assert "data-add-player" in client_source and "data-update-kills" in client_source and "data-delete-player" in client_source, (
    "The admin dashboard must allow player addition, result entry from the start, and player removal."
)
assert "roomPanelPresentation" in client_source and "roomStatusPanelHtml" in client_source and "syncRoomStatusPanel" in client_source, (
    "The primary room status panel must reflect the manual phase in both public and admin room cards."
)
assert "room-state-panel-playing" in (Path(__file__).resolve().parents[2] / "styles.css").read_text(encoding="utf-8") and "room-state-panel-results" in (Path(__file__).resolve().parents[2] / "styles.css").read_text(encoding="utf-8"), (
    "Playing and results states must have distinct visual treatments."
)
assert "data-delete-room" in client_source and "data-change-phase" in client_source and "data-registration-toggle" in client_source, (
    "The admin dashboard must provide room cancellation and manual phase/registration controls."
)
assert "data-search-player" in client_source and "repository.searchPlayers" in client_source and 'id="admin-settings-form"' in html_source, (
    "The admin dashboard must provide on-demand profile search and editable WhatsApp destination."
)
assert "LIMIT ? OFFSET ?" in manual_source and "nextOffset" in manual_source and "hasMore" in manual_source, (
    "Admin history must be paginated so older rooms remain accessible without loading the full database at once."
)
assert "room-live-frame" in client_source and "youtube-nocookie.com/embed/" in client_source and "MIRAR EN YOUTUBE" in client_source, (
    "Each room must show its YouTube stream inline and provide a separate YouTube link."
)
assert "America/Argentina/Mendoza" in client_source and "UTC−3" in client_source and "welcome-player-name" in client_source, (
    "The public dashboard must show Argentina time and animate the saved player nickname."
)
assert 'id="public-rooms"' in html_source and 'id="local-profile-form"' in html_source and 'id="room-form"' in html_source, (
    "The simplified page must expose public rooms, profile details and admin room creation."
)
assert "No necesitás crear una cuenta" not in html_source and "HASTA 2 SALAS ABIERTAS" not in html_source, (
    "The public UI must remove explanatory profile text and the two-room limit label."
)
config_source = (Path(__file__).resolve().parents[2] / "config.js").read_text(encoding="utf-8")
assert 'whatsappNumber: "5492617177417"' in config_source, (
    "The WhatsApp registration action must retain the confirmed default destination."
)
public_roster_client = client_source.split("function rosterHtml(", 1)[1].split("function roomCard(", 1)[0]
assert "freeFireId" not in public_roster_client and "mpAlias" not in public_roster_client and "seatNumber" not in public_roster_client, (
    "The public roster UI must never display IDs, Mercado Pago aliases or seat positions."
)
assert "player-whatsapp-link" in public_roster_client and "whatsappUrl" in public_roster_client, (
    "The public roster UI must show a WhatsApp link for each valid player contact without displaying the number."
)
assert 'id="community-whatsapp"' not in html_source and 'id="community-telegram"' not in html_source and 'id="community-youtube"' not in html_source, (
    "The home screen must not act as a hub for social network links."
)
assert "TELEGRAM_PUBLIC_CHAT_ID" not in telegram_source and "chat_id: env.TELEGRAM_CHAT_ID" in telegram_source, (
    "All Telegram delivery must be restricted to the private admin chat."
)
assert "FEATURE_RETIRED" in worker_source and "pagos se gestionan manualmente" in worker_source, (
    "Old player authentication and Mercado Pago checkout endpoints must be retired."
)
assert 'url.pathname.startsWith("/v1/rooms/active/")' in worker_source and 'url.pathname.startsWith("/v1/payments/")' in worker_source, (
    "Every legacy active-room player endpoint and Mercado Pago route must be retired."
)
pwa_source = (Path(__file__).resolve().parents[2] / "pwa.js").read_text(encoding="utf-8")
assert 'import("./app.js?v=sa-app-sa-room-state-nickname-unicode-20270102-v1' in pwa_source and "pwa-install-required" not in pwa_source, (
    "The web application must open without forcing installation."
)
assert "savePublicProfile(profile)" in api_repository_source and "getAdminSettings()" in api_repository_source and "saveAdminSettings(" in api_repository_source, (
    "The connected API repository must expose public profile and admin settings operations."
)
assert "function syncPublicRoomCard" in client_source and "root.innerHTML=active.map" not in client_source, (
    "Public room polling must preserve the YouTube iframe instead of rebuilding the room list."
)
assert "adminRoomsSnapshot" in client_source and "pendingAdminRender" in client_source and "adminSettingsDirty" in client_source, (
    "Admin polling must not rebuild focused forms or overwrite unsaved configuration inputs."
)
assert "data-toggle-admin-players" in client_source and "public-player-podium" in client_source and "public-player-scroll" in client_source, (
    "Public ranking and admin player lists must use the podium and internal scroll controls."
)
assert 'id="local-instagram"' in html_source and "instagramUsername" in client_source and "instagramUrl" in client_source, (
    "Player profiles and contact cards must support optional Instagram usernames and links."
)
assert "HISTORIAL" not in html_source and "load-more-history" not in html_source, (
    "The administration interface must show active rooms only, without a history section."
)
manifest_source = (Path(__file__).resolve().parents[2] / "manifest.webmanifest").read_text(encoding="utf-8")
assert '"src": "./icons/salas-192.png"' in manifest_source and '"sizes": "192x192"' in manifest_source and '"sizes": "512x512"' in manifest_source, (
    "The manifest must use the supplied Salas Argentina brand artwork."
)
assert "beforeinstallprompt" in pwa_source and "appinstalled" in pwa_source and "sa-install-prompt" in (Path(__file__).resolve().parents[2] / "styles.css").read_text(encoding="utf-8"), (
    "Mobile users must receive a dismissible PWA installation invitation without blocking normal web access."
)
assert '<div class="app-splash"' not in html_source and "welcome-brand-art" not in html_source, (
    "The brand artwork must be limited to the app icon and top-left header, not a splash screen or welcome panel."
)
assert "https://gamecoach.gg/games/free-fire/bermuda/images/bermuda-callouts-v3.webp" in client_source and "data-fallback" in client_source and "MAPA: GAMECOACH" in client_source, (
    "The room map must display the authentic Bermuda overlay, include attribution, and retain a local fallback."
)
assert "icons/salas-192.png" in (Path(__file__).resolve().parents[2] / "service-worker.js").read_text(encoding="utf-8"), (
    "The brand image must be available through the service-worker shell cache."
)
instagram_columns = {
    row[1] for row in connection.execute("PRAGMA table_info(sa_players)").fetchall()
}
room_instagram_columns = {
    row[1] for row in connection.execute("PRAGMA table_info(sa_room_entries)").fetchall()
}
assert "instagram_username" in instagram_columns and "instagram_username" in room_instagram_columns, (
    "Reusable player profiles and room registrations must store an optional Instagram username."
)
connection.execute("UPDATE sa_players SET instagram_username = 'jugador.test_1' WHERE free_fire_id = '111111'")
connection.execute("UPDATE sa_room_entries SET instagram_username = 'jugador.test_1' WHERE free_fire_id = '111111'")
assert connection.execute("SELECT instagram_username FROM sa_room_entries WHERE free_fire_id = '111111'").fetchone()[0] == "jugador.test_1", (
    "A room entry must retain its optional Instagram handle."
)
try:
    connection.execute("UPDATE sa_room_entries SET instagram_username = 'jugador/test' WHERE free_fire_id = '111111'")
    raise AssertionError("An invalid Instagram username was accepted.")
except sqlite3.IntegrityError as error:
    assert "CHECK constraint failed" in str(error)
assert "instagramUrl:" in public_room_dto and "instagramUsername:" in public_room_dto, (
    "Public and administrative room DTOs must expose only the intended Instagram URL or username."
)
assert "function parseFreeFireNickname(value: unknown): string | null" in manual_source and "Array.from(value).length" in manual_source, (
    "Free Fire nicknames must be validated by Unicode code point count without stripping special or invisible characters."
)
manual_add_source = manual_source.split("async function addManualEntry(", 1)[1].split("async function updateManualKills(", 1)[0]
manual_profile_source = manual_source.split("async function savePublicProfile(", 1)[1].split("async function cancelRoom(", 1)[0]
assert "parseFreeFireNickname(body.nickname)" in manual_add_source and "parseFreeFireNickname(body.nickname)" in manual_profile_source, (
    "Both admin registration and player profile saves must use the shared Unicode nickname validator."
)
assert "body.nickname.trim()" not in manual_add_source and "body.nickname.trim()" not in manual_profile_source, (
    "The Worker must not trim or otherwise normalize exact Free Fire nicknames."
)
assert "validFreeFireNickname" in client_source and 'maxlength="160"' in html_source and 'maxlength="160"' in client_source, (
    "Public and admin nickname inputs must allow up to 80 Unicode code points, including supplementary characters."
)
assert "nickname.toLocaleUpperCase" not in client_source and 'nickname:$(\"local-nickname\").value' in client_source, (
    "The client must preserve and display the exact nickname rather than transforming it."
)
special_nickname = "Val\\u3164\\u200b\\u200d✨e\\u0301"
connection.execute("UPDATE sa_players SET nickname = ? WHERE free_fire_id = '111111'", (special_nickname,))
connection.execute("UPDATE sa_room_entries SET nickname = ? WHERE free_fire_id = '111111'", (special_nickname,))
assert connection.execute("SELECT nickname FROM sa_players WHERE free_fire_id = '111111'").fetchone()[0] == special_nickname
assert connection.execute("SELECT nickname FROM sa_room_entries WHERE free_fire_id = '111111'").fetchone()[0] == special_nickname, (
    "The database must preserve invisible format characters, emoji and combining marks exactly."
)
assert "parseInstagramUsername" in manual_source and "INVALID_INSTAGRAM" in manual_source, (
    "Instagram usernames must be normalized and validated before they reach D1."
)
assert "ORDER BY CASE WHEN r.phase = 'playing' THEN 0" in manual_source and "CASE WHEN r.phase = 'published' THEN r.starts_at END ASC" in manual_source, (
    "Public and admin room lists must place playing rooms first, then upcoming rooms by nearest start time."
)
assert "AbortSignal.timeout" in api_repository_source and "sessionStorage" in api_repository_source, (
    "Only the short-lived admin session may be stored by the API client, with bounded requests when supported."
)
assert "ARREPENTIMIENTO" not in html_source and "BAJA DE SERVICIOS" not in html_source, (
    "The public app must not display the removed footer links."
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

assert remaining_registrations == 0, "The retired v1 active-room row must be empty after legacy cleanup."
assert remaining_profiles == 53, "Legacy player profiles must remain preserved."
assert remaining_sessions == 2, "Legacy player sessions must remain preserved."
assert remaining_payment_intents == 0, "Legacy payment intents must remain scoped to the retired v1 room."

# V2 room and player history is independent and survives the legacy active-room cleanup.
preserved_v2_entries = connection.execute(
    "SELECT COUNT(*) FROM sa_room_entries WHERE room_id = 'room-one'"
).fetchone()[0]
assert preserved_v2_entries == 2, "Historical v2 registrations must survive deletion of the old active-room row."

connection.execute(
    "INSERT INTO sa_rooms (room_id, room_name, starts_at, phase, entry_fee_ars, reward_per_kill_ars) "
    "VALUES ('room-two', 'Sala de prueba 2', '2099-12-21T18:00:00Z', 'published', 1300, 1000)"
)
for room_id in ("room-three","room-four","room-five","room-six"):
    connection.execute(
        "INSERT INTO sa_rooms (room_id, room_name, starts_at, phase) VALUES (?, ?, '2099-12-22T18:00:00Z', 'published')",
        (room_id, f"Sala {room_id}")
    )
assert connection.execute("SELECT COUNT(*) FROM sa_rooms WHERE phase NOT IN ('finished','cancelled')").fetchone()[0] >= 5, (
    "The operator system must permit five or more concurrent published rooms."
)
connection.execute("UPDATE sa_rooms SET registration_open = 0 WHERE room_id = 'room-two'")
assert connection.execute("SELECT registration_open FROM sa_rooms WHERE room_id = 'room-two'").fetchone()[0] == 0, (
    "The administrator must be able to close registration independently of the room phase."
)
connection.execute("UPDATE sa_rooms SET phase = 'playing' WHERE room_id = 'room-two'")
assert connection.execute("SELECT phase FROM sa_rooms WHERE room_id = 'room-two'").fetchone()[0] == 'playing', (
    "Room phases must be directly controlled by the administrator."
)
connection.execute("UPDATE sa_rooms SET phase = 'finished', finished_at = '2026-12-30T12:00:00Z' WHERE room_id = 'room-one'")

for seat_number in range(1, 49):
    connection.execute(
        "INSERT INTO sa_room_entries "
        "(entry_id, room_id, free_fire_id, nickname, whatsapp, mp_alias, seat_number, entry_fee_ars) "
        "VALUES (?, 'room-two', ?, ?, '2611234567', 'jugador.mp', ?, 1300)",
        (f"manual-entry-{seat_number}", f"manual-{seat_number}", f"Jugador {seat_number}", seat_number)
    )
try:
    connection.execute(
        "INSERT INTO sa_room_entries "
        "(entry_id, room_id, free_fire_id, nickname, whatsapp, mp_alias, seat_number) "
        "VALUES ('manual-entry-49', 'room-two', 'manual-49', 'Jugador 49', '2611234567', 'jugador.mp', 1)"
    )
    raise AssertionError("The 49th manual player was accepted.")
except sqlite3.IntegrityError as error:
    assert "ROOM_FULL" in str(error)

# Removing a player must free an internal slot that the next manual addition can reuse.
connection.execute("DELETE FROM sa_room_entries WHERE entry_id = 'manual-entry-48'")
reused = connection.execute(
    "WITH RECURSIVE seat_candidates(seat_number) AS ("
    "SELECT 1 UNION ALL SELECT seat_number + 1 FROM seat_candidates WHERE seat_number < 48"
    ") "
    "INSERT INTO sa_room_entries (entry_id, room_id, free_fire_id, nickname, whatsapp, mp_alias, "
    "seat_number, entry_fee_ars, kills, amount_ars, registered_at, updated_at) "
    "SELECT 'manual-entry-replacement', r.room_id, 'manual-replacement', 'Jugador Reemplazo', "
    "'2611234567', 'jugador.mp', s.seat_number, r.entry_fee_ars, 0, 0, "
    "'2026-12-30T12:00:00Z', '2026-12-30T12:00:00Z' "
    "FROM sa_rooms r CROSS JOIN seat_candidates s "
    "WHERE r.room_id = 'room-two' AND r.phase NOT IN ('finished','cancelled') "
    "AND (SELECT COUNT(*) FROM sa_room_entries WHERE room_id = r.room_id) < 48 "
    "AND NOT EXISTS (SELECT 1 FROM sa_room_entries WHERE room_id = r.room_id AND seat_number = s.seat_number) "
    "AND NOT EXISTS (SELECT 1 FROM sa_room_entries WHERE room_id = r.room_id AND free_fire_id = 'manual-replacement') "
    "ORDER BY s.seat_number LIMIT 1 RETURNING seat_number"
).fetchone()
assert reused == (48,), "Removing a player must allow the first free slot to be reused without producing seat 49."

connection.execute(
    "UPDATE sa_room_entries SET kills = 15, amount_ars = 15000 WHERE entry_id = 'manual-entry-1'"
)
manual_result = connection.execute(
    "SELECT kills, amount_ars FROM sa_room_entries WHERE entry_id = 'manual-entry-1'"
).fetchone()
assert manual_result == (15, 15000), "Manual kill results and the calculated ARS payout must persist."


print("OK: legacy data preserved; duplicate and 49th registration blocked.")
print("OK: existing registrations backfilled; seats 01-48 assigned uniquely and in order.")
print("OK: legacy profiles remain intact while v2 room registrations survive in history.")
print("OK: invalid seat numbers rejected.")
print("OK: rate-limit counters increment within a window and reset in the next window.")
print("OK: player PIN columns exist and concurrent device sessions are preserved.")
print("OK: an already registered player cannot reserve a second seat during a concurrent payment race.")
print("OK: payment reservations open immediately when the room is published and stop at the scheduled start.")
print("OK: legacy community-link settings remain isolated from the new player flow.")
print("OK: Free Fire IDs are unique and an existing player's alias/PIN cannot be replaced by a second registration.")
print("OK: new player keys accept 8-64 characters while legacy six-digit sign-in remains supported.")
print("OK: Telegram notifications use the private admin chat only.")
print("OK: unlimited concurrent rooms, independent manual registration/phase controls, and kill-based payouts persist.")
print("OK: supplied brand asset, editable destination, public ranking links and on-demand profile search are wired.")
