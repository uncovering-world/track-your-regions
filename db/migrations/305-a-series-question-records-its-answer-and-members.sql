-- 305-a-series-question-records-its-answer-and-members.sql
--
-- The series check asks whether a place of the Wikidata place kinds is one place or a group of
-- places, and a curator answers on the review queue (#2126). A confirmed series is marked by the
-- curator's pinned shape none, which the shape menu writes as well (ADR-0250, narrowing ADR-0225
-- decision 25), so the question row no longer carries a curator's own series: found_by loses
-- curator and its check goes. The row holds what the check read of the item, which the card shows,
-- and the places a series answer made its parts, which its take-back withdraws; the history takes
-- the answer and the take-back as two acts.
--
-- db/init/01-schema.sql declares the table and the log's check as they stand after this, and
-- db:migrate does not re-apply that file. The table holds no row anywhere yet: no writer existed.

BEGIN;

ALTER TABLE experience_series_proposals DROP CONSTRAINT IF EXISTS experience_series_proposals_found_by_answer_check;
ALTER TABLE experience_series_proposals DROP CONSTRAINT IF EXISTS experience_series_proposals_found_by_check;
ALTER TABLE experience_series_proposals ADD CONSTRAINT experience_series_proposals_found_by_check
    CHECK (found_by IN ('far_parts', 'second_point', 'ensemble_class', 'part_claims'));

-- What the check read, which the card shows: a curator's route reads no workbench table (ADR-0124).
-- signal_m goes: the spreads are columns of their own.
ALTER TABLE experience_series_proposals DROP COLUMN IF EXISTS signal_m;
ALTER TABLE experience_series_proposals ADD COLUMN IF NOT EXISTS read_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE experience_series_proposals ADD COLUMN IF NOT EXISTS parts integer NOT NULL DEFAULT 0;
ALTER TABLE experience_series_proposals ADD COLUMN IF NOT EXISTS named_parts jsonb;
ALTER TABLE experience_series_proposals ADD COLUMN IF NOT EXISTS parts_spread_m integer;
ALTER TABLE experience_series_proposals ADD COLUMN IF NOT EXISTS nearest_part_m integer;
ALTER TABLE experience_series_proposals ADD COLUMN IF NOT EXISTS own_spread_m integer;
ALTER TABLE experience_series_proposals ADD COLUMN IF NOT EXISTS group_class varchar(20);
ALTER TABLE experience_series_proposals ADD COLUMN IF NOT EXISTS group_class_label text;
ALTER TABLE experience_series_proposals ADD COLUMN IF NOT EXISTS offered_ids integer[] NOT NULL DEFAULT '{}';
ALTER TABLE experience_series_proposals ADD COLUMN IF NOT EXISTS member_ids integer[];
ALTER TABLE experience_series_proposals DROP CONSTRAINT IF EXISTS experience_series_proposals_member_ids_check;
ALTER TABLE experience_series_proposals ADD CONSTRAINT experience_series_proposals_member_ids_check
    CHECK (member_ids IS NULL OR answer = 'series');

ALTER TABLE experience_curation_log DROP CONSTRAINT IF EXISTS experience_curation_log_action_check;
ALTER TABLE experience_curation_log ADD CONSTRAINT experience_curation_log_action_check
    CHECK (action IN ('created', 'rejected', 'unrejected', 'edited', 'added_to_region', 'removed_from_region', 'marked_former', 'marked_lost', 'state_restored', 'accepted_source', 'declined_source', 'declined_held', 'missing_dismissed', 'admission_confirmed', 'admission_overridden', 'published', 'location_marked_former', 'location_marked_lost', 'location_state_restored', 'location_missing_dismissed', 'location_edited', 'work_edited', 'arrival_refused', 'contents_refused', 'contents_unrefused', 'merged', 'merge_undone', 'views_chosen', 'component_items_answered', 'component_item_taken_back', 'admission_pin_released', 'admission_pin_kept', 'admission_pin_handed_back', 'merge_proposal_answered', 'visit_question_answered', 'identifier_settled', 'separated', 'kept_out', 'merge_proposal_taken_back', 'kind_added', 'find_site_answered', 'crowding_answered', 'part_added', 'part_taken_out', 'part_put_back', 'part_replaced', 'held_period_answered', 'time_proposal_answered', 'closure_changed', 'season_changed', 'admission_changed', 'series_question_answered', 'series_question_taken_back'));

COMMIT;
