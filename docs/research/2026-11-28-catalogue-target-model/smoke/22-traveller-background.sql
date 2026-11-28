-- smoke/22-traveller-background.sql: The traveller (model.sql § 16), a traveller beside the background: the
-- background pass deriving a traveller in a session of its own while a reader reads, the traveller writes in another,
-- and an event marks them.
-- It runs under the canon's releases.
-- It holds ADR-0219.
-- Cases traveller-368 to traveller-371, traveller-374, traveller-385, traveller-457.
-- It needs nothing from earlier files but smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- ---------------------------------------------------------------- a traveller's write beside a background derivation
-- The background pass derives a traveller in a transaction of its own (a second session) under the traveller's lock,
-- their state row: a reader meanwhile reads the rows before it, whole; the traveller's own write (a third session, as
-- the application's role) waits for none of it: it stores its fact and marks the traveller, and the next pass takes
-- them first; a mark committed while it ran is not one it read, and stays for the next pass.
SELECT NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'dblink') AS bg_dblink_new \gset
CREATE SCHEMA IF NOT EXISTS bg_dblink;
CREATE EXTENSION IF NOT EXISTS dblink SCHEMA bg_dblink;
SELECT current_setting('search_path') AS bg_path \gset
SELECT set_config('search_path', :'bg_path' || ', ' || (SELECT extnamespace::regnamespace::text FROM pg_extension WHERE extname = 'dblink'), false) IS NOT NULL;
-- test-only: a session of this database named for its connection, on the suite's day, in the role given (the suite's
-- own when none)
CREATE OR REPLACE FUNCTION bg_open(conn text, day text, rl text DEFAULT NULL) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM dblink_connect(conn, format('dbname=%s user=%s application_name=%s', current_database(), session_user, conn));
  PERFORM dblink_exec(conn, format('SET tyr.today = %L', day));
  RETURN CASE WHEN rl IS NULL THEN 'SET' ELSE dblink_exec(conn, format('SET ROLE %I', rl)) END;
