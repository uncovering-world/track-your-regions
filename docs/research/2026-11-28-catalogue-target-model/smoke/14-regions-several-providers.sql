-- smoke/14-regions-several-providers.sql: The substrate, the canon, its points of view and the views (model.sql § 5
-- and § 13), a release cut from several providers: each edition's leaves as bricks, the holders of one ground, a later
-- release's newer edition, the mirror of a second provider, and the gate, the history, the merges and the temporal
-- keys of the canon's rows.
-- It runs under the canon's releases. Its cases that run under the provider's mirror are in smoke/04-regions.sql.
-- It holds the canon's D039, D049, R046.
-- Cases regions-320 to regions-353.
-- It needs from earlier files:
--   smoke/14-regions-first-release.sql: the helpers c_attr, c_copy_release, c_cty, c_in, c_rg, c_rgc, c_user
-- and smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- A release cut from several providers, on the maintainer's direction of 2026-11-19: GADM is the first provider, never
-- the only one. Fixture boxes around real places: Germany's Bayern, Berlin and Brandenburg as GADM and as geoBoundaries
-- draw them, and Tokyo with the Ogasawara (Bonin) Islands, of which this fixture's GADM box draws Chichijima and the
-- mainland, and geoBoundaries' Ogasawara Chichijima, Hahajima and Nishinoshima (grown since its 2013 eruption). The
-- part's releases (180-186) hold Germany and Japan and leave the rest of the fixture's GADM world out of them, as a
-- release leaves the Caspian Sea out. Then a release's markers. Fixture ids 9800-9899;
BEGIN;
INSERT INTO countries (key, iso_code, item, name, kind) VALUES ('DE', 'DE', 'Q183', 'Germany', 'iso_entry'), ('JP', 'JP', 'Q17', 'Japan', 'iso_entry');
-- geoBoundaries' next edition, beside its 6.0 (a fixture: the units it publishes under new ids)
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence, url) VALUES (9800, 'geoBoundaries', 'land', '7.0 (fixture)', md5('7.0 (fixture)'), '2026-11-23', 'CC BY 4.0', 'https://www.geoboundaries.org');
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2)
SELECT id, par, nm, prov, k, lv, g IS NULL, g, CASE WHEN g IS NOT NULL THEN geo_area_km2(g) END FROM (VALUES
  -- GADM 4.1 (provider 1), x- keys where the fixture does not take GADM's GID
  (9801, NULL::int, 'Germany', 1, 'DEU', 0, NULL::geometry),
  (9802, 9801, 'Bayern', 1, 'DEU.x-bayern', 1, box(8.98, 47.27, 13.84, 50.56)),
  (9803, 9801, 'Berlin', 1, 'DEU.x-berlin', 1, box(13.09, 52.34, 13.76, 52.68)),
  (9804, 9801, 'Brandenburg', 1, 'DEU.x-brandenburg', 1, ST_Multi(ST_Difference(box(11.27, 51.36, 14.77, 53.56), box(13.09, 52.34, 13.76, 52.68)))),
  (9805, NULL, 'Japan', 1, 'JPN', 0, NULL),
  (9806, 9805, 'Tokyo', 1, 'JPN.x-tokyo', 1, ST_Multi(ST_Union(box(138.94, 35.50, 139.92, 35.90), box(142.15, 27.03, 142.23, 27.11)))),
  -- geoBoundaries 6.0 (provider 2), keyed by its shapeIDs; its ADM0, ADM1 and ADM2 are files of their own, and the
  -- tree is its loader's reading of them
  (9811, NULL, 'Germany', 2, '19620994B64591758255713', 0, NULL),
  (9812, 9811, 'Bayern', 2, '10402087B60477050509260', 1, box(8.976, 47.27, 13.84, 50.564)),
  (9813, 9811, 'Berlin', 2, '10402087B20892132820961', 1, box(13.088, 52.338, 13.761, 52.679)),
  (9814, 9811, 'Brandenburg', 2, '10402087B40185768535592', 1, ST_Multi(ST_Difference(box(11.266, 51.359, 14.765, 53.559), box(13.088, 52.338, 13.761, 52.679)))),
  (9815, NULL, 'Japan', 2, '22093344B50624940221487', 0, NULL),
  (9816, 9815, 'Tokyo', 2, '47310658B199342310790', 1, NULL),
  (9817, 9816, 'Ogasawara', 2, '22064153B58604351029537', 2,
   ST_Multi(ST_Union(ARRAY[box(142.17, 27.04, 142.24, 27.12), box(142.13, 26.62, 142.19, 26.71), box(140.86, 27.23, 140.89, 27.26)]))),
  -- geoBoundaries 7.0 (fixture): the same ground, Nishinoshima larger
  (9821, NULL, 'Germany', 9800, 'x-geob-DEU', 0, NULL),
  (9822, 9821, 'Bayern', 9800, 'x-geob-DEU-BY', 1, box(8.976, 47.27, 13.84, 50.564)),
  (9823, 9821, 'Berlin', 9800, 'x-geob-DEU-BE', 1, box(13.088, 52.338, 13.761, 52.679)),
  (9824, 9821, 'Brandenburg', 9800, 'x-geob-DEU-BB', 1, ST_Multi(ST_Difference(box(11.266, 51.359, 14.765, 53.559), box(13.088, 52.338, 13.761, 52.679)))),
  (9825, NULL, 'Japan', 9800, 'x-geob-JPN', 0, NULL),
  (9826, 9825, 'Tokyo', 9800, 'x-geob-JPN-13', 1, NULL),
  (9827, 9826, 'Ogasawara', 9800, 'x-geob-JPN-ogasawara', 2,
   ST_Multi(ST_Union(ARRAY[box(142.17, 27.04, 142.24, 27.12), box(142.13, 26.62, 142.19, 26.71), box(140.85, 27.22, 140.90, 27.27)])))) v(id, par, nm, prov, k, lv, g);
