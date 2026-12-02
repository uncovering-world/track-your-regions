-- 287-the-openstreetmap-layer-records-what-it-was-cut-by.sql
--
-- Each build of the OpenStreetMap layer records the digest of what the code
-- cut and loaded it by: the flex style, the selection and drawn files it
-- reads, the street lines' reach and highway types, and the cut's own
-- choices (layerRules.ts). The
-- admin panel's copy card compares it with the code's, so a change of the
-- selection or the style asks for an update, as a change of the Wikidata
-- subset's rules does. NULL on a build is a layer cut before the digest was
-- recorded, read as current.
--
-- Order-independent with 01-schema.sql, which declares the same column.
-- Re-runnable: the column is added if absent.

BEGIN;

ALTER TABLE workbench.osm_layer_builds ADD COLUMN IF NOT EXISTS rules TEXT;
COMMENT ON COLUMN workbench.osm_layer_builds.rules IS 'The digest of what the code cut and loaded the layer by (layerRules.ts): the flex style, the selection and drawn files it reads, the street lines'' reach and highway types, and the cut''s own choices. The admin panel asks for an update when the code''s digest differs. NULL is a layer cut before it was recorded, read as current.';

COMMIT;
