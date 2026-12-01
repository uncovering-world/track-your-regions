-- 281-a-link-holds-when-the-work-was-there.sql
--
-- A link from a work to its place holds when the work was there (#2622, #2651, ADR-0217 decision 4,
-- ADR-0225 decision 27): db/init/06-works.sql, re-applied after this file, creates a link's periods
-- and each source's view of them empty, for the Art Museums, Archaeology and Places of worship runs
-- to fill (docs/tech/model-transition.md rule 3), with the triggers that hold them to one history
-- and derive experience_treasures.here_today from them. Migration 280 already dropped the tables of
-- the same names the model had added, so nothing of them is left to drop here.
--
-- What a database that holds data needs beyond that re-apply: whether a place holds a work a reader
-- is shown, which the crowding of a crowded city reads (ADR-0173), now asks whether the work is
-- there today too. The function is the legacy file's, which db:migrate does not re-apply, so it is
-- restated here as 01-schema.sql now states it: San Luigi dei Francesi is still exempt for its
-- three Caravaggios, which hang there today, and a museum whose only works left it is not.

BEGIN;

-- The body reads experience_treasures.here_today, which 06-works.sql creates only when it is
-- re-applied after the pending migrations: a database that runs 280 and 281 in one go holds no
-- such table yet. The body is checked when the function is first called, as 01-schema.sql's are.
SET LOCAL check_function_bodies = off;

-- Class (e): a reader of the crowding recount (ADR-0173), inlined into crowding_above() as before:
-- whether a place holds a work a reader is shown, a link the source still places, of a work there
-- today, neither unread.
CREATE OR REPLACE FUNCTION place_shows_works(place integer) RETURNS boolean
LANGUAGE sql STABLE PARALLEL SAFE AS $$
  SELECT EXISTS (
    SELECT 1 FROM experience_treasures et
      JOIN treasures t ON t.id = et.treasure_id
     WHERE et.experience_id = place AND et.missing_since IS NULL AND et.here_today
       AND et.curation_state <> 'pending' AND t.curation_state <> 'pending')
$$;

COMMIT;
