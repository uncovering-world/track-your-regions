-- run/workload/write-profile.sql (period.sh -v work_profile=2): where a traveller's write spends its time. A tick on a
-- place and a trip added, by the heaviest traveller and by the one at the median of place ticks, each run once warm and
-- five times measured, each in a transaction rolled back after its deferred work fired in place (SET CONSTRAINTS ALL
-- IMMEDIATE, what its commit runs), with every function's own time (track_functions) and every table's rows read
-- (pg_stat_xact_user_tables) counted; prints the write's time (its statement, its commit work), its tables read over
-- 100 rows and its functions over 0.5 ms of own time.
\set ON_ERROR_STOP 1
\pset tuples_only on
\pset format unaligned
SET client_min_messages = warning;
CREATE TEMP TABLE wprof (write text, who text, k int, item text, n float8, ms float8, stmt_ms float8, commit_ms float8);
CREATE OR REPLACE PROCEDURE wprof_run(write text, who text, k int, stmt text) LANGUAGE plpgsql AS $p$
DECLARE a timestamptz; b timestamptz; c timestamptz; f0 jsonb; t0 jsonb; fj jsonb; tj jsonb;
BEGIN
  SET LOCAL track_functions = 'all';
  SELECT coalesce(jsonb_object_agg(f.funcname, jsonb_build_array(f.calls, f.self_time)), '{}') INTO f0 FROM pg_stat_xact_user_functions f;
  SELECT coalesce(jsonb_object_agg(t.relname, coalesce(t.seq_tup_read, 0) + coalesce(t.idx_tup_fetch, 0)), '{}') INTO t0 FROM pg_stat_xact_user_tables t;
  a := clock_timestamp();
  EXECUTE stmt;
  b := clock_timestamp();
  SET CONSTRAINTS ALL IMMEDIATE;
  c := clock_timestamp();
  -- read before the rollback, which forgets the transaction's counts and its rows
  SELECT jsonb_agg(jsonb_build_object('fn', f.funcname, 'calls', f.calls - coalesce((f0 -> f.funcname ->> 0)::bigint, 0),
                                      'self_ms', f.self_time - coalesce((f0 -> f.funcname ->> 1)::float8, 0)))
    INTO fj FROM pg_stat_xact_user_functions f;
  SELECT jsonb_agg(jsonb_build_object('rel', t.relname, 'n', coalesce(t.seq_tup_read, 0) + coalesce(t.idx_tup_fetch, 0) - coalesce((t0 ->> t.relname)::bigint, 0)))
    INTO tj FROM pg_stat_xact_user_tables t;
  ROLLBACK;
  INSERT INTO wprof SELECT write, who, k, 'fn ' || x.fn, x.calls, x.self_ms, NULL, NULL FROM jsonb_to_recordset(coalesce(fj, '[]')) x(fn text, calls bigint, self_ms float8);
  INSERT INTO wprof SELECT write, who, k, 'rows ' || x.rel, x.n, NULL, NULL, NULL FROM jsonb_to_recordset(coalesce(tj, '[]')) x(rel text, n bigint);
  INSERT INTO wprof VALUES (write, who, k, '(the write)', 1, NULL, extract(epoch FROM b - a) * 1000, extract(epoch FROM c - b) * 1000);
  COMMIT;
END $p$;
-- the travellers: the heaviest by place ticks, and the one at the median, of the held travellers (work_pick)
CREATE TEMP TABLE wprof_who AS
SELECT x.who, x.user_id FROM (
  SELECT 'heaviest' AS who, v.user_id, count(*) AS n, row_number() OVER (ORDER BY count(*) DESC, v.user_id) AS r, count(*) OVER () AS all_n
    FROM visits v JOIN work_pick k ON k.user_id = v.user_id WHERE v.place_id IS NOT NULL GROUP BY v.user_id) x
 WHERE x.r = 1
UNION ALL
SELECT 'median', y.user_id FROM (
  SELECT v.user_id, row_number() OVER (ORDER BY count(*), v.user_id) AS r, count(*) OVER () AS all_n
    FROM visits v JOIN work_pick k ON k.user_id = v.user_id WHERE v.place_id IS NOT NULL GROUP BY v.user_id) y
 WHERE y.r = (y.all_n + 1) / 2;
