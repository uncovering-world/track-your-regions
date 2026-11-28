-- smoke/14-regions-lists-and-counts.sql: The substrate, the canon, its points of view and the views (model.sql § 5 and
-- § 13), the by-region lists and counts: the pages, a place's days in a region, which release speaks on a day, the
-- computation of a view's outlines, the rough pieces near places, and a backfill as its year's release.
-- It runs under the canon's releases. Its cases that run under the provider's mirror are in smoke/04-regions.sql.
-- It holds ADR-0046, ADR-0122; the canon's D049, D054, D073, D074, D078, R003.
-- Cases regions-421 to regions-486, regions-501 to regions-504.
-- It needs from earlier files:
--   smoke/01-base.sql: the variable :wv
--   smoke/14-regions-first-release.sql: the helpers c_attr, c_copy_release, c_cty, c_ground, c_in, c_own, c_piece,
--     c_read_by, c_rg, c_rules, c_units, c_visit; the variables :c_lviv, :c_prizren, :c_simf, :c_stepanakert,
--     :c_wv_prov
-- and smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- The by-region pages. Every by-region list (region_places, canon_listing, country_places) returns the kinds it found
-- the place offered in, so a count and a page read the offered predicate once a row; a page is cut first, and only the
-- rows it shows read their memberships (the type), whether each is in danger on the day (in_danger, the one statement
-- of it) and, a whole, its leaves. Fixture places on Zealand's ground, in a transaction rolled back. the by-region page
-- as the API builds it (the columns a case reads)
CREATE OR REPLACE FUNCTION t_page_query(src text) RETURNS text LANGUAGE sql AS $f$
  SELECT replace($q$
WITH pg AS (
  SELECT p.id, p.name, p.has_parts, pr.kinds FROM (SELECT DISTINCT ON (s.place_id) s.place_id, s.kinds FROM SRC s) pr
    JOIN places p ON p.id = pr.place_id ORDER BY p.name, p.id LIMIT 500)
SELECT pg.id, pg.name, pg.kinds[1] kind_id, pg.kinds, m.type, t_in_danger(pg.id, today_day()) in_danger,
       CASE WHEN pg.has_parts THEN (SELECT count(*) FROM whole_leaves wl WHERE wl.whole_id = pg.id AND wl.leaf_days @> today_day()) END leaf_count
  FROM pg JOIN LATERAL (SELECT (array_agg(m.type ORDER BY m.kind_id))[1] type
                          FROM memberships m WHERE m.place_id = pg.id AND m.kind_id = ANY (pg.kinds)) m ON true
 ORDER BY pg.name, pg.id $q$, 'SRC', src) $f$;
-- a page's rows of the places given, 'name:kinds:type:in danger:leaves', and how many of its rows are wholes
CREATE OR REPLACE FUNCTION t_page_rows(q text, ids int[]) RETURNS text LANGUAGE plpgsql AS $$
DECLARE s text;
BEGIN
  EXECUTE 'SELECT string_agg(concat_ws('':'', name, array_to_string(kinds, ''+''), coalesce(type, ''-''), in_danger::text, coalesce(leaf_count::text, ''-'')), '','' ORDER BY name) FROM ('
          || q || ') x WHERE id = ANY ($1)' INTO s USING ids;
  RETURN s;
END $$;
CREATE OR REPLACE FUNCTION t_page_wholes(q text) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE n bigint;
BEGIN
  EXECUTE 'SELECT count(leaf_count) FROM (' || q || ') x' INTO n;
  RETURN n;
END $$;
-- a query's plan: in how many nodes it scans a table, and (run) how many times it read it, subplans included
CREATE OR REPLACE FUNCTION t_page_plan(q text, rel text, run boolean DEFAULT false) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE j jsonb;
BEGIN
  EXECUTE CASE WHEN run THEN 'EXPLAIN (ANALYZE, FORMAT JSON) ' ELSE 'EXPLAIN (FORMAT JSON) ' END || q INTO j;
  RETURN (WITH RECURSIVE n(p) AS (SELECT j -> 0 -> 'Plan' UNION ALL SELECT c FROM n CROSS JOIN LATERAL jsonb_array_elements(n.p -> 'Plans') c)
          SELECT CASE WHEN run THEN coalesce(sum((p ->> 'Actual Loops')::bigint), 0) ELSE count(*) END FROM n WHERE p ->> 'Relation Name' = rel);
END $$;

-- Fixture ids 50000-50099 (the provider 5000 and its units), releases 190-199;
BEGIN;
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence) VALUES (5000, 'Rim provider (fixture)', 'land', 'rim', md5('rim'), '2026-11-23', 'fixture');
-- units as a provider publishes them: Gabon's and Equatorial Guinea's coasts on Corisco Bay, drawn short of Mbanié;
-- the Vatican; a donor and its neighbour; Malmöhus and Kristianstad counties; a cell's two units
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2)
SELECT id, par, nm, 5000, k, CASE WHEN par IS NULL THEN 0 ELSE 1 END, g IS NULL, g, CASE WHEN g IS NOT NULL THEN geo_area_km2(g) END FROM (VALUES
  (50000, NULL::int, 'Gabon', 'GAB', NULL::geometry), (50001, 50000, 'Estuaire (fixture)', 'GAB.x', box(9.5, 0.0, 10.5, 0.95)),
  (50002, NULL, 'Equatorial Guinea', 'GNQ', NULL), (50003, 50002, 'Litoral (fixture)', 'GNQ.x', box(9.5, 1.0, 10.5, 2.2)),
  (50004, NULL, 'Vatican City', 'VAT', NULL), (50005, 50004, 'Vatican City (fixture)', 'VAT.x', box(12.4460, 41.9000, 12.4544, 41.9063)),
  (50006, NULL, 'Donor land (fixture)', 'XDN', NULL), (50007, 50006, 'Donor land (fixture)', 'XDN.x', box(11.0, 3.0, 12.0, 4.0)),
  (50008, NULL, 'Neighbour land (fixture)', 'XNB', NULL), (50009, 50008, 'Neighbour land (fixture)', 'XNB.x', box(12.0, 3.0, 13.0, 4.0)),
  (50010, NULL, 'Sweden', 'SWE', NULL), (50011, 50010, 'Malmöhus County (fixture)', 'SWE.x-malmohus', box(12.8, 55.3, 13.6, 56.0)),
  (50012, 50010, 'Kristianstad County (fixture)', 'SWE.x-kristianstad', box(13.6, 55.3, 14.6, 56.4)),
  (50013, NULL, 'Cell land (fixture)', 'XCL', NULL), (50014, 50013, 'Cell land (fixture)', 'XCL.x', box(14.0, 3.0, 14.5, 3.5)),
  (50015, 50013, 'Cell land, the child (fixture)', 'XCL.y', box(14.5, 3.0, 15.0, 3.5))) v(id, par, nm, k, g);
SELECT seed_bricks() >= 10 AS rim_seeded \gset
-- the release's files: Mbanié, an islet no unit draws (0.07 km², its land the whole islet); an outline drawn out to its
-- territorial sea, whose land is the coast it takes from Equatorial Guinea and an islet off it; an islet drawn on
-- Gabon's unit that a release gives Equatorial Guinea and names no donor for; a strip cutter
INSERT INTO own_geometries (key, sha256, shape, geom, land, whose_line, publisher, licence) VALUES
  ('rim/mbanie', 'rimv1', 'area', box(9.36, 0.775, 9.363, 0.777), box(9.36, 0.775, 9.363, 0.777), 'the coastline (fixture)', 'fixture', 'public domain'),
  ('rim/north', 'rimv1', 'area', box(9.4, 1.6, 10.0, 2.4), ST_Multi(ST_Union(box(9.5, 1.6, 10.0, 2.2), box(9.42, 2.30, 9.43, 2.31))),
   'an administrative outline with its territorial sea (fixture)', 'fixture', 'public domain'),
  ('rim/islet-on-ga', 'rimv1', 'area', box(10.0, 0.5, 10.003, 0.502), box(10.0, 0.5, 10.003, 0.502), 'the coastline (fixture)', 'fixture', 'public domain'),
  ('rim/cutter', 'rimv1', 'area', box(10.9, 3.5, 12.0, 3.99), NULL, 'a band across the donor (fixture)', 'fixture', 'public domain');
CREATE FUNCTION t_rim_km2(rel int, ext text) RETURNS numeric LANGUAGE sql STABLE AS $$
  SELECT round(sum(b.area_km2)::numeric, 2) FROM canon_region_bricks c JOIN bricks b ON b.id = c.brick_id WHERE c.release_id = rel AND c.region_id = crid(ext) $$;

-- Corisco Bay. Mbanié is Equatorial Guinea's, taken from Gabon, and no unit draws it; the north's outline runs out to
-- its territorial sea
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (190, 'rim Corisco Bay (fixture)', 'release', '2046-12-31', pov('canon'));
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (190, 5000, md5('rim'));
SELECT c_units(190, 'rim/GA', '{50001}'), c_units(190, 'rim/GQ', '{50003}'), c_units(190, 'rim/VA', '{50005}'),
       c_units(190, 'rim/cell', '{50014}'), c_units(190, 'rim/cell-child', '{50015}', 'rim/cell');
SELECT c_own(190, 'rim/GQ', 'rim/mbanie@rimv1', '{rim/GA}'), c_own(190, 'rim/north', 'rim/north@rimv1', '{rim/GQ}');
SELECT derive_release(190::smallint) > 0;
SELECT expect('regions-421 Mbanié, an islet no unit draws, is Equatorial Guinea''s though its donor''s units hold none of it: its land is a brick of its own, and nothing is named',
  (SELECT string_agg(cr.external_id || ':' || round(b.area_km2::numeric, 2), ',') FROM canon_region_bricks c JOIN bricks b ON b.id = c.brick_id
     JOIN canon_regions cr ON cr.id = c.region_id JOIN own_geometries og ON og.id = b.own_geometry_id
    WHERE c.release_id = 190 AND og.key = 'rim/mbanie' AND b.division_id IS NULL)
  || '/' || t_held_at(190, 9.3615, 0.776) || '/' || t_problems(190, 'own area with no brick'), 'rim/GQ:0.07/rim/GQ/none');
SELECT expect('regions-422 an outline drawn out to its territorial sea takes its donor''s coast and the islet its land holds, and never the sea between',
  t_held_at(190, 9.75, 1.9) || '|' || t_held_at(190, 9.425, 2.305) || '|' || t_held_at(190, 9.45, 1.9) || '|' || t_held_at(190, 9.7, 2.35) || '/'
  || (abs(t_rim_km2(190, 'rim/north') - round((geo_area_km2(box(9.5, 1.6, 10.0, 2.2)) + geo_area_km2(box(9.42, 2.30, 9.43, 2.31)))::numeric, 2)) <= 0.01),
  'rim/north|rim/north|none|none/true');
