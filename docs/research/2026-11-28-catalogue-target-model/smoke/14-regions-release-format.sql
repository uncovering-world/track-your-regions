-- smoke/14-regions-release-format.sql: The substrate, the canon, its points of view and the views (model.sql § 5 and §
-- 13), a release's format and its check: a draft package, listed pieces, the tiles of a cut, an edition's left-out
-- units, and what a live release keeps.
-- It runs under the canon's releases. Its cases that run under the provider's mirror are in smoke/04-regions.sql.
-- It holds the canon's D074, D078.
-- Cases regions-505 to regions-513, regions-600, regions-701 to regions-705, regions-975, regions-980 to regions-988, regions-990
-- to regions-993, regions-999.
-- It needs from earlier files:
--   smoke/14-regions-first-release.sql: the helpers c_attr, c_in, c_own, c_piece, c_units
-- and smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- the canon's release format: a package its manifest marks draft is derived and checked, never published; a region's
-- shown name is never blank; a cut-off point keeps every digit it is shipped with; a part the cut did not produce
-- reaches as far as a strip of its area and inscribed radius; a row takes the part its point lies in, and no other
BEGIN;
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence) VALUES (7100, 'Benin and Togo provider (fixture)', 'land', 'bt1', md5('bt1'), '2026-11-23', 'fixture');
INSERT INTO countries (key, iso_code, name, kind) VALUES ('BJ', 'BJ', 'Benin', 'iso_entry'), ('TG', 'TG', 'Togo', 'iso_entry') ON CONFLICT DO NOTHING;
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2)
SELECT id, par, nm, 7100, k, CASE WHEN par IS NULL THEN 0 ELSE 1 END, g IS NULL, g, CASE WHEN g IS NOT NULL THEN geo_area_km2(g) END FROM (VALUES
  (71000, NULL::int, 'Benin', 'BEN', NULL::geometry),
  (71001, 71000, 'Atacora (fixture)', 'BEN.w', ST_Multi(ST_Union(box(0.90, 10.5, 1.8, 11.2), box(0.85, 10.97, 0.90, 10.98)))),
  (71002, NULL, 'Togo', 'TGO', NULL), (71003, 71002, 'Savanes (fixture)', 'TGO.e', box(0.0, 10.5, 0.91, 11.2))) v(id, par, nm, k, g);
SELECT seed_bricks() >= 2 AS bt_seeded \gset
-- the release states Benin's holding of the strip (Togo excludes Benin's unit), and the manifest's status is draft
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id, draft) VALUES (391, 'Benin and Togo draft (fixture)', 'release', '2049-12-31', pov('canon'), true);
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (391, 7100, md5('bt1'));
SELECT c_in(391, 'BJ', NULL, 'Benin'), c_in(391, 'TG', NULL, 'Togo');
INSERT INTO canon_rules (release_id, region_id, division_id, role) VALUES (391, crid('BJ'), 71001, 'include'), (391, crid('TG'), 71003, 'include'),
  (391, crid('TG'), 71001, 'exclude');
SELECT c_attr(391, 'canon', 'BJ', 'BJ'), c_attr(391, 'canon', 'TG', 'TG');
SELECT derive_release(391::smallint) > 0;
SELECT expect('regions-600 a derivation reads the statistics of the layer a load has just written before it plans on it: the units counted as they stand, the two fixture countries'' four among them',
  ((SELECT c.reltuples FROM pg_class c WHERE c.oid = 'administrative_divisions'::regclass) = (SELECT count(*) FROM administrative_divisions))::text, 'true');
SELECT build_canon_shapes(391::smallint) > 0;
SELECT expect('regions-505 a draft derived and drawn with nothing else wrong has one problem, that it is no release, and its strip is Benin''s as stated',
  (SELECT string_agg(problem || ': ' || subject, '; ') FROM release_problems(391::smallint)) || '/' || (SELECT count(*) FROM release_strips(391::smallint)),
  'package the canon marks as no release: Benin and Togo draft (fixture)/0');
SELECT expect_error('regions-506 publishing a draft is refused, whatever else holds', 'UPDATE canon_releases SET state = ''live'' WHERE id = 391', '23514');
INSERT INTO canon_regions (external_id) VALUES ('area/bt-unnamed');
SELECT expect_error('regions-507 a region''s shown name is never blank: a release that leaves it blank is refused as the row is written',
  format('INSERT INTO canon_region_releases (region_id, release_id, stage, name, access, access_evidence) VALUES (%s, 391, 1, %L, %L, %L)',
         crid('area/bt-unnamed'), '  ', 'ordinary', 'unverified'), '23514');
-- a dust sliver's point, shipped with more than 7 decimals, is kept to every digit
INSERT INTO canon_cut_pieces (release_id, donor_region_id, receiver_region_id, at, area_km2, radius_m, outcome)
VALUES (391, crid('BJ'), crid('TG'), ST_SetSRID(ST_MakePoint(0.9182736451, 10.9817263542), 4326), 1e-9, 0, 'moved');
SELECT expect('regions-508 a cut-off point keeps every digit the release ships, and no cast rounds it',
  (SELECT ST_X(at) || ' ' || ST_Y(at) FROM canon_cut_pieces WHERE release_id = 391), '0.9182736451 10.9817263542');
