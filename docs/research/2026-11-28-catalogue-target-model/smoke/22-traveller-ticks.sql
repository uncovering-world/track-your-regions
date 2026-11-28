-- smoke/22-traveller-ticks.sql: The traveller (model.sql § 10 and § 16), ticks and trips: an editor's change of a
-- region and the placements on it, one key per region, a key read in each release, a traveller's own map, walks on
-- sections, and what a tick may name.
-- It runs under the canon's releases. Its cases that run under the provider's mirror are in smoke/09-traveller.sql.
-- It holds ADR-0046, ADR-0145, ADR-0202, ADR-0217, ADR-0218, ADR-0219, ADR-0224, ADR-0225.
-- Cases traveller-075 to traveller-124, traveller-280 to traveller-288, traveller-300 to traveller-310, traveller-312, traveller-313, traveller-320 to traveller-324 and traveller-360 to traveller-367, traveller-376 to traveller-381, traveller-447, traveller-449, traveller-451 to traveller-456, traveller-458 to traveller-460.
-- It needs from earlier files:
--   smoke/09-traveller.sql: the variable :oresund
--   smoke/14-regions-first-release.sql: the helpers c_attr, c_copy_release, c_ground, c_in, c_rg, c_rules, c_visit; the
--     variable :c_vicfalls
--   smoke/14-regions-later-releases.sql: the variables :x_u1, :x_u10, :x_u12, :x_u13, :x_u14, :x_u15, :x_u2, :x_u3,
--     :x_u4, :x_u5, :x_u6, :x_u7, :x_u8, :x_u9
--   smoke/14-regions-guards-and-mirror.sql: the variables :vw_u1, :vw_u3, :vw_u4, :vw_v
-- and smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- ---------------------------------------------------------------- an editor's change of a region and the placements on it
-- ADR-0219 d7,: a merge or a flatten onto a region of the same bricks moves a placement silently; any other change
-- keeps it on its key, marked with the change, and a curator is asked, offered what the change produced
INSERT INTO world_views (name, description) VALUES ('visit regions of Italy (fixture)', 'Tuscany, drawn, then divided') RETURNING id AS x_vit \gset
SELECT w_draw(:x_vit, 'Tuscany (visit)', box(10.7, 42.8, 12.0, 44.2)) AS x_tuscany \gset
SELECT t_place() AS x_bistecca \gset
SELECT t_say(t_cur(:x_bistecca), 'name', 'Bistecca alla fiorentina (visit)');
SELECT t_say(t_cur(:x_bistecca), 'placed_in', t_view_key(:x_tuscany)::text, skey => 'tuscany') AS x_bistecca_v \gset
BEGIN;
SELECT w_draw(:x_vit, 'Firenze (visit)', box(10.7, 43.45, 11.75, 44.2)) AS x_firenze \gset
SELECT w_draw(:x_vit, 'Arezzo (visit)', box(11.75, 43.45, 12.0, 44.2)) AS x_arezzo \gset
SELECT w_draw(:x_vit, 'Siena (visit)', box(10.9, 42.8, 12.0, 43.45)) AS x_siena \gset
INSERT INTO region_changes (world_view_id, region_id, region_name, kind, act) VALUES (:x_vit, :x_tuscany, 'Tuscany (visit)', 'redrawn', 'split') RETURNING id AS x_split \gset
INSERT INTO region_change_results (change_id, region_id) VALUES (:x_split, :x_firenze), (:x_split, :x_arezzo), (:x_split, :x_siena);
DELETE FROM regions WHERE id = :x_tuscany;
COMMIT;
SELECT expect('traveller-075 Tuscany divided in three: the bistecca placed in it lists nowhere, and a curator is asked where it goes, offered the three provinces',
  coalesce((SELECT string_agg(r.name || ':' || pr.cause, ',') FROM place_view_regions pr JOIN regions r ON r.id = pr.region_id WHERE pr.place_id = :x_bistecca AND r.world_view_id = :x_vit), 'none')
  || '/' || coalesce((SELECT string_agg(ask, ',') FROM queue WHERE version_id = :x_bistecca_v), 'nothing asked')
  || '/' || coalesce((SELECT string_agg(r.name, ',' ORDER BY r.name) FROM region_gone_offers((SELECT value_region_key FROM claim_versions WHERE id = :x_bistecca_v)) o
                       JOIN regions r ON r.id = o.region_id), 'nothing offered'),
  'none/region_gone/Arezzo (visit),Firenze (visit),Siena (visit)');
-- Zealand made twice of the same division by two editors, merged: the same bricks, so the placement and the ticks
-- move with no question
INSERT INTO world_views (name, description) VALUES ('visit Danish islands (fixture)', 'Zealand, made twice') RETURNING id AS x_vdk \gset
INSERT INTO regions (world_view_id, name) VALUES (:x_vdk, 'Zealand (visit)') RETURNING id AS x_zealand \gset
INSERT INTO regions (world_view_id, name) VALUES (:x_vdk, 'Sjælland (visit)') RETURNING id AS x_sjaelland \gset
INSERT INTO region_members (region_id, provider_id, provider_key) VALUES (:x_zealand, 1, 'DNK.1_1'), (:x_sjaelland, 1, 'DNK.1_1');
SELECT t_place() AS x_smorrebrod \gset
SELECT t_say(t_cur(:x_smorrebrod), 'name', 'Smørrebrød (visit)');
SELECT t_say(t_cur(:x_smorrebrod), 'placed_in', t_view_key(:x_zealand)::text, skey => 'zealand') AS x_smorrebrod_v \gset
INSERT INTO visits (user_id, region_key_id, notes, rating) VALUES (:x_u1, t_view_key(:x_zealand), 'Roskilde Cathedral', 5);
INSERT INTO visits (user_id, region_key_id, notes, rating) VALUES (:x_u1, t_view_key(:x_sjaelland), 'Frederiksborg Castle', 4);
BEGIN;
INSERT INTO region_changes (world_view_id, region_id, region_name, kind, act, successor_region_id) VALUES (:x_vdk, :x_zealand, 'Zealand (visit)', 'redrawn', 'merged', :x_sjaelland);
DELETE FROM regions WHERE id = :x_zealand;
COMMIT;
SELECT expect('traveller-076 a merge onto a region of the same bricks lands its key there: the smørrebrød lists in Sjælland, nothing is asked, the region keeps one key, and the traveller one visit',
  coalesce((SELECT string_agg(r.name || ':' || pr.cause, ',') FROM place_view_regions pr JOIN regions r ON r.id = pr.region_id
             WHERE pr.place_id = :x_smorrebrod AND r.world_view_id = :x_vdk), 'none')
  || '/' || coalesce((SELECT string_agg(ask, ',') FROM queue WHERE place_id = :x_smorrebrod), 'nothing asked')
  || '/' || (SELECT count(*) FROM region_keys WHERE region_id = :x_sjaelland)
  || '/' || (SELECT count(*) || ':' || min(replace(notes, E'\n\n', ' | ')) || ':' || min(rating) || ':' || coalesce(min(region_change_id)::text, 'plain') FROM visits WHERE user_id = :x_u1),
  'Sjælland (visit):curator/nothing asked/1/1:Roskilde Cathedral | Frederiksborg Castle:4:plain');
-- thieboudienne placed in Senegal of an imported view; the view is imported again, and its Senegal is a new row
INSERT INTO world_views (name, description, source_type) VALUES ('visit Wikivoyage regions (fixture)', 'Senegal, imported twice', 'wikivoyage') RETURNING id AS x_vwv \gset
INSERT INTO regions (world_view_id, name) VALUES (:x_vwv, 'Senegal (visit)') RETURNING id AS x_sn1 \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES (:x_sn1, 'SN');
SELECT t_view_key(:x_sn1) AS x_sn_key \gset
SELECT t_place() AS x_thieb \gset
SELECT t_say(t_cur(:x_thieb), 'name', 'Thieboudienne (visit)');
SELECT t_say(t_cur(:x_thieb), 'placed_in', :x_sn_key::text, skey => 'senegal') AS x_thieb_v \gset
BEGIN;
INSERT INTO regions (world_view_id, name) VALUES (:x_vwv, 'Senegal (visit, imported again)') RETURNING id AS x_sn2 \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES (:x_sn2, 'SN');
SELECT land_region_key(:x_sn_key, :x_sn2) = :x_sn_key;
DELETE FROM regions WHERE id = :x_sn1;
COMMIT;
SELECT expect('traveller-077 a re-import lands the key on the new Senegal: the thieboudienne lists there and nothing is asked (ADR-0219)',
  coalesce((SELECT string_agg(r.name || ':' || pr.cause, ',') FROM place_view_regions pr JOIN regions r ON r.id = pr.region_id WHERE pr.place_id = :x_thieb AND r.world_view_id = :x_vwv), 'none')
  || '/' || coalesce((SELECT string_agg(ask, ',') FROM queue WHERE place_id = :x_thieb), 'nothing asked'),
  'Senegal (visit, imported again):curator/nothing asked');
-- the Republic of Siena, ceded to the Duchy of Florence in 1557: closed, its ground the Duchy's
INSERT INTO world_views (name, description) VALUES ('visit Italian states (fixture)', 'the Republic of Siena and the Duchy of Florence') RETURNING id AS x_vst \gset
SELECT w_draw(:x_vst, 'Republic of Siena (visit)', box(10.9, 42.8, 12.0, 43.45)) AS x_rsiena \gset
SELECT w_draw(:x_vst, 'Duchy of Florence (visit)', box(10.2, 42.4, 12.4, 44.3)) AS x_florence \gset
SELECT t_place() AS x_panforte \gset
SELECT t_say(t_cur(:x_panforte), 'name', 'Panforte (visit)');
SELECT t_say(t_cur(:x_panforte), 'placed_in', t_view_key(:x_rsiena)::text, skey => 'siena') AS x_panforte_v \gset
BEGIN;
UPDATE regions SET valid_until = '1557' WHERE id = :x_rsiena;
INSERT INTO region_changes (world_view_id, region_id, region_name, kind, act) VALUES (:x_vst, :x_rsiena, 'Republic of Siena (visit)', 'replaced', 'closed') RETURNING id AS x_close \gset
INSERT INTO region_change_results (change_id, region_id) VALUES (:x_close, :x_florence);
COMMIT;
SELECT expect('traveller-078 the Republic of Siena closed: the panforte placed in it is asked of a curator, offered the Duchy of Florence that holds its ground (ADR-0219 d7)',
  coalesce((SELECT string_agg(ask, ',') FROM queue WHERE version_id = :x_panforte_v), 'nothing asked')
  || '/' || coalesce((SELECT string_agg(r.name, ',') FROM region_gone_offers((SELECT value_region_key FROM claim_versions WHERE id = :x_panforte_v)) o
                       JOIN regions r ON r.id = o.region_id), 'nothing offered'),
  'region_gone/Duchy of Florence (visit)');

-- ---------------------------------------------------------------- one key per region, and two ticks merged are one visit
-- on 1 January 1997 Kristianstad County and Malmöhus County became Skåne County; a traveller ticked both, with a note
-- each and a trip to Kristianstad, and said Kivik was where in Kristianstad they were
INSERT INTO world_views (name, description) VALUES ('visit Swedish counties 1996 (fixture)', 'Kristianstad and Malmöhus, drawn') RETURNING id AS x_vse \gset
SELECT w_draw(:x_vse, 'Malmöhus County (visit)', box(12.85, 55.3, 13.75, 56.3)) AS x_malmohus \gset
SELECT w_draw(:x_vse, 'Kristianstad County (visit)', box(13.75, 55.3, 14.6, 56.5)) AS x_kristianstad \gset
INSERT INTO visits (user_id, region_key_id, notes, rating) VALUES (:x_u2, t_view_key(:x_kristianstad), 'Kiviks marknad', 4) RETURNING id AS x_u2_kr \gset
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:x_u2_kr, '2023-07');
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (:x_u2, 'Kivik', ST_SetSRID(ST_MakePoint(14.23, 55.68), 4326), 500, 'settlement') RETURNING id AS x_u2_kivik \gset
INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question) VALUES (:x_u2_kr, :x_u2_kivik, :x_u2, 'where');
INSERT INTO visits (user_id, region_key_id, notes, rating) VALUES (:x_u2, t_view_key(:x_malmohus), 'Lund Cathedral', 5) RETURNING id AS x_u2_ma \gset
BEGIN;
INSERT INTO region_changes (world_view_id, region_id, region_name, kind, act, successor_region_id)
VALUES (:x_vse, :x_kristianstad, 'Kristianstad County (visit)', 'redrawn', 'merged', :x_malmohus);
UPDATE region_members SET region_id = :x_malmohus WHERE region_id = :x_kristianstad;
DELETE FROM regions WHERE id = :x_kristianstad;
UPDATE regions SET name = 'Skåne County (visit)' WHERE id = :x_malmohus;
COMMIT;
SELECT expect('traveller-079 Kristianstad merged into Malmöhus as Skåne County: the traveller''s two ticks are one visit on Skåne, both notes, the earlier first, and the rating of the visit with the later trip (ADR-0046 d5)',
  (SELECT count(*) FROM visits WHERE user_id = :x_u2 AND region_key_id IS NOT NULL)
  || '/' || (SELECT r.name || '/' || replace(v.notes, E'\n\n', ' | ') || '/' || v.rating FROM visits v JOIN region_keys k ON k.id = v.region_key_id JOIN regions r ON r.id = k.region_id
              WHERE v.user_id = :x_u2 AND v.region_key_id IS NOT NULL),
  '1/Skåne County (visit)/Kiviks marknad | Lund Cathedral/4');
