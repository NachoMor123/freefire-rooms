-- Durable, rate-limited Telegram announcements for admin-validated player results.
-- This is a delivery ledger, not a player-facing room-history feature.
CREATE TABLE IF NOT EXISTS sa_earning_announcement_outbox (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  free_fire_id TEXT NOT NULL,
  nickname TEXT NOT NULL,
  seat_number INTEGER NOT NULL CHECK (seat_number BETWEEN 1 AND 48),
  amount_ars INTEGER NOT NULL CHECK (amount_ars BETWEEN 1000 AND 100000000),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sending', 'sent', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  claimed_at TEXT,
  next_attempt_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  sent_at TEXT,
  last_error TEXT,
  UNIQUE (room_id, free_fire_id)
);

CREATE INDEX IF NOT EXISTS idx_sa_earning_outbox_pending
  ON sa_earning_announcement_outbox(status, next_attempt_at, created_at);

-- Keep a room open while queued messages are still being delivered.
-- Failed messages do not block closure; the admin can retry or close with a visible error.
CREATE TRIGGER IF NOT EXISTS prevent_room_close_with_pending_earning_announcements
BEFORE DELETE ON sa_active_room
WHEN EXISTS (
  SELECT 1
  FROM sa_earning_announcement_outbox
  WHERE room_id = OLD.room_id AND status IN ('pending', 'sending')
)
BEGIN
  SELECT RAISE(ABORT, 'EARNING_ANNOUNCEMENTS_PENDING');
END;
