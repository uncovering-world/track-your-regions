-- 331-a-gone-place-is-asked-its-end.sql
--
-- Jev's reading of what a visitor finds at a place tells a place that stood and was taken down
-- (gone) from one that never offered a sight (nothing), and a run asks a place read gone for its
-- end instead of suggesting its refusal (#3085; ADR-0217 decision 5, ADR-0228). A reading and a
-- question may say gone, and a question whether a place is gone is answered gone or stands.
-- db/init/01-schema.sql declares the same.
--
-- The open questions read nothing were raised on the six readings, where nothing held both: on the
-- development catalogue on 2026-12-16, 154 of the 185 open questions, among them the Statue of
-- Francisco Franco in Melilla and the Stalin Monument. They are taken back, unanswered, so each
-- kind's next run reads the place again with the new question and asks what it asks now; a place
-- that no longer stands is not read. An answered question, and an open one read not-a-place or
-- object, stays.
--
-- Re-runnable: each check is replaced, and a second run finds no open question read nothing that
-- the first left.

BEGIN;

ALTER TABLE experience_visit_suggestions DROP CONSTRAINT IF EXISTS experience_visit_suggestions_reading_check;
ALTER TABLE experience_visit_suggestions ADD CONSTRAINT experience_visit_suggestions_reading_check
    CHECK (reading IN ('visit', 'part', 'object', 'gone', 'nothing', 'not-a-place', 'other-kind'));

ALTER TABLE experience_visit_questions DROP CONSTRAINT IF EXISTS experience_visit_questions_reading_check;
ALTER TABLE experience_visit_questions ADD CONSTRAINT experience_visit_questions_reading_check
    CHECK (reading IN ('gone', 'nothing', 'not-a-place', 'object'));

ALTER TABLE experience_visit_questions DROP CONSTRAINT IF EXISTS experience_visit_questions_answer_check;
ALTER TABLE experience_visit_questions ADD CONSTRAINT experience_visit_questions_answer_check
    CHECK (answer IN ('kept', 'refused', 'gone', 'stands'));

DELETE FROM experience_visit_questions WHERE answer IS NULL AND reading = 'nothing';

COMMIT;
