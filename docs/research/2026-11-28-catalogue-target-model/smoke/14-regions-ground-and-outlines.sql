-- smoke/14-regions-ground-and-outlines.sql: The substrate, the canon, its points of view and the views (model.sql § 5
-- and § 13), a traveller's ground and the outlines: the region side of ticks and counts, a release with a second
-- source's unit, the cuts of a lease and of the ground between two providers' lines, replica mode, and what a write
-- clears of a view's outline.
-- It runs under the canon's releases. Its cases that run under the provider's mirror are in smoke/04-regions.sql.
-- It holds ADR-0040, ADR-0122, ADR-0219, ADR-0225; the canon's D040, D062, D064, D069, D074, D075, R060.
-- Cases regions-354 to regions-402, regions-404 to regions-420, regions-591, regions-592, regions-620 to regions-622.
-- It needs from earlier files:
--   smoke/14-regions-first-release.sql: the helpers c_attr, c_copy_release, c_cty, c_ground, c_in, c_own, c_piece,
--     c_rg, c_rprog, c_rules, c_trips, c_units, c_user, c_visit; the variables :c_firenze, :c_kazan, :c_lviv, :c_siena,
--     :c_wv_prov, :cu0, :cu11
--   smoke/14-regions-later-releases.sql: the variable :cu_crim13
-- and smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- The region side of a traveller's ground and counts (STG). Every case runs in one transaction rolled back at the end:
-- the fixture's 2025 release, staged, then published over 2024, gives Russia its oblasts (Stage 2 under its Stage 1
-- region), France its thirteen regions and Clipperton a region of its own, Crimea two Stage 2 regions attributed under
-- each view as the canon's draft attributes Crimea, a closed town inside Russia, Clipperton and the Coral Sea Islands
-- expedition regions at Stage 1 with no children, and Antarctica an expedition region; a 2023 release is staged and
-- never published.
BEGIN;
CREATE OR REPLACE FUNCTION stg_lines(u int, ckey text, rel int, p text DEFAULT NULL) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT string_agg(x.access || ' ' || x.k || ' of ' || x.n, ', ' ORDER BY x.o)
    FROM t_progress_in(u, ckey, rel::smallint, pov(p)) WITH ORDINALITY x(access, k, n, o) $$;
CREATE OR REPLACE FUNCTION stg_rlines(u int, region int) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT string_agg(coalesce(x.access, '-') || ' ' || x.k || ' of ' || x.n, ', ' ORDER BY x.o)
    FROM view_paint(u, (SELECT g.world_view_id FROM regions g WHERE g.id = region), NULL, region) WITH ORDINALITY x(region_id, paint, access, k, n, o) $$;
SELECT c_user('staged Firenze') AS stg_u1, c_user('staged Kazan today') AS stg_u2, c_user('staged Kazan 2024') AS stg_u3,
       c_user('staged Russia ticked') AS stg_u4, c_user('staged Russia as a country, Ukraine''s view') AS stg_u5,
       c_user('staged closed zone') AS stg_u6, c_user('staged Cairns') AS stg_u7, c_user('staged Cairns and Willis Island') AS stg_u8,
       c_user('staged Willis Island') AS stg_u9, c_user('staged Australia as a country') AS stg_u10, c_user('staged Antarctica') AS stg_u11,
       c_user('staged three regions of France') AS stg_u12, c_user('staged three regions of France and Clipperton') AS stg_u13 \gset

-- a tick on a view's region below the counting layer paints that region, and only where the ground it holds lies
INSERT INTO visits (user_id, region_key_id) VALUES (:stg_u1, t_view_key(:c_firenze));
SELECT expect('regions-354 a tick on Firenze, a province below the leaf Tuscany, paints Firenze 1 of 1 in its own view and leaves Siena unpainted, 0 of 1; Firenze''s own k of N reads 1 of 1',
  (SELECT string_agg(g.name || ':' || coalesce(p.paint, 'unpainted') || ':' || p.k || ' of ' || p.n, ',' ORDER BY g.name)
     FROM view_paint(:stg_u1, :c_wv_prov) p JOIN regions g ON g.id = p.region_id WHERE g.id IN (:c_firenze, :c_siena))
  || '/' || c_rprog(:stg_u1, :c_firenze),
  'Firenze:visited:1 of 1,Siena:unpainted:0 of 1/1 of 1');
-- a view derived again moves the ground of the regions its travellers ticked: Siena's unit added to Firenze marks the
-- traveller who ticked Firenze at the commit's settle, and the background pass derives them in step
SAVEPOINT stg_member;
SELECT c_user('staged Siena') AS stg_siena_u \gset
INSERT INTO visits (user_id, region_key_id) VALUES (:stg_siena_u, t_view_key(:c_siena));
SELECT t_settle_travellers(100000) >= 0 AS pass_before \gset
INSERT INTO region_members (region_id, provider_id, provider_key) VALUES (:c_firenze, 1, 'ITA.x-toscana.SI');
SELECT settle_now();
SELECT traveller_marked(:stg_u1)::text AS stg_marked, traveller_marked(:stg_siena_u)::text AS stg_siena_marked \gset
SELECT expect('regions-591 the save marks the holders of the regions whose ground moved alone: Siena, which kept its ground, leaves its traveller unmarked',
  :'stg_marked' || '/' || :'stg_siena_marked', 'true/false');
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('regions-403 a unit added to Firenze marks the traveller who ticked it, and the background pass derives them in step',
  :'stg_marked' || '/' || traveller_marked(:stg_u1) || '/' || (SELECT count(*) FROM traveller_drift(:stg_u1)), 'true/false/0');
ROLLBACK TO SAVEPOINT stg_member;

-- a past release's map reads that release's own day, never today
SELECT expect('regions-355 a trip to Crimea in 2013 read on the 2022 map: the 2013 release gives Ukraine and 2022 Russia under the canon''s view, so the region is closed there; under Ukraine''s view nothing changed and it counts',
  c_ground(:cu_crim13, 22) || '/' || (SELECT string_agg(coalesce(cr.external_id, '-') || ':' || g.state, ',') FROM t_ground_in(:cu_crim13, 22::smallint, pov('UA')) g LEFT JOIN canon_regions cr ON cr.id = g.region_id),
  'area/crimea:closed/area/crimea:counted');
-- a whole derivation replaces the traveller's rows: the trip's dates taken away by one statement over two travellers'
-- trips (which marks them rather than deriving either) leave no point of view's exception of that trip behind
SAVEPOINT stg_whole;
SELECT count(*) AS stg_pov_before FROM traveller_ground_pov WHERE user_id = :cu_crim13 \gset
SELECT c_user('staged a second dated trip') AS stg_u16 \gset
SELECT c_visit(:stg_u16, :c_lviv, '2019-06-01') AS stg_v16 \gset
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
DELETE FROM visit_trips t USING visits v WHERE v.id = t.visit_id AND v.user_id IN (:cu_crim13, :stg_u16);
SELECT traveller_marked(:cu_crim13)::text AS stg_whole_marked \gset
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('regions-487 a trip''s dates taken away by a statement over two travellers mark them, and the whole derivation leaves none of the trip''s exceptions of a point of view behind',
  (:stg_pov_before > 0)::text || '/' || :'stg_whole_marked' || '/' || (SELECT count(*) FROM traveller_ground_pov WHERE user_id = :cu_crim13)
  || '/' || (SELECT count(*) FROM traveller_drift(:cu_crim13)), 'true/true/0/0');
ROLLBACK TO SAVEPOINT stg_whole;

-- a release's row speaks only on that release's days
SELECT expect('regions-356 a release''s rows speak on its own days only: 2024 states no country for Ukraine''s leaf in 1950, and 2022, whose days ended with 2023, states none today under any view',
  coalesce((SELECT string_agg(c.key, ',') FROM region_countries(24::smallint, crid('UA'), NULL, d('1950-06-01')) x JOIN countries c ON c.id = x.country_id), 'none')
  || '/' || (SELECT count(*) FROM attributions_on(22::smallint, NULL, today_day()))
  || '/' || (SELECT count(*) FROM points_of_view pv CROSS JOIN LATERAL attributions_on(22::smallint, pv.id, today_day()) x),
  'none/0/0');

-- row 3 once releases are live (the default the maintainer was told of, a rule of functions): a day before the first
-- release states no country for the trip, which counts on the leaf its place stands on in the nearest release and
-- toward that leaf's country, with no change read from the silence; a backfill that states the day is read
SAVEPOINT stg_row3;
SELECT c_user('staged Florence in 2005') AS stg_u14, c_user('staged Lviv in 1950') AS stg_u15 \gset
SELECT t_wd_place(NULL, 'Florence Cathedral', 11.2560, 43.7731) AS stg_duomo \gset
SELECT settle_now();
SELECT c_visit(:stg_u14, :stg_duomo, '2005-04-10') AS stg_v14, c_visit(:stg_u15, :c_lviv, '1950-06-01') AS stg_v15 \gset
SELECT expect('regions-357 releases are live, the fixture''s first 2007''s: the mirror speaks for no day now; a trip to Florence''s cathedral in 2005, before the first, states no country and counts the leaf Tuscany toward Italy',
  isempty(release_days(1::smallint))::text || '/' || (SELECT min(extract(year FROM situation_on))::text FROM canon_releases WHERE kind = 'release' AND state = 'live')
  || '/' || c_trips(:stg_v14) || '/' || c_ground(:stg_u14, 24) || '/' || t_progress(:stg_u14, 'IT', 24),
  format('true/2007/2005-04-10:-/it/tuscany:counted/1 of %s', (SELECT count(*) FROM country_leaves(ccid('IT'), 24::smallint, NULL))));
SELECT expect('regions-358 no release states 1950: Lviv in 1950 states no country and counts Ukraine''s leaf',
  c_trips(:stg_v15) || '/' || c_ground(:stg_u15, 24) || '/' || t_progress(:stg_u15, 'UA', 24), '1950-06-01:-/UA:counted/1 of 1');
INSERT INTO countries (key, iso_code, item, name, kind, valid_from, valid_until) VALUES
  ('x-soviet-union', 'SU', 'Q15180', 'Soviet Union', 'historical_state', '1922-12-30', '1991-12-25');
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (112, 'staged backfill-1950 (fixture)', 'backfill', '1950-12-31', pov('canon'));
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (112, 1, md5('4.1'));
SELECT c_rules(112, 'hist/staged-lviv-oblast', '+UKR.x-lviv');
SELECT c_attr(112, 'canon', 'hist/staged-lviv-oblast', 'x-soviet-union');
SELECT derive_release(112::smallint) > 0;
SELECT build_canon_shapes(112::smallint) > 0;
SET CONSTRAINTS release_goes_live IMMEDIATE;
UPDATE canon_releases SET state = 'live' WHERE id = 112;
SELECT t_views_due() >= 0 AS views_derived \gset
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('regions-359 a 1950 backfill published: the same trip reads the Soviet Union, stands in its Lviv Oblast and is closed, counting nowhere today, with no change to the model',
  c_trips(:stg_v15) || '/' || c_ground(:stg_u15, 24) || '/' || t_progress(:stg_u15, 'UA', 24), '1950-06-01:x-soviet-union/hist/staged-lviv-oblast:closed/0 of 1');
