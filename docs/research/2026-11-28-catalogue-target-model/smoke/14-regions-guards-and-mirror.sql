-- smoke/14-regions-guards-and-mirror.sql: The substrate, the canon, its points of view and the views (model.sql § 5
-- and § 13), what the readers and writers keep: a day no release states, the grants on the derived rows, the lists and
-- their counts, a mirror loaded from a provider's units, the states a release is published in, and a claim that is no
-- region.
-- It runs under the canon's releases. Its cases that run under the provider's mirror are in smoke/04-regions.sql.
-- It holds ADR-0046, ADR-0054, ADR-0059, ADR-0122; the canon's D039.
-- Cases regions-243 to regions-310, regions-312 to regions-319.
-- It needs from earlier files:
--   smoke/14-regions-first-release.sql: the helpers c_attr, c_cty, c_ground, c_in, c_own, c_visit; the variables
--     :c_lviv, :c_sp_hans, :cu0
--   smoke/14-regions-later-releases.sql: the variable :x_u11
-- and smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- ---------------------------------------------------------------- a day no release states shows no country, and closes nothing
SELECT c_visit(:x_u11, :c_lviv, '1950-06-01') AS x_lviv_v \gset
SELECT expect('regions-243 Lviv visited in 1950, a day no release states: the trip shows no country, and no change is read from that silence, so it counts the leaf Lviv stands on today, as an undated tick does',
  coalesce(c_cty(:c_lviv, NULL, '1950-06-01'), 'none') || '/' || t_progress(:x_u11, 'UA', 24) || '/' || c_ground(:x_u11, 24), 'none/1 of 1/UA:counted');
-- Each runs in a transaction it rolls back (settle_now settles inside it), so nothing outlives the case. Fixture ids:
-- Wikidata Q94000NN, World Heritage 94NN, source 9401, the travellers 00000000-0000-4000-8000-0000009400NN; real names
-- label the cases, and every point and box is a fixture stand-in. Placement is read in the release readers read, the
-- fixture's 2022 canon (the mirror was withdrawn when it landed), whose regions are its countries and a few areas, each
-- named by its key.


-- a place's offered pairs in a view, as region:cause
CREATE OR REPLACE FUNCTION t_placement_pairs(p int, v int) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(r.name || ':' || pr.cause, ',' ORDER BY r.name, pr.cause), 'none')
    FROM place_view_regions pr JOIN regions r ON r.id = pr.region_id
   WHERE pr.place_id = p AND r.world_view_id = v AND pr.listing = 'offered' $$;
SELECT (t_left(9100, 9199, 'Q91901%') + (SELECT count(*) FROM users WHERE uuid LIKE '00000000-0000-4000-8000-0000091%') + (SELECT count(*) FROM world_views WHERE name LIKE 'catalogue%')) AS catalogue_before \gset

