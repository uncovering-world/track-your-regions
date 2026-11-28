-- smoke/18-entities.sql: Entities (model.sql § 7): a place, a work, their identifiers, an identifier's moves (a merge,
-- a fold, a separation), a whole and its parts, and each source's record.
-- It runs under the canon's releases. Its cases that run under the provider's mirror are in smoke/06-entities-*.sql.
-- It holds ADR-0086, ADR-0143, ADR-0144, ADR-0200, ADR-0203, ADR-0217, ADR-0218.
-- Cases entities-185 to entities-248, entities-701 to entities-703.
-- It needs nothing from an earlier domain file: smoke.sql's helpers and the base layer (smoke/01-base.sql) are all it reads.

-- an event takes no pin unless a shape is stated: the Gion Matsuri's coordinate is Yasaka Shrine's (a fixture festival
-- kind, the festivals' kind is planned)
BEGIN;
INSERT INTO kinds (id, name, slug, verb) VALUES (9227, 'Festivals (fixture)', 'festivals-fixture', 'attended');
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 9227);
INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (9227), (9228);
SELECT t_say(t_cur(9227), 'name', 'Gion Matsuri'), t_say(t_cur(9227), 'location', pt(135.7785, 35.0037)), t_say(t_cur(9227), 'admission', 'admitted', 9227);
SELECT t_say(t_cur(9228), 'name', 'A festival stated as a point (fixture)'), t_say(t_cur(9228), 'location', pt(135.7700, 35.0100)),
       t_say(t_cur(9228), 'admission', 'admitted', 9227), t_say(t_cur(9228), 'shape', 'point');
SELECT settle_now();
SELECT expect('entities-185 the festival is no point and has no pin; one stated as a point keeps its pin',
  (SELECT string_agg(shape || ':' || (location IS NOT NULL), ',' ORDER BY id) FROM places WHERE id IN (9227, 9228)), 'none:false,point:true');
ROLLBACK;

-- a species is a class object, and each place it can be seen at is a place where one can be seen (seen_here), carrying
-- its months: Húsavík in June to August, Samaná Bay from mid-January to mid-March. A tick on Húsavík alone is no whale
-- (a day there implies none); a tick on the whale asks where, and Húsavík answers it. A season holds no region (fixture
-- items)
BEGIN;
INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (9234), (9235), (9236);
SELECT t_say(t_record(12, 'Q9203401', 9234), 'name', 'Humpback whale'), t_say(t_record(12, 'Q9203401', 9234), 'is_class');
SELECT t_say(t_record(12, 'Q9203402', 9235), 'name', 'Húsavík'), t_say(t_record(12, 'Q9203402', 9235), 'location', pt(-17.3389, 66.0449));
SELECT t_say(t_record(12, 'Q9203403', 9236), 'name', 'Samaná Bay'), t_say(t_record(12, 'Q9203403', 9236), 'location', pt(-69.3300, 19.2000));
SELECT t_answer(t_say(t_record(12, 'Q9203402', 9235), 'part_of', '9234', rl => 'seen_here', skey => 'whale', mth => '06/08'), 'accepted');
SELECT t_answer(t_say(t_record(12, 'Q9203403', 9236), 'part_of', '9234', rl => 'seen_here', skey => 'whale', mth => '01-15/03-15'), 'accepted');
SELECT settle_now();
INSERT INTO visits (user_id, place_id) VALUES (2, 9235) RETURNING id AS husavik_visit \gset
SELECT expect('entities-186 the whale is a class, seen at two places, and a tick at Húsavík alone is no sighting of it',
  (SELECT is_class::text FROM places WHERE id = 9234) || '/' || (SELECT count(*) FROM shown_claims WHERE field = 'part_of' AND role = 'seen_here' AND value_place_id = 9234)
  || '/' || (SELECT count(*) FROM class_sightings(2) cs WHERE cs.class_id = 9234),
  'true/2/0');
INSERT INTO visits (user_id, place_id) VALUES (2, 9234) RETURNING id AS whale_visit \gset
INSERT INTO visit_answers (visit_id, user_id, question, answer_visit_id) VALUES (:whale_visit, 2, 'where', :husavik_visit);
SELECT expect('entities-187 a tick on the whale that Húsavík answers is a sighting at Húsavík',
  (SELECT string_agg(p.name || ':' || o.name, ',') FROM class_sightings(2) cs JOIN places p ON p.id = cs.class_id JOIN places o ON o.id = cs.where_place_id WHERE cs.class_id = 9234),
  'Humpback whale:Húsavík');
INSERT INTO claims (record_id, field, statement_key) VALUES (t_cur(9235), 'season', 'open:06-01/08-31') RETURNING id AS ring_season \gset
SELECT expect_error('entities-188 a season holds months, never a region beside them',
  format('INSERT INTO claim_versions (claim_id, value_code, value_region_key, asserted_by) VALUES (%s, %L, %s, 1)', :ring_season, 'open:06-01/08-31', (SELECT coalesce(min(id), t_canon_key('mirror:DNK')) FROM region_keys)), '23514');
-- the two places a reader is offered, as a card lists only those (a kind of whale watching, fixture)
INSERT INTO kinds (id, name, slug) VALUES (7400, 'Whale watching (fixture)', 'whale-watching-fixture');
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 7400);
SELECT t_say(t_cur(9235), 'admission', 'admitted', 7400, rsn => 'curator-word'), t_say(t_cur(9236), 'admission', 'admitted', 7400, rsn => 'curator-word');
SELECT settle_now();
SELECT expect('entities-189 each place''s months are its seen_here statement''s, no field of the place: Húsavík''s are the whale''s there',
  (SELECT string_agg(p.name || ':' || w.role || ':' || w.months, ',' ORDER BY p.name) FROM where_to_see(9234) w JOIN places p ON p.id = w.place_id),
  'Húsavík:seen_here:06/08,Samaná Bay:seen_here:01-15/03-15');
ROLLBACK;

-- one main arrival point is a rule of what is shown, not of what is held: a merge of two places that each have one is
-- taken, and the navigation link leads to the older statement's (Yellowstone's North Entrance)
BEGIN;
SELECT t_place(9104) AS c_yel \gset
SELECT t_place(9105) AS c_yel2 \gset
SELECT t_record(12, 'Q9190104', :c_yel) AS c_yel_rec \gset
SELECT t_record(12, 'Q9190105', :c_yel2) AS c_yel2_rec \gset
SELECT t_say(:c_yel_rec, 'name', 'Yellowstone National Park'), t_say(:c_yel_rec, 'location', pt(-110.5885, 44.4280));
SELECT t_say(:c_yel2_rec, 'name', 'Yellowstone (a second entry)'), t_say(:c_yel2_rec, 'location', pt(-110.5885, 44.4280));
SELECT t_arrival(:c_yel_rec, 'north', pt(-110.7008, 45.0290), 'entrance', 'North Entrance') AS c_north \gset
SELECT t_arrival(:c_yel2_rec, 'albright', pt(-110.6995, 44.9765), 'visitor_centre', 'Albright Visitor Center') AS c_albright \gset
SELECT t_answer(:c_north, 'accepted'), t_answer(:c_albright, 'accepted');
SELECT t_rank(:c_yel_rec, 'arrival_point', 'preferred', NULL, 'north'), t_rank(:c_yel2_rec, 'arrival_point', 'preferred', NULL, 'albright');
SELECT settle_now();
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', :c_yel, :c_yel2, 'similar', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS c_ypair \gset
WITH m AS (UPDATE identifiers SET place_id = :c_yel WHERE place_id = :c_yel2 RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) SELECT id, :c_yel2, :c_yel, 'merge', :c_ypair, 1 FROM m;
UPDATE places SET merged_into_id = :c_yel WHERE id = :c_yel2;
SELECT settle_now();
SELECT expect('entities-190 merged, the place holds both main arrival points, and the older one leads the link', (SELECT count(*) FROM claims WHERE place_id = :c_yel AND field = 'arrival_point' AND rank = 'preferred') || '/' || ST_AsText(navigation_point(:c_yel)), '2/POINT(-110.7008 45.029)');
ROLLBACK;

