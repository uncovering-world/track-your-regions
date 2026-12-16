-- 330-series-answered-from-the-list.sql
--
-- The series check answers a group of places itself where the World Heritage list does (#3080,
-- ADR-0260): at least 10 places offered as its parts, at least 90 % of them listed components of
-- one site. Such an answer names no curator, so the question records that the catalogue gave it
-- and what it rests on. On the development catalogue on 2026-12-16 that is two of the 234 open
-- questions: the Upper Germanic-Rhaetian Limes and the Mozu Kofun Group (Hadrian's Wall clears the
-- bar too, but a curator answered it). Every answer already given is a curator's, so both columns
-- start at their defaults. The curation
-- log's check admitting the answer without a curator is in db/init/02-gate.sql, which db:migrate
-- re-applies. db/init/01-schema.sql declares the same.
--
-- Re-runnable: the columns are added only where they are not there yet, and the check is replaced.

BEGIN;

ALTER TABLE experience_series_proposals ADD COLUMN IF NOT EXISTS answered_by_catalogue boolean NOT NULL DEFAULT false;
ALTER TABLE experience_series_proposals ADD COLUMN IF NOT EXISTS answer_basis jsonb;
ALTER TABLE experience_series_proposals DROP CONSTRAINT IF EXISTS experience_series_proposals_catalogue_check;
ALTER TABLE experience_series_proposals ADD CONSTRAINT experience_series_proposals_catalogue_check
    CHECK ((answer_basis IS NOT NULL) = answered_by_catalogue
       AND (NOT answered_by_catalogue OR (answer = 'series' AND answered_by IS NULL)));

COMMIT;