DELETE FROM canon_cut_pieces WHERE release_id = 391;
-- a listed part of 0.5 km² and inscribed radius 8 m that the cut did not produce (its point on Benin's main land) reaches
-- 31 km as a strip of that area and width; a place a traveller can tick 5 km from its point lies within that reach
SELECT c_piece(391, 'BJ', 'TG', 1.5, 10.6, 4.1e-5, 8);
SELECT t_place() AS bt_site \gset
SELECT t_record(1, '7193', :bt_site) AS bt_site_rec \gset
SELECT t_say(:bt_site_rec, 'name', 'A site of Atacora (fixture)'), t_say(:bt_site_rec, 'location', pt(1.5, 10.645)),
       t_say(:bt_site_rec, 'listed', NULL, 1, '2000');
SELECT settle_now();
SELECT derive_release(391::smallint) > 0;
-- one edition's strip cut further by the release's own geometries: an area Togo gives (donor Togo) takes the strip's
-- middle, and a line across Togo's south takes the side its point is on. What each leaves of the strip stays the
-- D078 holder's, still a strip the release states no holder of, listed and asked about as the whole strip was
INSERT INTO own_geometries (key, sha256, shape, geom, land, whose_line, publisher, licence) VALUES
  ('bt/middle', 'btv1', 'area', box(0.80, 10.6, 1.9, 11.19), NULL, 'a band across the border (fixture)', 'fixture', 'public domain'),
  ('bt/south', 'btv1', 'line', ST_SetSRID(ST_MakeLine(ST_MakePoint(-0.1, 10.55), ST_MakePoint(1.0, 10.55)), 4326), NULL, 'a line across the south (fixture)', 'fixture', 'public domain');
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (393, 'Benin and Togo cut further (fixture)', 'release', '2049-12-31', pov('canon'));
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (393, 7100, md5('bt1'));
SELECT c_in(393, 'BJ', NULL, 'Benin'), c_in(393, 'TG', NULL, 'Togo');
INSERT INTO canon_rules (release_id, region_id, division_id, role) VALUES (393, crid('BJ'), 71001, 'include'), (393, crid('TG'), 71003, 'include');
SELECT c_own(393, 'area/bt-middle', 'bt/middle@btv1', '{TG}'),
       c_own(393, 'area/bt-south', 'bt/south@btv1', '{TG}', ST_SetSRID(ST_MakePoint(0.5, 10.52), 4326));
SELECT derive_release(393::smallint) > 0;
SELECT expect('regions-512 an own area and a line that cut a strip of one edition leave what they do not take its D078 holder''s, each piece still listed with the claimant beside it',
  t_held_at(393, 0.905, 10.8) || '/' || t_held_at(393, 0.905, 10.575) || '/' || t_held_at(393, 0.905, 10.52) || '/'
  || t_held_at(393, 0.905, 11.195) || '/'
  || (SELECT string_agg(split_part(subject, ' at ', 1), '; ') FROM release_strips(393::smallint)) || '/' || (SELECT count(*) FROM release_strips(393::smallint)),
  'area/bt-middle/TG/area/bt-south/TG/TG over BJ; TG over BJ/2');
SELECT expect('regions-509 a listed part the cut did not produce is named where a place a traveller can tick lies beyond 1 km of its point but within the reach of a strip of its area and inscribed radius (D074)',
  place_tickable(:bt_site) || '/' || (SELECT count(*) FROM canon_region_bricks c JOIN canon_cut_pieces p ON p.id = c.piece_id WHERE p.release_id = 391) || '/'
  || round((SELECT ST_Distance(location::geography, ST_SetSRID(ST_MakePoint(1.5, 10.6), 4326)::geography) FROM places WHERE id = :bt_site)::numeric, -3) || '/'
  || (SELECT coalesce(string_agg(subject, '; '), 'none') FROM release_problems(391::smallint) WHERE problem = 'listed piece the cut did not produce'),
  'true/0/5000/BJ at 1.500 10.600');
-- an own area across Benin's unit leaves Benin its main land south of it and a rim of 0.01 degrees north of it; the
-- canon lists the rim with its point at the centre of its largest inner circle. A row whose point lies a metre off the
-- rim, inside its 500 m radius, takes nothing
INSERT INTO own_geometries (key, sha256, shape, geom, land, whose_line, publisher, licence) VALUES
  ('bt/band', 'btv1', 'area', box(0.80, 10.6, 1.9, 11.19), NULL, 'a band across Benin''s unit (fixture)', 'fixture', 'public domain');
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (392, 'Benin and Togo band (fixture)', 'release', '2049-12-31', pov('canon'));
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (392, 7100, md5('bt1'));
SELECT c_in(392, 'BJ', NULL, 'Benin'), c_in(392, 'TG', NULL, 'Togo');
INSERT INTO canon_rules (release_id, region_id, division_id, role) VALUES (392, crid('BJ'), 71001, 'include'), (392, crid('TG'), 71003, 'include'),
  (392, crid('TG'), 71001, 'exclude');
SELECT c_own(392, 'area/bt-band', 'bt/band@btv1', '{BJ}');
SELECT c_piece(392, 'BJ', 'area/bt-band', 1.35, 11.18999, 0.009, 500);
SELECT derive_release(392::smallint) > 0;
SELECT (SELECT count(*) FROM canon_region_bricks c JOIN canon_cut_pieces p ON p.id = c.piece_id WHERE p.release_id = 392) || '/'
       || t_held_at(392, 1.35, 11.195) || '/' || (SELECT count(*) FROM release_problems(392::smallint)
                                                       WHERE problem IN ('listed piece the cut did not produce', 'cut-off part no listed piece accounts for')) AS bt_off \gset
UPDATE canon_cut_pieces SET at = ST_SetSRID(ST_MakePoint(1.35, 11.195), 4326) WHERE release_id = 392;
SELECT derive_release(392::smallint) > 0;
SELECT expect('regions-510 a listed row takes the cut-off part its point lies in: a metre off the rim it takes nothing and the rim and the row are both named; at the rim''s centre it moves the rim whole',
  :'bt_off' || '|' || (SELECT count(*) FROM canon_region_bricks c JOIN canon_cut_pieces p ON p.id = c.piece_id WHERE p.release_id = 392) || '/'
  || t_held_at(392, 1.35, 11.195) || '/' || (SELECT count(*) FROM release_problems(392::smallint)
                                                  WHERE problem IN ('listed piece the cut did not produce', 'cut-off part no listed piece accounts for')),
  '0/BJ/2|2/area/bt-band/0');
-- a cut along a slanting line, a road across the plateau, leaves Benin a rim that narrows eastwards, so the box the rim
-- spans reaches down into the band; a row whose point lies in the band 250 m south of the rim, inside that box, takes
-- nothing: a row takes the part its point lies in, never one beside it
INSERT INTO own_geometries (key, sha256, shape, geom, land, whose_line, publisher, licence) VALUES
  ('bt/slant', 'btv1', 'area', ST_Multi(ST_SetSRID(ST_MakePolygon(ST_MakeLine(ARRAY[ST_MakePoint(0.80, 10.6), ST_MakePoint(1.9, 10.6), ST_MakePoint(1.9, 11.19),
                                                                                   ST_MakePoint(0.80, 11.17), ST_MakePoint(0.80, 10.6)])), 4326)),
   NULL, 'a band across Benin''s unit whose north edge slants (fixture)', 'fixture', 'public domain');
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (395, 'Benin and Togo slanting band (fixture)', 'release', '2049-12-31', pov('canon'));
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (395, 7100, md5('bt1'));
SELECT c_in(395, 'BJ', NULL, 'Benin'), c_in(395, 'TG', NULL, 'Togo');
INSERT INTO canon_rules (release_id, region_id, division_id, role) VALUES (395, crid('BJ'), 71001, 'include'), (395, crid('TG'), 71003, 'include'),
  (395, crid('TG'), 71001, 'exclude');
SELECT c_own(395, 'area/bt-slant', 'bt/slant@btv1', '{BJ}');
SELECT c_piece(395, 'BJ', 'area/bt-slant', 1.75, 11.185, 0.009, 500);
SELECT derive_release(395::smallint) > 0;
SELECT expect('regions-975 a listed row whose point lies off its part takes nothing, however near: 250 m south of a slanting rim, inside the box the rim spans, it takes nothing and the rim and the row are both named',
  (SELECT count(*) FROM canon_region_bricks c JOIN canon_cut_pieces p ON p.id = c.piece_id WHERE p.release_id = 395) || '/'
  || t_held_at(395, 1.75, 11.195) || '/' || t_held_at(395, 1.75, 11.185) || '/'
  || (SELECT count(*) FROM release_problems(395::smallint) WHERE problem IN ('listed piece the cut did not produce', 'cut-off part no listed piece accounts for')) || '/'
  || 50 * round(ST_Distance(ST_SetSRID(ST_MakePoint(1.75, 11.185), 4326)::geography,
                            (SELECT ST_Union(b.geom) FROM canon_region_bricks c JOIN bricks b ON b.id = c.brick_id
                              WHERE c.release_id = 395 AND c.region_id = crid('BJ') AND ST_Y(ST_Centroid(b.geom)) > 11)::geography)::numeric / 50),
  '0/BJ/area/bt-slant/2/250');
-- an islet in the Mono, the border river further south, that both units draw whole: no other ground of either touches
-- it, so the two borders are equal (none), and the strip goes by the canon region's identity, the lower external id
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2)
SELECT id, par, nm, 7100, k, 1, false, g, geo_area_km2(g) FROM (VALUES
  (71004, 71000, 'Mono (fixture)', 'BEN.s', ST_Multi(ST_Union(box(1.6, 6.2, 1.7, 6.4), box(1.75, 6.3, 1.751, 6.301)))),
  (71005, 71002, 'Maritime (fixture)', 'TGO.s', ST_Multi(ST_Union(box(1.8, 6.2, 1.9, 6.4), box(1.75, 6.3, 1.751, 6.301))))) v(id, par, nm, k, g);
