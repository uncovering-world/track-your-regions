-- smoke/22-traveller-sightings.sql: The traveller (model.sql § 10 and § 16), sightings of a class: member and
-- seen_here, a species where and when, captive or wild, one rule of seen for every reader, where a sighting lies, and
-- the goals' levels.
-- It runs under the canon's releases. Its cases that run under the provider's mirror are in smoke/09-traveller.sql.
-- It holds ADR-0218, ADR-0219; the canon's D075.
-- Cases traveller-192 to traveller-207, traveller-601 to traveller-616, traveller-950 to traveller-951, traveller-970,
-- traveller-975, traveller-979, traveller-440 to traveller-445, traveller-470 to traveller-471, traveller-208 to traveller-209,
-- traveller-211 to traveller-212.
-- It needs nothing from earlier files but smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- Classes, species and sightings (#1676, ADR-0218 d9, ADR-0219 d2). The khachkar: Noratus is made of them (member), the
-- History Museum of Armenia is where one can be seen (seen_here). Puffins are placed in Iceland from June to August and
-- seen at Látrabjarg from mid-May to mid-August, a window that shifts. A lion, a leopard and an Asiatic lion (a lion)
-- are seen where a place or a region answers the tick: the Nairobi Animal Orphanage (a zoo, captive by its kind), Yala
-- and Gir (wild), the Maasai Mara (a region, the traveller's mark: wild). Fixture: users 67001-67002, places
-- 67001-67024, work 67005, kind 6700 (a kind's id is smallint), a grouping view of two drawn regions; items Q670670NN
-- are fixture items. Coordinates are the real places' to about 1 km. each settle_now stands for the commit of what it
-- follows.
SELECT count(*) AS cls_places0 FROM places \gset
SELECT count(*) AS cls_views0 FROM world_views \gset
BEGIN;
INSERT INTO users (id, uuid, display_name, role) VALUES
  (67001, '00000000-0000-4000-8000-000000067001', 'class traveller on safari (fixture)', 'user'),
  (67002, '00000000-0000-4000-8000-000000067002', 'class traveller in Gujarat and Armenia (fixture)', 'user');
-- a kind of zoos, whose places hold what they show captive (fixture)
INSERT INTO kinds (id, name, slug, captive) VALUES (6700, 'Zoos (class fixture)', 'zoos-class-fixture', true);
-- and a kind of sights where a species is shown or met, so its card lists them (where_to_see() lists offered places)
INSERT INTO kinds (id, name, slug, captive) VALUES (6701, 'Sights where species are met (fixture)', 'sights-species-fixture', false);
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 6700), (11, 6701);
-- a place as Wikidata states it (source 12, ungated): its name and, where given, its pin
CREATE OR REPLACE FUNCTION cls_place(p int, nm text, lon float DEFAULT NULL, lat float DEFAULT NULL) RETURNS int LANGUAGE plpgsql AS $$
DECLARE rec int;
BEGIN
  INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (p);
  rec := t_record(12, 'Q' || (67000000 + p), p);
  PERFORM t_say(rec, 'name', nm);
  IF lon IS NULL THEN PERFORM t_say(rec, 'is_class'); ELSE PERFORM t_say(rec, 'location', pt(lon, lat)); END IF;
  RETURN p;
END $$;
-- a traveller's subject, where and captive, as a row of seen_subjects() or class_sightings() prints it
CREATE OR REPLACE FUNCTION cls_seen(u int, classes_only boolean DEFAULT false) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT string_agg(coalesce(p.name, w.name) || ':' || coalesce(o.name, k.label, '-') || ':' || coalesce(s.captive::text, '-'), ', '
                    ORDER BY coalesce(p.name, w.name) || ':' || coalesce(o.name, k.label, '-') COLLATE "C")
    FROM (SELECT x.place_id, x.work_id, x.where_place_id, x.where_region_key_id, x.captive FROM seen_subjects(u) x WHERE NOT classes_only
          UNION ALL
          SELECT c.class_id, NULL, c.where_place_id, c.where_region_key_id, c.captive FROM class_sightings(u) c WHERE classes_only) s
    LEFT JOIN places p ON p.id = s.place_id LEFT JOIN works w ON w.id = s.work_id
    LEFT JOIN places o ON o.id = s.where_place_id LEFT JOIN region_keys k ON k.id = s.where_region_key_id $$;
SELECT cls_place(67001, 'Khachkar'), cls_place(67002, 'Noratus cemetery', 45.1797, 40.3739),
       cls_place(67003, 'History Museum of Armenia', 44.5146, 40.1786), cls_place(67004, 'Matenadaran', 44.5212, 40.1921),
       cls_place(67010, 'Atlantic puffin'), cls_place(67011, 'Látrabjarg', -24.5320, 65.5030),
       cls_place(67020, 'Lion'), cls_place(67021, 'Leopard'), cls_place(67022, 'Nairobi Animal Orphanage', 36.7947, -1.3727),
       cls_place(67023, 'Yala National Park', 81.5200, 6.3700), cls_place(67024, 'Gir National Park', 70.8000, 21.1333);
-- the Etchmiadzin Gospels, held at the Matenadaran
INSERT INTO works (id) OVERRIDING SYSTEM VALUE VALUES (67005);
SELECT t_say(t_record(12, 'Q67067005', NULL, 67005), 'name', 'Etchmiadzin Gospels'),
       t_say(t_record(12, 'Q67067005', NULL, 67005), 'held_at', '67004', skey => 'matenadaran');
-- a curator's statements: Noratus one of the khachkars, the museum a place where one can be seen; the orphanage a zoo
SELECT t_say(t_cur(67002), 'part_of', '67001', rl => 'member', skey => 'khachkar'),
       t_say(t_cur(67003), 'part_of', '67001', rl => 'seen_here', skey => 'khachkar'),
       t_say(t_cur(67022), 'admission', 'admitted', 6700),
       t_say(t_cur(67002), 'admission', 'admitted', 6701), t_say(t_cur(67003), 'admission', 'admitted', 6701),
       t_say(t_cur(67011), 'admission', 'admitted', 6701);
-- the regions a traveller or a curator names: Iceland and the Maasai Mara, drawn by hand (fixture outlines)
INSERT INTO world_views (name, description, kind) VALUES ('class regions (fixture)', 'regions a species is placed in and seen in', 'grouping') RETURNING id AS cls_view \gset
SELECT w_draw(:cls_view, 'Iceland (class fixture)', box(-24.6, 63.2, -13.4, 66.6)) AS cls_iceland \gset
SELECT w_draw(:cls_view, 'Maasai Mara (class fixture)', box(34.8, -1.75, 35.4, -1.2)) AS cls_mara \gset
SELECT settle_now();
SELECT t_view_key(:cls_iceland) AS cls_iceland_key, t_view_key(:cls_mara) AS cls_mara_key \gset
-- puffins in Iceland from June to August, and at Látrabjarg from mid-May to mid-August, a window that shifts
SELECT t_say(t_cur(67010), 'placed_in', :'cls_iceland_key', skey => 'iceland', mth => '06/08');
SELECT t_say(t_cur(67011), 'part_of', '67010', rl => 'seen_here', skey => 'puffin', mth => '05-15/08-15~');
SELECT settle_now();

-- ---------------------------------------------------------------- member and seen_here
INSERT INTO visits (user_id, place_id) VALUES (67002, 67002), (67002, 67003);
SELECT expect('traveller-192 Noratus, made of khachkars, ticked is a khachkar seen there; the museum where one can be seen, ticked, sees none',
  cls_seen(67002, true), 'Khachkar:Noratus cemetery:false');
INSERT INTO visits (user_id, place_id) VALUES (67002, 67001) RETURNING id AS cls_kh_tick \gset
INSERT INTO visit_answers (visit_id, user_id, question, answer_visit_id)
SELECT :cls_kh_tick, 67002, 'where', v.id FROM visits v WHERE v.user_id = 67002 AND v.place_id = 67003;
SELECT expect('traveller-193 a tick on the khachkar that the museum answers is a sighting at the museum, beside Noratus''s',
  cls_seen(67002, true), 'Khachkar:History Museum of Armenia:false, Khachkar:Noratus cemetery:false');
SELECT expect('traveller-194 the khachkar''s card: Noratus is one of them, the museum a place where one can be seen',
  (SELECT string_agg(p.name || ':' || w.role || ':' || coalesce(w.months, '-'), ', ' ORDER BY p.name COLLATE "C") FROM where_to_see(67001) w JOIN places p ON p.id = w.place_id),
  'History Museum of Armenia:seen_here:-, Noratus cemetery:member:-');

-- ---------------------------------------------------------------- a species, where and when
SELECT expect('traveller-195 puffins: placed in Iceland from June to August, seen at Látrabjarg from mid-May to mid-August, a window that shifts',
  (SELECT string_agg(coalesce(p.name || ':' || w.role, k.label) || ':' || w.months, ', ' ORDER BY coalesce(p.name, k.label) COLLATE "C")
     FROM where_to_see(67010) w LEFT JOIN places p ON p.id = w.place_id LEFT JOIN region_keys k ON k.id = w.region_key_id),
  'Iceland (class fixture):06/08, Látrabjarg:seen_here:05-15/08-15~');
SELECT expect_error('traveller-196 months qualify a place where one can be seen, never one of them: Noratus holds khachkars all year',
  format('SELECT t_say(t_cur(%s), %L, %L, rl => %L, skey => %L, mth => %L)', 67002, 'part_of', '67001', 'member', 'khachkar', '05/09'), '23514');
SELECT expect_error('traveller-197 months are a window of the year in a season''s pattern, never a word',
  format('SELECT t_say(t_cur(%s), %L, %L, skey => %L, mth => %L)', 67010, 'placed_in', :cls_iceland_key, 'iceland', 'summer'), '23514');
SELECT (t_say(t_cur(67010), 'placed_in', :'cls_iceland_key', skey => 'iceland', mth => '06/08') IS NULL)::text AS cls_same_months \gset
SELECT (t_say(t_cur(67010), 'placed_in', :'cls_iceland_key', skey => 'iceland', mth => '05/08') IS NOT NULL)::text AS cls_new_months \gset
SELECT expect('traveller-198 a placement restated with its months writes nothing, and with other months is a new version the card reads',
  :'cls_same_months' || '/' || :'cls_new_months' || '/' || (SELECT string_agg(w.months, ',') FROM where_to_see(67010) w WHERE w.region_key_id = :cls_iceland_key),
  'true/true/05/08');
INSERT INTO visits (user_id, place_id) VALUES (67001, 67011) RETURNING id AS cls_latrabjarg_tick \gset
SELECT expect('traveller-199 a day at Látrabjarg is no puffin: a place where one can be seen sees nothing by itself',
  coalesce(cls_seen(67001, true), 'none'), 'none');
INSERT INTO visits (user_id, place_id) VALUES (67001, 67010) RETURNING id AS cls_puffin_tick \gset
INSERT INTO visits (user_id, place_id) VALUES (67002, 67010) RETURNING id AS cls_puffin_tick2 \gset
SELECT expect('traveller-200 a tick on the puffin asks where until it is answered',
  (SELECT string_agg(DISTINCT g.state, ',') FROM visit_ground(67001) g WHERE g.visit_id = :cls_puffin_tick), 'asked');
INSERT INTO visit_answers (visit_id, user_id, question, answer_visit_id) VALUES (:cls_puffin_tick, 67001, 'where', :cls_latrabjarg_tick);
SELECT expect('traveller-201 Látrabjarg answers it: a puffin seen at Látrabjarg, in the wild; one ticked with no where is seen, where not said',
  cls_seen(67001, true) || ' / ' || (SELECT string_agg(coalesce(c.where_place_id::text, '-') || ':' || coalesce(c.captive::text, '-'), ',') FROM class_sightings(67002) c WHERE c.class_id = 67010), 'Atlantic puffin:Látrabjarg:false / -:-');

-- ---------------------------------------------------------------- captive or wild
-- the safari traveller: a lion at the orphanage (a zoo) and in the Maasai Mara (marked wild), a leopard at Yala
INSERT INTO visits (user_id, place_id) VALUES (67001, 67020) RETURNING id AS cls_lion_a \gset
INSERT INTO visits (user_id, place_id) VALUES (67001, 67022) RETURNING id AS cls_orphanage_a \gset
INSERT INTO visits (user_id, region_key_id) VALUES (67001, :cls_mara_key) RETURNING id AS cls_mara_a \gset
INSERT INTO visits (user_id, place_id) VALUES (67001, 67021) RETURNING id AS cls_leopard_a \gset
INSERT INTO visits (user_id, place_id) VALUES (67001, 67023) RETURNING id AS cls_yala_a \gset
INSERT INTO visit_answers (visit_id, user_id, question, answer_visit_id, made_by_answer, captive) VALUES
  (:cls_lion_a, 67001, 'where', :cls_orphanage_a, true, NULL), (:cls_lion_a, 67001, 'where', :cls_mara_a, true, false),
  (:cls_leopard_a, 67001, 'where', :cls_yala_a, true, NULL);
-- the second traveller: an Asiatic lion at Gir, and the Etchmiadzin Gospels at the Matenadaran
INSERT INTO visits (user_id, place_id) VALUES (67002, 67020) RETURNING id AS cls_lion_b \gset
INSERT INTO visits (user_id, place_id) VALUES (67002, 67024) RETURNING id AS cls_gir_b \gset
INSERT INTO visit_answers (visit_id, user_id, question, answer_visit_id, made_by_answer) VALUES (:cls_lion_b, 67002, 'where', :cls_gir_b, true);
INSERT INTO visits (user_id, work_id) VALUES (67002, 67005) RETURNING id AS cls_gospels_b \gset
INSERT INTO visit_trips (visit_id, at_place_id) VALUES (:cls_gospels_b, 67004);
SELECT expect('traveller-202 what the safari traveller has seen, each where and whether captive: the lion at the orphanage captive by its kind and in the Maasai Mara wild by their mark, the leopard at Yala wild; the places ticked as themselves, never a species placed in a region',
  cls_seen(67001),
  'Atlantic puffin:Látrabjarg:false, Leopard:Yala National Park:false, Lion:Maasai Mara (class fixture):false, Lion:Nairobi Animal Orphanage:true, '
  || 'Látrabjarg:Látrabjarg:false, Nairobi Animal Orphanage:Nairobi Animal Orphanage:true, Yala National Park:Yala National Park:false');
SELECT expect('traveller-203 and the second''s: the Asiatic lion at Gir, wild; the khachkar at the museum and at Noratus; the Gospels at the Matenadaran; the puffin, where not said',
  cls_seen(67002),
  'Atlantic puffin:-:-, Etchmiadzin Gospels:Matenadaran:false, Gir National Park:Gir National Park:false, History Museum of Armenia:History Museum of Armenia:false, '
  || 'Khachkar:History Museum of Armenia:false, Khachkar:Noratus cemetery:false, Lion:Gir National Park:false, Noratus cemetery:Noratus cemetery:false');
SELECT expect_error('traveller-204 a place''s kind says whether what was seen there was captive: a mark where Gir answers is refused',
  format('UPDATE visit_answers SET captive = true WHERE visit_id = %s AND answer_visit_id = %s', :cls_lion_b, :cls_gir_b), '23514');
SELECT expect_error('traveller-205 a captive mark belongs to a "where" alone',
  format('INSERT INTO visit_answers (visit_id, user_id, question, other_place_id, choice, captive) VALUES (%s, %s, %L, %s, %L, true)', :cls_lion_b, 67002, 'which', 67023, 'original'), '23514');
UPDATE kinds SET captive = false WHERE id = 6700;
SELECT expect('traveller-206 captive is the kind''s word, read when asked: a kind that no longer says so leaves the orphanage''s lion wild',
  (SELECT c.captive::text FROM class_sightings(67001) c WHERE c.class_id = 67020 AND c.where_place_id = 67022), 'false');
ROLLBACK;
SELECT expect('traveller-207 the part leaves nothing: no place, view, kind, user or helper of its own',
  ((SELECT count(*) FROM places) - :cls_places0) || '/' || ((SELECT count(*) FROM world_views) - :cls_views0) || '/'
  || (SELECT count(*) FROM kinds WHERE id BETWEEN 6700 AND 6701) || '/' || (SELECT count(*) FROM users WHERE id IN (67001, 67002)) || '/'
  || (SELECT count(*) FROM works WHERE id = 67005) || '/' || (SELECT count(*) FROM pg_proc WHERE proname IN ('cls_place', 'cls_seen')),
  '0/0/0/0/0/0');
-- One rule of "seen" read by every map reader, where a sighting lies, what a region suggests, and who sees a map. A
-- styles map (Gandhara art, Soviet modernism, Gothic architecture with Brick Gothic under it, Gothic Revival), a hidden
-- map of city gates, and a map of three of Africa's big game scoped to wild sightings in Kenya and Tanzania. A provider's
-- mirror, release 400, read today, where the Chernobyl Exclusion Zone is closed, and a backfill of 1980 loaded from the
-- same provider, release 401, when it was not (one mirror is live at a time). Crimea is Ukraine's under the release's view and Russia's under a party's. The
-- Buddhas of Bamiyan stood until March 2001; the caves of Fuladi, in the same valley, still stand. Kinds 7400-7402 (a
-- kind's id is smallint); fixture items Q7400nn. Each settle_now stands for the commit of what it follows, and SET
-- CONSTRAINTS ... IMMEDIATE for the checks the commit runs.
SELECT count(*) AS sight_maps0 FROM maps \gset
SELECT count(*) AS sight_places0 FROM places \gset
SELECT count(*) AS sight_users0 FROM users \gset
SELECT count(*) AS sight_releases0 FROM canon_releases \gset
SELECT current_release() AS sight_release0 \gset
BEGIN;
-- this part's readers (the shared writers are in smoke.sql): a traveller's "where" answer; what nodes_seen() says of a
-- node; a map's closing line by line, with the count in the wild; a region's suggestions; a statement run in a
-- subtransaction, answering ok or its SQLSTATE
CREATE OR REPLACE FUNCTION sight_where(u int, cls int, answer int, mark boolean) RETURNS void LANGUAGE sql AS $$
  INSERT INTO visits (user_id, place_id) SELECT u, cls WHERE NOT EXISTS (SELECT 1 FROM visits WHERE user_id = u AND place_id = cls);
  INSERT INTO visit_answers (visit_id, user_id, question, answer_visit_id, made_by_answer, captive)
  SELECT v.id, u, 'where', answer, true, mark FROM visits v WHERE v.user_id = u AND v.place_id = cls $$;
CREATE OR REPLACE FUNCTION sight_seen(u int, map text, k text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT s.seen || ' seen, wild ' || coalesce(s.wild::text, '-') || ', listed ' || s.listed FROM nodes_seen(u, ARRAY[nd(map, k)]) s $$;
CREATE OR REPLACE FUNCTION sight_closing(u int, map text, day int DEFAULT NULL) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(c.level || ' ' || c.line || ' ' || c.k || ' of ' || c.n || ' (wild ' || coalesce(c.wild::text, '-') || ')', ', '
                             ORDER BY c.level, array_position(ARRAY['ordinary', 'expedition', 'closed', 'gone'], c.line)), 'none')
    FROM map_closing(u, ARRAY[mp(map)], day) c $$;
CREATE OR REPLACE FUNCTION sight_sugg(k int, cty text DEFAULT NULL, pv smallint DEFAULT NULL, u int DEFAULT NULL) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(x.line || ' ' || x.k || ': ' || x.names, ' | ' ORDER BY x.line), 'none')
    FROM (SELECT s.line, coalesce((SELECT n.key FROM map_nodes n WHERE n.id = s.node_id), t_name(s.class_id, NULL)) AS k,
                 string_agg(t_name(s.place_id, s.work_id), ', ' ORDER BY t_name(s.place_id, s.work_id) COLLATE "C") AS names
            FROM region_suggestions(k, 10, cty, pv, u) s GROUP BY s.line, s.node_id, s.class_id) x $$;
CREATE OR REPLACE FUNCTION sight_try(q text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE q;
    RAISE EXCEPTION 'undone' USING ERRCODE = 'P0004';
  EXCEPTION WHEN SQLSTATE 'P0004' THEN RETURN 'ok';
            WHEN OTHERS THEN RETURN SQLSTATE;
  END;
END $$;
INSERT INTO users (id, uuid, display_name, role) VALUES
  (74001, '00000000-0000-4000-8000-000000074001', 'traveller who saw the Buddhas of Bamiyan (fixture)', 'user'),
  (74002, '00000000-0000-4000-8000-000000074002', 'traveller on safari (fixture)', 'user'),
  (74003, '00000000-0000-4000-8000-000000074003', 'curator of the maps (fixture)', 'curator');

-- ---------------------------------------------------------------- the ground: boxes round the cases' real places
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence, url) VALUES (400, 'Sightings fixture boxes', 'land', '1', md5('1'), '2026-11-23', 'fixture', NULL);
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2)
SELECT 74000 + id, 74000 + par, nm, 400, k, CASE WHEN par IS NULL THEN 0 ELSE 1 END, g IS NULL, g, CASE WHEN g IS NULL THEN NULL ELSE geo_area_km2(g) END FROM (VALUES
  (1, NULL::int, 'Kenya', 'KEN', NULL::geometry), (11, 1, 'Narok (fixture)', 'KEN.x-narok', box(34.8, -1.55, 36.2, -0.9)),
  (12, 1, 'Nairobi (fixture)', 'KEN.x-nairobi', box(36.6, -1.45, 37.1, -1.15)),
  (2, NULL, 'Tanzania', 'TZA', NULL), (21, 2, 'Serengeti (fixture)', 'TZA.x-serengeti', box(34.0, -3.3, 35.4, -1.56)),
  (3, NULL, 'Germany', 'DEU', NULL), (31, 3, 'Schleswig-Holstein (fixture)', 'DEU.x-sh', box(9.5, 53.3, 11.4, 54.5)),
  (4, NULL, 'Afghanistan', 'AFG', NULL), (41, 4, 'Bamyan (fixture)', 'AFG.x-bamyan', box(66.5, 34.4, 68.5, 35.3)),
  (5, NULL, 'Iceland', 'ISL', NULL), (51, 5, 'Westfjords (fixture)', 'ISL.x-west', box(-24.6, 65.2, -21.0, 66.6)),
  (52, 5, 'South Iceland (fixture)', 'ISL.x-south', box(-21.0, 63.2, -13.4, 65.19)),
  (6, NULL, 'Ukraine', 'UKR', NULL), (61, 6, 'Kyiv Oblast (fixture)', 'UKR.x-kyiv', box(29.0, 49.5, 32.0, 50.95)),
  (62, 6, 'Chernobyl Exclusion Zone (fixture)', 'UKR.x-zone', box(29.6, 51.0, 30.6, 51.6)),
  (63, 6, 'Crimea (fixture)', 'UKR.x-crimea', box(32.4, 44.3, 36.7, 46.1))) v(id, par, nm, k, g);
INSERT INTO countries (key, iso_code, item, name, kind) VALUES
  ('DE', 'DE', 'Q183', 'Germany', 'iso_entry'), ('UA', 'UA', 'Q212', 'Ukraine', 'iso_entry'), ('RU', 'RU', 'Q159', 'Russia', 'iso_entry'),
  ('AF', 'AF', 'Q889', 'Afghanistan', 'iso_entry'), ('KE', 'KE', 'Q114', 'Kenya', 'iso_entry'), ('TZ', 'TZ', 'Q924', 'Tanzania', 'iso_entry'),
  ('IS', 'IS', 'Q189', 'Iceland', 'iso_entry')
ON CONFLICT DO NOTHING;
CREATE TEMP TABLE sight_gid0 (k text, c text);
INSERT INTO sight_gid0 VALUES ('DEU', 'DE'), ('UKR', 'UA'), ('AFG', 'AF'), ('KEN', 'KE'), ('TZA', 'TZ'), ('ISL', 'IS');
INSERT INTO points_of_view (key, kind, source) VALUES ('sightings-fixture', 'provider', 'sightings fixture loader');
INSERT INTO points_of_view (key, kind, party_country_id, source) VALUES ('sightings-fixture-ru', 'party', ccid('RU'), 'fixture claims');
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES
  (400, 'sightings fixture mirror', 'provisional', '2050-06-30', pov('sightings-fixture')),
  (401, 'sightings fixture backfill of 1980', 'backfill', '1980-06-30', pov('sightings-fixture'));
INSERT INTO canon_release_editions (release_id, provider_id, pin, left_out) VALUES (400, 400, md5('1'), '{}'), (401, 400, md5('1'), '{}');
INSERT INTO canon_regions (external_id) SELECT 'mirror:' || k FROM sight_gid0 ON CONFLICT (external_id) DO NOTHING;
INSERT INTO attributions (release_id, pov_id, region_id, country_id)
SELECT r, pov('sightings-fixture'), crid('mirror:' || k), ccid(c) FROM sight_gid0 CROSS JOIN (VALUES (400), (401)) v(r);
SELECT seed_bricks() >= 5;
SELECT mirror_provider(400::smallint) > 0;
SELECT derive_release(400::smallint) > 0;
SELECT mirror_provider(401::smallint) > 0;
SELECT derive_release(401::smallint) > 0;
SELECT build_canon_shapes(400::smallint) > 0;
SELECT build_canon_shapes(401::smallint) > 0;
-- Crimea under the party's view
INSERT INTO attributions (release_id, pov_id, region_id, country_id)
SELECT r, pov('sightings-fixture-ru'), crid('mirror:UKR.x-crimea'), ccid('RU') FROM (VALUES (400), (401)) v(r);
-- the Exclusion Zone, closed today (D075), was ordinary ground in 1980
UPDATE canon_region_releases SET access = 'closed', access_evidence = 'closed (fixture: the Chernobyl Exclusion Zone, entered by permit only)'
 WHERE release_id = 400 AND region_id = crid('mirror:UKR.x-zone');
SET CONSTRAINTS release_goes_live IMMEDIATE;
UPDATE canon_releases SET state = 'live' WHERE id = 401;
SELECT t_views_due() >= 0 AS views_derived \gset
SET CONSTRAINTS release_goes_live IMMEDIATE;
UPDATE canon_releases SET state = 'live' WHERE id = 400;
SELECT t_views_due() >= 0 AS views_derived \gset
-- a view: a region round Lübeck, and one region across the Serengeti and the Maasai Mara, one ecosystem on both sides
INSERT INTO world_views (name, description, kind) VALUES ('Sightings fixture view', 'regions a traveller names', 'grouping') RETURNING id AS sight_view \gset
INSERT INTO regions (world_view_id, name) VALUES (:sight_view, 'Holstein (fixture)') RETURNING id AS sight_holstein \gset
INSERT INTO regions (world_view_id, name) VALUES (:sight_view, 'Serengeti-Mara (fixture)') RETURNING id AS sight_sm \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES (:sight_holstein, 'mirror:DEU.x-sh'), (:sight_sm, 'mirror:KEN.x-narok'), (:sight_sm, 'mirror:TZA.x-serengeti');
UPDATE regions SET geom = region_ground_geom(id), geom_area_km2 = geo_area_km2(region_ground_geom(id)) WHERE world_view_id = :sight_view;
SELECT settle_now();
SELECT t_view_key(:sight_holstein) AS sight_holstein_key, t_view_key(:sight_sm) AS sight_sm_key \gset
SELECT t_canon_key('mirror:DEU') AS sight_deu, t_canon_key('mirror:DEU.x-sh') AS sight_sh, t_canon_key('mirror:AFG') AS sight_afg,
       t_canon_key('mirror:KEN') AS sight_ken, t_canon_key('mirror:TZA') AS sight_tza, t_canon_key('mirror:ISL') AS sight_isl \gset

-- ---------------------------------------------------------------- the places, the classes and the maps
INSERT INTO kinds (id, name, slug) VALUES (7400, 'Sights (fixture)', 'sights-fixture');
INSERT INTO kinds (id, name, slug, verb) VALUES (7401, 'Wildlife (fixture)', 'wildlife-fixture', 'seen');
INSERT INTO kinds (id, name, slug, captive) VALUES (7402, 'Zoos (fixture)', 'zoos-fixture', true);
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 7400), (11, 7401), (11, 7402);
SELECT t_admitted_place('Buddhas of Bamiyan', 7400, 67.8256, 34.8320, 'Q740001') AS sight_buddhas \gset
SELECT t_admitted_place('Fuladi caves', 7400, 67.7400, 34.8000, 'Q740002') AS sight_fuladi \gset
SELECT t_admitted_place('Palace of Culture Energetik, Pripyat', 7400, 30.0560, 51.4065, 'Q740003') AS sight_energetik \gset
SELECT t_admitted_place('St. Mary''s Church, Lübeck', 7400, 10.6853, 53.8679, 'Q740004') AS sight_marien \gset
SELECT t_admitted_place('Holstentor', 7400, 10.6803, 53.8664, 'Q740005') AS sight_holstentor \gset
SELECT t_admitted_place('Burgtor, Lübeck', 7400, 10.6896, 53.8735, 'Q740006') AS sight_burgtor \gset
SELECT t_admitted_place('Salzspeicher, Lübeck', 7400, 10.6790, 53.8660, 'Q740007') AS sight_salz \gset
SELECT t_admitted_place('Swallow''s Nest', 7400, 34.1283, 44.4303, 'Q740008') AS sight_nest \gset
SELECT t_admitted_place('Látrabjarg', 7400, -24.5320, 65.5030, 'Q740009') AS sight_latrabjarg \gset
SELECT t_place() AS sight_farm \gset
SELECT t_say(t_cur(:sight_farm), 'name', 'A farm by Dyrhólaey (fixture, in no kind)'), t_say(t_cur(:sight_farm), 'location', pt(-19.1300, 63.4100));
SELECT t_say(t_cur(:sight_buddhas), 'stood', NULL, NULL, '0507', '2001-03');
-- the Salzspeicher, shown hidden in Schleswig-Holstein (a curator's word)
SELECT t_say(t_cur(:sight_salz), 'hidden_in', :'sight_sh', skey => 'sight-sh');
SELECT t_class(7401, 'Atlantic puffin', 'Q740011', 'ISL') AS sight_puffin \gset
SELECT t_class(7401, 'Arctic fox', 'Q740012', 'ISL') AS sight_fox \gset
SELECT t_class(7401, 'Lion', 'Q740013', 'KEN', 'TZA') AS sight_lion \gset
SELECT t_class(7401, 'Cape buffalo', 'Q740014', 'KEN', 'TZA') AS sight_buffalo \gset
SELECT t_class(7401, 'African bush elephant', 'Q740015', 'KEN', 'TZA') AS sight_elephant \gset
-- puffins are seen at Látrabjarg, and at the farm, which no kind offers
SELECT t_say(t_cur(:sight_latrabjarg), 'part_of', :'sight_puffin', rl => 'seen_here', skey => 'sight-puffin'),
       t_say(t_cur(:sight_farm), 'part_of', :'sight_puffin', rl => 'seen_here', skey => 'sight-puffin');
INSERT INTO maps (slug, lang, drawn_as, axis, is_public) VALUES ('sight-styles', 'en', 'tree', 'years', true), ('sight-gates', 'en', 'table', 'years', false);
INSERT INTO maps (slug, lang, drawn_as, axis, is_public, scope_wild) VALUES ('sight-big-game', 'en', 'table', 'years', true, true);
INSERT INTO map_feeds (map_id, feed, subjects, asks) VALUES (mp('sight-styles'), 'P149', ARRAY['place'], false), (mp('sight-gates'), 'P31', ARRAY['place'], false),
  (mp('sight-big-game'), 'own_item', ARRAY['class'], false);
INSERT INTO map_feed_kinds (map_id, feed, kind_id) VALUES (mp('sight-big-game'), 'own_item', 7401);
INSERT INTO map_terms (map_id, vocab, term, asks, counts, single, acyclic, tree) VALUES
  (mp('sight-styles'), 'link', 'part_of', false, true, true, true, true),
  (mp('sight-styles'), 'link', 'grouped_in', false, true, true, true, false),
  (mp('sight-gates'), 'link', 'part_of', false, true, true, true, true);
CREATE TEMP TABLE sight_nodes (map text, key text, name text, vfrom text, vuntil text, goal smallint, itm text, parent text);
INSERT INTO sight_nodes VALUES
  ('sight-styles', 'x:gandhara', 'Gandhara art', '-0100', '0700', 1, NULL, NULL),
  ('sight-styles', 'x:soviet', 'Soviet modernism', '1955', '1991', 1, NULL, NULL),
  ('sight-styles', 'x:gothic', 'Gothic architecture', '1140', '1600', 1, NULL, NULL),
  ('sight-styles', 'x:brick', 'Brick Gothic', '1200', '1550', 2, NULL, 'x:gothic'),
  ('sight-styles', 'x:hanse', 'Hanseatic architecture (fixture)', '1250', '1600', NULL, NULL, NULL),
  ('sight-styles', 'x:revival', 'Gothic Revival', '1740', '1914', 1, NULL, NULL),
  ('sight-gates', 'x:gate', 'City gates (fixture)', NULL, NULL, NULL, NULL, NULL),
  ('sight-big-game', 'x:lion', 'Lion', NULL, NULL, 1, 'Q740013', NULL),
  ('sight-big-game', 'x:buffalo', 'Cape buffalo', NULL, NULL, 1, 'Q740014', NULL),
  ('sight-big-game', 'x:elephant', 'African bush elephant', NULL, NULL, 1, 'Q740015', NULL);
INSERT INTO map_nodes (map_id, key, item, valid_from, valid_until, goal) SELECT mp(map), key, itm, vfrom, vuntil, goal FROM sight_nodes;
INSERT INTO map_texts (map_id, node_id, lang, name) SELECT mp(map), nd(map, key), 'en', name FROM sight_nodes;
INSERT INTO map_edges (map_id, node_id, kind, target_id) SELECT mp(map), nd(map, key), 'part_of', nd(map, parent) FROM sight_nodes WHERE parent IS NOT NULL;
-- Brick Gothic is also grouped in the Hanseatic tradition: an edge that counts, of a kind that is not the tree
INSERT INTO map_edges (map_id, node_id, kind, target_id) VALUES (mp('sight-styles'), nd('sight-styles', 'x:brick'), 'grouped_in', nd('sight-styles', 'x:hanse'));
INSERT INTO map_scope_regions (map_id, region_key_id) VALUES (mp('sight-big-game'), :sight_ken), (mp('sight-big-game'), :sight_tza);
SELECT t_cls(t_cur(p), 'P149', (nd('sight-styles', k))::text) FROM (VALUES (:sight_buddhas, 'x:gandhara'), (:sight_fuladi, 'x:gandhara'), (:sight_energetik, 'x:soviet'),
  (:sight_marien, 'x:brick'), (:sight_holstentor, 'x:brick'), (:sight_salz, 'x:brick'), (:sight_nest, 'x:revival')) v(p, k);
SELECT t_cls(t_cur(p), 'P31', (nd('sight-gates', 'x:gate'))::text) FROM (VALUES (:sight_holstentor), (:sight_burgtor)) v(p);
SELECT settle_now();
INSERT INTO map_representatives (map_id, node_id, ord, item, source)
SELECT mp(map), nd(map, k), o, itm, 'the node''s article (fixture)' FROM (VALUES
  ('sight-styles', 'x:gandhara', 1, 'Q740001'), ('sight-styles', 'x:gandhara', 2, 'Q740002'), ('sight-styles', 'x:soviet', 1, 'Q740003'),
  ('sight-styles', 'x:gothic', 1, 'Q740004'), ('sight-styles', 'x:brick', 1, 'Q740004'), ('sight-styles', 'x:brick', 2, 'Q740005'),
  ('sight-styles', 'x:brick', 3, 'Q740007'), ('sight-styles', 'x:revival', 1, 'Q740008'),
  ('sight-gates', 'x:gate', 1, 'Q740005'), ('sight-gates', 'x:gate', 2, 'Q740006')) v(map, k, o, itm);
SET CONSTRAINTS map_representatives_counted, map_nodes_goals, map_edges_goals IMMEDIATE;
SET CONSTRAINTS map_representatives_counted, map_nodes_goals, map_edges_goals DEFERRED;
-- the first traveller saw the Buddhas in 1999, and Swallow's Nest; the safari traveller an elephant somewhere in the
-- one region across the Serengeti and the Maasai Mara, and a Cape buffalo at a camp set on the map in the Mara, both
-- marked wild
INSERT INTO visits (user_id, place_id) VALUES (74001, :sight_buddhas) RETURNING id AS sight_v_buddhas \gset
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:sight_v_buddhas, '1999-08');
INSERT INTO visits (user_id, place_id) VALUES (74001, :sight_nest);
INSERT INTO visits (user_id, region_key_id) VALUES (74002, :sight_sm_key) RETURNING id AS sight_v_sm \gset
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (74002, 'A camp by the Mara River (fixture)', pt(35.1430, -1.4900), 1000, 'map') RETURNING id AS sight_v_camp \gset
SELECT sight_where(74002, :sight_elephant, :sight_v_sm, false), sight_where(74002, :sight_buffalo, :sight_v_camp, false);
SELECT settle_now();
SELECT expect('traveller-601 the part''s ground: the 2050 mirror read today and the 1980 backfill for a day of 1980, the Exclusion Zone closed only today, Crimea Russia''s under the party''s view alone; its places offered, the Buddhas only before 2001, the farm in no kind',
  current_release() || '/' || current_release(int4range(d('1980-06-01'), d('1980-06-01'), '[]'))
  || '/' || (SELECT string_agg(release_id || ':' || access, ',' ORDER BY release_id) FROM canon_region_releases WHERE region_id = crid('mirror:UKR.x-zone') AND release_id IN (400, 401))
  || '/' || (SELECT string_agg(c.key, ',') FROM region_countries(400::smallint, crid('mirror:UKR.x-crimea'), neutral_pov()) x JOIN countries c ON c.id = x.country_id)
  || ',' || (SELECT string_agg(c.key, ',') FROM region_countries(400::smallint, crid('mirror:UKR.x-crimea'), pov('sightings-fixture-ru')) x JOIN countries c ON c.id = x.country_id)
  || '/' || (SELECT count(*) FROM places p WHERE p.id IN (:sight_fuladi, :sight_energetik, :sight_marien, :sight_holstentor, :sight_burgtor, :sight_salz, :sight_nest, :sight_latrabjarg)
                                              AND EXISTS (SELECT 1 FROM offered_subject_kinds(p.id, NULL)))
  || '/' || EXISTS (SELECT 1 FROM offered_subject_kinds(:sight_buddhas, NULL)) || ',' || EXISTS (SELECT 1 FROM offered_subject_kinds(:sight_buddhas, NULL, int4range(d('1999-08-01'), d('1999-08-01'), '[]')))
  || ',' || EXISTS (SELECT 1 FROM offered_subject_kinds(:sight_farm, NULL)),
  '400/401/400:closed,401:ordinary/UA,RU/8/false,true,false');

