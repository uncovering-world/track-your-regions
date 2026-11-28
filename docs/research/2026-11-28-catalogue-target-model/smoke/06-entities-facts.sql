-- smoke/06-entities-facts.sql: Entities (model.sql § 7), what a source states of a place: its shape stated or derived,
-- facts that had no field, UNESCO's component references, two coordinates in one record, the questions that follow, a
-- tick's referent, and a view's delete.
-- It runs under the provider's mirror, before the canon's first release. Its cases that read the canon's releases are
-- in smoke/18-entities.sql.
-- It holds ADR-0128, ADR-0150, ADR-0218, ADR-0219.
-- Cases entities-058 to entities-113.
-- It needs from earlier files:
--   smoke/02-time.sql: the variables :k_sen_a, :kva, :kvb, :kvf, :n_cts, :n_cts_visit
--   smoke/04-regions.sql: the variables :n_bare, :n_dk, :n_route, :n_scand, :n_se, :n_wva, :n_wvb
--   smoke/06-entities-sources.sql: the variables :n_gion, :n_mids, :n_perg, :n_skellig
-- and smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- ---------------------------------------------------------------- shape is stated, or derived by ADR-0218 d3
-- the Canal du Midi (fixture line through four points on the canal, to about a kilometre: Toulouse, the Grand Bassin of
-- Castelnaudary, Béziers, the Étang de Thau, its point the Grand Bassin) gains two of its works as parts, about 6 km
-- apart: the Fonserannes locks and the Malpas tunnel (to about a kilometre). holds each "part of" until a curator
-- answers, the canal having no part yet.
BEGIN;
SELECT t_place() AS n_cdm \gset
SELECT t_record(12, 'Q' || (7260000 + :n_cdm), :n_cdm) AS n_cdm_rec \gset
SELECT t_say(:n_cdm_rec, 'name', 'Canal du Midi');
SELECT t_say(:n_cdm_rec, 'location', pt(1.9533, 43.3133));
SELECT t_say(:n_cdm_rec, 'line', 'LINESTRING(1.4180 43.6110, 1.9533 43.3133, 3.1960 43.3310, 3.5100 43.3350)');
SELECT t_place() AS n_fons \gset
SELECT t_record(12, 'Q' || (7260000 + :n_fons), :n_fons) AS n_fons_rec \gset
SELECT t_say(:n_fons_rec, 'name', 'Fonserannes Locks');
SELECT t_say(:n_fons_rec, 'location', pt(3.1960, 43.3310));
SELECT t_say(:n_fons_rec, 'part_of', :n_cdm::text, skey => 'p361', rl => 'member');
SELECT t_place() AS n_malpas \gset
SELECT t_record(12, 'Q' || (7260000 + :n_malpas), :n_malpas) AS n_malpas_rec \gset
SELECT t_say(:n_malpas_rec, 'name', 'Malpas Tunnel');
SELECT t_say(:n_malpas_rec, 'location', pt(3.1290, 43.3110));
SELECT t_say(:n_malpas_rec, 'part_of', :n_cdm::text, skey => 'p361', rl => 'member');
COMMIT;
SELECT expect('entities-058 before its parts, the canal is a line, drawn by its own line, with a pin',
  (SELECT shape || '/' || (line IS NOT NULL) || '/' || (location IS NOT NULL) FROM places WHERE id = :n_cdm), 'line/true/true');
SELECT expect('entities-059 each "part of" toward a canal with no part yet waits for a curator',
  (SELECT string_agg(q.ask, ',') FROM queue q WHERE q.field = 'part_of' AND q.place_id IN (:n_fons, :n_malpas)), 'proposal,proposal');
BEGIN;
SELECT n_accept_parts(ARRAY[:n_fons, :n_malpas]);
COMMIT;
SELECT expect('entities-060 the canal counts its two works', (SELECT count(*) FROM whole_leaves WHERE whole_id = :n_cdm)::text, '2');
-- ADR-0218 d2, d3, "an area or a line that gains parts keeps its shape": the canal, a line with parts, is drawn by its
-- line and keeps its pin, though its locks lie 6 km apart
SELECT expect('entities-061 the Canal du Midi keeps its line and its pin when the locks are part of it',
  (SELECT shape || '/' || (line IS NOT NULL) || '/' || (location IS NOT NULL) FROM places WHERE id = :n_cdm), 'line/true/true');

-- Museum Island, Berlin (the World Heritage reference 7262 a fixture): its museums are its members, a few hundred
-- metres apart, and it keeps its area and its pin
BEGIN;
SELECT t_place() AS n_mi \gset
SELECT t_record(1, '7262', :n_mi) AS n_mi_rec \gset
SELECT t_say(:n_mi_rec, 'name', 'Museumsinsel (Museum Island), Berlin');
SELECT t_say(:n_mi_rec, 'location', pt(13.3966, 52.5212));
SELECT t_say(:n_mi_rec, 'outline', ST_AsText(ST_MakeEnvelope(13.392, 52.517, 13.402, 52.524, 4326)));
SELECT t_say(:n_mi_rec, 'buffer_outline', ST_AsText(ST_MakeEnvelope(13.385, 52.512, 13.410, 52.528, 4326)), 1);
SELECT t_place() AS n_bode \gset
SELECT t_record(12, 'Q' || (7260000 + :n_bode), :n_bode) AS n_bode_rec \gset
SELECT t_say(:n_bode_rec, 'name', 'Bode-Museum');
SELECT t_say(:n_bode_rec, 'location', pt(13.3947, 52.5219));
SELECT t_say(:n_bode_rec, 'part_of', :n_mi::text, skey => 'p361', rl => 'member');
SELECT t_place() AS n_altes \gset
SELECT t_record(12, 'Q' || (7260000 + :n_altes), :n_altes) AS n_altes_rec \gset
SELECT t_say(:n_altes_rec, 'name', 'Altes Museum');
SELECT t_say(:n_altes_rec, 'location', pt(13.3985, 52.5194));
SELECT t_say(:n_altes_rec, 'part_of', :n_mi::text, skey => 'p361', rl => 'member');
-- the Pergamon Museum is a member of it too
SELECT t_say(t_record(12, 'Q' || (7260000 + :n_perg), :n_perg), 'part_of', :n_mi::text, skey => 'p361', rl => 'member');
COMMIT;
BEGIN;
SELECT n_accept_parts(ARRAY[:n_bode, :n_altes, :n_perg]);
COMMIT;
SELECT expect('entities-062 Museum Island keeps its area and its pin, and counts its three museums',
  (SELECT shape || '/' || (outline IS NOT NULL) || '/' || (location IS NOT NULL) FROM places WHERE id = :n_mi) || '/'
  || (SELECT count(*) FROM whole_leaves WHERE whole_id = :n_mi), 'area/true/true/3');

