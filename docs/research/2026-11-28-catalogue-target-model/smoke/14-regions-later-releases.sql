-- smoke/14-regions-later-releases.sql: The substrate, the canon, its points of view and the views (model.sql § 5 and §
-- 13), the later releases: the next release with a closed region, its cases, a backfill of an earlier year, and the
-- readers' point of view and release for visits.
-- It runs under the canon's releases. Its cases that run under the provider's mirror are in smoke/04-regions.sql.
-- It holds ADR-0202, ADR-0219, ADR-0224; the canon's D043, D049, D072.
-- Cases regions-162 to regions-242, regions-601, regions-604 to regions-605, regions-642, regions-805 to regions-806.
-- It needs from earlier files:
--   smoke/01-base.sql: the variable :wv
--   smoke/02-time.sql: the helper t_visit_cground
--   smoke/04-regions.sql: the variable :alb_r
--   smoke/09-traveller.sql: the variable :ore_visit
--   smoke/14-regions-first-release.sql: the helpers c_attr, c_compute_views, c_copy_release, c_copy_rules, c_cty,
--     c_ground, c_in, c_own, c_piece, c_read_by, c_rg, c_rgc, c_rprog, c_rules, c_trips, c_user, c_visit; the variables
--     :c_baikonur, :c_besh, :c_caucasus, :c_empoli, :c_europe, :c_firenze, :c_hk, :c_key_artsakh, :c_lviv, :c_simf,
--     :c_stepanakert, :c_thieb, :c_wv_hist, :c_zhing, :cu1, :cu11, :cu12, :cu2, :cu3, :cu5, :cu6, :cv_stk
-- and smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- ---------------------------------------------------------------- release 2024: Stage 2, Artsakh closed, Baikonur redrawn
INSERT INTO canon_releases (id, label, kind, situation_on, published_on, manifest_sha256, own_pov_id)
VALUES (24, '2024', 'release', '2024-12-31', '2025-03-01', 'fixture', pov('canon'));
INSERT INTO canon_release_editions (release_id, provider_id, pin, left_out) VALUES (24, 1, md5('4.1'), '{XCA}');
-- every region of 2022 but Artsakh, under the same id; Spain, Italy and Senegal are now Stage 1 over their Stage 2
-- leaves, whose rules hold their ground
INSERT INTO canon_region_releases (region_id, release_id, stage, parent_region_id, name, wikidata_id, basis, evidence, open, access, access_evidence, lessee_id, lease_until)
SELECT region_id, 24, stage, parent_region_id, name, wikidata_id, basis, evidence, open, access, access_evidence, lessee_id, lease_until FROM canon_region_releases
 WHERE release_id = 22 AND region_id <> crid('area/artsakh');
-- each own geometry with its donors, and the pieces the release lists
SELECT c_copy_rules(22, 24, ARRAY[crid('ES'), crid('IT'), crid('SN'), crid('AZ'), crid('area/artsakh'), crid('area/baikonur')]);
SELECT c_rules(24, 'es/madrid', '+ESP.x-madrid', 'ES'), c_rules(24, 'es/catalonia', '+ESP.x-catalonia', 'ES'), c_rules(24, 'es/andalusia', '+ESP.x-andalusia', 'ES'),
       c_rules(24, 'it/tuscany', '+ITA.x-toscana', 'IT'), c_rules(24, 'it/rest', '+ITA.1_1', 'IT'),
       c_rules(24, 'sn/dakar', '+SEN.1_1', 'SN'), c_rules(24, 'sn/rest', '+SEN.2_1', 'SN'), c_rules(24, 'AZ', '+AZE -AZE.7_1');
SELECT c_own(24, 'area/baikonur', 'baikonur@v2', '{KZ}');
-- the plazas de soberanía once Spain is Stage 2: no autonomous community administers them, and a parent holds no unit
-- of its own, so the release must name the Stage 2 region that holds their land; the fixture takes Andalusia, the coast
-- facing them (asks the canon to name it)
SELECT c_own(24, 'es/andalusia', 'penon-de-alhucemas@v1', '{}'), c_own(24, 'es/andalusia', 'penon-de-velez-de-la-gomera@v1', '{area/ceuta}'),
       c_own(24, 'es/andalusia', 'islas-chafarinas@v1', '{area/melilla}');
UPDATE canon_region_releases SET basis = 'leased area, the lessor''s', evidence = 'secondary', lessee_id = ccid('RU'), lease_until = '2050'
 WHERE release_id = 24 AND region_id = crid('area/baikonur');
-- the release re-states the snapshot it ships, every region's country, with no date of its own (D049)
INSERT INTO attributions (release_id, pov_id, region_id, country_id, no_country_basis)
SELECT 24, pov_id, region_id, country_id, no_country_basis FROM attributions
 WHERE release_id = 22 AND region_id NOT IN (crid('area/artsakh'), crid('ES'), crid('IT'), crid('SN'));
SELECT count(c_attr(24, 'canon', a, c)) FROM (VALUES ('es/madrid','ES'), ('es/catalonia','ES'), ('es/andalusia','ES'),
  ('it/tuscany','IT'), ('it/rest','IT'), ('sn/dakar','SN'), ('sn/rest','SN')) t(a, c);
-- Artsakh is replaced as an entity (a change of power), not redrawn (ADR-0219 d6); the release states it so. Hong
-- Kong is the same region through its own change of sovereignty (1997): a change of power continues a region the
-- release keeps
INSERT INTO canon_correspondence (from_release_id, from_region_id, to_release_id, to_region_id, relation, entity) VALUES
  (22, crid('area/artsakh'), 24, crid('AZ'), 'merged', 'replaced'), (22, crid('HK'), 24, crid('HK'), 'same', 'continues');
SELECT derive_release(24::smallint) > 0;
SELECT expect('regions-162 2024: derived, no problems, the stated correspondence among them', coalesce((SELECT string_agg(problem || ' ' || subject, '; ') FROM release_problems(24::smallint)), 'none'), 'none');
SELECT expect('regions-163 2024: only the redrawn Baikonur cut new bricks; every other cut is the same brick as in 2022',
  (SELECT string_agg(DISTINCT coalesce(d.provider_key, og.key), ',') FROM bricks b LEFT JOIN administrative_divisions d ON d.id = b.division_id LEFT JOIN own_geometries og ON og.id = b.own_geometry_id
    WHERE b.first_release_id = 24), 'KAZ.x');
SELECT expect('regions-164 2024 the bricks show: HK same, Baikonur redrawn, Spain split, Artsakh merged into Azerbaijan',
  (SELECT string_agg(f.external_id || '>' || t.external_id || ':' || dc.relation, ',' ORDER BY f.external_id, t.external_id)
     FROM derived_correspondence(22::smallint, 24::smallint) dc JOIN canon_regions f ON f.id = dc.from_region_id JOIN canon_regions t ON t.id = dc.to_region_id
    WHERE f.external_id IN ('HK', 'area/baikonur', 'ES', 'area/artsakh')),
  'ES>es/andalusia:split,ES>es/catalonia:split,ES>es/madrid:split,HK>HK:same,area/artsakh>AZ:merged,area/baikonur>area/baikonur:redrawn');
SELECT expect('regions-165 the strip the redrawn lease took from Kazakhstan is an overlap, and Kazakhstan is redrawn, not split',
  (SELECT string_agg(t.external_id || ':' || dc.relation, ',' ORDER BY t.external_id) FROM derived_correspondence(22::smallint, 24::smallint) dc JOIN canon_regions t ON t.id = dc.to_region_id WHERE dc.from_region_id = crid('KZ')),
  'KZ:redrawn,area/baikonur:overlap');
-- the curators' placements, read under 2024 before it goes live (a staged release is placed too)
SELECT expect('regions-166 under 2024: thieboudienne stays in Senegal, now divided (somewhere in it); beshbarmak is carried to Kazakhstan; the hats'' Artsakh was replaced, so they are asked',
  coalesce(c_rgc(:c_thieb, 24), '-') || '|' || c_rgc(:c_besh, 24) || '|' || coalesce(c_rgc(:c_zhing, 24), '-') || '|'
  || (SELECT string_agg(p.name || ':' || pa.ask, ',' ORDER BY p.name) FROM placement_asks pa JOIN places p ON p.id = pa.place_id WHERE pa.release_id = 24 AND pa.place_id IN (:c_thieb, :c_besh, :c_zhing)),
  'SN:curator|KZ:curator|-|Zhingyalov hats:placement');
