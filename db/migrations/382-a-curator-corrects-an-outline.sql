-- 382-a-curator-corrects-an-outline.sql
--
-- A curator removes a place's wrong outline, or names another one for it (#2471, ADR-0354): Al-Hirah showed the
-- outline of a site 10 km off. A curator's outline is a view of the place on no source's record, an OpenStreetMap
-- object's or a Wikimedia Commons map file's, with the licence the file states. The log takes the three acts.
-- db/init/08-ground.sql declares the same table, and its functions follow when it is re-applied after this.
--
-- Re-runnable: a column is added only where it is missing, and each check is made anew. No place held a claim on
-- its outline when this was written (0 of 4,390 on the development database, 2026-12-30), so none is settled again.

BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE record_geometries ALTER COLUMN record_id DROP NOT NULL;
ALTER TABLE record_geometries ADD COLUMN IF NOT EXISTS licence varchar(20);
ALTER TABLE record_geometries ADD COLUMN IF NOT EXISTS curated_at timestamptz;
ALTER TABLE record_geometries ADD COLUMN IF NOT EXISTS curated_by integer;

ALTER TABLE record_geometries DROP CONSTRAINT IF EXISTS record_geometries_curated_by_fkey;
ALTER TABLE record_geometries ADD CONSTRAINT record_geometries_curated_by_fkey
    FOREIGN KEY (curated_by) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE record_geometries DROP CONSTRAINT IF EXISTS record_geometries_experience_id_fkey;
ALTER TABLE record_geometries ADD CONSTRAINT record_geometries_experience_id_fkey
    FOREIGN KEY (experience_id) REFERENCES experiences (id) ON DELETE CASCADE;
ALTER TABLE record_geometries DROP CONSTRAINT IF EXISTS record_geometries_origin_check;
ALTER TABLE record_geometries ADD CONSTRAINT record_geometries_origin_check CHECK (origin IN ('osm', 'commons'));
ALTER TABLE record_geometries DROP CONSTRAINT IF EXISTS record_geometries_door_check;
ALTER TABLE record_geometries ADD CONSTRAINT record_geometries_door_check
    CHECK (door IN ('local', 'qlever', 'overpass', 'commons'));
ALTER TABLE record_geometries DROP CONSTRAINT IF EXISTS record_geometries_licence_free;
ALTER TABLE record_geometries ADD CONSTRAINT record_geometries_licence_free CHECK (
    licence ~ '^(CC0-1\.0|CC-BY(-SA)?-(1\.0|2\.0|2\.5|3\.0|4\.0)|ODbL-1\.0|dl-de-zero-2\.0|dl-de-by-[12]\.0)\+?$');
ALTER TABLE record_geometries DROP CONSTRAINT IF EXISTS record_geometries_a_source_or_a_curator;
ALTER TABLE record_geometries ADD CONSTRAINT record_geometries_a_source_or_a_curator CHECK (
    (record_id IS NULL) = (curated_at IS NOT NULL) AND (curated_by IS NULL OR curated_at IS NOT NULL)
    AND (record_id IS NOT NULL OR role = 'outline'));
ALTER TABLE record_geometries DROP CONSTRAINT IF EXISTS record_geometries_commons_file;
ALTER TABLE record_geometries ADD CONSTRAINT record_geometries_commons_file CHECK (
    (origin = 'commons') = (door = 'commons') AND (origin = 'commons') = (licence IS NOT NULL)
    AND (origin <> 'commons' OR (record_id IS NULL AND cardinality(object_refs) = 1 AND object_refs[1] ~ '^Data:.+\.map$')));

ALTER TABLE experience_curation_log DROP CONSTRAINT IF EXISTS experience_curation_log_action_check;
ALTER TABLE experience_curation_log ADD CONSTRAINT experience_curation_log_action_check
    CHECK (action IN ('created', 'rejected', 'unrejected', 'edited', 'added_to_region', 'removed_from_region', 'marked_former', 'marked_lost', 'state_restored', 'accepted_source', 'declined_source', 'declined_held', 'missing_dismissed', 'admission_confirmed', 'admission_overridden', 'published', 'location_marked_former', 'location_marked_lost', 'location_state_restored', 'location_missing_dismissed', 'location_edited', 'work_edited', 'arrival_refused', 'contents_refused', 'contents_unrefused', 'merged', 'merge_undone', 'views_chosen', 'component_items_answered', 'component_item_taken_back', 'admission_pin_released', 'admission_pin_kept', 'admission_pin_handed_back', 'merge_proposal_answered', 'visit_question_answered', 'identifier_settled', 'separated', 'kept_out', 'merge_proposal_taken_back', 'kind_added', 'find_site_answered', 'crowding_answered', 'part_added', 'part_taken_out', 'part_put_back', 'part_replaced', 'held_period_answered', 'time_proposal_answered', 'closure_changed', 'season_changed', 'admission_changed', 'series_question_answered', 'series_question_taken_back', 'border_answered', 'past_position_changed', 'ruin_changed', 'worship_changed', 'portrait_changed', 'work_placed', 'work_taken_off', 'successor_stated', 'successor_removed', 'outline_replaced', 'outline_removed', 'outline_handed_back'));

COMMENT ON COLUMN experiences.boundary IS 'The outline the place shows: a copy of one source''s outline view or of a curator''s (boundary_view_id), with its area in area_km2, written by place_ground_views() alone (ADR-0232 decision 2, ADR-0354). NULL where no source drew one, or a curator took it off.';

COMMIT;
