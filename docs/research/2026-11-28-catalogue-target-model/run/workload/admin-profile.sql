-- run/workload/admin-profile.sql (period.sh -v work_profile=1): where a save's commit spends its time. Each of the
-- admin's saves (admin.sql) runs once warm and three times measured, each in a transaction rolled back: its statements,
-- then its deferred work fired in place (SET CONSTRAINTS ALL IMMEDIATE, what its commit runs), with every function's own
-- time counted (track_functions); prints the functions over 1 ms of own time, by save.
\set ON_ERROR_STOP 1
\pset tuples_only on
\pset format unaligned
SET client_min_messages = warning;
SELECT v AS member_key FROM work_admin_keys WHERE k = 'member' \gset
SELECT v AS grid FROM work_admin_ctx WHERE k = 'grid' \gset
SELECT v AS root FROM work_admin_ctx WHERE k = 'root' \gset
SELECT v AS root_b FROM work_admin_ctx WHERE k = 'root_b' \gset
SELECT v AS c_move FROM work_admin_ctx WHERE k = 'move' \gset
SELECT v AS c_member FROM work_admin_ctx WHERE k = 'member' \gset
SELECT v AS c_merge FROM work_admin_ctx WHERE k = 'merge' \gset
-- every statement of the derivation over 2 ms, with its plan, in the server's log (out-NAME/server.log)
LOAD 'auto_explain';
SET auto_explain.log_min_duration = 2;
SET auto_explain.log_analyze = on;
SET auto_explain.log_nested_statements = on;
SET auto_explain.log_timing = on;
SET auto_explain.log_buffers = off;
CREATE TEMP TABLE prof (save text, k int, fn text, calls bigint, self_ms float8, total_ms float8, stmt_ms float8, commit_ms float8);
CREATE OR REPLACE PROCEDURE prof_save(save text, k int, stmts text[]) LANGUAGE plpgsql AS $p$
DECLARE s text; a timestamptz; b timestamptz; c timestamptz; j jsonb; j0 jsonb;
BEGIN
  SET LOCAL track_functions = 'all';
  -- the counts a session has not sent yet are read with this transaction's: the save's own are the difference
  SELECT coalesce(jsonb_object_agg(f.funcname, jsonb_build_array(f.calls, f.self_time, f.total_time)), '{}') INTO j0 FROM pg_stat_xact_user_functions f;
  a := clock_timestamp();
  FOREACH s IN ARRAY stmts LOOP EXECUTE s; END LOOP;
  b := clock_timestamp();
  SET CONSTRAINTS ALL IMMEDIATE;
  c := clock_timestamp();
  -- read before the rollback, which forgets the transaction's counts and its rows
  SELECT jsonb_agg(jsonb_build_object('fn', f.funcname, 'calls', f.calls - coalesce((j0 -> f.funcname ->> 0)::bigint, 0),
                                       'self_ms', f.self_time - coalesce((j0 -> f.funcname ->> 1)::float8, 0),
                                       'total_ms', f.total_time - coalesce((j0 -> f.funcname ->> 2)::float8, 0)))
    INTO j FROM pg_stat_xact_user_functions f;
  ROLLBACK;
  INSERT INTO prof SELECT save, k, x.fn, x.calls, x.self_ms, x.total_ms, extract(epoch FROM b - a) * 1000, extract(epoch FROM c - b) * 1000
    FROM jsonb_to_recordset(coalesce(j, '[]')) x(fn text, calls bigint, self_ms float8, total_ms float8);
  INSERT INTO prof VALUES (save, k, '(the save)', 1, 0, 0, extract(epoch FROM b - a) * 1000, extract(epoch FROM c - b) * 1000);
  COMMIT;
END $p$;
SELECT m.canon_external_id AS merge_key FROM region_members m WHERE m.region_id = :c_merge ORDER BY m.canon_external_id DESC LIMIT 1 \gset
-- four rounds; round 0 warms
SELECT format('CALL prof_save(%L, %s, %L)', s, k, st) FROM generate_series(0, 3) k,
  (VALUES ('move', ARRAY[format('UPDATE regions SET parent_region_id = %s WHERE id = %s', :root_b, :c_move)]),
          ('member removed', ARRAY[format('DELETE FROM region_members WHERE region_id = %s AND canon_external_id = %L', :c_member, :'member_key')]),
          ('a region added', ARRAY[format('INSERT INTO regions (world_view_id, parent_region_id, name) VALUES (%s, %s, %L)', :grid, :root, 'profiled'),
                                   format('UPDATE region_members SET region_id = (SELECT id FROM regions WHERE world_view_id = %s AND name = %L) WHERE region_id = %s AND canon_external_id = %L', :grid, 'profiled', :c_merge, :'merge_key')]),
          ('rename', ARRAY[format('UPDATE regions SET name = %L WHERE id = %s', 'profiled', :c_move)])) v(s, st)
 ORDER BY k, s \gexec
SELECT 'PROFILE ' || save || ' | statements p50 ' || round(percentile_cont(0.5) WITHIN GROUP (ORDER BY stmt_ms)::numeric, 1)
       || ' ms | its commit work p50 ' || round(percentile_cont(0.5) WITHIN GROUP (ORDER BY commit_ms)::numeric, 1) || ' ms'
  FROM prof WHERE fn = '(the save)' AND k > 0 GROUP BY save ORDER BY save;
SELECT 'PROFILE ' || save || ' | ' || fn || ' | calls ' || max(calls) || ' | own ' || round(avg(self_ms)::numeric, 1) || ' ms | with callees '
       || round(avg(total_ms)::numeric, 1) || ' ms'
  FROM prof WHERE fn <> '(the save)' AND k > 0 GROUP BY save, fn HAVING avg(self_ms) >= 1 ORDER BY save, avg(self_ms) DESC;
