-- smoke/14-regions-added-land.sql: The substrate, the canon, its points of view and the views (model.sql § 5 and §
-- 13), the cut's floor, added land and publishing: a part under the floor, the bricks a unit keeps, the land a release
-- adds, a seam window, a brick cut by two areas, and the re-keying and the drawing at a publish.
-- It runs under the canon's releases. Its cases that run under the provider's mirror are in smoke/04-regions.sql.
-- It holds ADR-0122; the canon's D043, D049, D081, D083.
-- Cases regions-514 to regions-519, regions-550 to regions-551, regions-561 to regions-562, regions-566 to regions-567,
-- regions-640 to regions-641, regions-720 to regions-750, regions-977 to regions-979, regions-989, regions-994 to
-- regions-998.
-- It needs from earlier files:
--   smoke/14-regions-first-release.sql: the helpers c_attr, c_copy_release, c_in, c_rules, c_units
-- and smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- The cut tiles every unit, the canon's statements are checked within its tolerance, an edition is cleaned as one
-- coverage in windows, a release binds the edition its manifest pins, the base layer stays under its bricks, and what a
-- release states reads back as the readers show it. Fixture ids 83000-83999 (the providers 620-626 and their units),
-- releases 620-639; every block is rolled back
SELECT count(*) AS rel_releases0 FROM canon_releases \gset
BEGIN;
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence) VALUES
  (620, 'two cuts (fixture)', 'land', 'tc1', md5('tc1'), '2026-11-23', 'fixture'),
  (621, 'pieces checked (fixture)', 'land', 'pc1', md5('pc1'), '2026-11-23', 'fixture'),
  (622, 'coverage (fixture)', 'land', 'cv', md5('cv-a'), '2026-11-23', 'fixture'),
  (623, 'coverage (fixture)', 'land', 'cv', md5('cv-b'), '2026-11-24', 'fixture'),
  (624, 'fells (fixture)', 'land', 'fl1', md5('fl1'), '2026-11-23', 'fixture');
-- a border district two neighbours each overlap by a bump, and by a hairline under the cut's floor where their two
-- lines meet the border; two units of one edition, one drawn over the other by a bump; a fell east of a trail's
-- northern end
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2)
SELECT id, par, nm, prov, k, CASE WHEN par IS NULL THEN 0 ELSE 1 END, g IS NULL, g, CASE WHEN g IS NOT NULL THEN geo_area_km2(g) END FROM (VALUES
  (83000, NULL::int, 620, 'Border (fixture)', 'BR', NULL::geometry),
  (83001, 83000, 620, 'South neighbour (fixture)', 'BR.s',
   ST_Multi(ST_GeomFromText('POLYGON((9 0, 10 0, 10 0.1, 10.01 0.1, 10.01 0.2, 10 0.2, 10 0.4, 10.000000000016 0.5, 9 0.5, 9 0))', 4326))),
  (83002, 83000, 620, 'North neighbour (fixture)', 'BR.n',
   ST_Multi(ST_GeomFromText('POLYGON((9 0.5, 10.000000000016 0.5, 10 0.6, 10 0.8, 10.01 0.8, 10.01 0.9, 10 0.9, 10 1, 9 1, 9 0.5))', 4326))),
  (83003, 83000, 620, 'Border district (fixture)', 'BR.d', ST_Multi(box(10.0, 0.0, 11.0, 1.0))),
  (83010, NULL, 621, 'Benin', 'BEN', NULL),
  (83011, 83010, 621, 'Plateaux (fixture)', 'BEN.p', ST_Multi(ST_Union(box(1.0, 9.0, 2.0, 10.0), box(0.999, 9.1, 1.0, 9.2)))),
  (83012, NULL, 621, 'Togo', 'TGO', NULL),
  (83013, 83012, 621, 'Centrale (fixture)', 'TGO.c', ST_Multi(box(0.0, 9.0, 1.0, 10.0))),
  (83040, NULL, 624, 'Fells (fixture)', 'FL', NULL),
  (83041, 83040, 624, 'A fell (fixture)', 'FL.e', ST_Multi(box(18.5814, 68.0, 19.0, 68.35)))) v(id, par, prov, nm, k, g);
-- one coverage loaded twice, as two editions of one label: eight units in a row, the first and the fourth each drawn
-- over the next by a bump
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2)
SELECT e.base, NULL, 'Coverage (fixture)', e.prov, 'CV', 0, true, NULL, NULL FROM (VALUES (83020, 622), (83030, 623)) e(base, prov)
UNION ALL
SELECT e.base + i, e.base, 'Coverage unit ' || i || ' (fixture)', e.prov, 'CV.' || i, 1, false, g.g, geo_area_km2(g.g)
  FROM (VALUES (83020, 622), (83030, 623)) e(base, prov) CROSS JOIN generate_series(1, 8) i
 CROSS JOIN LATERAL (SELECT ST_Multi(CASE WHEN i IN (1, 4) THEN ST_Union(box(i - 1, 20, i, 21), box(i, 20.4, i + 0.01, 20.5))
                                          ELSE box(i - 1, 20, i, 21) END) AS g) g;
SELECT clean_units(622::smallint, 30) AS rel_cleaned_w, clean_units(623::smallint, 1000000000) AS rel_cleaned_one \gset
SELECT seed_bricks() >= 8 AS rel_seeded \gset
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id, clean_snap_deg, compare_within_deg) VALUES
  (620, 'two cuts (fixture)', 'release', '2052-12-31', pov('canon'), NULL, NULL),
  (621, 'pieces within the tolerance (fixture)', 'release', '2052-12-31', pov('canon'), NULL, 1e-7),
  (622, 'pieces with no tolerance (fixture)', 'release', '2052-12-31', pov('canon'), NULL, NULL),
  (623, 'cleaned as stated (fixture)', 'release', '2052-12-31', pov('canon'), 1e-7, 1e-7),
  (624, 'fells (fixture)', 'release', '2052-12-31', pov('canon'), NULL, NULL),
  (625, 'editions bound (fixture)', 'release', '2052-12-31', pov('canon'), NULL, NULL);
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (620, 620, md5('tc1')), (621, 621, md5('pc1')), (622, 621, md5('pc1')),
  (623, 622, md5('cv-a')), (623, 621, md5('pc1')), (624, 624, md5('fl1'));
SELECT c_units(620, 'fx/rel-south', ARRAY[83001]), c_units(620, 'fx/rel-north', ARRAY[83002]), c_units(620, 'fx/rel-district', ARRAY[83003]);
SELECT c_units(r, 'fx/rel-bj', ARRAY[83011]), c_units(r, 'fx/rel-tg', ARRAY[83013]) FROM generate_series(621, 622) r;
SELECT c_units(624, 'fx/rel-fell', ARRAY[83041]);
-- the release's list of the bump, its point 5e-8 degrees east of the piece, on Benin's own ground
INSERT INTO canon_overlaps (release_id, unit_a_id, region_a_id, unit_b_id, region_b_id, holder_region_id, at, area_m2)
SELECT r, 83011, crid('fx/rel-bj'), 83013, crid('fx/rel-tg'), crid('fx/rel-tg'), ST_SetSRID(ST_MakePoint(1.00000005, 9.15), 4326), 1220000
  FROM generate_series(621, 622) r;
SELECT count(*) FILTER (WHERE derive_release(r::smallint) > 0) = 4 AS rel_derived FROM unnest('{620,621,622,624}'::int[]) r \gset
SELECT expect('regions-720 a part of a cut under the floor joins the part of its own unit it borders longest: each hairline of the two cuts is held with the neighbour that draws it, and the district has no gap',
  :'rel_seeded' || '/' || :'rel_derived' || '/' || t_held_at(620, 10.000000000004, 0.45) || '/' || t_held_at(620, 10.000000000004, 0.55) || '/'
  || t_held_at(620, 10.5, 0.5) || '/' || t_problems(620, 'unit in no region'),
  't/t/fx/rel-south/fx/rel-north/fx/rel-district/none');
SELECT expect('regions-721 a listed piece is read within the release''s compare_within_deg: its point 5e-8 degrees off the piece it names agrees under 1e-7, and is named where the release states no tolerance',
  t_held_at(621, 0.9995, 9.15) || '/' || t_problems(621, 'listed strip held otherwise than the release states') || '/'
  || t_problems(622, 'listed strip held otherwise than the release states'),
  'fx/rel-tg/none/BEN.p / TGO.c at 1.000 9.150, held by fx/rel-tg');
