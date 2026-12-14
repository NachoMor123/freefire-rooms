PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS players (
  firebase_uid TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  nickname TEXT NOT NULL,
  game_id TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_players_created_at ON players(created_at);

CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','scheduled','open','full','closed','finished','cancelled')),
  starts_at TEXT NOT NULL,
  capacity INTEGER NOT NULL DEFAULT 48 CHECK (capacity = 48),
  entry_fee_ars INTEGER NOT NULL DEFAULT 1400 CHECK (entry_fee_ars >= 0),
  reward_per_kill_ars INTEGER NOT NULL DEFAULT 1000 CHECK (reward_per_kill_ars >= 0),
  room_code TEXT,
  room_password_ciphertext TEXT,
  credentials_released_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_rooms_status_starts_at ON rooms(status, starts_at);

CREATE TABLE IF NOT EXISTS room_seats (
  room_id TEXT NOT NULL,
  seat_number INTEGER NOT NULL CHECK (seat_number BETWEEN 1 AND 48),
  firebase_uid TEXT,
  status TEXT NOT NULL DEFAULT 'available'
    CHECK (status IN ('available','pending','paid','expired','cancelled')),
  reservation_expires_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (room_id, seat_number),
  FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
  FOREIGN KEY (firebase_uid) REFERENCES players(firebase_uid)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_room_seats_one_active_seat_per_player
  ON room_seats(room_id, firebase_uid)
  WHERE firebase_uid IS NOT NULL AND status IN ('pending','paid');
CREATE INDEX IF NOT EXISTS idx_room_seats_room_status ON room_seats(room_id, status);

CREATE TABLE IF NOT EXISTS registrations (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  firebase_uid TEXT NOT NULL,
  seat_number INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','confirmed','expired','cancelled','refunded')),
  payment_status TEXT NOT NULL DEFAULT 'not_started'
    CHECK (payment_status IN ('not_started','pending','approved','rejected','refunded','disputed')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  confirmed_at TEXT,
  FOREIGN KEY (room_id, seat_number) REFERENCES room_seats(room_id, seat_number),
  FOREIGN KEY (firebase_uid) REFERENCES players(firebase_uid),
  UNIQUE (room_id, firebase_uid)
);
CREATE INDEX IF NOT EXISTS idx_registrations_room_status ON registrations(room_id, status);

CREATE TABLE IF NOT EXISTS payment_events (
  id TEXT PRIMARY KEY,
  registration_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  provider_payment_id TEXT,
  amount_ars INTEGER NOT NULL CHECK (amount_ars >= 0),
  status TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  processed_at TEXT,
  FOREIGN KEY (registration_id) REFERENCES registrations(id)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_events_provider_payment
  ON payment_events(provider, provider_payment_id)
  WHERE provider_payment_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS admin_settings (
  setting_key TEXT PRIMARY KEY,
  setting_value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