BEGIN;
SET CONSTRAINTS region_keys_one_per_region IMMEDIATE;
SELECT expect_error('traveller-080 one key per region: a second key on Skåne County is refused',
  format('INSERT INTO region_keys (region_id, world_view_id, label) VALUES (%s, %s, %L)', :x_malmohus, :x_vse, 'Skåne County, again'), '23505');
ROLLBACK;
SELECT expect('traveller-081 the answer given on the merged tick follows the visit it was folded into, with its trip: Kivik is still where in Skåne the traveller was',
  (SELECT count(*) FROM visit_answers WHERE visit_id = :x_u2_ma AND answer_visit_id = :x_u2_kivik AND question = 'where')
  || '/' || (SELECT string_agg(trip_date, ',') FROM visit_trips WHERE visit_id = :x_u2_ma), '1/2023-07');

-- ---------------------------------------------------------------- a canon key is read in each release
-- Senegal as a 2026 fixture release redraws it: the rest of Senegal goes to the Gambia, and Senegal, Dakar alone, is
-- one leaf; rolled back
BEGIN;
SELECT c_copy_release(24, 93, 'visit fixture 2026');
UPDATE canon_releases SET situation_on = '2026-06-30' WHERE id = 93;
DELETE FROM canon_rules WHERE release_id = 93 AND region_id IN (crid('sn/dakar'), crid('sn/rest'), crid('GM'));
DELETE FROM attributions WHERE release_id = 93 AND region_id IN (crid('sn/dakar'), crid('sn/rest'));
DELETE FROM canon_region_releases WHERE release_id = 93 AND region_id IN (crid('sn/dakar'), crid('sn/rest'));
SELECT c_rules(93, 'SN', '+SEN.1_1'), c_rules(93, 'GM', '+GMB +SEN.2_1'), c_attr(93, 'canon', 'SN', 'SN');
INSERT INTO canon_correspondence (from_release_id, from_region_id, to_release_id, to_region_id, relation, entity) VALUES
  (24, crid('SN'), 93, crid('SN'), 'split', 'continues'), (24, crid('SN'), 93, crid('GM'), 'split', 'continues');
SELECT derive_release(93::smallint) > 0;
INSERT INTO visits (user_id, region_key_id) VALUES (:x_u15, t_canon_key('SN'));
SELECT expect('traveller-082 a tick on Senegal reads Senegal in each release: in the 2026 fixture, one leaf, it counts; under 2024, two leaves, lighter',
  c_ground(:x_u15, 93) || '/' || c_ground(:x_u15, 24), 'SN:counted/SN:lighter');
SELECT t_place() AS x_yassa \gset
SELECT t_say(t_cur(:x_yassa), 'name', 'Yassa (visit)');
SELECT t_say(t_cur(:x_yassa), 'placed_in', t_canon_key('SN')::text, skey => 'sn');
SELECT t_wd_place(9300001, 'Lac Rose (visit)', -17.2448, 14.8383) AS x_lacrose \gset
SELECT t_say(t_cur(:x_lacrose), 'hidden_in', t_canon_key('SN')::text, skey => 'sn');
SELECT settle_now();
SELECT expect('traveller-083 a yassa placed in Senegal lists in Senegal in the 2026 fixture, whatever ground Senegal lost, and nothing is asked there',
  c_rg(:x_yassa, 93) || '/' || (SELECT count(*) FROM placement_asks WHERE place_id = :x_yassa AND release_id = 93), 'SN/0');
SELECT expect('traveller-084 Lac Rose, hidden in Senegal, lies in Senegal under 2026 and in Dakar under 2024, and is on no list of Senegal or Dakar in either',
  c_rg(:x_lacrose, 93) || '/' || c_rg(:x_lacrose, 24)
  || '/' || (SELECT count(*) FROM t_canon_listing(ARRAY[crid('SN')], 93::smallint) WHERE place_id = :x_lacrose)
  || '/' || (SELECT count(*) FROM t_canon_listing(ARRAY[crid('SN')], 24::smallint) WHERE place_id = :x_lacrose)
  || '/' || (SELECT count(*) FROM t_canon_listing(ARRAY[crid('sn/dakar')], 24::smallint) WHERE place_id = :x_lacrose),
  'SN/sn/dakar/0/0/0');
-- a region only a staged release holds is read by no reader
SELECT c_in(93, 'visit/only-in-2026');
SELECT expect_error('traveller-085 a canon region only a staged release holds takes no tick',
  format('INSERT INTO visits (user_id, region_key_id) VALUES (%s, %s)', :x_u15, t_canon_key('visit/only-in-2026')), '23514');
ROLLBACK;

-- ---------------------------------------------------------------- a traveller's own map is theirs alone
INSERT INTO world_views (name, description, kind, owner_user_id) VALUES ('visit my own list (fixture)', 'a traveller''s own regions', 'traveller', :x_u3) RETURNING id AS x_vown \gset
SELECT w_draw(:x_vown, 'Grandmother''s village (visit)', box(12.9, 55.5, 13.1, 55.7)) AS x_village \gset
INSERT INTO visits (user_id, region_key_id) VALUES (:x_u3, t_view_key(:x_village));
SELECT expect_error('traveller-086 another traveller''s tick on a region of someone''s own list is refused',
  format('INSERT INTO visits (user_id, region_key_id) VALUES (%s, %s)', :x_u4, t_view_key(:x_village)), '23514');
SELECT expect_error('traveller-087 nor is a curator''s scope on it taken',
  format('INSERT INTO curator_assignments (user_id, scope_type, region_key_id) VALUES (1, %L, %s)', 'region', t_view_key(:x_village)), '23514');
SELECT expect_error('traveller-088 nor a statement naming it, a curator''s placement included',
  format('SELECT t_say(t_cur(%s), %L, %L, skey => %L)', :x_thieb, 'placed_in', t_view_key(:x_village), 'village'), '23514');
DELETE FROM users WHERE id = :x_u3;
SELECT expect('traveller-089 the traveller''s erasure takes their own list whole: no view, and no key keeps its region''s name',
  (SELECT count(*) FROM world_views WHERE name = 'visit my own list (fixture)') || '/' || (SELECT count(*) FROM region_keys WHERE label = 'Grandmother''s village (visit)'), '0/0');

-- ---------------------------------------------------------------- walks are on sections, counted in the source's kilometres
-- a fixture trail in Lapland, offered in the fixture trails' kind, two stages: the first drawn 0.2 degrees due east
-- along 68° N (8.4 km) then 0.2 degrees due north (22.3 km), with a lake shore lying on its first leg, and no length
-- stated; the second, undrawn, stated at 20 km; and the Canal du Midi, a line no kind walks
SELECT t_wd_place(9300040, 'Canal du Midi (visit)') AS x_canal \gset
SELECT t_say(t_cur(:x_canal), 'line', 'LINESTRING(1.44 43.61, 2.35 43.21, 3.50 43.27)');
SELECT t_wd_place(9300041, 'A fixture trail in Lapland (visit)') AS x_trail \gset
SELECT t_say(t_cur(:x_trail), 'admission', 'admitted', 4300);
SELECT t_wd_place(9300042, 'A fixture trail in Lapland: first stage (visit)') AS x_stage1 \gset
SELECT t_wd_place(9300043, 'A fixture trail in Lapland: second stage (visit)') AS x_stage2 \gset
SELECT t_wd_place(9300044, 'A fixture trail in Lapland: the lake shore (visit)') AS x_shore \gset
SELECT t_say(t_cur(:x_stage1), 'part_of', :x_trail::text, rl => 'section', skey => 'trail');
SELECT t_say(t_cur(:x_stage2), 'part_of', :x_trail::text, rl => 'section', skey => 'trail');
SELECT t_say(t_cur(:x_stage1), 'line', 'LINESTRING(18.0 68.0, 18.2 68.0, 18.2 68.2)');
SELECT t_say(t_cur(:x_shore), 'line', 'LINESTRING(18.0 68.0, 18.2 68.0)');
SELECT t_say(t_record(12, 'Q9300043', :x_stage2), 'length_km', '20');
INSERT INTO visits (user_id, place_id) VALUES (:x_u5, :x_canal) RETURNING id AS x_canal_v \gset
SELECT expect_error('traveller-090 a walk along the Canal du Midi, which no kind walks, is refused: the canal takes a plain tick (#1948)',
  format('INSERT INTO visit_walks (visit_id, user_id, km) VALUES (%s, %s, 10)', :x_canal_v, :x_u5), '23514');
INSERT INTO visits (user_id, place_id) VALUES (:x_u5, :x_stage1) RETURNING id AS x_stage1_v \gset
INSERT INTO visit_walks (visit_id, user_id, km, from_km, to_km) VALUES (:x_stage1_v, :x_u5, 50, 0, 50);
SELECT expect('traveller-091 a stage no source gives a length is not capped by its drawing of about 31 km: a walk to km 50 is taken and counted whole',
  (SELECT walked_km || '/' || coalesce(length_km::text, 'no length') FROM walk_progress(:x_u5, :x_trail) WHERE section_id = :x_stage1), '50.0/no length');
INSERT INTO visits (user_id, place_id) VALUES (:x_u5, :x_trail) RETURNING id AS x_trail_v \gset
SELECT expect_error('traveller-092 a walk on the trail itself, which has stages, is refused: it is walked on its stages',
  format('INSERT INTO visit_walks (visit_id, user_id, km) VALUES (%s, %s, 5)', :x_trail_v, :x_u5), '23514');
INSERT INTO visits (user_id, place_id) VALUES (:x_u5, :x_stage2) RETURNING id AS x_stage2_v \gset
INSERT INTO visit_walks (visit_id, user_id, km, from_km, to_km) VALUES (:x_stage2_v, :x_u5, 12, 0, 12), (:x_stage2_v, :x_u5, 10, 10, 20);
SELECT t_say(t_record(12, 'Q9300043', :x_stage2), 'length_km', '25');
SELECT expect('traveller-093 walks covering the second stage''s stated 20 km are stored as walked in full, which its restatement as 25 km leaves walked',
  (SELECT count(*) FILTER (WHERE walked_all) FROM visit_walks WHERE visit_id = :x_stage2_v)
  || '/' || (SELECT walked_full || '/' || walked_km FROM walk_progress(:x_u5, :x_trail) WHERE section_id = :x_stage2), '1/true/25.0');
INSERT INTO visits (user_id, place_id) VALUES (:x_u6, :x_stage1) RETURNING id AS x_stage1_v6 \gset
INSERT INTO visit_walks (visit_id, user_id, km, from_km, to_km) VALUES (:x_stage1_v6, :x_u6, 9, 0, 9);
-- km 0 to 9 of a stage no source gives a length is laid nowhere, since nothing is measured on its drawing; stated as
-- 30.7 km, the same walk is 9/30.7 of the way along the drawing
SELECT coalesce((SELECT string_agg(p.name, ',') FROM walked_stretches(:x_u6) w JOIN places p ON p.id = w.stretch_id), 'nothing') AS x_shore_unstated \gset
SELECT t_say(t_record(12, 'Q9300042', :x_stage1), 'length_km', '30.7');
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('traveller-094 km 0 to 9 of the first stage covers nothing while no source gives its length; stated as 30.7 km, laid on the ground, it covers the first leg, 8.4 km due east, and so the lake shore lying on it',
  :'x_shore_unstated' || '/' || coalesce((SELECT string_agg(p.name, ',') FROM walked_stretches(:x_u6) w JOIN places p ON p.id = w.stretch_id), 'nothing'),
  'nothing/A fixture trail in Lapland: the lake shore (visit)');

