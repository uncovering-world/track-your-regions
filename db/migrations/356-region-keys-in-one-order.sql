-- 356-region-keys-in-one-order.sql
--
-- A write that moves a place now places it at its commit (#3351, ADR-0283 decision
-- 2.3; db/init/19-derived-at-commit.sql), so every writer may come to the region
-- keys of places, and all of them take their keys in one order: every world view's
-- tree, the places' keys, the crowding recount's key. Two functions of
-- 01-schema.sql take the step before theirs:
--   - refresh_whole_leaves() shares the trees before it takes a place's key;
--   - recount_crowding() places what the transaction moved before it takes its own.
-- share_view_trees() and settle_place_ground() are the domain files' (09-placement.sql,
-- 19-derived-at-commit.sql), which db:migrate applies after this file. A backend may
-- save places in between, so both stand here before their callers: the first as the
-- domain file declares it, the second placing nothing, since no write marks a place
-- until 19-derived-at-commit.sql is applied.
--
-- It rewrites no row. Re-runnable: each function is replaced by the same one, and a
-- settle_place_ground() that stands is left as it is.

BEGIN;

-- Class (b): every world view's tree, shared before the first region key, as db/init/09-placement.sql declares it.
CREATE OR REPLACE FUNCTION share_view_trees() RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_locks l
              WHERE l.locktype = 'advisory' AND l.classid = 2833 AND l.objsubid = 2
                AND l.pid = pg_backend_pid() AND l.mode = 'ExclusiveLock' AND l.granted) THEN
    RETURN;
  END IF;
  PERFORM pg_advisory_xact_lock_shared(2833, v.id) FROM (SELECT id FROM world_views ORDER BY id) v;
END;
$$;

DO $do$
BEGIN
  IF to_regprocedure('settle_place_ground()') IS NULL THEN
    CREATE FUNCTION settle_place_ground() RETURNS integer LANGUAGE sql AS 'SELECT 0';
  END IF;
END
$do$;

-- Class (b): the leaves of these places and of every whole above them, as db/init/01-schema.sql declares it.
CREATE OR REPLACE FUNCTION refresh_whole_leaves(places INTEGER[]) RETURNS INTEGER
LANGUAGE plpgsql AS $$
DECLARE
  affected INTEGER[];
  below INTEGER[] := '{}';
  wholes INTEGER[];
  held INTEGER[] := '{}';
  wanted INTEGER[];
  place_key INTEGER;
  written INTEGER;
BEGIN
  PERFORM share_view_trees();
  LOOP
    IF places IS NULL THEN
      affected := ARRAY(SELECT prt.whole_id FROM experience_parts prt
                        UNION SELECT wl.whole_id FROM whole_leaves wl);
    ELSE
      affected := ARRAY(SELECT p FROM unnest(places) AS p WHERE p IS NOT NULL
                        UNION SELECT place_ancestors(places));
      below := ARRAY(SELECT d FROM place_descendants(affected) AS d
                      WHERE EXISTS (SELECT 1 FROM experience_parts prt WHERE prt.whole_id = d));
    END IF;
    wanted := ARRAY(SELECT DISTINCT p % 1024 FROM unnest(affected || below) AS p
                     WHERE NOT (p % 1024) = ANY(held) ORDER BY 1);
    EXIT WHEN cardinality(wanted) = 0;
    FOREACH place_key IN ARRAY wanted LOOP
      PERFORM pg_advisory_xact_lock(1197, place_key);
    END LOOP;
    held := held || wanted;
  END LOOP;

  -- The wholes among them, and the places that held rows and may be none now.
  wholes := ARRAY(SELECT p FROM unnest(affected) AS p
                   WHERE EXISTS (SELECT 1 FROM experience_parts prt WHERE prt.whole_id = p)
                      OR EXISTS (SELECT 1 FROM whole_leaves wl WHERE wl.whole_id = p));
  IF cardinality(wholes) = 0 THEN
    RETURN 0;
  END IF;

  WITH expected AS MATERIALIZED (
    SELECT x.whole_id, x.leaf_id, x.offered FROM whole_leaves_expected(wholes) x
  ),
  removed AS (
    DELETE FROM whole_leaves wl
     WHERE wl.whole_id = ANY(wholes)
       AND NOT EXISTS (SELECT 1 FROM expected x WHERE x.whole_id = wl.whole_id AND x.leaf_id = wl.leaf_id)
    RETURNING 1
  ),
  put AS (
    INSERT INTO whole_leaves AS wl (whole_id, leaf_id, offered)
    SELECT x.whole_id, x.leaf_id, x.offered FROM expected x
     WHERE NOT EXISTS (SELECT 1 FROM whole_leaves held
                        WHERE held.whole_id = x.whole_id AND held.leaf_id = x.leaf_id AND held.offered = x.offered)
     ORDER BY x.whole_id, x.leaf_id
    ON CONFLICT (whole_id, leaf_id) DO UPDATE SET offered = EXCLUDED.offered
     WHERE wl.offered IS DISTINCT FROM EXCLUDED.offered
    RETURNING 1
  )
  SELECT (SELECT count(*) FROM removed) + (SELECT count(*) FROM put) INTO written;

  -- The places their counts count, read off the leaves just written, of
  -- these wholes and of the wholes below them.
  RETURN written + refresh_whole_counted(ARRAY(SELECT w FROM unnest(wholes) AS w UNION SELECT b FROM unnest(below) AS b));
END;
$$;

-- Class (b): the places a crowded city crowds out around a point, as db/init/01-schema.sql declares it.
CREATE OR REPLACE FUNCTION recount_crowding(near geometry DEFAULT NULL) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM settle_place_ground();
  PERFORM pg_advisory_xact_lock(2201, 0);

  DELETE FROM membership_crowding mc
   USING source_records m, experiences e, experience_kinds k
   WHERE mc.membership_id = m.id AND e.id = m.experience_id AND k.id = m.kind_id
     AND (near IS NULL OR k.crowding_radius_km IS NULL
          OR (e.pin && crowding_box(near, k.crowding_radius_km)
              AND ST_DWithin(e.pin::geography, near::geography, k.crowding_radius_km * 1000)));

  INSERT INTO membership_crowding (membership_id, outranked_by)
  SELECT c.id, n.better
    FROM source_records c
    JOIN experience_kinds k ON k.id = c.kind_id AND k.crowding_limit IS NOT NULL
    JOIN experiences ce ON ce.id = c.experience_id
    LEFT JOIN membership_fame cf ON cf.membership_id = c.id
    CROSS JOIN LATERAL crowding_better(c.kind_id, c.type, c.id, ce.pin, k.crowding_radius_km, cf.score) n
   WHERE c.admission <> 'refused' AND c.stands_today
     AND ce.pin IS NOT NULL
     AND (c.type IS NULL OR c.type <> ALL(k.crowding_exempt_types))
     AND (near IS NULL
          OR (ce.pin && crowding_box(near, k.crowding_radius_km)
              AND ST_DWithin(ce.pin::geography, near::geography, k.crowding_radius_km * 1000)))
     AND NOT place_shows_works(ce.id)
     AND c.crowding_pin IS DISTINCT FROM 'list'
     AND (c.crowding_pin = 'shadow' OR cf.score IS NOT NULL)
     AND (c.crowding_pin = 'shadow' OR n.better >= k.crowding_limit)
  ON CONFLICT (membership_id) DO UPDATE SET outranked_by = EXCLUDED.outranked_by, computed_at = NOW();
END $$;

COMMIT;