ROLLBACK TO SAVEPOINT stg_row3;
-- a region's countries have one reader; what a leaf is is stated once
SELECT expect('regions-360 one reader of the countries of a region: attributions_on() answers for every region of 2024 under every point of view as region_countries() reads it, country_leaves() is it over the leaves, and release_countries() is gone',
  (SELECT count(*) FROM points_of_view pv CROSS JOIN canon_region_releases crr
    WHERE crr.release_id = 24
      AND (SELECT array_agg(x.country_id ORDER BY x.country_id) FROM attributions_on(24::smallint, pv.id) x WHERE x.region_id = crr.region_id)
          IS DISTINCT FROM (SELECT array_agg(x.country_id ORDER BY x.country_id) FROM region_countries(24::smallint, crr.region_id, pv.id) x))
  || '/' || (SELECT count(*) FROM countries c CROSS JOIN points_of_view pv
              WHERE (SELECT array_agg(l.region_id ORDER BY l.region_id) FROM country_leaves(c.id, 24::smallint, pv.id) l)
                    IS DISTINCT FROM (SELECT array_agg(x.region_id ORDER BY x.region_id) FROM attributions_on(24::smallint, pv.id) x
                                        JOIN release_leaves(24::smallint) l ON l.region_id = x.region_id WHERE x.country_id = c.id))
  || '/' || (to_regproc('release_countries') IS NULL),
  '0/0/true');
SELECT expect('regions-361 what a leaf is is stated once: no function but release_leaves() spells the test of a region no region of the release names as parent',
  coalesce((SELECT string_agg(p.proname, ',' ORDER BY p.proname) FROM pg_proc p
             WHERE p.proname <> 'release_leaves'
               AND p.prosrc ~ 'EXISTS \(SELECT 1 FROM canon_region_releases \w+\s+WHERE \w+\.release_id = (\(SELECT rel FROM r\)|[\w.]+) AND \w+\.parent_region_id = \w+\.(region_id|canon_region_id)\)'), 'none'),
  'none');

-- a release that is only staged changes nothing readers read today. A traveller in Kazan today, read before and after
-- the 2025 release is imported staged
SELECT c_visit(:stg_u2, :c_kazan, :'today') AS stg_v2 \gset
SELECT current_release() || ' | ' || release_days(current_release())::text || ' | ' || coalesce(c_cty(:c_kazan), '-') || ' | ' || coalesce(c_trips(:stg_v2), '-')
       || ' | ' || coalesce(c_ground(:stg_u2, NULL), '-') || ' | ' || coalesce(t_progress(:stg_u2, 'RU'), '-')
       || ' | ' || coalesce((SELECT string_agg(c.key, ',') FROM region_countries(current_release(), crid('RU'), NULL, today_day()) x JOIN countries c ON c.id = x.country_id), '-')
       AS stg_today \gset
SELECT c_copy_release(24, 110, 'staged 2025 (fixture)', '2025-12-31');
SELECT expect('regions-362 the 2025 release imported staged leaves 2024 speaking for today: Kazan reads Russia, the trip today reads Russia, counts its leaf and is no change of country, as before the import',
  current_release() || ' | ' || release_days(current_release())::text || ' | ' || coalesce(c_cty(:c_kazan), '-') || ' | ' || coalesce(c_trips(:stg_v2), '-')
  || ' | ' || coalesce(c_ground(:stg_u2, NULL), '-') || ' | ' || coalesce(t_progress(:stg_u2, 'RU'), '-')
  || ' | ' || coalesce((SELECT string_agg(c.key, ',') FROM region_countries(current_release(), crid('RU'), NULL, today_day()) x JOIN countries c ON c.id = x.country_id), '-')
  || ' || ' || split_part(:'stg_today', ' | ', 1) || '/' || split_part(:'stg_today', ' | ', 3) || '/' || split_part(:'stg_today', ' | ', 5),
  :'stg_today' || ' || 24/RU/RU:counted');
-- a release for 2023 imported staged and abandoned, between two live ones
SELECT c_copy_release(22, 111, 'staged 2023 staged (fixture)', '2023-06-30');
SELECT expect('regions-363 a 2023 release staged and never published shortens no live release: 2022 keeps its days, Dakar visited in 2023 counts Senegal 1 of 1 under 2022, and Artsakh''s key and its walk to 2024 still read the replacement the live releases state',
  (release_days(22::smallint) = int4range(d('2022-01-01'), d('2024-01-01')))::text
  || '/' || t_progress(:cu11, 'SN', 22)
  || '/' || (SELECT string_agg(cr.external_id || ':' || k.replaced, ',') FROM key_canon(crid('area/artsakh'), 24::smallint) k JOIN canon_regions cr ON cr.id = k.region_id)
  || '/' || (SELECT string_agg(cr.external_id || ':' || k.replaced, ',') FROM canon_carry(crid('area/artsakh'), 22::smallint, 24::smallint) k JOIN canon_regions cr ON cr.id = k.region_id),
  'true/1 of 1/AZ:true/AZ:true');

-- The 2025 release's Stage 2: Russia's Stage 1 region now holds no unit of its own, its oblasts do (fixture boxes
-- around Kazan, Tyumen and a closed zone, cut from the rest of Russia); Crimea's two GADM units are its Stage 2
-- regions, each attributed under each view (the fixture: Russia's under the canon's, Ukraine's under Ukraine's, D064,
-- D069); France's Stage 1 region holds no unit either, its thirteen regions do, each a fixture unit; Clipperton, a unit
-- of its own, is a Stage 1 region with no children, expedition, France's under every view; a closed zone (an invented
-- fixture: civilians barred by a confirmed act, and no permit opens it) is marked closed; the Coral Sea Islands (a box
-- around Willis Island, cut from the fixture's Queensland, whose box runs out to sea) are a Stage 1 region of their
-- own, expedition, Australia's under every view; Antarctica is expedition (D075)
INSERT INTO own_geometries (key, sha256, shape, geom, whose_line) VALUES
  ('staged-tatarstan', 'v1', 'area', ST_MakeEnvelope(47.3, 55.4, 54.3, 56.7, 4326), 'fixture: a box around Kazan'),
  ('staged-tyumen-oblast', 'v1', 'area', ST_MakeEnvelope(62.0, 55.4, 72.0, 61.5, 4326), 'fixture: a box around Tyumen'),
  ('staged-closed-zone', 'v1', 'area', ST_MakeEnvelope(60.6, 55.65, 60.85, 55.85, 4326), 'fixture: a box around a closed zone'),
  ('staged-willis-island', 'v1', 'area', ST_MakeEnvelope(149.94, -16.31, 149.99, -16.27, 4326), 'fixture: a box around Willis Island');
DELETE FROM canon_rules WHERE release_id = 110 AND region_id IN (crid('RU'), crid('area/crimea'), crid('FR'));
SELECT count(c_rules(110, 'fr/' || s, '+' || k, 'FR')) FROM (VALUES ('bretagne', 'FRA.x'), ('normandie', 'FRA.x-normandie'), ('hauts-de-france', 'FRA.x-hauts-de-france'), ('ile-de-france', 'FRA.x-ile-de-france'), ('grand-est', 'FRA.x-grand-est'), ('pays-de-la-loire', 'FRA.x-pays-de-la-loire'), ('centre-val-de-loire', 'FRA.x-centre-val-de-loire'), ('bourgogne-franche-comte', 'FRA.x-bourgogne-franche-comte'), ('nouvelle-aquitaine', 'FRA.x-nouvelle-aquitaine'), ('occitanie', 'FRA.x-occitanie'), ('auvergne-rhone-alpes', 'FRA.x-auvergne-rhone-alpes'), ('provence-alpes-cote-d-azur', 'FRA.x-provence-alpes-cote-d-azur'), ('corse', 'FRA.x-corse')) t(s, k);
SELECT c_rules(110, 'rule/fr-clipperton', '+FRA.x-clipperton');
UPDATE canon_region_releases r SET name = t.nm FROM (VALUES ('fr/bretagne', 'Bretagne'), ('fr/normandie', 'Normandie'), ('fr/hauts-de-france', 'Hauts-de-France'), ('fr/ile-de-france', 'Île-de-France'), ('fr/grand-est', 'Grand Est'), ('fr/pays-de-la-loire', 'Pays de la Loire'), ('fr/centre-val-de-loire', 'Centre-Val de Loire'), ('fr/bourgogne-franche-comte', 'Bourgogne-Franche-Comté'), ('fr/nouvelle-aquitaine', 'Nouvelle-Aquitaine'), ('fr/occitanie', 'Occitanie'), ('fr/auvergne-rhone-alpes', 'Auvergne-Rhône-Alpes'), ('fr/provence-alpes-cote-d-azur', 'Provence-Alpes-Côte d''Azur'), ('fr/corse', 'Corse'), ('rule/fr-clipperton', 'Clipperton Island')) t(ext, nm)
 WHERE r.release_id = 110 AND r.region_id = crid(t.ext);
SELECT c_rules(110, 'ru/rest', '+RUS', 'RU'), c_rules(110, 'crimea/republic', '+UKR.4_1', 'area/crimea'), c_rules(110, 'crimea/sevastopol', '+UKR.20_1', 'area/crimea');
SELECT c_own(110, 'ru/tatarstan', 'staged-tatarstan@v1', '{ru/rest}', NULL, NULL, 'RU'), c_own(110, 'ru/tyumen-oblast', 'staged-tyumen-oblast@v1', '{ru/rest}', NULL, NULL, 'RU'),
       c_own(110, 'ru/closed-zone', 'staged-closed-zone@v1', '{ru/rest}', NULL, NULL, 'RU'), c_own(110, 'rule/au-coral-sea-islands', 'staged-willis-island@v1', '{AU}');
UPDATE canon_region_releases r SET name = t.nm FROM (VALUES ('ru/rest', 'the rest of Russia (fixture)'), ('ru/tatarstan', 'Republic of Tatarstan'),
  ('ru/tyumen-oblast', 'Tyumen Oblast'), ('ru/closed-zone', 'a closed zone (fixture)'), ('crimea/republic', 'Autonomous Republic of Crimea'), ('crimea/sevastopol', 'Sevastopol'),
  ('rule/au-coral-sea-islands', 'Coral Sea Islands')) t(ext, nm) WHERE r.release_id = 110 AND r.region_id = crid(t.ext);
UPDATE canon_region_releases SET access = 'closed', access_evidence = 'closed (fixture: civilians barred by a confirmed act, no permit opens it)'
 WHERE release_id = 110 AND region_id = crid('ru/closed-zone');
UPDATE canon_region_releases SET access = 'expedition', access_evidence = 'expedition (fixture: no permanent civilian residents, no scheduled transport)'
 WHERE release_id = 110 AND region_id IN (crid('rule/au-coral-sea-islands'), crid('rule/fr-clipperton'), crid('AQ'));
SELECT count(c_attr(110, 'canon', a, c)) FROM (VALUES ('ru/rest', 'RU'), ('ru/tatarstan', 'RU'), ('ru/tyumen-oblast', 'RU'), ('ru/closed-zone', 'RU'),
  ('crimea/republic', 'RU'), ('crimea/sevastopol', 'RU'), ('rule/au-coral-sea-islands', 'AU'), ('rule/fr-clipperton', 'FR')) t(a, c);
SELECT count(c_attr(110, 'canon', 'fr/' || s, 'FR')) FROM (VALUES ('bretagne'), ('normandie'), ('hauts-de-france'), ('ile-de-france'), ('grand-est'), ('pays-de-la-loire'), ('centre-val-de-loire'), ('bourgogne-franche-comte'), ('nouvelle-aquitaine'), ('occitanie'), ('auvergne-rhone-alpes'), ('provence-alpes-cote-d-azur'), ('corse')) t(s);
SELECT count(c_attr(110, 'UA', a, 'UA')) FROM (VALUES ('crimea/republic'), ('crimea/sevastopol')) t(a);
SELECT derive_release(110::smallint) > 0;
SELECT expect('regions-364 the 2025 release loads with no problem: marks and attributions on Stage 2 rows, an expedition region at Stage 1 with no children',
  coalesce((SELECT string_agg(problem || ' ' || subject, '; ') FROM release_problems(110::smallint)), 'none'), 'none');
SELECT expect('regions-365 derived and placed while staged (Kazan stands in Tatarstan there), 2025 still changes nothing readers read today',
  current_release() || ' | ' || release_days(current_release())::text || ' | ' || coalesce(c_cty(:c_kazan), '-') || ' | ' || coalesce(c_trips(:stg_v2), '-')
  || ' | ' || coalesce(c_ground(:stg_u2, NULL), '-') || ' | ' || coalesce(t_progress(:stg_u2, 'RU'), '-')
  || ' | ' || coalesce((SELECT string_agg(c.key, ',') FROM region_countries(current_release(), crid('RU'), NULL, today_day()) x JOIN countries c ON c.id = x.country_id), '-')
  || ' || ' || c_rg(:c_kazan, 110),
  :'stg_today' || ' || ru/tatarstan');
SELECT t_wd_place(NULL, 'Cairns', 145.77, -16.92) AS stg_cairns, t_wd_place(NULL, 'Willis Island', 149.965, -16.288) AS stg_willis,
       t_wd_place(NULL, 'a point in the closed zone (fixture)', 60.71, 55.76) AS stg_closed, t_wd_place(NULL, 'Saint-Malo', -2.0261, 48.6494) AS stg_stmalo, t_wd_place(NULL, 'Paris', 2.35, 48.86) AS stg_paris,
       t_wd_place(NULL, 'Lyon', 4.84, 45.76) AS stg_lyon, t_wd_place(NULL, 'Clipperton Island', -109.22, 10.30) AS stg_clipperton \gset
SELECT settle_now();
SELECT c_visit(:stg_u3, :c_kazan, '2024-07-01'), c_visit(:stg_u6, :stg_closed), c_visit(:stg_u7, :stg_cairns), c_visit(:stg_u8, :stg_cairns),
       c_visit(:stg_u8, :stg_willis), c_visit(:stg_u9, :stg_willis),
       c_visit(:stg_u12, :stg_stmalo), c_visit(:stg_u12, :stg_paris), c_visit(:stg_u12, :stg_lyon),
       c_visit(:stg_u13, :stg_stmalo), c_visit(:stg_u13, :stg_paris), c_visit(:stg_u13, :stg_lyon), c_visit(:stg_u13, :stg_clipperton);
INSERT INTO visits (user_id, region_key_id) VALUES (:stg_u4, t_canon_key('RU'));
INSERT INTO visits (user_id, country_id, country_pov_id, country_release_id) VALUES (:stg_u5, ccid('RU'), pov('UA'), 24) RETURNING id AS stg_v5 \gset
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:stg_v5, '2024-07-01');
INSERT INTO visits (user_id, country_id, country_pov_id, country_release_id) VALUES (:stg_u10, ccid('AU'), pov('canon'), 24), (:stg_u11, ccid('AQ'), pov('canon'), 24);
-- STG-BRICKS: a view's region on a unit below a leaf, derived while 2024 is current (Paris, a unit of Île-de-France,
-- in the leaf France) and again once 2025 makes Île-de-France the leaf: the same brick under another leaf
INSERT INTO world_views (name, description, kind) VALUES ('staged Paris (fixture)', 'units below the canon''s leaves', 'division') RETURNING id AS stg_wv_paris \gset
INSERT INTO regions (world_view_id, name) VALUES (:stg_wv_paris, 'Paris (staged)') RETURNING id AS stg_paris_r \gset
INSERT INTO regions (world_view_id, name) VALUES (:stg_wv_paris, 'Île-de-France (staged)') RETURNING id AS stg_idf_r \gset
INSERT INTO region_members (region_id, provider_id, provider_key) VALUES (:stg_paris_r, 1, 'FRA.x-ile-de-france.75'), (:stg_idf_r, 1, 'FRA.x-ile-de-france');
SELECT settle_now();
SELECT expect('regions-366 derived at 2024, Paris holds a brick of the leaf France, and Île-de-France covers it by that brick',
  (SELECT derived_release_id FROM world_views WHERE id = :stg_wv_paris) || '/' || (SELECT string_agg(DISTINCT cr.external_id, ',') FROM region_bricks rb JOIN canon_regions cr ON cr.id = rb.canon_region_id WHERE rb.region_id = :stg_paris_r)
  || '/' || (:stg_idf_r IN (SELECT regions_covering(:stg_paris_r)))::text,
  '24/FR/true');