-- a period that ends before it starts is one named refusal (23514) wherever two dates are paired into days: France
-- entered in a Schengen area from 2010 until 2005, the fields swapped; a standing the same
BEGIN;
INSERT INTO world_views (name) VALUES ('catalogue view (fixture)') RETURNING id AS c_wv \gset
INSERT INTO regions (world_view_id, name) VALUES (:c_wv, 'Schengen area (fixture)') RETURNING id AS c_sch \gset
SELECT expect_error('regions-244 a member that leaves before it joins is refused by name', format('INSERT INTO region_members (region_id, canon_external_id, valid_from, valid_until) VALUES (%s, %L, %L, %L)', :c_sch, (SELECT min(external_id) FROM canon_regions), '2010', '2005'), '23514');
SELECT t_place(9118) AS c_st \gset
SELECT expect_error('regions-245 a standing that ends before it starts is the same refusal', format('SELECT t_say(t_cur(%s), %L, NULL, NULL, %L, %L)', :c_st, 'stood', '2010', '2005'), '23514');
ROLLBACK;
-- Fixture ids 9600-9699 (the travellers' uuids end in 96xx);
INSERT INTO users (uuid, display_name, role) VALUES
  ('00000000-0000-4000-8000-000000009601', 'view traveller over the Sound (fixture)', 'user'),
  ('00000000-0000-4000-8000-000000009602', 'view traveller at Kronborg and in Madrid (fixture)', 'user'),
  ('00000000-0000-4000-8000-000000009603', 'view visitor of Frick Madison in 2022 (fixture)', 'user'),
  ('00000000-0000-4000-8000-000000009604', 'view visitor of Frick Madison in 2025 (fixture)', 'user');
SELECT max(id) FILTER (WHERE uuid = '00000000-0000-4000-8000-000000009601') AS vw_u1, max(id) FILTER (WHERE uuid = '00000000-0000-4000-8000-000000009602') AS vw_u2,
       max(id) FILTER (WHERE uuid = '00000000-0000-4000-8000-000000009603') AS vw_u3, max(id) FILTER (WHERE uuid = '00000000-0000-4000-8000-000000009604') AS vw_u4
  FROM users \gset
-- a view of the continents: Europe holds Scandinavia (Denmark, Sweden and Norway) beside Britain, Ireland and France;
-- Asia; Spain on its own; and the fixture world's rest, a leaf of release 24 of its own
INSERT INTO world_views (name, description) VALUES ('view continents (fixture)', 'Europe with Scandinavia, Asia, Spain and the fixture world''s rest') RETURNING id AS vw_v \gset
INSERT INTO regions (world_view_id, name) VALUES (:vw_v, 'Europe (view)') RETURNING id AS vw_europe \gset
INSERT INTO regions (world_view_id, name, parent_region_id) VALUES (:vw_v, 'Scandinavia (view)', :vw_europe) RETURNING id AS vw_scand \gset
INSERT INTO regions (world_view_id, name, parent_region_id) VALUES (:vw_v, 'Denmark (view)', :vw_scand) RETURNING id AS vw_dk \gset
INSERT INTO regions (world_view_id, name, parent_region_id) VALUES (:vw_v, 'Sweden (view)', :vw_scand) RETURNING id AS vw_se \gset
INSERT INTO regions (world_view_id, name) VALUES (:vw_v, 'Asia (view)') RETURNING id AS vw_asia \gset
INSERT INTO regions (world_view_id, name) VALUES (:vw_v, 'Spain (view)') RETURNING id AS vw_es \gset
INSERT INTO regions (world_view_id, name) VALUES (:vw_v, 'The fixture world''s rest (view)') RETURNING id AS vw_rest \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES
  (:vw_dk, 'DK'), (:vw_se, 'SE'), (:vw_scand, 'NO'), (:vw_europe, 'GB'), (:vw_europe, 'IE'), (:vw_europe, 'FR'),
  (:vw_asia, 'CN'), (:vw_asia, 'IN'), (:vw_asia, 'KZ'), (:vw_es, 'ES'), (:vw_rest, 'area/rest-of-the-fixture-world');
SELECT w_outline(:vw_v);

-- the application connects as a member of tyr_app (the deployment's login role); the functions that write the derived
-- tables run as tyr_settle and are not its to call
CREATE ROLE regroup_backend NOLOGIN IN ROLE tyr_app;
GRANT regroup_backend TO SESSION_USER;
SET ROLE regroup_backend;
SELECT expect_error('regions-246 the application''s role cannot cut a brick (a child brick of any shape)', 'SELECT add_brick(NULL::bigint, NULL::int, NULL::text, NULL::smallint)', '42501');
SELECT expect_error('regions-247 nor derive a view', format('SELECT derive_view(%s)', :vw_v), '42501');
SELECT expect_error('regions-248 nor settle a place', format('SELECT settle(ARRAY[%s])', :vw_u1), '42501');
SELECT expect_error('regions-249 nor place one', 'SELECT place_places(ARRAY[1], ARRAY[current_release()], ''{}''::int[], ''{}''::int[])', '42501');
BEGIN;
SELECT expect('regions-250 but it draws a release''s shapes, a job''s entry point the dump worker runs as the application''s role', (build_canon_shapes(current_release()) > 0)::text, 'true');
ROLLBACK;
SELECT expect_error('regions-251 nor write a derived table: the grant refuses it', format('INSERT INTO region_canon (region_id, canon_region_id, whole) VALUES (%s, %s, true)', :vw_asia, crid('DK')), '42501');
CREATE TEMP TABLE regroup_bait (x int);
SELECT expect_error('regions-252 nor hang settle_at_commit on a table of its own, so no trigger of a session runs as tyr_settle',
  'CREATE TRIGGER regroup_bait_settle AFTER INSERT ON regroup_bait FOR EACH ROW EXECUTE FUNCTION settle_at_commit()', '42501');
DROP TABLE regroup_bait;
RESET ROLE;
-- a curator's write, made as the application: the commit settles it through settle_at_commit, which runs as tyr_settle
BEGIN;
SET LOCAL ROLE regroup_backend;
SELECT t_place() AS vw_kronborg \gset
SELECT t_record(1, '696', :vw_kronborg) AS vw_kronborg_rec \gset
SELECT t_say(:vw_kronborg_rec, 'listed', NULL, 1, '2000');
SELECT t_say(t_cur(:vw_kronborg), 'name', 'Kronborg Castle');
SELECT t_say(t_cur(:vw_kronborg), 'location', pt(12.6216, 56.0391));
INSERT INTO visits (user_id, place_id) VALUES (:vw_u2, :vw_kronborg);
COMMIT;
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SET ROLE regroup_backend;
SELECT expect('regions-253 the application writes, its commit settles, and it reads every reader, settles at will and uses PostGIS, pg_trgm and unaccent',
  (SELECT name FROM places WHERE id = :vw_kronborg) || '/' || (SELECT string_agg(how, ',') FROM t_region_places(:vw_dk) WHERE place_id = :vw_kronborg)
  || '/' || (SELECT places >= 1 FROM view_counts(:vw_v, :vw_scand) WHERE region_id = :vw_dk AND kind_id = 1)
  || '/' || (SELECT k || ' of ' || n FROM view_paint(:vw_u2, (SELECT g.world_view_id FROM regions g WHERE g.id = :vw_dk), NULL, :vw_dk)) || '/' || (SELECT paint FROM view_paint(:vw_u2, :vw_v) WHERE region_id = :vw_dk)
  || '/' || (SELECT count(*) FROM t_canon_listing(ARRAY[crid('DK')]) WHERE place_id = :vw_kronborg) || '/' || (SELECT count(*) FROM (SELECT settle_now()) x)
  || '/' || ST_Intersects(ST_SetSRID(ST_MakePoint(12.6216, 56.0391), 4326), ST_MakeEnvelope(12, 55, 13, 57, 4326))
  || '/' || (similarity('Kronborg', 'Kronborg Castle') > 0.3) || '/' || unaccent('Helsingør'),
  'Kronborg Castle/point/true/1 of 1/visited/1/1/true/true/Helsingor');
RESET ROLE;
-- a work table is the call's own: one the session made beforehand under the name, even one handed to tyr_settle, makes
-- the call fail rather than feed it (a trigger on it would run as tyr_settle); the settle role's own, standing from an
-- earlier commit of this session, is dropped first, as a fresh session of the application's has none
BEGIN;
DROP TABLE IF EXISTS pg_temp.view_scope;
SET LOCAL ROLE regroup_backend;
CREATE TEMP TABLE view_scope (region_id int);
GRANT ALL ON view_scope TO tyr_settle;
INSERT INTO regions (world_view_id, name, parent_region_id) VALUES (:vw_v, 'Bait (view)', :vw_europe);
SELECT expect_error('regions-254 a view_scope the session made and handed to tyr_settle fails the derivation', 'SELECT settle_now()', '42501');
ROLLBACK;
BEGIN;
-- settle()'s own settle_shown stands for this session (made once a session): a fresh session of the application's has
-- none, so the case stands where one would, the owner's dropped first
DROP TABLE IF EXISTS pg_temp.settle_shown;
SET LOCAL ROLE regroup_backend;
CREATE TEMP TABLE settle_shown AS SELECT * FROM shown_claims WITH NO DATA;
SELECT t_say(t_cur(:vw_kronborg), 'name', 'Kronborg');
SELECT expect_error('regions-255 a settle_shown the session made fails the settle', 'SELECT settle_now()', '42501');
ROLLBACK;
SELECT expect('regions-256 tyr_settle reads nothing of the accounts and writes no input it does not derive; PUBLIC executes none of the model''s functions; tyr_settle analyzes what it writes in bulk; the tile server''s role draws the tiles and reads and writes nothing else',
  has_table_privilege('tyr_settle', 'users', 'SELECT') || '/' || has_table_privilege('tyr_settle', 'users', 'UPDATE') || '/' || has_table_privilege('tyr_settle', 'refresh_tokens', 'DELETE')
  || '/' || has_table_privilege('tyr_settle', 'region_members', 'INSERT') || '/' || has_column_privilege('tyr_settle', 'regions', 'name', 'UPDATE')
  || '/' || (has_function_privilege('public', 'settle(int[], int[])', 'EXECUTE') OR has_function_privilege('public', 'region_place_kinds(int, int4range)', 'EXECUTE') OR has_function_privilege('public', 'today_day()', 'EXECUTE'))
  || '/' || has_table_privilege('tyr_settle', 'places', 'MAINTAIN') || '/' || has_table_privilege('tyr_settle', 'claim_versions', 'MAINTAIN')
  || '/' || (SELECT bool_and(has_function_privilege('tyr_tiles', p.oid, 'EXECUTE')) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'tile\_%')
  || '/' || has_table_privilege('tyr_tiles', 'regions', 'SELECT') || '/' || has_table_privilege('tyr_tiles', 'regions', 'UPDATE')
  || '/' || has_table_privilege('tyr_tiles', 'users', 'SELECT') || '/' || has_function_privilege('tyr_tiles', 'settle(int[], int[])', 'EXECUTE'),
  'false/false/false/false/false/false/true/true/true/true/false/false/false');

-- the map paints a view's regions for a traveller. The Øresund Bridge stands on Zealand's and Scania's leaves,
-- Denmark's and Sweden's: a visit to it counts neither, and paints the smallest region holding both lighter
BEGIN;
SELECT t_place() AS vw_oresund \gset
SELECT t_say(t_cur(:vw_oresund), 'name', 'Øresund Bridge');
SELECT t_say(t_cur(:vw_oresund), 'line', 'LINESTRING(12.57 55.66, 13.00 55.60)');
SELECT t_say(t_cur(:vw_oresund), 'admission', 'admitted', 8);
INSERT INTO visits (user_id, place_id) VALUES (:vw_u1, :vw_oresund);
COMMIT;
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('regions-257 the Øresund Bridge paints Scandinavia lighter, and neither Denmark nor Sweden; Kronborg paints Denmark and the regions above it',
  (SELECT string_agg(g.name || ':' || p.paint, ',' ORDER BY g.name) FROM view_paint(:vw_u1, :vw_v) p JOIN regions g ON g.id = p.region_id WHERE p.paint IS NOT NULL)
  || '/' || (SELECT string_agg(g.name || ':' || p.paint || ':' || p.k || ' of ' || p.n, ',' ORDER BY g.name) FROM view_paint(:vw_u2, :vw_v) p JOIN regions g ON g.id = p.region_id WHERE p.paint IS NOT NULL),
  'Scandinavia (view):lighter/Denmark (view):visited:1 of 1,Europe (view):visited:1 of 6,Scandinavia (view):visited:1 of 3');

-- a list and its count are one predicate (offered_kinds), over a trip's days, counted by kind (a region's overall count
-- is a reader of its own, ADR-0046 d8)
SELECT expect('regions-258 every Stage 1 region of the live release lists as many places of each kind as it counts, and lists none offered in no kind',
  (WITH ls AS (SELECT crr.region_id, k.kind_id, count(DISTINCT x.place_id)::int AS places
                 FROM canon_region_releases crr CROSS JOIN LATERAL t_canon_listing(ARRAY[crr.region_id]) x CROSS JOIN LATERAL unnest(x.kinds) k(kind_id)
                WHERE crr.release_id = current_release() AND crr.parent_region_id IS NULL GROUP BY 1, 2),
        cs AS (SELECT c.region_id, c.kind_id, c.places FROM canon_region_counts() c)
   SELECT count(*) FROM ((TABLE ls EXCEPT TABLE cs) UNION ALL (TABLE cs EXCEPT TABLE ls)) d)
  || '/' || (SELECT count(*) FROM canon_region_releases crr CROSS JOIN LATERAL t_canon_listing(ARRAY[crr.region_id]) x
              WHERE crr.release_id = current_release() AND crr.parent_region_id IS NULL
                AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.place_id = x.place_id AND m.offered_days @> today_day() AND NOT m.crowded)),
  '0/0');
