-- Stable seat numbers and optional YouTube Live video per active room.
-- Existing registrations are numbered in their original registration order.
ALTER TABLE sa_room_registrations ADD COLUMN seat_number INTEGER;
ALTER TABLE sa_active_room ADD COLUMN youtube_video_id TEXT;

WITH numbered AS (
  SELECT
    id,
    ROW_NUMBER() OVER (PARTITION BY room_id ORDER BY registered_at, id) AS assigned_seat
  FROM sa_room_registrations
)
UPDATE sa_room_registrations
SET seat_number = (
  SELECT assigned_seat FROM numbered WHERE numbered.id = sa_room_registrations.id
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_sa_registration_room_seat
  ON sa_room_registrations(room_id, seat_number);

CREATE TRIGGER IF NOT EXISTS trg_sa_registration_seat_range
BEFORE INSERT ON sa_room_registrations
WHEN NEW.seat_number IS NULL OR NEW.seat_number < 1 OR NEW.seat_number > 48
BEGIN
  SELECT RAISE(ABORT, 'INVALID_SEAT_NUMBER');
END;

CREATE TRIGGER IF NOT EXISTS trg_sa_registration_seat_range_update
BEFORE UPDATE OF seat_number ON sa_room_registrations
WHEN NEW.seat_number IS NULL OR NEW.seat_number < 1 OR NEW.seat_number > 48
BEGIN
  SELECT RAISE(ABORT, 'INVALID_SEAT_NUMBER');
END;