SELECT seed_bricks() = 2 AS bt_seeded_islet \gset
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (394, 'Benin and Togo islet (fixture)', 'release', '2049-12-31', pov('canon'));
INSERT INTO canon_release_editions (release_id, provider_id, pin, left_out) VALUES (394, 7100, md5('bt1'), '{BEN.w,TGO.e}');
SELECT c_in(394, 'BJ', NULL, 'Benin'), c_in(394, 'TG', NULL, 'Togo');
INSERT INTO canon_rules (release_id, region_id, division_id, role) VALUES (394, crid('BJ'), 71004, 'include'), (394, crid('TG'), 71005, 'include');
SELECT derive_release(394::smallint) > 0;
SELECT expect('regions-513 an islet two units of one edition draw whole, bordered by neither''s other ground, goes to the claimant whose canon id sorts first, the other named beside it',
  :'bt_seeded_islet' || '/' || t_held_at(394, 1.7505, 6.3005) || '/' || (SELECT string_agg(split_part(subject, ' at ', 1), '; ') FROM release_strips(394::smallint)),
  't/BJ/BJ over TG');
ROLLBACK;
SELECT expect('regions-511 the part leaves nothing behind',
  (SELECT count(*) FROM division_providers WHERE id = 7100) || '/' || (SELECT count(*) FROM canon_releases WHERE id BETWEEN 390 AND 399) || '/'
  || (SELECT count(*) FROM administrative_divisions WHERE id BETWEEN 71000 AND 71999) || '/' || (SELECT count(*) FROM points_of_view WHERE key = 'bt-provider') || '/'
  || (SELECT count(*) FROM canon_regions WHERE external_id IN ('mirror:BEN', 'mirror:TGO', 'mirror:BEN.w', 'mirror:TGO.e')) || '/'
  || (SELECT count(*) FROM own_geometries WHERE key LIKE 'bt/%') || '/' || (SELECT count(*) FROM identifiers WHERE value IN ('7191', '7192', '7193')) || '/'
  || (SELECT count(*) FROM canon_regions WHERE external_id LIKE 'area/bt-%'),
  '0/0/0/0/0/0/0/0');
-- One edition's overlap under D078, piece by piece, with the release's list of the pieces (overlaps_D078.csv) read as
-- the loader reads it, and the credit of a file that combines inputs. Fixture ids 79000-79999 (the provider 7900 and its
-- units), releases 450-459; every block is rolled back. Benin's unit is drawn 110 m over Togo's along a tenth of a
-- degree of their border, and again further north, and Togo's as far over Benin's in between: three pieces of the
-- ground both draw, each bordering its drawer's own ground along the line and the other bank's on three sides, so the
-- longer border gives each to the bank it reaches into, and a whole brick of the three would give all three to one
BEGIN;
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence) VALUES (7900, 'Benin and Togo provider, pieces (fixture)', 'land', 'bjtg', md5('bjtg'), '2026-11-23', 'fixture');
INSERT INTO countries (key, iso_code, name, kind) VALUES ('BJ', 'BJ', 'Benin', 'iso_entry'), ('TG', 'TG', 'Togo', 'iso_entry') ON CONFLICT DO NOTHING;
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2)
SELECT id, par, nm, 7900, k, CASE WHEN par IS NULL THEN 0 ELSE 1 END, g IS NULL, g, CASE WHEN g IS NOT NULL THEN geo_area_km2(g) END FROM (VALUES
  (79000, NULL::int, 'Benin', 'BEN', NULL::geometry),
  (79001, 79000, 'Plateaux (fixture)', 'BEN.p', ST_Multi(ST_Union(ARRAY[box(1.0, 9.0, 2.0, 10.0), box(0.999, 9.1, 1.0, 9.2), box(0.999, 9.8, 1.0, 9.9)]))),
  (79002, NULL, 'Togo', 'TGO', NULL),
  (79003, 79002, 'Centrale (fixture)', 'TGO.c', ST_Multi(ST_Union(box(0.0, 9.0, 1.0, 10.0), box(1.0, 9.5, 1.001, 9.6))))) v(id, par, nm, k, g);
