-- smoke/19-maps-load.sql: Structural maps (model.sql § 7a), loaded: the subset's years, the fixture ground, the
-- registry and the tables, the prototype's export and the other maps' rows. It opens the transaction that
-- smoke/19-maps-cases.sql ends.
-- It runs under the canon's releases.
-- It holds ADR-0214.
-- Cases maps-001 to maps-052.
-- It needs nothing from earlier files but smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- The structural maps: five maps over a ground of their own, the architecture map imported from an export in the prototype's
-- format (the cases that compare the database with the export's own files read the whole export, every other case the
-- fixture export beside it, smoke/fixtures/architecture), the subjects as their sources state them, and the mechanism.
-- each settle_now stands for the commit of the statement before it.
SELECT count(*) AS m_maps0 FROM maps \gset
SELECT count(*) AS m_users0 FROM users \gset
SELECT count(*) AS m_places0 FROM places \gset
SELECT count(*) AS m_works0 FROM works \gset
SELECT count(*) AS m_views0 FROM world_views \gset
SELECT count(*) AS m_regions0 FROM regions \gset
SELECT count(*) AS m_releases0 FROM canon_releases \gset
SELECT current_release() AS m_release0 \gset
-- ---------------------------------------------------------------- the subset's years (ADR-0214 d2)
SELECT expect('maps-001 the subset numbers years as ADR-0214 d2 does: -0250 is 250 BC, the day axis''s astronomical -249, and a day of it prints as the subset writes it',
  (edtf_day('-0250', true) = civil_day(-249, 1, 1))::text || '/' || day_label(edtf_day('-0250', true)) || '/' || edtf_year('-0250', true) || '/' || edtf_year('-025X', false),
  'true/-250-01-01/-250/-250');
SELECT expect('maps-002 and has no year zero: 0000 is no year, and 1 January of 1 follows 31 December of -0001 (1 BC)',
  edtf_ok('0000')::text || '/' || edtf_ok('-0000')::text || '/' || edtf_ok('0000~')::text || '/' || (edtf_day('0001', true) - edtf_day('-0001', false))::text,
  'false/false/false/1');
SELECT expect('maps-003 a leap year BC is one the day axis counts so: 1 BC and 5 BC have a 29 February, 4 BC none',
  edtf_ok('-0001-02-29')::text || '/' || edtf_ok('-0005-02-29')::text || '/' || edtf_ok('-0004-02-29')::text,
  'true/true/false');

BEGIN;
-- this part's readers and writers (the lookups of a map and a node and the classification writer are in smoke.sql): a
-- node's name and container, a node written with its English name, a subject's card, what a traveller saw of a node and
-- its neighbours, as printed
CREATE OR REPLACE FUNCTION nm(node int) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT txt FROM map_text((SELECT map_id FROM map_nodes WHERE id = node), node, NULL, NULL, '{en}', 'name') $$;
CREATE OR REPLACE FUNCTION up_of(node int) RETURNS int LANGUAGE sql STABLE AS $$ SELECT parent_id FROM map_tree WHERE node_id = node $$;
CREATE OR REPLACE FUNCTION tree_kind(map text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT term FROM map_terms WHERE map_id = mp(map) AND vocab = 'link' AND tree $$;
-- a node written with its English name, in its container from the start (its map's tree kind); its key is its item, or
-- x: and its name
CREATE OR REPLACE FUNCTION t_node(map text, name text, itm text, vfrom text, vuntil text, scale boolean DEFAULT false, parent text DEFAULT NULL)
RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  n int;
BEGIN
  INSERT INTO map_nodes (map_id, key, item, valid_from, valid_until, is_scale)
  VALUES (mp(map), coalesce(itm, 'x:' || regexp_replace(lower(name), '[^a-z0-9]+', '_', 'g')), itm, vfrom, vuntil, scale) RETURNING id INTO n;
  INSERT INTO map_texts (map_id, node_id, lang, name) VALUES (mp(map), n, 'en', name);
  IF parent IS NOT NULL THEN
    INSERT INTO map_edges (map_id, node_id, kind, target_id) VALUES (mp(map), n, tree_kind(map), nd(map, parent));
  END IF;
  RETURN n;
END $$;
-- a place's card as the smoke's curator reads it (user 1): the fixture's maps are not public
CREATE OR REPLACE FUNCTION card(p int, w int DEFAULT NULL) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(path || ':' || bases || CASE WHEN by_curator THEN ' by a curator' ELSE '' END, ' | ' ORDER BY path COLLATE "C"), 'none')
    FROM subject_nodes(p, w, '{en}', 1) $$;
CREATE OR REPLACE FUNCTION pairs(p int, w int DEFAULT NULL) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(nm(ns.node_id) || ':' || ns.basis, ',' ORDER BY nm(ns.node_id) COLLATE "C", ns.basis), 'none') FROM node_subjects ns
   WHERE ns.place_id IS NOT DISTINCT FROM p AND ns.work_id IS NOT DISTINCT FROM w $$;
-- what a traveller saw of a node, as its page says it ("you saw 7 Gothic places"): how many, never of how many
CREATE OR REPLACE FUNCTION saw(u int, node int) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT 'saw ' || seen FROM nodes_seen(u, ARRAY[node]) $$;
-- the units a node's list counts, by name
CREATE OR REPLACE FUNCTION counted(node int) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(x.name, ', ' ORDER BY x.name COLLATE "C"), 'none')
    FROM (SELECT DISTINCT coalesce(p.name, w.name) AS name FROM node_lists(ARRAY[node]) l
            LEFT JOIN places p ON p.id = l.unit_place_id LEFT JOIN works w ON w.id = l.unit_work_id
           WHERE l.unit_place_id IS NOT NULL OR l.unit_work_id IS NOT NULL) x $$;
CREATE OR REPLACE FUNCTION beside(node int) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT string_agg(nm(b.node_id) || ':' || b.relation, ',' ORDER BY b.relation, nm(b.node_id) COLLATE "C") FROM node_beside(node) b $$;
-- the map questions open in the queue, by ask
CREATE OR REPLACE FUNCTION open_asks(map text, a text) RETURNS int LANGUAGE sql STABLE AS $$
  SELECT count(*)::int FROM queue WHERE map_id = mp(map) AND ask = a $$;
