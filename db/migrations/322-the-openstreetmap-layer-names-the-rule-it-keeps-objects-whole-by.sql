-- 322-the-openstreetmap-layer-names-the-rule-it-keeps-objects-whole-by.sql
--
-- The layer table's description named two of the things the layer keeps as a
-- full geometry, while it also keeps a bridge's line, a square's surface, a
-- street's line, an area carrying a serial site's part's item and a site
-- relation's area members (#2809). It now names the one rule and where it is
-- held, rather than a list that goes stale with each new kind. No column
-- changes.
--
-- Re-runnable.

BEGIN;

COMMENT ON TABLE workbench.osm_objects IS
    'An OpenStreetMap object of the layer (#1437, ADR-0134): its type as osm2pgsql writes it (N, W, R) and id, every tag, the wikidata and wikipedia tags for lookup, and its geometry in WGS 84. The geometry is the object''s full shape (a way''s line or the area it encloses, an area relation''s multipolygon, another relation''s collection of members) where the layer''s one rule keeps it whole, and otherwise one point that locates the object and never places anything (ADR-0136). That rule is the layer''s build''s and is not listed here: keep() in backend/src/services/dumps/osm/layer.lua keeps whole a street''s line or area (streetOf()) and whatever whole() admits, with the lists the build hands them, LAYER_DRAWN and drawnItems in layerSelection.ts among them. ODbL: what the catalogue takes from it keeps its provenance (ADR-0059). Never written but by the layer''s build, which swaps a new copy in whole.';

COMMIT;
