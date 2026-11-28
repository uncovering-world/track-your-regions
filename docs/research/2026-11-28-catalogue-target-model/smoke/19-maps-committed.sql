-- smoke/19-maps-committed.sql: Structural maps (model.sql § 7a), committed rows: the checks under READ COMMITTED, the
-- seeds as they stand, a coarse value per scale, a map of the year, and a tree edge written, moved or retyped.
-- It runs under the canon's releases.
-- It holds ADR-0214, ADR-0217.
-- Cases maps-177 to maps-213, maps-520 to maps-531, maps-270 to maps-281, maps-290 to maps-291.
-- It needs from earlier files:
--   smoke/19-maps-load.sql: the variables :m_maps0, :m_places0, :m_regions0, :m_release0, :m_releases0, :m_users0,
--     :m_views0, :m_works0
-- and smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- ---------------------------------------------------------------- committed rows: a map of three movements
INSERT INTO maps (slug) VALUES ('maps-fixture-movements') RETURNING id AS m_mv \gset
INSERT INTO map_terms (map_id, vocab, term, counts, single, acyclic, tree) VALUES
  (:m_mv, 'link', 'broader', true, true, true, true), (:m_mv, 'link', 'descends_from', false, true, true, false);
INSERT INTO map_nodes (map_id, key, item) VALUES (:m_mv, 'Q37853', 'Q37853') RETURNING id AS m_baroque \gset
INSERT INTO map_nodes (map_id, key, item) VALUES (:m_mv, 'Q46825', 'Q46825') RETURNING id AS m_gothic \gset
INSERT INTO map_nodes (map_id, key, item) VALUES (:m_mv, 'Q40415', 'Q40415') RETURNING id AS m_impr \gset
INSERT INTO map_texts (map_id, node_id, lang, name) VALUES (:m_mv, :m_baroque, 'en', 'Baroque'), (:m_mv, :m_gothic, 'en', 'Gothic art'),
  (:m_mv, :m_impr, 'en', 'Impressionism');
BEGIN ISOLATION LEVEL REPEATABLE READ;
SELECT expect_error('maps-177 a map is written in READ COMMITTED, so its checks see the last commit', format('INSERT INTO map_edges (map_id, node_id, kind, target_id) VALUES (%s, %s, %L, %s)',
  :m_mv, :m_impr, 'descends_from', :m_baroque), '23514');
ROLLBACK;
-- two writers of one map, one after the other
CREATE EXTENSION IF NOT EXISTS dblink;
SELECT format('dbname=%s user=%s', current_database(), session_user) AS m_conn \gset
SELECT dblink_connect('a', :'m_conn'), dblink_connect('b', :'m_conn');
SELECT dblink_exec('b', 'SET statement_timeout = 20000');
SELECT dblink_exec('a', 'BEGIN');
SELECT dblink_exec('a', format('INSERT INTO map_edges (map_id, node_id, kind, target_id, why) VALUES (%s, %s, %L, %s, %L)', :m_mv, :m_baroque, 'broader', :m_gothic, 'a fixture'));
SELECT dblink_send_query('b', format('INSERT INTO map_edges (map_id, node_id, kind, target_id, why) VALUES (%s, %s, %L, %s, %L)', :m_mv, :m_gothic, 'broader', :m_baroque, 'a fixture'));
SELECT pg_sleep(1);
SELECT expect('maps-178 the second writer of the map waits for the first', dblink_is_busy('b')::text, '1');
SELECT dblink_exec('a', 'COMMIT');
SELECT count(*) AS b_rows FROM dblink_get_result('b', false) AS t(status text) \gset
SELECT count(*) FROM dblink_get_result('b', false) AS t(status text);
SELECT expect('maps-179 and then sees Baroque under Gothic art, so Gothic art under Baroque would be under itself',
  :b_rows || '/' || split_part(dblink_error_message('b'), E'\n', 1) || '/'
  || (SELECT t.name FROM map_tree mt JOIN map_texts t ON t.node_id = mt.parent_id AND t.lang = 'en' WHERE mt.node_id = :m_baroque) || '/'
  || coalesce((SELECT t.name FROM map_tree mt JOIN map_texts t ON t.node_id = mt.parent_id AND t.lang = 'en' WHERE mt.node_id = :m_gothic), 'none'),
  '0/ERROR:  a node is never under itself (Q46825)/Gothic art/none');
SELECT dblink_disconnect('a'), dblink_disconnect('b');
DROP EXTENSION dblink;
-- the map's writer deletes its edges before the map (an edge holds its kind: map_edges_kind_fkey)
DELETE FROM map_edges WHERE map_id = :m_mv;
DELETE FROM maps WHERE id = :m_mv;
SELECT expect('maps-180 the part leaves nothing: no map, user, place, work, view, region or release of its own, the live release as it was, no fixture provider, no extension and none of its helpers',
  ((SELECT count(*) FROM maps) - :m_maps0) || '/' || ((SELECT count(*) FROM users) - :m_users0) || '/' || ((SELECT count(*) FROM places) - :m_places0) || '/'
  || ((SELECT count(*) FROM works) - :m_works0) || '/' || ((SELECT count(*) FROM world_views) - :m_views0) || '/' || ((SELECT count(*) FROM regions) - :m_regions0) || '/'
  || ((SELECT count(*) FROM canon_releases) - :m_releases0) || '/' || (current_release() = :m_release0)::text || '/'
  || (SELECT count(*) FROM division_providers WHERE id = 160) || '/' || (SELECT count(*) FROM pg_extension WHERE extname = 'dblink') || '/'
  || (SELECT count(*) FROM pg_proc WHERE proname IN ('t_node', 'nm', 'up_of', 'tree_kind', 'card', 'pairs', 'saw', 'counted', 'beside', 'open_asks', 'x_hist', 'm_cov')),
  '0/0/0/0/0/0/0/true/0/0/0');

-- Fixtures: a map and a kind of id 5400 (both ids are smallint);
INSERT INTO kinds (id, name, slug, live) VALUES (5400, 'Tool kind (fixture)', 'tool-kind-fixture', false);
INSERT INTO maps (id, slug) VALUES (5400, 'tool-fixture');
INSERT INTO map_feeds (map_id, feed, subjects) VALUES (5400, 'P2348', '{place}');
INSERT INTO map_feed_kinds (map_id, feed, kind_id) VALUES (5400, 'P2348', 5400);
SELECT expect_error('maps-181 a kind a feed reads is not deleted while it does, so no feed reads a kind that is gone', 'DELETE FROM kinds WHERE id = 5400', '23503');
SELECT expect_error('maps-182 nor renumbered under it', 'UPDATE kinds SET id = 5401 WHERE id = 5400', '23503');
BEGIN;
INSERT INTO map_feed_kinds (map_id, feed, kind_id) VALUES (5400, 'P2348', 5);
SELECT expect('maps-183 a kind added to a feed marks its map for the commit''s settle: what the map reads has changed',
  (SELECT count(*) FROM dirty_maps WHERE txid = pg_current_xact_id() AND map_id = 5400)::text, '1');
ROLLBACK;
DELETE FROM map_feeds WHERE map_id = 5400;
SELECT expect('maps-184 a feed deleted takes the kinds it read with it', (SELECT count(*) FROM map_feed_kinds WHERE map_id = 5400)::text, '0');
DELETE FROM maps WHERE id = 5400;
DELETE FROM kinds WHERE id = 5400;
SELECT expect('maps-185 the part leaves nothing: no map, feed or kind of its own',
  ((SELECT count(*) FROM maps WHERE id = 5400) + (SELECT count(*) FROM kinds WHERE id = 5400)
   + (SELECT count(*) FROM map_feed_kinds WHERE map_id = 5400))::text, '0');

-- The seeds are samples of the format: a case names a fixture node, and the rule it shows holds for any map. each
-- settle_now stands for the commit of what it follows.
SELECT count(*) AS seed_maps0 FROM maps \gset
SELECT count(*) AS seed_places0 FROM places \gset
SELECT count(*) AS seed_works0 FROM works \gset
SELECT count(*) AS seed_releases0 FROM canon_releases \gset
SELECT current_release() AS seed_release0 \gset
BEGIN;
-- the cases' writers and readers: a classification statement keyed as the Wikidata run keys one (t_cls), a map and a
-- node by key, where a subject sits on a map (each node by its key and why; a curator's word among its causes marked *)
CREATE OR REPLACE FUNCTION t_seed_at(map text, p int, w int DEFAULT NULL) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(n.key || ':' || ns.basis || CASE WHEN ns.by_curator THEN '*' ELSE '' END, ',' ORDER BY n.key COLLATE "C", ns.basis), 'none')
    FROM node_subjects ns JOIN map_nodes n ON n.id = ns.node_id AND n.map_id = mp(map)
   WHERE ns.place_id IS NOT DISTINCT FROM p AND ns.work_id IS NOT DISTINCT FROM w $$;