-- three travellers (user 1, the smoke's curator, decides)
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000160002', 'maps traveller', 'user') RETURNING id AS mu2 \gset
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000160003', 'maps second traveller', 'user') RETURNING id AS mu3 \gset
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000160004', 'maps third traveller', 'user') RETURNING id AS mu4 \gset

-- ---------------------------------------------------------------- the ground: fixture boxes round the cases' real places
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence, url) VALUES (160, 'Maps fixture boxes', 'land', '1', md5('1'), '2026-11-23', 'fixture', NULL);
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2)
SELECT 16000 + id, 16000 + par, nm, 160, k, CASE WHEN par IS NULL THEN 0 ELSE 1 END, g IS NULL, g, CASE WHEN g IS NULL THEN NULL ELSE geo_area_km2(g) END FROM (VALUES
  (1, NULL::int, 'Mali', 'MLI', NULL::geometry), (11, 1, 'Mopti (fixture)', 'MLI.x', box(-5.5, 13.0, -3.0, 15.5)),
  (2, NULL, 'Egypt', 'EGY', NULL), (21, 2, 'Upper Egypt (fixture)', 'EGY.x-upper', box(30.0, 22.0, 36.0, 27.0)),
  (22, 2, 'Lower Egypt (fixture)', 'EGY.x-lower', box(29.0, 27.0, 33.0, 31.6)),
  (3, NULL, 'Iraq', 'IRQ', NULL), (31, 3, 'Southern Iraq (fixture)', 'IRQ.x-south', ST_Multi(ST_Difference(box(43.0, 29.0, 48.0, 32.0), ST_GeomFromText('POLYGON((43.0 29.0, 43.0 30.6, 44.0 29.95, 46.55 29.1, 47.1 30.0, 47.7 30.1, 48.0 30.0, 48.0 29.0, 43.0 29.0))', 4326)))),
  (32, 3, 'Baghdad (fixture)', 'IRQ.x-baghdad', box(43.0, 32.0, 46.0, 34.0)),
  (4, NULL, 'Poland', 'POL', NULL), (41, 4, 'Pomerania (fixture)', 'POL.x', box(16.5, 53.5, 19.7, 54.9)),
  (42, 4, 'Masovia (fixture)', 'POL.x-maz', box(19.5, 51.5, 23.0, 53.0)),
  (5, NULL, 'Germany', 'DEU', NULL), (51, 5, 'North Rhine-Westphalia (fixture)', 'DEU.x-nrw', ST_Multi(ST_Difference(box(5.8, 50.3, 9.5, 52.6), ST_GeomFromText('POLYGON((5.8 52.6, 7.05 52.6, 7.05 52.35, 6.98 52.2, 6.75 52.05, 6.7 51.92, 6.4 51.86, 6.1 51.86, 5.95 51.76, 6.05 51.6, 6.22 51.38, 6.08 51.2, 6.17 51.1, 6.05 51.08, 6.0 50.95, 6.07 50.88, 6.03 50.75, 6.15 50.6, 6.4 50.3, 5.8 50.3, 5.8 52.6))', 4326)))),
  (52, 5, 'Schleswig-Holstein (fixture)', 'DEU.x-sh', box(8.0, 53.3, 11.4, 55.1)),
  (53, 5, 'Hesse (fixture)', 'DEU.x-he', box(7.7, 49.3, 10.3, 50.3)),
  (6, NULL, 'Denmark', 'DNK', NULL), (61, 6, 'Zealand (fixture)', 'DNK.x', ST_Multi(ST_Union(box(11.5, 54.5, 12.8, 55.95), box(11.5, 55.95, 12.66, 56.2)))),
  (7, NULL, 'United Kingdom', 'GBR', NULL), (71, 7, 'England (fixture)', 'GBR.x', box(-3.0, 50.5, 1.0, 52.6)),
  (8, NULL, 'France', 'FRA', NULL), (81, 8, 'Île-de-France (fixture)', 'FRA.x', box(1.4, 48.1, 3.6, 49.3)),
  (82, 8, 'Hauts-de-France (fixture)', 'FRA.x-hdf', ST_Multi(ST_Difference(box(1.5, 49.4, 4.3, 51.1), ST_GeomFromText('POLYGON((2.55 51.1, 4.3 51.1, 4.3 50.0, 4.2 50.25, 4.05 50.32, 3.85 50.35, 3.67 50.36, 3.5 50.45, 3.3 50.55, 3.27 50.67, 3.2 50.725, 3.1 50.79, 2.85 50.72, 2.6 50.95, 2.55 51.1))', 4326)))),
  (9, NULL, 'Italy', 'ITA', NULL), (91, 9, 'Tuscany (fixture)', 'ITA.x', box(9.7, 42.2, 12.4, 44.5)),
  (10, NULL, 'Canada', 'CAN', NULL), (101, 10, 'British Columbia (fixture)', 'CAN.x', ST_Multi(ST_Union(box(-125.0, 49.0, -114.0, 54.0), box(-124.5, 48.3, -123.2, 49.0)))),
  (12, NULL, 'Turkey', 'TUR', NULL), (121, 12, 'Turkey (fixture)', 'TUR.x', ST_Multi(ST_Difference(ST_GeomFromText('POLYGON((26.0 36.0, 36.35 36.0, 36.4 36.15, 36.5 36.25, 36.7 36.3, 36.6 36.83, 37.0 36.65, 38.0 36.85, 38.4 36.93, 39.0 36.68, 40.0 36.8, 40.6 37.085, 40.95 37.12, 41.2 37.06, 41.9 37.12, 42.1 37.24, 42.2 37.31, 42.36 37.11, 42.8 37.35, 43.5 37.3, 44.2 37.2, 44.6 37.3, 44.25 37.9, 44.3 38.4, 44.05 39.0, 44.3 39.4, 44.8 39.7, 44.4 40.0, 44.0 40.03, 43.65 40.1, 43.6 40.5, 43.47 41.13, 43.0 41.15, 42.5 41.5, 41.55 41.52, 41.55 42.1, 28.0 42.1, 28.0 41.98, 27.0 42.0, 26.6 41.75, 26.48 41.62, 26.6 41.55, 26.6 41.35, 26.35 41.1, 26.05 40.6, 26.0 40.6, 26.0 36.0))', 4326), ST_GeomFromText('POLYGON((26.0 36.0, 28.3 36.0, 28.3 36.5, 27.8 36.6, 27.45 36.62, 27.3 36.92, 26.9 37.0, 27.0 37.3, 27.08 37.8, 26.5 38.0, 26.2 38.15, 26.2 38.65, 26.6 39.0, 26.65 39.3, 26.6 39.45, 26.0 39.45, 26.0 36.0))', 4326)))),
  (13, NULL, 'Spain', 'ESP', NULL), (131, 13, 'Catalonia (fixture)', 'ESP.x', ST_Multi(ST_Difference(box(0.15, 40.5, 3.35, 42.9), ST_GeomFromText('POLYGON((0.15 42.9, 3.35 42.9, 3.35 42.44, 2.87 42.44, 2.5 42.35, 2.2 42.42, 1.95 42.435, 1.79 42.43, 1.41 42.43, 1.41 42.6, 1.0 42.75, 0.75 42.86, 0.66 42.85, 0.62 42.7, 0.15 42.7, 0.15 42.9))', 4326)))),
  (14, NULL, 'Iran', 'IRN', NULL), (141, 14, 'Isfahan (fixture)', 'IRN.x', box(50.0, 31.5, 53.5, 34.0)),
  (15, NULL, 'Russia', 'RUS', NULL), (151, 15, 'Moscow (fixture)', 'RUS.x', box(36.8, 55.1, 38.3, 56.1)),
  (16, NULL, 'United States', 'USA', NULL), (161, 16, 'Arizona (fixture)', 'USA.x-az', ST_Multi(ST_Difference(box(-114.8, 31.3, -109.0, 37.0), ST_GeomFromText('POLYGON((-114.8 31.3, -114.8 32.485, -111.07 31.332, -109.0 31.332, -109.0 31.3, -114.8 31.3))', 4326)))),
  (162, 16, 'Pennsylvania (fixture)', 'USA.x-pa', box(-80.5, 39.7, -74.7, 42.3)),
  (17, NULL, 'Portugal', 'PRT', NULL), (171, 17, 'Lisbon (fixture)', 'PRT.x', box(-9.5, 38.6, -8.9, 39.0)),
  (18, NULL, 'Sudan', 'SDN', NULL), (181, 18, 'Northern State (fixture)', 'SDN.x', box(29.0, 18.0, 33.0, 22.0)),
  (19, NULL, 'Japan', 'JPN', NULL), (191, 19, 'Hyōgo (fixture)', 'JPN.x', box(134.2, 34.2, 135.5, 35.7)),
  (20, NULL, 'Armenia', 'ARM', NULL), (201, 20, 'Gegharkunik (fixture)', 'ARM.x', box(44.6, 39.9, 46.0, 40.7))) v(id, par, nm, k, g);
INSERT INTO countries (key, iso_code, item, name, kind) VALUES
  ('ML', 'ML', 'Q912', 'Mali', 'iso_entry'), ('EG', 'EG', 'Q79', 'Egypt', 'iso_entry'), ('IQ', 'IQ', 'Q796', 'Iraq', 'iso_entry'),
  ('PL', 'PL', 'Q36', 'Poland', 'iso_entry'), ('DE', 'DE', 'Q183', 'Germany', 'iso_entry'), ('DK', 'DK', 'Q35', 'Denmark', 'iso_entry'),
  ('GB', 'GB', 'Q145', 'United Kingdom', 'iso_entry'), ('FR', 'FR', 'Q142', 'France', 'iso_entry'), ('IT', 'IT', 'Q38', 'Italy', 'iso_entry'),
  ('CA', 'CA', 'Q16', 'Canada', 'iso_entry'), ('TR', 'TR', 'Q43', 'Turkey', 'iso_entry'), ('ES', 'ES', 'Q29', 'Spain', 'iso_entry'),
  ('IR', 'IR', 'Q794', 'Iran', 'iso_entry'), ('RU', 'RU', 'Q159', 'Russia', 'iso_entry'), ('US', 'US', 'Q30', 'United States', 'iso_entry'),
  ('PT', 'PT', 'Q45', 'Portugal', 'iso_entry'), ('SD', 'SD', 'Q1049', 'Sudan', 'iso_entry'), ('JP', 'JP', 'Q17', 'Japan', 'iso_entry'),
  ('AM', 'AM', 'Q399', 'Armenia', 'iso_entry')
ON CONFLICT DO NOTHING;
CREATE TEMP TABLE m_gid0 (k text, c text);
INSERT INTO m_gid0 VALUES ('MLI', 'ML'), ('EGY', 'EG'), ('IRQ', 'IQ'), ('POL', 'PL'), ('DEU', 'DE'), ('DNK', 'DK'),
  ('GBR', 'GB'), ('FRA', 'FR'), ('ITA', 'IT'), ('CAN', 'CA'), ('TUR', 'TR'), ('ESP', 'ES'), ('IRN', 'IR'), ('RUS', 'RU'),
  ('USA', 'US'), ('PRT', 'PT'), ('SDN', 'SD'), ('JPN', 'JP'), ('ARM', 'AM');
INSERT INTO points_of_view (key, kind, source) VALUES ('maps-fixture', 'provider', 'maps fixture loader');
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (160, 'maps fixture mirror', 'provisional', '2049-06-30', pov('maps-fixture'));
INSERT INTO canon_release_editions (release_id, provider_id, pin, left_out) VALUES (160, 160, md5('1'), '{}');
INSERT INTO canon_regions (external_id) SELECT 'mirror:' || k FROM m_gid0 ON CONFLICT (external_id) DO NOTHING;
INSERT INTO attributions (release_id, pov_id, region_id, country_id) SELECT 160, pov('maps-fixture'), crid('mirror:' || k), ccid(c) FROM m_gid0;
SELECT seed_bricks() AS bricks \gset
SELECT mirror_provider(160::smallint) AS mirrored \gset
SELECT derive_release(160::smallint) > 0;
SELECT build_canon_shapes(160::smallint) > 0;
SET CONSTRAINTS release_goes_live IMMEDIATE;
UPDATE canon_releases SET state = 'live' WHERE id = 160;
SELECT t_views_due() >= 0 AS views_derived \gset
SELECT settle_now(), t_open_due() >= 0;
-- groupings above the canon: Mesopotamia, here southern Iraq and Baghdad (fixture; the real grouping adds north-east
-- Syria, south-east Turkey and Khuzestan), and the Soviet Union, here Russia's ground alone (fixture; the real one is
-- its fifteen republics)
INSERT INTO world_views (name, description, kind) VALUES ('Historical regions (maps fixture)', 'groupings above the canon', 'grouping') RETURNING id AS hv \gset
INSERT INTO regions (world_view_id, name) VALUES (:hv, 'Mesopotamia') RETURNING id AS mesopotamia \gset
INSERT INTO regions (world_view_id, name) VALUES (:hv, 'Soviet Union') RETURNING id AS ussr \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES (:mesopotamia, 'mirror:IRQ.x-south'), (:mesopotamia, 'mirror:IRQ.x-baghdad'),
  (:ussr, 'mirror:RUS');
