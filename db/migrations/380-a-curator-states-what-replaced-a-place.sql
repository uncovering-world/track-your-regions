-- 380-a-curator-states-what-replaced-a-place.sql
--
-- A curator says what stands where a place stood (#3022, ADR-0351): the Spire of Dublin where Nelson's Pillar
-- stood, which Wikidata does not state. A relation 'replaced_by' may so come from the Curators source, decided;
-- every other relation still needs a source. The log takes the two acts, the word and its removal.
--
-- Re-runnable: each check is made anew.

BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE experience_relations DROP CONSTRAINT IF EXISTS experience_relations_from_a_source;
ALTER TABLE experience_relations ADD CONSTRAINT experience_relations_from_a_source
    CHECK (source_id <> 11 OR (relation = 'replaced_by' AND decided_at IS NOT NULL));

ALTER TABLE experience_curation_log DROP CONSTRAINT IF EXISTS experience_curation_log_action_check;
ALTER TABLE experience_curation_log ADD CONSTRAINT experience_curation_log_action_check
    CHECK (action IN ('created', 'rejected', 'unrejected', 'edited', 'added_to_region', 'removed_from_region', 'marked_former', 'marked_lost', 'state_restored', 'accepted_source', 'declined_source', 'declined_held', 'missing_dismissed', 'admission_confirmed', 'admission_overridden', 'published', 'location_marked_former', 'location_marked_lost', 'location_state_restored', 'location_missing_dismissed', 'location_edited', 'work_edited', 'arrival_refused', 'contents_refused', 'contents_unrefused', 'merged', 'merge_undone', 'views_chosen', 'component_items_answered', 'component_item_taken_back', 'admission_pin_released', 'admission_pin_kept', 'admission_pin_handed_back', 'merge_proposal_answered', 'visit_question_answered', 'identifier_settled', 'separated', 'kept_out', 'merge_proposal_taken_back', 'kind_added', 'find_site_answered', 'crowding_answered', 'part_added', 'part_taken_out', 'part_put_back', 'part_replaced', 'held_period_answered', 'time_proposal_answered', 'closure_changed', 'season_changed', 'admission_changed', 'series_question_answered', 'series_question_taken_back', 'border_answered', 'past_position_changed', 'ruin_changed', 'worship_changed', 'portrait_changed', 'work_placed', 'work_taken_off', 'successor_stated', 'successor_removed'));

COMMIT;
