-- 306-a-series-answer-names-the-merge-it-ran.sql
--
-- A curator answers the series question "the same place as ..." (#2126): Medinet Habu and the
-- Mortuary Temple of Ramesses III, 70 m pin to pin, are one place, and the answer folds one into the
-- other through the merge machinery (ADR-0086). The question row names the merge the answer ran, as
-- a pair's "one place" does (experience_merge_proposals.merge_id), so the merge's own Undo, from the
-- history, asks the question again; the answer has no take-back of its own.
--
-- db/init/01-schema.sql declares the column and its check as they stand after this, and db:migrate
-- does not re-apply that file. No row answers same_place anywhere yet: no writer existed.

BEGIN;

ALTER TABLE experience_series_proposals ADD COLUMN IF NOT EXISTS merge_id integer
    CONSTRAINT experience_series_proposals_merge_id_fkey REFERENCES experience_merges(id);
ALTER TABLE experience_series_proposals DROP CONSTRAINT IF EXISTS experience_series_proposals_merge_id_check;
ALTER TABLE experience_series_proposals ADD CONSTRAINT experience_series_proposals_merge_id_check
    CHECK ((merge_id IS NOT NULL) = coalesce(answer = 'same_place', false));

COMMIT;
