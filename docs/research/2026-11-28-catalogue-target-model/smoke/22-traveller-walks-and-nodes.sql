-- smoke/22-traveller-walks-and-nodes.sql: The traveller (model.sql § 10 and § 16), counts, walks and nodes: a count
-- per kind, copies and casts, a traveller's walks, an arrival waiting in one kind, and what a node says was seen, with
-- its representatives, parent lists, badges and goals.
-- It runs under the canon's releases. Its cases that run under the provider's mirror are in smoke/09-traveller.sql.
-- It holds ADR-0043, ADR-0046, ADR-0145, ADR-0172, ADR-0217, ADR-0225; the canon's D075.
-- Cases traveller-125 to traveller-191, traveller-971, traveller-978.
-- It needs from earlier files:
--   smoke/02-time.sql: the variable :q_trastevere_rec
--   smoke/06-entities-wholes.sql: the variables :k_midi, :k_sect
--   smoke/09-traveller.sql: the variables :gioconda, :gioconda_prado, :visit_camino, :visit_sarria
--   smoke/14-regions-first-release.sql: the helper c_visit; the variables :c_chianti, :c_firenze, :c_siena, :c_wv_prov
--   smoke/14-regions-several-providers.sql: the helpers t_via_refusal, t_via_walked
-- and smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- ---------------------------------------------------------------- a count per kind is the screen's, never the trip's
-- ADR-0217 d8 ("k of N on any screen is over the list of the date that screen shows... No count reads a trip's date"),:
-- Liverpool – Maritime Mercantile City, listed from 2004 to 21 July 2021, visited in 2023; Machu Picchu, inscribed in
-- 1983, visited in 1980
BEGIN;
SELECT t_user(43001, 'via traveller 1') AS y_u1 \gset
SELECT t_place() AS y_liverpool, t_place() AS y_machu \gset
SELECT t_record(1, '4301', :y_liverpool) AS y_liv_rec, t_record(1, '4302', :y_machu) AS y_mp_rec \gset
SELECT t_say(:y_liv_rec, 'name', 'Liverpool – Maritime Mercantile City (via)'), t_say(:y_liv_rec, 'location', pt(-2.9916, 53.4046)),
       t_say(:y_liv_rec, 'listed', NULL, 1, '2004-07', '2021-07-21');
-- read after it left the list, Liverpool's arrival waits for a curator, who takes it in (ADR-0217 d10)
SELECT t_arrive(:y_liv_rec, 'accepted');
SELECT t_say(:y_mp_rec, 'name', 'Historic Sanctuary of Machu Picchu (via)'), t_say(:y_mp_rec, 'location', pt(-72.5450, -13.1631)),
       t_say(:y_mp_rec, 'listed', NULL, 1, '1983-12');
SELECT settle_now();
SELECT c_visit(:y_u1, :y_liverpool, '2023-05'), c_visit(:y_u1, :y_machu, '1980');
SELECT expect('traveller-125 Liverpool visited in 2023 and Machu Picchu in 1980 are two World Heritage Sites as of 2015, one today (Machu Picchu), none as of 1980',
  coalesce((SELECT string_agg(kind_id || ':' || places, ',') FROM kind_visits(:y_u1, int4range(d('2015-06-01'), d('2015-06-01'), '[]'))), 'none')
  || '/' || coalesce((SELECT string_agg(kind_id || ':' || places, ',') FROM kind_visits(:y_u1)), 'none')
  || '/' || coalesce((SELECT string_agg(kind_id || ':' || places, ',') FROM kind_visits(:y_u1, int4range(d('1980-06-01'), d('1980-06-01'), '[]'))), 'none'),
  '1:2/1:1/none');
ROLLBACK;

-- ---------------------------------------------------------------- a copy by another hand is a work of its own, never its original seen
-- #1733, ADR-0225 d26: the Prado's Mona Lisa, painted beside Leonardo's in his workshop; the copy of Michelangelo's
-- David on Piazza della Signoria, a place, where the David itself is in the Accademia
BEGIN;
SELECT t_user(43002, 'via traveller 2') AS y_u2 \gset
SELECT t_wd_work(43000001, 'David (via)') AS y_david \gset
SELECT t_wd_place(43000002, 'David, the copy on Piazza della Signoria (via)', 11.2558, 43.7696) AS y_david_copy \gset
SELECT t_say(t_record(12, 'Q43000002', :y_david_copy), 'copy_of', :y_david::text);
SELECT settle_now();
INSERT INTO visits (user_id, work_id) VALUES (:y_u2, :gioconda_prado) RETURNING id AS y_prado_v \gset
INSERT INTO visits (user_id, place_id) VALUES (:y_u2, :y_david_copy) RETURNING id AS y_copy_v \gset
SELECT expect('traveller-126 the Prado''s copy seen is the Prado''s copy seen, not the Louvre''s Mona Lisa; the copy of the David on the piazza, ticked, is no David seen',
  (SELECT (seen_work_id = :gioconda_prado) || ':' || (seen_work_id = :gioconda) FROM live_visits WHERE id = :y_prado_v)
  || '/' || (SELECT coalesce(seen_work_id::text, 'none') FROM live_visits WHERE id = :y_copy_v),
  'true:false/none');
ROLLBACK;

