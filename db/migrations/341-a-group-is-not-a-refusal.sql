-- 341-a-group-is-not-a-refusal.sql
--
-- Jev's reading of what a visitor finds at a place now tells a group of separate places known
-- under one name (group) from what is not a place at all (not-a-place: a culture, a kingdom, a
-- period, an institution, a city's ancient name). A group is kept as a whole above its parts
-- (#1723, ADR-0218) and is never offered a refusal: the series check asks a place read as a group
-- whether it is one (found_by read_as_group), the card a curator confirms a group on (#3157).
-- db/init/01-schema.sql declares the same (#3308).
--
-- The open questions read not-a-place were raised on a reading that held both: on the development
-- catalogue on 2026-12-21, 17 of the 51 were groups, Seven Sisters with its seven buildings and
-- the Catacombs of Rome among them, each suggested for refusal. They are taken back, unanswered,
-- so each kind's next run reads the place again with the new question and asks what it asks now;
-- a place kept as a whole is not read. An answered question, and an open one of another reading,
-- stays.
--
-- Re-runnable: each check is replaced, and a second run finds no open question read not-a-place
-- that the first left.

BEGIN;

ALTER TABLE experience_visit_suggestions DROP CONSTRAINT IF EXISTS experience_visit_suggestions_reading_check;
ALTER TABLE experience_visit_suggestions ADD CONSTRAINT experience_visit_suggestions_reading_check
    CHECK (reading IN ('visit', 'part', 'object', 'gone', 'nothing', 'not-a-place', 'group', 'other-kind'));

ALTER TABLE experience_series_proposals DROP CONSTRAINT IF EXISTS experience_series_proposals_found_by_check;
ALTER TABLE experience_series_proposals ADD CONSTRAINT experience_series_proposals_found_by_check
    CHECK (found_by IN ('far_parts', 'second_point', 'ensemble_class', 'part_claims', 'read_as_group'));

DELETE FROM experience_visit_questions WHERE answer IS NULL AND reading = 'not-a-place';

COMMIT;