-- ---------------------------------------------------------------- a tick on a closed region stays there
INSERT INTO world_views (name, description) VALUES ('visit Soviet republics (fixture)', 'the Estonian SSR, closed in 1991') RETURNING id AS x_vsu \gset
INSERT INTO regions (world_view_id, name, valid_from, valid_until) VALUES (:x_vsu, 'Estonian SSR (visit)', '1940-08-06', '1991-08-20') RETURNING id AS x_essr \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES (:x_essr, 'EE');
INSERT INTO visits (user_id, region_key_id) VALUES (:x_u7, t_view_key(:x_essr)) RETURNING id AS x_essr_v \gset
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:x_essr_v, '1985');
SELECT expect('traveller-095 the Estonian SSR, visited in 1985: the tick stays on the closed region and counts nowhere today, and the view''s deletion would carry it to no region of today',
  c_ground(:x_u7, 24) || '/' || (SELECT coalesce(canon_region_id::text, view_region_id::text, 'nowhere') FROM tick_successor(:x_essr)), 'EE:closed/nowhere');

-- ---------------------------------------------------------------- a "where" on a region read on its ground, checked when it moves
INSERT INTO world_views (name, description) VALUES ('visit Italy by region (fixture)', 'Toscana, as the canon''s leaf') RETURNING id AS x_vir \gset
INSERT INTO regions (world_view_id, name) VALUES (:x_vir, 'Toscana (visit)') RETURNING id AS x_toscana \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES (:x_toscana, 'it/tuscany');
INSERT INTO visits (user_id, region_key_id) VALUES (:x_u8, t_view_key(:x_toscana)) RETURNING id AS x_toscana_v \gset
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (:x_u8, 'Montepulciano', ST_SetSRID(ST_MakePoint(11.7865, 43.0927), 4326), 200, 'settlement') RETURNING id AS x_montepulciano \gset
INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question) VALUES (:x_toscana_v, :x_montepulciano, :x_u8, 'where');
SELECT expect('traveller-096 Montepulciano is where in Toscana, a region holding the canon''s leaf whole, with no bricks of its own and no outline computed: the answer stands',
  (SELECT count(*) FROM region_bricks WHERE region_id = :x_toscana) || '/' || (SELECT (geom IS NULL)::text FROM regions WHERE id = :x_toscana)
  || '/' || (SELECT count(*) FROM visit_answers WHERE visit_id = :x_toscana_v), '0/true/1');
UPDATE visits SET own_point_name = 'Pienza', own_point_location = ST_SetSRID(ST_MakePoint(11.6787, 43.0766), 4326) WHERE id = :x_montepulciano;
SELECT expect_error('traveller-097 the answer''s point moved to Pienza stands; moved again to Perugia, in Umbria, it is refused',
  format('UPDATE visits SET own_point_name = %L, own_point_location = ST_SetSRID(ST_MakePoint(12.3888, 43.1107), 4326) WHERE id = %s', 'Perugia', :x_montepulciano), '23514');

-- ---------------------------------------------------------------- leaves that share no region paint nothing (ADR-0224 d1)
INSERT INTO visits (user_id, place_id) VALUES (:x_u9, :oresund) RETURNING id AS x_ore_v \gset
SELECT expect('traveller-098 the Øresund Bridge, on a Danish leaf and a Swedish one that share no region, paints neither until the traveller says the side (#2579)',
  coalesce((SELECT string_agg(cr.external_id || ':' || vp.paint, ',' ORDER BY cr.external_id) FROM visit_paint(:x_u9) vp JOIN canon_regions cr ON cr.id = vp.region_id), 'nothing'),
  'nothing');
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (:x_u9, 'Lernacken, the Swedish landfall', ST_SetSRID(ST_MakePoint(12.91, 55.57), 4326), 300, 'map') RETURNING id AS x_lernacken \gset
INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question) VALUES (:x_ore_v, :x_lernacken, :x_u9, 'side');
SELECT expect('traveller-099 the side said, the Swedish landfall, it paints Sweden visited, and Denmark still nothing',
  coalesce((SELECT string_agg(cr.external_id || ':' || vp.paint, ',' ORDER BY cr.external_id) FROM visit_paint(:x_u9) vp JOIN canon_regions cr ON cr.id = vp.region_id), 'nothing'),
  'SE:visited');

-- ---------------------------------------------------------------- an undated sighting, and one object as a place and a work
-- the Pergamon Altar, at the Hermitage from 1945 to 1958 and in Berlin since; The Concert, at the Gardner until 1990
SELECT t_wd_place(9300050, 'State Hermitage Museum (visit)', 30.3146, 59.9398) AS x_hermitage \gset
SELECT t_wd_place(9300051, 'Pergamon Museum (visit)', 13.3966, 52.5212) AS x_pergamon_m \gset
SELECT t_wd_place(9300052, 'Isabella Stewart Gardner Museum (visit)', -71.0991, 42.3381) AS x_gardner \gset
SELECT t_wd_work(9300053, 'Pergamon Altar (visit)') AS x_altar \gset
SELECT t_say(t_record(12, 'Q9300053', NULL, :x_altar), 'held_at', :x_hermitage::text, NULL, '1945', '1958', skey => 'hermitage');
SELECT t_say(t_record(12, 'Q9300053', NULL, :x_altar), 'held_at', :x_pergamon_m::text, NULL, '1959', skey => 'berlin');
SELECT t_wd_work(9300054, 'The Concert (visit)') AS x_concert \gset
SELECT t_say(t_record(12, 'Q9300054', NULL, :x_concert), 'held_at', :x_gardner::text, NULL, '1903', '1990', skey => 'gardner');
INSERT INTO visits (user_id, work_id) VALUES (:x_u10, :x_altar) RETURNING id AS x_altar_v \gset
INSERT INTO visits (user_id, work_id) VALUES (:x_u10, :x_concert) RETURNING id AS x_concert_v \gset
SELECT expect('traveller-100 seen undated, the Pergamon Altar, which the Hermitage and Berlin have held, is asked where; The Concert, held by the Gardner alone, counts the Gardner',
  (SELECT string_agg(DISTINCT g.state, ',') FROM visit_ground(:x_u10) g WHERE g.visit_id = :x_altar_v)
  || '/' || (SELECT string_agg(DISTINCT g.state || ':' || (g.place_id = :x_gardner), ',') FROM visit_ground(:x_u10) g WHERE g.visit_id = :x_concert_v),
  'asked/counted:true');
SELECT t_wd_place(9300053, 'Pergamon Altar (visit)', 13.3966, 52.5212) AS x_altar_p \gset
INSERT INTO visits (user_id, place_id) VALUES (:x_u10, :x_altar_p);
SELECT expect('traveller-101 the Pergamon Altar ticked as a place and seen as a work, one object under one item, is one visit',
  (SELECT count(*) || '/' || max(cardinality(visit_ids)) FROM live_visits WHERE user_id = :x_u10 AND (work_id = :x_altar OR place_id = :x_altar_p)), '1/2');

-- ---------------------------------------------------------------- what a tick may name, checked when it is made
SELECT expect_error('traveller-102 a country ticked under the withdrawn mirror is refused: a tick names a live release',
  format('INSERT INTO visits (user_id, country_id, country_pov_id, country_release_id) VALUES (%s, %s, %s, 1)', :x_u12, ccid('SN'), pov('canon')), '23514');
SELECT t_place() AS x_chapel \gset
SELECT t_record(4, 'Q9300060', :x_chapel) AS x_chapel_rec \gset
SELECT t_say(:x_chapel_rec, 'name', 'A fixture chapel, an arrival waiting for a curator (visit)');
SELECT t_say(t_cur(:x_chapel), 'name', 'A fixture chapel, as a curator noted it (visit)');
SELECT expect_error('traveller-103 a curator''s note on an arrival still waiting does not make it seen: it takes no tick',
  format('INSERT INTO visits (user_id, place_id) VALUES (%s, %s)', :x_u12, :x_chapel), '23514');
SELECT t_place() AS x_made \gset
SELECT t_say(t_cur(:x_made), 'name', 'A fixture chapel a curator made (visit)');
INSERT INTO visits (user_id, place_id) VALUES (:x_u12, :x_made) RETURNING id AS x_made_v \gset
SELECT expect('traveller-104 a place a curator made, which only curators record, takes its tick', (SELECT count(*) FROM visits WHERE id = :x_made_v)::text, '1');
SELECT expect_error('traveller-105 Northern Cyprus ticked as Cyprus sees it is refused: under that view the north is Cyprus, and the country holds no leaf',
  format('INSERT INTO visits (user_id, country_id, country_pov_id, country_release_id) VALUES (%s, %s, %s, 24)', :x_u12, ccid('x-northern-cyprus'), pov('CY')), '23514');

-- ---------------------------------------------------------------- "asked where" has one reader; a side is checked
SELECT expect('traveller-106 "asked where" is read in one place, visit_ground''s asked: no second definition stands beside it', coalesce(to_regclass('visit_where_asked')::text, 'none'), 'none');
INSERT INTO visits (user_id, place_id) VALUES (:x_u13, :c_vicfalls) RETURNING id AS x_vf_v \gset
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (:x_u13, 'Paris', ST_SetSRID(ST_MakePoint(2.3522, 48.8566), 4326), 500, 'settlement') RETURNING id AS x_paris \gset
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (:x_u13, 'the Zimbabwean bank of the falls', ST_SetSRID(ST_MakePoint(25.857, -17.95), 4326), 200, 'map') RETURNING id AS x_zw_bank \gset
SELECT expect_error('traveller-107 Paris given as the side of Victoria Falls the traveller was on is refused: a side lies on a leaf the visit lies on (Lake Baikal''s side is never Paris)',
  format('INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question) VALUES (%s, %s, %s, %L)', :x_vf_v, :x_paris, :x_u13, 'side'), '23514');
INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question) VALUES (:x_vf_v, :x_zw_bank, :x_u13, 'side');
SELECT expect('traveller-108 the Zimbabwean bank is a side the falls lie on: the answer stands', (SELECT count(*) FROM visit_answers WHERE visit_id = :x_vf_v)::text, '1');

-- ---------------------------------------------------------------- a trip is a year, a month or a day (ADR-0202 d2)
SELECT expect_error('traveller-109 a trip of "19XX" is refused', format('INSERT INTO visit_trips (visit_id, trip_date) VALUES (%s, %L)', :x_made_v, '19XX'), '23514');
SELECT expect_error('traveller-110 nor one of "196X"', format('INSERT INTO visit_trips (visit_id, trip_date) VALUES (%s, %L)', :x_made_v, '196X'), '23514');
SELECT expect_error('traveller-111 nor one of "1965~"', format('INSERT INTO visit_trips (visit_id, trip_date) VALUES (%s, %L)', :x_made_v, '1965~'), '23514');