SELECT expect('regions-722 an edition cleaned in two windows, its seam cleaned again, is the one-window result unit by unit within the snapping distance: the bump on the seam goes to the unit it borders longest, as the one inside a window does, in the substrate''s SRID, the four units the bumps change (the two drawn over and the two that take a vertex of the bump into their border) are counted and written, and no other, though the cleaning starts some untouched rings at another vertex, and the edition states how it was cleaned',
  (:rel_cleaned_w || ' ' || :rel_cleaned_one) || '/'
  || (SELECT count(*) FROM administrative_divisions a JOIN administrative_divisions b ON b.provider_id = 623 AND b.provider_key = a.provider_key
       WHERE a.provider_id = 622 AND a.geom IS NOT NULL AND NOT ST_HausdorffDistance(a.geom, b.geom) <= 1e-7) || '/'
  || (SELECT string_agg(provider_key || ':' || ST_Covers(geom, ST_SetSRID(ST_MakePoint(4.005, 20.45), 4326)) || ':' || ST_Covers(geom, ST_SetSRID(ST_MakePoint(1.005, 20.45), 4326)), ','
               ORDER BY provider_key) FROM administrative_divisions WHERE provider_id = 622 AND provider_key IN ('CV.1', 'CV.2', 'CV.4', 'CV.5')) || '/'
  || (SELECT string_agg(DISTINCT ST_SRID(geom)::text, ',') FROM administrative_divisions WHERE provider_id IN (622, 623) AND geom IS NOT NULL) || '/'
  || (SELECT snap_deg || ' ' || seam_reach_deg || ' ' || (geos ~ '^[0-9]+[.][0-9]+') FROM division_providers WHERE id = 622),
  '4 4/0/CV.1:false:false,CV.2:false:true,CV.4:false:false,CV.5:true:false/4326/1e-07 1e-06 true');
SELECT expect_error('regions-723 an edition is cleaned once, before any brick is cut from it', 'SELECT clean_units(622::smallint, 30)', '23514');
-- an edition its cleaning has marked is cleaned no more, whether or not a brick is cut from it yet: Benin's units
-- cleaned at their load and not yet seeded
SAVEPOINT rel_clean_once;
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence) VALUES (626, 'cleaned once (fixture)', 'land', 'cl1', md5('cl1'), '2026-11-23', 'fixture');
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2) VALUES
  (83060, NULL, 'Benin', 626, 'BEN', 0, true, NULL, NULL),
  (83061, 83060, 'Plateaux (fixture)', 626, 'BEN.p', 1, false, box(1.0, 9.0, 2.0, 10.0), geo_area_km2(box(1.0, 9.0, 2.0, 10.0)));
SELECT clean_units(626::smallint) >= 0 AS rel_clean_first \gset
SELECT expect('regions-750 an edition cleaned once is cleaned no more though no brick is cut from it yet',
  :'rel_clean_first' || '/' || (SELECT count(*) FROM bricks b JOIN administrative_divisions d ON d.id = b.division_id WHERE d.provider_id = 626) || '/'
  || t_try('SELECT clean_units(626::smallint)'),
  't/0/23514');