-- the seeds count years astronomically (0 is 1 BC, the format's notes); the subset numbers them as ADR-0214 d2 does, with
-- no year zero, so every year up to 0 moves one down, a long year (Y-) as well
CREATE OR REPLACE FUNCTION t_seed_hist(t text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN t IS NULL OR t = '..' OR y IS NULL OR y::numeric > 0 THEN t
              ELSE pre || '-' || lpad((1 - y::numeric)::text, greatest(4, length((1 - y::numeric)::text)), '0') || substr(t, length(pre) + length(y) + 1) END
    FROM (SELECT substring(t FROM '^Y?') AS pre, substring(t FROM '^Y?(-?[0-9]+)') AS y) s $$;

-- ---------------------------------------------------------------- the ground: boxes round the cases' real places
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence, url) VALUES (225, 'Seed fixture boxes', 'land', '1', md5('1'), '2026-11-23', 'fixture', NULL);
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2)
SELECT 58000 + id, 58000 + par, nm, 225, k, CASE WHEN par IS NULL THEN 0 ELSE 1 END, g IS NULL, g, CASE WHEN g IS NULL THEN NULL ELSE geo_area_km2(g) END FROM (VALUES
  (1, NULL::int, 'Turkey', 'TUR', NULL::geometry), (11, 1, 'Şanlıurfa (fixture)', 'TUR.x-sanliurfa', box(37.8, 36.6, 40.2, 38.1)),
  (2, NULL, 'United Kingdom', 'GBR', NULL), (21, 2, 'Orkney (fixture)', 'GBR.x-orkney', box(-3.6, 58.6, -2.3, 59.4)),
  (3, NULL, 'Germany', 'DEU', NULL), (31, 3, 'Cologne (fixture)', 'DEU.x-cologne', box(6.7, 50.8, 7.2, 51.1)),
  (4, NULL, 'China', 'CHN', NULL), (41, 4, 'Henan (fixture)', 'CHN.x-henan', box(110.3, 31.4, 116.7, 36.4))) v(id, par, nm, k, g);
INSERT INTO countries (key, iso_code, item, name, kind) VALUES
  ('TR', 'TR', 'Q43', 'Turkey', 'iso_entry'), ('GB', 'GB', 'Q145', 'United Kingdom', 'iso_entry'), ('DE', 'DE', 'Q183', 'Germany', 'iso_entry'),
  ('CN', 'CN', 'Q148', 'China', 'iso_entry')
ON CONFLICT DO NOTHING;
CREATE TEMP TABLE seed_gid0 (k text, c text);
INSERT INTO seed_gid0 VALUES ('TUR', 'TR'), ('GBR', 'GB'), ('DEU', 'DE'), ('CHN', 'CN');
INSERT INTO points_of_view (key, kind, source) VALUES ('seed-fixture', 'provider', 'seed fixture loader');
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (225, 'seed fixture mirror', 'provisional', '2049-06-30', pov('seed-fixture'));
INSERT INTO canon_release_editions (release_id, provider_id, pin, left_out) VALUES (225, 225, md5('1'), '{}');
INSERT INTO canon_regions (external_id) SELECT 'mirror:' || k FROM seed_gid0 ON CONFLICT (external_id) DO NOTHING;
INSERT INTO attributions (release_id, pov_id, region_id, country_id) SELECT 225, pov('seed-fixture'), crid('mirror:' || k), ccid(c) FROM seed_gid0;
SELECT seed_bricks() >= 4;
SELECT mirror_provider(225::smallint) > 0;
SELECT derive_release(225::smallint) > 0;
SELECT build_canon_shapes(225::smallint) > 0;
SET CONSTRAINTS release_goes_live IMMEDIATE;
UPDATE canon_releases SET state = 'live' WHERE id = 225;
SELECT t_views_due() >= 0 AS views_derived \gset
-- a kind the festival maps read (fixture): a curator admits a festival as one attends it
INSERT INTO kinds (id, name, slug, verb) VALUES (12, 'Festivals and events (fixture)', 'festivals-and-events', 'attended');
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 12) ON CONFLICT DO NOTHING;
SELECT settle_now(), t_open_due() >= 0;

-- ---------------------------------------------------------------- the seeds, loaded as they stand and as the fixture export holds them
CREATE TEMP TABLE seed_map (map text, j jsonb);
CREATE TEMP TABLE seed_nodes (key text, item text, valid_from text, valid_until text, date_note text, is_scale boolean, bounded boolean,
  start_year bigint, end_year bigint, season_from text, season_until text, anchor text, map text);
CREATE TEMP TABLE seed_terms (vocab text, term text, asks boolean, counts boolean, single boolean, acyclic boolean, tree boolean,
  credit text, licence text, map text);
CREATE TEMP TABLE seed_node_terms (key text, vocab text, term text, value text, map text);
CREATE TEMP TABLE seed_edges (from_key text, kind text, to_key text, why text, map text);
CREATE TEMP TABLE seed_texts (key text, vocab text, term text, lang text, name text, gloss text, gloss_status text, article text, map text);
CREATE TEMP TABLE seed_values (feed text, item text, node_key text, refused text, scale text, note text, map text);
-- the whole seeds first (the cases that compare the database with the export's own files read them), then, after a
-- rollback to the savepoint, the maps the other cases read from the fixture export beside them
SAVEPOINT m_seeds;
SET LOCAL smoke.maps = 'prehistory,geology,festivals,festival-year';
SET LOCAL smoke.dir = '/w/export/';
\ir fixtures/import-seeds.sql
SELECT expect('maps-186 the four seeds read whole, as each map.json counts them',
  (SELECT string_agg(m.map || ':' || (SELECT count(*) FROM seed_nodes t WHERE t.map = m.map) || '/' || (SELECT count(*) FROM seed_terms t WHERE t.map = m.map) || '/'
          || (SELECT count(*) FROM seed_node_terms t WHERE t.map = m.map) || '/' || (SELECT count(*) FROM seed_edges t WHERE t.map = m.map) || '/'
          || (SELECT count(*) FROM seed_texts t WHERE t.map = m.map) || '/' || (SELECT count(*) FROM seed_values t WHERE t.map = m.map), ',' ORDER BY m.map) FROM seed_map m),
  (SELECT string_agg(m.map || ':' || (SELECT string_agg(m.j->'counts'->>k, '/' ORDER BY o)
                                        FROM unnest(ARRAY['nodes', 'terms', 'node_terms', 'edges', 'texts', 'values']) WITH ORDINALITY u(k, o)), ',' ORDER BY m.map) FROM seed_map m));
SELECT expect('maps-187 and written by rows into the generic tables, each map with its axis: every node, term, node term, edge and text, every kind a feed names, and every answer but those restating for every scale a node''s own item',
  (SELECT string_agg(m.slug || ':' || m.axis || ':' || (SELECT count(*) FROM map_nodes t WHERE t.map_id = m.id) || '/' || (SELECT count(*) FROM map_terms t WHERE t.map_id = m.id) || '/'
          || (SELECT count(*) FROM map_node_terms t WHERE t.map_id = m.id) || '/' || (SELECT count(*) FROM map_edges t WHERE t.map_id = m.id) || '/'
          || (SELECT count(*) FROM map_texts t WHERE t.map_id = m.id) || '/' || (SELECT count(*) FROM map_values t WHERE t.map_id = m.id) || '/'
          || (SELECT count(*) FROM map_feed_kinds f WHERE f.map_id = m.id), ',' ORDER BY m.slug)
     FROM maps m WHERE m.slug IN (SELECT map FROM seed_map)),
  (SELECT string_agg(m.map || ':' || (m.j->>'axis') || ':' || (m.j->'counts'->>'nodes') || '/' || (m.j->'counts'->>'terms') || '/'
          || (m.j->'counts'->>'node_terms') || '/' || (m.j->'counts'->>'edges') || '/' || (m.j->'counts'->>'texts') || '/'
          || ((m.j->'counts'->>'values')::int - (SELECT count(*) FROM seed_values v JOIN seed_nodes n ON n.map = v.map AND n.key = v.node_key AND n.item = v.item
                                                  WHERE v.map = m.map AND v.scale IS NULL)) || '/'
          || (SELECT count(*) FROM jsonb_array_elements(m.j->'feeds') f, jsonb_array_elements(coalesce(f->'kinds', '[]')) k), ',' ORDER BY m.map) FROM seed_map m));
SELECT expect('maps-188 the seeds'' astronomical years read as the subset numbers them, long years included: every node''s years are the historical ones the seed writes beside them, and the oldest starts where the seed''s oldest does',
  (SELECT count(*) FROM seed_nodes x JOIN map_nodes n ON n.map_id = mp(x.map) AND n.key = x.key
    WHERE lower(n.years) = x.start_year AND (x.end_year IS NULL OR upper(n.years) - 1 = x.end_year)) || '/'
  || (SELECT min(lower(n.years)) FROM seed_nodes x JOIN map_nodes n ON n.map_id = mp(x.map) AND n.key = x.key),
  (SELECT count(*) FROM seed_nodes WHERE start_year IS NOT NULL) || '/' || (SELECT min(start_year) FROM seed_nodes));
ROLLBACK TO m_seeds;
SET LOCAL smoke.maps = 'prehistory,geology,festival-year';
SET LOCAL smoke.dir = '/w/smoke/fixtures/';
\ir fixtures/import-seeds.sql
UPDATE maps SET is_public = true WHERE slug IN ('prehistory', 'geology', 'festival-year');
-- the labels the cases' scales are read by, resolved by a curator (fixture: each to one key of the mirror, where the real
-- Upper Mesopotamia, Great Britain and Central Europe are groupings of several countries' units)
UPDATE map_terms t SET region_key_id = t_canon_key(v.ext), decided_by = 1, decided_at = now()
  FROM (VALUES ('prehistory', 'Upper Mesopotamia', 'mirror:TUR.x-sanliurfa'), ('prehistory', 'Great Britain', 'mirror:GBR'),
               ('festival-year', 'Central Europe', 'mirror:DEU')) v(map, term, ext)
 WHERE t.map_id = mp(v.map) AND t.vocab = 'region' AND t.term = v.term;

-- ---------------------------------------------------------------- the subjects, as their sources state them
-- Göbekli Tepe (Q214944) and Skara Brae (Q816437), archaeological sites (source 5), each with Wikidata's coarse P2348
-- Neolithic (Q36422; fixture statements)
SELECT t_place() AS seed_gobekli \gset
SELECT t_place() AS seed_skara \gset
SELECT t_record(5, 'Q214944', :seed_gobekli) AS seed_gobekli_rec \gset
SELECT t_record(5, 'Q816437', :seed_skara) AS seed_skara_rec \gset
SELECT t_say(:seed_gobekli_rec, 'name', 'Göbekli Tepe'), t_say(:seed_gobekli_rec, 'location', pt(38.922222, 37.223056)),
       t_say(:seed_gobekli_rec, 'admission', 'admitted', 5, rsn => 'admitted-by-readers');
SELECT t_say(:seed_skara_rec, 'name', 'Skara Brae'), t_say(:seed_skara_rec, 'location', pt(-3.341944, 59.048611)),
       t_say(:seed_skara_rec, 'admission', 'admitted', 5, rsn => 'admitted-by-readers');
SELECT t_arrive(:seed_gobekli_rec, 'accepted'), t_arrive(:seed_skara_rec, 'accepted');
SELECT t_cls(t_record(12, 'Q214944'), 'P2348', 'Q36422'), t_cls(t_record(12, 'Q816437'), 'P2348', 'Q36422');
-- Jiahu, a Neolithic village of Henan, its period stated by a curator alone (fixture: no source states it)
SELECT t_place() AS seed_jiahu \gset
SELECT t_say(t_cur(:seed_jiahu), 'name', 'Jiahu'), t_say(t_cur(:seed_jiahu), 'location', pt(113.669722, 33.613056)),
       t_say(t_cur(:seed_jiahu), 'admission', 'admitted', 5, rsn => 'curator-word'), t_cls(t_cur(:seed_jiahu), 'P2348', 'Q36422');
-- a carved stone ball found at Skara Brae and shown at the National Museum of Scotland in Edinburgh (fixture work), its
-- period the coarse Neolithic by a curator's word
SELECT t_place() AS seed_nms \gset
SELECT t_say(t_cur(:seed_nms), 'name', 'National Museum of Scotland'), t_say(t_cur(:seed_nms), 'location', pt(-3.189722, 55.946944)),
       t_say(t_cur(:seed_nms), 'admission', 'admitted', 5, rsn => 'curator-word');
SELECT t_work() AS seed_ball \gset
SELECT t_say(t_cur_work(:seed_ball), 'name', 'Carved stone ball from Skara Brae (fixture)'),
       t_say(t_cur_work(:seed_ball), 'held_at', :seed_nms::text, skey => 'nms'), t_say(t_cur_work(:seed_ball), 'found_at', :seed_skara::text),
       t_cls(t_cur_work(:seed_ball), 'P2348', 'Q36422');
-- Cologne's street carnival, Weiberfastnacht to Ash Wednesday: held between 29 January and 10 March as Easter falls (a
-- curator's season, ADR-0217 d9), at its opening square, the Alter Markt; admitted to the festivals' kind by a curator
SELECT t_place() AS seed_carnival \gset
SELECT t_say(t_cur(:seed_carnival), 'name', 'Cologne Carnival'), t_say(t_cur(:seed_carnival), 'location', pt(6.959722, 50.938333)),
       t_say(t_cur(:seed_carnival), 'admission', 'admitted', 12, rsn => 'curator-word'),
       t_say(t_cur(:seed_carnival), 'season', 'held:01-29/03-10~');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-189 the part''s ground is live and the cases'' subjects are offered: Göbekli Tepe, Skara Brae, Jiahu, the museum and Cologne Carnival, and the ball where it is shown',
  current_release() || '/' || m_offered(:seed_gobekli) || ',' || m_offered(:seed_skara) || ',' || m_offered(:seed_jiahu) || ','
  || m_offered(:seed_nms) || ',' || m_offered(:seed_carnival) || ',' || m_offered(NULL, :seed_ball),
  '225/true,true,true,true,true,true');

