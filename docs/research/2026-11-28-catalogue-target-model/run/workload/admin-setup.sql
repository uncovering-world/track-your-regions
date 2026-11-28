-- run/workload/admin-setup.sql: the admin's session of the period (targets.md § 6), set up once before it starts: the
-- log, the regions the steps name (the Grid view's cells, a second root to move a cell under), and the procedures the
-- admin's rounds (admin.sql) and the worker beside them (work_admin_worker(), application_name work_admin_bg) call.
\set ON_ERROR_STOP 1
\pset tuples_only on
\pset format unaligned
SET client_min_messages = warning;
CREATE TABLE work_admin_log (seq serial, step text NOT NULL, label text, t0 timestamptz NOT NULL, stmt_ms numeric, commit_ms numeric, n int, note text);
CREATE TABLE work_admin_ctx (k text PRIMARY KEY, v int);
INSERT INTO work_admin_ctx SELECT 'grid', id FROM world_views WHERE name = 'Grid (perf)';
INSERT INTO work_admin_ctx SELECT 'root', g.id FROM regions g WHERE g.world_view_id = (SELECT v FROM work_admin_ctx WHERE k = 'grid') AND g.parent_region_id IS NULL;
BEGIN;
INSERT INTO regions (world_view_id, name) SELECT v, 'root B (the admin''s)' FROM work_admin_ctx WHERE k = 'grid' RETURNING id AS root_b \gset
INSERT INTO work_admin_ctx VALUES ('root_b', :root_b);
COMMIT;
-- the cells the saves name, each a cell of two members at least, apart from one another
INSERT INTO work_admin_ctx
SELECT r.role, c.id FROM (SELECT g.id, row_number() OVER (ORDER BY g.id) AS k FROM regions g
                           WHERE g.parent_region_id = (SELECT v FROM work_admin_ctx WHERE k = 'root')
                             AND (SELECT count(*) FROM region_members m WHERE m.region_id = g.id) >= 2) c
  JOIN (VALUES (1, 'rename'), (11, 'move'), (21, 'member'), (31, 'cut'), (41, 'merge'), (51, 'flatten')) r(k, role) ON r.k = c.k;
SELECT 'WORK admin cells: ' || string_agg(k || ' ' || v, ', ' ORDER BY k) FROM work_admin_ctx;
SELECT m.canon_external_id AS member_key FROM region_members m WHERE m.region_id = (SELECT v FROM work_admin_ctx WHERE k = 'member') ORDER BY m.canon_external_id LIMIT 1 \gset
CREATE TABLE work_admin_keys (k text PRIMARY KEY, v text);
INSERT INTO work_admin_keys VALUES ('member', :'member_key');
-- the cut: a leaf unit under the cut cell's first level-1 member, and a box of 0.01 degree around a point inside it
-- (the fixture's leaf units are named by their unit of level 1: X12.3_1's first is X12.3.1_1; any outlined leaf where
-- that one is missing)
INSERT INTO work_admin_keys
SELECT 'cut_unit', coalesce(
  (SELECT d.provider_key FROM administrative_divisions d
    WHERE d.provider_id = 1 AND d.geom IS NOT NULL
      AND d.provider_key = regexp_replace(substr((SELECT min(m.canon_external_id) FROM region_members m WHERE m.region_id = (SELECT v FROM work_admin_ctx WHERE k = 'cut')), 8), '_1$', '.1_1')),
  (SELECT d.provider_key FROM administrative_divisions d WHERE d.provider_id = 1 AND NOT d.has_children AND d.geom IS NOT NULL ORDER BY d.id LIMIT 1));
INSERT INTO work_admin_keys
SELECT 'cut_box', ST_AsText(ST_Envelope(ST_Buffer(ST_PointOnSurface(d.geom), 0.01))) FROM administrative_divisions d
 WHERE d.provider_id = 1 AND d.provider_key = (SELECT v FROM work_admin_keys WHERE k = 'cut_unit');
SELECT 'WORK admin keys: ' || string_agg(k || ' ' || left(v, 60), ', ' ORDER BY k) FROM work_admin_keys;
-- the crowded kind a rule is re-applied to: the largest
INSERT INTO work_admin_ctx
SELECT 'rule_kind', m.kind_id FROM memberships m JOIN kinds k ON k.id = m.kind_id AND k.crowd_limit IS NOT NULL
 GROUP BY m.kind_id ORDER BY count(*) DESC, m.kind_id LIMIT 1;
INSERT INTO work_admin_ctx SELECT 'rule_limit', crowd_limit FROM kinds WHERE id = (SELECT v FROM work_admin_ctx WHERE k = 'rule_kind');

-- a save: its statements, then its commit (the settle: the view's derivation), each timed; an error is logged and the
-- save rolled back
CREATE PROCEDURE work_admin_save(step text, label text, stmts text[]) LANGUAGE plpgsql AS $p$
DECLARE
  s text; a timestamptz; b timestamptz; err text;
BEGIN
  a := clock_timestamp();
  BEGIN
    FOREACH s IN ARRAY stmts LOOP
      EXECUTE s;
    END LOOP;
  EXCEPTION WHEN OTHERS THEN
    err := SQLERRM;
  END;
  b := clock_timestamp();
  COMMIT;
  INSERT INTO work_admin_log (step, label, t0, stmt_ms, commit_ms, note)
  VALUES (step, label, a, extract(epoch FROM b - a) * 1000, extract(epoch FROM clock_timestamp() - b) * 1000, 'error: ' || err);
  COMMIT;
END $p$;
-- an open: the view's regions at a zoom of the world (sixteen tiles), or a region's children beside the base layer's
-- units under it, and the region's own row and members, as the editor reads them; the view is the admin's own and
-- private, so its tiles come through the application's door with the reader named (view_tile_for, a curator here)
CREATE PROCEDURE work_admin_open(step text, label text, params json, with_divisions boolean) LANGUAGE plpgsql AS $p$
DECLARE
  a timestamptz := clock_timestamp(); x int; y int; t bytea; n int := 0; r int := query_param_int(params, 'parent_id');
  u int := (SELECT id FROM users WHERE uuid = '00000000-0000-4000-8000-000000000001');
BEGIN
  FOR x IN 0..3 LOOP
    FOR y IN 0..3 LOOP
      t := view_tile_for(u, 2, x, y, params);
      n := n + coalesce(octet_length(t), 0);
      IF with_divisions THEN
        t := tile_divisions(2, x, y, json_build_object('provider_id', 1));
        n := n + coalesce(octet_length(t), 0);
      END IF;
    END LOOP;
  END LOOP;
  IF r IS NOT NULL THEN
    PERFORM g.id, g.name, g.focus_bbox, g.anchor_point, (SELECT count(*) FROM region_members m WHERE m.region_id = g.id) FROM regions g WHERE g.id = r;
    PERFORM m.* FROM region_members m WHERE m.region_id = r;
  END IF;
  INSERT INTO work_admin_log (step, label, t0, stmt_ms, n) VALUES (step, label, a, extract(epoch FROM clock_timestamp() - a) * 1000, n);
  COMMIT;
END $p$;
-- the worker beside the admin (ADR-0122), as the application runs it, one job at a time, each call its own
-- transaction: a released view's derivation (derive_view_due), the outlines the admin's saves cleared, a region at a time, the deepest first (compute_region_outlines),
-- then the sets due (draw_region_sets), then a register change's re-application (settle_later_batch), sized so a batch's
-- commit holds the placement lock under about 300 ms (200 subjects at today's cost: an admin's save waits for one batch
-- at most, targets.md § 6) with a pause of a quarter second after each; idle, it looks again every half second, until
-- the period stops it
CREATE PROCEDURE work_admin_worker() LANGUAGE plpgsql AS $p$
DECLARE
  a timestamptz; k int; r record; v int;
BEGIN
  LOOP
    EXIT WHEN EXISTS (SELECT 1 FROM work_events WHERE name = 'admin stop');
    -- a release's publish leaves its views to the worker, one a transaction
    a := clock_timestamp();
    k := derive_view_due();
    COMMIT;
    IF k > 0 THEN
      INSERT INTO work_admin_log (step, t0, stmt_ms, n) VALUES ('worker: a view derived after a release', a, extract(epoch FROM clock_timestamp() - a) * 1000, k);
      COMMIT;
      CONTINUE;
    END IF;
    k := 0;
    FOR r IN SELECT l.id, g.world_view_id AS v FROM world_views w CROSS JOIN LATERAL view_regions_lacking_ground(w.id) l(id)
               JOIN regions g ON g.id = l.id
              WHERE w.id IN (SELECT c.v FROM work_admin_ctx c WHERE c.k IN ('grid', 'imported'))
              ORDER BY g.parent_region_id IS NULL, g.id DESC LIMIT 20 LOOP
      a := clock_timestamp();
      k := compute_region_outlines(r.v, ARRAY[r.id]);
      COMMIT;
      INSERT INTO work_admin_log (step, label, t0, stmt_ms, n) VALUES ('worker: a region''s geometry', r.id::text, a, extract(epoch FROM clock_timestamp() - a) * 1000, k);
      COMMIT;
    END LOOP;
    a := clock_timestamp();
    k := draw_region_sets();
    COMMIT;
    IF k > 0 THEN
      INSERT INTO work_admin_log (step, t0, stmt_ms, n) VALUES ('worker: a set drawn', a, extract(epoch FROM clock_timestamp() - a) * 1000, k);
      COMMIT;
      CONTINUE;
    END IF;
    a := clock_timestamp();
    k := settle_later_batch(200);
    COMMIT;
    IF k > 0 THEN
      INSERT INTO work_admin_log (step, t0, stmt_ms, n) VALUES ('worker: a batch of the rule''s re-application', a, extract(epoch FROM clock_timestamp() - a) * 1000, k);
      COMMIT;
      PERFORM pg_sleep(0.25);
      CONTINUE;
    END IF;
    PERFORM pg_sleep(0.5);
  END LOOP;
END $p$;