ROLLBACK TO SAVEPOINT rel_clean_once;
-- a release's region row holds what the release states of the region, D043 (5)'s fighting flag and D049's "no special
-- rule at present" mark among it, and nothing the canon does not state
SELECT expect('regions-729 a release''s region row holds what the release states of the region, its fighting flag and its lapsed-rule mark among it, and no field the canon does not state',
  (SELECT string_agg(column_name, ',' ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'canon_region_releases'),
  'region_id,release_id,stage,parent_region_id,name,formal_name,wikidata_id,basis,evidence,open,access,access_evidence,lessee_id,lease_until,stated_area_km2,rule_ids,unsettled_since,unsettled_holder_id,quiet_years,fighting,rule_lapsed');
-- what a release states of a region loads as stated, and what it does not state stays not stated, never a no. A 2024
-- release of Ukraine's oblasts under its cell: Zaporizhzhia, part of it held by Russia since 2022 behind a line the
-- parties state nowhere, so no quiet years are counted, with active conflict (D043 (5), R049); Kyiv and the cell state
-- no flag. Jeju, a region of its own by its entry rule, kept in the 2021 release after its visa-free entry was
-- suspended in 2020 (D049, R055 (3)), and in force again in the 2023 release; the rest of Korea states no mark
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES
  (630, 'marks of 2024 (fixture)', 'release', '2024-12-31', pov('canon')),
  (631, 'marks of 2021 (fixture)', 'release', '2021-12-31', pov('canon')),
  (632, 'marks of 2023 (fixture)', 'release', '2023-12-31', pov('canon'));
INSERT INTO canon_regions (external_id) VALUES ('UA'), ('ua/zaporizhzhia'), ('ua/kyiv'), ('KR'), ('kr/jeju') ON CONFLICT (external_id) DO NOTHING;
INSERT INTO canon_region_releases (region_id, release_id, stage, parent_region_id, name, basis, access, access_evidence,
                                   unsettled_since, unsettled_holder_id, fighting, rule_lapsed) VALUES
  (crid('UA'), 630, 1, NULL, 'Ukraine', 'ISO 3166-1 entry', 'ordinary', 'unverified', NULL, NULL, NULL, NULL),
  (crid('ua/zaporizhzhia'), 630, 2, crid('UA'), 'Zaporizhzhia Oblast', 'registry', 'ordinary', 'unverified', '2022', ccid('RU'), true, NULL),
  (crid('ua/kyiv'), 630, 2, crid('UA'), 'Kyiv', 'registry', 'ordinary', 'unverified', NULL, NULL, NULL, NULL),
  (crid('KR'), 631, 1, NULL, 'South Korea', 'ISO 3166-1 entry', 'ordinary', 'unverified', NULL, NULL, NULL, NULL),
  (crid('kr/jeju'), 631, 1, NULL, 'Jeju', 'entry rule', 'ordinary', 'unverified', NULL, NULL, NULL, true),
  (crid('KR'), 632, 1, NULL, 'South Korea', 'ISO 3166-1 entry', 'ordinary', 'unverified', NULL, NULL, NULL, NULL),
  (crid('kr/jeju'), 632, 1, NULL, 'Jeju', 'entry rule', 'ordinary', 'unverified', NULL, NULL, NULL, false);
SELECT expect('regions-640 a release that states the fighting flag loads it: Zaporizhzhia, part of it held by Russia since 2022 with no line stated and no quiet years, fighting; Kyiv and the cell, which state no flag, read not stated, never a no',
  (SELECT string_agg(cr.external_id || ':' || coalesce(c.fighting::text, 'not stated') || ':' || coalesce(c.unsettled_since || ' held by ' || k.key, 'settled')
                     || ':' || coalesce(c.quiet_years::text, 'no quiet years'), ',' ORDER BY cr.external_id COLLATE "C")
     FROM canon_region_releases c JOIN canon_regions cr ON cr.id = c.region_id LEFT JOIN countries k ON k.id = c.unsettled_holder_id
    WHERE c.release_id = 630),
  'UA:not stated:settled:no quiet years,ua/kyiv:not stated:settled:no quiet years,ua/zaporizhzhia:true:2022 held by RU:no quiet years');
SELECT expect('regions-641 a release that states D049''s lapsed-rule mark loads it: Jeju marked in 2021, its entry rule suspended, and stated unmarked in 2023, the rule back; the rest of Korea, which states no mark, reads not stated, never a no',
  (SELECT string_agg(extract(year FROM r.situation_on) || ' ' || cr.external_id || ':' || coalesce(c.rule_lapsed::text, 'not stated'), ','
                     ORDER BY c.release_id, cr.external_id COLLATE "C")
     FROM canon_region_releases c JOIN canon_regions cr ON cr.id = c.region_id JOIN canon_releases r ON r.id = c.release_id
    WHERE c.release_id IN (631, 632)),
  '2021 KR:not stated,2021 kr/jeju:true,2023 KR:not stated,2023 kr/jeju:false');
-- a licence is read part by part at every ';', inside brackets too: a wording that holds one is one part more, and
-- the parts and the two holders named then pair none, never a guess
SELECT expect('regions-749 a '';'' inside brackets in a licence separates two parts, so a licence of two inputs worded with one pairs none of its parts with the two holders named',
  (SELECT string_agg(n || ':' || part || ':' || coalesce(holder, '-') || ':' || named, ' | ' ORDER BY n)
     FROM licence_holders('CC BY 4.0 (attribution; no endorsement); ODbL 1.0', 'A survey office (fixture); OpenStreetMap contributors')),
  '1:CC BY 4.0 (attribution:-:2 | 2:no endorsement):-:2 | 3:ODbL 1.0:-:2');
SELECT expect('regions-724 a release whose manifest states its cleaning names each land edition it states cleaned otherwise, or not cleaned',
  t_problems(623, 'edition cleaned otherwise than the release states'), 'pieces checked (fixture) pc1: snap none against 1e-07');
SELECT expect('regions-725 a release binds the edition its manifest pins, whatever case the pin is written in; a label two loaded editions carry binds neither, nor does a pin no loaded edition carries',
  release_edition(625::smallint, 'coverage (fixture)', upper(md5('cv-b')), 'cv') || '/'
  || t_try('SELECT release_edition(625::smallint, ''coverage (fixture)'', NULL, ''cv'')') || '/'
  || t_try(format('SELECT release_edition(625::smallint, %L, %L, %L)', 'coverage (fixture)', md5('cv-c'), 'cv')) || '/'
  || release_edition(625::smallint, 'fells (fixture)', NULL, 'fl1'),
  '623/23514/23514/624');
SELECT expect('regions-726 a unit a brick names keeps its ground, its parent and its key, and stays; its name is its provider''s to write',
  t_try('UPDATE administrative_divisions SET geom = ST_Multi(box(9, 0, 10, 0.5)) WHERE id = 83001') || '/'
  || t_try('UPDATE administrative_divisions SET parent_id = NULL WHERE id = 83001') || '/'
  || t_try('UPDATE administrative_divisions SET provider_key = ''BR.x'' WHERE id = 83001') || '/'
  || t_try('DELETE FROM administrative_divisions WHERE id = 83001') || '/'
  || t_try('UPDATE administrative_divisions SET name = ''South neighbour, renamed (fixture)'' WHERE id = 83001'),
  '23514/23514/23514/23503/ok');
SELECT expect_error('regions-727 a release never both includes and excludes one unit for one region',
  format('INSERT INTO canon_rules (release_id, region_id, division_id, role) VALUES (620, %s, 83003, %L)', crid('fx/rel-district'), 'exclude'), '23505');
SELECT expect('regions-728 a trail from 65.8 to 68.35 degrees north reaches as far east at its northern end as within the placement''s reach: the fell 24 km east of that end is within reach',
  (SELECT string_agg(cr.external_id || ':' || (h.dist < nearest_leaf_reach_m()), ',') FROM held_within_reach(ST_SetSRID(ST_MakeLine(ST_MakePoint(18.0, 65.8), ST_MakePoint(18.0, 68.35)), 4326), 624::smallint) h
     JOIN canon_regions cr ON cr.id = h.region_id),
  'fx/rel-fell:true');
-- a hide in a canon region: hidden_in is untimed, so a shown hide speaks for every day
SELECT t_place() AS rel_hidden \gset
SELECT t_say(t_cur(:rel_hidden), 'name', 'A viewpoint (fixture)');
SELECT t_say(t_cur(:rel_hidden), 'hidden_in', t_canon_key('fx/rel-district')::text, skey => 'rel-district');
SELECT settle_now();
SELECT expect('regions-732 a place hidden in a canon region is hidden there, and a hide is never dated',
  (SELECT count(*) FROM canon_hidden(620::smallint) h WHERE h.place_id = :rel_hidden AND h.region_id = crid('fx/rel-district')) || '/'
  || t_try(format('SELECT t_say(t_cur(%s), %L, %L, vfrom => %L)', :rel_hidden, 'hidden_in', t_canon_key('fx/rel-district')::text, '2010')), '1/23514');
SELECT expect_error('regions-736 a lease ends in a year only where it names its lessee',
  format('UPDATE canon_region_releases SET lease_until = %L WHERE release_id = 620 AND region_id = %s', '2050', crid('fx/rel-south')), '23514');
ROLLBACK;
SELECT expect('regions-730 a leased region reads its country and the lease beside it, which sets no country',
  (SELECT c.key || ' / ' || rc.lease FROM region_countries(22::smallint, crid('area/baikonur'), neutral_pov()) rc JOIN countries c ON c.id = rc.country_id),
  'KZ / leased to Russia until 2050');
-- a place hidden in a view's region is in no pair of the region above it
BEGIN;
INSERT INTO world_views (name, description) VALUES ('hidden below (fixture)', 'a coast and a bay in it') RETURNING id AS rel_v \gset
SELECT w_draw(:rel_v, 'Coast (fixture)', box(11.5, 55.0, 12.5, 55.8)) AS rel_coast \gset
SELECT w_draw(:rel_v, 'Bay (fixture)', box(11.8, 55.2, 12.2, 55.6), NULL, :rel_coast) AS rel_bay \gset
SELECT t_place() AS rel_inn \gset
SELECT t_say(t_cur(:rel_inn), 'name', 'An inn on the bay (fixture)');
SELECT t_say(t_cur(:rel_inn), 'placed_in', t_view_key(:rel_bay)::text, skey => 'rel-bay');
SELECT settle_now();
SELECT coalesce((SELECT string_agg(r.name, ',' ORDER BY r.name) FROM place_view_regions pr JOIN regions r ON r.id = pr.region_id
                  WHERE pr.place_id = :rel_inn AND r.world_view_id = :rel_v), 'none') AS rel_pairs0 \gset
SELECT t_say(t_cur(:rel_inn), 'hidden_in', t_view_key(:rel_bay)::text, skey => 'rel-bay-hidden');
SELECT settle_now();
SELECT expect('regions-731 placed in the bay, the inn lists there and on the coast above it; hidden in the bay, it is in no pair of either',
  :'rel_pairs0' || '/' || coalesce((SELECT string_agg(r.name, ',' ORDER BY r.name) FROM place_view_regions pr JOIN regions r ON r.id = pr.region_id
                                     WHERE pr.place_id = :rel_inn AND r.world_view_id = :rel_v), 'none'),
  'Bay (fixture),Coast (fixture)/none');
ROLLBACK;
-- a backfill speaks for its year alone; going live withdraws what it replaces as its own state is written
SELECT expect('regions-733 the live backfill of 1935 is read on a day of 1935 and on no day of 1937',
  (SELECT coalesce(string_agg(o.release_id::text, ','), 'none') FROM releases_on(int4range(d('1935-06-01'), d('1935-06-02'))) o WHERE o.release_id = 11) || '/'
  || (SELECT coalesce(string_agg(o.release_id::text, ','), 'none') FROM releases_on(int4range(d('1937-06-01'), d('1937-06-02'))) o WHERE o.release_id = 11),
  '11/none');
BEGIN;
SELECT c_copy_release(11, 626, 'backfill 1935 again (fixture)');
SELECT derive_release(626::smallint) >= 0, build_canon_shapes(626::smallint) > 0;
UPDATE canon_releases SET state = 'live' WHERE id = 626;
SELECT state AS rel_before FROM canon_releases WHERE id = 11 \gset
SET CONSTRAINTS release_goes_live IMMEDIATE;
SELECT expect('regions-734 a correction going live withdraws the release it replaces as its own state is written, so its year never holds two live backfills, and the commit leaves the correction live',
  :'rel_before' || '/' || (SELECT state FROM canon_releases WHERE id = 11) || '/' || (SELECT state FROM canon_releases WHERE id = 626), 'withdrawn/withdrawn/live');
ROLLBACK;
-- land a release adds where no unit draws any (D081): a coastal strip and an inland hole of one county, an island, a
-- piece decided by hand and one no region holds yet, beside an own area's land and an islet under the floor no file
-- lists (D083); the release the current one with them, a year on, and a view that splits the west by counties
BEGIN;
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence) VALUES
  (625, 'added land (fixture)', 'land', 'al1', md5('al1'), '2026-11-23', 'fixture');
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2)
SELECT id, par, nm, 625, k, CASE WHEN par IS NULL THEN 0 ELSE 1 END, g IS NULL, g, CASE WHEN g IS NOT NULL THEN geo_area_km2(g) END FROM (VALUES
  (83050, NULL::int, 'West country (fixture)', 'IRL', NULL::geometry),
  (83051, 83050, 'Capital county (fixture)', 'IRL.6.1_1',
   ST_Multi(ST_Difference(ST_MakeEnvelope(163.0, -30.0, 164.0, -29.0, 4326), ST_MakeEnvelope(163.4, -29.6, 163.6, -29.4, 4326)))),
  (83052, 83050, 'West county (fixture)', 'IRL.1.1_1', box(162.0, -30.0, 163.0, -29.0)),
  (83053, NULL, 'East country (fixture)', 'GBR', NULL),
  (83054, 83053, 'East county (fixture)', 'GBR.1_1', box(164.0, -30.0, 165.0, -29.0))) v(id, par, nm, k, g);
SELECT seed_bricks() >= 3 AS rel_add_seeded \gset
SELECT current_release() AS rel_add_was \gset
SELECT c_copy_release(:rel_add_was, 627, 'added land (fixture)', (SELECT situation_on + 1 FROM canon_releases WHERE id = :rel_add_was));
UPDATE canon_releases SET compare_within_deg = 1e-7 WHERE id = 627;
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (627, 625, md5('al1'));
SELECT c_units(627, 'fx/rel-add-west', ARRAY[83051, 83052]), c_units(627, 'fx/rel-add-east', ARRAY[83054]);
SELECT c_attr(627, 'canon', 'fx/rel-add-west', 'IE'), c_attr(627, 'canon', 'fx/rel-add-east', 'GB');
INSERT INTO own_geometries (key, sha256, shape, geom, land, licence) VALUES
  ('fx-rel-add-own', md5('fx-rel-add-own'), 'area', box(165.5, -28.5, 165.6, -28.4), box(165.5, -28.5, 165.6, -28.4), 'public domain')
