-- smoke/22-traveller-goals-and-badges.sql: The traveller (model.sql § 10 and § 16), goals and badges: a representative
-- on a standing node, a merged node read as its survivor, badges, a goal on its best line, a sighting wild or captive,
-- a day's closing, and what the travellers saw.
-- It runs under the canon's releases. Its cases that run under the provider's mirror are in smoke/09-traveller.sql.
-- It holds the canon's D075.
-- Cases traveller-210, traveller-520 to traveller-544, traveller-701 to traveller-715, traveller-952, traveller-976 to
-- traveller-977, traveller-314 to traveller-319, traveller-375, traveller-400 to traveller-407, traveller-446.
-- It needs nothing from earlier files but smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- The rules of what a traveller has seen and where it stands, each at its edge: a representative on a merged node, the
-- lead a bounded parent does not count, a cast seen by another cast, a subject named and no longer counted, a merged
-- node's card, a goal nest, a goal on its best line, a work at its venue, a sighting wild and captive, at a place closed
-- since and at a duplicate folded since, a waiting zoo, and a region's lines of equal rank. A styles map (Gothic architecture and French Gothic architecture under it, a German tradition
-- bounded to Germany with Brick Gothic under it, the Hanseatic tradition), a map of goals (Soviet modernism, its
-- mosaics, Gandhara art), a map of chapels and churches, a map of casts, and a map of Africa's big game; one mirror
-- release (414), where the Chernobyl Exclusion Zone is closed. Kinds 7500-7502 (a kind's id is smallint); fixture
-- items Q750001nn to Q750003nn. Each settle_now stands for the commit of what it follows, and SET CONSTRAINTS ...
-- IMMEDIATE for the checks the commit runs.
SELECT count(*) AS trv_maps0 FROM maps \gset
SELECT count(*) AS trv_places0 FROM places \gset
SELECT count(*) AS trv_users0 FROM users \gset
SELECT count(*) AS trv_releases0 FROM canon_releases \gset
SELECT current_release() AS trv_release0 \gset
BEGIN;
-- this part's readers (the shared writers are in smoke.sql): a work held at a place; a map's closing line by line, with
-- the count in the wild; a region's lines
CREATE OR REPLACE FUNCTION trv_work(nm text, venue int, itm text) RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  w int := t_work();
BEGIN
  PERFORM t_say(t_record(12, itm, NULL, w), 'name', nm), t_say(t_record(12, itm, NULL, w), 'held_at', venue::text, skey => 'venue');
  RETURN w;
END $$;
CREATE OR REPLACE FUNCTION trv_closing(u int, map text, ln text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(c.level || ' ' || c.line || ' ' || c.k || ' of ' || c.n || ', ' || coalesce(c.wild::text, '-') || ' in the wild', ' | ' ORDER BY c.level), 'none')
    FROM map_closing(u, ARRAY[mp(map)]) c WHERE c.line = ln $$;
CREATE OR REPLACE FUNCTION trv_sugg(region_key int) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(x.line || ' ' || x.k || ': ' || x.names, ' | ' ORDER BY x.line), 'none')
    FROM (SELECT s.line, (SELECT n.key FROM map_nodes n WHERE n.id = s.node_id) AS k,
                 string_agg(t_name(s.place_id, s.work_id), ', ' ORDER BY t_name(s.place_id, s.work_id) COLLATE "C") AS names
            FROM region_suggestions(region_key, 10) s GROUP BY s.line, s.node_id) x $$;
INSERT INTO users (id, uuid, display_name, role) VALUES
  (75101, '00000000-0000-4000-8000-000000075101', 'traveller on safari (fixture)', 'user'),
  (75102, '00000000-0000-4000-8000-000000075102', 'traveller at a zoo closed since (fixture)', 'user'),
  (75103, '00000000-0000-4000-8000-000000075103', 'traveller at a duplicate record of the Mara (fixture)', 'user'),
  (75104, '00000000-0000-4000-8000-000000075104', 'traveller at a zoo whose kind still waits (fixture)', 'user'),
  (75105, '00000000-0000-4000-8000-000000075105', 'traveller who saw a cast (fixture)', 'user');

-- ---------------------------------------------------------------- the ground: boxes round the cases' real places
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence, url) VALUES (414, 'Seen and standing fixture boxes', 'land', '1', md5('1'), '2026-11-23', 'fixture', NULL);
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2)
SELECT 75100 + id, 75100 + par, nm, 414, k, CASE WHEN par IS NULL THEN 0 ELSE 1 END, g IS NULL, g, CASE WHEN g IS NULL THEN NULL ELSE geo_area_km2(g) END FROM (VALUES
  (1, NULL::int, 'Kenya', 'KEN', NULL::geometry), (11, 1, 'Narok (fixture)', 'KEN.x-narok', box(34.8, -1.55, 36.2, -0.9)),
  (12, 1, 'Nairobi (fixture)', 'KEN.x-nairobi', box(36.6, -1.45, 37.1, -1.15)),
  (2, NULL, 'Tanzania', 'TZA', NULL), (21, 2, 'Serengeti (fixture)', 'TZA.x-serengeti', box(34.0, -3.3, 35.4, -1.56)),
  (3, NULL, 'Germany', 'DEU', NULL), (31, 3, 'Schleswig-Holstein (fixture)', 'DEU.x-sh', box(9.5, 53.3, 11.4, 54.5)),
  (4, NULL, 'Poland', 'POL', NULL), (41, 4, 'Pomerania (fixture)', 'POL.x-pomerania', box(18.5, 53.7, 19.6, 54.5)),
  (5, NULL, 'France', 'FRA', NULL), (51, 5, 'Île-de-France (fixture)', 'FRA.x-idf', box(1.4, 48.1, 3.6, 49.3)),
  (6, NULL, 'Ukraine', 'UKR', NULL), (61, 6, 'Kyiv Oblast (fixture)', 'UKR.x-kyiv', box(29.0, 49.5, 32.0, 50.95)),
  (62, 6, 'Chernobyl Exclusion Zone (fixture)', 'UKR.x-zone', box(29.6, 51.0, 30.6, 51.6))) v(id, par, nm, k, g);
INSERT INTO countries (key, iso_code, item, name, kind) VALUES
  ('DE', 'DE', 'Q183', 'Germany', 'iso_entry'), ('PL', 'PL', 'Q36', 'Poland', 'iso_entry'), ('FR', 'FR', 'Q142', 'France', 'iso_entry'),
  ('UA', 'UA', 'Q212', 'Ukraine', 'iso_entry'), ('KE', 'KE', 'Q114', 'Kenya', 'iso_entry'), ('TZ', 'TZ', 'Q924', 'Tanzania', 'iso_entry')
ON CONFLICT DO NOTHING;
CREATE TEMP TABLE trv_gid0 (k text, c text);
INSERT INTO trv_gid0 VALUES ('DEU', 'DE'), ('POL', 'PL'), ('FRA', 'FR'), ('UKR', 'UA'), ('KEN', 'KE'), ('TZA', 'TZ');
INSERT INTO points_of_view (key, kind, source) VALUES ('seen-and-standing-fixture', 'provider', 'seen and standing fixture loader');
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (414, 'seen and standing fixture mirror', 'provisional', '2050-06-30', pov('seen-and-standing-fixture'));
INSERT INTO canon_release_editions (release_id, provider_id, pin, left_out) VALUES (414, 414, md5('1'), '{}');
INSERT INTO canon_regions (external_id) SELECT 'mirror:' || k FROM trv_gid0 ON CONFLICT (external_id) DO NOTHING;
INSERT INTO attributions (release_id, pov_id, region_id, country_id) SELECT 414, pov('seen-and-standing-fixture'), crid('mirror:' || k), ccid(c) FROM trv_gid0;
SELECT seed_bricks() >= 6;
SELECT mirror_provider(414::smallint) > 0;
SELECT derive_release(414::smallint) > 0;
SELECT build_canon_shapes(414::smallint) > 0;
-- the Exclusion Zone, closed (D075): entered by permit only
UPDATE canon_region_releases SET access = 'closed', access_evidence = 'closed (fixture: the Chernobyl Exclusion Zone, entered by permit only)'
 WHERE release_id = 414 AND region_id = crid('mirror:UKR.x-zone');
SET CONSTRAINTS release_goes_live IMMEDIATE;
UPDATE canon_releases SET state = 'live' WHERE id = 414; SELECT t_views_due() >= 0 AS views_derived \gset
SELECT settle_now();
SELECT t_canon_key('mirror:DEU') AS trv_deu, t_canon_key('mirror:FRA') AS trv_fra, t_canon_key('mirror:FRA.x-idf') AS trv_idf,
       t_canon_key('mirror:KEN') AS trv_ken, t_canon_key('mirror:TZA') AS trv_tza \gset

