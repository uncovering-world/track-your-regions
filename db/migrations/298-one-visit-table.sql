-- 298-one-visit-table.sql
--
-- A traveller's visits are one table (#2653, ADR-0219 decisions 1 and 2, ADR-0225 decision 40): a
-- row per traveller and thing met, on a place, a work or a region, with its trips under it whichever
-- it is on. db/init/12-visits.sql declares user_visits, user_visit_trips and
-- separated_visit_questions, and the re-apply after this file creates them empty.
--
-- So, for a database made before it:
-- - the three visit tables go, user_visited_experiences, user_visited_regions and
--   user_viewed_treasures, with the trips and the separation's questions that hang on the first;
--   no visit is carried (docs/tech/model-transition.md rule 3);
-- - held_at_on() goes: nothing read it, and it returns with the tick on an event (#1676).

BEGIN;

DROP TABLE IF EXISTS separated_visit_questions;
DROP TABLE IF EXISTS user_visit_trips;
DROP TABLE IF EXISTS user_visited_experiences;
DROP TABLE IF EXISTS user_visited_regions;
DROP TABLE IF EXISTS user_viewed_treasures;
DROP FUNCTION IF EXISTS held_at_on(integer, integer, integer);

COMMIT;
