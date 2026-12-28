-- 375-a-placed-work-is-taken-off-again.sql
--
-- A work a curator placed can be taken off the place again (#3741), and the act is logged as
-- work_taken_off. The curation log's list of actions is db/init/01-schema.sql's, which is not
-- re-applied, so it is brought up to it here. So is the guard on curation_state, which lets a
-- work's link go back to waiting when the act that passed it is taken back (ADR-0349).
--
-- Re-runnable: the check and the function are replaced.

BEGIN;

ALTER TABLE experience_curation_log DROP CONSTRAINT IF EXISTS experience_curation_log_action_check;
ALTER TABLE experience_curation_log ADD CONSTRAINT experience_curation_log_action_check
    CHECK (action IN ('created', 'rejected', 'unrejected', 'edited', 'added_to_region', 'removed_from_region', 'marked_former', 'marked_lost', 'state_restored', 'accepted_source', 'declined_source', 'declined_held', 'missing_dismissed', 'admission_confirmed', 'admission_overridden', 'published', 'location_marked_former', 'location_marked_lost', 'location_state_restored', 'location_missing_dismissed', 'location_edited', 'work_edited', 'arrival_refused', 'contents_refused', 'contents_unrefused', 'merged', 'merge_undone', 'views_chosen', 'component_items_answered', 'component_item_taken_back', 'admission_pin_released', 'admission_pin_kept', 'admission_pin_handed_back', 'merge_proposal_answered', 'visit_question_answered', 'identifier_settled', 'separated', 'kept_out', 'merge_proposal_taken_back', 'kind_added', 'find_site_answered', 'crowding_answered', 'part_added', 'part_taken_out', 'part_put_back', 'part_replaced', 'held_period_answered', 'time_proposal_answered', 'closure_changed', 'season_changed', 'admission_changed', 'series_question_answered', 'series_question_taken_back', 'border_answered', 'past_position_changed', 'ruin_changed', 'worship_changed', 'portrait_changed', 'work_placed', 'work_taken_off'));

-- Class (a): the moves curation_state may make, which no CHECK can state, since it sees one version of
-- a row and not the move between two (ADR-0070). A work's link now has one more.
CREATE OR REPLACE FUNCTION guard_curation_state_move() RETURNS TRIGGER AS $$
DECLARE
  allowed BOOLEAN;
BEGIN
  allowed := CASE TG_TABLE_NAME
    WHEN 'source_records' THEN (OLD.curation_state, NEW.curation_state) IN
      (('pending', 'verified'), ('auto', 'verified'), ('verified', 'auto'))
    WHEN 'treasures' THEN (OLD.curation_state, NEW.curation_state) IN
      (('pending', 'verified'))
    WHEN 'experience_treasures' THEN (OLD.curation_state, NEW.curation_state) IN
      (('pending', 'verified'), ('auto', 'pending'), ('verified', 'pending'))
    ELSE FALSE
  END;
  IF NOT allowed THEN
    RAISE EXCEPTION 'curation_state may not move from % to % on %', OLD.curation_state, NEW.curation_state, TG_TABLE_NAME
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

COMMIT;