-- ---------------------------------------------------------------- the places, the works and the classes
INSERT INTO kinds (id, name, slug) VALUES (7500, 'Sights (seen and standing fixture)', 'sights-seen-and-standing-fixture');
INSERT INTO kinds (id, name, slug, verb) VALUES (7501, 'Wildlife (seen and standing fixture)', 'wildlife-seen-and-standing-fixture', 'seen');
INSERT INTO kinds (id, name, slug, captive) VALUES (7502, 'Zoos (seen and standing fixture)', 'zoos-seen-and-standing-fixture', true);
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 7500), (11, 7501), (11, 7502);
SELECT t_admitted_place('St. Mary''s Church, Lübeck', 7500, 10.6853, 53.8679, 'Q75000101') AS trv_marien \gset
SELECT t_admitted_place('Malbork Castle', 7500, 19.0289, 54.0394, 'Q75000102') AS trv_malbork \gset
SELECT t_admitted_place('Palace of Culture Energetik, Pripyat', 7500, 30.0560, 51.4065, 'Q75000103') AS trv_energetik \gset
SELECT t_admitted_place('Hotel Salut, Kyiv', 7500, 30.5372, 50.4485, 'Q75000104') AS trv_salut \gset
SELECT t_admitted_place('Musée Guimet', 7500, 2.2931, 48.8650, 'Q75000105') AS trv_guimet \gset
SELECT t_admitted_place('Sainte-Chapelle', 7500, 2.3450, 48.8554, 'Q75000111') AS trv_chapelle \gset
SELECT t_admitted_place('Notre-Dame de Paris', 7500, 2.3499, 48.8530, 'Q75000112') AS trv_notredame \gset
SELECT t_admitted_place('Salisbury Cathedral', 7500, -1.7975, 51.0646, 'Q75000113') AS trv_salisbury \gset
SELECT t_admitted_place('Saint-Denis Basilica', 7500, 2.3598, 48.9356, 'Q75000114') AS trv_denis \gset
SELECT t_admitted_place('Saint-Germain-l''Auxerrois', 7500, 2.3410, 48.8599, 'Q75000115') AS trv_germain \gset
SELECT t_admitted_place('Saint-Maclou, Rouen', 7500, 1.0986, 49.4406, 'Q75000116') AS trv_maclou \gset
SELECT t_admitted_place('Strasbourg Cathedral', 7500, 7.7506, 48.5818, 'Q75000117') AS trv_strasbourg \gset
SELECT t_admitted_place('Amiens Cathedral', 7500, 2.3017, 49.8949, 'Q75000118') AS trv_amiens \gset
SELECT trv_work('Gandhara Buddha (fixture)', :trv_guimet, 'Q75000121') AS trv_buddha \gset
SELECT trv_work('Mosaic of the Energetik''s foyer (fixture)', :trv_energetik, 'Q75000122') AS trv_mosaic \gset
-- The Thinker's casts, one cast group: the Musée Rodin's and the cast in Buenos Aires (the casts' names, fixture)
SELECT t_place() AS trv_group \gset
SELECT t_say(t_cur(:trv_group), 'name', 'The Thinker, the casts (fixture)');
SELECT t_admitted_place('The Thinker, Musée Rodin (fixture)', 7500, 2.3158, 48.8553) AS trv_cast1 \gset
SELECT t_admitted_place('The Thinker, the cast in Buenos Aires (fixture)', 7500, -58.3923, -34.6097) AS trv_cast2 \gset
SELECT t_say(t_cur(:trv_cast1), 'part_of', :trv_group::text, skey => 'cast', rl => 'copy'), t_say(t_cur(:trv_cast2), 'part_of', :trv_group::text, skey => 'cast', rl => 'copy');
-- the wildlife: a lion, seen in the Maasai Mara, at the Nairobi Animal Orphanage, at a Nairobi zoo closed since (it stood
-- in Kenya from 1988 to 2009, fixture dates, and is placed there for those years), at a duplicate record of the reserve
-- and at a zoo whose kind still waits
INSERT INTO identifiers (scheme, value, place_id) SELECT 'wikidata', 'Q75000201', t_place() RETURNING place_id AS trv_lion \gset
SELECT t_say(t_cur(:trv_lion), 'name', 'Lion'), t_say(t_cur(:trv_lion), 'is_class'), t_say(t_cur(:trv_lion), 'admission', 'admitted', 7501, rsn => 'curator-word');
SELECT t_admitted_place('Maasai Mara National Reserve', 7500, 35.1430, -1.4900) AS trv_mara \gset
SELECT t_admitted_place('Maasai Mara National Reserve (a duplicate record)', 7500, 35.1431, -1.4901) AS trv_mara_dup \gset
SELECT t_admitted_place('Nairobi Animal Orphanage', 7502, 36.7947, -1.3727) AS trv_orphanage \gset
SELECT t_place() AS trv_zoo_old \gset
SELECT t_say(t_cur(:trv_zoo_old), 'name', 'A Nairobi zoo closed since (fixture)'), t_say(t_cur(:trv_zoo_old), 'admission', 'admitted', 7502, rsn => 'curator-word'),
       t_say(t_cur(:trv_zoo_old), 'stood', NULL, NULL, '1988', '2009'),
       t_say(t_cur(:trv_zoo_old), 'placed_in', :'trv_ken'::text, NULL, '1988', '2009', skey => 'kenya');
SELECT settle_now();

-- ---------------------------------------------------------------- the maps
INSERT INTO maps (slug, lang, drawn_as, axis, is_public) VALUES ('seeing-styles', 'en', 'tree', 'years', true), ('seeing-goals', 'en', 'table', 'years', true),
  ('seeing-chapels', 'en', 'table', 'years', true), ('seeing-casts', 'en', 'table', 'years', true), ('seeing-big-game', 'en', 'table', 'years', true);
INSERT INTO map_feeds (map_id, feed, subjects, asks) VALUES (mp('seeing-styles'), 'P149', ARRAY['place'], false), (mp('seeing-goals'), 'P149', ARRAY['place', 'work'], false),
  (mp('seeing-chapels'), 'P149', ARRAY['place'], false), (mp('seeing-casts'), 'P149', ARRAY['place'], false), (mp('seeing-big-game'), 'own_item', ARRAY['class'], false);
INSERT INTO map_feed_kinds (map_id, feed, kind_id) VALUES (mp('seeing-big-game'), 'own_item', 7501);
INSERT INTO map_terms (map_id, vocab, term, asks, counts, single, acyclic, tree) VALUES (mp('seeing-styles'), 'link', 'part_of', false, true, true, true, true);
INSERT INTO map_terms (map_id, vocab, term) VALUES (mp('seeing-styles'), 'region', 'Germany');
UPDATE map_terms SET region_key_id = :trv_deu, decided_by = 1, decided_at = now() WHERE map_id = mp('seeing-styles') AND vocab = 'region' AND term = 'Germany';
CREATE TEMP TABLE trv_nodes (map text, key text, name text, goal smallint, itm text, parent text);
INSERT INTO trv_nodes VALUES
  ('seeing-styles', 'x:gothic', 'Gothic architecture', 1, NULL, NULL), ('seeing-styles', 'x:french', 'French Gothic architecture', 2, NULL, 'x:gothic'),
  ('seeing-styles', 'x:rayonnant', 'Rayonnant', NULL, NULL, 'x:french'), ('seeing-styles', 'x:german', 'Gothic architecture in Germany (fixture)', NULL, NULL, NULL),
  ('seeing-styles', 'x:brick', 'Brick Gothic', NULL, NULL, 'x:german'), ('seeing-styles', 'x:hanse', 'Hanseatic architecture (fixture)', NULL, NULL, NULL),
  ('seeing-goals', 'x:soviet', 'Soviet modernism', 1, NULL, NULL), ('seeing-goals', 'x:mosaic', 'Soviet monumental mosaics (fixture)', 1, NULL, NULL),
  ('seeing-goals', 'x:gandhara', 'Gandhara art', 1, NULL, NULL),
  ('seeing-chapels', 'x:chapels', 'Rayonnant chapels (fixture)', NULL, NULL, NULL), ('seeing-chapels', 'x:churches', 'Flamboyant churches (fixture)', NULL, NULL, NULL),
  ('seeing-casts', 'x:casts', 'Rodin''s casts (fixture)', NULL, NULL, NULL),
  ('seeing-big-game', 'x:lion', 'Lion', 1, 'Q75000201', NULL);
INSERT INTO map_nodes (map_id, key, goal, item) SELECT mp(map), key, goal, itm FROM trv_nodes;
INSERT INTO map_texts (map_id, node_id, lang, name) SELECT mp(map), nd(map, key), 'en', name FROM trv_nodes;
INSERT INTO map_edges (map_id, node_id, kind, target_id) SELECT mp(map), nd(map, key), 'part_of', nd(map, parent) FROM trv_nodes WHERE parent IS NOT NULL;
UPDATE map_nodes SET bounded = true WHERE id = nd('seeing-styles', 'x:german');
INSERT INTO map_node_terms (map_id, node_id, vocab, term) VALUES (mp('seeing-styles'), nd('seeing-styles', 'x:german'), 'region', 'Germany');
SET CONSTRAINTS map_nodes_goals, map_edges_goals IMMEDIATE;
SET CONSTRAINTS map_nodes_goals, map_edges_goals DEFERRED;
SELECT t_cls(t_cur(p), 'P149', (nd(m, k))::text) FROM (VALUES (:trv_marien, 'seeing-styles', 'x:brick'), (:trv_malbork, 'seeing-styles', 'x:brick'), (:trv_marien, 'seeing-styles', 'x:hanse'),
  (:trv_energetik, 'seeing-goals', 'x:soviet'), (:trv_salut, 'seeing-goals', 'x:soviet'),
  (:trv_chapelle, 'seeing-chapels', 'x:chapels'), (:trv_notredame, 'seeing-chapels', 'x:chapels'), (:trv_salisbury, 'seeing-chapels', 'x:chapels'),
  (:trv_denis, 'seeing-chapels', 'x:churches'), (:trv_germain, 'seeing-chapels', 'x:churches'), (:trv_maclou, 'seeing-chapels', 'x:churches'),
  (:trv_strasbourg, 'seeing-chapels', 'x:churches'), (:trv_amiens, 'seeing-chapels', 'x:churches'),
  (:trv_cast1, 'seeing-casts', 'x:casts'), (:trv_cast2, 'seeing-casts', 'x:casts')) v(p, m, k);
SELECT t_cls(t_cur_work(w), 'P149', (nd(m, k))::text) FROM (VALUES (:trv_mosaic, 'seeing-goals', 'x:mosaic'), (:trv_buddha, 'seeing-goals', 'x:gandhara')) v(w, m, k);
SELECT settle_now();
INSERT INTO map_representatives (map_id, node_id, ord, item, place_id, source)
SELECT mp(m), nd(m, k), o, itm, p, 'the node''s article (fixture)' FROM (VALUES
  ('seeing-styles', 'x:brick', 1, 'Q75000102', NULL::int), ('seeing-styles', 'x:brick', 2, 'Q75000101', NULL), ('seeing-styles', 'x:hanse', 1, 'Q75000101', NULL),
  ('seeing-chapels', 'x:chapels', 1, 'Q75000111', NULL), ('seeing-chapels', 'x:chapels', 2, 'Q75000112', NULL), ('seeing-chapels', 'x:chapels', 3, 'Q75000113', NULL),
  ('seeing-chapels', 'x:churches', 1, 'Q75000114', NULL), ('seeing-chapels', 'x:churches', 2, 'Q75000115', NULL), ('seeing-chapels', 'x:churches', 3, 'Q75000116', NULL),
  ('seeing-chapels', 'x:churches', 4, 'Q75000117', NULL), ('seeing-chapels', 'x:churches', 5, 'Q75000118', NULL),
  ('seeing-casts', 'x:casts', 1, NULL, :trv_cast1)) v(m, k, o, itm, p);
SET CONSTRAINTS map_representatives_counted, map_nodes_goals, map_edges_goals IMMEDIATE;
SET CONSTRAINTS map_representatives_counted, map_nodes_goals, map_edges_goals DEFERRED;
SELECT settle_now();

-- ---------------------------------------------------------------- a node merged is read as its survivor
INSERT INTO map_nodes (map_id, key) VALUES (mp('seeing-styles'), 'x:brick-alias');
UPDATE map_nodes SET merged_into_id = nd('seeing-styles', 'x:brick') WHERE id = nd('seeing-styles', 'x:brick-alias');
SELECT expect_error('traveller-701 a representative is written on a standing node: St. Mary''s Church in Lübeck named by the "Backsteingotik" node merged into Brick Gothic is refused',
  format('INSERT INTO map_representatives (map_id, node_id, ord, item, source) VALUES (%s, %s, 1, %L, %L)', mp('seeing-styles'), nd('seeing-styles', 'x:brick-alias'), 'Q75000101', 'fixture'), '23514');
SELECT expect('traveller-702 a link to the merged node shows its survivor''s card: Brick Gothic''s own node and name, its path under the German tradition',
  (SELECT (c.node_id = nd('seeing-styles', 'x:brick'))::text || '/' || c.name || '/' || c.path FROM node_card(nd('seeing-styles', 'x:brick-alias'), '{en}') c),
  'true/Brick Gothic/Gothic architecture in Germany (fixture) > Brick Gothic');

-- ---------------------------------------------------------------- a parent passes on only the leads it counts
SELECT expect('traveller-703 Brick Gothic''s page lists its two, Malbork Castle first; the German tradition, bounded to Germany, passes on the lead its bounds count, St. Mary''s Church, and skips Malbork Castle in Poland',
  t_reps(nd('seeing-styles', 'x:brick')) || ' / ' || t_reps(nd('seeing-styles', 'x:german')),
  '1 Malbork Castle (x:brick), 2 St. Mary''s Church, Lübeck (x:brick) / 1 St. Mary''s Church, Lübeck (x:brick)');

-- ---------------------------------------------------------------- a badge is for a node that counts the subject
SELECT t_cls(t_cur(:trv_marien), 'P149', (nd('seeing-styles', 'x:hanse'))::text, true);
SELECT settle_now();
SELECT expect('traveller-704 St. Mary''s Church in Lübeck, still named by the Hanseatic tradition whose statements have since moved it off, wears Brick Gothic''s badge alone',
  (SELECT string_agg(b.name || ': ' || b.path, ' | ' ORDER BY b.name COLLATE "C") FROM subject_badges(:trv_marien, NULL, '{en}') b),
  'Brick Gothic: Gothic architecture in Germany (fixture) > Brick Gothic');

-- ---------------------------------------------------------------- the goals' levels
SELECT expect_error('traveller-705 a level-2 goal stands under a level-1 goal and none under one of its own level: Rayonnant made an enthusiast''s goal under French Gothic architecture, itself one, is refused at the commit',
  format('UPDATE map_nodes SET goal = 2 WHERE id = %s; SET CONSTRAINTS map_nodes_goals IMMEDIATE', nd('seeing-styles', 'x:rayonnant')), '23514');

-- ---------------------------------------------------------------- a goal on its best line, a work at its venue
SELECT expect('traveller-706 a goal whose subjects stand on two lines is on the ordinary one: Soviet modernism, the Palace of Culture Energetik in the closed Exclusion Zone and the Hotel Salut in Kyiv, with Gandhara art, a Buddha in the Musée Guimet',
  trv_closing(NULL, 'seeing-goals', 'ordinary'), '1 ordinary 0 of 2, - in the wild');
SELECT expect('traveller-707 a goal held by a work is on its venue''s line: the mosaic of the Energetik''s foyer is in the closed zone, its goal on the closed line',
  trv_closing(NULL, 'seeing-goals', 'closed'), '1 closed 0 of 1, - in the wild');
SELECT expect('traveller-708 a goal held in a region only by a work at a venue there is in the region''s slice: Gandhara art, a Buddha in the Musée Guimet, in a slice of France',
  t_slice(75101, 'seeing-goals', :trv_fra), '1: 1, 0 anywhere, 0 here');

-- ---------------------------------------------------------------- a sighting, wild or captive, and where it lies
SELECT t_saw(75101, :trv_lion, :trv_orphanage, NULL), t_saw(75101, :trv_lion, :trv_mara, NULL);
SELECT settle_now();
SELECT expect('traveller-709 a lion seen at the Nairobi Animal Orphanage (captive by its kind) and in the Maasai Mara (wild) is one lion seen, in the wild: the count beside the tick on a map with no scope',
  trv_closing(75101, 'seeing-big-game', 'ordinary'), '1 ordinary 1 of 1, 1 in the wild');
INSERT INTO map_scope_regions (map_id, region_key_id) VALUES (mp('seeing-big-game'), :trv_ken), (mp('seeing-big-game'), :trv_tza);
SELECT t_saw(75102, :trv_lion, :trv_zoo_old, NULL);
SELECT settle_now();
SELECT expect('traveller-710 a place is where it stood on any day: a lion seen at a Nairobi zoo closed since counts on the map scoped to Kenya and Tanzania, captive as its kind says',
  trv_closing(75102, 'seeing-big-game', 'ordinary'), '1 ordinary 1 of 1, 0 in the wild');
-- the Big Five's lion bounded to Kenya, where the zoo closed since stood and was placed while it stood
SAVEPOINT trv_bounded;
INSERT INTO map_terms (map_id, vocab, term) VALUES (mp('seeing-big-game'), 'region', 'Kenya');
UPDATE map_terms SET region_key_id = :trv_ken, decided_by = 1, decided_at = now() WHERE map_id = mp('seeing-big-game') AND vocab = 'region' AND term = 'Kenya';
UPDATE map_nodes SET bounded = true WHERE id = nd('seeing-big-game', 'x:lion');
INSERT INTO map_node_terms (map_id, node_id, vocab, term) VALUES (mp('seeing-big-game'), nd('seeing-big-game', 'x:lion'), 'region', 'Kenya');
SELECT expect('traveller-976 a bounded node holds a place by its ground, on every day it is read: a node bounded to Kenya holds the Nairobi zoo closed since, which lies where it stood, and lists its lion there on a day of 2000; it holds no ground in Kyiv',
  (SELECT string_agg((g.w IS NOT NULL)::text, ',' ORDER BY x.i)
     FROM unnest(ARRAY[:trv_zoo_old, :trv_salut]) WITH ORDINALITY x (place_id, i)
     LEFT JOIN grounds_within(ARRAY[:trv_zoo_old, :trv_salut], NULL, NULL, NULL,
                              ARRAY(SELECT nk.region_key_id FROM node_region_keys(nd('seeing-big-game', 'x:lion')) nk)) g ON g.w = x.i),
  'true,false');
ROLLBACK TO SAVEPOINT trv_bounded;
SELECT t_saw(75103, :trv_lion, :trv_mara_dup, NULL);
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', :trv_mara, :trv_mara_dup, 'similar', 'curator', 1, 'same', 1, now(), now());
UPDATE places SET merged_into_id = :trv_mara WHERE id = :trv_mara_dup;
SELECT settle_now();
SELECT expect('traveller-711 a sighting answered at a record of the Maasai Mara folded since is answered at the reserve',
  (SELECT string_agg((c.where_place_id = :trv_mara)::text, ',') FROM class_sightings(75103) c WHERE c.class_id = :trv_lion), 'true');
UPDATE kinds SET captive = true WHERE id = 4;
SELECT t_admitted_place('Nairobi Animal Orphanage, as its zoo record says (fixture)', 7500, 36.7948, -1.3728) AS trv_waiting \gset
SELECT t_record(4, 'Q75000301', :trv_waiting) AS trv_waiting_rec \gset
SELECT t_say(:trv_waiting_rec, 'name', 'Nairobi Animal Orphanage (fixture)'), t_say(:trv_waiting_rec, 'admission', 'admitted', 4);
SELECT settle_now();
SELECT t_saw(75104, :trv_lion, :trv_waiting, NULL);
SELECT expect('traveller-712 a sighting where a captive kind''s membership still waits is captive: the zoo is not refused',
  (SELECT (SELECT m.state FROM memberships m WHERE m.place_id = c.where_place_id AND m.kind_id = 4) || ':' || c.captive::text FROM class_sightings(75104) c WHERE c.class_id = :trv_lion), 'waiting:true');

-- ---------------------------------------------------------------- a cast seen by another cast of its group
INSERT INTO visits (user_id, place_id) VALUES (75105, :trv_cast2);
SELECT settle_now();
SELECT expect('traveller-713 the cast at the Musée Rodin, a node''s lead, is seen by a traveller who ticked the cast in Buenos Aires: one of its group',
  t_reps(nd('seeing-casts', 'x:casts'), 75105), '1 The Thinker, Musée Rodin (fixture)* (x:casts)');

-- ---------------------------------------------------------------- lines of equal rank round a place
SELECT expect('traveller-714 of two lines in the Île-de-France with no goal and two places here each, the one with the larger share of its places here comes first: two of three before two of five; the cast of The Thinker, one place, follows',
  trv_sugg(:trv_idf), '1 x:chapels: Notre-Dame de Paris, Sainte-Chapelle | 2 x:churches: Saint-Denis Basilica, Saint-Germain-l''Auxerrois | 3 x:casts: The Thinker, Musée Rodin (fixture)');
ROLLBACK;
SELECT expect('traveller-715 the part leaves nothing behind: no map, place, user or release of its own, the live release as it was, no fixture provider, kind or helper',
  ((SELECT count(*) FROM maps) - :trv_maps0) || '/' || ((SELECT count(*) FROM places) - :trv_places0) || '/' || ((SELECT count(*) FROM users) - :trv_users0) || '/'
  || ((SELECT count(*) FROM canon_releases) - :trv_releases0) || '/' || (current_release() = :trv_release0)::text || '/'
  || (SELECT count(*) FROM division_providers WHERE id = 414) || '/' || (SELECT count(*) FROM kinds WHERE id BETWEEN 7500 AND 7502) || '/'
  || (SELECT captive::text FROM kinds WHERE id = 4) || '/' || (SELECT count(*) FROM pg_proc WHERE proname LIKE 'trv\_%'),
  '0/0/0/0/true/0/0/false/0');

-- ---------------------------------------------------------------- where a sighting lies, by ground; a day's closing
-- A sighting is here where its ground lies in the region's ground, never by the leaf it shares; a side the traveller
-- said is where they were; a day's closing counts what stood that day. A mirror release of boxes round the cases' real
-- places, read today (release 600): Scania and the Capital Region either side of the Øresund, the Zambian and the
-- Zimbabwean banks of the Zambezi, Schleswig-Holstein, Tuscany, Bamyan, Kyiv Oblast, New York and Dubai; a view that
-- draws West Holstein and the Florentine Chianti over leaves it holds in part, Florence round its Duomo, and the
-- Kavango-Zambezi area over both banks. Kinds 8180 and 8181 (a kind's id is smallint); fixture items Q81000nn.
SELECT count(*) AS gnd_maps0 FROM maps \gset
SELECT count(*) AS gnd_places0 FROM places \gset
SELECT count(*) AS gnd_users0 FROM users \gset
SELECT count(*) AS gnd_releases0 FROM canon_releases \gset
SELECT count(*) AS gnd_questions0 FROM questions \gset
SELECT current_release() AS gnd_release0 \gset
SELECT epoch AS gnd_epoch0 FROM canon_epoch \gset
BEGIN;
-- this part's readers: what nodes_seen() says is seen here of a node, '-' where no region is asked; a map's closing on a
-- day, line by line
CREATE OR REPLACE FUNCTION gnd_here(u int, map text, k text, key int) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(s.here::text, '-') FROM nodes_seen(u, ARRAY[nd(map, k)], key) s $$;
CREATE OR REPLACE FUNCTION gnd_sugg(region_key int) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(x.line || ' ' || x.k || ': ' || x.names, ' | ' ORDER BY x.line), 'none')
    FROM (SELECT s.line, (SELECT n.key FROM map_nodes n WHERE n.id = s.node_id) AS k,
                 string_agg(t_name(s.place_id, s.work_id), ', ' ORDER BY t_name(s.place_id, s.work_id) COLLATE "C") AS names
            FROM region_suggestions(region_key, 10) s GROUP BY s.line, s.node_id) x $$;
CREATE OR REPLACE FUNCTION gnd_units(map text, k text, day int DEFAULT NULL) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(DISTINCT t_name(l.unit_place_id, l.unit_work_id), ', ' ORDER BY t_name(l.unit_place_id, l.unit_work_id)), 'none')
    FROM node_lists(ARRAY[nd(map, k)], CASE WHEN day IS NULL THEN NULL ELSE int4range(day, day, '[]') END) l $$;