-- an own area that yields no ground: an islet drawn on Gabon's unit, given Equatorial Guinea with no donor. D074 lets
-- it stay rough while nothing a traveller does lies within 1 km; an offered place 600 m from it names it
SELECT c_own(190, 'rim/GQ', 'rim/islet-on-ga@rimv1', '{}');
SELECT derive_release(190::smallint) > 0;
SELECT t_problems(190, 'own area with no brick') AS rim_rough \gset
SELECT t_place() AS rim_site \gset
SELECT t_record(1, '4611', :rim_site) AS rim_site_rec \gset
SELECT t_say(:rim_site_rec, 'name', 'a sight on the shore 600 m from the islet (fixture)'), t_say(:rim_site_rec, 'location', pt(10.0015, 0.5075)),
       t_say(:rim_site_rec, 'listed', NULL, 1, '2000');
SELECT settle_now();
SELECT expect('regions-423 an own area that placed no brick, 0.07 km² with nothing near, stays rough (D074); an offered place 600 m from it names it, and its ground stays Gabon''s',
  :'rim_rough' || '/' || t_problems(190, 'own area with no brick') || '/' || t_held_at(190, 10.0015, 0.501), 'none/rim/islet-on-ga@rimv1/rim/GA');
-- a Stage 1 cell groups its Stage 2 regions and holds no ground of its own
SELECT expect('regions-424 a Stage 1 cell given a unit of its own beside its child holds ground no leaf holds, and is named',
  t_problems(190, 'Stage 1 cell with ground of its own') || '/' || ((SELECT crid('rim/cell')) IN (SELECT region_id FROM release_leaves(190::smallint)))::text,
  'rim/cell/false');
-- a stated area is held to 1 % with no slack: the Vatican, stated 2.5 % over its bricks, is named
UPDATE canon_region_releases SET stated_area_km2 = 1.025 * (SELECT sum(b.area_km2) FROM canon_region_bricks c JOIN bricks b ON b.id = c.brick_id WHERE c.release_id = 190 AND c.region_id = crid('rim/VA'))
 WHERE release_id = 190 AND region_id = crid('rim/VA');
SELECT expect('regions-425 the Vatican''s bricks, 2.5 % off its stated area, are named: a hectare of slack would let a small region''s ground be wrong',
  split_part(t_problems(190, 'area off the stated one'), ':', 1), 'rim/VA');

-- a band cuts a strip off the donor's top; two rows reach the strip, and a third lies on the donor's main land
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (191, 'rim D073 rows (fixture)', 'release', '2046-12-31', pov('canon'));
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (191, 5000, md5('rim'));
SELECT c_units(191, 'rim/X', '{50007}'), c_units(191, 'rim/Y', '{50009}');
SELECT c_own(191, 'rim/cutter', 'rim/cutter@rimv1', '{rim/X}');
SELECT c_piece(191, 'rim/X', 'rim/cutter', 11.5, 3.995, 0.01, 550), c_piece(191, 'rim/X', 'rim/Y', 11.5, 3.995, 0.01, 550),
       c_piece(191, 'rim/X', 'rim/Y', 11.5, 3.25, 0.01, 550);
SELECT derive_release(191::smallint) > 0;
SELECT expect('regions-426 a part two rows reach goes by the first: the strip is the band''s, the second row accounts for nothing and is named',
  (SELECT string_agg(cr.external_id || ':' || (SELECT count(*) FROM canon_region_bricks c WHERE c.release_id = 191 AND c.piece_id = p.id), ',' ORDER BY p.id)
     FROM canon_cut_pieces p JOIN canon_regions cr ON cr.id = p.receiver_region_id WHERE p.release_id = 191)
  || '/' || t_held_at(191, 11.5, 3.995) || '/' || t_problems(191, 'listed piece the cut did not produce'),
  'rim/cutter:1,rim/Y:0,rim/Y:0/rim/cutter/rim/X at 11.500 3.250; rim/X at 11.500 3.995');
SELECT expect('regions-427 a row whose point lies on the donor''s main land moves none of it: the main land stays the donor''s whole',
  t_held_at(191, 11.5, 3.25) || '/' || (abs(t_rim_km2(191, 'rim/X') - round(geo_area_km2(box(11.0, 3.0, 12.0, 3.5))::numeric, 2)) <= 0.01), 'rim/X/true');

-- Malmöhus County in one release, Skåne County in the next, which also holds Kristianstad County's ground; a stated
-- equality of the two is named, and the bricks read a merger
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (192, 'rim 1996 (fixture)', 'release', '2046-12-31', pov('canon')),
  (193, 'rim 1997 (fixture)', 'release', '2047-12-31', pov('canon'));
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (192, 5000, md5('rim')), (193, 5000, md5('rim'));
SELECT c_units(192, 'rim/malmohus', '{50011}'), c_units(192, 'rim/kristianstad', '{50012}'), c_units(193, 'rim/skane', '{50011,50012}');
SELECT derive_release(192::smallint) > 0;
SELECT derive_release(193::smallint) > 0;
INSERT INTO canon_correspondence (from_release_id, from_region_id, to_release_id, to_region_id, relation)
VALUES (192, crid('rim/malmohus'), 193, crid('rim/skane'), 'equal');
SELECT expect('regions-428 Skåne stands on more ground than Malmöhus: a stated equality is named, and the bricks read Malmöhus merged into it',
  t_problems(193, 'correspondence the bricks do not show') || '/'
  || (SELECT relation FROM derived_correspondence(192::smallint, 193::smallint) WHERE from_ext = 'rim/malmohus'),
  'rim/malmohus equal rim/skane/merged');

-- a special place's kind is any the canon's register gives one: a dispute settled since 2015 that stays a curiosity, a
-- de facto state the rules do not separate; unclaimed land is always a region of its own (D054)
SELECT t_place() AS rim_sp1, t_place() AS rim_sp2 \gset
SELECT t_record(14, 'place/rim-resolved', :rim_sp1) AS rim_sp1_rec, t_record(14, 'place/rim-de-facto', :rim_sp2) AS rim_sp2_rec \gset
SELECT t_say(:rim_sp1_rec, 'name', 'a dispute settled in 2016 (fixture)'), t_say(:rim_sp1_rec, 'type', 'resolved_recently', 10),
       t_say(:rim_sp2_rec, 'name', 'a de facto state no rule separates (fixture)'), t_say(:rim_sp2_rec, 'type', 'de_facto_state', 10);
SELECT settle_now();
SELECT expect('regions-429 a special place may be resolved_recently or de_facto_state, kinds of the canon''s register',
  (SELECT string_agg(type, ',' ORDER BY place_id) FROM memberships WHERE place_id IN (:rim_sp1, :rim_sp2) AND kind_id = 10), 'resolved_recently,de_facto_state');
SELECT expect_error('regions-430 unclaimed land is a region, never a special place', format('SELECT t_say(%s, %L, %L, 10)', :rim_sp1_rec, 'type', 'unclaimed'), '23514');
ROLLBACK;
SELECT expect('regions-431 the part leaves nothing behind',
  (SELECT count(*) FROM division_providers WHERE id = 5000) || '/' || (SELECT count(*) FROM canon_releases WHERE id BETWEEN 190 AND 199) || '/'
  || (SELECT count(*) FROM canon_regions WHERE external_id LIKE 'rim/%') || '/' || (SELECT count(*) FROM own_geometries WHERE key LIKE 'rim/%') || '/'
  || (SELECT count(*) FROM pg_proc WHERE proname LIKE 't\_rim\_%'), '0/0/0/0/0');

-- Old St. Peter's Basilica, demolished from 1506, and St. Peter's Basilica, begun on its ground that year,
-- both places of worship at one point. A place gone before 1900 is history: its region's "no longer there" (the days
-- before today, of the places that no longer stand) lists it, today's list does not. The fixture's 2024 release draws
-- no Vatican City, so the leaf holding the point is its Rome (it/rest)
BEGIN;
SELECT t_place() AS listing_old, t_place() AS listing_stp \gset
SELECT t_record(4, 'Q51400001', :listing_old) AS listing_old_rec \gset
SELECT t_record(4, 'Q51400002', :listing_stp) AS listing_stp_rec \gset
SELECT t_say(:listing_old_rec, 'name', 'Old St. Peter''s Basilica');
SELECT t_say(:listing_old_rec, 'location', pt(12.4534, 41.9022));
SELECT t_say(:listing_old_rec, 'stood', NULL, NULL, '03XX', '1506', rsn => 'demolished');
SELECT t_say(:listing_old_rec, 'admission', 'admitted', 4);
SELECT t_say(:listing_stp_rec, 'name', 'St. Peter''s Basilica');
SELECT t_say(:listing_stp_rec, 'location', pt(12.4534, 41.9022));
SELECT t_say(:listing_stp_rec, 'stood', NULL, NULL, '1506');
SELECT t_say(:listing_stp_rec, 'admission', 'admitted', 4);
SELECT t_arrive(:listing_old_rec, 'accepted'), t_arrive(:listing_stp_rec, 'accepted');
SELECT settle_now();
-- the leaf the release in force places the point in
SELECT pc.region_id AS listing_cr, cr.external_id AS listing_cx FROM place_canon pc JOIN canon_regions cr ON cr.id = pc.region_id
 WHERE pc.place_id = :listing_stp AND pc.release_id = current_release() AND pc.listing = 'offered' AND pc.cause = 'point' \gset
SELECT expect('regions-432 the region''s "no longer there", over the days before today, lists Old St. Peter''s, gone in 1506, as a place of worship, and not the basilica standing today',
  coalesce((SELECT string_agg(p.name || ':' || array_to_string(l.kinds, '+'), ',' ORDER BY p.name)
     FROM t_canon_listing(ARRAY[:listing_cr], NULL, int4range(NULL, today_day())) l JOIN places p ON p.id = l.place_id
    WHERE l.place_id IN (:listing_old, :listing_stp) AND NOT p.stood_days @> today_day()), 'none'),
  'Old St. Peter''s Basilica:4');
SELECT expect('regions-433 today''s list of the region lists St. Peter''s Basilica and not Old St. Peter''s',
  coalesce((SELECT string_agg(p.name || ':' || array_to_string(l.kinds, '+'), ',' ORDER BY p.name)
     FROM t_canon_listing(ARRAY[:listing_cr]) l JOIN places p ON p.id = l.place_id
    WHERE l.place_id IN (:listing_old, :listing_stp)), 'none'),
  'St. Peter''s Basilica:4');
ROLLBACK;

SELECT expect('regions-434 the part leaves nothing behind',
  ((SELECT count(*) FROM places WHERE id BETWEEN 51000 AND 51999) + (SELECT count(*) FROM works WHERE id BETWEEN 51000 AND 51999)
   + (SELECT count(*) FROM identifiers WHERE (scheme, value) IN (('whc', '5101'), ('osm', 'way/5110001'), ('wikidata', 'Q51000002'), ('wikidata', 'Q51000010'),
        ('wikidata', 'Q51000011'), ('wikidata', 'Q51000014'), ('wikidata', 'Q51000015'), ('wikidata', 'Q5120101'), ('wikidata', 'Q51300001'),
        ('wikidata', 'Q51300002'), ('wikidata', 'Q51400001'), ('wikidata', 'Q51400002'), ('wikidata', 'Q51050001'), ('wikidata', 'Q51050004'),
        ('wikidata', 'Q51050005')))
   + (SELECT count(*) FROM users WHERE uuid::text LIKE '00000000-0000-4000-8000-0000000051%')
   + (SELECT count(*) FROM canon_releases WHERE id = 512) + (SELECT count(*) FROM maps WHERE slug = 'placing-movements'))::text, '0');

