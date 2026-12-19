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
connection.execute("INSERT INTO sa_active_room (slot, room_id, starts_at, game_room_id, game_room_password) VALUES (1, 'room-one', '2026-12-20T18:00:00Z', '12345', 'secret')")
connection.execute("INSERT INTO sa_room_registrations (id, room_id, free_fire_id, registered_at) VALUES ('registration-one', 'room-one', '111111', '2026-12-17T10:00:00Z')")
connection.execute("INSERT INTO sa_room_registrations (id, room_id, free_fire_id, registered_at) VALUES ('registration-two', 'room-one', '222222', '2026-12-17T10:01:00Z')")

connection.executescript((migration_dir / "0003_seats_youtube.sql").read_text(encoding="utf-8"))

# Add payment intents and temporary seat reservations.
connection.executescript((migration_dir / "0004_mercadopago_payments.sql").read_text(encoding="utf-8"))

# Add PIN-protected player accounts and multi-device sessions.
connection.executescript((migration_dir / "0005_player_pin_sessions.sql").read_text(encoding="utf-8"))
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