SELECT expect('regions-259 every open region of every view lists as many places of each kind as its count counts',
  (WITH grp AS (SELECT DISTINCT g.world_view_id, g.parent_region_id FROM regions g WHERE NOT g.ended),
        vc AS (SELECT v.region_id, v.kind_id, v.places FROM grp CROSS JOIN LATERAL view_counts(grp.world_view_id, grp.parent_region_id) v),
        ls AS (SELECT g.id AS region_id, k.kind_id, count(DISTINCT x.place_id)::int AS places FROM regions g CROSS JOIN LATERAL t_region_places(g.id) x
                CROSS JOIN LATERAL unnest(x.kinds) k(kind_id) WHERE NOT g.ended GROUP BY 1, 2)
   SELECT count(*) FROM ((TABLE vc EXCEPT TABLE ls) UNION ALL (TABLE ls EXCEPT TABLE vc)) d)::text, '0');
CREATE TEMP TABLE regroup_canon0 AS SELECT * FROM canon_region_counts();
CREATE TEMP TABLE regroup_view0 AS SELECT * FROM view_counts(:vw_v);
BEGIN;
SELECT t_place() AS vw_speyer \gset
SELECT t_record(1, '168', :vw_speyer) AS vw_speyer_rec \gset
SELECT t_say(:vw_speyer_rec, 'name', 'Speyer Cathedral');
SELECT t_say(:vw_speyer_rec, 'listed', NULL, 1, '1981');
SELECT t_say(:vw_speyer_rec, 'location', pt(8.4424, 49.3170));
SELECT t_say(t_cur(:vw_speyer), 'admission', 'admitted', 4);
COMMIT;
SELECT expect('regions-260 Speyer Cathedral, a World Heritage Site and a place of worship as Aachen''s and Cologne''s are, counts once in each of its kinds, in the canon and in a view',
  (SELECT string_agg(n.kind_id || ':' || (n.places - coalesce(o.places, 0)), ',' ORDER BY n.kind_id)
     FROM canon_region_counts() n LEFT JOIN regroup_canon0 o ON o.region_id = n.region_id AND o.kind_id = n.kind_id
    WHERE n.places IS DISTINCT FROM o.places)
  || '/' || (SELECT string_agg(n.kind_id || ':' || (n.places - coalesce(o.places, 0)), ',' ORDER BY n.kind_id)
     FROM view_counts(:vw_v) n LEFT JOIN regroup_view0 o ON o.region_id = n.region_id AND o.kind_id = n.kind_id
    WHERE n.places IS DISTINCT FROM o.places),
  '1:1,4:1/1:1,4:1');
DROP TABLE regroup_canon0, regroup_view0;
-- a trip's days. The Arch of Reunification in Pyongyang stood until January 2024 (fixture day: the 20th)
BEGIN;
SELECT t_place() AS vw_arch \gset
SELECT t_say(t_cur(:vw_arch), 'name', 'Arch of Reunification');
SELECT t_say(t_cur(:vw_arch), 'location', pt(125.7213, 38.9690));
SELECT t_say(t_cur(:vw_arch), 'stood', NULL, NULL, '2001-08-14', '2024-01-20');
SELECT t_say(t_cur(:vw_arch), 'admission', 'admitted', 6);
COMMIT;
SELECT expect('regions-261 (#2008) a trip of 10-30 January 2024 finds the Arch of Reunification and counts it; its last day alone, and today, do not',
  (SELECT count(*) FROM t_region_places(:vw_rest, int4range(d('2024-01-10'), d('2024-01-30'), '[]')) WHERE place_id = :vw_arch)
  || '/' || (SELECT count(*) FROM t_region_places(:vw_rest, int4range(d('2024-01-30'), d('2024-01-30'), '[]')) WHERE place_id = :vw_arch)
  || '/' || (SELECT count(*) FROM t_region_places(:vw_rest) WHERE place_id = :vw_arch)
  || '/' || (coalesce((SELECT places FROM view_counts(:vw_v, NULL, int4range(d('2024-01-10'), d('2024-01-30'), '[]')) WHERE region_id = :vw_rest AND kind_id = 6), 0)
             - coalesce((SELECT places FROM view_counts(:vw_v, NULL, int4range(d('2024-01-30'), d('2024-01-30'), '[]')) WHERE region_id = :vw_rest AND kind_id = 6), 0))
  || '/' || (SELECT count(*) FROM t_canon_listing(ARRAY[crid('area/rest-of-the-fixture-world')], NULL, int4range(d('2024-01-10'), d('2024-01-30'), '[]')) WHERE place_id = :vw_arch),
  '1/0/0/1/1');

