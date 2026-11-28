-- smoke/12-grants.sql: Grants and triggers (model.sql § 17): what each role may write, the trigger modes, the schema's
-- own inventory of its triggers and functions.
-- It runs under the provider's mirror, before the canon's first release. Its cases that read the canon's releases are
-- in smoke/25-grants.sql.
-- Cases grants-001 to grants-013.
-- It needs from earlier files:
--   smoke/02-time.sql: the variable :placing_trav
--   smoke/04-regions.sql: the temporary table w_parts; the variables :w_across, :w_burek, :w_clip, :w_dub_part,
--     :w_hillerod, :w_kivik, :w_nord, :w_rome_site, :w_roskilde, :w_stpauls, :w_trav, :w_uraniborg, :w_vcont,
--     :w_vcty, :w_veu, :w_vhist, :w_vimp, :w_vlon, :w_vrome, :w_vwv, :w_windfarm
--   smoke/10-settle.sql: the variables :placing_oil, :placing_wv
-- and smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- every key that follows a moved identifier by cascade has an index on its leading column, and the history pane, the
-- place's questions and the map's box have theirs
SELECT expect('grants-001 the cascades and the hot reads have their indexes',
  ((SELECT count(*) FROM pg_constraint c WHERE c.contype = 'f' AND c.confupdtype = 'c' AND c.connamespace = 'public'::regnamespace) > 0)::text || '/'
  || coalesce((SELECT string_agg(c.conname, ', ' ORDER BY c.conname) FROM pg_constraint c
             WHERE c.contype = 'f' AND c.confupdtype = 'c' AND c.connamespace = 'public'::regnamespace
               AND NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = c.conrelid AND i.indkey[0] = c.conkey[1])), 'none missing')
  || '/' || (SELECT string_agg(t, ',' ORDER BY t) FROM (VALUES ('claims', 'place_id'), ('questions', 'place_id'), ('places', 'location'), ('claim_versions', 'retracted_run_id')) x(tb, col)
             CROSS JOIN LATERAL (SELECT tb || '.' || col AS t WHERE EXISTS (
               SELECT 1 FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
                WHERE i.indrelid = x.tb::regclass AND a.attname = x.col)) y),
  'true/none missing/claim_versions.retracted_run_id,claims.place_id,places.location,questions.place_id');

-- ---------------------------------------------------------------- placement's work tables are its own
-- place_places reads its arguments, what is committed and its own work tables, made once a transaction by the settle
-- role and emptied on each call (own_work_tables), so a table a session made under one of their names is never read: a
-- forged ground in Nakhchivan for Oil Rocks, opened to every role, is refused with the call (its owner is not the
-- settle role); a thousand calls in one transaction hold the locks ten do, and two place the place where one does
BEGIN;
-- the settle role's own pp_ground, standing from an earlier commit of this session, is dropped first: a fresh session
-- of the application's has none
DROP TABLE IF EXISTS pg_temp.pp_ground;
CREATE TEMP TABLE pp_ground (place_id int, g geometry, days int4multirange, cause text, point_only boolean) ON COMMIT DROP;
GRANT ALL ON pp_ground TO PUBLIC;
INSERT INTO pp_ground VALUES (:placing_oil, ST_SetSRID(ST_MakePoint(45.4, 39.2), 4326), '{(,)}', 'point', true);
SELECT expect_error('grants-002 a session''s own table of a work table''s name is refused, never read',
  format('SELECT place_places(ARRAY[%s], ARRAY[1]::smallint[], ARRAY[%s], %L::int[])', :placing_oil, :placing_oil, '{}'), '42501');
ROLLBACK;
CREATE OR REPLACE FUNCTION t_placing_many(p int, n int) RETURNS bigint LANGUAGE plpgsql AS $$
BEGIN
  FOR i IN 1..n LOOP
    PERFORM place_places(ARRAY[p], ARRAY[1]::smallint[], ARRAY[p], '{}'::int[]);
  END LOOP;
  RETURN (SELECT count(*) FROM pg_locks WHERE pid = pg_backend_pid());
END $$;
BEGIN;
-- placement reads the shown statements settle's work table holds, made by the settle of the transaction
SELECT mark_places(ARRAY[:placing_oil]);
SELECT settle_now();
-- counted once the plans have settled (a generic plan may read a few more relations, once): a lock per call would
-- show as hundreds more between the five hundredth call and the thousandth. The tables are analyzed first, so no
-- autovacuum analyze between the two counts replans a call into locking a relation the first plan did not
ANALYZE;
SELECT t_placing_many(:placing_oil, 500) AS placing_locks500 \gset
SELECT t_placing_many(:placing_oil, 500) AS placing_locks1000 \gset
SELECT expect('grants-003 a thousand placements of one place in one transaction hold the locks five hundred do, and place it where one does',
  (:placing_locks1000 - :placing_locks500 < 5)::text || '/' || t_regions(:placing_oil, 1), 'true/Azerbaijan (fixture):nearest');