UPDATE regions SET geom = region_ground_geom(id), geom_area_km2 = geo_area_km2(region_ground_geom(id)) WHERE world_view_id = :hv;
-- a kind of class objects for the species map (fixture): a curator admits a species as one may meet it
INSERT INTO kinds (id, name, slug, verb) VALUES (11, 'Wildlife (fixture)', 'wildlife-fixture', 'seen');
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 11) ON CONFLICT DO NOTHING;
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-004 the fixture canon: nineteen countries and their 26 units mirrored, live', :bricks || '/' || :mirrored || '/' || current_release(), '26/45/160');

-- ---------------------------------------------------------------- the registry and the tables
SELECT expect('maps-005 the maps'' objects: node_subjects written by settle alone, through its grant and with no trigger, the node column in the gate and the guard, one classification field keyed by its property, twelve tables (a node''s representatives and a map''s sighting scope among them) and one dirty set',
  (SELECT count(*) FROM pg_trigger WHERE tgrelid = 'node_subjects'::regclass AND NOT tgisinternal) || ':'
  || has_table_privilege('tyr_app', 'node_subjects', 'INSERT') || ':' || has_table_privilege('tyr_settle', 'node_subjects', 'INSERT') || '/'
  || (pg_get_functiondef('version_said'::regproc) LIKE '%v.value_region_key, v.value_node_id%')::text || '/'
  || (pg_get_functiondef('version_unedited'::regproc) LIKE '%o.value_region_key, o.value_node_id%')::text || '/'
  || (SELECT string_agg(name || ':' || datatype || ':' || role_is_key, ',') FROM fields WHERE role_is_key OR datatype = 'concept') || '/'
  || (pg_get_constraintdef((SELECT oid FROM pg_constraint WHERE conname = 'claim_versions_value_in_domain')) LIKE '%classified_as%')::text || '/'
  || (SELECT string_agg(tablename, ',' ORDER BY tablename) FROM pg_tables WHERE schemaname = 'public' AND (tablename LIKE 'map%' OR tablename IN ('node_subjects', 'dirty_maps'))),
  '0:false:true/true/true/classified_as:concept:true/true/dirty_maps,map_edges,map_feed_kinds,map_feeds,map_node_terms,map_nodes,map_representatives,map_scope_regions,map_terms,map_texts,map_values,maps,node_subjects');

-- Cologne Cathedral as an earlier file leaves it: the place of the Wikidata item Q4176, with UNESCO's record and an
-- accepted place-of-worship record, which maps-169 counts as already offered. Built here where no earlier file made it,
-- so this file runs alone after the base layer
SELECT NOT EXISTS (SELECT 1 FROM identifiers WHERE scheme = 'wikidata' AND value = 'Q4176') AS m_cologne_absent \gset
\if :m_cologne_absent
SELECT t_place() AS m_cologne_seed \gset
SELECT t_record(1, '292bis', :m_cologne_seed) AS m_cologne_whc \gset
INSERT INTO identifiers (scheme, value, place_id) VALUES ('wikidata', 'Q4176', :m_cologne_seed);
SELECT t_say(:m_cologne_whc, 'name', 'Cologne Cathedral');
SELECT t_say(:m_cologne_whc, 'location', pt(6.9583, 50.9413));
SELECT t_say(:m_cologne_whc, 'listed', NULL, 1, '1996-12');
SELECT t_run(4);
SELECT t_record(4, 'Q4176') AS m_cologne_seed_pow \gset
SELECT t_say(:m_cologne_seed_pow, 'name', 'Cologne Cathedral');
SELECT t_say(:m_cologne_seed_pow, 'admission', 'admitted', 4, rsn => 'admitted-by-readers');
SELECT settle_now();
SELECT t_arrive(:m_cologne_seed_pow, 'accepted');
SELECT settle_now();
\endif

-- ---------------------------------------------------------------- the prototype's export, loaded as it stands
-- exp-classify's export format: map.json (map.csv) and nine CSV-quoted TSV files, loaded by rows into the generic tables
-- (smoke/fixtures/import-architecture.sql). The cases that compare the database with the export's own files read the
-- whole export (export/architecture) inside a savepoint that is rolled back; every other case reads the fixture export
-- (smoke/fixtures/architecture), which holds the rows those cases need, so no case reads the content of a seed.
-- the export counts years astronomically (map.json: "edtf_* astronomical", 2500 BC is -2499); the subset numbers them as
-- ADR-0214 d2 does (2500 BC is -2500, and no year zero), so the import moves every year up to 0 one down
CREATE OR REPLACE FUNCTION x_hist(t text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN y::int <= 0 THEN '-' || lpad((1 - y::int)::text, greatest(4, length((1 - y::int)::text)), '0') || substr(t, length(y) + 1) ELSE t END
    FROM (SELECT substring(t FROM '^-?[0-9]+') AS y) s $$;
CREATE TEMP TABLE x_map (j jsonb);
CREATE TEMP TABLE x_nodes (key text, item text, name_en text, class text, family text, start_year text, end_year text,
  edtf_from text, edtf_until text, date_src text, date_conf text, date_fix text, canon text, aat text, aat_group_path text,
  wd_uses text, tyr_uses text, flag text);
CREATE TEMP TABLE x_tree (key text, parent_key text, why text);
CREATE TEMP TABLE x_links (from_key text, kind text, to_key text, why text);
CREATE TEMP TABLE x_names (key text, lang text, name text);
CREATE TEMP TABLE x_articles (key text, lang text, title text);
CREATE TEMP TABLE x_gloss (key text, lang text, text text, status text);
CREATE TEMP TABLE x_regions (key text, region_label text);
CREATE TEMP TABLE x_related (key text, item text, label text);
CREATE TEMP TABLE x_values (property text, item text, label_en text, node_key text, refused text, wd_uses text, basis text);
SAVEPOINT m_export;
SET LOCAL smoke.dir = '/w/export/architecture/';
\ir fixtures/import-architecture.sql
-- its editor publishes it, so a traveller and a signed-out reader read it (maps_shown())
UPDATE maps SET is_public = true WHERE id = mp('architecture');
SELECT expect('maps-006 the files read whole, as map.json counts them',
  (SELECT count(*) FROM x_nodes) || '/' || (SELECT count(*) FROM x_tree) || '/' || (SELECT count(*) FROM x_links) || '/'
  || (SELECT count(*) FROM x_names) || '/' || (SELECT count(*) FROM x_articles) || '/' || (SELECT count(*) FROM x_gloss) || '/'
  || (SELECT count(*) FROM x_regions) || '/' || (SELECT count(*) FROM x_related) || '/' || (SELECT count(*) FROM x_values),
  (SELECT string_agg(j->'counts'->>k, '/' ORDER BY o) FROM x_map, unnest(ARRAY['nodes', 'tree', 'links', 'names', 'articles', 'gloss', 'regions', 'related', 'values']) WITH ORDINALITY u(k, o)));

SELECT expect('maps-007 every node of the export is in the map, each tree edge with its reason, a node with no container is a root, and no path is longer than the tree is deep',
  ((SELECT count(*) FROM map_nodes WHERE map_id = mp('architecture')) = (SELECT count(*) FROM x_nodes))::text || '/'
  || ((SELECT count(*) FROM map_tree WHERE map_id = mp('architecture') AND why IS NOT NULL) = (SELECT count(*) FROM x_tree WHERE nullif(why, '') IS NOT NULL))::text || '/'
  || ((SELECT count(*) FROM map_nodes n WHERE n.map_id = mp('architecture') AND NOT EXISTS (SELECT 1 FROM map_tree t WHERE t.node_id = n.id)) = (SELECT count(*) FROM x_nodes) - (SELECT count(*) FROM x_tree))::text || '/'
  || ((SELECT max(cardinality(string_to_array(node_path(id, '{en}'), ' > '))) FROM map_nodes WHERE map_id = mp('architecture'))
      = (WITH RECURSIVE d (key, lvl) AS (SELECT n.key, 1 FROM x_nodes n WHERE NOT EXISTS (SELECT 1 FROM x_tree t WHERE t.key = n.key)
                                         UNION ALL SELECT t.key, d.lvl + 1 FROM x_tree t JOIN d ON d.key = t.parent_key)
         SELECT max(lvl) FROM d))::text,
  'true/true/true/true');
SELECT expect('maps-008 every edge of the export is in the map by its kind, the tree edges as the tree kind, each with its reason; every node a revival has is there; a mutual pair of influences is kept as two edges',
  ((SELECT string_agg(kind || ':' || c, ',' ORDER BY kind) FROM (SELECT kind, count(*) c FROM map_edges WHERE map_id = mp('architecture') GROUP BY kind) k)
   = (SELECT string_agg(kind || ':' || c, ',' ORDER BY kind) FROM (SELECT kind, sum(c) c FROM (SELECT kind, count(*) c FROM x_links GROUP BY kind
                                                                                                UNION ALL SELECT 'variant_of', count(*) FROM x_tree) u GROUP BY kind) k))::text || '/'
  || (SELECT string_agg(term, ',') FROM map_terms WHERE map_id = mp('architecture') AND tree) || '/'
  || ((SELECT count(*) FROM map_edges WHERE map_id = mp('architecture') AND why IS NOT NULL)
      = (SELECT count(*) FROM x_links WHERE nullif(why, '') IS NOT NULL) + (SELECT count(*) FROM x_tree WHERE nullif(why, '') IS NOT NULL))::text || '/'
  || ((SELECT count(DISTINCT node_id) FROM map_edges WHERE map_id = mp('architecture') AND kind = 'revival_of') = (SELECT count(DISTINCT from_key) FROM x_links WHERE kind = 'revival_of'))::text || '/'
  || ((SELECT count(*) FROM map_edges a JOIN map_edges b ON b.node_id = a.target_id AND b.target_id = a.node_id AND b.kind = a.kind WHERE a.map_id = mp('architecture') AND a.kind = 'influenced_by')
      = (SELECT count(*) FROM x_links a JOIN x_links b ON b.from_key = a.to_key AND b.to_key = a.from_key AND b.kind = a.kind WHERE a.kind = 'influenced_by'))::text,
  'true/variant_of/true/true/true');
SELECT expect('maps-009 every value of the export is there: a value that is its node''s own item lands on the node by rule and has no row, a further item is mapped to its node, a refused one keeps its reason',
  ((SELECT count(*) FROM x_values) = (SELECT count(*) FROM x_values x JOIN map_nodes n ON n.map_id = mp('architecture') AND n.key = x.node_key AND n.item = x.item) + (SELECT count(*) FROM map_values WHERE map_id = mp('architecture')))::text || '/'
  || ((SELECT count(*) FROM map_values WHERE map_id = mp('architecture') AND node_id IS NOT NULL)
      = (SELECT count(*) FROM x_values x WHERE nullif(x.node_key, '') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM map_nodes n WHERE n.map_id = mp('architecture') AND n.key = x.node_key AND n.item = x.item)))::text || '/'
  || ((SELECT string_agg(refused || ':' || c, ',' ORDER BY refused) FROM (SELECT refused, count(*) c FROM map_values WHERE map_id = mp('architecture') AND refused IS NOT NULL GROUP BY refused) r)
      IS NOT DISTINCT FROM (SELECT string_agg(refused || ':' || c, ',' ORDER BY refused) FROM (SELECT refused, count(*) c FROM x_values WHERE nullif(refused, '') IS NOT NULL GROUP BY refused) r))::text,
  'true/true/true');