RETURNING id AS rel_add_own \gset
INSERT INTO canon_rules (release_id, region_id, own_geometry_id, role) VALUES (627, crid('fx/rel-add-east'), :rel_add_own, 'include');
CREATE TEMP TABLE rel_add (piece_id text, region text, basis text, decided_by text, unit text, g geometry);
INSERT INTO rel_add VALUES
  ('GBR 166.05 -27.95', 'fx/rel-add-east', 'country_code', 'GBR', 'GBR.1_1', box(166.0, -28.0, 166.1, -27.9)),
  ('IRL 163.5 -28.99', 'fx/rel-add-west', 'longest_border', '111000', 'IRL.6.1_1', box(163.0, -29.0, 164.2, -28.98)),
  ('IRL 161.05 -30.95', 'fx/rel-add-west', 'hand', 'a pier (fixture)', NULL, box(161.0, -31.0, 161.1, -30.9)),
  ('XXX 160.05 -31.95', NULL, 'undecided', NULL, NULL, box(160.0, -32.0, 160.1, -31.9)),
  ('IRL 163.5 -29.5', 'fx/rel-add-west', 'longest_border', '88000', 'IRL.6.1_1', box(163.4, -29.6, 163.6, -29.4));
INSERT INTO canon_added_pieces (release_id, piece_id, region_id, basis, decided_by, division_id, wp_genc_3, at, area_km2)
SELECT 627, a.piece_id, crid(a.region), a.basis, a.decided_by, d.id, left(a.piece_id, 3), ST_PointOnSurface(a.g), geo_area_km2(a.g)
  FROM rel_add a LEFT JOIN administrative_divisions d ON d.provider_id = 625 AND d.provider_key = a.unit;
-- a piece handed to added_land() alone, its row written first: the SQLSTATE it is refused with, P0001 where it merges
CREATE FUNCTION c_added_try(p_id text, p_region text, p_basis text, p_unit text, p_g geometry) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    INSERT INTO canon_added_pieces (release_id, piece_id, region_id, basis, division_id, at, area_km2)
    SELECT 627, p_id, crid(p_region), p_basis, (SELECT id FROM administrative_divisions WHERE provider_id = 625 AND provider_key = p_unit),
           ST_PointOnSurface(p_g), geo_area_km2(p_g);
    PERFORM added_land(627::smallint, ARRAY[p_id], ARRAY[p_g], 'Land source (fixture)', 'public domain');
    RAISE EXCEPTION 'merged';
  EXCEPTION WHEN OTHERS THEN
    RETURN SQLSTATE;
  END;
END $$;
-- a place's canon leaves in the staged release, with the cause that placed it there
CREATE FUNCTION c_add_rg(p int) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(DISTINCT cr.external_id || ':' || pc.cause, ','), 'none') FROM place_canon pc JOIN canon_regions cr ON cr.id = pc.region_id
   WHERE pc.place_id = p AND pc.release_id = 627 $$;
SELECT expect_error('regions-737 a piece of added land goes to a region unless it is undecided',
  format('INSERT INTO canon_added_pieces (release_id, piece_id, basis, at, area_km2) VALUES (627, %L, %L, %L::geometry, 1)',
         'IRL 162.5 -28.5', 'hand', 'SRID=4326;POINT(162.5 -28.5)'), '23514');
SELECT expect_error('regions-738 a release adds each piece of land once',
  format('INSERT INTO canon_added_pieces (release_id, piece_id, region_id, basis, at, area_km2) VALUES (627, %L, %s, %L, %L::geometry, 1)',
         'IRL 163.5 -29.5', crid('fx/rel-add-west'), 'hand', 'SRID=4326;POINT(163.5 -29.5)'), '23505');
SELECT expect('regions-739 a piece that overlaps a unit by more than the release''s tolerance is refused',
  c_added_try('IRL 163.15 -29.85', 'fx/rel-add-west', 'longest_border', 'IRL.6.1_1', box(163.1, -29.9, 163.2, -29.8)), '23514');
SELECT expect('regions-740 a piece that overlaps an own area''s land by more than the release''s tolerance is refused',
  c_added_try('GBR 165.55 -28.45', 'fx/rel-add-east', 'country_code', 'GBR.1_1', box(165.5, -28.5, 165.6, -28.4)), '23514');
SELECT expect('regions-741 a piece decided by the longest border that meets no ground of its unit within the tolerance is refused',
  c_added_try('IRL 164.05 -28.45', 'fx/rel-add-west', 'longest_border', 'IRL.6.1_1', box(164.0, -28.5, 164.1, -28.4)), '23514');
SELECT added_land(627::smallint, ARRAY(SELECT piece_id FROM rel_add ORDER BY piece_id), ARRAY(SELECT g FROM rel_add ORDER BY piece_id),
                  'Land source (fixture)', 'public domain') AS rel_add_merged \gset
SELECT expect('regions-742 the pieces are merged per region and attaching unit into one own geometry each, the undecided one into none',
  :rel_add_merged || '/' || (SELECT string_agg(x, ',' ORDER BY x) FROM (
     SELECT og.key || ':' || count(*) || ':' || coalesce(d.provider_key, '-') AS x
       FROM canon_added_pieces p JOIN own_geometries og ON og.id = p.own_geometry_id LEFT JOIN administrative_divisions d ON d.id = og.attaches_to
      WHERE p.release_id = 627 GROUP BY og.key, d.provider_key) y) || '/'
  || (SELECT count(*) FROM canon_added_pieces WHERE release_id = 627 AND own_geometry_id IS NULL),
  '3/added-land/fx/rel-add-east/GBR.1_1:1:GBR.1_1,added-land/fx/rel-add-west/IRL.6.1_1:2:IRL.6.1_1,added-land/fx/rel-add-west/no unit:1:-/1');
SELECT expect('regions-748 the coastal strip and the hole of one county are one own geometry with one rule of the release, which holds the ground of each',
  (SELECT count(*) FROM own_geometries WHERE key = 'added-land/fx/rel-add-west/IRL.6.1_1') || '/'
  || (SELECT count(*) FROM canon_rules ru JOIN own_geometries og ON og.id = ru.own_geometry_id WHERE ru.release_id = 627 AND og.key = 'added-land/fx/rel-add-west/IRL.6.1_1') || '/'
  || (SELECT string_agg(p.piece_id || ':' || ST_Covers(og.geom, p.at), ',' ORDER BY p.piece_id) FROM canon_added_pieces p JOIN own_geometries og ON og.id = p.own_geometry_id
       WHERE p.release_id = 627 AND og.key = 'added-land/fx/rel-add-west/IRL.6.1_1'),
  '1/1/IRL 163.5 -28.99:true,IRL 163.5 -29.5:true');
SELECT derive_release(627::smallint) >= 0 AS rel_add_derived \gset
SELECT expect('regions-743 the derivation adds each decided piece to its region: the island, the coastal strip, the hand piece and the hole',
  t_held_at(627, 166.05, -27.95) || '/' || t_held_at(627, 163.5, -28.99) || '/' || t_held_at(627, 161.05, -30.95) || '/' || t_held_at(627, 163.5, -29.5),
  'fx/rel-add-east/fx/rel-add-west/fx/rel-add-west/fx/rel-add-west');
SELECT expect('regions-744 a piece no region holds yet is a gap counted nowhere, reported beside the problems',
  t_held_at(627, 160.05, -31.95) || '/'
  || (SELECT string_agg(split_part(subject, ',', 1), '; ') FROM release_notes(627::smallint) WHERE note = 'added land no region holds yet') || '/'
  || t_problems(627),
  'none/XXX 160.05 -31.95/none');
SELECT t_try(format('INSERT INTO canon_added_pieces (release_id, piece_id, region_id, basis, at, area_km2) VALUES (627, %L, %s, %L, %L::geometry, 1)',
              'IRL 162.5 -28.5', crid('fx/rel-add-west'), 'hand', 'SRID=4326;POINT(162.5 -28.5)')) AS rel_add_unmerged \gset
SELECT expect('regions-745 a piece of a region the importer did not merge keeps the release staged',
  :'rel_add_unmerged' || '/' || t_problems(627, 'added land with no ground'), 'ok/IRL 162.5 -28.5');
DELETE FROM canon_added_pieces WHERE release_id = 627 AND piece_id = 'IRL 162.5 -28.5';
SELECT derive_release(627::smallint) >= 0 AS rel_add_derived \gset
-- a quay in the hole, and a jetty on an islet under the floor beside the island, which no file lists
SELECT t_place() AS rel_add_quay \gset
SELECT t_say(t_cur(:rel_add_quay), 'name', 'A quay in the capital (fixture)');
SELECT t_say(t_cur(:rel_add_quay), 'location', pt(163.5, -29.5));
SELECT t_place() AS rel_add_jetty \gset
SELECT t_say(t_cur(:rel_add_jetty), 'name', 'A jetty on an islet (fixture)');
SELECT t_say(t_cur(:rel_add_jetty), 'location', pt(166.05, -27.8995));
SELECT settle_now();
SELECT expect('regions-746 a catalogue point on the land a release adds is contained in its region; one on an islet under the floor is placed by the nearest',
  c_add_rg(:rel_add_quay) || '/' || c_add_rg(:rel_add_jetty), 'fx/rel-add-west:point/fx/rel-add-east:nearest');
