-- 271-a-places-time-moves-to-its-domain-file.sql
--
-- A place's time moves to the revised model (#2649, ADR-0226, ADR-0227): its two
-- tables and the functions that derive standing from them leave
-- db/init/01-schema.sql for the domain file db/init/05-time.sql, which gives a
-- period generated outer days, an ending 'closed' for a membership's own
-- standing, no named use, and a derived gone column on experiences and on
-- source_records beside stands_today.
--
-- Dropped here: the two tables, the triggers the old functions held on
-- experiences and source_records, the functions themselves, and the old index
-- of the places that do not stand. The re-apply of the domain files that
-- db:migrate runs after this file creates them again, empty, for the runs to
-- fill (docs/tech/model-transition.md rule 3).
--
-- With no period left, every place and membership stands, which is what the
-- derived column says of a place with none: the rows the old periods kept off
-- today's lists are written back to true here, while no trigger guards the
-- column, so the guard the re-apply creates finds every row as it would derive
-- it. Nothing is written into the area's tables.
--
-- Three reasons join the curation log's vocabulary (CURATION_REASON_CODES in
-- @tyr/shared/curationLog), for a curator's answer about a place's time: a
-- history of the place, the place's own website, news or an official notice.
-- db/init/01-schema.sql adds the CHECK only where it is missing, so a database
-- that holds the old one gets the new list here, and one action joins the
-- log's list the same way: held_period_answered, a curator's answer to a list
-- of a place's dates a run held back.

BEGIN;

DROP TRIGGER IF EXISTS trg_new_place_stands ON experiences;
DROP TRIGGER IF EXISTS trg_stands_today_is_derived ON experiences;
DROP TRIGGER IF EXISTS trg_source_record_stands ON source_records;
DROP TRIGGER IF EXISTS trg_record_stands_is_derived ON source_records;

DROP TABLE IF EXISTS record_periods;
DROP TABLE IF EXISTS place_periods;

DROP FUNCTION IF EXISTS refresh_standing_due();
DROP FUNCTION IF EXISTS place_periods_follow();
DROP FUNCTION IF EXISTS place_periods_stamped();
DROP FUNCTION IF EXISTS source_record_stands();
DROP FUNCTION IF EXISTS record_stands_is_derived();
DROP FUNCTION IF EXISTS stands_today_is_derived();
DROP FUNCTION IF EXISTS refresh_standing(INTEGER[]);
DROP FUNCTION IF EXISTS stands_on_day(INTEGER, INTEGER, INTEGER);

DROP INDEX IF EXISTS idx_experiences_gone;

UPDATE experiences SET stands_today = true WHERE NOT stands_today;
UPDATE source_records SET stands_today = true WHERE NOT stands_today;

-- A curator's answer to a list of a place's dates a run held back is logged (held_period_answered).
ALTER TABLE experience_curation_log DROP CONSTRAINT IF EXISTS experience_curation_log_action_check;
ALTER TABLE experience_curation_log ADD CONSTRAINT experience_curation_log_action_check
    CHECK (action IN ('created', 'rejected', 'unrejected', 'edited', 'added_to_region', 'removed_from_region', 'marked_former', 'marked_lost', 'state_restored', 'accepted_source', 'declined_source', 'declined_held', 'missing_dismissed', 'admission_confirmed', 'admission_overridden', 'published', 'location_marked_former', 'location_marked_lost', 'location_state_restored', 'location_missing_dismissed', 'location_edited', 'work_edited', 'arrival_refused', 'contents_refused', 'contents_unrefused', 'merged', 'merge_undone', 'views_chosen', 'component_items_answered', 'component_item_taken_back', 'admission_pin_released', 'admission_pin_kept', 'admission_pin_handed_back', 'merge_proposal_answered', 'visit_question_answered', 'identifier_settled', 'separated', 'kept_out', 'merge_proposal_taken_back', 'kind_added', 'find_site_answered', 'crowding_answered', 'part_added', 'part_taken_out', 'part_put_back', 'part_replaced', 'held_period_answered'));
ALTER TABLE experience_curation_log DROP CONSTRAINT IF EXISTS experience_curation_log_reason_code_check;
ALTER TABLE experience_curation_log ADD CONSTRAINT experience_curation_log_reason_code_check
    CHECK ((reason_code IN ('not-this-kind', 'not-worth-a-visit', 'not-one-place', 'wrong-place', 'duplicate', 'gone', 'source-text', 'missing-from-rule', 'never-gone', 'rebuilt', 'source-page', 'place-history', 'own-website', 'official-notice', 'other')));

COMMIT;
