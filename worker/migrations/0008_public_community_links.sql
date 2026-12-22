-- Global community links shown on the public home screen.
-- These links are independent of active room lifecycle and are editable by admin.
CREATE TABLE IF NOT EXISTS sa_public_links (
  slot INTEGER PRIMARY KEY CHECK (slot = 1),
  whatsapp_url TEXT NOT NULL DEFAULT '',
  telegram_url TEXT NOT NULL DEFAULT '',
  youtube_url TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT OR IGNORE INTO sa_public_links (slot) VALUES (1);