-- a curator's word on an id is the identifier's own row, so it moves with a merge (Baalbek's town boundary, removed, is
-- not written back on the survivor) (ADR-0143 d5, ADR-0203 d2); a place that becomes a serial whole holds its Wikidata
-- item as referring, and identifies by it again once it has no parts
BEGIN;
SELECT t_place(9119) AS c_bb \gset
SELECT t_place(9120) AS c_bb2 \gset
SELECT t_say(t_cur(:c_bb), 'name', 'Baalbek'), t_say(t_cur(:c_bb2), 'name', 'Baalbek (a second entry)');
INSERT INTO identifiers (scheme, value, role, place_id, decided_by, decided_at, note)
VALUES ('osm', 'relation/9190120', 'removed', :c_bb2, 1, now(), 'the town''s boundary, not the site''s');
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', :c_bb, :c_bb2, 'similar', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS c_bb_pair \gset
WITH m AS (UPDATE identifiers SET place_id = :c_bb WHERE place_id = :c_bb2 RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) SELECT id, :c_bb2, :c_bb, 'merge', :c_bb_pair, 1 FROM m;
UPDATE places SET merged_into_id = :c_bb WHERE id = :c_bb2;
SELECT expect('entities-191 the word moved with its id', (SELECT role || ':' || (place_id = :c_bb) || ':' || note FROM identifiers WHERE scheme = 'osm' AND value = 'relation/9190120'), 'removed:true:the town''s boundary, not the site''s');
SELECT expect_error('entities-192 the resolver cannot write it back on the survivor', format('INSERT INTO identifiers (scheme, value, place_id) VALUES (%L, %L, %s)', 'osm', 'relation/9190120', :c_bb), '23505');
SELECT expect_error('entities-193 a removed id names the curator''s word', format('INSERT INTO identifiers (scheme, value, role, place_id) VALUES (%L, %L, %L, %s)', 'osm', 'relation/9190121', 'removed', :c_bb), '23514');
SELECT t_place(9121) AS c_lim \gset
SELECT t_place(9122) AS c_lim1 \gset
SELECT t_place(9123) AS c_lim2 \gset
SELECT t_say(t_cur(:c_lim), 'name', 'Frontiers of the Roman Empire - The Danube Limes (fixture)');
INSERT INTO identifiers (scheme, value, place_id) VALUES ('wikidata', 'Q9190121', :c_lim);
SELECT t_say(t_cur(:c_lim1), 'name', 'Carnuntum'), t_say(t_cur(:c_lim1), 'location', pt(16.8603, 48.1114));
SELECT t_say(t_cur(:c_lim2), 'name', 'Iža-Leányvár'), t_say(t_cur(:c_lim2), 'location', pt(18.2000, 47.7414));
SELECT t_say(t_cur(:c_lim1), 'part_of', :c_lim::text, skey => 'limes', rl => 'component') AS c_lim1_v \gset
SELECT t_say(t_cur(:c_lim2), 'part_of', :c_lim::text, skey => 'limes', rl => 'component') AS c_lim2_v \gset
SELECT settle_now();
SELECT expect('entities-194 a place that becomes a serial whole holds its item as referring', (SELECT shape FROM places WHERE id = :c_lim) || '/' || (SELECT role FROM identifiers WHERE scheme = 'wikidata' AND value = 'Q9190121'), 'none/refers');
SELECT t_retract(:c_lim1_v), t_retract(:c_lim2_v);
SELECT settle_now();
SELECT expect('entities-195 with no parts left, it identifies by its item again', (SELECT p.has_parts::text || '/' || i.role FROM places p JOIN identifiers i ON i.place_id = p.id AND i.scheme = 'wikidata' WHERE p.id = :c_lim), 'false/identifies');
ROLLBACK;

-- settle walks up from a changed part to every whole above it, a probe per row; a table it reads that grew past twice
-- what its statistics read is analyzed before it plans, so a bulk run's first commit is not planned on empty ones. The Struve Geodetic Arc
-- counts a Norwegian station added under its Norwegian section, two steps down
BEGIN;
SELECT t_place(9140) AS c_sga \gset
SELECT t_place(9141) AS c_nor \gset
SELECT t_place(9142) AS c_s1 \gset
SELECT t_place(9143) AS c_s2 \gset
SELECT t_place(9144) AS c_s3 \gset
SELECT t_say(t_cur(:c_sga), 'name', 'Struve Geodetic Arc'), t_say(t_cur(:c_nor), 'name', 'Struve Geodetic Arc in Norway (fixture)');
SELECT t_say(t_cur(:c_s1), 'name', 'Fuglenes'), t_say(t_cur(:c_s1), 'location', pt(23.6650, 70.6683));
SELECT t_say(t_cur(:c_s2), 'name', 'Lille-Reipas'), t_say(t_cur(:c_s2), 'location', pt(23.3617, 69.9422));
SELECT t_say(t_cur(:c_s3), 'name', 'Luvdiidcohkka'), t_say(t_cur(:c_s3), 'location', pt(23.6033, 69.6583));
SELECT t_say(t_cur(:c_nor), 'part_of', :c_sga::text, skey => 'arc', rl => 'component');
SELECT t_say(t_cur(:c_s1), 'part_of', :c_nor::text, skey => 'nor', rl => 'component'), t_say(t_cur(:c_s2), 'part_of', :c_nor::text, skey => 'nor', rl => 'component');
SELECT settle_now();
SELECT t_say(t_cur(:c_s3), 'part_of', :c_nor::text, skey => 'nor', rl => 'component');
SELECT settle_now();
SELECT expect('entities-196 a station added under the section is counted by the arc above it', (SELECT count(*) FROM whole_leaves WHERE whole_id = :c_sga)::text, '3');
ROLLBACK;
BEGIN;
SELECT pg_restore_relation_stats('schemaname', 'public', 'relname', 'places', 'reltuples', 0::real, 'relpages', 0::integer);
CREATE TEMP TABLE catalogue_many ON COMMIT DROP AS SELECT t_place() AS id FROM generate_series(1, 1001);
SELECT mark_places(array_agg(id)) FROM catalogue_many;
SELECT settle_now();
SELECT pg_stat_clear_snapshot();
SELECT expect('entities-197 1,001 places written on statistics that read the places as empty: the statements that wrote them read the statistics again before settle plans', (pg_stat_get_last_analyze_time('places'::regclass) >= now())::text, 'true');
ROLLBACK;

