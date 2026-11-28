-- smoke/04-regions.sql: The substrate, the canon, its points of view and the views (model.sql § 5 and § 13).
-- It runs under the provider's mirror, before the canon's first release. Its cases that read the canon's releases are
-- in smoke/14-regions-*.sql.
-- It holds ADR-0122, ADR-0197, ADR-0207, ADR-0219, ADR-0224, ADR-0225.
-- Cases regions-001 to regions-069, regions-568 to regions-569, regions-581 to regions-590, regions-602 to regions-603, regions-680 to regions-681.
-- It needs from earlier files:
--   smoke/01-base.sql: the variables :wv, :zealand
-- and smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- ---------------------------------------------------------------- the substrate names no provider, and no unit holds a country
-- a unit is ground only (ADR-0219 d3). Which country ground is in is an attribution of a release under a point of view;
-- the mirror's 'gadm' view is the loader's reading of each top unit's code. Queensland is Australia's under the gadm
-- view, by the provider's name of its top unit; no column of a unit, a provider, a place or a region names a country
SELECT expect('regions-001 a leaf''s country is the release''s attribution, never a column',
  (SELECT string_agg(c.key, ',') FROM region_countries(current_release(), crid('mirror:AUS.4_1'), pov('gadm')) rc JOIN countries c ON c.id = rc.country_id)
  || '/' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public'
               AND table_name IN ('administrative_divisions', 'division_providers', 'places', 'regions') AND column_name ~ 'country'), 'AU/0');
SELECT expect('regions-002 every leaf of the live release has a country under its own view, or the reason it has none',
  (SELECT string_agg(problem || ' ' || subject, '; ') FROM release_problems(current_release())), NULL);
-- a provider's own code for ground ISO gives none is an x- key of the registry, never a stand-in code
INSERT INTO countries (key, name, kind) VALUES ('x-z09', 'Fixture disputed ground', 'de_facto_state');
SELECT expect_error('regions-003 a provider''s code is not a registry key', format('INSERT INTO countries (key, name, kind) VALUES (%L, %L, %L)', 'Z09', 'Fixture', 'de_facto_state'), '23514');
-- the loader's reading of the codes is its statements in the mirror release; a tree whose ground no statement covers
-- stops the mirror before it writes (a probe release whose loader stated Denmark only)
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (85, 'mirror probe', 'provisional', '2022-07-16', pov('gadm'));
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (85, 1, md5('4.1'));
INSERT INTO attributions (release_id, pov_id, region_id, country_id) VALUES (85, pov('gadm'), crid('mirror:DNK'), ccid('DK'));
SELECT expect_error('regions-004 a mirror whose loader states no country for a top unit stops before it writes', 'SELECT mirror_provider(85::smallint)', '23514');
SELECT expect('regions-005 and it wrote nothing', (SELECT count(*) FROM canon_region_releases WHERE release_id = 85)::text, '0');
DELETE FROM canon_releases WHERE id = 85;
SELECT expect_error('regions-006 an ISO code is two letters', format('INSERT INTO countries (key, iso_code, name, kind) VALUES (%L, %L, %L, %L)', 'x-fixture', 'Au', 'Fixture', 'iso_entry'), '23514');
SELECT expect_error('regions-007 one provider id names one division', format('INSERT INTO administrative_divisions (parent_id, name, provider_id, provider_key, provider_level) VALUES (14, %L, 1, %L, 1)', 'Fixture twin', 'AUS.4_1'), '23505');
-- a second provider beside the first, and a reef at sea: a fixture reef in the Great Barrier Reef's case (the real reef
-- lies inside the fixture's Queensland box, this outline is a box 0.1 degrees off a fixture Queensland coast). A marine
-- provider's sea area holds the outline; no leaf of the release holds that brick, so it falls through to the nearest
-- held leaf, Queensland (a marine provider never takes a reef from its country).
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence) VALUES (4, 'Fixture marine areas', 'marine', 'fixture', md5('fixture'), '2026-11-23', 'fixture');
INSERT INTO administrative_divisions (id, name, provider_id, provider_key, provider_level, geom, geom_area_km2)
VALUES (60, 'Fixture Australian waters', 4, 'fixture-aus', 0, ST_Multi(ST_Difference(box(153.0, -30.0, 158.0, -9.0), box(153.0, -28.17, 153.6, -26.0))),
        geo_area_km2(ST_Multi(ST_Difference(box(153.0, -30.0, 158.0, -9.0), box(153.0, -28.17, 153.6, -26.0)))));
SELECT expect('regions-008 the sea area is a brick', seed_bricks()::text, '1');
INSERT INTO regions (world_view_id, name) VALUES (:wv, 'Queensland') RETURNING id AS qld_r \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES (:qld_r, 'mirror:AUS.4_1');
-- and a view region on a country's one leaf, the fixture's Albania, which the first release re-keys to the country
INSERT INTO regions (world_view_id, name) VALUES (:wv, 'Albania') RETURNING id AS alb_r \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES (:alb_r, 'mirror:ALB.x');
BEGIN;
SELECT t_place() AS reef \gset
SELECT t_record(1, '9154', :reef) AS reef_rec \gset
SELECT t_say(:reef_rec, 'name', 'a reef off the Queensland coast (fixture)');
SELECT t_say(:reef_rec, 'outline', ST_AsText(box(153.1, -24.0, 154.0, -11.0)));
COMMIT;
SELECT expect('regions-009 the reef is in Australia, by the nearest held leaf', t_countries(:reef), 'AU');
SELECT expect('regions-010 and in Queensland, by the nearest leaf within reach', (SELECT string_agg(r.name || ':' || pr.cause, ',') FROM place_view_regions pr JOIN regions r ON r.id = pr.region_id WHERE pr.place_id = :reef AND r.world_view_id = :wv), 'Queensland:nearest');
SELECT expect('regions-011 the sea area is in no region of the release, and the release asks nothing of it',
  (SELECT count(*) FROM canon_region_bricks crb JOIN bricks b ON b.id = crb.brick_id WHERE b.division_id = 60) || '/'
  || coalesce((SELECT string_agg(problem, ';') FROM release_problems(current_release())), 'none'), '0/none');
-- no column, function or view of the schema says gadm
SELECT expect('regions-012 no provider-named column or function', ((SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND column_name ILIKE '%gadm%')
       + (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname ILIKE '%gadm%'))::text, '0');

-- the counting layer is the canon release, whose leaves count; a view's region holds no mark of its own and reads "k of
-- N" off the leaves it holds
SELECT expect('regions-013 a view''s region counts the canon leaves it holds, and has no counting mark',
  (SELECT k || ' of ' || n FROM view_paint(0, (SELECT g.world_view_id FROM regions g WHERE g.id = :zealand), NULL, :zealand)) || '/' || (SELECT count(*) FROM information_schema.columns WHERE table_name = 'regions' AND column_name = 'counts'), '0 of 1/0');

-- ---------------------------------------------------------------- ground only where it moved
-- the placement rows are the canon's a settle that moves no ground places nothing again: the Tower of London renamed
-- keeps its placement rows as they were; its pin moved, it is placed again
BEGIN;
SELECT t_place() AS r_tol \gset
SELECT t_say(t_cur(:r_tol), 'name', 'Tower of London');
SELECT t_say(t_cur(:r_tol), 'location', pt(-0.0759, 51.5081));
COMMIT;
SELECT string_agg(xmin::text, ',' ORDER BY region_id, cause) AS r_tol_x0 FROM place_canon WHERE place_id = :r_tol \gset
SELECT t_say(t_cur(:r_tol), 'name', 'HM Tower of London');
SELECT expect('regions-014 a rename settles the card and leaves the placement rows untouched', (SELECT name FROM places WHERE id = :r_tol) || '/' || (SELECT string_agg(xmin::text, ',' ORDER BY region_id, cause) FROM place_canon WHERE place_id = :r_tol), 'HM Tower of London/' || :'r_tol_x0');
SELECT t_say(t_cur(:r_tol), 'location', pt(-0.0761, 51.5080));
SELECT expect('regions-015 a moved pin is placed again, in the same regions', ((SELECT string_agg(xmin::text, ',' ORDER BY region_id, cause) FROM place_canon WHERE place_id = :r_tol) IS DISTINCT FROM :'r_tol_x0') || '/' || (SELECT string_agg(r.name, ',' ORDER BY r.name) FROM place_view_regions pr JOIN regions r ON r.id = pr.region_id WHERE pr.place_id = :r_tol AND r.world_view_id = :wv), 'true/London');

-- ---------------------------------------------------------------- every leaf has its country, under a point of view
-- It folds (on the dev database, 0 of 392, 198 divisions had a country), no unit holds a country. The mirror attributes
-- every one of its regions from the loader's statement of its GID_0 code, and a card names the country of the leaf its
-- ground lies in, under the point of view it is read under. GADM's names and GIDs, fixture boxes (the base fixture's
-- Senegal and the Gambia).
SELECT expect('regions-016 every region of the mirror below Senegal is SN, below the Gambia GM, under the gadm view',
  (SELECT string_agg(crr.name || ':' || (SELECT string_agg(c.key, ',') FROM region_countries(current_release(), crr.region_id, pov('gadm')) rc JOIN countries c ON c.id = rc.country_id), ',' ORDER BY cr.external_id)
     FROM canon_region_releases crr JOIN canon_regions cr ON cr.id = crr.region_id
    WHERE crr.release_id = current_release() AND cr.external_id IN ('mirror:SEN', 'mirror:SEN.1_1', 'mirror:GMB', 'mirror:GMB.1_1')),
  'Gambia:GM,Banjul:GM,Senegal:SN,Dakar:SN');