-- ---------------------------------------------------------------- one rule of "seen", every reader
SELECT expect('traveller-602 who saw the Buddhas of Bamiyan in 1999 has seen Gandhara art, as a node''s count, a slice of Afghanistan (the caves of Fuladi still stand there) and the map''s closing all read it; nothing on a map of buildings is "in the wild"',
  sight_seen(74001, 'sight-styles', 'x:gandhara') || ' / ' || t_slice(74001, 'sight-styles', :sight_afg) || ' / ' || sight_closing(74001, 'sight-styles'),
  '1 seen, wild -, listed true / 1: 1, 1 anywhere, 1 here / 1 ordinary 2 of 3 (wild -), 1 closed 0 of 1 (wild -), 2 ordinary 0 of 1 (wild -)');
SELECT expect('traveller-603 a day of 1980 reads the release of 1980: Soviet modernism, its one building in the Exclusion Zone, stood on ordinary ground then',
  sight_closing(74001, 'sight-styles', d('1980-06-01')), '1 ordinary 2 of 4 (wild -), 2 ordinary 0 of 1 (wild -)');
SELECT expect('traveller-950 today has one release, the mirror, though the backfill of 1980 is live: the map, a day of today and the map''s closing for today read it, the backfill does not speak for today, and days reaching back to 1980 read the backfill of the year they reach',
  (current_release() = current_release(int4range(today_day(), today_day(), '[]')))::text
  || '/' || current_release(int4range(d('1980-06-01'), today_day() + 1))
  || '/' || (release_days(401::smallint) @> today_day())
  || '/' || (sight_closing(74001, 'sight-styles') = sight_closing(74001, 'sight-styles', today_day()))::text,
  'true/401/false/true');