-- each geoBoundaries file's own source and terms, as its metadata states them (read 2026-11-19): Germany's ADM0 and
-- ADM1 from the Federal Agency for Cartography and Geodesy, Japan's ADM2 from OpenStreetMap (Wambacher's extract)
UPDATE administrative_divisions SET licence = 'Data license Germany - Attribution - Version 2.0', licensor = 'Federal Agency for Cartography and Geodesy' WHERE id BETWEEN 9811 AND 9814;
UPDATE administrative_divisions SET licence = 'Creative Commons Attribution-ShareAlike 2.0', licensor = 'OpenStreetMap, Wambacher' WHERE id = 9817;
-- geoBoundaries' ADM0 is an outline of its own: its Germany, drawn at the base layer's root
UPDATE administrative_divisions SET geom = (SELECT ST_Multi(ST_Union(c.geom)) FROM administrative_divisions c WHERE c.parent_id = 9811) WHERE id = 9811;
SELECT expect('regions-320 each provider edition''s leaves are bricks, as it publishes them', seed_bricks()::text, '12');
SELECT t_wd_place(NULL, 'Brandenburg Gate', 13.3777, 52.5163) AS boundaries_gate \gset
SELECT t_wd_place(NULL, 'Ogasawara Islands (WHC 1362): Chichijima', 142.195, 27.08) AS boundaries_chichi \gset
SELECT t_wd_place(NULL, 'Nishinoshima', 140.875, 27.245) AS boundaries_nishi \gset
SELECT settle_now();
-- the part's helpers: a release's editions (GADM 4.1 holding the top units kept, a geoBoundaries edition with what it
-- leaves out), a region's rules by unit id ('+9817' includes geoBoundaries' Ogasawara: a rule names a unit of any
-- edition the release states), and each leaf's country under the canon (Germany's Länder, Japan's islands)
CREATE OR REPLACE FUNCTION t_boundaries_editions(rel int, keep text[], gb int, gb_out text[]) RETURNS void LANGUAGE sql AS $$
  INSERT INTO canon_release_editions (release_id, provider_id, pin, left_out)
  SELECT rel, 1, md5('4.1'), ARRAY(SELECT d.provider_key::text FROM administrative_divisions d
                                    WHERE d.provider_id = 1 AND d.parent_id IS NULL AND NOT d.provider_key = ANY (keep) ORDER BY 1)
  UNION ALL
  SELECT rel, p.id, p.pin, gb_out FROM division_providers p WHERE p.id = gb $$;
