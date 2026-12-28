-- 374-a-curator-says-where-a-work-is-shown.sql
--
-- A curator's answer to where a famous work is shown (#1751, ADR-0345) is kept on the question and
-- logged as work_placed on the place. The curation log's list of actions is db/init/01-schema.sql's,
-- which is not re-applied, and db/init/28-unplaced-works.sql creates its table only where there is
-- none, so both are brought up to them here.
--
-- Re-runnable: the check is replaced, a column is added only where it is missing.

BEGIN;

ALTER TABLE experience_curation_log DROP CONSTRAINT IF EXISTS experience_curation_log_action_check;
ALTER TABLE experience_curation_log ADD CONSTRAINT experience_curation_log_action_check
    CHECK (action IN ('created', 'rejected', 'unrejected', 'edited', 'added_to_region', 'removed_from_region', 'marked_former', 'marked_lost', 'state_restored', 'accepted_source', 'declined_source', 'declined_held', 'missing_dismissed', 'admission_confirmed', 'admission_overridden', 'published', 'location_marked_former', 'location_marked_lost', 'location_state_restored', 'location_missing_dismissed', 'location_edited', 'work_edited', 'arrival_refused', 'contents_refused', 'contents_unrefused', 'merged', 'merge_undone', 'views_chosen', 'component_items_answered', 'component_item_taken_back', 'admission_pin_released', 'admission_pin_kept', 'admission_pin_handed_back', 'merge_proposal_answered', 'visit_question_answered', 'identifier_settled', 'separated', 'kept_out', 'merge_proposal_taken_back', 'kind_added', 'find_site_answered', 'crowding_answered', 'part_added', 'part_taken_out', 'part_put_back', 'part_replaced', 'held_period_answered', 'time_proposal_answered', 'closure_changed', 'season_changed', 'admission_changed', 'series_question_answered', 'series_question_taken_back', 'border_answered', 'past_position_changed', 'ruin_changed', 'worship_changed', 'portrait_changed', 'work_placed'));

ALTER TABLE IF EXISTS unplaced_works
    ADD COLUMN IF NOT EXISTS answer varchar(20)
        CONSTRAINT unplaced_works_answer_check CHECK (answer IN ('shown_at', 'not_one_object', 'nowhere')),
    ADD COLUMN IF NOT EXISTS answered_by integer
        CONSTRAINT unplaced_works_answered_by_fkey REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS answered_at timestamptz;
ALTER TABLE IF EXISTS unplaced_works DROP CONSTRAINT IF EXISTS unplaced_works_answered_check;
ALTER TABLE IF EXISTS unplaced_works ADD CONSTRAINT unplaced_works_answered_check
    CHECK ((answer IS NULL) = (answered_at IS NULL));

COMMIT;