CREATE OR REPLACE FUNCTION gnd_closing(u int, map text, day int) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(c.level || ' ' || c.line || ' ' || c.k || ' of ' || c.n, ', '
                             ORDER BY c.level, array_position(ARRAY['ordinary', 'expedition', 'closed', 'gone'], c.line)), 'none')
    FROM map_closing(u, ARRAY[mp(map)], day) c $$;
INSERT INTO users (id, uuid, display_name, role) VALUES
  (81001, '00000000-0000-4000-8000-000000081001', 'traveller who says the side (fixture)', 'user'),
  (81002, '00000000-0000-4000-8000-000000081002', 'traveller who says no side (fixture)', 'user'),
  (81003, '00000000-0000-4000-8000-000000081003', 'curator of the ground cases (fixture)', 'curator'),
  (81004, '00000000-0000-4000-8000-000000081004', 'traveller who says no where (fixture)', 'user');
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence, url) VALUES (8180, 'Ground fixture boxes', 'land', '1', md5('ground'), '2026-11-23', 'fixture', NULL);
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2)
SELECT 81000 + id, 81000 + par, nm, 8180, k, CASE WHEN par IS NULL THEN 0 ELSE 1 END, g IS NULL, g, CASE WHEN g IS NULL THEN NULL ELSE geo_area_km2(g) END FROM (VALUES
  (1, NULL::int, 'Sweden', 'SWE', NULL::geometry), (11, 1, 'Scania (fixture)', 'SWE.x-scania', box(12.75, 55.3, 14.6, 56.5)),
  (2, NULL, 'Denmark', 'DNK', NULL), (21, 2, 'Capital Region (fixture)', 'DNK.x-capital', box(12.0, 55.4, 12.7, 56.1)),
  (3, NULL, 'Zambia', 'ZMB', NULL), (31, 3, 'Southern Province (fixture)', 'ZMB.x-southern', box(24.5, -17.93, 27.0, -16.0)),
  (4, NULL, 'Zimbabwe', 'ZWE', NULL), (41, 4, 'Matabeleland North (fixture)', 'ZWE.x-matnorth', box(24.5, -19.5, 27.0, -17.93)),
  (5, NULL, 'Germany', 'DEU', NULL), (51, 5, 'Schleswig-Holstein (fixture)', 'DEU.x-sh', box(9.5, 53.3, 11.4, 54.5)),
  (6, NULL, 'Italy', 'ITA', NULL), (61, 6, 'Tuscany (fixture)', 'ITA.x-tuscany', box(10.0, 42.8, 12.3, 44.4)),
  (7, NULL, 'Afghanistan', 'AFG', NULL), (71, 7, 'Bamyan (fixture)', 'AFG.x-bamyan', box(66.5, 34.4, 68.5, 35.3)),
  (8, NULL, 'Ukraine', 'UKR', NULL), (81, 8, 'Kyiv Oblast (fixture)', 'UKR.x-kyiv', box(29.0, 49.5, 32.0, 51.2)),
  (82, 8, 'Chernobyl Exclusion Zone (fixture)', 'UKR.x-zone', box(29.5, 51.2, 30.6, 51.6)),
  (9, NULL, 'United States', 'USA', NULL), (91, 9, 'New York (fixture)', 'USA.x-ny', box(-74.3, 40.4, -73.6, 41.0)),
  (10, NULL, 'United Arab Emirates', 'ARE', NULL), (101, 10, 'Dubai (fixture)', 'ARE.x-dubai', box(54.9, 24.8, 55.6, 25.4))) v(id, par, nm, k, g);
INSERT INTO countries (key, iso_code, item, name, kind) VALUES
  ('SE', 'SE', 'Q34', 'Sweden', 'iso_entry'), ('DK', 'DK', 'Q35', 'Denmark', 'iso_entry'), ('ZM', 'ZM', 'Q953', 'Zambia', 'iso_entry'),
  ('ZW', 'ZW', 'Q954', 'Zimbabwe', 'iso_entry'), ('DE', 'DE', 'Q183', 'Germany', 'iso_entry'), ('IT', 'IT', 'Q38', 'Italy', 'iso_entry'),
  ('AF', 'AF', 'Q889', 'Afghanistan', 'iso_entry'), ('UA', 'UA', 'Q212', 'Ukraine', 'iso_entry'), ('US', 'US', 'Q30', 'United States', 'iso_entry'),
  ('AE', 'AE', 'Q878', 'United Arab Emirates', 'iso_entry')
ON CONFLICT DO NOTHING;
CREATE TEMP TABLE gnd_gid0 (k text, c text);
INSERT INTO gnd_gid0 VALUES ('SWE', 'SE'), ('DNK', 'DK'), ('ZMB', 'ZM'), ('ZWE', 'ZW'), ('DEU', 'DE'), ('ITA', 'IT'), ('AFG', 'AF'), ('UKR', 'UA'),
  ('USA', 'US'), ('ARE', 'AE');
INSERT INTO points_of_view (key, kind, source) VALUES ('ground-fixture', 'provider', 'ground fixture loader');
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (600, 'ground fixture mirror', 'provisional', '2050-06-30', pov('ground-fixture'));
INSERT INTO canon_release_editions (release_id, provider_id, pin, left_out) VALUES (600, 8180, md5('ground'), '{}');
INSERT INTO canon_regions (external_id) SELECT 'mirror:' || k FROM gnd_gid0 ON CONFLICT (external_id) DO NOTHING;
INSERT INTO attributions (release_id, pov_id, region_id, country_id) SELECT 600, pov('ground-fixture'), crid('mirror:' || k), ccid(c) FROM gnd_gid0;
SELECT seed_bricks() >= 10;
SELECT mirror_provider(600::smallint) > 0;
SELECT derive_release(600::smallint) > 0;
SELECT build_canon_shapes(600::smallint) > 0;
-- the Chernobyl Exclusion Zone is closed (D075): entered by permit only
UPDATE canon_region_releases SET access = 'closed', access_evidence = 'closed (fixture: the Chernobyl Exclusion Zone, entered by permit only)'
 WHERE release_id = 600 AND region_id = crid('mirror:UKR.x-zone');
SET CONSTRAINTS release_goes_live IMMEDIATE;
UPDATE canon_releases SET state = 'live' WHERE id = 600; SELECT t_views_due() >= 0 AS views_derived \gset
INSERT INTO world_views (name, description, kind) VALUES ('Ground fixture view', 'regions a traveller names', 'grouping') RETURNING id AS gnd_view \gset
SELECT w_draw(:gnd_view, 'West Holstein (fixture)', box(9.5, 53.5, 10.3, 54.4)) AS gnd_wholstein \gset
SELECT w_draw(:gnd_view, 'Florence (fixture)', box(11.15, 43.72, 11.35, 43.83)) AS gnd_florence \gset
SELECT w_draw(:gnd_view, 'Florentine Chianti (fixture)', box(11.1, 43.4, 11.5, 43.68)) AS gnd_chianti \gset
INSERT INTO regions (world_view_id, name) VALUES (:gnd_view, 'Kavango-Zambezi (fixture)') RETURNING id AS gnd_kaza \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES (:gnd_kaza, 'mirror:ZMB.x-southern'), (:gnd_kaza, 'mirror:ZWE.x-matnorth');
SELECT settle_now();
SELECT t_view_key(:gnd_wholstein) AS gnd_wholstein_key, t_view_key(:gnd_florence) AS gnd_florence_key, t_view_key(:gnd_chianti) AS gnd_chianti_key,
       t_view_key(:gnd_kaza) AS gnd_kaza_key \gset
SELECT t_canon_key('mirror:UKR.x-kyiv') AS gnd_kyiv, t_canon_key('mirror:UKR.x-zone') AS gnd_zone, t_canon_key('mirror:ITA.x-tuscany') AS gnd_tuscany \gset
SELECT t_canon_key('mirror:SWE') AS gnd_swe, t_canon_key('mirror:SWE.x-scania') AS gnd_scania, t_canon_key('mirror:DNK') AS gnd_dnk,
       t_canon_key('mirror:ZMB') AS gnd_zmb, t_canon_key('mirror:ZWE') AS gnd_zwe, t_canon_key('mirror:DEU.x-sh') AS gnd_sh \gset