-- ---------------------------------------------------------------- a copy seen is its work seen (#1733, #2081, ADR-0145)
-- The Thinker is one work under one item, and its cast group, the public casts, is one object with it (the same item,
-- place_work_ties); the cast in Buenos Aires is a part of the group of the role copy (ADR-0225 d24), the one statement
-- of a cast
SELECT t_wd_work(9300070, 'The Thinker (visit)') AS x_thinker \gset
SELECT t_wd_place(9300070, 'The Thinker, the casts (visit)') AS x_thinker_casts \gset
SELECT t_wd_place(9300071, 'The Thinker, the cast in Buenos Aires (visit)', -58.3923, -34.6097) AS x_thinker_ba \gset
SELECT t_say(t_cur(:x_thinker_ba), 'part_of', :x_thinker_casts::text, skey => 'cast', rl => 'copy');
SELECT t_wd_work(9300072, 'Dance II (visit)') AS x_dance2 \gset
SELECT t_wd_work(9300073, 'Dance (I) (visit)') AS x_dance1 \gset
SELECT t_say(t_record(12, 'Q9300073', NULL, :x_dance1), 'copy_of', :x_dance2::text, rl => 'version');
INSERT INTO visits (user_id, place_id) VALUES (:x_u14, :x_thinker_ba) RETURNING id AS x_thinker_v \gset
INSERT INTO visits (user_id, work_id) VALUES (:x_u14, :x_dance1) RETURNING id AS x_dance_v \gset
SELECT expect('traveller-112 the cast of The Thinker in Buenos Aires, ticked, is The Thinker seen; Dance (I), a version of Dance II, is its own work',
  (SELECT (seen_work_id = :x_thinker)::text FROM live_visits WHERE id = :x_thinker_v) || '/' || (SELECT (seen_work_id = :x_dance1)::text FROM live_visits WHERE id = :x_dance_v), 'true/true');

-- the part's end: its curator placements retracted, the waiting arrival refused, its travellers and views removed
SELECT count(*) FROM (SELECT t_retract(v.id) FROM claim_versions v JOIN claims c ON c.id = v.claim_id JOIN records r ON r.id = c.record_id
  WHERE r.source_id = 11 AND r.place_id IN (:x_bistecca, :x_smorrebrod, :x_thieb, :x_panforte) AND c.field = 'placed_in' AND v.retracted_at IS NULL) x;
SELECT t_arrive(:x_chapel_rec, 'refused');
DELETE FROM users WHERE id BETWEEN 9301 AND 9399;
DELETE FROM world_views WHERE name LIKE 'visit %';
SELECT expect('traveller-113 the part leaves no view, traveller, release or question of its own',
  (SELECT count(*) FROM world_views WHERE name LIKE 'visit %') || '/' || (SELECT count(*) FROM users WHERE id BETWEEN 9301 AND 9399)
  || '/' || (SELECT count(*) FROM canon_releases WHERE id = 93) || '/' || (SELECT count(*) FROM canon_regions WHERE external_id LIKE 'visit/%')
  || '/' || (SELECT count(*) FROM queue WHERE place_id IN (:x_bistecca, :x_smorrebrod, :x_thieb, :x_panforte, :x_chapel)), '0/0/0/0/0');

-- a traveller reports on a place they were at: at Burgäschisee Ost, one of the prehistoric pile dwellings, a report
-- with no tick of the place is refused; with the tick, it is a proposal a curator answers
BEGIN;
SELECT t_place(9127) AS c_bur \gset
SELECT t_cur(:c_bur) AS c_bur_cur \gset
SELECT t_say(:c_bur_cur, 'name', 'Burgäschisee Ost'), t_say(:c_bur_cur, 'location', pt(7.6697, 47.1686));
INSERT INTO records (source_id, scheme, identifier_id, place_id) SELECT 15, 'tyr', identifier_id, place_id FROM records WHERE id = :c_bur_cur RETURNING id AS c_bur_rep \gset
INSERT INTO claims (record_id, field, statement_key) VALUES (:c_bur_rep, 'visible', '') RETURNING id AS c_bur_c \gset
SELECT expect_error('traveller-114 a report with no tick of the place is refused', format('INSERT INTO claim_versions (claim_id, value_code, asserted_by) VALUES (%s, %L, 3)', :c_bur_c, 'nothing'), '23514');
INSERT INTO visits (user_id, place_id) VALUES (3, :c_bur);
INSERT INTO claim_versions (claim_id, value_code, asserted_by) VALUES (:c_bur_c, 'nothing', 3) RETURNING id AS c_bur_v \gset
SELECT expect('traveller-115 with the tick, the report is a proposal', (SELECT status FROM claim_versions WHERE id = :c_bur_v), 'proposed');
ROLLBACK;

-- a count per kind is over the list of the date the screen shows, and when the visit happened changes none (ADR-0217
-- d8). The Frick Collection showed at the Breuer building on Madison Avenue from 18 March 2021 to 3 March 2024: a 2022
-- visit and a 2025 one, to the building that stands, both count among art museums as of 2023, and neither today
BEGIN;
SELECT t_place() AS vw_frick \gset
SELECT t_say(t_cur(:vw_frick), 'name', 'Frick Madison');
SELECT t_say(t_cur(:vw_frick), 'location', pt(-73.9638, 40.7733));
SELECT t_say(t_cur(:vw_frick), 'admission', 'admitted', 2);
SELECT t_say(t_cur(:vw_frick), 'stood', NULL, 2, '2021-03-18', '2024-03-03');
COMMIT;
SELECT c_visit(:vw_u3, :vw_frick, '2022-05-01');
SELECT c_visit(:vw_u4, :vw_frick, '2025-06-01');
SELECT expect('traveller-116 Frick Madison visited in 2022 and in 2025 counts among art museums for both travellers as of 2023, and for neither today',
  coalesce((SELECT string_agg(kind_id || ':' || places, ',') FROM kind_visits(:vw_u3, int4range(d('2023-06-01'), d('2023-06-01'), '[]'))), 'none')
  || '/' || coalesce((SELECT string_agg(kind_id || ':' || places, ',') FROM kind_visits(:vw_u4, int4range(d('2023-06-01'), d('2023-06-01'), '[]'))), 'none')
  || '/' || coalesce((SELECT string_agg(kind_id || ':' || places, ',') FROM kind_visits(:vw_u3)), 'none') || '/' || coalesce((SELECT string_agg(kind_id || ':' || places, ',') FROM kind_visits(:vw_u4)), 'none'),
  '2:1/2:1/none/none');

-- a region drawn by hand at sea holds its drawing as ground (ADR-0219 d7, ADR-0224 d1)
SELECT w_draw(:vw_v, 'Dogger Bank (view)', box(2.0, 54.3, 3.2, 55.3)) AS vw_dogger \gset
SELECT w_outline(:vw_v);
INSERT INTO visits (user_id, region_key_id) VALUES (:vw_u1, t_view_key(:vw_dogger)) RETURNING id AS vw_dogger_tick \gset
SELECT expect('traveller-117 a sailor''s tick on the Dogger Bank, drawn at sea, is taken: its drawing is its ground and its outline',
  region_has_ground(:vw_dogger) || '/' || (SELECT ST_Equals(geom, box(2.0, 54.3, 3.2, 55.3)) FROM regions WHERE id = :vw_dogger)
  || '/' || (SELECT count(*) FROM visits WHERE id = :vw_dogger_tick) || '/' || (SELECT count(*) FROM view_regions_lacking_ground(:vw_v)), 'true/true/1/0');
-- What a tick visits, a place carried into its kind by a component seen only inside it, the two scopes of a bulk act in
-- the curation log, and the Wadden Sea, an area mostly at sea across three countries. Every case is rolled back; the
-- fixtures are boxes and points around the real places, fixture items Q99400nn and fixture World Heritage ids
-- 9940-9946.

-- a tick on a place that lies within another, by any basis but a pair a curator answered as two places, is a visit to
-- the container, read by one reader (visited_places), never a part in the container's k of N (#2125, ADR-0218 d10).
-- Other parts commit a Palace Square, a Museum Island and their insides at the same coordinates, so each case reads its
-- own places only
BEGIN;
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000994001', 'traveller Visitor 1 (fixture)', 'user') RETURNING id AS site_u1 \gset
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000994002', 'traveller Visitor 2 (fixture)', 'user') RETURNING id AS site_u2 \gset
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000994003', 'traveller Visitor 3 (fixture)', 'user') RETURNING id AS site_u3 \gset
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000994004', 'traveller Visitor 4 (fixture)', 'user') RETURNING id AS site_u4 \gset
-- Yellowstone, a World Heritage Site with UNESCO's outline (fixture box), and Old Faithful, a geyser inside it that
-- no kind holds
SELECT t_place() AS site_ys, t_place() AS site_of \gset
SELECT t_record(1, '9941', :site_ys) AS site_ys_rec \gset
SELECT t_say(:site_ys_rec, 'name', 'Yellowstone National Park'), t_say(:site_ys_rec, 'location', pt(-110.5, 44.6)),
       t_say(:site_ys_rec, 'outline', ST_AsText(box(-111.15, 44.13, -109.83, 45.11))), t_say(:site_ys_rec, 'listed', NULL, 1, '1978-09');
SELECT t_record(12, 'Q9940001', :site_of) AS site_of_rec \gset
SELECT t_say(:site_of_rec, 'name', 'Old Faithful'), t_say(:site_of_rec, 'location', pt(-110.8281, 44.4605));
-- Museum Island, its two museums stated its members, and the James-Simon-Galerie, its entrance building, a point
-- inside its outline that is no part of it
SELECT t_place() AS site_mi, t_place() AS site_neues, t_place() AS site_perg, t_place() AS site_jsg \gset
SELECT t_record(1, '9943', :site_mi) AS site_mi_rec \gset
SELECT t_say(:site_mi_rec, 'name', 'Museum Island'), t_say(:site_mi_rec, 'outline', ST_AsText(box(13.3925, 52.5165, 13.4025, 52.5225))),
       t_say(:site_mi_rec, 'listed', NULL, 1, '1999-12');
SELECT t_say(t_cur(:site_neues), 'name', 'Neues Museum'), t_say(t_cur(:site_neues), 'location', pt(13.3979, 52.5200)),
       t_say(t_cur(:site_neues), 'part_of', :site_mi::text, skey => 'museum-island', rl => 'member');
SELECT t_say(t_cur(:site_perg), 'name', 'Pergamonmuseum'), t_say(t_cur(:site_perg), 'location', pt(13.3966, 52.5212)),
       t_say(t_cur(:site_perg), 'part_of', :site_mi::text, skey => 'museum-island', rl => 'member');
SELECT t_say(t_record(12, 'Q9940003', :site_jsg), 'name', 'James-Simon-Galerie'), t_say(t_record(12, 'Q9940003', :site_jsg), 'location', pt(13.3958, 52.5194));
-- Palace Square, a square of Squares & streets, and the Alexander Column on it, a monument (gated; fixture items)
SELECT t_place() AS site_sq, t_place() AS site_col \gset
SELECT t_record(9, 'Q9940004', :site_sq) AS site_sq_rec, t_record(6, 'Q9940005', :site_col) AS site_col_rec \gset
SELECT t_say(:site_sq_rec, 'name', 'Palace Square'), t_say(:site_sq_rec, 'outline', ST_AsText(box(30.3135, 59.9375, 30.3185, 59.9405))),
       t_say(:site_sq_rec, 'type', 'square', 9);
SELECT t_say(:site_col_rec, 'name', 'Alexander Column'), t_say(:site_col_rec, 'location', pt(30.3158, 59.9391));
SELECT t_arrive(:site_sq_rec, 'accepted'), t_arrive(:site_col_rec, 'accepted');
-- Villa d'Este and Villa Adriana, two World Heritage Sites 4 km apart, each given the same outline of Tivoli by a
-- source (fixture): one outline, so the two may be one place until a curator says
SELECT t_place() AS site_este, t_place() AS site_adr \gset
SELECT t_record(1, '9944', :site_este) AS site_este_rec, t_record(1, '9945', :site_adr) AS site_adr_rec \gset
SELECT t_say(:site_este_rec, 'name', 'Villa d''Este'), t_say(:site_este_rec, 'outline', ST_AsText(box(12.77, 41.93, 12.83, 41.98))),
       t_say(:site_este_rec, 'listed', NULL, 1, '2001-12');
SELECT t_say(:site_adr_rec, 'name', 'Villa Adriana'), t_say(:site_adr_rec, 'outline', ST_AsText(box(12.77, 41.93, 12.83, 41.98))),
       t_say(:site_adr_rec, 'listed', NULL, 1, '1999-12');
SELECT settle_now();
INSERT INTO visits (user_id, place_id) VALUES (:site_u1, :site_of), (:site_u2, :site_jsg), (:site_u3, :site_col), (:site_u4, :site_sq);
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('traveller-118 a tick at Old Faithful is a visit to Yellowstone, which lies around it, and counts it among World Heritage Sites; Yellowstone is no whole, so no k of N moves',
  (SELECT string_agg(DISTINCT p.name, ',' ORDER BY p.name) FROM visited_places vp JOIN places p ON p.id = vp.place_id WHERE vp.user_id = :site_u1)
  || '/' || (SELECT basis FROM lies_within WHERE inner_id = :site_of AND outer_id = :site_ys)
  || '/' || (SELECT string_agg(kind_id || ':' || places, ',' ORDER BY kind_id) FROM kind_visits(:site_u1))
  || '/' || (SELECT count(*) FROM whole_progress(:site_u1, :site_ys)),
  'Old Faithful,Yellowstone National Park/point/1:1/0');
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('traveller-119 a tick on the James-Simon-Galerie visits Museum Island, and its k of N stays 0 of 2: the gallery is no member of it',
  (SELECT string_agg(DISTINCT p.name, ',' ORDER BY p.name) FROM visited_places vp JOIN places p ON p.id = vp.place_id
    WHERE vp.user_id = :site_u2 AND vp.place_id IN (:site_mi, :site_neues, :site_perg, :site_jsg))
  || '/' || (SELECT k || ' of ' || n FROM whole_progress(:site_u2, :site_mi)),
  'James-Simon-Galerie,Museum Island/0 of 2');
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('traveller-120 a tick on the Alexander Column visits Palace Square; a tick on the square visits no column on it',
  (SELECT string_agg(DISTINCT p.name, ',' ORDER BY p.name) FROM visited_places vp JOIN places p ON p.id = vp.place_id
    WHERE vp.user_id = :site_u3 AND vp.place_id IN (:site_sq, :site_col))
  || '/' || (SELECT string_agg(DISTINCT p.name, ',' ORDER BY p.name) FROM visited_places vp JOIN places p ON p.id = vp.place_id
              WHERE vp.user_id = :site_u4 AND vp.place_id IN (:site_sq, :site_col)),
  'Alexander Column,Palace Square/Palace Square');
INSERT INTO visits (user_id, place_id) VALUES (:site_u1, :site_este);
SELECT expect('traveller-121 two places with one outline are one row of basis mutual, asked in the queue, and until a curator answers a tick visits only the place ticked: a day at Villa d''Este never counts Villa Adriana',
  (SELECT string_agg(basis, ',') FROM lies_within WHERE (inner_id, outer_id) IN ((:site_este, :site_adr), (:site_adr, :site_este)))
  || '/' || (SELECT count(*) FROM queue WHERE ask = 'mutual' AND place_id IN (:site_este, :site_adr))
  || '/' || (SELECT string_agg(DISTINCT p.name, ',' ORDER BY p.name) FROM visited_places vp JOIN places p ON p.id = vp.place_id
              WHERE vp.user_id = :site_u1 AND vp.place_id IN (:site_este, :site_adr)),
  'mutual/1/Villa d''Este');
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', :site_este, :site_adr, 'curator', 'curator', 1, 'unrelated', 1, now(), now());
SELECT expect('traveller-122 a pair a curator answered as two places carries nothing either: the tick at Villa d''Este still visits Villa d''Este alone, and the queue asks no more',
  (SELECT count(*) FROM queue WHERE ask = 'mutual' AND place_id IN (:site_este, :site_adr))
  || '/' || (SELECT string_agg(DISTINCT p.name, ',' ORDER BY p.name) FROM visited_places vp JOIN places p ON p.id = vp.place_id
              WHERE vp.user_id = :site_u1 AND vp.place_id IN (:site_este, :site_adr)),
  '0/Villa d''Este');
-- a tick on a whole that is itself a part: Hadrian's Wall, a series of forts within the Frontiers of the Roman Empire,
-- is no leaf of the Frontiers, which hold its forts; and a fort taken off the list in 2010 (fixture) visits neither
SELECT t_place() AS site_fre, t_place() AS site_hw, t_place() AS site_house, t_place() AS site_bird, t_place() AS site_gone \gset
SELECT t_say(t_cur(:site_fre), 'name', 'Frontiers of the Roman Empire (Visitor fixture)'), t_say(t_cur(:site_hw), 'name', 'Hadrian''s Wall (Visitor fixture)');
SELECT t_say(t_cur(:site_house), 'name', 'Housesteads Roman Fort'), t_say(t_cur(:site_house), 'location', pt(-2.3306, 55.0134)),
       t_say(t_cur(:site_bird), 'name', 'Birdoswald Roman Fort'), t_say(t_cur(:site_bird), 'location', pt(-2.6024, 54.9893)),
       t_say(t_cur(:site_gone), 'name', 'a fort taken off the list (fixture)'), t_say(t_cur(:site_gone), 'location', pt(-2.0, 55.0));
SELECT settle_now();
SELECT t_say(t_cur(:site_hw), 'part_of', :site_fre::text, skey => 'fre', rl => 'component'),
       t_say(t_cur(:site_house), 'part_of', :site_hw::text, skey => 'hw', rl => 'member'),
       t_say(t_cur(:site_bird), 'part_of', :site_hw::text, skey => 'hw', rl => 'member'),
       t_say(t_cur(:site_gone), 'part_of', :site_hw::text, vfrom => '1987', vuntil => '2010', skey => 'hw', rl => 'member');
SELECT settle_now();
INSERT INTO visits (user_id, place_id) VALUES (:site_u2, :site_hw), (:site_u3, :site_gone);
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('traveller-123 a tick on Hadrian''s Wall itself visits the Frontiers, which hold all of its forts though not the Wall; a fort taken off the list in 2010 visits neither today',
  (SELECT shape FROM places WHERE id = :site_hw) || '/' || (SELECT count(*) FROM whole_leaves WHERE whole_id = :site_fre AND leaf_id = :site_hw)
  || '/' || (SELECT string_agg(DISTINCT p.name, ',' ORDER BY p.name) FROM visited_places vp JOIN places p ON p.id = vp.place_id
              WHERE vp.user_id = :site_u2 AND vp.place_id IN (:site_fre, :site_hw, :site_house, :site_bird))
  || '/' || (SELECT string_agg(DISTINCT p.name, ',' ORDER BY p.name) FROM visited_places vp JOIN places p ON p.id = vp.place_id
              WHERE vp.user_id = :site_u3 AND vp.place_id IN (:site_fre, :site_hw, :site_gone)),
  'none/0/Frontiers of the Roman Empire (Visitor fixture),Hadrian''s Wall (Visitor fixture)/a fort taken off the list (fixture)');
ROLLBACK;

-- Maman, one whole of its casts at the Guggenheim Bilbao and in Ottawa (fixture points)
BEGIN;
SELECT t_place(41094) AS cur_maman, t_place(41095) AS cur_mb, t_place(41096) AS cur_mo \gset
SELECT t_say(t_cur(:cur_maman), 'name', 'Maman (curation)');
SELECT t_say(t_cur(:cur_mb), 'name', 'Maman, Bilbao (curation)'), t_say(t_cur(:cur_mb), 'location', pt(-2.9340, 43.2687));
SELECT t_say(t_cur(:cur_mo), 'name', 'Maman, Ottawa (curation)'), t_say(t_cur(:cur_mo), 'location', pt(-75.6984, 45.4295));
SELECT t_say(t_cur(x), 'part_of', :cur_maman::text, skey => 'cast', rl => 'copy') FROM unnest(ARRAY[:cur_mb, :cur_mo]) x;
SELECT settle_now();
INSERT INTO visits (user_id, place_id) VALUES (2, :cur_mb);
SELECT expect('traveller-124 a tick on the Bilbao cast visits the cast and Maman, the whole the Ottawa cast is one of',
  (SELECT string_agg(place_id::text, ',' ORDER BY place_id) FROM visited_places WHERE user_id = 2 AND ticked_id = :cur_mb), :cur_maman || ',' || :cur_mb);
ROLLBACK;

-- ---------------------------------------------------------------- a traveller's rows are found by traveller, never by scanning every traveller's
-- A traveller's page reads their visits by traveller, and a delete follows each foreign key of a traveller's table
-- that acts on it (an erasure into the visits, their answers, trips, walks and suggestions; a view's deletion into
-- the ticks its change rows name): each is a lookup led by an index, so it costs the rows it finds at any number of
-- travellers
BEGIN;
SET LOCAL enable_seqscan = off;
SELECT expect('traveller-280 a traveller''s visits, merged as a reader counts them, are looked up by traveller and scan no other traveller''s visits',
  (t_plan('SELECT * FROM live_visits WHERE user_id = 2') ~ 'Index Cond: \(user_id = 2\)')::text || '/' || (t_plan('SELECT * FROM live_visits WHERE user_id = 2') ~ 'Seq Scan on visits')::text,
  'true/false');
SELECT expect('traveller-281 every foreign key of a traveller''s table that a delete acts on is led by an index on its column (an erasure''s visits, answers, trips, walks and suggestions; the ticks a region change names)',
  (SELECT coalesce(string_agg(c.conname, ',' ORDER BY c.conname), '')
     FROM pg_constraint c
    WHERE c.contype = 'f'
      AND c.conrelid::regclass::text IN ('visits', 'visit_trips', 'visit_answers', 'visit_walks', 'new_badge_views', 'suggestions')
      AND c.confdeltype IN ('c', 'n', 'd')
      AND NOT EXISTS (SELECT 1 FROM pg_index i
                       WHERE i.indrelid = c.conrelid AND i.indkey[0] = c.conkey[1]
                         AND (i.indpred IS NULL
                              OR pg_get_expr(i.indpred, i.indrelid) = format('(%I IS NOT NULL)', (SELECT a.attname FROM pg_attribute a WHERE a.attrelid = c.conrelid AND a.attnum = c.conkey[1])))))
  , '');
ROLLBACK;
SELECT expect('traveller-282 the part leaves nothing behind: the planner''s settings as they were',
  current_setting('enable_seqscan'), 'on');

-- A traveller's visits name their places by key, so the place each tick names, and the section a walk is on, are each
-- probed by that key: a join the planner hashes reads every place of the catalogue to answer a traveller's few ticks
BEGIN;
SET LOCAL enable_nestloop = off;
SET LOCAL enable_seqscan = off;
SELECT expect('traveller-283 a traveller''s visits, grouped as a reader counts them when they are derived, probe each ticked place by its key and read no other place, whatever join the planner would rather make',
  (t_plan('SELECT * FROM visit_groups(2, NULL)') ~ 'Index Cond: \(id = v\.place_id\)')::text, 'true');
ROLLBACK;
SELECT expect('traveller-284 a whole''s "k of N" reads what the traveller visited once, and only of the whole and its leaves; the stretches a traveller walked are derived probing each walked section''s line by its key, and read from the stored rows',
  (SELECT count(*) FROM regexp_matches(pg_get_functiondef('whole_progress'::regproc), 'visited_places', 'g'))
  || '/' || (pg_get_functiondef('whole_progress'::regproc) ~ 'vp\.place_id IN \(SELECT l\.leaf_id FROM leaves l\)')
  || '/' || (pg_get_functiondef('walked_of'::regproc) ~ 'SELECT p\.line FROM places p WHERE p\.id = lv\.place_id')
  || '/' || (pg_get_functiondef('walked_stretches'::regproc) ~ 'FROM traveller_walked w WHERE w\.user_id = p_user'),
  '1/true/true/true');
SELECT expect('traveller-285 the cases above leave nothing behind: the planner''s settings as they were',
  current_setting('enable_nestloop') || '/' || current_setting('enable_seqscan'), 'on/on');

-- A traveller's ticks, and what they reach, are stored rows (traveller_ticks, traveller_reach): a reader reads them,
-- and composes none of the merges, ties and casts a tick's survivor is derived through
SELECT expect('traveller-286 what a traveller has been to is a read of their stored reach: no visit is read to answer it',
  (SELECT count(*) FROM regexp_matches(t_plan('SELECT * FROM visited_places WHERE user_id = 2'), ' on visits ', 'g'))
  || '/' || (t_plan('SELECT * FROM visited_places WHERE user_id = 2') ~ 'traveller_reach'), '0/true');
SELECT expect('traveller-287 what a traveller has seen is read from their stored sightings, the visits read only for the region or point a where names',
  (t_plan('SELECT * FROM seen_subjects(2)') ~ 'on traveller_seen') || '/' || (SELECT count(*) FROM regexp_matches(t_plan('SELECT * FROM seen_subjects(2)'), ' on visits ', 'g')),
  'true/2');
BEGIN;
SET LOCAL enable_seqscan = off;
SELECT expect('traveller-288 the work a cast standing as a place counts as seen is read from the stored ticks, never from the place''s statements; deriving it reads only the place''s part-of statements',
  (t_plan('SELECT seen_work_id FROM live_visits WHERE user_id = 2') ~ 'claims')
  || '/' || (t_plan('SELECT seen_work_id FROM live_visits WHERE user_id = 2') ~ 'traveller_ticks')
  || '/' || (t_plan('SELECT * FROM visit_groups(2, NULL)') ~ 'claims_part_of'), 'false/true/true');
SELECT expect('traveller-330 a traveller''s write finds their own tick groups on the places and works it touched by the place or work and the traveller together, reading no other traveller''s groups (tick_closure())',
  (t_plan('SELECT t.id FROM traveller_ticks t WHERE t.place_id = 7 AND t.user_id = 5') ~ 'Index Cond: \(\(place_id = 7\) AND \(user_id = 5\)\)')
  || '/' || (t_plan('SELECT t.id FROM traveller_ticks t WHERE t.work_id = 7 AND t.user_id = 5') ~ 'Index Cond: \(\(work_id = 7\) AND \(user_id = 5\)\)'),
  'true/true');
ROLLBACK;

-- ---------------------------------------------------------------- a traveller's stored state
-- A traveller's ticks, what they reach, their ground and their paint are stored rows of their own: the first write
-- derives them whole, each next write of theirs derives in place what it touched, a catalogue event marks the
-- travellers it reaches and the background pass derives them whole, and the check (traveller_drift()) derives a traveller again from scratch and finds
-- the stored rows the same
BEGIN;
INSERT INTO users (id, uuid, display_name, role) VALUES
  (90001, '00000000-0000-4000-8000-000000090001', 'traveller whose state is stored (fixture)', 'user'),
  (90002, '00000000-0000-4000-8000-000000090002', 'traveller who erases the account (fixture)', 'user');
SELECT array_agg(s.p ORDER BY s.p) AS st_p FROM (
  SELECT DISTINCT pc.place_id AS p FROM place_canon pc JOIN places x ON x.id = pc.place_id AND x.merged_into_id IS NULL
   WHERE pc.release_id = current_release() AND pc.listing = 'offered' AND pc.by_ground AND place_tickable(pc.place_id)
     AND NOT EXISTS (SELECT 1 FROM visits v WHERE v.place_id = pc.place_id)
   ORDER BY 1 LIMIT 4) s \gset
SELECT count(*) AS st_dirty0 FROM dirty_places \gset
SELECT string_agg(s.user_id || ':' || s.ctid::text, ',' ORDER BY s.user_id) AS st_others0 FROM traveller_state s \gset
INSERT INTO visits (user_id, place_id) VALUES (90001, (:'st_p'::int[])[1]) RETURNING id AS st_v1 \gset
SELECT ctid::text AS st_g1 FROM traveller_state WHERE user_id = 90001 \gset
INSERT INTO visits (user_id, place_id) VALUES (90001, (:'st_p'::int[])[2]) RETURNING id AS st_v2 \gset
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:st_v2, '2019-05');
SELECT expect('traveller-300 a traveller''s first tick derives their state whole, and each next write of theirs derives in place what it touched, the state row as the first wrote it',
  (SELECT (s.ctid::text = :'st_g1') || '/' || (SELECT count(*) FROM live_visits WHERE user_id = 90001) || '/' || (SELECT count(*) FROM traveller_drift(90001))
     FROM traveller_state s WHERE s.user_id = 90001),
  'true/2/0');