SELECT expect('maps-010 the basis column is the node-or-reason column read again, one to one (not loaded)',
  (SELECT string_agg(p, ',' ORDER BY p COLLATE "C") FROM (SELECT DISTINCT basis || '=' || coalesce(nullif(refused, ''), 'node') AS p FROM x_values) x) || '/'
  || (SELECT count(DISTINCT basis) || ':' || count(DISTINCT coalesce(nullif(refused, ''), 'node')) FROM x_values),
  'member=node,triage:building_type=type,triage:element=element,triage:junk=off_field,triage:local=too_local,triage:technique=technique/6:6');
SELECT expect('maps-011 every name, article and gloss of the export is in the map in its language: the glosses as drafts, the articles with their section kept',
  ((SELECT string_agg(lang || ':' || c, ',' ORDER BY lang) FROM (SELECT lang, count(*) c FROM map_texts WHERE map_id = mp('architecture') AND node_id IS NOT NULL AND name IS NOT NULL GROUP BY lang) x)
   = (SELECT string_agg(lang || ':' || c, ',' ORDER BY lang) FROM (SELECT lang, count(DISTINCT key) c FROM x_names GROUP BY lang) x))::text || '/'
  || ((SELECT string_agg(lang || ':' || c, ',' ORDER BY lang) FROM (SELECT lang, count(*) c FROM map_texts WHERE map_id = mp('architecture') AND article IS NOT NULL GROUP BY lang) x)
      = (SELECT string_agg(lang || ':' || c, ',' ORDER BY lang) FROM (SELECT lang, count(DISTINCT key) c FROM x_articles GROUP BY lang) x))::text || '/'
  || ((SELECT count(*) FROM map_texts WHERE map_id = mp('architecture') AND article LIKE '%#%') = (SELECT count(DISTINCT (key, lang)) FROM x_articles WHERE title LIKE '%#%'))::text || '/'
  || ((SELECT count(*) FROM map_texts WHERE map_id = mp('architecture') AND node_id IS NOT NULL AND gloss IS NOT NULL AND gloss_status = 'draft') = (SELECT count(DISTINCT (key, lang)) FROM x_gloss))::text || '/'
  || (SELECT count(*) FROM map_texts WHERE map_id = mp('architecture') AND node_id IS NOT NULL AND gloss IS NOT NULL AND gloss_status IS DISTINCT FROM 'draft'),
  'true/true/true/true/0');
SELECT expect('maps-012 the vocabularies are the map''s own: every class, family, date source, canon reason, AAT identifier and grouping, editor''s flag and related item of the export is a node term, and the classes are counted node by node',
  ((SELECT string_agg(term || ':' || c, ',' ORDER BY term) FROM (SELECT term, count(*) c FROM map_node_terms WHERE map_id = mp('architecture') AND vocab = 'class' GROUP BY term) x)
   = (SELECT string_agg(class || ':' || c, ',' ORDER BY class) FROM (SELECT class, count(*) c FROM x_nodes WHERE nullif(class, '') IS NOT NULL GROUP BY class) x))::text || '/'
  || ((SELECT count(DISTINCT term) || ':' || count(*) FROM map_node_terms WHERE map_id = mp('architecture') AND vocab = 'family')
      = (SELECT count(DISTINCT family) || ':' || count(*) FROM x_nodes WHERE nullif(family, '') IS NOT NULL))::text || '/'
  || ((SELECT string_agg(vocab || ':' || c, ',' ORDER BY vocab) FROM (SELECT vocab, count(*) c FROM map_node_terms WHERE map_id = mp('architecture') AND vocab IN ('date_src', 'date_conf', 'canon') GROUP BY vocab) x)
      = (SELECT string_agg(v || ':' || c, ',' ORDER BY v) FROM (SELECT 'date_src' v, count(*) c FROM x_nodes WHERE nullif(date_src, '') IS NOT NULL
                                                            UNION ALL SELECT 'date_conf', count(*) FROM x_nodes WHERE nullif(date_conf, '') IS NOT NULL
                                                            UNION ALL SELECT 'canon', count(*) FROM x_nodes WHERE nullif(canon, '') IS NOT NULL) x WHERE c > 0))::text || '/'
  || ((SELECT count(*) FROM map_node_terms WHERE map_id = mp('architecture') AND vocab = 'identifier') = (SELECT count(*) FROM x_nodes WHERE nullif(aat, '') IS NOT NULL))::text || '/'
  || ((SELECT count(*) || ':' || count(DISTINCT value) FROM map_node_terms WHERE map_id = mp('architecture') AND vocab = 'grouping')
      = (SELECT count(*) || ':' || count(DISTINCT aat_group_path) FROM x_nodes WHERE nullif(aat_group_path, '') IS NOT NULL))::text || '/'
  || ((SELECT count(*) FROM map_node_terms WHERE map_id = mp('architecture') AND vocab = 'review') = (SELECT count(*) FROM x_nodes WHERE nullif(flag, '') IS NOT NULL))::text || '/'
  || ((SELECT count(*) || ':' || count(DISTINCT node_id) FROM map_node_terms WHERE map_id = mp('architecture') AND vocab = 'related')
      = (SELECT count(*) || ':' || count(DISTINCT key) FROM x_related r WHERE EXISTS (SELECT 1 FROM x_nodes n WHERE n.key = r.key)))::text,
  'true/true/true/true/true/true/true');
SELECT expect('maps-013 dates with their provenance: every open end, undated node and date note of the export is there, the qualifiers as the export''s convention has them, and its historical years the reading of the EDTF',
  ((SELECT count(*) FILTER (WHERE valid_until = '..') || ':' || count(*) FILTER (WHERE years IS NULL) || ':' || count(*) FILTER (WHERE date_note IS NOT NULL)
      FROM map_nodes WHERE map_id = mp('architecture'))
   = (SELECT count(*) FILTER (WHERE edtf_until = '..') || ':' || count(*) FILTER (WHERE nullif(edtf_from, '') IS NULL) || ':' || count(*) FILTER (WHERE nullif(date_fix, '') IS NOT NULL)
        FROM x_nodes))::text || '/'
  || (SELECT count(*) FROM x_nodes x WHERE nullif(x.edtf_from, '') IS NOT NULL
        AND (coalesce(substring(x.edtf_from FROM '[~%?]$'), '') <> CASE WHEN x.date_src = 'wikidata' THEN '' WHEN x.date_conf = 'high' THEN '~' ELSE '%' END
             OR (nullif(x.edtf_until, '') IS NOT NULL AND x.edtf_until <> '..'
                 AND coalesce(substring(x.edtf_until FROM '[~%?]$'), '') <> CASE WHEN x.date_src = 'wikidata' THEN '' WHEN x.date_conf = 'high' THEN '~' ELSE '%' END))) || '/'
  || (SELECT count(*) FROM x_nodes x JOIN map_nodes n ON n.map_id = mp('architecture') AND n.key = x.key
       WHERE nullif(x.start_year, '') IS DISTINCT FROM lower(n.years)::text
          OR nullif(x.end_year, '') IS DISTINCT FROM (upper(n.years) - 1)::text),
  'true/0/0');