-- ---------------------------------------------------------------- the places, the classes and the maps
INSERT INTO kinds (id, name, slug) VALUES (8180, 'Ground sights (fixture)', 'ground-sights-fixture');
INSERT INTO kinds (id, name, slug, verb) VALUES (8181, 'Ground wildlife (fixture)', 'ground-wildlife-fixture', 'seen');
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 8180), (11, 8181);
SELECT t_admitted_place('Buddhas of Bamiyan', 8180, 67.8256, 34.8320, 'Q8100001') AS gnd_buddhas \gset
SELECT t_admitted_place('Fuladi caves', 8180, 67.7400, 34.8000, 'Q8100002') AS gnd_fuladi \gset
SELECT t_admitted_place('Palace of Culture Energetik, Pripyat', 8180, 30.0560, 51.4065, 'Q8100003') AS gnd_energetik \gset
SELECT t_admitted_place('St. Mary''s Church, Lübeck', 8180, 10.6853, 53.8679, 'Q8100004') AS gnd_marien \gset
SELECT t_admitted_place('Florence Cathedral', 8180, 11.2560, 43.7731, 'Q8100005') AS gnd_duomo \gset
SELECT t_admitted_place('World Trade Center', 8180, -74.0134, 40.7127, 'Q8100006') AS gnd_wtc \gset
SELECT t_admitted_place('Empire State Building', 8180, -73.9857, 40.7484, 'Q8100007') AS gnd_empire \gset
SELECT t_admitted_place('Burj Khalifa', 8180, 55.2744, 25.1972, 'Q8100008') AS gnd_burj \gset
SELECT t_admitted_place('Øresund Bridge', 8180, 12.7300, 55.5800, 'Q8100009') AS gnd_oresund \gset
SELECT t_admitted_place('Victoria Falls', 8180, 25.8570, -17.9250, 'Q8100010') AS gnd_falls \gset
SELECT t_admitted_place('Livingstone Island', 8180, 25.8520, -17.9240, 'Q8100011') AS gnd_island \gset
SELECT t_admitted_place('Kyiv Combine of Monumental Art (fixture)', 8180, 30.5200, 50.4500, 'Q8100012') AS gnd_combine \gset
SELECT t_admitted_place('Frauenkirche, Dresden', 8180, 13.7416, 51.0519, 'Q8100013') AS gnd_frauen \gset
SELECT t_admitted_place('Dresden Elbe Valley', 8180, 13.8000, 51.0400, 'Q8100014') AS gnd_elbe \gset
SELECT t_admitted_place('Florence Cathedral (a duplicate record, fixture)', 8180, 11.2561, 43.7732) AS gnd_duomo_dup \gset
-- Prometheus stood before the Prometheus cinema in Pripyat until it was taken to the power plant in 1987; its source
-- gives no place for it since
SELECT t_place() AS gnd_prometheus \gset
SELECT t_say(t_cur(:gnd_prometheus), 'name', 'Prometheus, Pripyat (fixture)'), t_say(t_cur(:gnd_prometheus), 'admission', 'admitted', 8180, rsn => 'curator-word'),
       t_say(t_cur(:gnd_prometheus), 'location', pt(30.0530, 51.4055), NULL, '1975', '1987'), t_say(t_cur(:gnd_prometheus), 'stood', NULL, NULL, '1975');
-- the Energetik's foyer mosaic, made at the Kyiv combine in 1969 and on the Energetik's wall since 1971
SELECT t_work() AS gnd_mosaic \gset
SELECT t_say(t_record(12, 'Q8100031', NULL, :gnd_mosaic), 'name', 'Mosaic of the Energetik''s foyer (fixture)'),
       t_say(t_record(12, 'Q8100031', NULL, :gnd_mosaic), 'held_at', :gnd_combine::text, NULL, '1969', '1970', skey => 'combine'),
       t_say(t_record(12, 'Q8100031', NULL, :gnd_mosaic), 'held_at', :gnd_energetik::text, NULL, '1971', skey => 'energetik');
-- the Frauenkirche, a part of the Dresden Elbe Valley until the site left the World Heritage List in 2009 (a fixture's
-- component, its part as a whole counts it)
SELECT t_say(t_cur(:gnd_frauen), 'part_of', :gnd_elbe::text, NULL, NULL, '2009-06', skey => 'elbe', rl => 'component');
SELECT t_place() AS gnd_farm \gset
SELECT t_say(t_cur(:gnd_farm), 'name', 'A farm by the Trave (fixture, in no kind)'), t_say(t_cur(:gnd_farm), 'location', pt(10.6500, 53.8500));
SELECT t_say(t_cur(:gnd_buddhas), 'stood', NULL, NULL, '0507', '2001-03'), t_say(t_cur(:gnd_energetik), 'stood', NULL, NULL, '1970'),
       t_say(t_cur(:gnd_wtc), 'stood', NULL, NULL, '1973-04', '2001-09'), t_say(t_cur(:gnd_empire), 'stood', NULL, NULL, '1931-05'),
       t_say(t_cur(:gnd_burj), 'stood', NULL, NULL, '2010-01');
-- the bridge runs from Copenhagen's shore to Scania's, the falls lie on both banks, and a source places Livingstone
-- Island, on the Zambian lip, in Zimbabwe too
SELECT t_say(t_cur(:gnd_oresund), 'line', 'LINESTRING(12.6000 55.6000, 12.9500 55.5700)'),
       t_say(t_cur(:gnd_falls), 'outline', ST_AsText(box(25.84, -17.95, 25.87, -17.91))),
       t_say(t_cur(:gnd_island), 'placed_in', t_canon_key('mirror:ZWE')::text, skey => 'island-zw');
SELECT t_class(8181, 'Hippopotamus', 'Q8100021', 'ZMB', 'ZWE') AS gnd_hippo \gset
SELECT t_class(8181, 'African buffalo', 'Q8100022', 'ZMB', 'ZWE') AS gnd_buffalo \gset
SELECT t_class(8181, 'Leopard', 'Q8100023', 'ZMB', 'ZWE') AS gnd_leopard \gset
SELECT t_class(8181, 'Nile crocodile', 'Q8100024', 'ZMB', 'ZWE') AS gnd_croc \gset
-- the black rhinoceros, placed in Zimbabwe, was placed in Zambia too until it died out there in 1998
SELECT t_class(8181, 'Black rhinoceros', 'Q8100025', 'ZWE') AS gnd_rhino \gset
SELECT t_say(t_cur(:gnd_rhino), 'placed_in', t_canon_key('mirror:ZMB')::text, NULL, NULL, '1998', skey => 'placed-ZMB-1998'); -- gitleaks:allow -- a statement key of the fixture, not a credential
INSERT INTO maps (slug, lang, drawn_as, axis, is_public) VALUES ('ground-styles', 'en', 'tree', 'years', true), ('ground-towers', 'en', 'table', 'years', true),
  ('ground-bridges', 'en', 'table', 'years', true), ('ground-hidden', 'en', 'table', 'years', false);
INSERT INTO maps (slug, lang, drawn_as, axis, is_public) VALUES ('ground-wildlife', 'en', 'table', 'years', true), ('ground-art', 'en', 'table', 'years', true);
INSERT INTO maps (slug, lang, drawn_as, axis, is_public, scope_wild) VALUES ('ground-big-game', 'en', 'table', 'years', true, false);
INSERT INTO map_feeds (map_id, feed, subjects, asks)
SELECT mp(s), 'P149', ARRAY['place'], false FROM unnest(ARRAY['ground-styles', 'ground-towers', 'ground-bridges', 'ground-hidden']) s
UNION ALL
SELECT mp(s), 'own_item', ARRAY['class'], false FROM unnest(ARRAY['ground-wildlife', 'ground-big-game']) s
UNION ALL
SELECT mp('ground-art'), f, ARRAY[s], false FROM (VALUES ('P149', 'place'), ('P135', 'work')) v(f, s);
INSERT INTO map_feed_kinds (map_id, feed, kind_id) VALUES (mp('ground-wildlife'), 'own_item', 8181), (mp('ground-big-game'), 'own_item', 8181);
INSERT INTO map_terms (map_id, vocab, term, asks, counts, single, acyclic, tree) VALUES (mp('ground-styles'), 'link', 'part_of', false, true, true, true, true);
INSERT INTO map_terms (map_id, vocab, term, asks) VALUES (mp('ground-styles'), 'flag', 'unsourced', false);
CREATE TEMP TABLE gnd_nodes (map text, key text, name text, goal smallint, itm text, parent text);
INSERT INTO gnd_nodes VALUES
  ('ground-styles', 'x:gandhara', 'Gandhara art', 1, NULL, NULL), ('ground-styles', 'x:soviet', 'Soviet modernism', 1, NULL, NULL),
  ('ground-styles', 'x:gothic', 'Gothic architecture', 1, NULL, NULL), ('ground-styles', 'x:brick', 'Brick Gothic', 2, NULL, 'x:gothic'),
  ('ground-towers', 'x:twin', 'The twin towers (fixture)', 1, NULL, NULL), ('ground-towers', 'x:burj', 'The megatall (fixture)', 1, NULL, NULL),
  ('ground-towers', 'x:empire', 'Art Deco towers (fixture)', 1, NULL, NULL), ('ground-bridges', 'x:cable', 'Cable-stayed bridges (fixture)', 1, NULL, NULL),
  ('ground-hidden', 'x:hanse', 'Hanseatic churches (fixture)', 1, NULL, NULL),
  ('ground-wildlife', 'x:hippo', 'Hippopotamus', 1, 'Q8100021', NULL), ('ground-wildlife', 'x:buffalo', 'African buffalo', 1, 'Q8100022', NULL),
  ('ground-wildlife', 'x:leopard', 'Leopard', 1, 'Q8100023', NULL), ('ground-wildlife', 'x:croc', 'Nile crocodile', 1, 'Q8100024', NULL),
  ('ground-big-game', 'x:hippo', 'Hippopotamus', 1, 'Q8100021', NULL),
  ('ground-art', 'x:monuments', 'Soviet monuments (fixture)', 1, NULL, NULL), ('ground-art', 'x:mosaics', 'Soviet mosaics (fixture)', 1, 'Q8100041', NULL),
  ('ground-art', 'x:baroque', 'Baroque architecture (fixture)', NULL, NULL, NULL), ('ground-art', 'x:tuscan', 'Gothic architecture in Tuscany (fixture)', NULL, NULL, NULL);
INSERT INTO map_nodes (map_id, key, item, goal) SELECT mp(map), key, itm, goal FROM gnd_nodes;
INSERT INTO map_texts (map_id, node_id, lang, name) SELECT mp(map), nd(map, key), 'en', name FROM gnd_nodes;
INSERT INTO map_edges (map_id, node_id, kind, target_id) SELECT mp(map), nd(map, key), 'part_of', nd(map, parent) FROM gnd_nodes WHERE parent IS NOT NULL;
INSERT INTO map_scope_regions (map_id, region_key_id) VALUES (mp('ground-big-game'), :gnd_zmb), (mp('ground-big-game'), :gnd_zwe);
-- a node bounded to Tuscany by its region label, resolved by a curator
INSERT INTO map_terms (map_id, vocab, term) VALUES (mp('ground-art'), 'region', 'Tuscany');
UPDATE map_terms SET region_key_id = :gnd_tuscany, decided_by = 81003, decided_at = now() WHERE map_id = mp('ground-art') AND vocab = 'region' AND term = 'Tuscany';
INSERT INTO map_node_terms (map_id, node_id, vocab, term) VALUES (mp('ground-art'), nd('ground-art', 'x:tuscan'), 'region', 'Tuscany');
UPDATE map_nodes SET bounded = true WHERE id = nd('ground-art', 'x:tuscan');
INSERT INTO map_node_terms (map_id, node_id, vocab, term) VALUES (mp('ground-styles'), nd('ground-styles', 'x:soviet'), 'flag', 'unsourced')
RETURNING id AS gnd_flag \gset
SELECT t_cls(t_cur(p), 'P149', (nd(m, k))::text) FROM (VALUES
  (:gnd_buddhas, 'ground-styles', 'x:gandhara'), (:gnd_fuladi, 'ground-styles', 'x:gandhara'), (:gnd_energetik, 'ground-styles', 'x:soviet'),
  (:gnd_marien, 'ground-styles', 'x:brick'), (:gnd_duomo, 'ground-styles', 'x:gothic'), (:gnd_wtc, 'ground-towers', 'x:twin'),
  (:gnd_burj, 'ground-towers', 'x:burj'), (:gnd_empire, 'ground-towers', 'x:empire'), (:gnd_oresund, 'ground-bridges', 'x:cable'),
  (:gnd_marien, 'ground-hidden', 'x:hanse'), (:gnd_prometheus, 'ground-art', 'x:monuments'), (:gnd_frauen, 'ground-art', 'x:baroque'),
  (:gnd_elbe, 'ground-art', 'x:baroque'), (:gnd_duomo, 'ground-art', 'x:tuscan'), (:gnd_marien, 'ground-art', 'x:tuscan'),
  (:gnd_duomo_dup, 'ground-styles', 'x:gothic')) v(p, m, k);
SELECT t_cls(t_record(12, 'Q8100031', NULL, :gnd_mosaic), 'P135', 'Q8100041');
SELECT settle_now();
INSERT INTO map_representatives (map_id, node_id, ord, item, source) VALUES
  (mp('ground-styles'), nd('ground-styles', 'x:gandhara'), 1, 'Q8100001', 'the node''s article (fixture)'),
  (mp('ground-styles'), nd('ground-styles', 'x:gandhara'), 2, 'Q8100002', 'the node''s article (fixture)'),
  (mp('ground-hidden'), nd('ground-hidden', 'x:hanse'), 1, 'Q8100004', 'the node''s article (fixture)'),
  (mp('ground-art'), nd('ground-art', 'x:mosaics'), 1, 'Q8100031', 'the node''s article (fixture)');
INSERT INTO map_representatives (map_id, node_id, ord, place_id, source) VALUES
  (mp('ground-styles'), nd('ground-styles', 'x:gothic'), 1, :gnd_duomo_dup, 'the node''s article (fixture)');
SET CONSTRAINTS map_representatives_counted, map_nodes_goals, map_edges_goals IMMEDIATE;
SET CONSTRAINTS map_representatives_counted, map_nodes_goals, map_edges_goals DEFERRED;
SELECT settle_now();

