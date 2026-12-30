-- Manual operations v2: persistent room history and admin-entered registrations.
-- This migration is additive. Existing players, sessions, payment records and rooms remain untouched.
CREATE TABLE IF NOT EXISTS sa_rooms (
  room_id TEXT PRIMARY KEY,
  room_name TEXT NOT NULL CHECK (length(trim(room_name)) BETWEEN 1 AND 80),
  starts_at TEXT NOT NULL,
  youtube_video_id TEXT,
  phase TEXT NOT NULL DEFAULT 'published'
    CHECK (phase IN ('published', 'playing', 'processing_payments', 'finished', 'cancelled')),
  entry_fee_ars INTEGER NOT NULL DEFAULT 1300 CHECK (entry_fee_ars BETWEEN 0 AND 100000000),
  reward_per_kill_ars INTEGER NOT NULL DEFAULT 1000 CHECK (reward_per_kill_ars BETWEEN 0 AND 100000000),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  finished_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_sa_rooms_phase_start
  ON sa_rooms(phase, starts_at);

CREATE INDEX IF NOT EXISTS idx_sa_rooms_history
  ON sa_rooms(finished_at DESC, starts_at DESC);

-- Copy the currently active legacy room once. Old entries stay in their original tables too.
INSERT OR IGNORE INTO sa_rooms (
  room_id, room_name, starts_at, youtube_video_id, phase,
  entry_fee_ars, reward_per_kill_ars, created_at, updated_at, finished_at
)
SELECT
  room_id,
  'Sala anterior',
  starts_at,
  youtube_video_id,
  CASE
    WHEN phase = 'processing_payments' THEN 'processing_payments'
    WHEN starts_at <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now') THEN 'playing'
    ELSE 'published'
  END,
  1400,
  1000,
  created_at,
  updated_at,
  NULL
FROM sa_active_room
WHERE slot = 1;

CREATE TABLE IF NOT EXISTS sa_room_entries (
  entry_id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  free_fire_id TEXT NOT NULL CHECK (length(trim(free_fire_id)) BETWEEN 1 AND 32),
  nickname TEXT NOT NULL CHECK (length(trim(nickname)) BETWEEN 1 AND 80),
  whatsapp TEXT CHECK (whatsapp IS NULL OR (length(whatsapp) = 10 AND whatsapp NOT GLOB '*[^0-9]*')),
  mp_alias TEXT CHECK (mp_alias IS NULL OR length(mp_alias) <= 80),
  seat_number INTEGER NOT NULL CHECK (seat_number BETWEEN 1 AND 48),
  entry_fee_ars INTEGER NOT NULL DEFAULT 1300 CHECK (entry_fee_ars BETWEEN 0 AND 100000000),
  kills INTEGER NOT NULL DEFAULT 0 CHECK (kills BETWEEN 0 AND 100000),
  amount_ars INTEGER NOT NULL DEFAULT 0 CHECK (amount_ars BETWEEN 0 AND 100000000),
  registered_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (room_id) REFERENCES sa_rooms(room_id) ON DELETE RESTRICT,
  UNIQUE (room_id, free_fire_id),
  UNIQUE (room_id, seat_number)
);

CREATE INDEX IF NOT EXISTS idx_sa_room_entries_roster
  ON sa_room_entries(room_id, seat_number);

-- Preserve existing profile fields exactly; old optional contact/alias values may be blank.
-- Any amount previously recorded in the legacy result outbox is retained. Historic kill counts
-- were not stored by v1, so remain zero rather than inventing a value.
INSERT OR IGNORE INTO sa_room_entries (
  entry_id, room_id, free_fire_id, nickname, whatsapp, mp_alias,
  seat_number, entry_fee_ars, kills, amount_ars, registered_at, updated_at
)
SELECT
  r.id,
  r.room_id,
  r.free_fire_id,
  COALESCE(NULLIF(trim(p.nickname), ''), 'Jugador ' || r.free_fire_id),
  p.whatsapp,
  p.mp_alias,
  r.seat_number,
  1400,
  0,
  COALESCE(e.amount_ars, 0),
  r.registered_at,
  COALESCE(p.updated_at, r.registered_at)
FROM sa_room_registrations r
JOIN sa_players p ON p.free_fire_id = r.free_fire_id
LEFT JOIN sa_earning_announcement_outbox e
  ON e.room_id = r.room_id AND e.free_fire_id = r.free_fire_id
JOIN sa_rooms rooms ON rooms.room_id = r.room_id;

-- At most two rooms can be in progress. Finished/cancelled rooms remain unlimited history.
CREATE TRIGGER IF NOT EXISTS trg_sa_rooms_limit_two_insert
BEFORE INSERT ON sa_rooms
WHEN NEW.phase NOT IN ('finished', 'cancelled')
 AND (SELECT COUNT(*) FROM sa_rooms WHERE phase NOT IN ('finished', 'cancelled')) >= 2
BEGIN
  SELECT RAISE(ABORT, 'ROOM_LIMIT_REACHED');
END;

CREATE TRIGGER IF NOT EXISTS trg_sa_rooms_limit_two_update
BEFORE UPDATE OF phase ON sa_rooms
WHEN NEW.phase NOT IN ('finished', 'cancelled')
 AND OLD.phase IN ('finished', 'cancelled')
 AND (SELECT COUNT(*) FROM sa_rooms WHERE phase NOT IN ('finished', 'cancelled')) >= 2
BEGIN
  SELECT RAISE(ABORT, 'ROOM_LIMIT_REACHED');
END;

CREATE TRIGGER IF NOT EXISTS trg_sa_room_entries_limit_48
BEFORE INSERT ON sa_room_entries
WHEN (SELECT COUNT(*) FROM sa_room_entries WHERE room_id = NEW.room_id) >= 48
BEGIN
  SELECT RAISE(ABORT, 'ROOM_FULL');
END;