-- a serial World Heritage Site: the Wooden Churches of Southern Małopolska (fixture reference 7261), two of its
-- churches listed as its components by source 10, about 100 km apart (to about a kilometre): it is shown by its parts
BEGIN;
SELECT t_place() AS n_wc \gset
SELECT t_record(1, '7261', :n_wc) AS n_wc_rec \gset
SELECT t_say(:n_wc_rec, 'name', 'Wooden Churches of Southern Małopolska');
SELECT t_say(:n_wc_rec, 'location', pt(20.20, 49.46));
SELECT t_place() AS n_debno \gset
SELECT t_record(12, 'Q' || (7260000 + :n_debno), :n_debno) AS n_debno_rec \gset
SELECT t_say(:n_debno_rec, 'name', 'Church of St Michael the Archangel, Dębno');
SELECT t_say(:n_debno_rec, 'location', pt(20.2083, 49.4589));
SELECT t_say(t_record(10, '7261-001#1', :n_debno), 'part_of', :n_wc::text, skey => '7261', rl => 'component');
SELECT t_place() AS n_binarowa \gset
SELECT t_record(12, 'Q' || (7260000 + :n_binarowa), :n_binarowa) AS n_binarowa_rec \gset
SELECT t_say(:n_binarowa_rec, 'name', 'Church of St Michael the Archangel, Binarowa');
SELECT t_say(:n_binarowa_rec, 'location', pt(21.2268, 49.7560));
SELECT t_say(t_record(10, '7261-002#1', :n_binarowa), 'part_of', :n_wc::text, skey => '7261', rl => 'component');
COMMIT;
SELECT expect('entities-063 the list''s components need no curator, and the serial site is shown by its two churches: no pin of its own',
  (SELECT shape || '/' || (location IS NULL) FROM places WHERE id = :n_wc) || '/' || (SELECT count(*) FROM whole_leaves WHERE whole_id = :n_wc), 'none/true/2');
