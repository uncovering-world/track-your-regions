-- 295-a-hand-placement-moves-with-its-region.sql
--
-- A placement made by a person moves with its region (#2652, ADR-0219 decisions 4, 6 and 7): a
-- curator's manual row of experience_regions is listed in every other world view's covering region,
-- compared by bricks weighed by area, and moved by the region edit that deletes its region
-- (db/init/11-hand-placement.sql, db/regionWriter.ts).
--
-- So, for a database made before it:
-- - a division measures its area with its focus data (update_division_focus_data()), and every
--   division that holds a geometry is measured once here: none held one before. The trigger that
--   derives the 3857 rungs is set aside for the one statement, which changes no geometry, so it
--   does not compare 392,198 geometries with themselves;
-- - region_changes keeps the divisions a region held before the change (division_ids);
-- - experience_shape_regions takes the basis named.
--
-- db/init/01-schema.sql and db/init/09-placement.sql declare what this file declares; the re-apply
-- of the domain files after it creates the functions of 11-hand-placement.sql.

BEGIN;

-- Class (b): a division's focus data and area, derived from its geometry when it changes, as
-- db/init/01-schema.sql declares it.
CREATE OR REPLACE FUNCTION update_division_focus_data()
RETURNS TRIGGER AS $$
DECLARE
  f record;
BEGIN
  IF NEW.geom IS NULL THEN
    NEW.anchor_point := NULL;
    NEW.focus_bbox := NULL;
    NEW.geom_area_km2 := NULL;
    RETURN NEW;
  END IF;

  SELECT * INTO f FROM geometry_focus(NEW.geom);
  NEW.focus_bbox := ARRAY[f.west, f.south, f.east, f.north];
  NEW.anchor_point := ST_SetSRID(ST_MakePoint(f.center_lng, f.center_lat), 4326);
  NEW.geom_area_km2 := ST_Area(NEW.geom::geography) / 1000000;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
COMMENT ON FUNCTION update_division_focus_data() IS 'Trigger function to auto-update a division''s anchor_point and focus_bbox from geometry_focus(), and its area, when its geometry changes.';

ALTER TABLE administrative_divisions DISABLE TRIGGER trg_admin_div_geom_3857;
UPDATE administrative_divisions
   SET geom_area_km2 = ST_Area(geom::geography) / 1000000
 WHERE geom IS NOT NULL AND geom_area_km2 IS NULL;
ALTER TABLE administrative_divisions ENABLE TRIGGER trg_admin_div_geom_3857;

ALTER TABLE region_changes ADD COLUMN IF NOT EXISTS division_ids integer[] NOT NULL DEFAULT '{}';

ALTER TABLE experience_shape_regions DROP CONSTRAINT IF EXISTS experience_shape_regions_basis_check;
ALTER TABLE experience_shape_regions ADD CONSTRAINT experience_shape_regions_basis_check
    CHECK (basis IN ('point', 'area', 'line', 'nearest', 'record', 'named'));

COMMIT;
