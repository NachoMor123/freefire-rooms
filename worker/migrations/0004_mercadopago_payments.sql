-- Mercado Pago payment attempts and temporary seat reservations.
-- Records are scoped to the active room and cascade away when that room is closed.
CREATE TABLE IF NOT EXISTS sa_payment_intents (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  free_fire_id TEXT NOT NULL,
  seat_number INTEGER NOT NULL CHECK (seat_number BETWEEN 1 AND 48),
  external_reference TEXT NOT NULL UNIQUE,
  mp_preference_id TEXT UNIQUE,
  mp_payment_id TEXT UNIQUE,
  checkout_url TEXT,
  amount_ars INTEGER NOT NULL CHECK (amount_ars = 1400),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled', 'expired', 'refunded', 'charged_back')),
  mp_status TEXT,
  mp_status_detail TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  confirmed_at TEXT,
  FOREIGN KEY (room_id) REFERENCES sa_active_room(room_id) ON DELETE CASCADE,
  FOREIGN KEY (free_fire_id) REFERENCES sa_players(free_fire_id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_sa_payment_pending_player
  ON sa_payment_intents(room_id, free_fire_id)
  WHERE status = 'pending';

CREATE UNIQUE INDEX IF NOT EXISTS idx_sa_payment_pending_seat
  ON sa_payment_intents(room_id, seat_number)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_sa_payment_expiration
  ON sa_payment_intents(room_id, status, expires_at);

CREATE INDEX IF NOT EXISTS idx_sa_payment_external_reference
  ON sa_payment_intents(external_reference);