END $$;
-- test-only: the end of the statement sent on a connection (waited for up to 10 s, then cancelled): whether it waited
-- on a lock on the way, and ok or the first line of its error
CREATE OR REPLACE FUNCTION bg_end(conn text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  w text := 'none';
  e text;
BEGIN
  FOR i IN 1..200 LOOP
    EXIT WHEN dblink_is_busy(conn) = 0;
    PERFORM pg_stat_clear_snapshot();
    IF EXISTS (SELECT 1 FROM pg_stat_activity a WHERE a.application_name = conn AND a.datname = current_database() AND a.wait_event_type = 'Lock') THEN
      w := 'Lock';
    END IF;
    PERFORM pg_sleep(0.05);
  END LOOP;
  IF dblink_is_busy(conn) = 1 THEN
    PERFORM dblink_cancel_query(conn);
  END IF;
  PERFORM * FROM dblink_get_result(conn, false) AS t(status text);
  e := dblink_error_message(conn);
  PERFORM * FROM dblink_get_result(conn, false) AS t(status text);
  RETURN w || '/' || CASE WHEN e IS NULL OR e = 'OK' THEN 'ok' ELSE split_part(e, E'\n', 1) END;
END $$;
BEGIN;
INSERT INTO users (id, uuid, display_name, role) VALUES (92010, '00000000-0000-4000-8000-000000092010', 'traveller writing beside the background (fixture)', 'user');
COMMIT;
SELECT array_agg(s.p ORDER BY s.p) AS bg_q FROM (
  SELECT DISTINCT pc.place_id AS p FROM place_canon pc JOIN places x ON x.id = pc.place_id AND x.merged_into_id IS NULL
   WHERE pc.release_id = current_release() AND pc.listing = 'offered' AND pc.by_ground AND place_tickable(pc.place_id)
     AND NOT EXISTS (SELECT 1 FROM visits v WHERE v.place_id = pc.place_id)
   ORDER BY 1 LIMIT 4) s \gset
INSERT INTO visits (user_id, place_id) VALUES (92010, (:'bg_q'::int[])[1]);
INSERT INTO visits (user_id, place_id) VALUES (92010, (:'bg_q'::int[])[2]);
SELECT ctid::text AS bg_w0 FROM traveller_state WHERE user_id = 92010 \gset
SELECT count(*) AS bg_pov0 FROM traveller_ground_pov WHERE user_id = 92010 \gset
-- a party's point of view a reader may pick is added: every traveller is marked, their rows still without it
INSERT INTO points_of_view (key, kind, party_country_id, source) VALUES ('x-background-fixture', 'party', ccid('DK'), 'fixture') RETURNING id AS bg_pov \gset
SELECT bg_open('bg_batch', :'today'), bg_open('bg_trav', :'today', 'tyr_app');
SELECT dblink_exec('bg_batch', 'BEGIN');
SELECT x::text AS bg_n FROM dblink('bg_batch', 'SELECT rederive_traveller(92010)') AS t(x boolean) \gset
SELECT expect('traveller-368 a reader while the background derives a traveller reads the rows before it, whole: two ticks, the state row without the new point of view, its ground as it was, the mark still there',
  :'bg_n' || '/' || (SELECT (g.ctid::text = :'bg_w0')::text || '/' || (:bg_pov <> ALL (b.povs || b.povs_same))::text FROM traveller_state g JOIN traveller_bases b ON b.id = g.basis_id WHERE g.user_id = 92010)
  || '/' || (SELECT count(*) FROM live_visits WHERE user_id = 92010) || '/' || ((SELECT count(*) FROM traveller_ground_pov WHERE user_id = 92010) = :bg_pov0)
  || '/' || traveller_marked(92010),
  'true/true/true/2/true/true');
-- a rare event reaches the traveller while the derivation runs, and commits first
SELECT reach_travellers(ARRAY[92010], 'catalogue');
SELECT dblink_send_query('bg_trav', format('INSERT INTO visits (user_id, place_id) VALUES (92010, %s)', (:'bg_q'::int[])[3]));
SELECT bg_end('bg_trav') AS bg_write1 \gset
SELECT dblink_exec('bg_batch', 'COMMIT');
SELECT expect('traveller-369 a traveller writing while the background derives them waits for none of it: the visit is stored and the traveller marked by their write, their rows the derivation''s, with the new point of view, and their ticks read without the new one until the pass',
  :'bg_write1' || '/' || (SELECT (:bg_pov = ANY (b.povs || b.povs_same))::text FROM traveller_state g JOIN traveller_bases b ON b.id = g.basis_id WHERE g.user_id = 92010)
  || '/' || (SELECT count(*) FROM visits WHERE user_id = 92010) || '/' || (SELECT count(*) FROM live_visits WHERE user_id = 92010)
  || '/' || (SELECT string_agg(cause, ',' ORDER BY id) FROM traveller_marks WHERE user_id = 92010),
  'none/ok/true/3/2/catalogue,write');
SELECT traveller_marked(92010)::text AS bg_left \gset
SELECT EXISTS (SELECT 1 FROM traveller_marks m WHERE m.user_id <> 92010 AND m.id < (SELECT min(x.id) FROM traveller_marks x WHERE x.user_id = 92010)) AS bg_older \gset
SELECT settle_traveller(NULL) AS bg_first \gset
SELECT expect('traveller-457 the next pass takes the traveller their own write marked before every traveller marked earlier, and derives them whole with the fact: the new tick shown, every stored family in step',
  :'bg_older' || '/' || (:bg_first = 92010)::text || '/' || traveller_marked(92010) || '/' || (SELECT count(*) FROM live_visits WHERE user_id = 92010)
  || '/' || (SELECT count(*) FROM traveller_drift(92010)),
  't/true/false/3/0');
SELECT (t_settle_travellers(100000) >= 1)::text AS bg_settled \gset
SELECT expect('traveller-370 a mark committed while the derivation ran is not one it read: it stays, and the next pass derives the traveller in step',
  :'bg_left' || '/' || :'bg_settled' || '/' || traveller_marked(92010) || '/' || (SELECT count(*) FROM traveller_drift(92010)),
  'true/true/false/0');
-- the same within one derivation: a mark the background read is taken with it, one committed after it read them stays.
-- A third session holds the traveller's stored ticks, so the derivation, having read its marks, waits there while an
-- event marks the traveller again and commits
SELECT reach_travellers(ARRAY[92010], 'catalogue');
SELECT bg_open('bg_hold', :'today');
SELECT dblink_exec('bg_hold', 'BEGIN');
SELECT x AS bg_held FROM dblink('bg_hold', 'SELECT count(*) FROM (SELECT 1 FROM traveller_ticks WHERE user_id = 92010 FOR UPDATE) s') AS t(x bigint) \gset
SELECT dblink_send_query('bg_batch', 'SELECT rederive_traveller(92010)');
SELECT pg_sleep(0.3) IS NOT NULL AS bg_slept2 \gset
SELECT coalesce((SELECT a.wait_event_type FROM pg_stat_activity a WHERE a.application_name = 'bg_batch' AND a.datname = current_database()), 'none') AS bg_batch_wait \gset
SELECT reach_travellers(ARRAY[92010], 'catalogue');
SELECT dblink_exec('bg_hold', 'COMMIT');
SELECT bg_end('bg_batch') AS bg_derived \gset
SELECT expect('traveller-371 a derivation deletes the marks it read, by their ids: one committed while it waited mid-way stays',
  (:bg_held > 0)::text || '/' || :'bg_batch_wait' || '/' || split_part(:'bg_derived', '/', 2) || '/' || (SELECT count(*) FROM traveller_marks WHERE user_id = 92010),
  'true/Lock/ok/1');
SELECT t_settle_travellers(100000) >= 0 AS bg_settled2 \gset
-- two passes never take one traveller: while another transaction holds a marked traveller's state row, the pass takes
-- the next marked traveller and leaves the held one marked; a traveller named is taken as named
INSERT INTO users (id, uuid, display_name, role) VALUES (92011, '00000000-0000-4000-8000-000000092011', 'second traveller marked (fixture)', 'user');
INSERT INTO visits (user_id, place_id) VALUES (92011, (:'bg_q'::int[])[4]);
SELECT reach_travellers(ARRAY[92010], 'catalogue');
SELECT reach_travellers(ARRAY[92011], 'catalogue');
SELECT dblink_exec('bg_hold', 'BEGIN');
SELECT x AS bg_held2 FROM dblink('bg_hold', 'SELECT count(*) FROM (SELECT 1 FROM traveller_state WHERE user_id = 92010 FOR NO KEY UPDATE) s') AS t(x bigint) \gset
SELECT dblink_send_query('bg_batch', 'SELECT settle_traveller(NULL)');
SELECT bg_end('bg_batch') AS bg_pick \gset
SELECT traveller_marked(92010)::text || ':' || traveller_marked(92011)::text AS bg_marked_after \gset
SELECT dblink_exec('bg_hold', 'ROLLBACK');
SELECT settle_traveller(92011) AS bg_named_unmarked \gset
SELECT traveller_marked(92010)::text AS bg_still \gset
SELECT settle_traveller(92010) AS bg_named \gset
SELECT expect('traveller-385 a pass skips a traveller another transaction holds and takes the next marked one; a traveller named is taken as named',
  :bg_held2 || '/' || :'bg_pick' || '/' || :'bg_marked_after' || '/' || :bg_named_unmarked || ':' || :'bg_still' || '/' || :bg_named || ':' || traveller_marked(92010) || ':' || (SELECT count(*) FROM traveller_drift(92011)),
  '1/none/ok/true:false/92011:true/92010:false:0');
DELETE FROM users WHERE id = 92011;
DELETE FROM points_of_view WHERE id = :bg_pov;
SELECT dblink_disconnect('bg_batch'), dblink_disconnect('bg_trav'), dblink_disconnect('bg_hold');
DELETE FROM users WHERE id = 92010;
SELECT t_settle_travellers(100000) >= 0 AS bg_cleaned \gset
DROP FUNCTION bg_open(text, text, text), bg_end(text);
SELECT set_config('search_path', :'bg_path', false) IS NOT NULL;
\if :bg_dblink_new
DROP EXTENSION dblink;
\endif
DROP SCHEMA IF EXISTS bg_dblink;
SELECT expect('traveller-374 the cases beside the background leave nothing behind: no fixture traveller, no row or mark of theirs, no point of view of their own, no helper',
  (SELECT count(*) FROM users WHERE id = 92010) || '/' || (SELECT count(*) FROM traveller_state WHERE user_id IN (92010, 92011))
  || '/' || (SELECT count(*) FROM traveller_marks WHERE user_id IN (92010, 92011))
  || '/' || (SELECT count(*) FROM points_of_view WHERE key = 'x-background-fixture')
  || '/' || (SELECT count(*) FROM pg_proc WHERE proname LIKE 'bg\_%'),
  '0/0/0/0/0');