INSERT INTO world_views (name, description) VALUES ('west by counties (fixture)', 'the west country split by its units') RETURNING id AS rel_add_v \gset
INSERT INTO regions (world_view_id, name) VALUES (:rel_add_v, 'Capital (fixture)') RETURNING id AS rel_add_cap \gset
INSERT INTO regions (world_view_id, name) VALUES (:rel_add_v, 'West (fixture)') RETURNING id AS rel_add_w \gset
INSERT INTO region_members (region_id, provider_id, provider_key) VALUES (:rel_add_cap, 625, 'IRL.6.1_1'), (:rel_add_w, 625, 'IRL.1.1_1');
SELECT build_canon_shapes(627::smallint) > 0 AS rel_add_drawn \gset
SET CONSTRAINTS release_goes_live IMMEDIATE;
UPDATE canon_releases SET state = 'live' WHERE id = 627;
SELECT t_views_due() >= 0 AS views_derived \gset
SELECT settle_now();
SELECT expect('regions-747 a view that splits a region by units holds the added land under the unit it attaches to',
  current_release() || '/' || coalesce((SELECT string_agg(r.name, ',' ORDER BY r.name) FROM place_view_regions pr JOIN regions r ON r.id = pr.region_id
                                         WHERE pr.place_id = :rel_add_quay AND r.world_view_id = :rel_add_v), 'none'),
  '627/Capital (fixture)');
ROLLBACK;
SELECT expect('regions-735 the part leaves nothing behind',
  (SELECT count(*) FROM division_providers WHERE id BETWEEN 620 AND 639) || '/' || ((SELECT count(*) FROM canon_releases) - :rel_releases0) || '/'
  || (SELECT count(*) FROM administrative_divisions WHERE id BETWEEN 83000 AND 83999) || '/'
  || (SELECT count(*) FROM canon_regions WHERE external_id LIKE 'fx/rel-%') || '/'
  || (SELECT count(*) FROM world_views WHERE name IN ('hidden below (fixture)', 'west by counties (fixture)')) || '/'
  || (SELECT count(*) FROM own_geometries WHERE key LIKE 'added-land/fx/%' OR key = 'fx-rel-add-own') || '/'
  || (SELECT state FROM canon_releases WHERE id = 11),
  '0/0/0/0/0/0/live');
-- An edition cleaned in windows finds its seams on the units' pieces, cleans them again in seam windows of the same vertex
-- budget with their neighbours as context, and takes back its own seam units only. Fixture ids 86000-86999 (the
-- providers 660-662 and their units); every block is rolled back
BEGIN;
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence) VALUES
  (660, 'pieces (fixture)', 'land', 'pz', md5('pz'), '2026-11-23', 'fixture'),
  (661, 'seam windows (fixture)', 'land', 'sw', md5('sw-a'), '2026-11-23', 'fixture'),
  (662, 'seam windows, one window (fixture)', 'land', 'sw', md5('sw-b'), '2026-11-24', 'fixture');
-- a round unit of a few hundred vertices and a square drawn over its north-east edge, in windows of their own
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2)
SELECT id, par, nm, 660, k, CASE WHEN par IS NULL THEN 0 ELSE 1 END, g IS NULL, g, CASE WHEN g IS NOT NULL THEN geo_area_km2(g) END FROM (VALUES
  (86000, NULL::int, 'Pieces (fixture)', 'PZ', NULL::geometry),
  (86001, 86000, 'Round unit (fixture)', 'PZ.a', ST_Multi(ST_Buffer(ST_SetSRID(ST_MakePoint(0, 0), 4326), 1, 80))),
  (86002, 86000, 'Square over its edge (fixture)', 'PZ.b', box(0.65, 0.65, 1.65, 1.65))) v(id, par, nm, k, g);
-- a row of 21 units cut into windows of three to five (units 1-3, 4-8, 9-12, 13-17 and 18-21), the second drawn over the
-- first by a sliver, the third over the second by one, so the third (which touches the fourth, in the next window) is a
-- seam unit and the second, its neighbour, is none; once cleaned in those windows, once in one
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2)
SELECT e.base, NULL, 'Row (fixture)', e.prov, 'RW', 0, true, NULL, NULL FROM (VALUES (86100, 661), (86200, 662)) e(base, prov)
UNION ALL
SELECT e.base + i, e.base, 'Row unit ' || i || ' (fixture)', e.prov, 'RW.' || i, 1, false, g.g, geo_area_km2(g.g)
  FROM (VALUES (86100, 661), (86200, 662)) e(base, prov) CROSS JOIN generate_series(1, 21) i
 CROSS JOIN LATERAL (SELECT ST_Multi(CASE WHEN i = 2 THEN ST_Union(box(1, 0, 2, 1), box(0.2, 0.5, 1, 0.51))
                                          WHEN i = 3 THEN ST_Union(box(2, 0, 3, 1), box(1.2, 0.7, 2, 0.71))
                                          ELSE box(i - 1, 0, i, 1) END) AS g) g;
SELECT clean_units(660::smallint, 1) AS sz_cleaned \gset
SELECT jsonb_build_object('pieces', count(*), 'units', count(DISTINCT p.id), 'widest', max(ST_NPoints(p.geom)),
         'covered', bool_and(ST_Covers(u.geom, ST_PointOnSurface(p.geom)))) AS sz_pieces
  FROM clean_piece p JOIN administrative_divisions u ON u.id = p.id \gset
SELECT coalesce(string_agg(k.id::text, ',' ORDER BY k.id) || '/' || count(DISTINCT k.seam_w), 'none') AS sz_seams FROM clean_wk k WHERE k.seam_w IS NOT NULL \gset
SELECT expect('regions-994 a unit of a few hundred vertices is cut into pieces of at most 256 that cover it, and a unit one border of which another window''s unit draws over is a seam unit found on them: the square drawn over the round unit is cleaned against it',
  ((:'sz_pieces'::jsonb->>'pieces')::int > (:'sz_pieces'::jsonb->>'units')::int) || '/' || ((:'sz_pieces'::jsonb->>'widest')::int <= 256) || '/' || (:'sz_pieces'::jsonb->>'covered') || '/'
  || :'sz_seams' || '/'
  || (SELECT count(*) FROM administrative_divisions a JOIN administrative_divisions b ON a.id < b.id AND ST_Relate(a.geom, b.geom, '2********') WHERE a.provider_id = 660 AND b.provider_id = 660),
  'true/true/true/86001,86002/2/0');
SELECT clean_units(661::smallint, 24) AS rw_cleaned \gset
SELECT coalesce(string_agg(k.id - 86100 || '@' || k.seam_w, ',' ORDER BY k.id), 'none') AS rw_seams,
       coalesce((SELECT string_agg(r.seam_id - 86100 || '>' || r.id - 86100, ',' ORDER BY r.seam_id, r.id) FROM clean_ring r WHERE r.seam_id = 86103), 'none') AS rw_ring,
       (SELECT count(DISTINCT w) FROM clean_wk) AS rw_windows
  FROM clean_wk k WHERE k.seam_w IS NOT NULL \gset
SELECT clean_units(662::smallint, 1000000000) AS rw_cleaned_one \gset
CREATE TEMP TABLE rw_cmp AS
SELECT a.provider_key AS k, a.geom AS g, b.geom AS one FROM administrative_divisions a JOIN administrative_divisions b ON b.provider_id = 662 AND b.provider_key = a.provider_key
 WHERE a.provider_id = 661 AND a.provider_level = 1;
SELECT expect('regions-995 the seam units of an edition are cut into seam windows by longitude, each of at most the vertex budget over its units and their context, and the edition cleaned so is the one-window result unit by unit within the snapping distance, with no overlap left',
  :'rw_windows' || '/' || :'rw_seams' || '/'
  || (SELECT count(*) FROM rw_cmp WHERE NOT ST_HausdorffDistance(g, one) <= 1e-7) || '/'
  || (SELECT count(*) FROM rw_cmp a JOIN rw_cmp b ON a.k < b.k AND ST_Relate(a.g, b.g, '2********')),
  '5/3@0,4@1,8@2,9@2,12@3,13@4,17@4,18@5/0/0');
SELECT expect('regions-996 a seam window reads the units within reach of its seam units as context and takes back its seam units only: the third unit, a seam unit, is cleaned against the second, which is none, and the second keeps the ground its own window gave it against the first',
  :'rw_ring' || '/' || (SELECT string_agg(k || ':' || ST_Covers(g, ST_SetSRID(ST_MakePoint(0.5, 0.505), 4326)) || ST_Covers(g, ST_SetSRID(ST_MakePoint(1.5, 0.705), 4326)), ',' ORDER BY k)
                          FROM rw_cmp WHERE k IN ('RW.1', 'RW.2', 'RW.3')),
  '3>2,3>4/RW.1:truefalse,RW.2:falsetrue,RW.3:falsefalse');
ROLLBACK;
SELECT expect('regions-998 an edition is cleaned in windows of the vertex budget every writer of shapes works in unless the loader says otherwise',
  (SELECT pg_get_function_arguments('clean_units'::regproc) ~ 'p_vertex_budget bigint DEFAULT window_vertices\(\)')::text, 'true');
SELECT expect('regions-997 the part leaves nothing behind',
  (SELECT count(*) FROM division_providers WHERE id BETWEEN 660 AND 669) || '/' || (SELECT count(*) FROM administrative_divisions WHERE id BETWEEN 86000 AND 86999), '0/0');
