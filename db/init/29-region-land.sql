-- Where a region's main land lies, for the map a traveller opens it on (#3697). Tokyo's furthest islands lie
-- 700 km from the city, and a frame of them all shows the city as a speck. focus_bbox stays the box of the whole:
-- the editors frame by it, and it says whether a region crosses the 180th meridian.
ALTER TABLE regions ADD COLUMN IF NOT EXISTS land_bbox double precision[];
COMMENT ON COLUMN regions.land_bbox IS '[west, south, east, north] of the region''s main land, where it is most of the land and stands much closer than the whole (main_land_box); null where the map opens on the whole, focus_bbox. Writer: the trigger trg_regions_land_bbox.';

-- Class (b): the box of a shape's main land, its largest piece and every piece within half that piece's size of
-- it. Null where that is less than nine tenths of the land (an archipelago, or Kagoshima with its long chain of
-- islands), where it brings the frame less than a quarter closer, and on a shape that crosses the 180th meridian,
-- whose plain box spans the world. Measured in Web Mercator, as the map draws: a size and a distance are those on
-- screen.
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

COMMENT ON FUNCTION main_land_box(geometry) IS '[west, south, east, north] of a shape''s main land, or null where the whole is the frame (#3697).';

-- Class (b): a region's main land, from the 5 km outline, which keeps every island and is made by
-- trg_regions_geom_3857, before this one by name.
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