SELECT build_canon_shapes(24::smallint) > 0;
-- published: each traveller marked, none derived at its statement, and until the background pass derives them each
-- reads the rows before it, whole, and no read derives (Stepanakert's traveller: Artsakh, which 2024 replaces, stands in 2022's ground and count)
UPDATE canon_releases SET state = 'live' WHERE id = 24;
SELECT t_views_due() >= 0 AS views_derived \gset
SELECT expect('regions-604 2024 published: Stepanakert''s traveller is marked and still reads 2022''s rows, its ground and its count, read today, at 2024 and by the traveller''s own read alike, and the dated reads pair those rows with 2022 too: its countries in 2024 under Azerbaijan''s view and its map by the end of 2024, in the borders the rows stand on',
  current_release() || '/' || (SELECT g.release_id FROM traveller_basis(:cu3) g) || '/' || traveller_marked(:cu3) || '/' || c_ground(:cu3, 24) || '/'
  || (c_ground(:cu3, 24) = c_ground(:cu3, NULL)) || '/' || t_progress(:cu3, 'AZ') || '/' || split_part(t_progress(:cu3, NULL), ' ', 1)
  || '/' || (t_progress(:cu3, NULL) = t_progress(:cu3, NULL, 22)) || '/'
  || (SELECT string_agg(cr.external_id || ':' || vp.paint, ',' ORDER BY cr.external_id) FROM visit_paint(:cu3) vp JOIN canon_regions cr ON cr.id = vp.region_id)
  || '/' || ((SELECT string_agg(c.access || ':' || c.k || ' of ' || c.n, ',') FROM country_progress(:cu3, NULL) c)
             = (SELECT string_agg(c.access || ':' || c.k || ' of ' || c.n, ',') FROM t_progress_in(:cu3, NULL, 22::smallint) c))
  || '/' || coalesce((SELECT string_agg(c.key, ',' ORDER BY c.key) FROM countries_in(:cu3, int4range(d('2024-06-01'), d('2024-06-02')), pov('AZ')) x
                       JOIN countries c ON c.id = x.country_id), 'none')
  || '/' || traveller_release_on(:cu3, d('2024-12-31'))
  || '/' || coalesce((SELECT string_agg(cr.external_id || ':' || m.paint, ',' ORDER BY cr.external_id) FROM map_by(:cu3, d('2024-12-31')) m
                       JOIN canon_regions cr ON cr.id = m.region_id), 'nothing'),
  '24/22/true/area/artsakh:counted/true/0 of 3/1/true/area/artsakh:visited/true/AZ/22/area/artsakh:visited');
SELECT t_settle_travellers(100000) >= 1 AS stk_settled \gset
SELECT expect('regions-605 the batches derive the traveller in 2024: Artsakh closed, the 2024 trip counting Azerbaijan, nothing pending, in step; the dated reads now pair the rows with 2024',
  :'stk_settled' || '/' || (SELECT g.release_id FROM traveller_basis(:cu3) g) || '/' || traveller_marked(:cu3) || '/' || c_ground(:cu3, NULL) || '/'
  || t_progress(:cu3, 'AZ') || '/' || (SELECT count(*) FROM traveller_drift(:cu3)) || '/'
  || (SELECT string_agg(cr.external_id || ':' || vp.paint, ',' ORDER BY cr.external_id) FROM visit_paint(:cu3) vp JOIN canon_regions cr ON cr.id = vp.region_id)
  || '/' || coalesce((SELECT string_agg(c.key, ',' ORDER BY c.key) FROM countries_in(:cu3, int4range(d('2024-06-01'), d('2024-06-02')), pov('AZ')) x
                       JOIN countries c ON c.id = x.country_id), 'none')
  || '/' || traveller_release_on(:cu3, d('2024-12-31'))
  || '/' || coalesce((SELECT string_agg(cr.external_id || ':' || m.paint, ',' ORDER BY cr.external_id) FROM map_by(:cu3, d('2024-12-31')) m
                       JOIN canon_regions cr ON cr.id = m.region_id), 'nothing'),
  't/24/false/AZ:counted,area/artsakh:closed/1 of 3/0/AZ:visited/AZ/24/AZ:visited');
SELECT c_compute_views();
SELECT expect('regions-167 2024 is live and current; 2022 stays live for the days it covers', current_release() || '/' || (SELECT state FROM canon_releases WHERE id = 22) || '/' || release_days(22::smallint)::text,
  '24/live/' || int4range(d('2022-01-01'), d('2024-01-01'))::text);

-- ---------------------------------------------------------------- the cases under 2024
SELECT expect('regions-168 Hong Kong: one region through both releases, a change of power continues it', c_rg(:c_hk, 22) || '/' || c_rg(:c_hk, 24) || '/' || c_cty(:c_hk), 'HK/HK/HK');

-- Hong Kong across the handover of 1 July 1997. The UK's point of view states the territory the UK's in the release of
-- 1996 and China's in the release of 1997, which speaks for its whole year (D049), where the canon's own view keeps one
-- region through both. A trip reads the release of its days under the view asked, and today's map paints the ground by
-- today's release, whichever country the trip's day gave it
BEGIN;
INSERT INTO points_of_view (key, kind, party_country_id, source) VALUES ('GB', 'party', ccid('GB'), 'Natural Earth POV');
SELECT c_copy_release(22, 640, '1996 (fixture)', '1996-12-31');
SELECT c_copy_release(22, 641, '1997 (fixture)', '1997-12-31');
SELECT c_attr(640, 'GB', 'HK', 'GB'), c_attr(641, 'GB', 'HK', 'CN');
SELECT count(*) FILTER (WHERE derive_release(r) > 0) = 2 AS hk_derived, count(*) FILTER (WHERE build_canon_shapes(r) > 0) = 2 AS hk_drawn FROM unnest('{640,641}'::smallint[]) r;
UPDATE canon_releases SET state = 'live' WHERE id IN (640, 641);
SET CONSTRAINTS release_goes_live IMMEDIATE;
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000084001', 'Hong Kong traveller (fixture)', 'user') RETURNING id AS hk_user \gset
SELECT c_visit(:hk_user, :c_hk, '1996-12-30', '1997-06-15', '1997-07-02') AS hk_visit \gset
SELECT expect('regions-805 Hong Kong across 1 July 1997: under the UK''s view the trip of 1996 reads GB and those of 1997 CN, the 1997 release speaking for its whole year; the canon keeps HK on every day; today''s map paints the ground counted under today''s release',
  c_trips(:hk_visit, 'GB') || ' | ' || c_trips(:hk_visit) || ' | ' || c_ground(:hk_user, current_release()::int),
  '1996-12-30:GB 1997-06-15:CN 1997-07-02:CN | 1996-12-30:HK 1997-06-15:HK 1997-07-02:HK | HK:counted');
ROLLBACK;
SELECT expect('regions-806 the part leaves nothing behind: no release, view, user or visit of it',
  (SELECT count(*) FROM canon_releases WHERE id BETWEEN 640 AND 649) || '/' || (SELECT count(*) FROM points_of_view WHERE key = 'GB') || '/'
  || (SELECT count(*) FROM users WHERE uuid::text LIKE '00000000-0000-4000-8000-000000084%') || '/'
  || (SELECT count(*) FROM visits WHERE user_id = :hk_user), '0/0/0/0');
SELECT expect('regions-169 Artsakh: the place Stepanakert lies in Azerbaijan''s leaf in 2024 (where it is, not where a visit counts); the 2019 trip reads x-artsakh by the 2017 release, whose days hold 2019, the 2024 one AZ',
  c_rg(:c_stepanakert, 24) || '/' || c_trips(:cv_stk) || '/' || c_trips(:cv_stk, 'AZ'),
  'AZ/2019-05-01:x-artsakh 2024-06-01:AZ/2019-05-01:AZ 2024-06-01:AZ');
-- #2579 (2026-11-17), ADR-0219 d6: a change is a redrawing or a replacement of the entity, and only a redrawing carries a
-- visit over. Artsakh, dissolved on 1 January 2024, is a change of power: the release records it as replaced, so a trip
-- of 2019 stays on Artsakh, closed, and is never counted toward Azerbaijan. The trip of 2024 stood in Azerbaijan
SELECT expect('regions-170 Artsakh: under 2024 the 2019 trip stays on the closed Artsakh; only the 2024 trip counts Azerbaijan, 1 of 3', t_progress(:cu3, 'AZ', 24) || '/' || c_ground(:cu3, 24), '1 of 3/AZ:counted,area/artsakh:closed');
SELECT c_user('a traveller in Stepanakert in 2019 only') AS cu_stk19 \gset
SELECT c_visit(:cu_stk19, :c_stepanakert, '2019-05-01') AS cv_stk19 \gset
SELECT expect('regions-171 a visit of 2019 only counts for Artsakh, closed, and Azerbaijan''s k of N on today''s layer leaves it out: 0 of 3, under every point of view',
  c_ground(:cu_stk19, 24) || '/' || t_progress(:cu_stk19, 'AZ', 24) || '/' || t_progress(:cu_stk19, 'AZ', 24, 'AZ'), 'area/artsakh:closed/0 of 3/0 of 3');
