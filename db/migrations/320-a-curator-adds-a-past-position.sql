-- 320-a-curator-adds-a-past-position.sql
--
-- A place keeps the sites it stood at before (#2893, ADR-0217 decision 11, ADR-0225 decision 19):
-- a past position is a period of the place saying it stood at a point (place_periods, says
-- sited), which a run proposes from a Wikidata coordinate dated with an end time and a curator
-- answers or enters by hand. The tables' columns and checks are in the time domain file
-- (db/init/05-time.sql), which db:migrate re-applies after this. What the domain file cannot
-- reach is the curation log's closed list of acts, declared in db/init/01-schema.sql: a curator's
-- hand entry or removal of a past position is logged as past_position_changed, which this adds.
--
-- Re-runnable: the check is dropped and added again. No row is written.

BEGIN;

ALTER TABLE experience_curation_log DROP CONSTRAINT IF EXISTS experience_curation_log_action_check;
ALTER TABLE experience_curation_log ADD CONSTRAINT experience_curation_log_action_check
    CHECK (action IN ('created', 'rejected', 'unrejected', 'edited', 'added_to_region', 'removed_from_region', 'marked_former', 'marked_lost', 'state_restored', 'accepted_source', 'declined_source', 'declined_held', 'missing_dismissed', 'admission_confirmed', 'admission_overridden', 'published', 'location_marked_former', 'location_marked_lost', 'location_state_restored', 'location_missing_dismissed', 'location_edited', 'work_edited', 'arrival_refused', 'contents_refused', 'contents_unrefused', 'merged', 'merge_undone', 'views_chosen', 'component_items_answered', 'component_item_taken_back', 'admission_pin_released', 'admission_pin_kept', 'admission_pin_handed_back', 'merge_proposal_answered', 'visit_question_answered', 'identifier_settled', 'separated', 'kept_out', 'merge_proposal_taken_back', 'kind_added', 'find_site_answered', 'crowding_answered', 'part_added', 'part_taken_out', 'part_put_back', 'part_replaced', 'held_period_answered', 'time_proposal_answered', 'closure_changed', 'season_changed', 'admission_changed', 'series_question_answered', 'series_question_taken_back', 'border_answered', 'past_position_changed'));

COMMIT;