SELECT expect('traveller-301 a traveller''s writes mark nothing of the catalogue and derive no other traveller again: every other traveller''s state row stays as it was',
  ((SELECT count(*) FROM dirty_places) - :st_dirty0) || '/'
  || ((SELECT string_agg(s.user_id || ':' || s.ctid::text, ',' ORDER BY s.user_id) FROM traveller_state s WHERE s.user_id <> 90001) IS NOT DISTINCT FROM :'st_others0'),
  '0/true');
-- a setting a session of the application may write is no statement of settle's: a tick written under it is still the
-- traveller's own, derived in place
SAVEPOINT st_setting;
SELECT set_config('tyr.ticks_moved_by', 'a session of the application', true) IS NOT NULL AS st_set \gset
INSERT INTO visits (user_id, place_id) VALUES (90001, (:'st_p'::int[])[4]) RETURNING id AS st_v_set \gset
SELECT expect('traveller-454 a session''s setting never switches a traveller''s own tick to the background: the tick derives in place and the traveller stays unmarked',
  traveller_marked(90001) || '/' || (SELECT count(*) FROM traveller_ticks t WHERE t.user_id = 90001 AND :st_v_set = ANY (t.visit_ids)), 'false/1');
ROLLBACK TO SAVEPOINT st_setting;
-- two pins on one point are one tick; the first taken, the tick is the second's
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (90001, 'a pin (fixture)', ST_SetSRID(ST_MakePoint(12.57, 55.68), 4326), 100, 'map') RETURNING id AS st_pin1 \gset
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (90001, 'the same pin again (fixture)', ST_SetSRID(ST_MakePoint(12.57, 55.68), 4326), 100, 'map') RETURNING id AS st_pin2 \gset
SELECT count(*) || ':' || min(cardinality(t.visit_ids)) AS st_pins FROM live_visits t WHERE t.user_id = 90001 AND t.own_point_location IS NOT NULL \gset
DELETE FROM visits WHERE id = :st_pin1;
SELECT expect('traveller-302 two pins on one point are one tick, written one after the other; the first taken, the tick is the second''s',
  :'st_pins' || ' ' || (SELECT string_agg(t.id::text, ',') FROM live_visits t WHERE t.user_id = 90001 AND t.own_point_location IS NOT NULL),
  '1:2 ' || :st_pin2);
