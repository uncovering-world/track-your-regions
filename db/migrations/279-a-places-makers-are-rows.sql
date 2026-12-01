-- 279-a-places-makers-are-rows.sql
--
-- A place's makers move to the makers domain file (#2651, ADR-0225 decisions 7 and 11, ADR-0227):
-- db/init/07-makers.sql, re-applied after this file, creates experience_makers empty and adds
-- each source's view of the makers on its membership (source_records.reported_makers), for the
-- seven place kinds' runs to fill (docs/tech/model-transition.md rule 3). This file drops what
-- they replace:
--
-- * experience_makers as migration 265 made it, which nothing wrote, and the view column 264
--   added, which nothing wrote either;
-- * the membership's facts, which held a monument's year and its makers' names: the makers are
--   read again as rows, and the year is not moved, since the place's stood period already holds
--   its beginning (#2649);
-- * the proposals of those two facts in the changesets, and a curator's answer to one, so no
--   publish writes a field nothing holds any more.

BEGIN;

DROP TABLE IF EXISTS experience_makers;
ALTER TABLE source_records DROP COLUMN IF EXISTS reported_makers;
ALTER TABLE source_records DROP COLUMN IF EXISTS facts;

DELETE FROM experience_sync_change_fields WHERE field IN ('metadata.creators', 'metadata.year');
DELETE FROM experience_held_decisions WHERE field IN ('metadata.creators', 'metadata.year');
DELETE FROM experience_conflict_decisions WHERE field IN ('metadata.creators', 'metadata.year');

COMMIT;
