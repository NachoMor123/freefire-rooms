-- Player authentication: a public Free Fire ID is an identifier, never a credential.
-- PIN hashes are HMAC-SHA256 values protected by the PLAYER_AUTH_SECRET Worker secret.
ALTER TABLE sa_players ADD COLUMN auth_pin_salt TEXT;
ALTER TABLE sa_players ADD COLUMN auth_pin_hash TEXT;

-- Allow a player to stay signed in on more than one device.
CREATE TABLE sa_player_sessions_v2 (
  session_id TEXT PRIMARY KEY,
  free_fire_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_used_at TEXT,
  FOREIGN KEY (free_fire_id) REFERENCES sa_players(free_fire_id)
    ON DELETE CASCADE
);

INSERT INTO sa_player_sessions_v2 (session_id, free_fire_id, token_hash, created_at, last_used_at)
SELECT lower(hex(randomblob(16))), free_fire_id, token_hash, created_at, last_used_at
FROM sa_player_sessions;

DROP TABLE sa_player_sessions;
ALTER TABLE sa_player_sessions_v2 RENAME TO sa_player_sessions;

CREATE INDEX idx_sa_player_sessions_player
  ON sa_player_sessions(free_fire_id, last_used_at);