-- a view's release has one home, world_views.derived_release_id, which derive_view writes from the live release (it
-- takes none), and every reader of a view's leaves reads
SELECT expect('regions-262 region_canon and region_bricks carry no release; the view''s is its row''s, the live one, and derive_view() takes none',
  (SELECT count(*) FROM information_schema.columns WHERE table_name IN ('region_canon', 'region_bricks') AND column_name LIKE '%release%')
  || '/' || ((SELECT derived_release_id FROM world_views WHERE id = :vw_v) = current_release())
  || '/' || pg_get_function_identity_arguments('derive_view'::regproc), '0/true/world_view integer, touched integer[]');
BEGIN;
SELECT t_place() AS vw_palace \gset
SELECT t_say(t_cur(:vw_palace), 'name', 'Royal Palace of Madrid');
SELECT t_say(t_cur(:vw_palace), 'location', pt(-3.7143, 40.4179));
INSERT INTO visits (user_id, place_id) VALUES (:vw_u2, :vw_palace);
COMMIT;
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT (SELECT k || ' of ' || n FROM view_paint(:vw_u2, (SELECT g.world_view_id FROM regions g WHERE g.id = :vw_es), NULL, :vw_es)) AS vw_es24, (SELECT count(*) FROM region_canon WHERE region_id = :vw_es) AS vw_es_n \gset
-- the view as derived on release 22, where Spain is one leaf (the state of a view between a publish and its
-- commit's derivation): its progress reads 22's ground, never the live release's
BEGIN;
SET LOCAL ROLE tyr_settle;
DELETE FROM region_canon WHERE region_id = :vw_es;
INSERT INTO region_canon (region_id, canon_region_id, whole) VALUES (:vw_es, crid('ES'), true);
UPDATE world_views SET derived_release_id = 22 WHERE id = :vw_v;
RESET ROLE;
SELECT expect('regions-263 a view region''s k of N reads the release its view was derived on: 1 of Spain''s leaves of 2024, 1 of 1 on 2022''s',
  :'vw_es24' || '/' || (SELECT k || ' of ' || n FROM view_paint(:vw_u2, (SELECT g.world_view_id FROM regions g WHERE g.id = :vw_es), NULL, :vw_es)), '1 of ' || :vw_es_n || '/1 of 1');
ROLLBACK;

-- the derivation clears the outline of the regions whose ground it changed and of those above them, and queues nothing:
-- a computation starts on an admin's ask (ADR-0122 d4); nothing else clears one
UPDATE regions SET parent_region_id = :vw_europe WHERE id = :vw_asia;
SELECT expect('regions-264 Asia moved under Europe: the commit clears Europe''s outline, whose ground grew, keeps Asia''s and Scandinavia''s, and queues no computation',
  (SELECT string_agg(name, ',' ORDER BY name) FROM regions WHERE world_view_id = :vw_v AND geom IS NULL)
  || '/' || (SELECT count(*) FROM geometry_computations WHERE world_view_id = :vw_v AND status IN ('queued', 'running')), 'Europe (view)/0');
SELECT expect('regions-265 the view names Europe lacking while its outline waits',
  (SELECT string_agg(r.name, ',') FROM view_regions_lacking_ground(:vw_v) x(id) JOIN regions r ON r.id = x.id), 'Europe (view)');
-- the admin asks, and the worker takes it
INSERT INTO geometry_computations (world_view_id, status, regions, started_by, started_at) VALUES (:vw_v, 'running', 1, :vw_u1, now());
SELECT w_outline(:vw_v);
SELECT expect('regions-266 once the computation wrote it, the view names nothing lacking', (SELECT count(*) FROM view_regions_lacking_ground(:vw_v))::text, '0');
UPDATE regions SET parent_region_id = NULL WHERE id = :vw_asia;
SELECT expect('regions-267 an outline cleared while the view''s computation runs is named lacking, and no row is queued beside it: the admin asks again once it ends',
  (SELECT string_agg(status, ',' ORDER BY status) FROM geometry_computations WHERE world_view_id = :vw_v AND status IN ('queued', 'running'))
  || '/' || (SELECT string_agg(name, ',') FROM regions WHERE world_view_id = :vw_v AND geom IS NULL)
  || '/' || (SELECT string_agg(r.name, ',') FROM view_regions_lacking_ground(:vw_v) x(id) JOIN regions r ON r.id = x.id), 'running/Europe (view)/Europe (view)');
UPDATE geometry_computations SET status = 'success', finished_at = now() WHERE world_view_id = :vw_v;
SELECT w_outline(:vw_v);
-- Finland, which a curator first put in Scandinavia, is ended there today; two days on, the daily job's commit clears
-- the outlines that covered it
INSERT INTO region_members (region_id, canon_external_id, valid_until) VALUES (:vw_scand, 'FI', day_label(today_day()));
SELECT w_outline(:vw_v);
SELECT today_day() AS vw_today \gset
BEGIN;
SELECT set_config('tyr.today', (DATE '1970-01-01' + :vw_today + 2)::text, true) IS NOT NULL AS vw_two_days_on \gset
SELECT mark_bounds_passed(:vw_today, :vw_today + 2) >= 1;
SELECT settle_now();
SELECT expect('regions-268 a member''s period ended: the daily job''s derivation clears Scandinavia''s and Europe''s outlines, which covered Finland, and queues no computation',
  (SELECT string_agg(name, ',' ORDER BY name) FROM regions WHERE world_view_id = :vw_v AND geom IS NULL)
  || '/' || (SELECT count(*) FROM geometry_computations WHERE world_view_id = :vw_v AND status IN ('queued', 'running')), 'Europe (view),Scandinavia (view)/0');
ROLLBACK;
-- an outline is the computation's to write and derive_view's alone to clear: the computation writing Denmark's outline
-- again leaves Scandinavia's and Europe's
UPDATE regions SET geom = ST_Multi(ST_Buffer(geom, 0)) WHERE id = :vw_dk;
SELECT expect('regions-269 writing a child''s outline clears no other: Scandinavia and Europe keep theirs, and nothing is queued',
  (SELECT count(*) FROM regions WHERE world_view_id = :vw_v AND geom IS NULL) || '/' || (SELECT count(*) FROM geometry_computations WHERE world_view_id = :vw_v AND status = 'queued'), '0/0');

-- a region's end is entered once it has come
SELECT expect_error('regions-270 an end entered ahead is refused: Artsakh''s dissolution, decreed for a day to come, closes nothing early',
  format('INSERT INTO regions (world_view_id, name, valid_until) VALUES (%s, %L, %L)', :vw_v, 'Artsakh (view)', day_label(today_day() + 100)), '23514');
INSERT INTO regions (world_view_id, name, valid_until) VALUES (:vw_v, 'Artsakh (view)', '2024-01-01') RETURNING id AS vw_artsakh \gset
SELECT expect('regions-271 once its day has come it is entered, and the region reads closed', (SELECT ended::text FROM regions WHERE id = :vw_artsakh), 'true');
DELETE FROM regions WHERE id = :vw_artsakh;
-- Fixture ids 9500-9599, releases 95-99;
-- a self-crossing ring of 600 vertices, the shape GEOS cannot clip (ST_Subdivide fails on it), south of the fixture world
CREATE OR REPLACE FUNCTION t_ring_bowtie() RETURNS geometry LANGUAGE sql IMMUTABLE AS $$
  SELECT ST_Multi(ST_SetSRID(ST_MakePolygon(ST_MakeLine(ARRAY(
    SELECT ST_MakePoint(152 + CASE WHEN i < 300 THEN i / 300.0 ELSE (600 - i) / 300.0 END::float8,
                        -58 + CASE WHEN i < 300 THEN sin(i) * 0.1 + (i % 2) ELSE 1 - (i % 2) + cos(i) * 0.1 END)
      FROM generate_series(0, 600) i) || ARRAY[ST_MakePoint(152, -58)])), 4326)) $$;

-- a provider's units are loaded as it publishes them, its own levels and keys, and the mirror reads its country units
-- (level 0) and the level below (level 1), never a name or the depth it finds. A GADM-shaped fixture (boxes in the
-- Southern Ocean, where no other unit lies): Türkiye with Istanbul one unit on both sides of the Bosporus, Belarus with
-- Minsk Region and Minsk City both named Minsk, the United States with Alabama, Gibraltar with no level 1, the Caspian
-- Sea left out
INSERT INTO countries (key, iso_code, item, name, kind) VALUES
  ('TR', 'TR', 'Q43', 'Türkiye', 'iso_entry'), ('GI', 'GI', 'Q1410', 'Gibraltar', 'iso_entry'),
  ('PT', 'PT', 'Q45', 'Portugal', 'iso_entry');
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence) VALUES (9500, 'ring provider (fixture)', 'land', 'ring', md5('ring'), '2026-11-23', 'fixture');
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2)
SELECT id, par, nm, 9500, k, lv, g IS NULL, g, CASE WHEN g IS NOT NULL THEN geo_area_km2(g) END FROM (VALUES
  (9501, NULL::int, 'Türkiye', 'TUR', 0, NULL::geometry),
  (9502, 9501, 'Istanbul', 'TUR.40_1', 1, ST_Multi(ST_Union(box(140.0, -58.0, 141.0, -57.0), box(141.5, -58.0, 142.5, -57.0)))),
  (9503, 9501, 'Ankara', 'TUR.6_1', 1, box(142.5, -58.0, 143.5, -57.0)),
  (9504, NULL, 'Belarus', 'BLR', 0, NULL), (9505, 9504, 'Minsk', 'BLR.5_1', 1, box(145.0, -58.0, 146.0, -57.0)),
  (9506, 9504, 'Minsk', 'BLR.7_1', 1, box(146.0, -58.0, 147.0, -57.0)),
  (9507, NULL, 'United States', 'USA', 0, NULL), (9508, 9507, 'Alabama', 'USA.1_1', 1, box(148.0, -58.0, 149.0, -57.0)),
  (9509, NULL, 'Gibraltar', 'GIB', 0, box(150.0, -58.0, 150.1, -57.9)),
  (9510, NULL, 'Caspian Sea', 'XCA', 0, box(151.0, -58.0, 151.9, -57.0))) v(id, par, nm, k, lv, g);