-- ---------------------------------------------------------------- what the travellers saw
-- the first saw the Buddhas in 1999 and the World Trade Center in 1990, St Mary's and the Duomo; crossed the Øresund
-- Bridge and said the Swedish side, a point on the map at Lernacken; stood at Victoria Falls and said the Zambian bank,
-- where a hippo was seen; saw a buffalo somewhere in the Kavango-Zambezi area, a leopard somewhere in Zambia and a
-- crocodile at Livingstone Island. The second crossed the bridge and saw a hippo at the falls, and said no side; the
-- third saw a hippo and said nowhere.
INSERT INTO visits (user_id, place_id) VALUES (81001, :gnd_buddhas) RETURNING id AS gnd_v_buddhas \gset
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:gnd_v_buddhas, '1999-08');
INSERT INTO visits (user_id, place_id) VALUES (81001, :gnd_wtc) RETURNING id AS gnd_v_wtc \gset
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:gnd_v_wtc, '1990-07');
INSERT INTO visits (user_id, place_id) VALUES (81001, :gnd_marien), (81001, :gnd_duomo), (81002, :gnd_oresund);
INSERT INTO visits (user_id, place_id) VALUES (81001, :gnd_oresund) RETURNING id AS gnd_v_bridge \gset
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (81001, 'Lernacken, the Swedish landfall', ST_SetSRID(ST_MakePoint(12.92, 55.57), 4326), 300, 'map') RETURNING id AS gnd_lernacken \gset
INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question) VALUES (:gnd_v_bridge, :gnd_lernacken, 81001, 'side');
INSERT INTO visits (user_id, place_id) VALUES (81001, :gnd_falls) RETURNING id AS gnd_v_falls \gset
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (81001, 'the Zambian bank of the falls', ST_SetSRID(ST_MakePoint(25.857, -17.92), 4326), 200, 'map') RETURNING id AS gnd_zm_bank \gset
INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question) VALUES (:gnd_v_falls, :gnd_zm_bank, 81001, 'side');
SELECT t_saw(81001, :gnd_hippo, :gnd_falls), t_saw(81001, :gnd_buffalo, NULL, :gnd_kaza_key), t_saw(81001, :gnd_leopard, NULL, :gnd_zmb),
       t_saw(81001, :gnd_croc, :gnd_island), t_saw(81002, :gnd_hippo, :gnd_falls);
INSERT INTO visits (user_id, place_id) VALUES (81004, :gnd_hippo);

-- ---------------------------------------------------------------- a day counts what stood that day
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('traveller-520 a closing of a day of 1950 leaves out Soviet modernism, whose one building rose in 1970: not yet, so neither in N nor gone; of 2005 it counts it, on a line of its own in the closed Exclusion Zone',
  gnd_closing(81001, 'ground-styles', d('1950')) || ' / ' || gnd_closing(81001, 'ground-styles', d('2005')),
  '1 ordinary 2 of 2, 2 ordinary 1 of 1 / 1 ordinary 2 of 2, 1 closed 0 of 1, 2 ordinary 1 of 1');
SELECT expect('traveller-521 a skyscrapers map as of 1990 and of 2005: the twin towers seen in 1990 stand in 1990 and are gone in 2005; the Burj Khalifa, built in 2010, is in neither',
  gnd_closing(81001, 'ground-towers', d('1990')) || ' / ' || gnd_closing(81001, 'ground-towers', d('2005')),
  '1 ordinary 1 of 2 / 1 ordinary 0 of 1, 1 gone 1 of 1');

-- ---------------------------------------------------------------- a side said is where the traveller was
SELECT expect('traveller-522 the Øresund Bridge ticked with its Swedish side is here in Sweden and in Scania, not in Denmark; ticked with no side it lies on both and is here in neither',
  gnd_here(81001, 'ground-bridges', 'x:cable', :gnd_swe) || '/' || gnd_here(81001, 'ground-bridges', 'x:cable', :gnd_scania) || '/'
  || gnd_here(81001, 'ground-bridges', 'x:cable', :gnd_dnk) || ' / ' || gnd_here(81002, 'ground-bridges', 'x:cable', :gnd_swe) || '/'
  || gnd_here(81002, 'ground-bridges', 'x:cable', :gnd_dnk),
  '1/1/0 / 0/0');
SELECT expect('traveller-523 a hippo seen at Victoria Falls from the Zambian side said is here in Zambia, not in Zimbabwe; seen there with no side, in neither',
  gnd_here(81001, 'ground-wildlife', 'x:hippo', :gnd_zmb) || '/' || gnd_here(81001, 'ground-wildlife', 'x:hippo', :gnd_zwe) || ' / '
  || gnd_here(81002, 'ground-wildlife', 'x:hippo', :gnd_zmb) || '/' || gnd_here(81002, 'ground-wildlife', 'x:hippo', :gnd_zwe),
  '1/0 / 0/0');
-- the falls ticked from both banks over two trips: a hippo seen at the falls, saying no side of its own, is never lost
-- (seen, and here in the Kavango-Zambezi area that holds both banks) but is here in neither country, counts on no map
-- scoped to Zambia, and asks its side; answered for that sighting, the Zambian bank places it. The Øresund Bridge ticked
-- from both landfalls is here in both, since the traveller stood on each
SAVEPOINT gnd_sides;
SELECT id AS gnd_v_hippo FROM visits WHERE user_id = 81001 AND place_id = :gnd_hippo \gset
INSERT INTO map_scope_regions (map_id, region_key_id) VALUES (mp('ground-wildlife'), :gnd_zmb);
SELECT s.seen AS gnd_scoped_one_side FROM nodes_seen(81001, ARRAY[nd('ground-wildlife', 'x:hippo')]) s \gset
DELETE FROM map_scope_regions WHERE map_id = mp('ground-wildlife');
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (81001, 'the Zimbabwean side of the falls', ST_SetSRID(ST_MakePoint(25.857, -17.94), 4326), 200, 'map') RETURNING id AS gnd_zw_bank \gset
INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question) VALUES (:gnd_v_falls, :gnd_zw_bank, 81001, 'side');
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (81001, 'Kastrup, the Danish landfall', ST_SetSRID(ST_MakePoint(12.65, 55.62), 4326), 300, 'map') RETURNING id AS gnd_kastrup \gset
INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question) VALUES (:gnd_v_bridge, :gnd_kastrup, 81001, 'side');
SELECT gnd_here(81001, 'ground-wildlife', 'x:hippo', :gnd_zmb) || '/' || gnd_here(81001, 'ground-wildlife', 'x:hippo', :gnd_zwe) || '/'
       || gnd_here(81001, 'ground-wildlife', 'x:hippo', :'gnd_kaza_key') || ' '
       || gnd_here(81001, 'ground-bridges', 'x:cable', :gnd_swe) || '/' || gnd_here(81001, 'ground-bridges', 'x:cable', :gnd_dnk) || ' '
       || CASE WHEN EXISTS (SELECT 1 FROM visit_ground(81001) g WHERE g.visit_id = :gnd_v_hippo AND g.state = 'several') THEN 'asked' ELSE 'not asked' END
       AS gnd_two_sides \gset
INSERT INTO map_scope_regions (map_id, region_key_id) VALUES (mp('ground-wildlife'), :gnd_zmb);
SELECT s.seen AS gnd_scoped_two_sides FROM nodes_seen(81001, ARRAY[nd('ground-wildlife', 'x:hippo')]) s \gset
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (81001, 'the Zambian bank, where the hippo was', ST_SetSRID(ST_MakePoint(25.857, -17.92), 4326), 200, 'map') RETURNING id AS gnd_hippo_side \gset
INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question, where_answer_id)
SELECT :gnd_v_hippo, :gnd_hippo_side, 81001, 'side', w.id FROM visit_answers w
 WHERE w.visit_id = :gnd_v_hippo AND w.answer_visit_id = :gnd_v_falls AND w.question = 'where';
SELECT expect('traveller-210 a hippo seen at Victoria Falls ticked from both banks is seen, here in neither Zambia nor Zimbabwe, here in the area holding both banks, on no map scoped to Zambia, and asked its side; answered from the Zambian bank it is here in Zambia alone; the Øresund Bridge ticked from both landfalls is here in Sweden and in Denmark',
  :'gnd_scoped_one_side' || ' ' || :'gnd_two_sides' || ' ' || :'gnd_scoped_two_sides' || ' '
  || gnd_here(81001, 'ground-wildlife', 'x:hippo', :gnd_zmb) || '/' || gnd_here(81001, 'ground-wildlife', 'x:hippo', :gnd_zwe) || ' '
  || CASE WHEN EXISTS (SELECT 1 FROM visit_ground(81001) g WHERE g.visit_id = :gnd_v_hippo AND g.state = 'several') THEN 'asked' ELSE 'not asked' END,
  '1 0/0/1 1/1 asked 0 1/0 not asked');
ROLLBACK TO SAVEPOINT gnd_sides;

-- ---------------------------------------------------------------- here is decided by ground
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('traveller-524 St Mary''s in Lübeck is here in Schleswig-Holstein and not in a West Holstein cut that holds only part of its leaf',
  gnd_here(81001, 'ground-styles', 'x:brick', :gnd_sh) || '/' || gnd_here(81001, 'ground-styles', 'x:brick', :'gnd_wholstein_key'), '1/0');
SELECT expect('traveller-525 the Duomo is here in Florence and not in the Florentine Chianti, which holds part of Tuscany''s leaf too',
  gnd_here(81001, 'ground-styles', 'x:gothic', :'gnd_florence_key') || '/' || gnd_here(81001, 'ground-styles', 'x:gothic', :'gnd_chianti_key'), '1/0');
SELECT expect('traveller-526 a region given as the where counts here only where it lies within the region read: a buffalo somewhere in the Kavango-Zambezi area is here there and not in Zambia; a leopard somewhere in Zambia is here in Zambia and in the area that holds its leaf whole',
  gnd_here(81001, 'ground-wildlife', 'x:buffalo', :'gnd_kaza_key') || '/' || gnd_here(81001, 'ground-wildlife', 'x:buffalo', :gnd_zmb) || ' / '
  || gnd_here(81001, 'ground-wildlife', 'x:leopard', :gnd_zmb) || '/' || gnd_here(81001, 'ground-wildlife', 'x:leopard', :'gnd_kaza_key'),
  '1/0 / 1/1');
SELECT expect('traveller-527 a place is where its own ground is, a statement placing it elsewhere aside: a crocodile at Livingstone Island, which a source places in Zimbabwe too, is here in Zambia',
  gnd_here(81001, 'ground-wildlife', 'x:croc', :gnd_zmb) || '/' || gnd_here(81001, 'ground-wildlife', 'x:croc', :gnd_zwe), '1/0');
INSERT INTO visits (user_id, country_id, country_pov_id, country_release_id) VALUES (81004, ccid('ZM'), pov('ground-fixture'), 600) RETURNING id AS gnd_v_zm \gset
SELECT expect_error('traveller-528 a country given as a sighting''s where is refused at entry: a hippo "somewhere in Zambia" is a claim, never ground',
  format('INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question) SELECT v.id, %s, 81004, %L FROM visits v WHERE v.user_id = 81004 AND v.place_id = %s',
         :gnd_v_zm, 'where', :gnd_hippo), '23514');
SELECT expect('traveller-529 a sighting that says no where counts on a map unscoped and on no scoped one: the third traveller''s hippo; the second''s, at the falls on both banks, lies within the two countries'' scope',
  (SELECT s.seen FROM nodes_seen(81004, ARRAY[nd('ground-wildlife', 'x:hippo')]) s) || '/' || (SELECT s.seen FROM nodes_seen(81004, ARRAY[nd('ground-big-game', 'x:hippo')]) s)
  || ' / ' || (SELECT s.seen FROM nodes_seen(81002, ARRAY[nd('ground-big-game', 'x:hippo')]) s), '1/0 / 1');
SELECT expect('traveller-530 with no region asked, seen here is no count at all, not none',
  gnd_here(81001, 'ground-styles', 'x:gandhara', NULL), '-');
-- a set of wheres is located where by where, each as it would be alone: in Zambia, Livingstone Island and a region
-- given as Zambia lie within, Florence Cathedral, the falls on both banks and a region across the Kavango-Zambezi area
-- do not; in Florence only the cathedral does
SELECT expect('traveller-952 a set of wheres is answered where by where, as each alone: in Zambia the island and the region given as Zambia, in Florence the cathedral, and no where differs from its answer alone',
  (SELECT string_agg(g.w::text, ',' ORDER BY g.w)
     FROM grounds_within(ARRAY[:gnd_duomo, :gnd_island, :gnd_falls, NULL, NULL], ARRAY[NULL, NULL, NULL, :'gnd_kaza_key', :gnd_zmb]::int[],
                         NULL, NULL, ARRAY[:gnd_zmb]) g)
  || ' / ' || (SELECT string_agg(g.w::text, ',' ORDER BY g.w)
                 FROM grounds_within(ARRAY[:gnd_duomo, :gnd_island, :gnd_marien], NULL, NULL, NULL, ARRAY[:'gnd_florence_key']::int[]) g)
  || ' / ' || (SELECT count(*) FROM unnest(ARRAY[:gnd_duomo, :gnd_island, :gnd_falls, :gnd_marien, NULL, NULL],
                                           ARRAY[NULL, NULL, NULL, NULL, :'gnd_kaza_key', :gnd_zmb]::int[]) WITH ORDINALITY x (p, k, i)
                 CROSS JOIN unnest(ARRAY[:gnd_zmb, :gnd_zwe, :gnd_sh, :'gnd_florence_key', :'gnd_kaza_key']::int[]) r (key)
                WHERE (x.i IN (SELECT g.w FROM grounds_within(ARRAY[:gnd_duomo, :gnd_island, :gnd_falls, :gnd_marien, NULL, NULL],
                                                               ARRAY[NULL, NULL, NULL, NULL, :'gnd_kaza_key', :gnd_zmb]::int[], NULL, NULL, ARRAY[r.key]) g))
                      IS DISTINCT FROM EXISTS (SELECT 1 FROM grounds_within(ARRAY[x.p], ARRAY[x.k], NULL, NULL, ARRAY[r.key]))),
  '2,5 / 1 / 0');