-- ---------------------------------------------------------------- a cast has one home, and both readers read it
-- #2126, ADR-0145, #2619, #2081, ADR-0145, ADR-0225 d24 and d28: The Thinker is one work, held at the Musée Rodin, and
-- its cast group is one object with it under one item; the Philadelphia cast is a part of the group of the role copy. A
-- tick on the cast, a sighting of the work at the Musée Rodin and a tick on the cast group each visit the group and see
-- the work; settled with it, a serial World Heritage whole no work identifies by (the Early Christian Monuments of
-- Ravenna, the Mausoleum of Galla Placidia and Sant'Apollinare in Classe 5 km apart) refers to its item
BEGIN;
SELECT t_user(43003, 'via traveller 3') AS y_u3, t_user(43004, 'via traveller 4') AS y_u4, t_user(43005, 'via traveller 5') AS y_u5 \gset
SELECT t_wd_work(43000010, 'The Thinker (via)') AS y_thinker \gset
SELECT t_wd_place(43000010, 'The Thinker, the casts (via)') AS y_casts \gset
SELECT t_wd_place(43000011, 'The Thinker, Rodin Museum Philadelphia (via)', -75.1740, 39.9618) AS y_phila \gset
SELECT t_wd_place(43000012, 'Musée Rodin (via)', 2.3158, 48.8553) AS y_rodin \gset
SELECT t_say(t_cur(:y_phila), 'part_of', :y_casts::text, skey => 'cast', rl => 'copy');
SELECT t_say(t_record(12, 'Q43000010', NULL, :y_thinker), 'held_at', :y_rodin::text, NULL, '1922', skey => 'rodin');
SELECT t_wd_place(43000050, 'Early Christian Monuments of Ravenna (via)') AS y_rav, t_place() AS y_rav1, t_place() AS y_rav2 \gset
SELECT t_say(t_record(1, '4303', :y_rav), 'listed', NULL, 1, '1996');
SELECT t_say(t_record(10, '4303-001#1', :y_rav1), 'part_of', :y_rav::text, skey => '4303', rl => 'component'),
       t_say(t_record(10, '4303-002#1', :y_rav2), 'part_of', :y_rav::text, skey => '4303', rl => 'component');
SELECT t_say(t_record(10, '4303-001#1'), 'location', pt(12.1967, 44.4206)), t_say(t_record(10, '4303-002#1'), 'location', pt(12.2331, 44.3803));
SELECT settle_now();
INSERT INTO visits (user_id, place_id) VALUES (:y_u3, :y_phila);
INSERT INTO visits (user_id, work_id) VALUES (:y_u4, :y_thinker);
INSERT INTO visits (user_id, place_id) VALUES (:y_u5, :y_casts);
SELECT expect('traveller-127 the Philadelphia cast ticked, The Thinker seen at the Musée Rodin, and the cast group ticked: each visits the cast group and is The Thinker seen',
  (SELECT string_agg(EXISTS (SELECT 1 FROM visited_places vp WHERE vp.user_id = u.u AND vp.place_id = :y_casts)
                     || ':' || EXISTS (SELECT 1 FROM live_visits lv WHERE lv.user_id = u.u AND lv.seen_work_id = :y_thinker), ',' ORDER BY u.u)
     FROM unnest(ARRAY[:y_u3, :y_u4, :y_u5]) u(u)),
  'true:true,true:true,true:true');
SELECT expect('traveller-128 in one settle, Ravenna''s whole refers to its item and the cast group, which is The Thinker, still identifies by its own',
  (SELECT string_agg(p.is_serial || ':' || i.role, ',' ORDER BY p.id = :y_casts) FROM places p
     JOIN identifiers i ON i.place_id = p.id AND i.scheme = 'wikidata' WHERE p.id IN (:y_rav, :y_casts)),
  'true:refers,true:identifies');
ROLLBACK;

-- ---------------------------------------------------------------- a traveller's walks cover a stretch together
-- the Palas de Rei to Arzúa stretch lies at about km 46.8 to 76.6 of the Sarria stage (stated 115 km), walked
-- as two walks end to end; Faycelles to Cajarc, an inscribed stretch of the Chemin du Puy, lies across the shared end
-- of two GR 65 stages, Figeac to Gréalou and Gréalou to Cajarc, each walked in full (the GR 65 offered in the trails'
-- fixture kind)
BEGIN;
SELECT t_user(43006, 'via traveller 6') AS y_u6, t_user(43007, 'via traveller 7') AS y_u7 \gset
INSERT INTO visits (user_id, place_id) VALUES (:y_u6, :visit_sarria) RETURNING id AS y_sarria_v \gset
INSERT INTO visit_walks (visit_id, user_id, km, from_km, to_km) VALUES (:y_sarria_v, :y_u6, 18, 43.5, 61.5), (:y_sarria_v, :y_u6, 18, 61.5, 79.5);
SELECT expect('traveller-129 two walks end to end, from km 43.5 to 61.5 and from 61.5 to 79.5, cover the stretch from Palas de Rei to Arzúa',
  t_via_walked(:y_u6), 'Camino Francés: Palas de Rei to Arzúa (stretch)');
SELECT t_wd_place(43000020, 'GR 65, from Le Puy (via)') AS y_gr65 \gset
SELECT t_say(t_cur(:y_gr65), 'admission', 'admitted', 4300);
SELECT t_wd_place(43000021, 'GR 65: Figeac to Gréalou (via)') AS y_gr_a, t_wd_place(43000022, 'GR 65: Gréalou to Cajarc (via)') AS y_gr_b,
       t_wd_place(43000023, 'Chemin du Puy: Faycelles to Cajarc (via)') AS y_faycelles \gset
SELECT t_say(t_cur(:y_gr_a), 'part_of', :y_gr65::text, rl => 'section', skey => 'gr65'),
       t_say(t_cur(:y_gr_a), 'line', 'LINESTRING(2.0317 44.6086, 1.9786 44.5636, 1.9036 44.5336)');
SELECT t_say(t_cur(:y_gr_b), 'part_of', :y_gr65::text, rl => 'section', skey => 'gr65'),
       t_say(t_cur(:y_gr_b), 'line', 'LINESTRING(1.9036 44.5336, 1.8411 44.4853)');
SELECT t_say(t_cur(:y_faycelles), 'line', 'LINESTRING(1.9786 44.5636, 1.9036 44.5336, 1.8411 44.4853)');
SELECT settle_now();
INSERT INTO visits (user_id, place_id) VALUES (:y_u7, :y_gr_a), (:y_u7, :y_gr_b);
INSERT INTO visit_walks (visit_id, user_id, walked_all) SELECT v.id, v.user_id, true FROM visits v WHERE v.user_id = :y_u7;
SELECT expect('traveller-130 the two stages walked in full cover Faycelles to Cajarc, which neither covers alone',
  t_via_walked(:y_u7), 'Chemin du Puy: Faycelles to Cajarc (via)');
-- neither stage has a length a source states, so walked in full each reads its kilometres unknown
SELECT expect('traveller-131 the two GR 65 stages walked in full, which no source gives a length, read walked in full with their kilometres unknown, never 0',
  (SELECT string_agg(coalesce(walked_km::text, 'unknown') || '/' || walked_full, ',' ORDER BY section_id) FROM walk_progress(:y_u7, :y_gr65)),
  'unknown/true,unknown/true');

-- ---------------------------------------------------------------- a line drawn in pieces lays no walk's points
-- the stage from Cajarc towards Limogne, drawn in two pieces with a gap, the second stored backwards (stated 11.2 km);
-- a stretch lies on the second piece. A walk from km 4 to 8 ends at the gap, and joining the pieces in the order they
-- are stored would lay it across the second piece; walked in full, the stage covers the stretch
SELECT t_user(43008, 'via traveller 8') AS y_u8 \gset
SELECT t_wd_place(43000024, 'GR 65: Cajarc towards Limogne, drawn in two pieces (via)') AS y_gr_c,
       t_wd_place(43000025, 'Chemin du Puy: a stretch before Limogne (via, fixture)') AS y_limogne \gset
SELECT t_say(t_cur(:y_gr_c), 'part_of', :y_gr65::text, rl => 'section', skey => 'gr65'),
       t_say(t_cur(:y_gr_c), 'line', 'MULTILINESTRING((1.8411 44.4853, 1.78 44.4853), (1.70 44.4853, 1.74 44.4853))'),
       t_say(t_cur(:y_gr_c), 'length_km', '11.2');
SELECT t_say(t_cur(:y_limogne), 'line', 'LINESTRING(1.735 44.4853, 1.715 44.4853)');
SELECT settle_now();
INSERT INTO visits (user_id, place_id) VALUES (:y_u8, :y_gr_c) RETURNING id AS y_gr_c_v \gset
INSERT INTO visit_walks (visit_id, user_id, km, from_km, to_km) VALUES (:y_gr_c_v, :y_u8, 4, 4, 8);
SELECT t_via_walked(:y_u8) AS y_limogne_ends \gset
INSERT INTO visit_walks (visit_id, user_id, walked_all) VALUES (:y_gr_c_v, :y_u8, true);
SELECT expect('traveller-132 a walk from km 4 to 8 of a stage drawn in two pieces covers nothing; walked in full, the stage covers the stretch on its second piece',
  :'y_limogne_ends' || '/' || t_via_walked(:y_u8), 'nothing/Chemin du Puy: a stretch before Limogne (via, fixture)');
ROLLBACK;

-- ---------------------------------------------------------------- a section takes a walk only where its route is walked
-- a section of the Canal du Midi, a World Heritage Site that no kind walks
BEGIN;
SELECT t_user(43009, 'via traveller 9') AS y_u9 \gset
INSERT INTO visits (user_id, place_id) VALUES (:y_u9, :k_sect) RETURNING id AS y_sect_v \gset
SELECT expect_error('traveller-133 a walk on a section of the Canal du Midi is refused: a canal and its sections take a plain tick',
  format('INSERT INTO visit_walks (visit_id, user_id, km) VALUES (%s, %s, 10)', :y_sect_v, :y_u9), '23514');
SELECT expect('traveller-134 the Canal du Midi shows no sections to walk; the Camino Francés, offered in the trails'' fixture kind, shows its one stage',
  (SELECT count(*) FROM walk_progress(:y_u9, :k_midi)) || '/' || (SELECT count(*) FROM walk_progress(:y_u9, :visit_camino)), '0/1');
ROLLBACK;

-- ---------------------------------------------------------------- a trail with stages is walked on its stages
-- the Camino Francés itself, offered in the trails' fixture kind with its Sarria stage: a walk on it is refused by the
-- route's rule, not because the Camino takes no walks
BEGIN;
SELECT t_user(43012, 'via traveller 12') AS y_u12 \gset
INSERT INTO visits (user_id, place_id) VALUES (:y_u12, :visit_camino) RETURNING id AS y_camino_v \gset
SELECT expect('traveller-135 a walk of 5 km on the Camino Francés itself, a trail its kind walks, is refused because a route with stages is walked on its stages',
  takes_walks(:visit_camino) || '/' || t_via_refusal(format('INSERT INTO visit_walks (visit_id, user_id, km) VALUES (%s, %s, 5)', :y_camino_v, :y_u12)),
  'true/23514: a route with sections is walked on its sections');
ROLLBACK;

-- ---------------------------------------------------------------- a note said twice is kept once
-- ADR-0046 d5: Roskilde Cathedral and its duplicate, each ticked with the same note before the two were merged
BEGIN;
SELECT t_user(43010, 'via traveller 10') AS y_u10 \gset
SELECT t_wd_place(43000030, 'Roskilde Cathedral (via)', 12.0804, 55.6426) AS y_roskilde,
       t_wd_place(43000031, 'Roskilde Domkirke (via, duplicate)', 12.0804, 55.6426) AS y_roskilde_dup \gset
INSERT INTO visits (user_id, place_id, notes) VALUES (:y_u10, :y_roskilde, 'the royal tombs'), (:y_u10, :y_roskilde_dup, 'the royal tombs');
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', :y_roskilde, :y_roskilde_dup, 'similar', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS y_roskilde_pair \gset
WITH m AS (UPDATE identifiers SET place_id = :y_roskilde WHERE place_id = :y_roskilde_dup RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) SELECT id, :y_roskilde_dup, :y_roskilde, 'merge', :y_roskilde_pair, 1 FROM m;
UPDATE places SET merged_into_id = :y_roskilde WHERE id = :y_roskilde_dup;
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('traveller-136 the twins'' two ticks, both noted "the royal tombs", read as one visit with the note once',
  (SELECT string_agg(cardinality(visit_ids) || '/' || notes, ';') FROM live_visits WHERE user_id = :y_u10), '2/the royal tombs');
ROLLBACK;

-- ---------------------------------------------------------------- an arrival waiting in one kind takes nothing from a place another source holds
-- the Chora in Istanbul, the Kariye Museum from 1958 until its conversion to a mosque on 21 August 2020, held by an
-- accepted record, offered in no kind today, while the same item's Places of worship arrival waits for a curator: it
-- takes its tick, as it did before the arrival came
BEGIN;
SELECT t_user(43011, 'via traveller 11') AS y_u11 \gset
SELECT t_wd_place(43000040, 'Chora (via)', 28.9391, 41.0312) AS y_chora \gset
SELECT t_say(t_cur(:y_chora), 'admission', 'admitted', 2), t_say(t_cur(:y_chora), 'stood', NULL, 2, '1958', '2020-08-21');
SELECT t_say(t_record(4, 'Q43000040', :y_chora), 'name', 'Kariye Mosque (via)');
SELECT settle_now();
SELECT expect('traveller-137 the Chora, a museum until 2020, offered in no kind today while a Places of worship arrival waits, takes its tick',
  (SELECT string_agg(m.kind_id || ':' || m.state || ':' || (m.offered_days @> today_day()), ',' ORDER BY m.kind_id) FROM memberships m WHERE m.place_id = :y_chora)
  || '/' || t_via_refusal(format('INSERT INTO visits (user_id, place_id) VALUES (%s, %s)', :y_u11, :y_chora)),
  '2:admitted:false,4:waiting:false/taken');
ROLLBACK;

DROP FUNCTION t_via_walked(int), t_via_refusal(text);
SELECT expect('traveller-138 the part leaves no traveller, place, work or item of its own',
  ((SELECT count(*) FROM users WHERE id BETWEEN 43000 AND 43199) + (SELECT count(*) FROM places WHERE name LIKE '%(via%')
   + (SELECT count(*) FROM works WHERE name LIKE '%(via)') + (SELECT count(*) FROM identifiers WHERE value LIKE 'Q430000%' OR (scheme = 'whc' AND value IN ('4301', '4302'))))::text, '0');

-- "k of N" tells a whole ticked as itself from a whole never visited: Hadrian's Wall with three of its forts, ticked as
-- a whole by one traveller, read "? of 3" (which forts is unknown), "0 of 3" by one who never went, and "1 of 3" once
-- Segedunum is ticked
BEGIN;
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000051030', 'placing traveller at the Wall (fixture)', 'user'),
  ('00000000-0000-4000-8000-000000051031', 'placing traveller who never went (fixture)', 'user');
SELECT id AS plc_uw FROM users WHERE uuid = '00000000-0000-4000-8000-000000051030' \gset
SELECT id AS plc_un FROM users WHERE uuid = '00000000-0000-4000-8000-000000051031' \gset
INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (51030), (51031), (51032), (51033);
SELECT t_say(t_cur(51030), 'name', 'Hadrian''s Wall (placing)');
SELECT t_say(t_cur(51031), 'name', 'Segedunum'), t_say(t_cur(51031), 'location', pt(-1.5328, 54.9881)),
       t_say(t_cur(51032), 'name', 'Housesteads Roman Fort'), t_say(t_cur(51032), 'location', pt(-2.3306, 55.0134)),
       t_say(t_cur(51033), 'name', 'Birdoswald Roman Fort'), t_say(t_cur(51033), 'location', pt(-2.6024, 54.9893));
SELECT settle_now();
SELECT count(t_say(t_cur(x), 'part_of', '51030', skey => 'wall', rl => 'component')) FROM unnest(ARRAY[51031, 51032, 51033]) x;
SELECT settle_now();
INSERT INTO visits (user_id, place_id) VALUES (:plc_uw, 51030);
SELECT expect('traveller-139 the Wall ticked as a whole reads "? of 3", and "0 of 3" for one who never went',
  (SELECT CASE WHEN whole_ticked AND k = 0 THEN '?' ELSE k::text END || ' of ' || n FROM whole_progress(:plc_uw, 51030))
  || '/' || (SELECT CASE WHEN whole_ticked AND k = 0 THEN '?' ELSE k::text END || ' of ' || n FROM whole_progress(:plc_un, 51030)),
  '? of 3/0 of 3');
INSERT INTO visits (user_id, place_id) VALUES (:plc_uw, 51031);
SELECT expect('traveller-140 with Segedunum ticked it reads "1 of 3"',
  (SELECT CASE WHEN whole_ticked AND k = 0 THEN '?' ELSE k::text END || ' of ' || n FROM whole_progress(:plc_uw, 51030)), '1 of 3');
ROLLBACK;

-- The Thinker and The Kiss, both at the Musée Rodin, stand at Impressionism on a map (their P135 is a fixture statement).
-- A traveller who ticked only the cast of The Thinker in Buenos Aires (a copy in The Thinker's cast group, which is one
-- object with the work) has seen one of the node's two works: seeing a copy counts as seeing its work
BEGIN;
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000051301', 'placing traveller', 'user') RETURNING id AS plc_u1 \gset
INSERT INTO maps (slug, is_public) VALUES ('placing-movements', true) RETURNING id AS plc_map \gset
INSERT INTO map_feeds (map_id, feed, subjects) VALUES (:plc_map, 'P135', '{work}');
INSERT INTO map_nodes (map_id, key, item) VALUES (:plc_map, 'Q40415', 'Q40415') RETURNING id AS plc_impr \gset
INSERT INTO map_texts (map_id, node_id, lang, name) VALUES (:plc_map, :plc_impr, 'en', 'Impressionism');
SELECT t_place() AS plc_rodin, t_place() AS plc_casts, t_place() AS plc_ba, t_work() AS plc_thinker, t_work() AS plc_kiss \gset
SELECT t_say(t_cur(:plc_rodin), 'name', 'Musée Rodin (placing)'), t_say(t_cur(:plc_rodin), 'location', pt(2.3158, 48.8553)),
       t_say(t_cur(:plc_rodin), 'admission', 'admitted', 2);
-- the work and its cast group identify by one item (fixture), so they are one object (place_work_ties)
SELECT t_record(12, 'Q51300001', NULL, :plc_thinker) AS plc_thinker_rec, t_record(12, 'Q51300002', NULL, :plc_kiss) AS plc_kiss_rec \gset
SELECT t_say(t_record(12, 'Q51300001', :plc_casts), 'name', 'The Thinker, the casts (placing)');
SELECT t_say(:plc_thinker_rec, 'name', 'The Thinker (placing)'), t_say(:plc_thinker_rec, 'held_at', :plc_rodin::text, skey => 'rodin'),
       t_say(:plc_kiss_rec, 'name', 'The Kiss (placing)'), t_say(:plc_kiss_rec, 'held_at', :plc_rodin::text, skey => 'rodin');
SELECT settle_now();
INSERT INTO claims (record_id, field, statement_key) VALUES
  (:plc_thinker_rec, 'classified_as', 'Q51300001$' || upper(md5('P135:Q40415'))),
  (:plc_kiss_rec, 'classified_as', 'Q51300002$' || upper(md5('P135:Q40415')));
INSERT INTO claim_versions (claim_id, value_item, role, asserted_run_id)
SELECT c.id, 'Q40415', 'P135', (SELECT max(id) FROM runs WHERE source_id = 12) FROM claims c
 WHERE c.record_id IN (:plc_thinker_rec, :plc_kiss_rec) AND c.field = 'classified_as';
SELECT t_say(t_cur(:plc_ba), 'name', 'The Thinker, the cast in Buenos Aires (placing)'), t_say(t_cur(:plc_ba), 'location', pt(-58.3923, -34.6097));
SELECT t_say(t_cur(:plc_ba), 'part_of', :plc_casts::text, skey => 'cast', rl => 'copy');
SELECT settle_now();
INSERT INTO visits (user_id, place_id) VALUES (:plc_u1, :plc_ba);
SELECT expect('traveller-141 the cast of The Thinker in Buenos Aires, ticked, is The Thinker seen at Impressionism, the one of its works the traveller saw',
  (SELECT 'saw ' || seen FROM nodes_seen(:plc_u1, ARRAY[:plc_impr])),
  'saw 1');
ROLLBACK;

-- a tick on a region holding pieces of a brick counts in a region holding that brick uncut. The Florentine Chianti, the
-- province Firenze cut by its hills' outline, holds pieces of Firenze's brick, which the province Firenze, in the same
-- view, holds whole
BEGIN;
INSERT INTO users (id, uuid, display_name, role) VALUES (53001, md5('plan 53001')::uuid, 'Plan Chianti', 'user');
INSERT INTO visits (user_id, region_key_id) VALUES (53001, t_view_key(:c_chianti));
SELECT expect('traveller-142 a tick on the Florentine Chianti, which holds pieces of Firenze''s brick, paints Firenze too, which holds that brick uncut; Siena not',
  (SELECT string_agg(g.name || ':' || coalesce(p.paint, 'unpainted') || ':' || p.k || ' of ' || p.n, ',' ORDER BY g.name)
     FROM view_paint(53001, :c_wv_prov) p JOIN regions g ON g.id = p.region_id WHERE g.id IN (:c_chianti, :c_firenze, :c_siena))
  || '/' || (SELECT bool_and(b.parent_brick_id IS NOT NULL AND EXISTS (SELECT 1 FROM region_bricks f WHERE f.region_id = :c_firenze AND f.brick_id = b.parent_brick_id))
               FROM region_bricks rb JOIN bricks b ON b.id = rb.brick_id WHERE rb.region_id = :c_chianti),
  'Chianti (Florentine):visited:1 of 1,Firenze:visited:1 of 1,Siena:unpainted:0 of 1/true');
ROLLBACK;

SELECT count(*) AS doc_visits, (SELECT count(*) FROM claim_versions) AS doc_versions FROM visits \gset
SELECT v.user_id AS doc_u, v.place_id AS doc_p FROM visits v JOIN places p ON p.id = v.place_id
 WHERE p.merged_into_id IS NULL ORDER BY v.id LIMIT 1 \gset
SELECT expect_error('traveller-143 a traveller ticks a place once: a second tick of the same place is the same tick',
  format('INSERT INTO visits (user_id, place_id) VALUES (%s, %s)', :doc_u, :doc_p), '23505');
SELECT expect('traveller-144 a fresh database carries its one baseline row, not run',
  (SELECT string_agg(filename || ' ' || ran, ', ' ORDER BY filename) FROM schema_migrations), 'baseline false');
BEGIN;
SELECT expect('traveller-145 Places of worship states Santa Maria in Trastevere in its regional tier: the tier takes world, surroundings and regional',
  (t_say(:q_trastevere_rec, 'tier', 'regional', 4) IS NOT NULL)::text, 'true');
SELECT expect_error('traveller-146 and refuses a tier outside them', format('SELECT t_say(%s, %L, %L, 4)', :q_trastevere_rec, 'tier', 'national'), '23514');
ROLLBACK;
SELECT expect('traveller-147 the part leaves nothing behind', (SELECT count(*) FROM visits) || '/' || (SELECT count(*) FROM claim_versions),
  :'doc_visits' || '/' || :'doc_versions');

-- The national museum in Castel Sant'Angelo and the castle, drawn with one outline, and Art Museums' record of the
-- museum stating, as Wikidata does, that it lies in the castle (fixture item): a source's statement answers no pair of
-- one outline, since the two may be one place and the source in error, so the pair stays asked and each tick visits
-- the place ticked alone, until a curator says (#2125)
BEGIN;
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000063040', 'placed traveller at the castle (fixture)', 'user'),
  ('00000000-0000-4000-8000-000000063041', 'placed traveller at the museum (fixture)', 'user');
SELECT id AS placed_ua FROM users WHERE uuid = '00000000-0000-4000-8000-000000063040' \gset
SELECT id AS placed_ub FROM users WHERE uuid = '00000000-0000-4000-8000-000000063041' \gset
INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (63040), (63041);
SELECT t_record(2, 'Q63000040', 63040) AS placed_mus_rec \gset
SELECT t_say(:placed_mus_rec, 'name', 'Museo Nazionale di Castel Sant''Angelo (placed)'), t_say(:placed_mus_rec, 'location', pt(12.4663, 41.9031)),
       t_say(:placed_mus_rec, 'outline', ST_AsText(box(12.4650, 41.9022, 12.4676, 41.9040))), t_say(:placed_mus_rec, 'within', '63041', skey => 'castle');
SELECT t_arrive(:placed_mus_rec, 'accepted');
SELECT t_say(t_cur(63041), 'name', 'Castel Sant''Angelo (placed)'), t_say(t_cur(63041), 'location', pt(12.4663, 41.9031)),
       t_say(t_cur(63041), 'outline', ST_AsText(box(12.4650, 41.9022, 12.4676, 41.9040))), t_say(t_cur(63041), 'admission', 'admitted', 6);
SELECT settle_now();
INSERT INTO visits (user_id, place_id) VALUES (:placed_ua, 63041), (:placed_ub, 63040);
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('traveller-148 Art Museums states the museum lies in the castle, one outline: the statement is shown, and still one row of basis mutual, asked in the queue; the castle''s tick visits the castle alone, the museum''s the museum alone',
  (SELECT count(*) FROM shown_claims WHERE place_id = 63040 AND field = 'within' AND NOT curator)
  || '/' || (SELECT string_agg(basis, ',') FROM lies_within WHERE inner_id IN (63040, 63041) AND outer_id IN (63040, 63041))
  || '/' || (SELECT count(*) FROM queue WHERE ask = 'mutual' AND place_id IN (63040, 63041))
  || '/' || (SELECT string_agg(DISTINCT place_id::text, ',' ORDER BY place_id::text) FROM visited_places WHERE user_id = :placed_ua AND place_id IN (63040, 63041))
  || '/' || (SELECT string_agg(DISTINCT place_id::text, ',' ORDER BY place_id::text) FROM visited_places WHERE user_id = :placed_ub AND place_id IN (63040, 63041)),
  '1/mutual/1/63041/63040');
ROLLBACK;

-- The Frontiers of the Roman Empire (63080), whose parts are Hadrian's Wall (63081), itself a whole of three forts
-- (Segedunum, Housesteads, Birdoswald), and Bar Hill on the Antonine Wall. A traveller who walked Hadrian's Wall and
-- ticks it as a whole was at the Frontiers too, and does not say which forts: the Wall reads "? of 3" and the
-- Frontiers "? of 4", and one who never went "0 of 4". Museum Island (63086), its two museums its members, and the
-- James-Simon-Galerie, a point inside its outline that is no member: a traveller who ticked the gallery stood on the
-- island, and reads "? of 2" (the session's decision of 2026-11-20)
BEGIN;
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000063080', 'placed traveller on Hadrian''s Wall (fixture)', 'user'),
  ('00000000-0000-4000-8000-000000063081', 'placed traveller who never went (fixture)', 'user'),
  ('00000000-0000-4000-8000-000000063082', 'placed traveller at the James-Simon-Galerie (fixture)', 'user');
SELECT id AS placed_uw FROM users WHERE uuid = '00000000-0000-4000-8000-000000063080' \gset
SELECT id AS placed_un FROM users WHERE uuid = '00000000-0000-4000-8000-000000063081' \gset
SELECT id AS placed_ug FROM users WHERE uuid = '00000000-0000-4000-8000-000000063082' \gset
INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (63080), (63081), (63082), (63083), (63084), (63085), (63086), (63087), (63088), (63089);
SELECT t_say(t_cur(63080), 'name', 'Frontiers of the Roman Empire (placed)'), t_say(t_cur(63081), 'name', 'Hadrian''s Wall (placed)');
SELECT t_say(t_cur(63082), 'name', 'Segedunum (placed)'), t_say(t_cur(63082), 'location', pt(-1.5328, 54.9881)),
       t_say(t_cur(63083), 'name', 'Housesteads Roman Fort (placed)'), t_say(t_cur(63083), 'location', pt(-2.3306, 55.0134)),
       t_say(t_cur(63084), 'name', 'Birdoswald Roman Fort (placed)'), t_say(t_cur(63084), 'location', pt(-2.6024, 54.9893)),
       t_say(t_cur(63085), 'name', 'Bar Hill Roman Fort (placed)'), t_say(t_cur(63085), 'location', pt(-4.0886, 55.9637));
SELECT t_record(1, '6308', 63086) AS placed_mi_rec \gset
SELECT t_say(:placed_mi_rec, 'name', 'Museum Island (placed)'), t_say(:placed_mi_rec, 'outline', ST_AsText(box(13.3925, 52.5165, 13.4025, 52.5225))),
       t_say(:placed_mi_rec, 'listed', NULL, 1, '1999-12');
SELECT t_say(t_cur(63087), 'name', 'Neues Museum (placed)'), t_say(t_cur(63087), 'location', pt(13.3979, 52.5200)),
       t_say(t_cur(63088), 'name', 'Pergamonmuseum (placed)'), t_say(t_cur(63088), 'location', pt(13.3966, 52.5212)),
       t_say(t_cur(63089), 'name', 'James-Simon-Galerie (placed)'), t_say(t_cur(63089), 'location', pt(13.3958, 52.5194));
SELECT settle_now();
SELECT t_say(t_cur(63081), 'part_of', '63080', skey => 'frontiers', rl => 'component'),
       t_say(t_cur(63085), 'part_of', '63080', skey => 'frontiers', rl => 'component'),
       t_say(t_cur(63087), 'part_of', '63086', skey => 'island', rl => 'member'),
       t_say(t_cur(63088), 'part_of', '63086', skey => 'island', rl => 'member');
SELECT count(t_say(t_cur(x), 'part_of', '63081', skey => 'wall', rl => 'component')) FROM unnest(ARRAY[63082, 63083, 63084]) x;
SELECT settle_now();
INSERT INTO visits (user_id, place_id) VALUES (:placed_uw, 63081), (:placed_ug, 63089);
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('traveller-149 Hadrian''s Wall ticked as a whole reads "? of 3", and the Frontiers, which the tick visits, "? of 4"; one who never went reads "0 of 4"',
  (SELECT CASE WHEN whole_ticked AND k = 0 THEN '?' ELSE k::text END || ' of ' || n FROM whole_progress(:placed_uw, 63081))
  || '/' || (SELECT CASE WHEN whole_ticked AND k = 0 THEN '?' ELSE k::text END || ' of ' || n FROM whole_progress(:placed_uw, 63080))
  || '/' || (SELECT CASE WHEN whole_ticked AND k = 0 THEN '?' ELSE k::text END || ' of ' || n FROM whole_progress(:placed_un, 63080)),
  '? of 3/? of 4/0 of 4');
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('traveller-150 the James-Simon-Galerie, ticked, lies within Museum Island and is no member of it: the island reads "? of 2"',
  (SELECT CASE WHEN whole_ticked AND k = 0 THEN '?' ELSE k::text END || ' of ' || n FROM whole_progress(:placed_ug, 63086)), '? of 2');
ROLLBACK;

-- Piazza Barberini in Rome, crowded out of Squares & streets by ten better-known squares within 10 km (ADR-0172; the
-- smoke's own squares), ticked: the tick stands, and the square counts toward no total, as no list of the kind holds
-- it; a curator's pin keeps it in, and it counts
BEGIN;
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000063090', 'placed traveller at Piazza Barberini (fixture)', 'user') RETURNING id AS placed_ubar \gset
SELECT m.place_id AS placed_barb FROM memberships m JOIN places p ON p.id = m.place_id WHERE p.name = 'Piazza Barberini' AND m.kind_id = 9 \gset
INSERT INTO visits (user_id, place_id) VALUES (:placed_ubar, :placed_barb);
SELECT expect('traveller-151 Piazza Barberini, crowded out of Squares & streets, ticked: the tick stands and counts in no kind',
  (SELECT crowded::text FROM memberships WHERE place_id = :placed_barb AND kind_id = 9) || '/' || (SELECT count(*) FROM live_visits WHERE user_id = :placed_ubar)
  || '/' || coalesce((SELECT string_agg(kind_id || ':' || places, ',' ORDER BY kind_id) FROM kind_visits(:placed_ubar)), 'none'), 'true/1/none');
SELECT t_say(t_cur(:placed_barb), 'crowding', 'list', 9);
SELECT settle_now();
SELECT expect('traveller-152 a curator''s pin keeps it in the lists, and it counts among the traveller''s squares',
  (SELECT crowded::text FROM memberships WHERE place_id = :placed_barb AND kind_id = 9)
  || '/' || coalesce((SELECT string_agg(kind_id || ':' || places, ',' ORDER BY kind_id) FROM kind_visits(:placed_ubar)), 'none'), 'false/9:1');
ROLLBACK;

-- A place is named by a fixture item (Q660001nn), never its real one. each settle_now stands for the commit of what it
-- follows, and SET CONSTRAINTS... IMMEDIATE for the checks the commit runs.
SELECT count(*) AS atlas_maps0 FROM maps \gset
SELECT count(*) AS atlas_places0 FROM places \gset
SELECT count(*) AS atlas_users0 FROM users \gset
SELECT count(*) AS atlas_releases0 FROM canon_releases \gset
SELECT current_release() AS atlas_release0 \gset
BEGIN;
-- this part's readers (the lookups, the writers of a place, a class and a classification, a traveller's tick, a node's
-- representatives and a region's slice are in smoke.sql): a subject's badges; a map's closing, line by line; a map's
-- findings; a region's suggestions, line by line
CREATE OR REPLACE FUNCTION t_atlas_badges(p int) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(b.name || ': ' || b.path, ' | ' ORDER BY b.name COLLATE "C"), 'none') FROM subject_badges(p, NULL, '{en}') b $$;
CREATE OR REPLACE FUNCTION t_atlas_closing(u int, map text, day int DEFAULT NULL) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(c.level || ' ' || c.line || ' ' || c.k || ' of ' || c.n, ', '
                             ORDER BY c.level, array_position(ARRAY['ordinary', 'expedition', 'closed', 'gone'], c.line)), 'none')
    FROM map_closing(u, ARRAY[mp(map)], day) c $$;
CREATE OR REPLACE FUNCTION t_atlas_findings(map text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(n.key || ' ' || f.finding || coalesce(' ' || coalesce(f.item, t_name(f.place_id, f.work_id)), ''), ', '
                             ORDER BY n.key COLLATE "C", f.finding, f.ord), 'none')
    FROM map_findings(mp(map)) f JOIN map_nodes n ON n.id = f.node_id $$;
CREATE OR REPLACE FUNCTION t_atlas_sugg(region_key int, lim int) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(x.line || ' ' || x.k || ': ' || x.names, ' | ' ORDER BY x.line), 'none')
    FROM (SELECT s.line, coalesce((SELECT n.key FROM map_nodes n WHERE n.id = s.node_id), t_name(s.class_id, NULL)) AS k,
                 string_agg(t_name(s.place_id, s.work_id), ', ' ORDER BY t_name(s.place_id, s.work_id) COLLATE "C") AS names
            FROM region_suggestions(region_key, lim) s GROUP BY s.line, s.node_id, s.class_id) x $$;
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000066001', 'atlas traveller', 'user') RETURNING id AS atlas_u1 \gset
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000066002', 'atlas traveller who saw the Buddhas', 'user') RETURNING id AS atlas_u2 \gset

-- ---------------------------------------------------------------- the ground: boxes round the cases' real places
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence, url) VALUES (340, 'Maps12 fixture boxes', 'land', '1', md5('1'), '2026-11-23', 'fixture', NULL);
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2)
SELECT 66000 + id, 66000 + par, nm, 340, k, CASE WHEN par IS NULL THEN 0 ELSE 1 END, g IS NULL, g, CASE WHEN g IS NULL THEN NULL ELSE geo_area_km2(g) END FROM (VALUES
  (1, NULL::int, 'Germany', 'DEU', NULL::geometry), (11, 1, 'Schleswig-Holstein (fixture)', 'DEU.x-sh', box(9.5, 53.3, 11.4, 54.5)),
  (12, 1, 'North Rhine-Westphalia (fixture)', 'DEU.x-nrw', box(5.9, 50.3, 9.4, 52.5)),
  (2, NULL, 'France', 'FRA', NULL), (21, 2, 'Île-de-France (fixture)', 'FRA.x-idf', box(1.4, 48.1, 3.6, 49.3)),
  (22, 2, 'Normandy (fixture)', 'FRA.x-nor', box(-1.9, 48.5, 1.39, 50.1)),
  (3, NULL, 'United Kingdom', 'GBR', NULL), (31, 3, 'England (fixture)', 'GBR.x', box(-3.0, 50.5, 1.0, 52.6)),
  (4, NULL, 'Ukraine', 'UKR', NULL), (41, 4, 'Chernobyl Exclusion Zone (fixture)', 'UKR.x-zone', box(29.6, 51.0, 30.6, 51.6)),
  (5, NULL, 'Afghanistan', 'AFG', NULL), (51, 5, 'Bamyan (fixture)', 'AFG.x-bamyan', box(66.5, 34.4, 68.5, 35.3)),
  (6, NULL, 'Kenya', 'KEN', NULL), (61, 6, 'Narok (fixture)', 'KEN.x-narok', box(34.8, -1.55, 36.2, -0.9)),
  (62, 6, 'Nairobi (fixture)', 'KEN.x-nairobi', box(36.6, -1.45, 37.1, -1.15)),
  (7, NULL, 'Tanzania', 'TZA', NULL), (71, 7, 'Serengeti (fixture)', 'TZA.x-serengeti', box(34.0, -3.3, 35.4, -1.56)),
  (8, NULL, 'India', 'IND', NULL), (81, 8, 'Gujarat (fixture)', 'IND.x-gujarat', box(68.0, 20.0, 74.5, 24.7)),
  (9, NULL, 'Sri Lanka', 'LKA', NULL), (91, 9, 'Southern Province (fixture)', 'LKA.x-south', box(80.0, 5.9, 82.0, 6.9))) v(id, par, nm, k, g);