SELECT expect('regions-272 the provider''s leaves are bricks, Istanbul one of them on both sides', seed_bricks()::text, '7');
SELECT expect_error('regions-273 a unit with a parent is never at its provider''s level 0', format('INSERT INTO administrative_divisions (parent_id, name, provider_id, provider_key, provider_level) VALUES (9501, %L, 9500, %L, 0)', 'Fixture', 'TUR.99_1'), '23514');
-- the loader's statements: a region per country unit and the country it reads it as under its own point of view
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (95, 'ring mirror', 'provisional', '2021-01-01', pov('gadm'));
INSERT INTO canon_release_editions (release_id, provider_id, pin, left_out) VALUES (95, 9500, md5('ring'), '{XCA}');
INSERT INTO canon_regions (external_id) VALUES ('mirror:TUR'), ('mirror:BLR'), ('mirror:GIB'), ('ring/europe') ON CONFLICT (external_id) DO NOTHING;
INSERT INTO attributions (release_id, pov_id, region_id, country_id)
SELECT 95, pov('gadm'), crid(r), ccid(c) FROM (VALUES ('mirror:TUR', 'TR'), ('mirror:BLR', 'BY'), ('mirror:USA', 'US'), ('mirror:GIB', 'GI')) v(r, c);
INSERT INTO attributions (release_id, pov_id, region_id, country_id) VALUES (95, pov('gadm'), crid('ring/europe'), ccid('TR'));
SELECT expect_error('regions-274 a statement on no country unit (a continent) stops the mirror before it writes', 'SELECT mirror_provider(95::smallint)', '23514');
DELETE FROM attributions WHERE release_id = 95 AND region_id = crid('ring/europe');
BEGIN;
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level) VALUES (9511, 9502, 'Fixture', 9500, 'TUR.40.1.1_1', 3);
SELECT expect_error('regions-275 a unit not one level under its parent stops the mirror', 'SELECT mirror_provider(95::smallint)', '23514');
ROLLBACK;
-- a session's own table under a work table's name is never read: the derivation refuses a work table another role made
-- (own_work_tables) and stops. The settle role's own derive_wk, standing from an earlier derivation of this session, is
-- dropped first, inside the transaction the case rolls back
BEGIN;
DROP TABLE IF EXISTS pg_temp.derive_wk;
CREATE TEMP TABLE derive_wk (brick_id bigint, region_id int, rule_id int, piece_id int);
INSERT INTO derive_wk VALUES (1, 1, NULL, NULL);
SELECT expect_error('regions-276 a session''s own derive_wk stops the derivation, which never reads it', 'SELECT derive_release(95::smallint)', '42501');
ROLLBACK;
SELECT mirror_provider(95::smallint) AS ring_mirror \gset
SELECT derive_release(95::smallint) > 0;
SELECT expect('regions-277 the mirror: a Stage 1 region per country unit not left out, named as the provider names it, and a Stage 2 one per level-1 unit by its key: Istanbul one region of one brick, the two Minsks two',
  :ring_mirror || '/' || (SELECT string_agg(name, ',' ORDER BY name) FROM canon_region_releases WHERE release_id = 95 AND stage = 1)
  || '/' || (SELECT string_agg(cr.external_id || ':' || crr.name || ':' || (SELECT count(*) FROM canon_region_bricks c WHERE c.release_id = 95 AND c.region_id = crr.region_id), ',' ORDER BY cr.external_id)
               FROM canon_region_releases crr JOIN canon_regions cr ON cr.id = crr.region_id WHERE crr.release_id = 95 AND crr.stage = 2),
  '9/Belarus,Gibraltar,Türkiye,United States/mirror:BLR.5_1:Minsk:1,mirror:BLR.7_1:Minsk:1,mirror:TUR.40_1:Istanbul:1,mirror:TUR.6_1:Ankara:1,mirror:USA.1_1:Alabama:1');
SELECT expect('regions-278 Alabama''s country reads United States, never a name of its level 1; Gibraltar, with no level 1, is its own leaf; every leaf its country unit''s country under the provider''s view',
  (SELECT p.name FROM canon_region_releases c JOIN canon_region_releases p ON p.release_id = 95 AND p.region_id = c.parent_region_id WHERE c.release_id = 95 AND c.region_id = crid('mirror:USA.1_1'))
  || '/' || (SELECT string_agg(cr.external_id, ',') FROM country_leaves(ccid('GI'), 95::smallint, pov('gadm'), d('2021-06-01')) l JOIN canon_regions cr ON cr.id = l.region_id)
  || '/' || (SELECT string_agg(c.key || ':' || (SELECT count(*) FROM country_leaves(c.id, 95::smallint, pov('gadm'), d('2021-06-01'))), ',' ORDER BY c.key) FROM countries c WHERE c.key IN ('BY', 'GI', 'TR', 'US')),
  'United States/mirror:GIB/BY:2,GI:1,TR:2,US:1');
