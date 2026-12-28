-- 376-a-region-opens-on-its-main-land.sql
--
-- The box of each region's main land, which the map opens it on (#3697). The column and its trigger are
-- db/init/29-region-land.sql's, re-applied after this file. Both are copied here, so that an outline written
-- between this file and that one is met by the trigger and keeps no box of its old shape.
--
-- Re-runnable: every row is computed again to the same value. It writes no outline, so no tile and no
-- placement is touched.

BEGIN;

ALTER TABLE regions ADD COLUMN IF NOT EXISTS land_bbox double precision[];

-- Class (b): the copy of main_land_box() (db/init/29-region-land.sql), which fills the rows below.
CREATE OR REPLACE FUNCTION main_land_box(shape geometry)
RETURNS double precision[]
LANGUAGE sql
IMMUTABLE PARALLEL SAFE
AS $$
    WITH pieces AS (
        SELECT geom, ST_Area(geom) * power(cos(radians(ST_Y(ST_Transform(ST_Centroid(geom), 4326)))), 2) AS area
        FROM ST_Dump(ST_Transform(shape, 3857))
    ), largest AS (
        SELECT ST_Expand(geom, 0.5 * greatest(ST_XMax(geom) - ST_XMin(geom), ST_YMax(geom) - ST_YMin(geom))) AS around
        FROM pieces ORDER BY area DESC LIMIT 1
    ), boxes AS (
        SELECT ST_Extent(geom)::geometry AS whole, sum(area) AS whole_area,
               ST_Extent(geom) FILTER (WHERE geom && around)::geometry AS land,
               sum(area) FILTER (WHERE geom && around) AS land_area
        FROM pieces, largest
    ), told AS (
        SELECT ST_Transform(ST_SetSRID(land, 3857), 4326) AS box FROM boxes
        WHERE land_area >= 0.9 * whole_area
          AND ST_XMax(whole) - ST_XMin(whole) < 20037508
          AND greatest(ST_XMax(whole) - ST_XMin(whole), ST_YMax(whole) - ST_YMin(whole))
              >= 1.25 * greatest(ST_XMax(land) - ST_XMin(land), ST_YMax(land) - ST_YMin(land))
    )
    SELECT ARRAY[ST_XMin(box), ST_YMin(box), ST_XMax(box), ST_YMax(box)] FROM told;
$$;

-- Class (b): the copy of regions_main_land() and its trigger (db/init/29-region-land.sql).
CREATE OR REPLACE FUNCTION regions_main_land()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'INSERT' OR NEW.geom_simplified_low IS DISTINCT FROM OLD.geom_simplified_low THEN
        NEW.land_bbox := main_land_box(NEW.geom_simplified_low);
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_regions_land_bbox ON regions;
CREATE TRIGGER trg_regions_land_bbox
    BEFORE INSERT OR UPDATE OF geom, hull_geom, uses_hull, geom_simplified_low ON regions
    FOR EACH ROW EXECUTE FUNCTION regions_main_land();

UPDATE regions r SET land_bbox = told.box
FROM (SELECT id, main_land_box(geom_simplified_low) AS box FROM regions) told
WHERE told.id = r.id AND r.land_bbox IS DISTINCT FROM told.box;

COMMIT;
