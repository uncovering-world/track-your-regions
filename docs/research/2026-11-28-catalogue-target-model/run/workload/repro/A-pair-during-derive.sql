-- repro/A-pair-during-derive.sql (-v tries=N, on a database the workload lane left; period.sh runs it after its
-- report): the duplicate key on place_view_regions_pkey a curator's pair answer met while a release was derived, as the
-- smallest two-session schedule, tried N times on N open pairs. Not a fix: it prints how often the schedule fails.
--   session 1 (the release's derivation): derive_release() re-places every place before it commits (place_places(),
--     whose last step is derive_view_pairs(): DELETE the place's rows of place_view_regions, INSERT them again), under
--     the placement lock it takes alone before that step; here the lock and the same step on one place of the pair,
--     left open;
--   session 2 (the curator): answers the pair unrelated, autocommit; at its commit settle() shares the placement lock
--     before it locks its places (settle_scope()), so it waits for session 1;
--   session 1 commits: session 2's settle then re-places both places over what session 1 committed, and stands.
-- REPRODUCED (session 2's INSERT meeting the rows session 1 inserted, which its DELETE's snapshot did not see: a
-- duplicate key) means the order of the placement lock no longer holds (lock_space()).
\set ON_ERROR_STOP 1
\pset tuples_only on
\pset format unaligned
SET client_min_messages = warning;
\if :{?tries}
\else
\set tries 5
\endif
CREATE EXTENSION IF NOT EXISTS dblink;
-- a session's wait on a lock, read afresh (pg_stat_activity is read once a transaction unless its snapshot is cleared)
CREATE OR REPLACE FUNCTION repro_waits(app text) RETURNS boolean LANGUAGE plpgsql AS $f$
BEGIN
  PERFORM pg_stat_clear_snapshot();
  RETURN EXISTS (SELECT 1 FROM pg_stat_activity WHERE application_name = app AND wait_event_type = 'Lock');
END $f$;
-- waits up to secs for a session to block on a lock (true) or to finish (false)
CREATE OR REPLACE FUNCTION repro_block(conn text, app text, secs numeric) RETURNS boolean LANGUAGE plpgsql AS $f$
BEGIN
  FOR i IN 1 .. (secs * 20)::int LOOP
    IF repro_waits(app) THEN RETURN true; END IF;
    IF dblink_is_busy(conn) = 0 THEN RETURN false; END IF;
    PERFORM pg_sleep(0.05);
  END LOOP;
  RETURN false;
END $f$;
-- a sent statement's end: its error, or 'ok' (waits up to secs, then cancels it: 'hung')
CREATE OR REPLACE FUNCTION repro_end(conn text, secs numeric) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE e text;
BEGIN
  FOR i IN 1 .. (secs * 20)::int LOOP
    EXIT WHEN dblink_is_busy(conn) = 0;
    PERFORM pg_sleep(0.05);
  END LOOP;
  IF dblink_is_busy(conn) = 1 THEN
    PERFORM dblink_cancel_query(conn);
    RETURN 'hung';
  END IF;
  PERFORM * FROM dblink_get_result(conn, false) AS t(status text);
  e := dblink_error_message(conn);
  PERFORM * FROM dblink_get_result(conn, false) AS t(status text);
  RETURN CASE WHEN e IS NULL OR e = 'OK' THEN 'ok' ELSE e END;
END $f$;
CREATE TABLE IF NOT EXISTS repro_results (repro text NOT NULL, try int NOT NULL, blocked boolean, first text, second text, reproduced boolean NOT NULL);
DELETE FROM repro_results WHERE repro = 'A';

CREATE TEMP TABLE repro_a AS
SELECT q.id AS question_id, q.place_id
  FROM questions q
 WHERE q.ask = 'pair' AND q.answer IS NULL AND q.closed_at IS NULL AND q.other_place_id IS NOT NULL
   AND EXISTS (SELECT 1 FROM place_view_regions pv WHERE pv.place_id = q.place_id)
 ORDER BY q.id LIMIT :tries;
DO $$
DECLARE
  c record;
  k int := 0;
  blocked boolean;
  s1 text;
  s2 text;
BEGIN
  FOR c IN SELECT * FROM repro_a ORDER BY question_id LOOP
    k := k + 1;
    PERFORM dblink_connect('derive', 'dbname=' || current_database() || ' user=postgres application_name=repro_a_derive');
    PERFORM dblink_connect('curator', 'dbname=' || current_database() || ' user=postgres application_name=repro_a_curator');
    PERFORM dblink_exec('derive', 'BEGIN');
    PERFORM dblink_exec('derive', format('DO $d$ BEGIN PERFORM pg_advisory_xact_lock(lock_space(%L)); PERFORM derive_view_pairs(ARRAY[%s]); END $d$', 'placement', c.place_id));
    PERFORM dblink_send_query('curator', format('UPDATE questions SET answer = %L, answered_by = 1, answered_at = now(), closed_at = now() WHERE id = %s AND answer IS NULL',
                                                'unrelated', c.question_id));
    blocked := repro_block('curator', 'repro_a_curator', 10);
    BEGIN
      PERFORM dblink_exec('derive', 'COMMIT');
      s1 := 'ok';
    EXCEPTION WHEN OTHERS THEN
      s1 := SQLERRM;
    END;
    s2 := repro_end('curator', 30);
    INSERT INTO repro_results VALUES ('A', k, blocked, s1, s2, s2 LIKE '%place_view_regions_pkey%');
    PERFORM dblink_disconnect('derive');
    PERFORM dblink_disconnect('curator');
  END LOOP;
END $$;
SELECT format('REPRO A try %s | the curator waited on the derivation: %s | derivation: %s | curator: %s | %s', try, blocked, first,
              left(regexp_replace(second, '\s+', ' ', 'g'), 160), CASE WHEN reproduced THEN 'REPRODUCED' ELSE 'not reproduced' END)
  FROM repro_results WHERE repro = 'A' ORDER BY try;
SELECT format('REPRO A: the duplicate key on place_view_regions_pkey, reproduced %s of %s tries%s', count(*) FILTER (WHERE reproduced), count(*),
              CASE WHEN count(*) = 0 THEN ' (no open pair with a place in place_view_regions)' ELSE '' END)
  FROM repro_results WHERE repro = 'A';