-- A part of a cut under the floor joins the part it shares the longest border with, the nearest where it touches none, and one call
-- writes every part of a cut. Fixture ids 87300-87399 (provider 663); rolled back
BEGIN;
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence) VALUES (663, 'floor joins (fixture)', 'land', 'fj', md5('fj'), '2026-11-23', 'fixture');
-- an L-shaped unit with an islet, and a unit of two lobes that cuts it in two pieces with a hairline of the first unit between them: the hairline
-- (under the floor) borders the left piece along 2 degrees and the right along 1.5, the right piece the larger; the islet (under the floor) touches
-- neither and lies nearest the right piece
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2)
SELECT id, par, nm, 663, k, CASE WHEN par IS NULL THEN 0 ELSE 1 END, g IS NULL, g, CASE WHEN g IS NOT NULL THEN geo_area_km2(g) END FROM (VALUES
  (87300, NULL::int, 'Floor joins (fixture)', 'FJ', NULL::geometry),
  (87301, 87300, 'L-shaped unit with an islet (fixture)', 'FJ.p',
   ST_Multi(ST_Union(ARRAY[box(0, 0, 5.0000000000002, 2), box(5.0000000000002, 0.5, 10, 2), box(11, 0, 11.000001, 0.0000001)]))),
  (87302, 87300, 'Unit of two lobes (fixture)', 'FJ.q',
   ST_Multi(ST_Union(box(2, -1, 4.9999999999998, 3), box(5.0000000000002, 0.5, 10.5, 3))))) v(id, par, nm, k, g);
SELECT seed_bricks() AS fj_seeded \gset
SELECT b.id AS fj_brick FROM bricks b WHERE b.division_id = 87301 AND b.parent_brick_id IS NULL \gset
SELECT string_agg(q.n || ':' || coalesce((SELECT c.side || c.part FROM cut_parts(:fj_brick, NULL, 87302) c WHERE ST_Covers(c.geom, q.p)), '-'), ',' ORDER BY q.n) AS fj_where
  FROM (VALUES (1, ST_SetSRID(ST_MakePoint(3, 1), 4326)), (2, ST_SetSRID(ST_MakePoint(5, 1), 4326)), (3, ST_SetSRID(ST_MakePoint(8, 1.5), 4326)),
               (4, ST_SetSRID(ST_MakePoint(11.0000005, 0.00000005), 4326))) q(n, p) \gset
SELECT expect('regions-978 a part of a cut under the floor joins the part of the other side it shares the longest border with, whichever is larger: the hairline between the two pieces goes to the left piece (2 degrees of border against 1.5), and an islet that touches none to the nearest, the right piece',
  :'fj_where', '1:in2,2:in2,3:in1,4:in1');
-- two own areas cut the one brick in one transaction: each cut is its own, the parts of the second not those of the first
INSERT INTO own_geometries (key, sha256, shape, geom, whose_line) VALUES
  ('fj-a', 'v1', 'area', box(1, -1, 3, 3), 'fixture'), ('fj-b', 'v1', 'area', box(6, -1, 9, 3), 'fixture');
SELECT k.brick_id AS fj_in_a FROM add_cut_bricks(:fj_brick, (SELECT id FROM own_geometries WHERE key = 'fj-a'), NULL, NULL, 'in') k \gset
SELECT k.brick_id AS fj_in_b FROM add_cut_bricks(:fj_brick, (SELECT id FROM own_geometries WHERE key = 'fj-b'), NULL, NULL, 'in') k \gset
SELECT expect('regions-989 a brick cut by two areas in one transaction is two cuts: the inside of each is its own area''s, not the first cut''s again',
  (SELECT ST_Equals(b.geom, ST_Intersection(p.geom, og.geom))::text FROM bricks b, bricks p, own_geometries og WHERE b.id = :fj_in_a AND p.id = :fj_brick AND og.key = 'fj-a') || '/'
  || (SELECT ST_Equals(b.geom, ST_Intersection(p.geom, og.geom))::text FROM bricks b, bricks p, own_geometries og WHERE b.id = :fj_in_b AND p.id = :fj_brick AND og.key = 'fj-b'),
  'true/true');
-- one call writes every part of a cut from one reading of it: the L-shaped unit cut by the unit of two lobes is its two
-- pieces and its rest. A view asks for the inside alone and a release later for the whole cut: the inside is the same
-- bricks, the rest is added, and the cut asked again is the same bricks, none written twice
SELECT string_agg(k.side || k.part || ':' || k.brick_id, ',' ORDER BY k.side, k.part) AS fj_in FROM add_cut_bricks(:fj_brick, NULL, 87302, NULL, 'in') k \gset
SELECT string_agg(k.side || k.part || ':' || k.brick_id, ',' ORDER BY k.side, k.part) AS fj_cut FROM add_cut_bricks(:fj_brick, NULL, 87302, NULL) k \gset
SELECT expect('regions-550 one call writes every part of a cut: the L-shaped unit cut by the unit of two lobes is its two pieces and its rest, which tile it; the inside a view asked for first is the same bricks, and the cut asked again is the same bricks',
  (SELECT string_agg(b.cut_side || b.cut_part, ',' ORDER BY b.cut_side, b.cut_part) FROM bricks b WHERE b.parent_brick_id = :fj_brick AND b.cut_by_unit = 87302) || '/'
  || (SELECT (ST_Area(ST_SymDifference(ST_Union(b.geom), p.geom)) < cut_floor() AND abs(sum(ST_Area(b.geom)) - ST_Area(p.geom)) < cut_floor())::text
        FROM bricks b JOIN bricks p ON p.id = b.parent_brick_id WHERE b.parent_brick_id = :fj_brick AND b.cut_by_unit = 87302 GROUP BY p.id, p.geom) || '/'
  || (position(:'fj_in' IN :'fj_cut') = 1) || '/'
  || ((SELECT string_agg(k.side || k.part || ':' || k.brick_id, ',' ORDER BY k.side, k.part) FROM add_cut_bricks(:fj_brick, NULL, 87302, NULL) k) = :'fj_cut'),
  'in1,in2,out1/true/true/true');
SELECT expect('regions-551 the application''s role cannot write a cut''s bricks',
  has_function_privilege('tyr_app', 'add_cut_bricks(bigint, int, int, smallint, text)', 'EXECUTE')::text, 'false');
-- two canon regions whose ids run against their external ids: the one made first sorts last byte by byte
INSERT INTO canon_regions (external_id) VALUES ('fx/order-a') RETURNING id AS ord_a \gset
INSERT INTO canon_regions (external_id) VALUES ('fx/order-B') RETURNING id AS ord_b \gset
SELECT expect('regions-979 the canon regions an ask offers come in the canon''s external id, byte by byte, whatever ids they took, each once, and every ask of the database offers its regions so',
  (SELECT string_agg(cr.external_id, ',' ORDER BY o.n) FROM unnest(canon_region_order(ARRAY[:ord_a, :ord_b, :ord_a])) WITH ORDINALITY o(id, n)
     JOIN canon_regions cr ON cr.id = o.id) || '/'
  || (SELECT count(*) FROM placement_asks WHERE offered IS DISTINCT FROM canon_region_order(offered)),
  'fx/order-B,fx/order-a/0');
ROLLBACK;
SELECT expect('regions-977 the part leaves nothing behind', (SELECT count(*) FROM division_providers WHERE id = 663) || '/' || (SELECT count(*) FROM administrative_divisions WHERE id BETWEEN 87300 AND 87399)
  || '/' || (SELECT count(*) FROM own_geometries WHERE key IN ('fj-a', 'fj-b')), '0/0/0');

-- one live release of a kind and year (D049), in one transaction or two: the 1950 backfill for Lwów's oblast and its
-- correction, which states the Crimean Oblast beside it, published in one transaction. Each publish withdraws the live
-- backfill of its year as its own state is written, so the correction, written last, stays live, and the year holds one
-- live backfill at every moment and at the commit. Releases 900-919 and ids 92000-92999, each transaction rolled back
BEGIN;
INSERT INTO countries (key, iso_code, item, name, kind, valid_from, valid_until) VALUES
  ('x-soviet-union', 'SU', 'Q15180', 'Soviet Union', 'historical_state', '1922-12-30', '1991-12-25') ON CONFLICT DO NOTHING;
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES
  (900, '1950 Lwów (fixture)', 'backfill', '1950-12-31', pov('canon')),
  (901, '1950 Lwów and Crimea (fixture)', 'backfill', '1950-12-31', pov('canon'));
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (900, 1, md5('4.1')), (901, 1, md5('4.1'));
SELECT c_rules(r, 'hist/lwow-oblast-1950', '+UKR.x-lviv'), c_attr(r, 'canon', 'hist/lwow-oblast-1950', 'x-soviet-union') FROM unnest('{900,901}'::int[]) r;
SELECT c_rules(901, 'hist/crimean-oblast-1950', '+UKR.4_1'), c_attr(901, 'canon', 'hist/crimean-oblast-1950', 'x-soviet-union');
SELECT count(*) FILTER (WHERE derive_release(r) > 0) = 2 FROM unnest('{900,901}'::smallint[]) r;
SELECT count(*) FILTER (WHERE build_canon_shapes(r) > 0) = 2 FROM unnest('{900,901}'::smallint[]) r;
UPDATE canon_releases SET state = 'live' WHERE id = 900;
SELECT t_try('UPDATE canon_releases SET state = ''live'' WHERE id = 901') AS one_live_second \gset
SELECT string_agg(id || ':' || state, ',' ORDER BY id) AS one_live_written FROM canon_releases WHERE id IN (900, 901) \gset
-- the commit's steps, run here in the order the writes queued them
SET CONSTRAINTS release_goes_live IMMEDIATE;
SELECT expect('regions-514 two 1950 backfills published in one transaction: each withdraws the live one of its year as it is written, so the correction, written last, is the one live at the write and at the commit, and a trip of 1950 reads it',
  :'one_live_second' || '/' || :'one_live_written' || '/' || (SELECT string_agg(id || ':' || state, ',' ORDER BY id) FROM canon_releases WHERE id IN (900, 901))
  || '/' || current_release(int4range(d('1950-06-01'), d('1950-06-02'))),
  'ok/900:withdrawn,901:live/900:withdrawn,901:live/901');