BEGIN;
SELECT t_place() AS r_goree \gset
SELECT t_say(t_cur(:r_goree), 'name', 'Island of Gorée');
SELECT t_say(t_cur(:r_goree), 'location', pt(-17.3981, 14.6672));
COMMIT;
SELECT expect('regions-017 the Island of Gorée is in SN, which the card names Senegal', t_countries(:r_goree) || '/' || (SELECT c.name FROM countries c WHERE c.key = 'SN'), 'SN/Senegal');
SELECT expect('regions-018 the mirror counts at GADM''s first level: Dakar holds both its départements, as one leaf', t_regions(:r_goree) || '/' || (SELECT count(*) FROM canon_region_bricks WHERE release_id = current_release() AND region_id = crid('mirror:SEN.1_1')), 'Dakar:point/2');

-- ---------------------------------------------------------------- a place with no ground is placed by its country
-- a source's country is a claim placement reads where there is no ground (#2135, ADR-0219): the country's Stage 1
-- regions under the release's own point of view. Two fixture views grouping the mirror's countries: a view of
-- countries, and a Nordic view that files Denmark and Sweden under Scandinavia. Both are deleted at the end of this
-- block, their ticks moved first.
INSERT INTO world_views (name, description) VALUES ('Nested countries (fixture)', 'regions made of the fixture divisions') RETURNING id AS n_wva \gset
INSERT INTO world_views (name, description) VALUES ('Nested Nordic (fixture)', 'one region holding Denmark and Sweden') RETURNING id AS n_wvb \gset
INSERT INTO regions (world_view_id, name) VALUES (:n_wva, 'Denmark (bricks)') RETURNING id AS n_dk \gset
INSERT INTO regions (world_view_id, name) VALUES (:n_wva, 'Sweden (bricks)') RETURNING id AS n_se \gset
INSERT INTO regions (world_view_id, name) VALUES (:n_wva, 'Region still to be made (fixture)') RETURNING id AS n_bare \gset
INSERT INTO regions (world_view_id, name) VALUES (:n_wvb, 'Scandinavia') RETURNING id AS n_scand \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES (:n_dk, 'mirror:DNK'), (:n_se, 'mirror:SWE'), (:n_scand, 'mirror:DNK'), (:n_scand, 'mirror:SWE');
-- a dish Wikidata knows only by its country (#2135)
BEGIN;
SELECT t_place() AS n_dish \gset
SELECT t_record(12, 'Q' || (7260000 + :n_dish), :n_dish) AS n_dish_rec \gset
SELECT t_say(:n_dish_rec, 'name', 'Smørrebrød');
SELECT t_say(:n_dish_rec, 'country', 'DK', skey => 'DK');
COMMIT;
SELECT expect('regions-019 a dish known only as Danish is in Denmark of the countries view and in Scandinavia of the Nordic one',
  t_countries(:n_dish) || '/'
  || (SELECT string_agg(r.name || ':' || pr.cause, ',' ORDER BY r.name) FROM place_view_regions pr JOIN regions r ON r.id = pr.region_id
       WHERE pr.place_id = :n_dish AND r.world_view_id IN (:n_wva, :n_wvb)),
  'DK/Denmark (bricks):source,Scandinavia:source');
-- Horns Rev, a reef in the North Sea off Blåvandshuk, an outline at sea that no division and no region holds (fixture
-- outline)
BEGIN;
SELECT t_place() AS n_reef \gset
SELECT t_record(12, 'Q' || (7260000 + :n_reef), :n_reef) AS n_reef_rec \gset
SELECT t_say(:n_reef_rec, 'name', 'Horns Rev');
SELECT t_say(:n_reef_rec, 'outline', ST_AsText(box(7.55, 55.45, 7.95, 55.60)));
SELECT t_say(:n_reef_rec, 'country', 'DK', skey => 'DK');
COMMIT;
SELECT expect('regions-020 an outline at sea no leaf holds is placed in the nearest held leaf, Jutland, in each view that holds it',
  (SELECT (outline IS NOT NULL) FROM places WHERE id = :n_reef) || '/' || t_countries(:n_reef) || '/'
  || (SELECT string_agg(r.name || ':' || pr.cause, ',' ORDER BY r.name) FROM place_view_regions pr JOIN regions r ON r.id = pr.region_id
       WHERE pr.place_id = :n_reef AND r.world_view_id IN (:n_wva, :n_wvb)),
  'true/DK/Denmark (bricks):nearest,Scandinavia:nearest');
-- a curator's placed_in on a region of one view is in every other view through regions_covering: the Marguerite Route,
-- a scenic route across Denmark with no ground of its own in the catalogue
INSERT INTO region_keys (region_id, world_view_id, label) VALUES (:n_dk, :n_wva, 'Denmark (bricks)') RETURNING id AS n_dk_key \gset
BEGIN;
SELECT t_place() AS n_route \gset
SELECT t_say(t_cur(:n_route), 'name', 'Marguerite Route');
SELECT t_say(t_cur(:n_route), 'placed_in', :n_dk_key::text, skey => 'denmark');
COMMIT;
SELECT expect('regions-021 a curator''s Denmark is Scandinavia in the Nordic view: placed in both, by the curator',
  (SELECT string_agg(r.name || ':' || pr.cause, ',' ORDER BY r.name) FROM place_view_regions pr JOIN regions r ON r.id = pr.region_id
    WHERE pr.place_id = :n_route AND r.world_view_id IN (:n_wva, :n_wvb)),
  'Denmark (bricks):curator,Scandinavia:curator');

-- the St. Stepanos Monastery on the Iranian bank of the Aras (fixture item) is in Iran, IR with its item Q794
BEGIN;
SELECT t_place() AS k_aras \gset
SELECT t_record(12, 'Q' || (7100000 + 22), :k_aras) AS k_aras_rec \gset
SELECT t_say(:k_aras_rec, 'name', 'St. Stepanos Monastery');
INSERT INTO claims (record_id, field, statement_key) VALUES (:k_aras_rec, 'country', 'IR') RETURNING id AS k_aras_c \gset
INSERT INTO claim_versions (claim_id, value_code, value_item, asserted_run_id) VALUES (:k_aras_c, 'IR', 'Q794', (SELECT max(id) FROM runs WHERE source_id = 12)) RETURNING id AS k_aras_v \gset
COMMIT;
SELECT expect('regions-022 a country is stored with its item', (SELECT value_code || '/' || value_item || '/' || status FROM claim_versions WHERE id = :k_aras_v), 'IR/Q794/accepted');

-- the 0.5 % rule of a brick is one function, read where an outline or a hand-drawn region stands on a leaf (its number
-- is's)
SELECT expect('regions-023 a brick counts from 0.5 % of its area', brick_allowance()::text, '0.005');

-- The part's views stand over the mirror's leaves; its travellers are fixture ids 8400-8499. Everything it makes but
-- its places and the bricks its drawings cut is removed at its end, its curator statements retracted first so nothing
-- is asked.
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000008401', 'traveller Wide (fixture)', 'user') RETURNING id AS w_trav \gset
-- a region write derives at its commit; no writer calls a derivation. Scandinavia over Denmark, then Sweden added to it
-- in a transaction of its own.
INSERT INTO world_views (name, description) VALUES ('Wide Nordic (fixture)', 'Scandinavia over Denmark and Sweden') RETURNING id AS w_nord \gset
INSERT INTO regions (world_view_id, name) VALUES (:w_nord, 'Scandinavia') RETURNING id AS w_scand \gset
INSERT INTO regions (world_view_id, name, parent_region_id) VALUES (:w_nord, 'Denmark', :w_scand) RETURNING id AS w_dk \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES (:w_dk, 'mirror:DNK');
BEGIN;
INSERT INTO regions (world_view_id, name, parent_region_id) VALUES (:w_nord, 'Sweden', :w_scand) RETURNING id AS w_se \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES (:w_se, 'mirror:SWE');
SELECT expect('regions-024 before its commit the write has marked its view and derived nothing',
  (SELECT count(*) FROM region_canon WHERE region_id = :w_se) || '/' || (SELECT count(*) > 0 FROM dirty_views WHERE txid = pg_current_xact_id() AND world_view_id = :w_nord),
  '0/true');
COMMIT;
SELECT expect('regions-025 at its commit Scandinavia holds the four leaves whole, with no call and no mark left',
  (SELECT string_agg(crr.name || ':' || rc.whole, ',' ORDER BY crr.name) FROM region_canon rc JOIN regions vg ON vg.id = rc.region_id JOIN world_views vw ON vw.id = vg.world_view_id
     JOIN canon_region_releases crr ON crr.region_id = rc.canon_region_id AND crr.release_id = vw.derived_release_id WHERE rc.region_id = :w_scand)
  || '/' || (SELECT count(*) FROM dirty_views WHERE world_view_id = :w_nord),
  'Jutland:true,Scania:true,Svealand:true,Zealand:true/0');
SELECT count(*) AS w_lack0 FROM view_regions_lacking_ground(:w_nord) \gset
SELECT w_outline(:w_nord);
SELECT expect('regions-026 the outline is the geometry computation''s (ADR-0122): the three regions lack one until it runs, and none after',
  :w_lack0 || '/' || (SELECT count(*) FROM view_regions_lacking_ground(:w_nord)), '3/0');
-- a leaf held whole is one row of region_canon and no brick
SELECT expect('regions-027 Scandinavia, Denmark and Sweden hold their leaves in region_canon and store no brick',
  (SELECT count(*) FROM region_bricks WHERE region_id IN (:w_scand, :w_dk, :w_se)) || '/' || (SELECT count(*) FROM region_canon WHERE region_id IN (:w_scand, :w_dk, :w_se)),
  '0/8');

-- Roskilde Cathedral hidden in Scandinavia is out of Scandinavia and of Denmark under it, and keeps its ground on the
-- canon, so a tick on it still counts Zealand
INSERT INTO region_keys (region_id, world_view_id, label) VALUES (:w_scand, :w_nord, 'Scandinavia') RETURNING id AS w_scand_key \gset
BEGIN;
SELECT t_place() AS w_roskilde \gset
SELECT t_say(t_cur(:w_roskilde), 'name', 'Roskilde Cathedral');
SELECT t_say(t_cur(:w_roskilde), 'location', pt(12.0803, 55.6426));
COMMIT;
SELECT expect('regions-028 before: Roskilde lists in Denmark and in Scandinavia by its point',
  (SELECT string_agg(r.name || ':' || pr.cause, ',' ORDER BY r.name) FROM place_view_regions pr JOIN regions r ON r.id = pr.region_id
    WHERE pr.place_id = :w_roskilde AND r.world_view_id = :w_nord), 'Denmark:point,Scandinavia:point');
SELECT t_say(t_cur(:w_roskilde), 'hidden_in', :w_scand_key::text, skey => 'scandinavia');
SELECT expect('regions-029 hidden in Scandinavia, it is in no pair of Scandinavia or of Denmark under it, and Denmark''s list leaves it out',
  coalesce((SELECT string_agg(r.name, ',') FROM place_view_regions pr JOIN regions r ON r.id = pr.region_id
             WHERE pr.place_id = :w_roskilde AND r.world_view_id = :w_nord), 'none')
  || '/' || (SELECT count(*) FROM t_region_places(:w_dk) WHERE place_id = :w_roskilde), 'none/0');
-- a hide on the canon: the fixture's Zealand box reaches over the Sound to Ven, Swedish since 1658, so a curator hides
-- Tycho Brahe's Uraniborg in the canon's Denmark, and places it in Scania. The hide is a list's, never the ground's:
-- the leaf a place lies on is the release's to draw (a release corrects Ven, a hide does not), and a tick counts there.
-- A placement does not move a pinned place either, so it lists in no Swedish region until a release draws Ven.
-- country_places reads the hiding as the canon's own lists do
SELECT t_canon_key('mirror:DNK') AS w_ck_dk \gset
SELECT t_canon_key('mirror:SWE.1_1') AS w_ck_scania \gset
BEGIN;
SELECT t_place() AS w_uraniborg \gset
SELECT t_say(t_cur(:w_uraniborg), 'name', 'Uraniborg');
SELECT t_say(t_cur(:w_uraniborg), 'location', pt(12.6969, 55.9081));
SELECT t_say(t_cur(:w_uraniborg), 'admission', 'admitted', 5);
COMMIT;
BEGIN;
SELECT t_say(t_cur(:w_uraniborg), 'hidden_in', :w_ck_dk::text, skey => 'dk');
SELECT t_say(t_cur(:w_uraniborg), 'placed_in', :w_ck_scania::text, skey => 'scania');
COMMIT;
INSERT INTO visits (user_id, place_id) VALUES (:w_trav, :w_uraniborg);
SELECT expect('regions-030 hidden in Denmark, Uraniborg keeps the leaf it lies on, the placement places a pinned place nowhere, and a tick on it still counts',
  t_regions(:w_uraniborg) || '/' || t_progress(:w_trav, 'DK'), 'Zealand:point/1 of 2');
SELECT expect('regions-031 country_places() reads the hiding, the ground left where it is: Uraniborg is out of Denmark''s list, and in no other',
  (SELECT count(*) FROM country_places('DK') WHERE place_id = :w_uraniborg) || '/' || coalesce((SELECT string_agg(cause, ',') FROM country_places('SE') WHERE place_id = :w_uraniborg), 'none')
  || '/' || (SELECT count(*) FROM place_canon WHERE place_id = :w_uraniborg AND region_id = crid('mirror:DNK.1_1') AND release_id = current_release()),
  '0/none/1');
SELECT expect('regions-032 the default view is the canon browsed as itself: t_canon_listing() leaves Uraniborg out of Denmark, and its placement lists it under no Sweden',
  (SELECT count(*) FROM t_canon_listing(ARRAY[crid('mirror:DNK')::int]) WHERE place_id = :w_uraniborg) || '/'
  || coalesce((SELECT string_agg(how, ',') FROM t_canon_listing(ARRAY[crid('mirror:SWE')::int]) WHERE place_id = :w_uraniborg), 'none'), '0/none');

-- the by-region list and the counts are the stored pair; a serial site lists where its parts lie, in a region that cuts
-- the leaf they lie in (the Medici Villas in a province view of Tuscany). Ostiense, the part of the Rome unit inside
-- the quarter, round San Paolo fuori le Mura, a part of the Historic Centre of Rome (UNESCO 91, component references
-- are fixtures)
SELECT coalesce((SELECT places FROM canon_region_counts() WHERE region_id = crid('mirror:ITA') AND kind_id = 1), 0) AS w_it_whs0 \gset
INSERT INTO world_views (name, description, kind) VALUES ('Wide quarters of Rome (fixture)', 'divisions below the Rome unit', 'division') RETURNING id AS w_vrome \gset
INSERT INTO own_geometries (key, sha256, shape, geom, publisher, licence)
VALUES ('world-ostiense', encode(sha256('world-ostiense fixture'::bytea), 'hex'), 'area', box(12.465, 41.845, 12.495, 41.870), 'fixture', 'fixture');
INSERT INTO regions (world_view_id, name) VALUES (:w_vrome, 'Ostiense') RETURNING id AS w_ostiense \gset
INSERT INTO region_members (region_id, provider_id, provider_key, cut_key, cut_sha256, custom_name)
SELECT :w_ostiense, 1, 'ITA.1_1', key, sha256, 'the Rome unit inside the quarter' FROM own_geometries WHERE key = 'world-ostiense';
BEGIN;
SELECT t_place() AS w_rome_site \gset
SELECT t_record(1, '91', :w_rome_site) AS w_rome_rec \gset
SELECT t_say(:w_rome_rec, 'name', 'Historic Centre of Rome, the Properties of the Holy See in that City Enjoying Extraterritorial Rights and San Paolo Fuori le Mura');
SELECT t_say(:w_rome_rec, 'listed', NULL, 1, '1980');
SELECT t_say(:w_rome_rec, 'location', pt(12.4833, 41.8955));
SELECT t_run(10) AS w_comp_run \gset
CREATE TEMP TABLE w_parts AS
SELECT s.*, t_place() AS place_id FROM (VALUES
    ('Historic Centre of Rome', 12.4833, 41.8955, '91-001'), ('Basilica of Saint Paul Outside the Walls', 12.4768, 41.8587, '91-002')) s(nm, lon, lat, ref);
ALTER TABLE w_parts ADD COLUMN rec int;
UPDATE w_parts SET rec = t_record(10, ref || '#1', place_id);
SELECT count(t_say(rec, 'name', nm)), count(t_say(rec, 'location', pt(lon, lat))), count(t_say(rec, 'component_ref', ref)),
       count(t_say(rec, 'part_of', :w_rome_site::text, skey => '91', rl => 'component'))
  FROM w_parts;
-- the basilica is a place of worship in its own right, admitted there; the site's centre is not one
SELECT t_say(t_cur(place_id), 'admission', 'admitted', 4) FROM w_parts WHERE ref = '91-002';
COMMIT;
SELECT place_id AS w_sanpaolo FROM w_parts WHERE ref = '91-002' \gset
SELECT expect('regions-033 Ostiense lists the basilica by its point and the site by its part, read from the stored pair alone',
  (SELECT string_agg(CASE x.place_id WHEN :w_rome_site THEN 'site' WHEN :w_sanpaolo THEN 'basilica' ELSE x.place_id::text END || ':' || x.how, ',' ORDER BY x.how)
     FROM t_region_places(:w_ostiense) x)
  || '/' || ((SELECT count(*) FROM t_region_places(:w_ostiense)) = (SELECT count(*) FROM place_view_regions WHERE region_id = :w_ostiense))::text,
  'site:part,basilica:point/true');
SELECT expect('regions-034 the tree counts the site where its part lies: one World Heritage Site in Ostiense',
  coalesce((SELECT string_agg(kind_id || ':' || places, ',' ORDER BY kind_id) FROM view_counts(:w_vrome) WHERE region_id = :w_ostiense AND kind_id = 1), 'none'), '1:1');
SELECT expect('regions-035 the canon lists the site in the Rome leaf by its parts, and its count of Italy''s World Heritage Sites grows by one',
  (SELECT string_agg(DISTINCT how, ',') FROM t_canon_listing(ARRAY[crid('mirror:ITA.1_1')::int]) WHERE place_id = :w_rome_site)
  || '/' || ((SELECT places FROM canon_region_counts() WHERE region_id = crid('mirror:ITA') AND kind_id = 1) - :w_it_whs0), 'part/1');

-- a drawn region stands on a leaf when 0.5 % of the leaf lies inside it or 0.5 % of it on the leaf, and always holds
-- its bricks. The City of London is 2.9 km², 0.1 % of the fixture's London leaf; the Tower of London's precinct, about
-- 0.13 km²; the Dogger Bank lies at sea, on no leaf.
INSERT INTO world_views (name, description) VALUES ('World London drawn (fixture)', 'regions drawn by hand') RETURNING id AS w_vlon \gset
SELECT w_draw(:w_vlon, 'City of London (drawn)', box(-0.1135, 51.5100, -0.0760, 51.5200)) AS w_city \gset
SELECT w_draw(:w_vlon, 'Tower of London precinct (drawn)', box(-0.0795, 51.5070, -0.0725, 51.5095)) AS w_tower \gset
SELECT w_draw(:w_vlon, 'Dogger Bank (drawn)', box(2.0, 54.3, 3.2, 55.3)) AS w_dogger \gset
BEGIN;
SELECT t_place() AS w_stpauls \gset
SELECT t_say(t_cur(:w_stpauls), 'name', 'St Paul''s Cathedral');
SELECT t_say(t_cur(:w_stpauls), 'location', pt(-0.0984, 51.5138));
-- a list holds the places offered in a kind: the curator admits each fixture place a list is to show
SELECT t_say(t_cur(:w_stpauls), 'admission', 'admitted', 4);
SELECT t_say(t_cur(:r_tol), 'admission', 'admitted', 6);
COMMIT;
SELECT w_outline(:w_vlon);
SELECT expect('regions-036 the City of London stands on the London leaf: its bricks, the leaf in part, St Paul''s by its point',
  round(geo_area_km2(box(-0.1135, 51.5100, -0.0760, 51.5200))::numeric, 1) || '/' || (SELECT count(*) > 0 FROM region_bricks WHERE region_id = :w_city)
  || '/' || (SELECT string_agg(crr.name || ':' || rc.whole, ',') FROM region_canon rc JOIN regions vg ON vg.id = rc.region_id JOIN world_views vw ON vw.id = vg.world_view_id JOIN canon_region_releases crr ON crr.region_id = rc.canon_region_id AND crr.release_id = vw.derived_release_id WHERE rc.region_id = :w_city)
  || '/' || coalesce((SELECT string_agg(how, ',') FROM t_region_places(:w_city) WHERE place_id = :w_stpauls), 'none'),
  '2.9/true/London:false/point');
SELECT expect('regions-037 the precinct lists the Tower of London, and not St Paul''s',
  coalesce((SELECT string_agg(how, ',') FROM t_region_places(:w_tower) WHERE place_id = :r_tol), 'none') || '/' || (SELECT count(*) FROM t_region_places(:w_tower) WHERE place_id = :w_stpauls),
  'point/0');
-- the Dogger Bank, drawn at sea on no leaf, holds its drawing as ground (ADR-0224 d1: a region drawn at sea is a
-- region); a region named with no member holds none
INSERT INTO regions (world_view_id, name) VALUES (:w_vlon, 'Doggerland (named, no member)') RETURNING id AS w_doggerland \gset
SELECT expect('regions-038 the Dogger Bank holds its drawing as ground; a region named with no member is the one the view names lacking',
  region_has_ground(:w_dogger)::text || '/' || region_has_ground(:w_doggerland)::text
  || '/' || (SELECT string_agg(r.name, ',') FROM view_regions_lacking_ground(:w_vlon) x(id) JOIN regions r ON r.id = x.id),
  'true/false/Doggerland (named, no member)');
SELECT expect_error('regions-039 a tick on a region that holds no ground is refused', format('INSERT INTO visits (user_id, region_key_id) VALUES (%s, t_view_key(%s))', :w_trav, :w_doggerland), '23514');
-- the brick rule (ADR-0225 d32): a gap of 0.5 % of a brick counts as held. Dublin drawn 0.3 % short of the leaf's east
-- edge is held whole and stores no brick; drawn 1.2 % short, it holds the leaf in part
SELECT w_draw(:w_vlon, 'Dublin to the shore (drawn)', box(-6.45, 53.22, -6.0413, 53.45)) AS w_dub_whole \gset
SELECT w_draw(:w_vlon, 'Dublin short of the shore (drawn)', box(-6.45, 53.22, -6.045, 53.45)) AS w_dub_part \gset
SELECT expect('regions-040 a gap under brick_allowance() counts as held; a wider one does not',
  (SELECT rc.whole || ':' || (SELECT count(*) FROM region_bricks rb WHERE rb.region_id = :w_dub_whole) FROM region_canon rc WHERE rc.region_id = :w_dub_whole AND rc.canon_region_id = crid('mirror:IRL.1_1'))
  || '/' || (SELECT rc.whole || ':' || ((SELECT count(*) FROM region_bricks rb WHERE rb.region_id = :w_dub_part) > 0) FROM region_canon rc WHERE rc.region_id = :w_dub_part AND rc.canon_region_id = crid('mirror:IRL.1_1')),
  'true:0/false:true');
SELECT expect('regions-041 a region''s outline is derived, never an input a flag selects', (SELECT count(*) FROM information_schema.columns WHERE table_name = 'regions' AND column_name = 'is_custom_boundary')::text, '0');

-- the by-region list reads what the placement writes (ADR-0207 d1, ADR-0197 d2): the share of a line each brick a
-- region holds (place_places), and the listing of the release's rows. A fixture road clips the City's north-east corner
-- for 0.7 % of its length; another runs across the City.
BEGIN;
SELECT t_place() AS w_clip \gset
SELECT t_say(t_cur(:w_clip), 'name', 'a fixture road clipping the City''s north-east corner');
SELECT t_say(t_cur(:w_clip), 'line', 'LINESTRING(-0.1690 51.5659, 0.0110 51.4759)');
SELECT t_place() AS w_across \gset
SELECT t_say(t_cur(:w_across), 'name', 'a fixture road across the City');
SELECT t_say(t_cur(:w_across), 'line', 'LINESTRING(-0.1100 51.5150, -0.0800 51.5150)');
SELECT t_say(t_cur(:w_clip), 'admission', 'admitted', 9), t_say(t_cur(:w_across), 'admission', 'admitted', 9);
COMMIT;
SELECT expect('regions-042 a road the City holds 0.7 % of is not one of its places once its share is read; one it holds whole is',
  (SELECT round(sum(pb.share)::numeric, 3) FROM place_bricks pb JOIN region_bricks rb ON rb.brick_id = pb.brick_id AND rb.region_id = :w_city WHERE pb.place_id = :w_clip)
  || '/' || coalesce((SELECT string_agg(how, ',') FROM t_region_places(:w_city) WHERE place_id = :w_clip), 'none')
  || '/' || coalesce((SELECT string_agg(how, ',') FROM t_region_places(:w_city) WHERE place_id = :w_across), 'none'),
  '0.007/none/line');
-- Frederiksborg Castle at Hillerød, in Zealand, which the Nordic view's Denmark holds whole: its row of the release
-- marked an arrival's unread ground (fallback) lists it for curators only
BEGIN;
SELECT t_place() AS w_hillerod \gset
SELECT t_say(t_cur(:w_hillerod), 'name', 'Frederiksborg Castle');
SELECT t_say(t_cur(:w_hillerod), 'location', pt(12.3008, 55.9341));
SELECT t_say(t_cur(:w_hillerod), 'admission', 'admitted', 2);
COMMIT;
SELECT (SELECT listing FROM place_view_regions WHERE place_id = :w_hillerod AND region_id = :w_dk) || '/' || (SELECT count(*) FROM t_region_places(:w_dk) WHERE place_id = :w_hillerod) AS w_hil0 \gset
SET ROLE tyr_settle;
UPDATE place_canon SET listing = 'fallback' WHERE place_id = :w_hillerod AND release_id = current_release();
RESET ROLE;
SELECT derive_view_pairs(ARRAY[:w_hillerod]) > 0;
SELECT expect('regions-043 readers read offered rows only: the castle, waiting, is a curator''s pair in Denmark and on no reader''s list',
  :'w_hil0' || '|' || (SELECT listing FROM place_view_regions WHERE place_id = :w_hillerod AND region_id = :w_dk)
  || '/' || (SELECT count(*) FROM t_region_places(:w_dk) WHERE place_id = :w_hillerod)
  || '/' || (SELECT count(*) FROM country_places('DK') WHERE place_id = :w_hillerod)
  || '/' || (SELECT count(*) FROM t_canon_listing(ARRAY[crid('mirror:DNK')::int]) WHERE place_id = :w_hillerod),
  'offered/1|fallback/0/0/0');

-- a placement needs ground; one on a grouping lists in every view holding its ground; a merge re-points it
INSERT INTO region_keys (region_id, world_view_id, label) VALUES (:w_dogger, :w_vlon, 'Dogger Bank') RETURNING id AS w_dogger_key \gset
SELECT t_place() AS w_windfarm \gset
SELECT t_say(t_cur(:w_windfarm), 'name', 'Dogger Bank Wind Farm');
-- the Dogger Bank's drawing is its ground, so the wind farm is placed on it; a region named with no member is still
-- refused
INSERT INTO region_keys (region_id, world_view_id, label) VALUES (:w_doggerland, :w_vlon, 'Doggerland') RETURNING id AS w_doggerland_key \gset
SELECT t_say(t_cur(:w_windfarm), 'placed_in', :w_dogger_key::text, skey => 'dogger');
SELECT expect('regions-044 a curator''s placement on the Dogger Bank, drawn at sea, is taken, and the wind farm lists there',
  coalesce((SELECT string_agg(r.name || ':' || pr.cause, ',') FROM place_view_regions pr JOIN regions r ON r.id = pr.region_id WHERE pr.place_id = :w_windfarm AND r.world_view_id = :w_vlon), 'none'),
  'Dogger Bank (drawn):curator');
SELECT expect_error('regions-045 a curator''s placement on a region with no ground is refused at the statement',
  format('SELECT t_say(%s, %L, %L, skey => %L)', t_cur(:w_windfarm), 'placed_in', :w_doggerland_key, 'doggerland'), '23514');
DELETE FROM regions WHERE id = :w_doggerland;
INSERT INTO world_views (name, description) VALUES ('World historical regions (fixture)', 'the Balkans') RETURNING id AS w_vhist \gset
INSERT INTO world_views (name, description) VALUES ('World continents (fixture)', 'Europe, and Serbia beside it') RETURNING id AS w_vcont \gset
INSERT INTO regions (world_view_id, name) VALUES (:w_vhist, 'Balkans (World)') RETURNING id AS w_balkans \gset
INSERT INTO regions (world_view_id, name) VALUES (:w_vcont, 'Europe (World)') RETURNING id AS w_europe \gset
INSERT INTO regions (world_view_id, name) VALUES (:w_vcont, 'Serbia (World)') RETURNING id AS w_serbia \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES
  (:w_balkans, 'mirror:SRB'), (:w_balkans, 'mirror:XKO'), (:w_balkans, 'mirror:ALB'), (:w_balkans, 'mirror:MKD'),
  (:w_europe, 'mirror:SRB'), (:w_europe, 'mirror:XKO'), (:w_europe, 'mirror:ALB'), (:w_europe, 'mirror:MKD'), (:w_europe, 'mirror:DNK'),
  (:w_serbia, 'mirror:SRB');
INSERT INTO region_keys (region_id, world_view_id, label) VALUES (:w_balkans, :w_vhist, 'Balkans (World)') RETURNING id AS w_balkans_key \gset
BEGIN;
SELECT t_place() AS w_burek \gset
SELECT t_say(t_cur(:w_burek), 'name', 'Burek');
SELECT t_say(t_cur(:w_burek), 'placed_in', :w_balkans_key::text, skey => 'balkans');
COMMIT;
SELECT expect('regions-046 burek, placed in the Balkans of a view of historical regions, lists in the Europe of another view, not in its Serbia',
  (SELECT string_agg(r.name || ':' || pr.cause, ',' ORDER BY r.name) FROM place_view_regions pr JOIN regions r ON r.id = pr.region_id
    WHERE pr.place_id = :w_burek AND r.world_view_id IN (:w_vhist, :w_vcont)), 'Balkans (World):curator,Europe (World):curator');
-- on 1 January 1997 Kristianstad County and Malmöhus County became Skåne County: the editor merges the one into the
-- other, recording the change before it deletes the merged region, and renames the survivor
INSERT INTO world_views (name, description) VALUES ('World Swedish counties 1996 (fixture)', 'the counties of Scania before 1997, drawn') RETURNING id AS w_vcty \gset
SELECT w_draw(:w_vcty, 'Malmöhus County (drawn)', box(12.85, 55.3, 13.75, 56.3)) AS w_malmohus \gset
SELECT w_draw(:w_vcty, 'Kristianstad County (drawn)', box(13.75, 55.3, 14.6, 56.5)) AS w_kristianstad \gset
INSERT INTO region_keys (region_id, world_view_id, label) VALUES (:w_kristianstad, :w_vcty, 'Kristianstad County') RETURNING id AS w_kr_key \gset
BEGIN;
SELECT t_place() AS w_kivik \gset
SELECT t_say(t_cur(:w_kivik), 'name', 'Kiviks marknad');
SELECT t_say(t_cur(:w_kivik), 'placed_in', :w_kr_key::text, skey => 'kristianstad') AS w_kivik_v \gset
COMMIT;
BEGIN;
INSERT INTO region_changes (world_view_id, region_id, region_name, kind, act, successor_region_id)
VALUES (:w_vcty, :w_kristianstad, 'Kristianstad County (drawn)', 'redrawn', 'merged', :w_malmohus);
UPDATE region_members SET region_id = :w_malmohus WHERE region_id = :w_kristianstad;
DELETE FROM regions WHERE id = :w_kristianstad;
UPDATE regions SET name = 'Skåne County (drawn)' WHERE id = :w_malmohus;
COMMIT;
SELECT expect('regions-047 a merge onto a county with other bricks keeps the change on the merged region''s key: Kiviks marknad lists nowhere, and a curator is asked, offered Skåne County (ADR-0219 d7)',
  coalesce((SELECT (region_id = :w_malmohus)::text FROM region_keys WHERE id = :w_kr_key), 'null')
  || '/' || coalesce((SELECT string_agg(r.name || ':' || pr.cause, ',') FROM place_view_regions pr JOIN regions r ON r.id = pr.region_id WHERE pr.place_id = :w_kivik AND r.world_view_id = :w_vcty), 'none')
  || '/' || coalesce((SELECT string_agg(ask, ',') FROM queue WHERE version_id = :w_kivik_v), 'nothing asked')
  || '/' || coalesce((SELECT string_agg(r.name, ',') FROM region_gone_offers(:w_kr_key) o JOIN regions r ON r.id = o.region_id), 'nothing offered'),
  'null/none/region_gone/Skåne County (drawn)');

-- one member per ground and period, and the unit key has its index
SELECT expect_error('regions-048 Ukraine named twice in Europe is refused', format('INSERT INTO region_members (region_id, canon_external_id) VALUES (%s, %L), (%s, %L)', :w_europe, 'mirror:UKR', :w_europe, 'mirror:UKR'), '23P01');
SELECT expect('regions-049 the unit foreign key has its own index', (SELECT count(*) FROM pg_indexes WHERE tablename = 'region_members' AND indexname = 'idx_region_members_unit')::text, '1');

-- a member's dates are EDTF, read on the day; the daily job marks the region on the day a bound passes. The European
-- Union's members, the United Kingdom's last day in it 31 January 2020
INSERT INTO world_views (name, description) VALUES ('World European Union (fixture)', 'the Union''s members over time') RETURNING id AS w_veu \gset
INSERT INTO regions (world_view_id, name) VALUES (:w_veu, 'European Union (World)') RETURNING id AS w_eu \gset
INSERT INTO region_members (region_id, canon_external_id, valid_from, valid_until) VALUES
  (:w_eu, 'mirror:ITA', '1958-01-01', NULL), (:w_eu, 'mirror:DNK', '1973-01-01', NULL), (:w_eu, 'mirror:IRL', '1973-01-01', NULL),
  (:w_eu, 'mirror:GBR', '1973-01-01', '2020-01-31'), (:w_eu, 'mirror:SWE', '1995-01-01', NULL), (:w_eu, 'mirror:FIN', '1995-01-01', NULL),
  (:w_eu, 'mirror:EST', '2004-05-01', NULL);
SELECT expect('regions-050 today the Union holds Zealand and Tartu, and not London or England',
  (SELECT string_agg(crr.name, ',' ORDER BY crr.name) FROM region_canon rc JOIN regions vg ON vg.id = rc.region_id JOIN world_views vw ON vw.id = vg.world_view_id JOIN canon_region_releases crr ON crr.region_id = rc.canon_region_id AND crr.release_id = vw.derived_release_id
    WHERE rc.region_id = :w_eu AND crr.name IN ('London', 'England', 'Zealand', 'Tartu')), 'Tartu,Zealand');
BEGIN;
SELECT mark_bounds_passed(d('2020-01-31'), d('2020-02-01')) >= 1;
SELECT count(*) AS w_m1 FROM dirty_views WHERE txid = pg_current_xact_id() AND region_id = :w_eu \gset
COMMIT;
BEGIN;
SELECT mark_bounds_passed(d('2004-04-30'), d('2004-05-01')) >= 1;
SELECT count(*) AS w_m2 FROM dirty_views WHERE txid = pg_current_xact_id() AND region_id = :w_eu \gset
COMMIT;
BEGIN;
SELECT mark_bounds_passed(d('2024-06-01'), d('2024-06-02')) >= 0;
SELECT count(*) AS w_m3 FROM dirty_views WHERE txid = pg_current_xact_id() AND region_id = :w_eu \gset
COMMIT;
SELECT expect('regions-051 the daily job marks the Union when the UK''s last day passes and on Estonia''s first, and not on a day no bound falls',
  :w_m1 || '/' || :w_m2 || '/' || :w_m3, '1/1/0');
INSERT INTO regions (world_view_id, name) VALUES (:w_vcont, 'Kosovo (World)') RETURNING id AS w_kosovo \gset
INSERT INTO region_members (region_id, canon_external_id, valid_from) VALUES (:w_kosovo, 'mirror:XKO', '2008-02-17');
SELECT expect('regions-052 a member is dated once, in EDTF: Kosovo from 2008-02-17, its days derived from the date',
  (SELECT valid_from || '/' || day_label(lower(valid)) || '/' || upper_inf(valid) FROM region_members WHERE region_id = :w_kosovo)
  || '/' || (SELECT string_agg(column_name, ',' ORDER BY column_name) FROM information_schema.columns WHERE table_name = 'region_members' AND column_name LIKE 'valid%'),
  '2008-02-17/2008-02-17/true/valid,valid_from,valid_until');
SELECT expect_error('regions-053 a date in another form is refused', format('INSERT INTO region_members (region_id, canon_external_id, valid_from) VALUES (%s, %L, %L)', :w_kosovo, 'mirror:ALB', '17.02.2008'), '23514');

-- a gap and a match suggestion name their unit by its provider key. An import of the Danish islands matched Zealand;
-- Jutland, a peninsula, is out of its scope and dismissed
INSERT INTO world_views (name, description, source_type) VALUES ('World Danish islands (fixture)', 'an import that matched Zealand', 'imported') RETURNING id AS w_vimp \gset
INSERT INTO regions (world_view_id, name) VALUES (:w_vimp, 'Zealand (imported)') RETURNING id AS w_imp_z \gset
INSERT INTO region_members (region_id, provider_id, provider_key) VALUES (:w_imp_z, 1, 'DNK.1_1');
SELECT expect('regions-054 the view''s gaps are named by provider key: Jutland is open',
  coalesce((SELECT string_agg(provider_key || ':' || dismissed, ',') FROM view_coverage_gaps(:w_vimp) WHERE provider_key LIKE 'DNK%'), 'none'), 'DNK.2_1:false');
INSERT INTO view_dismissed_gaps (world_view_id, provider_id, provider_key, dismissed_by) VALUES (:w_vimp, 1, 'DNK.2_1', 1);
SELECT expect('regions-055 dismissed, it reads so, and no column holds internal division ids',
  (SELECT string_agg(provider_key || ':' || dismissed, ',') FROM view_coverage_gaps(:w_vimp) WHERE provider_key LIKE 'DNK%')
  || '/' || (SELECT count(*) FROM information_schema.columns WHERE table_name = 'world_views' AND column_name = 'dismissed_coverage_ids'), 'DNK.2_1:true/0');
SELECT expect_error('regions-056 a match suggestion names a unit an edition has', format('INSERT INTO region_match_suggestions (region_id, provider_id, provider_key, name) VALUES (%s, 1, %L, %L)', :w_imp_z, 'DNK.9_9', 'Nowhere'), '23503');
INSERT INTO region_match_suggestions (region_id, provider_id, provider_key, name, path, score) VALUES (:w_imp_z, 1, 'DNK.1_1', 'Zealand', 'Denmark > Zealand', 90);
SELECT expect('regions-057 it names the unit by its provider key, never a division id',
  (SELECT provider_key FROM region_match_suggestions WHERE region_id = :w_imp_z)
  || '/' || (SELECT count(*) FROM information_schema.columns WHERE table_name = 'region_match_suggestions' AND column_name LIKE '%division_id'), 'DNK.1_1/0');

-- an adaptation names its credit; a traveller's own view goes with the account
SELECT expect_error('regions-058 a view adapted from a source it does not credit is refused',
  format('INSERT INTO world_views (name, source_type, source_adapted) VALUES (%L, %L, true)', 'World Wikivoyage regrouped (fixture)', 'wikivoyage'), '23514');
INSERT INTO world_views (name, source_type, source_credit, source_licence, source_adapted)
VALUES ('World Wikivoyage regrouped (fixture)', 'wikivoyage', 'Wikivoyage contributors', 'CC BY-SA 4.0', true) RETURNING id AS w_vwv \gset
SELECT expect('regions-059 a credited view says it is adapted', (SELECT source_adapted || '/' || source_credit || '/' || source_licence FROM world_views WHERE id = :w_vwv), 'true/Wikivoyage contributors/CC BY-SA 4.0');
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000008402', 'traveller Wide with a list (fixture)', 'user') RETURNING id AS w_owner \gset
INSERT INTO world_views (name, kind, owner_user_id) VALUES ('World my Sound trips (fixture)', 'traveller', :w_owner) RETURNING id AS w_vown \gset
INSERT INTO regions (world_view_id, name) VALUES (:w_vown, 'The Sound (mine)') RETURNING id AS w_own_r \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES (:w_own_r, 'mirror:DNK.1_1'), (:w_own_r, 'mirror:SWE.1_1');
SELECT expect_error('regions-060 a traveller''s own view names its traveller', format('INSERT INTO world_views (name, kind) VALUES (%L, %L)', 'World nobody''s list', 'traveller'), '23514');
DELETE FROM users WHERE id = :w_owner;
SELECT expect('regions-061 erasing the account erases the traveller''s view and its regions',
  (SELECT count(*) FROM world_views WHERE id = :w_vown) || '/' || (SELECT count(*) FROM regions WHERE id = :w_own_r), '0/0');

-- transition tooling is no schema; the view tables' keys are identities; no column main lacks
SELECT expect('regions-062 no reconciliation table', (SELECT count(*) FROM information_schema.tables WHERE table_name LIKE 'reconciliation%')::text, '0');
SELECT expect('regions-063 no key of any table is a SERIAL: the view tables'', and the kept account and admin tables'' (users, curator_assignments)',
  coalesce((SELECT string_agg(table_name || '.' || column_name, ',' ORDER BY table_name) FROM information_schema.columns
             WHERE table_schema = 'public' AND column_default LIKE 'nextval%'), 'none'), 'none');
SELECT expect('regions-064 a subdivision group has no description', (SELECT count(*) FROM information_schema.columns WHERE table_name = 'region_subdivision_groups' AND column_name = 'description')::text, '0');

-- a view is public only when every open region has ground and an outline (ADR-0224 d7, #2631); a public view that loses
-- a region's ground names it, read from the ground itself, and its lost outline waits in the queue. a region drawn at
-- sea holds its drawing as ground, so the region refused is one named with no member
BEGIN;
INSERT INTO world_views (name, description) VALUES ('World publish probe (fixture)', 'Denmark, a region drawn at sea and one named only') RETURNING id AS w_pub \gset
INSERT INTO regions (world_view_id, name) VALUES (:w_pub, 'Denmark (publish probe)') RETURNING id AS w_pub_dk \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES (:w_pub_dk, 'mirror:DNK');
SELECT w_draw(:w_pub, 'Dogger Bank (publish probe)', box(2.0, 54.2, 3.0, 55.6)) AS w_pub_sea \gset
INSERT INTO regions (world_view_id, name) VALUES (:w_pub, 'Doggerland (publish probe)') RETURNING id AS w_pub_none \gset
COMMIT;
SELECT w_outline(:w_pub);
SELECT expect_error('regions-065 a view with a region named with no member, holding no ground, is not published', format('UPDATE world_views SET is_public = true WHERE id = %s', :w_pub), '23514');
SELECT expect('regions-066 the region it names is the one named only, not the one drawn at sea', (SELECT string_agg(x::text, ',') FROM view_regions_lacking_ground(:w_pub) x), :'w_pub_none');
DELETE FROM regions WHERE id = :w_pub_none;
UPDATE world_views SET is_public = true WHERE id = :w_pub;
SELECT expect('regions-067 once every open region has ground and an outline, the view is public with nothing missing',
  (SELECT is_public || '/' || (SELECT count(*) FROM view_regions_lacking_ground(:w_pub)) FROM world_views WHERE id = :w_pub), 'true/0');
DELETE FROM region_members WHERE region_id = :w_pub_dk;
SELECT expect('regions-068 a public view whose region loses its ground names it, and its outline, cleared at the commit that lost it, waits for an admin''s computation, none queued for it (ADR-0122 d4)',
  (SELECT string_agg(x::text, ',') FROM view_regions_lacking_ground(:w_pub) x) || '/' || (SELECT geom IS NULL FROM regions WHERE id = :w_pub_dk)
  || '/' || (SELECT count(*) FROM geometry_computations WHERE world_view_id = :w_pub AND status = 'queued'), :'w_pub_dk' || '/true/0');
UPDATE world_views SET is_public = false WHERE id = :w_pub;
SELECT expect('regions-069 what is missing is read, never stored: no column of the view counts it',
  (SELECT count(*) FROM information_schema.columns WHERE table_name = 'world_views' AND column_name LIKE 'ground_missing%')::text, '0');
DELETE FROM world_views WHERE id = :w_pub;

-- one live provider's mirror (ADR-0225 d33): a mirror of the provider's next edition, made before the first release,
-- replaces the live one as its state is written, so readers read one mirror and never rank two. Denmark mirrored again,
-- as the loader writes the next edition's mirror (fixture release 956), rolled back
BEGIN;
SELECT id AS w_mirror_live FROM canon_releases WHERE kind = 'provisional' AND state = 'live' \gset
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (956, 'Denmark mirrored again (fixture, 956)', 'provisional', '2026-07-16', pov('gadm'));
INSERT INTO canon_release_editions (release_id, provider_id, pin, left_out)
SELECT 956, 1, md5('4.1'), ARRAY(SELECT d.provider_key::text FROM administrative_divisions d
                                         WHERE d.provider_id = 1 AND d.parent_id IS NULL AND d.provider_key <> 'DNK' ORDER BY 1);
INSERT INTO attributions (release_id, pov_id, region_id, country_id) VALUES (956, pov('gadm'), crid('mirror:DNK'), ccid('DK'));
SELECT mirror_provider(956::smallint) > 0, derive_release(956::smallint) > 0, build_canon_shapes(956::smallint) > 0;
UPDATE canon_releases SET state = 'live' WHERE id = 956;
SET CONSTRAINTS release_goes_live IMMEDIATE;
SELECT expect('regions-568 a mirror of the provider''s next edition, made before the first release, withdraws the live mirror as it goes live: one mirror is live, and today''s reader reads it with no second one to rank',
  (SELECT state FROM canon_releases WHERE id = :w_mirror_live) || '/' || (SELECT state FROM canon_releases WHERE id = 956)
  || '/' || (SELECT count(*) FROM releases_on() o JOIN canon_releases r ON r.id = o.release_id WHERE r.kind = 'provisional')
  || '/' || (current_release() = 956),
  'withdrawn/live/1/true');
SET LOCAL session_replication_role = replica;
SELECT expect_error('regions-569 a second live mirror is refused by the key itself, whatever wrote it: with no trigger running, the withdrawn mirror written live again',
  format('UPDATE canon_releases SET state = ''live'' WHERE id = %s', :w_mirror_live), '23505');
SET LOCAL session_replication_role = origin;
ROLLBACK;

-- ---------------------------------------------------------------- a release and a curator's write at once
-- Every writer of a place's derived rows takes one order of locks (lock_space()): a release's derivation and the
-- views' hold the placement alone, a settle shares it before it locks its places and their crowded kinds. Six towers of
-- Copenhagen (fixture records of Towers with their real coordinates, each refused below the kind's line, so no list
-- counts them), in three pairs a curator answers "unrelated" from a second session while a third derives a release or
-- publishes one: Denmark mirrored again, as the loader writes the next edition's mirror, staged and derived, then
-- published and rolled back. The answer waits for the release's commit and then stands; the release goes live
-- without a deadlock, and waits for an answer already settling.
SELECT NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'dblink') AS cw_dblink_new \gset
CREATE SCHEMA IF NOT EXISTS cw_dblink;
CREATE EXTENSION IF NOT EXISTS dblink SCHEMA cw_dblink;
SELECT current_setting('search_path') AS cw_path \gset
SELECT set_config('search_path', :'cw_path' || ', ' || (SELECT extnamespace::regnamespace::text FROM pg_extension WHERE extname = 'dblink'), false) IS NOT NULL;
-- test-only: a session of this database named for its connection, on the suite's day
CREATE OR REPLACE FUNCTION cw_open(conn text, day text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM dblink_connect(conn, format('dbname=%s user=%s application_name=%s', current_database(), session_user, conn));
  RETURN dblink_exec(conn, format('SET tyr.today = %L', day));
END $$;
-- test-only: what the session named waits on, once it waits on a lock (polled for up to 10 s), else none
CREATE OR REPLACE FUNCTION cw_wait(conn text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  w text;
BEGIN
  FOR i IN 1..200 LOOP
    PERFORM pg_stat_clear_snapshot();
    SELECT a.wait_event_type INTO w FROM pg_stat_activity a
     WHERE a.application_name = conn AND a.datname = current_database() AND a.wait_event_type = 'Lock';
    EXIT WHEN w IS NOT NULL;
    PERFORM pg_sleep(0.05);
  END LOOP;
  RETURN coalesce(w, 'none');
END $$;
-- test-only: the end of the statement sent on a connection (waited for up to 60 s): ok, or the first line of its error
CREATE OR REPLACE FUNCTION cw_end(conn text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  e text;
BEGIN
  FOR i IN 1..1200 LOOP
    EXIT WHEN dblink_is_busy(conn) = 0;
    PERFORM pg_sleep(0.05);
  END LOOP;
  PERFORM * FROM dblink_get_result(conn, false) AS t(status text);
  e := dblink_error_message(conn);
  PERFORM * FROM dblink_get_result(conn, false) AS t(status text);
  RETURN CASE WHEN e IS NULL OR e = 'OK' THEN 'ok' ELSE split_part(e, E'\n', 1) END;
END $$;
SELECT current_release() AS cw_live \gset
BEGIN;
SELECT t_run(7) IS NOT NULL;
CREATE TEMP TABLE cw_towers AS SELECT t.*, t_place(t.id) AS place FROM (VALUES
    (94001, 'Rundetårn', 12.5757, 55.6814), (94002, 'Copenhagen City Hall tower', 12.5690, 55.6758),
    (94003, 'Christiansborg Palace tower', 12.5800, 55.6762), (94004, 'Spire of the Church of Our Saviour', 12.5940, 55.6727),
    (94005, 'Tower of St. Nicholas Church', 12.5810, 55.6787), (94006, 'Spire of Børsen', 12.5822, 55.6755)) t(id, nm, lon, lat);
ALTER TABLE cw_towers ADD COLUMN rec int;
UPDATE cw_towers SET rec = t_record(7, 'Q' || (9400000 + id), id);
SELECT count(t_say(rec, 'name', nm)), count(t_say(rec, 'location', pt(lon, lat))), count(t_say(rec, 'admission', 'refused', 7, rsn => 'below-the-line'))
  FROM cw_towers;
COMMIT;
BEGIN;
SELECT count(*) FROM (SELECT t_arrive(rec, 'accepted') FROM cw_towers) x;
COMMIT;
INSERT INTO questions (ask, place_id, other_place_id, basis, opener)
VALUES ('pair', 94001, 94002, 'near', 'pass'), ('pair', 94003, 94004, 'near', 'pass'), ('pair', 94005, 94006, 'near', 'pass');
SELECT id AS cw_q1 FROM questions WHERE ask = 'pair' AND place_id = 94001 \gset
SELECT id AS cw_q2 FROM questions WHERE ask = 'pair' AND place_id = 94003 \gset
SELECT id AS cw_q3 FROM questions WHERE ask = 'pair' AND place_id = 94005 \gset
SELECT max(id) + 1 AS cw_rel FROM canon_releases \gset
SELECT expect('regions-581 the six towers list in the Test view''s Zealand, which holds their leaf, and are offered in no kind',
  (SELECT count(*) FROM place_view_regions WHERE place_id BETWEEN 94001 AND 94006 AND region_id = :zealand) || '/'
  || (SELECT count(*) FROM memberships WHERE place_id BETWEEN 94001 AND 94006 AND offered_days @> today_day()), '6/0');
SELECT cw_open('cw_rel', :'today'), cw_open('cw_cur', :'today');
-- the release is derived in its own session and holds its commit while the curator answers the first pair
SELECT dblink_exec('cw_rel', 'BEGIN');
SELECT dblink_exec('cw_rel', format('INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (%s, %L, %L, %L, pov(%L))',
                                    :cw_rel, 'Denmark mirrored, two writers (fixture)', 'provisional', '2026-07-16', 'gadm'));
SELECT dblink_exec('cw_rel', format('INSERT INTO canon_release_editions (release_id, provider_id, pin, left_out) SELECT %s, 1, md5(%L), ARRAY(SELECT d.provider_key::text FROM administrative_divisions d WHERE d.provider_id = 1 AND d.parent_id IS NULL AND d.provider_key <> %L ORDER BY 1)',
                                    :cw_rel, '4.1', 'DNK'));
SELECT dblink_exec('cw_rel', format('INSERT INTO attributions (release_id, pov_id, region_id, country_id) VALUES (%s, pov(%L), crid(%L), ccid(%L))', :cw_rel, 'gadm', 'mirror:DNK', 'DK'));
SELECT dblink_exec('cw_rel', format('DO $d$ BEGIN PERFORM mirror_provider(%s::smallint), derive_release(%s::smallint); END $d$', :cw_rel, :cw_rel));
SELECT dblink_send_query('cw_cur', format('UPDATE questions SET answer = %L, answered_by = 1, answered_at = now(), closed_at = now() WHERE id = %s', 'unrelated', :cw_q1));
SELECT cw_wait('cw_cur') AS cw_a_wait \gset
SELECT dblink_exec('cw_rel', 'COMMIT') AS cw_a_rel \gset
SELECT cw_end('cw_cur') AS cw_a_cur \gset
SELECT expect('regions-582 a curator answers a pair while a release is derived: the answer waits for the derivation''s commit, then stands, and its towers list where they did',
  :'cw_a_wait' || '/' || :'cw_a_rel' || '/' || :'cw_a_cur' || '/' || (SELECT coalesce(answer, 'unanswered') FROM questions WHERE id = :cw_q1)
  || '/' || (SELECT count(*) FROM place_view_regions WHERE place_id IN (94001, 94002) AND region_id = :zealand), 'Lock/COMMIT/ok/unrelated/2');
-- the release goes live in its session, which then derives its views as the worker does (derive_view_due()): their
-- settle pairs the towers again; the curator answers the second pair meanwhile, and the same transaction then settles a
-- third tower of the same crowded kind
SELECT dblink_exec('cw_rel', 'BEGIN');
SELECT dblink_exec('cw_rel', format('DO $d$ BEGIN PERFORM build_canon_shapes(%s::smallint); END $d$', :cw_rel));
SELECT dblink_exec('cw_rel', 'SET CONSTRAINTS release_goes_live IMMEDIATE');
SELECT dblink_exec('cw_rel', format('UPDATE canon_releases SET state = %L WHERE id = %s', 'live', :cw_rel));
SELECT dblink_exec('cw_rel', 'DO $d$ BEGIN PERFORM t_views_due(); PERFORM settle_now(); END $d$');
SELECT dblink_send_query('cw_cur', format('UPDATE questions SET answer = %L, answered_by = 1, answered_at = now(), closed_at = now() WHERE id = %s', 'unrelated', :cw_q2));
SELECT cw_wait('cw_cur') AS cw_b_wait \gset
SELECT dblink_send_query('cw_rel', 'DO $d$ BEGIN PERFORM mark_places(ARRAY[94005]); PERFORM settle_now(); END $d$');
SELECT cw_end('cw_rel') AS cw_b_rel \gset
SELECT coalesce((SELECT t.r = :cw_rel FROM dblink('cw_rel', 'SELECT current_release()', false) AS t(r smallint)), false) AS cw_b_live \gset
SELECT dblink_exec('cw_rel', 'ROLLBACK');
SELECT cw_end('cw_cur') AS cw_b_cur \gset
SELECT expect('regions-583 a release''s views are derived while a curator answers a pair they pair again: its commit settles a tower of the same crowded kind with no deadlock, and the answer stands after it',
  :'cw_b_wait' || '/' || :'cw_b_rel' || '/' || :'cw_b_live' || '/' || :'cw_b_cur' || '/' || (SELECT coalesce(answer, 'unanswered') FROM questions WHERE id = :cw_q2),
  'Lock/ok/t/ok/unrelated');
-- the other order: the curator's answer has settled and holds its commit; the release, derived again, waits for it
SELECT dblink_exec('cw_cur', 'BEGIN');
SELECT dblink_exec('cw_cur', format('UPDATE questions SET answer = %L, answered_by = 1, answered_at = now(), closed_at = now() WHERE id = %s', 'unrelated', :cw_q3));
SELECT dblink_exec('cw_cur', 'DO $d$ BEGIN PERFORM settle_now(); END $d$');
SELECT dblink_send_query('cw_rel', format('SELECT derive_release(%s::smallint)', :cw_rel));
SELECT cw_wait('cw_rel') AS cw_c_wait \gset
SELECT dblink_exec('cw_cur', 'COMMIT') AS cw_c_cur \gset
SELECT cw_end('cw_rel') AS cw_c_rel \gset
SELECT expect('regions-584 a release derived while a curator''s answer holds its settled commit waits for it, and both stand',
  :'cw_c_wait' || '/' || :'cw_c_cur' || '/' || :'cw_c_rel' || '/' || (SELECT coalesce(answer, 'unanswered') FROM questions WHERE id = :cw_q3)
  || '/' || (SELECT derived FROM canon_releases WHERE id = :cw_rel), 'Lock/COMMIT/ok/unrelated/true');
-- The geometry computation beside an editor's save (ADR-0122): it takes no lock while it computes, reads a region's
-- ground and epoch in one snapshot, and writes no outline whose ground a derivation changed meanwhile. Zealand alone
-- in a view, lacking its outline: the computation (a second session) reads its ground while the save (this session)
-- holds the bricks and the release's shapes it must read, then the save adds Jutland to Zealand and commits; the computation writes nothing, and
-- the next one writes the new ground.
INSERT INTO world_views (id, name) VALUES (94100, 'Zealand raced (fixture)');
INSERT INTO regions (id, world_view_id, name) VALUES (94101, 94100, 'Zealand (raced)');
INSERT INTO region_members (region_id, canon_external_id) VALUES (94101, 'mirror:DNK.1_1');
SELECT ground_epoch AS cw_epoch FROM regions WHERE id = 94101 \gset
BEGIN;
LOCK TABLE bricks, shapes IN ACCESS EXCLUSIVE MODE;
SELECT dblink_send_query('cw_rel', 'SELECT compute_region_outlines(94100, ARRAY[94101])');
SELECT cw_wait('cw_rel') AS cw_d_wait \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES (94101, 'mirror:DNK.2_1');
COMMIT;
SELECT cw_end('cw_rel') AS cw_d_rel \gset
SELECT expect('regions-586 a computation that read Zealand''s ground before a save added Jutland to it writes no outline: the save''s derivation moved the epoch of the outline it cleared, which Zealand still lacked',
  :'cw_d_wait' || '/' || :'cw_d_rel' || '/' || (SELECT (geom IS NULL) || ':' || (ground_epoch - :cw_epoch) FROM regions WHERE id = 94101)
  || '/' || (SELECT name FROM regions r, view_regions_lacking_ground(94100) x(id) WHERE r.id = x.id), 'Lock/ok/true:1/Zealand (raced)');
-- a region a transaction is writing is skipped, not waited for: the editor renames Zealand and holds its commit
BEGIN;
UPDATE regions SET name = 'Zealand and Jutland (raced)' WHERE id = 94101;
SELECT dblink_exec('cw_rel', 'SET statement_timeout = ''5s''');
SELECT dblink_send_query('cw_rel', 'SELECT compute_region_outlines(94100, ARRAY[94101])');
SELECT cw_end('cw_rel') AS cw_e_rel \gset
ROLLBACK;
SELECT dblink_exec('cw_rel', 'RESET statement_timeout');
SELECT expect('regions-587 a region another transaction is writing is skipped, not waited for: the computation ends at once and Zealand stays lacking',
  :'cw_e_rel' || '/' || (SELECT (geom IS NULL)::text FROM regions WHERE id = 94101), 'ok/true');
SELECT tile_version AS cw_tv FROM world_views WHERE id = 94100 \gset
SELECT compute_region_outlines(94100, ARRAY[94101]) AS cw_f_n \gset
SELECT expect('regions-588 with nothing in its way the computation writes the new ground: Zealand with Jutland',
  :cw_f_n || '/' || (SELECT ST_Equals(geom, region_ground_geom(id))::text FROM regions WHERE id = 94101), '1/true');
SELECT (SELECT tile_version FROM world_views WHERE id = 94100) - :cw_tv AS cw_tv_outline \gset
SELECT t_draw() AS cw_drawn \gset
SELECT expect('regions-589 the computation writes the outline and draws nothing, so it bumps no tile version; the drawing worker''s set bumps it once',
  :cw_tv_outline || '/' || ((SELECT tile_version FROM world_views WHERE id = 94100) - :cw_tv), '0/1');
INSERT INTO regions (id, world_view_id, name) VALUES (94102, 94100, 'Kattegat (no member)');
SELECT t_draw() AS cw_drawn2 \gset
SELECT compute_region_outlines(94100, ARRAY[94102]) AS cw_g_n \gset
SELECT expect('regions-590 a region whose ground draws nothing gets no outline written and names no set due',
  :cw_g_n || '/' || (SELECT count(*) FROM region_sets_due WHERE world_view_id = 94100), '0/0');
-- a release derived again in its own session holds every place's row while it places them: an editor's save that
-- derives a view (Zealand gains Scania across the Øresund) commits without waiting on it, since the derivation takes no
-- placement and writes no pair; then it commits
SELECT dblink_exec('cw_rel', 'BEGIN');
SELECT x > 0 AS cw_h_derived FROM dblink('cw_rel', format('SELECT derive_release(%s::smallint)', :cw_rel)) AS t(x int) \gset
SELECT dblink_exec('cw_cur', 'SET lock_timeout = ''3s''');
SELECT dblink_send_query('cw_cur', 'INSERT INTO region_members (region_id, canon_external_id) VALUES (94101, ''mirror:SWE.1_1'')');
SELECT cw_end('cw_cur') AS cw_h_save \gset
SELECT dblink_exec('cw_rel', 'COMMIT') AS cw_h_rel \gset
SELECT dblink_exec('cw_cur', 'RESET lock_timeout');
SELECT expect('regions-680 an editor''s save that derives a view commits while a release is derived in another session, waiting on none of it',
  :'cw_h_derived' || '/' || :'cw_h_save' || '/' || :'cw_h_rel' || '/' || (SELECT count(*) FROM region_members WHERE region_id = 94101), 't/ok/COMMIT/3');
-- the release's publish names every view due and derives none; each is read on the release it was derived on until the
-- worker derives it (derive_view_due()), which reads the published one; rolled back
BEGIN;
SELECT build_canon_shapes(:cw_rel::smallint) > 0 AS cw_i_drawn \gset
SET CONSTRAINTS release_goes_live IMMEDIATE;
UPDATE canon_releases SET state = 'live' WHERE id = :cw_rel;
SELECT (SELECT count(*) FROM views_due) = (SELECT count(*) FROM world_views) AS cw_i_due,
       (SELECT count(*) FROM world_views WHERE derived_release_id = :cw_rel) AS cw_i_before,
       (SELECT count(*) FROM dirty_views WHERE txid = pg_current_xact_id()) AS cw_i_marked \gset
SELECT t_views_due() = (SELECT count(*) FROM world_views) AS cw_i_worker \gset
SELECT settle_now();
SELECT expect('regions-681 a release''s publish names every view due and derives none in its commit; the worker derives each against the published release',
  :'cw_i_due' || '/' || :cw_i_before || '/' || :cw_i_marked || '/' || :'cw_i_worker' || '/'
  || ((SELECT count(*) FROM world_views WHERE derived_release_id = :cw_rel) = (SELECT count(*) FROM world_views)) || '/' || (SELECT count(*) FROM views_due),
  't/0/0/t/true/0');
ROLLBACK;
DELETE FROM world_views WHERE id = 94100;
SELECT dblink_disconnect('cw_rel'), dblink_disconnect('cw_cur');
SELECT dblink_get_connections() IS NULL AS cw_closed \gset
-- the part's own release, sessions and helpers go with it; its towers and their answered pairs stay
DELETE FROM canon_releases WHERE id = :cw_rel;
DROP FUNCTION cw_open(text, text), cw_wait(text), cw_end(text);
SELECT set_config('search_path', :'cw_path', false) IS NOT NULL;
\if :cw_dblink_new
DROP EXTENSION dblink;
\endif
DROP SCHEMA IF EXISTS cw_dblink;
SELECT expect('regions-585 the part leaves no release, no session and no helper: the mirror it derived is gone with its rows, and the live mirror is the one before it',
  ((SELECT count(*) FROM canon_releases WHERE id = :cw_rel) + (SELECT count(*) FROM place_canon WHERE release_id = :cw_rel)
   + (SELECT count(*) FROM pg_proc WHERE proname IN ('cw_open', 'cw_wait', 'cw_end')))::text
  || '/' || :'cw_closed' || '/' || (current_release() = :cw_live), '0/t/true');

-- a place entered before its land is loaded: Clipperton, a French atoll in the eastern Pacific, entered by a curator
-- before the provider that draws the atoll is loaded; the provider's units are loaded, and the atoll's brick seeded
-- under the rock becomes the place's ground
BEGIN;
SELECT t_place() AS clip \gset
SELECT t_say(t_cur(:clip), 'name', 'Clipperton Rock (fixture)'), t_say(t_cur(:clip), 'location', pt(-109.2167, 10.3));
SELECT settle_now();
SELECT count(*) AS clip_b0 FROM place_bricks pb JOIN bricks b ON b.id = pb.brick_id JOIN administrative_divisions d ON d.id = b.division_id WHERE pb.place_id = :clip AND d.provider_id = 9710 \gset
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence) VALUES (9710, 'Fixture Pacific atolls', 'land', 'atolls', md5('atolls'), '2026-11-23', 'fixture');
INSERT INTO administrative_divisions (id, name, provider_id, provider_key, provider_level, geom, geom_area_km2)
VALUES (97010, 'Clipperton (fixture)', 9710, 'fixture-cpt', 0, ST_Multi(box(-109.30, 10.25, -109.15, 10.35)), geo_area_km2(ST_Multi(box(-109.30, 10.25, -109.15, 10.35))));
SELECT seed_bricks() AS clip_seeded \gset
SELECT settle_now();
SELECT expect('regions-602 a place entered before its land is loaded gains its ground once a unit''s brick is seeded under it: Clipperton Rock on the atoll''s brick',
  :clip_b0 || '/' || :clip_seeded || '/' || (SELECT count(*) FROM place_bricks pb JOIN bricks b ON b.id = pb.brick_id WHERE pb.place_id = :clip AND b.division_id = 97010),
  '0/1/1');
ROLLBACK;
SELECT expect('regions-603 the atoll''s case leaves nothing behind: no fixture provider, unit or brick',
  (SELECT count(*) FROM division_providers WHERE id = 9710) || '/' || (SELECT count(*) FROM administrative_divisions WHERE id = 97010)
  || '/' || (SELECT count(*) FROM bricks WHERE division_id = 97010), '0/0/0');