SELECT 'WORK write profile: ' || string_agg(format('%s traveller %s (%s place ticks)', w.who, w.user_id,
       (SELECT count(*) FROM visits v WHERE v.user_id = w.user_id AND v.place_id IS NOT NULL)), ', ' ORDER BY w.who) FROM wprof_who w;
-- the writes: a tick on a place of the pool the traveller has not ticked, and a trip added under one of their ticks
SELECT format('CALL wprof_run(%L, %L, %s, %L)', 'tick', w.who, k,
              format('INSERT INTO visits (user_id, place_id) VALUES (%s, %s)', w.user_id,
                     (SELECT p.place_id FROM work_w_place p WHERE NOT EXISTS (SELECT 1 FROM visits v WHERE v.user_id = w.user_id AND v.place_id = p.place_id)
                       ORDER BY p.slot OFFSET k LIMIT 1)))
  FROM wprof_who w CROSS JOIN generate_series(0, 5) k ORDER BY k, w.who \gexec
SELECT format('CALL wprof_run(%L, %L, %s, %L)', 'trip added', w.who, k,
              format('INSERT INTO visit_trips (visit_id, trip_date) VALUES (%s, %L)',
                     (SELECT v.id FROM visits v WHERE v.user_id = w.user_id AND v.place_id IS NOT NULL ORDER BY v.id OFFSET k LIMIT 1), (2005 + k) || '-06'))
  FROM wprof_who w CROSS JOIN generate_series(0, 5) k ORDER BY k, w.who \gexec
-- the same tick after its plans are dropped (DISCARD PLANS: every statement of the write planned again) and after the
-- ANALYZE a whole view's derivation runs (refresh_world_view_ground(): place_view_regions, region_canon, region_bricks),
-- whose statistics invalidate every session's plans over those tables
SELECT 'DISCARD PLANS', format('CALL wprof_run(%L, %L, %s, %L)', 'tick replanned', w.who, k,
              format('INSERT INTO visits (user_id, place_id) VALUES (%s, %s)', w.user_id,
                     (SELECT p.place_id FROM work_w_place p WHERE NOT EXISTS (SELECT 1 FROM visits v WHERE v.user_id = w.user_id AND v.place_id = p.place_id)
                       ORDER BY p.slot OFFSET k LIMIT 1)))
  FROM wprof_who w CROSS JOIN generate_series(0, 5) k ORDER BY k, w.who \gexec
SELECT 'ANALYZE place_view_regions, region_canon, region_bricks', format('CALL wprof_run(%L, %L, %s, %L)', 'tick after ANALYZE', w.who, k,
              format('INSERT INTO visits (user_id, place_id) VALUES (%s, %s)', w.user_id,
                     (SELECT p.place_id FROM work_w_place p WHERE NOT EXISTS (SELECT 1 FROM visits v WHERE v.user_id = w.user_id AND v.place_id = p.place_id)
                       ORDER BY p.slot OFFSET k LIMIT 1)))
  FROM wprof_who w CROSS JOIN generate_series(0, 5) k ORDER BY k, w.who \gexec
SELECT 'PROFILE ' || write || ' ' || who || ' | statement p50 ' || round(percentile_cont(0.5) WITHIN GROUP (ORDER BY stmt_ms)::numeric, 1)
       || ' ms | its commit work p50 ' || round(percentile_cont(0.5) WITHIN GROUP (ORDER BY commit_ms)::numeric, 1) || ' ms | in all max '
       || round(max(stmt_ms + commit_ms)::numeric, 1) || ' ms'
  FROM wprof WHERE item = '(the write)' AND k > 0 GROUP BY write, who ORDER BY write, who;
SELECT 'PROFILE ' || write || ' ' || who || ' | ' || item || ' | ' || round(avg(n)::numeric, 0)
  FROM wprof WHERE item LIKE 'rows %' AND k > 0 GROUP BY write, who, item HAVING avg(n) >= 100 ORDER BY write, who, avg(n) DESC;
SELECT 'PROFILE ' || write || ' ' || who || ' | ' || item || ' | calls ' || round(avg(n)::numeric, 0) || ' | own ' || round(avg(ms)::numeric, 2) || ' ms'
  FROM wprof WHERE item LIKE 'fn %' AND k > 0 GROUP BY write, who, item HAVING avg(ms) >= 0.5 ORDER BY write, who, avg(ms) DESC;
