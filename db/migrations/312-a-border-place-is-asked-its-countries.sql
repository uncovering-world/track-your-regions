-- 312-a-border-place-is-asked-its-countries.sql
--
-- A place by a border whose source names a country its pin is not in is asked on the review page
-- which country it is in (#2135, ADR-0251 decision 6), and a curator's answer places it. db/init/13-countries.sql, which
-- db:migrate re-applies after this, creates what holds the two: placement_asks, the question, and
-- curator_claims, the curator's statement of the countries and of the leaf chosen, which is no
-- column of the place. Placement writes a curator's leaf into experience_shape_regions under a new
-- basis, curator, so its check gains the value, and the history takes the answer and its take-back
-- as two acts, so the log's action check gains them. The reasons a curator gives are
-- db/init/02-gate.sql's, re-applied too.
--
-- Nothing is written here: the questions come from the next placement of world view 5 (Region
-- Assignment), and the answers from curators.

BEGIN;

ALTER TABLE experience_shape_regions DROP CONSTRAINT IF EXISTS experience_shape_regions_basis_check;
ALTER TABLE experience_shape_regions ADD CONSTRAINT experience_shape_regions_basis_check
    CHECK (basis IN ('point', 'area', 'line', 'nearest', 'record', 'source', 'curator', 'named'));

ALTER TABLE experience_curation_log DROP CONSTRAINT IF EXISTS experience_curation_log_action_check;
ALTER TABLE experience_curation_log ADD CONSTRAINT experience_curation_log_action_check
    CHECK (action IN ('created', 'rejected', 'unrejected', 'edited', 'added_to_region', 'removed_from_region', 'marked_former', 'marked_lost', 'state_restored', 'accepted_source', 'declined_source', 'declined_held', 'missing_dismissed', 'admission_confirmed', 'admission_overridden', 'published', 'location_marked_former', 'location_marked_lost', 'location_state_restored', 'location_missing_dismissed', 'location_edited', 'work_edited', 'arrival_refused', 'contents_refused', 'contents_unrefused', 'merged', 'merge_undone', 'views_chosen', 'component_items_answered', 'component_item_taken_back', 'admission_pin_released', 'admission_pin_kept', 'admission_pin_handed_back', 'merge_proposal_answered', 'visit_question_answered', 'identifier_settled', 'separated', 'kept_out', 'merge_proposal_taken_back', 'kind_added', 'find_site_answered', 'crowding_answered', 'part_added', 'part_taken_out', 'part_put_back', 'part_replaced', 'held_period_answered', 'time_proposal_answered', 'closure_changed', 'season_changed', 'admission_changed', 'series_question_answered', 'series_question_taken_back', 'countries_answered', 'countries_taken_back'));

COMMIT;