SELECT expect('maps-014 nothing dropped: every row of every file is in the map, the spellings of one label that differ only in case one label',
  (SELECT count(*) FROM x_nodes x WHERE NOT EXISTS (SELECT 1 FROM map_nodes n WHERE n.map_id = mp('architecture') AND n.key = x.key AND n.item IS NOT DISTINCT FROM nullif(x.item, ''))) || '/'
  || (SELECT count(*) FROM x_tree t WHERE NOT EXISTS (SELECT 1 FROM map_tree m JOIN map_nodes n ON n.id = m.node_id JOIN map_nodes p ON p.id = m.parent_id
                                                       WHERE m.map_id = mp('architecture') AND n.key = t.key AND p.key = t.parent_key AND m.why = t.why)) || '/'
  || (SELECT count(*) FROM x_links l WHERE NOT EXISTS (SELECT 1 FROM map_edges k JOIN map_nodes a ON a.id = k.node_id JOIN map_nodes b ON b.id = k.target_id
                                                         WHERE a.key = l.from_key AND b.key = l.to_key AND k.kind = l.kind AND k.why IS NOT DISTINCT FROM nullif(l.why, '') AND k.map_id = mp('architecture'))) || '/'
  || (SELECT count(*) FROM x_names x WHERE NOT EXISTS (SELECT 1 FROM map_texts t JOIN map_nodes n ON n.id = t.node_id WHERE n.map_id = mp('architecture') AND n.key = x.key AND t.lang = x.lang AND t.name = x.name)) || '/'
  || (SELECT count(*) FROM x_articles x WHERE NOT EXISTS (SELECT 1 FROM map_texts t JOIN map_nodes n ON n.id = t.node_id WHERE n.map_id = mp('architecture') AND n.key = x.key AND t.lang = x.lang AND t.article = x.title)) || '/'
  || (SELECT count(*) FROM x_gloss x WHERE x.status <> 'curator_note' OR NOT EXISTS (SELECT 1 FROM map_texts t JOIN map_nodes n ON n.id = t.node_id WHERE n.map_id = mp('architecture') AND n.key = x.key AND t.lang = x.lang AND t.gloss = x.text)) || '/'
  || (SELECT count(*) FROM x_regions x WHERE NOT EXISTS (SELECT 1 FROM map_node_terms t JOIN map_nodes n ON n.id = t.node_id WHERE n.map_id = mp('architecture') AND n.key = x.key AND t.vocab = 'region' AND lower(t.term) = lower(x.region_label))) || '/'
  || (SELECT count(*) FROM x_related x WHERE NOT EXISTS (SELECT 1 FROM map_node_terms t JOIN map_nodes n ON n.id = t.node_id WHERE n.map_id = mp('architecture') AND n.key = x.key AND t.vocab = 'related' AND t.value = x.item)
                                         OR NOT EXISTS (SELECT 1 FROM item_labels l WHERE l.item = x.item AND l.lang = 'en' AND l.label = x.label)) || '/'
  || (SELECT count(*) FROM x_values x WHERE NOT EXISTS (SELECT 1 FROM map_nodes n WHERE n.map_id = mp('architecture') AND n.key = x.node_key AND n.item = x.item)
                                        AND NOT EXISTS (SELECT 1 FROM map_values v LEFT JOIN map_nodes n ON n.id = v.node_id
                                                         WHERE v.map_id = mp('architecture') AND v.feed = x.property AND v.item = x.item
                                                           AND n.key IS NOT DISTINCT FROM nullif(x.node_key, '') AND v.refused IS NOT DISTINCT FROM nullif(x.refused, ''))) || '/'
  || (SELECT count(*) FROM x_values x WHERE nullif(x.label_en, '') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM item_labels l WHERE l.item = x.item AND l.lang = 'en' AND l.label = x.label_en)) || '/'
  || (SELECT count(*) FROM x_nodes x JOIN map_nodes n ON n.map_id = mp('architecture') AND n.key = x.key
       WHERE nullif(x.name_en, '') IS DISTINCT FROM (SELECT t.name FROM map_texts t WHERE t.node_id = n.id AND t.lang = 'en')) || '/'
  || ((SELECT count(*) FROM map_terms WHERE map_id = mp('architecture') AND vocab = 'region') = (SELECT count(DISTINCT lower(region_label)) FROM x_regions))::text,
  '0/0/0/0/0/0/0/0/0/0/0/true');
SELECT expect('maps-015 the labels: one per spelling folded; those the curator''s lookup resolves each to one key, the others asked of it and never guessed; a node with no resolved label has no country',
  ((SELECT count(*) FROM map_terms WHERE map_id = mp('architecture') AND vocab = 'region') = (SELECT count(DISTINCT lower(region_label)) FROM x_regions))::text || '/'
  || ((SELECT count(*) FROM map_terms WHERE map_id = mp('architecture') AND vocab = 'region' AND region_key_id IS NOT NULL) > 0)::text || '/'
  || ((SELECT count(*) FROM map_asks() WHERE ask = 'map_label' AND map_id = mp('architecture'))
      = (SELECT count(*) FROM map_terms WHERE map_id = mp('architecture') AND vocab = 'region' AND region_key_id IS NULL))::text || '/'
  || (SELECT count(*) FROM (SELECT n.id FROM map_nodes n
                             WHERE n.map_id = mp('architecture')
                               AND EXISTS (SELECT 1 FROM map_node_terms t WHERE t.node_id = n.id AND t.vocab = 'region')
                               AND NOT EXISTS (SELECT 1 FROM map_node_terms t JOIN map_terms m ON m.map_id = t.map_id AND m.vocab = t.vocab AND m.term = t.term
                                                WHERE t.node_id = n.id AND t.vocab = 'region' AND m.region_key_id IS NOT NULL)
                             ORDER BY n.key LIMIT 25) u
       WHERE EXISTS (SELECT 1 FROM node_countries(u.id))),
  'true/true/true/0');
-- the import's write path ends with the opener, which asks what the import marked due
SELECT t_open_due() >= 0;
SELECT expect('maps-016 the review queue holds the editor''s open flags and the provisional off_field refusals, as questions a curator answers',
  (open_asks('architecture', 'map_flag') = (SELECT count(*) FROM x_nodes WHERE nullif(flag, '') IS NOT NULL))::text || '/'
  || (open_asks('architecture', 'map_reason') = (SELECT count(*) FROM x_values WHERE refused = 'off_field'))::text || '/'
  || ((SELECT count(*) FROM questions WHERE ask IN ('map_flag', 'map_reason') AND closed_at IS NULL AND opener = 'pass')
      = open_asks('architecture', 'map_flag') + open_asks('architecture', 'map_reason'))::text,
  'true/true/true');
SELECT expect('maps-017 drawn in English: a node is named in the reader''s language, then in any other; in Russian, every node that has a Russian name; no gloss for a traveller until reviewed, every English one for a curator; the AAT grouping always with its credit',
  (((SELECT string_agg(name_lang || ':' || c, ',' ORDER BY name_lang) FROM (SELECT name_lang, count(*) c FROM map_draw(mp('architecture'), '{en}') GROUP BY name_lang) x)
    IS NOT DISTINCT FROM (SELECT string_agg(l || ':' || c, ',' ORDER BY l) FROM (SELECT 'en' l, count(DISTINCT key) c FROM x_names WHERE lang = 'en'
                                                                                 UNION ALL SELECT 'ru', count(DISTINCT r.key) FROM x_names r WHERE r.lang = 'ru' AND NOT EXISTS (SELECT 1 FROM x_names e WHERE e.key = r.key AND e.lang = 'en')) x WHERE c > 0)))::text || '/'
  || ((SELECT txt FROM map_text(mp('architecture'), (SELECT n.id FROM map_nodes n WHERE n.map_id = mp('architecture') AND n.key = (SELECT min(r.key COLLATE "C") FROM x_names r WHERE r.lang = 'ru' AND NOT EXISTS (SELECT 1 FROM x_names e WHERE e.key = r.key AND e.lang = 'en'))), NULL, NULL, '{en}', 'name'))
      IS NOT DISTINCT FROM (SELECT name FROM x_names WHERE lang = 'ru' AND key = (SELECT min(r.key COLLATE "C") FROM x_names r WHERE r.lang = 'ru' AND NOT EXISTS (SELECT 1 FROM x_names e WHERE e.key = r.key AND e.lang = 'en'))))::text || '/'
  || ((SELECT count(*) FILTER (WHERE name_lang = 'ru') FROM map_draw(mp('architecture'), '{ru}')) = (SELECT count(DISTINCT key) FROM x_names WHERE lang = 'ru'))::text || '/'
  || (SELECT count(gloss) FROM map_draw(mp('architecture'), '{en}')) || ':' || ((SELECT count(gloss) FROM map_draw(mp('architecture'), '{en}', true)) = (SELECT count(DISTINCT key) FROM x_gloss WHERE lang = 'en'))::text || '/'
  || ((SELECT count(*) FROM map_draw(mp('architecture'), '{en}') d, jsonb_array_elements(d.terms) e WHERE e->>'vocab' = 'grouping' AND e->>'credit' = 'Getty Art & Architecture Thesaurus' AND e->>'licence' = 'ODC-By-1.0')
      = (SELECT count(*) FROM x_nodes WHERE nullif(aat_group_path, '') IS NOT NULL))::text,
  'true/true/true/0:true/true');
SAVEPOINT m_card;
INSERT INTO map_nodes (map_id, key) VALUES (mp('architecture'), 'x:card_fixture');
INSERT INTO map_texts (map_id, node_id, lang, name) SELECT mp('architecture'), id, 'ru', 'карточка (fixture)' FROM map_nodes WHERE map_id = mp('architecture') AND key = 'x:card_fixture';
INSERT INTO map_texts (map_id, node_id, lang, article) SELECT mp('architecture'), id, 'en', 'Card page#Section' FROM map_nodes WHERE map_id = mp('architecture') AND key = 'x:card_fixture';
INSERT INTO map_node_terms (map_id, node_id, vocab, term, value) SELECT mp('architecture'), id, 'related', 'item', v FROM map_nodes, unnest(ARRAY['Q9000002', 'Q9000001']) v WHERE map_id = mp('architecture') AND key = 'x:card_fixture';
SELECT expect('maps-018 a node''s card in its reader''s order: a node with no item and no English name, in Russian, with its article''s section and its related items',
  (SELECT txt FROM map_text(mp('architecture'), nd('architecture', 'x:card_fixture'), NULL, NULL, '{ru,en}', 'name')) || ' / '
  || (SELECT txt FROM map_text(mp('architecture'), nd('architecture', 'x:card_fixture'), NULL, NULL, '{ru,en}', 'article')) || ' / '
  || (SELECT string_agg(e->>'value', ',' ORDER BY e->>'value') FROM map_draw(mp('architecture')) d, jsonb_array_elements(d.terms) e WHERE d.key = 'x:card_fixture' AND e->>'vocab' = 'related'),
  'карточка (fixture) / Card page#Section / Q9000001,Q9000002');
