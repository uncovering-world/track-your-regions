-- smoke/13-sessions.sql: Two sessions at once: a commit that waits on another session's (dblink).
-- It runs under the provider's mirror, before the canon's first release.
-- Cases sessions-001 to sessions-012.
-- It needs nothing from an earlier domain file: smoke.sql's helpers and the base layer (smoke/01-base.sql) are all it reads.

-- ---------------------------------------------------------------- crowding under two commits at the same instant
-- Two fixture towers of Palermo (Towers, gated, taken in) whose fixture Wikidata points lie in Partinico and Termini
-- Imerese, 51 km apart; A better known (editions 30 against 20). Kind 7 crowds one better-known within 10 km for this
-- case (crowd_limit 1, restored after). Two curators correct the two misplaced points at once: this session moves A
-- into Palermo and holds its commit; a second session (dblink) moves B 1 km from A's new point (22 km from its old one)
-- and commits meanwhile. B's commit must read A's: B crowded out, as one settle after both gives (settle takes the
-- kind's lock first, without it B's commit reads A in Partinico and leaves B shown, which this case was run against).
SELECT NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'dblink') AS u_make_dblink \gset
\if :u_make_dblink
CREATE SCHEMA u_dblink;
CREATE EXTENSION dblink SCHEMA u_dblink;
\endif
SELECT n.nspname AS u_dbl FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'dblink' \gset
SELECT crowd_limit AS crowd_limit_kept FROM kinds WHERE id = 7 \gset
BEGIN;
SELECT t_run(7);
SELECT t_place() AS y5a \gset
SELECT t_place() AS y5b \gset
SELECT t_record(7, 'Q7370001', :y5a) AS y5a_rec \gset
SELECT t_record(7, 'Q7370002', :y5b) AS y5b_rec \gset
SELECT t_say(:y5a_rec, 'name', 'Fixture tower A (Palermo)'), t_say(:y5a_rec, 'location', pt(13.12, 38.05)), t_say(:y5a_rec, 'type', 'tower', 7),
       t_say(:y5a_rec, 'editions', '30'), t_say(:y5a_rec, 'admission', 'admitted', 7);
SELECT t_say(:y5b_rec, 'name', 'Fixture tower B (Palermo)'), t_say(:y5b_rec, 'location', pt(13.70, 37.98)), t_say(:y5b_rec, 'type', 'tower', 7),
       t_say(:y5b_rec, 'editions', '20'), t_say(:y5b_rec, 'admission', 'admitted', 7);
SELECT t_cur(:y5a) AS y5a_cur \gset
SELECT t_cur(:y5b) AS y5b_cur \gset
COMMIT;
BEGIN;
SELECT t_arrive(:y5a_rec, 'accepted');
SELECT t_arrive(:y5b_rec, 'accepted');
COMMIT;
SELECT t_score_fame(7) >= 2;
UPDATE kinds SET crowd_limit = 1 WHERE id = 7;
SELECT t_settle_later() AS settled_later \gset
SELECT expect('sessions-001 51 km apart: both towers shown, A the better known', (SELECT string_agg(p.name || ':' || m.crowded, ', ' ORDER BY p.name) FROM memberships m JOIN places p ON p.id = m.place_id WHERE m.kind_id = 7 AND m.place_id IN (:y5a, :y5b)) || ' / ' || (SELECT (a.fame > b.fame)::text FROM membership_fame a, membership_fame b WHERE a.place_id = :y5a AND a.kind_id = 7 AND b.place_id = :y5b AND b.kind_id = 7), 'Fixture tower A (Palermo):false, Fixture tower B (Palermo):false / true');
SELECT :"u_dbl".dblink_connect('u_y5', format('dbname=%s user=%s', current_database(), session_user));
BEGIN;
SELECT t_say(:y5a_cur, 'location', pt(13.36, 38.115));
SELECT settle_now();
SELECT :"u_dbl".dblink_send_query('u_y5', format('SELECT t_say(%s, %L, pt(13.37, 38.12))', :y5b_cur, 'location'));
SELECT pg_sleep(1.5);
SELECT coalesce((SELECT wait_event_type || '/' || wait_event FROM pg_stat_activity
                  WHERE pid <> pg_backend_pid() AND datname = current_database() AND query LIKE 'SELECT t_say(%'), 'not waiting') AS crowd_wait \gset
