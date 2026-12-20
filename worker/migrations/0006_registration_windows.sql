-- Registration window: players can only start checkout from the selected opening time.
ALTER TABLE sa_active_room
  ADD COLUMN registration_open_before_minutes INTEGER NOT NULL DEFAULT 30
  CHECK (registration_open_before_minutes BETWEEN 1 AND 1440);

-- Retryable Telegram notification outbox for the automatic registration opening.
CREATE TABLE IF NOT EXISTS sa_room_notification_outbox (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('registration_open')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  sent_at TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  FOREIGN KEY (room_id) REFERENCES sa_active_room(room_id) ON DELETE CASCADE,
  UNIQUE (room_id, event_type)
);

CREATE INDEX IF NOT EXISTS idx_sa_room_notification_outbox_pending
  ON sa_room_notification_outbox(sent_at, created_at);