-- ---------------------------------------------------------------- where a sighting lies
SELECT expect('traveller-604 a sighting answered by one region across the Serengeti and the Maasai Mara lies within Kenya and Tanzania together, and a buffalo at a camp set on the map in the Mara within Kenya: both count on the map scoped to wild sightings there, each in the wild',
  sight_closing(74002, 'sight-big-game') || ' / ' || sight_seen(74002, 'sight-big-game', 'x:elephant'), '1 ordinary 2 of 3 (wild 2) / 1 seen, wild 1, listed true');
SELECT expect('traveller-605 seen here: the buffalo in Kenya, the elephant in neither half, since nothing says which side; in the region across both, both',
  t_slice(74002, 'sight-big-game', :sight_ken) || ' / ' || t_slice(74002, 'sight-big-game', :sight_tza)
  || ' / ' || (SELECT count(*) FILTER (WHERE here) || ' of ' || count(*) FROM map_seen(74002, ARRAY[mp('sight-big-game')], :sight_sm_key)),
  '1: 3, 2 anywhere, 1 here / 1: 3, 2 anywhere, 0 here / 2 of 2');
-- the camp's pin moved south across the border to Lobo, in the northern Serengeti, as a mobile camp follows the herds:
-- the buffalo seen there, one answer back from the pin, is here in Tanzania and no more in Kenya, derived in place
SAVEPOINT sight_camp_moved;
UPDATE visits SET own_point_name = 'A camp at Lobo, the northern Serengeti (fixture)', own_point_location = pt(34.9800, -2.0300) WHERE id = :sight_v_camp;
SELECT expect('traveller-470 a pin a sighting was seen at, moved across a border, moves the sighting: the buffalo at the camp moved from the Mara to Lobo is here in Tanzania, no more in Kenya, and its stored ground is what a derivation from scratch gives',
  t_slice(74002, 'sight-big-game', :sight_ken) || ' / ' || t_slice(74002, 'sight-big-game', :sight_tza)
  || ' / ' || (SELECT count(*) FROM traveller_drift(74002) d WHERE d.family IN ('seen', 'seen_ground')),
  '1: 3, 2 anywhere, 0 here / 1: 3, 2 anywhere, 1 here / 0');