SELECT seed_bricks() >= 2 AS bjtg_seeded \gset
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES
  (450, 'Benin and Togo, no list (fixture)', 'release', '2050-12-31', pov('canon')),
  (451, 'Benin and Togo, listed (fixture)', 'release', '2050-12-31', pov('canon')),
  (452, 'Benin and Togo, listed wrong (fixture)', 'release', '2050-12-31', pov('canon'));
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (450, 7900, md5('bjtg')), (451, 7900, md5('bjtg')), (452, 7900, md5('bjtg'));
SELECT c_in(r, 'BJ', NULL, 'Benin'), c_in(r, 'TG', NULL, 'Togo') FROM generate_series(450, 452) r;
INSERT INTO canon_rules (release_id, region_id, division_id, role)
SELECT r, crid(x.ext), x.unit, 'include' FROM generate_series(450, 452) r, (VALUES ('BJ', 79001), ('TG', 79003)) x(ext, unit);
SELECT derive_release(450::smallint) > 0;
SELECT expect('regions-980 a release that lists no piece gives each piece of the ground two units of one edition both draw its own holder by D078, the region with the longer shared border: each bump of Benin''s unit to Togo, the bump of Togo''s to Benin, each bank keeping its own ground and each piece listed with how it was given',
  :'bjtg_seeded' || '/' || t_held_at(450, 0.9995, 9.15) || '/' || t_held_at(450, 1.0005, 9.55) || '/' || t_held_at(450, 0.9995, 9.85) || '/'
  || t_held_at(450, 0.5, 9.5) || '/' || t_held_at(450, 1.5, 9.5) || '/'
  || (SELECT string_agg(split_part(subject, ' at ', 1) || ', ' || split_part(subject, ', ', 3), '; ' ORDER BY subject COLLATE "C") FROM release_notes(450::smallint)
       WHERE note = 'ground two regions'' units both draw (D078)'),
  't/TG/BJ/TG/TG/BJ/BJ over TG, by the longer border; TG over BJ, by the longer border; TG over BJ, by the longer border');
-- the release lists the two southern pieces, as the loader reads overlaps_D078.csv: the first held by Togo, as the
-- border gives it, the second by Togo though the border gives it to Benin. The list is the canon's statement of its
-- cleaning's merge, checked and never applied: a holder the model does not derive is the release's error. The
-- northern bump lies under an outline Benin gives, and the list leaves it out; a line Benin gives runs across the
-- first piece, and its holder's side takes what it splits off
INSERT INTO own_geometries (key, sha256, shape, geom, land, whose_line, publisher, licence) VALUES
  ('bjtg/outline', 'bjtgv1', 'area', box(0.99, 9.75, 1.01, 9.95), NULL, 'an outline across the border (fixture)', 'fixture', 'public domain'),
  ('bjtg/line', 'bjtgv1', 'line', ST_SetSRID(ST_MakeLine(ST_MakePoint(0.9, 9.15), ST_MakePoint(2.1, 9.15)), 4326), NULL, 'a line across the south (fixture)', 'fixture', 'public domain');
SELECT c_own(451, 'area/bjtg-outline', 'bjtg/outline@bjtgv1', '{BJ}'),
       c_own(451, 'area/bjtg-south', 'bjtg/line@bjtgv1', '{BJ}', ST_SetSRID(ST_MakePoint(1.5, 9.12), 4326));
CREATE TEMP TABLE overlaps_file (unit_a text, region_a text, unit_b text, region_b text, holder text, lon text, lat text, area_m2 float8,
                                 border_with_a_m float8, border_with_b_m float8);
COPY overlaps_file FROM STDIN WITH (FORMAT csv, HEADER true);
unit_a,region_a,unit_b,region_b,holder,lon,lat,area_m2,border_with_a_m,border_with_b_m
BEN.p,BJ,TGO.c,TG,TG,0.9995,9.15,1220000,11060,11280
BEN.p,BJ,TGO.c,TG,TG,1.0005,9.55,1220000,11060,11280
\.
INSERT INTO canon_overlaps (release_id, unit_a_id, region_a_id, unit_b_id, region_b_id, holder_region_id, at, area_m2)
SELECT 451, ua.id, crid(f.region_a), ub.id, crid(f.region_b), crid(f.holder), ST_SetSRID(ST_MakePoint(f.lon::float8, f.lat::float8), 4326), f.area_m2
  FROM overlaps_file f JOIN administrative_divisions ua ON ua.provider_id = 7900 AND ua.provider_key = f.unit_a
  JOIN administrative_divisions ub ON ub.provider_id = 7900 AND ub.provider_key = f.unit_b;
SELECT derive_release(451::smallint) > 0;
SELECT expect('regions-981 a release that lists its pieces is checked, never applied: the first is Togo''s as it states; the second goes by the border to Benin, and the release stating Togo there is named, a problem at 1.2 km²; the line Benin gives takes its side of the first',
  t_held_at(451, 0.9995, 9.18) || '/' || t_held_at(451, 0.9995, 9.12) || '/' || t_held_at(451, 1.0005, 9.55) || '/'
  || (SELECT coalesce(string_agg(problem || ': ' || subject, '; ' ORDER BY subject COLLATE "C"), 'none') FROM release_problems(451::smallint) WHERE problem LIKE 'listed strip%'),
  'TG/area/bjtg-south/BJ/listed strip held otherwise than the release states: BEN.p / TGO.c at 1.001 9.550, held by TG');
