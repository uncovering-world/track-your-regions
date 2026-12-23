-- What is derived across tables is derived once, at commit, for the places a write marked (#3351,
-- ADR-0283 decision 2.3): where a place's ground lies in every world view, and from there the
-- regions it is listed in (db/init/09-placement.sql). A write marks and derives nothing. The commit
-- derives for every place marked, so an outline and the regions it gives are written together or not
-- at all: a part of a serial site whose outline went is never left in the regions of that outline.
-- What is derived from the row itself (shape, coordinate, standing) stays immediate.

-- The places a transaction's writes marked. A row lives inside its transaction: the commit's
-- settling takes it out, so a reader finds the table empty. The transaction is part of the row
-- because two writers may mark one place at once, and neither may wait on the other's mark.
CREATE TABLE IF NOT EXISTS place_ground_marks (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    marked_in xid8 NOT NULL DEFAULT pg_current_xact_id(),
    place_id integer NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_place_ground_marks_marked_in ON place_ground_marks (marked_in);
COMMENT ON TABLE place_ground_marks IS 'The places a transaction''s writes moved, until its commit places them (#3351, ADR-0283 decision 2.3). Written by mark_place_ground(), emptied by settle_place_ground(); empty to every reader.';

-- Class (b): a write that changes where a place lies marks it: its coordinate, outline, line or pin,
-- or its being folded into another place, which is placed nowhere. The pin says whether a record of
-- shape none is placed by its kind records' points.
CREATE OR REPLACE FUNCTION mark_place_ground() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO place_ground_marks (place_id) VALUES (NEW.id);
  RETURN NULL;
END;
$$;

-- Class (b): places every place the transaction marked, in every world view with geometry, and
-- writes the regions each is listed in from there. Returns how many places it settled. The
-- transaction's first deferred mark settles them all, and the marks after it find none. A writer
-- that reads the regions before its commit calls it itself; the commit then places only what moved
-- after that.
CREATE OR REPLACE FUNCTION settle_place_ground() RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  places integer[];
  world_view integer;
BEGIN
  WITH taken AS (DELETE FROM place_ground_marks WHERE marked_in = pg_current_xact_id() RETURNING place_id)
  SELECT array_agg(DISTINCT t.place_id ORDER BY t.place_id) INTO places FROM taken t;
  IF places IS NULL THEN
    RETURN 0;
  END IF;
  FOR world_view IN SELECT DISTINCT r.world_view_id FROM regions r WHERE r.geom IS NOT NULL ORDER BY 1 LOOP
    PERFORM refresh_place_shape_regions(places, world_view);
  END LOOP;
  PERFORM refresh_place_regions(places);
  RETURN cardinality(places);
END;
$$;
COMMENT ON FUNCTION settle_place_ground() IS 'Places every place the transaction marked, once (#3351). Called at commit by the deferred trigger on place_ground_marks, and by a writer that reads the regions before its commit.';

-- Class (b): the commit's settling, as a trigger: its first deferred mark calls it.
CREATE OR REPLACE FUNCTION place_ground_settles() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM settle_place_ground();
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_place_ground_settles ON place_ground_marks;
CREATE CONSTRAINT TRIGGER trg_place_ground_settles
    AFTER INSERT ON place_ground_marks
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION place_ground_settles();

-- No column list on the update: place_ground() writes the coordinate and the pin, and a column list
-- names only what the statement sets. The geometry tests are exact and name their schema, for
-- pg_restore's empty search_path (crowding_follows_place_change, db/init/08-ground.sql).
DROP TRIGGER IF EXISTS trg_place_marks_ground_new ON experiences;
CREATE TRIGGER trg_place_marks_ground_new
    AFTER INSERT ON experiences
    FOR EACH ROW EXECUTE FUNCTION mark_place_ground();
DROP TRIGGER IF EXISTS trg_place_marks_ground ON experiences;
CREATE TRIGGER trg_place_marks_ground
    AFTER UPDATE ON experiences
    FOR EACH ROW WHEN (
      (OLD.location IS NULL) <> (NEW.location IS NULL) OR NOT public.ST_OrderingEquals(OLD.location, NEW.location)
      OR (OLD.boundary IS NULL) <> (NEW.boundary IS NULL) OR NOT public.ST_OrderingEquals(OLD.boundary, NEW.boundary)
      OR (OLD.path IS NULL) <> (NEW.path IS NULL) OR NOT public.ST_OrderingEquals(OLD.path, NEW.path)
      OR (OLD.pin IS NULL) <> (NEW.pin IS NULL) OR NOT public.ST_OrderingEquals(OLD.pin, NEW.pin)
      OR OLD.merged_into_id IS DISTINCT FROM NEW.merged_into_id)
    EXECUTE FUNCTION mark_place_ground();