ROLLBACK TO SAVEPOINT sight_camp_moved;
-- the region across the Serengeti and the Maasai Mara answered from both sides, a pin in the Mara and one at Lobo: the
-- elephant seen somewhere in it, with no side of its own, asks its side on both leaves; the Lobo pin moved north into the
-- Mara leaves the region on one side, and the elephant asks no more, two answers back from the pin
SAVEPOINT sight_sides_moved;
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (74002, 'The Mara side (fixture)', pt(35.1430, -1.4900), 1000, 'map') RETURNING id AS sight_side_ke \gset
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (74002, 'The Lobo side (fixture)', pt(34.9800, -2.0300), 1000, 'map') RETURNING id AS sight_side_tz \gset
INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question)
VALUES (:sight_v_sm, :sight_side_ke, 74002, 'side'), (:sight_v_sm, :sight_side_tz, 74002, 'side');
SELECT id AS sight_v_elephant FROM visits WHERE user_id = 74002 AND place_id = :sight_elephant \gset
SELECT count(*) AS sight_el_torn FROM traveller_basis(74002) t JOIN traveller_ground g ON g.user_id = t.user_id
 WHERE g.visit_id = :sight_v_elephant AND g.state = 'several' \gset
UPDATE visits SET own_point_name = 'The Mara side, further north (fixture)', own_point_location = pt(35.1500, -1.4500) WHERE id = :sight_side_tz;
SELECT expect('traveller-471 a pin answering the side of the region an elephant was seen in, moved to the other side''s leaf: the elephant, two answers back from the pin, asks its side while the sides lie on two leaves and no more once both lie in the Mara, its stored ground as a derivation from scratch gives',
  (:sight_el_torn > 0) || '/' || (SELECT count(*) FROM traveller_basis(74002) t JOIN traveller_ground g ON g.user_id = t.user_id
                                   WHERE g.visit_id = :sight_v_elephant AND g.state = 'several')
  || '/' || (SELECT count(*) FROM traveller_drift(74002)), 'true/0/0');