-- ---------------------------------------------------------------- a coarse value per scale
SELECT expect('maps-190 one coarse value, read by the scale whose regions hold the site: Wikidata''s Neolithic (Q36422) puts Göbekli Tepe on the Near East''s Neolithic and Skara Brae on Britain''s, and neither on the World scale''s',
  t_seed_at('prehistory', :seed_gobekli) || ' / ' || t_seed_at('prehistory', :seed_skara), 'x:ne_neo:value / x:bi_neo:value');
SELECT expect('maps-191 a site no regional timeline holds reads the answer for every scale: Jiahu''s Neolithic, a curator''s word with no source behind it, is the three-age World scale''s Neolithic, the node of the item',
  t_seed_at('prehistory', :seed_jiahu), 'Q36422:value*');
SELECT expect('maps-192 a work reads the scale of its find spot, never of its venue: the carved stone ball found at Skara Brae and shown in Edinburgh is on Britain''s Neolithic',
  t_seed_at('prehistory', NULL, :seed_ball), 'x:bi_neo:value*');
-- a curator refines Göbekli Tepe to the Pre-Pottery Neolithic A (P2348 Q1047444, a node's own item)
SELECT t_cls(t_cur(:seed_gobekli), 'P2348', 'Q1047444');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-193 a curator''s more specific value still refines it: Göbekli Tepe stated in the Pre-Pottery Neolithic A sits there too, under the Near East''s Neolithic',
  t_seed_at('prehistory', :seed_gobekli) || ' / ' || (SELECT (parent_id = nd('prehistory', 'x:ne_neo'))::text FROM map_tree WHERE node_id = nd('prehistory', 'x:ne_ppna')),
  'x:ne_neo:value,x:ne_ppna:value* / true');
-- a curator takes the Upper Mesopotamia label's key back: the Near East's timeline holds no ground of the fixture's
UPDATE map_terms SET region_key_id = NULL, decided_by = NULL, decided_at = NULL WHERE map_id = mp('prehistory') AND vocab = 'region' AND term = 'Upper Mesopotamia';
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-194 the answer follows the scale''s regions: with the label''s key taken back no regional timeline holds Göbekli Tepe, and its Neolithic is the World scale''s again, the curator''s Pre-Pottery Neolithic A standing',
  t_seed_at('prehistory', :seed_gobekli), 'Q36422:value,x:ne_ppna:value*');
SELECT expect_error('maps-195 an answer''s scale is a scale of its map: a period is none', format('INSERT INTO map_values (map_id, feed, item, scale_id, node_id) VALUES (%s, %L, %L, %s, %s)',
  mp('prehistory'), 'P2596', 'Q36422', nd('prehistory', 'x:ne_ppna'), nd('prehistory', 'x:ne_ppna')), '23503');
SELECT expect_error('maps-196 nor is another map''s scale', format('INSERT INTO map_values (map_id, feed, item, scale_id, node_id) VALUES (%s, %L, %L, %s, %s)',
  mp('prehistory'), 'P2596', 'Q36422', nd('geology', 'x:ics'), nd('prehistory', 'x:ne_neo')), '23503');
SELECT expect_error('maps-197 and a scale its answers name stays one: the Near East''s timeline made a plain period is refused', format('UPDATE map_nodes SET is_scale = false WHERE id = %s',
  nd('prehistory', 'x:ne')), '23503');
-- an answer for every scale of an item no node holds (fixture item)
INSERT INTO map_values (map_id, feed, item, node_id) VALUES (mp('prehistory'), 'P2596', 'Q58000001', nd('prehistory', 'x:ne_pn'));
SELECT expect_error('maps-198 one answer per item and scale, every scale counting as one scale: a second answer of the item for every scale is refused',
  format('INSERT INTO map_values (map_id, feed, item, node_id) VALUES (%s, %L, %L, %s)', mp('prehistory'), 'P2596', 'Q58000001', nd('prehistory', 'x:se_neo')), '23505');
SELECT expect_error('maps-199 an answer for every scale never names a node''s own item: Neolithic lands on its node by rule', format('INSERT INTO map_values (map_id, feed, item, node_id) VALUES (%s, %L, %L, %s)',
  mp('prehistory'), 'P2348', 'Q36422', nd('prehistory', 'x:wc_neo')), '23514');
-- the World scale's Upper Palaeolithic gives up its item and takes it back, while regional timelines answer it
SELECT count(*) AS seed_answers FROM map_values WHERE map_id = mp('prehistory') AND item = 'Q479505' AND scale_id IS NOT NULL \gset
UPDATE map_nodes SET item = NULL WHERE id = nd('prehistory', 'Q479505');
UPDATE map_nodes SET item = 'Q479505' WHERE id = nd('prehistory', 'Q479505');
SELECT expect('maps-200 while answers for a scale stand beside a node''s own item: the World''s Upper Palaeolithic holds Q479505 again, and the answers the regional timelines gave stand',
  (SELECT item FROM map_nodes WHERE id = nd('prehistory', 'Q479505')) || '/' || ((SELECT count(*) FROM map_values WHERE map_id = mp('prehistory') AND item = 'Q479505' AND scale_id IS NOT NULL) = :seed_answers AND :seed_answers > 1),
  'Q479505/true');
-- the Upper Mesopotamia label resolved again, and the editor refuses the coarse Neolithic at the Near East's scale
-- (fixture reason): its timeline divides the Neolithic, and a site's coarse period does not say into which part
UPDATE map_terms SET region_key_id = t_canon_key('mirror:TUR.x-sanliurfa'), decided_by = 1, decided_at = now()
 WHERE map_id = mp('prehistory') AND vocab = 'region' AND term = 'Upper Mesopotamia';