-- the Golden Triangle is Delhi, then Agra, then Jaipur (#1676). The order is the ordinal on each stop's part_of
-- statement of role member; the curator writes Jaipur first
BEGIN;
SELECT t_place(9950), t_place(9951), t_place(9952), t_place(9953), t_place(9954);
SELECT t_say(t_cur(9953), 'part_of', '9950', skey => 'gt', rl => 'member', ord => 3);
SELECT t_say(t_cur(9951), 'part_of', '9950', skey => 'gt', rl => 'member', ord => 1);
SELECT t_say(t_cur(9952), 'part_of', '9950', skey => 'gt', rl => 'member', ord => 2);
SELECT expect('entities-198 the stops list Delhi, Agra and Jaipur in their order, written out of it',
  (SELECT string_agg(ordinal || ':' || place_id, ',') FROM itinerary_stops(9950)), '1:9951,2:9952,3:9953');
-- two stops of one number are both read, by the stop's id: a curator's slip shows as a tie, and nothing is refused
SELECT t_say(t_cur(9952), 'part_of', '9950', skey => 'gt', rl => 'member', ord => 1);
SELECT expect('entities-199 Agra numbered 1 beside Delhi''s 1: both listed first, by their ids',
  (SELECT string_agg(ordinal || ':' || place_id, ',') FROM itinerary_stops(9950)), '1:9951,1:9952,3:9953');
-- a reorder written stop by stop: Agra first, then Delhi second
SELECT t_say(t_cur(9951), 'part_of', '9950', skey => 'gt', rl => 'member', ord => 2);
SELECT expect('entities-200 a reorder reads in its new order', (SELECT string_agg(ordinal || ':' || place_id, ',') FROM itinerary_stops(9950)), '1:9952,2:9951,3:9953');
-- a source's duplicate is read as it comes and never fails its run; each stop shows the curators' number
SELECT settle_now();
SELECT t_say(t_record(12, 'Q99500051', 9951), 'part_of', '9950', skey => 'p361', rl => 'member', ord => 1),
       t_say(t_record(12, 'Q99500052', 9952), 'part_of', '9950', skey => 'p361', rl => 'member', ord => 1);
SELECT expect('entities-201 Wikidata numbering two stops 1 is kept, and the curators'' order shows',
  (SELECT count(*) FROM claim_versions v JOIN claims c ON c.id = v.claim_id WHERE c.source_id = 12 AND v.value_place_id = 9950 AND v.ordinal = 1 AND v.retracted_at IS NULL) || '/'
  || (SELECT string_agg(ordinal || ':' || place_id, ',') FROM itinerary_stops(9950)), '2/1:9952,2:9951,3:9953');
-- a route's own stop is its stop geometry, never in an order; a component is no stop; an order starts at 1
SELECT expect_error('entities-202 a route''s stop geometry carries no ordinal', format('SELECT t_say(t_cur(9954), %L, %L, skey => %L, ord => 1)', 'stop', pt(77.2090, 28.6139), 's1'), '23514');
SELECT expect_error('entities-203 a component is no stop of an order', format('SELECT t_say(t_cur(9953), %L, %L, skey => %L, rl => %L, ord => 4)', 'part_of', '9954', 'rt', 'component'), '23514');
SELECT expect_error('entities-204 an order starts at 1', format('SELECT t_say(t_cur(9953), %L, %L, skey => %L, rl => %L, ord => 0)', 'part_of', '9954', 'rt', 'member'), '23514');
ROLLBACK;

BEGIN;
SELECT t_place(41000) AS cur_kha, t_place(41001) AS cur_kha1, t_place(41002) AS cur_kha2, t_place(41003) AS cur_kpw,
       t_place(41004) AS cur_arch \gset
SELECT t_record(1, '4101', :cur_kha) AS cur_kha_rec \gset
SELECT t_say(:cur_kha_rec, 'name', 'Khajuraho Group of Monuments (curation)');
SELECT t_say(:cur_kha_rec, 'listed', NULL, 1, '1986');
INSERT INTO identifiers (scheme, value, role, place_id) VALUES ('wikidata', 'Q4100010', 'refers', :cur_kha);
SELECT t_say(t_record(10, '4101-001#1', :cur_kha1), 'part_of', :cur_kha::text, skey => '4101', rl => 'component'),
       t_say(t_record(10, '4101-002#1', :cur_kha2), 'part_of', :cur_kha::text, skey => '4101', rl => 'component');
SELECT t_say(t_record(10, '4101-001#1'), 'location', pt(79.9199, 24.8518)), t_say(t_record(10, '4101-002#1'), 'location', pt(79.9330, 24.8510));
SELECT t_record(4, 'Q4100010', :cur_kpw) AS cur_kpw_rec \gset
SELECT t_say(:cur_kpw_rec, 'name', 'Khajuraho temples (curation)'), t_say(:cur_kpw_rec, 'location', pt(79.92, 24.852));
SELECT t_arrive(:cur_kpw_rec, 'accepted');
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', :cur_kpw, :cur_kha, 'item', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS cur_kha_q \gset
DELETE FROM identifiers WHERE place_id = :cur_kha AND scheme = 'wikidata' AND value = 'Q4100010' AND role = 'refers';
WITH m AS (UPDATE identifiers SET place_id = :cur_kha WHERE place_id = :cur_kpw RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) SELECT id, :cur_kpw, :cur_kha, 'merge', :cur_kha_q, 1 FROM m;
UPDATE places SET merged_into_id = :cur_kha WHERE id = :cur_kpw;
SELECT settle_now();
SELECT expect('entities-205 merged, the serial site refers to the temples'' item again, and Places of worship''s record stays on it',
  (SELECT i.role || '/' || r.identifier_role || '/' || r.place_id FROM identifiers i JOIN records r ON r.identifier_id = i.id
    WHERE i.scheme = 'wikidata' AND i.value = 'Q4100010' AND r.source_id = 4), 'refers/refers/' || :cur_kha);
SELECT t_record(5, 'Q4100010', :cur_arch) AS cur_arch_rec \gset
SELECT expect('entities-206 Archaeology''s record of that item lands on a place of its own, never on the serial site',
  (SELECT place_id FROM records WHERE id = :cur_arch_rec)::text, :'cur_arch');
ROLLBACK;

-- the Canal du Midi, its works the Fonserannes Locks and the Malpas Tunnel (5.9 km apart) accepted as its parts while
-- OpenStreetMap's line is gated and waits (fixture items and points)
BEGIN;
SELECT t_place(41010) AS cur_cdm, t_place(41011) AS cur_fons, t_place(41012) AS cur_malpas \gset
SELECT t_record(12, 'Q4100020', :cur_cdm) AS cur_cdm_wd \gset
SELECT t_say(:cur_cdm_wd, 'name', 'Canal du Midi (curation)'), t_say(:cur_cdm_wd, 'location', pt(1.9533, 43.3133));
SELECT t_say(t_record(12, 'Q4100021', :cur_fons), 'name', 'Fonserannes Locks (curation)'), t_say(t_record(12, 'Q4100021'), 'location', pt(3.1960, 43.3310));
SELECT t_say(t_record(12, 'Q4100022', :cur_malpas), 'name', 'Malpas Tunnel (curation)'), t_say(t_record(12, 'Q4100022'), 'location', pt(3.1290, 43.3110));
SELECT t_say(t_record(12, v), 'part_of', :cur_cdm::text, skey => 'p361', rl => 'member') FROM unnest(ARRAY['Q4100021', 'Q4100022']) v;
SELECT n_accept_parts(ARRAY[:cur_fons, :cur_malpas]);
SELECT t_say(t_record(13, 'way/4100001', :cur_cdm), 'line', 'LINESTRING(1.4180 43.6110, 1.9533 43.3133, 3.1960 43.3310, 3.5100 43.3350)');
SELECT settle_now();
SELECT expect('entities-207 with its works its parts and no line held yet, the canal is a collection with no pin, and refers to its item',
  (SELECT shape || '/' || (location IS NULL) FROM places WHERE id = :cur_cdm) || '/' || (SELECT role FROM identifiers WHERE value = 'Q4100020'), 'none/true/refers');
SELECT t_say(t_cur(:cur_cdm), 'shape', 'line') AS cur_cdm_sh \gset
SELECT t_say(t_cur(:cur_cdm), 'line', 'LINESTRING(1.4180 43.6110, 1.9533 43.3133, 3.1960 43.3310, 3.5100 43.3350)') AS cur_cdm_ln \gset
SELECT t_say(t_cur(:cur_cdm), 'location', pt(2.3500, 43.2120)) AS cur_cdm_pt \gset
SELECT expect('entities-208 a curator states it a line, draws its line and gives its coordinate, and each stands (the maintainer, 2026-11-19)',
  (SELECT string_agg(status, ',' ORDER BY id) FROM claim_versions WHERE id IN (:cur_cdm_sh, :cur_cdm_ln, :cur_cdm_pt)), 'accepted,accepted,accepted');
SELECT settle_now();
SELECT expect('entities-209 the canal is a line with its pin on it, its works still its parts, and identifies by its item again (ADR-0218 d13)',
  (SELECT shape || '/' || (location IS NOT NULL) || '/' || (line IS NOT NULL) || '/' || has_parts FROM places WHERE id = :cur_cdm)
  || '/' || (SELECT role FROM identifiers WHERE value = 'Q4100020'), 'line/true/true/true/identifies');
ROLLBACK;

-- one church read twice, Saint Hripsime at Etchmiadzin as a World Heritage component line (42200) and as a Wikidata
-- record (42201), and a third place (42202) whose item a writer would hand to the first. A a writer that does either
-- with no "same" and no move is refused
BEGIN;
SET CONSTRAINTS identifiers_guard, places_merge_guard IMMEDIATE;
SELECT t_place(42200), t_place(42201), t_place(42202);
SELECT t_say(t_record(10, '4220-001#1', 42200), 'name', 'Saint Hripsime Church (fixture line)');
SELECT t_say(t_record(12, 'Q4220001', 42201), 'name', 'Saint Hripsime Church');
SELECT t_say(t_record(12, 'Q4220002', 42202), 'name', 'Zvartnots Cathedral (fixture)');
SELECT expect_error('entities-210 two places that are no whole are not folded without a curator''s "same"',
  'UPDATE places SET merged_into_id = 42200 WHERE id = 42201', '23514');
SELECT expect_error('entities-211 an identifier does not move to another place with no move of it',
  format('UPDATE identifiers SET place_id = 42200 WHERE scheme = %L AND value = %L', 'wikidata', 'Q4220002'), '23514');
SELECT expect_error('entities-212 a merge''s move names the "same" it follows',
  format('INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, moved_by) SELECT id, 42201, 42200, %L, 1 FROM identifiers WHERE place_id = 42201', 'merge'), '23514');
SELECT expect_error('entities-213 nor is a place made already folded into another',
  'INSERT INTO places (id, merged_into_id) OVERRIDING SYSTEM VALUE VALUES (42203, 42200)', '23514');
INSERT INTO questions (ask, place_id, other_place_id, basis, opener) VALUES ('pair', 42200, 42201, 'near', 'pass') RETURNING id AS acts_pair \gset
UPDATE questions SET answer = 'same', answered_by = 1, answered_at = now(), closed_at = now() WHERE id = :acts_pair;
WITH m AS (UPDATE identifiers SET place_id = 42200 WHERE place_id = 42201 RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) SELECT id, 42201, 42200, 'merge', :acts_pair, 1 FROM m;
UPDATE places SET merged_into_id = 42200 WHERE id = 42201;
SELECT expect('entities-214 on a curator''s "same" the church is folded, its record follows its item, and the move names the answer',
  (SELECT merged_into_id FROM places WHERE id = 42201) || '/' || (SELECT r.place_id FROM records r JOIN identifiers i ON i.id = r.identifier_id WHERE i.value = 'Q4220001')
  || '/' || (SELECT count(*) || ':' || bool_and(question_id = :acts_pair) FROM identifier_moves WHERE from_place_id = 42201), '42200/42200/1:true');
-- a curator's word on an id holds it (ADR-0143 d5). Zvartnots' second item, which a curator said only refers to the
-- ruin, is turned back by no writer, nor moved, until a curator's new word
INSERT INTO identifiers (scheme, value, role, place_id, decided_by, decided_at, note)
VALUES ('wikidata', 'Q4220003', 'refers', 42202, 1, now(), 'the item is the site''s museum, not the ruin (fixture)');
SELECT expect_error('entities-215 a writer that turns the referring item back with no new word is refused',
  format('UPDATE identifiers SET role = %L WHERE value = %L', 'identifies', 'Q4220003'), '23514');
SELECT expect_error('entities-216 nor does a writer move the word''s id to another place with no move',
  format('UPDATE identifiers SET place_id = 42200 WHERE value = %L', 'Q4220003'), '23514');
UPDATE identifiers SET role = 'identifies', decided_by = 1, decided_at = clock_timestamp(), note = NULL WHERE value = 'Q4220003';
SELECT expect('entities-217 a curator''s new word turns it', (SELECT role FROM identifiers WHERE value = 'Q4220003'), 'identifies');
ROLLBACK;

-- "a serial object" is one test, places.is_serial, which the registry and placement read (ADR-0218 d13). The Canal du
-- Midi with the Fonserannes locks as its part is a line and keeps identifying by its item; a site of two forts 17 km
-- apart (Housesteads, Birdoswald) has no shape of its own, and its item only refers to it. A duplicate canal folds into
-- the canal on a curator's "same", locks or none, as every merge does
BEGIN;
SELECT t_place(42210), t_place(42211), t_place(42212), t_place(42213), t_place(42214), t_place(42215);
SELECT t_say(t_cur(42210), 'name', 'Canal du Midi (fixture)');
SELECT t_say(t_cur(42210), 'location', pt(1.9533, 43.3133));
SELECT t_say(t_cur(42210), 'line', 'LINESTRING(1.4180 43.6110, 1.9533 43.3133, 3.1960 43.3310, 3.5100 43.3350)');
SELECT t_say(t_cur(42211), 'name', 'Fonserannes Locks (fixture)');
SELECT t_say(t_cur(42211), 'location', pt(3.1960, 43.3310));
SELECT t_say(t_cur(42211), 'part_of', '42210', skey => 'cdm', rl => 'component');
SELECT t_say(t_cur(42212), 'name', 'Fixture site of two forts');
SELECT t_say(t_cur(42213), 'location', pt(-2.3313, 55.0131));
SELECT t_say(t_cur(42213), 'part_of', '42212', skey => 'forts', rl => 'component');
SELECT t_say(t_cur(42214), 'location', pt(-2.6022, 54.9894));
SELECT t_say(t_cur(42214), 'part_of', '42212', skey => 'forts', rl => 'component');
INSERT INTO identifiers (scheme, value, place_id) VALUES ('wikidata', 'Q4220010', 42210), ('wikidata', 'Q4220012', 42212);
SELECT settle_now();
SELECT expect('entities-218 the canal with its lock is no serial object and keeps identifying by its item; the forts'' site is one, and its item refers',
  (SELECT string_agg(p.id || ':' || p.shape || ':' || p.is_serial || ':' || i.role, ',' ORDER BY p.id)
     FROM places p JOIN identifiers i ON i.place_id = p.id AND i.scheme = 'wikidata' WHERE p.id IN (42210, 42212)),
  '42210:line:false:identifies,42212:none:true:refers');
SELECT t_say(t_cur(42215), 'name', 'Canal du Midi');
SET CONSTRAINTS places_merge_guard IMMEDIATE;
SELECT expect_error('entities-219 the duplicate canal is not folded on no one''s word', 'UPDATE places SET merged_into_id = 42210 WHERE id = 42215', '23514');
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', 42210, 42215, 'similar', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS acts_canal_q \gset
WITH m AS (UPDATE identifiers SET place_id = 42210 WHERE place_id = 42215 RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) SELECT id, 42215, 42210, 'merge', :acts_canal_q, 1 FROM m;
UPDATE places SET merged_into_id = 42210 WHERE id = 42215;
SELECT expect('entities-220 on a curator''s "same" it folds into the canal, whose lock asks nothing more', (SELECT merged_into_id FROM places WHERE id = 42215)::text, '42210');
ROLLBACK;

-- a separation moves one record's statements only (ADR-0144 d2). A church whose one Wikidata record names it and whose
-- other gives its description: the named record separated, the new place starts from it alone, the description stays
-- with the first, and a curator states the new place's own in the same step
BEGIN;
SELECT t_place(42290), t_place(42291);
SELECT t_say(t_record(12, 'Q4220095', 42290), 'name', 'Church of the Holy Mother of God (fixture)');
SELECT t_say(t_record(12, 'Q4220096', 42290), 'description', 'A seventeenth-century church (fixture)');
WITH m AS (UPDATE identifiers SET place_id = 42291 WHERE value = 'Q4220095' RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, moved_by) SELECT id, 42290, 42291, 'separation', 1 FROM m;
SELECT t_say(t_cur(42291), 'description', 'A seventeenth-century church (the curator''s, fixture)');
SELECT expect('entities-221 separated, the new place shows its record''s name and the curator''s description; the first keeps Wikidata''s',
  (SELECT string_agg(place_id || ':' || field || ':' || value_text, ' | ' ORDER BY place_id, field) FROM shown_claims WHERE place_id IN (42290, 42291) AND field IN ('name', 'description')),
  '42290:description:A seventeenth-century church (fixture) | 42291:description:A seventeenth-century church (the curator''s, fixture) | 42291:name:Church of the Holy Mother of God (fixture)');
ROLLBACK;

-- A fold is held to its moves both ways (ADR-0086). Aachen Cathedral is held twice, UNESCO's record and a Places of
-- worship record of the same church; a traveller ticked the second record's place before a curator's "same" merged
-- them. The block is rolled back: SET CONSTRAINTS... IMMEDIATE stands for the commit, where the guards are checked, and
-- the writes before it are made in the order a writer chooses
BEGIN;
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000051000', 'placing traveller at Aachen (fixture)', 'user') RETURNING id AS plc_u \gset
INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (51001), (51002);
SELECT t_record(1, '5101', 51001) AS plc_aa_rec \gset
SELECT t_say(:plc_aa_rec, 'name', 'Aachen Cathedral'), t_say(:plc_aa_rec, 'listed', NULL, 1, '1978');
SELECT t_record(4, 'Q51000002', 51002) AS plc_dup_rec \gset
SELECT t_say(:plc_dup_rec, 'name', 'Aachen Cathedral'), t_say(:plc_dup_rec, 'admission', 'admitted', 4);
SELECT t_arrive(:plc_dup_rec, 'accepted');
SELECT settle_now();
INSERT INTO visits (user_id, place_id) VALUES (:plc_u, 51002);
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', 51001, 51002, 'similar', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS plc_aa_q \gset
-- the curator's merge, the fold written before its moves
UPDATE places SET merged_into_id = 51001 WHERE id = 51002;
WITH m AS (UPDATE identifiers SET place_id = 51001 WHERE place_id = 51002 RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) SELECT id, 51002, 51001, 'merge', :plc_aa_q, 1 FROM m;
SET CONSTRAINTS places_merge_guard, identifiers_guard IMMEDIATE;
SELECT settle_now();
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('entities-222 merged on the curator''s "same", the fold written before its moves: Aachen is a World Heritage Site and a place of worship, and the tick on the second record reads Aachen',
  (SELECT string_agg(kind_id::text, ',' ORDER BY kind_id) FROM memberships WHERE place_id = 51001 AND offered_days @> today_day())
  || '/' || (SELECT string_agg(place_id::text, ',') FROM live_visits WHERE user_id = :plc_u), '1,4/51001');
SET LOCAL ROLE tyr_app;
SELECT expect_error('entities-223 the application''s role alone does not unfold it: its merge moves stand live, and the tick would fall on a place with no record',
  'UPDATE places SET merged_into_id = NULL WHERE id = 51002', '23514');
RESET ROLE;
SELECT expect_error('entities-224 nor does an undo of the moves alone put the record back on a place still folded, where no kind reads it',
  'WITH u AS (UPDATE identifier_moves SET undone_at = now(), undone_by = 1 WHERE from_place_id = 51002 AND cause = ''merge'' AND undone_at IS NULL RETURNING identifier_id, from_place_id) UPDATE identifiers i SET place_id = u.from_place_id FROM u WHERE i.id = u.identifier_id', '23514');
-- the curator's undo: the unfold written before the moves' undo, in one step
SET CONSTRAINTS places_merge_guard, identifiers_guard DEFERRED;
UPDATE places SET merged_into_id = NULL WHERE id = 51002;
WITH u AS (UPDATE identifier_moves SET undone_at = now(), undone_by = 1 WHERE from_place_id = 51002 AND cause = 'merge' AND undone_at IS NULL RETURNING identifier_id, from_place_id)
UPDATE identifiers i SET place_id = u.from_place_id FROM u WHERE i.id = u.identifier_id;
SET CONSTRAINTS places_merge_guard, identifiers_guard IMMEDIATE;
SELECT settle_now();
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('entities-225 the curator''s undo, the unfold and the moves'' undo in one step, passes: each place back in its kind, the tick back on the second record',
  (SELECT string_agg(place_id || ':' || kind_id, ',' ORDER BY place_id, kind_id) FROM memberships WHERE place_id IN (51001, 51002) AND offered_days @> today_day())
  || '/' || (SELECT string_agg(place_id::text, ',') FROM live_visits WHERE user_id = :plc_u), '51001:1,51002:4/51002');
SET LOCAL ROLE tyr_app;
SELECT expect_error('entities-226 with the "same" still standing, the application''s role does not fold it again with its identifiers left on it, which would leave Aachen a place of worship nowhere',
  'UPDATE places SET merged_into_id = 51001 WHERE id = 51002', '23514');
RESET ROLE;
WITH m AS (UPDATE identifiers SET place_id = 51001 WHERE place_id = 51002 RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) SELECT id, 51002, 51001, 'merge', :plc_aa_q, 1 FROM m;
UPDATE places SET merged_into_id = 51001 WHERE id = 51002;
SELECT settle_now();
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('entities-227 the curator''s redo, its moves naming the "same", passes, and the tick reads Aachen again',
  (SELECT string_agg(kind_id::text, ',' ORDER BY kind_id) FROM memberships WHERE place_id = 51001 AND offered_days @> today_day())
  || '/' || (SELECT string_agg(place_id::text, ',') FROM live_visits WHERE user_id = :plc_u), '1,4/51001');
ROLLBACK;

-- A work's fold has a place's rules. Matisse's Dance (1909, MoMA) and Dance II (1910, the Hermitage) are two works; the
-- Hermitage's painting is also held as two further records, which fold into it on curators' "same"
BEGIN;
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000051010', 'placing traveller at the Hermitage (fixture)', 'user') RETURNING id AS plc_u6 \gset
INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (51012), (51013), (51017), (51018);
SELECT t_say(t_cur(51012), 'name', 'Museum of Modern Art'), t_say(t_cur(51013), 'name', 'State Hermitage Museum');
INSERT INTO works (id) OVERRIDING SYSTEM VALUE VALUES (51010), (51011), (51014), (51015), (51016);
SELECT t_record(2, 'Q51000010', NULL, 51010) AS plc_dance_rec, t_record(2, 'Q51000011', NULL, 51011) AS plc_dance2_rec,
       t_record(2, 'Q51000014', NULL, 51014) AS plc_dance2b_rec, t_record(2, 'Q51000015', NULL, 51015) AS plc_dance2c_rec \gset
SELECT t_say(:plc_dance_rec, 'name', 'Dance'), t_say(:plc_dance_rec, 'held_at', '51012', NULL, '1963', skey => 'moma'),
       t_say(:plc_dance2_rec, 'name', 'Dance II'), t_say(:plc_dance2_rec, 'held_at', '51013', NULL, '1948', skey => 'hermitage'),
       t_say(:plc_dance2b_rec, 'name', 'Dance II (a second record)'), t_say(:plc_dance2b_rec, 'held_at', '51013', NULL, '1948', skey => 'hermitage'),
       t_say(:plc_dance2c_rec, 'name', 'Dance II (a third record)'), t_say(:plc_dance2c_rec, 'held_at', '51013', NULL, '1948', skey => 'hermitage');
SELECT count(*) FROM (SELECT t_arrive(r, 'accepted') FROM unnest(ARRAY[:plc_dance_rec, :plc_dance2_rec, :plc_dance2b_rec, :plc_dance2c_rec]) r) x;
SELECT settle_now();
INSERT INTO visits (user_id, work_id) VALUES (:plc_u6, 51011), (:plc_u6, 51015);
-- the pair is asked on two works, and a curator answers that they are two
INSERT INTO questions (ask, work_id, other_work_id, basis, opener) VALUES ('pair', 51010, 51011, 'similar', 'pass') RETURNING id AS plc_dd_q \gset
UPDATE questions SET answer = 'unrelated', answered_by = 1, answered_at = now(), closed_at = now() WHERE id = :plc_dd_q;
SET CONSTRAINTS works_merge_guard, identifiers_guard IMMEDIATE;
SET LOCAL ROLE tyr_app;
SELECT expect_error('entities-228 the application''s role does not fold Dance II at the Hermitage into Dance at MoMA, so a tick in St Petersburg never moves to New York',
  'UPDATE works SET merged_into_id = 51010 WHERE id = 51011', '23514');
RESET ROLE;
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', 51017, 51018, 'curator', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS plc_pp_q \gset
SELECT expect_error('entities-229 nor does a place pair''s "same" carry a merge of two works: Dance II''s item is not merged into Dance under another pair''s answer',
  format('WITH m AS (UPDATE identifiers SET work_id = 51010 WHERE work_id = 51011 RETURNING id) INSERT INTO identifier_moves (identifier_id, from_work_id, to_work_id, cause, question_id, moved_by) SELECT id, 51011, 51010, %L, %s, 1 FROM m', 'merge', :plc_pp_q), '23514');
SELECT expect_error('entities-230 a pair of two works names no place',
  'INSERT INTO questions (ask, place_id, work_id, other_work_id, basis, opener) VALUES (''pair'', 51012, 51014, 51015, ''similar'', ''pass'')', '23514');
INSERT INTO questions (ask, work_id, other_work_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', 51014, 51015, 'similar', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS plc_w_q1 \gset
WITH m AS (UPDATE identifiers SET work_id = 51014 WHERE work_id = 51015 RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_work_id, to_work_id, cause, question_id, moved_by) SELECT id, 51015, 51014, 'merge', :plc_w_q1, 1 FROM m;
UPDATE works SET merged_into_id = 51014 WHERE id = 51015;
INSERT INTO questions (ask, work_id, other_work_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', 51011, 51014, 'item', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS plc_w_q2 \gset
WITH m AS (UPDATE identifiers SET work_id = 51011 WHERE work_id = 51014 RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_work_id, to_work_id, cause, question_id, moved_by) SELECT id, 51014, 51011, 'merge', :plc_w_q2, 1 FROM m;
UPDATE works SET merged_into_id = 51011 WHERE id = 51014;
SELECT settle_now();
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('entities-231 two further records of Dance II fold into it on curators'' "same": the first fold follows the second, one step from the standing work, the tick on the third record reads Dance II, and the Hermitage holds the painting once',
  (SELECT string_agg(id || ':' || coalesce(merged_into_id::text, '-'), ',' ORDER BY id) FROM works WHERE id IN (51011, 51014, 51015))
  || '/' || (SELECT string_agg(DISTINCT work_id::text, ',') FROM live_visits WHERE user_id = :plc_u6)
  || '/' || (SELECT string_agg(work_id || '@' || place_id, ',' ORDER BY work_id) FROM work_venues WHERE work_id IN (51011, 51014, 51015)),
  '51011:-,51014:51011,51015:51011/51011/51011@51013');
-- a bare work asked as Dance II's pair: folded on the curator's "same" only, and its fold marks both works
INSERT INTO questions (ask, work_id, other_work_id, basis, opener) VALUES ('pair', 51011, 51016, 'similar', 'pass') RETURNING id AS plc_w_q3 \gset
SET LOCAL ROLE tyr_app;
SELECT expect_error('entities-232 an open pair carries no fold of two works', 'UPDATE works SET merged_into_id = 51011 WHERE id = 51016', '23514');
RESET ROLE;
UPDATE questions SET answer = 'same', answered_by = 1, answered_at = now(), closed_at = now() WHERE id = :plc_w_q3;
UPDATE works SET merged_into_id = 51011 WHERE id = 51016;
SELECT expect('entities-233 a work''s fold marks both works for the commit''s settle, whatever moved with it',
  (SELECT string_agg(work_id::text, ',' ORDER BY work_id) FROM dirty_works WHERE txid = pg_current_xact_id() AND work_id IN (51011, 51016)), '51011,51016');
ROLLBACK;

-- The Churches of Chiloé, a serial site whose churches lie far apart, and Places of worship's place of the group's item
-- (a fixture item): on a curator's "same" the kind's place folds into the site, never the site into it (ADR-0218 d14),
-- and the site's referring row of the item, which a curator's word holds, gives way to the kind's row only with that
-- word carried onto it (ADR-0200 d4)
BEGIN;
INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (51050), (51051), (51052), (51053);
SELECT t_say(t_cur(51050), 'name', 'Churches of Chiloé (placing)');
SELECT t_say(t_cur(51051), 'name', 'Church of Santa María de Loreto, Achao'), t_say(t_cur(51051), 'location', pt(-73.4917, -42.4719)),
       t_say(t_cur(51052), 'name', 'Church of San Francisco, Castro'), t_say(t_cur(51052), 'location', pt(-73.7651, -42.4815));
SELECT count(t_say(t_cur(x), 'part_of', '51050', skey => 'chiloe', rl => 'component')) FROM unnest(ARRAY[51051, 51052]) x;
INSERT INTO identifiers (scheme, value, role, place_id, decided_by, decided_at, note)
VALUES ('wikidata', 'Q51050001', 'refers', 51050, 1, now(), 'the article''s item is the group (fixture item)');
SELECT t_record(4, 'Q51050001', 51053) AS plc_chi_rec \gset
SELECT t_say(:plc_chi_rec, 'name', 'Churches of Chiloé'), t_say(:plc_chi_rec, 'location', pt(-73.7651, -42.4815)),
       t_say(:plc_chi_rec, 'admission', 'admitted', 4);
SELECT t_arrive(:plc_chi_rec, 'accepted');
SELECT settle_now();
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', 51053, 51050, 'item', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS plc_chi_q \gset
-- the wrong way round: the site's identifiers moved to the kind's place, its referring row dropped
SAVEPOINT plc_chi_wrong;
DELETE FROM identifiers WHERE place_id = 51050 AND scheme = 'wikidata' AND value = 'Q51050001';
WITH m AS (UPDATE identifiers SET place_id = 51053 WHERE place_id = 51050 RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) SELECT id, 51050, 51053, 'merge', :plc_chi_q, 1 FROM m;
SET CONSTRAINTS places_merge_guard IMMEDIATE;
SELECT expect_error('entities-234 the serial site is not folded into Places of worship''s place of its item, though a curator said they are the same: the site survives',
  'UPDATE places SET merged_into_id = 51053 WHERE id = 51050', '23514');
ROLLBACK TO SAVEPOINT plc_chi_wrong;
SET CONSTRAINTS places_merge_guard DEFERRED;
-- the right way round, as the merge writes it: the site's referring row gives way to the kind's row of the item
DELETE FROM identifiers WHERE place_id = 51050 AND scheme = 'wikidata' AND value = 'Q51050001';
WITH m AS (UPDATE identifiers SET place_id = 51050 WHERE place_id = 51053 RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) SELECT id, 51053, 51050, 'merge', :plc_chi_q, 1 FROM m;
UPDATE places SET merged_into_id = 51050 WHERE id = 51053;
SELECT expect_error('entities-235 the merge does not drop the curator''s word on the row it replaces: the word stands on the row kept',
  'SET CONSTRAINTS identifiers_delete_guard IMMEDIATE', '23514');
UPDATE identifiers SET role = 'refers', decided_by = 1, decided_at = now(), note = 'the article''s item is the group (fixture item)'
 WHERE place_id = 51050 AND scheme = 'wikidata' AND value = 'Q51050001';
SET CONSTRAINTS places_merge_guard, identifiers_guard, identifiers_delete_guard IMMEDIATE;
SELECT settle_now();
SELECT expect('entities-236 the kind''s place folds into the site, which keeps its parts and refers to the group''s item by the curator''s word carried over',
  (SELECT merged_into_id FROM places WHERE id = 51053) || '/' || (SELECT count(*) FROM whole_leaves WHERE whole_id = 51050)
  || '/' || (SELECT role || ':' || (decided_at IS NOT NULL) FROM identifiers WHERE place_id = 51050 AND scheme = 'wikidata' AND value = 'Q51050001'),
  '51050/2/refers:true');
ROLLBACK;

-- A station of the Struve Geodetic Arc with its item by a curator's word, and an item no one spoke of: the application's
-- role deletes neither, since a removal is a curator's word (the role removed) and no run takes a curator's item off
-- (ADR-0200 d4)
BEGIN;
INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (51054);
SELECT t_say(t_cur(51054), 'name', 'Tartu Old Observatory (placing)'), t_say(t_cur(51054), 'location', pt(26.7199, 58.3787));
INSERT INTO identifiers (scheme, value, role, place_id, decided_by, decided_at, note) VALUES
  ('wikidata', 'Q51050004', 'identifies', 51054, 1, now(), 'the station''s own item (fixture item)');
INSERT INTO identifiers (scheme, value, place_id) VALUES ('wikidata', 'Q51050005', 51054);
SET CONSTRAINTS identifiers_delete_guard IMMEDIATE;
SET LOCAL ROLE tyr_app;
SELECT expect_error('entities-237 the application''s role does not delete the station''s item a curator gave it',
  'DELETE FROM identifiers WHERE scheme = ''wikidata'' AND value = ''Q51050004''', '23514');
SELECT expect_error('entities-238 nor an item no one spoke of: taking an item off is a curator''s word, kept as the role removed',
  'DELETE FROM identifiers WHERE scheme = ''wikidata'' AND value = ''Q51050005''', '23514');
RESET ROLE;
ROLLBACK;

-- The list of a date (ADR-0217 d8): Hadrian's Wall with three forts, Birdoswald's part ending in 2010 (fixture dates).
-- As of 2005 the Wall counts three, today two; a traveller who ticked Birdoswald counts it as of 2005, whenever the
-- tick, and today reads 0 of 2
BEGIN;
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000051070', 'placing traveller at Birdoswald (fixture)', 'user') RETURNING id AS plc_ub2 \gset
INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (51070), (51071), (51072), (51073);
SELECT t_say(t_cur(51070), 'name', 'Hadrian''s Wall (placing, dated)');
SELECT t_say(t_cur(51071), 'name', 'Segedunum'), t_say(t_cur(51071), 'location', pt(-1.5328, 54.9881)),
       t_say(t_cur(51072), 'name', 'Housesteads Roman Fort'), t_say(t_cur(51072), 'location', pt(-2.3306, 55.0134)),
       t_say(t_cur(51073), 'name', 'Birdoswald Roman Fort'), t_say(t_cur(51073), 'location', pt(-2.6024, 54.9893));
SELECT settle_now();
SELECT count(t_say(t_cur(x), 'part_of', '51070', skey => 'wall', rl => 'component')) FROM unnest(ARRAY[51071, 51072]) x;
SELECT t_say(t_cur(51073), 'part_of', '51070', NULL, '1987', '2010', skey => 'wall', rl => 'component');
SELECT settle_now();
INSERT INTO visits (user_id, place_id) VALUES (:plc_ub2, 51073);
SELECT expect('entities-239 as of 2005 the Wall counts its three forts and Birdoswald ticked is 1 of 3; today Birdoswald is no part and the Wall reads 0 of 2',
  (SELECT k || ' of ' || n FROM whole_progress(:plc_ub2, 51070, d('2005-09-01'))) || '/' || (SELECT k || ' of ' || n FROM whole_progress(:plc_ub2, 51070)),
  '1 of 3/0 of 2');
ROLLBACK;

-- A work's fold has a place's rules, each arm on its own. Matisse's Dance II at the Hermitage (63010) held as three
-- more records of the one painting (63011, 63012 and 63014, fixture items), and Dance at MoMA (63013), another work.
-- The items stand from an earlier commit
BEGIN;
INSERT INTO works (id) OVERRIDING SYSTEM VALUE VALUES (63010), (63011), (63012), (63013), (63014);
INSERT INTO identifiers (scheme, value, work_id) VALUES ('wikidata', 'Q63000010', 63010), ('wikidata', 'Q63000011', 63011),
  ('wikidata', 'Q63000013', 63013), ('wikidata', 'Q63000014', 63014);
SET CONSTRAINTS identifiers_guard IMMEDIATE;
SET CONSTRAINTS identifiers_guard DEFERRED;
-- the second record folds into Dance II on a curator's "same", its item moved there
INSERT INTO questions (ask, work_id, other_work_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', 63010, 63011, 'similar', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS placed_w_q1 \gset
WITH m AS (UPDATE identifiers SET work_id = 63010 WHERE work_id = 63011 RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_work_id, to_work_id, cause, question_id, moved_by) SELECT id, 63011, 63010, 'merge', :placed_w_q1, 1 FROM m;
UPDATE works SET merged_into_id = 63010 WHERE id = 63011;
SET CONSTRAINTS works_merge_guard, identifiers_guard IMMEDIATE;
SET CONSTRAINTS identifiers_guard DEFERRED;
SAVEPOINT placed_w;
SELECT t_record(2, 'Q63000015', NULL, 63011) IS NOT NULL AS placed_w_written;
SELECT expect_error('entities-240 a new item and its record written on the folded record of Dance II are refused at the commit, as on a folded place',
  'SET CONSTRAINTS identifiers_guard IMMEDIATE', '23514');
ROLLBACK TO SAVEPOINT placed_w;
-- works_merge_guard is checked at once from here
INSERT INTO questions (ask, work_id, other_work_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', 63011, 63012, 'similar', 'curator', 1, 'same', 1, now(), now()), ('pair', 63010, 63014, 'similar', 'curator', 1, 'same', 1, now(), now());
SET LOCAL ROLE tyr_app;
SELECT expect_error('entities-241 a further record of Dance II is not folded into the record folded into it, one folded itself: a fold is one step from a standing work',
  'UPDATE works SET merged_into_id = 63011 WHERE id = 63012', '23514');
SELECT expect_error('entities-242 the folded record is not unfolded while its merge moves stand live: its item would stay on Dance II',
  'UPDATE works SET merged_into_id = NULL WHERE id = 63011', '23514');
SELECT expect_error('entities-243 a record of Dance II is not folded into it with its item left on it, though a curator said they are the same',
  'UPDATE works SET merged_into_id = 63010 WHERE id = 63014', '23514');
RESET ROLE;
SELECT expect_error('entities-244 a pair question of Dance with itself is refused: a pair names two works',
  'INSERT INTO questions (ask, work_id, other_work_id, basis, opener) VALUES (''pair'', 63013, 63013, ''similar'', ''pass'')', '23514');
INSERT INTO questions (ask, work_id, other_work_id, basis, opener) VALUES ('pair', 63010, 63013, 'similar', 'pass');
SELECT expect_error('entities-245 Dance II and Dance are asked as a pair once: a second open pair of the two is refused, either way round',
  'INSERT INTO questions (ask, work_id, other_work_id, basis, opener) VALUES (''pair'', 63013, 63010, ''similar'', ''pass'')', '23505');
ROLLBACK;

-- Hagia Sophia in Istanbul and Saint Sophia's Cathedral in Kyiv (63021, a place holding no record), a pair a curator
-- answered as two places: no fold on it
BEGIN;
INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (63020), (63021);
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', 63020, 63021, 'similar', 'curator', 1, 'unrelated', 1, now(), now());
SET CONSTRAINTS places_merge_guard IMMEDIATE;
SET LOCAL ROLE tyr_app;
SELECT expect_error('entities-246 Saint Sophia''s Cathedral in Kyiv is not folded into Hagia Sophia on a pair a curator answered as two places: a fold needs a "same"',
  'UPDATE places SET merged_into_id = 63020 WHERE id = 63021', '23514');
RESET ROLE;
ROLLBACK;

-- Kinderdijk's mills, held as two places of one serial site (63030 and 63031), each the whole of two mills about 2 km
-- apart (fixture points), the second folded into the first on a curator's "same". The folded place, settled, has no
-- parts of its own (they are the site's), so the repoint passes the serial rule
BEGIN;
INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (63030), (63031), (63032), (63033), (63034), (63035), (63036);
SELECT t_say(t_cur(63030), 'name', 'Kinderdijk mills (placed)'), t_say(t_cur(63031), 'name', 'Kinderdijk-Elshout (placed)');
SELECT t_say(t_cur(63032), 'name', 'Nederwaard mill No. 1 (placed)'), t_say(t_cur(63032), 'location', pt(4.6390, 51.8840)),
       t_say(t_cur(63033), 'name', 'Nederwaard mill No. 8 (placed)'), t_say(t_cur(63033), 'location', pt(4.6640, 51.8720)),
       t_say(t_cur(63034), 'name', 'Overwaard mill No. 1 (placed)'), t_say(t_cur(63034), 'location', pt(4.6420, 51.8820)),
       t_say(t_cur(63035), 'name', 'Overwaard mill No. 8 (placed)'), t_say(t_cur(63035), 'location', pt(4.6600, 51.8700));
SELECT settle_now();
SELECT t_say(t_cur(63032), 'part_of', '63030', skey => 'site', rl => 'component'), t_say(t_cur(63033), 'part_of', '63030', skey => 'site', rl => 'component'),
       t_say(t_cur(63034), 'part_of', '63031', skey => 'site', rl => 'component'), t_say(t_cur(63035), 'part_of', '63031', skey => 'site', rl => 'component');
SELECT settle_now();
SELECT string_agg(id || ':' || is_serial, ',' ORDER BY id) AS placed_kd_serial FROM places WHERE id IN (63030, 63031) \gset
SELECT t_cur(63030) AS placed_kd_cur \gset
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', 63030, 63031, 'similar', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS placed_kd_q1 \gset
WITH m AS (UPDATE identifiers SET place_id = 63030 WHERE place_id = 63031 RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) SELECT id, 63031, 63030, 'merge', :placed_kd_q1, 1 FROM m;
UPDATE places SET merged_into_id = 63030 WHERE id = 63031;
SET CONSTRAINTS places_merge_guard, identifiers_guard IMMEDIATE;
SELECT settle_now();
SELECT t_say(:placed_kd_cur, 'location', pt(4.6510, 51.8780)), t_say(:placed_kd_cur, 'outline', ST_AsText(box(4.630, 51.866, 4.672, 51.888))),
       t_say(:placed_kd_cur, 'shape', 'area');
SELECT t_say(t_cur(63036), 'name', 'Kinderdijk mill network (placed)'), t_say(t_cur(63036), 'location', pt(4.6400, 51.8835));
SELECT settle_now();
SELECT string_agg(id || ':' || is_serial, ',' ORDER BY id) AS placed_kd_serial2 FROM places WHERE id IN (63030, 63031, 63036) \gset
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', 63030, 63036, 'similar', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS placed_kd_q2 \gset
SET CONSTRAINTS places_merge_guard, identifiers_guard DEFERRED;
WITH m AS (UPDATE identifiers SET place_id = 63036 WHERE place_id = 63030 RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) SELECT id, 63030, 63036, 'merge', :placed_kd_q2, 1 FROM m;
UPDATE places SET merged_into_id = 63036 WHERE id = 63030;
SELECT t_try('SET CONSTRAINTS places_merge_guard, identifiers_guard IMMEDIATE') AS placed_kd_commit \gset
SELECT expect('entities-247 two serial places of the site folded together; the site, drawn an area, folds into a third place, and the earlier fold follows it there: the folded place, settled, is no serial object',
  :'placed_kd_serial' || ' > ' || :'placed_kd_serial2' || ' > ' || :'placed_kd_commit'
  || '/' || (SELECT string_agg(id || ':' || merged_into_id, ',' ORDER BY id) FROM places WHERE id IN (63030, 63031)),
  '63030:true,63031:true > 63030:false,63031:false,63036:false > ok/63030:63036,63031:63036');
ROLLBACK;

SELECT expect('entities-248 a place and a work keep no settled_at, a stamp no reader read',
  (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN ('places', 'works') AND column_name = 'settled_at')::text, '0');
-- A fold is one step from a standing place: of the Churches of Chiloé, a further record (75011) is not folded
-- into a record (75012) already folded into the site (75010), though a curator said the two are the same
BEGIN;
INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (75010), (75011), (75012);
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', 75010, 75012, 'similar', 'curator', 1, 'same', 1, now(), now()),
       ('pair', 75011, 75012, 'similar', 'curator', 1, 'same', 1, now(), now());
UPDATE places SET merged_into_id = 75010 WHERE id = 75012;
SET CONSTRAINTS places_merge_guard IMMEDIATE;
SET LOCAL ROLE tyr_app;
SELECT expect_error('entities-701 a further record of the Churches of Chiloé is not folded into the record folded into the site, one folded itself: a fold is one step from a standing place',
  'UPDATE places SET merged_into_id = 75012 WHERE id = 75011', '23514');
RESET ROLE;
ROLLBACK;

-- A site's referring row of an item gives way only to the row a merge brought to the site: the Khajuraho Group of
-- Monuments (75020) refers to the item of the temples (fixture item), which Archaeology's place of them (75021) holds
-- as its own. A merge took that row to the Western Group (75022) and a separation brought it back: the merge did not
-- bring the id to the site, so the site's row is not deleted on it
BEGIN;
INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (75020), (75021), (75022);
INSERT INTO identifiers (scheme, value, role, place_id) VALUES ('wikidata', 'Q75000020', 'refers', 75020);
INSERT INTO identifiers (scheme, value, place_id) VALUES ('wikidata', 'Q75000020', 75021);
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', 75021, 75022, 'item', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS ent_kh_q \gset
DELETE FROM identifiers WHERE place_id = 75020 AND scheme = 'wikidata' AND value = 'Q75000020';
WITH m AS (UPDATE identifiers SET place_id = 75022 WHERE place_id = 75021 RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) SELECT id, 75021, 75022, 'merge', :ent_kh_q, 1 FROM m;
WITH m AS (UPDATE identifiers SET place_id = 75020 WHERE place_id = 75022 RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, moved_by) SELECT id, 75022, 75020, 'separation', 1 FROM m;
SELECT expect_error('entities-702 the site''s row of the item is deleted only where a merge brings the same id to the site: one a merge took elsewhere and a separation brought back is no merge to the site',
  'SET CONSTRAINTS identifiers_delete_guard IMMEDIATE', '23514');
ROLLBACK;
SELECT expect('entities-703 the part leaves nothing behind',
  (SELECT count(*) FROM places WHERE id BETWEEN 75010 AND 75022) || '/' || (SELECT count(*) FROM identifiers WHERE value = 'Q75000020') || '/' || (SELECT count(*) FROM questions WHERE place_id BETWEEN 75010 AND 75022), '0/0/0');