-- a curator's shape wins (Gion Matsuri below) over every rule but a class's (over ADR-0218 d3's "but the first: a
-- serial World Heritage site is none"): the list's none is the default, and a curator's point for the site pins it on
-- its coordinate (UNESCO's), its churches still its parts; nothing is asked
SELECT t_say(t_cur(:n_wc), 'shape', 'point') AS n_wc_pt \gset
SELECT expect('entities-064 a curator''s point on a serial World Heritage Site is its shape: pinned on its coordinate, still counting its churches, and nothing asked',
  (SELECT status FROM claim_versions WHERE id = :n_wc_pt) || '/' || (SELECT shape || '/' || (location IS NULL) FROM places WHERE id = :n_wc)
  || '/' || (SELECT count(*) FROM whole_leaves WHERE whole_id = :n_wc) || '/' || (SELECT count(*) FROM queue WHERE place_id = :n_wc AND field = 'shape'),
  'accepted/point/false/2/0');
-- a curator's "none" (a festival with a source's coordinate has no ground of its own): no pin, the CHECK holds
SELECT t_say(t_cur(:n_gion), 'shape', 'none');
SELECT expect('entities-065 a curator''s none takes the Gion Matsuri''s pin away; Wikidata''s coordinate is still its claim',
  (SELECT shape || '/' || (location IS NULL) FROM places WHERE id = :n_gion) || '/' || (SELECT count(*) FROM shown_claims WHERE place_id = :n_gion AND field = 'location'), 'none/true/1');
-- a bridge of 1 km or more is a line, a shorter one a point (ADR-0218 d3): the Øresund Bridge (fixture line between its
-- ends, about 8.6 km; its point the line's middle) and Charles Bridge, Prague (fixture line of about 500 m)
BEGIN;
SELECT t_place() AS n_oresund \gset
SELECT t_record(8, 'Q' || (7260000 + :n_oresund), :n_oresund) AS n_oresund_rec \gset
SELECT t_say(:n_oresund_rec, 'name', 'Øresund Bridge');
SELECT t_say(:n_oresund_rec, 'location', pt(12.84, 55.578));
SELECT t_say(:n_oresund_rec, 'type', 'bridge', 8);
SELECT t_say(:n_oresund_rec, 'admission', 'admitted', 8);
SELECT t_say(t_record(13, 'way/' || (7260000 + :n_oresund), :n_oresund), 'line', 'LINESTRING(12.775 55.590, 12.905 55.566)');
SELECT t_place() AS n_charles \gset
SELECT t_record(8, 'Q' || (7260000 + :n_charles), :n_charles) AS n_charles_rec \gset
SELECT t_say(:n_charles_rec, 'name', 'Charles Bridge');
SELECT t_say(:n_charles_rec, 'location', pt(14.4114, 50.0865));
SELECT t_say(:n_charles_rec, 'type', 'bridge', 8);
SELECT t_say(:n_charles_rec, 'admission', 'admitted', 8);
SELECT t_say(t_record(13, 'way/' || (7260000 + :n_charles), :n_charles), 'line', 'LINESTRING(14.4078 50.0862, 14.4148 50.0866)');
COMMIT;
SELECT t_arrive(r.id, 'accepted') FROM records r WHERE r.place_id IN (:n_oresund, :n_charles) AND r.status = 'proposed';
SELECT expect('entities-066 the Øresund Bridge is a line, Charles Bridge a point, each with its pin',
  (SELECT string_agg(shape || ':' || (location IS NOT NULL), ',' ORDER BY id) FROM places WHERE id IN (:n_oresund, :n_charles)), 'line:true,point:true');
-- a whole counts a part with a shape of its own as one, and walks through a serial part (ADR-0218 d2): a fixture whole
-- of Berlin's World Heritage holds Museum Island (an area): one leaf. The Frontiers of the Roman Empire (fixture item)
-- hold Hadrian's Wall (fixture point), counted itself while it has no parts...
BEGIN;
SELECT t_place() AS n_berlin_whs \gset
SELECT t_say(t_cur(:n_berlin_whs), 'name', 'World Heritage in Berlin (fixture whole)');
SELECT t_say(t_cur(:n_mi), 'part_of', :n_berlin_whs::text, skey => 'berlin', rl => 'member');
SELECT t_place() AS n_frontiers \gset
SELECT t_record(12, 'Q' || (7260000 + :n_frontiers), :n_frontiers) AS n_frontiers_rec \gset
SELECT t_say(:n_frontiers_rec, 'name', 'Frontiers of the Roman Empire');
SELECT t_place() AS n_hw \gset
SELECT t_record(12, 'Q' || (7260000 + :n_hw), :n_hw) AS n_hw_rec \gset
SELECT t_say(:n_hw_rec, 'name', 'Hadrian''s Wall');
SELECT t_say(:n_hw_rec, 'location', pt(-2.3306, 55.0240));
SELECT t_say(:n_hw_rec, 'part_of', :n_frontiers::text, skey => 'p361', rl => 'component');
COMMIT;
BEGIN;
SELECT n_accept_parts(ARRAY[:n_hw]);
COMMIT;
SELECT expect('entities-067 Berlin''s whole counts Museum Island as one; the Frontiers count Hadrian''s Wall while it has no parts',
  (SELECT string_agg(leaf_id::text, ',') FROM whole_leaves WHERE whole_id = :n_berlin_whs) || '/' || (SELECT string_agg(leaf_id::text, ',') FROM whole_leaves WHERE whole_id = :n_frontiers),
  :n_mi || '/' || :n_hw);
-- ...and its forts once it has them: Housesteads (55.0134, -2.3306) and Birdoswald (54.9893, -2.6024), about 17 km
-- apart, make Hadrian's Wall a series. Housesteads' "part of" waits (the wall has no part yet); Birdoswald's, coming
-- after it, is a claim with no question (Housesteads and Hadrian's Wall)
BEGIN;
SELECT t_place() AS n_house \gset
SELECT t_record(12, 'Q' || (7260000 + :n_house), :n_house) AS n_house_rec \gset
SELECT t_say(:n_house_rec, 'name', 'Housesteads Roman Fort');
SELECT t_say(:n_house_rec, 'location', pt(-2.3306, 55.0134));
SELECT t_say(:n_house_rec, 'part_of', :n_hw::text, skey => 'p361', rl => 'member') AS n_house_v \gset
COMMIT;
SELECT expect('entities-068 the first part of a wall with no parts is a proposal', (SELECT status FROM claim_versions WHERE id = :n_house_v), 'proposed');
SELECT t_answer(:n_house_v, 'accepted');
BEGIN;
SELECT t_place() AS n_bird \gset
SELECT t_record(12, 'Q' || (7260000 + :n_bird), :n_bird) AS n_bird_rec \gset
SELECT t_say(:n_bird_rec, 'name', 'Birdoswald Roman Fort');
SELECT t_say(:n_bird_rec, 'location', pt(-2.6024, 54.9893));
SELECT t_say(:n_bird_rec, 'part_of', :n_hw::text, skey => 'p361', rl => 'member') AS n_bird_v \gset
COMMIT;
SELECT expect('entities-069 the next part of a wall whose parts are confirmed is no question', (SELECT status FROM claim_versions WHERE id = :n_bird_v), 'accepted');
-- the forts lie about 17 km apart, so Hadrian's Wall is a series and the Frontiers count the forts. settle step 2
-- measures a whole's parts by the pins cached on places before this settle writes them: Birdoswald, arriving in the
-- same transaction as its "part of", has no cached pin yet, the wall measures one fort, stays an area with a pin, and
-- nothing settles it again (the order of arrival decides the shape)
SELECT expect('entities-070 Hadrian''s Wall is now a series with no pin, and the Frontiers count its two forts, not the wall',
  (SELECT shape || '/' || (location IS NULL) FROM places WHERE id = :n_hw) || '/'
  || (SELECT string_agg(leaf_id::text, ',' ORDER BY leaf_id) FROM whole_leaves WHERE whole_id = :n_frontiers),
  'none/true/' || :n_house || ',' || :n_bird);

-- ---------------------------------------------------------------- facts that had no field
-- Nelson's Pillar, Dublin (1809, blown up 8 March 1966), designed by William Wilkins; the Little Mermaid, Copenhagen
-- (1913) by Edvard Eriksen. The items they commemorate and depict are fixtures.
BEGIN;
SELECT t_place() AS n_nelson \gset
SELECT t_record(6, 'Q' || (7260000 + :n_nelson), :n_nelson) AS n_nelson_rec \gset
SELECT t_say(:n_nelson_rec, 'name', 'Nelson''s Pillar');
SELECT t_say(:n_nelson_rec, 'location', pt(-6.2603, 53.3498));
SELECT t_say(:n_nelson_rec, 'stood', NULL, NULL, '1809', '1966-03-08', rsn => 'destroyed');
SELECT t_say(:n_nelson_rec, 'maker', 'William Wilkins', skey => 'wilkins', rl => 'architect');
SELECT t_say(:n_nelson_rec, 'commemorates', 'Q' || (7280000 + :n_nelson), skey => 'nelson');
SELECT t_place() AS n_mermaid \gset
SELECT t_record(3, 'Q' || (7260000 + :n_mermaid), :n_mermaid) AS n_mermaid_rec \gset
SELECT t_say(:n_mermaid_rec, 'name', 'The Little Mermaid');
SELECT t_say(:n_mermaid_rec, 'location', pt(12.5993, 55.6929));
SELECT t_say(:n_mermaid_rec, 'type', 'sculpture', 3);
SELECT t_say(:n_mermaid_rec, 'maker', 'Edvard Eriksen', skey => 'eriksen', rl => 'creator');
SELECT t_say(:n_mermaid_rec, 'depicts', 'Q' || (7280000 + :n_mermaid), skey => 'mermaid');
COMMIT;
SELECT t_arrive(:n_nelson_rec, 'accepted');
SELECT t_arrive(:n_mermaid_rec, 'accepted');
SELECT expect('entities-071 a place has makers: Nelson''s Pillar''s architect and the Little Mermaid''s sculptor, each in their role',
  (SELECT string_agg(value_text || ' (' || role || ')', ', ' ORDER BY place_id) FROM shown_claims WHERE place_id IN (:n_nelson, :n_mermaid) AND field = 'maker'),
  'William Wilkins (architect), Edvard Eriksen (creator)');
SELECT expect('entities-072 the pillar commemorates and the statue depicts (fixture items)',
  (SELECT string_agg(field, ',' ORDER BY field) FROM shown_claims WHERE place_id IN (:n_nelson, :n_mermaid) AND field IN ('commemorates', 'depicts')), 'commemorates,depicts');
SELECT expect_error('entities-073 an owner is no maker: a role outside the vocabulary is refused',
  format('SELECT t_say(%s, %L, %L, skey => %L, rl => %L)', :n_mermaid_rec, 'maker', 'City of Copenhagen', 'city', 'owner'), '23514');
-- Hagia Sophia's uses: a church, a mosque from 1453, a museum from 1935, a mosque again from 24 July 2020. A use is
-- asked whatever the source.
BEGIN;
SELECT t_place() AS n_hagia \gset
SELECT t_record(12, 'Q' || (7260000 + :n_hagia), :n_hagia) AS n_hagia_rec \gset
SELECT t_say(:n_hagia_rec, 'name', 'Hagia Sophia');
SELECT t_say(:n_hagia_rec, 'location', pt(28.9801, 41.0086));
COMMIT;
BEGIN;
SELECT t_say(:n_hagia_rec, 'use', 'church', NULL, '0537', '1453-05-29', skey => 'church');
SELECT t_say(:n_hagia_rec, 'use', 'mosque', NULL, '1453-05-29', '1934-11-24', skey => 'mosque1');
SELECT t_say(:n_hagia_rec, 'use', 'museum', NULL, '1935-02-01', '2020-07-23', skey => 'museum');
SELECT t_say(:n_hagia_rec, 'use', 'mosque', NULL, '2020-07-24', skey => 'mosque2');
COMMIT;
SELECT expect('entities-074 every use waits for a curator', (SELECT count(*) FROM queue WHERE place_id = :n_hagia AND field = 'use' AND ask = 'proposal')::text, '4');
BEGIN;
SELECT count(*) FROM (SELECT t_answer(q.version_id, 'accepted') FROM queue q WHERE q.place_id = :n_hagia AND q.field = 'use') x;
COMMIT;
SELECT expect('entities-075 Hagia Sophia was a museum in 1950 and is a mosque today',
  (SELECT string_agg(value_text, ',') FROM shown_claims WHERE place_id = :n_hagia AND field = 'use' AND valid @> d('1950-06-01')) || '/'
  || (SELECT string_agg(value_text, ',') FROM shown_claims WHERE place_id = :n_hagia AND field = 'use' AND valid @> today_day()), 'museum/mosque');
-- a work's type and editions: Vermeer's The Concert, a painting (editions a fixture)
BEGIN;
SELECT t_work() AS n_concert \gset
SELECT t_record(12, 'Q' || (7270000 + :n_concert), NULL, :n_concert) AS n_concert_rec \gset
SELECT t_say(:n_concert_rec, 'name', 'The Concert');
SELECT t_say(:n_concert_rec, 'maker', 'Johannes Vermeer', skey => 'vermeer', rl => 'artist');
SELECT t_say(:n_concert_rec, 'work_type', 'painting');
SELECT t_say(:n_concert_rec, 'editions', '30');
COMMIT;
SELECT expect('entities-076 The Concert is a painting by Vermeer, read in 30 editions (fixture)',
  (SELECT string_agg(field || '=' || coalesce(value_code, value_num::text, value_text), ',' ORDER BY field) FROM shown_claims WHERE work_id = :n_concert AND field IN ('work_type', 'editions', 'maker')),
  'editions=30,maker=Johannes Vermeer,work_type=painting');
-- a closing in one kind: Frick Madison, the Frick Collection's home in the Breuer building from 18 March 2021 to 3
-- March 2024; the building stands
BEGIN;
SELECT t_place() AS n_breuer \gset
SELECT t_record(2, 'Q' || (7260000 + :n_breuer), :n_breuer) AS n_breuer_rec \gset
SELECT t_say(:n_breuer_rec, 'name', 'Frick Madison');
SELECT t_say(:n_breuer_rec, 'location', pt(-73.9638, 40.7734));
SELECT t_say(:n_breuer_rec, 'admission', 'admitted', 2);
SELECT t_say(:n_breuer_rec, 'stood', NULL, 2, '2021-03-18', '2024-03-03', rsn => 'closed');
COMMIT;
SELECT t_arrive(:n_breuer_rec, 'accepted');
SELECT expect('entities-077 an art museum in 2022, none today, and the building stands',
  offered(:n_breuer, 2, d('2022-06-01')) || '/' || offered(:n_breuer, 2, today_day()) || '/' || (SELECT stood_days @> today_day() FROM places WHERE id = :n_breuer),
  'true/false/true');
-- a buffer zone's outline: Museum Island's (fixture), stated by UNESCO in the World Heritage kind
SELECT expect('entities-078 a World Heritage Site''s buffer zone is its own outline in the kind, held by its inscription',
  (SELECT GeometryType(buffer_outline) FROM world_heritage_inscriptions WHERE place_id = :n_mi), 'MULTIPOLYGON');

-- ---------------------------------------------------------------- UNESCO's component references as today's run reads them
-- the three shapes of SOURCE_ID_SHAPES['whc-component'], on fixture places
BEGIN;
SELECT t_place() AS n_ref1 \gset
SELECT t_place() AS n_ref2 \gset
SELECT t_place() AS n_ref3 \gset
SELECT t_say(t_record(10, '823-001B#1', :n_ref1), 'component_ref', '823-001B');
SELECT t_say(t_record(10, '540-003a 1#1', :n_ref2), 'component_ref', '540-003a 1');
SELECT t_say(t_record(10, '775#1', :n_ref3), 'component_ref', '775');
COMMIT;
SELECT expect('entities-079 823-001B, 540-003a 1 and a bare 775 are read, as line ids and as references',
  (SELECT string_agg(value_code, ',' ORDER BY place_id) FROM shown_claims WHERE place_id IN (:n_ref1, :n_ref2, :n_ref3) AND field = 'component_ref'),
  '823-001B,540-003a 1,775');
SELECT expect_error('entities-080 a reference with a slash is refused as a line id', format('INSERT INTO identifiers (scheme, value, place_id) VALUES (%L, %L, %s)', 'whc_line', '823/001#1', :n_ref1), '23514');
SELECT expect_error('entities-081 and as a reference', format('SELECT t_say(%s, %L, %L)', (SELECT id FROM records WHERE place_id = :n_ref1 AND source_id = 10), 'component_ref', '823/001'), '23514');

-- ---------------------------------------------------------------- two coordinates in one record are a question
-- Ancient Messene, a Wikidata item with two normal-rank coordinates (the second a fixture, about 400 m from the first);
-- the run commits, the queue asks, one pin is shown meanwhile
BEGIN;
SELECT t_place() AS n_messene \gset
SELECT t_record(12, 'Q' || (7260000 + :n_messene), :n_messene) AS n_messene_rec \gset
SELECT t_say(:n_messene_rec, 'name', 'Ancient Messene');
SELECT t_say(:n_messene_rec, 'location', pt(21.9196, 37.1770), skey => 'first');
SELECT t_say(:n_messene_rec, 'location', pt(21.9230, 37.1740), skey => 'second');
COMMIT;
SELECT expect('entities-082 the batch committed: one overlap question, and one pin, the newer coordinate''s',
  (SELECT count(*) FROM queue WHERE place_id = :n_messene AND ask = 'overlap') || '/' || (SELECT round(ST_X(location)::numeric, 4) FROM places WHERE id = :n_messene),
  '1/21.9230');
-- a curator deprecates the second statement: the question closes and the first coordinate is the pin
SELECT t_rank(:n_messene_rec, 'location', 'deprecated', NULL, 'second');
SELECT expect('entities-083 ranked: no question, the first coordinate shown',
  (SELECT count(*) FROM queue WHERE place_id = :n_messene AND ask = 'overlap') || '/' || (SELECT round(ST_X(location)::numeric, 4) FROM places WHERE id = :n_messene),
  '0/21.9196');

-- ---------------------------------------------------------------- questions that had no home
-- a planned kind: Caves, decided and not built (a fixture kind row); a curator files Postojna Cave under it, and
-- nothing offers it until the kind goes live
INSERT INTO kinds (id, name, slug, live) VALUES (50, 'Caves', 'caves', false);
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 50);
BEGIN;
SELECT t_place() AS n_postojna \gset
SELECT t_say(t_cur(:n_postojna), 'name', 'Postojna Cave');
SELECT t_say(t_cur(:n_postojna), 'location', pt(14.2036, 45.7826));
SELECT t_say(t_cur(:n_postojna), 'admission', 'admitted', 50);
COMMIT;
SELECT expect('entities-084 filed under a planned kind: admitted, offered nowhere', (SELECT state || '/' || isempty(offered_days) FROM memberships WHERE place_id = :n_postojna AND kind_id = 50), 'admitted/true');
UPDATE kinds SET live = true WHERE id = 50;
SELECT t_settle_later() AS settled_later \gset
SELECT expect('entities-085 the kind goes live: the cave is offered', offered(:n_postojna, 50, today_day())::text, 'true');
-- what lies within what, only inside an outline offered today and never across a "part of": Berlin Cathedral stands on
-- Museum Island; the Spree island's outline (a fixture, no kind) offers nothing
BEGIN;
SELECT t_place() AS n_dom \gset
SELECT t_record(12, 'Q' || (7260000 + :n_dom), :n_dom) AS n_dom_rec \gset
SELECT t_say(:n_dom_rec, 'name', 'Berlin Cathedral');
SELECT t_say(:n_dom_rec, 'location', pt(13.4010, 52.5191));
SELECT t_place() AS n_spree \gset
SELECT t_record(12, 'Q' || (7260000 + :n_spree), :n_spree) AS n_spree_rec \gset
SELECT t_say(:n_spree_rec, 'name', 'Spree Island');
SELECT t_say(:n_spree_rec, 'outline', ST_AsText(ST_MakeEnvelope(13.390, 52.510, 13.415, 52.526, 4326)));
COMMIT;
SELECT expect('entities-086 the cathedral lies within Museum Island, by its point, and within no outline nothing offers',
  (SELECT string_agg(outer_id::text || ':' || basis, ',') FROM lies_within WHERE inner_id = :n_dom), :n_mi || ':point');
SELECT expect('entities-087 a museum that is part of the island does not lie within it as well', (SELECT count(*) FROM lies_within WHERE inner_id = :n_perg AND outer_id = :n_mi)::text, '0');
-- a second place with the island's outline (Art Museums' item for the museum ensemble, fixture): one place or two?
BEGIN;
SELECT t_place() AS n_mi2 \gset
SELECT t_record(2, 'Q' || (7260000 + :n_mi2), :n_mi2) AS n_mi2_rec \gset
SELECT t_say(:n_mi2_rec, 'name', 'Museum Island');
SELECT t_say(:n_mi2_rec, 'outline', ST_AsText(ST_MakeEnvelope(13.392, 52.517, 13.402, 52.524, 4326)));
SELECT t_say(:n_mi2_rec, 'admission', 'admitted', 2);
COMMIT;
SELECT t_arrive(:n_mi2_rec, 'accepted');
SELECT expect('entities-088 two equal outlines are one row, asked in the queue as one place or two',
  (SELECT basis FROM lies_within WHERE inner_id = :n_mi AND outer_id = :n_mi2) || '/' || (SELECT count(*) FROM queue WHERE ask = 'mutual' AND place_id = :n_mi AND other_place_id = :n_mi2),
  'mutual/1');
-- the pin question (#1367): the pairing pass asks whether Messene's pin is where it is, naming the two coordinates
-- it compares, once while it is open
SELECT min(v.id) AS n_mess_v1, max(v.id) AS n_mess_v2 FROM claim_versions v JOIN claims c ON c.id = v.claim_id
 WHERE c.record_id = :n_messene_rec AND c.field = 'location' \gset
INSERT INTO questions (ask, place_id, version_id, other_version_id, opener, evidence) VALUES ('pin', :n_messene, :n_mess_v1, :n_mess_v2, 'pass', '{"distance_m": 430}') RETURNING id AS n_pin_q \gset
SELECT expect('entities-089 the pin question is in the queue', (SELECT ask FROM queue WHERE question_id = :n_pin_q), 'pin');
SELECT expect_error('entities-090 it is asked once while open', format('INSERT INTO questions (ask, place_id, version_id, other_version_id, opener) VALUES (%L, %s, %s, %s, %L)', 'pin', :n_messene, :n_mess_v2, :n_mess_v1, 'pass'), '23505');
UPDATE questions SET answer = 'kept', answered_by = 1, answered_at = now(), closed_at = now() WHERE id = :n_pin_q;
SELECT expect('entities-091 answered "kept", it leaves the queue', (SELECT count(*) FROM queue WHERE question_id = :n_pin_q)::text, '0');
-- a suggestion about a place's visitability (ADR-0128) names the place, not a visit
INSERT INTO suggestions (task, place_id, asked, judgement, confidence, model)
VALUES ('visitability', :n_skellig, '{"question": "can a traveller land on Sceilg Mhichil?"}', 'visitable-in-season', 0.8, 'fixture-model');
SELECT expect('entities-092 a visitability suggestion on Sceilg Mhichíl is kept', (SELECT count(*) FROM suggestions WHERE task = 'visitability' AND place_id = :n_skellig)::text, '1');
SELECT expect_error('entities-093 and one naming a visit is refused', format('INSERT INTO suggestions (task, place_id, visit_id, asked, judgement, model) VALUES (%L, %s, %s, %L, %L, %L)',
  'visitability', :n_cts, :n_cts_visit, '{}', 'visitable', 'fixture-model'), '23514');

-- ---------------------------------------------------------------- a tick needs a referent a traveller can have met
-- Old St. Peter's Basilica, Rome: built in the 4th century, its demolition begun in 1506; the basilica that replaced it
-- stands
BEGIN;
SELECT t_place() AS n_old_stp \gset
SELECT t_record(12, 'Q' || (7260000 + :n_old_stp), :n_old_stp) AS n_old_stp_rec \gset
SELECT t_say(:n_old_stp_rec, 'name', 'Old St. Peter''s Basilica');
SELECT t_say(:n_old_stp_rec, 'location', pt(12.4534, 41.9022));
SELECT t_say(:n_old_stp_rec, 'stood', NULL, NULL, '03XX', '1506', rsn => 'demolished');
SELECT t_place() AS n_stp \gset
SELECT t_record(12, 'Q' || (7260000 + :n_stp), :n_stp) AS n_stp_rec \gset
SELECT t_say(:n_stp_rec, 'name', 'St. Peter''s Basilica');
SELECT t_say(:n_stp_rec, 'location', pt(12.4534, 41.9022));
COMMIT;
SELECT expect_error('entities-094 a tick on Old St. Peter''s is refused, with no date at all: it is history', format('INSERT INTO visits (user_id, place_id) VALUES (2, %s)', :n_old_stp), '23514');
INSERT INTO visits (user_id, place_id) VALUES (2, :n_stp) RETURNING id AS n_stp_visit \gset
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:n_stp_visit, '2019-04');
SELECT expect('entities-095 the basilica of today takes a tick and an April 2019 trip', (SELECT count(*) FROM visit_trips WHERE visit_id = :n_stp_visit)::text, '1');
-- a region with neither bricks nor an outline holds no ground to have been on through the region's key
SELECT expect_error('entities-096 a tick on a region still to be made is refused', format('INSERT INTO visits (user_id, region_key_id) VALUES (2, %s)', t_view_key(:n_bare)), '23514');

-- ---------------------------------------------------------------- a view's delete moves its ticks first (L6a2 hold the plain case)
-- the second traveller ticked Denmark and Sweden of the countries view, with a trip each and a note on Sweden, and a
-- region drawn over the Wadden Sea (fixture outline) that no other view covers. a region drawn at sea (the Dogger Bank)
-- has no ground and takes no tick; the Wadden Sea, drawn from Jutland's coast into the fixture's rest of the world,
-- stands on two countries' leaves and nothing else holds both
SELECT w_draw(:n_wva, 'Wadden Sea (drawn)', box(7.5, 53.0, 8.6, 55.5)) AS n_dogger \gset
-- each tick names its region through the region's key
INSERT INTO visits (user_id, region_key_id) VALUES (3, t_view_key(:n_dk)) RETURNING id AS n_tick_dk \gset
INSERT INTO visits (user_id, region_key_id, notes) VALUES (3, t_view_key(:n_se), 'Midsummer in Dalarna') RETURNING id AS n_tick_se \gset
INSERT INTO visits (user_id, region_key_id) VALUES (3, t_view_key(:n_dogger)) RETURNING id AS n_tick_dogger \gset
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:n_tick_dk, '2019-07'), (:n_tick_se, '2021-06');
SELECT expect_error('entities-097 a view whose regions hold ticks is not deleted with them', format('DELETE FROM world_views WHERE id = %s', :n_wva), '23503');
BEGIN;
-- a view's region holding a country's every leaf lands on the canon's Stage 1 region, a lighter tick (it counts no leaf
-- of its own), before any other view's region; a region drawn across two countries no other region holds has nowhere to
-- go
SELECT expect('entities-098 Denmark and Sweden land on the canon''s Denmark and Sweden as lighter ticks; nothing holds the Wadden Sea',
  -- a canon region's name is its release's
  (SELECT string_agg(f.name || '>' || coalesce(canon_region_name(t.id), 'nowhere') || ':' || coalesce(m.counted::text, '-'), ', ' ORDER BY f.name)
     FROM move_view_ticks(:n_wva) m JOIN regions f ON f.id = m.from_region LEFT JOIN canon_regions t ON t.id = m.to_canon_region),
  -- the Wadden Sea has ground, so tick_successor answers, with no successor and not counted
  'Denmark (bricks)>Denmark:false, Sweden (bricks)>Sweden:false, Wadden Sea (drawn)>nowhere:false');