SELECT expect('regions-172 the release records which of the two each change is: Artsakh into Azerbaijan replaced, Spain''s split and Baikonur''s redrawing continue',
  (SELECT string_agg(f.external_id || '>' || t.external_id || ':' || cc.relation || '/' || cc.entity, ',' ORDER BY f.external_id, t.external_id)
     FROM canon_correspondence cc JOIN canon_regions f ON f.id = cc.from_region_id JOIN canon_regions t ON t.id = cc.to_region_id
    WHERE cc.from_release_id = 22 AND cc.to_release_id = 24 AND f.external_id IN ('area/artsakh', 'ES', 'area/baikonur'))
  || '|' || (SELECT string_agg(DISTINCT f.external_id || ':' || dc.relation, ',') FROM derived_correspondence(22::smallint, 24::smallint) dc
               JOIN canon_regions f ON f.id = dc.from_region_id WHERE f.external_id IN ('ES', 'area/baikonur')),
  'area/artsakh>AZ:merged/replaced|ES:split,area/baikonur:redrawn');
-- a change of country closes the region too (#2579): Crimea visited in 2013, Ukraine's then; under the canon's view it is
-- Russia's today, so the visit is closed there and counts toward neither; under Ukraine's view nothing changed
SELECT c_user('a traveller in Crimea in 2013') AS cu_crim13 \gset
SELECT c_visit(:cu_crim13, :c_simf, '2013-07-01') AS cv_crim13 \gset
SELECT expect('regions-173 Crimea in 2013: closed under the canon''s view, never counted for Russia; counted for Ukraine under Ukraine''s',
  (SELECT string_agg(coalesce(cr.external_id, '-') || ':' || g.state, ',') FROM t_ground_in(:cu_crim13, 24::smallint) g LEFT JOIN canon_regions cr ON cr.id = g.region_id)
  || '/' || t_progress(:cu_crim13, 'RU', 24) || '/' || (SELECT string_agg(coalesce(cr.external_id, '-') || ':' || g.state, ',') FROM t_ground_in(:cu_crim13, 24::smallint, pov('UA')) g LEFT JOIN canon_regions cr ON cr.id = g.region_id)
  || '/' || t_progress(:cu_crim13, 'UA', 24, 'UA'), 'area/crimea:closed/0 of 2/area/crimea:counted/1 of 2');
-- a member names a canon region by its stable external id, held to canon_regions: a typo is refused, never an empty
-- member
SELECT expect_error('regions-174 a member naming a canon region no release has (UAA for UA) is refused', format('INSERT INTO region_members (region_id, canon_external_id) VALUES (%s, %L)', :c_caucasus, 'UAA'), '23503');
SELECT expect('regions-175 a grouping naming the closed region keeps its ground: the South Caucasus holds Azerbaijan''s whole leaf and Nakhchivan',
  (SELECT string_agg(cr.external_id || ':' || rc.whole, ',' ORDER BY cr.external_id) FROM region_canon rc JOIN canon_regions cr ON cr.id = rc.canon_region_id JOIN regions vg ON vg.id = rc.region_id JOIN world_views vw ON vw.id = vg.world_view_id AND vw.derived_release_id = 24 WHERE rc.region_id = :c_caucasus)
  || '/' || (SELECT count(*) FROM view_regions_lacking_ground(:c_wv_hist)), 'AZ:true,rule/az-nakhchivan:true/0');
SELECT expect('regions-176 Spain under 2024 (Stage 2): Madrid 1 of 5, under Morocco''s view 1 of 3; Morocco under its own view 0 of 5',
  t_progress(:cu1, 'ES', 24) || ', ' || t_progress(:cu1, 'ES', 24, 'MA') || ', ' || t_progress(:cu1, 'MA', 24, 'MA'), '1 of 5, 1 of 3, 0 of 5');
SELECT expect('regions-177 Tuscany: Empoli in the leaf it/tuscany; Italy 1 of 2; the province Firenze lies within that one leaf',
  c_rg(:c_empoli, 24) || '/' || t_progress(:cu6, 'IT', 24) || '/' || (SELECT string_agg(cr.external_id || ':' || rc.whole, ',') FROM region_canon rc JOIN canon_regions cr ON cr.id = rc.canon_region_id JOIN regions vg ON vg.id = rc.region_id JOIN world_views vw ON vw.id = vg.world_view_id AND vw.derived_release_id = 24 WHERE rc.region_id = :c_firenze),
  'it/tuscany/1 of 2/it/tuscany:false');
-- a province view counts nothing: its regions are divisions below a leaf, k of 1 of their leaf
SELECT expect('regions-178 Firenze counts its one leaf: 1 of 1 for Empoli''s visitor', c_rprog(:cu6, :c_firenze), '1 of 1');
SELECT expect('regions-179 Dakar under 2024: Senegal is two leaves, 1 of 2; thieboudienne is still in Senegal', t_progress(:cu11, 'SN', 24) || '/' || c_rg(:c_thieb, 24), '1 of 2/SN');
SELECT expect('regions-180 Baikonur, redrawn, is still its own leaf of Kazakhstan', c_rg(:c_baikonur, 24) || '/' || t_progress(:cu5, 'KZ', 24), 'area/baikonur/2 of 2');
-- a tick on a canon region is read forward: HK continues and counts; Senegal, divided since, is somewhere in it;
-- Artsakh, replaced as an entity, is closed
SELECT expect('regions-181 the canon region ticks of 2022 under 2024: Hong Kong carried, Senegal split, and the tick on Artsakh stays on the closed region, never on Azerbaijan (#2579)', c_ground(:cu12, 24), 'HK:counted,SN:lighter,area/artsakh:closed');
-- a release states its snapshot without dates: what it covers is its own years, and the days before read the release
-- that covers them
SELECT expect('regions-182 each release speaks for its own years: Lviv reads UA in 2019 by the 2017 release, and UA today by 2024',
  c_cty(:c_lviv, NULL, '2019-01-01') || '/' || c_read_by(:c_lviv, NULL, '2019-01-01') || '/' || c_cty(:c_lviv) || '/' || c_read_by(:c_lviv, NULL, '2026-06-01'), 'UA/217/UA/24');
-- a live release keeps what it states, so the restatement is a release of its own: 2024 imported again and published
-- over it, which withdraws the 2024 it corrects (D049), then rolled back
BEGIN;
SELECT c_copy_release(24, 89, '2024 restated');
SELECT derive_release(89::smallint) > 0;
SELECT build_canon_shapes(89::smallint) > 0;
SET CONSTRAINTS release_goes_live IMMEDIATE;
UPDATE canon_releases SET state = 'live' WHERE id = 89;
SELECT t_views_due() >= 0 AS views_derived \gset
SELECT expect('regions-183 2024 restated replaces 2024, which is withdrawn: 2024 reads UA by the restatement, and 2017 still reads 2019',
  current_release() || '/' || (SELECT state FROM canon_releases WHERE id = 24) || '/' || c_cty(:c_lviv, NULL, '2024-06-01') || '@' || c_read_by(:c_lviv, NULL, '2024-06-01')
  || '/' || c_cty(:c_lviv, NULL, '2019-01-01'), '89/withdrawn/UA@89/UA');
ROLLBACK;

-- a visit dated before the first release shows no country, never a guess; later the canon publishes a few past releases
-- by its own rules, CShapes the drawing source (#616)
SELECT expect('regions-184 before any past release, Lviv in 1935 reads no country, and nothing is guessed', coalesce(c_cty(:c_lviv, NULL, '1935-06-01'), 'none'), 'none');
-- ---------------------------------------------------------------- backfill: the ground as it stood in 1935, where it differs
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (11, 'backfill-1935', 'backfill', '1935-12-31', pov('canon'));
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (11, 1, md5('4.1'));
SELECT c_rules(11, 'hist/lwow-voivodeship', '+UKR.x-lviv');
SELECT c_attr(11, 'canon', 'hist/lwow-voivodeship', 'PL');
SELECT derive_release(11::smallint) > 0;
SELECT expect('regions-185 the backfill: derived, no problems though it names one unit, and the current release stays 2024',
  coalesce((SELECT string_agg(problem || ' ' || subject, '; ') FROM release_problems(11::smallint)), 'none') || '/' || current_release(), 'none/24');
SELECT build_canon_shapes(11::smallint) > 0;
UPDATE canon_releases SET state = 'live' WHERE id = 11;
SELECT t_views_due() >= 0 AS views_derived \gset
SELECT expect('regions-186 once the canon publishes a past release, Lviv in 1935 reads PL', c_cty(:c_lviv, NULL, '1935-06-01'), 'PL');
SELECT c_user('canon traveller 18') AS cu18 \gset
SELECT c_visit(:cu2, :c_lviv, '1935-06-01');
SELECT c_visit(:cu18, :c_lviv, '1935-06-01', '2019-01-01') AS cv_lviv \gset
SELECT expect('regions-187 Lviv: 1935 under the backfill, 2019 under the canon, 1950 stated by no release',
  c_cty(:c_lviv, NULL, '1935-06-01') || '/' || c_cty(:c_lviv, NULL, '2019-01-01') || '/' || coalesce(c_cty(:c_lviv, NULL, '1950-01-01'), 'none'), 'PL/UA/none');
SELECT expect('regions-188 Lviv: the visit of 1935 stood in Poland''s Lwów Voivodeship; a change of country since closes it, so it stays there and counts nowhere today, not for Ukraine (#2579)',
  t_progress(:cu2, 'UA', 24) || '/' || c_ground(:cu2, 24), '0 of 1/hist/lwow-voivodeship:closed');
SELECT expect('regions-189 one visit, two trips: each reads its own day', c_trips(:cv_lviv), '1935-06-01:PL 2019-01-01:UA');
-- the Øresund Bridge of the base fixture, ticked by a place visit: Denmark and Sweden, neither counted
SELECT expect('regions-190 the Øresund Bridge under 2024 lies on two leaves and counts neither by itself', (SELECT string_agg(DISTINCT cr.external_id || ':' || g.state, ',') FROM t_ground_in(2, 24::smallint) g JOIN canon_regions cr ON cr.id = g.region_id WHERE g.visit_id = :ore_visit),
  'DK:several,SE:several');
-- ---------------------------------------------------------------- V8C (visits): the readers' point of view and release
-- The visit cases that need the canon's releases: a region's countries, and a tick where a release must speak. Users 8211-8214, removed at the end; the one attribution added is removed too.
SELECT t_user(8211, 'tasting canon traveller') AS visit_cu1, t_user(8212, 'tasting canon traveller 2') AS visit_cu2,
       t_user(8213, 'tasting canon traveller 3') AS visit_cu3, t_user(8214, 'tasting canon traveller 4') AS visit_cu4 \gset
-- Ukraine ticked under 2022 and again under 2024 is one tick
SELECT expect('regions-191 one key names Ukraine, whichever release the tick was made in', (t_canon_key('UA') = t_canon_key('UA'))::text, 'true');
SELECT expect_error('regions-192 a second key on Ukraine is refused', format('INSERT INTO region_keys (canon_region_id, label) VALUES (%s, %L)', crid('UA'), 'Ukraine (2024)'), '23505');
INSERT INTO visits (user_id, region_key_id) VALUES (:visit_cu1, t_canon_key('UA'));
SELECT expect_error('regions-193 a second tick of Ukraine, made under 2024, is the same tick', format('INSERT INTO visits (user_id, region_key_id) VALUES (%s, %s)', :visit_cu1, t_canon_key('UA')), '23505');
-- a trip on days its country or canon region did not stand is refused, and none is later than next year
INSERT INTO visits (user_id, country_id, country_pov_id, country_release_id) VALUES (:visit_cu1, ccid('XK'), pov('canon'), 22) RETURNING id AS visit_xk \gset
SELECT expect_error('regions-194 Kosovo, ticked as a country, takes no trip of 1999: it stands from 17 February 2008', format('INSERT INTO visit_trips (visit_id, trip_date) VALUES (%s, %L)', :visit_xk, '1999-07'), '23514');
SELECT expect_error('regions-195 nor one of 2150: a trip is dated to next year at the latest (ADR-0202 d2)', format('INSERT INTO visit_trips (visit_id, trip_date) VALUES (%s, %L)', :visit_xk, '2150'), '23514');
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:visit_xk, '2019-06');
SELECT expect('regions-196 a trip of June 2019 fits, and counts Kosovo''s leaf', t_visit_cground(:visit_cu1, :visit_xk, 24), 'area/kosovo:counted');
INSERT INTO visits (user_id, region_key_id) VALUES (:visit_cu2, :c_key_artsakh) RETURNING id AS visit_art \gset
SELECT expect_error('regions-197 Artsakh, ticked as 2022 drew it, takes no trip of 2025: the release that speaks for 2025 replaced it', format('INSERT INTO visit_trips (visit_id, trip_date) VALUES (%s, %L)', :visit_art, '2025-05'), '23514');
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:visit_art, '2023-05');
SELECT expect('regions-198 a trip of May 2023 to it fits', (SELECT count(*) FROM visit_trips WHERE visit_id = :visit_art)::text, '1');
-- the point of view reaches every reader: a grouping's progress and the map's paint (Crimea in 2013)
SELECT expect('regions-199 Crimea, visited in 2013, counts in Europe under Ukraine''s view and not under the canon''s, and paints so',
  (SELECT k FROM view_paint(:cu_crim13, (SELECT g.world_view_id FROM regions g WHERE g.id = :c_europe), pov('UA'), :c_europe)) || '/' || (SELECT k FROM view_paint(:cu_crim13, (SELECT g.world_view_id FROM regions g WHERE g.id = :c_europe), NULL, :c_europe))
  || '/' || coalesce((SELECT string_agg(cr.external_id || ':' || vp.paint, ',') FROM visit_paint(:cu_crim13, pov('UA')) vp JOIN canon_regions cr ON cr.id = vp.region_id), 'nothing')
  || '/' || coalesce((SELECT string_agg(cr.external_id || ':' || vp.paint, ',') FROM visit_paint(:cu_crim13) vp JOIN canon_regions cr ON cr.id = vp.region_id), 'nothing'),
  '1/0/area/crimea:visited/nothing');
