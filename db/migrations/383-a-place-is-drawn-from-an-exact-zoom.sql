-- 383-a-place-is-drawn-from-an-exact-zoom.sql
--
-- A place turns from a dot into its outline once its largest piece is as long as the dot, 14 pixels (#3639,
-- ADR-0330): Siemensstadt in Berlin was 28 pixels long and still a dot. The zoom of that moment is held to its
-- fraction, so the column holds a fraction and every value is worked out again.
--
-- The type change rewrites experiences under an exclusive lock. PostgreSQL refuses it while trg_place_ground
-- names the column, so the trigger is dropped and made again, and the values are then worked out by that trigger
-- alone (place_ground()), which is what writes them on every other day. The two functions are those of
-- db/init/08-ground.sql: their answer's type changes, which CREATE OR REPLACE refuses. place_ground() stays.
--
-- Re-runnable: a column of the new type is left as it is, every object is made anew, and a value worked out twice
-- is the same.

BEGIN;

SET LOCAL lock_timeout = '5s';

DROP TRIGGER IF EXISTS trg_place_ground ON experiences;

ALTER TABLE experiences ALTER COLUMN shape_min_zoom TYPE double precision;

DROP FUNCTION IF EXISTS outline_min_zoom(geometry);
DROP FUNCTION IF EXISTS extent_min_zoom(double precision[]);

-- Class (c): geometry. The zoom, to its fraction, at which a box's longer side is 14 CSS pixels long on
-- 512-pixel tiles, in Web Mercator: as long as the dot the place is until then (ADR-0330). Naqsh-e
-- Jahan Square, 560 m long, reaches it at zoom 10.8. A west > east box crosses the antimeridian. NULL
-- with no box.
CREATE OR REPLACE FUNCTION extent_min_zoom(box double precision[]) RETURNS double precision
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  dlon double precision;
  dy   double precision;
  side double precision;
BEGIN
  IF box IS NULL THEN
    RETURN NULL;
  END IF;
  dlon := CASE WHEN box[1] > box[3] THEN box[3] + 360 - box[1] ELSE box[3] - box[1] END;
  dy := ln(tan(pi() / 4 + radians(LEAST(GREATEST(box[4], -85.05112878), 85.05112878)) / 2))
      - ln(tan(pi() / 4 + radians(LEAST(GREATEST(box[2], -85.05112878), 85.05112878)) / 2));
  -- the longer side, as a share of the world's width
  side := GREATEST(dlon / 360, dy / (2 * pi()));
  IF side <= 0 THEN
    RETURN 22::double precision;
  END IF;
  -- 512 * 2^z * side = 14, so z = log2(14 / (512 * side))
  RETURN LEAST(22, GREATEST(0, ln(14 / (512 * side)) / ln(2)));
END;
$$;

-- Class (c): geometry. The zoom from which an outline reads on screen (ADR-0239): that of the piece
-- that reads first, by extent_min_zoom() of its own box, rather than of the box around every piece.
-- The Palaces and Parks of Potsdam are six parks over 8 km, whose box is as long as a dot when each
-- park is a speck of it; the place is drawn from the zoom at which Sanssouci, the largest, is.
-- NULL with no outline.
CREATE OR REPLACE FUNCTION outline_min_zoom(outline geometry) RETURNS double precision
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT min(extent_min_zoom(ground_extent(piece.geom))) FROM ST_Dump(outline) piece
$$;

CREATE TRIGGER trg_place_ground
    BEFORE INSERT OR UPDATE OF location, boundary, path, shape, shape_pinned_at, curated_fields, pin, extent, shape_min_zoom
    ON experiences
    FOR EACH ROW EXECUTE FUNCTION place_ground();

UPDATE experiences SET shape_min_zoom = shape_min_zoom WHERE extent IS NOT NULL;

COMMIT;