ROLLBACK TO SAVEPOINT sight_sides_moved;

-- ---------------------------------------------------------------- a region named as a count names it
SELECT expect('traveller-606 a country under a point of view has its slice: Kenya''s as its key''s; Ukraine under the release''s view holds Soviet modernism and Swallow''s Nest''s Gothic Revival, Russia under the party''s view the Revival, Ukraine under it Soviet modernism alone',
  t_slice(74002, 'sight-big-game', NULL, 'KE') || ' / ' || t_slice(74001, 'sight-styles', NULL, 'UA')
  || ' / ' || t_slice(74001, 'sight-styles', NULL, 'RU', pov('sightings-fixture-ru')) || ' / ' || t_slice(74001, 'sight-styles', NULL, 'UA', pov('sightings-fixture-ru')),
  '1: 3, 2 anywhere, 1 here / 1: 2, 1 anywhere, 1 here / 1: 1, 1 anywhere, 1 here / 1: 1, 0 anywhere, 0 here');
SELECT expect('traveller-607 and its suggestions: Crimea''s Swallow''s Nest under Russia''s view, the canon''s Germany as the view''s Holstein, Gothic architecture first and Brick Gothic with what it did not take; the Salzspeicher, hidden in the canon''s Schleswig-Holstein, under neither',
  sight_sugg(NULL, 'RU', pov('sightings-fixture-ru')) || ' / ' || sight_sugg(:sight_deu) || ' / ' || sight_sugg(:sight_holstein_key),
  '1 x:revival: Swallow''s Nest / 1 x:gothic: St. Mary''s Church, Lübeck | 2 x:brick: Holstentor / 1 x:gothic: St. Mary''s Church, Lübeck | 2 x:brick: Holstentor');
SELECT expect('traveller-608 a place hidden in a canon region is out of it under every key: the Salzspeicher is in no list of the canon''s Schleswig-Holstein, of its Germany or of the view''s Holstein, which holds no other region it is placed in, and still on Brick Gothic''s',
  EXISTS (SELECT 1 FROM key_places(:sight_sh) k WHERE k.place_id = :sight_salz) || '/' || EXISTS (SELECT 1 FROM key_places(:sight_deu) k WHERE k.place_id = :sight_salz)
  || '/' || EXISTS (SELECT 1 FROM key_places(:sight_holstein_key) k WHERE k.place_id = :sight_salz)
  || '/' || EXISTS (SELECT 1 FROM node_lists(ARRAY[nd('sight-styles', 'x:brick')], NULL, ARRAY[:sight_salz])),
  'false/false/false/true');
-- the Mara River's stretch across the border, shown in Kenya and hidden in the Serengeti by a curator's word, as Victoria
-- Falls is shown in Zambia and hidden in Zimbabwe; a view's region over the Serengeti alone
SAVEPOINT sight_mara;
SELECT t_admitted_place('Mara River crossing (fixture)', 7400, 35.0000, -1.5000, 'Q7800001') AS sight_mara \gset
SELECT t_say(t_cur(:sight_mara), 'shape', 'area'), t_say(t_cur(:sight_mara), 'outline', ST_AsText(box(34.95, -1.75, 35.05, -1.35))),
       t_say(t_cur(:sight_mara), 'hidden_in', t_canon_key('mirror:TZA.x-serengeti')::text, skey => 'sight-mara');
INSERT INTO regions (world_view_id, name) VALUES (:sight_view, 'Serengeti (fixture)') RETURNING id AS sight_tz_only \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES (:sight_tz_only, 'mirror:TZA.x-serengeti');
SELECT settle_now();
SELECT expect('traveller-951 a place hidden in a canon region leaves a view''s region that holds no other region it is placed in, and stays in one that holds a region it is shown in: the Mara River crossing, on both banks and hidden in the Serengeti, is out of the view''s Serengeti and in its Serengeti-Mara, out of the canon''s Tanzania and in its Kenya',
  (SELECT string_agg(cr.external_id, ',' ORDER BY cr.external_id) FROM place_canon pc JOIN canon_regions cr ON cr.id = pc.region_id
    WHERE pc.place_id = :sight_mara AND pc.release_id = current_release() AND pc.by_ground)
  || '/' || EXISTS (SELECT 1 FROM key_places(:sight_sm_key) k WHERE k.place_id = :sight_mara)
  || ',' || EXISTS (SELECT 1 FROM key_places(t_view_key(:sight_tz_only)) k WHERE k.place_id = :sight_mara)
  || '/' || EXISTS (SELECT 1 FROM key_places(:sight_tza) k WHERE k.place_id = :sight_mara)
  || ',' || EXISTS (SELECT 1 FROM key_places(:sight_ken) k WHERE k.place_id = :sight_mara),
  'mirror:KEN.x-narok,mirror:TZA.x-serengeti/true,false/false,true');
ROLLBACK TO SAVEPOINT sight_mara;

-- ---------------------------------------------------------------- a class placed in a region
SELECT expect('traveller-609 Iceland suggests the puffin, with Látrabjarg, where one is seen, and the Arctic fox, placed there with no spot: each placement one representative; the farm no kind offers is on no line',
  sight_sugg(:sight_isl), '1 Atlantic puffin: Atlantic puffin, Látrabjarg | 2 Arctic fox: Arctic fox');