COMMIT;
SELECT count(*) FROM :"u_dbl".dblink_get_result('u_y5') AS t(x text);
SELECT count(*) FROM :"u_dbl".dblink_get_result('u_y5') AS t(x text);
SELECT :"u_dbl".dblink_disconnect('u_y5');
SELECT expect('sessions-002 the second commit waited for the first on the kind''s crowding lock', :'crowd_wait', 'Lock/advisory');
SELECT expect('sessions-003 after both: B, 1 km from the better-known A, is crowded out; A shown', (SELECT string_agg(p.name || ':' || m.crowded, ', ' ORDER BY p.name) FROM memberships m JOIN places p ON p.id = m.place_id WHERE m.kind_id = 7 AND m.place_id IN (:y5a, :y5b)), 'Fixture tower A (Palermo):false, Fixture tower B (Palermo):true');
SELECT string_agg(xmin::text, ',' ORDER BY place_id) AS crowd_mx FROM memberships WHERE place_id IN (:y5a, :y5b) \gset
BEGIN;
SELECT mark_places(ARRAY[:y5a, :y5b]);
COMMIT;
SELECT expect('sessions-004 settling both again moves nothing', ((SELECT string_agg(xmin::text, ',' ORDER BY place_id) FROM memberships WHERE place_id IN (:y5a, :y5b)) = :'crowd_mx')::text, 'true');
-- the probe's own input, sequentially: a new editions figure moves no fame until the kind's after-step scores it
SELECT t_run(7);
SELECT t_say(:y5b_rec, 'editions', '40');
SELECT expect('sessions-005 B''s editions rise to 40: nothing moves before the after-step', (SELECT string_agg(p.name || ':' || m.crowded, ', ' ORDER BY p.name) FROM memberships m JOIN places p ON p.id = m.place_id WHERE m.kind_id = 7 AND m.place_id IN (:y5a, :y5b)), 'Fixture tower A (Palermo):false, Fixture tower B (Palermo):true');
SELECT t_score_fame(7) >= 2;
SELECT expect('sessions-006 scored: B is now the better known, so A is the one crowded out', (SELECT string_agg(p.name || ':' || m.crowded, ', ' ORDER BY p.name) FROM memberships m JOIN places p ON p.id = m.place_id WHERE m.kind_id = 7 AND m.place_id IN (:y5a, :y5b)), 'Fixture tower A (Palermo):true, Fixture tower B (Palermo):false');
UPDATE kinds SET crowd_limit = :crowd_limit_kept WHERE id = 7;
SELECT t_settle_later() AS settled_later \gset
SELECT expect('sessions-007 the kind''s limit restored: both shown', (SELECT count(*) FILTER (WHERE m.crowded)::text FROM memberships m WHERE m.kind_id = 7 AND m.place_id IN (:y5a, :y5b)), '0');
\if :u_make_dblink
DROP EXTENSION dblink;
DROP SCHEMA u_dblink;
\endif

-- Crowding is serialized per kind: settle takes the kind's crowding lock before it reads the rivals, so a commit
-- that settles a neighbour waits and then reads what the other committed. This session holds the Towers lock while two
-- other sessions each raise one rival's fame and commit; both wait, and once released every flag is what a recount
-- says. San Gimignano's towers, fixture points about 100 m apart and fixture fame; Towers crowds out a tower with ten
-- better-known towers within 10 km.
SELECT NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'dblink') AS r_dblink_new \gset
CREATE SCHEMA IF NOT EXISTS r_dblink;
CREATE EXTENSION IF NOT EXISTS dblink SCHEMA r_dblink;
SELECT extnamespace::regnamespace::text AS r_dbl FROM pg_extension WHERE extname = 'dblink' \gset
-- test-only: the fame step's write of one score (t_score_fame scores a whole kind, so two sessions calling it would race
-- on each other's rows, which is not this case); the row written marks its place
CREATE OR REPLACE FUNCTION r_score(p int, k int, f real) RETURNS void LANGUAGE sql AS $$
  INSERT INTO membership_fame (place_id, kind_id, fame) VALUES (p, k, f)
  ON CONFLICT (place_id, kind_id) DO UPDATE SET fame = EXCLUDED.fame, scored_at = now()
$$;
-- the sessions of this database waiting on a kind's crowding lock, polled for up to 10 s; pg_locks lists every
-- database's advisory locks, and a lock's tag holds its database, so another database's waiters are not this one's
CREATE OR REPLACE FUNCTION r_lock_waiters(k int, want int) RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  n int;
BEGIN
  FOR i IN 1..200 LOOP
    SELECT count(*) INTO n FROM pg_locks WHERE locktype = 'advisory' AND classid = lock_space('kind_crowding') AND objid = k AND objsubid = 2 AND NOT granted
       AND database = (SELECT oid FROM pg_database WHERE datname = current_database());
    EXIT WHEN n >= want;
    PERFORM pg_sleep(0.05);
  END LOOP;
  RETURN n;
