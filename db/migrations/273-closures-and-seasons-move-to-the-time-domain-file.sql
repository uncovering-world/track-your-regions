-- 273-closures-and-seasons-move-to-the-time-domain-file.sql
--
-- A place's closures and seasons, and what a source proposes of them, move to
-- the revised model (#2649, ADR-0217 decisions 9 and 13, ADR-0227): the two
-- tables leave db/init/01-schema.sql for db/init/05-time.sql in a trimmed
-- shape. A season is a window of months that may shift from year to year; a
-- proposal is a closure or a season read from OpenStreetMap's opening_hours,
-- with the object, the value read and the layer's date (ADR-0059).
--
-- Dropped here, whatever shape a database holds them in: place_seasons and
-- experience_time_proposals, which no writer or reader ever held (migration
-- 265 created them empty). The re-apply of the domain files that db:migrate
-- runs after this file creates them again, empty, for the runs' proposal pass
-- to fill (docs/tech/model-transition.md rule 3), and gives place_periods the
-- proposal a closure was confirmed from and the closed list of a closure's
-- reasons. Nothing is written into the area's tables.
--
-- Three actions join the curation log's list: time_proposal_answered (a
-- curator's answer to a proposed closure or season), closure_changed and
-- season_changed (a confirmed one ended, corrected or removed from the curate
-- dialog). Four reasons join its vocabulary (CURATION_REASON_CODES in
-- @tyr/shared/curationLog): reopened, never-closed, no-longer-seasonal and
-- never-seasonal. db/init/01-schema.sql adds the reason CHECK only where it is
-- missing, so a database that holds the old one gets the new list here.

BEGIN;

DROP TABLE IF EXISTS place_seasons;
DROP TABLE IF EXISTS experience_time_proposals;

ALTER TABLE experience_curation_log DROP CONSTRAINT IF EXISTS experience_curation_log_action_check;
ALTER TABLE experience_curation_log ADD CONSTRAINT experience_curation_log_action_check
    CHECK (action IN ('created', 'rejected', 'unrejected', 'edited', 'added_to_region', 'removed_from_region', 'marked_former', 'marked_lost', 'state_restored', 'accepted_source', 'declined_source', 'declined_held', 'missing_dismissed', 'admission_confirmed', 'admission_overridden', 'published', 'location_marked_former', 'location_marked_lost', 'location_state_restored', 'location_missing_dismissed', 'location_edited', 'work_edited', 'arrival_refused', 'contents_refused', 'contents_unrefused', 'merged', 'merge_undone', 'views_chosen', 'component_items_answered', 'component_item_taken_back', 'admission_pin_released', 'admission_pin_kept', 'admission_pin_handed_back', 'merge_proposal_answered', 'visit_question_answered', 'identifier_settled', 'separated', 'kept_out', 'merge_proposal_taken_back', 'kind_added', 'find_site_answered', 'crowding_answered', 'part_added', 'part_taken_out', 'part_put_back', 'part_replaced', 'held_period_answered', 'time_proposal_answered', 'closure_changed', 'season_changed'));
ALTER TABLE experience_curation_log DROP CONSTRAINT IF EXISTS experience_curation_log_reason_code_check;
ALTER TABLE experience_curation_log ADD CONSTRAINT experience_curation_log_reason_code_check
    CHECK ((reason_code IN ('not-this-kind', 'not-worth-a-visit', 'not-one-place', 'wrong-place', 'duplicate', 'gone', 'source-text', 'missing-from-rule', 'never-gone', 'rebuilt', 'source-page', 'place-history', 'own-website', 'official-notice', 'reopened', 'never-closed', 'no-longer-seasonal', 'never-seasonal', 'other')));

COMMIT;
