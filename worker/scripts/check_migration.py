from pathlib import Path
import sqlite3

migration_path = Path(__file__).resolve().parents[1] / "migrations" / "0001_salas_argentina.sql"
connection = sqlite3.connect(":memory:")
connection.execute("PRAGMA foreign_keys = ON")

# Simulate the existing legacy table and one old player. The new migration
# must leave this legacy data untouched.
connection.executescript("""
CREATE TABLE players (
  firebase_uid TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  nickname TEXT NOT NULL,
  game_id TEXT NOT NULL UNIQUE
);
INSERT INTO players VALUES ('legacy-uid', 'legacy@example.test', 'Legacy', '999000');
""")

connection.executescript(migration_path.read_text(encoding="utf-8"))

legacy = connection.execute(
    "SELECT COUNT(*) FROM players WHERE firebase_uid = 'legacy-uid'"
).fetchone()[0]
assert legacy == 1, "The migration must preserve the legacy player row."

connection.execute("INSERT INTO sa_players (free_fire_id) VALUES ('111111')")
connection.execute(
    "INSERT INTO sa_player_sessions (free_fire_id, token_hash) VALUES ('111111', 'hash-one')"
)
connection.execute(
    "INSERT INTO sa_active_room (slot, room_id, starts_at, game_room_id, game_room_password) "
    "VALUES (1, 'room-one', '2026-12-17T18:00:00Z', '12345', 'secret')"
)
connection.execute(
    "INSERT INTO sa_room_registrations (id, room_id, free_fire_id) "
    "VALUES ('registration-one', 'room-one', '111111')"
)

try:
    connection.execute(
        "INSERT INTO sa_room_registrations (id, room_id, free_fire_id) "
        "VALUES ('registration-duplicate', 'room-one', '111111')"
    )
    raise AssertionError("A duplicate registration was accepted.")
except sqlite3.IntegrityError:
    pass

for index in range(2, 49):
    player_id = f"{index:06d}"
    connection.execute(
        "INSERT INTO sa_players (free_fire_id) VALUES (?)", (player_id,)
    )
    connection.execute(
        "INSERT INTO sa_room_registrations (id, room_id, free_fire_id) "
        "VALUES (?, 'room-one', ?)",
        (f"registration-{index}", player_id),
    )

connection.execute("INSERT INTO sa_players (free_fire_id) VALUES ('000049')")
try:
    connection.execute(
        "INSERT INTO sa_room_registrations (id, room_id, free_fire_id) "
        "VALUES ('registration-49', 'room-one', '000049')"
    )
    raise AssertionError("The 49th registration was accepted.")
except sqlite3.IntegrityError as error:
    assert "ROOM_FULL" in str(error), f"Unexpected capacity error: {error}"

try:
    connection.execute(
        "INSERT INTO sa_active_room (slot, room_id, starts_at, game_room_id, game_room_password) "
        "VALUES (1, 'room-two', '2026-12-18T18:00:00Z', '67890', 'secret')"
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

assert remaining_registrations == 0, "Closing the room must cascade-delete its registrations."
assert remaining_profiles == 49, "Closing the room must preserve player profiles."
assert remaining_sessions == 1, "Closing the room must preserve player sessions."

print("OK: legacy data preserved; duplicate and 49th registration blocked;")
print("OK: only one active room; closing it removes registrations but preserves profiles.")