-- Which release speaks on a day, the counts' composition and the region side's cases (REG): fixture releases 200-219,
-- users, world views and regions 53000-53999, each group in its own transaction rolled back. Release 24 is the one
-- readers read here, with the 1935 backfill and the yearly releases of 2007-2017.

-- a correction within a year is a release of its own, and publishing it withdraws the one it corrects, so the map, the
-- place and a trip read one answer. The correction (fixture) states Lviv's leaf, UA, Poland's
BEGIN;
SELECT c_copy_release(24, 200, 'Plan 2024 corrected (fixture)');
UPDATE attributions SET country_id = ccid('PL') WHERE release_id = 200 AND pov_id = pov('canon') AND region_id = crid('UA');
SELECT derive_release(200::smallint) > 0;
SELECT build_canon_shapes(200::smallint) > 0;
SET CONSTRAINTS release_goes_live IMMEDIATE;
UPDATE canon_releases SET state = 'live' WHERE id = 200;
SELECT t_views_due() >= 0 AS views_derived \gset
SELECT expect('regions-435 a correction within 2024 replaces the release it corrects: Lviv reads Poland on the map, on its place and on a trip of 2024 alike, today too, and 2019 still reads the 2017 release',
  current_release() || '/' || current_release(int4range(d('2024-06-01'), d('2024-06-02'))) || '/' || (SELECT state FROM canon_releases WHERE id = 24)
  || '/' || (SELECT string_agg(c.key, ',') FROM region_countries(current_release(), crid('UA'), neutral_pov(), d('2024-06-01')) x JOIN countries c ON c.id = x.country_id)
  || '/' || c_cty(:c_lviv, NULL, '2024-06-01') || '@' || c_read_by(:c_lviv, NULL, '2024-06-01')
  || '/' || c_cty(:c_lviv) || '/' || c_cty(:c_lviv, NULL, '2019-01-01') || '@' || c_read_by(:c_lviv, NULL, '2019-01-01'),
  '200/200/withdrawn/PL/PL@200/PL/UA@217');
ROLLBACK;
-- one ranking (releases_on()) for every reader of the release of a day: a release of 1934 (fixture, 2022's ground)
-- speaks from 1934 to 2007, so on 2 January 1935 it and the 1935 backfill both speak, and the 1934 release is situated
-- nearer; the backfill's year is its own, for the trip and for the place alike
BEGIN;
SELECT c_copy_release(22, 201, 'Plan 1934 (fixture)', '1934-12-31');
SELECT derive_release(201::smallint) > 0;
SELECT build_canon_shapes(201::smallint) > 0;
SET CONSTRAINTS release_goes_live IMMEDIATE;
UPDATE canon_releases SET state = 'live' WHERE id = 201;
SELECT t_views_due() >= 0 AS views_derived \gset
SELECT expect('regions-436 Lviv on 2 January 1935 reads the 1935 backfill, for its trip and for its place: Poland, though the 1934 release is situated nearer; on 2 January 1934 it reads the 1934 release',
  current_release(int4range(d('1935-01-02'), d('1935-01-03'))) || '/' || c_read_by(:c_lviv, NULL, '1935-01-02') || '/' || c_cty(:c_lviv, NULL, '1935-01-02')
  || '/' || current_release(int4range(d('1934-01-02'), d('1934-01-03'))) || '/' || c_read_by(:c_lviv, NULL, '1934-01-02') || '/' || c_cty(:c_lviv, NULL, '1934-01-02'),
  '11/11/PL/201/201/UA');
ROLLBACK;

-- the list and its counts read one composition of the placement and the offered predicate as rows (region_place_kinds,
-- canon_listing_kinds); every count equals its list, by kind, across every view and the canon's release; and a page's
-- countries are one call over its places
SELECT expect('regions-437 every view region''s and every canon region''s counts equal their lists, by kind, and each list is its rows grouped',
  (WITH grp AS (SELECT DISTINCT g.world_view_id, g.parent_region_id FROM regions g WHERE NOT g.ended),
        vc AS (SELECT v.region_id, v.kind_id, v.places FROM grp CROSS JOIN LATERAL view_counts(grp.world_view_id, grp.parent_region_id) v),
        lc AS (SELECT g.id AS region_id, k.kind_id, count(DISTINCT rp.place_id) AS places FROM regions g CROSS JOIN LATERAL t_region_places(g.id) rp
                CROSS JOIN LATERAL unnest(rp.kinds) k(kind_id) WHERE NOT g.ended GROUP BY g.id, k.kind_id)
   SELECT count(*) FROM ((SELECT * FROM vc EXCEPT SELECT * FROM lc) UNION ALL (SELECT * FROM lc EXCEPT SELECT * FROM vc)) x)
  || '/' || (WITH grp AS (SELECT DISTINCT crr.parent_region_id FROM canon_region_releases crr WHERE crr.release_id = current_release()),
                  cc AS (SELECT c.region_id, c.kind_id, c.places FROM grp CROSS JOIN LATERAL canon_region_counts(grp.parent_region_id) c),
                  cl AS (SELECT l.region_id, k.kind_id, count(DISTINCT l.place_id) AS places
                           FROM t_canon_listing(ARRAY(SELECT crr.region_id FROM canon_region_releases crr WHERE crr.release_id = current_release())) l
                          CROSS JOIN LATERAL unnest(l.kinds) k(kind_id) GROUP BY l.region_id, k.kind_id)
             SELECT count(*) FROM ((SELECT * FROM cc EXCEPT SELECT * FROM cl) UNION ALL (SELECT * FROM cl EXCEPT SELECT * FROM cc)) x)
  || '/' || (SELECT count(*) FROM regions g CROSS JOIN LATERAL (
               (SELECT rp.place_id, rp.how, rp.kinds FROM t_region_places(g.id) rp
                EXCEPT SELECT k.place_id, k.how, array_agg(k.kind_id ORDER BY k.kind_id) FROM region_place_kinds(g.id) k GROUP BY k.place_id, k.how)
               UNION ALL
               (SELECT k.place_id, k.how, array_agg(k.kind_id ORDER BY k.kind_id) FROM region_place_kinds(g.id) k GROUP BY k.place_id, k.how
                EXCEPT SELECT rp.place_id, rp.how, rp.kinds FROM t_region_places(g.id) rp)) x WHERE NOT g.ended)
  || '/' || (WITH rg AS (SELECT ARRAY(SELECT crr.region_id FROM canon_region_releases crr WHERE crr.release_id = current_release()) AS ids)
             SELECT count(*) FROM rg CROSS JOIN LATERAL (
               (SELECT l.region_id, l.place_id, l.how, l.kinds FROM t_canon_listing(rg.ids) l
                EXCEPT SELECT k.region_id, k.place_id, k.how, array_agg(k.kind_id ORDER BY k.kind_id) FROM canon_listing_kinds(rg.ids) k GROUP BY 1, 2, 3)
               UNION ALL
               (SELECT k.region_id, k.place_id, k.how, array_agg(k.kind_id ORDER BY k.kind_id) FROM canon_listing_kinds(rg.ids) k GROUP BY 1, 2, 3
                EXCEPT SELECT l.region_id, l.place_id, l.how, l.kinds FROM t_canon_listing(rg.ids) l)) x),
  '0/0/0/0');
SELECT expect('regions-438 a page''s countries are one call over its places, the same as one call a place: Lviv, Simferopol under Russia''s view, Prizren',
  (SELECT count(*) FROM (
     (SELECT * FROM place_countries(ARRAY[:c_lviv, :c_simf, :c_prizren], pov('RU'))
      EXCEPT SELECT x.* FROM unnest(ARRAY[:c_lviv, :c_simf, :c_prizren]) p(id) CROSS JOIN LATERAL place_countries(ARRAY[p.id], pov('RU')) x)
     UNION ALL
     (SELECT x.* FROM unnest(ARRAY[:c_lviv, :c_simf, :c_prizren]) p(id) CROSS JOIN LATERAL place_countries(ARRAY[p.id], pov('RU')) x
      EXCEPT SELECT * FROM place_countries(ARRAY[:c_lviv, :c_simf, :c_prizren], pov('RU')))) z)
  || '/' || (SELECT string_agg(DISTINCT c.key, ',') FROM place_countries(ARRAY[:c_lviv, :c_simf], pov('RU')) x JOIN countries c ON c.id = x.country_id WHERE x.place_id = :c_lviv)
  || ',' || (SELECT string_agg(DISTINCT c.key, ',') FROM place_countries(ARRAY[:c_lviv, :c_simf], pov('RU')) x JOIN countries c ON c.id = x.country_id WHERE x.place_id = :c_simf),
  '0/UA,RU');
CREATE FUNCTION t_plan_functions(q text, fn text) RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  p json;
BEGIN
  EXECUTE 'EXPLAIN (FORMAT JSON) ' || q INTO p;
  RETURN (SELECT count(*) FROM regexp_matches(p::text, '"Function Name": "' || fn || '"', 'g'));
END $$;
SELECT expect('regions-439 the tree''s counts fold no list into arrays to unfold again: view_counts() reads no unnest',
  t_plan_functions('SELECT * FROM view_counts(' || :c_wv_prov || ')', 'unnest')::text, '0');
DROP FUNCTION t_plan_functions(text, text);

-- at most one computation of a view queued or running: a second press is the 409 (ADR-0122 d2)
BEGIN;
INSERT INTO world_views (id, name, description) VALUES (53000, 'Plan view (fixture)', 'one computation at a time');
INSERT INTO geometry_computations (world_view_id, status, regions, started_at) VALUES (53000, 'running', 1, now());
SELECT expect_error('regions-440 while a view''s computation runs, a second press queuing another of the same view is refused',
  'INSERT INTO geometry_computations (world_view_id, status) VALUES (53000, ''queued'')', '23505');
UPDATE geometry_computations SET status = 'success', finished_at = now() WHERE world_view_id = 53000;
INSERT INTO geometry_computations (world_view_id, status) VALUES (53000, 'queued');
SELECT expect_error('regions-441 once it ended, the next press queues one, and a press while that one waits is refused in turn',
  'INSERT INTO geometry_computations (world_view_id, status) VALUES (53000, ''queued'')', '23505');
ROLLBACK;

SELECT expect('regions-442 the part leaves nothing behind',
  ((SELECT count(*) FROM canon_releases WHERE id BETWEEN 200 AND 219 AND label LIKE 'Plan%') + (SELECT count(*) FROM users WHERE id BETWEEN 53000 AND 53999)
   + (SELECT count(*) FROM world_views WHERE id BETWEEN 53000 AND 53999) + (SELECT count(*) FROM pg_proc WHERE proname = 't_plan_functions')
   + (SELECT count(*) FROM canon_releases WHERE id = 24 AND state <> 'live'))::text, '0');

-- Fixture ids 61000-61999 (the provider 6100 and its units), releases 300-319;
BEGIN;
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence) VALUES (6100, 'Riverbank provider (fixture)', 'land', 'riverbank', md5('riverbank'), '2026-11-23', 'fixture');
INSERT INTO countries (key, iso_code, item, name, kind) VALUES ('HU', 'HU', 'Q28', 'Hungary', 'iso_entry') ON CONFLICT DO NOTHING;
-- units as a provider publishes them: Slovakia's and Hungary's banks of the Danube at Iža, the river the border
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2)
SELECT id, par, nm, 6100, k, CASE WHEN par IS NULL THEN 0 ELSE 1 END, g IS NULL, g, CASE WHEN g IS NOT NULL THEN geo_area_km2(g) END FROM (VALUES
  (61000, NULL::int, 'Slovakia', 'SVK', NULL::geometry), (61001, 61000, 'Komárno District (fixture)', 'SVK.x', box(18.0, 47.73585, 18.4, 48.0)),
  (61002, NULL, 'Hungary', 'HUN', NULL), (61003, 61002, 'Komárom-Esztergom County (fixture)', 'HUN.x', box(18.0, 47.5, 18.4, 47.73585))) v(id, par, nm, k, g);