-- a third place ticked, then folded into the first: the two ticks are one at the statement; untick the folded one and
-- tick it again, and the new tick joins the first's group in place
INSERT INTO visits (user_id, place_id) VALUES (90001, (:'st_p'::int[])[3]) RETURNING id AS st_v3 \gset
UPDATE places SET merged_into_id = (:'st_p'::int[])[1] WHERE id = (:'st_p'::int[])[3];
SELECT settle_now();
SELECT traveller_marked(90001)::text AS st_fold_marked \gset
SELECT t_settle_travellers(100000) >= 1 AS st_fold_settled \gset
SELECT expect('traveller-303 a place folded into one the traveller ticked marks the traveller, and the background pass derives them again whole: their two ticks are one',
  (SELECT cardinality(t.visit_ids) || '/' || :'st_fold_marked' || '/' || (s.ctid::text <> :'st_g1') FROM traveller_state s JOIN traveller_ticks t ON t.user_id = s.user_id
    WHERE s.user_id = 90001 AND t.place_id = (:'st_p'::int[])[1]),
  '2/true/true');
DELETE FROM visits WHERE id = :st_v3;
INSERT INTO visits (user_id, place_id) VALUES (90001, (:'st_p'::int[])[3]) RETURNING id AS st_v3b \gset
SELECT expect('traveller-304 a tick on a place folded into a ticked one joins that tick in place: one tick of two visits, the first''s',
  (SELECT t.id || '/' || cardinality(t.visit_ids) FROM traveller_basis(90001) s JOIN traveller_ticks t ON t.user_id = s.user_id
    WHERE t.place_id = (:'st_p'::int[])[1]),
  :st_v1 || '/2');
SELECT expect('traveller-305 after the writes and the fold, the traveller''s stored tick groups are those derived from scratch',
  (SELECT count(*) FROM traveller_drift(90001) d WHERE d.family = 'ticks')::text, '0');
SELECT expect('traveller-306 and so is what they reach',
  (SELECT count(*) FROM traveller_drift(90001) d WHERE d.family = 'reach')::text, '0');
SELECT expect('traveller-307 and their ground, a dated trip''s rows carrying its days',
  (SELECT count(*) FROM traveller_drift(90001) d WHERE d.family = 'ground')
  || '/' || (SELECT count(*) FROM traveller_basis(90001) s JOIN traveller_ground g ON g.user_id = s.user_id WHERE g.visit_id = :st_v2 AND g.trip_days IS NOT NULL),
  '0/' || (SELECT count(*) FROM traveller_basis(90001) s JOIN traveller_ground g ON g.user_id = s.user_id WHERE g.visit_id = :st_v2));
SELECT expect('traveller-308 and their paint, and every point of view they may pick, and their state row stands on today''s ground',
  (SELECT count(*) FILTER (WHERE d.family = 'paint') || '/' || count(*) FILTER (WHERE d.family = 'pov') || '/' || count(*) FILTER (WHERE d.family = 'state')
     FROM traveller_drift(90001) d),
  '0/0/0');
SELECT expect('traveller-309 the map, the ground and the visits are read from the stored rows: the paint and visited_places as stored, live_visits'' ticks the stored groups',
  ((SELECT count(*) FROM visit_paint(90001)) = (SELECT count(*) FROM traveller_basis(90001) s
                                                 JOIN traveller_paint p ON p.user_id = s.user_id AND p.valid_days @> s.day))
  || '/' || ((SELECT count(*) FROM live_visits WHERE user_id = 90001) = (SELECT count(*) FROM traveller_basis(90001) s JOIN traveller_ticks t ON t.user_id = s.user_id)),
  'true/true');
-- an erased traveller keeps no stored row
INSERT INTO visits (user_id, place_id) VALUES (90002, (:'st_p'::int[])[1]), (90002, (:'st_p'::int[])[2]);
-- and walked the Lapland trail's first stage whole: its lake shore walked, and each place ticked seen where it stands
INSERT INTO visits (user_id, place_id) VALUES (90002, :x_stage1) RETURNING id AS st_u2_stage \gset
INSERT INTO visit_walks (visit_id, user_id, walked_all) VALUES (:st_u2_stage, 90002, true);
SELECT count(*) AS st_u2_rows FROM traveller_state s JOIN traveller_ticks t ON t.user_id = s.user_id WHERE s.user_id = 90002 \gset
SELECT ((SELECT count(*) FROM traveller_seen_ground WHERE user_id = 90002) > 0) || ':' || ((SELECT count(*) FROM traveller_walked WHERE user_id = 90002) > 0) AS st_u2_seen_walked \gset
DELETE FROM users WHERE id = 90002;
SELECT expect('traveller-310 an erased traveller holds no row in any table of a traveller''s stored state',
  :st_u2_rows || ' ' || :'st_u2_seen_walked' || ' ' || (SELECT count(*) FROM traveller_state WHERE user_id = 90002) || '/' || (SELECT count(*) FROM traveller_marks WHERE user_id = 90002)
  || '/' || (SELECT count(*) FROM traveller_ticks WHERE user_id = 90002)
  || '/' || (SELECT count(*) FROM traveller_reach WHERE user_id = 90002) || '/' || (SELECT count(*) FROM traveller_ground WHERE user_id = 90002)
  || '/' || (SELECT count(*) FROM traveller_paint WHERE user_id = 90002) || '/' || (SELECT count(*) FROM traveller_ground_pov WHERE user_id = 90002)
  || '/' || (SELECT count(*) FROM traveller_paint_pov WHERE user_id = 90002) || '/' || (SELECT count(*) FROM traveller_seen WHERE user_id = 90002)
  || '/' || (SELECT count(*) FROM traveller_seen_ground WHERE user_id = 90002) || '/' || (SELECT count(*) FROM traveller_walked WHERE user_id = 90002),
  '3 true:true 0/0/0/0/0/0/0/0/0/0/0');
-- a traveller with a row in every table of the catalogue that holds a traveller's rows by user_id (their state row, a
-- pending mark, their ticks and what they reach, their ground and paint, Neapolis Scythica in Simferopol visited in
-- 2013 read otherwise under Ukraine's point of view, what they saw and where, the stretch they walked), erased: no such
-- table, as the catalogue lists them, keeps a row of theirs
CREATE OR REPLACE FUNCTION st_rows_of(u int) RETURNS TABLE (relname text, n bigint) LANGUAGE plpgsql AS $$
DECLARE
  t text;
BEGIN
  FOR t IN SELECT c.relname FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace AND s.nspname = 'public'
            WHERE c.relkind = 'r' AND NOT c.relispartition AND c.relname LIKE 'traveller\_%'
              AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'user_id' AND NOT a.attisdropped)
            ORDER BY 1 LOOP
    relname := t;
    EXECUTE format('SELECT count(*) FROM %I WHERE user_id = $1', t) INTO n USING u;
    RETURN NEXT;
  END LOOP;
END $$;
SELECT t_wd_place(977600001, 'Neapolis Scythica, Simferopol (fixture)', 34.08, 44.96) AS st_neapolis \gset
SELECT settle_now();
SELECT t_user(97760, 'traveller who erases a full account (fixture)');
INSERT INTO visits (user_id, place_id) VALUES (97760, :st_neapolis) RETURNING id AS st_full_crimea \gset
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:st_full_crimea, '2013-07');
INSERT INTO visits (user_id, place_id) VALUES (97760, :x_stage1) RETURNING id AS st_full_stage \gset
INSERT INTO visit_walks (visit_id, user_id, walked_all) VALUES (:st_full_stage, 97760, true);
SELECT reach_travellers(ARRAY[97760], 'catalogue');
SELECT coalesce(string_agg(r.relname, ',' ORDER BY r.relname) FILTER (WHERE r.n = 0), 'none') AS st_full_empty, count(*) AS st_full_tables FROM st_rows_of(97760) r \gset
DELETE FROM users WHERE id = 97760;
SELECT expect('traveller-460 a traveller holding a row in every table of a traveller''s rows the catalogue lists, erased: none of those tables keeps a row of theirs',
  :'st_full_empty' || ' / ' || (SELECT coalesce(string_agg(r.relname, ',' ORDER BY r.relname) FILTER (WHERE r.n > 0), 'none') FROM st_rows_of(97760) r)
  || ' / ' || (:st_full_tables >= 11), 'none / none / true');