CREATE OR REPLACE FUNCTION t_boundaries_rules(rel int, ext text, spec text, parent text DEFAULT NULL, nm text DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM c_in(rel, ext, parent, nm);
  INSERT INTO canon_rules (release_id, region_id, division_id, role)
  SELECT rel, crid(ext), substr(t, 2)::int, CASE left(t, 1) WHEN '+' THEN 'include' ELSE 'exclude' END FROM unnest(string_to_array(spec, ' ')) t;
END $$;
CREATE OR REPLACE FUNCTION t_boundaries_attrs(rel int) RETURNS void LANGUAGE sql AS $$
  INSERT INTO attributions (release_id, pov_id, region_id, country_id)
  SELECT rel, pov('canon'), c.region_id, ccid(CASE WHEN cr.external_id LIKE 'boundaries/DE%' THEN 'DE' ELSE 'JP' END)
    FROM canon_region_releases c JOIN canon_regions cr ON cr.id = c.region_id
   WHERE c.release_id = rel AND NOT EXISTS (SELECT 1 FROM canon_region_releases k WHERE k.release_id = rel AND k.parent_region_id = c.region_id) $$;
-- the bricks a release gives a region: provider, side and part, and the unit that cut it where one did
CREATE OR REPLACE FUNCTION t_boundaries_bricks(rel int, ext text[]) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT string_agg(cr.external_id || ':' || d.provider_id || ':' || coalesce(b.cut_side || coalesce(b.cut_part::text, ''), 'whole'), ','
                    ORDER BY cr.external_id, d.provider_id, b.cut_side, b.cut_part)
    FROM canon_region_bricks c JOIN canon_regions cr ON cr.id = c.region_id JOIN bricks b ON b.id = c.brick_id
    JOIN administrative_divisions d ON d.id = b.division_id
   WHERE c.release_id = rel AND cr.external_id = ANY (ext) $$;

-- 2036 (180): the world from GADM 4.1 (here Germany and Japan) and the Ogasawara Islands from geoBoundaries 6.0,
-- whose Germany it leaves out
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (180, 'boundaries-2036 (fixture)', 'release', '2036-12-31', pov('canon'));
SELECT t_boundaries_editions(180, '{DEU,JPN}', 2, '{19620994B64591758255713}');
SELECT c_in(180, 'boundaries/DE', NULL, 'Germany');
SELECT t_boundaries_rules(180, 'boundaries/DE-BY', '+9802', 'boundaries/DE', 'Bayern'), t_boundaries_rules(180, 'boundaries/DE-BE', '+9803', 'boundaries/DE', 'Berlin'),
       t_boundaries_rules(180, 'boundaries/DE-BB', '+9804', 'boundaries/DE', 'Brandenburg'), t_boundaries_rules(180, 'boundaries/JP', '+9805 +9817', NULL, 'Japan');
SELECT t_boundaries_attrs(180);
SELECT derive_release(180::smallint) > 0;
SELECT expect('regions-321 the world from GADM and the Ogasawara Islands from geoBoundaries: where the two draw Chichijima, the ground they share is one brick, cut from GADM''s Tokyo by geoBoundaries'' Ogasawara; each keeps what lies outside the other (Tokyo its mainland and its rim of the island, Ogasawara Hahajima, its rim and Nishinoshima, which GADM''s box does not draw); Japan holds them all once, and both places are on its ground',
  t_boundaries_bricks(180, '{boundaries/JP}')
  || '/' || (SELECT string_agg(b.cut_by_unit::text, ',') FROM canon_region_bricks c JOIN bricks b ON b.id = c.brick_id WHERE c.release_id = 180 AND b.cut_side = 'in')
  || '/' || (SELECT (abs(sum(ST_Area(b.geom)) - ST_Area(ST_Union((SELECT geom FROM administrative_divisions WHERE id = 9806), (SELECT geom FROM administrative_divisions WHERE id = 9817)))) < 1e-9)::text
               FROM canon_region_bricks c JOIN bricks b ON b.id = c.brick_id WHERE c.release_id = 180 AND c.region_id = crid('boundaries/JP'))
  || '/' || c_rgc(:boundaries_chichi, 180) || '|' || c_rgc(:boundaries_nishi, 180) || '/' || coalesce(t_problems(180), 'none'),
  'boundaries/JP:1:in,boundaries/JP:1:out1,boundaries/JP:1:out2,boundaries/JP:2:out1,boundaries/JP:2:out2,boundaries/JP:2:out3/9817/true/boundaries/JP:point|boundaries/JP:point/none');
SELECT expect('regions-322 a provider''s newer edition is a row beside the old, with units of its own; a release states each edition it is cut from, one row each',
  (SELECT string_agg(name || ' ' || label, ', ' ORDER BY name, label) FROM division_providers WHERE name = 'geoBoundaries')
  || '/' || (SELECT string_agg(p.name || ' ' || p.label, ', ' ORDER BY p.name) FROM canon_release_editions e JOIN division_providers p ON p.id = e.provider_id AND p.pin = e.pin WHERE e.release_id = 180),
  'geoBoundaries 6.0, geoBoundaries 7.0 (fixture)/GADM 4.1, geoBoundaries 6.0');
SELECT expect_error('regions-323 and pinned: geoBoundaries 6.0 stays 6.0 while a release names it (D039)', 'UPDATE division_providers SET pin = md5(''6.1'') WHERE id = 2', '23503');
SELECT expect('regions-324 the release credits each provider it is cut from, and the terms of geoBoundaries'' Ogasawara file (OpenStreetMap''s)', (SELECT string_agg(credit, ' | ' ORDER BY credit COLLATE "C") FROM release_credits(180::smallint)), 'GADM | geoBoundaries (CC BY 4.0) | © OpenStreetMap contributors');
SELECT expect_error('regions-325 a mirror is one provider''s: a release stating two is refused before it writes', 'SELECT mirror_provider(180::smallint)', '23514');

-- two holders across providers (a probe of 2036, 184): the Ogasawara Islands their own region, and Japan still holds
-- GADM's Tokyo
SELECT c_copy_release(180, 184, 'boundaries two holders (probe)');
DELETE FROM canon_rules WHERE release_id = 184 AND division_id = 9817;
SELECT t_boundaries_rules(184, 'boundaries/ogasawara', '+9817', NULL, 'Ogasawara Islands');
SELECT c_attr(184, 'canon', 'boundaries/ogasawara', 'JP');
SELECT expect_error('regions-326 two holders stop the import across providers as within one: Chichijima, in GADM''s Tokyo and in geoBoundaries'' Ogasawara, would be Japan''s and the Ogasawara Islands'', and no exclude says which', 'SELECT derive_release(184::smallint)', '23514');
INSERT INTO canon_rules (release_id, region_id, division_id, role) VALUES (184, crid('boundaries/JP'), 9817, 'exclude');
SELECT t_try('SELECT derive_release(184::smallint)') AS boundaries_derived184 \gset
SELECT expect('regions-327 Japan''s exclude of geoBoundaries'' Ogasawara says which: the ground the two share is the Ogasawara Islands'', and Japan keeps Tokyo''s mainland and the rim GADM draws beyond geoBoundaries'' Chichijima',
  :'boundaries_derived184' || '/' || t_boundaries_bricks(184, '{boundaries/JP,boundaries/ogasawara}') || '/' || c_rg(:boundaries_chichi, 184) || '/' || coalesce(t_problems(184), 'none'),
  'ok/boundaries/JP:1:out1,boundaries/JP:1:out2,boundaries/ogasawara:1:in,boundaries/ogasawara:2:out1,boundaries/ogasawara:2:out2,boundaries/ogasawara:2:out3/boundaries/ogasawara/none');
INSERT INTO canon_rules (release_id, region_id, division_id, role) VALUES (184, crid('boundaries/ogasawara'), 9806, 'exclude');
SELECT expect_error('regions-328 and excludes that leave the shared ground to neither stop it too', 'SELECT derive_release(184::smallint)', '23514');
DELETE FROM canon_rules WHERE release_id = 184 AND region_id = crid('boundaries/ogasawara') AND division_id = 9806;
INSERT INTO canon_rules (release_id, region_id, division_id, role) VALUES (184, crid('boundaries/ogasawara'), 9827, 'include');
SELECT derive_release(184::smallint) > 0;
SELECT expect('regions-329 a rule naming a unit of an edition the release does not state (geoBoundaries 7.0, in a release of its 6.0) keeps it staged',
  t_problems(184), 'rule naming a unit of an edition it does not state: boundaries/ogasawara: x-geob-JPN-ogasawara');
DELETE FROM canon_releases WHERE id = 184;

-- 2037 (181): Germany replaced wholesale by geoBoundaries' Länder, GADM's Germany left out
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (181, 'boundaries-2037 (fixture)', 'release', '2037-12-31', pov('canon'));
SELECT t_boundaries_editions(181, '{JPN}', 2, '{}');
SELECT c_in(181, 'boundaries/DE', NULL, 'Germany');
SELECT t_boundaries_rules(181, 'boundaries/DE-BY', '+9812', 'boundaries/DE', 'Bayern'), t_boundaries_rules(181, 'boundaries/DE-BE', '+9813', 'boundaries/DE', 'Berlin'),
       t_boundaries_rules(181, 'boundaries/DE-BB', '+9814', 'boundaries/DE', 'Brandenburg'), t_boundaries_rules(181, 'boundaries/JP', '+9805 +9817', NULL, 'Japan');
SELECT t_boundaries_attrs(181);
SELECT derive_release(181::smallint) > 0;
SELECT expect('regions-330 Germany''s units replaced wholesale by geoBoundaries'' Länder: the same three regions on geoBoundaries'' units, the Brandenburg Gate in Berlin as geoBoundaries draws it, GADM''s Germany asking nothing; and Japan holds the very bricks 2036 cut where GADM and geoBoundaries overlap',
  (SELECT string_agg(c.release_id || ' ' || cr.external_id || ':' || d.provider_key, ',' ORDER BY c.release_id, cr.external_id)
     FROM canon_region_bricks c JOIN canon_regions cr ON cr.id = c.region_id JOIN bricks b ON b.id = c.brick_id JOIN administrative_divisions d ON d.id = b.division_id
    WHERE c.release_id IN (180, 181) AND cr.external_id LIKE 'boundaries/DE-%')
  || '/' || c_rgc(:boundaries_gate, 181) || '/' || coalesce(t_problems(181), 'none')
  || '/' || (SELECT count(*) FROM (SELECT brick_id FROM canon_region_bricks WHERE release_id = 180 AND region_id = crid('boundaries/JP')
                                   EXCEPT SELECT brick_id FROM canon_region_bricks WHERE release_id = 181 AND region_id = crid('boundaries/JP')) x),
  '180 boundaries/DE-BB:DEU.x-brandenburg,180 boundaries/DE-BE:DEU.x-berlin,180 boundaries/DE-BY:DEU.x-bayern,181 boundaries/DE-BB:10402087B40185768535592,181 boundaries/DE-BE:10402087B20892132820961,181 boundaries/DE-BY:10402087B60477050509260/boundaries/DE-BE:point/none/0');

SELECT expect('regions-331 a release credits the terms of each file it takes ground from: 2037''s Länder are the Federal Agency for Cartography and Geodesy''s, and the Ogasawara Islands OpenStreetMap''s, beside GADM and geoBoundaries; 2036, which takes Germany from GADM, credits no agency',
  (SELECT string_agg(credit, ' | ' ORDER BY credit COLLATE "C") FROM release_credits(181::smallint)) || '/' || (SELECT string_agg(credit, ' | ' ORDER BY credit COLLATE "C") FROM release_credits(180::smallint)),
  'Federal Agency for Cartography and Geodesy | GADM | geoBoundaries (CC BY 4.0) | © OpenStreetMap contributors/GADM | geoBoundaries (CC BY 4.0) | © OpenStreetMap contributors');

-- 2038 (182): geoBoundaries' newer edition, GADM 4.1 unchanged
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (182, 'boundaries-2038 (fixture)', 'release', '2038-12-31', pov('canon'));
SELECT t_boundaries_editions(182, '{JPN}', 9800, '{}');
SELECT c_in(182, 'boundaries/DE', NULL, 'Germany');
SELECT t_boundaries_rules(182, 'boundaries/DE-BY', '+9822', 'boundaries/DE', 'Bayern'), t_boundaries_rules(182, 'boundaries/DE-BE', '+9823', 'boundaries/DE', 'Berlin'),
       t_boundaries_rules(182, 'boundaries/DE-BB', '+9824', 'boundaries/DE', 'Brandenburg'), t_boundaries_rules(182, 'boundaries/JP', '+9805 +9827', NULL, 'Japan');
SELECT t_boundaries_attrs(182);
SELECT derive_release(182::smallint) > 0;
SELECT expect('regions-332 a later release states geoBoundaries'' newer edition and GADM 4.1 unchanged: GADM''s Tokyo is the same brick, cut again by the newer Ogasawara; Berlin and Japan are followed to the newer edition''s ground, each redrawn',
  (SELECT string_agg(p.name || ' ' || p.label, ', ' ORDER BY p.name) FROM canon_release_editions e JOIN division_providers p ON p.id = e.provider_id WHERE e.release_id = 182)
  || '/' || (SELECT count(DISTINCT b.parent_brick_id) || ':' || count(DISTINCT b.cut_by_unit) FROM canon_region_bricks c JOIN bricks b ON b.id = c.brick_id
              WHERE c.release_id IN (180, 182) AND b.division_id = 9806 AND b.cut_side = 'in')
  || '/' || c_rgc(:boundaries_nishi, 182) || '/' || coalesce(t_problems(182), 'none')
  || '/' || (SELECT string_agg(x.from_ext || ' ' || x.relation || ' ' || x.to_ext, ',' ORDER BY x.from_ext)
               FROM derived_correspondence(181::smallint, 182::smallint) x WHERE x.from_ext IN ('boundaries/DE-BE', 'boundaries/JP')),
  'GADM 4.1, geoBoundaries 7.0 (fixture)/1:2/boundaries/JP:point/none/boundaries/DE-BE redrawn boundaries/DE-BE,boundaries/JP redrawn boundaries/JP');

-- 2039 (183): geoBoundaries removed, Germany one region as GADM draws it; the release states where its Länder went
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (183, 'boundaries-2039 (fixture)', 'release', '2039-12-31', pov('canon'));
SELECT t_boundaries_editions(183, '{DEU,JPN}', NULL, NULL);
SELECT t_boundaries_rules(183, 'boundaries/DE', '+9801', NULL, 'Germany'), t_boundaries_rules(183, 'boundaries/JP', '+9805', NULL, 'Japan');
SELECT t_boundaries_attrs(183);
INSERT INTO canon_correspondence (from_release_id, from_region_id, to_release_id, to_region_id, relation, entity, reason)
SELECT 182, crid(x), 183, crid('boundaries/DE'), 'merged', 'continues', 'Germany drawn as one region, from GADM' FROM unnest(ARRAY['boundaries/DE-BY', 'boundaries/DE-BE', 'boundaries/DE-BB']) x;
SELECT derive_release(183::smallint) > 0;
-- a curator's Currywurst, placed in Berlin as the releases of geoBoundaries' Länder hold it
SELECT t_place() AS boundaries_wurst \gset
SELECT t_say(t_cur(:boundaries_wurst), 'name', 'Currywurst');
SELECT t_say(t_cur(:boundaries_wurst), 'placed_in', t_canon_key('boundaries/DE-BE')::text, skey => 'boundaries/DE-BE');
SELECT settle_now();
SELECT c_user('boundaries traveller') AS boundaries_u \gset

-- 2037 published, readers read it, cut from two providers as it is
SAVEPOINT boundaries_2037;
SELECT build_canon_shapes(181::smallint) > 0;
SET CONSTRAINTS release_goes_live IMMEDIATE;
UPDATE canon_releases SET state = 'live' WHERE id = 181;
SELECT t_views_due() >= 0 AS views_derived \gset
SELECT expect('regions-333 a release cut from two providers goes live as any release does, and readers read the live release whatever providers it names: the Brandenburg Gate is in Berlin and Germany through geoBoundaries'' Berlin, Chichijima in Japan through the ground GADM and geoBoundaries share',
  current_release() || '/' || t_regions(:boundaries_gate) || '/' || c_cty(:boundaries_gate, NULL, '2037-06-01') || ':' || c_cty(:boundaries_chichi, NULL, '2037-06-01'),
  '181/Berlin:point/DE:JP');
SELECT expect_error('regions-334 a release is keyed by its label alone, whatever providers it names: a second 2037 is refused',
  format('INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (187, %L, %L, %L, %s)', 'boundaries-2037 (fixture)', 'release', '2040-12-31', pov('canon')), '23505');
SELECT draw_divisions(2::smallint) > 0;
SELECT expect('regions-335 the base layer''s roots are asked of one provider edition: geoBoundaries'' Germany with its id, none without one, whatever the live release is cut from',
  (position('Germany' IN encode(tile_divisions(0, 0, 0, json_build_object('provider_id', 2)), 'escape')) > 0) || '/' || length(tile_divisions(0, 0, 0, '{}'::json)),
  'true/0');
-- a provider removed by a later release: a tick and a placement on Berlin as geoBoundaries drew it (the tick is made
-- while 2037 is live, as a tick is)
INSERT INTO visits (user_id, region_key_id) VALUES (:boundaries_u, t_canon_key('boundaries/DE-BE'));
SELECT expect('regions-336 a provider removed by a later release: the tick on Berlin and the curator''s Currywurst there follow the release''s correspondence to the Germany 2039 draws from GADM alone, counted there as 1 of 1 where 2038 counts 1 of 3',
  (SELECT string_agg(cr.external_id || ':' || k.carried, ',') FROM key_canon(crid('boundaries/DE-BE'), 183::smallint) k JOIN canon_regions cr ON cr.id = k.region_id)
  || '/' || t_progress(:boundaries_u, 'DE', 182) || '|' || t_progress(:boundaries_u, 'DE', 183)
  || '/' || t_regions(:boundaries_wurst, 182) || '|' || t_regions(:boundaries_wurst, 183),
  'boundaries/DE:true/1 of 3|1 of 1/Berlin:curator|Germany:curator');
ROLLBACK TO SAVEPOINT boundaries_2037;

-- 2039 published: a view's members on Berlin, on the canon's and on geoBoundaries' unit, in a release cut from GADM alone
SAVEPOINT boundaries_2039;
SELECT build_canon_shapes(183::smallint) > 0;
SET CONSTRAINTS release_goes_live IMMEDIATE;
UPDATE canon_releases SET state = 'live' WHERE id = 183;
SELECT t_views_due() >= 0 AS views_derived \gset
INSERT INTO world_views (name, description) VALUES ('Boundaries view', 'Berlin, named two ways') RETURNING id AS boundaries_wv \gset
INSERT INTO regions (world_view_id, name) VALUES (:boundaries_wv, 'Berlin') RETURNING id AS boundaries_rb \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES (:boundaries_rb, 'boundaries/DE-BE');
INSERT INTO regions (world_view_id, name) VALUES (:boundaries_wv, 'Berlin, as geoBoundaries draws it') RETURNING id AS boundaries_rg \gset
INSERT INTO region_members (region_id, provider_id, provider_key) VALUES (:boundaries_rg, 2, '10402087B20892132820961');
SELECT derive_view(:boundaries_wv) >= 0;
SELECT expect('regions-337 a view member on a region cut from a provider the live release no longer states holds the ground it had, as the release holds it (GADM''s Berlin, inside geoBoundaries'' but for the allowance); one on the provider''s unit holds the release''s ground inside the unit, cut by it; the Brandenburg Gate is on the first''s ground',
  (SELECT string_agg(d.provider_key, ',' ORDER BY d.provider_key) FROM region_bricks rb JOIN bricks b ON b.id = rb.brick_id JOIN administrative_divisions d ON d.id = b.division_id WHERE rb.region_id = :boundaries_rb)
  || '/' || (SELECT round((sum(b.area_km2) / (SELECT geom_area_km2 FROM administrative_divisions WHERE id = 9813))::numeric, 3) || ':' || string_agg(DISTINCT d.provider_key, ',' ORDER BY d.provider_key)
               FROM region_bricks rb JOIN bricks b ON b.id = rb.brick_id JOIN administrative_divisions d ON d.id = b.division_id WHERE rb.region_id = :boundaries_rg)
  || '/' || coalesce((SELECT string_agg(pv.cause, ',') FROM place_view_regions pv WHERE pv.region_id = :boundaries_rb AND pv.place_id = :boundaries_gate), '-'),
  'DEU.x-berlin/1.000:DEU.x-berlin,DEU.x-brandenburg/point');
ROLLBACK TO SAVEPOINT boundaries_2039;

-- the mirror of any provider (185): geoBoundaries 6.0 from its own loader's statements, under its own point of view
INSERT INTO points_of_view (key, kind, source) VALUES ('boundaries-geoboundaries', 'provider', 'geoBoundaries loader (fixture)');
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (185, 'boundaries geoBoundaries mirror (probe)', 'provisional', '2035-06-30', pov('boundaries-geoboundaries'));
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (185, 2, md5('6.0'));
INSERT INTO canon_regions (external_id) VALUES ('mirror:19620994B64591758255713'), ('mirror:22093344B50624940221487');
INSERT INTO attributions (release_id, pov_id, region_id, country_id)
SELECT 185, pov('boundaries-geoboundaries'), crid('mirror:' || k), ccid(c) FROM (VALUES ('19620994B64591758255713', 'DE'), ('22093344B50624940221487', 'JP')) v(k, c);
SELECT mirror_provider(185::smallint) AS boundaries_mirror \gset
SELECT derive_release(185::smallint) > 0;
SELECT expect('regions-338 the mirror of a provider other than the first: geoBoundaries'' country units its Stage 1, its level-1 units by its keys its Stage 2, the Ogasawara Islands a level below in Tokyo''s leaf, with nothing left to ask',
  :boundaries_mirror || '/' || (SELECT string_agg(name, ',' ORDER BY name) FROM canon_region_releases WHERE release_id = 185 AND stage = 1)
  || '/' || (SELECT string_agg(crr.name || ':' || (SELECT count(*) FROM canon_region_bricks c WHERE c.release_id = 185 AND c.region_id = crr.region_id), ',' ORDER BY crr.name)
               FROM canon_region_releases crr WHERE crr.release_id = 185 AND crr.stage = 2)
  || '/' || coalesce(t_problems(185), 'none'),
  '6/Germany,Japan/Bayern:1,Berlin:1,Brandenburg:1,Tokyo:1/none');
DELETE FROM canon_releases WHERE id = 185;

-- a release's markers (canon R046), in a staged probe holding Canada and Greenland
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (186, 'boundaries markers (probe)', 'release', '2035-06-30', pov('canon'));
SELECT c_in(186, 'CA', NULL, 'Canada'), c_in(186, 'GL', NULL, 'Greenland');
SELECT count(*) AS boundaries_records FROM records \gset
SELECT count(*) AS boundaries_places FROM places \gset
-- markers.csv: hans-island,Hans Island (Tartupaluk),dispute resolved; outcome taken over
INSERT INTO canon_markers (release_id, region_id, area_id, name, marker)
SELECT 186, crid(x), 'hans-island', 'Hans Island (Tartupaluk)', 'dispute resolved; outcome taken over' FROM unnest(ARRAY['CA', 'GL']) x;
SELECT expect('regions-339 Hans Island, split by the treaty of 14 June 2022: a line on Canada''s card and on Greenland''s, the boundary it is on dividing the two, and no record or place of its own',
  (SELECT string_agg(cr.external_id || ': ' || m.name || ', ' || m.marker, ' | ' ORDER BY cr.external_id) FROM canon_markers m JOIN canon_regions cr ON cr.id = m.region_id WHERE m.release_id = 186)
  || '/' || ((SELECT count(*) FROM records) - :boundaries_records) || ':' || ((SELECT count(*) FROM places) - :boundaries_places),
  'CA: Hans Island (Tartupaluk), dispute resolved; outcome taken over | GL: Hans Island (Tartupaluk), dispute resolved; outcome taken over/0:0');
SELECT expect_error('regions-340 a marker on a live release is refused: 2024''s cards are what readers read',
  format('INSERT INTO canon_markers (release_id, region_id, area_id, name, marker) VALUES (24, %s, %L, %L, %L)', crid('CA'), 'hans-island', 'Hans Island (Tartupaluk)', 'dispute resolved; outcome taken over'), '23514');
SELECT expect_error('regions-341 a marker on a region the release does not hold is refused: Denmark is no region of the probe',
  format('INSERT INTO canon_markers (release_id, region_id, area_id, name, marker) VALUES (186, %s, %L, %L, %L)', crid('mirror:DNK'), 'hans-island', 'Hans Island (Tartupaluk)', 'dispute resolved; outcome taken over'), '23503');
ROLLBACK;
SELECT expect('regions-342 the part leaves nothing behind',
  ((SELECT count(*) FROM canon_releases WHERE id BETWEEN 180 AND 189) + (SELECT count(*) FROM canon_release_editions WHERE release_id BETWEEN 180 AND 189)
   + (SELECT count(*) FROM administrative_divisions WHERE id BETWEEN 9800 AND 9899) + (SELECT count(*) FROM division_providers WHERE id BETWEEN 9800 AND 9899)
   + (SELECT count(*) FROM bricks WHERE division_id BETWEEN 9800 AND 9899 OR cut_by_unit IS NOT NULL) + (SELECT count(*) FROM canon_markers)
   + (SELECT count(*) FROM canon_regions WHERE external_id LIKE 'boundaries/%' OR external_id IN ('mirror:19620994B64591758255713', 'mirror:22093344B50624940221487'))
   + (SELECT count(*) FROM countries WHERE key IN ('DE', 'JP')) + (SELECT count(*) FROM points_of_view WHERE key = 'boundaries-geoboundaries')
   + (SELECT count(*) FROM pg_proc WHERE proname LIKE 't\_boundaries\_%'))::text, '0');

SELECT expect('regions-343 the part leaves nothing behind',
  ((SELECT count(*) FROM users WHERE uuid::text LIKE '00000000-0000-4000-8000-0000009940%')
   + (SELECT count(*) FROM identifiers WHERE (scheme = 'wikidata' AND value LIKE 'Q99400%') OR (scheme = 'whc' AND value LIKE '994_'))
   + (SELECT count(*) FROM own_geometries WHERE key LIKE 'site-%') + (SELECT count(*) FROM canon_releases WHERE id = 9940)
   + (SELECT count(*) FROM countries WHERE key IN ('NL', 'DE')) + (SELECT count(*) FROM canon_regions WHERE external_id IN ('NL', 'DE'))
   + (SELECT count(*) FROM pg_proc WHERE proname = 't_site_limes'))::text, '0');
-- The gate and a curator's hand, each case with fixtures of its own: places 41000-41099, works 41100-41199, items
-- Q41000xx, World Heritage ids 41xx, OpenStreetMap ids 4100xxx, a dish kind 4100. Every case runs in a transaction it
-- rolls back (settle_now settles inside it).
SELECT (t_left(41000, 41199, 'Q4100%') + (SELECT count(*) FROM kinds WHERE id = 4100)) AS curation_before \gset

SELECT expect('regions-344 the part leaves nothing behind',
  ((SELECT count(*) FROM places WHERE id BETWEEN 41200 AND 41399) + (SELECT count(*) FROM works WHERE id BETWEEN 41200 AND 41399)
   + (SELECT count(*) FROM identifiers WHERE value ~ '^Q412[0-9][0-9]$' OR value LIKE '41201-%')
   + (SELECT count(*) FROM run_bars WHERE signal = 'guide_editions'))::text, '0');
-- Questions, answers, the history and merges: a merge and an identifier's move are a curator's and in the history; the
-- catalogue's own acceptance of an exact component item; an answer is one act naming what it answers; a work's venue
-- question; the pin question on its two points; a candidate item a merge or a pair settles; the pairing pass's signal;
-- the model's readings; a refusing run's hand-over; a separation. Fixture places 42200-42299, items Q42200nn, the lines
-- of the fixture World Heritage site 4220. Every case rolls back.
SELECT t_left(42200, 42399, 'Q42200%') AS acts_before \gset
-- the acts of the list a curator's row is taken with (each with a reason, so only the act is tested)
CREATE OR REPLACE FUNCTION t_acts_taken(acts text[]) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  a text;
  taken text[] := '{}';
BEGIN
  FOREACH a IN ARRAY acts LOOP
    BEGIN
      INSERT INTO curation_log (user_id, act, place_id, reason_code) VALUES (1, a, 42250, 'other');
      taken := taken || a;
    EXCEPTION WHEN check_violation THEN NULL;
    END;
  END LOOP;
  RETURN coalesce(nullif(array_to_string(taken, ','), ''), 'none');
END $$;
-- PostgreSQL 18's temporal keys: a region's members are unique WITHOUT OVERLAPS with NULLS NOT DISTINCT; a release's
-- attributions are keyed plainly, one answer per region and point of view in a release (D049: the canon ships one
-- cutoff a release, no date within it). Fixture release 170, canon region 49000, world view and region 49000, each
-- group in its own transaction rolled back.
BEGIN;
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (170, 'pool 2014 (fixture)', 'release', '2014-12-31', pov('canon'));
INSERT INTO canon_regions (id, external_id) OVERRIDING SYSTEM VALUE VALUES (49000, 'pool/crimea');
-- Russia's view of Crimea at the end of 2014, and the canon's own
INSERT INTO attributions (release_id, pov_id, region_id, country_id) VALUES (170, pov('RU'), 49000, ccid('RU')), (170, pov('canon'), 49000, ccid('UA'));
SELECT expect('regions-345 a row speaks for every day of its release: Russia''s view reads RU in March 2014 as in June, the canon''s UA',
  (SELECT string_agg(c.key, ',') FROM attributions_on(170::smallint, pov('RU'), d('2014-03-17')) a JOIN countries c ON c.id = a.country_id WHERE a.region_id = 49000)
  || '/' || (SELECT string_agg(c.key, ',') FROM attributions_on(170::smallint, pov('RU'), d('2014-06-01')) a JOIN countries c ON c.id = a.country_id WHERE a.region_id = 49000)
  || '/' || (SELECT string_agg(c.key, ',') FROM attributions_on(170::smallint, pov('canon'), d('2014-06-01')) a JOIN countries c ON c.id = a.country_id WHERE a.region_id = 49000),
  'RU/RU/UA');
SELECT expect_error('regions-346 a second row of Russia''s view for the region in the release is refused',
  format('INSERT INTO attributions (release_id, pov_id, region_id, country_id) VALUES (170, %s, 49000, %s)', pov('RU'), ccid('UA')), '23505');
SELECT expect_error('regions-347 a second row of the canon''s view is refused: its row already speaks for every day of the release',
  format('INSERT INTO attributions (release_id, pov_id, region_id, country_id) VALUES (170, %s, 49000, %s)', pov('canon'), ccid('RU')), '23505');
SELECT expect('regions-348 a row states no period of its own: attributions has no period column',
  (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'attributions' AND data_type IN ('int4range', 'int4multirange', 'daterange'))::text, '0');
SELECT expect('regions-349 the key is the release, the point of view and the region, plain',
  (SELECT string_agg(a.attname, ',' ORDER BY k.o) FROM pg_constraint c CROSS JOIN LATERAL unnest(c.conkey) WITH ORDINALITY k(n, o)
     JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.n WHERE c.conname = 'attributions_pkey'),
  'release_id,pov_id,region_id');
ROLLBACK;
-- The Gambia in the Commonwealth: a member from its independence (1965-02-18), out from 2013-10-03, back on 2018-02-08
BEGIN;
INSERT INTO world_views (id, name, description) VALUES (49000, 'pool Commonwealth (fixture)', 'a grouping whose members leave and return');
INSERT INTO regions (id, world_view_id, name) OVERRIDING SYSTEM VALUE VALUES (49000, 49000, 'Commonwealth (pool)');
INSERT INTO region_members (region_id, canon_external_id, valid_from, valid_until) VALUES
  (49000, 'mirror:GMB', '1965-02-18', '2013-10-02'), (49000, 'mirror:GMB', '2018-02-08', NULL);
SELECT expect('regions-350 a member that left joins again on a later day',
  (SELECT string_agg(valid_from || '..' || coalesce(valid_until, ''), ',' ORDER BY valid_from) FROM region_members WHERE region_id = 49000),
  '1965-02-18..2013-10-02,2018-02-08..');
SELECT expect_error('regions-351 a second Gambia over days the first holds is refused, its empty unit, clip and cut columns equal (NULLS NOT DISTINCT)',
  format('INSERT INTO region_members (region_id, canon_external_id, valid_from) VALUES (49000, %L, %L)', 'mirror:GMB', '2010'), '23P01');
ROLLBACK;
SELECT expect('regions-352 the one key over a period, the members'', is a temporal key, the attributions'' a plain one, and no exclusion over a period is left',
  (SELECT string_agg(conname || ':' || contype::text || ':' || conperiod::text, ',' ORDER BY conname) FROM pg_constraint
    WHERE conname IN ('attributions_pkey', 'region_members_once'))
  || '/' || (SELECT count(*) FROM pg_constraint c WHERE c.contype = 'x' AND c.connamespace = 'public'::regnamespace
              AND EXISTS (SELECT 1 FROM pg_attribute a JOIN pg_type t ON t.oid = a.atttypid
                           WHERE a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey) AND t.typtype IN ('r', 'm'))),
  'attributions_pkey:p:false,region_members_once:u:true/0');
SELECT expect('regions-353 the part leaves nothing behind',
  ((SELECT count(*) FROM canon_releases WHERE id BETWEEN 170 AND 174) + (SELECT count(*) FROM canon_regions WHERE id BETWEEN 49000 AND 49199)
   + (SELECT count(*) FROM world_views WHERE id BETWEEN 49000 AND 49199) + (SELECT count(*) FROM regions WHERE id BETWEEN 49000 AND 49199))::text, '0');
-- Fixture places 42000-42199, items Q942000000-Q942000199 (fixture items), each group in its own transaction rolled
-- back.
-- Coordinates are the real places' to about 1 km; lines and lengths are fixture.
-- the stretches a traveller has walked, by name
CREATE OR REPLACE FUNCTION t_via_walked(u int) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(p.name, ',' ORDER BY p.name), 'nothing') FROM walked_stretches(u) w JOIN places p ON p.id = w.stretch_id $$;
-- a statement's outcome: 'taken', or the refusal's SQLSTATE and message, so a case tells two refusals apart
CREATE OR REPLACE FUNCTION t_via_refusal(stmt text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE stmt;
  RETURN 'taken';
EXCEPTION WHEN OTHERS THEN
  RETURN SQLSTATE || ': ' || SQLERRM;
END $$;