SELECT seed_bricks() >= 2 AS riverbank_seeded \gset
-- the release's files: an outline drawn 17 m short of the river, which leaves the Slovak bank a strip of 0.5 km² that
-- the canon's D073 pass gives Hungary; an outline whose terms are the State Department's work with a CC BY-IGO input
INSERT INTO own_geometries (key, sha256, shape, geom, land, whose_line, publisher, licence) VALUES
  ('riverbank/band', 'bankv1', 'area', box(17.9, 47.7360, 18.5, 47.9), NULL, 'an outline short of the river (fixture)', NULL, 'CC BY-IGO'),
  ('riverbank/sd', 'bankv1', 'area', box(18.1, 47.6, 18.2, 47.65), NULL, 'a line of the State Department (fixture)', 'US Department of State (fixture)',
   'US government work; CC BY-IGO');
-- a release of the two banks, the outline cutting the Slovak one
CREATE FUNCTION t_riverbank_banks(rel int, label text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (rel, label, 'release', '2048-12-31', pov('canon'));
  INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (rel, 6100, md5('riverbank'));
  SELECT c_units(rel, 'riverbank/SK', '{61001}'), c_units(rel, 'riverbank/HU', '{61003}');
  SELECT c_own(rel, 'riverbank/band', 'riverbank/band@bankv1', '{riverbank/SK}') $$;

-- a piece the canon leaves rough is asked about once a place a traveller can tick stands within 1 km of it. The strip
-- the outline cut off, 0.5 km² and listed, goes to Hungary; a second listed row of 0.5 km² whose point lies on the
-- outline's ground accounts for nothing
SELECT t_riverbank_banks(300, 'riverbank D074 (fixture)');
SELECT c_piece(300, 'riverbank/SK', 'riverbank/HU', 18.2, 47.735925, 6e-5, 8), c_piece(300, 'riverbank/SK', 'riverbank/HU', 18.2081, 47.7414, 6e-5, 250);
SELECT derive_release(300::smallint) > 0;
SELECT t_problems(300, 'listed piece the cut did not produce') || '/' || (SELECT count(*) FROM rough_pieces_near_places(300::smallint)) AS riverbank_before \gset
-- the Danube Limes and its component at Iža, the Roman fort of Kelemantia on the Slovak bank, 600 m from the strip: a
-- record of World Heritage components, in its whole and offered in no kind (fixture ids; UNESCO's point of the whole at
-- Carnuntum, about 110 km upstream)
SELECT t_place() AS riverbank_limes, t_place() AS riverbank_iza \gset
SELECT t_record(1, '6100', :riverbank_limes) AS riverbank_limes_rec, t_record(10, '6100-002#1', :riverbank_iza) AS riverbank_iza_rec \gset
SELECT t_say(:riverbank_limes_rec, 'name', 'Frontiers of the Roman Empire – The Danube Limes (Western Segment) (fixture)'),
       t_say(:riverbank_limes_rec, 'location', pt(16.8610, 48.1150)),
       t_say(:riverbank_iza_rec, 'name', 'Iža-Leányvár (Kelemantia) (fixture)'), t_say(:riverbank_iza_rec, 'location', pt(18.2000, 47.7414)),
       t_say(:riverbank_iza_rec, 'component_ref', '6100-002'), t_say(:riverbank_iza_rec, 'part_of', :riverbank_limes::text, skey => '6100', rl => 'component');
SELECT settle_now();
SELECT expect('regions-443 a serial site''s component in no kind is a place a traveller can tick, and 600 m from it each listed piece of 0.5 km² is an ask to the canon',
  :'riverbank_before' || '/' || (SELECT count(*) FROM memberships WHERE place_id = :riverbank_iza) || ':' || place_tickable(:riverbank_iza) || '/'
  || (SELECT string_agg(receiver || ':' || round(area_km2::numeric, 1) || ':' || (place_id = :riverbank_iza) || ':' || round(distance_m::numeric, -2), ',' ORDER BY piece_id)
        FROM rough_pieces_near_places(300::smallint)),
  'none/0/0:true/riverbank/HU:0.5:true:600,riverbank/HU:0.5:true:600');
SELECT expect('regions-444 and the release''s check names the row that accounts for nothing once the component stands 600 m from it, where it let it stay rough before',
  t_problems(300, 'listed piece the cut did not produce') || '/' || t_problems(300, 'listed piece off its area') || '/' || t_held_at(300, 18.2, 47.735925),
  'riverbank/SK at 18.208 47.741/none/riverbank/HU');
-- the strip runs 0.4 degrees along a straight edge: read as great circles its edges bow about 19 m north of the line
-- the cut drew, so its row's point, on the strip as the cut draws it, lies further from the strip so read than its
-- inscribed radius of 8 m
SELECT expect('regions-445 a strip along a straight edge 0.4 degrees long goes by the row whose point lies in it as the cut draws it, though its edges read as great circles pass the point by more than the strip''s inscribed radius',
  (SELECT count(*) || '/' || bool_and(ST_Distance(b.geom::geography, p.at::geography) > p.radius_m) || '/' || bool_and(ST_Intersects(b.geom, p.at))
     FROM canon_cut_pieces p JOIN canon_region_bricks c ON c.release_id = 300 AND c.piece_id = p.id JOIN bricks b ON b.id = c.brick_id
    WHERE p.release_id = 300),
  '1/true/true');

-- a row of the canon's list under the cut's floor, at the strip's point and listed before the strip's own row, names a
-- part no cut keeps: it takes no part, the strip is still Hungary's, and the check reads it as nothing
SELECT t_riverbank_banks(301, 'riverbank the cut''s floor (fixture)');
SELECT c_piece(301, 'riverbank/SK', 'riverbank/band', 18.2, 47.735925, 1e-13, 0), c_piece(301, 'riverbank/SK', 'riverbank/HU', 18.2, 47.735925, 6e-5, 8);
SELECT derive_release(301::smallint) > 0;
SELECT expect('regions-446 a listed row under the cut''s floor beside a produced part takes no part and is not named, 600 m from the component; the part goes by its own row',
  t_held_at(301, 18.2, 47.735925) || '/'
  || (SELECT string_agg((SELECT count(*) FROM canon_region_bricks c WHERE c.release_id = 301 AND c.piece_id = p.id)::text, ',' ORDER BY p.id) FROM canon_cut_pieces p WHERE p.release_id = 301)
  || '/' || t_problems(301, 'listed piece the cut did not produce') || '/' || (SELECT count(*) FROM rough_pieces_near_places(301::smallint)),
  'riverbank/HU/0,1/none/1');

-- a Stage 2 region's cell is a region of stage 1 of the same release
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (302, 'riverbank cells (fixture)', 'release', '2048-12-31', pov('canon'));
SELECT c_in(302, 'riverbank/FR'), c_in(302, 'riverbank/FR-IDF', 'riverbank/FR'), c_in(302, 'riverbank/FR-75', 'riverbank/FR-IDF');
INSERT INTO canon_regions (external_id) VALUES ('riverbank/FR-13');
SELECT expect_error('regions-447 a Stage 2 region with no cell is refused',
  format('INSERT INTO canon_region_releases (region_id, release_id, stage, name, access, access_evidence) VALUES (%s, 302, 2, %L, %L, %L)',
         crid('riverbank/FR-13'), 'Bouches-du-Rhône (fixture)', 'ordinary', 'unverified'), '23514');
SET CONSTRAINTS canon_region_releases_parent_fkey IMMEDIATE;
SELECT expect_error('regions-448 a cell that stands in another release only is refused',
  format('INSERT INTO canon_region_releases (region_id, release_id, stage, parent_region_id, name, access, access_evidence) VALUES (%s, 300, 2, %s, %L, %L, %L)',
         crid('riverbank/FR-75'), crid('riverbank/FR'), 'Paris (fixture)', 'ordinary', 'unverified'), '23503');
SELECT expect('regions-449 Paris under Île-de-France, both of stage 2, is named: a cell only groups the release''s leaves, one level',
  t_problems(302, 'Stage 2 region whose cell is of stage 2'), 'riverbank/FR-75 under riverbank/FR-IDF');

-- an own geometry's land is the land of an area, and itself an area
SELECT expect_error('regions-450 a line is given no land',
  format('INSERT INTO own_geometries (key, sha256, shape, geom, land) VALUES (%L, %L, %L, %L::geometry, %L::geometry)', 'riverbank/line-with-land', 'bankv1', 'line',
         ST_GeomFromText('LINESTRING(18.0 47.7, 18.4 47.7)', 4326), box(18.0, 47.69, 18.4, 47.71)), '23514');
SELECT expect_error('regions-451 an area''s land is never a line',
  format('INSERT INTO own_geometries (key, sha256, shape, geom, land) VALUES (%L, %L, %L, %L::geometry, %L::geometry)', 'riverbank/area-with-line-land', 'bankv1', 'area',
         box(18.0, 47.69, 18.4, 47.71), ST_GeomFromText('LINESTRING(18.0 47.7, 18.4 47.7)', 4326)), '23514');

-- a package the canon marks as no release ('draft, not a release') is loaded, derived and checked as a release is, and
-- never goes live
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id, draft) VALUES (303, 'riverbank draft (fixture)', 'release', '2048-12-31', pov('canon'), true);
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (303, 6100, md5('riverbank'));
SELECT c_units(303, 'riverbank/SK', '{61001}'), c_units(303, 'riverbank/HU', '{61003}'), c_attr(303, 'canon', 'riverbank/SK', 'SK'), c_attr(303, 'canon', 'riverbank/HU', 'HU');
SELECT derive_release(303::smallint) > 0;
SELECT build_canon_shapes(303::smallint) > 0;
SELECT expect('regions-452 a draft derived with nothing else wrong has one problem: it is no release',
  (SELECT string_agg(problem || ': ' || subject, '; ' ORDER BY problem) FROM release_problems(303::smallint)), 'package the canon marks as no release: riverbank draft (fixture)');
SELECT expect_error('regions-453 and drawn, it is not published', 'UPDATE canon_releases SET state = ''live'' WHERE id = 303', '23514');