INSERT INTO map_terms (map_id, vocab, term, asks) VALUES (mp('prehistory'), 'refusal', 'too coarse for the scale (fixture)', false);
UPDATE map_values SET node_id = NULL, refused = 'too coarse for the scale (fixture)'
 WHERE map_id = mp('prehistory') AND feed = 'P2348' AND item = 'Q36422' AND scale_id = nd('prehistory', 'x:ne');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-201 a refusal for the scale whose regions hold the site lands the value nowhere, though the World scale answers it: Göbekli Tepe''s coarse Neolithic sits at no node, its curator''s Pre-Pottery Neolithic A standing',
  t_seed_at('prehistory', :seed_gobekli), 'x:ne_ppna:value*');

-- ---------------------------------------------------------------- a map of the year
SELECT expect('maps-202 a map of the year: Carnival''s cluster is a window that shifts, 1 February to 10 March, its anchor in words; it has no years, and its map draws the window',
  m.axis || '/' || n.axis || '/' || n.season || '/' || n.date_note || '/' || coalesce(n.years::text, 'no years') || '/'
  || (SELECT d.season FROM map_draw(m.id) d WHERE d.node_id = n.id),
  'day_of_year/day_of_year/02-01/03-10~/movable: Easter −47 days/no years/02-01/03-10~')
  FROM map_nodes n JOIN maps m ON m.id = n.map_id WHERE n.id = nd('festival-year', 'x:fy_wce_carnival');
SELECT expect_error('maps-203 a node''s dates are of its map''s axis: years on a map of the year are refused', format('INSERT INTO map_nodes (map_id, key, valid_from, valid_until) VALUES (%s, %L, %L, %L)',
  mp('festival-year'), 'x:fixture_years', '1950', '2000'), '23514');
SELECT expect_error('maps-204 and a window on a map of years', format('INSERT INTO map_nodes (map_id, key, season) VALUES (%s, %L, %L)',
  mp('prehistory'), 'x:fixture_window', '06-20/08-31'), '23514');
SELECT expect_error('maps-205 a map turned to years while its nodes hold windows is refused', format('UPDATE maps SET axis = %L WHERE id = %s', 'years', mp('festival-year')), '23514');
SELECT expect('maps-206 a window''s days, numbered in a leap year: one over the new year wraps, a month alone runs to its end, and a window that shifts holds its usual days',
  season_days('11-27/01-06')::text || ' ' || season_days('held:02/02')::text || ' ' || season_days('02-01/03-10~')::text,
  '{[1,7),[332,367)} {[32,61)} {[32,71)}');
SELECT expect('maps-207 the date rule over a season: Cologne''s street carnival, held between 29 January and 10 March and lying in Central Europe''s key, sits in the Carnival cluster of Western and Central Europe''s year, and in no other',
  t_seed_at('festival-year', :seed_carnival), 'x:fy_wce_carnival:date');
-- Cologne's Rose Monday procession, from the Chlodwigplatz, admitted by a curator with no season of its own: its 2027
-- edition is on 8 February (Easter falls on 28 March), a dated occurrence statement
SELECT t_place() AS seed_rosenmontag \gset
SELECT t_say(t_cur(:seed_rosenmontag), 'name', 'Rose Monday procession, Cologne'), t_say(t_cur(:seed_rosenmontag), 'location', pt(6.958611, 50.920278)),
       t_say(t_cur(:seed_rosenmontag), 'admission', 'admitted', 12, rsn => 'curator-word'),
       t_say(t_cur(:seed_rosenmontag), 'occurrence', NULL, NULL, '2027-02-08', '2027-02-08', skey => '2027');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-208 and over an occurrence statement where one exists: Cologne''s Rose Monday procession, with no season but its edition of 8 February 2027, sits in the Carnival cluster by that day of the year',
  t_seed_at('festival-year', :seed_rosenmontag), 'x:fy_wce_carnival:date');
-- the editor moves the cluster's window to 11-21 March (fixture)
UPDATE map_nodes SET season = '03-11/03-21' WHERE id = nd('festival-year', 'x:fy_wce_carnival');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-209 a node''s window is what the date rule reads, re-placed at the commit: the cluster moved to 11-21 March holds Cologne''s carnival and its procession no more',
  t_seed_at('festival-year', :seed_carnival) || ' / ' || t_seed_at('festival-year', :seed_rosenmontag), 'none / none');
-- the Cologne Cable Car over the Rhine, open from mid-March to November (fixture season), admitted by a curator to
-- Bridges and engineering marvels; Kölner Lichter, the Rhine fireworks held in July, admitted to the festivals' kind
SELECT t_place() AS seed_seilbahn \gset
SELECT t_say(t_cur(:seed_seilbahn), 'name', 'Cologne Cable Car'), t_say(t_cur(:seed_seilbahn), 'location', pt(6.9711, 50.9530)),
       t_say(t_cur(:seed_seilbahn), 'admission', 'admitted', 8, rsn => 'curator-word'), t_say(t_cur(:seed_seilbahn), 'season', 'open:03-15/11-01');
SELECT t_place() AS seed_lichter \gset
SELECT t_say(t_cur(:seed_lichter), 'name', 'Kölner Lichter'), t_say(t_cur(:seed_lichter), 'location', pt(6.9650, 50.9410)),
       t_say(t_cur(:seed_lichter), 'admission', 'admitted', 12, rsn => 'curator-word'), t_say(t_cur(:seed_lichter), 'season', 'held:07/07');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-210 the date rule places only a subject a feed reads: the Cologne Cable Car, offered with a season but in a kind the festival year''s feed does not read, sits in no cluster, while Kölner Lichter, a festival held in July, sits in midsummer''s',
  m_offered(:seed_seilbahn) || '/' || t_seed_at('festival-year', :seed_seilbahn) || ' / ' || t_seed_at('festival-year', :seed_lichter), 'true/none / x:fy_wce_midsummer:date');
ROLLBACK;
SELECT expect('maps-211 the part leaves nothing: no map, place, work or release of its own, the live release as it was, no fixture provider or kind, none of its helpers',
  ((SELECT count(*) FROM maps) - :seed_maps0) || '/' || ((SELECT count(*) FROM places) - :seed_places0) || '/' || ((SELECT count(*) FROM works) - :seed_works0) || '/'
  || ((SELECT count(*) FROM canon_releases) - :seed_releases0) || '/' || (current_release() = :seed_release0)::text || '/'
  || (SELECT count(*) FROM division_providers WHERE id = 225) || '/' || (SELECT count(*) FROM kinds WHERE id = 12) || '/'
  || (SELECT count(*) FROM pg_proc WHERE proname IN ('t_seed_at', 't_seed_hist')),
  '0/0/0/0/true/0/0/0');

-- ---------------------------------------------------------------- a tree edge written, moved or retyped
-- A styles map of its own: medieval architecture above Gothic architecture (an everyone's goal), Brick Gothic (an
-- enthusiast's goal) under Gothic, Romanesque architecture (another everyone's goal), and the Hanseatic tradition with no
-- goal, which Brick Gothic is also grouped in; medieval architecture names Brick Gothic as related, a kind that only draws.
-- Each write is tried with the checks its commit runs.
SELECT count(*) AS tree_maps0 FROM maps \gset
BEGIN;
INSERT INTO maps (slug, lang, drawn_as, axis, is_public) VALUES ('tree-writes', 'en', 'tree', 'years', true);
INSERT INTO map_terms (map_id, vocab, term, asks, counts, single, acyclic, tree) VALUES
  (mp('tree-writes'), 'link', 'part_of', false, true, true, true, true),
  (mp('tree-writes'), 'link', 'grouped_in', false, true, true, true, false),
  (mp('tree-writes'), 'link', 'related_to', false, false, false, false, false);
INSERT INTO map_nodes (map_id, key, goal) VALUES (mp('tree-writes'), 'x:medieval', NULL), (mp('tree-writes'), 'x:gothic', 1),
  (mp('tree-writes'), 'x:brick', 2), (mp('tree-writes'), 'x:romanesque', 1), (mp('tree-writes'), 'x:hanse', NULL);
INSERT INTO map_edges (map_id, node_id, kind, target_id) VALUES
  (mp('tree-writes'), nd('tree-writes', 'x:gothic'), 'part_of', nd('tree-writes', 'x:medieval')),
  (mp('tree-writes'), nd('tree-writes', 'x:romanesque'), 'part_of', nd('tree-writes', 'x:medieval')),
  (mp('tree-writes'), nd('tree-writes', 'x:brick'), 'part_of', nd('tree-writes', 'x:gothic')),
  (mp('tree-writes'), nd('tree-writes', 'x:brick'), 'grouped_in', nd('tree-writes', 'x:hanse')),
  (mp('tree-writes'), nd('tree-writes', 'x:medieval'), 'related_to', nd('tree-writes', 'x:brick'));
SET CONSTRAINTS map_nodes_goals, map_edges_goals IMMEDIATE;
SET CONSTRAINTS map_nodes_goals, map_edges_goals DEFERRED;
SELECT expect('maps-520 an edge carries its kind''s tree flag as its term says, whoever wrote it: the tree''s edges and no other',
  (SELECT string_agg(e.kind || ':' || e.tree, ',' ORDER BY e.kind, e.node_id) FROM map_edges e WHERE e.map_id = mp('tree-writes')),
  'grouped_in:false,part_of:true,part_of:true,part_of:true,related_to:false');
SELECT expect_error('maps-521 an edge inserted as a second container is refused by the tree''s one container: Brick Gothic under Romanesque too',
  format('INSERT INTO map_edges (map_id, node_id, kind, target_id) VALUES (%s, %s, %L, %s)', mp('tree-writes'), nd('tree-writes', 'x:brick'), 'part_of', nd('tree-writes', 'x:romanesque')), '23505');
SELECT expect_error('maps-522 an edge''s kind updated into the tree is checked as the tree''s: Brick Gothic''s Hanseatic grouping retyped into a second container',
  format('UPDATE map_edges SET kind = %L WHERE node_id = %s AND kind = %L', 'part_of', nd('tree-writes', 'x:brick'), 'grouped_in'), '23505');