SELECT place_places(ARRAY[:placing_oil], ARRAY[1]::smallint[], ARRAY[:placing_oil], '{}'::int[]) AS placing_once \gset
SELECT place_places(ARRAY[:placing_oil], ARRAY[1]::smallint[], ARRAY[:placing_oil], '{}'::int[]) AS placing_twice \gset
SELECT expect('grants-004 two placements of one place in one transaction place it where one does', t_regions(:placing_oil, 1) || '/' || t_asks(:placing_oil, 1),
  'Azerbaijan (fixture):nearest/unplaced beyond_reach Azerbaijan (fixture)');
COMMIT;
DROP FUNCTION t_placing_many(int, int);

-- ---------------------------------------------------------------- cleanup: the block's traveller and view
DELETE FROM users WHERE id = :placing_trav;
DELETE FROM world_views WHERE id = :placing_wv;
SELECT expect('grants-005 the part leaves no traveller or view of its own', (SELECT count(*) FROM users WHERE uuid::text LIKE '00000000-0000-4000-8000-0000008300%') || '/' || (SELECT count(*) FROM world_views WHERE name = 'Fixture view placing'), '0/0');

CREATE OR REPLACE FUNCTION t_guard_message() RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM region_bricks WHERE false;
  RETURN 'no error';
EXCEPTION WHEN insufficient_privilege THEN
  RETURN SQLERRM;
END $$;
-- the old setting passes no grant, and no role a session holds becomes the settle role
SET ROLE tyr_app;
SELECT set_config('tyr.settling', 'on', false);
SELECT expect_error('grants-006 a session that sets tyr.settling still cannot delete a view''s bricks', format('DELETE FROM region_bricks WHERE region_id = %s', :w_dub_part), '42501');
SELECT expect_error('grants-007 nor write a place''s cached name', format('UPDATE places SET name = %L WHERE id = %s', 'Hand-written', :w_stpauls), '42501');
SELECT expect_error('grants-008 nor delete a membership', format('DELETE FROM memberships WHERE place_id = %s', :w_rome_site), '42501');
SELECT expect_error('grants-009 nor delete a release''s bricks', format('DELETE FROM canon_region_bricks WHERE region_id = %s', crid('mirror:IRL.1_1')), '42501');
SELECT set_config('tyr.settling', '', false);
-- nor can it turn the triggers off: replica mode is the owner's, and the refusal is the grant's
SELECT expect_error('grants-010 a session of the application cannot take replica mode to reach a view''s bricks', 'SET session_replication_role = replica', '42501');
SELECT expect('grants-011 the refusal is the grant''s', (SELECT t_guard_message()), 'permission denied for table region_bricks');
RESET ROLE;
-- a session of a login role no grant names (the backend's login role is one) cannot take the settle role
CREATE ROLE guard_plain LOGIN;
SELECT NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'dblink') AS g_dblink_new \gset
CREATE SCHEMA IF NOT EXISTS g_dblink;
CREATE EXTENSION IF NOT EXISTS dblink SCHEMA g_dblink;
SELECT extnamespace::regnamespace::text AS g_dbl FROM pg_extension WHERE extname = 'dblink' \gset
SELECT :"g_dbl".dblink_connect('g_plain', 'dbname=' || current_database() || ' user=guard_plain');
SELECT expect_error('grants-012 a session of a role no grant names cannot become tyr_settle',
  format('SELECT %I.dblink_exec(%L, %L)', :'g_dbl', 'g_plain', 'SET ROLE tyr_settle'), '42501');
SELECT :"g_dbl".dblink_disconnect('g_plain');
DROP ROLE guard_plain;
\if :g_dblink_new
DROP EXTENSION dblink;
\endif
DROP SCHEMA IF EXISTS g_dblink;
DROP FUNCTION t_guard_message();

-- the part's end: its curator statements retracted, then its views, its tick and its traveller removed
SELECT count(*) FROM (SELECT t_retract(v.id) FROM claim_versions v JOIN claims c ON c.id = v.claim_id JOIN records r ON r.id = c.record_id
  WHERE r.source_id = 11 AND r.place_id IN (:w_roskilde, :w_uraniborg, :w_burek, :w_kivik, :w_windfarm) AND c.field IN ('placed_in', 'hidden_in') AND v.retracted_at IS NULL) x;
DELETE FROM visits WHERE user_id = :w_trav;
DELETE FROM world_views WHERE id IN (:w_nord, :w_vrome, :w_vlon, :w_vhist, :w_vcont, :w_vcty, :w_veu, :w_vimp, :w_vwv);
DELETE FROM users WHERE id = :w_trav;
SELECT expect('grants-013 the part leaves no view, traveller or question of its own',
  (SELECT count(*) FROM world_views WHERE name LIKE 'Wide %') || '/' || (SELECT count(*) FROM users WHERE uuid::text LIKE '00000000-0000-4000-8000-00000000840%')
  || '/' || (SELECT count(*) FROM queue WHERE place_id IN (:w_roskilde, :w_uraniborg, :w_burek, :w_kivik, :w_windfarm, :w_stpauls, :w_rome_site, :w_clip, :w_across, :w_hillerod)), '0/0/0');
DROP TABLE w_parts;
