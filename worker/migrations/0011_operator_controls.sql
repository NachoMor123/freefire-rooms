-- Operator controls v3: unlimited salas, state controls, destination WhatsApp and settings.
ALTER TABLE sa_rooms ADD COLUMN registration_open INTEGER NOT NULL DEFAULT 1
 CHECK(registration_open IN (0,1));
DROP TRIGGER IF EXISTS trg_sa_rooms_limit_two_insert;
DROP TRIGGER IF EXISTS trg_sa_rooms_limit_two_update;
CREATE TABLE IF NOT EXISTS sa_app_settings(
 setting_key TEXT PRIMARY KEY,
 setting_value TEXT NOT NULL,
 updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT OR IGNORE INTO sa_app_settings(setting_key,setting_value) VALUES('registration_whatsapp','5492617177417');
