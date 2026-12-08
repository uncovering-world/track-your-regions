-- 300-a-held-list-is-asked-by-its-own-row.sql
--
-- The question a run raises about one list of a record's view of a place's periods is a row of its
-- own (#2865, ADR-0217 decision 3). It was a mark on the list's periods, so a list the source no
-- longer reports at all, which has no period to mark, was never asked: UNESCO run 1211 left 150
-- published World Heritage places with a designation's year as when their ground began to stand, the
-- Historic Sanctuary of Machu Picchu "since 1981" among them, and raised no card.
-- db/init/05-time.sql declares record_period_questions, and the re-apply after this file creates it
-- empty.
--
-- So, for a database made before it, the marks on record_periods go: the next run of each source
-- asks its held lists again, and no curator's no is carried (docs/tech/model-transition.md rule 3).

BEGIN;

DROP INDEX IF EXISTS idx_record_periods_asked;
DROP INDEX IF EXISTS idx_record_periods_refused;
ALTER TABLE record_periods DROP CONSTRAINT IF EXISTS record_periods_refused_pair;
ALTER TABLE record_periods DROP COLUMN IF EXISTS asked_at;
ALTER TABLE record_periods DROP COLUMN IF EXISTS refused_at;
ALTER TABLE record_periods DROP COLUMN IF EXISTS refused_by;

COMMIT;