SELECT expect_error('maps-523 and closes no cycle: medieval architecture''s related Brick Gothic retyped into its container, under its own variant',
  format('UPDATE map_edges SET kind = %L WHERE node_id = %s AND kind = %L', 'part_of', nd('tree-writes', 'x:medieval'), 'related_to'), '23514');
SELECT expect_error('maps-524 an edge''s parent updated is checked: Gothic architecture moved under Brick Gothic closes a cycle',
  format('UPDATE map_edges SET target_id = %s WHERE node_id = %s AND kind = %L', nd('tree-writes', 'x:brick'), nd('tree-writes', 'x:gothic'), 'part_of'), '23514');
SELECT expect_error('maps-525 and re-checks the goals at the commit: Brick Gothic moved under the Hanseatic tradition stands under no everyone''s goal',
  format('UPDATE map_edges SET target_id = %s WHERE node_id = %s AND kind = %L; SET CONSTRAINTS map_edges_goals IMMEDIATE',
         nd('tree-writes', 'x:hanse'), nd('tree-writes', 'x:brick'), 'part_of'), '23514');
SELECT expect_error('maps-526 an edge''s child updated re-checks the goals at the node it leaves: the edge handed from Brick Gothic to the Hanseatic tradition leaves Brick Gothic under no goal',
  format('UPDATE map_edges SET node_id = %s WHERE node_id = %s AND kind = %L; SET CONSTRAINTS map_edges_goals IMMEDIATE',
         nd('tree-writes', 'x:hanse'), nd('tree-writes', 'x:brick'), 'part_of'), '23514');
SELECT expect_error('maps-527 Brick Gothic left with no container is refused at the commit',
  format('DELETE FROM map_edges WHERE node_id = %s AND kind = %L; SET CONSTRAINTS map_edges_goals IMMEDIATE', nd('tree-writes', 'x:brick'), 'part_of'), '23514');
SELECT expect_error('maps-528 so is a tree kind switched off, which its edges follow: with no tree Brick Gothic stands under no goal',
  format('UPDATE map_terms SET tree = false WHERE map_id = %s AND term = %L; SET CONSTRAINTS map_edges_goals IMMEDIATE', mp('tree-writes'), 'part_of'), '23514');
SELECT expect_error('maps-529 an enthusiast''s goal written with no container is refused at the commit',
  format('INSERT INTO map_nodes (map_id, key, goal) VALUES (%s, %L, 2); SET CONSTRAINTS map_nodes_goals IMMEDIATE', mp('tree-writes'), 'x:fixture_orphan'), '23514');
-- the editor moves Brick Gothic under Romanesque architecture, another everyone's goal, and edits its reason
UPDATE map_edges SET target_id = nd('tree-writes', 'x:romanesque'), why = 'a fixture' WHERE node_id = nd('tree-writes', 'x:brick') AND kind = 'part_of';
SET CONSTRAINTS map_edges_goals IMMEDIATE;
SET CONSTRAINTS map_edges_goals DEFERRED;
SELECT expect('maps-530 a move that keeps every rule is written: Brick Gothic under Romanesque architecture, with its reason',
  (SELECT n.key || ' ' || t.why FROM map_tree t JOIN map_nodes n ON n.id = t.parent_id WHERE t.node_id = nd('tree-writes', 'x:brick')), 'x:romanesque a fixture');
ROLLBACK;
SELECT expect('maps-531 the tree writes leave no map behind', ((SELECT count(*) FROM maps) - :tree_maps0)::text, '0');

-- ---------------------------------------------------------------- what a node lists and composes, stored
-- A map of Buddhist art: Gandhara art under it, passing its one lead up, and the art of the Silk Road beside them.
-- The Buddhas of Bamiyan stood until 2001; Takht-i-Bahi and Taxila stand. Each settle_now stands for the commit of what
-- it follows; the lists and the compositions are read from their stored rows, each holding its days.
SELECT count(*) AS nd_maps0 FROM maps \gset
SELECT count(*) AS nd_places0 FROM places \gset
BEGIN;
INSERT INTO kinds (id, name, slug) VALUES (9600, 'Sights (stored lists fixture)', 'sights-stored-lists-fixture');
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 9600);
SELECT t_admitted_place('Buddhas of Bamiyan', 9600, 67.8253, 34.8320, 'Q96000101') AS nd_bamiyan \gset
SELECT t_admitted_place('Takht-i-Bahi', 9600, 71.9286, 34.2864, 'Q96000102') AS nd_takht \gset
SELECT t_admitted_place('Taxila', 9600, 72.8296, 33.7463, 'Q96000103') AS nd_taxila \gset
SELECT t_say(t_cur(:nd_bamiyan), 'stood', NULL, NULL, '0554', '2001');
INSERT INTO maps (slug, lang, drawn_as, axis, is_public) VALUES ('stored-lists', 'en', 'tree', 'years', true);
INSERT INTO map_feeds (map_id, feed, subjects, asks) VALUES (mp('stored-lists'), 'P149', ARRAY['place'], false);
INSERT INTO map_terms (map_id, vocab, term, asks, counts, single, acyclic, tree) VALUES
  (mp('stored-lists'), 'link', 'part_of', false, true, true, true, true),
  (mp('stored-lists'), 'link', 'also_in', false, true, false, true, false);
INSERT INTO map_nodes (map_id, key) VALUES (mp('stored-lists'), 'x:buddhist'), (mp('stored-lists'), 'x:gandhara'), (mp('stored-lists'), 'x:silk-road');
INSERT INTO map_texts (map_id, node_id, lang, name) VALUES (mp('stored-lists'), nd('stored-lists', 'x:buddhist'), 'en', 'Buddhist art (fixture)'),
  (mp('stored-lists'), nd('stored-lists', 'x:gandhara'), 'en', 'Gandhara art'), (mp('stored-lists'), nd('stored-lists', 'x:silk-road'), 'en', 'Art of the Silk Road (fixture)');
INSERT INTO map_edges (map_id, node_id, kind, target_id) VALUES (mp('stored-lists'), nd('stored-lists', 'x:gandhara'), 'part_of', nd('stored-lists', 'x:buddhist'));
UPDATE map_nodes SET leads = 1 WHERE id = nd('stored-lists', 'x:gandhara');
SELECT settle_now();
SELECT t_cls(t_cur(p), 'P149', (nd('stored-lists', 'x:gandhara'))::text) FROM unnest(ARRAY[:nd_bamiyan, :nd_takht, :nd_taxila]) p;
SELECT settle_now();
INSERT INTO map_representatives (map_id, node_id, ord, item, source) VALUES
  (mp('stored-lists'), nd('stored-lists', 'x:gandhara'), 1, 'Q96000101', 'the node''s article (fixture)'),
  (mp('stored-lists'), nd('stored-lists', 'x:gandhara'), 2, 'Q96000102', 'the node''s article (fixture)'),
  (mp('stored-lists'), nd('stored-lists', 'x:gandhara'), 3, 'Q96000103', 'the node''s article (fixture)');
SELECT settle_now();
SET CONSTRAINTS map_representatives_counted IMMEDIATE;
SET CONSTRAINTS map_representatives_counted DEFERRED;
-- a page as a reader asks it, on a day (today by default), and the stored rows of a node, each with whether its days
-- hold a day of 1999 and today
CREATE OR REPLACE FUNCTION nd_page(node int, dy int DEFAULT NULL) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(r.ord || ' ' || t_name(r.place_id, r.work_id) || ' (' || (SELECT n.key FROM map_nodes n WHERE n.id = r.from_node_id) || ')', ', ' ORDER BY r.ord), 'none')
    FROM node_representatives(node, NULL, dy) r $$;
-- the units a node lists today, by name
CREATE OR REPLACE FUNCTION nd_counted(node int) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(u.nm, ', ' ORDER BY u.nm COLLATE "C"), 'none')
    FROM (SELECT DISTINCT t_name(l.unit_place_id, l.unit_work_id) AS nm FROM node_lists(ARRAY[node]) l
           WHERE l.unit_place_id IS NOT NULL OR l.unit_work_id IS NOT NULL) u $$;
CREATE OR REPLACE FUNCTION nd_rows(node int) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(c.ord || ' ' || t_name(c.place_id, c.work_id) || ':' || (c.days @> d('1999')) || ':' || (c.days @> today_day()), ', '
                             ORDER BY c.ord, t_name(c.place_id, c.work_id) COLLATE "C"), 'none')
    FROM node_compositions c WHERE c.node_id = node $$;
SELECT expect('maps-270 Gandhara art''s one lead on Buddhist art''s page follows the day, each a stored row holding its own days: the Buddhas of Bamiyan on a day of 1999, Takht-i-Bahi today',
  nd_page(nd('stored-lists', 'x:buddhist'), d('1999')) || ' / ' || nd_page(nd('stored-lists', 'x:buddhist')) || ' / ' || nd_rows(nd('stored-lists', 'x:buddhist')),
  '1 Buddhas of Bamiyan (x:gandhara) / 1 Takht-i-Bahi (x:gandhara) / 1 Buddhas of Bamiyan:true:false, 1 Takht-i-Bahi:false:true');