INSERT INTO countries (key, iso_code, item, name, kind) VALUES
  ('DE', 'DE', 'Q183', 'Germany', 'iso_entry'), ('FR', 'FR', 'Q142', 'France', 'iso_entry'), ('GB', 'GB', 'Q145', 'United Kingdom', 'iso_entry'),
  ('UA', 'UA', 'Q212', 'Ukraine', 'iso_entry'), ('AF', 'AF', 'Q889', 'Afghanistan', 'iso_entry'), ('KE', 'KE', 'Q114', 'Kenya', 'iso_entry'),
  ('TZ', 'TZ', 'Q924', 'Tanzania', 'iso_entry'), ('IN', 'IN', 'Q668', 'India', 'iso_entry'), ('LK', 'LK', 'Q854', 'Sri Lanka', 'iso_entry')
ON CONFLICT DO NOTHING;
CREATE TEMP TABLE atlas_gid0 (k text, c text);
INSERT INTO atlas_gid0 VALUES ('DEU', 'DE'), ('FRA', 'FR'), ('GBR', 'GB'), ('UKR', 'UA'), ('AFG', 'AF'), ('KEN', 'KE'), ('TZA', 'TZ'), ('IND', 'IN'), ('LKA', 'LK');
INSERT INTO points_of_view (key, kind, source) VALUES ('atlas-fixture', 'provider', 'atlas fixture loader');
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (340, 'atlas fixture mirror', 'provisional', '2050-06-30', pov('atlas-fixture'));
INSERT INTO canon_release_editions (release_id, provider_id, pin, left_out) VALUES (340, 340, md5('1'), '{}');
INSERT INTO canon_regions (external_id) SELECT 'mirror:' || k FROM atlas_gid0 ON CONFLICT (external_id) DO NOTHING;
INSERT INTO attributions (release_id, pov_id, region_id, country_id) SELECT 340, pov('atlas-fixture'), crid('mirror:' || k), ccid(c) FROM atlas_gid0;
SELECT seed_bricks() >= 5;
SELECT mirror_provider(340::smallint) > 0;
SELECT derive_release(340::smallint) > 0;
SELECT build_canon_shapes(340::smallint) > 0;
-- the Chernobyl Exclusion Zone is closed (D075): entered by permit only
UPDATE canon_region_releases SET access = 'closed', access_evidence = 'closed (fixture: the Chernobyl Exclusion Zone, entered by permit only)'
 WHERE release_id = 340 AND region_id = crid('mirror:UKR.x-zone');
