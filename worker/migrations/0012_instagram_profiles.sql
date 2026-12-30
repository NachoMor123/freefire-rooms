-- Optional Instagram contact handles for reusable player profiles and room entries.
-- Store only the username (without @); UI links are composed from validated handles.
ALTER TABLE sa_players ADD COLUMN instagram_username TEXT
  CHECK (
    instagram_username IS NULL OR
    (length(trim(instagram_username)) BETWEEN 1 AND 30 AND instagram_username NOT GLOB '*[^A-Za-z0-9._]*')
  );

ALTER TABLE sa_room_entries ADD COLUMN instagram_username TEXT
  CHECK (
    instagram_username IS NULL OR
    (length(trim(instagram_username)) BETWEEN 1 AND 30 AND instagram_username NOT GLOB '*[^A-Za-z0-9._]*')
  );

-- Backfill already-inscribed players from their reusable profile when available.
UPDATE sa_room_entries
SET instagram_username = (
  SELECT p.instagram_username
  FROM sa_players p
  WHERE p.free_fire_id = sa_room_entries.free_fire_id
)
WHERE instagram_username IS NULL;