-- a release's credits, one row per licence and source that owe one: two outlines owe the same words, one under CC
-- BY-IGO with no holder named, one the State Department's work with a CC BY-IGO input, and each is its own row
SELECT t_riverbank_banks(304, 'riverbank credits (fixture)');
SELECT c_own(304, 'riverbank/sd', 'riverbank/sd@bankv1', '{riverbank/HU}');
SELECT expect('regions-454 two files owing one credit under two licences are two rows, each source with its own licence',
  (SELECT string_agg(credit || ' [' || licence || ', ' || coalesce(source, '-') || ']', ' | ' ORDER BY licence COLLATE "C") FROM release_credits(304::smallint)
    WHERE credit LIKE 'an input%'),
  'an input under CC BY-IGO, holder not stated [CC BY-IGO, -] | an input under CC BY-IGO, holder not stated [US government work; CC BY-IGO, US Department of State (fixture)]');

-- an own area that places no brick because its region already holds its ground is redundant on this substrate, a note
-- and no problem: an islet inside Hungary's own unit given to Hungary with no donor (Hans Island inside Greenland's
-- unit on GADM 4.1), and one given to Hungary from Slovakia, which holds none of it (northern Bhutan inside Bhutan's).
-- An outline over the river and the plain with no land of its own and no unit under it, and one across the border whose
-- ground Slovakia holds in part, still are problems
INSERT INTO own_geometries (key, sha256, shape, geom, land) VALUES
  ('riverbank/islet-a', 'bankv1', 'area', box(18.25, 47.55, 18.27, 47.56), box(18.25, 47.55, 18.27, 47.56)),
  ('riverbank/islet-b', 'bankv1', 'area', box(18.30, 47.55, 18.32, 47.56), box(18.30, 47.55, 18.32, 47.56)),
  ('riverbank/sea', 'bankv1', 'area', box(18.5, 47.0, 18.6, 47.1), NULL),
  ('riverbank/straddle', 'bankv1', 'area', box(18.30, 47.70, 18.32, 47.80), box(18.30, 47.70, 18.32, 47.80));
SELECT t_riverbank_banks(305, 'riverbank own areas held (fixture)');
SELECT c_own(305, 'riverbank/HU', 'riverbank/islet-a@bankv1', '{}'), c_own(305, 'riverbank/HU', 'riverbank/islet-b@bankv1', '{riverbank/SK}'),
       c_own(305, 'riverbank/HU', 'riverbank/sea@bankv1', '{}'), c_own(305, 'riverbank/HU', 'riverbank/straddle@bankv1', '{}');
SELECT derive_release(305::smallint) > 0;
SELECT expect('regions-455 an own area whose ground its region already holds, by its own unit or with a donor that holds none of it, is a note and no problem',
  (SELECT count(*) FROM canon_region_bricks c JOIN canon_rules ru ON ru.id = c.rule_id JOIN own_geometries og ON og.id = ru.own_geometry_id
    WHERE c.release_id = 305 AND og.key LIKE 'riverbank/islet-%') || '/'
  || (SELECT count(*) FROM release_problems(305::smallint) WHERE subject LIKE 'riverbank/islet-%') || '/'
  || (SELECT string_agg(note || ': ' || subject, ', ' ORDER BY subject) FROM release_notes(305::smallint)),
  '0/0/own area its region already holds: riverbank/islet-a@bankv1, own area its region already holds: riverbank/islet-b@bankv1');
SELECT expect('regions-456 an outline over no unit with no land of its own, and one whose ground another region holds in part, are still problems',
  t_problems(305, 'own area with no brick'), 'riverbank/sea@bankv1; riverbank/straddle@bankv1');

-- CAN-ZNC (D073): a cut that leaves two of the donor's parts corner to corner, apart from its main land, leaves two
-- parts, as the canon's polygons are two (Cyprus's two slivers where Northern Cyprus's outline meets the buffer zone's):
-- each listed row moves its own part whole
INSERT INTO own_geometries (key, sha256, shape, geom, land) VALUES
  ('riverbank/corners', 'bankv1', 'area',
   ST_Difference(box(17.9, 47.70, 18.5, 47.76), ST_Union(box(18.20, 47.73585, 18.21, 47.745), box(18.21, 47.745, 18.22, 47.754))), NULL);
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (306, 'riverbank corner to corner (fixture)', 'release', '2048-12-31', pov('canon'));
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (306, 6100, md5('riverbank'));
SELECT c_units(306, 'riverbank/SK', '{61001}'), c_units(306, 'riverbank/HU', '{61003}');
SELECT c_own(306, 'riverbank/corners', 'riverbank/corners@bankv1', '{riverbank/SK}');
SELECT c_piece(306, 'riverbank/SK', 'riverbank/corners', 18.205, 47.7404, 9.15e-5, 300), c_piece(306, 'riverbank/SK', 'riverbank/corners', 18.215, 47.7495, 9e-5, 300);
SELECT derive_release(306::smallint) > 0;
SELECT expect('regions-457 two parts a cut leaves corner to corner, apart from the donor''s main land, are two: each listed row moves its own whole, and the check names neither',
  (SELECT string_agg((SELECT count(*) FROM canon_region_bricks c WHERE c.release_id = 306 AND c.piece_id = p.id)::text, ',' ORDER BY p.id) FROM canon_cut_pieces p WHERE p.release_id = 306)
  || '/' || t_held_at(306, 18.205, 47.7404) || '/' || t_held_at(306, 18.215, 47.7495) || '/' || t_problems(306, 'listed piece the cut did not produce')
  || '/' || t_problems(306, 'listed piece off its area') || '/' || t_problems(306, 'cut-off part no listed piece accounts for'),
  '1,1/riverbank/corners/riverbank/corners/none/none/none');

-- two units of one edition that overlap as their provider publishes them (Benin's and Togo's by Koalou), given to two
-- regions: Hungary's bank downstream drawn 39 m over Slovakia's. Where the release states no holder, the strip goes by
-- D078 to the claimant whose other ground shares the longer border with it: Hungary's bank, whose edge, the farther
-- south, is the longer by a fraction of a metre; an exclude of the other's unit says whose
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2)
SELECT id, par, nm, 6100, k, 1, false, g, geo_area_km2(g) FROM (VALUES
  (61004, 61000, 'Komárno District, east (fixture)', 'SVK.y', box(18.5, 47.73585, 18.9, 48.0)),
  (61005, 61002, 'Komárom-Esztergom County, east (fixture)', 'HUN.y', box(18.5, 47.5, 18.9, 47.7362))) v(id, par, nm, k, g);
SELECT seed_bricks() = 2 AS riverbank_seeded_east \gset
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (307, 'riverbank edition overlap (fixture)', 'release', '2048-12-31', pov('canon'));
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (307, 6100, md5('riverbank'));
SELECT c_units(307, 'riverbank/SK', '{61001,61004}'), c_units(307, 'riverbank/HU', '{61003,61005}');
SELECT derive_release(307::smallint) > 0;
SELECT expect('regions-458 two units of one edition the release gives to two regions overlap, and it says not whose: the strip both draw goes by D078 to the bank with the longer border, the other named beside it, each bank keeps the rest, and the check lists the strip by its holder, its claimant and its point',
  :'riverbank_seeded_east' || '/' || t_held_at(307, 18.7, 47.736) || '/' || t_held_at(307, 18.7, 47.7365) || '/' || t_held_at(307, 18.7, 47.7355) || '/'
  || (SELECT string_agg(cr.external_id, ',') FROM canon_region_bricks c JOIN canon_regions cr ON cr.id = ANY (c.contested_by) WHERE c.release_id = 307) || '/'
  || (SELECT coalesce(string_agg(split_part(subject, ',', 1), '; '), 'none') FROM release_notes(307::smallint) WHERE note = 'ground two regions'' units both draw (D078)'),
  't/riverbank/HU/riverbank/SK/riverbank/HU/riverbank/SK/riverbank/HU over riverbank/SK at 18.700 47.736');
SELECT expect('regions-459 a strip of 1.2 km² the release says not whose is listed as a note and is no problem, whatever its size: D078 decides its ground, and nothing is left for a hand fix',
  (SELECT round(km2::numeric, 2) FROM release_strips(307::smallint)) || '/'
  || (SELECT count(*) FROM places p, release_strips(307::smallint) u
       WHERE p.merged_into_id IS NULL AND ST_DWithin(p.location::geography, u.geom::geography, 1000) AND place_tickable(p.id)) || '/'
  || t_problems(307, 'ground two regions'' units both draw (D078)') || '/'
  || (SELECT coalesce(string_agg(split_part(subject, ',', 1), '; '), 'none') FROM release_notes(307::smallint) WHERE note = 'ground two regions'' units both draw (D078)'),
  '1.17/0/none/riverbank/HU over riverbank/SK at 18.700 47.736');
INSERT INTO canon_rules (release_id, region_id, division_id, role) VALUES (307, crid('riverbank/HU'), 61004, 'exclude');
SELECT derive_release(307::smallint) > 0;
SELECT expect('regions-460 Hungary''s exclude of Slovakia''s bank says whose, against the longer border: the strip is Slovakia''s as stated, Hungary keeps the rest of its bank, and the check lists nothing',
  t_held_at(307, 18.7, 47.736) || '/' || t_held_at(307, 18.7, 47.7365) || '/' || t_held_at(307, 18.7, 47.7355) || '/'
  || (SELECT count(*) FROM canon_region_bricks WHERE release_id = 307 AND contested_by IS NOT NULL) || '/' || (SELECT count(*) FROM release_strips(307::smallint)),
  'riverbank/SK/riverbank/SK/riverbank/HU/0/0');
INSERT INTO canon_rules (release_id, region_id, division_id, role) VALUES (307, crid('riverbank/SK'), 61005, 'exclude');
SELECT expect_error('regions-461 excludes that leave the strip to neither stop the import, of one edition as across providers: every point lies in a region (R003)',
  'SELECT derive_release(307::smallint)', '23514');
-- D074 on an overlap of one edition: a strip of 4,200 m² the release says not whose, downstream, 2 km from the strip
-- above, goes by D078 all the same and is a note; once a place a traveller can tick stands on it (a Roman watchtower of
-- the Limes, a component as Iža is) it stays a note, D078 having decided its ground, and the place, its pin a metre
-- from Hungary's bank and four from Slovakia's, is asked as a strait between the two banks
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2)
SELECT id, par, nm, 6100, k, 1, false, g, geo_area_km2(g) FROM (VALUES
  (61006, 61000, 'Komárno District, downstream (fixture)', 'SVK.z', box(18.92, 47.73585, 18.93, 48.0)),
  (61007, 61002, 'Komárom-Esztergom County, downstream (fixture)', 'HUN.z', box(18.92, 47.5, 18.93, 47.7359))) v(id, par, nm, k, g);
SELECT seed_bricks() = 2 AS riverbank_seeded_down \gset
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (308, 'riverbank a small overlap (fixture)', 'release', '2048-12-31', pov('canon'));
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (308, 6100, md5('riverbank'));
SELECT c_units(308, 'riverbank/SK', '{61006}'), c_units(308, 'riverbank/HU', '{61007}');
SELECT derive_release(308::smallint) > 0;
SELECT expect('regions-462 a strip under 1 km² the release says not whose, with no place a traveller can tick within 1 km of it, is given by D078 and listed with its area as a note, not a problem',
  :'riverbank_seeded_down' || '/' || t_problems(308, 'ground two regions'' units both draw (D078)') || '/'
  || (SELECT coalesce(string_agg(split_part(subject, ',', 1), '; '), 'none') FROM release_notes(308::smallint) WHERE note = 'ground two regions'' units both draw (D078)')
  || ':' || (SELECT round(km2::numeric * 1e6, -2) FROM release_strips(308::smallint))
  || '/' || t_held_at(308, 18.925, 47.735875) || '/' || t_held_at(308, 18.925, 47.7362) || '/' || t_held_at(308, 18.925, 47.7355),
  't/none/riverbank/HU over riverbank/SK at 18.925 47.736:4200/riverbank/HU/riverbank/SK/riverbank/HU');