SELECT expect_error('entities-099 the tick nothing covers still refuses the delete', format('DELETE FROM world_views WHERE id = %s', :n_wva), '23503');
COMMIT;
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('entities-100 each tick is a lighter tick on the canon''s country, with its trip, the note, and the question what it was',
  -- a canon region's name is its release's
  (SELECT string_agg(canon_region_name(cr.id) || ':' || coalesce(v.notes, '-') || ':' || (v.region_change_id IS NOT NULL), ',' ORDER BY canon_region_name(cr.id))
     FROM visits v JOIN region_keys rk ON rk.id = v.region_key_id JOIN canon_regions cr ON cr.id = rk.canon_region_id WHERE v.id IN (:n_tick_dk, :n_tick_se)) -- through the key
  || '/' || (SELECT string_agg(t.trip_date, ',' ORDER BY t.trip_date) FROM visit_trips t WHERE t.visit_id IN (:n_tick_dk, :n_tick_se))
  || '/' || (SELECT string_agg(DISTINCT state, ',') FROM visit_ground(3) WHERE visit_id IN (:n_tick_dk, :n_tick_se)),
  'Denmark:-:true,Sweden:Midsummer in Dalarna:true/2019-07,2021-06/lighter');
-- the traveller removes the Wadden Sea tick; the view then goes, and the facts on its regions are asked again
DELETE FROM visits WHERE id = :n_tick_dogger;
DELETE FROM world_views WHERE id = :n_wva;
SELECT expect('entities-101 the view is gone; the curator''s Denmark and Midsummer''s Sweden are asked again',
  (SELECT count(*) FROM regions WHERE world_view_id = :n_wva) || '/' || (SELECT string_agg(ask, ',') FROM queue WHERE place_id IN (:n_route, :n_mids) AND ask = 'region_gone'), '0/region_gone,region_gone');