-- the view's exceptions follow the tick: the tick of 2013 taken away, Ukraine's view paints nothing of Crimea and keeps no
-- exception of its own, the rows in step; the tick restored as it was
BEGIN;
SELECT count(*) AS crim_pov0 FROM traveller_paint_pov WHERE user_id = :cu_crim13 \gset
DELETE FROM visits WHERE id = :cv_crim13;
SELECT expect('regions-642 Crimea''s tick of 2013 taken away: Ukraine''s view paints nothing there and keeps no exception of its own, the stored rows in step',
  (:crim_pov0 > 0) || '/' || coalesce((SELECT string_agg(cr.external_id || ':' || vp.paint, ',') FROM visit_paint(:cu_crim13, pov('UA')) vp JOIN canon_regions cr ON cr.id = vp.region_id), 'nothing')
  || '/' || (SELECT count(*) FROM traveller_paint_pov WHERE user_id = :cu_crim13)
  || '/' || (SELECT count(*) FROM traveller_drift(:cu_crim13) d WHERE d.family IN ('pov', 'pov_paint')),
  'true/nothing/0/0');
ROLLBACK;
-- a point of view that states no row for a region reads the release's own: the 2013 release states no claim of Russia's
-- on Crimea, so Russia's view reads it Ukraine's; the 2014 release states one
SELECT expect('regions-200 under Russia''s view, Crimea is Ukraine''s in 2013 and Russia''s in 2019, in each of the three readers',
  c_cty(:c_simf, 'RU', '2013-07-01') || '/' || c_cty(:c_simf, 'RU', '2019-01-01')
  || '/' || (SELECT string_agg(c.key, ',') FROM region_countries(213::smallint, crid('area/crimea'), pov('RU'), d('2013-07-01')) x JOIN countries c ON c.id = x.country_id)
  || '/' || (EXISTS (SELECT 1 FROM country_leaves(ccid('UA'), 213::smallint, pov('RU'), d('2013-07-01')) l WHERE l.region_id = crid('area/crimea')))::text,
  'UA/RU/UA/true');
