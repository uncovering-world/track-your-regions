-- 290-a-place-is-placed-by-its-ground.sql
--
-- A place is placed in the regions of every world view by its ground (#2652, ADR-0232 decision
-- 5): its coordinate, its own outline, its own line, the nearest leaf where none of those is held
-- by a region, and a record of shape none by its kind records' points. Placement has one table,
-- experience_shape_regions, which gains the basis point, and experience_location_regions, the
-- table that placed each of a place's points, goes with the functions and triggers that read it.
-- A place's country is read from where it is placed (place_countries()), so the stored
-- country_codes and country_names go, and the review card's question about a source changing a
-- place's country with them.
--
-- No data moves (docs/tech/model-transition.md): the two placement tables are dropped here and
-- db/init/09-placement.sql, re-applied after this file, creates them empty. Every placement on
-- the development catalogue is derived and none is a curator's (no manual row there). The keeper
-- then runs Region Assignment for the Administrative world view from the admin panel, which
-- places every place again, and the UNESCO sync, which writes each World Heritage record's states
-- parties (record_heritage_inscriptions.states_parties) that the coverage report reads. The countries a changeset recorded go with the field: a held one
-- would ask a curator to write a column that is gone.
--
-- db/init/01-schema.sql no longer creates any of what this file drops; this file holds what it
-- changes for a database made before it.

BEGIN;

DROP TRIGGER IF EXISTS trg_place_regions_point_update ON experience_locations;
DROP TRIGGER IF EXISTS trg_place_regions_point_delete ON experience_locations;
DROP FUNCTION IF EXISTS place_regions_follow_points();
-- A whole's rows follow its leaves now (the place_regions_follow_*_leaves() triggers on whole_leaves).
DROP TRIGGER IF EXISTS trg_place_regions_part_insert ON experience_parts;
DROP TRIGGER IF EXISTS trg_place_regions_part_update ON experience_parts;
DROP TRIGGER IF EXISTS trg_place_regions_part_delete ON experience_parts;
DROP FUNCTION IF EXISTS place_regions_follow_parts();
DROP FUNCTION IF EXISTS place_regions_expected(integer[], integer);
DROP FUNCTION IF EXISTS place_shown_points(integer[]);
DROP TABLE IF EXISTS experience_location_regions;

-- Recreated empty, and filled by a full placement.
DROP TABLE IF EXISTS experience_regions;
DROP TABLE IF EXISTS experience_shape_regions;

-- A claim on a column that is gone would break the closed list of db/init/02-gate.sql.
UPDATE experiences
   SET curated_fields = array_remove(array_remove(curated_fields, 'country_codes'), 'country_names')
 WHERE curated_fields && ARRAY['country_codes', 'country_names']::varchar[];
DELETE FROM experience_sync_change_fields WHERE field IN ('countryCodes', 'countryNames');
DELETE FROM experience_held_decisions WHERE field IN ('countryCodes', 'countryNames', 'country_codes', 'country_names');
DELETE FROM experience_conflict_decisions WHERE field IN ('countryCodes', 'countryNames', 'country_codes', 'country_names');
ALTER TABLE experiences DROP COLUMN IF EXISTS country_codes;
ALTER TABLE experiences DROP COLUMN IF EXISTS country_names;

COMMIT;
