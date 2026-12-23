-- 357-a-run-keeps-no-list-of-the-unplaced.sql
--
-- A write that moves a place places it at its commit (#3351), so a run has
-- nothing left to place and its log row names no waiting place:
--   - experience_sync_logs.unplaced_experience_ids goes. A row may still name
--     places: a run a restart stopped, or one whose placement failed, left them
--     for the source's next run (#1152). They are placed here first, with their
--     parts and the wholes above them, in every world view with geometry. A
--     placement that fails ends the file there, and the column and its ids stay.
--   - experience_sync_logs.phase loses `assigning`. The progress writer stops
--     before that phase, so no row is known to hold it; one that did reads
--     `processing`, the phase before it.
--
-- What a closed run said of a failed placement (status `partial`, an entry in
-- error_details) stays as that run's history.
--
-- The trees are shared before the places' keys, the order of
-- backend/src/db/locks.ts: 356 brings share_view_trees(). The two steps are two
-- transactions, since a run may be going: its item holds this table by the
-- foreign keys to it and then waits for a region key, so a transaction that held
-- those keys and asked to alter the table would meet it in a cycle.
--
-- Re-runnable: a run stopped between the two places the ids again, and without
-- the column there is nothing to place.

BEGIN;

DO $$
DECLARE
  waiting integer[];
  view_id integer;
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'experience_sync_logs'
                AND column_name = 'unplaced_experience_ids') THEN
    EXECUTE 'SELECT ARRAY(SELECT DISTINCT e.id FROM experience_sync_logs l, unnest(l.unplaced_experience_ids) AS named(id)
                            JOIN experiences e ON e.id = named.id ORDER BY e.id)' INTO waiting;
  END IF;
  IF COALESCE(cardinality(waiting), 0) = 0 THEN RETURN; END IF;

  waiting := ARRAY(SELECT unnest(waiting) UNION SELECT place_descendants(waiting));
  PERFORM share_view_trees();
  FOR view_id IN SELECT DISTINCT world_view_id FROM regions WHERE geom IS NOT NULL ORDER BY 1 LOOP
    PERFORM refresh_place_shape_regions(waiting, view_id);
    PERFORM refresh_place_regions(waiting, view_id);
  END LOOP;
  RAISE NOTICE 'placed % place(s) earlier runs had moved and not placed, their parts included', cardinality(waiting);
END $$;

COMMIT;

BEGIN;

ALTER TABLE experience_sync_logs DROP COLUMN IF EXISTS unplaced_experience_ids;

UPDATE experience_sync_logs SET phase = 'processing' WHERE phase = 'assigning';
ALTER TABLE experience_sync_logs DROP CONSTRAINT IF EXISTS experience_sync_logs_phase_check;
ALTER TABLE experience_sync_logs ADD CONSTRAINT experience_sync_logs_phase_check
  CHECK (phase IN ('fetching', 'processing'));

COMMIT;