SELECT expect('regions-982 the holder the longer border gives a piece where the release lists none is the holder the release states for it where the canon measured the same: one rule, read in one step',
  t_held_at(450, 0.9995, 9.15) || '/' || (SELECT cr.external_id FROM canon_overlaps o JOIN canon_regions cr ON cr.id = o.holder_region_id
                                           WHERE o.release_id = 451 AND ST_Intersects(o.at, box(0.999, 9.1, 1.0, 9.2))) || '/' || t_held_at(451, 0.9995, 9.18),
  'TG/TG/TG');
SELECT expect('regions-983 a piece under an own outline Benin gives follows the outline, though the longer border gives it to Togo: the outline decides that ground, whoever holds the piece, and Togo keeps its own side of the outline',
  t_held_at(450, 0.9995, 9.85) || '/' || t_held_at(451, 0.9995, 9.85) || '/' || t_held_at(451, 1.005, 9.85) || '/' || t_held_at(451, 0.995, 9.85),
  'TG/area/bjtg-outline/area/bjtg-outline/TG');
-- a list the release gets wrong: the first piece held by a region that claims none of it; the second listed under a
-- region whose units do not draw it and again under a unit that does not, each held against the border; a row whose
-- point lies on Togo's own ground, held by Benin; and the northern piece held by a region that claims none of it,
-- though the row is small and nothing a traveller does stands near it
SELECT c_own(452, 'area/bjtg-outline', 'bjtg/outline@bjtgv1', '{BJ}');
TRUNCATE overlaps_file;
COPY overlaps_file FROM STDIN WITH (FORMAT csv, HEADER true);
unit_a,region_a,unit_b,region_b,holder,lon,lat,area_m2,border_with_a_m,border_with_b_m
BEN.p,BJ,TGO.c,TG,area/bjtg-outline,0.9995,9.15,1220000,11060,11280
BEN.p,area/bjtg-outline,TGO.c,TG,TG,1.0005,9.55,1220000,11060,11280
BEN,BJ,TGO.c,TG,TG,1.0005,9.55,1220000,11060,11280
BEN.p,BJ,TGO.c,TG,BJ,0.5,9.3,2,0.5,1.5
BEN.p,BJ,TGO.c,TG,area/bjtg-outline,0.9995,9.85,2,1,1
\.
INSERT INTO canon_overlaps (release_id, unit_a_id, region_a_id, unit_b_id, region_b_id, holder_region_id, at, area_m2)
SELECT 452, ua.id, crid(f.region_a), ub.id, crid(f.region_b), crid(f.holder), ST_SetSRID(ST_MakePoint(f.lon::float8, f.lat::float8), 4326), f.area_m2
  FROM overlaps_file f JOIN administrative_divisions ua ON ua.provider_id = 7900 AND ua.provider_key = f.unit_a
  JOIN administrative_divisions ub ON ub.provider_id = 7900 AND ub.provider_key = f.unit_b;
SELECT derive_release(452::smallint) > 0;
SELECT expect('regions-984 a listed piece whose holder is neither of its two regions is the release''s error, a problem whatever its size; a row whose regions or units are not the piece''s is read by its point and holder alone, a problem at 1.2 km² where its holder holds no ground there; each piece goes by the border; the row on Togo''s own ground held by Benin, 2 m² with nothing a traveller does within 1 km, is a note',
  t_held_at(452, 0.9995, 9.15) || '/' || t_held_at(452, 1.0005, 9.55) || '/'
  || (SELECT coalesce(string_agg(problem || ': ' || subject, '; ' ORDER BY problem, subject COLLATE "C"), 'none') FROM release_problems(452::smallint) WHERE problem LIKE 'listed strip%') || '/'
  || (SELECT coalesce(string_agg(note || ': ' || subject, '; ' ORDER BY subject COLLATE "C"), 'none') FROM release_notes(452::smallint) WHERE note LIKE 'listed strip%'),
  'TG/BJ/listed strip held by neither of its regions: BEN.p / TGO.c at 1.000 9.150, held by area/bjtg-outline; listed strip held by neither of its regions: BEN.p / TGO.c at 1.000 9.850, held by area/bjtg-outline; listed strip held otherwise than the release states: BEN / TGO.c at 1.001 9.550, held by TG; listed strip held otherwise than the release states: BEN.p / TGO.c at 1.001 9.550, held by TG/listed strip held otherwise than the release states: BEN.p / TGO.c at 0.500 9.300, held by BJ');
-- a village of Centrale 550 m from the row on Togo's own ground
SELECT t_place() AS bjtg_village \gset
SELECT t_record(1, '7991', :bjtg_village) AS bjtg_village_rec \gset
SELECT t_say(:bjtg_village_rec, 'name', 'A village of Centrale (fixture)'), t_say(:bjtg_village_rec, 'location', pt(0.505, 9.3)),
       t_say(:bjtg_village_rec, 'listed', NULL, 1, '2000');
SELECT settle_now();
SELECT expect('regions-985 once a place a traveller can tick stands within 1 km of a listed piece held otherwise than the release states, it is a problem and no note',
  place_tickable(:bjtg_village) || '/'
  || (SELECT coalesce(string_agg(subject, '; '), 'none') FROM release_problems(452::smallint) WHERE problem = 'listed strip held otherwise than the release states' AND subject LIKE '% 0.500 %') || '/'
  || (SELECT coalesce(string_agg(subject, '; '), 'none') FROM release_notes(452::smallint) WHERE note LIKE 'listed strip%'),
  'true/BEN.p / TGO.c at 0.500 9.300, held by BJ/none');