-- the key holds whatever writes the state: with no trigger running, the withdrawn backfill written live again
SET LOCAL session_replication_role = replica;
SELECT expect_error('regions-515 a second live release of one kind and year is refused by the key itself, whatever wrote it: with no trigger running, the withdrawn 1950 backfill written live beside its correction',
  'UPDATE canon_releases SET state = ''live'' WHERE id = 900', '23505');
SET LOCAL session_replication_role = origin;
ROLLBACK;

-- the views built on a mirror are re-keyed by the release left live at the commit: Denmark mirrored again from its
-- units, a view's Zealand on the mirror's, and a release of 2041 (fixture) holding Denmark whole with its correction,
-- which gives Denmark its regions, published in one transaction. The correction re-keys the view's Zealand to its own
-- Zealand, where the release it replaced holds no region of exactly that ground and would have asked it
BEGIN;
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES
  (902, 'Denmark mirrored again (fixture)', 'provisional', '2022-07-16', pov('gadm')),
  (903, 'Denmark 2041 (fixture)', 'release', '2041-12-31', pov('canon')),
  (904, 'Denmark 2041 corrected (fixture)', 'release', '2041-12-31', pov('canon'));
INSERT INTO canon_release_editions (release_id, provider_id, pin, left_out)
SELECT r, 1, md5('4.1'), ARRAY(SELECT d.provider_key::text FROM administrative_divisions d
                                WHERE d.provider_id = 1 AND d.parent_id IS NULL AND d.provider_key <> 'DNK' ORDER BY 1)
  FROM unnest('{902,903,904}'::int[]) r;
INSERT INTO attributions (release_id, pov_id, region_id, country_id) VALUES (902, pov('gadm'), crid('mirror:DNK'), ccid('DK'));
SELECT mirror_provider(902::smallint) > 0;
SELECT c_rules(903, 'DK', '+DNK'), c_attr(903, 'canon', 'DK', 'DK');
SELECT c_in(904, 'DK', NULL, 'Denmark');
SELECT c_rules(904, 'dk/zealand', '+DNK.1_1', 'DK'), c_rules(904, 'dk/jutland', '+DNK.2_1', 'DK');
SELECT c_attr(904, 'canon', x, 'DK') FROM unnest('{dk/zealand,dk/jutland}'::text[]) x;
SELECT count(*) FILTER (WHERE derive_release(r) > 0) = 3 FROM unnest('{902,903,904}'::smallint[]) r;
SELECT count(*) FILTER (WHERE build_canon_shapes(r) > 0) = 3 FROM unnest('{902,903,904}'::smallint[]) r;
-- every step as the trigger is declared, deferred to the commit
UPDATE canon_releases SET state = 'live' WHERE id = 902;
INSERT INTO world_views (id, name) VALUES (92000, 'Zealand on the mirror (fixture)');
INSERT INTO regions (id, world_view_id, name) VALUES (92000, 92000, 'Zealand (on the mirror)');
INSERT INTO region_members (region_id, canon_external_id) VALUES (92000, 'mirror:DNK.1_1');
UPDATE canon_releases SET state = 'live' WHERE id = 903;
UPDATE canon_releases SET state = 'live' WHERE id = 904;
-- the commit's steps, run here in the order the writes queued them: the release written first is no longer live
SET CONSTRAINTS release_goes_live IMMEDIATE;
SELECT expect('regions-516 a release and its correction published in one transaction over a mirror: the correction, the one live at the commit, withdraws the mirror and re-keys the view''s Zealand to its own Zealand',
  (SELECT string_agg(id || ':' || state, ',' ORDER BY id) FROM canon_releases WHERE id BETWEEN 902 AND 904)
  || '/' || (SELECT canon_external_id FROM region_members WHERE region_id = 92000),
  '902:withdrawn,903:withdrawn,904:live/dk/zealand');
-- and its act derives no view in its commit: the views go to the worker whole, so the act leaves its transaction no
-- view's mark (the re-keyed Zealand's included) and names the view on the mirror due
SELECT expect('regions-860 a release''s act over a mirror marks no view for its own commit and leaves every view to the worker, the view on the mirror among them',
  (SELECT count(*) FROM dirty_views WHERE txid = pg_current_xact_id()) || '/' || (SELECT count(*) FROM views_due WHERE world_view_id = 92000),
  '0/1');
ROLLBACK;

-- publishing a release leaves no hole in a public view's map (ADR-0122 d4): a region whose outline the publish cleared
-- keeps its last shape until the computation draws it again. Fixture boxes around Lower Saxony, Mecklenburg-Western
-- Pomerania and Bavaria, and Amt Neuhaus east of the Elbe, Lower Saxony's since 1993: a release of 2040 (fixture)
-- states it under Mecklenburg-Western Pomerania and its correction under Lower Saxony, redrawing those two leaves of
-- Germany; a public view of Europe, Germany and the three Länder, computed and drawn on the first
BEGIN;
INSERT INTO countries (key, iso_code, item, name, kind) VALUES ('DE', 'DE', 'Q183', 'Germany', 'iso_entry') ON CONFLICT DO NOTHING;
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2)
SELECT id, par, nm, 1, k, CASE WHEN par IS NULL THEN 0 ELSE 1 END, g IS NULL, g, CASE WHEN g IS NOT NULL THEN geo_area_km2(g) END FROM (VALUES
  (92010, NULL::int, 'Germany', 'DEU', NULL::geometry),
  (92011, 92010, 'Niedersachsen (fixture)', 'DEU.x-niedersachsen', box(6.65, 51.3, 10.6, 53.9)),
  (92012, 92010, 'Mecklenburg-Vorpommern (fixture)', 'DEU.x-mecklenburg-vorpommern', ST_Multi(ST_Difference(box(10.6, 53.1, 14.4, 54.7), box(10.6, 53.1, 11.1, 53.35)))),
  (92013, 92010, 'Amt Neuhaus (fixture)', 'DEU.x-amt-neuhaus', box(10.6, 53.1, 11.1, 53.35)),
  (92014, 92010, 'Bayern (fixture)', 'DEU.x-bayern', box(8.98, 47.27, 13.84, 50.56))) v(id, par, nm, k, g);
SELECT seed_bricks() > 0;
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES
  (905, 'Germany 2040 (fixture)', 'release', '2040-12-31', pov('canon')),
  (906, 'Germany 2040 corrected (fixture)', 'release', '2040-12-31', pov('canon'));
INSERT INTO canon_release_editions (release_id, provider_id, pin, left_out)
SELECT r, 1, md5('4.1'), ARRAY(SELECT d.provider_key::text FROM administrative_divisions d
                                WHERE d.provider_id = 1 AND d.parent_id IS NULL AND d.provider_key <> 'DEU' ORDER BY 1)
  FROM unnest('{905,906}'::int[]) r;
SELECT c_in(r, 'redrawn/DE', NULL, 'Germany') FROM unnest('{905,906}'::int[]) r;
SELECT c_units(905, 'redrawn/DE-NI', '{92011}', 'redrawn/DE', 'Niedersachsen'), c_units(905, 'redrawn/DE-MV', '{92012,92013}', 'redrawn/DE', 'Mecklenburg-Vorpommern'),
       c_units(905, 'redrawn/DE-BY', '{92014}', 'redrawn/DE', 'Bayern');
SELECT c_units(906, 'redrawn/DE-NI', '{92011,92013}', 'redrawn/DE', 'Niedersachsen'), c_units(906, 'redrawn/DE-MV', '{92012}', 'redrawn/DE', 'Mecklenburg-Vorpommern'),
       c_units(906, 'redrawn/DE-BY', '{92014}', 'redrawn/DE', 'Bayern');