UPDATE map_nodes SET leads = 2 WHERE id = nd('stored-lists', 'x:gandhara');
SELECT settle_now();
SELECT expect('maps-271 a node''s leads raised is composed again at the commit: Gandhara art passes two, Taxila after Takht-i-Bahi today',
  nd_page(nd('stored-lists', 'x:buddhist'), d('1999')) || ' / ' || nd_page(nd('stored-lists', 'x:buddhist')) || ' / ' || nd_rows(nd('stored-lists', 'x:buddhist')),
  '1 Buddhas of Bamiyan (x:gandhara), 2 Takht-i-Bahi (x:gandhara) / 1 Takht-i-Bahi (x:gandhara), 2 Taxila (x:gandhara) / 1 Buddhas of Bamiyan:true:false, 1 Takht-i-Bahi:false:true, 2 Takht-i-Bahi:true:false, 2 Taxila:false:true');
INSERT INTO map_representatives (map_id, node_id, ord, item, source) VALUES (mp('stored-lists'), nd('stored-lists', 'x:buddhist'), 1, 'Q96000103', 'the node''s article (fixture)');
SELECT settle_now();
SELECT expect('maps-272 an entry written on Buddhist art itself is composed at the commit, first and once: Taxila, then Gandhara art''s Takht-i-Bahi',
  nd_page(nd('stored-lists', 'x:buddhist')), '1 Taxila (x:buddhist), 2 Takht-i-Bahi (x:gandhara)');
INSERT INTO map_edges (map_id, node_id, kind, target_id) VALUES (mp('stored-lists'), nd('stored-lists', 'x:gandhara'), 'also_in', nd('stored-lists', 'x:silk-road'));
SELECT settle_now();
SELECT expect('maps-273 an edge of a counting kind brings Gandhara art''s places under the art of the Silk Road at the commit, listed and not composed (only the tree composes)',
  nd_counted(nd('stored-lists', 'x:silk-road')) || ' / ' || (SELECT count(*) FROM node_listings WHERE list_id = nd('stored-lists', 'x:silk-road')) || ' / ' || nd_page(nd('stored-lists', 'x:silk-road')),
  'Takht-i-Bahi, Taxila / 3 / none');
UPDATE map_terms SET counts = false WHERE map_id = mp('stored-lists') AND vocab = 'link' AND term = 'also_in';
SELECT settle_now();
SELECT expect('maps-274 the kind made to draw only takes them off again at the commit',
  nd_counted(nd('stored-lists', 'x:silk-road')) || ' / ' || (SELECT count(*) FROM node_listings WHERE list_id = nd('stored-lists', 'x:silk-road')), 'none / 0');
-- Mes Aynak, the Buddhist monastery of Logar, classified under Gandhara art once the map stands
SELECT t_admitted_place('Mes Aynak', 9600, 69.3089, 34.2650, 'Q96000104') AS nd_aynak \gset
SELECT t_cls(t_cur(:nd_aynak), 'P149', (nd('stored-lists', 'x:gandhara'))::text);
SELECT settle_now();
SELECT expect('maps-275 a place settled is listed by every node that counts it, at its own commit: Mes Aynak under Gandhara art and Buddhist art, from its own pair',
  (SELECT string_agg((SELECT n.key FROM map_nodes n WHERE n.id = l.list_id) || ' at ' || (SELECT n.key FROM map_nodes n WHERE n.id = l.node_id) || ':' || (l.days @> today_day()), ', ' ORDER BY l.list_id)
     FROM node_listings l WHERE l.place_id = :nd_aynak),
  'x:buddhist at x:gandhara:true, x:gandhara at x:gandhara:true');
-- Two Buddhist sites of the Taxila valley in a crowded kind (fixture: one better-known site within 10 km keeps the
-- other out): the Dharmarajika Stupa listed under Gandhara art until Jaulian, beside it, is scored better known
INSERT INTO kinds (id, name, slug, crowd_limit, crowd_radius_m) VALUES (9601, 'Buddhist sites (stored lists fixture)', 'buddhist-sites-stored-lists-fixture', 1, 10000);
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 9601);
SELECT t_admitted_place('Dharmarajika Stupa', 9601, 72.8417, 33.7489, 'Q96000105') AS nd_dharmarajika \gset
SELECT t_admitted_place('Jaulian', 9601, 72.8711, 33.7697, 'Q96000106') AS nd_jaulian \gset
SELECT t_cls(t_cur(:nd_dharmarajika), 'P149', (nd('stored-lists', 'x:gandhara'))::text);
INSERT INTO membership_fame (place_id, kind_id, fame) VALUES (:nd_dharmarajika, 9601, 0.4);
SELECT settle_now();
SELECT nd_counted(nd('stored-lists', 'x:gandhara')) AS nd_before_rival \gset
INSERT INTO membership_fame (place_id, kind_id, fame) VALUES (:nd_jaulian, 9601, 0.9);
SELECT settle_now();
SELECT expect('maps-280 a place crowded out by a rival''s settle leaves every list at that commit: the Dharmarajika Stupa off Gandhara art once Jaulian beside it is better known',
  :'nd_before_rival' || ' / ' || nd_counted(nd('stored-lists', 'x:gandhara')),
  'Dharmarajika Stupa, Mes Aynak, Takht-i-Bahi, Taxila / Mes Aynak, Takht-i-Bahi, Taxila');
-- The Silk Road's lands as a grouping above the canon (fixture: Pakistan's unit first, where Taxila stood on the road
-- through Gandhara, then China's, with Luoyang at its eastern end): a node bounded by the region's label lists what
-- stands in the region as its view is derived again, with no edit of the map
INSERT INTO world_views (name, description, kind) VALUES ('Trade routes (stored lists fixture)', 'groupings above the canon', 'grouping') RETURNING id AS nd_view \gset
INSERT INTO regions (world_view_id, name) VALUES (:nd_view, 'Silk Road lands') RETURNING id AS nd_silk \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES (:nd_silk, 'mirror:PAK.x');
SELECT t_admitted_place('White Horse Temple', 9600, 112.6047, 34.7214, 'Q96000107') AS nd_white_horse \gset
SELECT settle_now();
INSERT INTO map_terms (map_id, vocab, term) VALUES (mp('stored-lists'), 'region', 'Silk Road lands');
UPDATE map_terms SET region_key_id = t_view_key(:nd_silk), decided_by = 1, decided_at = now()
 WHERE map_id = mp('stored-lists') AND vocab = 'region' AND term = 'Silk Road lands';
INSERT INTO map_nodes (map_id, key, bounded) VALUES (mp('stored-lists'), 'x:silk-road-sites', true);
INSERT INTO map_texts (map_id, node_id, lang, name) VALUES (mp('stored-lists'), nd('stored-lists', 'x:silk-road-sites'), 'en', 'Sites of the Silk Road (fixture)');
INSERT INTO map_node_terms (map_id, node_id, vocab, term) VALUES (mp('stored-lists'), nd('stored-lists', 'x:silk-road-sites'), 'region', 'Silk Road lands');
SELECT t_cls(t_cur(p), 'P149', (nd('stored-lists', 'x:silk-road-sites'))::text) FROM (VALUES (:nd_taxila), (:nd_white_horse)) v(p);
SELECT settle_now();
SELECT nd_counted(nd('stored-lists', 'x:silk-road-sites')) AS nd_silk_before \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES (:nd_silk, 'mirror:CHN.x');
SELECT settle_now();
SELECT expect('maps-281 a node bounded by a region''s label follows the region as its view is derived again: the Sites of the Silk Road list Taxila, then the White Horse Temple too once China joins the Silk Road lands',
  :'nd_silk_before' || ' / ' || nd_counted(nd('stored-lists', 'x:silk-road-sites')), 'Taxila / Taxila, White Horse Temple');
-- Brick Gothic's German lands under a provider's mirror (fixture boxes round Lübeck, then Stralsund): a node bounded by a
-- canon region's label lists what stands in the region in the release readers read, so the provider's next edition,
-- which draws Mecklenburg-Vorpommern the first left out, gives Germany Stralsund's ground as its mirror goes live, and
-- St. Nicholas' Church joins St. Mary's in Lübeck with no edit of the map. The edition's units are loaded before the
-- churches are placed and its own marks settled while it is staged, and the map bounds no node by a view's region, so
-- going live is the one write that moves the list.
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence, url) VALUES (9870, 'Brick Gothic fixture boxes', 'land', '1', md5('brick'), '2026-11-23', 'fixture', NULL);
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2)
SELECT 98700 + id, 98700 + par, nm, 9870, k, CASE WHEN par IS NULL THEN 0 ELSE 1 END, g IS NULL, g, CASE WHEN g IS NULL THEN NULL ELSE geo_area_km2(g) END FROM (VALUES
  (1, NULL::int, 'Germany', 'DEU', NULL::geometry), (2, 1, 'Schleswig-Holstein (fixture)', 'DEU.x-sh', box(9.5, 53.3, 11.4, 54.5))) v(id, par, nm, k, g);
INSERT INTO countries (key, iso_code, item, name, kind) VALUES ('DE', 'DE', 'Q183', 'Germany', 'iso_entry') ON CONFLICT DO NOTHING;
INSERT INTO points_of_view (key, kind, source) VALUES ('brick-gothic-fixture', 'provider', 'Brick Gothic fixture loader');
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES
  (9870, 'Brick Gothic fixture mirror', 'provisional', '2050-06-30', pov('brick-gothic-fixture')),
  (9871, 'Brick Gothic mirror, next edition', 'provisional', '2050-07-31', pov('brick-gothic-fixture'));