-- the credit of a file that combines inputs: its publisher names the holder of each licence in the licence's order, a
-- government's work and then a working group's; a file naming one holder for two licences, and one whose holder's name
-- holds a ';' in brackets, read as two holders
INSERT INTO own_geometries (key, sha256, shape, geom, land, whose_line, publisher, licence) VALUES
  ('bjtg/combined', 'bjtgv1', 'area', box(1.2, 9.2, 1.3, 9.3), NULL, 'two parties'' lines (fixture)',
   'US Department of State (fixture); Information Management Working Group, OCHA (fixture)', 'US government work; CC BY-IGO'),
  ('bjtg/one-holder', 'bjtgv1', 'area', box(1.4, 9.2, 1.5, 9.3), NULL, 'two inputs, one holder named (fixture)', 'UN OCHA (fixture)', 'CC BY-IGO; ODbL 1.0'),
  ('bjtg/bracketed', 'bjtgv1', 'area', box(1.6, 9.2, 1.7, 9.3), NULL, 'one input (fixture)',
   'National Statistics Office (fixture), via COD-AB on HDX (cod-ab-geo; modifications by OCHA)', 'CC BY-IGO');
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (453, 'Benin and Togo credits (fixture)', 'release', '2050-12-31', pov('canon'));
SELECT c_in(453, 'BJ', NULL, 'Benin');
SELECT c_own(453, 'area/bjtg-combined', 'bjtg/combined@bjtgv1', '{}'), c_own(453, 'area/bjtg-one-holder', 'bjtg/one-holder@bjtgv1', '{}'),
       c_own(453, 'area/bjtg-bracketed', 'bjtg/bracketed@bjtgv1', '{}');
SELECT expect('regions-986 the n-th licence of a file is credited to its n-th holder and never as a holder not stated where the two lists are as long; a file naming one holder for two licences pairs none of them, nor does one whose holder''s name holds a '';'', every '';'' separating two holders',
  (SELECT string_agg(credit, ' | ' ORDER BY credit COLLATE "C") FROM release_credits(453::smallint)),
  'Information Management Working Group, OCHA (fixture) (CC BY-IGO) | an input under CC BY-IGO, holder not stated | an input under CC BY-IGO, holder not stated; © OpenStreetMap contributors');
SELECT expect('regions-987 a file whose licence''s parts and named holders differ in number is a problem of the release, and a file whose lists pair is none',
  (SELECT coalesce(string_agg(subject, '; ' ORDER BY subject), 'none') FROM release_problems(453::smallint) WHERE problem = 'licence whose holders do not pair'),
  'bjtg/bracketed@bjtgv1: licence parts 1, holders 2; bjtg/one-holder@bjtgv1: licence parts 2, holders 1');
ROLLBACK;
SELECT expect('regions-988 the part leaves nothing behind',
  (SELECT count(*) FROM division_providers WHERE id = 7900) || '/' || (SELECT count(*) FROM canon_releases WHERE id BETWEEN 450 AND 459) || '/'
  || (SELECT count(*) FROM administrative_divisions WHERE id BETWEEN 79000 AND 79999) || '/' || (SELECT count(*) FROM own_geometries WHERE key LIKE 'bjtg/%') || '/'
  || (SELECT count(*) FROM canon_regions WHERE external_id LIKE 'area/bjtg-%') || '/' || (SELECT count(*) FROM identifiers WHERE value = '7991') || '/'
  || (SELECT count(*) FROM canon_overlaps) || '/' || (SELECT count(*) FROM pg_class WHERE relname = 'overlaps_file'),
  '0/0/0/0/0/0/0/0');
-- The pieces of a cut tile what it cut, and the check reads ground no region holds in the plane the cuts are made in.
-- Fixture ids 70000-70999 (the providers 7000, 7001 and 7002 and their units), releases 480-489; the block is rolled back. A steppe
-- district ten degrees wide along two parallels, a leased town's outline cut across its middle: on the spheroid each
-- long edge is a great circle that a cut's vertex bends, so the pieces' areas do not add up to the district's, though
-- they tile it. A border district two neighbours each overlap by a bump, and by a hairline under the cut's floor where
-- their two lines meet the border: each hairline, of its own cut, joins the part of its unit it borders longest, so the
-- two side by side, together over the floor, are held and the district has no gap
BEGIN;
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence) VALUES (7000, 'steppe provider (fixture)', 'land', 'tl1', md5('tl1'), '2026-11-23', 'fixture'),
  (7001, 'border provider (fixture)', 'land', 'tl2', md5('tl2'), '2026-11-23', 'fixture');
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2)
SELECT id, par, nm, CASE WHEN id < 70010 THEN 7000 ELSE 7001 END, k, CASE WHEN par IS NULL THEN 0 ELSE 1 END, g IS NULL, g, CASE WHEN g IS NOT NULL THEN geo_area_km2(g) END FROM (VALUES
  (70000, NULL::int, 'Steppe (fixture)', 'ST', NULL::geometry),
  (70001, 70000, 'A steppe district (fixture)', 'ST.d', ST_Multi(box(50.0, 44.0, 60.0, 46.0))),
  (70010, NULL, 'Border (fixture)', 'BR', NULL),
  (70011, 70010, 'South neighbour (fixture)', 'BR.s',
   ST_Multi(ST_GeomFromText('POLYGON((9 0, 10 0, 10 0.1, 10.01 0.1, 10.01 0.2, 10 0.2, 10 0.4, 10.000000000016 0.5, 9 0.5, 9 0))', 4326))),
  (70012, 70010, 'North neighbour (fixture)', 'BR.n',
   ST_Multi(ST_GeomFromText('POLYGON((9 0.5, 10.000000000016 0.5, 10 0.6, 10 0.8, 10.01 0.8, 10.01 0.9, 10 0.9, 10 1, 9 1, 9 0.5))', 4326))),
  (70013, 70010, 'Border district (fixture)', 'BR.d', ST_Multi(box(10.0, 0.0, 11.0, 1.0)))) v(id, par, nm, k, g);