DROP FUNCTION st_rows_of(int);
-- a place whose leaf one release of the time axis gives and another moves (Dubrovnik on Yugoslavia's leaf until a
-- release of Croatia speaks): its tick stands on each leaf over the days of the release that gives it
SELECT a.place_id AS st_shift, a.release_id AS st_old_rel, a.region_id AS st_old_leaf, b.region_id AS st_new_leaf,
       (SELECT u.read_day FROM traveller_basis_stretches u WHERE u.basis_id = s.basis_id AND u.release_id = a.release_id LIMIT 1) AS st_old_day
  FROM traveller_basis(90001) s
  JOIN place_canon a ON a.release_id IN (SELECT u.release_id FROM traveller_basis_stretches u WHERE u.basis_id = s.basis_id)
   AND a.release_id <> current_release() AND a.by_ground AND a.listing = 'offered'
  JOIN place_canon b ON b.place_id = a.place_id AND b.release_id = current_release() AND b.by_ground AND b.listing = 'offered' AND b.region_id <> a.region_id
 WHERE place_tickable(a.place_id) AND a.days = '{(,)}' AND b.days = '{(,)}'
   AND NOT EXISTS (SELECT 1 FROM visits v WHERE v.user_id = 90001 AND v.place_id = a.place_id)
   AND (SELECT count(*) FROM place_canon c WHERE c.place_id = a.place_id AND c.release_id IN (a.release_id, b.release_id) AND c.by_ground) = 2
   AND EXISTS (SELECT 1 FROM shapes h WHERE h.release_id = a.release_id AND h.canon_region_id = a.region_id)
 ORDER BY a.place_id LIMIT 1 \gset
INSERT INTO visits (user_id, place_id) VALUES (90001, :st_shift) RETURNING id AS st_v_shift \gset
SELECT expect('traveller-320 a tick on a place two releases put on two leaves stands on each over the days its release speaks for, a row a stretch of agreeing days, and the map of today reads today''s leaf',
  (SELECT (count(DISTINCT g.region_id) >= 2) || '/' || count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM place_canon c WHERE c.place_id = :st_shift AND c.by_ground AND c.region_id = g.region_id
                                                                                         AND c.release_id = current_release(int4range(coalesce(upper(g.valid_days) - 1, lower(g.valid_days)),
                                                                                                                                       coalesce(upper(g.valid_days), lower(g.valid_days) + 1)))))
     FROM traveller_basis(90001) s JOIN traveller_ground g ON g.user_id = s.user_id WHERE g.visit_id = :st_v_shift)
  || '/' || (SELECT string_agg(DISTINCT (g.region_id = :st_new_leaf)::text, ',') FROM visit_ground(90001) g WHERE g.visit_id = :st_v_shift),
  'true/0/true');
SELECT expect('traveller-321 the map of a day of the earlier release (a trip''s period map) reads the stored rows holding that day: the tick on the leaf of that release, painted visited there',
  (SELECT string_agg(DISTINCT (g.region_id = :st_old_leaf)::text, ',') FROM visit_ground_on(90001, :st_old_day) g WHERE g.visit_id = :st_v_shift)
  || '/' || coalesce((SELECT p.paint FROM visit_paint_on(90001, :st_old_day) p WHERE p.region_id = :st_old_leaf), 'none'),
  'true/visited');
SELECT expect('traveller-322 the stored ground over time holds a tick''s row once a day, and the time axis speaks for every day once',
  (SELECT count(*) FROM traveller_basis(90001) s JOIN traveller_ground a ON a.user_id = s.user_id JOIN traveller_ground b ON b.user_id = a.user_id AND b.visit_id = a.visit_id
     AND b.region_id IS NOT DISTINCT FROM a.region_id AND b.place_id IS NOT DISTINCT FROM a.place_id AND b.state = a.state
     AND b.trip_days IS NOT DISTINCT FROM a.trip_days AND b.ctid < a.ctid AND b.valid_days && a.valid_days)
  || '/' || (SELECT (SELECT range_agg(u.days) FROM traveller_basis_stretches u WHERE u.basis_id = s.basis_id) = '{(,)}'::int4multirange
                    AND (SELECT sum(upper(u.days) - lower(u.days)) FROM traveller_basis_stretches u
                          WHERE u.basis_id = s.basis_id AND NOT upper_inf(u.days) AND NOT lower_inf(u.days))
                        IS NOT DISTINCT FROM (SELECT upper(range_merge(range_agg(u.days))) - lower(range_merge(range_agg(u.days))) FROM traveller_basis_stretches u
                                               WHERE u.basis_id = s.basis_id AND NOT upper_inf(u.days) AND NOT lower_inf(u.days))
               FROM traveller_basis(90001) s),
  '0/true');
SELECT expect('traveller-323 the tile of a day draws the release that speaks for it: the earlier release''s leaf, as its own tile does',
  (SELECT (tile_canon_regions(5, t.x, t.y, json_build_object('day', :st_old_day)) = tile_canon_regions(5, t.x, t.y, json_build_object('release_id', :st_old_rel)))
          || '/' || (length(tile_canon_regions(5, t.x, t.y, json_build_object('day', :st_old_day))) > 0)
          || '/' || (tile_canon_regions(5, t.x, t.y, json_build_object('day', :st_old_day)) IS DISTINCT FROM tile_canon_regions(5, t.x, t.y, '{}'::json))
     FROM (SELECT floor((ST_X(h.anchor_point) + 180) / 360 * 32)::int AS x,
                  floor((1 - ln(tan(radians(ST_Y(h.anchor_point))) + 1 / cos(radians(ST_Y(h.anchor_point)))) / pi()) / 2 * 32)::int AS y
             FROM shapes h WHERE h.release_id = :st_old_rel AND h.canon_region_id = :st_old_leaf) t),
  'true/true/true');
SELECT expect('traveller-324 the dated reads are read from the stored rows over time: a 2019 trip''s ground on its own day, the countries of 2019, the map by the end of 2019',
  (SELECT count(*) FROM trip_ground(90001, edtf_days('2019', '2019'), edtf_day('2019', false)) g WHERE g.visit_id = :st_v2) || '/'
  || ((SELECT count(*) FROM countries_in(90001, edtf_days('2019', '2019'))) > 0) || '/'
  || ((SELECT count(*) FROM map_by(90001, edtf_day('2019', false))) > 0),
  (SELECT count(DISTINCT (g.region_id, g.state, g.place_id, g.view_region_id)) FROM traveller_basis(90001) s JOIN traveller_ground g ON g.user_id = s.user_id
    WHERE g.visit_id = :st_v2 AND g.valid_days @> edtf_day('2019', false)) || '/true/true');
ROLLBACK;
-- a region's change may say it gained children: the longest act a change row names
SELECT expect('traveller-312 a change row of a region that gained children can be written as it is said: its act holds the longest word the vocabulary has',
  (SELECT (a.atttypmod - 4) || '/' || (SELECT max(length(m[1])) FROM regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') m)
     FROM pg_attribute a JOIN pg_constraint c ON c.conrelid = a.attrelid AND c.conname = 'region_changes_act_check'
    WHERE a.attrelid = 'region_changes'::regclass AND a.attname = 'act'),
  '15/15');
SELECT expect('traveller-313 the stored state''s cases leave nothing behind: no fixture traveller, no row of theirs, no place folded',
  (SELECT count(*) FROM users WHERE id BETWEEN 90000 AND 91999) || '/' || (SELECT count(*) FROM traveller_state WHERE user_id BETWEEN 90000 AND 91999)
  || '/' || (SELECT count(*) FROM traveller_marks WHERE user_id BETWEEN 90000 AND 91999)
  || '/' || (SELECT count(*) FROM places WHERE id = ANY (:'st_p'::int[]) AND merged_into_id IS NOT NULL),
  '0/0/0/0');

-- ---------------------------------------------------------------- a rare event's travellers derived by the background pass
-- A rare event marks the travellers it reaches (reach_travellers()), and nothing is derived in its transaction: the
-- traveller reads the rows before it, whole, and their own writes derive in place on them, until the background pass
-- (t_settle_travellers()) derives them again whole. The check finds them in step after.
BEGIN;
INSERT INTO users (id, uuid, display_name, role) VALUES
  (92001, '00000000-0000-4000-8000-000000092001', 'traveller a rare event reaches (fixture)', 'user'),
  (92002, '00000000-0000-4000-8000-000000092002', 'traveller no event reaches (fixture)', 'user'),
  (92003, '00000000-0000-4000-8000-000000092003', 'traveller erased while marked (fixture)', 'user');
SELECT array_agg(s.p ORDER BY s.p) AS bg_p FROM (
  SELECT DISTINCT pc.place_id AS p FROM place_canon pc JOIN places x ON x.id = pc.place_id AND x.merged_into_id IS NULL
   WHERE pc.release_id = current_release() AND pc.listing = 'offered' AND pc.by_ground AND place_tickable(pc.place_id)
     AND NOT EXISTS (SELECT 1 FROM visits v WHERE v.place_id = pc.place_id)
   ORDER BY 1 LIMIT 6) s \gset
INSERT INTO visits (user_id, place_id) VALUES (92001, (:'bg_p'::int[])[1]);
INSERT INTO visits (user_id, place_id) VALUES (92001, (:'bg_p'::int[])[2]);
INSERT INTO visits (user_id, place_id) VALUES (92002, (:'bg_p'::int[])[3]);
INSERT INTO visits (user_id, place_id) VALUES (92003, (:'bg_p'::int[])[4]);
SELECT ctid::text AS bg_g0 FROM traveller_state WHERE user_id = 92001 \gset
SELECT ctid::text AS bg_other0 FROM traveller_state WHERE user_id = 92002 \gset
-- a run's dedupe folds the second place the traveller ticked into the first
UPDATE places SET merged_into_id = (:'bg_p'::int[])[1] WHERE id = (:'bg_p'::int[])[2];
SELECT settle_now();
SELECT expect('traveller-360 a fold marks the traveller it reaches at its commit''s settle and derives nothing in its transaction: the rows read are the ones before it, and the check names the mark',
  (SELECT (g.ctid::text = :'bg_g0')::text FROM traveller_state g WHERE g.user_id = 92001) || '/' || traveller_marked(92001) || '/'
  || (SELECT string_agg(DISTINCT m.cause, ',') FROM traveller_marks m WHERE m.user_id = 92001) || '/'
  || (SELECT count(*) FROM traveller_drift(92001) d WHERE d.family = 'state' AND d.row_text ~ 'mark'),
  'true/true/catalogue/1');
SELECT expect('traveller-361 meanwhile the traveller reads their rows from before the fold, whole: two ticks, and the map painted from those rows',
  (SELECT count(*) FROM live_visits WHERE user_id = 92001) || '/'
  || ((SELECT count(*) FROM visit_paint(92001)) = (SELECT count(*) FROM traveller_paint p JOIN traveller_basis(92001) g ON g.user_id = p.user_id
                                                  WHERE p.valid_days @> g.day)),
  '2/true');
INSERT INTO visits (user_id, place_id) VALUES (92001, (:'bg_p'::int[])[5]);
SELECT expect('traveller-362 the traveller''s own write while the mark is pending derives in place on the rows read, never deriving the event''s change: the tick shown, the mark still pending',
  (SELECT (g.ctid::text = :'bg_g0')::text FROM traveller_state g WHERE g.user_id = 92001) || '/'
  || (SELECT count(*) FROM live_visits WHERE user_id = 92001) || '/' || traveller_marked(92001),
  'true/3/true');
SELECT expect('traveller-363 no read meanwhile counts more than it counts of: k of N of every line of the world''s progress, read from the one ground',
  (SELECT bool_and(c.k <= c.n)::text FROM country_progress(92001, NULL) c), 'true');
SELECT (t_settle_travellers(50) >= 1)::text AS bg_settled \gset
SELECT expect('traveller-364 the background pass derives the marked traveller again whole: the folded ticks one, the write kept, the mark consumed, in step with a derivation from scratch, and the traveller no event reached untouched',
  :'bg_settled' || '/' || (SELECT (g.ctid::text <> :'bg_g0')::text FROM traveller_state g WHERE g.user_id = 92001) || '/' || (SELECT count(*) FROM live_visits WHERE user_id = 92001) || '/'
  || traveller_marked(92001) || '/' || (SELECT count(*) FROM traveller_drift(92001)) || '/' || (SELECT (g.ctid::text = :'bg_other0')::text FROM traveller_state g WHERE g.user_id = 92002),
  'true/true/2/false/0/true');
-- a traveller erased while a mark is pending on them: the erasure takes their marks with their rows
UPDATE places SET merged_into_id = (:'bg_p'::int[])[3] WHERE id = (:'bg_p'::int[])[4];
SELECT settle_now();
SELECT traveller_marked(92003)::text AS bg_erased_marked \gset
DELETE FROM users WHERE id = 92003;
SELECT t_settle_travellers(50) >= 0 AS bg_swept \gset
SELECT expect('traveller-366 a traveller erased while marked keeps nothing: no mark and no row of theirs is left',
  :'bg_erased_marked' || '/' || (SELECT count(*) FROM traveller_marks WHERE user_id = 92003)
  || '/' || (SELECT count(*) FROM traveller_ticks WHERE user_id = 92003) || '/' || (SELECT count(*) FROM traveller_state WHERE user_id = 92003),
  'true/0/0/0');
ROLLBACK;
SELECT expect('traveller-367 the background pass''s cases leave nothing behind: no fixture traveller, no mark, no row of theirs',
  (SELECT count(*) FROM users WHERE id BETWEEN 92000 AND 92999) || '/' || (SELECT count(*) FROM traveller_marks WHERE user_id BETWEEN 92000 AND 92999)
  || '/' || (SELECT count(*) FROM traveller_state WHERE user_id BETWEEN 92000 AND 92999),
  '0/0/0');

-- ---------------------------------------------------------------- a day passing a bound reaches every traveller
-- A traveller's rows read today as the release and the points of view of the day they were derived on, so a day that passes
-- the bound of a live release or of a point of view a reader may pick reaches every traveller (mark_bounds_passed()):
-- each marked, and the background pass derives them again on the new day. It first derives the travellers the earlier
-- files left marked, so the marks the day writes are the only ones
SELECT t_settle_travellers(1000) >= 0 AS bd_drained \gset
BEGIN;
INSERT INTO users (id, uuid, display_name, role) VALUES (92030, '00000000-0000-4000-8000-000000092030', 'traveller a passing day reaches (fixture)', 'user');
SELECT array_agg(s.p ORDER BY s.p) AS bd_p FROM (
  SELECT DISTINCT pc.place_id AS p FROM place_canon pc JOIN places x ON x.id = pc.place_id AND x.merged_into_id IS NULL
   WHERE pc.release_id = current_release() AND pc.listing = 'offered' AND pc.by_ground AND place_tickable(pc.place_id)
     AND NOT EXISTS (SELECT 1 FROM visits v WHERE v.place_id = pc.place_id)
   ORDER BY 1 LIMIT 1) s \gset
INSERT INTO visits (user_id, place_id) VALUES (92030, (:'bd_p'::int[])[1]);
INSERT INTO points_of_view (key, kind, party_country_id, source, valid_from)
SELECT 'x-events-tomorrow', 'party', c.id, 'register claims (fixture)', (DATE :'today' + 1)::text
  FROM countries c WHERE NOT EXISTS (SELECT 1 FROM points_of_view v WHERE v.party_country_id = c.id) ORDER BY c.id LIMIT 1;
SELECT expect('traveller-376 a party''s point of view a reader may pick from tomorrow changes nothing a traveller reads today: in step, nothing marked',
  (SELECT count(*) FROM traveller_drift(92030)) || '/' || traveller_marked(92030), '0/false');
SELECT set_config('tyr.today', (DATE :'today' + 1)::text, true) IS NOT NULL AS bd_tomorrow \gset
SELECT expect('traveller-377 the next day the traveller''s rows lack the point of view a reader may now pick',
  ((SELECT count(*) FROM traveller_drift(92030) d WHERE d.family = 'state') > 0)::text, 'true');
SELECT mark_bounds_passed() >= 0 AS bd_job \gset
SELECT expect('traveller-378 the day''s job reaches every traveller: each marked for the day, the rows read still the ones before it',
  traveller_marked(92030) || '/' || (SELECT bool_and(EXISTS (SELECT 1 FROM traveller_marks m WHERE m.user_id = s.user_id AND m.cause = 'day')) FROM traveller_state s),
  'true/true');
SELECT t_settle_travellers(100000) >= 1 AS bd_settled \gset
SELECT expect('traveller-379 the background pass derives every traveller again on the new day: in step, no traveller marked',
  (SELECT count(*) FROM traveller_drift(92030)) || '/' || (SELECT count(*) FROM traveller_state s WHERE traveller_marked(s.user_id)), '0/0');
-- a live release's first day, where no point of view starts or ends
SELECT max(b.x) AS bd_rel_day FROM canon_releases r CROSS JOIN LATERAL (VALUES (lower(release_days(r.id)))) b(x)
 WHERE r.state = 'live' AND b.x IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM points_of_view v WHERE v.kind IN ('canon', 'party') AND b.x IN (lower(v.valid), upper(v.valid))) \gset