-- one read of a release's leaves and their countries, for the map's colours
SELECT expect('regions-201 the map''s one read (attributions_on over the release''s leaves): Crimea RU under the canon''s view, UA under Ukraine''s, each leaf at most once',
  (SELECT c.key FROM attributions_on(24::smallint) x JOIN countries c ON c.id = x.country_id WHERE x.region_id = crid('area/crimea'))
  || '/' || (SELECT c.key FROM attributions_on(24::smallint, pov('UA')) x JOIN countries c ON c.id = x.country_id WHERE x.region_id = crid('area/crimea'))
  || '/' || (SELECT (count(*) = count(DISTINCT x.region_id))::text FROM attributions_on(24::smallint, pov('CY')) x JOIN release_leaves(24::smallint) l ON l.region_id = x.region_id),
  'RU/UA/true');
-- two country ticks under two points of view are two
INSERT INTO visits (user_id, country_id, country_pov_id, country_release_id) VALUES (:visit_cu3, ccid('CY'), pov('CY'), 22), (:visit_cu3, ccid('CY'), pov('x-northern-cyprus'), 22);
SELECT expect('regions-202 "Cyprus" under Cyprus''s view and under the north''s are two ticks, each read under its own view',
  (SELECT count(*) FROM live_visits WHERE user_id = :visit_cu3) || '/' || c_ground(:visit_cu3, 22), '2/CY:counted,CY:lighter,area/akrotiri-dhekelia:lighter,area/northern-cyprus:lighter');
-- a country tick reads the release of its trip, else the one it was made in
INSERT INTO visits (user_id, country_id, country_pov_id, country_release_id) VALUES (:visit_cu2, ccid('x-artsakh'), pov('x-artsakh'), 22) RETURNING id AS visit_xa \gset
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:visit_xa, '2022-09');
SELECT expect('regions-203 Artsakh ticked as a country under 2022 is taken, though it ended on 1 January 2024; its 2022 trip stands on its leaf, counted on 2022''s map, which states the end of 2022 and never changes (D049), closed under 2024, which replaced it',
  t_visit_cground(:visit_cu2, :visit_xa, 22) || '/' || t_visit_cground(:visit_cu2, :visit_xa, 24), 'area/artsakh:counted/area/artsakh:closed');
INSERT INTO visits (user_id, country_id, country_pov_id, country_release_id) VALUES (:visit_cu4, ccid('x-artsakh'), pov('x-artsakh'), 22) RETURNING id AS visit_xa_undated \gset
SELECT expect('regions-204 with no trip, it reads the release it was made in: Artsakh''s leaf, closed under 2024, never Azerbaijan''s',
  t_visit_cground(:visit_cu4, :visit_xa_undated, 24) || '/' || (SELECT k FROM t_progress_in(:visit_cu4, 'AZ', 24::smallint)), 'area/artsakh:closed/0');
DELETE FROM users WHERE id BETWEEN 8211 AND 8214;
-- an own point whose circle crosses a border counts no side (stands here on the Zambezi)
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (:cu18, 'the Victoria Falls Bridge', ST_SetSRID(ST_MakePoint(25.86, -17.928), 4326), 2000, 'map');
SELECT expect('regions-205 an own point within 2 km of both banks counts neither', (SELECT string_agg(DISTINCT cr.external_id || ':' || g.state, ',') FROM t_ground_in(:cu18, 24::smallint) g JOIN canon_regions cr ON cr.id = g.region_id WHERE g.own_point IS NOT NULL),
  'ZM:several,ZW:several');
-- the source's country is tested against the leaves the ground holds: a pin on the Nakhchivan bank, Azerbaijan's by
-- Wikidata, is asked nothing, though Iran is 550 m away across the river (the Aras chapel, is the other bank)
SELECT t_wd_place(NULL, 'Julfa, on the Nakhchivan bank', 45.6300, 38.9600, '{AZ}', NULL) AS c_julfa \gset
SELECT expect('regions-206 Julfa: Azerbaijan''s leaf, as Wikidata says, and nothing asked', c_rg(:c_julfa, 24) || '/' || (SELECT count(*) FROM placement_asks WHERE place_id = :c_julfa), 'rule/az-nakhchivan/0');
-- one ISO code, two entries in time: CS was Czechoslovakia until 1993 and Serbia and Montenegro in 2003-2006
INSERT INTO countries (key, iso_code, item, name, kind, valid_from, valid_until) VALUES
  ('x-czechoslovakia', 'CS', 'Q33946', 'Czechoslovakia', 'historical_state', '1918-10-28', '1992-12-31'),
  ('x-serbia-and-montenegro', 'CS', 'Q37024', 'Serbia and Montenegro', 'historical_state', '2003-02-04', '2006-06-04');
SELECT expect('regions-207 the registry holds both CS entries, each on its own days', (SELECT string_agg(key, ',' ORDER BY lower(valid)) FROM countries WHERE iso_code = 'CS'), 'x-czechoslovakia,x-serbia-and-montenegro');
-- a release with problems does not go live (ADR-0224 d7)
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (96, 'publish probe', 'release', '2032-12-31', pov('canon'));
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (96, 1, md5('4.1'));
SELECT c_rules(96, 'UA', '+UKR');
SELECT derive_release(96::smallint) > 0;
SELECT expect_error('regions-208 a release whose units lie in no region, or whose leaves have no country, is not published', 'UPDATE canon_releases SET state = ''live'' WHERE id = 96', '23514');
DELETE FROM canon_releases WHERE id = 96;
SELECT expect('regions-209 after the probes the canon releases are the mirror, the yearly 2007 to 2024 and the backfill', (SELECT string_agg(id || ':' || state, ',' ORDER BY id) FROM canon_releases), '1:withdrawn,11:live,22:live,24:live,207:live,208:live,213:live,214:live,217:live');

-- Fixture ids 8500-8599, releases 85-89;
-- the probes' own geometries: a line across both Danish units at 56° N (Jutland and Zealand), a line with no donor, a
-- band across Taiwan's north that leaves its donor a rim (: Kunashir's), Melilla's own outline, two areas of land no
-- unit holds in the Coral Sea with a winding border between them, sampled every kilometre as a river border is, and a
-- two-islet atoll
INSERT INTO own_geometries (id, key, sha256, shape, geom, whose_line, licence, publisher, land)
SELECT *, CASE WHEN id = 8507 THEN geom END FROM (VALUES
  (8501, 'removal-north-of-56', 'v1', 'line', ST_GeomFromText('LINESTRING(7.9 56.0, 12.9 56.0)', 4326), 'a probe (R01)', 'ODbL-1.0', NULL),
  (8502, 'removal-line-of-no-one', 'v1', 'line', ST_GeomFromText('LINESTRING(15.0 60.0, 15.5 60.0)', 4326), 'a probe (R01)', 'ODbL-1.0', NULL),
  (8503, 'removal-taiwan-band', 'v1', 'area', ST_Multi(ST_MakeEnvelope(119.9, 25.0, 122.1, 25.28, 4326)), 'a probe (R03)', 'CC BY 4.0', 'a fixture source'),
  (8504, 'removal-melilla-whole', 'v1', 'area', (SELECT geom FROM administrative_divisions WHERE provider_id = 1 AND provider_key = 'ESP.7.2_1'), 'a probe (R08)', 'public domain', NULL),
  (8507, 'removal-atoll', 'v1', 'area', ST_Multi(ST_Union(ST_MakeEnvelope(172.0, -20.0, 172.05, -19.95, 4326), ST_MakeEnvelope(172.3, -20.0, 172.35, -19.95, 4326))), 'a probe (S01)', 'public domain', NULL)) t(id, key, sha256, shape, geom, whose_line, licence, publisher);
INSERT INTO own_geometries (id, key, sha256, shape, geom, whose_line, licence, land)
SELECT *, geom FROM (
SELECT 8505, 'removal-pacific-west', 'v1', 'area', ST_Multi(ST_SetSRID(ST_MakePolygon(ST_MakeLine(ARRAY[ST_MakePoint(168.0, -34.0)] || z.pts || ARRAY[ST_MakePoint(168.0, -32.0), ST_MakePoint(168.0, -34.0)])), 4326)), 'a probe (S01)', 'public domain'
  FROM (SELECT array_agg(ST_MakePoint(169.0 + 0.15 * sin(i * 0.09), -34.0 + i * 0.01) ORDER BY i) AS pts FROM generate_series(0, 200) i) z
UNION ALL
SELECT 8506, 'removal-pacific-east', 'v1', 'area', ST_Multi(ST_SetSRID(ST_MakePolygon(ST_MakeLine(z.pts || ARRAY[ST_MakePoint(170.0, -31.0), ST_MakePoint(171.0, -33.0), ST_MakePoint(170.0, -34.5), z.pts[1]])), 4326)), 'a probe (S01)', 'public domain'
  FROM (SELECT array_agg(ST_MakePoint(169.0 + 0.15 * sin(i * 0.09), -34.0 + i * 0.01) ORDER BY i) AS pts FROM generate_series(0, 200) i) z
) t(id, key, sha256, shape, geom, whose_line, licence);
-- a land provider beside GADM, keyed as its loader states its units (a fixture box in the Southern Ocean, where no
-- other unit lies)
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence) VALUES (8500, 'removal second provider (fixture)', 'land', 'removal', md5('removal'), '2026-11-23', 'fixture');
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2) VALUES
  (8510, NULL, 'Türkiye', 8500, 'TUR', 0, true, NULL, NULL),
  (8517, 8510, 'Ankara', 8500, 'TUR.6_1', 1, false, box(162.0, -55.0, 163.0, -54.0), geo_area_km2(box(162.0, -55.0, 163.0, -54.0)));