SET CONSTRAINTS release_goes_live IMMEDIATE;
UPDATE canon_releases SET state = 'live' WHERE id = 340;
SELECT t_views_due() >= 0 AS views_derived \gset
-- a view's region round Lübeck, for its suggestions
INSERT INTO world_views (name, description, kind) VALUES ('Maps12 fixture view', 'a region round Lübeck', 'grouping') RETURNING id AS atlas_view \gset
INSERT INTO regions (world_view_id, name) VALUES (:atlas_view, 'Holstein (fixture)') RETURNING id AS atlas_holstein \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES (:atlas_holstein, 'mirror:DEU.x-sh');
UPDATE regions SET geom = region_ground_geom(id), geom_area_km2 = geo_area_km2(region_ground_geom(id)) WHERE world_view_id = :atlas_view;
SELECT settle_now();
SELECT t_view_key(:atlas_holstein) AS atlas_holstein_key \gset

-- ---------------------------------------------------------------- the maps, as their import writes them
INSERT INTO maps (slug, lang, drawn_as, axis, is_public) VALUES ('atlas-styles', 'en', 'tree', 'years', true), ('atlas-gates', 'en', 'table', 'years', true);
INSERT INTO map_feeds (map_id, feed, subjects, asks) VALUES (mp('atlas-styles'), 'P149', ARRAY['place'], false), (mp('atlas-gates'), 'P31', ARRAY['place'], false);
INSERT INTO map_terms (map_id, vocab, term, asks, counts, single, acyclic, tree) VALUES
  (mp('atlas-styles'), 'link', 'part_of', false, true, true, true, true),
  (mp('atlas-styles'), 'link', 'also_in', false, true, false, true, false),
  (mp('atlas-gates'), 'link', 'part_of', false, true, true, true, true);