SELECT expect('regions-279 no table, column, function or argument of the model names GADM; the mirror takes the release alone',
  (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND (table_name ~* 'gadm' OR column_name ~* 'gadm'))
  + (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public'
       AND (p.proname ~* 'gadm' OR array_to_string(p.proargnames, ',') ~* 'gadm'))
  || '/' || (SELECT pg_get_function_identity_arguments(oid) FROM pg_proc WHERE proname = 'mirror_provider'),
  '0/rel smallint');
SELECT expect('regions-280 the derivation''s and the drawing''s work tables are the settle role''s, made once a session and emptied by its commit',
  (SELECT string_agg(c.relname || ':' || pg_get_userbyid(c.relowner) || ':' || pg_relation_size(c.oid), ',' ORDER BY c.relname)
     FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema()
      AND c.relname IN ('derive_wk', 'derive_held', 'derive_cut', 'derive_shared', 'canon_outlines')),
  'canon_outlines:tyr_settle:0,derive_cut:tyr_settle:0,derive_held:tyr_settle:0,derive_shared:tyr_settle:0,derive_wk:tyr_settle:0');

-- a brick whose cut fails keeps its shape as its one piece, and the load goes on (ADR-0054 d3)
SELECT expect_error('regions-281 GEOS cannot cut the self-crossing ring', 'SELECT count(*) FROM ST_Subdivide(t_ring_bowtie(), 256)', 'XX000');
SELECT expect('regions-282 its pieces are its whole shape, one piece', (SELECT count(*) || ':' || bool_and(ST_Equals(s, t_ring_bowtie())) FROM brick_pieces_of(t_ring_bowtie()) s), '1:true');
SELECT expect('regions-283 every writer of brick pieces cuts through it, and none calls the cut itself',
  (SELECT string_agg(p.proname || ':' || (pg_get_functiondef(p.oid) ~ 'brick_pieces_of') || ':' || (pg_get_functiondef(p.oid) ~* 'ST_Subdivide'), ',' ORDER BY p.proname)
     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prokind IN ('f', 'p') AND pg_get_functiondef(p.oid) ~* 'INSERT INTO brick_pieces'),
  'add_brick:true:false,add_cut_bricks:true:false,seed_bricks:true:false');

-- a staged probe release (96) of the fixture provider: a region per country, and Istanbul's European side its own
-- area taken from Türkiye (an OpenStreetMap-drawn outline, its licence the only word of its terms); D039's editions
INSERT INTO own_geometries (id, key, sha256, shape, geom, whose_line, licence) VALUES
  (9501, 'ring-istanbul-europe', 'v1', 'area', box(140.0, -58.0, 141.0, -57.0), 'a probe (shape)', 'ODbL 1.0'),
  (9502, 'ring-line-across-ankara', 'v1', 'line', ST_GeomFromText('LINESTRING(143.0 -58.5, 143.0 -56.5)', 4326), 'a probe (shape)', 'public domain');
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id, rules_version, registry_editions)
VALUES (96, 'ring probe', 'release', '2035-12-31', pov('canon'), 'docs/spec.md 0.4.0-draft (D038-D061)',
        '{"ISO 3166-1": "iso-codes 4.20.1", "Natural Earth": "v5.1.2"}');
INSERT INTO canon_release_editions (release_id, provider_id, pin, left_out) VALUES (96, 9500, md5('ring'), '{XCA}');
SELECT c_in(96, 'ring/TR'), c_in(96, 'ring/BY'), c_in(96, 'ring/GI'), c_in(96, 'ring/US');
INSERT INTO canon_rules (release_id, region_id, division_id, role) VALUES
  (96, crid('ring/TR'), 9501, 'include'), (96, crid('ring/BY'), 9504, 'include'), (96, crid('ring/GI'), 9509, 'include'), (96, crid('ring/US'), 9507, 'include');
SELECT c_own(96, 'ring/istanbul-europe', 'ring-istanbul-europe@v1', '{ring/TR}');
SELECT count(c_attr(96, 'canon', a, c)) FROM (VALUES ('ring/TR', 'TR'), ('ring/istanbul-europe', 'TR'), ('ring/BY', 'BY'), ('ring/GI', 'GI'), ('ring/US', 'US')) t(a, c);
SELECT derive_release(96::smallint) > 0;
SELECT expect('regions-284 a release names the edition of its rules and of each reference list, as its manifest states them (D039)',
  (SELECT rules_version || ' | ' || (registry_editions ->> 'ISO 3166-1') FROM canon_releases WHERE id = 96), 'docs/spec.md 0.4.0-draft (D038-D061) | iso-codes 4.20.1');
SELECT expect_error('regions-285 the editions are a map of list to edition', 'UPDATE canon_releases SET registry_editions = ''["iso-codes"]'' WHERE id = 96', '23514');

-- the writers of bricks take no shape; they compute each from the stated geometries that name it
SELECT expect('regions-286 add_brick and add_cut_bricks take no geometry and no unit: no caller makes a brick of a shape nothing states',
  (SELECT count(*) FROM pg_proc WHERE proname IN ('add_brick', 'add_cut_bricks') AND ('geometry'::regtype = ANY (proargtypes::oid[]) OR 'p_division' = ANY (proargnames)))::text, '0');
SELECT expect('regions-287 the derivation''s cut of Istanbul by its European side is the parent''s inside of it, and the rest the Asian side',
  (SELECT string_agg(b.cut_side || coalesce(':' || b.cut_part, '') || ':' || ST_Equals(b.geom, CASE b.cut_side WHEN 'in' THEN box(140.0, -58.0, 141.0, -57.0) ELSE box(141.5, -58.0, 142.5, -57.0) END), ',' ORDER BY b.cut_side)
     FROM bricks b WHERE b.cut_by = 9501),
  'in:true,out:1:true');
SELECT expect('regions-288 a cut that leaves no land on a side makes no brick there (Ankara by the European side has no inside)',
  (SELECT count(*) FROM add_cut_bricks((SELECT id FROM bricks WHERE division_id = 9503 AND parent_brick_id IS NULL), 9501, NULL, 96::smallint, 'in')) || '/'
  || (SELECT count(*) FROM bricks WHERE parent_brick_id = (SELECT id FROM bricks WHERE division_id = 9503 AND parent_brick_id IS NULL) AND cut_by = 9501), '0/0');
SELECT expect_error('regions-289 a line cuts left and right, never in or out',
  format('SELECT add_cut_bricks(%s, 9502, NULL, 96::smallint)', (SELECT id FROM bricks WHERE division_id = 9503 AND parent_brick_id IS NULL)), '23514');
SELECT expect_error('regions-290 a brick with no parent is an own area''s land, never a line''s or a unit''s', 'SELECT add_brick(NULL, 9502, NULL, 96::smallint)', '23514');