SELECT build_canon_shapes(110::smallint) > 0;
SET CONSTRAINTS release_goes_live IMMEDIATE;
UPDATE canon_releases SET state = 'live' WHERE id = 110;
SELECT t_views_due() >= 0 AS views_derived \gset
-- a grouping over the published release, derived with every view at its release
INSERT INTO world_views (name, description, kind) VALUES ('staged Russia (fixture)', 'a grouping over the 2025 fixture release', 'grouping') RETURNING id AS stg_wv \gset
INSERT INTO regions (world_view_id, name) VALUES (:stg_wv, 'Russia (staged)') RETURNING id AS stg_wv_ru \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES (:stg_wv_ru, 'RU');
SELECT settle_now();

-- regions are not countries; the counting layer is the release's leaves, a Stage 2 one where a Stage 1 region has
-- children, and every attribution and mark is read on the leaf
SELECT expect('regions-367 published, 2025 is current; Russia counts its oblasts and, under the canon''s view and Russia''s, Crimea''s two Stage 2 regions, never a Stage 1 region; under Ukraine''s view Crimea counts toward Ukraine; each Crimean leaf carries its own row under each view',
  current_release()
  || '/' || (SELECT string_agg(cr.external_id, ',' ORDER BY cr.external_id COLLATE "C") FROM country_leaves(ccid('RU'), 110::smallint, NULL) l JOIN canon_regions cr ON cr.id = l.region_id)
  || '/' || stg_lines(:cu0, 'RU', 110) || '/' || stg_lines(:cu0, 'RU', 110, 'RU') || '/' || stg_lines(:cu0, 'RU', 110, 'UA') || '/' || stg_lines(:cu0, 'UA', 110, 'UA')
  || '/' || (SELECT string_agg(cr.external_id || '=' || (SELECT string_agg(pv.key || ':' || c.key, ',' ORDER BY pv.key COLLATE "C")
                                                         FROM points_of_view pv CROSS JOIN LATERAL region_countries(110::smallint, cr.id, pv.id) x JOIN countries c ON c.id = x.country_id
                                                        WHERE pv.key IN ('canon', 'RU', 'UA')), ';' ORDER BY cr.external_id COLLATE "C")
               FROM canon_regions cr WHERE cr.external_id IN ('crimea/republic', 'crimea/sevastopol')),
  '110/crimea/republic,crimea/sevastopol,ru/closed-zone,ru/rest,ru/tatarstan,ru/tyumen-oblast/ordinary 0 of 5, closed 0 of 1/ordinary 0 of 5, closed 0 of 1/ordinary 0 of 3, closed 0 of 1/ordinary 0 of 3'
  || '/crimea/republic=RU:RU,UA:UA,canon:RU;crimea/sevastopol=RU:RU,UA:UA,canon:RU');
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('regions-368 a closed Stage 2 region inside an ordinary country: the closed zone visited counts on Russia''s closed line, 1 of 1, and the main line stays 0 of 5; the world''s main line too',
  c_ground(:stg_u6, 110) || '/' || stg_lines(:stg_u6, 'RU', 110)
  || '/' || (split_part(stg_lines(:stg_u6, NULL, 110), ', ', 1) = split_part(stg_lines(:cu0, NULL, 110), ', ', 1))::text,
  'ru/closed-zone:counted/ordinary 0 of 5, closed 1 of 1/true');
SELECT expect('regions-369 the Coral Sea Islands at Stage 1 with no children are a leaf of their own, an expedition region, Australia''s under every view',
  (SELECT crr.stage || '/' || crr.access || '/' || (crr.region_id IN (SELECT region_id FROM release_leaves(110::smallint)))
     FROM canon_region_releases crr WHERE crr.release_id = 110 AND crr.region_id = crid('rule/au-coral-sea-islands'))
  || '/' || (SELECT string_agg(DISTINCT coalesce(c.key, '-'), ',') FROM points_of_view pv CROSS JOIN LATERAL region_countries(110::smallint, crid('rule/au-coral-sea-islands'), pv.id) x LEFT JOIN countries c ON c.id = x.country_id)
  || '/' || (SELECT count(*) FROM points_of_view pv WHERE NOT EXISTS (SELECT 1 FROM region_countries(110::smallint, crid('rule/au-coral-sea-islands'), pv.id))),
  '1/expedition/true/AU/0');
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('regions-370 Russia gains its oblasts in 2025: a 2024 trip to Kazan counts Russia in 2024 and Tatarstan in 2025; a tick on Russia counts in 2024 and is somewhere in Russia in 2025; Russia ticked as a country in 2024 under Ukraine''s view (one leaf then) is somewhere in Russia in 2025, never closed and never counted on the Stage 1 region',
  c_ground(:stg_u3, 24) || '>' || c_ground(:stg_u3, 110) || '/' || stg_lines(:stg_u3, 'RU', 110)
  || '/' || c_ground(:stg_u4, 24) || '>' || c_ground(:stg_u4, 110)
  || '/' || c_ground(:stg_u5, 24) || '>' || c_ground(:stg_u5, 110) || '/' || stg_lines(:stg_u5, 'RU', 110, 'UA'),
  'RU:counted>ru/tatarstan:counted/ordinary 1 of 5, closed 0 of 1/RU:counted>RU:lighter/RU:counted>RU:lighter/ordinary 0 of 3, closed 0 of 1');