SELECT t_place() AS riverbank_tower \gset
SELECT t_record(10, '6100-003#1', :riverbank_tower) AS riverbank_tower_rec \gset
SELECT t_say(:riverbank_tower_rec, 'name', 'Roman watchtower on the bank (fixture)'), t_say(:riverbank_tower_rec, 'location', pt(18.925, 47.73586)),
       t_say(:riverbank_tower_rec, 'component_ref', '6100-003'), t_say(:riverbank_tower_rec, 'part_of', :riverbank_limes::text, skey => '6100', rl => 'component');
SELECT settle_now();
SELECT expect('regions-463 a place a traveller can tick standing on the strip leaves it a note and no problem, D078 having decided its ground, and the place is asked as a strait between the two banks, listed in neither though Hungary holds the ground',
  place_tickable(:riverbank_tower) || '/' || t_problems(308, 'ground two regions'' units both draw (D078)') || '/'
  || (SELECT coalesce(string_agg(split_part(subject, ',', 1), '; '), 'none') FROM release_notes(308::smallint) WHERE note = 'ground two regions'' units both draw (D078)') || '/'
  || (SELECT count(*) FROM place_canon WHERE place_id = :riverbank_tower AND release_id = 308 AND listing = 'offered') || '/'
  || (SELECT coalesce(string_agg(pa.ask || ' ' || pa.reason || ' ' || (SELECT string_agg(cr.external_id, ',' ORDER BY cr.external_id) FROM canon_regions cr WHERE cr.id = ANY (pa.offered)), ';'), 'none')
        FROM placement_asks pa WHERE pa.place_id = :riverbank_tower AND pa.release_id = 308),
  'true/none/riverbank/HU over riverbank/SK at 18.925 47.736/0/unplaced strait riverbank/HU,riverbank/SK');
-- one edition's overlap across releases: bricks are shared, so two releases may cut one unit by one neighbour from two
-- parents. A release that gives each unit its own region, as a provider's mirror does, cuts the Slovak bank's east unit
-- first by its own country's west unit, which draws 37 m over it, and then by Hungary's bank; a later release that holds
-- both Slovak units in one region cuts the east unit by Hungary's bank directly. The strip both banks draw then stands
-- under two parents, and each release gives and lists its own strip once: the later one lists it no more once it says
-- whose
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2)
SELECT id, par, nm, 6100, k, 1, false, g, geo_area_km2(g) FROM (VALUES
  (61008, 61000, 'Slovak bank, west unit (fixture)', 'SVK.w1', box(19.0, 47.73585, 19.1, 48.0)),
  (61009, 61000, 'Slovak bank, east unit (fixture)', 'SVK.w2', box(19.0995, 47.73585, 19.2, 48.0)),
  (61010, 61002, 'Hungarian bank, east unit (fixture)', 'HUN.w', box(19.15, 47.5, 19.25, 47.7362))) v(id, par, nm, k, g);
SELECT seed_bricks() = 3 AS riverbank_seeded_two \gset
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES
  (309, 'bank each unit its own region (fixture)', 'release', '2048-12-31', pov('canon')),
  (310, 'bank one region for two units (fixture)', 'release', '2048-12-31', pov('canon'));
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (309, 6100, md5('riverbank')), (310, 6100, md5('riverbank'));
SELECT c_units(309, 'riverbank/SK-w', '{61008}'), c_units(309, 'riverbank/SK-e', '{61009}'), c_units(309, 'riverbank/HU-e', '{61010}');
SELECT derive_release(309::smallint) > 0;
SELECT c_units(310, 'riverbank/SK', '{61008,61009}'), c_units(310, 'riverbank/HU', '{61010}');
SELECT derive_release(310::smallint) > 0;
SELECT (SELECT count(*) FROM bricks WHERE division_id = 61009 AND cut_by_unit = 61010 AND cut_side = 'in') AS riverbank_parents,
       (SELECT count(*) FROM release_strips(310::smallint) WHERE subject LIKE '% at 19.175 47.736, %') AS riverbank_named,
       (SELECT count(*) FROM release_strips(309::smallint) WHERE subject LIKE '% at 19.175 47.736, %') AS riverbank_named_first,
       t_held_at(310, 19.175, 47.736) AS riverbank_held \gset
INSERT INTO canon_rules (release_id, region_id, division_id, role) VALUES (310, crid('riverbank/HU'), 61009, 'exclude');
SELECT derive_release(310::smallint) > 0;
SELECT expect('regions-486 a strip two releases cut from two parents is given and listed once by each, and no more by the later once its exclude says whose',
  :'riverbank_seeded_two' || '/' || :'riverbank_parents' || '/' || :'riverbank_named' || '/' || :'riverbank_named_first' || '/' || :'riverbank_held' || '/'
  || t_held_at(310, 19.175, 47.736) || '/' || (SELECT count(*) FROM release_strips(310::smallint) WHERE subject LIKE '% at 19.175 47.736, %') || '/'
  || (SELECT count(*) FROM release_strips(309::smallint) WHERE subject LIKE '% at 19.175 47.736, %'),
  't/2/1/1/riverbank/HU/riverbank/SK/0/1');
ROLLBACK;
SELECT expect('regions-464 the part leaves nothing behind',
  (SELECT count(*) FROM division_providers WHERE id = 6100) || '/' || (SELECT count(*) FROM canon_releases WHERE id BETWEEN 300 AND 319) || '/'
  || (SELECT count(*) FROM canon_regions WHERE external_id LIKE 'riverbank/%') || '/' || (SELECT count(*) FROM own_geometries WHERE key LIKE 'riverbank/%') || '/'
  || (SELECT count(*) FROM pg_proc WHERE proname LIKE 't\_riverbank\_%') || '/' || (SELECT count(*) FROM identifiers WHERE value LIKE '6100%') || '/'
  || (SELECT count(*) FROM administrative_divisions WHERE id BETWEEN 61000 AND 61999), '0/0/0/0/0/0/0');

-- The region side: a view's outline has one writer, the tree's counts are by kind and integers, the registry's periods
-- are EDTF, a card's days are EDTF days, a trip before the first live release reads the nearest one, the canon's list
-- expands its regions once, a list reads the pair's days, and a backfill is its year's release.
SELECT count(*) AS regions_releases0 FROM canon_releases \gset
SELECT count(*) AS regions_views0 FROM world_views \gset
SELECT count(*) AS regions_regions0 FROM regions \gset
SELECT count(*) AS regions_countries0 FROM countries \gset
SELECT count(*) AS regions_places0 FROM places \gset
SELECT current_release() AS regions_release0 \gset

-- the tree's counts are by kind only (ADR-0046 d8: a region's overall count, each place once, is a reader of its own),
-- each an integer; the days a card prints are EDTF days
SELECT expect('regions-465 the tree''s counts carry no row without a kind, in the canon and in every view',
  (SELECT count(*) FROM (SELECT DISTINCT crr.parent_region_id FROM canon_region_releases crr WHERE crr.release_id = current_release()) grp
     CROSS JOIN LATERAL canon_region_counts(grp.parent_region_id) c WHERE c.kind_id IS NULL)
  || '/' || (SELECT count(*) FROM (SELECT DISTINCT g.world_view_id, g.parent_region_id FROM regions g WHERE NOT g.ended) grp
     CROSS JOIN LATERAL view_counts(grp.world_view_id, grp.parent_region_id) v WHERE v.kind_id IS NULL), '0/0');
SELECT expect('regions-466 the counts are integers, which the application reads as numbers',
  (SELECT string_agg(p.proname || ':' || format_type(a.t, NULL), ',' ORDER BY p.proname)
     FROM pg_proc p CROSS JOIN LATERAL unnest(p.proallargtypes, p.proargnames, p.proargmodes) AS a(t, n, m)
    WHERE p.proname IN ('canon_region_counts', 'view_counts') AND a.n = 'places' AND a.m = 't'),
  'canon_region_counts:integer,view_counts:integer');
SELECT expect('regions-467 a stay in Crimea from July 2016 to June 2017, under the canon''s view: Ukraine by the 2014 release to the last day of 2016, Russia by the 2017 one from its first, each run with its EDTF days',
  (SELECT string_agg(c.key || ' ' || x.release_id || ' ' || x.valid_from || '/' || x.valid_until, ', ' ORDER BY x.valid_from)
     FROM place_countries(ARRAY[:c_simf], pov('canon'), int4range(d('2016-07-01'), d('2017-07-01'))) x JOIN countries c ON c.id = x.country_id),
  'UA 214 2016-07-01/2016-12-31, RU 217 2017-01-01/2017-06-30');

-- the registry's periods are EDTF, as every period of the world is, and the days are generated beside them
SELECT expect('regions-468 Artsakh''s entry and its point of view are dated in EDTF, from 2 September 1991 to 31 December 2023, their days generated from the dates; its view is no reader''s pick today',
  (SELECT valid_from || '/' || valid_until || '/' || day_label(lower(valid)) || '/' || day_label(upper(valid) - 1) FROM countries WHERE key = 'x-artsakh')
  || '|' || (SELECT valid_from || '/' || valid_until || '/' || (valid = edtf_days(valid_from, valid_until)) FROM points_of_view WHERE key = 'x-artsakh')
  || '|' || (SELECT count(*) FROM pickable_povs() WHERE key = 'x-artsakh'),
  '1991-09-02/2023-12-31/1991-09-02/2023-12-31|1991-09-02/2023-12-31/true|0');
SELECT expect_error('regions-469 an entry dated in another form is refused',
  'INSERT INTO countries (key, name, kind, valid_from) VALUES (''x-regions-bad'', ''A badly dated state (fixture)'', ''historical_state'', ''28.10.1918'')', '23514');
SELECT expect_error('regions-470 a point of view''s days are never written but from its dates',
  'UPDATE points_of_view SET valid = ''(,)'' WHERE key = ''x-artsakh''', '428C9');

-- a view's outline (ADR-0122): compute_region_outlines() writes it and takes no lock, derive_view() clears it under the
-- view's lock; the application's role writes every other column of a region. Fixture: a view of Zealand and
-- Scania, and a view of Rome beside it
BEGIN;
INSERT INTO world_views (id, name, description) VALUES (62000, 'regions Øresund (fixture)', 'Zealand and Scania'), (62010, 'regions Rome (fixture)', 'Rome');
INSERT INTO regions (id, world_view_id, name) VALUES (62001, 62000, 'Zealand (regions)'), (62002, 62000, 'Scania (regions)'), (62011, 62010, 'Rome (regions)');
INSERT INTO region_members (region_id, canon_external_id) VALUES (62001, 'mirror:DNK.1_1'), (62002, 'mirror:SWE.1_1'), (62011, 'mirror:ITA.1_1');
SELECT settle_now();
SELECT expect('regions-471 the derivation takes the view''s lock as it starts: the new view, derived, is locked, and none of its regions has an outline yet',
  (SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND pid = pg_backend_pid() AND granted
      AND classid = lock_space('view')::oid AND objid = 62000::oid AND objsubid = 2)
  || '/' || (SELECT count(*) FROM regions WHERE id IN (62001, 62002, 62011) AND geom IS NULL), '1/3');
