-- A trigger a restore cannot create again, the condition regions' geometry triggers held before #2652:
-- pg_dump prints IS DISTINCT FROM without its operator's schema, and with an empty search_path no =
-- is found for PostGIS's geometry.
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE IF NOT EXISTS shapes (id int, geom geometry);

-- Class (b): a shape that moved is noted, the derived state this trigger would keep.
CREATE OR REPLACE FUNCTION shape_moved() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RETURN NULL;
END
$$;

CREATE OR REPLACE TRIGGER shapes_moved AFTER UPDATE OF geom ON shapes
  FOR EACH ROW WHEN (OLD.geom IS DISTINCT FROM NEW.geom) EXECUTE FUNCTION shape_moved();