INSERT INTO canon_release_editions (release_id, provider_id, pin, left_out) VALUES (9870, 9870, md5('brick'), '{}'), (9871, 9870, md5('brick'), '{}');
INSERT INTO canon_regions (external_id) VALUES ('mirror:DEU') ON CONFLICT (external_id) DO NOTHING;
INSERT INTO attributions (release_id, pov_id, region_id, country_id) SELECT r, pov('brick-gothic-fixture'), crid('mirror:DEU'), ccid('DE') FROM unnest(ARRAY[9870, 9871]) r;
SELECT seed_bricks() >= 1;
SELECT mirror_provider(9870::smallint) > 0, derive_release(9870::smallint) > 0, build_canon_shapes(9870::smallint) > 0;
SET CONSTRAINTS release_goes_live IMMEDIATE;
UPDATE canon_releases SET state = 'live' WHERE id = 9870;
SELECT t_views_due() >= 0 AS views_derived \gset
SELECT settle_now();
INSERT INTO maps (slug, lang, drawn_as, axis, is_public) VALUES ('brick-lands', 'en', 'table', 'years', true);
INSERT INTO map_feeds (map_id, feed, subjects, asks) VALUES (mp('brick-lands'), 'P149', ARRAY['place'], false);
INSERT INTO map_terms (map_id, vocab, term) VALUES (mp('brick-lands'), 'region', 'Germany');
UPDATE map_terms SET region_key_id = t_canon_key('mirror:DEU'), decided_by = 1, decided_at = now()
 WHERE map_id = mp('brick-lands') AND vocab = 'region' AND term = 'Germany';
INSERT INTO map_nodes (map_id, key, bounded) VALUES (mp('brick-lands'), 'x:brick-germany', true);
INSERT INTO map_texts (map_id, node_id, lang, name) VALUES (mp('brick-lands'), nd('brick-lands', 'x:brick-germany'), 'en', 'Brick Gothic in Germany (fixture)');
INSERT INTO map_node_terms (map_id, node_id, vocab, term) VALUES (mp('brick-lands'), nd('brick-lands', 'x:brick-germany'), 'region', 'Germany');
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2)
SELECT 98703, 98701, 'Mecklenburg-Vorpommern (fixture)', 9870, 'DEU.x-mv', 1, false, g, geo_area_km2(g) FROM (SELECT box(11.4, 53.1, 14.4, 54.7) AS g) b;
SELECT seed_bricks() >= 1;
SELECT t_admitted_place('St. Mary''s Church, Lübeck', 9600, 10.6853, 53.8679, 'Q98700101') AS nd_marien \gset
SELECT t_admitted_place('St. Nicholas'' Church, Stralsund', 9600, 13.0906, 54.3153, 'Q98700102') AS nd_nikolai \gset
SELECT t_cls(t_cur(p), 'P149', (nd('brick-lands', 'x:brick-germany'))::text) FROM (VALUES (:nd_marien), (:nd_nikolai)) v(p);
SELECT settle_now();
SELECT mirror_provider(9871::smallint) > 0, derive_release(9871::smallint) > 0, build_canon_shapes(9871::smallint) > 0;
SELECT settle_now();
SELECT nd_counted(nd('brick-lands', 'x:brick-germany')) AS nd_brick_staged \gset
UPDATE canon_releases SET state = 'live' WHERE id = 9871;
SELECT t_views_due() >= 0 AS views_derived \gset
SELECT settle_now();
SELECT expect('maps-290 a node bounded by a canon region''s label follows the release readers read: Brick Gothic in Germany lists St. Mary''s in Lübeck while the provider''s next edition is staged, and St. Nicholas'' Church in Stralsund beside it once that edition''s mirror goes live and gives Germany Mecklenburg-Vorpommern',
  :'nd_brick_staged' || ' / ' || (current_release() = 9871)::text || ' / ' || nd_counted(nd('brick-lands', 'x:brick-germany')),
  'St. Mary''s Church, Lübeck / true / St. Mary''s Church, Lübeck, St. Nicholas'' Church, Stralsund');
SAVEPOINT nd_stale;
DELETE FROM node_compositions WHERE node_id = nd('stored-lists', 'x:buddhist');
DELETE FROM node_listings WHERE list_id = nd('stored-lists', 'x:gandhara') AND place_id = :nd_aynak;
SELECT expect('maps-276 the page and the list read the stored rows and derive nothing: Buddhist art''s rows taken away leave its page empty, Mes Aynak''s row taken away leaves it off Gandhara art',
  nd_page(nd('stored-lists', 'x:buddhist')) || ' / ' || nd_counted(nd('stored-lists', 'x:gandhara')), 'none / Takht-i-Bahi, Taxila');
SELECT expect('maps-277 the catalogue check names each row a missed mark left out, by its family and the side that holds it',
  (SELECT string_agg(x.family || ':' || x.side || ':' || x.n, ', ' ORDER BY x.family)
     FROM (SELECT o.family, o.side, count(*) AS n FROM node_lists_out_of_step() o GROUP BY o.family, o.side) x),
  'compositions:derived:4, listings:derived:1');
ROLLBACK TO SAVEPOINT nd_stale;
-- Amaravati art beside Gandhara art under Buddhist art, passing the Amaravati Stupa up: a settle of a place under
-- Gandhara art composes Gandhara art and Buddhist art again and leaves Amaravati art's stored rows as they stand
INSERT INTO map_nodes (map_id, key) VALUES (mp('stored-lists'), 'x:amaravati');
INSERT INTO map_texts (map_id, node_id, lang, name) VALUES (mp('stored-lists'), nd('stored-lists', 'x:amaravati'), 'en', 'Amaravati art (fixture)');
INSERT INTO map_edges (map_id, node_id, kind, target_id) VALUES (mp('stored-lists'), nd('stored-lists', 'x:amaravati'), 'part_of', nd('stored-lists', 'x:buddhist'));
UPDATE map_nodes SET leads = 1 WHERE id = nd('stored-lists', 'x:amaravati');
SELECT t_admitted_place('Amaravati Stupa', 9600, 80.3580, 16.5753, 'Q96000108') AS nd_amaravati \gset
SELECT t_cls(t_cur(:nd_amaravati), 'P149', (nd('stored-lists', 'x:amaravati'))::text);
SELECT settle_now();
INSERT INTO map_representatives (map_id, node_id, ord, item, source) VALUES (mp('stored-lists'), nd('stored-lists', 'x:amaravati'), 1, 'Q96000108', 'the node''s article (fixture)');
SELECT settle_now();
SELECT string_agg(c.ctid::text, ',' ORDER BY c.ctid) AS nd_ama_rows FROM node_compositions c WHERE c.node_id = nd('stored-lists', 'x:amaravati') \gset
SELECT string_agg(c.ctid::text, ',' ORDER BY c.ctid) AS nd_bud_rows FROM node_compositions c WHERE c.node_id = nd('stored-lists', 'x:buddhist') \gset
SELECT t_say(t_cur(:nd_takht), 'name', 'Takht-i-Bahi monastery');
SELECT settle_now();
SELECT expect('maps-291 a settle composes its subjects'' paths and no more: Takht-i-Bahi renamed is composed again on Gandhara art and Buddhist art, while Amaravati art''s stored rows stand and still lead on Buddhist art''s page',
  ((SELECT string_agg(c.ctid::text, ',' ORDER BY c.ctid) FROM node_compositions c WHERE c.node_id = nd('stored-lists', 'x:amaravati')) = :'nd_ama_rows')::text || ' / '
  || ((SELECT string_agg(c.ctid::text, ',' ORDER BY c.ctid) FROM node_compositions c WHERE c.node_id = nd('stored-lists', 'x:buddhist')) = :'nd_bud_rows')::text || ' / '
  || nd_page(nd('stored-lists', 'x:buddhist')) || ' / ' || (SELECT count(*) FROM node_lists_out_of_step()),
  'true / false / 1 Taxila (x:buddhist), 2 Amaravati Stupa (x:amaravati), 3 Takht-i-Bahi monastery (x:gandhara) / 0');
SELECT expect('maps-278 every stored list and composition is what its derivation gives, the whole catalogue''s', (SELECT count(*) FROM node_lists_out_of_step())::text, '0');
ROLLBACK;
SELECT expect('maps-279 the stored lists'' cases leave nothing: no map, place, kind, view, release or provider of their own, no row of what a node lists or composes on a node gone',
  ((SELECT count(*) FROM maps) - :nd_maps0) || '/' || ((SELECT count(*) FROM places) - :nd_places0) || '/' || (SELECT count(*) FROM kinds WHERE id IN (9600, 9601))
  + (SELECT count(*) FROM world_views WHERE name = 'Trade routes (stored lists fixture)') || '/'
  || (SELECT count(*) FROM node_listings l WHERE NOT EXISTS (SELECT 1 FROM map_nodes n WHERE n.id = l.list_id)) || '/'
  || (SELECT count(*) FROM pg_proc WHERE proname IN ('nd_page', 'nd_rows', 'nd_counted')) || '/'
  || (SELECT count(*) FROM canon_releases WHERE id IN (9870, 9871)) + (SELECT count(*) FROM division_providers WHERE id = 9870)
     + (SELECT count(*) FROM points_of_view WHERE key = 'brick-gothic-fixture'),
  '0/0/0/0/0/0');

