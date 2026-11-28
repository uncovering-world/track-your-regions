-- run/workload/rederive.sql (-v event): the background re-derive after a rare event, where the model has
-- one (settle_traveller(NULL) called, a traveller a transaction, until every traveller the event marked is derived again, or it returns 0:
-- work_rederive(), which also records how many travellers the changes made meanwhile left marked); a model without
-- one is recorded as such
\set ON_ERROR_STOP 1
\pset tuples_only on
\pset format unaligned
SET client_min_messages = warning;
SET statement_timeout = 0;
SELECT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace AND n.nspname = 'public' WHERE p.proname = 'settle_traveller') AS has_settle \gset
\if :has_settle
CALL work_rederive(:'event');
\else
INSERT INTO work_events (name, t0, t1, info) VALUES (:'event' || ' re-derive', clock_timestamp(), clock_timestamp(), '{"absent": true}');
\endif
SELECT work_snap(:'event' || ' re-derive end');