SELECT expect('traveller-610 the puffin''s card lists the places a reader is offered: Látrabjarg, never the farm',
  (SELECT string_agg(p.name, ', ' ORDER BY p.name COLLATE "C") FROM where_to_see(:sight_puffin) w JOIN places p ON p.id = w.place_id), 'Látrabjarg');
-- a class's share of its places standing here counts only the places a reader is offered: the common eider, placed in
-- Iceland and seen on Æðey, its down-farming island in the Westfjords, stands here as wholly as the puffin, whose farm
-- by Dyrhólaey no kind offers; the two rank by their order alone, the puffin first
SAVEPOINT sight_eider;
SELECT t_class(7401, 'Common eider', 'Q740020', 'ISL') AS sight_eider \gset
SELECT t_admitted_place('Æðey', 7400, -22.6700, 66.0900, 'Q740021') AS sight_aedey \gset
SELECT t_say(t_cur(:sight_aedey), 'part_of', :'sight_eider', rl => 'seen_here', skey => 'sight-eider');
SELECT settle_now();
SELECT expect('traveller-979 a place no kind offers is no part of a class''s share here: the puffin, its farm aside, stands in Iceland as wholly as the common eider on Æðey, and keeps its place above it',
  sight_sugg(:sight_isl), '1 Atlantic puffin: Atlantic puffin, Látrabjarg | 2 Common eider: Common eider, Æðey | 3 Arctic fox: Arctic fox');
ROLLBACK TO SAVEPOINT sight_eider;

-- ---------------------------------------------------------------- who sees a map
SELECT expect('traveller-611 a hidden map is its curators'' alone: the Holstentor''s badges and maps, and Germany''s suggestions, for a visitor and for a curator',
  sight_badges_v || ' / ' || sight_badges_c || ' / ' || (SELECT count(DISTINCT map_id) FROM subject_nodes(:sight_holstentor, NULL, '{en}')) || ','
  || (SELECT count(DISTINCT map_id) FROM subject_nodes(:sight_holstentor, NULL, '{en}', 74003)) || ' / ' || sight_sugg(:sight_deu, NULL, NULL, 74003),
  'Brick Gothic: Gothic architecture > Brick Gothic / Brick Gothic: Gothic architecture > Brick Gothic | City gates (fixture): City gates (fixture) / 1,2 / 1 x:gothic: St. Mary''s Church, Lübeck | 2 x:brick: Holstentor | 3 x:gate: Burgtor, Lübeck')
  FROM (SELECT (SELECT string_agg(x.name || ': ' || x.path, ' | ' ORDER BY x.name COLLATE "C") FROM subject_badges(:sight_holstentor, NULL, '{en}') x) AS sight_badges_v,
               (SELECT string_agg(x.name || ': ' || x.path, ' | ' ORDER BY x.name COLLATE "C") FROM subject_badges(:sight_holstentor, NULL, '{en}', 74003) x) AS sight_badges_c) b;

-- ---------------------------------------------------------------- the goals' levels and a merged node
SELECT expect_error('traveller-612 the tree kind switched re-checks the goals: the Hanseatic grouping made the tree leaves Brick Gothic, an enthusiast''s goal, under no goal, and is refused at the commit',
  format('UPDATE map_terms SET tree = false WHERE map_id = %1$s AND term = %2$L; UPDATE map_terms SET tree = true WHERE map_id = %1$s AND term = %3$L; SET CONSTRAINTS map_edges_goals IMMEDIATE',
         mp('sight-styles'), 'part_of', 'grouped_in'), '23514');
INSERT INTO map_nodes (map_id, key) VALUES (mp('sight-styles'), 'x:brick-alias');
UPDATE map_nodes SET merged_into_id = nd('sight-styles', 'x:brick') WHERE id = nd('sight-styles', 'x:brick-alias');
SELECT expect('traveller-613 a merged node is read as its survivor: its page lists Brick Gothic''s representatives and its count Brick Gothic''s',
  (SELECT string_agg(r.ord || ' ' || t_name(r.place_id, r.work_id), ', ' ORDER BY r.ord) FROM node_representatives(nd('sight-styles', 'x:brick-alias')) r)
  || ' / ' || sight_seen(74001, 'sight-styles', 'x:brick-alias'),
  '1 St. Mary''s Church, Lübeck, 2 Holstentor, 3 Salzspeicher, Lübeck / 0 seen, wild -, listed true');

-- ---------------------------------------------------------------- a node and its representatives in one transaction
SELECT expect('traveller-614 a map''s import writes a node, the statement placing a subject there and the node''s representative in one transaction, the representative named first: it is counted at the commit; one its node never lists is refused there',
  sight_try(format('INSERT INTO map_nodes (map_id, key, valid_from, valid_until) VALUES (%1$s, %2$L, %3$L, %4$L); '
                   'INSERT INTO map_representatives (map_id, node_id, ord, item, source) VALUES (%1$s, nd(%5$L, %2$L), 1, %6$L, %7$L); '
                   'SELECT t_cls(t_cur(%8$s), %9$L, (nd(%5$L, %2$L))::text); SET CONSTRAINTS settle_at_commit, map_representatives_counted IMMEDIATE',
                   mp('sight-styles'), 'x:brick-renaissance', '1520', '1650', 'sight-styles', 'Q740007', 'fixture', :sight_salz, 'P149'))
  || ' / ' ||
  sight_try(format('INSERT INTO map_nodes (map_id, key, valid_from, valid_until) VALUES (%1$s, %2$L, %3$L, %4$L); '
                   'INSERT INTO map_representatives (map_id, node_id, ord, item, source) VALUES (%1$s, nd(%5$L, %2$L), 1, %6$L, %7$L); '
                   'SET CONSTRAINTS settle_at_commit, map_representatives_counted IMMEDIATE',
                   mp('sight-styles'), 'x:brick-renaissance', '1520', '1650', 'sight-styles', 'Q740007', 'fixture')),
  'ok / 23514');
SELECT expect('traveller-970 the commit asks the entries as they stand: the Holstentor''s entry under Gothic architecture moved down the list and rewritten as Swallow''s Nest is refused there; Swallow''s Nest written and taken back before it is no refusal; and the application''s role takes no entry out of the check',
  sight_try(format('INSERT INTO map_representatives (map_id, node_id, ord, item, source) VALUES (%1$s, %2$s, 9, %3$L, %5$L); '
                   'UPDATE map_representatives SET ord = 10, item = %4$L WHERE node_id = %2$s AND ord = 9; '
                   'SET CONSTRAINTS settle_at_commit, map_representatives_counted IMMEDIATE',
                   mp('sight-styles'), nd('sight-styles', 'x:gothic'), 'Q740005', 'Q740008', 'fixture'))
  || ' / ' ||
  sight_try(format('INSERT INTO map_representatives (map_id, node_id, ord, item, source) VALUES (%1$s, %2$s, 9, %3$L, %4$L); '
                   'DELETE FROM map_representatives WHERE node_id = %2$s AND ord = 9; '
                   'SET CONSTRAINTS settle_at_commit, map_representatives_counted IMMEDIATE',
                   mp('sight-styles'), nd('sight-styles', 'x:brick'), 'Q740008', 'fixture'))
  || ' / ' || has_table_privilege('tyr_app', 'dirty_representatives', 'INSERT, UPDATE, DELETE'),
  '23514 / ok / false');

-- ---------------------------------------------------------------- an entry naming what the catalogue does not offer
SELECT expect('traveller-975 an entry naming a subject the catalogue does not offer is no refusal at the commit, a curator''s coverage finding: Gothic architecture naming an item no place carries yet, and naming the farm by Dyrhólaey, which no kind offers',
  sight_try(format('INSERT INTO map_representatives (map_id, node_id, ord, item, source) VALUES (%1$s, %2$s, 9, %3$L, %4$L); '
                   'SET CONSTRAINTS settle_at_commit, map_representatives_counted IMMEDIATE',
                   mp('sight-styles'), nd('sight-styles', 'x:gothic'), 'Q740099', 'fixture'))
  || ' / ' ||
  sight_try(format('INSERT INTO map_representatives (map_id, node_id, ord, place_id, source) VALUES (%1$s, %2$s, 9, %3$s, %4$L); '
                   'SET CONSTRAINTS settle_at_commit, map_representatives_counted IMMEDIATE',
                   mp('sight-styles'), nd('sight-styles', 'x:gothic'), :sight_farm, 'fixture')),
  'ok / ok');

-- ---------------------------------------------------------------- one reader of a node's list, one chain from a key to the canon
SELECT expect('traveller-615 the chain from a key to the canon has two readers, a key''s list and its ground: of the key and node readers only key_places() and key_ground() read key_canon()',
  (SELECT string_agg(proname, ',' ORDER BY proname) FROM pg_proc WHERE proname IN ('key_places', 'key_ground', 'grounds_within', 'node_countries', 'node_lists', 'settle_nodes') AND prosrc LIKE '%key_canon(%'),
  'key_ground,key_places');
ROLLBACK;
SELECT expect('traveller-616 the part leaves nothing: no map, place, user or release of its own, the live release as it was, no fixture provider, kind or helper',
  ((SELECT count(*) FROM maps) - :sight_maps0) || '/' || ((SELECT count(*) FROM places) - :sight_places0) || '/' || ((SELECT count(*) FROM users) - :sight_users0) || '/'
  || ((SELECT count(*) FROM canon_releases) - :sight_releases0) || '/' || (current_release() = :sight_release0)::text || '/'
  || (SELECT count(*) FROM division_providers WHERE id = 400) || '/' || (SELECT count(*) FROM kinds WHERE id BETWEEN 7400 AND 7402) || '/'
  || (SELECT count(*) FROM pg_proc WHERE proname LIKE 'sight\_%'),
  '0/0/0/0/true/0/0/0');

