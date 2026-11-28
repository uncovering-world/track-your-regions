-- run/workload/run.sql (-v n, -v from, -v batch): the period's catalogue run: the plan's places the population held back
-- (from..n), loaded by perf.sql's driver (perf_load: each batch its statements, its commit with its settle, then the
-- driver's ANALYZE), as a kind's run sends a stage of new places; its batches' times are the driver's LOAD lines.
\set ON_ERROR_STOP 1
\pset tuples_only on
\pset format unaligned
SET client_min_messages = warning;
SET statement_timeout = 0;
SELECT work_snap('run start');
SELECT clock_timestamp() AS t0, coalesce((SELECT max(id) FROM perf_out), 0) AS o0 \gset
CALL perf_load(:n, :batch, true, :from);
INSERT INTO work_events (name, t0, t1, info)
SELECT 'run', :'t0', clock_timestamp(), jsonb_build_object('places', greatest(:n - :from + 1, 0), 'batch', :batch,
       'batches', (SELECT count(*) FROM perf_out WHERE id > :o0 AND line LIKE 'LOAD places %'),
       'lines', (SELECT jsonb_agg(line ORDER BY id) FROM perf_out WHERE id > :o0));
SELECT line FROM perf_out WHERE id > :o0 ORDER BY id;