SELECT mark_bounds_passed(:bd_rel_day - 1, :bd_rel_day) >= 0 AS bd_rel_job \gset
SELECT traveller_marked(92030)::text AS bd_rel_marked \gset
SELECT (t_settle_travellers(100000) >= 1)::text AS bd_rel_settled \gset
SELECT expect('traveller-380 a day passing a live release''s first day reaches every traveller too, and the background pass derives them again in step',
  :'bd_rel_marked' || '/' || :'bd_rel_settled' || '/' || (SELECT count(*) FROM traveller_drift(92030)),
  'true/true/0');
ROLLBACK;
SELECT expect('traveller-381 the passing day''s cases leave nothing behind: no fixture traveller, no mark of theirs, no point of view of their own',
  (SELECT count(*) FROM users WHERE id = 92030) || '/' || (SELECT count(*) FROM traveller_marks WHERE user_id = 92030)
  || '/' || (SELECT count(*) FROM points_of_view WHERE key = 'x-events-tomorrow'),
  '0/0/0');

-- a tick on Senegal of an imported view, the view imported again: the key lands on the new Senegal, and the traveller
-- holding it is marked and derived again, since their ground reads the region it names now
BEGIN;
INSERT INTO world_views (name, description, source_type) VALUES ('rekey Wikivoyage regions (fixture)', 'Senegal, imported twice', 'wikivoyage') RETURNING id AS rk_v \gset
INSERT INTO regions (world_view_id, name) VALUES (:rk_v, 'Senegal (rekey)') RETURNING id AS rk_sn1 \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES (:rk_sn1, 'SN');
SELECT t_view_key(:rk_sn1) AS rk_key \gset
SELECT settle_now();
INSERT INTO visits (user_id, region_key_id) VALUES (2, :rk_key);
INSERT INTO regions (world_view_id, name) VALUES (:rk_v, 'Senegal (rekey, imported again)') RETURNING id AS rk_sn2 \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES (:rk_sn2, 'SN');
SELECT (land_region_key(:rk_key, :rk_sn2) = :rk_key)::text AS rk_landed \gset
SELECT traveller_marked(2)::text AS rk_marked \gset
DELETE FROM regions WHERE id = :rk_sn1;
SELECT settle_now();
SELECT t_settle_travellers(100000) >= 1 AS rk_settled \gset
SELECT expect('traveller-447 a tick on Senegal of an imported view, imported again: the key lands on the new Senegal and marks the traveller; once derived, the stored ground names it, in step',
  :'rk_landed' || '/' || :'rk_marked' || '/' || EXISTS (SELECT 1 FROM traveller_ground g WHERE g.user_id = 2 AND g.view_region_id = :rk_sn2)
  || '/' || (SELECT count(*) FROM traveller_drift(2)),
  'true/true/true/0');
ROLLBACK;

-- a point of view a reader may pick, added and then deleted: every traveller is reached, and each traveller's rows
-- hold the views a reader may pick once the background pass has derived them again
INSERT INTO points_of_view (key, kind, party_country_id, source) VALUES ('x-pickable-fixture', 'party', ccid('DK'), 'fixture');
SELECT min(s.user_id) AS pk_u FROM traveller_state s \gset
-- until the pass reaches a traveller, the new view is not theirs: a screen offers the views their rows hold, and a read
-- under another is refused rather than derived on the fly
SELECT expect_error('traveller-451 a view a reader may pick now, which the traveller''s rows do not hold until the pass reaches them, is refused for their ground, never derived',
  format('SELECT count(*) FROM visit_ground(%s, pov(%L))', :pk_u, 'x-pickable-fixture'), '22023');
SELECT expect_error('traveller-452 and refused for their map, never derived',
  format('SELECT count(*) FROM visit_paint(%s, pov(%L))', :pk_u, 'x-pickable-fixture'), '22023');
SELECT expect('traveller-453 the views their screens may offer meanwhile are the canon''s and those their rows hold, without the new one',
  (pov('x-pickable-fixture') IN (SELECT v.pov_id FROM traveller_povs(:pk_u) v)) || '/' || (neutral_pov() IN (SELECT v.pov_id FROM traveller_povs(:pk_u) v)),
  'false/true');
SELECT t_settle_travellers(1000) >= 0 AS pk_drained \gset
SELECT expect('traveller-455 once the pass reaches them the view is theirs: offered, its ground and map read from the stored rows as the view derives them (it disputes nothing, so the map is the canon''s)',
  (pov('x-pickable-fixture') IN (SELECT v.pov_id FROM traveller_povs(:pk_u) v))
  || '/' || ((SELECT count(*) FROM visit_paint(:pk_u, pov('x-pickable-fixture'))) = (SELECT count(*) FROM visit_paint(:pk_u)))
  || '/' || (SELECT count(*) FROM traveller_drift(:pk_u) d WHERE d.family IN ('pov', 'pov_paint')),
  'true/true/0');
SELECT expect('traveller-456 every traveller the pass derived on one day stands on one basis, whose time axis is today''s, held once as rows',
  (SELECT count(DISTINCT s.basis_id) FROM traveller_state s)
  || '/' || ((SELECT string_agg(x.days || ':' || coalesce(x.release_id::text, '-'), ' ' ORDER BY x.days) FROM traveller_basis_stretches x
               WHERE x.basis_id = (SELECT max(s.basis_id) FROM traveller_state s))
             = (SELECT string_agg(x.days || ':' || coalesce(x.release_id::text, '-'), ' ' ORDER BY x.days) FROM release_stretches() x)),
  '1/true');
-- a basis is held by the state rows that stand on it, and its time axis holds each day once
BEGIN;
SELECT expect_error('traveller-458 the basis a traveller''s state row stands on is never deleted from under it',
  format('DELETE FROM traveller_bases WHERE id = %s', (SELECT max(s.basis_id) FROM traveller_state s)), '23503');
SELECT expect_error('traveller-459 a basis''s time axis holds each day once: a stretch over a day another of its stretches holds is refused',
  format('INSERT INTO traveller_basis_stretches (basis_id, days, release_id, read_day) SELECT x.basis_id, int4range(x.d, x.d + 1), x.release_id, x.read_day '
         'FROM (SELECT b.*, coalesce(lower(b.days), upper(b.days) - 1, 0) AS d FROM traveller_basis_stretches b WHERE b.basis_id = %s ORDER BY b.days LIMIT 1) x',
         (SELECT max(s.basis_id) FROM traveller_state s)), '23P01');
ROLLBACK;
SELECT bool_and(ARRAY(SELECT p FROM unnest(g.povs || g.povs_same) p ORDER BY p) = pickable_party_povs())::text AS pk_added
  FROM traveller_state s CROSS JOIN LATERAL traveller_basis(s.user_id) g \gset
DELETE FROM points_of_view WHERE key = 'x-pickable-fixture';
SELECT t_settle_travellers(1000) >= 0 AS pk_drained \gset
SELECT expect('traveller-449 a point of view a reader may pick, added and deleted: every traveller''s state row holds the views a reader may pick each time, and the fixture view is gone',
  :'pk_added' || '/' || (SELECT bool_and(ARRAY(SELECT p FROM unnest(g.povs || g.povs_same) p ORDER BY p) = pickable_party_povs())
                          FROM traveller_state s CROSS JOIN LATERAL traveller_basis(s.user_id) g)
  || '/' || (SELECT count(*) FROM points_of_view WHERE key = 'x-pickable-fixture'), 'true/true/0');
