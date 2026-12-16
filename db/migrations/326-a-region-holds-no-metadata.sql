-- 326-a-region-holds-no-metadata.sql
--
-- regions.metadata is a column nothing writes or reads: a region's import state lives in the
-- Wikivoyage import's own tables (region_import_state, region_match_suggestions,
-- workbench.region_map_images), and every other fact of a region is a column of its own. It held
-- NULL on all 3,831 regions of the development catalogue on 2026-12-16, and no view or function
-- depends on it, so the drop loses nothing. db/init/01-schema.sql no longer declares it.
--
-- Re-runnable: the column is dropped only where it is still there.

BEGIN;

ALTER TABLE regions DROP COLUMN IF EXISTS metadata;

COMMIT;