-- an own geometry a release cut from is written once
SELECT expect_error('regions-291 its shape is never rewritten in place', 'UPDATE own_geometries SET geom = ST_Multi(ST_MakeEnvelope(140.0, -58.0, 140.5, -57.0, 4326)) WHERE id = 9501', '23514');
SELECT expect_error('regions-292 nor its terms', 'UPDATE own_geometries SET licence = ''public domain'' WHERE id = 9501', '23514');

-- a credit is read from the licence by one rule (ADR-0059 d3)
SELECT expect('regions-293 the probe''s map credits its provider and the OpenStreetMap outline, whose file states only its licence',
  (SELECT string_agg(credit, ' | ' ORDER BY credit COLLATE "C") FROM release_credits(96::smallint)), 'ring provider (fixture) | © OpenStreetMap contributors');
SELECT expect('regions-294 the rule over the draft''s licences: CC BY-IGO credits its publisher, public domain and US government work nothing; a licence of several parts credits each part that asks one, and where the file names fewer holders than parts none is paired, each an input whose holder the file does not state, never by the publisher of another part; and no column holds a credit',
  coalesce(licence_credit('CC BY-IGO (both inputs, per HDX license_title)', 'UN OCHA'), '-') || ' | ' || coalesce(licence_credit('US government work; CC BY-IGO', 'HIU'), '-') || ' | '
  || coalesce(licence_credit('US government work, not subject to US copyright (17 U.S.C. § 105)', 'HIU'), '-') || ' | ' || coalesce(licence_credit('public domain', 'Natural Earth'), '-') || ' | '
  || coalesce(licence_credit('ODbL 1.0; US government work', 'OSM'), '-') || ' | '
  || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN ('own_geometries', 'division_providers') AND column_name = 'credit'),
  'UN OCHA (CC BY-IGO) | an input under CC BY-IGO, holder not stated | - | - | © OpenStreetMap contributors | 0');
SELECT expect('regions-295 the rule reads a licence in its long form, as geoBoundaries'' metadata spells it: the Open Database License, or a source that names OpenStreetMap, credits OpenStreetMap''s contributors; a Creative Commons attribution licence credits its source with it',
  licence_credit('Open Data Commons Open Database License 1.0', 'OpenStreetMap, Wambacher') || ' | ' || licence_credit('Creative Commons Attribution-ShareAlike 2.0', 'OpenStreetMap, Wambacher')
  || ' | ' || licence_credit('Creative Commons Attribution 4.0 International', 'Ministry of Land, Infrastructure, Transport and Tourism'),
  '© OpenStreetMap contributors | © OpenStreetMap contributors | Ministry of Land, Infrastructure, Transport and Tourism (Creative Commons Attribution 4.0 International)');

