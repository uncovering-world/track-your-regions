-- run/workload/vacuum.sql: the traveller's tables after the release's re-derive, before and after a VACUUM of them (the
-- dead rows a re-derive leaves and what a vacuum takes back)
\set ON_ERROR_STOP 1
\pset tuples_only on
\pset format unaligned
SET client_min_messages = warning;
SET statement_timeout = 0;
SELECT pg_sleep(1.5);
SELECT work_snap('before VACUUM');
SELECT format('VACUUM %I', t) FROM work_traveller_tables() t \gexec
SELECT pg_sleep(1.5);
SELECT work_snap('after VACUUM');
