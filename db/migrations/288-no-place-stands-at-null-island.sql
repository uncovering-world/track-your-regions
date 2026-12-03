-- 288-no-place-stands-at-null-island.sql
--
-- A run that wrote a place holding no coordinate, while another source
-- contradicted the run's coordinate, put the place at 0°, 0° (#2766): its
-- missing coordinate was kept as the number 0. On the development catalogue on
-- 2026-12-03 that was Patan Durbar Square, Bhaktapur Durbar Square and Anping
-- Bridge. The run keeps such a coordinate only where the place holds one now,
-- and so would keep 0°, 0° as the place's own on its next pass.
--
-- Clears that coordinate once, so place_ground() derives it again: the place
-- takes back its kind record's reported point and gives it up for its own
-- outline or line where it holds one, the pin then standing on that. Runs before
-- the domain files are re-applied, whose experiences_pin_off_null_island
-- (08-ground.sql) refuses a pin at 0°, 0° and cannot be added while one stands.
--
-- A kind record's reported point at 0°, 0° is cleared first, or the place would
-- take it back: such a record holds no coordinate, which a run no longer writes
-- (the record is unplaceable before anything is written), so what stands is left
-- over and is cleared here once rather than refused for ever in
-- place_reference_point().
--
-- Re-runnable: a second pass finds no row.

BEGIN;

UPDATE source_records
   SET reported_location = NULL
 WHERE reported_location IS NOT NULL AND ST_X(reported_location) = 0 AND ST_Y(reported_location) = 0;

UPDATE experiences
   SET location = NULL, updated_at = now()
 WHERE location IS NOT NULL AND ST_X(location) = 0 AND ST_Y(location) = 0;

COMMIT;
