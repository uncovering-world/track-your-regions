-- 285-a-place-holds-its-ground.sql
--
-- A place holds its ground (#2652, ADR-0218, ADR-0232): its shape, its coordinate and the pin,
-- box and zoom every reader of where it is reads leave db/init/01-schema.sql for the domain file
-- db/init/08-ground.sql, which settles all of them in one trigger, place_ground(), on every write.
-- A place's default shape now follows its kind records' types and its own line as well as its
-- parts (default_shape()), and a curator's coordinate an own outline or line takes away is kept
-- in the new column claimed_location.
--
-- Dropped here: the triggers that shaped a record by its parts alone and their functions. The
-- re-apply of db/init that db:migrate runs after this file creates their replacements, and the
-- schema file's own changes: crowding and a place's regions by its outline read the pin.
--
-- Until its next write settles it, a place's pin is its coordinate, and an area or a line that
-- holds none (none on the dev catalogue of 2026-12-02, where every place is a point or none) is
-- pinned on its own outline or line as ground_pin() would; none on a record of shape none. It is
-- written here, while no trigger guards the column, so the guard the re-apply creates finds every
-- row as place_ground() would derive it. The defaults the
-- types and lines give (Palace Square an area, the Øresund Bridge a line) arrive with each place's
-- next write: its kind's next run. Nothing is written into a source's records.

BEGIN;

DROP TRIGGER IF EXISTS trg_shape_part_insert ON experience_parts;
DROP TRIGGER IF EXISTS trg_shape_part_delete ON experience_parts;
DROP FUNCTION IF EXISTS shape_follows_parts();
DROP FUNCTION IF EXISTS default_shape_of(integer);

ALTER TABLE experiences ADD COLUMN IF NOT EXISTS claimed_location geometry(Point,4326);

UPDATE experiences
   SET pin = coalesce(location, CASE shape WHEN 'area' THEN ST_PointOnSurface(boundary)
                                           WHEN 'line' THEN ST_ClosestPoint(path, ST_Centroid(path)) END)
 WHERE pin IS DISTINCT FROM coalesce(location, CASE shape WHEN 'area' THEN ST_PointOnSurface(boundary)
                                                          WHEN 'line' THEN ST_ClosestPoint(path, ST_Centroid(path)) END);

COMMIT;