-- Florence's old market, the Mercato Vecchio, stood where the Piazza della Repubblica is until the city cleared it in
-- the 1890s; its source gives no place for it since, so its own ground is a pin of past days only. It lies where it
-- stood: within the drawn Florence, which holds a brick of Tuscany's leaf and not the leaf, and not within the Chianti
SAVEPOINT gnd_cleared;
SELECT t_place() AS gnd_market \gset
SELECT t_say(t_cur(:gnd_market), 'name', 'Mercato Vecchio, Florence (fixture)'), t_say(t_cur(:gnd_market), 'admission', 'admitted', 8180, rsn => 'curator-word'),
       t_say(t_cur(:gnd_market), 'location', pt(11.2540, 43.7714), NULL, '1300', '1890');
SELECT settle_now();
SELECT expect('traveller-977 a place cleared away lies within a region by the ground it stood on, on no day of today: Florence''s old market is within the drawn Florence, which holds only a brick of Tuscany''s leaf, and not within the Florentine Chianti',
  (SELECT (count(*) > 0 AND bool_and(NOT pb.days @> today_day()))::text FROM place_bricks pb WHERE pb.place_id = :gnd_market) || '/'
  || EXISTS (SELECT 1 FROM grounds_within(ARRAY[:gnd_market], NULL, NULL, NULL, ARRAY[:'gnd_florence_key']::int[])) || '/'
  || EXISTS (SELECT 1 FROM grounds_within(ARRAY[:gnd_market], NULL, NULL, NULL, ARRAY[:'gnd_chianti_key']::int[])),
  'true/true/false');
ROLLBACK TO SAVEPOINT gnd_cleared;

-- ---------------------------------------------------------------- the places a region lists; a country on its days
SELECT expect('traveller-531 a canon key lists what the canon''s list holds: St Mary''s, never the farm in no kind beside it',
  (:gnd_marien IN (SELECT k.place_id FROM key_places(:gnd_sh) k))::text || '/' || (:gnd_farm IN (SELECT k.place_id FROM key_places(:gnd_sh) k))::text, 'true/false');
SELECT expect('traveller-532 a country''s list reads the days asked: Afghanistan in 1999 lists the Buddhas of Bamiyan, today it does not',
  (:gnd_buddhas IN (SELECT k.place_id FROM key_places(NULL, int4range(d('1999'), d('2000')), 'AF', pov('ground-fixture')) k))::text || '/'
  || (:gnd_buddhas IN (SELECT k.place_id FROM key_places(NULL, NULL, 'AF', pov('ground-fixture')) k))::text, 'true/false');

-- ---------------------------------------------------------------- who sees a map; a node's page; a term that asks
SELECT expect('traveller-533 a hidden map is drawn, carded, scoped, closed and listed to its curators alone: a signed-out reader and a traveller read nothing of it',
  (SELECT count(*) FROM map_draw(mp('ground-hidden'))) || ',' || (SELECT count(*) FROM node_card(nd('ground-hidden', 'x:hanse'))) || ','
  || (SELECT count(*) FROM node_representatives(nd('ground-hidden', 'x:hanse'), 81001)) || ',' || (SELECT count(*) FROM map_closing(81001, ARRAY[mp('ground-hidden')]))
  || ',' || (SELECT count(*) FROM nodes_seen(81001, ARRAY[nd('ground-hidden', 'x:hanse')])) || ',' || (SELECT count(*) FROM map_slice(81001, mp('ground-hidden'), :gnd_sh))
  || ' / ' || (SELECT count(*) FROM map_draw(mp('ground-hidden'), '{}', false, 81003)) || ',' || (SELECT count(*) FROM node_card(nd('ground-hidden', 'x:hanse'), '{}', 81003)) || ','
  || (SELECT count(*) FROM node_representatives(nd('ground-hidden', 'x:hanse'), 81003)) || ',' || (SELECT count(*) FROM map_closing(81003, ARRAY[mp('ground-hidden')])),
  '0,0,0,0,0,0 / 1,1,1,1');
SELECT expect('traveller-534 Gandhara art''s page for the traveller who saw the Buddhas of Bamiyan in 1999 shows them, seen, after the caves of Fuladi that still stand; signed out, the caves alone',
  t_reps(nd('ground-styles', 'x:gandhara'), 81001) || ' / ' || t_reps(nd('ground-styles', 'x:gandhara')),
  '1 Fuladi caves (x:gandhara), 2 Buddhas of Bamiyan* (x:gandhara) / 1 Fuladi caves (x:gandhara)');
UPDATE map_terms SET asks = true WHERE map_id = mp('ground-styles') AND vocab = 'flag' AND term = 'unsourced';
SELECT count(*) AS gnd_due1 FROM questions_due WHERE map_node_term_id = :gnd_flag AND NOT closes \gset
SELECT t_open_due('map_flag') >= 0;
SELECT count(*) AS gnd_open1 FROM questions WHERE map_node_term_id = :gnd_flag AND closed_at IS NULL \gset
UPDATE map_terms SET asks = false WHERE map_id = mp('ground-styles') AND vocab = 'flag' AND term = 'unsourced';
SELECT count(*) AS gnd_due2 FROM questions_due WHERE map_node_term_id = :gnd_flag AND closes \gset
SELECT t_open_due('map_flag') >= 0;
SELECT expect('traveller-535 a term made to ask marks the question of every row under it due, which the opener asks, and one that asks no more marks it moot, which the opener closes',
  :gnd_due1 || '/' || :gnd_open1 || '/' || :gnd_due2 || '/' || (SELECT count(*) FROM questions WHERE map_node_term_id = :gnd_flag AND closed_at IS NULL) || '/'
  || (SELECT count(*) FROM questions WHERE map_node_term_id = :gnd_flag), '1/1/1/0/1');
-- ---------------------------------------------------------------- a day's ground; a work's venues on their days
SELECT expect('traveller-536 a closing of a day of 2005 puts a goal where its subjects stood that day: Prometheus, placed in Pripyat only until 1987, stands in ground of no region, and the mosaic on the Energetik''s wall in the closed Zone, not at the Kyiv combine it left in 1970',
  gnd_closing(81001, 'ground-art', d('2005')), '1 ordinary 0 of 1, 1 closed 0 of 1');
SELECT expect('traveller-537 a work is offered on the days it is at a venue: the mosaic in 1965, made in 1969, is offered in no kind, today in the Energetik''s',
  (SELECT count(*) FROM offered_subject_kinds(NULL, :gnd_mosaic, int4range(d('1965'), d('1966')))) || '/' || (SELECT count(*) FROM offered_subject_kinds(NULL, :gnd_mosaic, NULL)), '0/1');
SELECT expect('traveller-538 what is worth seeing in a region is what stands there today: the mosaic in the Zone, and nothing in Kyiv Oblast, whose combine held it in 1969',
  gnd_sugg(:gnd_zone) || ' / ' || gnd_sugg(:gnd_kyiv), '1 x:mosaics: Mosaic of the Energetik''s foyer (fixture) / none');
SELECT expect('traveller-539 where a species is met is where it is placed today: the black rhinoceros in Zimbabwe, no more in Zambia, where it died out in 1998',
  (SELECT string_agg(rk.label, ',' ORDER BY rk.label) FROM where_to_see(:gnd_rhino) w JOIN region_keys rk ON rk.id = w.region_key_id), 'mirror:ZWE');
SELECT expect('traveller-540 a whole is counted by its parts on the days they are its parts: today the Dresden Elbe Valley and the Frauenkirche are two units, in 2005 the site counted through the church',
  gnd_units('ground-art', 'x:baroque') || ' / ' || gnd_units('ground-art', 'x:baroque', d('2005')), 'Dresden Elbe Valley, Frauenkirche, Dresden / Frauenkirche, Dresden');
SELECT expect('traveller-541 a node bounded to Tuscany lists what lies in Tuscany''s ground: the Duomo, never St Mary''s in Lübeck though its style is the same',
  gnd_units('ground-art', 'x:tuscan'), 'Florence Cathedral');
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', :gnd_duomo, :gnd_duomo_dup, 'similar', 'curator', 81003, 'same', 81003, now(), now());
UPDATE places SET merged_into_id = :gnd_duomo WHERE id = :gnd_duomo_dup;
SELECT settle_now();
SELECT expect('traveller-542 a representative named by a record merged since names its survivor: Gothic architecture''s entry for the Duomo''s duplicate record gives the Duomo its badge',
  (SELECT string_agg(b.name, ', ' ORDER BY b.name) FROM subject_badges(:gnd_duomo) b), 'Gothic architecture');
SAVEPOINT gnd_no_zoo;
UPDATE kinds SET captive = false WHERE captive;
SELECT expect('traveller-543 a sighting a region answers is wild or captive only as its traveller says, whatever the catalogue holds of zoos: a buffalo somewhere in the Kavango-Zambezi area, unsaid, stays unsaid in a catalogue with none',
  (SELECT coalesce(s.captive::text, 'unsaid') FROM class_sightings(81001) s WHERE s.class_id = :gnd_buffalo), 'unsaid');
ROLLBACK TO SAVEPOINT gnd_no_zoo;
-- ---------------------------------------------------------------- a sighting's side is its own
-- One tick on the hippo, seen at Victoria Falls, ticked from both banks, and at the Øresund Bridge, ticked from both
-- landfalls: each sighting is asked its side apart, and a side answered names the sighting it locates, so the Zambian
-- bank at the falls leaves the bridge sighting asked and where the bridge is.
-- here in Zambia, Zimbabwe, Sweden and Denmark, the places its sightings are asked at, and whether it counts on the
-- wildlife map scoped to Sweden and Denmark
CREATE OR REPLACE FUNCTION gnd_sighting_state(u int, hv int) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  r text;
BEGIN
  r := gnd_here(u, 'ground-wildlife', 'x:hippo', t_canon_key('mirror:ZMB')) || '/' || gnd_here(u, 'ground-wildlife', 'x:hippo', t_canon_key('mirror:ZWE'))
    || '/' || gnd_here(u, 'ground-wildlife', 'x:hippo', t_canon_key('mirror:SWE')) || '/' || gnd_here(u, 'ground-wildlife', 'x:hippo', t_canon_key('mirror:DNK'))
    || ' asked: ' || coalesce((SELECT string_agg(DISTINCT p.name COLLATE "C", ', ' ORDER BY p.name COLLATE "C") FROM visit_ground(u) g JOIN places p ON p.id = g.place_id
                               WHERE g.visit_id = hv AND g.state = 'several'), 'none');
  INSERT INTO map_scope_regions (map_id, region_key_id) VALUES (mp('ground-wildlife'), t_canon_key('mirror:SWE')), (mp('ground-wildlife'), t_canon_key('mirror:DNK'));
  r := r || ' scoped: ' || coalesce((SELECT s.seen::text FROM nodes_seen(u, ARRAY[nd('ground-wildlife', 'x:hippo')]) s), '-');
  DELETE FROM map_scope_regions WHERE map_id = mp('ground-wildlife');
  RETURN r;
END $$;
-- a side the traveller gives for the hippo's sighting at a place, naming that sighting's 'where' answer
CREATE OR REPLACE FUNCTION gnd_sighting_side(u int, at_place int, side_visit int) RETURNS text LANGUAGE sql AS $$
  SELECT format('INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question, where_answer_id) VALUES (%s, %s, %s, %L, %s)',
                w.visit_id, side_visit, u, 'side', w.id)
    FROM visit_answers w JOIN visits h ON h.id = w.visit_id AND h.user_id = u JOIN places c ON c.id = h.place_id AND c.is_class
    JOIN visits a ON a.id = w.answer_visit_id AND a.place_id = at_place
   WHERE w.question = 'where' $$;
SELECT count(*) AS gnd_answers0 FROM visit_answers WHERE user_id IN (81001, 81002) \gset
SAVEPOINT gnd_sighting_sides;
SELECT id AS gnd_v_hippo FROM visits WHERE user_id = 81001 AND place_id = :gnd_hippo \gset
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (81001, 'the Zimbabwean side of the falls', ST_SetSRID(ST_MakePoint(25.857, -17.94), 4326), 200, 'map') RETURNING id AS gnd_zw_bank \gset
INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question) VALUES (:gnd_v_falls, :gnd_zw_bank, 81001, 'side');
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (81001, 'Kastrup, the Danish landfall', ST_SetSRID(ST_MakePoint(12.65, 55.62), 4326), 300, 'map') RETURNING id AS gnd_kastrup \gset
INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question) VALUES (:gnd_v_bridge, :gnd_kastrup, 81001, 'side');
SELECT t_saw(81001, :gnd_hippo, :gnd_oresund);
SELECT expect('traveller-240 a hippo seen at Victoria Falls, ticked from both banks, and at the Øresund Bridge, ticked from both landfalls, is here in none of the four countries and asked its side at both places; the bridge sighting counts on the map scoped to Sweden and Denmark',
  gnd_sighting_state(81001, :gnd_v_hippo), '0/0/0/0 asked: Victoria Falls, Øresund Bridge scoped: 1');
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (81001, 'the Zambian bank, where the hippo was', ST_SetSRID(ST_MakePoint(25.857, -17.92), 4326), 200, 'map') RETURNING id AS gnd_hippo_zm \gset
SELECT gnd_sighting_side(81001, :gnd_falls, :gnd_hippo_zm) AS gnd_stmt \gset
:gnd_stmt;
SELECT expect('traveller-241 the hippo''s side at the falls answered from the Zambian bank places that sighting alone: here in Zambia, the bridge sighting still asked and on the map scoped to Sweden and Denmark',
  gnd_sighting_state(81001, :gnd_v_hippo), '1/0/0/0 asked: Øresund Bridge scoped: 1');
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (81001, 'Lernacken, where the hippo was', ST_SetSRID(ST_MakePoint(12.92, 55.57), 4326), 300, 'map') RETURNING id AS gnd_hippo_se \gset
SELECT gnd_sighting_side(81001, :gnd_oresund, :gnd_hippo_se) AS gnd_stmt \gset
:gnd_stmt;
SELECT expect('traveller-242 its side at the bridge answered from Lernacken too: here in Zambia and in Sweden, never in Zimbabwe or Denmark, and asked nothing',
  gnd_sighting_state(81001, :gnd_v_hippo), '1/0/1/0 asked: none scoped: 1');