-- each node with its dates, its goal level and how many leads it passes up, under its container: Gothic architecture,
-- everyone's goal, holds Brick Gothic and French Gothic architecture, the enthusiast's goals
CREATE TEMP TABLE atlas_nodes (map text, key text, name text, vfrom text, vuntil text, goal smallint, leads smallint, parent text);
INSERT INTO atlas_nodes VALUES
  ('atlas-styles', 'x:gothic', 'Gothic architecture', '1140', '1600', 1, 1, NULL),
  ('atlas-styles', 'x:french', 'French Gothic architecture', '1140', '1500', 2, 2, 'x:gothic'),
  ('atlas-styles', 'x:rayonnant', 'Rayonnant', '1240', '1350', NULL, 1, 'x:french'),
  ('atlas-styles', 'x:flamboyant', 'Flamboyant', '1350', '1530', NULL, 1, 'x:french'),
  ('atlas-styles', 'x:english', 'English Gothic architecture', '1180', '1520', NULL, 1, 'x:gothic'),
  ('atlas-styles', 'x:brick', 'Brick Gothic', '1200', '1550', 2, 1, 'x:gothic'),
  ('atlas-styles', 'x:revival', 'Gothic Revival', '1740', '1900', 1, 1, NULL),
  ('atlas-styles', 'x:hanseatic', 'Hanseatic architecture (fixture)', '1250', '1600', NULL, 1, NULL),
  ('atlas-styles', 'x:soviet', 'Soviet modernism', '1955', '1991', 1, 1, NULL),
  ('atlas-styles', 'x:gandhara', 'Gandhara art', '-0100', '0700', 1, 1, NULL),
  ('atlas-styles', 'x:mozarabic', 'Mozarabic architecture', '0711', '1100', 1, 1, NULL),
  ('atlas-gates', 'x:gate', 'City gates (fixture)', NULL, NULL, NULL, 1, NULL),
  ('atlas-gates', 'x:gate_other', 'Town gates (fixture, a duplicate)', NULL, NULL, NULL, 1, NULL);