ROLLBACK TO m_card;
SELECT expect('maps-019 the nodes of a class, the seed of a map of that class, are found by the map''s own term: every class term finds the nodes the export gives it',
  ((SELECT string_agg(term || ':' || c, ',' ORDER BY term) FROM (SELECT term, count(*) c FROM map_node_terms WHERE map_id = mp('architecture') AND vocab = 'class' GROUP BY term) x)
   IS NOT DISTINCT FROM (SELECT string_agg(class || ':' || c, ',' ORDER BY class) FROM (SELECT class, count(*) c FROM x_nodes WHERE nullif(class, '') IS NOT NULL GROUP BY class) x))::text, 'true');
SELECT expect('maps-020 the map''s own words per language: its name; a family and a class are drawn to a traveller by their labels, in Russian too by the map''s English where it has no Russian, and the editor''s date words, unlabelled, to a curator only',
  ((SELECT txt FROM map_text(mp('architecture'), NULL, NULL, NULL, '{ru}', 'name')) IS NOT DISTINCT FROM (SELECT j->>'name' FROM x_map))::text || '/'
  || (SELECT count(*) FROM (SELECT d.key, e->>'label' AS label FROM map_draw(mp('architecture'), '{ru}') d, jsonb_array_elements(d.terms) e WHERE e->>'vocab' = 'family') f JOIN x_nodes x ON x.key = f.key
       WHERE f.label IS DISTINCT FROM (SELECT t.name FROM map_texts t WHERE t.map_id = mp('architecture') AND t.vocab = 'family' AND t.term = x.family AND t.lang = 'en')) || '/'
  || (SELECT count(*) FROM (SELECT d.key, e->>'label' AS label FROM map_draw(mp('architecture'), '{ru}') d, jsonb_array_elements(d.terms) e WHERE e->>'vocab' = 'class') f JOIN x_nodes x ON x.key = f.key
       WHERE f.label IS DISTINCT FROM (SELECT t.name FROM map_texts t WHERE t.map_id = mp('architecture') AND t.vocab = 'class' AND t.term = x.class AND t.lang = 'ru')) || '/'
  || (SELECT count(*) FROM map_draw(mp('architecture'), '{en}') d, jsonb_array_elements(d.terms) e WHERE e->>'vocab' IN ('date_src', 'date_conf', 'canon')) || ':'
  || ((SELECT count(*) FROM map_draw(mp('architecture'), '{en}', true) d, jsonb_array_elements(d.terms) e WHERE e->>'vocab' IN ('date_src', 'date_conf', 'canon'))
      = (SELECT count(*) FROM map_node_terms WHERE map_id = mp('architecture') AND vocab IN ('date_src', 'date_conf', 'canon')))::text,
  'true/0/0/0:true');
SELECT expect('maps-021 the map says which snapshot it holds and whose it is, and groups by a vocabulary it has',
  (SELECT imported_from || ' / ' || imported_on || ' / ' || source_credit || ' ' || source_licence || ' / ' || grouped_by FROM maps WHERE id = mp('architecture')),
  (SELECT split_part(j->>'source', ', built ', 1) || ' / ' || (split_part(j->>'source', ', built ', 2))::date || ' / Wikidata CC0-1.0 / family' FROM x_map));
ROLLBACK TO m_export;
SET LOCAL smoke.dir = '/w/smoke/fixtures/architecture/';
\ir fixtures/import-architecture.sql
-- its editor publishes it, so a traveller and a signed-out reader read it (maps_shown())
UPDATE maps SET is_public = true WHERE id = mp('architecture');
SELECT expect_error('maps-022 and no vocabulary it lacks', format('UPDATE maps SET grouped_by = %L WHERE id = %s', 'period', mp('architecture')), '23514');
SELECT expect_error('maps-023 a label is one term whatever its case', format('INSERT INTO map_terms (map_id, vocab, term) VALUES (%s, %L, %L)', mp('architecture'), 'region', 'WORLDWIDE'), '23505');