-- ---------------------------------------------------------------- a traveller's report marks nothing and reaches no other traveller
-- A traveller reports on a place they ticked, Látrabjarg (fixture point), that nothing could be seen there: the
-- identifier and the record of the reports on it and the version are written in their transaction, and the version
-- waits for a curator, which nothing settle derives reads until then: the report marks nothing, no place is dirty in
-- its transaction, its commit settles nothing and marks no holder of the place, and the queue asks a curator
BEGIN;
INSERT INTO users (id, uuid, display_name, role) VALUES
  (95020, '00000000-0000-4000-8000-000000095020', 'traveller who reports on a place (fixture)', 'user'),
  (95021, '00000000-0000-4000-8000-000000095021', 'traveller who ticked the place too (fixture)', 'user');
SELECT t_place(95030) AS rp_p \gset
SELECT t_record(12, 'Q950300001', :rp_p) AS rp_rec \gset
SELECT t_say(:rp_rec, 'name', 'Látrabjarg (fixture)'), t_say(:rp_rec, 'location', pt(-24.5297, 65.5028)), t_say(t_cur(:rp_p), 'admission', 'admitted', 6);
SELECT settle_now(), t_open_due() >= 0;
INSERT INTO visits (user_id, place_id) VALUES (95020, :rp_p);
INSERT INTO visits (user_id, place_id) VALUES (95021, :rp_p);
SELECT ctid::text AS rp_g0 FROM traveller_state WHERE user_id = 95020 \gset
SELECT ctid::text AS rp_g1 FROM traveller_state WHERE user_id = 95021 \gset
WITH n AS (INSERT INTO identifiers (scheme, value, place_id)
           SELECT 'tyr', :'rp_p', :rp_p WHERE NOT EXISTS (SELECT 1 FROM identifiers i WHERE i.scheme = 'tyr' AND i.value = :'rp_p' AND i.role = 'identifies')
           RETURNING id)
SELECT coalesce((SELECT n.id FROM n), (SELECT i.id FROM identifiers i WHERE i.scheme = 'tyr' AND i.value = :'rp_p' AND i.role = 'identifies')) AS rp_iid \gset
INSERT INTO records (source_id, scheme, identifier_id, place_id) VALUES (15, 'tyr', :rp_iid, :rp_p) RETURNING id AS rp_trec \gset
INSERT INTO claims (record_id, field, statement_key) VALUES (:rp_trec, 'visible', '') RETURNING id AS rp_claim \gset
INSERT INTO claim_versions (claim_id, value_code, asserted_by) VALUES (:rp_claim, 'nothing', 95020) RETURNING status AS rp_status, id AS rp_v \gset
SELECT expect('traveller-440 a traveller''s report on a place they ticked waits for a curator and marks nothing at its statements: no place dirty in its transaction, the rows read the same',
  :'rp_status' || '/' || (SELECT count(*) FROM dirty_places WHERE txid = pg_current_xact_id()) || '/'
  || (SELECT (g.ctid::text = :'rp_g0')::text FROM traveller_state g WHERE g.user_id = 95020) || '/' || (SELECT (g.ctid::text = :'rp_g1')::text FROM traveller_state g WHERE g.user_id = 95021),
  'proposed/0/true/true');
SELECT settle_now();
SELECT count(*) AS rp_marked FROM traveller_marks m WHERE m.user_id IN (95020, 95021) \gset
SELECT t_settle_travellers(100000) >= 0 AS rp_pass \gset
SELECT expect('traveller-441 nor at the commit: no holder of the place is marked, the queue asks a curator about the report, and both travellers stay in step',
  :rp_marked || '/' || (SELECT string_agg(q.ask, ',') FROM queue q WHERE q.version_id = :rp_v) || '/'
  || (SELECT count(*) FROM traveller_drift(95020)) || '/' || (SELECT count(*) FROM traveller_drift(95021)),
  '0/proposal/0/0');
ROLLBACK;
SELECT expect('traveller-442 the report''s cases leave nothing behind: no fixture traveller, place, record or mark',
  (SELECT count(*) FROM users WHERE id IN (95020, 95021)) || '/' || (SELECT count(*) FROM places WHERE id = 95030)
  || '/' || (SELECT count(*) FROM records WHERE place_id = 95030) || '/' || (SELECT count(*) FROM traveller_marks WHERE user_id IN (95020, 95021)),
  '0/0/0/0');

-- A tick on a place handed over to a work reads as the work's while no source's record of the place is left: the
-- Perseus with the Head of Medusa (fixture), ticked as a place and handed over as a work, is reported on by its
-- traveller; the report's record is no source's, so the tick stays the work's, and the stored rows, which the report
-- did not mark, stay in step
BEGIN;
INSERT INTO users (id, uuid, display_name, role) VALUES (95025, '00000000-0000-4000-8000-000000095025', 'traveller who reports on a handed-over place (fixture)', 'user');
SELECT t_place(95035) AS hv_p, t_work(95036) AS hv_w \gset
SELECT t_record(3, 'Q950350001', :hv_p) AS hv_rec \gset
SELECT t_say(:hv_rec, 'name', 'Perseus with the Head of Medusa (fixture)'), t_say(:hv_rec, 'location', pt(11.2556, 43.7692));
SELECT settle_now();
SELECT t_arrive(:hv_rec, 'accepted');
SELECT settle_now();
INSERT INTO visits (user_id, place_id) VALUES (95025, :hv_p);
INSERT INTO identifier_moves (identifier_id, from_place_id, to_work_id, cause, moved_by)
SELECT identifier_id, :hv_p, :hv_w, 'hand_over', 1 FROM records WHERE id = :hv_rec;
SELECT settle_now();
SELECT t_settle_travellers(100000) >= 0 AS hv_pass0 \gset
SELECT (SELECT (t.place_id IS NULL AND t.work_id = :hv_w)::text FROM traveller_ticks t WHERE t.user_id = 95025) AS hv_before \gset
WITH n AS (INSERT INTO identifiers (scheme, value, place_id)
           SELECT 'tyr', :'hv_p', :hv_p WHERE NOT EXISTS (SELECT 1 FROM identifiers i WHERE i.scheme = 'tyr' AND i.value = :'hv_p' AND i.role = 'identifies')
           RETURNING id)
SELECT coalesce((SELECT n.id FROM n), (SELECT i.id FROM identifiers i WHERE i.scheme = 'tyr' AND i.value = :'hv_p' AND i.role = 'identifies')) AS hv_iid \gset
INSERT INTO records (source_id, scheme, identifier_id, place_id) VALUES (15, 'tyr', :hv_iid, :hv_p) RETURNING id AS hv_trec \gset
INSERT INTO claims (record_id, field, statement_key) VALUES (:hv_trec, 'visible', '') RETURNING id AS hv_claim \gset
INSERT INTO claim_versions (claim_id, value_code, asserted_by) VALUES (:hv_claim, 'nothing', 95025);
SELECT settle_now();
SELECT t_settle_travellers(100000) >= 0 AS hv_pass1 \gset
SELECT expect('traveller-212 a traveller''s report on a place handed over to a work keeps no place a place: the tick stays a sighting of the work before and after it, and the stored rows stay in step',
  :'hv_before' || '/' || (SELECT (t.place_id IS NULL AND t.work_id = :hv_w)::text FROM traveller_ticks t WHERE t.user_id = 95025)
  || '/' || (SELECT count(*) FROM traveller_drift(95025)),
  'true/true/0');
ROLLBACK;