-- "k of N" a line per access mark, the main line over the ordinary leaves first
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('regions-371 Australia: Cairns counts 1 of 1 and the Coral Sea Islands are on a line of their own; a tick on Willis Island counts there and never lowers the main line; Australia ticked as a country stands on its ordinary leaf, never on the Coral Sea Islands',
  stg_lines(:stg_u7, 'AU', 110) || ' | ' || stg_lines(:stg_u8, 'AU', 110) || ' | ' || stg_lines(:stg_u9, 'AU', 110)
  || ' | ' || c_ground(:stg_u10, 110) || ' ' || stg_lines(:stg_u10, 'AU', 110),
  'ordinary 1 of 1, expedition 0 of 1 | ordinary 1 of 1, expedition 1 of 1 | ordinary 0 of 1, expedition 1 of 1 | AU:counted ordinary 1 of 1, expedition 0 of 1');
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('regions-372 the world: k of N over the ordinary leaves, then the closed and the expedition lines; a tick on Willis Island raises the expedition line alone; the lines add up to every leaf, so a fold-in is a sum',
  stg_lines(:cu0, NULL, 110) || ' | ' || stg_lines(:stg_u8, NULL, 110) || ' | ' || stg_lines(:stg_u9, NULL, 110)
  || ' | ' || (SELECT sum(x.n) FROM t_progress_in(:cu0, NULL, 110::smallint) x),
  format('ordinary 0 of %1$s, closed 0 of 1, expedition 0 of 3 | ordinary 1 of %1$s, closed 0 of 1, expedition 1 of 3 | ordinary 0 of %1$s, closed 0 of 1, expedition 1 of 3 | %2$s',
         (SELECT count(*) FROM release_leaves(110::smallint)) - 4, (SELECT count(*) FROM release_leaves(110::smallint))));
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('regions-373 Antarctica, an expedition region, reads AQ under every view (D040); ticked as a country it counts on its expedition line, the world''s main line untouched',
  (SELECT string_agg(DISTINCT coalesce(c.key, '-'), ',') FROM points_of_view pv CROSS JOIN LATERAL region_countries(110::smallint, crid('AQ'), pv.id) x LEFT JOIN countries c ON c.id = x.country_id)
  || '/' || (SELECT count(*) FROM points_of_view pv WHERE NOT EXISTS (SELECT 1 FROM region_countries(110::smallint, crid('AQ'), pv.id)))
  || '/' || c_ground(:stg_u11, 110) || '/' || stg_lines(:stg_u11, 'AQ', 110)
  || '/' || (split_part(stg_lines(:stg_u11, NULL, 110), ', ', 1) = split_part(stg_lines(:cu0, NULL, 110), ', ', 1))::text
  || '/' || split_part(stg_lines(:stg_u11, NULL, 110), ', ', 3),
  'AQ/0/AQ:counted/expedition 1 of 1/true/expedition 1 of 3');
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('regions-374 a view''s region reads its lines as a country does: Russia (staged) over the oblasts, the closed zone on its closed line, and the map paints it visited',
  (SELECT derived_release_id FROM world_views WHERE id = :stg_wv) || '/' || stg_rlines(:cu0, :stg_wv_ru) || '/' || stg_rlines(:stg_u6, :stg_wv_ru) || '/' || stg_rlines(:stg_u3, :stg_wv_ru)
  || '/' || (SELECT string_agg(DISTINCT coalesce(p.paint, 'unpainted'), ',') FROM view_paint(:stg_u6, :stg_wv) p WHERE p.region_id = :stg_wv_ru),
  '110/ordinary 0 of 3, closed 0 of 1/ordinary 0 of 3, closed 1 of 1/ordinary 1 of 3, closed 0 of 1/visited');
SELECT expect('regions-375 France in 2025: thirteen Stage 2 regions, each a leaf, ordinary; Clipperton at Stage 1 with no children, a leaf of its own, expedition, France''s under every view; France counts the fourteen',
  (SELECT count(*) || ':' || string_agg(DISTINCT crr.stage || ':' || crr.access, ',') FROM canon_region_releases crr JOIN canon_regions cr ON cr.id = crr.region_id
    WHERE crr.release_id = 110 AND cr.external_id LIKE 'fr/%' AND crr.region_id IN (SELECT region_id FROM release_leaves(110::smallint)))
  || '/' || (SELECT crr.stage || ':' || crr.access || ':' || (crr.region_id IN (SELECT region_id FROM release_leaves(110::smallint)))
               FROM canon_region_releases crr WHERE crr.release_id = 110 AND crr.region_id = crid('rule/fr-clipperton'))
  || '/' || (SELECT string_agg(DISTINCT coalesce(c.key, '-'), ',') FROM points_of_view pv CROSS JOIN LATERAL region_countries(110::smallint, crid('rule/fr-clipperton'), pv.id) x LEFT JOIN countries c ON c.id = x.country_id)
  || '/' || (SELECT count(*) FROM points_of_view pv WHERE NOT EXISTS (SELECT 1 FROM region_countries(110::smallint, crid('rule/fr-clipperton'), pv.id)))
  || '/' || (SELECT count(*) FROM country_leaves(ccid('FR'), 110::smallint, NULL)),
  '13:2:ordinary/1:expedition:true/FR/0/14');
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('regions-376 France: Saint-Malo, Paris and Lyon read 3 of 13, Clipperton on a line of its own; a tick on Clipperton reads expedition 1 of 1 and leaves the main line as it was, France''s and the world''s',
  stg_lines(:stg_u12, 'FR', 110) || ' | ' || stg_lines(:stg_u13, 'FR', 110)
  || ' | ' || (split_part(stg_lines(:stg_u13, NULL, 110), ', ', 1) = split_part(stg_lines(:stg_u12, NULL, 110), ', ', 1))::text
  || ' | ' || split_part(stg_lines(:stg_u12, NULL, 110), ', ', 1) || ' | ' || split_part(stg_lines(:stg_u13, NULL, 110), ', ', 3),
  format('ordinary 3 of 13, expedition 0 of 1 | ordinary 3 of 13, expedition 1 of 1 | true | ordinary 3 of %s | expedition 1 of 3',
         (SELECT count(*) FROM release_leaves(110::smallint)) - 4));
-- STG-BRICKS: a region keeps a brick under the leaf the brick lies in at the release its view is derived at
SELECT expect('regions-377 derived again at 2025, Paris keeps its brick under the leaf Île-de-France, where the brick lies now; Île-de-France, holding that leaf whole, covers it; and no view''s brick names a region that is not a leaf of the release the view is derived at',
  (SELECT derived_release_id FROM world_views WHERE id = :stg_wv_paris) || '/' || (SELECT string_agg(DISTINCT cr.external_id, ',') FROM region_bricks rb JOIN canon_regions cr ON cr.id = rb.canon_region_id WHERE rb.region_id = :stg_paris_r)
  || '/' || (:stg_idf_r IN (SELECT regions_covering(:stg_paris_r)))::text
  || '/' || (SELECT count(*) FROM region_bricks rb JOIN regions g ON g.id = rb.region_id JOIN world_views w ON w.id = g.world_view_id
              WHERE NOT EXISTS (SELECT 1 FROM release_leaves(w.derived_release_id) l WHERE l.region_id = rb.canon_region_id)),
  '110/fr/ile-de-france/true/0');
ROLLBACK;
SELECT expect('regions-378 the part leaves nothing behind: no release, region, geometry, user or helper of it',
  (SELECT count(*) FROM canon_releases WHERE id BETWEEN 110 AND 119) || '/' || (SELECT count(*) FROM canon_regions WHERE external_id ~ '^(ru|crimea)/' OR external_id IN ('rule/au-coral-sea-islands', 'rule/fr-clipperton') OR external_id LIKE 'fr/%' OR external_id LIKE 'hist/staged-%')
  || '/' || (SELECT count(*) FROM own_geometries WHERE key LIKE 'staged-%') || '/' || (SELECT count(*) FROM users WHERE display_name LIKE 'staged %')
  || '/' || (SELECT count(*) FROM pg_proc WHERE proname IN ('stg_lines', 'stg_rlines')),
  '0/0/0/0/0');
-- Fixture ids 45000-45499 (the two providers 4500 and 4501), releases 120-139;
BEGIN;
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence, url) VALUES
  (4500, 'GADM', 'land', '4.1 (release fixture)', md5('4.1 (release fixture)'), '2026-11-23', 'non-commercial use, publication asked of its authors (ADR-0078)', 'https://gadm.org'),
  (4501, 'geoBoundaries', 'land', '6.0 (release fixture)', md5('6.0 (release fixture)'), '2026-11-23', 'CC BY 4.0', 'https://www.geoboundaries.org');
-- GADM's units around three seams, as its loader publishes them: Cyprus with ZNC, GADM's pseudo-country, reaching south
-- of the Green Line through Nicosia (so the Cyprus Museum and Ledra Street lie in it); Cuba's south-east coast at
-- Guantánamo Bay; Saxony and Lower Silesia, parting at 14.99 on the Neisse, where geoBoundaries' line runs at 15.01
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2)
SELECT id, par, nm, prov, k, CASE WHEN par IS NULL THEN 0 ELSE 1 END, g IS NULL, g, CASE WHEN g IS NOT NULL THEN geo_area_km2(g) END FROM (VALUES
  (45000, NULL::int, 'Cyprus', 4500, 'CYP', NULL::geometry), (45001, 45000, 'Cyprus (fixture)', 4500, 'CYP.x', box(32.3, 34.5, 34.6, 35.16)),
  (45002, NULL, 'Northern Cyprus', 4500, 'ZNC', NULL), (45003, 45002, 'Northern Cyprus (fixture)', 4500, 'ZNC.x', box(32.3, 35.16, 34.6, 35.7)),
  (45010, NULL, 'Cuba', 4500, 'CUB', NULL), (45011, 45010, 'Guantánamo (fixture)', 4500, 'CUB.x', box(-75.4, 19.8, -74.9, 20.2)),
  (45020, NULL, 'Germany', 4500, 'DEU', NULL), (45021, 45020, 'Sachsen (fixture)', 4500, 'DEU.13_1', box(14.0, 50.9, 14.99, 51.4)),
  (45022, NULL, 'Poland', 4500, 'POL', NULL), (45023, 45022, 'Dolnośląskie (fixture)', 4500, 'POL.1_1', box(14.99, 50.9, 16.0, 51.4)),
  (45030, NULL, 'Germany', 4501, 'x-gb-DEU', NULL), (45031, 45030, 'Sachsen (fixture)', 4501, 'x-gb-DEU-SN', box(14.0, 50.9, 15.01, 51.4)),
  (45032, NULL, 'Poland', 4501, 'x-gb-POL', NULL), (45033, 45032, 'Dolnośląskie (fixture)', 4501, 'x-gb-POL-DS', box(15.01, 50.9, 16.0, 51.4))) v(id, par, nm, prov, k, g);