SELECT expect('regions-210 the second provider''s unit is a brick', seed_bricks()::text, '1');

-- a staged probe release of GADM 4.1 (85)
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (85, 'removal probe', 'release', '2033-12-31', pov('canon'));
INSERT INTO canon_release_editions (release_id, provider_id, pin, left_out) VALUES (85, 1, md5('4.1'), '{XCA}');
SELECT c_rules(85, 'DK', '+DNK'), c_rules(85, 'TW', '+TWN'), c_rules(85, 'area/melilla', '+ESP.7.2_1'), c_rules(85, 'area/crimea', '+UKR.4_1 +UKR.20_1');
SELECT c_own(85, 'removal/north-denmark', 'removal-north-of-56@v1', '{DK}', ST_SetSRID(ST_MakePoint(9.5, 57.0), 4326)),
       c_own(85, 'removal/no-donor-line', 'removal-line-of-no-one@v1', '{}', ST_SetSRID(ST_MakePoint(15.2, 60.1), 4326)),
       c_own(85, 'removal/taiwan-band', 'removal-taiwan-band@v1', '{TW}'), c_own(85, 'removal/melilla-own', 'removal-melilla-whole@v1', '{area/melilla}'),
       c_own(85, 'removal/pacific-west', 'removal-pacific-west@v1', '{}'), c_own(85, 'removal/pacific-east', 'removal-pacific-east@v1', '{}'),
       c_own(85, 'removal/atoll', 'removal-atoll@v1', '{}');
SELECT c_in(85, 'removal/other-provider');
INSERT INTO canon_rules (release_id, region_id, division_id, role) VALUES (85, crid('removal/other-provider'), 8517, 'include');
-- the canon's Crimea and Ukraine's view of it, each stated for the release's days, as every release states them (D049)
SELECT c_attr(85, 'canon', 'area/crimea', 'RU'), c_attr(85, 'UA', 'area/crimea', 'UA');
-- a donor, and a receiver of a donor's remnants, is a region of the release
SELECT expect_error('regions-211 a donor is a region of the release: one only another release holds (Artsakh) is refused',
  format('INSERT INTO canon_rule_donors (rule_id, release_id, donor_region_id) SELECT id, 85, %s FROM canon_rules WHERE release_id = 85 AND own_geometry_id = 8503', crid('area/artsakh')), '23503');
SELECT expect_error('regions-212 and so is the receiver of its remnants', format('UPDATE canon_rule_donors SET remnants_region_id = %s WHERE release_id = 85 AND donor_region_id = %s', crid('area/artsakh'), crid('TW')), '23503');
SELECT derive_release(85::smallint) > 0;
-- a line splits every brick of every donor it crosses, and each piece goes by its side
SELECT expect('regions-213 the line at 56° N splits both Jutland and Zealand: the north of each to the line''s region, the south of each stays Denmark''s, each piece named by the line and its side',
  (SELECT string_agg((c.region_id = crid('DK'))::text || ':' || d.provider_key || ':' || b.cut_side, ',' ORDER BY c.region_id = crid('DK'), d.provider_key)
     FROM canon_region_bricks c JOIN bricks b ON b.id = c.brick_id JOIN administrative_divisions d ON d.id = b.division_id
    WHERE c.release_id = 85 AND c.region_id IN (crid('DK'), crid('removal/north-denmark')))
  || '/' || (SELECT count(*) FROM canon_region_bricks c JOIN bricks b ON b.id = c.brick_id WHERE c.release_id = 85 AND c.region_id = crid('removal/north-denmark') AND b.cut_by = 8501),
  'false:DNK.1_1:left,false:DNK.2_1:left,true:DNK.1_1:right,true:DNK.2_1:right/2');
SELECT expect('regions-214 a line that takes from no region splits nothing, and the release says so', t_problems(85, 'line that splits nothing'), 'removal-line-of-no-one@v1');
-- what placed a brick is its rule, never its name: Melilla's own area takes Melilla's unit whole
SELECT expect('regions-215 an own area that takes a donor''s unit whole placed it, by its rule',
  (SELECT count(*) FROM canon_region_bricks c JOIN canon_rules ru ON ru.id = c.rule_id WHERE c.release_id = 85 AND ru.own_geometry_id = 8504 AND c.region_id = crid('removal/melilla-own'))
  || '/' || coalesce(t_problems(85, 'own area with no brick'), 'none'), '1/none');
-- a release is cut from the provider editions it states; another edition's units are not its universe
SELECT expect('regions-216 a unit of an edition a release does not state is no unit in no region of it, and a rule naming one is named',
  (SELECT count(*) FROM release_problems(85::smallint) WHERE problem = 'unit in no region' AND subject LIKE 'TUR.%')
  || '/' || t_problems(85, 'rule naming a unit of an edition it does not state'), '0/removal/other-provider: TUR.6_1');
SELECT expect('regions-217 an attribution of a region another view attributes otherwise needs no period of its own: no problem names Crimea (D049)',
  coalesce((SELECT string_agg(problem, ',') FROM release_problems(85::smallint) WHERE subject LIKE 'area/crimea%'), 'none'), 'none');
-- the band leaves Taiwan a rim north of it; a part cut off its donor's main land goes where the release lists it
SELECT expect('regions-218 the rim no listed piece accounts for keeps the release staged', t_problems(85, 'cut-off part no listed piece accounts for'), 'TW at 121.000 25.290, 448.2 km²');
SELECT c_piece(85, 'TW', 'removal/taiwan-band', 121.0, 25.29, 0.04);
SELECT derive_release(85::smallint) > 0;
SELECT expect('regions-219 listed, the rim goes to the band, as a piece, and nothing is left to list',
  (SELECT string_agg(d.provider_key || ':' || b.cut_side || ':' || b.cut_part, ',') FROM canon_region_bricks c JOIN bricks b ON b.id = c.brick_id JOIN administrative_divisions d ON d.id = b.division_id
    WHERE c.release_id = 85 AND c.region_id = crid('removal/taiwan-band') AND c.piece_id IS NOT NULL)
  || '/' || coalesce(t_problems(85, 'cut-off part no listed piece accounts for'), 'none'), 'TWN.x:out:2/none');
SELECT c_piece(85, 'TW', 'TW', 118.35, 24.45, 0.5), c_piece(85, 'TW', 'TW', 150.0, -40.0, 0.01);
SELECT derive_release(85::smallint) > 0;
SELECT expect('regions-220 a listed piece off its area, and one the cut did not produce, are named',
  t_problems(85, 'listed piece off its area') || ' | ' || t_problems(85, 'listed piece the cut did not produce'),
  'TW at 118.350 24.450: 676.9 km² against 5640 | TW at 150.000 -40.000');
-- the release's region rows carry the canon's rule ids and the D043 fields
SELECT expect_error('regions-221 an unsettled holder is stated with the date the area became unsettled (D043)',
  format('UPDATE canon_region_releases SET unsettled_holder_id = %s WHERE release_id = 85 AND region_id = %s', ccid('TW'), crid('TW')), '23514');
SELECT expect('regions-222 a release region carries its rule ids and the D043 fields, a correspondence its reason',
  (SELECT string_agg(table_name || '.' || column_name, ',' ORDER BY table_name, column_name) FROM information_schema.columns WHERE table_schema = 'public'
     AND ((table_name = 'canon_region_releases' AND column_name IN ('rule_ids', 'unsettled_since', 'unsettled_holder_id', 'quiet_years')) OR (table_name = 'canon_correspondence' AND column_name = 'reason'))),
  'canon_correspondence.reason,canon_region_releases.quiet_years,canon_region_releases.rule_ids,canon_region_releases.unsettled_holder_id,canon_region_releases.unsettled_since');