INSERT INTO map_nodes (map_id, key, valid_from, valid_until, goal, leads) SELECT mp(map), key, vfrom, vuntil, goal, leads FROM atlas_nodes;
INSERT INTO map_texts (map_id, node_id, lang, name) SELECT mp(map), nd(map, key), 'en', name FROM atlas_nodes;
INSERT INTO map_edges (map_id, node_id, kind, target_id) SELECT mp(map), nd(map, key), 'part_of', nd(map, parent) FROM atlas_nodes WHERE parent IS NOT NULL;
-- Brick Gothic is also in the Hanseatic tradition: an edge that counts, and no edge of the tree
INSERT INTO map_edges (map_id, node_id, kind, target_id) VALUES (mp('atlas-styles'), nd('atlas-styles', 'x:brick'), 'also_in', nd('atlas-styles', 'x:hanseatic'));
SET CONSTRAINTS map_nodes_goals, map_edges_goals IMMEDIATE;
SET CONSTRAINTS map_nodes_goals, map_edges_goals DEFERRED;
-- the places, each admitted by a curator, and the styles curators state (fixture items; Chartres Cathedral, Q66000199,
-- is not in the catalogue; Lübeck Cathedral is a curator's place with no item); the Buddhas of Bamiyan stood until
-- March 2001
SELECT t_admitted_place('St. Mary''s Church, Lübeck', 4, 10.6853, 53.8679, 'Q66000101') AS atlas_marien \gset
SELECT t_admitted_place('Holstentor', 6, 10.6803, 53.8664, 'Q66000102') AS atlas_holstentor \gset
SELECT t_admitted_place('Lübeck Cathedral', 4, 10.6893, 53.8597) AS atlas_dom \gset
SELECT t_admitted_place('Burgtor, Lübeck', 6, 10.6896, 53.8735, 'Q66000103') AS atlas_burgtor \gset
SELECT t_admitted_place('Cologne Cathedral', 4, 6.9583, 50.9413, 'Q66000104') AS atlas_koeln \gset
SELECT t_admitted_place('Salisbury Cathedral', 4, -1.7975, 51.0646, 'Q66000105') AS atlas_salisbury \gset
SELECT t_admitted_place('Sainte-Chapelle', 4, 2.3450, 48.8554, 'Q66000106') AS atlas_chapelle \gset
SELECT t_admitted_place('Saint-Maclou, Rouen', 4, 1.0986, 49.4406, 'Q66000107') AS atlas_maclou \gset
SELECT t_admitted_place('Palace of Westminster', 6, -0.1246, 51.4995, 'Q66000108') AS atlas_westminster \gset
SELECT t_admitted_place('Palace of Culture Energetik, Pripyat', 6, 30.0560, 51.4065, 'Q66000109') AS atlas_energetik \gset
SELECT t_admitted_place('Buddhas of Bamiyan', 5, 67.8256, 34.8320, 'Q66000110') AS atlas_buddhas \gset
SELECT t_admitted_place('Great St. Martin, Cologne', 4, 6.9622, 50.9384, 'Q66000111') AS atlas_martin \gset
SELECT t_say(t_cur(:atlas_buddhas), 'stood', NULL, NULL, '0507', '2001-03');
SELECT t_cls(t_cur(p), 'P149', (nd('atlas-styles', k))::text) FROM (VALUES (:atlas_marien, 'x:brick'), (:atlas_holstentor, 'x:brick'), (:atlas_dom, 'x:brick'),
  (:atlas_koeln, 'x:gothic'), (:atlas_salisbury, 'x:english'), (:atlas_chapelle, 'x:rayonnant'), (:atlas_maclou, 'x:flamboyant'),
  (:atlas_westminster, 'x:revival'), (:atlas_energetik, 'x:soviet'), (:atlas_buddhas, 'x:gandhara')) v(p, k);
SELECT t_cls(t_cur(p), 'P31', (nd('atlas-gates', 'x:gate'))::text) FROM (VALUES (:atlas_holstentor), (:atlas_burgtor)) v(p);
SELECT settle_now();
-- each node's representatives, as the import writes them once the pairs are settled: the editor's list with its source
INSERT INTO map_representatives (map_id, node_id, ord, item, place_id, source)
SELECT mp(map), nd(map, k), o, itm, p, 'the node''s article (fixture)' FROM (VALUES
  ('atlas-styles', 'x:gothic', 1, 'Q66000104', NULL::int), ('atlas-styles', 'x:gothic', 2, 'Q66000101', NULL),
  ('atlas-styles', 'x:gothic', 3, 'Q66000199', NULL), ('atlas-styles', 'x:gothic', 4, 'Q66000105', NULL),
  ('atlas-styles', 'x:brick', 1, 'Q66000101', NULL), ('atlas-styles', 'x:brick', 2, 'Q66000102', NULL), ('atlas-styles', 'x:brick', 3, NULL, :atlas_dom),
  ('atlas-styles', 'x:rayonnant', 1, 'Q66000106', NULL), ('atlas-styles', 'x:flamboyant', 1, 'Q66000107', NULL),
  ('atlas-styles', 'x:hanseatic', 1, 'Q66000102', NULL), ('atlas-styles', 'x:revival', 1, 'Q66000108', NULL),
  ('atlas-styles', 'x:soviet', 1, 'Q66000109', NULL), ('atlas-styles', 'x:gandhara', 1, 'Q66000110', NULL),
  ('atlas-gates', 'x:gate', 1, 'Q66000102', NULL), ('atlas-gates', 'x:gate', 2, 'Q66000103', NULL)) v(map, k, o, itm, p);
SELECT settle_now();
SELECT expect('traveller-153 the part''s ground is live and its places offered, the Buddhas of Bamiyan only before 2001, the Exclusion Zone closed, Lübeck''s places in the view''s region',
  current_release() || '/' || (SELECT count(*) FROM places p WHERE p.id IN (:atlas_marien, :atlas_holstentor, :atlas_dom, :atlas_burgtor, :atlas_koeln, :atlas_salisbury, :atlas_chapelle,
                                                                         :atlas_maclou, :atlas_westminster, :atlas_energetik, :atlas_martin)
                                                      AND EXISTS (SELECT 1 FROM offered_subject_kinds(p.id, NULL)))
  || '/' || EXISTS (SELECT 1 FROM offered_subject_kinds(:atlas_buddhas, NULL)) || ',' || EXISTS (SELECT 1 FROM offered_subject_kinds(:atlas_buddhas, NULL, int4range(d('2000-06-01'), d('2000-06-01'), '[]')))
  || '/' || (SELECT access FROM canon_region_releases WHERE release_id = 340 AND region_id = crid('mirror:UKR.x-zone'))
  || '/' || (SELECT count(*) FROM place_view_regions WHERE region_id = :atlas_holstein AND listing = 'offered'
                AND place_id IN (:atlas_marien, :atlas_holstentor, :atlas_dom, :atlas_burgtor)),
  '340/11/false,true/closed/4');

-- ---------------------------------------------------------------- a node says what was seen, never of how many
SELECT expect('traveller-154 what a traveller saw of a node is a count alone: nodes_seen returns how many were seen, in the wild and here, and whether it lists any, never an N or an "of"',
  pg_get_function_result('nodes_seen'::regproc), 'TABLE(node_id integer, seen integer, wild integer, here integer, listed boolean)');

-- ---------------------------------------------------------------- the representatives are the editor's, each counted at its node
SELECT expect_error('traveller-155 a building whose style lands only under Gothic Revival is no representative of Gothic architecture: the Palace of Westminster is refused',
  format('INSERT INTO map_representatives (map_id, node_id, ord, item, source) VALUES (%s, %s, 5, %L, %L); SET CONSTRAINTS map_representatives_counted IMMEDIATE', mp('atlas-styles'), nd('atlas-styles', 'x:gothic'), 'Q66000108', 'fixture'), '23514');
SELECT expect_error('traveller-156 a place that has an item is named by it, so a merge and a later arrival resolve it: St. Mary''s by its key is refused',
  format('INSERT INTO map_representatives (map_id, node_id, ord, place_id, source) VALUES (%s, %s, 4, %s, %L)', mp('atlas-styles'), nd('atlas-styles', 'x:brick'), :atlas_marien, 'fixture'), '23514');
SELECT expect_error('traveller-157 a node holding representatives is merged bare: its list is moved first',
  format('UPDATE map_nodes SET merged_into_id = %s WHERE id = %s', nd('atlas-gates', 'x:gate_other'), nd('atlas-gates', 'x:gate')), '23514');

-- ---------------------------------------------------------------- a parent's list composed along the tree
SELECT expect('traveller-158 Brick Gothic''s page: its own list in its editor''s order, St. Mary''s and the Holstentor by their items, Lübeck Cathedral, a curator''s place, by its key',
  t_reps(nd('atlas-styles', 'x:brick')), '1 St. Mary''s Church, Lübeck (x:brick), 2 Holstentor (x:brick), 3 Lübeck Cathedral (x:brick)');
SELECT expect('traveller-159 French Gothic architecture names no representative of its own and still passes on its children''s leads, Rayonnant''s Sainte-Chapelle and Flamboyant''s Saint-Maclou',
  t_reps(nd('atlas-styles', 'x:french')), '1 Sainte-Chapelle (x:rayonnant), 2 Saint-Maclou, Rouen (x:flamboyant)');
SELECT expect('traveller-160 Gothic architecture''s page: its own list (Chartres Cathedral, absent, left out), then each child''s leads in the order of their dates: French Gothic''s two, Brick Gothic''s one, St. Mary''s, which Gothic names itself and so shows once',
  t_reps(nd('atlas-styles', 'x:gothic')),
  '1 Cologne Cathedral (x:gothic), 2 St. Mary''s Church, Lübeck (x:gothic), 3 Salisbury Cathedral (x:gothic), 4 Sainte-Chapelle (x:rayonnant), 5 Saint-Maclou, Rouen (x:flamboyant)');
SELECT expect('traveller-161 only the tree composes: the Hanseatic tradition, which Brick Gothic is also in, lists its own Holstentor and none of Brick Gothic''s',
  t_reps(nd('atlas-styles', 'x:hanseatic')), '1 Holstentor (x:hanseatic)');
UPDATE map_nodes SET leads = 1 WHERE id = nd('atlas-styles', 'x:french');
SELECT settle_now();
SELECT expect('traveller-162 a child''s leads are its editor''s number: French Gothic passing one, Gothic architecture shows Sainte-Chapelle and not Saint-Maclou',
  t_reps(nd('atlas-styles', 'x:gothic')),
  '1 Cologne Cathedral (x:gothic), 2 St. Mary''s Church, Lübeck (x:gothic), 3 Salisbury Cathedral (x:gothic), 4 Sainte-Chapelle (x:rayonnant)');
UPDATE map_nodes SET leads = 2 WHERE id = nd('atlas-styles', 'x:french');
SELECT settle_now();

-- ---------------------------------------------------------------- the badge, on the deepest node naming the place
SELECT expect('traveller-163 St. Mary''s Church in Lübeck, named by Gothic architecture and by Brick Gothic, wears Brick Gothic''s badge, its path beside it',
  t_atlas_badges(:atlas_marien), 'Brick Gothic: Gothic architecture > Brick Gothic');
SELECT expect('traveller-164 every badge is returned, of every map: the Holstentor is an example of Brick Gothic, of the Hanseatic tradition and of city gates',
  t_atlas_badges(:atlas_holstentor), 'Brick Gothic: Gothic architecture > Brick Gothic | City gates (fixture): City gates (fixture) | Hanseatic architecture (fixture): Hanseatic architecture (fixture)');

-- ---------------------------------------------------------------- the node page and the node card
INSERT INTO visits (user_id, place_id) VALUES (:atlas_u1, :atlas_koeln), (:atlas_u1, :atlas_chapelle), (:atlas_u1, :atlas_westminster);
SELECT settle_now();
SELECT expect('traveller-165 Gothic architecture''s page for a traveller who saw Cologne Cathedral, the Sainte-Chapelle and the Palace of Westminster: the seen marked in the editor''s order, the rest worth seeing, beside "you saw 2" (Westminster is Gothic Revival)',
  t_reps(nd('atlas-styles', 'x:gothic'), :atlas_u1) || ' / saw ' || (SELECT seen FROM nodes_seen(:atlas_u1, ARRAY[nd('atlas-styles', 'x:gothic')])),
  '1 Cologne Cathedral* (x:gothic), 2 St. Mary''s Church, Lübeck (x:gothic), 3 Salisbury Cathedral (x:gothic), 4 Sainte-Chapelle* (x:rayonnant), 5 Saint-Maclou, Rouen (x:flamboyant) / saw 2');
UPDATE map_texts SET gloss = 'Gothic built in brick round the Baltic (fixture)', gloss_status = 'reviewed', article = 'Brick Gothic'
 WHERE node_id = nd('atlas-styles', 'x:brick');
UPDATE map_nodes SET picture_url = 'https://upload.wikimedia.org/wikipedia/commons/a/a1/Luebeck_Marienkirche_fixture.jpg',
       picture_credit = '{"author": "Fixture Author", "license": "CC BY-SA 4.0", "licenseUrl": "https://creativecommons.org/licenses/by-sa/4.0", "detailsUrl": "https://commons.wikimedia.org/wiki/File:Luebeck_Marienkirche_fixture.jpg"}'
 WHERE id = nd('atlas-styles', 'x:brick');
SELECT expect('traveller-166 Brick Gothic''s card: its name, gloss and article, its picture, a Commons file, with its credit, and its path',
  (SELECT c.name || ' | ' || c.gloss || ' | ' || c.article || ' | ' || c.picture_url || ' | ' || (c.picture_credit->>'author') || ', ' || (c.picture_credit->>'license') || ' | ' || c.path
     FROM node_card(nd('atlas-styles', 'x:brick'), '{en}') c),
  'Brick Gothic | Gothic built in brick round the Baltic (fixture) | Brick Gothic | https://upload.wikimedia.org/wikipedia/commons/a/a1/Luebeck_Marienkirche_fixture.jpg | Fixture Author, CC BY-SA 4.0 | Gothic architecture > Brick Gothic');
SELECT expect_error('traveller-167 a node''s picture is a Commons file or one we host, as a place''s is (ADR-0043): a picture from elsewhere is refused',
  format('UPDATE map_nodes SET picture_url = %L WHERE id = %s', 'https://example.org/marienkirche.jpg', nd('atlas-styles', 'x:brick')), '23514');
SELECT expect_error('traveller-168 and it carries its credit', format('UPDATE map_nodes SET picture_credit = NULL WHERE id = %s', nd('atlas-styles', 'x:brick')), '23514');

-- ---------------------------------------------------------------- what is worth seeing in a region, across maps
SELECT expect('traveller-169 round Lübeck: Gothic architecture first (everyone''s goal), with St. Mary''s; then Brick Gothic with what Gothic did not take; then the city gates of the second map, the Holstentor already shown; the Hanseatic tradition, left with nothing, drops',
  t_atlas_sugg(:atlas_holstein_key, 10), '1 x:gothic: St. Mary''s Church, Lübeck | 2 x:brick: Holstentor, Lübeck Cathedral | 3 x:gate: Burgtor, Lübeck');
SELECT expect('traveller-170 one budget across the maps: two lines', t_atlas_sugg(:atlas_holstein_key, 2), '1 x:gothic: St. Mary''s Church, Lübeck | 2 x:brick: Holstentor, Lübeck Cathedral');

-- ---------------------------------------------------------------- goals and a map's closing
SELECT expect('traveller-171 the styles map closes per level, never summed: everyone''s goals seen, Gothic architecture and Gothic Revival, 2 of 2 on the main line; Soviet modernism, its one building in the closed Exclusion Zone, on a line of its own; Gandhara art, its Buddhas destroyed, on the gone line; Mozarabic architecture, with no subject, on none; the enthusiast''s goals, French Gothic seen through the Sainte-Chapelle, 1 of 2',
  t_atlas_closing(:atlas_u1, 'atlas-styles'), '1 ordinary 2 of 2, 1 closed 0 of 1, 1 gone 0 of 1, 2 ordinary 1 of 2');
SELECT expect('traveller-978 a node says whether it has ever listed a subject, so its page tells a goal its editor left empty from one nothing of which was seen: Mozarabic architecture lists none; Gandhara art, its Buddhas destroyed in 2001, has listed them, unseen by this traveller',
  (SELECT string_agg(k || ':' || s.seen || ':' || s.listed, ',' ORDER BY k)
     FROM unnest(ARRAY['x:gandhara', 'x:mozarabic']) k CROSS JOIN LATERAL nodes_seen(:atlas_u1, ARRAY[nd('atlas-styles', k)]) s),
  'x:gandhara:0:true,x:mozarabic:0:false');
INSERT INTO map_nodes (map_id, key, valid_from, valid_until, goal) VALUES (mp('atlas-styles'), 'x:romanesque', '1000', '1200', 1);
INSERT INTO map_texts (map_id, node_id, lang, name) VALUES (mp('atlas-styles'), nd('atlas-styles', 'x:romanesque'), 'en', 'Romanesque architecture');
SELECT t_cls(t_cur(:atlas_martin), 'P149', (nd('atlas-styles', 'x:romanesque'))::text);
SELECT settle_now();
SET CONSTRAINTS map_nodes_goals, map_edges_goals IMMEDIATE;
SET CONSTRAINTS map_nodes_goals, map_edges_goals DEFERRED;
SELECT expect('traveller-172 a goal added reopens the map: Romanesque architecture, Great St. Martin''s style, makes the closed main line 2 of 3, and no "closed on" is kept',
  t_atlas_closing(:atlas_u1, 'atlas-styles'), '1 ordinary 2 of 3, 1 closed 0 of 1, 1 gone 0 of 1, 2 ordinary 1 of 2');
INSERT INTO visits (user_id, place_id) VALUES (:atlas_u1, :atlas_energetik);
SELECT settle_now();
SELECT expect('traveller-173 a goal whose only subject stands in a closed region is seen on its own line and never lowers the main one (decision Б): the Palace of Culture Energetik seen, Soviet modernism 1 of 1, the main line still 2 of 3',
  t_atlas_closing(:atlas_u1, 'atlas-styles'), '1 ordinary 2 of 3, 1 closed 1 of 1, 1 gone 0 of 1, 2 ordinary 1 of 2');
INSERT INTO visits (user_id, place_id) VALUES (:atlas_u2, :atlas_buddhas);
SELECT settle_now();
SELECT expect('traveller-174 a destroyed subject counts by date: who saw the Buddhas of Bamiyan has Gandhara art on today''s gone line, and on a day of 2000 it stood on the main line',
  t_atlas_closing(:atlas_u2, 'atlas-styles') || ' / ' || t_atlas_closing(:atlas_u2, 'atlas-styles', d('2000-06-01')),
  '1 ordinary 0 of 3, 1 closed 0 of 1, 1 gone 1 of 1, 2 ordinary 0 of 2 / 1 ordinary 1 of 4, 1 closed 0 of 1, 2 ordinary 0 of 2');
SELECT expect('traveller-175 a visitor with no ticks reads every goal unseen', t_atlas_closing(NULL, 'atlas-styles'), '1 ordinary 0 of 3, 1 closed 0 of 1, 1 gone 0 of 1, 2 ordinary 0 of 2');
SELECT expect_error('traveller-176 a level-2 goal stands under a level-1 goal: the Hanseatic tradition, under none, made the enthusiast''s goal is refused at the commit',
  format('UPDATE map_nodes SET goal = 2 WHERE id = %s; SET CONSTRAINTS map_nodes_goals IMMEDIATE', nd('atlas-styles', 'x:hanseatic')), '23514');
SELECT expect_error('traveller-177 a goal never stands under one of its own level: French Gothic made everyone''s goal under Gothic architecture is refused',
  format('UPDATE map_nodes SET goal = 1 WHERE id = %s; SET CONSTRAINTS map_nodes_goals IMMEDIATE', nd('atlas-styles', 'x:french')), '23514');
SELECT expect_error('traveller-178 nor is a level-2 goal left under none: Brick Gothic taken out of Gothic architecture''s tree is refused',
  format('DELETE FROM map_edges WHERE node_id = %s AND kind = %L; SET CONSTRAINTS map_edges_goals IMMEDIATE', nd('atlas-styles', 'x:brick'), 'part_of'), '23514');
SELECT expect_error('traveller-179 nor by taking the goal above it away: Gothic architecture no goal leaves Brick Gothic and French Gothic under none',
  format('UPDATE map_nodes SET goal = NULL WHERE id = %s; SET CONSTRAINTS map_nodes_goals IMMEDIATE', nd('atlas-styles', 'x:gothic')), '23514');
SELECT expect_error('traveller-180 a merged node carries no goal', format('UPDATE map_nodes SET merged_into_id = %s WHERE id = %s',
  nd('atlas-styles', 'x:revival'), nd('atlas-styles', 'x:mozarabic')), '23514');

-- ---------------------------------------------------------------- what the editor and the curators are shown
SELECT expect('traveller-181 the map''s findings, never a traveller''s line: Chartres Cathedral, named by Gothic architecture, is not in the catalogue (a curator''s coverage finding); Mozarabic architecture is a goal with no subject (the editor''s defect)',
  t_atlas_findings('atlas-styles'), 'x:gothic representative_absent Q66000199, x:mozarabic goal_empty');
SELECT t_cls(t_cur(:atlas_dom), 'P149', (nd('atlas-styles', 'x:brick'))::text, true);
SELECT t_cls(t_cur(:atlas_dom), 'P149', (nd('atlas-styles', 'x:revival'))::text);
SELECT settle_now();
SELECT expect('traveller-182 a statement changed since the import moves Lübeck Cathedral off Brick Gothic: its entry leaves Brick Gothic''s page and is named to the editor',
  t_reps(nd('atlas-styles', 'x:brick')) || ' / ' || t_atlas_findings('atlas-styles'),
  '1 St. Mary''s Church, Lübeck (x:brick), 2 Holstentor (x:brick) / x:brick representative_not_counted Lübeck Cathedral, x:gothic representative_absent Q66000199, x:mozarabic goal_empty');

-- ---------------------------------------------------------------- a map's sighting scope, the Big Five
-- The Big Five, seen on safari in Kenya and Tanzania: five goals, each a species' class object as its subject through
-- its own item (fixture items Q660002nn), the map counting wild sightings in Kenya and Tanzania alone. Kinds 6600-6602
-- (a kind's id is smallint): wildlife, zoos (captive) and national parks, each admitted by a curator
INSERT INTO kinds (id, name, slug, verb) VALUES (6600, 'Wildlife (atlas fixture)', 'wildlife-atlas-fixture', 'seen');
INSERT INTO kinds (id, name, slug, captive) VALUES (6601, 'Zoos (atlas fixture)', 'zoos-atlas-fixture', true),
  (6602, 'National parks (atlas fixture)', 'national-parks-atlas-fixture', false);
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 6600), (11, 6601), (11, 6602);
-- a traveller's tick on a class answered where: a place, or a region by its key with the traveller's mark
CREATE OR REPLACE FUNCTION t_atlas_wild(u int, map text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT string_agg(c.k || ' of ' || c.n || ', ' || c.wild || ' in the wild', ', ' ORDER BY c.level, c.line) FROM map_closing(u, ARRAY[mp(map)]) c $$;
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000066003', 'atlas traveller on safari', 'user') RETURNING id AS atlas_u3 \gset
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000066004', 'atlas traveller in Gujarat', 'user') RETURNING id AS atlas_u4 \gset
SELECT t_class(6600, 'Lion', 'Q66000201', 'KEN', 'TZA', 'IND') AS atlas_lion \gset
SELECT t_class(6600, 'Leopard', 'Q66000202', 'KEN', 'TZA', 'LKA') AS atlas_leopard \gset
SELECT t_class(6600, 'Black rhinoceros', 'Q66000203', 'KEN', 'TZA') AS atlas_rhino \gset
SELECT t_class(6600, 'African bush elephant', 'Q66000204', 'KEN', 'TZA') AS atlas_elephant \gset
SELECT t_class(6600, 'Cape buffalo', 'Q66000205', 'KEN', 'TZA') AS atlas_buffalo \gset
SELECT t_admitted_place('Nairobi Animal Orphanage', 6601, 36.7947, -1.3727) AS atlas_orphanage \gset
SELECT t_admitted_place('Serengeti National Park', 6602, 34.8333, -2.3333) AS atlas_serengeti \gset
SELECT t_admitted_place('Maasai Mara National Reserve', 6602, 35.1430, -1.4900) AS atlas_mara_reserve \gset
SELECT t_admitted_place('Yala National Park', 6602, 81.5200, 6.3700) AS atlas_yala \gset
SELECT t_admitted_place('Gir National Park', 6602, 70.8000, 21.1333) AS atlas_gir \gset
-- the Maasai Mara is a place where lions can be seen (a curator's word)
SELECT t_say(t_cur(:atlas_mara_reserve), 'part_of', :'atlas_lion', rl => 'seen_here', skey => 'atlas-lion');
INSERT INTO maps (slug, lang, drawn_as, axis, is_public, scope_wild) VALUES ('atlas-big-five', 'en', 'table', 'years', true, true);
INSERT INTO map_feeds (map_id, feed, subjects, asks) VALUES (mp('atlas-big-five'), 'own_item', ARRAY['class'], false);
INSERT INTO map_feed_kinds (map_id, feed, kind_id) VALUES (mp('atlas-big-five'), 'own_item', 6600);
INSERT INTO map_nodes (map_id, key, item, goal) SELECT mp('atlas-big-five'), k, itm, 1 FROM (VALUES
  ('x:lion', 'Q66000201'), ('x:leopard', 'Q66000202'), ('x:rhino', 'Q66000203'), ('x:elephant', 'Q66000204'), ('x:buffalo', 'Q66000205')) v(k, itm);
INSERT INTO map_scope_regions (map_id, region_key_id) VALUES (mp('atlas-big-five'), t_canon_key('mirror:KEN')), (mp('atlas-big-five'), t_canon_key('mirror:TZA'));
SELECT settle_now();
-- the safari traveller: a lion and a black rhinoceros at the orphanage, an elephant in the Serengeti, a Cape buffalo
-- in the Maasai Mara (a region, marked wild), a leopard at Yala; the second traveller: the Asiatic lion of Gir
SELECT t_saw(:atlas_u3, :atlas_lion, :atlas_orphanage), t_saw(:atlas_u3, :atlas_rhino, :atlas_orphanage),
       t_saw(:atlas_u3, :atlas_elephant, :atlas_serengeti), t_saw(:atlas_u3, :atlas_buffalo, NULL, t_canon_key('mirror:KEN.x-narok'), false),
       t_saw(:atlas_u3, :atlas_leopard, :atlas_yala), t_saw(:atlas_u4, :atlas_lion, :atlas_gir);
SELECT settle_now();
SELECT expect('traveller-183 the Big Five counts wild sightings in Kenya and Tanzania: the elephant in the Serengeti and the buffalo in the Maasai Mara count across the border; the lion and the rhinoceros at the Nairobi Animal Orphanage, inside the regions, are captive; the leopard of Yala and the Asiatic lion of Gir are ticked and not counted',
  t_atlas_closing(:atlas_u3, 'atlas-big-five') || ' / ' || t_atlas_closing(:atlas_u4, 'atlas-big-five'), '1 ordinary 2 of 5 / 1 ordinary 0 of 5');
SELECT expect('traveller-971 a profile reads the closings of several maps at once, the sightings read once for them all, and each map keeps its own scope: the Big Five still counts the elephant and the buffalo alone, beside the styles, which count every sighting, the leopard of Yala and the orphanage''s lion among them',
  (SELECT string_agg(m.slug || ' ' || c.level || ' ' || c.line || ' ' || c.k || ' of ' || c.n, ', ' ORDER BY m.slug COLLATE "C", c.level, c.line)
     FROM map_closing(:atlas_u3, ARRAY[mp('atlas-big-five'), mp('atlas-styles')]) c JOIN maps m ON m.id = c.map_id)
  || ' / ' || (SELECT string_agg(x.slug || ' sees ' || x.k, ', ' ORDER BY x.slug COLLATE "C")
                 FROM (SELECT m.slug, count(*) AS k FROM map_seen(:atlas_u3, ARRAY[mp('atlas-big-five'), mp('atlas-styles')]) s JOIN maps m ON m.id = s.map_id GROUP BY m.slug) x),
  'atlas-big-five 1 ordinary 2 of 5, atlas-styles 1 closed 0 of 1, atlas-styles 1 gone 0 of 1, atlas-styles 1 ordinary 0 of 3, atlas-styles 2 ordinary 0 of 2 / atlas-big-five sees 3, atlas-styles sees 8');
SELECT expect('traveller-184 the map''s page states its scope: wild sightings in Kenya and Tanzania; a map with none states none',
  (SELECT s.wild || ': ' || array_to_string(s.region_names, ', ') FROM map_scope(mp('atlas-big-five')) s) || ' / ' || (SELECT count(*) FROM map_scope(mp('atlas-styles'))),
  'true: Kenya, Tanzania / 0');
DELETE FROM map_scope_regions WHERE map_id = mp('atlas-big-five');
UPDATE maps SET scope_wild = false WHERE id = mp('atlas-big-five');
SELECT expect('traveller-185 a map with no scope counts every sighting, and how many were wild is a count beside the tick, never a lesser tick: Big Five 5 of 5, 3 in the wild',
  t_atlas_wild(:atlas_u3, 'atlas-big-five'), '5 of 5, 3 in the wild');
INSERT INTO map_scope_regions (map_id, region_key_id) VALUES (mp('atlas-big-five'), t_canon_key('mirror:KEN')), (mp('atlas-big-five'), t_canon_key('mirror:TZA'));
UPDATE maps SET scope_wild = true WHERE id = mp('atlas-big-five');
SELECT t_saw(:atlas_u3, :atlas_lion, NULL, t_canon_key('mirror:KEN.x-narok'), false);
SELECT t_saw(:atlas_u4, :atlas_buffalo, NULL, t_canon_key('mirror:KEN.x-narok'));
SELECT settle_now();
SELECT expect('traveller-186 the lion seen in the Maasai Mara too counts it; a buffalo there whose wildness its traveller has not said is not counted by a wild scope until it is',
  t_atlas_wild(:atlas_u3, 'atlas-big-five') || ' / ' || t_atlas_closing(:atlas_u4, 'atlas-big-five'), '3 of 5, 3 in the wild / 1 ordinary 0 of 5');
UPDATE visit_answers SET captive = false WHERE user_id = :atlas_u4 AND visit_id = (SELECT id FROM visits WHERE user_id = :atlas_u4 AND place_id = :atlas_buffalo);
SELECT expect('traveller-187 said wild, it counts', t_atlas_closing(:atlas_u4, 'atlas-big-five'), '1 ordinary 1 of 5');

-- ---------------------------------------------------------------- a region's slice, seen anywhere and seen here
SELECT expect('traveller-188 the Big Five in Tanzania: all five are placed there; the safari traveller has seen three, anywhere the map counts, and one here, the elephant in the Serengeti; in Kenya two, the lion and the buffalo in the Maasai Mara',
  t_slice(:atlas_u3, 'atlas-big-five', t_canon_key('mirror:TZA')) || ' / ' || t_slice(:atlas_u3, 'atlas-big-five', t_canon_key('mirror:KEN')),
  '1: 5, 3 anywhere, 1 here / 1: 5, 3 anywhere, 2 here');
INSERT INTO visits (user_id, place_id) VALUES (:atlas_u2, :atlas_koeln);
SELECT settle_now();
SELECT t_canon_key('mirror:FRA') AS atlas_fra \gset
SELECT expect('traveller-189 the styles in France, for a traveller who saw Cologne Cathedral: Gothic architecture seen anywhere and not here, French Gothic architecture neither',
  t_slice(:atlas_u2, 'atlas-styles', :atlas_fra), '1: 1, 1 anywhere, 0 here | 2: 1, 0 anywhere, 0 here');

-- ---------------------------------------------------------------- a class worth seeing in a region
INSERT INTO regions (world_view_id, name) VALUES (:atlas_view, 'Narok (fixture)') RETURNING id AS atlas_narok \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES (:atlas_narok, 'mirror:KEN.x-narok');
UPDATE regions SET geom = region_ground_geom(id), geom_area_km2 = geo_area_km2(region_ground_geom(id)) WHERE id = :atlas_narok;
SELECT settle_now();
SELECT t_view_key(:atlas_narok) AS atlas_narok_key \gset
SELECT expect('traveller-190 a class is suggested by its places in the region: round the Maasai Mara, the lion, which can be seen at the reserve',
  t_atlas_sugg(:atlas_narok_key, 10), '1 Lion: Maasai Mara National Reserve');
ROLLBACK;
SELECT expect('traveller-191 the part leaves nothing: no map, place, user or release of its own, the live release as it was, no fixture provider, kind or helper',
  ((SELECT count(*) FROM maps) - :atlas_maps0) || '/' || ((SELECT count(*) FROM places) - :atlas_places0) || '/' || ((SELECT count(*) FROM users) - :atlas_users0) || '/'
  || ((SELECT count(*) FROM canon_releases) - :atlas_releases0) || '/' || (current_release() = :atlas_release0)::text || '/'
  || (SELECT count(*) FROM division_providers WHERE id = 340) || '/' || (SELECT count(*) FROM kinds WHERE id BETWEEN 6600 AND 6602) || '/'
  || (SELECT count(*) FROM pg_proc WHERE proname IN ('t_atlas_badges', 't_atlas_closing', 't_atlas_findings',
                                                     't_atlas_sugg', 't_atlas_wild')),
  '0/0/0/0/true/0/0/0');