SELECT expect('regions-379 the part''s units are bricks, as their providers publish them', seed_bricks()::text, '7');
-- the release's own geometries: Northern Cyprus as OpenStreetMap's relation 2514541 draws it, out to its territorial
-- sea and its southern edge along the buffer zone, between Ledra Street and the Selimiye; the buffer zone; and
-- Guantánamo Bay's lease line, whose coast runs north of GADM's in three places: a bay 6 km wide, a strip 5 m wide and a
-- sliver of 40 m² (each a fixture shape)
INSERT INTO own_geometries (id, key, sha256, shape, geom, whose_line, publisher, licence) VALUES
  (45000, 'release/northern-cyprus', 'edv1', 'area', box(32.2, 35.1757, 34.7, 36.0),
   'OpenStreetMap mappers: the Northern Cyprus boundary (relation 2514541, its southern edge along the buffer zone)', 'OpenStreetMap contributors', 'ODbL 1.0'),
  (45001, 'release/cyprus-buffer-zone', 'edv1', 'area', box(32.2, 35.1750, 34.7, 35.1757), 'the ceasefire lines of 1974', 'US Department of State (fixture)',
   'US government work, not subject to US copyright (17 U.S.C. § 105)'),
  (45002, 'release/guantanamo-bay', 'edv1', 'area',
   ST_Multi(ST_Difference(box(-75.25, 19.79, -75.05, 19.9), ST_Union(ARRAY[box(-75.24, 19.79, -75.18, 19.86), box(-75.12, 19.79, -75.06, 19.80005),
                                                                          box(-75.15, 19.79, -75.14983, 19.80002)]))),
   'the lease line of 1903', 'US Department of State (fixture)', 'US government work, not subject to US copyright (17 U.S.C. § 105)');
INSERT INTO countries (key, iso_code, name, kind) VALUES ('CU', 'CU', 'Cuba', 'iso_entry'), ('DE', 'DE', 'Germany', 'iso_entry');
-- the part's helpers: a provider edition a release is cut from, with the units it leaves out (every top unit but the
-- ones kept), a region's countries under a point of view, its claim line, and a place a kind offers (a World Heritage
-- Site of the fixture, listed since 2000)
CREATE FUNCTION t_release_edition(rel int, prov int, keep text[]) RETURNS void LANGUAGE sql AS $$
  INSERT INTO canon_release_editions (release_id, provider_id, pin, left_out)
  SELECT rel, p.id, p.pin, ARRAY(SELECT d.provider_key::text FROM administrative_divisions d
                                      WHERE d.provider_id = p.id AND d.parent_id IS NULL AND NOT d.provider_key = ANY (keep) ORDER BY 1)
    FROM division_providers p WHERE p.id = prov $$;
CREATE FUNCTION t_release_cty(rel int, ext text, pv text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(DISTINCT coalesce(c.key, x.no_country_basis), ','), 'none')
    FROM region_countries(rel::smallint, crid(ext), pov(pv)) x LEFT JOIN countries c ON c.id = x.country_id $$;