SELECT seed_bricks() >= 4 AS tile_seeded \gset
INSERT INTO own_geometries (key, sha256, shape, geom, land, whose_line, publisher, licence) VALUES
  ('tile/town', 'tilev1', 'area', box(54.0, 43.0, 56.0, 47.0), NULL, 'a leased town''s outline (fixture)', 'fixture', 'public domain');
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES
  (480, 'long edges cut (fixture)', 'release', '2051-12-31', pov('canon')),
  (481, 'neighbours overlap (fixture)', 'release', '2051-12-31', pov('canon'));
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (480, 7000, md5('tl1')), (481, 7001, md5('tl2'));
SELECT c_units(480, 'fx/tile-steppe', ARRAY[70001]), c_own(480, 'area/tile-town', 'tile/town@tilev1', '{fx/tile-steppe}');
SELECT c_units(481, 'fx/tile-south', ARRAY[70011]), c_units(481, 'fx/tile-north', ARRAY[70012]), c_units(481, 'fx/tile-border', ARRAY[70013]);
SELECT derive_release(480::smallint) > 0, derive_release(481::smallint) > 0;
-- the ground of a unit no held brick covers, in the plane: the unit less the union of every held brick whose inside
-- meets it, whatever cut it
CREATE TEMP TABLE tile_res AS
SELECT d.id AS unit, ST_Area(ST_Difference(d.geom, (SELECT ST_Union(b.geom) FROM canon_region_bricks c JOIN bricks b ON b.id = c.brick_id
                                                    WHERE c.release_id = r.rel AND b.geom && d.geom AND ST_Relate(b.geom, d.geom, '2********')))) AS deg2,
       d.geom_area_km2 - (SELECT sum(b.area_km2) FROM canon_region_bricks c JOIN bricks b ON b.id = c.brick_id
                           WHERE c.release_id = r.rel AND (b.division_id = d.id OR b.cut_by_unit = d.id AND b.cut_side = 'in')) AS sum_km2
  FROM (VALUES (480, 70001), (481, 70013)) r(rel, unit) JOIN administrative_divisions d ON d.id = r.unit;
SELECT expect('regions-990 a leased town''s outline cut across a district ten degrees wide leaves pieces that tile it in the plane, though their areas on the spheroid do not add up to the district''s, by more than a hectare, and the check names no ground of it no region holds',
  t_held_at(480, 55, 45) || '/' || t_held_at(480, 52, 45) || '/' || t_held_at(480, 58, 45) || '/'
  || (SELECT (deg2 <= cut_floor()) || '/' || (abs(sum_km2) > 0.01) FROM tile_res WHERE unit = 70001) || '/'
  || (SELECT count(*) FROM release_problems(480::smallint) WHERE problem = 'unit in no region'),
  'area/tile-town/fx/tile-steppe/fx/tile-steppe/true/true/0');
SELECT expect('regions-991 two hairlines of the ground two neighbours share with a district, each under the cut''s floor and of its own cut, side by side over the floor, leave the district no gap: each joins its neighbour''s part, the check names nothing, and each bump goes by the longer border',
  (SELECT (deg2 <= cut_floor())::text FROM tile_res WHERE unit = 70013) || '/'
  || (SELECT coalesce(string_agg(subject, '; '), 'none') FROM release_problems(481::smallint) WHERE problem = 'unit in no region') || '/'
  || t_held_at(481, 10.005, 0.15) || '/' || t_held_at(481, 10.005, 0.85) || '/' || t_held_at(481, 10.5, 0.5),
  'true/none/fx/tile-border/fx/tile-border/fx/tile-border');
-- ground a derivation left to no region: the district's eastern piece taken out of what the release holds
DELETE FROM canon_region_bricks c USING bricks b
 WHERE c.release_id = 480 AND b.id = c.brick_id AND b.division_id = 70001 AND ST_Covers(b.geom, ST_SetSRID(ST_MakePoint(58, 45), 4326));
SELECT expect('regions-992 a part of a unit''s ground over the cut''s floor that no held brick covers is named with its point and its area, the canon''s measure of a part; the unit is not named whole, part of it being held',
  (SELECT string_agg(split_part(subject, ', ', 1) || '/' || (subject LIKE '% m²'), '; ') FROM release_problems(480::smallint) WHERE problem = 'unit in no region'),
  'ST.d at 58.000 45.000/true');
-- a part of a unit's ground no held brick covers is named however small it is over the cut's floor, in the plane the
-- cuts are made in, never by the area the unit and its held ground differ by on the spheroid: an equatorial parish cut
-- round a speck of land no region holds, under a square metre, its rest held
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence) VALUES (7002, 'equator provider (fixture)', 'land', 'tl3', md5('tl3'), '2026-11-23', 'fixture');
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2) VALUES
  (70020, NULL, 'Equator (fixture)', 7002, 'EQ', 0, true, NULL, NULL),
  (70021, 70020, 'An equatorial parish (fixture)', 7002, 'EQ.p', 1, false, box(30.0, 0.0, 30.01, 0.01), geo_area_km2(box(30.0, 0.0, 30.01, 0.01)));
SELECT seed_bricks() >= 1 AS tile_seeded_eq \gset
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (482, 'a speck left to no region (fixture)', 'release', '2051-12-31', pov('canon'));
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (482, 7002, md5('tl3'));
SELECT c_units(482, 'fx/tile-parish', ARRAY[70021]);
SELECT derive_release(482::smallint) > 0;
INSERT INTO own_geometries (key, sha256, shape, geom, land, whose_line, publisher, licence) VALUES
  ('tile/speck', 'tilev1', 'area', ST_Multi(ST_GeomFromText('POLYGON((30.005 0.005, 30.005005 0.005, 30.005 0.005005, 30.005 0.005))', 4326)), NULL,
   'a speck (fixture)', 'fixture', 'public domain')
RETURNING id AS tile_speck \gset
SELECT b.id AS tile_parish FROM bricks b WHERE b.division_id = 70021 AND b.parent_brick_id IS NULL \gset
SELECT k.brick_id AS tile_rest FROM add_cut_bricks(:tile_parish, :tile_speck, NULL, 482::smallint) k WHERE k.side = 'out' \gset
UPDATE canon_region_bricks SET brick_id = :tile_rest WHERE release_id = 482 AND brick_id = :tile_parish;
SELECT expect('regions-999 a part of a unit''s ground no held brick covers is named however small it is over the cut''s floor, though the unit and its held ground differ on the spheroid by less than a square metre: a speck of an equatorial parish no region holds',
  (SELECT (abs(d.geom_area_km2 - geo_area_km2(b.geom)) < 1e-6)::text FROM administrative_divisions d, bricks b WHERE d.id = 70021 AND b.id = :tile_rest) || '/'
  || (SELECT coalesce(string_agg(subject, '; '), 'none') FROM release_problems(482::smallint) WHERE problem = 'unit in no region'),
  'true/EQ.p at 30.005 0.005, 0.15 m²');