END $$;
-- another smoke run on the cluster is two sessions in another database, one holding the Towers key and one waiting on
-- it; the waiter is not this database's
SELECT datname AS r_other_db FROM pg_database WHERE datname <> current_database() AND datallowconn ORDER BY datname = 'postgres' DESC, datname LIMIT 1 \gset
SELECT :"r_dbl".dblink_connect('r_s3', format('dbname=%s user=%s', :'r_other_db', session_user));
SELECT :"r_dbl".dblink_connect('r_s4', format('dbname=%s user=%s', :'r_other_db', session_user));
SELECT :"r_dbl".dblink_exec('r_s3', format('DO $d$ BEGIN PERFORM pg_advisory_lock(%s, 7); END $d$', lock_space('kind_crowding')));
SELECT :"r_dbl".dblink_send_query('r_s4', format('DO $d$ BEGIN PERFORM pg_advisory_lock(%s, 7); END $d$', lock_space('kind_crowding')));
DO $$ BEGIN
  FOR i IN 1..200 LOOP
    EXIT WHEN EXISTS (SELECT 1 FROM pg_locks l JOIN pg_database d ON d.oid = l.database
                       WHERE d.datname <> current_database() AND l.locktype = 'advisory' AND l.classid = lock_space('kind_crowding')
                         AND l.objid = 7 AND l.objsubid = 2 AND NOT l.granted);
    PERFORM pg_sleep(0.05);
  END LOOP;
END $$;
SELECT expect('sessions-008 a session waiting on the Towers key in another database is no waiter of this one', (SELECT count(*) FROM pg_locks l JOIN pg_database d ON d.oid = l.database WHERE d.datname <> current_database() AND l.locktype = 'advisory' AND l.classid = lock_space('kind_crowding') AND l.objid = 7 AND l.objsubid = 2 AND NOT l.granted) || '/' || r_lock_waiters(7, 0), '1/0');
SELECT :"r_dbl".dblink_exec('r_s3', format('DO $d$ BEGIN PERFORM pg_advisory_unlock(%s, 7); END $d$', lock_space('kind_crowding')));
SELECT count(*) FROM :"r_dbl".dblink_get_result('r_s4') AS t(status text);
SELECT count(*) FROM :"r_dbl".dblink_get_result('r_s4') AS t(status text);
SELECT :"r_dbl".dblink_disconnect('r_s3');
SELECT :"r_dbl".dblink_disconnect('r_s4');
-- a recount of the crowding rule over the memberships as they stand: the places of ids whose flag differs from it
CREATE OR REPLACE FUNCTION r_crowding_misfits(ids int[], kind int) RETURNS bigint LANGUAGE sql STABLE AS $$
  SELECT count(*) FROM memberships m JOIN places p ON p.id = m.place_id JOIN kinds k ON k.id = m.kind_id
    LEFT JOIN membership_fame mf ON mf.place_id = m.place_id AND mf.kind_id = m.kind_id
   WHERE m.kind_id = kind AND m.place_id = ANY (ids)
     AND m.crowded IS DISTINCT FROM (
         m.state = 'admitted' AND m.offered_days @> today_day() AND p.location IS NOT NULL AND NOT m.holds_works
         AND NOT (coalesce(m.type, '') = ANY (k.crowd_exempt_types))
         AND (m.crowding_pin IS NOT DISTINCT FROM 'shadow' OR (m.crowding_pin IS NULL AND mf.fame IS NOT NULL AND (
              SELECT count(*) FROM memberships r JOIN places rp ON rp.id = r.place_id
                LEFT JOIN membership_fame rf ON rf.place_id = r.place_id AND rf.kind_id = r.kind_id
               WHERE r.kind_id = m.kind_id AND r.place_id <> m.place_id AND coalesce(r.type, '') = coalesce(m.type, '')
                 AND r.state = 'admitted' AND r.offered_days @> today_day() AND rf.fame IS NOT NULL AND NOT r.holds_works
                 AND r.crowding_pin IS DISTINCT FROM 'shadow' AND NOT (coalesce(r.type, '') = ANY (k.crowd_exempt_types))
                 AND ST_DWithin(rp.location::geography, p.location::geography, k.crowd_radius_m)
                 AND (r.crowding_pin IS NOT DISTINCT FROM 'list' OR rf.fame > mf.fame)) >= k.crowd_limit))) $$;
BEGIN;
SELECT t_run(7) AS r_tower_run \gset
CREATE TEMP TABLE r_towers AS SELECT t.*, t_place() AS id FROM (VALUES
    ('Torre Grossa', 0, 0.90), ('Torre Rognosa', 1, 0.89), ('Torre Chigi', 2, 0.88), ('Torri dei Salvucci', 3, 0.87),
    ('Torri degli Ardinghelli', 4, 0.86), ('Torre dei Becci', 5, 0.85), ('Torre Campatelli', 6, 0.84), ('Torre Pettini', 7, 0.83),
    ('Torre dei Cugnanesi', 8, 0.50), ('Torre del Diavolo', 9, 0.10), ('Torre dei Ficherelli', 10, 0.05)) t(nm, n, fame);
