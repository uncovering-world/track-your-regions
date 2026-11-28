-- repro/B-crowding-deadlock.sql (-v tries=N, on a database the workload lane left; period.sh runs it after its
-- report): the deadlock between settle_scope()'s crowding lock (pg_advisory_xact_lock(lock_space('kind_crowding'),
-- kind)) and a release's publishing commit, as the smallest two-session schedule, tried N times. Not a fix: it prints
-- how often the schedule deadlocks.
--   session 1 (the release going live): release_goes_live() marks every view, and the commit's settle derives them
--     first under the placement lock held alone (refresh_world_view_ground(), derive_view(): derive_view_pairs()
--     rewrites the rows of place_view_regions of the places that moved), then settles the places it marked
--     (settle_scope(): the placement lock shared, their row locks, then each crowded kind's crowding lock); here the
--     placement lock, derive_view_pairs() on one place of the pair and mark_places() on a third place z of the same
--     crowded kind, left open;
--   session 2 (the curator): answers the pair, autocommit; its commit's settle shares the placement lock before it
--     locks its places and the kind's crowding lock, so it waits for session 1;
--   session 1 commits: its settle of z takes the crowding lock, and session 2's settle runs after the commit.
-- REPRODUCED (deadlock detected: session 2 holding the crowding lock while waiting on session 1's rewritten rows)
-- means the order of the placement lock no longer holds (lock_space()).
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
DELETE FROM repro_results WHERE repro = 'B';

CREATE TEMP TABLE repro_b AS
SELECT DISTINCT ON (q.id) q.id AS question_id, q.place_id, z.place_id AS z, k.id AS kind_id
  FROM questions q
  JOIN memberships mx ON mx.place_id = q.place_id
  JOIN kinds k ON k.id = mx.kind_id AND k.crowd_limit IS NOT NULL
 CROSS JOIN LATERAL (
   SELECT m.place_id FROM memberships m JOIN places p ON p.id = m.place_id
    WHERE m.kind_id = k.id AND m.place_id NOT IN (q.place_id, q.other_place_id) AND p.merged_into_id IS NULL AND NOT p.has_parts
      AND NOT EXISTS (SELECT 1 FROM claims c WHERE c.place_id = m.place_id AND c.field IN ('part_of', 'within'))
      AND NOT EXISTS (SELECT 1 FROM places f WHERE f.merged_into_id = m.place_id)
    ORDER BY m.place_id LIMIT 1) z
 WHERE q.ask = 'pair' AND q.answer IS NULL AND q.closed_at IS NULL AND q.other_place_id IS NOT NULL
   AND EXISTS (SELECT 1 FROM place_view_regions pv WHERE pv.place_id = q.place_id)
 ORDER BY q.id, k.id LIMIT :tries;
DO $$
DECLARE
  c record;
  k int := 0;
  blocked boolean;
  s1 text;
  s2 text;
BEGIN
  FOR c IN SELECT * FROM repro_b ORDER BY question_id LOOP
    k := k + 1;
    PERFORM dblink_connect('release', 'dbname=' || current_database() || ' user=postgres application_name=repro_b_release');
    PERFORM dblink_connect('curator', 'dbname=' || current_database() || ' user=postgres application_name=repro_b_curator');
    PERFORM dblink_exec('release', 'BEGIN');
    PERFORM dblink_exec('release', format('DO $d$ BEGIN PERFORM pg_advisory_xact_lock(lock_space(%L)); PERFORM derive_view_pairs(ARRAY[%s]); PERFORM mark_places(ARRAY[%s]); END $d$', 'placement', c.place_id, c.z));
    PERFORM dblink_send_query('curator', format('UPDATE questions SET answer = %L, answered_by = 1, answered_at = now(), closed_at = now() WHERE id = %s AND answer IS NULL',
                                                'unrelated', c.question_id));
    blocked := repro_block('curator', 'repro_b_curator', 10);
    PERFORM dblink_send_query('release', 'COMMIT');
    s1 := repro_end('release', 30);
    s2 := repro_end('curator', 30);
    INSERT INTO repro_results VALUES ('B', k, blocked, s1, s2, s1 LIKE '%deadlock detected%' OR s2 LIKE '%deadlock detected%');
    PERFORM dblink_disconnect('release');
    PERFORM dblink_disconnect('curator');
  END LOOP;
END $$;
SELECT format('REPRO B try %s | the curator waited on the release: %s | release commit: %s | curator: %s | %s', try, blocked,
              left(regexp_replace(first, '\s+', ' ', 'g'), 120), left(regexp_replace(second, '\s+', ' ', 'g'), 160),
              CASE WHEN reproduced THEN 'REPRODUCED' ELSE 'not reproduced' END)
  FROM repro_results WHERE repro = 'B' ORDER BY try;
SELECT format('REPRO B: the deadlock on the crowding lock, reproduced %s of %s tries%s', count(*) FILTER (WHERE reproduced), count(*),
              CASE WHEN count(*) = 0 THEN ' (no open pair with a place in a crowded kind and in place_view_regions)' ELSE '' END)
  FROM repro_results WHERE repro = 'B';
