-- 317-a-place-near-a-border-is-asked-its-side.sql
--
-- A point place within 400 m of another leaf of the base-layer world view, or 1,400 m where its point
-- is approximate, is asked which side it is on (#2999, ADR-0252). The answers store no region and no
-- country: the place stands where its point is, its point is corrected, or the provider's line is
-- reported as drawn off. db/init/09-placement.sql creates the leaves near each point
-- (experience_border_leaves), the curator's answers (experience_border_answers) and the functions
-- placement fills the leaves with, and db:migrate re-applies it after this file. The leaves are filled
-- by the next placement of the base-layer world view (the admin panel's Region Assignment); until it
-- runs nothing is asked. This file widens the history's actions by the answer, since db:migrate does
-- not re-apply db/init/01-schema.sql.

BEGIN;

ALTER TABLE experience_curation_log DROP CONSTRAINT IF EXISTS experience_curation_log_action_check;
ALTER TABLE experience_curation_log ADD CONSTRAINT experience_curation_log_action_check
    CHECK (action IN ('created', 'rejected', 'unrejected', 'edited', 'added_to_region', 'removed_from_region', 'marked_former', 'marked_lost', 'state_restored', 'accepted_source', 'declined_source', 'declined_held', 'missing_dismissed', 'admission_confirmed', 'admission_overridden', 'published', 'location_marked_former', 'location_marked_lost', 'location_state_restored', 'location_missing_dismissed', 'location_edited', 'work_edited', 'arrival_refused', 'contents_refused', 'contents_unrefused', 'merged', 'merge_undone', 'views_chosen', 'component_items_answered', 'component_item_taken_back', 'admission_pin_released', 'admission_pin_kept', 'admission_pin_handed_back', 'merge_proposal_answered', 'visit_question_answered', 'identifier_settled', 'separated', 'kept_out', 'merge_proposal_taken_back', 'kind_added', 'find_site_answered', 'crowding_answered', 'part_added', 'part_taken_out', 'part_put_back', 'part_replaced', 'held_period_answered', 'time_proposal_answered', 'closure_changed', 'season_changed', 'admission_changed', 'series_question_answered', 'series_question_taken_back', 'border_answered'));

COMMIT;