-- ---------------------------------------------------------------- the four other maps, rows only
-- art movements (#913): Wikidata's items and dates. The Italian Renaissance (1350-1700) is a scale of three phases, the
-- Early Renaissance (1420-1500), the High Renaissance (1494-1527) and Mannerism (1520-1600), under the Renaissance
-- (1400-1650), which is no scale; the Baroque (1590-1750) grew from Mannerism; Gothic art (1140-1530) and Impressionism
-- (undated) stand alone. Archaeological periods (#914): Egypt's and Mesopotamia's scales side by side, Mesopotamia's a
-- tradition of its land (bounded). Geological time: the ICS scale (chart 2023/09), the Proterozoic and the Phanerozoic,
-- from the Paleozoic to the Cambrian's stages and the Permian, and down the Cenozoic to the Eocene (EDTF's long year).
-- Animal species: three taxa below Cetacea, named by their items' labels alone (read 2026-11-19). Each map's tree is
-- its kind "broader". Each feed names the subjects it reads: archaeology reads P2348 of the Archaeology kind's places
-- (and of every offered work), so a World Heritage Site's geological period asks it nothing; geology reads its three
-- properties of World Heritage places and asks nothing, its chart being closed; species reads the class objects of the
-- wildlife kind.
INSERT INTO maps (slug, drawn_as, is_public) VALUES ('movements', 'tree', true), ('archaeology', 'timeline', true), ('geology', 'timeline', true), ('species', 'tree', true);
INSERT INTO map_texts (map_id, lang, name) VALUES (mp('movements'), 'en', 'Art movements'), (mp('archaeology'), 'en', 'Archaeological periods'),
  (mp('geology'), 'en', 'Geological time'), (mp('species'), 'en', 'Animal species'), (mp('species'), 'ru', 'Виды животных');
INSERT INTO map_terms (map_id, vocab, term, counts, single, acyclic, tree)
SELECT m.id, 'link', 'broader', true, true, true, true FROM maps m WHERE m.slug <> 'architecture';
INSERT INTO map_terms (map_id, vocab, term, counts, single, acyclic, tree) VALUES
  (mp('movements'), 'link', 'descends_from', false, true, true, false);
INSERT INTO map_terms (map_id, vocab, term) VALUES
  (mp('movements'), 'region', 'Italy'), (mp('movements'), 'refusal', 'off_field'),
  (mp('archaeology'), 'region', 'Egypt'), (mp('archaeology'), 'region', 'Mesopotamia'), (mp('archaeology'), 'refusal', 'off_field'),
  (mp('geology'), 'refusal', 'superseded'), (mp('species'), 'refusal', 'off_field');
INSERT INTO map_texts (map_id, vocab, term, lang, name) VALUES
  (mp('movements'), 'link', 'descends_from', 'en', 'grew from'), (mp('movements'), 'refusal', 'off_field', 'en', 'not an art movement'),
  (mp('archaeology'), 'refusal', 'off_field', 'en', 'not an archaeological period or culture'),
  (mp('geology'), 'refusal', 'superseded', 'en', 'a division the chart no longer uses'), (mp('species'), 'refusal', 'off_field', 'en', 'not an animal taxon');
INSERT INTO map_feeds (map_id, feed, subjects, asks) VALUES
  (mp('movements'), 'P135', '{work,place}', true),
  (mp('archaeology'), 'P2348', '{place,work}', true), (mp('archaeology'), 'P2596', '{place,work}', true),
  (mp('archaeology'), 'found_at', '{work}', true),
  (mp('geology'), 'P523', '{place}', false), (mp('geology'), 'P524', '{place}', false), (mp('geology'), 'P2348', '{place}', false),
  (mp('species'), 'own_item', '{class}', true);
INSERT INTO map_feed_kinds (map_id, feed, kind_id) VALUES
  (mp('archaeology'), 'P2348', 5), (mp('geology'), 'P523', 1), (mp('geology'), 'P524', 1), (mp('geology'), 'P2348', 1),
  (mp('species'), 'own_item', 11);
SELECT t_node('movements', 'Renaissance', 'Q4692', '1400', '1650'),
       t_node('movements', 'Italian Renaissance', 'Q1404472', '1350', '1700', true, 'Renaissance'),
       t_node('movements', 'Early Renaissance', 'Q1472236', '1420', '1500', false, 'Italian Renaissance'),
       t_node('movements', 'High Renaissance', 'Q1474884', '1494', '1527', false, 'Italian Renaissance'),
       t_node('movements', 'Mannerism', 'Q131808', '1520', '1600', false, 'Italian Renaissance'),
       t_node('movements', 'Baroque', 'Q37853', '1590', '1750'), t_node('movements', 'Gothic art', 'Q46825', '1140', '1530'),
       t_node('movements', 'Impressionism', 'Q40415', NULL, NULL);
INSERT INTO map_edges (map_id, node_id, kind, target_id) VALUES
  (mp('movements'), nd('movements', 'High Renaissance'), 'descends_from', nd('movements', 'Early Renaissance')),
  (mp('movements'), nd('movements', 'Mannerism'), 'descends_from', nd('movements', 'High Renaissance')),
  (mp('movements'), nd('movements', 'Baroque'), 'descends_from', nd('movements', 'Mannerism'));
SELECT t_node('archaeology', 'Egyptian chronology', NULL, NULL, NULL, true),
       t_node('archaeology', 'Prehistoric Egypt', 'Q208520', '-40000', '-3099', true, 'Egyptian chronology'),
       t_node('archaeology', 'Predynastic Period of Egypt', 'Q714601', '-6500', '-3099', false, 'Prehistoric Egypt'),
       t_node('archaeology', 'Early Dynastic Period of Egypt', 'Q187979', '-3099', '-2685', false, 'Egyptian chronology'),
       t_node('archaeology', 'First Dynasty of Egypt', 'Q203859', NULL, NULL, false, 'Early Dynastic Period of Egypt'),
       t_node('archaeology', 'Second Dynasty of Egypt', 'Q207778', NULL, NULL, false, 'Early Dynastic Period of Egypt'),
       t_node('archaeology', 'Old Kingdom of Egypt', 'Q177819', '-2706', '-2215', false, 'Egyptian chronology');
SELECT t_node('archaeology', 'Mesopotamian chronology', NULL, NULL, NULL, true),
       t_node('archaeology', 'Uruk period', 'Q731494', '-3999', '-3099', false, 'Mesopotamian chronology'),
       t_node('archaeology', 'Jemdet Nasr period', 'Q428101', '-3099', '-2899', false, 'Mesopotamian chronology'),
       t_node('archaeology', 'Early Dynastic period', 'Q716742', '-2900', '-2349', false, 'Mesopotamian chronology'),
       t_node('archaeology', 'Akkad period', 'Q419594', '-2349', '-2199', false, 'Mesopotamian chronology');
UPDATE map_nodes SET bounded = true WHERE id = nd('archaeology', 'Mesopotamian chronology');
INSERT INTO map_node_terms (map_id, node_id, vocab, term) VALUES
  (mp('movements'), nd('movements', 'Italian Renaissance'), 'region', 'Italy'),
  (mp('archaeology'), nd('archaeology', 'Egyptian chronology'), 'region', 'Egypt'),
  (mp('archaeology'), nd('archaeology', 'Mesopotamian chronology'), 'region', 'Mesopotamia');
UPDATE map_terms SET region_key_id = t_canon_key('mirror:ITA'), decided_by = 1, decided_at = now() WHERE map_id = mp('movements') AND vocab = 'region' AND term = 'Italy';
UPDATE map_terms SET region_key_id = t_canon_key('mirror:EGY'), decided_by = 1, decided_at = now() WHERE map_id = mp('archaeology') AND vocab = 'region' AND term = 'Egypt';
UPDATE map_terms SET region_key_id = t_view_key(:mesopotamia), decided_by = 1, decided_at = now() WHERE map_id = mp('archaeology') AND vocab = 'region' AND term = 'Mesopotamia';
-- P2596's cultures: ancient Egypt's culture (Q634708) and Sumer (Q35355) land on their scales; the Uruk period, a node's
-- own item, needs no row
INSERT INTO map_values (map_id, feed, item, node_id) VALUES
  (mp('archaeology'), 'P2596', 'Q634708', nd('archaeology', 'Egyptian chronology')),
  (mp('archaeology'), 'P2596', 'Q35355', nd('archaeology', 'Mesopotamian chronology'));
-- the ICS chart (2023/09): each boundary as the chart gives it, so a period ends where the next begins
SELECT t_node('geology', 'Geologic time scale (ICS)', 'Q63463770', NULL, NULL, true),
       t_node('geology', 'Proterozoic', 'Q104162', 'Y-2500000000~', 'Y-538800000~', false, 'Geologic time scale (ICS)'),
       t_node('geology', 'Phanerozoic', 'Q101313', 'Y-538800000~', '..', true, 'Geologic time scale (ICS)'),
       t_node('geology', 'Paleozoic', 'Q75507', 'Y-538800000~', 'Y-251902000~', true, 'Phanerozoic'),
       t_node('geology', 'Cambrian', 'Q79064', 'Y-538800000~', 'Y-486850000~', true, 'Paleozoic'),
       t_node('geology', 'Terreneuvian', 'Q515287', 'Y-538800000~', 'Y-521000000~', false, 'Cambrian'),
       t_node('geology', 'Cambrian Series 2', 'Q5025303', 'Y-521000000~', 'Y-506500000~', false, 'Cambrian'),
       t_node('geology', 'Miaolingian', 'Q5025304', 'Y-506500000~', 'Y-497000000~', true, 'Cambrian'),
       t_node('geology', 'Wuliuan', 'Q5025311', 'Y-506500000~', 'Y-504500000~', false, 'Miaolingian'),
       t_node('geology', 'Drumian', 'Q43712', 'Y-504500000~', 'Y-500500000~', false, 'Miaolingian'),
       t_node('geology', 'Guzhangian', 'Q43667', 'Y-500500000~', 'Y-497000000~', false, 'Miaolingian'),
       t_node('geology', 'Furongian', 'Q1269670', 'Y-497000000~', 'Y-486850000~', false, 'Cambrian');
SELECT t_node('geology', 'Ordovician', 'Q62100', 'Y-486850000~', 'Y-443100000~', false, 'Paleozoic'),
       t_node('geology', 'Silurian', 'Q62412', 'Y-443100000~', 'Y-419620000~', false, 'Paleozoic'),
       t_node('geology', 'Devonian', 'Q65955', 'Y-419620000~', 'Y-358860000~', false, 'Paleozoic'),
       t_node('geology', 'Carboniferous', 'Q133738', 'Y-358860000~', 'Y-298900000~', false, 'Paleozoic'),
       t_node('geology', 'Permian', 'Q76402', 'Y-298900000~', 'Y-251902000~', false, 'Paleozoic'),
       t_node('geology', 'Cenozoic', 'Q102416', 'Y-66000000~', '..', true, 'Phanerozoic'),
       t_node('geology', 'Paleogene', 'Q55810', 'Y-66000000~', 'Y-23030000~', true, 'Cenozoic'),
       t_node('geology', 'Eocene', 'Q76274', 'Y-56000000~', 'Y-33900000~', false, 'Paleogene');
-- the Lower Cambrian, a division the chart no longer uses, refused
INSERT INTO map_values (map_id, feed, item, refused) VALUES (mp('geology'), 'P2348', 'Q14496059', 'superseded');
-- the fifth map: rows only. Its nodes are items, its names the items' labels, its feed the subject's own item
INSERT INTO map_nodes (map_id, key, item) VALUES (mp('species'), 'Q160', 'Q160'), (mp('species'), 'Q168366', 'Q168366'),
  (mp('species'), 'Q144144', 'Q144144'), (mp('species'), 'Q132905', 'Q132905');
INSERT INTO map_edges (map_id, node_id, kind, target_id) VALUES
  (mp('species'), nd('species', 'Q168366'), 'broader', nd('species', 'Q160')), (mp('species'), nd('species', 'Q144144'), 'broader', nd('species', 'Q160')),
  (mp('species'), nd('species', 'Q132905'), 'broader', nd('species', 'Q168366'));
INSERT INTO item_labels (item, lang, label, read_at) VALUES
  ('Q160', 'en', 'Cetacea', '2026-11-19'), ('Q160', 'ru', 'китообразные', '2026-11-19'),
  ('Q168366', 'en', 'Mysticeti', '2026-11-19'), ('Q168366', 'ru', 'усатые киты', '2026-11-19'),
  ('Q144144', 'en', 'Odontoceti', '2026-11-19'), ('Q144144', 'ru', 'зубатые киты', '2026-11-19'),
  ('Q132905', 'en', 'humpback whale', '2026-11-19'), ('Q132905', 'ru', 'Горбатый кит', '2026-11-19')
ON CONFLICT DO NOTHING;
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-024 five maps, each fed by the properties its rows name, for the subjects and kinds they name, the closed chart asking nothing',
  (SELECT string_agg(m.slug || ':' || f.feed || '{' || array_to_string(f.subjects, ',') || '}' || coalesce('k' || (SELECT string_agg(fk.kind_id::text, ',' ORDER BY fk.kind_id) FROM map_feed_kinds fk WHERE fk.map_id = f.map_id AND fk.feed = f.feed), '')
                     || CASE WHEN f.asks THEN '' ELSE ':closed' END, ' ' ORDER BY m.id, f.feed COLLATE "C") FROM map_feeds f JOIN maps m ON m.id = f.map_id),
  'architecture:P149{place,class}k1,2,3,4,5,6,7,8,9,10 movements:P135{work,place} archaeology:P2348{place,work}k5 archaeology:P2596{place,work} archaeology:found_at{work} geology:P2348{place}k1:closed geology:P523{place}k1:closed geology:P524{place}k1:closed species:own_item{class}k11');
SELECT expect('maps-025 containment and descent kept apart, and every revival kept: Gothic architecture is under medieval architecture and descends from Romanesque; Gothic Revival descends from Romantic architecture and revives Gothic; Rundbogenstil revives three',
  (SELECT nm(up_of(n.id)) || '/' || (SELECT nm(l.target_id) FROM map_edges l WHERE l.node_id = n.id AND l.kind = 'descends_from') FROM map_nodes n WHERE n.id = nd('architecture', 'Q176483')) || ' | '
  || (SELECT string_agg(l.kind || ':' || nm(l.target_id), ',' ORDER BY l.kind, nm(l.target_id) COLLATE "C") FROM map_edges l WHERE l.node_id = nd('architecture', 'Q186363') AND l.kind <> 'variant_of') || ' | '
  || (SELECT string_agg(nm(l.target_id), ',' ORDER BY nm(l.target_id) COLLATE "C") FROM map_edges l WHERE l.node_id = nd('architecture', 'Q1755128') AND l.kind = 'revival_of'),
  'medieval architecture/Romanesque architecture | descends_from:Romantic architecture,influenced_by:Gothic Survival architecture,influenced_by:picturesque,revival_of:Gothic architecture | Early Christian architecture,Italian Renaissance architecture,Romanesque architecture');
