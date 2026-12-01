-- 280-a-work-and-its-placement.sql
--
-- A work and its placement move to the works domain file (#2651, ADR-0225 decisions 7, 11, 12
-- and 26, ADR-0227): db/init/06-works.sql, re-applied after this file, creates the works, their
-- links, the links' placements, the find-site links and the hand-overs empty, for the Art Museums,
-- Archaeology and Places of worship runs to fill (docs/tech/model-transition.md rule 3). A work
-- holds when it was made as a date to its precision (made_*), where a find was dug up as two
-- columns (found_at_item, found_at_label) and the picture's credit alone in its metadata; a
-- placement says what placed the link (evidence, handed_by_source_id). The same file adds the keys
-- of other areas' tables into these again, and the guard and crowding triggers on them.
--
-- This file drops what they replace:
--
-- * the five tables as they stood, with a work's year, its find spot and Wikipedia's shelf mark in
--   its metadata, and the columns the model added to them that nothing reads;
-- * the two tables of a link's periods the model added with their functions, which nothing
--   writes or reads: the periods of a link are built with their reader (#2622);
-- * what hangs on a work's or a link's id in other areas' tables, which the keys added again would
--   refuse: a traveller's seen works (user_viewed_treasures, deleted, their number raised as a
--   notice), a trip's link (user_visit_trips.at_link_id, which nothing writes) and a curator's
--   answers to a work's held fields (no curator decision is carried, #2586);
-- * the work proposals in the changesets, each a field the tables no longer hold under its name:
--   the works' part of a change row goes, a row left saying nothing goes with it, and a
--   membership's pointer to a run whose rows ask nothing of its place any more is cleared.

BEGIN;

DO $$
DECLARE
  ticks integer;
BEGIN
  DELETE FROM user_viewed_treasures;
  GET DIAGNOSTICS ticks = ROW_COUNT;
  RAISE NOTICE 'deleted % seen works of travellers', ticks;
END;
$$;
UPDATE user_visit_trips SET at_link_id = NULL WHERE at_link_id IS NOT NULL;
DELETE FROM experience_held_decisions WHERE treasure_id IS NOT NULL;

UPDATE experience_sync_changes
   SET contents = NULLIF(contents - 'treasures', '{}'::jsonb)
 WHERE contents ? 'treasures';
DELETE FROM experience_sync_changes c
 WHERE c.change_type IN ('held', 'contents') AND c.contents IS NULL
   AND NOT EXISTS (SELECT 1 FROM experience_sync_change_fields f WHERE f.change_id = c.id);
UPDATE source_records m SET pending_change_sync_log_id = NULL
 WHERE m.pending_change_sync_log_id IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM experience_sync_changes c
                    WHERE c.experience_id = m.experience_id AND c.sync_log_id = m.pending_change_sync_log_id);

DROP TRIGGER IF EXISTS link_here_today ON experience_treasure_periods;
DROP TRIGGER IF EXISTS link_periods_do_not_overlap ON experience_treasure_periods;
DROP TABLE IF EXISTS experience_treasure_period_views;
DROP TABLE IF EXISTS experience_treasure_periods;
DROP FUNCTION IF EXISTS link_here_today();
DROP FUNCTION IF EXISTS link_periods_do_not_overlap();
DROP FUNCTION IF EXISTS refresh_link_here_today(integer[]);

DROP TABLE IF EXISTS find_site_links;
DROP TABLE IF EXISTS experience_treasure_placements;
DROP TABLE IF EXISTS experience_treasures CASCADE;
DROP TABLE IF EXISTS treasures CASCADE;
DROP TABLE IF EXISTS experience_hand_overs;

COMMIT;