ROLLBACK;
SELECT expect('regions-993 the part leaves nothing behind',
  (SELECT count(*) FROM division_providers WHERE id IN (7000, 7001, 7002)) || '/' || (SELECT count(*) FROM canon_releases WHERE id BETWEEN 480 AND 489) || '/'
  || (SELECT count(*) FROM administrative_divisions WHERE id BETWEEN 70000 AND 70999) || '/' || (SELECT count(*) FROM own_geometries WHERE key LIKE 'tile/%') || '/'
  || (SELECT count(*) FROM canon_regions WHERE external_id LIKE 'fx/tile-%' OR external_id LIKE 'area/tile-%') || '/' || (SELECT count(*) FROM pg_class WHERE relname = 'tile_res'),
  '0/0/0/0/0/0');
-- A release's edition says what it leaves out, a live release stays what it was published as, and what a release states
-- of its regions across releases and points of view is checked against its bricks (fixture units 75000-75004, provider
-- 410, releases 410-413). Denmark with Bornholm left out, and Crimea as Ukraine's unit
BEGIN;
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence) VALUES (410, 'units left out (fixture)', 'land', 'lo1', md5('lo1'), '2026-11-23', 'fixture');
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2)
SELECT id, par, nm, 410, k, CASE WHEN par IS NULL THEN 0 ELSE 1 END, g IS NULL, g, CASE WHEN g IS NOT NULL THEN geo_area_km2(g) END FROM (VALUES
  (75000, NULL::int, 'Denmark', 'DNK', NULL::geometry), (75001, 75000, 'Zealand (fixture)', 'DNK.x-zealand', box(11.5, 55.3, 12.6, 55.9)),
  (75002, 75000, 'Bornholm (fixture)', 'DNK.x-bornholm', box(14.6, 55.0, 15.2, 55.3)),
  (75003, NULL, 'Ukraine', 'UKR', NULL), (75004, 75003, 'Crimea (fixture)', 'UKR.x-crimea', box(32.4, 44.3, 36.7, 46.1))) v(id, par, nm, k, g);
SELECT seed_bricks() >= 3 AS tr_seeded \gset
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES
  (410, 'left out (fixture)', 'release', '2046-12-31', pov('canon')), (411, 'Crimea of the first year (fixture)', 'release', '2045-12-31', pov('canon')),
  (412, 'Crimea of the next year (fixture)', 'release', '2046-12-31', pov('canon')), (413, 'Crimea under a party (fixture)', 'release', '2047-12-31', pov('canon'));
INSERT INTO canon_release_editions (release_id, provider_id, pin, left_out) VALUES (410, 410, md5('lo1'), '{DNK.x-bornholm}'),
  (411, 410, md5('lo1'), '{}'), (412, 410, md5('lo1'), '{}'), (413, 410, md5('lo1'), '{}');
SELECT c_in(410, 'fx/DK'), c_in(411, 'fx/crimea-ua'), c_in(412, 'fx/crimea-ru'), c_in(413, 'fx/crimea');
INSERT INTO canon_rules (release_id, region_id, division_id, role) VALUES (410, crid('fx/DK'), 75000, 'include'), (411, crid('fx/crimea-ua'), 75004, 'include'),
  (412, crid('fx/crimea-ru'), 75004, 'include'), (413, crid('fx/crimea'), 75004, 'include');
SELECT derive_release(410::smallint) > 0, derive_release(411::smallint) > 0, derive_release(412::smallint) > 0, derive_release(413::smallint) > 0;
SELECT expect('regions-701 Bornholm, left out by the edition, is held by none though a rule includes Denmark, which holds Zealand',
  (SELECT string_agg(d.provider_key, ',' ORDER BY d.provider_key) FROM canon_region_bricks c JOIN bricks b ON b.id = c.brick_id JOIN administrative_divisions d ON d.id = b.division_id
    WHERE c.release_id = 410), 'DNK.x-zealand');
SELECT expect_error('regions-702 a release live is what it was published as: an admin cannot mark the live release a draft', format('UPDATE canon_releases SET draft = true WHERE id = %s', current_release()), '23514');
INSERT INTO canon_correspondence (from_release_id, from_region_id, to_release_id, to_region_id, relation, entity)
VALUES (411, crid('fx/crimea-ua'), 412, crid('fx/crimea-ru'), 'same', 'continues');
SELECT expect('regions-703 a region stated the same in the next release is the same region: Crimea of one release stated the same as another region holding the same bricks is named',
  coalesce((SELECT string_agg(subject, '; ') FROM release_problems(412::smallint) WHERE problem = 'correspondence the bricks do not show'), 'none'), 'fx/crimea-ua same fx/crimea-ru');
SELECT c_attr(413, 'UA', 'fx/crimea', 'UA');
SELECT coalesce((SELECT string_agg(subject, '; ') FROM release_problems(413::smallint) WHERE problem = 'leaf with no country under the release''s own point of view'), 'none') AS tr_noown \gset
SELECT c_attr(413, 'canon', 'fx/crimea', 'RU');
SELECT expect('regions-704 a leaf attributed to Ukraine under Ukraine''s view alone has no country under the release''s own view and is named, until the release states one',
  :'tr_noown' || '/' || coalesce((SELECT string_agg(subject, '; ') FROM release_problems(413::smallint) WHERE problem = 'leaf with no country under the release''s own point of view'), 'none'), 'fx/crimea/none');
ROLLBACK;
SELECT expect('regions-705 the part leaves nothing behind',
  (SELECT count(*) FROM division_providers WHERE id = 410) || '/' || (SELECT count(*) FROM canon_releases WHERE id BETWEEN 410 AND 419) || '/'
  || (SELECT count(*) FROM canon_regions WHERE external_id LIKE 'fx/%') || '/' || (SELECT count(*) FROM administrative_divisions WHERE id BETWEEN 75000 AND 75004), '0/0/0/0');