ROLLBACK TO SAVEPOINT gnd_sighting_sides;
-- the second traveller ticked the falls with no side and says where the hippo was seen from: the sighting's own side
-- places it, whatever the falls' tick holds; a region named as the side is tested by its ground as a point is
SAVEPOINT gnd_sighting_sides;
SELECT id AS gnd_v_hippo2 FROM visits WHERE user_id = 81002 AND place_id = :gnd_hippo \gset
SELECT id AS gnd_v_falls2 FROM visits WHERE user_id = 81002 AND place_id = :gnd_falls \gset
SELECT gnd_here(81002, 'ground-wildlife', 'x:hippo', :gnd_zmb) || '/' || gnd_here(81002, 'ground-wildlife', 'x:hippo', :gnd_zwe) AS gnd_hippo2_before \gset
INSERT INTO visits (user_id, region_key_id) VALUES (81002, t_canon_key('mirror:DNK.x-capital')) RETURNING id AS gnd_capital2 \gset
INSERT INTO visits (user_id, region_key_id) VALUES (81002, t_canon_key('mirror:ZMB.x-southern')) RETURNING id AS gnd_southern2 \gset
SELECT gnd_sighting_side(81002, :gnd_falls, :gnd_capital2) AS gnd_stmt \gset
SELECT expect_error('traveller-244 a side named by a region''s key is tested by its ground as a point is: the Capital Region of Denmark is no side of the hippo''s sighting at Victoria Falls',
  :'gnd_stmt', '23514');
SELECT expect_error('traveller-245 nor of the falls'' own tick: a region that holds none of the leaves the falls lie on is refused as their side',
  format('INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question) VALUES (%s, %s, 81002, %L)', :gnd_v_falls2, :gnd_capital2, 'side'), '23514');
SAVEPOINT gnd_southern;
SELECT gnd_sighting_side(81002, :gnd_falls, :gnd_southern2) AS gnd_stmt \gset
:gnd_stmt;
SELECT expect('traveller-246 the hippo''s side at the falls named by Zambia''s Southern Province, which holds the Zambian bank, stands and places it in Zambia',
  gnd_here(81002, 'ground-wildlife', 'x:hippo', :gnd_zmb) || '/' || gnd_here(81002, 'ground-wildlife', 'x:hippo', :gnd_zwe), '1/0');
ROLLBACK TO SAVEPOINT gnd_southern;
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (81002, 'the Zambian bank, where the hippo was', ST_SetSRID(ST_MakePoint(25.857, -17.92), 4326), 200, 'map') RETURNING id AS gnd_hippo2_zm \gset
SELECT gnd_sighting_side(81002, :gnd_falls, :gnd_hippo2_zm) AS gnd_stmt \gset
:gnd_stmt;
SELECT expect('traveller-243 the falls ticked with no side, the hippo seen there answered from the Zambian bank is here in Zambia, not in Zimbabwe; before, in neither',
  :'gnd_hippo2_before' || ' ' || gnd_here(81002, 'ground-wildlife', 'x:hippo', :gnd_zmb) || '/' || gnd_here(81002, 'ground-wildlife', 'x:hippo', :gnd_zwe), '0/0 1/0');
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (81002, 'the Zambian bank again', ST_SetSRID(ST_MakePoint(25.856, -17.92), 4326), 200, 'map') RETURNING id AS gnd_hippo2_again \gset
SELECT expect_error('traveller-247 a species has no ground of its own: a side on the hippo''s tick that names no sighting is refused',
  format('INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question) VALUES (%s, %s, 81002, %L)', :gnd_v_hippo2, :gnd_hippo2_again, 'side'), '23514');
SELECT expect_error('traveller-248 a side locates a sighting: one naming another side of the tick is refused',
  format('INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question, where_answer_id) SELECT %s, %s, 81002, %L, s.id FROM visit_answers s WHERE s.visit_id = %s AND s.question = %L',
         :gnd_v_hippo2, :gnd_hippo2_again, 'side', :gnd_v_hippo2, 'side'), '23514');
SELECT expect_error('traveller-249 a side locates a sighting of its own tick: one naming another traveller''s sighting is refused',
  format('INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question, where_answer_id) SELECT %s, %s, 81002, %L, w.id FROM visit_answers w WHERE w.user_id = 81001 AND w.question = %L LIMIT 1',
         :gnd_v_hippo2, :gnd_hippo2_again, 'side', 'where'), '23503');
ROLLBACK TO SAVEPOINT gnd_sighting_sides;
-- A traveller's ground is read from that traveller's visits alone, so its cost never grows with other travellers':
-- no scan of the visits in the ground or the map's paint reads more rows than the first traveller holds (a view's
-- paint and a country's "k of N" read the visits only through the ground)
CREATE OR REPLACE FUNCTION gnd_reads_own(q text, u int) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  j jsonb;
BEGIN
  EXECUTE 'EXPLAIN (ANALYZE, FORMAT JSON) ' || q INTO j;
  RETURN (WITH RECURSIVE n(p) AS (SELECT j -> 0 -> 'Plan' UNION ALL SELECT c FROM n CROSS JOIN LATERAL jsonb_array_elements(n.p -> 'Plans') c)
          SELECT format('%s scans, at most %s rows of %s', count(*), coalesce(max((p ->> 'Actual Rows')::numeric), 0), (SELECT count(*) FROM visits v WHERE v.user_id = u))
            FROM n WHERE p ->> 'Relation Name' = 'visits');
END $$;
CREATE OR REPLACE FUNCTION gnd_reads_only_own(q text, u int) RETURNS text LANGUAGE sql AS $$
  SELECT CASE WHEN split_part(r, ' ', 5)::numeric <= split_part(r, ' ', 8)::numeric THEN 'own' ELSE r END
    FROM (SELECT gnd_reads_own(q, u) AS r) x $$;
SELECT 'traveller ground reads: ' || gnd_reads_own('SELECT * FROM visit_ground(81001)', 81001) || '; of every visit: ' || (SELECT count(*) FROM visits);
SELECT expect('traveller-250 the first traveller''s ground and map paint read none of the other travellers'' visits',
  gnd_reads_only_own('SELECT * FROM visit_ground(81001)', 81001) || ' ' || gnd_reads_only_own('SELECT * FROM visit_paint(81001)', 81001), 'own own');
SELECT expect('traveller-251 the sighting cases leave the travellers'' answers as they were',
  ((SELECT count(*) FROM visit_answers WHERE user_id IN (81001, 81002)) - :gnd_answers0)::text, '0');
-- A release's state moved (the fixture's mirror went live above): the release epoch moved with it, every traveller
-- was marked, and the background pass derives them again on it
SELECT t_settle_travellers(100000) >= 0 AS gnd_settled \gset
SELECT expect('traveller-314 a release going live moves the release epoch, and the background pass derives every traveller again on it and on the release read today',
  ((SELECT epoch FROM canon_epoch) > :gnd_epoch0) || '/' || (SELECT count(*) FROM traveller_drift() d WHERE d.family = 'state'),
  'true/0');
SELECT expect('traveller-315 and every traveller''s stored rows are those a derivation from scratch gives, the sightings and their sides among them',
  (SELECT count(*) FROM traveller_drift())::text, '0');
-- a fold of two ticks that both said where a sighting was: the folded one's side of that sighting stays, tied to the
-- kept tick's "where", and a side both gave is kept once (a buffalo's tick folded into the hippo's stands in for two
-- ticks a region's merge folds)
SAVEPOINT gnd_fold_sides;
SELECT id AS gnd_v_hippo FROM visits WHERE user_id = 81001 AND place_id = :gnd_hippo \gset
SELECT id AS gnd_v_buffalo FROM visits WHERE user_id = 81001 AND place_id = :gnd_buffalo \gset
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (81001, 'the Zimbabwean side of the falls', ST_SetSRID(ST_MakePoint(25.857, -17.94), 4326), 200, 'map') RETURNING id AS gnd_zw_bank \gset
INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question) VALUES (:gnd_v_falls, :gnd_zw_bank, 81001, 'side');
SELECT t_saw(81001, :gnd_buffalo, :gnd_falls);
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (81001, 'the Zambian bank, where it was seen', ST_SetSRID(ST_MakePoint(25.857, -17.92), 4326), 200, 'map') RETURNING id AS gnd_fold_zm \gset
INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question, where_answer_id)
SELECT v.id, :gnd_fold_zm, 81001, 'side', w.id FROM visits v JOIN visit_answers w ON w.visit_id = v.id AND w.answer_visit_id = :gnd_v_falls AND w.question = 'where'
 WHERE v.id = :gnd_v_buffalo;
SELECT fold_visit(:gnd_v_hippo, :gnd_v_buffalo);
SELECT expect('traveller-316 a tick folded into another that said the same where keeps its side of that sighting, tied to the kept tick''s where, and the store follows the fold',
  (SELECT count(*) FROM visit_answers s JOIN visit_answers w ON w.id = s.where_answer_id
    WHERE s.visit_id = :gnd_v_hippo AND s.question = 'side' AND s.answer_visit_id = :gnd_fold_zm AND w.answer_visit_id = :gnd_v_falls)
  || '/' || gnd_here(81001, 'ground-wildlife', 'x:hippo', :gnd_zmb) || '/' || (SELECT count(*) FROM traveller_drift(81001)),
  '1/1/0');
ROLLBACK TO SAVEPOINT gnd_fold_sides;
SAVEPOINT gnd_fold_sides;
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (81001, 'the Zimbabwean side of the falls', ST_SetSRID(ST_MakePoint(25.857, -17.94), 4326), 200, 'map') RETURNING id AS gnd_zw_bank \gset
INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question) VALUES (:gnd_v_falls, :gnd_zw_bank, 81001, 'side');
SELECT t_saw(81001, :gnd_buffalo, :gnd_falls);
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (81001, 'the Zambian bank, where it was seen', ST_SetSRID(ST_MakePoint(25.857, -17.92), 4326), 200, 'map') RETURNING id AS gnd_fold_zm \gset
INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question, where_answer_id)
SELECT v.id, :gnd_fold_zm, 81001, 'side', w.id FROM visits v JOIN visit_answers w ON w.visit_id = v.id AND w.answer_visit_id = :gnd_v_falls AND w.question = 'where'
 WHERE v.id IN (:gnd_v_buffalo, :gnd_v_hippo);
SELECT fold_visit(:gnd_v_hippo, :gnd_v_buffalo);
SELECT expect('traveller-317 a side both folded ticks gave of the one sighting is kept once',
  (SELECT count(*) FROM visit_answers s WHERE s.visit_id = :gnd_v_hippo AND s.question = 'side' AND s.answer_visit_id = :gnd_fold_zm)::text,
  '1');
ROLLBACK TO SAVEPOINT gnd_fold_sides;
-- a sighting's side named by a region's key, the key's ticks then moved to another region (a merge): the side is
-- flagged as no longer fitting, as a trip is, and the move is never refused
SAVEPOINT gnd_side_moved;
SELECT id AS gnd_v_hippo2 FROM visits WHERE user_id = 81002 AND place_id = :gnd_hippo \gset
INSERT INTO visits (user_id, region_key_id) VALUES (81002, t_canon_key('mirror:ZMB.x-southern')) RETURNING id AS gnd_southern2 \gset
SELECT gnd_sighting_side(81002, :gnd_falls, :gnd_southern2) AS gnd_stmt \gset
:gnd_stmt;
SELECT count(*) AS gnd_unfit_before, traveller_marked(81002) AS gnd_marked_before FROM visit_answers_unfit WHERE user_id = 81002 \gset
SELECT move_key_holders(t_canon_key('mirror:ZMB.x-southern'), t_canon_key('mirror:DNK.x-capital'));
SELECT expect('traveller-318 a sighting''s side named by Zambia''s Southern Province, its tick moved onto Denmark''s Capital Region: flagged as no longer fitting, the move done, and the traveller marked for the background, the merge''s statements being none of theirs',
  :gnd_unfit_before || '/' || (SELECT string_agg(u.question, ',') FROM visit_answers_unfit u WHERE u.user_id = 81002)
  || '/' || (SELECT count(*) FROM visits v WHERE v.id = :gnd_southern2 AND v.region_key_id = t_canon_key('mirror:DNK.x-capital')) || '/' || :'gnd_marked_before' || '/' || traveller_marked(81002),
  '0/side/1/f/true');
ROLLBACK TO SAVEPOINT gnd_side_moved;
-- the same, the traveller also holding a tick on Denmark's Capital Region: the move folds the two ticks into the one
-- already there, and the side, now pointing at that tick, is flagged as no longer fitting; the fold is never refused
SAVEPOINT gnd_side_folded;
INSERT INTO visits (user_id, region_key_id) VALUES (81002, t_canon_key('mirror:ZMB.x-southern')) RETURNING id AS gnd_southern3 \gset
INSERT INTO visits (user_id, region_key_id) VALUES (81002, t_canon_key('mirror:DNK.x-capital')) RETURNING id AS gnd_capital3 \gset
SELECT gnd_sighting_side(81002, :gnd_falls, :gnd_southern3) AS gnd_stmt \gset
:gnd_stmt;
SELECT move_key_holders(t_canon_key('mirror:ZMB.x-southern'), t_canon_key('mirror:DNK.x-capital'));
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('traveller-375 a sighting''s side named by Zambia''s Southern Province, its tick folded into the traveller''s tick on Denmark''s Capital Region: flagged as no longer fitting, the fold done, in step',
  (SELECT string_agg(u.question, ',') FROM visit_answers_unfit u WHERE u.user_id = 81002)
  || '/' || (SELECT count(*) FROM visits v WHERE v.user_id = 81002 AND v.region_key_id IN (t_canon_key('mirror:ZMB.x-southern'), t_canon_key('mirror:DNK.x-capital')))
  || '/' || (SELECT count(*) FROM visit_answers a JOIN visits v ON v.id = a.answer_visit_id
              WHERE a.user_id = 81002 AND a.question = 'side' AND v.region_key_id = t_canon_key('mirror:DNK.x-capital'))
  || '/' || (SELECT count(*) FROM traveller_drift(81002)),
  'side/1/1/0');