CREATE FUNCTION t_release_line(rel int, ext text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT string_agg(l.role || ':' || c.key, ',' ORDER BY l.role DESC, c.key)
    FROM claim_line(NULL, crid(ext), rel::smallint) l JOIN countries c ON c.id = l.country_id $$;
CREATE FUNCTION t_release_site(n int, nm text, lon float, lat float) RETURNS int LANGUAGE plpgsql AS $$
DECLARE p int; rec int;
BEGIN
  p := t_place();
  rec := t_record(1, n::text, p);
  PERFORM t_say(rec, 'name', nm);
  PERFORM t_say(rec, 'location', pt(lon, lat));
  PERFORM t_say(rec, 'listed', NULL, 1, '2000');
  RETURN p;
END $$;

-- Nicosia, the first release unit of a second source. The draft binds GADM's ZNC to Cyprus and draws Northern Cyprus by
-- OpenStreetMap's relation, clipped to the land of the regions it takes from (D062): the Cyprus Museum and Ledra
-- Street, in GADM's ZNC, read Cyprus; the Selimiye Mosque (Saint Sophia Cathedral) reads the north. Points as the real
-- layer holds them
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (120, 'release Nicosia (fixture)', 'release', '2045-12-31', pov('canon'));
SELECT t_release_edition(120, 4500, '{CYP,ZNC}');
SELECT c_units(120, 'CY', '{45000,45002}', NULL, 'Cyprus');
SELECT c_own(120, 'area/northern-cyprus', 'release/northern-cyprus@edv1', '{CY}');
SELECT c_own(120, 'area/cyprus-buffer-zone', 'release/cyprus-buffer-zone@edv1', '{CY,area/northern-cyprus}');
SELECT c_attr(120, 'canon', 'CY', 'CY'), c_attr(120, 'canon', 'area/northern-cyprus', 'x-northern-cyprus'),
       c_attr(120, 'canon', 'area/cyprus-buffer-zone', 'no:own_regime'), c_attr(120, 'CY', 'area/northern-cyprus', 'CY'),
       -- the north's own view, stated as it agrees with the release, and GADM's loader's reading of its ZNC, carried beside
       c_attr(120, 'x-northern-cyprus', 'area/northern-cyprus', 'x-northern-cyprus'), c_attr(120, 'gadm', 'CY', 'x-northern-cyprus');
SELECT t_wd_place(NULL, 'Cyprus Museum', 33.355277777, 35.171666666) AS release_museum \gset
SELECT t_wd_place(NULL, 'Ledra Street', 33.36138889, 35.17444444) AS release_ledra \gset
SELECT t_wd_place(NULL, 'Saint Sophia Cathedral', 33.36444444, 35.17638889) AS release_selimiye \gset
SELECT settle_now();
SELECT derive_release(120::smallint) > 0;
SELECT expect('regions-380 the Cyprus Museum and Ledra Street, in GADM''s ZNC, lie in Cyprus''s leaf and read CY; the Selimiye lies in the north, x-northern-cyprus under the canon''s view and CY under Cyprus''s',
  c_rg(:release_museum, 120) || '|' || c_rg(:release_ledra, 120) || '|' || c_rg(:release_selimiye, 120) || '/' || t_release_cty(120, 'CY', 'canon') || '|'
  || t_release_cty(120, 'area/northern-cyprus', 'canon') || '|' || t_release_cty(120, 'area/northern-cyprus', 'CY'),
  'CY|CY|area/northern-cyprus/CY|x-northern-cyprus|CY');
SELECT expect('regions-381 the outline, drawn out to the territorial sea, takes Cyprus''s land north of its line and no water: the north''s ground is units'' bricks only, and the buffer zone''s too (D062)',
  (SELECT count(*) FILTER (WHERE b.division_id IS NULL) || '/' || (abs(sum(b.area_km2) FILTER (WHERE c.region_id = crid('area/northern-cyprus')) - geo_area_km2(box(32.3, 35.1757, 34.6, 35.7))) < 0.5)
     FROM canon_region_bricks c JOIN bricks b ON b.id = c.brick_id WHERE c.release_id = 120), '0/true');
SELECT expect('regions-382 the release of GADM''s units and OpenStreetMap''s outline has no problem, and its map credits both',
  t_problems(120) || '/' || (SELECT string_agg(credit, ' | ' ORDER BY credit COLLATE "C") FROM release_credits(120::smallint)),
  'none/GADM | © OpenStreetMap contributors');
-- a region's line names as claimants only the countries a party's view gives it that are not its holders: the north's
-- own view agreeing with the release adds no claimant, and GADM's reading of its ZNC is no claim
SELECT expect('regions-383 a party''s view that names the holder adds no claimant: the north, held by Northern Cyprus, claimed by Cyprus',
  t_release_line(120, 'area/northern-cyprus'), 'holder:x-northern-cyprus,claimant:CY');
SELECT expect('regions-384 only a party''s view names a claimant: GADM''s reading of its ZNC makes Northern Cyprus no claimant of Cyprus',
  t_release_line(120, 'CY'), 'holder:CY');
-- a change of the tree clears the mark of being derived, and a change of a name does not
UPDATE canon_region_releases SET name = 'Republic of Cyprus' WHERE release_id = 120 AND region_id = crid('CY');
SELECT (SELECT derived FROM canon_releases WHERE id = 120)::text AS release_named \gset
SELECT c_in(120, 'release/probe', NULL, 'a region added after the derivation (fixture)');
SELECT expect('regions-385 a region renamed leaves the release derived; a region added makes it stale until it is derived again',
  :'release_named' || '/' || (SELECT derived FROM canon_releases WHERE id = 120) || '/' || t_problems(120, 'derivation older than what it states'),
  'true/false/release Nicosia (fixture)');
-- a live release keeps the reference editions it was built by; a staged one is still edited
SELECT expect_error('regions-386 the live release''s registry editions are what readers read: an edit is refused',
  format('UPDATE canon_releases SET registry_editions = registry_editions || %L WHERE id = current_release()', '{"ISO 3166-1": "iso-codes 4.21.0"}'), '23514');
UPDATE canon_releases SET registry_editions = '{"ISO 3166-1": "iso-codes 4.21.0"}' WHERE id = 120;
-- every region of a release carries its access mark, written; a blank or unknown mark, a blank evidence and an
-- unverified mark that is not ordinary are refused as the importer writes them, never read as ordinary, and the columns
-- have no default to fall back on
SELECT expect_error('regions-387 a region with no access mark is refused', format('INSERT INTO canon_region_releases (region_id, release_id, stage, name, access_evidence) VALUES (%s, 120, 1, %L, %L)', crid('AQ'), 'Antarctica', 'canon D075 (fixture)'), '23502');
SELECT expect_error('regions-388 an access mark the canon does not define is refused', format('INSERT INTO canon_region_releases (region_id, release_id, stage, name, access, access_evidence) VALUES (%s, 120, 1, %L, %L, %L)', crid('AQ'), 'Antarctica', 'remote', 'canon D075 (fixture)'), '23514');
SELECT expect_error('regions-389 a blank evidence is refused', format('INSERT INTO canon_region_releases (region_id, release_id, stage, name, access, access_evidence) VALUES (%s, 120, 1, %L, %L, %L)', crid('AQ'), 'Antarctica', 'expedition', ' '), '23514');
SELECT expect_error('regions-390 an unverified mark is ordinary', format('INSERT INTO canon_region_releases (region_id, release_id, stage, name, access, access_evidence) VALUES (%s, 120, 1, %L, %L, %L)', crid('AQ'), 'Antarctica', 'expedition', 'unverified'), '23514');
SELECT expect('regions-391 neither column has a default to read a missing mark as',
  (SELECT string_agg(column_name || ':' || coalesce(column_default, 'none'), ',' ORDER BY column_name) FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'canon_region_releases' AND column_name IN ('access', 'access_evidence')), 'access:none,access_evidence:none');
-- Antarctica, an expedition region with no children, reads AQ under every point of view: the claimants' views state no
-- row of it (their cells read AQ), and its line names no claimant
INSERT INTO canon_region_releases (region_id, release_id, stage, name, access, access_evidence)
VALUES (crid('AQ'), 120, 1, 'Antarctica', 'expedition', 'no permanent civilian population and no scheduled passage; expedition cruises (canon D075)');
SELECT c_attr(120, 'canon', 'AQ', 'AQ');
SELECT expect('regions-392 Antarctica reads AQ under the canon''s view and every party''s, and no country claims it',
  (SELECT string_agg(DISTINCT t_release_cty(120, 'AQ', pv.key), ',') FROM points_of_view pv WHERE pv.kind IN ('canon', 'party')) || '/' || t_release_line(120, 'AQ'),
  'AQ/holder:AQ');

-- cut_off_D073.csv as shipped. Guantánamo Bay's lease line cuts three parts off Cuba's main land; the bay, wider than a
-- rim, stays Cuba's and the strip and the sliver move to the base, each row at the centre of its part's largest inner
-- circle, every digit as shipped, with its area and inscribed radius
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (121, 'release Guantánamo (fixture)', 'release', '2045-12-31', pov('canon'));
SELECT t_release_edition(121, 4500, '{CUB}');
SELECT c_units(121, 'CU', '{45010}', NULL, 'Cuba');
SELECT c_own(121, 'area/guantanamo-bay', 'release/guantanamo-bay@edv1', '{CU}');
UPDATE canon_region_releases SET basis = 'leased area held by the lessee', evidence = 'registry' WHERE release_id = 121 AND region_id = crid('area/guantanamo-bay');
SELECT c_attr(121, 'canon', 'CU', 'CU'), c_attr(121, 'canon', 'area/guantanamo-bay', 'CU');
SELECT derive_release(121::smallint) > 0;
SELECT expect('regions-393 unlisted, the bay is named, as every part the cut leaves its donor must be; the strip and the sliver, under 1 km² with nothing a traveller does within 1 km, are not (D074)',
  (SELECT string_agg(split_part(subject, ',', 1), '; ' ORDER BY subject) FROM release_problems(121::smallint) WHERE problem = 'cut-off part no listed piece accounts for'),
  'CU at -75.210 19.830');
-- the rows as the canon writes them: the bay kept, the strip's point on its middle line (its inscribed radius 3 m),
-- the sliver's inside it
SELECT c_piece(121, 'CU', 'CU', -75.21, 19.83, ST_Area(box(-75.24, 19.8, -75.18, 19.86)), 3141),
       c_piece(121, 'CU', 'area/guantanamo-bay', -75.09, 19.800025, ST_Area(box(-75.12, 19.8, -75.06, 19.80005)), 3),
       c_piece(121, 'CU', 'area/guantanamo-bay', -75.149915, 19.80001, ST_Area(box(-75.15, 19.8, -75.14983, 19.80002)), 1);
SELECT derive_release(121::smallint) > 0;
SELECT expect('regions-394 listed, each row takes the cut-off part its point lies in: the bay stays Cuba''s as its row, the strip and the sliver are the base''s, and nothing is left to list',
  (SELECT string_agg(cr.external_id || ':' || p.outcome || ':' || (SELECT count(*) FROM canon_region_bricks c WHERE c.release_id = 121 AND c.piece_id = p.id AND c.region_id = p.receiver_region_id),
                     ',' ORDER BY p.id) FROM canon_cut_pieces p JOIN canon_regions cr ON cr.id = p.receiver_region_id WHERE p.release_id = 121)
  || '/' || t_problems(121), 'CU:kept: wider than a rim:1,area/guantanamo-bay:moved:1,area/guantanamo-bay:moved:1/leased area with no lessee: area/guantanamo-bay');
SELECT expect_error('regions-395 a kept row''s receiver is its donor', format('INSERT INTO canon_cut_pieces (release_id, donor_region_id, receiver_region_id, at, area_km2, radius_m, outcome) VALUES (121, %s, %s, ST_SetSRID(ST_MakePoint(-75.2, 19.85), 4326), 1, 3000, %L)', crid('CU'), crid('area/guantanamo-bay'), 'kept: wider than a rim'), '23514');
SELECT expect_error('regions-396 a part that stays with its donor is kept, never moved', format('INSERT INTO canon_cut_pieces (release_id, donor_region_id, receiver_region_id, at, area_km2, radius_m, outcome) VALUES (121, %s, %s, ST_SetSRID(ST_MakePoint(-75.2, 19.85), 4326), 1, 3000, %L)', crid('CU'), crid('CU'), 'moved'), '23514');
-- a leased area names its lessee
UPDATE canon_region_releases SET lessee_id = ccid('US') WHERE release_id = 121 AND region_id = crid('area/guantanamo-bay');
SELECT expect('regions-397 a leased area that names its lessee raises nothing; one that names none was named above', t_problems(121), 'none');
-- a kept row is checked as a moved one: the bay's area 5 % off its row is named
UPDATE canon_cut_pieces SET area_km2 = area_km2 * 1.05 WHERE release_id = 121 AND outcome <> 'moved';
SELECT derive_release(121::smallint) > 0;
SELECT expect('regions-398 a kept row whose part is off its area is named, as a moved one is',
  split_part(t_problems(121, 'listed piece off its area'), ':', 1), 'CU at -75.210 19.830');
UPDATE canon_cut_pieces SET area_km2 = area_km2 / 1.05 WHERE release_id = 121 AND outcome <> 'moved';
-- D074 (R060): the sliver's row 10 % off its area (4 m² of 40) stays rough while nothing a traveller does lies within 1
-- km of it; once an offered place stands 600 m from it, the mismatch is named, with no slack beside the 1 %, and the
-- release's check lists the sliver as an ask to the canon
UPDATE canon_cut_pieces SET area_km2 = area_km2 * 1.1 WHERE release_id = 121 AND radius_m = 1;
SELECT derive_release(121::smallint) > 0;
SELECT t_problems(121) AS release_rough \gset
SELECT count(*) AS release_asks0 FROM rough_pieces_near_places(121::smallint) \gset
SELECT t_release_site(4510, 'a sight 600 m from the sliver (fixture)', -75.149915, 19.8055) AS release_sight \gset
SELECT settle_now();
SELECT expect('regions-399 a sliver under 1 km² stays rough with nothing near it; with an offered place 600 m away its 10 % is named, and the check asks the canon to fix it by hand',
  :'release_rough' || '/' || :release_asks0 || '/' || offered(:release_sight, 1, today_day()) || '/' || split_part(t_problems(121, 'listed piece off its area'), ':', 1)
  || '/' || (SELECT string_agg(r.donor || '>' || r.receiver || ':' || (r.distance_m BETWEEN 550 AND 650), ',') FROM rough_pieces_near_places(121::smallint) r),
  'none/0/true/CU at -75.150 19.800/CU>area/guantanamo-bay:true');

-- the ground between two providers' lines. A release takes Germany from GADM and Poland from geoBoundaries, whose lines
-- part on the Neisse: the strip between them lies in GADM's Poland and geoBoundaries' Germany, both left out, and no
-- leaf holds it, so the release is not published until a rule assigns it
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (122, 'release Neisse (fixture)', 'release', '2045-12-31', pov('canon'));
SELECT t_release_edition(122, 4500, '{DEU}'), t_release_edition(122, 4501, '{x-gb-POL}');
SELECT c_units(122, 'DE', '{45020}', NULL, 'Germany'), c_units(122, 'PL', '{45032}', NULL, 'Poland');
SELECT c_attr(122, 'canon', 'DE', 'DE'), c_attr(122, 'canon', 'PL', 'PL');
SELECT derive_release(122::smallint) > 0;
SELECT expect('regions-400 the strip both editions draw and neither leaf holds is named by its two units, at its point, with its area',
  (SELECT string_agg(split_part(subject, ' at ', 1) || ':' || (substring(subject FROM ', ([0-9.]+) km²')::numeric BETWEEN 70 AND 85), '; ')
     FROM release_problems(122::smallint) WHERE problem = 'ground two editions draw that no leaf holds') || '/' || t_problems(122, 'unit in no region'),
  'POL.1_1 / x-gb-DEU-SN:true/none');
-- a change of an edition the release states, or of what it leaves out of one, clears its mark
UPDATE canon_release_editions SET left_out = '{}' WHERE release_id = 122 AND provider_id = 4501;
SELECT expect('regions-401 geoBoundaries'' Germany no longer left out, the release is stale until it is derived again',
  (SELECT derived FROM canon_releases WHERE id = 122) || '/' || t_problems(122, 'derivation older than what it states'), 'false/release Neisse (fixture)');
INSERT INTO canon_rules (release_id, region_id, division_id, role) VALUES (122, crid('DE'), 45030, 'include');
SELECT derive_release(122::smallint) > 0;
SELECT expect('regions-402 Germany also taking geoBoundaries'' Germany holds the strip: nothing is left to no leaf', t_problems(122), 'none');

ROLLBACK;
SELECT expect('regions-404 the part leaves nothing behind',
  ((SELECT count(*) FROM canon_releases WHERE id BETWEEN 120 AND 139) + (SELECT count(*) FROM division_providers WHERE id BETWEEN 4500 AND 4501)
   + (SELECT count(*) FROM administrative_divisions WHERE id BETWEEN 45000 AND 45499) + (SELECT count(*) FROM own_geometries WHERE id BETWEEN 45000 AND 45499)
   + (SELECT count(*) FROM countries WHERE key IN ('CU', 'DE')) + (SELECT count(*) FROM pg_proc WHERE proname LIKE 't\_release\_%'))::text, '0');

SELECT expect('regions-405 the part leaves nothing behind',
  ((SELECT count(*) FROM division_providers WHERE id = 4600) + (SELECT count(*) FROM administrative_divisions WHERE id BETWEEN 46000 AND 46199)
   + (SELECT count(*) FROM canon_releases WHERE id BETWEEN 140 AND 144) + (SELECT count(*) FROM canon_regions WHERE external_id LIKE 'ground/%')
   + (SELECT count(*) FROM identifiers WHERE scheme = 'wikidata' AND value LIKE 'Q46000__')
   + (SELECT count(*) FROM pg_proc WHERE proname LIKE 't\\_geometry\\_%'))::text, '0');

-- a view of the Nordic countries: Zealand and Denmark made twice of the leaf DK by two editors, Sweden and Norway, and
-- a hand-made Kattegat no member gives ground
SELECT t_user(47001, 'views traveller (fixture)') AS closing_u1 \gset
INSERT INTO world_views (id, name, description) VALUES (47001, 'views Nordic countries (fixture)', 'Zealand and Denmark on one leaf, Sweden, Norway, the Kattegat');
INSERT INTO regions (id, world_view_id, name) VALUES (47015, 47001, 'Nordic countries (views)'), (47014, 47001, 'Kattegat (views)');
INSERT INTO regions (id, world_view_id, name, parent_region_id) VALUES (47010, 47001, 'Zealand (views)', 47015), (47011, 47001, 'Denmark (views)', 47015),
  (47012, 47001, 'Sweden (views)', 47015), (47013, 47001, 'Norway (views)', 47015);
INSERT INTO region_members (region_id, canon_external_id) VALUES (47010, 'DK'), (47011, 'DK'), (47012, 'SE'), (47013, 'NO');

-- replica mode, the operator's and a logical subscriber's apply worker's, fires none of the model's triggers (ORIGIN):
-- the rows arrive as the publisher settled them, and no mark, settle or guard runs again
BEGIN;
SET LOCAL session_replication_role = replica;
INSERT INTO users (id, uuid, display_name, role) VALUES (47002, md5('views admin 47002')::uuid, 'views admin (fixture)', 'admin');
INSERT INTO regions (id, world_view_id, name, parent_region_id) VALUES (47019, 47001, 'Bornholm (views)', 47015);
SELECT expect('regions-406 in replica mode a new region arrives as a row and marks nothing for a commit''s settle: its publisher settled it, and the derived rows arrive beside it',
  (SELECT count(*) FROM dirty_views WHERE txid = pg_current_xact_id() AND region_id = 47019)
  || '/' || (SELECT count(*) FROM settle_due WHERE txid = pg_current_xact_id()), '0/0');
UPDATE users SET role = 'curator' WHERE role = 'admin';
SELECT expect('regions-407 nor does the last-admin guard run there: the demotion its publisher let through is applied as sent',
  (SELECT count(*) FROM users WHERE role = 'admin')::text, '0');
UPDATE world_views SET is_public = true WHERE id = 47001;
SELECT expect('regions-408 nor the view''s publish guard: the view is published as sent, its Kattegat without ground',
  (SELECT is_public FROM world_views WHERE id = 47001)::text, 'true');
ROLLBACK;
SELECT expect('regions-409 the mode ends with its transaction, and what it applied with it: the next case''s session fires every trigger',
  current_setting('session_replication_role') || '/' || (SELECT count(*) FROM users WHERE role = 'admin' AND id = 47002)
  || '/' || (SELECT is_public FROM world_views WHERE id = 47001), 'origin/0/false');

-- Denmark held whole by the canon over its two units held by its children: a brick a child holds is in the child's
-- outline, so the parent's ground is its children's outlines and the bricks no child holds, one coverage, never the
-- leaf's bricks again over them
BEGIN;
INSERT INTO world_views (id, name) VALUES (47070, 'views Denmark over its units (fixture)');
INSERT INTO regions (id, world_view_id, name) VALUES (47071, 47070, 'Denmark whole (views)');
INSERT INTO regions (id, world_view_id, name, parent_region_id) VALUES (47072, 47070, 'Zealand unit (views)', 47071), (47073, 47070, 'Jutland unit (views)', 47071);
INSERT INTO region_members (region_id, canon_external_id) VALUES (47071, 'DK');
INSERT INTO region_members (region_id, provider_id, provider_key) VALUES (47072, 1, 'DNK.1_1'), (47073, 1, 'DNK.2_1');
SELECT settle_now();
SELECT w_outline(47070);
SELECT expect('regions-592 Denmark held whole over its units held by its children: its ground''s parts hold its children''s outlines and none of their bricks again, so they meet edge to edge and sum to its outline',
  (SELECT count(*) FILTER (WHERE EXISTS (SELECT 1 FROM regions c WHERE c.parent_region_id = 47071 AND c.geom = p)) || ':'
          || (abs(sum(ST_Area(p)) - ST_Area((SELECT geom FROM regions WHERE id = 47071))) < 1e-9 * sum(ST_Area(p)))
     FROM unnest(region_ground_parts(47071)) p),
  '2:true');
-- Denmark's ground is the one canon leaf it holds whole: its outline is the leaf's as the release unioned it, and the
-- drawing worker gives it the leaf's shape as the release drew it, never simplified again
SELECT expect('regions-620 a region whose ground is one canon leaf held whole (Denmark over its units) takes the leaf''s outline as its release unioned it, unioned again from nothing',
  (SELECT (region_canon_leaf(r.id) = crid('DK')) || ':' || (r.geom = s.outline)
     FROM regions r JOIN world_views w ON w.id = r.world_view_id
     JOIN shapes s ON s.release_id = w.derived_release_id AND s.canon_region_id = crid('DK')
    WHERE r.id = 47071),
  'true:true');
SET CONSTRAINTS regions_queue_set IMMEDIATE;
SELECT draw_region_sets(47070) + draw_region_sets(47070) + draw_region_sets(47070) AS leaf_sets \gset
SELECT expect('regions-621 its shape is the leaf''s as the release drew it, rungs and all, while its children, units, are drawn by the shape builder',
  :leaf_sets || '/' || (SELECT (x.geom = s.geom AND x.fine = s.fine AND x.medium = s.medium AND x.coarse = s.coarse AND x.overview = s.overview)::text
     FROM shapes x JOIN regions r ON r.id = x.region_id JOIN world_views w ON w.id = r.world_view_id
     JOIN shapes s ON s.release_id = w.derived_release_id AND s.canon_region_id = crid('DK')
    WHERE x.region_id = 47071)
  || '/' || (SELECT count(*) FROM shapes WHERE region_id IN (47072, 47073)),
  '2/true/2');
-- Denmark and Sweden held whole by one region with no children: each leaf is one part, the leaf's outline, never its
-- bricks
INSERT INTO world_views (id, name) VALUES (47075, 'views two leaves whole (fixture)');
INSERT INTO regions (id, world_view_id, name) VALUES (47076, 47075, 'Denmark and Sweden whole (views)');
INSERT INTO region_members (region_id, canon_external_id) VALUES (47076, 'DK'), (47076, 'SE');
SELECT settle_now();
SELECT expect('regions-622 a region holding two canon leaves whole and nothing else has their two outlines as its parts, not their bricks, and no one leaf of its own',
  (SELECT count(*) || ':' || count(*) FILTER (WHERE EXISTS (SELECT 1 FROM shapes s JOIN world_views w ON w.id = 47075
                                                              WHERE s.release_id = w.derived_release_id AND s.canon_region_id IN (crid('DK'), crid('SE')) AND s.outline = p))
     FROM unnest(region_ground_parts(47076)) p)
  || ':' || coalesce(region_canon_leaf(47076)::text, 'none'),
  '2:2:none');
ROLLBACK;

-- an outline a write clears waits for an admin's computation (ADR-0122 d4); no write queues one
SELECT w_outline(47001);
INSERT INTO region_members (region_id, canon_external_id) VALUES (47015, 'FI');
SELECT expect('regions-410 Finland joins the Nordic countries: the commit clears their outline and queues no computation, and the view names the region lacking until an admin asks',
  (SELECT string_agg(name, ',' ORDER BY name) FROM regions WHERE world_view_id = 47001 AND geom IS NULL AND id <> 47014)
  || '/' || (SELECT count(*) FROM geometry_computations WHERE world_view_id = 47001)
  || '/' || (SELECT count(*) FROM view_regions_lacking_ground(47001) x WHERE x = 47015), 'Nordic countries (views)/0/1');

-- Sweden merged into Norway, as in the union of 1814: the change is recorded before the members move, and the
-- successor's width is read as the members will make it
INSERT INTO visits (user_id, region_key_id, notes) VALUES (47001, t_view_key(47012), 'Gamla stan') RETURNING id AS closing_tick \gset
BEGIN;
INSERT INTO region_changes (world_view_id, region_id, region_name, kind, act, successor_region_id)
VALUES (47001, 47012, 'Sweden (views)', 'redrawn', 'merged', 47013) RETURNING id AS closing_union \gset
UPDATE region_members SET region_id = 47013 WHERE region_id = 47012;
DELETE FROM regions WHERE id = 47012;
UPDATE regions SET name = 'Sweden-Norway (views)' WHERE id = 47013;
COMMIT;
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('regions-411 the tick on Sweden, which counted on one leaf, waits lighter on the union''s two, naming the merge (ADR-0219 d6)',
  (SELECT r.name || ':' || coalesce((v.region_change_id = :closing_union)::text, 'plain') FROM visits v JOIN region_keys k ON k.id = v.region_key_id
     JOIN regions r ON r.id = k.region_id WHERE v.id = :closing_tick)
  || '/' || (SELECT string_agg(DISTINCT g.state, ',') FROM visit_ground(47001) g WHERE g.visit_id = :closing_tick), 'Sweden-Norway (views):true/lighter');

-- a key the curators' history names outlives the region (ADR-0040 d7: an act is never rewritten)
SELECT t_view_key(47010) AS closing_k_zealand, t_view_key(47011) AS closing_k_denmark, t_view_key(47014) AS closing_k_kattegat \gset
INSERT INTO curation_log (user_id, act, region_key_id) VALUES (1, 'region_answered', :closing_k_zealand) RETURNING id AS closing_act_zealand \gset
INSERT INTO curation_log (user_id, act, region_key_id) VALUES (1, 'region_answered', :closing_k_kattegat) RETURNING id AS closing_act_kattegat \gset
BEGIN;
INSERT INTO region_changes (world_view_id, region_id, region_name, kind, act, successor_region_id)
VALUES (47001, 47010, 'Zealand (views)', 'redrawn', 'merged', 47011) RETURNING id AS closing_fold \gset
DELETE FROM regions WHERE id = 47010;
COMMIT;
SELECT expect('regions-412 Zealand merged into an equal Denmark: Denmark keeps one key, and the act taken in Zealand still names Zealand''s, emptied, with the merge that folded it',
  (SELECT count(*) FROM region_keys WHERE region_id = 47011)
  || '/' || (SELECT k.label || ':' || coalesce(k.region_id::text, 'no region') || ':' || coalesce((k.region_change_id = :closing_fold)::text, 'no change')
               FROM curation_log l JOIN region_keys k ON k.id = l.region_key_id WHERE l.id = :closing_act_zealand),
  '1/Zealand (views):no region:true');
BEGIN;
INSERT INTO region_changes (world_view_id, region_id, region_name, kind, act) VALUES (47001, 47014, 'Kattegat (views)', 'redrawn', 'deleted') RETURNING id AS closing_gone \gset
DELETE FROM regions WHERE id = 47014;
COMMIT;
SELECT expect('regions-413 the hand-made Kattegat deleted, named by no tick, scope or statement but by an act, keeps its key for the act, with its label and the change',
  (SELECT k.label || ':' || coalesce(k.region_id::text, 'no region') || ':' || coalesce((k.region_change_id = :closing_gone)::text, 'no change')
     FROM curation_log l JOIN region_keys k ON k.id = l.region_key_id WHERE l.id = :closing_act_kattegat), 'Kattegat (views):no region:true');

-- two editors draw Funen, a simplified shoreline apart (ADR-0225 d32)
INSERT INTO world_views (id, name, description) VALUES (47002, 'views Danish islands, one editor (fixture)', 'Funen drawn by hand'),
  (47003, 'views Danish islands, another editor (fixture)', 'Funen and its west drawn from a simplified shoreline');
SELECT w_draw(47002, 'Funen (views)', box(10.0, 55.0, 10.9, 55.6)) AS closing_funen_a \gset
SELECT w_draw(47003, 'Funen (views)', box(10.0, 55.0, 10.9, 55.601)) AS closing_funen_b \gset
SELECT w_draw(47003, 'West Funen (views)', box(10.0, 55.0, 10.45, 55.6)) AS closing_funen_west \gset
SELECT expect('regions-414 two editors'' Funen, cut from drawings 0.2 % apart, are one ground and cover each other; West Funen, half of it, is covered by both and covers neither',
  (:closing_funen_b IN (SELECT regions_covering(:closing_funen_a)) AND :closing_funen_a IN (SELECT regions_covering(:closing_funen_b)))
  || '/' || (:closing_funen_b IN (SELECT regions_covering(:closing_funen_a)))
  || '/' || (:closing_funen_west IN (SELECT regions_covering(:closing_funen_a)) AND :closing_funen_a IN (SELECT regions_covering(:closing_funen_west)))
  || '/' || (:closing_funen_a IN (SELECT regions_covering(:closing_funen_west)))
  || '/' || (:closing_funen_west IN (SELECT regions_covering(:closing_funen_a))), 'true/true/false/true/false');

-- no dead region walk, and no one-caller wrapper for a region's hull
BEGIN;
INSERT INTO regions (id, world_view_id, name) VALUES (47016, 47001, 'Kattegat islands (views)');
INSERT INTO regions (id, world_view_id, name, parent_region_id, geom) VALUES (47017, 47001, 'Anholt (views)', 47016, box(11.50, 56.68, 11.65, 56.74));
INSERT INTO regions (id, world_view_id, name, parent_region_id, geom) VALUES (47018, 47001, 'Totten (views)', 47016, box(11.63, 56.70, 11.66, 56.73));
SELECT expect('regions-415 region_path and should_use_hull are gone, and a new region still asks its hull of its open siblings: Anholt, alone, is drawn by its hull; Totten, its tip, which Anholt touches, is not',
  (to_regproc('region_path') IS NULL) || '/' || (to_regproc('should_use_hull') IS NULL)
  || '/' || (SELECT string_agg(name || ':' || uses_hull, ',' ORDER BY id) FROM regions WHERE id IN (47017, 47018)),
  'true/true/Anholt (views):true,Totten (views):false');
ROLLBACK;

-- a release that redraws a leaf clears the outline of a view's region holding it whole, though the region holds the
-- same leaf: Baikonur's lease drawn on its other plot gives Kazakhstan other ground
INSERT INTO world_views (id, name, description) VALUES (47006, 'views Central Asia (fixture)', 'Kazakhstan whole under Central Asia, and the Danish realm beside');
INSERT INTO regions (id, world_view_id, name) VALUES (47040, 47006, 'Central Asia (views)'), (47042, 47006, 'Danish realm (views)');
INSERT INTO regions (id, world_view_id, name, parent_region_id) VALUES (47041, 47006, 'Kazakhstan (views)', 47040);
INSERT INTO region_members (region_id, canon_external_id) VALUES (47041, 'KZ'), (47042, 'DK');
SELECT w_outline(47006);
BEGIN;
SELECT current_release() AS closing_was \gset
SELECT CASE WHEN g.ref = 'baikonur@v1' THEN 'baikonur@v2' ELSE 'baikonur@v1' END AS closing_plot
  FROM canon_rules ru JOIN own_geometries g ON g.id = ru.own_geometry_id WHERE ru.release_id = :closing_was AND ru.region_id = crid('area/baikonur') \gset
SELECT c_copy_release(:closing_was, 145, 'views fixture: Baikonur, another plot', (SELECT situation_on + 1 FROM canon_releases WHERE id = :closing_was));
DELETE FROM canon_rule_donors WHERE release_id = 145 AND rule_id IN (SELECT id FROM canon_rules WHERE release_id = 145 AND region_id = crid('area/baikonur'));
DELETE FROM canon_rules WHERE release_id = 145 AND region_id = crid('area/baikonur');
SELECT c_own(145, 'area/baikonur', :'closing_plot', '{KZ}');
SELECT derive_release(145::smallint) > 0;
SELECT build_canon_shapes(145::smallint) > 0;
SET CONSTRAINTS release_goes_live IMMEDIATE;
UPDATE canon_releases SET state = 'live' WHERE id = 145;
SELECT t_views_due() >= 0 AS views_derived \gset
SELECT settle_now();
SELECT expect('regions-416 the release that redraws Kazakhstan clears the outline of the view''s Kazakhstan, which still holds the leaf whole, and of Central Asia above it; the Danish realm, on ground the release did not redraw, keeps its own',
  (SELECT string_agg(name, ',' ORDER BY name) FROM regions WHERE world_view_id = 47006 AND geom IS NULL)
  || '/' || (SELECT count(*) FROM region_canon WHERE region_id = 47041 AND canon_region_id = crid('KZ') AND whole)
  || '/' || (SELECT derived_release_id FROM world_views WHERE id = 47006),
  'Central Asia (views),Kazakhstan (views)/1/145');
ROLLBACK;

-- the Dogger Bank drawn at sea under the North Sea, under Europe, beside the Danish lands
INSERT INTO world_views (id, name, description) VALUES (47005, 'views Seas of Europe (fixture)', 'the Danish lands, and the North Sea holding the Dogger Bank drawn at sea');
INSERT INTO regions (id, world_view_id, name) VALUES (47030, 47005, 'Europe (views)');
INSERT INTO regions (id, world_view_id, name, parent_region_id) VALUES (47031, 47005, 'Danish lands (views)', 47030), (47032, 47005, 'North Sea (views)', 47030);
INSERT INTO region_members (region_id, canon_external_id) VALUES (47031, 'DK');
SELECT w_draw(47005, 'Dogger Bank (views)', box(2.0, 54.3, 3.2, 55.3), NULL, 47032) AS closing_dogger \gset
SELECT w_outline(47005);
BEGIN;
DELETE FROM region_members WHERE region_id = 47031;
INSERT INTO region_members (region_id, canon_external_id) VALUES (47031, 'DK');
COMMIT;
SELECT expect('regions-417 the Danish lands'' member written again on the same ground clears no outline: Europe and the North Sea, which hold the Dogger Bank drawn at sea, keep theirs, as the Dogger Bank does',
  (SELECT count(*) FILTER (WHERE geom IS NOT NULL) || ' of ' || count(*) FROM regions WHERE world_view_id = 47005), '4 of 4');
SELECT w_redraw(:closing_dogger, box(2.1, 54.4, 3.1, 55.2));
SELECT expect('regions-418 the Dogger Bank drawn again: the commit clears its outline and those of the North Sea and Europe above it, whose ground holds the drawing, and keeps the Danish lands''',
  (SELECT string_agg(name, ',' ORDER BY name) FROM regions WHERE world_view_id = 47005 AND geom IS NULL), 'Dogger Bank (views),Europe (views),North Sea (views)');

-- closing a region leaves its siblings' shapes as they were. Spain and Portugal under Iberia, their border winding 0.15
-- degrees either side of 7 W, drawn as one coverage
INSERT INTO world_views (id, name) VALUES (47004, 'views Iberia (fixture)');
INSERT INTO regions (id, world_view_id, name) VALUES (47020, 47004, 'Iberia (views)');
INSERT INTO regions (id, world_view_id, name, parent_region_id) VALUES (47021, 47004, 'Spain (views)', 47020), (47022, 47004, 'Portugal (views)', 47020);
BEGIN;
UPDATE regions SET geom = t_side(-1), geom_area_km2 = geo_area_km2(t_side(-1)) WHERE id = 47021;
UPDATE regions SET geom = t_side(-9.5), geom_area_km2 = geo_area_km2(t_side(-9.5)) WHERE id = 47022;
COMMIT;
SELECT t_draw() AS shape_sets \gset
SELECT xmin::text || ':' || md5(ST_AsEWKB(medium) || ST_AsEWKB(coarse) || ST_AsEWKB(overview)) AS closing_spain_shape FROM shapes WHERE region_id = 47021 \gset
UPDATE regions SET valid_until = '2024' WHERE id = 47022;
SELECT expect('regions-419 Portugal closed draws nothing, and Spain is not drawn again without it: its shape row stands as it was, every rung keeping the border they shared',
  (SELECT count(*) FROM shapes WHERE region_id = 47022) || '/'
  || (SELECT xmin::text || ':' || md5(ST_AsEWKB(medium) || ST_AsEWKB(coarse) || ST_AsEWKB(overview)) FROM shapes WHERE region_id = 47021),
  '0/' || :'closing_spain_shape');

-- the part's end: its tick, its acts, its views, its keys, its drawings and its traveller removed
DELETE FROM visits WHERE user_id = 47001;
DELETE FROM curation_log WHERE id IN (:closing_act_zealand, :closing_act_kattegat);
DELETE FROM world_views WHERE id BETWEEN 47001 AND 47006;
DELETE FROM region_keys WHERE label LIKE '%(views)';
-- the bricks the part's drawings cut (Funen's): the places on them are marked, so the commit places them again on the
-- bricks that stand
CREATE TEMP TABLE closing_bricks AS
  WITH RECURSIVE x(id) AS (SELECT b.id FROM bricks b JOIN own_geometries g ON g.id IN (b.cut_by, b.own_geometry_id) WHERE g.key LIKE 'drawn/4700_/%'
                           UNION SELECT b.id FROM bricks b JOIN x ON b.parent_brick_id = x.id)
  SELECT id FROM x;