SET ROLE tyr_app;
SELECT expect_error('regions-472 the application''s role cannot write an outline', 'UPDATE regions SET geom = region_ground_geom(id) WHERE id = 62001', '42501');
SELECT expect_error('regions-473 nor what the triggers derive from it', 'UPDATE regions SET geom_area_km2 = 1, focus_bbox = ARRAY[12.0, 55.0, 13.0, 56.0] WHERE id = 62001', '42501');
SELECT compute_region_outlines(62000, ARRAY[62001, 62002, 62011]) AS regions_n \gset
RESET ROLE;
SELECT expect('regions-474 the entry point, called by the application''s role, writes each lacking outline of the view as region_ground_geom() draws it, with its area, and none of another view',
  :regions_n || '/' || (SELECT string_agg(name || ':' || ST_Equals(geom, region_ground_geom(id)) || ':' || (geom_area_km2 > 0), ',' ORDER BY id) FROM regions WHERE id IN (62001, 62002))
  || '/' || (SELECT (geom IS NULL)::text FROM regions WHERE id = 62011),
  '2/Zealand (regions):true:true,Scania (regions):true:true/true');
-- the owner, standing in for an earlier computation: Scania's outline is a box
UPDATE regions SET geom = ST_Multi(box(12.9, 55.4, 13.5, 55.9)) WHERE id = 62002;
SET ROLE tyr_app;
SELECT compute_region_outlines(62000, ARRAY[62001, 62002]) AS regions_n2 \gset
SELECT expect_error('regions-475 nor can it clear an outline: a clear is the derivation''s', 'UPDATE regions SET geom = NULL WHERE id = 62001', '42501');
UPDATE regions SET name = 'Zealand (regions, renamed)', uses_hull = true, hull_params = '{"bufferKm": 20}' WHERE id = 62001;
INSERT INTO regions (world_view_id, name) VALUES (62000, 'Bornholm (regions)');
SELECT compute_region_outlines(:wv, '{}'::int[]) AS regions_n0 \gset
RESET ROLE;
SELECT expect('regions-476 an outline that is there is kept: a second call writes none, and Scania keeps its box',
  :regions_n2 || '/' || (SELECT ST_Equals(geom, ST_Multi(box(12.9, 55.4, 13.5, 55.9)))::text FROM regions WHERE id = 62002), '0/true');
SELECT expect('regions-477 the application''s role writes the rest of a region: a name, a hull''s parameters, a new region',
  (SELECT name || '/' || uses_hull || '/' || (hull_params IS NOT NULL) FROM regions WHERE id = 62001) || '/' || (SELECT count(*) FROM regions WHERE world_view_id = 62000),
  'Zealand (regions, renamed)/true/true/3');
SELECT expect('regions-478 the entry point takes no lock, so a save''s derivation never waits on it: a view this transaction did not derive is not locked once it is asked',
  :regions_n0 || '/' || (SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND pid = pg_backend_pid() AND granted
                          AND classid = lock_space('view')::oid AND objid = :wv::oid AND objsubid = 2), '0/0');
ROLLBACK;

-- the canon's list expands each region given to the regions under it once, materialized, before it reads the placed
-- rows: the plan reads the expansion in one loop, however many places it lists
BEGIN;
CREATE FUNCTION t_regions_cte_loops(q text, cte text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE j jsonb;
BEGIN
  EXECUTE 'EXPLAIN (ANALYZE, FORMAT JSON) ' || q INTO j;
  RETURN (WITH RECURSIVE n(p) AS (SELECT j -> 0 -> 'Plan' UNION ALL SELECT c FROM n CROSS JOIN LATERAL jsonb_array_elements(n.p -> 'Plans') c)
          SELECT coalesce(string_agg(p ->> 'Actual Loops', ','), 'none') FROM n WHERE p ->> 'Subplan Name' = 'CTE ' || cte);
END $$;
SELECT expect('regions-479 the canon''s list over every Stage 1 region of the live release expands them to the regions under them in one loop of a materialized step, never once a placed row',
  t_regions_cte_loops(format('SELECT * FROM canon_listing_kinds(%L::int[])',
                         (SELECT array_agg(crr.region_id ORDER BY crr.region_id) FROM canon_region_releases crr WHERE crr.release_id = current_release() AND crr.parent_region_id IS NULL)), 'ru'),
  '1');
ROLLBACK;

-- a list reads the pair's days, the days a place lies in the region: London Bridge stood in London from 1831 until
-- 1968 and stands at Lake Havasu since 1971, so a view read for 2000 lists it in Mohave County alone, for 1900 in London
-- alone and for 1970 nowhere, by t_region_places() and view_counts() alike. A member's own period is read on the day the
-- view is derived (#586)
BEGIN;
INSERT INTO world_views (id, name, description) VALUES (62020, 'regions London and Mohave County (fixture)', 'London and Mohave County');
INSERT INTO regions (id, world_view_id, name) VALUES (62021, 62020, 'London (regions)'), (62022, 62020, 'Mohave County (regions)');
INSERT INTO region_members (region_id, canon_external_id) VALUES (62021, 'mirror:GBR.1_1'), (62022, 'mirror:USA.1_1');
SELECT settle_now();
CREATE TEMP TABLE regions_c0 ON COMMIT DROP AS
  SELECT y, c.region_id, c.places FROM unnest(ARRAY['2000', '1900', '1970']) y CROSS JOIN LATERAL view_counts(62020, NULL, edtf_days(y, y)) c WHERE c.kind_id = 8;
SELECT t_place() AS regions_lb \gset
SELECT t_say(t_cur(:regions_lb), 'name', 'London Bridge (1831, regions fixture)');
SELECT t_say(t_cur(:regions_lb), 'location', pt(-0.0877, 51.5079), NULL, '1831', '1968', skey => '1831');
SELECT t_say(t_cur(:regions_lb), 'location', pt(-114.3474, 34.4716), NULL, '1971', NULL, skey => '1971');
SELECT t_say(t_cur(:regions_lb), 'admission', 'admitted', 8);
SELECT settle_now();
CREATE FUNCTION t_regions_lists(p int, y text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce((SELECT string_agg(g.name, ',' ORDER BY g.name) FROM regions g
                    CROSS JOIN LATERAL t_region_places(g.id, edtf_days(t_regions_lists.y, t_regions_lists.y)) x
                    WHERE g.world_view_id = 62020 AND x.place_id = t_regions_lists.p), 'none')
         || ' ' || coalesce((SELECT string_agg(g.name || ' +' || (n.places - coalesce(o.places, 0)), ',' ORDER BY g.name)
                               FROM view_counts(62020, NULL, edtf_days(t_regions_lists.y, t_regions_lists.y)) n JOIN regions g ON g.id = n.region_id
                               LEFT JOIN regions_c0 o ON o.y = t_regions_lists.y AND o.region_id = n.region_id
                              WHERE n.kind_id = 8 AND n.places IS DISTINCT FROM o.places), 'none') $$;
SELECT expect('regions-480 London Bridge, in London until 1968 and at Lake Havasu since 1971, lists and counts in Mohave County alone for 2000, in London alone for 1900, and nowhere for 1970',
  t_regions_lists(:regions_lb, '2000') || ' / ' || t_regions_lists(:regions_lb, '1900') || ' / ' || t_regions_lists(:regions_lb, '1970'),
  'Mohave County (regions) Mohave County (regions) +1 / London (regions) London (regions) +1 / none none');
ROLLBACK;

-- a trip on days no live release speaks for reads the release situated nearest them (D049): with the fixture's 2007,
-- 2017 and 2024 releases live alone (each imported again, its ground and attributions as they stand, and 2024 stating
-- Artsakh merged into Azerbaijan, replaced), a trip to Stepanakert in 2005 stood in the 2007 release's Artsakh, not in
-- the 2024 release's Azerbaijan
BEGIN;
SET LOCAL ROLE tyr_settle; -- the live releases withdrawn as their replacement's going live withdraws them
UPDATE canon_releases SET state = 'withdrawn' WHERE state = 'live';
RESET ROLE;
SELECT c_copy_release(207, 320, 'regions 2007 (fixture)', '2007-12-31'), c_copy_release(217, 321, 'regions 2017 (fixture)', '2017-12-31'),
       c_copy_release(24, 322, 'regions 2024 (fixture)', '2024-12-31');
INSERT INTO canon_correspondence (from_release_id, from_region_id, to_release_id, to_region_id, relation, entity) VALUES
  (321, crid('area/artsakh'), 322, crid('AZ'), 'merged', 'replaced');
SELECT count(*) FILTER (WHERE derive_release(r) > 0) = 3 FROM unnest('{320,321,322}'::smallint[]) r;
SELECT count(*) FILTER (WHERE build_canon_shapes(r) > 0) = 3 FROM unnest('{320,321,322}'::smallint[]) r;
SET CONSTRAINTS release_goes_live IMMEDIATE;
UPDATE canon_releases SET state = 'live' WHERE id = 320;
UPDATE canon_releases SET state = 'live' WHERE id = 321;
UPDATE canon_releases SET state = 'live' WHERE id = 322;
SELECT t_views_due() >= 0 AS views_derived \gset
INSERT INTO users (id, uuid, display_name, role) VALUES (62030, '00000000-0000-4000-8000-000000062030', 'regions Stepanakert in 2005', 'user');
SELECT c_visit(62030, :c_stepanakert, '2005-06-01') AS regions_v \gset
SELECT expect('regions-481 a trip to Stepanakert in 2005, before the first of three live releases, reads the nearest, 2007''s: it stood in Artsakh, which 2024 replaced, so it stays there, closed, and never counts toward 2024''s Azerbaijan',
  current_release(int4range(d('2005-06-01'), d('2005-06-02'))) || '/' || c_ground(62030, 322) || '|' || c_rg(:c_stepanakert, 322),
  '320/area/artsakh:closed|AZ');
ROLLBACK;

-- a backfill is its year's release (D049): one a year, a correction stating its year's ground again whole. Lviv's
-- oblast, Polish until 1939, and the Crimean Oblast, the RSFSR's until 1954, both differ in 1950 from the releases
-- after; a second 1950 backfill that states Crimea alone would leave a trip to Lviv in 1950 on today's ground, so it
-- does not go live, and one that states both replaces the first
BEGIN;
INSERT INTO countries (key, iso_code, item, name, kind, valid_from, valid_until) VALUES
  ('x-soviet-union', 'SU', 'Q15180', 'Soviet Union', 'historical_state', '1922-12-30', '1991-12-25') ON CONFLICT DO NOTHING;
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES
  (323, 'regions backfill-1950 Lviv (fixture)', 'backfill', '1950-12-31', pov('canon')),
  (324, 'regions backfill-1950 Crimea (fixture)', 'backfill', '1950-12-31', pov('canon')),
  (325, 'regions backfill-1950 both (fixture)', 'backfill', '1950-12-31', pov('canon'));
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (323, 1, md5('4.1')), (324, 1, md5('4.1')), (325, 1, md5('4.1'));
SELECT c_rules(r, 'hist/regions-lviv-oblast', '+UKR.x-lviv'), c_attr(r, 'canon', 'hist/regions-lviv-oblast', 'x-soviet-union') FROM unnest('{323,325}'::int[]) r;
SELECT c_rules(r, 'hist/regions-crimean-oblast', '+UKR.4_1'), c_attr(r, 'canon', 'hist/regions-crimean-oblast', 'x-soviet-union') FROM unnest('{324,325}'::int[]) r;
SELECT derive_release(323::smallint) > 0;
SELECT build_canon_shapes(323::smallint) > 0;
SET CONSTRAINTS release_goes_live IMMEDIATE;
UPDATE canon_releases SET state = 'live' WHERE id = 323;
SELECT t_views_due() >= 0 AS views_derived \gset
SELECT derive_release(324::smallint) > 0;
SELECT build_canon_shapes(324::smallint) > 0;
SELECT expect('regions-482 a second 1950 backfill that states only the Crimean Oblast is named for the ground of Lviv''s oblast the year''s live backfill holds',
  coalesce((SELECT string_agg(problem || ': ' || subject, '; ') FROM release_problems(324::smallint)), 'none'),
  'ground the live backfill of its year holds that it leaves out: hist/regions-lviv-oblast of regions backfill-1950 Lviv (fixture)');
SELECT expect_error('regions-483 and it does not go live', 'UPDATE canon_releases SET state = ''live'' WHERE id = 324', '23514');
SELECT derive_release(325::smallint) > 0;
SELECT build_canon_shapes(325::smallint) > 0;
SET CONSTRAINTS release_goes_live IMMEDIATE;
UPDATE canon_releases SET state = 'live' WHERE id = 325;
SELECT t_views_due() >= 0 AS views_derived \gset
SELECT expect('regions-484 the backfill that states both goes live and replaces the first: in 1950 Lviv stands in its Soviet oblast and Simferopol in the Crimean Oblast, both read by it',
  (SELECT string_agg(id || ':' || state, ',' ORDER BY id) FROM canon_releases WHERE id IN (323, 324, 325))
  || '/' || current_release(int4range(d('1950-06-01'), d('1950-06-02')))
  || '/' || c_rg(:c_lviv, 325) || ':' || c_cty(:c_lviv, NULL, '1950-06-01') || '/' || c_rg(:c_simf, 325) || ':' || c_cty(:c_simf, NULL, '1950-06-01'),
  '323:withdrawn,324:staged,325:live/325/hist/regions-lviv-oblast:x-soviet-union/hist/regions-crimean-oblast:x-soviet-union');
ROLLBACK;

SELECT expect('regions-485 the part leaves nothing: no release, view, region, country or place of its own, the release readers read as it was, none of its helpers',
  ((SELECT count(*) FROM canon_releases) - :regions_releases0) || '/' || ((SELECT count(*) FROM world_views) - :regions_views0)
  || '/' || ((SELECT count(*) FROM regions) - :regions_regions0) || '/' || ((SELECT count(*) FROM countries) - :regions_countries0)
  || '/' || ((SELECT count(*) FROM places) - :regions_places0) || '/' || (current_release() = :regions_release0)::text
  || '/' || (SELECT count(*) FROM pg_proc WHERE proname IN ('t_regions_cte_loops', 't_regions_lists')),
  '0/0/0/0/0/true/0');

-- Folds and identifiers, the World Heritage table, and a traveller's counts. each arm of a fold's guard and of the
-- delete guard on its own; a source's within leaves a pair of one outline asked; a site's inscription goes with its
-- membership; a statement's scope and a refusal taken back; "in danger on a day" as the model's one reader; a whole
-- reached through another reads "? of N"; a crowded place counts toward no total. Fixture ids 63000-63999, items
-- Q63000nnn, World Heritage ids 6301-6309; every block is rolled back. SET CONSTRAINTS... IMMEDIATE stands for a
-- commit, where the deferred guards are checked.
-- One edition's overlap in a provider's mirror, and the canon's release format. Fixture ids 71000-71999 (the provider
-- 7100 and its units), releases 390-399; every block is rolled back. Benin's unit is drawn a kilometre over Togo's along
-- their border, with a tongue reaching further into Togo, so the strip both draw borders Togo's ground along Benin's
-- line and round the tongue, and Benin's along Togo's line alone
BEGIN;
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence) VALUES (7100, 'Benin and Togo provider (fixture)', 'land', 'bt1', md5('bt1'), '2026-11-23', 'fixture');
INSERT INTO countries (key, iso_code, name, kind) VALUES ('BJ', 'BJ', 'Benin', 'iso_entry'), ('TG', 'TG', 'Togo', 'iso_entry') ON CONFLICT DO NOTHING;
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2)
SELECT id, par, nm, 7100, k, CASE WHEN par IS NULL THEN 0 ELSE 1 END, g IS NULL, g, CASE WHEN g IS NOT NULL THEN geo_area_km2(g) END FROM (VALUES
  (71000, NULL::int, 'Benin', 'BEN', NULL::geometry),
  (71001, 71000, 'Atacora (fixture)', 'BEN.w', ST_Multi(ST_Union(box(0.90, 10.5, 1.8, 11.2), box(0.85, 10.97, 0.90, 10.98)))),
  (71002, NULL, 'Togo', 'TGO', NULL), (71003, 71002, 'Savanes (fixture)', 'TGO.e', box(0.0, 10.5, 0.91, 11.2))) v(id, par, nm, k, g);