ALTER TABLE r_towers ADD COLUMN rec int;
UPDATE r_towers SET rec = t_record(7, 'Q' || (7600000 + id), id);
SELECT count(t_say(rec, 'name', nm)), count(t_say(rec, 'location', pt(11.0420 + 0.0003 * n, 43.4670 + 0.0002 * n))),
       count(t_say(rec, 'type', 'tower', 7)), count(t_say(rec, 'admission', 'admitted', 7)) FROM r_towers;
COMMIT;
BEGIN;
SELECT count(*) FROM (SELECT t_arrive(rec, 'accepted') FROM r_towers) x;
COMMIT;
BEGIN;
SELECT count(*) FROM (SELECT r_score(id, 7, fame::real) FROM r_towers) x;
COMMIT;
SELECT id AS r_cugnanesi FROM r_towers WHERE nm = 'Torre dei Cugnanesi' \gset
SELECT id AS r_diavolo FROM r_towers WHERE nm = 'Torre del Diavolo' \gset
SELECT id AS r_ficherelli FROM r_towers WHERE nm = 'Torre dei Ficherelli' \gset
SELECT expect('sessions-009 before: the least known, Torre dei Ficherelli, is crowded out by ten better-known towers', (SELECT string_agg(t.nm, ', ') FROM memberships m JOIN r_towers t ON t.id = m.place_id WHERE m.kind_id = 7 AND m.crowded) || '/' || r_crowding_misfits(ARRAY(SELECT id FROM r_towers), 7), 'Torre dei Ficherelli/0');
-- this session holds the kind's lock; session 1 raises Torre del Diavolo above Torre dei Cugnanesi, session 2 Torre dei
-- Ficherelli above both, and each sends its COMMIT. each raises its tower by a curator's 'list' pin, not a score: a
-- score is the fame step's, written under the kind's lock taken first, so two scorings
-- never meet at commit; two curators' pins do
BEGIN;
SELECT pg_advisory_xact_lock(lock_space('kind_crowding'), 7);
SELECT :"r_dbl".dblink_connect('r_s1', 'dbname=' || current_database() || ' user=' || session_user);
SELECT :"r_dbl".dblink_connect('r_s2', 'dbname=' || current_database() || ' user=' || session_user);
SELECT :"r_dbl".dblink_exec('r_s1', 'BEGIN');
SELECT :"r_dbl".dblink_exec('r_s2', 'BEGIN');
SELECT :"r_dbl".dblink_exec('r_s1', format('DO $d$ BEGIN PERFORM t_say(t_cur(%s), %L, %L, 7); END $d$', :r_diavolo, 'crowding', 'list'));
SELECT :"r_dbl".dblink_exec('r_s2', format('DO $d$ BEGIN PERFORM t_say(t_cur(%s), %L, %L, 7); END $d$', :r_ficherelli, 'crowding', 'list'));
SELECT :"r_dbl".dblink_send_query('r_s1', 'COMMIT');
SELECT :"r_dbl".dblink_send_query('r_s2', 'COMMIT');
SELECT expect('sessions-010 both commits wait on the Towers crowding lock', r_lock_waiters(7, 2)::text, '2');
COMMIT;
SELECT expect('sessions-011 both commits then stand', (SELECT status FROM :"r_dbl".dblink_get_result('r_s1') AS t(status text)) || '/' || (SELECT status FROM :"r_dbl".dblink_get_result('r_s2') AS t(status text)), 'COMMIT/COMMIT');
SELECT count(*) FROM :"r_dbl".dblink_get_result('r_s1') AS t(status text);
SELECT count(*) FROM :"r_dbl".dblink_get_result('r_s2') AS t(status text);
SELECT :"r_dbl".dblink_disconnect('r_s1');
SELECT :"r_dbl".dblink_disconnect('r_s2');
SELECT expect('sessions-012 every crowded flag equals a recount: Torre dei Cugnanesi, now outnumbered ten to one, is out; the two raised are in', (SELECT string_agg(t.nm, ', ') FROM memberships m JOIN r_towers t ON t.id = m.place_id WHERE m.kind_id = 7 AND m.crowded) || '/' || r_crowding_misfits(ARRAY(SELECT id FROM r_towers), 7), 'Torre dei Cugnanesi/0');
\if :r_dblink_new
DROP EXTENSION dblink;
\endif
DROP SCHEMA IF EXISTS r_dblink;

-- the part's own helpers go with it; the rows it wrote are its own fixture's
DROP FUNCTION r_score(int, int, real), r_lock_waiters(int, int), r_crowding_misfits(int[], int);