SELECT c_attr(r, 'canon', x, 'DE') FROM unnest('{905,906}'::int[]) r, unnest('{redrawn/DE-NI,redrawn/DE-MV,redrawn/DE-BY}'::text[]) x;
SELECT count(*) FILTER (WHERE derive_release(r) > 0) = 2 FROM unnest('{905,906}'::smallint[]) r;
SELECT count(*) FILTER (WHERE build_canon_shapes(r) > 0) = 2 FROM unnest('{905,906}'::smallint[]) r;
SET CONSTRAINTS release_goes_live IMMEDIATE;
UPDATE canon_releases SET state = 'live' WHERE id = 905;
SELECT t_views_due() >= 0 AS views_derived \gset
INSERT INTO world_views (id, name) VALUES (92010, 'Europe redrawn (fixture)');
INSERT INTO regions (id, world_view_id, name) VALUES (92010, 92010, 'Europe (redrawn)');
INSERT INTO regions (id, world_view_id, name, parent_region_id) VALUES (92011, 92010, 'Germany (redrawn)', 92010);
INSERT INTO regions (id, world_view_id, name, parent_region_id) VALUES
  (92012, 92010, 'Lower Saxony (redrawn)', 92011), (92013, 92010, 'Mecklenburg-Western Pomerania (redrawn)', 92011), (92014, 92010, 'Bavaria (redrawn)', 92011);
INSERT INTO region_members (region_id, canon_external_id) VALUES (92012, 'redrawn/DE-NI'), (92013, 'redrawn/DE-MV'), (92014, 'redrawn/DE-BY');
SELECT settle_now();
-- the geometry computation, deepest first, each set drawn by the drawing worker after its last outline is written
SET CONSTRAINTS regions_queue_set IMMEDIATE;
SELECT compute_region_outlines(92010, ARRAY[92012, 92013, 92014]);
SELECT compute_region_outlines(92010, ARRAY[92011]);
SELECT compute_region_outlines(92010, ARRAY[92010]);
SELECT t_draw() AS shape_sets \gset
UPDATE world_views SET is_public = true WHERE id = 92010;
SELECT string_agg(region_id || ':' || md5(ST_AsEWKB(geom)), ',' ORDER BY region_id) AS redrawn_shapes FROM shapes WHERE region_id BETWEEN 92010 AND 92014 \gset
SELECT string_agg(id || ':' || geom_area_km2 || ':' || array_to_string(focus_bbox, ' ') || ':' || ST_AsText(anchor_point), ',' ORDER BY id) AS redrawn_frames,
       max(focus_bbox[3]) FILTER (WHERE id = 97012 OR id = 92012) AS ls_east, max(geom_area_km2) FILTER (WHERE id = 92012) AS ls_area
  FROM regions WHERE id BETWEEN 92010 AND 92014 \gset
UPDATE canon_releases SET state = 'live' WHERE id = 906;
SELECT t_views_due() >= 0 AS views_derived \gset
SELECT settle_now();
SELECT expect('regions-517 the correction redraws two leaves of Germany: its commit clears the outlines of Lower Saxony, Mecklenburg-Western Pomerania, Germany and Europe, which the public view names lacking for the computation its publishing admin queues, and each keeps its last shape, so the map still draws Europe at zoom 0',
  (SELECT string_agg(r.name, ',' ORDER BY r.name) FROM view_regions_lacking_ground(92010) x(id) JOIN regions r ON r.id = x.id)
  || '/' || ((SELECT count(*) || ' ' || string_agg(region_id || ':' || md5(ST_AsEWKB(geom)), ',' ORDER BY region_id) FROM shapes WHERE region_id BETWEEN 92010 AND 92014) = '5 ' || :'redrawn_shapes')
  || '/' || (position('Europe (redrawn)' IN encode(tile_view_regions(0, 0, 0, json_build_object('world_view_id', 92010)), 'escape')) > 0),
  'Europe (redrawn),Germany (redrawn),Lower Saxony (redrawn),Mecklenburg-Western Pomerania (redrawn)/true/true');
SELECT expect('regions-566 each region the correction cleared keeps its frame and its area with its last shape, so a visitor who picks Germany meanwhile is flown to it and shown its area',
  (SELECT count(*) FILTER (WHERE geom IS NULL) FROM regions WHERE id BETWEEN 92010 AND 92014)
  || '/' || ((SELECT string_agg(id || ':' || geom_area_km2 || ':' || array_to_string(focus_bbox, ' ') || ':' || ST_AsText(anchor_point), ',' ORDER BY id)
                FROM regions WHERE id BETWEEN 92010 AND 92014) = :'redrawn_frames'),
  '4/true');
SELECT compute_region_outlines(92010, ARRAY[92012, 92013]);
SELECT compute_region_outlines(92010, ARRAY[92011]);
SELECT compute_region_outlines(92010, ARRAY[92010]);
SELECT t_draw() AS shape_sets \gset
SELECT expect('regions-518 the computation draws them again: Amt Neuhaus is drawn in Lower Saxony and no longer in Mecklenburg-Western Pomerania, and the view lacks nothing',
  (SELECT string_agg(r.name, ',' ORDER BY r.name) FROM shapes s JOIN regions r ON r.id = s.region_id
    WHERE s.region_id BETWEEN 92012 AND 92014 AND ST_Covers(s.geom, ST_Transform(ST_SetSRID(ST_MakePoint(10.85, 53.22), 4326), 3857)))
  || '/' || (SELECT count(*) FROM view_regions_lacking_ground(92010)),
  'Lower Saxony (redrawn)/0');
SELECT expect('regions-567 the frame and the area follow the new outline: Lower Saxony, Amt Neuhaus now in it, reaches further east and is larger',
  (SELECT (focus_bbox[3] > :ls_east)::text || '/' || (geom_area_km2 > :ls_area) FROM regions WHERE id = 92012), 'true/true');
ROLLBACK;
SELECT expect('regions-519 the part leaves nothing behind: no release, unit, view, region, canon region or country of it',
  ((SELECT count(*) FROM canon_releases WHERE id BETWEEN 900 AND 919) + (SELECT count(*) FROM administrative_divisions WHERE id BETWEEN 92000 AND 92999)
   + (SELECT count(*) FROM world_views WHERE id BETWEEN 92000 AND 92999) + (SELECT count(*) FROM regions WHERE id BETWEEN 92000 AND 92999)
   + (SELECT count(*) FROM canon_regions WHERE external_id LIKE 'redrawn/%' OR external_id LIKE 'dk/%' OR external_id LIKE 'hist/%-1950')
   + (SELECT count(*) FROM countries WHERE key = 'DE'))::text, '0');

-- A unit's ground another provider's unit draws whole is the inside of that cut, given as it stands; where the ground was
-- drawn with nested holes, the brick written is valid. Fixture ids 99000-99099 (providers 9990 and 9991); rolled back
BEGIN;
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence) VALUES
  (9990, 'inside cutter (fixture)', 'land', 'ic1', md5('ic1'), '2026-11-23', 'fixture'),
  (9991, 'inside cut (fixture)', 'land', 'ic2', md5('ic2'), '2026-11-23', 'fixture');
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2)
SELECT id, par, nm, prov, k, CASE WHEN par IS NULL THEN 0 ELSE 1 END, g IS NULL, g, CASE WHEN g IS NOT NULL THEN geo_area_km2(g) END FROM (VALUES
  (99001, NULL::int, 9990, 'Inside cutter (fixture)', 'IC', NULL::geometry),
  (99002, 99001, 9990, 'Unit drawn over the other (fixture)', 'IC.a', ST_Multi(box(-1, -1, 11, 11))),
  (99003, NULL, 9991, 'Inside cut (fixture)', 'ID', NULL),
  (99004, 99003, 9991, 'Unit drawn with nested holes (fixture)', 'ID.a', ST_Multi(box(0, 0, 10, 10)))) v(id, par, prov, nm, k, g);
SELECT seed_bricks() AS ic_seeded \gset
SELECT b.id AS ic_brick FROM bricks b WHERE b.division_id = 99004 AND b.parent_brick_id IS NULL \gset
UPDATE bricks SET geom = ST_Multi(ST_GeomFromText('POLYGON((0 0, 10 0, 10 10, 0 10, 0 0), (2 2, 8 2, 8 8, 2 8, 2 2), (4 4, 6 4, 6 6, 4 6, 4 4))', 4326)) WHERE id = :ic_brick;
SELECT k.brick_id AS ic_in FROM add_cut_bricks(:ic_brick, NULL, 99002, NULL) k WHERE k.side = 'in' \gset
SELECT expect('regions-561 the inside of a unit cut whole is one valid brick: a ground drawn with a hole inside a hole is the land it covers, the inner island kept (a hole inside a hole is land again)',
  (SELECT ST_IsValid(b.geom)::text || '/' || ST_Area(b.geom) FROM bricks b WHERE b.id = :ic_in), 'true/68');
ROLLBACK;
SELECT expect('regions-562 the part leaves nothing behind', (SELECT count(*) FROM division_providers WHERE id IN (9990, 9991)) || '/' || (SELECT count(*) FROM administrative_divisions WHERE id BETWEEN 99000 AND 99099), '0/0');