-- the release drawn by the one shape builder, and served only once it is live
SELECT build_canon_shapes(85::smallint) > 0;
SELECT expect('regions-223 every rung of the leaves is one coverage: the jagged border of two areas is simplified once on both sides, where simplifying each alone leaves edges that do not match; the atoll is drawn by its hull, and its real coastline (the islands layer) keeps both islets',
  (SELECT count(*) FROM (SELECT ST_CoverageInvalidEdges(s.medium, 1000) OVER () AS b,
                                ST_CoverageInvalidEdges(s.coarse, 1000) OVER () AS c, ST_CoverageInvalidEdges(s.overview, 1000) OVER () AS o
                           FROM shapes s WHERE s.release_id = 85 AND s.canon_region_id IN (crid('removal/pacific-west'), crid('removal/pacific-east'))) x
    WHERE num_nonnulls(x.b, x.c, x.o) > 0)
  || '/' || ((SELECT count(*) FROM (SELECT ST_CoverageInvalidEdges(ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SimplifyPreserveTopology(s.geom, 5000)), 3)), 1000) OVER () AS e
                                     FROM shapes s WHERE s.release_id = 85 AND s.canon_region_id IN (crid('removal/pacific-west'), crid('removal/pacific-east'))) x WHERE x.e IS NOT NULL) > 0)
  || '/' || (SELECT (hull IS NOT NULL) || ':' || ST_NumGeometries(hull) || ':' || ST_NumGeometries(medium) FROM shapes WHERE release_id = 85 AND canon_region_id = crid('removal/atoll')),
  '0/true/true:1:2');
SELECT expect('regions-224 on the medium (1 km) and coarse (10 km) rungs, the two areas along their winding border neither overlap nor leave a gap, in km2 on the spheroid; simplifying each alone at 5 km overlaps and gaps there by more than a square kilometre each (: Spain and Portugal)',
  (WITH w AS (SELECT * FROM shapes WHERE release_id = 85 AND canon_region_id = crid('removal/pacific-west')),
        e AS (SELECT * FROM shapes WHERE release_id = 85 AND canon_region_id = crid('removal/pacific-east')),
        m AS (SELECT w.geom AS wg, e.geom AS eg, w.medium AS wm, e.medium AS em, w.coarse AS wc, e.coarse AS ec,
                     ST_SimplifyPreserveTopology(w.geom, 5000) AS ws, ST_SimplifyPreserveTopology(e.geom, 5000) AS es,
                     ST_Buffer(ST_Intersection(w.geom, e.geom), 3000) AS near FROM w, e)
   SELECT round((ST_Area(ST_Transform(ST_Intersection(wm, em), 4326)::geography) / 1e6)::numeric, 1)
          || ':' || round((ST_Area(ST_Transform(ST_Intersection(ST_Difference(ST_Union(wg, eg), ST_Union(wm, em)), near), 4326)::geography) / 1e6)::numeric, 1)
          || ':' || round((ST_Area(ST_Transform(ST_Intersection(wc, ec), 4326)::geography) / 1e6)::numeric, 1)
          || ':' || round((ST_Area(ST_Transform(ST_Intersection(ST_Difference(ST_Union(wg, eg), ST_Union(wc, ec)), near), 4326)::geography) / 1e6)::numeric, 1)
          || '/' || (ST_Area(ST_Transform(ST_Intersection(ws, es), 4326)::geography) > 1e6)
          || ':' || (ST_Area(ST_Transform(ST_Intersection(ST_Difference(ST_Union(wg, eg), ST_Union(ws, es)), near), 4326)::geography) > 1e6)
     FROM m),
  '0.0:0.0:0.0:0.0/true:true');
SELECT expect('regions-225 a staged release draws nothing, the live one at the same tile does',
  length(tile_canon_regions(5, 16, 9, json_build_object('release_id', 85))) || '/' || (length(tile_canon_regions(5, 16, 9, json_build_object('release_id', 22))) > 0), '0/true');
SELECT expect('regions-226 the release credits its provider and each own geometry whose licence asks it, once each',
  (SELECT string_agg(credit, ' | ' ORDER BY credit COLLATE "C") FROM release_credits(85::smallint)), 'GADM | a fixture source (CC BY 4.0) | © OpenStreetMap contributors');

-- on the fixture's own releases
SELECT expect('regions-227 2022''s Artsvashen names the pair its remnants go by, donor and receiver (AM>AZ, D072)',
  (SELECT string_agg(d.external_id || coalesce('>' || r.external_id, ''), ',' ORDER BY d.external_id) FROM canon_rule_donors x JOIN canon_regions d ON d.id = x.donor_region_id
     LEFT JOIN canon_regions r ON r.id = x.remnants_region_id JOIN canon_rules ru ON ru.id = x.rule_id JOIN own_geometries og ON og.id = ru.own_geometry_id
    WHERE x.release_id = 22 AND og.ref = 'artsvashen@v1'), 'AM>AZ,AZ');
SELECT expect_error('regions-228 a live release is not derived again', 'SELECT derive_release(22::smallint)', '23514');
SELECT expect_error('regions-229 nor is what it states edited: a region''s words', format('UPDATE canon_region_releases SET basis = %L WHERE release_id = 22 AND region_id = %s', 'probe', crid('CY')), '23514');
SELECT expect_error('regions-230 its attributions', format('DELETE FROM attributions WHERE release_id = 22 AND region_id = %s', crid('CY')), '23514');
SELECT expect_error('regions-231 its universe', 'UPDATE canon_release_editions SET left_out = ''{}'' WHERE release_id = 22', '23514');
SELECT expect_error('regions-232 a live release is never staged again', 'UPDATE canon_releases SET state = ''staged'' WHERE id = 22', '23514');
-- the newest live release, whose regions no later release's correspondence names: nothing else holds it back
SELECT expect_error('regions-601 nor deleted, the newest live release too: it is withdrawn by the release that replaces it going live, so the travellers who stood on its days keep their ground',
  'DELETE FROM canon_releases WHERE id = (SELECT r.id FROM canon_releases r WHERE r.state = ''live''
     AND NOT EXISTS (SELECT 1 FROM canon_correspondence c WHERE c.from_release_id = r.id) ORDER BY r.situation_on DESC, r.id DESC LIMIT 1)', '23514');
SELECT expect_error('regions-233 a release is imported staged', format('INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id, state) VALUES (88, %L, %L, %L, %s, %L)',
  'removal live import', 'release', '2034-12-31', pov('canon'), 'live'), '23514');
-- going live marked the member it could not re-key due (questions_due); the opener, publishing's after-step, asks it
SELECT (SELECT count(*) FROM questions_due WHERE ask = 'member' AND canon_region_id = crid('mirror:DNK.1_1')) AS rk_member_due \gset
SELECT t_open_due('member') >= 0;
SELECT expect('regions-234 the first release re-keyed the views built on the mirror: the mirror''s Albania, all the fixture''s Albania, is the release''s AL, and its Zealand, a part of Denmark now, is marked due, asked in the queue with DK offered and keeps its ground',
  (SELECT count(*) FROM region_members WHERE canon_external_id = 'mirror:ALB.x') || ':' || (SELECT canon_external_id FROM region_members WHERE region_id = :alb_r)
  || '/' || (SELECT string_agg(DISTINCT f.external_id || ':' || (SELECT string_agg(o.external_id, '|' ORDER BY o.external_id) FROM member_offers(q.id) mo JOIN canon_regions o ON o.id = mo.region_id), ',')
               FROM queue qu JOIN questions q ON q.id = qu.question_id JOIN region_members rm ON rm.id = q.region_member_id JOIN canon_regions f ON f.id = q.canon_region_id
              WHERE qu.ask = 'member' AND rm.region_id IN (SELECT id FROM regions WHERE world_view_id = :wv) AND f.external_id = 'mirror:DNK.1_1')
  || '/' || (SELECT count(*) FROM view_regions_lacking_ground(:wv)) || '/' || (:rk_member_due > 0),
  '0:AL/mirror:DNK.1_1:DK/0/true');
SELECT expect('regions-235 no column states twice what a release states once, and a closed region reads the name its last release gave it',
  coalesce((SELECT string_agg(table_name || '.' || column_name, ',') FROM information_schema.columns WHERE table_schema = 'public'
     AND (table_name, column_name) IN (('canon_regions', 'name'), ('canon_releases', 'partial'), ('canon_releases', 'editions'), ('canon_releases', 'counting_level'),
                                       ('canon_rules', 'precedence'), ('canon_rules', 'clip_to'), ('canon_rules', 'remnants_to'), ('shapes', 'stage'))), 'none')
  || '/' || canon_region_name(crid('area/artsakh')), 'none/area/artsakh');