SELECT expect('maps-026 a node''s years beyond the day axis, read by the model''s one parser: the Cambrian', (SELECT years::text FROM map_nodes WHERE id = nd('geology', 'Cambrian')), '[-538800000,-486849999)');
SELECT expect('maps-027 and BC years on the same axis: the Early Dynastic Period of Egypt', (SELECT years::text FROM map_nodes WHERE id = nd('archaeology', 'Early Dynastic Period of Egypt')), '[-3099,-2684)');
SELECT expect_error('maps-028 a statement''s date keeps the day axis: no long year', format('SELECT t_say(t_cur(t_place()), %L, NULL, NULL, %L)', 'stood', 'Y-538800000'), '23514');
SELECT expect('maps-029 one parser: it reads the long year, the third qualifier and a work''s day alike, and a long year is no day',
  edtf_ok('Y-538800000~')::text || '/' || edtf_ok('-2499%')::text || '/' || edtf_ok('Y-5388')::text || '/' || edtf_year('Y-538800000~', true) || '/'
  || edtf_year('-2499%', true) || '/' || edtf_year('19XX', false) || '/' || (edtf_day('1503', true) = civil_day(1503, 1, 1))::text,
  'true/true/false/-538800000/-2499/1999/true');
SELECT expect_error('maps-030 a long year asks a day of nothing', 'SELECT edtf_day(''Y-538800000~'', true)', '23514');
SELECT expect_error('maps-031 a node is never under itself: medieval architecture under its own Brick Gothic', format('INSERT INTO map_edges (map_id, node_id, kind, target_id) VALUES (%s, %s, %L, %s)', mp('architecture'), nd('architecture', 'Q1349760'), 'variant_of', nd('architecture', 'Q695863')), '23514');
SELECT expect_error('maps-032 and has one container: Brick Gothic is under Gothic architecture only', format('INSERT INTO map_edges (map_id, node_id, kind, target_id) VALUES (%s, %s, %L, %s)', mp('architecture'), nd('architecture', 'Q695863'), 'variant_of', nd('architecture', 'Q1349760')), '23505');
SELECT expect_error('maps-033 a counting edge never closes a cycle with the tree: Gothic architecture also in Brick Gothic', format('INSERT INTO map_edges (map_id, node_id, kind, target_id) VALUES (%s, %s, %L, %s)', mp('architecture'), nd('architecture', 'Q176483'), 'also_in', nd('architecture', 'Q695863')), '23514');
SELECT expect_error('maps-034 an edge joins nodes of its own map', format('INSERT INTO map_edges (map_id, node_id, kind, target_id) VALUES (%s, %s, %L, %s)', mp('architecture'), nd('architecture', 'Q695863'), 'also_in', nd('movements', 'Renaissance')), '23503');
SELECT expect_error('maps-035 the classification''s role is a property', format('SELECT t_cls(t_cur(t_place()), %L, %L, k => %L)', 'style', 'Q176483', 'style:Q176483'), '23514');
SELECT expect_error('maps-036 and it has one', format('SELECT t_cls(t_cur(t_place()), NULL, %L, k => %L)', 'Q176483', 'Q176483'), '23514');
SELECT expect_error('maps-037 an answer is a node or a reason, never both', format('INSERT INTO map_values (map_id, feed, item, node_id, refused) VALUES (%s, %L, %L, %s, %L)', mp('architecture'), 'P149', 'Q2', nd('architecture', 'Q695863'), 'type'), '23514');
SELECT expect_error('maps-038 an inverted period is refused', format('INSERT INTO map_nodes (map_id, key, valid_from, valid_until) VALUES (%s, %L, %L, %L)', mp('architecture'), 'x:backwards', '1500', '1400'), '22000');
SELECT expect_error('maps-039 a feed reads places, works or class objects', format('INSERT INTO map_feeds (map_id, feed, subjects) VALUES (%s, %L, %L)', mp('geology'), 'P31', '{species}'), '23514');
SELECT expect_error('maps-040 of kinds that exist, by key', format('INSERT INTO map_feed_kinds (map_id, feed, kind_id) VALUES (%s, %L, %s)', mp('geology'), 'P523', 9999), '23503');
SELECT expect_error('maps-041 and a feed that is no property is a place field of works', format('INSERT INTO map_feeds (map_id, feed, subjects) VALUES (%s, %L, %L)', mp('geology'), 'location', '{work}'), '23514');
SELECT expect_error('maps-042 an edge kind is the map''s own vocabulary: the movements map has no revival_of', format('INSERT INTO map_edges (map_id, node_id, kind, target_id) VALUES (%s, %s, %L, %s)', mp('movements'), nd('movements', 'Mannerism'), 'revival_of', nd('movements', 'Early Renaissance')), '23503');
SELECT expect_error('maps-043 descends_from is single on this map: Gothic architecture descends from Romanesque only', format('INSERT INTO map_edges (map_id, node_id, kind, target_id) VALUES (%s, %s, %L, %s)', mp('architecture'), nd('architecture', 'Q176483'), 'descends_from', nd('architecture', 'Q47591')), '23514');
SELECT expect_error('maps-044 revival_of closes no cycle: Gothic architecture is no revival of Gothic Revival', format('INSERT INTO map_edges (map_id, node_id, kind, target_id) VALUES (%s, %s, %L, %s)', mp('architecture'), nd('architecture', 'Q176483'), 'revival_of', nd('architecture', 'Q186363')), '23514');
SELECT expect_error('maps-045 an edge kind may not become single while a node has two: revival_of', format('UPDATE map_terms SET single = true WHERE map_id = %s AND vocab = %L AND term = %L', mp('architecture'), 'link', 'revival_of'), '23514');
SELECT expect_error('maps-046 nor acyclic while its edges close a cycle: the mutual pairs of influenced_by', format('UPDATE map_terms SET acyclic = true WHERE map_id = %s AND vocab = %L AND term = %L', mp('architecture'), 'link', 'influenced_by'), '23514');
SAVEPOINT m_m7b;
-- a drawn kind holding the edge Baroque to Impressionism over a counting one from Impressionism to Baroque (fixture)
INSERT INTO map_terms (map_id, vocab, term, counts, single, acyclic, tree) VALUES (mp('movements'), 'link', 'also_in', true, false, true, false),
  (mp('movements'), 'link', 'echoes', false, false, true, false);
INSERT INTO map_edges (map_id, node_id, kind, target_id) VALUES (mp('movements'), nd('movements', 'Impressionism'), 'also_in', nd('movements', 'Baroque')),
  (mp('movements'), nd('movements', 'Impressionism'), 'also_in', nd('movements', 'Gothic art')),
  (mp('movements'), nd('movements', 'Baroque'), 'echoes', nd('movements', 'Impressionism'));
SELECT expect_error('maps-047 nor counting while it closes a cycle with the counting edges: Baroque would count under Impressionism and Impressionism under Baroque',
  format('UPDATE map_terms SET counts = true WHERE map_id = %s AND vocab = %L AND term = %L', mp('movements'), 'link', 'echoes'), '23514');
-- the tree closing a cycle through a counting edge: Impressionism also counted in Gothic art, Gothic art put under
-- Impressionism; the tree's own edges alone close none
SELECT expect_error('maps-048 a tree edge never closes a cycle with the counting edges', format('INSERT INTO map_edges (map_id, node_id, kind, target_id) VALUES (%s, %s, %L, %s)',
  mp('movements'), nd('movements', 'Gothic art'), 'broader', nd('movements', 'Impressionism')), '23514');
ROLLBACK TO SAVEPOINT m_m7b;
SELECT expect_error('maps-049 an edge moved is checked as one written: a node moved under its own child closes a cycle', format('UPDATE map_edges SET target_id = %s WHERE node_id = %s AND tree',
  (SELECT min(t.node_id) FROM map_tree t WHERE t.parent_id = (SELECT min(u.node_id) FROM map_tree u JOIN map_tree c ON c.parent_id = u.node_id WHERE u.map_id = mp('architecture'))),
  (SELECT min(u.node_id) FROM map_tree u JOIN map_tree c ON c.parent_id = u.node_id WHERE u.map_id = mp('architecture'))), '23514');
SELECT expect_error('maps-050 a place field of works feeds works only', format('INSERT INTO map_feeds (map_id, feed, subjects) VALUES (%s, %L, %L)', mp('archaeology'), 'found_at', '{place}'), '23514');
SELECT expect('maps-051 the chart has no gap: 419.4 million years ago is the Devonian, and the Silurian ends in the year it begins; the Grand Canyon''s Vishnu Schist, 1.75 billion years old, is in the Proterozoic',
  (SELECT string_agg(nm(s.node_id), ',') FROM scale_at(mp('geology'), 'Y-419400000') s) || '/'
  || (SELECT (upper(s.years) - 1 = lower(d.years))::text FROM map_nodes s, map_nodes d WHERE s.id = nd('geology', 'Silurian') AND d.id = nd('geology', 'Devonian')) || '/'
  || (SELECT string_agg(nm(s.node_id), ',') FROM scale_at(mp('geology'), 'Y-1750000000') s),
  'Devonian/true/Proterozoic');
SELECT expect('maps-052 a year on a scale under a node that is none: 1503 is the High Renaissance',
  (SELECT string_agg(nm(s.scale_id) || ':' || nm(s.node_id), ',') FROM scale_at(mp('movements'), '1503') s), 'Italian Renaissance:High Renaissance');

-- the smoke's own catalogue is read by the maps' feeds as well, so a coverage case counts what this part adds to it
CREATE TEMP TABLE m_cov0 AS SELECT m.slug, c.kind_id, c.subjects, c.placed FROM maps m CROSS JOIN LATERAL map_coverage(m.id) c;
CREATE OR REPLACE FUNCTION m_cov(map text) RETURNS TABLE (kind_id smallint, subjects int, placed int) LANGUAGE sql STABLE AS $$
  SELECT c.kind_id, c.subjects - coalesce(b.subjects, 0), c.placed - coalesce(b.placed, 0)
    FROM map_coverage(mp(map)) c LEFT JOIN m_cov0 b ON b.slug = map AND b.kind_id = c.kind_id $$;