-- a release edited after its derivation is not published on the old bricks (Ireland's rule made an exclude, here the
-- United States')
SELECT expect('regions-296 derived, the probe has no problem', t_problems(96), 'none');
UPDATE canon_rules SET role = 'exclude' WHERE release_id = 96 AND region_id = crid('ring/US');
SELECT expect('regions-297 a rule changed after the derivation: the bricks still follow the include, and the release says its derivation is older',
  t_problems(96) || '/' || (SELECT count(*) FROM canon_region_bricks WHERE release_id = 96 AND region_id = crid('ring/US')),
  'derivation older than what it states: ring probe/1');
BEGIN;
SELECT build_canon_shapes(96::smallint) > 0;
SELECT expect_error('regions-298 and, drawn, it does not go live', 'UPDATE canon_releases SET state = ''live'' WHERE id = 96', '23514');
ROLLBACK;
SELECT expect_error('regions-299 a session cannot mark it derived', 'UPDATE canon_releases SET derived = true WHERE id = 96', '23514');
SELECT derive_release(96::smallint) >= 0;
SELECT expect('regions-300 derived again, the exclude holds: its region has no ground and its unit is in no region', t_problems(96), 'region with no ground: ring/US; unit in no region: USA.1_1');
UPDATE canon_rules SET role = 'include' WHERE release_id = 96 AND region_id = crid('ring/US');
SELECT derive_release(96::smallint) > 0;

-- only a staged release is published
SELECT expect_error('regions-301 a live release is never staged again', 'UPDATE canon_releases SET state = ''staged'' WHERE id = 22', '23514');
SELECT expect_error('regions-302 and a session never withdraws one: the release that replaces it going live does, in its commit', 'UPDATE canon_releases SET state = ''withdrawn'' WHERE id = 22', '23514');

-- a lessee is a country of the registry, with the year its lease ends
SELECT expect_error('regions-303 a lease''s end with no lessee is refused', format('UPDATE canon_region_releases SET lease_until = %L WHERE release_id = 96 AND region_id = %s', '2050', crid('ring/GI')), '23514');
SELECT expect('regions-304 no free text names a holder: the lessee is a country',
  (SELECT string_agg(column_name || ':' || data_type, ',' ORDER BY column_name) FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'canon_region_releases' AND column_name IN ('holder', 'lessee_id', 'lease_until')), 'lease_until:text,lessee_id:smallint');

-- a release goes live drawn
SELECT expect_error('regions-305 derived and with no problem, the probe still does not go live before its shapes are drawn', 'UPDATE canon_releases SET state = ''live'' WHERE id = 96', '23514');
BEGIN;
SELECT build_canon_shapes(96::smallint) > 0;
SET CONSTRAINTS release_goes_live IMMEDIATE;
UPDATE canon_releases SET state = 'live' WHERE id = 96;
SELECT t_views_due() >= 0 AS views_derived \gset
SELECT expect('regions-306 drawn, it goes live', (SELECT state FROM canon_releases WHERE id = 96), 'live');
SELECT expect_error('regions-307 a live release keeps the editions it states', 'UPDATE canon_releases SET rules_version = ''docs/spec.md 0.5.0'' WHERE id = 96', '23514');
ROLLBACK;

-- what the tables refuse of what the loader writes from the release's files
SELECT expect_error('regions-308 the registry keys a de facto state x-<slug>: the loader writes the draft''s bare slug (abkhazia) as x-abkhazia, and a bare slug is no key', 'INSERT INTO countries (key, name, kind) VALUES (''abkhazia'', ''Abkhazia'', ''de_facto_state'')', '23514');
SELECT expect_error('regions-309 a region with no country states its reason', format('INSERT INTO attributions (release_id, pov_id, region_id) VALUES (96, %s, %s)', pov('IN'), crid('ring/GI')), '23514');
SELECT expect('regions-310 an attribution states a country or a reason for none, and nothing else: why is its region''s basis and its point of view''s source',
  (SELECT string_agg(column_name, ',' ORDER BY column_name) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'attributions'),
  'country_id,no_country_basis,pov_id,region_id,release_id');

-- the mirror's re-key keeps no ledger; an inexact match is a question in the queue
BEGIN;
UPDATE region_members SET canon_external_id = 'DK' WHERE canon_external_id = 'mirror:DNK.1_1';
SELECT expect('regions-312 a member re-pointed by its view''s editor is asked no more',
  (SELECT count(*) FROM queue qu JOIN questions q ON q.id = qu.question_id WHERE qu.ask = 'member' AND q.canon_region_id = crid('mirror:DNK.1_1'))::text, '0');
ROLLBACK;

-- given no point of view, every country reader reads the neutral one: Denmark's leaves are one answer
SELECT expect('regions-313 Denmark under no point of view: its leaves, the map''s colours, its own row, "k of N" and its list agree',
  (SELECT count(*) FROM country_leaves(ccid('DK'), 24::smallint, NULL))
  || '/' || (SELECT count(*) FROM attributions_on(24::smallint) x JOIN release_leaves(24::smallint) l ON l.region_id = x.region_id WHERE x.country_id = ccid('DK'))
  || '/' || (SELECT string_agg(c.key, ',') FROM region_countries(24::smallint, crid('DK'), NULL) x JOIN countries c ON c.id = x.country_id)
  || '/' || (SELECT n FROM t_progress_in(:cu0, 'DK', 24::smallint))
  || '/' || ((SELECT count(*) FROM country_places('DK', 24::smallint)) = (SELECT count(*) FROM country_places('DK', 24::smallint, pov('canon')))),
  '1/1/DK/1/true');

-- a claim that is no region counts where its ground lies, under every view, and its line names its holder and its
-- claimant; its land is hatched under the claimant's view where it has an outline. A fixture Olivenza on Spain's ground
-- (the fixture's Andalusia box: it has no Extremadura)
INSERT INTO points_of_view (key, kind, party_country_id, source) VALUES ('PT', 'party', ccid('PT'), 'Natural Earth POV');
BEGIN;
SELECT t_place() AS ring_oli \gset
SELECT t_record(14, 'place/olivenza-ring', :ring_oli) AS ring_oli_rec \gset
SELECT t_say(:ring_oli_rec, 'name', 'Olivenza and Táliga (fixture)');
SELECT t_say(:ring_oli_rec, 'type', 'paper_claim', 10);
SELECT t_say(:ring_oli_rec, 'location', pt(-4.0, 37.5));
SELECT t_say(:ring_oli_rec, 'claimed_by', 'PT', NULL, '1815', skey => 'PT');
SELECT settle_now();
SELECT expect('regions-314 Olivenza counts in Spain''s region under the canon''s view and Portugal''s alike, and its line is "held by Spain, claimed by Portugal"',
  (SELECT string_agg(c.key, ',') FROM place_countries(ARRAY[:ring_oli], pov('canon')) x JOIN countries c ON c.id = x.country_id) || '|'
  || (SELECT string_agg(c.key, ',') FROM place_countries(ARRAY[:ring_oli], pov('PT')) x JOIN countries c ON c.id = x.country_id) || '|'
  || (SELECT string_agg(l.role || ':' || c.key, ',' ORDER BY l.role DESC, c.key) FROM claim_line(:ring_oli) l JOIN countries c ON c.id = l.country_id),
  'ES|ES|holder:ES,claimant:PT');
SELECT expect('regions-315 with no outline it is listed, never hatched', (SELECT count(*) FROM claim_hatches(pov('PT')) WHERE place_id = :ring_oli)::text, '0');
SELECT t_say(:ring_oli_rec, 'outline', ST_AsText(ST_MakeEnvelope(-4.1, 37.4, -3.9, 37.6, 4326)));
SELECT settle_now();
SELECT expect('regions-316 with its outline it is hatched under Portugal''s view, and under no other',
  (SELECT count(*) FROM claim_hatches(pov('PT')) WHERE place_id = :ring_oli) || '/' || (SELECT count(*) FROM claim_hatches(pov('canon')) WHERE place_id = :ring_oli)
  || '/' || (SELECT count(*) FROM claim_hatches(pov('MA')) WHERE place_id = :ring_oli), '1/0/0');
ROLLBACK;
SELECT expect('regions-317 a marker of the release is no special place: Hans Island has no record of Border curiosities, and its line names the two countries the 2022 line gives it, and no claimant',
  (SELECT count(*) FROM memberships WHERE place_id = :c_sp_hans AND kind_id = 10) || '/'
  || (SELECT string_agg(l.role || ':' || c.key, ',' ORDER BY l.role DESC, c.key) FROM claim_line(:c_sp_hans) l JOIN countries c ON c.id = l.country_id),
  '0/holder:CA,holder:GL');
SELECT expect('regions-318 a region''s line: Kosovo, held by Kosovo, claimed by Serbia (Serbia''s view)',
  (SELECT string_agg(l.role || ':' || c.key, ',' ORDER BY l.role DESC, c.key) FROM claim_line(NULL, crid('area/kosovo'), 24::smallint) l JOIN countries c ON c.id = l.country_id),
  'holder:XK,claimant:RS');

-- the part's own rows
DELETE FROM canon_releases WHERE id IN (95, 96);
CREATE TEMP TABLE ring_bricks AS
  WITH RECURSIVE x(id) AS (SELECT id FROM bricks WHERE cut_by IN (9501, 9502) OR own_geometry_id IN (9501, 9502)
                                                     OR division_id IN (SELECT id FROM administrative_divisions WHERE provider_id = 9500)
                           UNION SELECT b.id FROM bricks b JOIN x ON b.parent_brick_id = x.id)
  SELECT id FROM x;
GRANT SELECT ON ring_bricks TO tyr_settle;
BEGIN;
SET LOCAL ROLE tyr_settle; -- derived rows go as their writer's role
DELETE FROM place_bricks WHERE brick_id IN (SELECT id FROM ring_bricks);
DELETE FROM region_bricks WHERE brick_id IN (SELECT id FROM ring_bricks);
DELETE FROM bricks WHERE id IN (SELECT id FROM ring_bricks);
RESET ROLE;
COMMIT;
DELETE FROM own_geometries WHERE id IN (9501, 9502);
DELETE FROM administrative_divisions WHERE provider_id = 9500;
DELETE FROM division_providers WHERE id = 9500;
DELETE FROM canon_regions WHERE external_id LIKE 'ring/%' OR external_id IN ('mirror:TUR', 'mirror:TUR.40_1', 'mirror:TUR.6_1', 'mirror:BLR.5_1', 'mirror:BLR.7_1', 'mirror:GIB');
DELETE FROM points_of_view WHERE key = 'PT';
DELETE FROM countries WHERE key IN ('TR', 'GI', 'PT');
DROP FUNCTION t_ring_bowtie();
SELECT expect('regions-319 the part leaves nothing behind',
  ((SELECT count(*) FROM canon_releases WHERE id BETWEEN 95 AND 99) + (SELECT count(*) FROM own_geometries WHERE id BETWEEN 9500 AND 9599)
   + (SELECT count(*) FROM administrative_divisions WHERE id BETWEEN 9500 AND 9599) + (SELECT count(*) FROM division_providers WHERE id BETWEEN 9500 AND 9599)
   + (SELECT count(*) FROM canon_regions WHERE external_id LIKE 'ring/%' OR external_id IN ('mirror:TUR', 'mirror:GIB'))
   + (SELECT count(*) FROM countries WHERE key IN ('TR', 'GI', 'PT')))::text, '0');
-- Three homes the milestone owes, and the replica check's: an itinerary's stops in their order, the series-candidate
-- check, two sources' outlines a curator chooses between, and a replica candidate. Fixture places 9950-9996, items
-- Q99500nn, OpenStreetMap ways 99500nn, World Heritage ids 9970-9972. Every case rolls back.
SELECT t_left(9950, 9996, 'Q99500%') AS series_before \gset