ROLLBACK TO SAVEPOINT gnd_side_folded;
-- the pin that said the falls' side moved across the river: the falls' tick stands on the other bank, and so does the
-- hippo seen at the falls, two answers back from the pin
SAVEPOINT gnd_pin_moved;
UPDATE visits SET own_point_name = 'the Zimbabwean side of the falls', own_point_location = ST_SetSRID(ST_MakePoint(25.857, -17.94), 4326)
 WHERE id = :gnd_zm_bank;
SELECT expect('traveller-446 the pin saying Victoria Falls'' side moved to the Zimbabwean bank: the hippo seen at the falls is here in Zimbabwe, no more in Zambia, and the stored ground follows the pin two answers back',
  gnd_here(81001, 'ground-wildlife', 'x:hippo', :gnd_zwe) || '/' || gnd_here(81001, 'ground-wildlife', 'x:hippo', :gnd_zmb)
  || '/' || (SELECT count(*) FROM traveller_drift(81001)),
  '1/0/0');
ROLLBACK TO SAVEPOINT gnd_pin_moved;
-- a party's point of view reads the stored ground with its exceptions, as derived under it
SELECT expect('traveller-319 every traveller''s ground and map under each point of view a reader may pick are read from the stored rows and are what that view derives',
  (SELECT count(*) FROM traveller_drift() d WHERE d.family IN ('pov', 'pov_paint')) || '/'
  || (SELECT bool_and(ARRAY(SELECT p FROM unnest(g.povs || g.povs_same) p ORDER BY p) = pickable_party_povs()
                       AND NOT EXISTS (SELECT 1 FROM unnest(g.povs) p WHERE pov_agrees(p)) AND NOT EXISTS (SELECT 1 FROM unnest(g.povs_same) p WHERE NOT pov_agrees(p)))
        FROM traveller_state s CROSS JOIN LATERAL traveller_basis(s.user_id) g),
  '0/true');
ROLLBACK;
SELECT expect('traveller-544 the ground cases leave nothing behind: no map, place, user, question or release of their own, the live release as it was, no fixture provider, kind or helper',
  ((SELECT count(*) FROM maps) - :gnd_maps0) || '/' || ((SELECT count(*) FROM places) - :gnd_places0) || '/' || ((SELECT count(*) FROM users) - :gnd_users0) || '/'
  || ((SELECT count(*) FROM questions) - :gnd_questions0) || '/' || ((SELECT count(*) FROM canon_releases) - :gnd_releases0) || '/'
  || (current_release() = :gnd_release0)::text || '/' || (SELECT count(*) FROM division_providers WHERE id = 8180) || '/'
  || (SELECT count(*) FROM kinds WHERE id IN (8180, 8181)) || '/' || (SELECT count(*) FROM pg_proc WHERE proname LIKE 'gnd\_%'),
  '0/0/0/0/0/true/0/0/0');

-- ---------------------------------------------------------------- what a traveller saw, stored
-- What a traveller saw, where each sighting stands on the ground and the stretches they walked are stored rows of their
-- rows (traveller_seen, traveller_seen_ground, traveller_walked), derived by the rules the check derives them by
-- again (seen_of(), where_ground(), walked_of()): a write of theirs derives in place what it touched, and the readers
-- read the rows. A wild boar seen at a place the release offers on its ground, a hoopoe at a pin dropped there, a
-- second such place ticked
SELECT count(*) AS sn_ids0 FROM identifiers \gset
BEGIN;
INSERT INTO users (id, uuid, display_name, role) VALUES
  (93001, '00000000-0000-4000-8000-000000093001', 'traveller whose sightings are stored (fixture)', 'user'),
  (93002, '00000000-0000-4000-8000-000000093002', 'traveller who erases the account (fixture)', 'user');
INSERT INTO kinds (id, name, slug, verb) VALUES (9301, 'Wildlife (stored sightings fixture)', 'wildlife-stored-sightings-fixture', 'seen');
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 9301);
SELECT (array_agg(s.p ORDER BY s.p))[1] AS sn_square, (array_agg(s.p ORDER BY s.p))[2] AS sn_biagio FROM (
  SELECT DISTINCT pc.place_id AS p FROM place_canon pc JOIN places x ON x.id = pc.place_id AND x.merged_into_id IS NULL AND x.location IS NOT NULL
   WHERE pc.release_id = current_release() AND pc.listing = 'offered' AND pc.by_ground AND place_tickable(pc.place_id)
   ORDER BY 1 LIMIT 2) s \gset
SELECT t_class(9301, 'Wild boar (fixture)', 'Q9300003', 'ITA') AS sn_boar \gset
SELECT t_class(9301, 'Hoopoe (fixture)', 'Q9300004', 'ITA') AS sn_hoopoe \gset
SELECT settle_now();
INSERT INTO visits (user_id, place_id) VALUES (93001, :sn_biagio), (93001, :sn_hoopoe);
SELECT t_saw(93001, :sn_boar, :sn_square);
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
SELECT 93001, 'where the hoopoe was (fixture)', p.location, 200, 'map' FROM places p WHERE p.id = :sn_square RETURNING id AS sn_pin \gset
INSERT INTO visit_answers (visit_id, user_id, question, answer_visit_id, made_by_answer)
SELECT v.id, 93001, 'where', :sn_pin, true FROM visits v WHERE v.user_id = 93001 AND v.place_id = :sn_hoopoe;
SELECT expect('traveller-400 a traveller''s sightings and their ground are stored rows of theirs, and are what a derivation from scratch gives',
  (SELECT (count(*) FILTER (WHERE x.place_id = :sn_boar AND x.at_place_id = :sn_square) = 1) || '/' || (count(*) FILTER (WHERE x.place_id = :sn_hoopoe AND x.where_visit_id IS NOT NULL) = 1)
     FROM traveller_basis(93001) s JOIN traveller_seen x ON x.user_id = s.user_id)
  || '/' || (SELECT count(*) > 0 FROM traveller_basis(93001) s JOIN traveller_seen_ground g ON g.user_id = s.user_id)
  || '/' || (SELECT count(*) FROM traveller_drift(93001) d WHERE d.family IN ('seen', 'seen_ground', 'walked')),
  'true/true/true/0');
-- the boar's side said from a pin by the place, then the hoopoe's tick taken: each derived in place
SELECT s.ctid::text AS sn_gen FROM traveller_state s WHERE s.user_id = 93001 \gset
SELECT v.id AS sn_v_boar FROM visits v WHERE v.user_id = 93001 AND v.place_id = :sn_boar \gset
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
SELECT 93001, 'the side the boar was on (fixture)', p.location, 100, 'map' FROM places p WHERE p.id = :sn_square RETURNING id AS sn_lane \gset
INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question, where_answer_id)
SELECT :sn_v_boar, :sn_lane, 93001, 'side', w.id FROM visit_answers w WHERE w.visit_id = :sn_v_boar AND w.question = 'where';
DELETE FROM visits WHERE user_id = 93001 AND place_id = :sn_hoopoe;
SELECT expect('traveller-401 a side said and a sighting taken are derived in place: the state row kept, the boar''s sighting sided, the hoopoe''s gone, the rows those a derivation from scratch gives',
  (SELECT (s.ctid::text = :'sn_gen') || '/' || bool_or(x.sided) FILTER (WHERE x.place_id = :sn_boar) || '/' || count(*) FILTER (WHERE x.place_id = :sn_hoopoe)
     FROM traveller_state s JOIN traveller_seen x ON x.user_id = s.user_id WHERE s.user_id = 93001 GROUP BY s.ctid)
  || '/' || (SELECT count(*) FROM traveller_drift(93001) d WHERE d.family IN ('seen', 'seen_ground', 'walked')),
  'true/true/0/0');
SELECT expect('traveller-402 what a traveller saw, where, and the stretches they walked are read from the stored rows: no reader of them reads the ticks, the answers, the trips or the walks',
  (t_plan('SELECT * FROM seen_subjects(93001)') ~ 'traveller_seen') || '/'
  || (t_plan('SELECT * FROM seen_subjects(93001)') ~ 'traveller_ticks|traveller_reach|visit_answers|visit_trips') || '/'
  || (pg_get_functiondef('map_seen'::regproc) ~ 'traveller_ticks|visit_answers|visit_trips|class_sightings|seen_of\(') || '/'
  || (pg_get_functiondef('map_seen'::regproc) ~ 'FROM traveller_seen_ground') || '/'
  || (pg_get_functiondef('walked_stretches'::regproc) ~ 'traveller_ticks|visit_walks|places'),
  'true/false/false/true/false');
-- a stage of the Via Francigena walked in full covers the stretch drawn on it; the walk taken, the stretch is no longer
-- walked, derived in place
SELECT t_wd_place(9300020, 'Via Francigena (fixture)') AS sn_route \gset
SELECT t_say(t_cur(:sn_route), 'admission', 'admitted', 4300);
SELECT t_wd_place(9300021, 'Via Francigena: Siena to Buonconvento (fixture)') AS sn_stage \gset
SELECT t_wd_place(9300022, 'Via Francigena: the stretch past Ponte d''Arbia (fixture)') AS sn_stretch \gset
SELECT t_say(t_cur(:sn_stage), 'part_of', :sn_route::text, rl => 'section', skey => 'francigena');
SELECT t_say(t_cur(:sn_stage), 'line', 'LINESTRING(11.33 43.32, 11.40 43.25, 11.48 43.13)');
SELECT t_say(t_cur(:sn_stretch), 'line', 'LINESTRING(11.40 43.25, 11.44 43.19)');
SELECT settle_now();
INSERT INTO visits (user_id, place_id) VALUES (93001, :sn_stage) RETURNING id AS sn_walk_visit \gset
INSERT INTO visit_walks (visit_id, user_id, walked_all) VALUES (:sn_walk_visit, 93001, true);
SELECT 93001 AS sn_walker \gset
SELECT count(*) AS sn_walked0 FROM traveller_basis(:sn_walker) s JOIN traveller_walked w ON w.user_id = s.user_id \gset
DELETE FROM visit_walks WHERE user_id = :sn_walker AND walked_all;
SELECT expect('traveller-403 the stretches a traveller walked are stored and follow a walk taken: the stretch past Ponte d''Arbia walked, then not, the rows those a derivation from scratch gives',
  (:sn_walked0 > 0) || '/' || (SELECT count(*) FROM traveller_basis(:sn_walker) s JOIN traveller_walked w ON w.user_id = s.user_id)
  || '/' || (SELECT count(*) FROM traveller_drift(:sn_walker) d WHERE d.family = 'walked'),
  'true/0/0');
-- an erased traveller keeps no sighting, ground or stretch
SELECT t_saw(93002, :sn_boar, :sn_square);
SELECT count(*) AS sn_u2_rows FROM traveller_basis(93002) s JOIN traveller_seen x ON x.user_id = s.user_id \gset
DELETE FROM users WHERE id = 93002;
SELECT expect('traveller-404 an erased traveller holds no row of what they saw, where, or walked',
  (:sn_u2_rows > 0) || ' ' || (SELECT count(*) FROM traveller_seen WHERE user_id = 93002) || '/' || (SELECT count(*) FROM traveller_seen_ground WHERE user_id = 93002)
  || '/' || (SELECT count(*) FROM traveller_walked WHERE user_id = 93002),
  'true 0/0/0');
SELECT expect('traveller-405 every traveller''s stored sightings, their ground and their stretches are what a derivation from scratch gives',
  (SELECT count(*) FROM traveller_drift() d WHERE d.family IN ('seen', 'seen_ground', 'walked'))::text, '0');
-- a golden eagle seen at a pin, the pin then moved onto the second place: the sighting answering the pin is located again
SELECT t_class(9301, 'Golden eagle (fixture)', 'Q9300005', 'ITA') AS sn_eagle \gset
SELECT settle_now();
INSERT INTO visits (user_id, place_id) VALUES (93001, :sn_eagle) RETURNING id AS sn_v_eagle \gset
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
SELECT 93001, 'where the eagle was (fixture)', p.location, 200, 'map' FROM places p WHERE p.id = :sn_square RETURNING id AS sn_pin2 \gset
INSERT INTO visit_answers (visit_id, user_id, question, answer_visit_id, made_by_answer) VALUES (:sn_v_eagle, 93001, 'where', :sn_pin2, true);
UPDATE visits SET own_point_location = (SELECT p.location FROM places p WHERE p.id = :sn_biagio) WHERE id = :sn_pin2;
SELECT expect('traveller-407 a pin a sighting was seen at, moved, locates the sighting again in place: its stored ground is what a derivation from scratch gives',
  (SELECT count(*) FROM traveller_drift(93001) d WHERE d.family IN ('seen', 'seen_ground'))::text, '0');
ROLLBACK;
SELECT expect('traveller-406 the stored sightings'' cases leave nothing behind: no fixture traveller, kind or place, no row of theirs',
  (SELECT count(*) FROM users WHERE id BETWEEN 93000 AND 93999) || '/' || (SELECT count(*) FROM kinds WHERE id = 9301)
  || '/' || ((SELECT count(*) FROM identifiers) - :sn_ids0)
  || '/' || (SELECT count(*) FROM traveller_seen WHERE user_id BETWEEN 93000 AND 93999),
  '0/0/0/0');