-- ---------------------------------------------------------------- a traveller's report waits on no background work
-- A traveller at Reynisfjara (fixture point, committed) reports that the beach was closed while a run's batch holds the
-- place's row (its settle, FOR NO KEY UPDATE) and a views' derivation holds the placement alone: the report commits
-- within a second, waiting on neither, since it settles nothing; a curator's acceptance then settles it as any
-- accepted version does, the value shown and the place's holders marked for the pass.
SELECT NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'dblink') AS rh_dblink_new \gset
CREATE SCHEMA IF NOT EXISTS rh_dblink;
CREATE EXTENSION IF NOT EXISTS dblink SCHEMA rh_dblink;
SELECT current_setting('search_path') AS rh_path \gset
SELECT set_config('search_path', :'rh_path' || ', ' || (SELECT extnamespace::regnamespace::text FROM pg_extension WHERE extname = 'dblink'), false) IS NOT NULL;
-- test-only: a session of this database named for its connection, on the suite's day
CREATE OR REPLACE FUNCTION rh_open(conn text, day text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM dblink_connect(conn, format('dbname=%s user=%s application_name=%s', current_database(), session_user, conn));
  RETURN dblink_exec(conn, format('SET tyr.today = %L', day));
END $$;
-- test-only: the end of the statements sent on a connection (waited for up to 60 s): ok, or the first line of an error
CREATE OR REPLACE FUNCTION rh_end(conn text) RETURNS text LANGUAGE plpgsql AS $$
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
-- test-only: a traveller's report that nothing is to be seen at a place they ticked, as the application writes it: the
-- place's own key, the record of the travellers' reports on it, its statement and the version
CREATE OR REPLACE FUNCTION rh_report(p int, u int) RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  iid int;
  rid int;
  cid int;
  vid int;
BEGIN
  SELECT i.id INTO iid FROM identifiers i WHERE i.scheme = 'tyr' AND i.value = p::text AND i.role = 'identifies';
  IF iid IS NULL THEN
    INSERT INTO identifiers (scheme, value, place_id) VALUES ('tyr', p::text, p) RETURNING id INTO iid;
  END IF;
  INSERT INTO records (source_id, scheme, identifier_id, place_id) VALUES (15, 'tyr', iid, p) RETURNING id INTO rid;
  INSERT INTO claims (record_id, field, statement_key) VALUES (rid, 'visible', '') RETURNING id INTO cid;
  INSERT INTO claim_versions (claim_id, value_code, asserted_by) VALUES (cid, 'nothing', u) RETURNING id INTO vid;
  RETURN vid;
END $$;
SELECT count(*) AS rh_places0 FROM places \gset
BEGIN;
INSERT INTO users (id, uuid, display_name, role) VALUES
  (95040, '00000000-0000-4000-8000-000000095040', 'traveller who reports a closed beach (fixture)', 'user'),
  (95041, '00000000-0000-4000-8000-000000095041', 'traveller who ticked the beach too (fixture)', 'user');
SELECT t_place(95045) AS rh_p \gset
SELECT t_record(12, 'Q950450001', :rh_p) AS rh_rec \gset
SELECT t_say(:rh_rec, 'name', 'Reynisfjara (fixture)'), t_say(:rh_rec, 'location', pt(-19.0430, 63.4044)), t_say(t_cur(:rh_p), 'admission', 'admitted', 6);
INSERT INTO visits (user_id, place_id) VALUES (95040, :rh_p), (95041, :rh_p);
COMMIT;
SELECT t_settle_travellers(100000) >= 0 AS rh_pass0 \gset
SELECT coalesce(max(id), 0) AS rh_m0 FROM traveller_marks \gset
SELECT rh_open('rh_run', :'today'), rh_open('rh_views', :'today'), rh_open('rh_trav', :'today');
SELECT dblink_exec('rh_run', 'BEGIN');
SELECT dblink_exec('rh_run', format('DO $d$ BEGIN PERFORM 1 FROM places WHERE id = %s FOR NO KEY UPDATE; END $d$', :rh_p));
SELECT dblink_exec('rh_views', 'BEGIN');
SELECT dblink_exec('rh_views', 'DO $d$ BEGIN PERFORM pg_advisory_xact_lock(lock_space(''placement'')); END $d$');
SELECT dblink_exec('rh_trav', 'SET lock_timeout = ''1s''');
SELECT dblink_send_query('rh_trav', format('BEGIN; SELECT rh_report(%s, 95040); COMMIT', :rh_p));
SELECT rh_end('rh_trav') AS rh_report \gset
SELECT v.id AS rh_v, v.status AS rh_status FROM claim_versions v JOIN claims c ON c.id = v.claim_id JOIN records r ON r.id = c.record_id
 WHERE r.source_id = 15 AND r.place_id = :rh_p AND c.field = 'visible' \gset
SELECT expect('traveller-208 a traveller''s report commits within a second while a run''s batch holds the place''s row and a views'' derivation holds the placement: it waits on neither, marks no holder, and waits for a curator',
  :'rh_report' || '/' || :'rh_status' || '/' || (SELECT string_agg(q.ask, ',') FROM queue q WHERE q.version_id = :rh_v) || '/'
  || (SELECT count(*) FROM traveller_marks m WHERE m.id > :rh_m0 AND m.user_id IN (95040, 95041)),
  'ok/proposed/proposal/0');
SELECT dblink_exec('rh_run', 'ROLLBACK'), dblink_exec('rh_views', 'ROLLBACK');
SELECT dblink_disconnect('rh_run'), dblink_disconnect('rh_views'), dblink_disconnect('rh_trav');
SELECT t_answer(:rh_v, 'accepted');
SELECT expect('traveller-209 a curator''s acceptance settles the report as any accepted version: Reynisfjara shows nothing to see, and both of its travellers are marked for the pass',
  (SELECT string_agg(s.value_code, ',') FROM shown_claims s WHERE s.place_id = :rh_p AND s.field = 'visible') || '/'
  || (SELECT count(DISTINCT m.user_id) FROM traveller_marks m WHERE m.id > :rh_m0 AND m.user_id IN (95040, 95041)),
  'nothing/2');
SELECT t_settle_travellers(100000) >= 0 AS rh_pass1 \gset
-- the part's travellers, sessions and helpers go with it; its place stays, as every committed place does (a statement
-- is never deleted), offered in no kind once its admission is taken back
SELECT count(t_retract(v.id)) FROM claim_versions v JOIN claims c ON c.id = v.claim_id
 WHERE c.record_id = t_cur(:rh_p) AND c.field = 'admission' AND v.status = 'accepted' AND v.retracted_at IS NULL;
DELETE FROM users WHERE id IN (95040, 95041);
DROP FUNCTION rh_open(text, text), rh_end(text), rh_report(int, int);
SELECT dblink_get_connections() IS NULL AS rh_closed \gset
SELECT set_config('search_path', :'rh_path', false) IS NOT NULL;
\if :rh_dblink_new
DROP EXTENSION dblink;
\endif
DROP SCHEMA IF EXISTS rh_dblink;
SELECT expect('traveller-211 the report''s committed part leaves no traveller, mark, session or helper, and its place, which stays, is offered in no kind',
  (SELECT count(*) FROM users WHERE id IN (95040, 95041)) || '/' || (SELECT count(*) FROM traveller_marks WHERE user_id IN (95040, 95041)) || '/'
  || :'rh_closed' || '/' || (SELECT count(*) FROM pg_proc WHERE proname IN ('rh_open', 'rh_end', 'rh_report')) || '/' || ((SELECT count(*) FROM places) - :rh_places0) || '/'
  || (SELECT count(*) FROM memberships WHERE place_id = :rh_p AND offered_days @> today_day()),
  '0/0/t/0/1/0');

-- ---------------------------------------------------------------- a run's places nobody holds ask nothing of a traveller
-- A run restates three places, Látrabjarg, Dyrhólaey and Reynisfjara (fixture points), of which one traveller ticked
-- the last alone: what a traveller's state reads is read for that place and no other, before the commit's settle and
-- after it, so a batch of places nobody holds (a run's first) marks no one: only the holder of the ticked place is marked
BEGIN;
INSERT INTO users (id, uuid, display_name, role) VALUES (95022, '00000000-0000-4000-8000-000000095022', 'traveller who ticked one of three places (fixture)', 'user');
SELECT t_place(95031) AS hp_a, t_place(95032) AS hp_b, t_place(95033) AS hp_c \gset
SELECT t_record(12, 'Q950310001', :hp_a) AS hp_ra, t_record(12, 'Q950320001', :hp_b) AS hp_rb, t_record(12, 'Q950330001', :hp_c) AS hp_rc \gset
SELECT t_say(:hp_ra, 'name', 'Látrabjarg (fixture)'), t_say(:hp_rb, 'name', 'Dyrhólaey (fixture)'), t_say(:hp_rc, 'name', 'Reynisfjara (fixture)');
SELECT settle_now();
INSERT INTO visits (user_id, place_id) VALUES (95022, :hp_c);
SELECT coalesce(max(id), 0) AS hp_m0 FROM traveller_marks \gset
SELECT t_say(:hp_ra, 'name', 'Látrabjarg cliffs (fixture)'), t_say(:hp_rb, 'name', 'Dyrhólaey arch (fixture)'), t_say(:hp_rc, 'name', 'Reynisfjara beach (fixture)');
SELECT settle_now();
SELECT expect('traveller-443 a run''s restated places mark only the travellers who hold them: the traveller of the ticked place alone, at the statements and the settle',
  (SELECT string_agg(DISTINCT m.user_id::text, ',') FROM traveller_marks m WHERE m.id > :hp_m0), '95022');
ROLLBACK;

-- ---------------------------------------------------------------- a tie made either way reaches the traveller of the other side
-- Rodin's The Thinker and The Gates of Hell (fixture works), each one value with a cast at a place (fixture places): a
-- work's identifier naming the value of a place one traveller ticked, and a place's naming the value of a work another
-- ticked, each tie found in the other side's own index; both travellers are marked at the statement
BEGIN;
INSERT INTO users (id, uuid, display_name, role) VALUES
  (95023, '00000000-0000-4000-8000-000000095023', 'traveller who ticked a cast''s place (fixture)', 'user'),
  (95024, '00000000-0000-4000-8000-000000095024', 'traveller who ticked a work (fixture)', 'user');
INSERT INTO works (id) OVERRIDING SYSTEM VALUE VALUES (95036), (95037);
SELECT t_place(95034) AS ti_p1, t_place(95035) AS ti_p2 \gset
SELECT t_say(t_record(12, 'Q950340001', :ti_p1), 'name', 'The Thinker, cast (fixture)'),
       t_say(t_record(12, 'Q950360001', NULL, 95036), 'name', 'The Thinker (fixture)'),
       t_say(t_record(12, 'Q950350001', :ti_p2), 'name', 'The Gates of Hell, cast (fixture)'),
       t_say(t_record(12, 'Q950370001', NULL, 95037), 'name', 'The Gates of Hell (fixture)');
SELECT settle_now();
INSERT INTO visits (user_id, place_id) VALUES (95023, :ti_p1);
INSERT INTO visits (user_id, work_id) VALUES (95024, 95037);
SELECT ctid::text AS ti_g1 FROM traveller_state WHERE user_id = 95023 \gset
SELECT ctid::text AS ti_g2 FROM traveller_state WHERE user_id = 95024 \gset
INSERT INTO identifiers (scheme, value, work_id) SELECT i.scheme, i.value, 95036 FROM identifiers i WHERE i.place_id = :ti_p1 AND i.value = 'Q950340001';
INSERT INTO identifiers (scheme, value, place_id) SELECT i.scheme, i.value, :ti_p2 FROM identifiers i WHERE i.work_id = 95037 AND i.value = 'Q950370001';
SELECT expect('traveller-444 a tie made either way reaches the traveller of the other side at its statement: the cast''s place''s by a work''s identifier, the work''s by a place''s',
  traveller_marked(95023) || '/' || traveller_marked(95024),
  'true/true');
ROLLBACK;
SELECT expect('traveller-445 a run''s batch asks a traveller''s questions in the shapes that cost it nothing: the versions'' mark reads the version''s own status, the gate reads today in a plain expression, and a place''s facts are read once for its shape',
  (SELECT (prosrc LIKE '%v.status = ''''accepted''''%' AND prosrc NOT LIKE '%c.status%')::text FROM pg_proc WHERE proname = 'mark_versions')
  || '/' || (SELECT (prosrc NOT LIKE '%(SELECT today_day())%')::text FROM pg_proc WHERE proname = 'version_hold')
  || '/' || (SELECT (prosrc ~ 'AS no_ground\s+OFFSET 0\) e')::text FROM pg_proc WHERE proname = 'settle_place_shape'),
  'true/true/true');
SELECT expect('traveller-450 a view''s disputes read its own rows and the canon''s only of a release that speaks as another, never every region a release speaking as the canon states',
  (pg_get_functiondef('pov_disputes'::regproc) ~ 'a\.pov_id IN \(p_pov, CASE WHEN r\.own_pov_id IS DISTINCT FROM neutral_pov\(\) THEN neutral_pov\(\) END\)')::text, 'true');
