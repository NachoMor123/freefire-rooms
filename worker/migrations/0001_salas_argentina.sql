-- Salas Argentina v1: tablas nuevas y aisladas del esquema histórico.
-- No renombrar, borrar ni modificar las tablas antiguas de Firebase.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS sa_players (
  free_fire_id TEXT PRIMARY KEY
    CHECK (length(trim(free_fire_id)) BETWEEN 1 AND 32),
  nickname TEXT
    CHECK (nickname IS NULL OR length(nickname) BETWEEN 1 AND 80),
  whatsapp TEXT
    CHECK (
      whatsapp IS NULL OR
      (length(whatsapp) = 10 AND whatsapp NOT GLOB '*[^0-9]*')
    ),
  mp_alias TEXT
    CHECK (mp_alias IS NULL OR length(mp_alias) <= 80),
  share_contact INTEGER NOT NULL DEFAULT 0
    CHECK (share_contact IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Un solo token activo por ID. Se almacena el hash, nunca el token en claro.
-- Emitir una sesión nueva reemplaza token_hash e invalida la credencial anterior.
CREATE TABLE IF NOT EXISTS sa_player_sessions (
  free_fire_id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_used_at TEXT,
  FOREIGN KEY (free_fire_id) REFERENCES sa_players(free_fire_id)
    ON DELETE CASCADE
);

-- La PK fija slot=1 impide que existan dos salas activas al mismo tiempo.
-- Al cerrar la jornada se elimina esta fila; no se conserva historial.
CREATE TABLE IF NOT EXISTS sa_active_room (
  slot INTEGER PRIMARY KEY CHECK (slot = 1),
  room_id TEXT NOT NULL UNIQUE,
  starts_at TEXT NOT NULL,
  game_room_id TEXT NOT NULL,
  game_room_password TEXT NOT NULL,
  phase TEXT NOT NULL DEFAULT 'published'
    CHECK (phase IN ('published', 'playing', 'processing_payments')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS sa_room_registrations (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  free_fire_id TEXT NOT NULL,
  registered_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (room_id) REFERENCES sa_active_room(room_id)
    ON DELETE CASCADE,
  FOREIGN KEY (free_fire_id) REFERENCES sa_players(free_fire_id)
    ON DELETE RESTRICT,
  UNIQUE (room_id, free_fire_id)
);

CREATE INDEX IF NOT EXISTS idx_sa_registrations_roster
  ON sa_room_registrations(room_id, registered_at, id);

-- Respaldo en D1 de la regla de máximo 48; la API también debe tratar ROOM_FULL.
CREATE TRIGGER IF NOT EXISTS trg_sa_room_registrations_limit_48
BEFORE INSERT ON sa_room_registrations
WHEN (
  SELECT COUNT(*)
  FROM sa_room_registrations
  WHERE room_id = NEW.room_id
) >= 48
BEGIN
  SELECT RAISE(ABORT, 'ROOM_FULL');
END;
