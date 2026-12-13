-- 321-the-openstreetmap-layer-keeps-a-sites-members-whole.sql
--
-- The OpenStreetMap layer keeps whole the members of every site relation
-- that carries a World Heritage number (#2742, ADR-0233 decision 2): a
-- closed way as its area, a multipolygon as its multipolygon. Each such row
-- names the site relations it is a member of, so a site whose number only a
-- site relation carries, as Bremen's Town Hall and Roland (relation
-- 16138006), takes its outline from the members that are areas.
--
-- Order-independent with 01-schema.sql, which declares the same column.
-- Re-runnable: the column and the index are added if absent.

BEGIN;

ALTER TABLE workbench.osm_objects ADD COLUMN IF NOT EXISTS site_relations TEXT[];
CREATE INDEX IF NOT EXISTS osm_objects_site_relations ON workbench.osm_objects USING GIN (site_relations) WHERE site_relations IS NOT NULL;
COMMENT ON COLUMN workbench.osm_objects.site_relations IS 'The site relations carrying a World Heritage number (ref:whc) this object is a member of, as relation/16138006 (#2742, ADR-0233 decision 2). Such an object keeps its whole area. NULL for every other object.';

COMMIT;
