-- repro/C-write-during-rederive.sql (-v tries=N, on a database the workload lane left; period.sh runs it after its
-- report): the heaviest traveller ticking a place while the background derives them again, as the smallest two-session
-- schedule, tried N times on N places they have not ticked. Prints how long the tick took, whether it waited, and the
-- time until the tick is on their screens.
--   session 1 (the background): settle_traveller() on the heaviest traveller, left open (it holds their state row);
--   session 2 (the traveller): ticks a place, autocommit, under a statement timeout of 20 s;
--   session 1 commits; then the pass's steps on the traveller until no mark is left, and traveller_drift() read.
-- The tick never waits on session 1: it stores the visit and marks the traveller ('write'), and the next step derives
-- them with it. WAITED (session 2 blocked on a lock) or a drift left means the write took the lock it must skip.
\set ON_ERROR_STOP 1
\pset tuples_only on
\pset format unaligned
SET client_min_messages = warning;
\if :{?tries}
\else
\set tries 5
\endif
CREATE EXTENSION IF NOT EXISTS dblink;
CREATE TABLE IF NOT EXISTS repro_c_results (try int NOT NULL, user_id int, ticks int, place_id int, settle_ms numeric, write_ms numeric,
                                            write_error text, marked boolean, onscreen_ms numeric, drift int);
TRUNCATE repro_c_results;
SELECT t.user_id AS heavy, count(*) AS heavy_ticks FROM traveller_ticks t GROUP BY t.user_id ORDER BY count(*) DESC, t.user_id LIMIT 1 \gset
CREATE TEMP TABLE repro_c AS
SELECT :heavy AS heavy, :heavy_ticks AS heavy_ticks, w.place_id FROM work_w_place w
 WHERE NOT EXISTS (SELECT 1 FROM visits v WHERE v.user_id = :heavy AND v.place_id = w.place_id)
 ORDER BY w.slot LIMIT :tries;
DO $$
DECLARE
  c record; k int := 0; a timestamptz; s_ms numeric; w_ms numeric; e text; mk boolean; o_ms numeric; d int; u int;
BEGIN
  FOR c IN SELECT * FROM repro_c LOOP
    k := k + 1;
    PERFORM dblink_connect('bg', 'dbname=' || current_database() || ' user=postgres application_name=repro_c_bg');
    PERFORM dblink_connect('tr', 'dbname=' || current_database() || ' user=postgres application_name=repro_c_traveller');
    PERFORM dblink_exec('tr', 'SET statement_timeout = ''20s''');
    PERFORM dblink_exec('bg', 'BEGIN');
    a := clock_timestamp();
    PERFORM * FROM dblink('bg', format('SELECT settle_traveller(%s)', c.heavy)) AS t(u int);
    s_ms := round(extract(epoch FROM clock_timestamp() - a) * 1000, 1);
    e := NULL;
    a := clock_timestamp();
    BEGIN
      PERFORM dblink_exec('tr', format('INSERT INTO visits (user_id, place_id) VALUES (%s, %s)', c.heavy, c.place_id));
    EXCEPTION WHEN OTHERS THEN
      e := SQLERRM;
    END;
    w_ms := round(extract(epoch FROM clock_timestamp() - a) * 1000, 1);
    SELECT t.m INTO mk FROM dblink('tr', format('SELECT traveller_marked(%s)', c.heavy)) AS t(m boolean);
    PERFORM dblink_exec('bg', 'COMMIT');
    a := clock_timestamp();
    FOR i IN 1 .. 10 LOOP
      SELECT t.u INTO u FROM dblink('bg', format('SELECT settle_traveller(%s)', c.heavy)) AS t(u int);
      EXIT WHEN NOT (SELECT t.m FROM dblink('bg', format('SELECT traveller_marked(%s)', c.heavy)) AS t(m boolean));
    END LOOP;
    o_ms := round(extract(epoch FROM clock_timestamp() - a) * 1000, 1);
    SELECT t.n INTO d FROM dblink('bg', format('SELECT count(*)::int FROM traveller_drift(%s)', c.heavy)) AS t(n int);
    INSERT INTO repro_c_results VALUES (k, c.heavy, c.heavy_ticks, c.place_id, s_ms, w_ms, e, mk, o_ms, d);
    PERFORM dblink_disconnect('bg');
    PERFORM dblink_disconnect('tr');
  END LOOP;
END $$;
SELECT format('REPRO C try %s | traveller %s (%s ticks) | the background''s step %s ms | the tick %s ms%s | marked %s | on screen %s ms after the step''s commit | drift %s | %s',
              try, user_id, ticks, settle_ms, write_ms, coalesce(' (' || left(write_error, 120) || ')', ''), marked, onscreen_ms, drift,
              CASE WHEN write_error IS NOT NULL OR NOT marked OR drift <> 0 THEN 'WAITED or DRIFTED' ELSE 'did not wait' END)
  FROM repro_c_results ORDER BY try;
SELECT format('REPRO C: the heaviest traveller''s tick during their re-derive: %s tries, max %s ms, waited or drifted %s', count(*), max(write_ms),
              count(*) FILTER (WHERE write_error IS NOT NULL OR NOT marked OR drift <> 0))
  FROM repro_c_results;