SELECT expect('regions-236 a brick is named by its parent, the own geometry that cut it, its side and its part: the buffer zone cut Cyprus into its inside and two parts',
  (SELECT string_agg(column_name, ',' ORDER BY column_name) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'bricks' AND column_name IN ('cut_key', 'cut_by', 'cut_side', 'cut_part', 'shape_md5'))
  || '/' || (SELECT string_agg(DISTINCT cut_side || coalesce(':' || cut_part, ''), ',') FROM bricks WHERE cut_by = (SELECT id FROM own_geometries WHERE ref = 'cyprus-buffer-zone@v1')),
  'cut_by,cut_part,cut_side,shape_md5/in,out:1,out:2');
SELECT expect('regions-237 every reference to a release table has the type of the key it names, and no key of the release side is a SERIAL (administrative_divisions.id was)',
  coalesce((SELECT string_agg(DISTINCT c.conname, ',') FROM pg_constraint c CROSS JOIN LATERAL unnest(c.conkey, c.confkey) AS u(a, f)
     JOIN pg_attribute ca ON ca.attrelid = c.conrelid AND ca.attnum = u.a JOIN pg_attribute fa ON fa.attrelid = c.confrelid AND fa.attnum = u.f
    WHERE c.contype = 'f' AND ca.atttypid <> fa.atttypid
      AND c.confrelid::regclass::text IN ('division_providers', 'administrative_divisions', 'own_geometries', 'canon_releases', 'bricks', 'canon_regions',
                                          'canon_region_releases', 'canon_rules', 'canon_cut_pieces', 'countries', 'points_of_view')), 'none')
  || '/' || coalesce((SELECT string_agg(table_name || '.' || column_name, ',') FROM information_schema.columns WHERE table_schema = 'public' AND column_default LIKE 'nextval%'
     AND table_name IN ('division_providers', 'administrative_divisions', 'own_geometries', 'canon_releases', 'bricks', 'brick_pieces', 'canon_regions', 'canon_region_releases', 'canon_rules', 'canon_rule_donors', 'canon_cut_pieces', 'canon_region_bricks', 'canon_correspondence', 'shapes', 'canon_leaf_edges', 'attributions', 'countries', 'points_of_view')), 'none'), 'none/none');

-- a release imported again on the same day is the later imported, and its publish redraws the views
BEGIN;
SELECT c_copy_release(24, 87, 'removal 2024 again');
SELECT derive_release(87::smallint) > 0;
SELECT build_canon_shapes(87::smallint) AS removal_shapes \gset
SELECT derive_release(87::smallint) > 0;
SELECT count(*) AS removal_cleared FROM shapes WHERE release_id = 87 \gset
SELECT build_canon_shapes(87::smallint) > 0;
SELECT count(*) AS removal_outlines FROM regions g WHERE g.geom IS NOT NULL \gset
SET CONSTRAINTS release_goes_live IMMEDIATE;
UPDATE canon_releases SET state = 'live' WHERE id = 87;
SELECT t_views_due() >= 0 AS views_derived \gset
SELECT settle_now();
-- a publish marks every view, and each is derived on the new release; an outline is cleared only where its ground
-- changed, and 87 draws 24's ground again, so every outline stays and nothing is queued
SELECT expect('regions-238 a derivation clears the shapes it drew before; a publish whose release draws the same ground derives every view on it and clears no outline',
  (:removal_shapes > 0) || '/' || :removal_cleared || '/' || (:removal_outlines > 0) || '/'
  || ((SELECT count(*) FROM regions g WHERE g.geom IS NOT NULL) = :removal_outlines) || '/'
  || (SELECT count(*) FROM world_views w WHERE w.derived_release_id IS DISTINCT FROM 87),
  'true/0/true/true/0');
SELECT expect('regions-239 a release imported again for its year replaces it: the earlier is withdrawn, and the later is the one readers read, today and for a trip that year',
  current_release() || '/' || current_release(int4range(d('2024-06-01'), d('2024-06-02'))) || '/' || (SELECT state FROM canon_releases WHERE id = 24), '87/87/withdrawn');
ROLLBACK;

-- a release's delete leaves the bricks it cut, unclaimed
DELETE FROM canon_releases WHERE id = 85;
SELECT expect('regions-240 deleting a release keeps the bricks it cut and clears their first release',
  (SELECT count(*) FROM bricks WHERE first_release_id = 85) || '/' || ((SELECT count(*) FROM bricks WHERE cut_by IN (8501, 8503)) > 0), '0/true');
-- the part's own rows
CREATE TEMP TABLE removal_bricks AS
  WITH RECURSIVE x(id) AS (SELECT id FROM bricks WHERE cut_by BETWEEN 8501 AND 8507 OR own_geometry_id BETWEEN 8501 AND 8507
                                                     OR division_id IN (SELECT id FROM administrative_divisions WHERE provider_id = 8500)
                           UNION SELECT b.id FROM bricks b JOIN x ON b.parent_brick_id = x.id)
  SELECT id FROM x;
-- the placements of the probes' bricks are settle()'s rows, so their removal is written as its role
GRANT SELECT ON removal_bricks TO tyr_settle;
BEGIN;
SET LOCAL ROLE tyr_settle; -- derived rows go as their writer's role
DELETE FROM place_bricks WHERE brick_id IN (SELECT id FROM removal_bricks);
DELETE FROM region_bricks WHERE brick_id IN (SELECT id FROM removal_bricks);
DELETE FROM bricks WHERE id IN (SELECT id FROM removal_bricks);
RESET ROLE;
COMMIT;
DELETE FROM own_geometries WHERE id BETWEEN 8501 AND 8507;
DELETE FROM administrative_divisions WHERE provider_id = 8500;
DELETE FROM division_providers WHERE id = 8500;
DELETE FROM canon_regions WHERE external_id LIKE 'removal/%';
SELECT expect('regions-241 the part leaves nothing behind',
  ((SELECT count(*) FROM canon_releases WHERE id BETWEEN 85 AND 89) + (SELECT count(*) FROM own_geometries WHERE id BETWEEN 8500 AND 8599)
   + (SELECT count(*) FROM administrative_divisions WHERE id BETWEEN 8500 AND 8599) + (SELECT count(*) FROM canon_regions WHERE external_id LIKE 'removal/%'))::text, '0');

SELECT expect('regions-242 the part leaves nothing behind',
  ((SELECT count(*) FROM places WHERE id BETWEEN 9200 AND 9299) + (SELECT count(*) FROM kinds WHERE id BETWEEN 9200 AND 9299)
   + (SELECT count(*) FROM countries WHERE key = 'BY' AND languages = '{be,ru}') + (SELECT count(*) FROM coverage_kinds WHERE slug LIKE '%-fixture')
   + (SELECT count(*) FROM fields WHERE name = 'seen_months') + (SELECT count(*) FROM item_labels WHERE item LIKE 'Q920%' OR item = 'Q61890612')
   + (SELECT count(*) FROM identifiers WHERE value LIKE 'Q920%' OR value = 'Q61890612' OR value IN ('1003-001#1', '604-001#1', '764-003#1', '1187-021#1')))::text, '0');
-- Fixture ids 9300-9399: travellers 9301-9316, Wikidata items Q9300001-Q9300099, the 2026 fixture release 93 (rolled
-- back);
SELECT t_user(9301, 'visit traveller 1') AS x_u1, t_user(9302, 'visit traveller 2') AS x_u2, t_user(9303, 'visit traveller 3') AS x_u3,
       t_user(9304, 'visit traveller 4') AS x_u4, t_user(9305, 'visit traveller 5') AS x_u5, t_user(9306, 'visit traveller 6') AS x_u6,
       t_user(9307, 'visit traveller 7') AS x_u7, t_user(9308, 'visit traveller 8') AS x_u8, t_user(9309, 'visit traveller 9') AS x_u9,
       t_user(9310, 'visit traveller 10') AS x_u10, t_user(9311, 'visit traveller 11') AS x_u11, t_user(9312, 'visit traveller 12') AS x_u12,
       t_user(9313, 'visit traveller 13') AS x_u13, t_user(9314, 'visit traveller 14') AS x_u14, t_user(9315, 'visit traveller 15') AS x_u15 \gset