BEGIN;
SELECT mark_places(ARRAY(SELECT DISTINCT place_id FROM place_bricks WHERE brick_id IN (SELECT id FROM closing_bricks)), true);
DELETE FROM place_bricks WHERE brick_id IN (SELECT id FROM closing_bricks);
DELETE FROM region_bricks WHERE brick_id IN (SELECT id FROM closing_bricks);
DELETE FROM bricks WHERE id IN (SELECT id FROM closing_bricks);
COMMIT;
DROP TABLE closing_bricks;
DELETE FROM own_geometries WHERE key LIKE 'drawn/4700_/%';
DELETE FROM users WHERE id = 47001;
SELECT expect('regions-420 the part leaves no view, region, key, act, drawing, computation, place or account of its own',
  (SELECT count(*) FROM world_views WHERE id BETWEEN 47000 AND 47199) || '/' || (SELECT count(*) FROM regions WHERE name LIKE '%(views)')
  || '/' || (SELECT count(*) FROM region_keys WHERE label LIKE '%(views)') || '/' || (SELECT count(*) FROM curation_log WHERE id IN (:closing_act_zealand, :closing_act_kattegat))
  || '/' || (SELECT count(*) FROM own_geometries WHERE key LIKE 'drawn/4700_/%') || '/' || (SELECT count(*) FROM geometry_computations WHERE world_view_id BETWEEN 47000 AND 47199)
  || '/' || (SELECT count(*) FROM places WHERE name LIKE '%(views)') || '/' || (SELECT count(*) FROM users WHERE id BETWEEN 47000 AND 47199),
  '0/0/0/0/0/0/0/0');