-- leave no fixture view behind: the second traveller's Scandinavia tick, then the Nordic view through the region's key
DELETE FROM visits v USING region_keys rk WHERE rk.id = v.region_key_id AND v.user_id = 3 AND rk.region_id = :n_scand;
DELETE FROM world_views WHERE id = :n_wvb;

-- ---------------------------------------------------------------- a place with no ground, and its views
-- a source's country places a record with no ground placement in the country's Stage 1 regions under the release's own
-- point of view (#2135, ADR-0219); every view region holding them lists it. thieboudienne, known only by Wikidata's
-- country (fixture item and statement), lies in Senegal in every view that holds Senegal
BEGIN;
SELECT t_place() AS k_dish \gset
SELECT t_record(12, 'Q' || (7100000 + 1), :k_dish) AS k_dish_rec \gset
SELECT t_say(:k_dish_rec, 'name', 'Thieboudienne');
SELECT t_say(:k_dish_rec, 'country', 'SN', skey => 'Q' || (7100000 + 901));
COMMIT;
SELECT expect('entities-102 Thieboudienne, a dish with no point, is in Senegal by its source''s country', t_countries(:k_dish) || '/' || t_regions(:k_dish), 'SN/Senegal:source');
SELECT expect('entities-103 It is listed under Senegal in both views that hold Senegal', (SELECT string_agg(r.name || ':' || pr.cause, ',' ORDER BY r.name) FROM place_view_regions pr JOIN regions r ON r.id = pr.region_id WHERE pr.place_id = :k_dish AND r.world_view_id IN (:kva, :kvb, :kvf)), 'K Senegal A:source,K Senegal B:source');
-- a curator places it in view A's Senegal, and view B follows through the canon region view A's Senegal holds whole
-- (the smallest covering canon region)
INSERT INTO region_keys (region_id, world_view_id, label) VALUES (:k_sen_a, :kva, 'K Senegal A') RETURNING id AS k_key_sen_a \gset
SELECT t_say(t_cur(:k_dish), 'placed_in', :'k_key_sen_a', skey => 'K Senegal A');
SELECT expect('entities-104 A curator''s Senegal in view A is its Senegal in view B too', (SELECT string_agg(r.name || ':' || pr.cause, ',' ORDER BY r.name) FROM place_view_regions pr JOIN regions r ON r.id = pr.region_id WHERE pr.place_id = :k_dish AND r.world_view_id IN (:kva, :kvb, :kvf)), 'K Senegal A:curator,K Senegal B:curator');
-- a reef far out in the Coral Sea (fixture whc 7105 and box), past any leaf's reach and any sea area, has ground no
-- leaf places, and is placed by the country its source names (#2135), with nothing asked in the named country's nearest
-- leaf, Queensland, as nearest, not in all of Australia; and asked as ground beyond reach, the leaf and its distance
-- shown
BEGIN;
SELECT t_place() AS k_reef \gset
SELECT t_record(1, '7105', :k_reef) AS k_reef_rec \gset
SELECT t_say(:k_reef_rec, 'name', 'A reef in the Coral Sea (fixture)');
SELECT t_say(:k_reef_rec, 'outline', ST_AsText(box(159.5, -20.0, 160.5, -19.0)));
SELECT t_say(:k_reef_rec, 'country', 'AU', skey => 'AU');
SELECT t_say(:k_reef_rec, 'listed', NULL, 1, '1981');
COMMIT;
SELECT expect('entities-105 A reef at sea beyond every leaf is in view A''s Australia, by its country, and is asked as ground beyond reach', (SELECT string_agg(r.name || ':' || pr.cause, ',') FROM place_view_regions pr JOIN regions r ON r.id = pr.region_id WHERE pr.place_id = :k_reef AND r.world_view_id = :kva) || '/' || (SELECT count(*) FROM placement_asks WHERE place_id = :k_reef), 'K Australia A:nearest/1');

-- ---------------------------------------------------------------- a series before its first part
-- Memphis and its Necropolis (whc 86) is stated a series before any part is read; UNESCO's coordinate (fixture) gives
-- it no pin, and its row stays in the lists
BEGIN;
SELECT t_place() AS k_memphis \gset
SELECT t_record(1, '86', :k_memphis) AS k_mem_rec \gset
SELECT t_say(:k_mem_rec, 'name', 'Memphis and its Necropolis – the Pyramid Fields from Giza to Dahshur');
SELECT t_say(:k_mem_rec, 'location', pt(31.13, 29.98));
SELECT t_say(:k_mem_rec, 'shape', 'none');
SELECT t_say(:k_mem_rec, 'country', 'EG', skey => 'EG');
SELECT t_say(:k_mem_rec, 'listed', NULL, 1, '1979');
COMMIT;
SELECT expect('entities-106 Memphis, a stated series with no part yet, has no pin and is a World Heritage Site today', (SELECT shape || '/' || coalesce(ST_AsText(location), 'no pin') FROM places WHERE id = :k_memphis) || '/' || offered(:k_memphis, 1, today_day()), 'none/no pin/true');
-- UNESCO's coordinate is no pin of a series, but it is the series' ground: it places Memphis in Giza
SELECT expect('entities-107 Memphis is listed under Egypt, by its stated coordinate', (SELECT string_agg(r.name || ':' || pr.cause, ',') FROM place_view_regions pr JOIN regions r ON r.id = pr.region_id WHERE pr.place_id = :k_memphis AND r.world_view_id = :kva) || '/' || t_countries(:k_memphis), 'K Egypt A:point/EG');
-- a curator withdraws the series' point (Q3): still no pin, and still in the list
SELECT t_say(t_cur(:k_memphis), 'location', NULL, wd => true);
SELECT expect('entities-108 a withdrawn point leaves the series in the list, with no pin', (SELECT coalesce(ST_AsText(location), 'no pin') FROM places WHERE id = :k_memphis) || '/' || offered(:k_memphis, 1, today_day()), 'no pin/true');

-- a Places of worship record already accepted gets its first date: a fill, no card; a run may name it accepted (fixture
-- items)
BEGIN;
SELECT t_place() AS k_chu \gset
SELECT t_record(4, 'Q' || (7100000 + 11), :k_chu) AS k_chu_rec \gset
SELECT t_say(:k_chu_rec, 'name', 'A parish church (fixture)');
SELECT t_say(:k_chu_rec, 'admission', 'admitted', 4, rsn => 'admitted-by-readers');
SELECT t_place() AS k_chu2 \gset
SELECT t_record(4, 'Q' || (7100000 + 12), :k_chu2) AS k_chu2_rec \gset
SELECT t_say(:k_chu2_rec, 'name', 'A second parish church (fixture)');
SELECT t_say(:k_chu2_rec, 'admission', 'admitted', 4, rsn => 'admitted-by-readers');
COMMIT;
SELECT t_arrive(:k_chu_rec, 'accepted');
SELECT t_arrive(:k_chu2_rec, 'accepted');
SELECT t_say(:k_chu_rec, 'stood', NULL, NULL, '1350') AS k_chu_v \gset
SELECT expect('entities-109 a gated source''s first date for a place it holds is accepted, with no card', (SELECT status FROM claim_versions WHERE id = :k_chu_v) || '/' || (SELECT count(*) FROM queue WHERE version_id = :k_chu_v), 'accepted/0');
INSERT INTO claims (record_id, field) VALUES (:k_chu2_rec, 'stood') RETURNING id AS k_chu2_c \gset
INSERT INTO claim_versions (claim_id, valid_from, status, asserted_run_id) VALUES (:k_chu2_c, '1420', 'accepted', (SELECT max(id) FROM runs WHERE source_id = 4)) RETURNING status AS k_chu2_st \gset
SELECT expect('entities-110 a run naming a first date accepted is let through', :'k_chu2_st', 'accepted');

-- an ungated source's "part of" toward a place that has no part yet is a proposal a curator answers (fixture items)
-- (ADR-0150 d1)
BEGIN;
SELECT t_place() AS k_lone \gset
SELECT t_say(t_record(12, 'Q' || (7100000 + 13), :k_lone), 'name', 'A place with no parts yet (fixture)');
SELECT t_place() AS k_frag \gset
SELECT t_say(t_record(12, 'Q' || (7100000 + 14), :k_frag), 'part_of', :'k_lone', skey => 'p361', rl => 'component') AS k_frag_v \gset
COMMIT;
SELECT expect('entities-111 a part of a place with no parts waits for a curator, and makes no whole until answered', (SELECT status FROM claim_versions WHERE id = :k_frag_v) || '/' || (SELECT ask FROM queue WHERE version_id = :k_frag_v) || '/' || (SELECT has_parts FROM places WHERE id = :k_lone), 'proposed/proposal/false');

-- Noratus is one of the khachkars (fixture places). A curator answers a pair a source proposed, naming it (ADR-0218 d9,
-- d12), and Noratus, made of them, is "one of them" (member), not "one can be seen here" (seen_here); the role's old
-- word is no role
BEGIN;
SELECT t_place() AS k_khclass \gset
SELECT t_say(t_cur(:k_khclass), 'name', 'Khachkar');
SELECT t_say(t_cur(:k_khclass), 'is_class');
SELECT t_place() AS k_kh \gset
SELECT t_say(t_cur(:k_kh), 'name', 'Noratus cemetery (fixture)');
SELECT t_say(t_record(12, 'Q8190001', :k_kh), 'part_of', :'k_khclass', skey => 'class', rl => 'seen_here') AS k_kh_src \gset
SELECT t_say(t_cur(:k_kh), 'part_of', :'k_khclass', skey => 'class', rl => 'member', ans => :k_kh_src) AS k_kh_v \gset
COMMIT;
SELECT expect('entities-112 a curator makes Noratus one of the khachkars, answering a source''s pair', (SELECT status FROM claim_versions WHERE id = :k_kh_v), 'accepted');
SELECT expect_error('entities-113 "example" is no role of a part: a place where one can be seen is seen_here', format('SELECT t_say(t_cur(%s), %L, %L, skey => %L, rl => %L)', :k_kh, 'part_of', :k_khclass, 'class2', 'example'), '23514');
