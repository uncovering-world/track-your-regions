-- 370-a-place-takes-its-photo-from-the-copy-of-commons.sql
--
-- Famous people's markers reads the photos beside a marker from the copy of Wikimedia Commons cut from
-- its weekly search index (#3463, ADR-0332), so the table of the photos its runs once asked Commons for
-- goes. db/init/15-life-markers.sql declares it no longer. Its 34 rows are a copy of what Commons says of
-- its files that no code reads. The mark a photo of that copy leaves on a place's record
-- (record_rule_reads.photo) is declared in db/init/03-admission.sql, which every load applies again.
--
-- Re-runnable: a table that is gone is passed over.

BEGIN;

DROP TABLE IF EXISTS workbench.life_marker_photos;

COMMIT;