-- ---------------------------------------------------------------- two commits settle places of one tree at once
-- A map of protected areas: national parks and provincial parks under Protected area, each passing its one lead up.
-- Kruger National Park and Hluhluwe-iMfolozi Park, two reserves of the Big Five, are its leads (fixture places with the
-- real coordinates, admitted to a fixture kind, committed). A curator corrects Kruger's name in one session and holds
-- its settled commit; a second session corrects Hluhluwe-iMfolozi's at once. Both settles write Protected area's tree:
-- the second waits on the tree's lock, keyed by its top node, composes the tree from the first's committed rows, and
-- both decisions stand.
SELECT count(*) AS tw_places0 FROM places \gset
SELECT NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'dblink') AS tw_dblink_new \gset
CREATE SCHEMA IF NOT EXISTS tw_dblink;
CREATE EXTENSION IF NOT EXISTS dblink SCHEMA tw_dblink;
SELECT current_setting('search_path') AS tw_path \gset
SELECT set_config('search_path', :'tw_path' || ', ' || (SELECT extnamespace::regnamespace::text FROM pg_extension WHERE extname = 'dblink'), false) IS NOT NULL;
-- test-only: a session of this database named for its connection, on the suite's day
CREATE OR REPLACE FUNCTION tw_open(conn text, day text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM dblink_connect(conn, format('dbname=%s user=%s application_name=%s', current_database(), session_user, conn));
  RETURN dblink_exec(conn, format('SET tyr.today = %L', day));
END $$;
-- test-only: what the session named waits on, once it waits on a lock (polled for up to 10 s), else none
CREATE OR REPLACE FUNCTION tw_wait(conn text) RETURNS text LANGUAGE plpgsql AS $$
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
-- test-only: the end of the statements sent on a connection (waited for up to 60 s): ok, or the first line of an error
CREATE OR REPLACE FUNCTION tw_end(conn text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  e text;
  r text := 'ok';
BEGIN
  FOR i IN 1..1200 LOOP
    EXIT WHEN dblink_is_busy(conn) = 0;
    PERFORM pg_sleep(0.05);
  END LOOP;
  FOR i IN 1..10 LOOP
    PERFORM * FROM dblink_get_result(conn, false) AS t(status text);
    e := dblink_error_message(conn);
    IF e IS NOT NULL AND e <> 'OK' AND r = 'ok' THEN r := split_part(e, E'\n', 1); END IF;
  END LOOP;
  RETURN r;
END $$;
BEGIN;
INSERT INTO kinds (id, name, slug) VALUES (9610, 'Protected areas (two settles fixture)', 'protected-areas-two-settles-fixture');
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 9610);
SELECT t_admitted_place('Kruger Park', 9610, 31.5547, -23.9884) AS tw_kruger \gset
SELECT t_admitted_place('Hluhluwe Game Reserve', 9610, 31.9500, -28.2200) AS tw_hluhluwe \gset
INSERT INTO maps (slug, lang, drawn_as, axis, is_public) VALUES ('protected-areas-two-settles', 'en', 'tree', 'years', true);
INSERT INTO map_feeds (map_id, feed, subjects, asks) VALUES (mp('protected-areas-two-settles'), 'P31', ARRAY['place'], false);
INSERT INTO map_terms (map_id, vocab, term, asks, counts, single, acyclic, tree) VALUES
  (mp('protected-areas-two-settles'), 'link', 'part_of', false, true, true, true, true);
INSERT INTO map_nodes (map_id, key) VALUES (mp('protected-areas-two-settles'), 'x:protected-area'),
  (mp('protected-areas-two-settles'), 'x:national-park'), (mp('protected-areas-two-settles'), 'x:provincial-park');
INSERT INTO map_texts (map_id, node_id, lang, name) VALUES
  (mp('protected-areas-two-settles'), nd('protected-areas-two-settles', 'x:protected-area'), 'en', 'Protected area (fixture)'),
  (mp('protected-areas-two-settles'), nd('protected-areas-two-settles', 'x:national-park'), 'en', 'National park (fixture)'),
  (mp('protected-areas-two-settles'), nd('protected-areas-two-settles', 'x:provincial-park'), 'en', 'Provincial park (fixture)');
INSERT INTO map_edges (map_id, node_id, kind, target_id)
SELECT mp('protected-areas-two-settles'), nd('protected-areas-two-settles', k), 'part_of', nd('protected-areas-two-settles', 'x:protected-area')
  FROM unnest(ARRAY['x:national-park', 'x:provincial-park']) k;
UPDATE map_nodes SET leads = 1 WHERE id IN (nd('protected-areas-two-settles', 'x:national-park'), nd('protected-areas-two-settles', 'x:provincial-park'));
SELECT t_cls(t_cur(:tw_kruger), 'P31', (nd('protected-areas-two-settles', 'x:national-park'))::text),
       t_cls(t_cur(:tw_hluhluwe), 'P31', (nd('protected-areas-two-settles', 'x:provincial-park'))::text);
SELECT settle_now();
INSERT INTO map_representatives (map_id, node_id, ord, place_id, source) VALUES
  (mp('protected-areas-two-settles'), nd('protected-areas-two-settles', 'x:national-park'), 1, :tw_kruger, 'the node''s article (fixture)'),
  (mp('protected-areas-two-settles'), nd('protected-areas-two-settles', 'x:provincial-park'), 1, :tw_hluhluwe, 'the node''s article (fixture)');
SELECT settle_now();
SET CONSTRAINTS map_representatives_counted IMMEDIATE;
SET CONSTRAINTS map_representatives_counted DEFERRED;
COMMIT;
SELECT nd('protected-areas-two-settles', 'x:protected-area') AS tw_top \gset
SELECT tw_open('tw_a', :'today'), tw_open('tw_b', :'today');
SELECT dblink_exec('tw_a', 'BEGIN');
SELECT dblink_exec('tw_a', format('DO $d$ BEGIN PERFORM t_say(t_cur(%s), %L, %L); PERFORM settle_now(); END $d$', :tw_kruger, 'name', 'Kruger National Park'));
SELECT dblink_send_query('tw_b', format('BEGIN; SELECT t_say(t_cur(%s), %L, %L); COMMIT', :tw_hluhluwe, 'name', 'Hluhluwe-iMfolozi Park'));
SELECT tw_wait('tw_b') AS tw_wait_b \gset
SELECT count(*) AS tw_tree_waits FROM pg_locks l
 WHERE l.locktype = 'advisory' AND l.classid = lock_space('map_tree')::oid AND l.objid = :tw_top::oid AND l.objsubid = 2 AND NOT l.granted \gset
SELECT dblink_exec('tw_a', 'COMMIT') AS tw_commit_a \gset
SELECT tw_end('tw_b') AS tw_end_b \gset
SELECT expect('maps-212 two commits settle two places of one tree at once: the second waits on the tree''s lock, both commit, and the tree holds what a fresh composition of it gives, both corrections on Protected area''s page',
  :'tw_wait_b' || '/' || :tw_tree_waits || '/' || :'tw_commit_a' || '/' || :'tw_end_b' || '/'
  || (SELECT count(*) FROM ((SELECT c.node_id, c.ord, c.place_id, c.work_id, c.from_node_id, c.unit_id, c.days FROM node_compositions c
                              WHERE c.node_id IN (SELECT t.id FROM node_tree(ARRAY[:tw_top]) t)
                             EXCEPT SELECT x.node_id, x.ord, x.place_id, x.work_id, x.from_node_id, x.unit_id, x.days FROM node_compositions_of(ARRAY[:tw_top]) x)
                            UNION ALL
                            (SELECT x.node_id, x.ord, x.place_id, x.work_id, x.from_node_id, x.unit_id, x.days FROM node_compositions_of(ARRAY[:tw_top]) x
                             EXCEPT SELECT c.node_id, c.ord, c.place_id, c.work_id, c.from_node_id, c.unit_id, c.days FROM node_compositions c
                              WHERE c.node_id IN (SELECT t.id FROM node_tree(ARRAY[:tw_top]) t))) d) || '/'
  || (SELECT string_agg(c.ord || ' ' || t_name(c.place_id, c.work_id), ', ' ORDER BY c.ord, t_name(c.place_id, c.work_id) COLLATE "C")
        FROM node_compositions c WHERE c.node_id = :tw_top AND c.days @> today_day()),
  'Lock/1/COMMIT/ok/0/1 Kruger National Park, 2 Hluhluwe-iMfolozi Park');
SELECT dblink_disconnect('tw_a'), dblink_disconnect('tw_b');
-- the part's helpers and sessions go with it; its two places and its map stay, as every committed place and every node a
-- statement names do (a statement is never deleted), the places offered in no kind once their admissions are taken back,
-- so the map lists and composes nothing
SELECT count(t_retract(v.id)) FROM claim_versions v JOIN claims c ON c.id = v.claim_id
 WHERE c.record_id IN (t_cur(:tw_kruger), t_cur(:tw_hluhluwe)) AND c.field = 'admission' AND v.status = 'accepted' AND v.retracted_at IS NULL;
DROP FUNCTION tw_open(text, text), tw_wait(text), tw_end(text);
SELECT dblink_get_connections() IS NULL AS tw_closed \gset
SELECT set_config('search_path', :'tw_path', false) IS NOT NULL;
\if :tw_dblink_new
DROP EXTENSION dblink;
\endif
DROP SCHEMA IF EXISTS tw_dblink;
SELECT expect('maps-213 the part leaves no session or helper, and its two places and its map, which stay, are offered in no kind and list and compose nothing',
  (SELECT count(*) FROM node_listings l JOIN map_nodes n ON n.id = l.list_id WHERE n.map_id = mp('protected-areas-two-settles'))
  + (SELECT count(*) FROM node_compositions c JOIN map_nodes n ON n.id = c.node_id WHERE n.map_id = mp('protected-areas-two-settles')) || '/' || :'tw_closed' || '/'
  || (SELECT count(*) FROM pg_proc WHERE proname IN ('tw_open', 'tw_wait', 'tw_end')) || '/' || ((SELECT count(*) FROM places) - :tw_places0) || '/'
  || (SELECT count(*) FROM memberships WHERE place_id IN (:tw_kruger, :tw_hluhluwe) AND offered_days @> today_day()) || '/'
  || (SELECT count(*) FROM node_listings WHERE place_id IN (:tw_kruger, :tw_hluhluwe)) + (SELECT count(*) FROM node_compositions WHERE place_id IN (:tw_kruger, :tw_hluhluwe)),
  '0/t/0/2/0/0');