SELECT seed_bricks() >= 2 AS bt_seeded \gset
-- the provider's loader states a region per country unit and its country under the provider's own point of view
INSERT INTO points_of_view (key, kind, source) VALUES ('bt-provider', 'provider', 'Benin and Togo provider loader (fixture)');
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (390, 'Benin and Togo mirror (fixture)', 'provisional', '2049-06-30', pov('bt-provider'));
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (390, 7100, md5('bt1'));
INSERT INTO canon_regions (external_id) VALUES ('mirror:BEN'), ('mirror:TGO');
INSERT INTO attributions (release_id, pov_id, region_id, country_id)
SELECT 390, pov('bt-provider'), crid('mirror:' || k), ccid(c) FROM (VALUES ('BEN', 'BJ'), ('TGO', 'TG')) v(k, c);
SELECT mirror_provider(390::smallint) AS bt_mirror \gset
SELECT derive_release(390::smallint) > 0;
SELECT expect('regions-501 the mirror states no holder of the strip both units draw, so D078 gives it by the longer border, the tongue with it, to Togo''s leaf, whose ground shares the longer border with it, though Benin''s key sorts first; Benin''s leaf keeps the rest of its unit and is named beside the strip',
  :'bt_seeded' || '/' || :bt_mirror || '/' || t_held_at(390, 0.905, 10.8) || '/' || t_held_at(390, 0.87, 10.975) || '/'
  || t_held_at(390, 1.2, 10.8) || '/' || t_held_at(390, 0.5, 10.8) || '/'
  || (SELECT string_agg(cr.external_id, ',') FROM canon_region_bricks c JOIN canon_regions cr ON cr.id = ANY (c.contested_by) WHERE c.release_id = 390) || '/'
  || (SELECT string_agg(split_part(subject, ',', 1), '; ') FROM release_strips(390::smallint)),
  't/4/mirror:TGO.e/mirror:TGO.e/mirror:BEN.w/mirror:TGO.e/mirror:BEN.w/mirror:TGO.e over mirror:BEN.w at 0.905 10.735');
SELECT expect('regions-502 no ground of the edition is left to none: every point of its units lies in one brick the mirror holds, and no two held bricks overlap (D074, V001, contract C1)',
  (SELECT (ST_Area(ST_Difference(u.g, h.g)) <= cut_floor()) || '/' || (abs(h.a - ST_Area(h.g)) <= cut_floor()) || '/' || h.n
     FROM (SELECT ST_Union(geom) AS g FROM administrative_divisions WHERE provider_id = 7100 AND geom IS NOT NULL) u,
          (SELECT ST_Union(b.geom) AS g, sum(ST_Area(b.geom)) AS a, count(*) AS n FROM canon_region_bricks c JOIN bricks b ON b.id = c.brick_id WHERE c.release_id = 390) h)
  || '/' || (SELECT count(*) FROM release_problems(390::smallint) WHERE problem = 'unit in no region'),
  'true/true/3/0');
-- a border pillar on the strip, a pin a few hundred metres from either bank, and a village on Togo's own ground
SELECT t_place() AS bt_pillar, t_place() AS bt_village \gset
SELECT t_record(1, '7191', :bt_pillar) AS bt_pillar_rec, t_record(1, '7192', :bt_village) AS bt_village_rec \gset
SELECT t_say(:bt_pillar_rec, 'name', 'Border pillar on the Benin–Togo line (fixture)'), t_say(:bt_pillar_rec, 'location', pt(0.905, 10.8)),
       t_say(:bt_pillar_rec, 'listed', NULL, 1, '2000'),
       t_say(:bt_village_rec, 'name', 'A village of Savanes (fixture)'), t_say(:bt_village_rec, 'location', pt(0.5, 10.8)),
       t_say(:bt_village_rec, 'listed', NULL, 1, '2000');
SELECT settle_now();
SELECT expect('regions-503 a pin on the strip is asked its side, offered both leaves and placed in neither, though Togo''s leaf holds the ground; a pin on Togo''s own ground is placed there',
  (SELECT coalesce(string_agg(pa.ask || ' ' || pa.reason || ' ' || (SELECT string_agg(cr.external_id, ',' ORDER BY cr.external_id) FROM canon_regions cr WHERE cr.id = ANY (pa.offered)), ';'), 'none')
     FROM placement_asks pa WHERE pa.place_id = :bt_pillar AND pa.release_id = 390) || '/'
  || (SELECT count(*) FROM place_canon WHERE place_id = :bt_pillar AND release_id = 390 AND listing = 'offered') || '/' || t_regions(:bt_village, 390),
  'unplaced strait mirror:BEN.w,mirror:TGO.e/0/Savanes (fixture):point');
-- an admin's exclude written into the staged mirror, which once built is a release as any other: Togo's leaf gives up
-- Benin's unit, and the derivation run again reads the strip as stated
INSERT INTO canon_rules (release_id, region_id, division_id, role) VALUES (390, crid('mirror:TGO.e'), 71001, 'exclude');
SELECT derive_release(390::smallint) > 0;
SELECT expect('regions-504 an admin''s exclude written into a mirror that mirror_provider() built, derived again, moves the strip to Benin''s leaf as stated: no strip is listed, and the pillar is placed by its point, asked nothing',
  t_held_at(390, 0.905, 10.8) || '/' || t_held_at(390, 0.87, 10.975) || '/' || (SELECT count(*) FROM release_strips(390::smallint)) || '/'
  || t_regions(:bt_pillar, 390) || '/' || (SELECT count(*) FROM placement_asks WHERE place_id = :bt_pillar AND release_id = 390),
  'mirror:BEN.w/mirror:BEN.w/0/Atacora (fixture):point/0');
ROLLBACK;
