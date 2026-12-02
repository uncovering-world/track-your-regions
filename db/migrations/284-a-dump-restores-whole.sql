-- 284-a-dump-restores-whole.sql
--
-- A plain pg_dump of a database that holds data restores whole (#2652). pg_restore could not create
-- three triggers when the development database was cloned: crowding_follows_place_change on
-- experiences, and trg_regions_geom_invalidates_parent and trg_regions_geom_pieces on regions. Each
-- compared a geometry with IS DISTINCT FROM in its WHEN clause; pg_dump prints that without its
-- operator's schema, and pg_restore runs under an empty search_path, where no = for geometry is found.
-- Each condition now names its function with its schema: a geometry that appears or goes is a change,
-- and one that stays is compared by public.ST_OrderingEquals, the exact equality = was (the same
-- coordinates in the same order, and the same SRID). The triggers fire on what they fired on before.
--
-- crowding_follows_place() loses the change test it repeated in its body: an update reaches it only
-- through the trigger's condition. 01-schema.sql holds the same definitions for a new database.

BEGIN;

CREATE OR REPLACE TRIGGER trg_regions_geom_invalidates_parent
  AFTER UPDATE OF geom ON regions
  FOR EACH ROW
  WHEN ((OLD.geom IS NULL) <> (NEW.geom IS NULL) OR NOT public.ST_OrderingEquals(OLD.geom, NEW.geom))
  EXECUTE FUNCTION invalidate_parent_region_geometry();

CREATE OR REPLACE TRIGGER trg_regions_geom_pieces
  AFTER UPDATE OF geom ON regions
  FOR EACH ROW
  WHEN ((OLD.geom IS NULL) <> (NEW.geom IS NULL) OR NOT public.ST_OrderingEquals(OLD.geom, NEW.geom))
  EXECUTE FUNCTION refresh_region_geom_pieces();

-- Class (b): the crowding of the places around a place follows it when it moves or goes.
CREATE OR REPLACE FUNCTION crowding_follows_place() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.location IS NOT NULL THEN PERFORM recount_crowding(OLD.location); END IF;
  IF TG_OP = 'UPDATE' AND NEW.location IS NOT NULL THEN
    PERFORM recount_crowding(NEW.location);
  END IF;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS crowding_follows_place_change ON experiences;
CREATE CONSTRAINT TRIGGER crowding_follows_place_change
  AFTER UPDATE OF location ON experiences
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  WHEN ((OLD.location IS NULL) <> (NEW.location IS NULL) OR NOT public.ST_OrderingEquals(OLD.location, NEW.location))
  EXECUTE FUNCTION crowding_follows_place();

COMMIT;
