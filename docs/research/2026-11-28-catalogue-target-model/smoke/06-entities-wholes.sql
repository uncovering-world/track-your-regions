-- smoke/06-entities-wholes.sql: Entities (model.sql § 7), wholes and parts: a whole, its parts and their shapes, the
-- history and the caches' one writer, what lies within what, a component's list line, and the notes a run keeps.
-- It runs under the provider's mirror, before the canon's first release. Its cases that read the canon's releases are
-- in smoke/18-entities.sql.
-- It holds ADR-0102, ADR-0143, ADR-0218, ADR-0225.
-- Cases entities-114 to entities-184.
-- It needs from earlier files:
--   smoke/02-time.sql: the helper d_try; the variable :d_twr
--   smoke/05-registers.sql: the variable :d_cave
--   smoke/06-entities-facts.sql: the variables :k_chu_rec, :k_dish
-- and smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- ---------------------------------------------------------------- wholes, parts and shapes (ADR-0218)
-- a site whose component is a canal with its own lock stations (fixture whc 7102, items and line, the Rideau Canal's
-- case) (ADR-0218 d2). The site counts the canal as one of its N, and the lock stations count in the canal, not above
-- it. The stations' "part of" names a canal with no part yet, so holds them and a curator accepts both
BEGIN;
SELECT t_place() AS k_w \gset
SELECT t_say(t_record(1, '7102', :k_w), 'name', 'A site whose component is a canal (fixture)');
SELECT t_place() AS k_c \gset
SELECT t_say(t_record(10, '7102-001#1', :k_c), 'part_of', :'k_w', skey => '7102', rl => 'component');
SELECT t_record(12, 'Q' || (7100000 + 33), :k_c) AS k_c_rec \gset
SELECT t_say(:k_c_rec, 'name', 'A canal (fixture)');
SELECT t_say(:k_c_rec, 'line', 'LINESTRING(-75.70 45.42, -76.10 44.90, -76.48 44.23)');
SELECT t_place() AS k_l1 \gset
SELECT t_record(12, 'Q' || (7100000 + 34), :k_l1) AS k_l1_rec \gset
SELECT t_say(:k_l1_rec, 'location', pt(-75.70, 45.42));
SELECT t_say(:k_l1_rec, 'part_of', :'k_c', skey => 'p361', rl => 'component') AS k_l1_v \gset
SELECT t_place() AS k_l2 \gset
SELECT t_record(12, 'Q' || (7100000 + 35), :k_l2) AS k_l2_rec \gset
SELECT t_say(:k_l2_rec, 'location', pt(-76.10, 44.90));
SELECT t_say(:k_l2_rec, 'part_of', :'k_c', skey => 'p361', rl => 'component') AS k_l2_v \gset
COMMIT;
SELECT t_answer(:k_l1_v, 'accepted');
SELECT t_answer(:k_l2_v, 'accepted');
SELECT expect('entities-114 the site counts the canal as one of its parts, and the canal counts its two lock stations', (SELECT string_agg(CASE WHEN leaf_id = :k_c THEN 'canal' ELSE 'other' END, ',') FROM whole_leaves WHERE whole_id = :k_w) || '/' || (SELECT count(*) FROM whole_leaves WHERE whole_id = :k_c), 'canal/2');
-- a station named a feature of the canal adds nothing to its count
SELECT t_place() AS k_l3 \gset
SELECT t_say(t_record(12, 'Q' || (7100000 + 36), :k_l3), 'part_of', :'k_c', skey => 'p361', rl => 'feature') AS k_l3_v \gset
SELECT t_answer(:k_l3_v, 'accepted');
SELECT expect('entities-115 a feature of the canal is not one of its parts', (SELECT count(*) FROM whole_leaves WHERE whole_id = :k_c)::text, '2');

-- the Canal du Midi (whc 770, fixture line)
BEGIN;
SELECT t_place() AS k_midi \gset
SELECT t_record(1, '770', :k_midi) AS k_midi_rec \gset
SELECT t_say(:k_midi_rec, 'name', 'Canal du Midi');
SELECT t_say(:k_midi_rec, 'line', 'LINESTRING(1.44 43.61, 2.35 43.21, 3.21 43.34, 3.70 43.40)');
SELECT t_say(:k_midi_rec, 'listed', NULL, 1, '1996');
COMMIT;
-- a section of the canal (fixture item) names a canal with no part yet: holds it, and a curator accepts it
SELECT t_place() AS k_sect \gset
SELECT t_say(t_record(12, 'Q' || (7100000 + 37), :k_sect), 'part_of', :'k_midi', skey => 'p361', rl => 'section') AS k_sect_v \gset
SELECT t_answer(:k_sect_v, 'accepted');
SELECT expect('entities-116 a section of the Canal du Midi is stored, and the canal keeps its line and is no whole by it', (SELECT status FROM claim_versions WHERE id = :k_sect_v) || '/' || (SELECT (line IS NOT NULL)::text || '/' || has_parts FROM places WHERE id = :k_midi), 'accepted/true/false');
-- the Fonserannes locks, a Bridges & engineering record (gated; fixture item), arrive as a component of the canal:
-- the curator's answer to the arrival is the answer to its part_of
BEGIN;
SELECT t_place() AS k_locks \gset
SELECT t_run(8) AS k_br_run \gset
SELECT t_record(8, 'Q' || (7100000 + 38), :k_locks) AS k_locks_rec \gset
SELECT t_say(:k_locks_rec, 'name', 'Fonserannes Locks');
SELECT t_say(:k_locks_rec, 'location', pt(3.1997, 43.3306));
SELECT t_say(:k_locks_rec, 'admission', 'admitted', 8, rsn => 'admitted-by-readers');
SELECT t_say(:k_locks_rec, 'part_of', :'k_midi', skey => 'p361', rl => 'component');
COMMIT;
SELECT t_arrive(:k_locks_rec, 'accepted');
SELECT expect('entities-117 with the locks as its part the canal is still a line with a pin, and counts one', (SELECT shape || '/' || (location IS NOT NULL) FROM places WHERE id = :k_midi) || '/' || (SELECT count(*) FROM whole_leaves WHERE whole_id = :k_midi), 'line/true/1');
SELECT expect_error('entities-118 "part" is no role of a part', format('SELECT t_say(%s, %L, %L, rl => %L, skey => %L)', :k_locks_rec, 'part_of', :k_midi, 'part', 'x'), '23514');

-- a serial site with a stated point and outline and two component lines (fixture whc 7103, the Seville case): a serial
-- site is a series, with no pin, and its components do not lie within it by their points
BEGIN;
SELECT t_place() AS k_sev \gset
SELECT t_record(1, '7103', :k_sev) AS k_sev_rec \gset
SELECT t_say(:k_sev_rec, 'name', 'A serial site with an outline (fixture)');
SELECT t_say(:k_sev_rec, 'location', pt(-5.9926, 37.3858));
SELECT t_say(:k_sev_rec, 'outline', ST_AsText(box(-5.996, 37.381, -5.989, 37.388)));
SELECT t_say(:k_sev_rec, 'listed', NULL, 1, '1987');
SELECT t_place() AS k_sev1 \gset
SELECT t_record(10, '7103-001#1', :k_sev1) AS k_sev1_rec \gset
SELECT t_say(:k_sev1_rec, 'part_of', :'k_sev', skey => '7103', rl => 'component');
SELECT t_say(:k_sev1_rec, 'location', pt(-5.9931, 37.3858));
SELECT t_place() AS k_sev2 \gset
SELECT t_record(10, '7103-002#1', :k_sev2) AS k_sev2_rec \gset
SELECT t_say(:k_sev2_rec, 'part_of', :'k_sev', skey => '7103', rl => 'component');
SELECT t_say(:k_sev2_rec, 'location', pt(-5.9915, 37.3831));
COMMIT;
SELECT expect('entities-119 the serial site has no pin, and its components are no places inside it', (SELECT shape || '/' || coalesce(ST_AsText(location), 'no pin') FROM places WHERE id = :k_sev) || '/' || (SELECT count(*) FROM lies_within WHERE outer_id = :k_sev), 'none/no pin/0');

-- a serial site whose only component left the list in 2010 (fixture whc 7106 and lines) stays a series: it gets no dot
-- back
BEGIN;
SELECT t_place() AS k_ser \gset
SELECT t_record(1, '7106', :k_ser) AS k_ser_rec \gset
SELECT t_say(:k_ser_rec, 'name', 'A serial site whose only component left (fixture)');
SELECT t_say(:k_ser_rec, 'location', pt(-16.0, 14.5));
SELECT t_say(:k_ser_rec, 'listed', NULL, 1, '2000');
SELECT t_place() AS k_ser1 \gset
SELECT t_record(10, '7106-001#1', :k_ser1) AS k_ser1_rec \gset
SELECT t_say(:k_ser1_rec, 'name', 'Its one component (fixture)');
SELECT t_say(:k_ser1_rec, 'location', pt(-16.1, 14.6));
SELECT t_say(:k_ser1_rec, 'part_of', :'k_ser', vfrom => '2000', vuntil => '2010', rl => 'component', skey => '7106');
COMMIT;
SELECT expect('entities-120 the series keeps no dot after its last component left', (SELECT shape || '/' || coalesce(ST_AsText(location), 'no pin') FROM places WHERE id = :k_ser), 'none/no pin');

-- a canal with UNESCO's outline and OpenStreetMap's line (fixture whc 7104 and OSM relation); each geometry keeps its
-- own owner, so the line can carry its ODbL credit
BEGIN;
SELECT t_place() AS k_c2 \gset
SELECT t_record(1, '7104', :k_c2) AS k_c2_rec \gset
SELECT t_say(:k_c2_rec, 'name', 'A canal with an outline and a line (fixture)');
SELECT t_say(:k_c2_rec, 'outline', ST_AsText(box(1.4, 43.2, 3.8, 43.7)));
SELECT t_record(13, 'relation/7100041', :k_c2) AS k_c2_osm \gset
SELECT t_say(:k_c2_osm, 'line', 'LINESTRING(1.44 43.61, 2.35 43.21, 3.21 43.34, 3.70 43.40)');
COMMIT;
SELECT t_arrive(:k_c2_osm, 'accepted');
SELECT expect('entities-121 the outline is UNESCO''s, and the line is held too', (SELECT extent_source || '/' || (line IS NOT NULL) FROM places WHERE id = :k_c2), '1/true');
-- places has one extent_source, the outline's; the OpenStreetMap line has no owner in the cache
SELECT expect('entities-122 the line is OpenStreetMap''s', (SELECT line_source FROM places WHERE id = :k_c2)::text, '13');

-- the Perseus with the Head of Medusa, refused by Public art as a place of its own (fixture item), is handed over by a
-- curator's answer as a work held in the Loggia dei Lanzi (ADR-0102)
BEGIN;
SELECT t_place() AS k_perseus \gset
SELECT t_record(3, 'Q' || (7100000 + 42), :k_perseus) AS k_perseus_rec \gset
SELECT t_say(:k_perseus_rec, 'name', 'Perseus with the Head of Medusa');
SELECT t_place() AS k_loggia \gset
SELECT t_say(t_cur(:k_loggia), 'name', 'Loggia dei Lanzi');
SELECT t_work() AS k_perseus_w \gset
COMMIT;
SELECT t_arrive(:k_perseus_rec, 'refused');
-- identifier_moves_one_kind and identifier_moves_two_subjects let in a move from a place to a work only as a hand-over
INSERT INTO identifier_moves (identifier_id, from_place_id, to_work_id, cause, moved_by) SELECT id, :k_perseus, :k_perseus_w, 'hand_over', 1 FROM identifiers WHERE scheme = 'wikidata' AND value = 'Q' || (7100000 + 42) RETURNING id AS k_move \gset
SELECT expect('entities-123 the hand-over is kept as a move from the place to the work, for undo', (SELECT cause || '/' || (from_place_id = :k_perseus AND to_work_id = :k_perseus_w) FROM identifier_moves WHERE id = :k_move), 'hand_over/true');
-- the record follows its identifier to the work, with its statements; the place keeps nothing of it (hand_over_follow)
SELECT expect('entities-124 handed over: the record, its statements and its identifier are the work''s',
  (SELECT (work_id = :k_perseus_w AND place_id IS NULL)::text FROM records WHERE id = :k_perseus_rec) || '/'
  || (SELECT count(*) FILTER (WHERE work_id = :k_perseus_w AND place_id IS NULL) || ' of ' || count(*) FROM claims WHERE record_id = :k_perseus_rec) || '/'
  || (SELECT (work_id = :k_perseus_w AND place_id IS NULL)::text FROM identifiers WHERE scheme = 'wikidata' AND value = 'Q' || (7100000 + 42)) || '/'
  || (SELECT count(*) FROM records WHERE place_id = :k_perseus), 'true/1 of 1/true/0');
UPDATE identifier_moves SET undone_at = now(), undone_by = 1 WHERE id = :k_move;
SELECT expect('entities-125 undone: the record, its statements and its identifier are the place''s again',
  (SELECT (place_id = :k_perseus AND work_id IS NULL)::text FROM records WHERE id = :k_perseus_rec) || '/'
  || (SELECT count(*) FILTER (WHERE place_id = :k_perseus AND work_id IS NULL) || ' of ' || count(*) FROM claims WHERE record_id = :k_perseus_rec) || '/'
  || (SELECT (place_id = :k_perseus AND work_id IS NULL)::text FROM identifiers WHERE scheme = 'wikidata' AND value = 'Q' || (7100000 + 42)), 'true/1 of 1/true');

-- ---------------------------------------------------------------- history and the caches' one writer
-- a record that holds statements is history
SELECT expect_error('entities-126 a record with statements is not deleted', format('DELETE FROM records WHERE id = %s', :k_chu_rec), '23503');
-- the application's role writes no cache, and cannot turn the triggers off
SET ROLE tyr_app;
SELECT expect_error('entities-127 a cache written by the application is refused', format('UPDATE places SET name = %L WHERE id = %s', 'forged', :k_dish), '42501');
RESET ROLE;
SELECT expect('entities-128 the dish keeps its source''s name', (SELECT name FROM places WHERE id = :k_dish), 'Thieboudienne');

-- ---------------------------------------------------------------- shape is stated, and a whole keeps it
-- the Canal du Midi is a line with a pin, Toulouse to the Etang de Thau (ADR-0218); the Fonserannes locks at Beziers
-- state they are part of it (Wikidata statements, fixture item, fixture line)
BEGIN;
SELECT t_place() AS j_cdm \gset
SELECT t_record(1, '7201', :j_cdm) AS j_cdm_rec \gset
SELECT t_say(:j_cdm_rec, 'name', 'Canal du Midi');
SELECT t_say(:j_cdm_rec, 'location', pt(1.4437, 43.6047));
SELECT t_say(:j_cdm_rec, 'line', 'MULTILINESTRING((1.44 43.60, 1.95 43.32, 2.35 43.21, 3.22 43.35, 3.62 43.33))');
SELECT t_say(:j_cdm_rec, 'listed', NULL, 1, '1996');
COMMIT;
SELECT expect('entities-129 before any part, the canal has its pin and its line', (SELECT has_parts || '/' || (location IS NOT NULL) || '/' || (line IS NOT NULL) FROM places WHERE id = :j_cdm), 'false/true/true');
BEGIN;
SELECT t_place() AS j_lock \gset
SELECT t_record(12, 'Q7200003', :j_lock) AS j_lock_rec \gset
SELECT t_say(:j_lock_rec, 'name', 'Fonserannes Lock');
SELECT t_say(:j_lock_rec, 'location', pt(3.1997, 43.3306));
SELECT t_say(:j_lock_rec, 'part_of', :j_cdm::text, skey => 'Q7200003$fixture-p361', rl => 'member') AS j_lock_v \gset
COMMIT;
SELECT expect('entities-130 the canal has no part yet, so Wikidata''s "part of" waits for a curator', (SELECT status FROM claim_versions WHERE id = :j_lock_v) || '/' || (SELECT ask FROM queue WHERE version_id = :j_lock_v), 'proposed/proposal');
SELECT t_answer(:j_lock_v, 'accepted');
SELECT expect('entities-131 with its locks a part, the canal is a whole that keeps its line and its pin', (SELECT has_parts || '/' || (location IS NOT NULL) || '/' || (line IS NOT NULL) FROM places WHERE id = :j_cdm), 'true/true/true');
-- a curator states the canal's shape, a line, and its pin
SELECT t_say(t_cur(:j_cdm), 'shape', 'line');
SELECT expect('entities-132 the stated shape is the canal''s, and it keeps its parts', (SELECT shape || '/' || has_parts FROM places WHERE id = :j_cdm), 'line/true');
SELECT t_say(t_cur(:j_cdm), 'location', pt(1.45, 43.60));
-- a line that holds its own line is pinned on it, a curator's point included (ADR-0218 d5: "is emptied, and the pin
-- stands on the line", no curator moves the pin); the curator's point stays the shown coordinate
SELECT expect('entities-133 a curator''s point is kept as the canal''s coordinate, and the pin stands on its line', (SELECT ST_AsText(value_geom) FROM shown_claims WHERE place_id = :j_cdm AND field = 'location') || '/' || (SELECT ST_DWithin(location, line, 1e-9) FROM places WHERE id = :j_cdm), 'POINT(1.45 43.6)/true');
-- a serial site whose component is a line with three parts of its own counts that component once (a Rideau-like site:
-- the canal from Ottawa to Kingston, and Fort Henry, fixture references and line) (ADR-0218 d2)
BEGIN;
SELECT t_place() AS j_site \gset
SELECT t_record(1, '7202', :j_site) AS j_site_rec \gset
SELECT t_say(:j_site_rec, 'name', 'Rideau-like serial site (fixture)');
SELECT t_place() AS j_comp1 \gset
SELECT t_place() AS j_comp2 \gset
SELECT t_say(t_record(10, '7202-001#1', :j_comp1), 'part_of', :j_site::text, skey => '7202', rl => 'component');
SELECT t_say(t_record(10, '7202-002#1', :j_comp2), 'part_of', :j_site::text, skey => '7202', rl => 'component');
SELECT t_say(t_record(10, '7202-001#1'), 'name', 'The canal, Ottawa to Kingston (fixture component)');
SELECT t_say(t_record(10, '7202-001#1'), 'line', 'MULTILINESTRING((-75.70 45.42, -76.00 44.90, -76.48 44.23))');
SELECT t_say(t_record(10, '7202-001#1'), 'location', pt(-75.70, 45.42));
SELECT t_say(t_record(10, '7202-002#1'), 'name', 'Fort Henry (fixture component)');
SELECT t_say(t_record(10, '7202-002#1'), 'location', pt(-76.46, 44.23));
SELECT t_place() AS j_ls1 \gset
SELECT t_place() AS j_ls2 \gset
SELECT t_place() AS j_ls3 \gset
SELECT t_say(t_cur(:j_ls1), 'part_of', :j_comp1::text, skey => 'lockstation', rl => 'member');
SELECT t_say(t_cur(:j_ls2), 'part_of', :j_comp1::text, skey => 'lockstation', rl => 'member');
SELECT t_say(t_cur(:j_ls3), 'part_of', :j_comp1::text, skey => 'lockstation', rl => 'member');
COMMIT;
SELECT expect('entities-134 the site counts two: its line component once, not the component''s three lockstations', (SELECT count(*) || '/' || bool_or(leaf_id = :j_comp1) FROM whole_leaves WHERE whole_id = :j_site), '2/true');
SELECT expect('entities-135 and the line component counts its own three', (SELECT count(*)::text FROM whole_leaves WHERE whole_id = :j_comp1), '3');

-- ---------------------------------------------------------------- what lies within what keeps its guards
-- Museum Island's outline (OpenStreetMap, gated, fixture relation) and the museums on it. A part is not also "within";
-- a museum not stated a part is; two equal outlines are one question; nothing lies within a place its kind refused
BEGIN;
SELECT t_place() AS j_mi \gset
SELECT t_record(13, 'relation/7200001', :j_mi) AS j_mi_osm \gset
SELECT t_say(:j_mi_osm, 'outline', 'MULTIPOLYGON(((13.390 52.516, 13.402 52.516, 13.402 52.524, 13.390 52.524, 13.390 52.516)))');
SELECT t_record(1, '7209', :j_mi) AS j_mi_unesco \gset
SELECT t_say(:j_mi_unesco, 'name', 'Museumsinsel (Museum Island), Berlin');
SELECT t_say(:j_mi_unesco, 'listed', NULL, 1, '1999');
SELECT t_place() AS j_neues \gset
SELECT t_record(2, 'Q7200004', :j_neues) AS j_neues_rec \gset
SELECT t_say(:j_neues_rec, 'name', 'Neues Museum');
SELECT t_say(:j_neues_rec, 'location', pt(13.3977, 52.5200));
SELECT t_place() AS j_pergamon \gset
SELECT t_record(2, 'Q7200005', :j_pergamon) AS j_pergamon_rec \gset
SELECT t_say(:j_pergamon_rec, 'name', 'Pergamonmuseum');
SELECT t_say(:j_pergamon_rec, 'location', pt(13.3966, 52.5212));
COMMIT;
BEGIN;
SELECT t_arrive(:j_mi_osm, 'accepted');
SELECT t_arrive(:j_neues_rec, 'accepted');
SELECT t_arrive(:j_pergamon_rec, 'accepted');
COMMIT;
SELECT t_say(t_cur(:j_neues), 'part_of', :j_mi::text, skey => 'museum-island', rl => 'member');
SELECT expect('entities-136 the Neues Museum is a part of Museum Island, and so not also within it', (SELECT EXISTS (SELECT 1 FROM whole_leaves WHERE whole_id = :j_mi AND leaf_id = :j_neues)) || '/' || (SELECT EXISTS (SELECT 1 FROM lies_within WHERE inner_id = :j_neues AND outer_id = :j_mi)), 'true/false');
SELECT expect('entities-137 the Pergamonmuseum, not stated a part yet, lies within it by its point', (SELECT basis FROM lies_within WHERE inner_id = :j_pergamon AND outer_id = :j_mi), 'point');
-- Hadrian's Villa from the World Heritage list and from Archaeology, two records of one place no pass has paired:
-- one outline (fixture outline)
BEGIN;
SELECT t_place() AS j_villa_a \gset
SELECT t_record(1, '7215', :j_villa_a) AS j_villa_a_rec \gset
SELECT t_say(:j_villa_a_rec, 'name', 'Villa Adriana (Tivoli)');
SELECT t_say(:j_villa_a_rec, 'outline', 'MULTIPOLYGON(((12.770 41.936, 12.780 41.936, 12.780 41.945, 12.770 41.945, 12.770 41.936)))');
SELECT t_say(:j_villa_a_rec, 'listed', NULL, 1, '1999');
SELECT t_place() AS j_villa_b \gset
SELECT t_record(5, 'Q7200006', :j_villa_b) AS j_villa_b_rec \gset
SELECT t_say(:j_villa_b_rec, 'name', 'Hadrian''s Villa');
SELECT t_say(:j_villa_b_rec, 'outline', 'MULTIPOLYGON(((12.770 41.936, 12.780 41.936, 12.780 41.945, 12.770 41.945, 12.770 41.936)))');
COMMIT;
SELECT t_arrive(:j_villa_b_rec, 'accepted');
SELECT expect('entities-138 two equal outlines are one row of lies_within, of basis mutual', (SELECT count(*) || '/' || min(basis) FROM lies_within WHERE (inner_id, outer_id) IN ((:j_villa_a, :j_villa_b), (:j_villa_b, :j_villa_a))), '1/mutual');
SELECT expect('entities-139 and the queue asks it once, as an identity question', (SELECT count(*)::text FROM queue WHERE ask = 'mutual' AND (place_id, other_place_id) IN ((:j_villa_a, :j_villa_b), (:j_villa_b, :j_villa_a))), '1');
-- a gallery quarter Art Museums refuses, and a point inside it (fixture outline, point and items)
BEGIN;
SELECT t_place() AS j_refo \gset
SELECT t_record(2, 'Q7200007', :j_refo) AS j_refo_rec \gset
SELECT t_say(:j_refo_rec, 'name', 'A gallery quarter Art Museums refuses (fixture)');
SELECT t_say(:j_refo_rec, 'outline', 'MULTIPOLYGON(((2.000 48.000, 2.010 48.000, 2.010 48.010, 2.000 48.010, 2.000 48.000)))');
SELECT t_say(:j_refo_rec, 'admission', 'refused', 2, rsn => 'below-the-line');
SELECT t_place() AS j_inr \gset
SELECT t_record(2, 'Q7200008', :j_inr) AS j_inr_rec \gset
SELECT t_say(:j_inr_rec, 'location', pt(2.005, 48.005));
COMMIT;
BEGIN;
SELECT t_arrive(:j_refo_rec, 'accepted');
SELECT t_arrive(:j_inr_rec, 'accepted');
COMMIT;
SELECT expect('entities-140 nothing lies within a place its kind refused', (SELECT state FROM memberships WHERE place_id = :j_refo AND kind_id = 2) || '/' || (SELECT EXISTS (SELECT 1 FROM lies_within WHERE inner_id = :j_inr AND outer_id = :j_refo)), 'refused/false');

-- ---------------------------------------------------------------- a component's list line, as the list writes it
-- the reference shapes today's SOURCE_ID_SHAPES admits (fixture references in the shapes of 823-001B, 1142-01bis,
-- 540-003a 1 and a bare 775)
SELECT expect('entities-141 a reference with a letter, a bis, a sub-number and a bare site are all list lines', t_try($$INSERT INTO identifiers (scheme, value, place_id) SELECT 'whc_line', v, t_place() FROM unnest(ARRAY['7210-001B#1', '7211-01bis#1', '7212-003a 1#1', '7213#1']) v$$), 'ok');
SELECT t_say(t_record(10, '7210-001B#1'), 'component_ref', '7210-001B') AS j_v2 \gset
SELECT expect('entities-142 and the part keeps its reference as the list wrote it', (SELECT status FROM claim_versions WHERE id = NULLIF(:'j_v2', '')::int), 'accepted');
-- the list's ordinal is the list line's own, after its "#", and no field
SELECT t_say(t_record(10, '7214-001#1', t_place()), 'name', 'First line of a component (fixture)');
SELECT t_say(t_record(10, '7214-001#2', t_place()), 'name', 'Second line of the same component (fixture)');
SELECT expect('entities-143 two lines of one reference are told apart by their ordinal, and list_ordinal holds a list''s own number', (SELECT string_agg(split_part(value, '#', 2), ',' ORDER BY value) FROM identifiers WHERE scheme = 'whc_line' AND value LIKE '7214-001#%') || '/' || (SELECT count(*) FROM fields WHERE name ~ 'ordinal'), '1,2/1');

-- ---------------------------------------------------------------- two coordinates of one item
-- Ancient Messene's Wikidata item has two normal-rank coordinates (fixture statements); the run's batch commits whole,
-- and the record asks which coordinate is right
BEGIN;
SELECT t_place() AS j_mes \gset
SELECT t_record(5, 'Q7200019', :j_mes) AS j_mes_rec \gset
SELECT t_say(:j_mes_rec, 'name', 'Ancient Messene');
SELECT t_say(:j_mes_rec, 'location', pt(21.9196, 37.1753), skey => 'Q7200019$guid-a');
SELECT t_say(:j_mes_rec, 'location', pt(21.9220, 37.1770), skey => 'Q7200019$guid-b');
SELECT t_place() AS j_mes_other \gset
SELECT t_record(5, 'Q7200020', :j_mes_other) AS j_mes_other_rec \gset
SELECT t_say(:j_mes_other_rec, 'name', 'Another site read in the same run (fixture)');
COMMIT;
SELECT expect('entities-144 both records of the run committed', (SELECT count(*)::text FROM records WHERE id IN (:j_mes_rec, :j_mes_other_rec)), '2');
SELECT t_arrive(:j_mes_rec, 'accepted');
SELECT expect('entities-145 accepted, the record asks which of its two coordinates is right', (SELECT count(*)::text FROM queue WHERE ask = 'overlap' AND record_id = :j_mes_rec), '1');
-- the same on an ungated record (Wikidata statements, fixture item and statements)
BEGIN;
SELECT t_place() AS j_mes2 \gset
SELECT t_record(12, 'Q7200021', :j_mes2) AS j_mes2_rec \gset
SELECT t_say(:j_mes2_rec, 'name', 'Ancient Messene (a second copy, fixture)');
SELECT t_say(:j_mes2_rec, 'location', pt(21.9196, 37.1753), skey => 'Q7200021$guid-a');
SELECT t_say(:j_mes2_rec, 'location', pt(21.9220, 37.1770), skey => 'Q7200021$guid-b');
COMMIT;
SELECT expect('entities-146 one coordinate shows, and the overlap is asked', (SELECT ST_AsText(location) FROM places WHERE id = :j_mes2) || '/' || (SELECT count(*) FROM queue WHERE ask = 'overlap' AND record_id = :j_mes2_rec), 'POINT(21.922 37.177)/1');

-- ---------------------------------------------------------------- parts
-- Housesteads states "part of" Hadrian's Wall (fixture), a whole whose part a curator confirmed: a claim, no question
BEGIN;
SELECT t_place() AS d_hw2 \gset
SELECT t_say(t_cur(:d_hw2), 'name', 'Hadrian''s Wall (fixture whole)');
SELECT t_place() AS d_mc \gset
SELECT t_say(t_cur(:d_mc), 'location', pt(-2.30, 55.00));
SELECT t_say(t_cur(:d_mc), 'part_of', :d_hw2::text, skey => 'w', rl => 'component');
COMMIT;
BEGIN;
SELECT t_place() AS d_house \gset
SELECT t_record(5, 'Q444000031', :d_house) AS d_house_rec \gset
SELECT t_say(:d_house_rec, 'name', 'Housesteads Roman Fort');
SELECT t_say(:d_house_rec, 'location', pt(-2.3310, 55.0130));
COMMIT;
SELECT t_arrive(:d_house_rec, 'accepted');
SELECT t_say(:d_house_rec, 'part_of', :d_hw2::text, skey => 'p361', rl => 'component') AS d_house_v \gset
SELECT expect('entities-147 a gated source''s part of a confirmed whole passes, and counts', (SELECT status FROM claim_versions WHERE id = :d_house_v) || '/' || (SELECT count(*) FROM whole_leaves WHERE whole_id = :d_hw2), 'accepted/2');

-- ---------------------------------------------------------------- today's references
INSERT INTO identifiers (scheme, value, place_id) SELECT 'whc_line', v, :d_cave FROM unnest(ARRAY['824-001B#1', '541-003a 1#1', '776#1', '1143-01bis#1']) v;
SELECT expect('entities-148 824-001B, 541-003a 1, a bare 776 and 1143-01bis are references', (SELECT count(*)::text FROM identifiers WHERE scheme = 'whc_line' AND place_id = :d_cave), '4');

-- ---------------------------------------------------------------- events, tags, badges
BEGIN;
SELECT t_place() AS d_gion \gset
SELECT t_place() AS d_yasaka \gset
SELECT t_say(t_cur(:d_yasaka), 'name', 'Yasaka Shrine');
SELECT t_say(t_cur(:d_gion), 'name', 'Gion Matsuri');
SELECT t_say(t_record(12, 'Q444000047', :d_gion), 'held_at', :d_yasaka::text, skey => 'y') AS d_gion_held \gset
COMMIT;
SELECT expect('entities-149 the Gion Matsuri is held at Yasaka Shrine', (SELECT status FROM claim_versions WHERE id = :d_gion_held), 'accepted');
BEGIN;
SELECT t_place() AS d_br \gset
SELECT t_record(13, 'way/444000038', :d_br) AS d_br_rec \gset
SELECT t_say(:d_br_rec, 'line', 'LINESTRING(2.31 48.81, 2.39 48.89)');
COMMIT;
SELECT t_arrive(:d_br_rec, 'accepted');
SELECT t_say(:d_br_rec, 'osm_tag', 'man_made=bridge', skey => 'man_made=bridge') AS d_tag \gset
SELECT expect('entities-150 an OpenStreetMap tag is a claim of its record', (SELECT status FROM claim_versions WHERE id = :d_tag), 'accepted');
SELECT expect('entities-151 no membership carries an iconic mark; a kind says its verb and whether its tick paints',
  (SELECT count(*) FROM information_schema.columns WHERE table_name = 'memberships' AND column_name = 'is_iconic')
  || '/' || (SELECT count(*) FROM information_schema.columns WHERE table_name = 'kinds' AND column_name IN ('verb', 'tick_paints')), '0/2');

-- ---------------------------------------------------------------- shapes
-- Museum Island (fixture outline) keeps its outline, its pin and its five museums' count as parts arrive
BEGIN;
SELECT t_place() AS d_mi \gset
SELECT t_say(t_record(1, '9992', :d_mi), 'name', 'Museum Island');
SELECT t_say(t_record(1, '9992', :d_mi), 'outline', ST_AsText(ST_MakeEnvelope(13.394, 52.516, 13.402, 52.523, 4326)));
SELECT t_place() AS d_mi1 \gset
SELECT t_say(t_cur(:d_mi1), 'location', pt(13.3966, 52.5212));
SELECT t_say(t_cur(:d_mi1), 'part_of', :d_mi::text, skey => 'mi', rl => 'component');
SELECT t_place() AS d_mi2 \gset
SELECT t_say(t_cur(:d_mi2), 'location', pt(13.3981, 52.5196));
SELECT t_say(t_cur(:d_mi2), 'part_of', :d_mi::text, skey => 'mi', rl => 'component');
COMMIT;
SELECT expect('entities-152 an area with parts keeps its shape and its pin', (SELECT shape || '/' || (location IS NOT NULL)::text FROM places WHERE id = :d_mi) || '/' || (SELECT count(*) FROM whole_leaves WHERE whole_id = :d_mi), 'area/true/2');
-- a series before its first part, and a festival a curator states has no shape: no pin, still listed
BEGIN;
SELECT t_place() AS d_fest \gset
SELECT t_record(12, 'Q444000080', :d_fest) AS d_fest_rec \gset
SELECT t_say(:d_fest_rec, 'name', 'Fixture festival with a coordinate');
SELECT t_say(:d_fest_rec, 'location', pt(12.4964, 41.9028));
COMMIT;
SELECT t_say(t_cur(:d_fest), 'shape', 'none');
SELECT expect('entities-153 a stated shape none holds no pin', (SELECT shape || '/' || (location IS NULL)::text FROM places WHERE id = :d_fest), 'none/true');

-- ---------------------------------------------------------------- more of what the decisions ask
-- the Canal du Midi and its locks; a fixture site whose component it is
BEGIN;
SELECT t_place() AS o_canal \gset
SELECT t_record(12, 'Q444000090', :o_canal) AS o_canal_rec \gset
SELECT t_say(:o_canal_rec, 'name', 'Canal du Midi');
SELECT t_say(:o_canal_rec, 'location', pt(3.2165, 43.3242));
SELECT t_say(:o_canal_rec, 'line', 'LINESTRING(1.4330 43.6110, 2.3500 43.2130, 3.2165 43.3242, 3.5000 43.2700)');
SELECT t_place() AS o_lock1 \gset
SELECT t_say(t_cur(:o_lock1), 'location', pt(3.2165, 43.3242));
SELECT t_say(t_cur(:o_lock1), 'part_of', :o_canal::text, skey => 'c', rl => 'component');
SELECT t_place() AS o_lock2 \gset
SELECT t_say(t_cur(:o_lock2), 'location', pt(3.2300, 43.3290));
SELECT t_say(t_cur(:o_lock2), 'part_of', :o_canal::text, skey => 'c', rl => 'component');
SELECT t_place() AS o_site \gset
SELECT t_say(t_cur(:o_site), 'name', 'Fixture site of canals');
SELECT t_say(t_cur(:o_canal), 'part_of', :o_site::text, skey => 's', rl => 'component');
COMMIT;
SELECT expect('entities-154 the canal keeps its line and its pin; the site counts the canal as one',
  (SELECT shape || '/' || (location IS NOT NULL)::text FROM places WHERE id = :o_canal) || '/' || (SELECT count(*) FROM whole_leaves WHERE whole_id = :o_site), 'line/true/1');
BEGIN;
SELECT t_place() AS o_two \gset
SELECT t_record(1, '9994', :o_two) AS o_two1 \gset
SELECT t_record(13, 'way/444000076', :o_two) AS o_two13 \gset
SELECT t_say(:o_two1, 'name', 'Fixture site with outline and line');
SELECT t_say(:o_two1, 'outline', ST_AsText(ST_MakeEnvelope(2.30, 48.80, 2.40, 48.90, 4326)));
SELECT t_say(:o_two13, 'line', 'LINESTRING(2.31 48.81, 2.39 48.89)');
COMMIT;
SELECT t_arrive(:o_two13, 'accepted');
SELECT expect('entities-155 the outline credits UNESCO, the line OpenStreetMap', (SELECT extent_source || '/' || line_source FROM places WHERE id = :o_two), '1/13');
-- the Perseus, a place's id handed to a work
SELECT t_work() AS o_perseus \gset
SELECT t_place() AS o_col \gset
INSERT INTO identifiers (scheme, value, place_id) VALUES ('wikidata', 'Q444000096', :o_col) RETURNING id AS o_pid \gset
SELECT expect('entities-156 a hand-over between a place and a work, never a merge',
  d_try(format('INSERT INTO identifier_moves (identifier_id, from_place_id, to_work_id, cause, moved_by) VALUES (%s, %s, %s, %L, 1)', :o_pid, :o_col, :o_perseus, 'hand_over'))
  || '/' || d_try(format('INSERT INTO identifier_moves (identifier_id, from_place_id, to_work_id, cause, moved_by) VALUES (%s, %s, %s, %L, 1)', :o_pid, :o_col, :o_perseus, 'merge')), 'ok/refused');
-- a series and its parts written in one commit is a series at once
BEGIN;
SELECT t_place() AS o_w \gset
SELECT t_say(t_cur(:o_w), 'name', 'Fixture series arriving with its parts');
SELECT t_say(t_cur(:o_w), 'location', pt(31.13, 29.98));
SELECT t_place() AS o_a \gset
SELECT t_say(t_cur(:o_a), 'location', pt(31.13, 29.98));
SELECT t_say(t_cur(:o_a), 'part_of', :o_w::text, skey => 'w', rl => 'component');
SELECT t_place() AS o_b \gset
SELECT t_say(t_cur(:o_b), 'location', pt(31.21, 29.87));
SELECT t_say(t_cur(:o_b), 'part_of', :o_w::text, skey => 'w', rl => 'component');
COMMIT;
SELECT expect('entities-157 a series written with its parts in one commit has no pin at once', (SELECT shape || '/' || (location IS NULL)::text FROM places WHERE id = :o_w), 'none/true');
-- a curator's override carries a reason code
SELECT expect('entities-158 an override with no reason is refused', d_try(format('INSERT INTO curation_log (user_id, act, place_id) VALUES (1, %L, %s)', 'stated', :d_twr)), 'refused');

-- What the decisions ask of the model, a case each.
\set ON_ERROR_STOP 1
-- a column a curator says is not part of a square, a point that becomes a component elsewhere, and a twin with the
-- square's outline that no kind offers
BEGIN;
SELECT t_place() AS o_sq \gset
SELECT t_record(4, 'Q444000091', :o_sq) AS o_sq_rec \gset
SELECT t_say(:o_sq_rec, 'name', 'Fixture square');
SELECT t_say(:o_sq_rec, 'outline', ST_AsText(ST_MakeEnvelope(30.30, 59.93, 30.32, 59.94, 4326)));
SELECT t_place() AS o_twin \gset
SELECT t_say(t_record(12, 'Q444000092', :o_twin), 'outline', ST_AsText(ST_MakeEnvelope(30.30, 59.93, 30.32, 59.94, 4326)));
SELECT t_place() AS o_col \gset
SELECT t_say(t_record(12, 'Q444000093', :o_col), 'location', pt(30.31, 59.935));
SELECT t_place() AS o_comp \gset
SELECT t_say(t_record(12, 'Q444000094', :o_comp), 'location', pt(30.305, 59.935));
SELECT t_place() AS o_out \gset
SELECT t_say(t_record(12, 'Q444000095', :o_out), 'location', pt(30.315, 59.935));
SELECT t_place() AS o_wh \gset
SELECT t_say(t_cur(:o_wh), 'name', 'Fixture other whole');
COMMIT;
SELECT t_arrive(:o_sq_rec, 'accepted');
SELECT t_say(t_cur(:o_comp), 'part_of', :o_wh::text, skey => 'w', rl => 'component');
-- a curator's refusal that a place lies within another is a "no value" within, not part_of
SELECT t_say(t_cur(:o_out), 'within', :o_sq::text, skey => 'o', wd => true);
SELECT expect('entities-159 only the column lies within; the twin is one mutual row, asked',
  (SELECT string_agg(CASE inner_id WHEN :o_twin THEN 'twin' WHEN :o_col THEN 'column' WHEN :o_comp THEN 'component' WHEN :o_out THEN 'refused' END || ':' || basis, ',' ORDER BY basis)
     FROM lies_within WHERE outer_id = :o_sq) || '/' || (SELECT count(*) FROM queue WHERE ask = 'mutual' AND place_id IN (:o_sq, :o_twin)), 'twin:mutual,column:point/1');
-- UNESCO gated for one transaction, rolled back
BEGIN;
UPDATE sources SET gated = true WHERE id = 1;
SELECT t_place() AS o_gs \gset
SELECT t_record(1, '9995', :o_gs) AS o_gs_rec \gset
SELECT t_place() AS o_gp \gset
SELECT t_record(10, '9995-001#1', :o_gp) AS o_gp_rec \gset
SELECT t_say(:o_gp_rec, 'part_of', :o_gs::text, rl => 'component');
SELECT (SELECT status FROM records WHERE id = :o_gp_rec) AS o_before \gset
SELECT t_arrive(:o_gs_rec, 'accepted');
SELECT expect('entities-160 a component line waits with its gated site and is published with it', :'o_before' || '/' || (SELECT status FROM records WHERE id = :o_gp_rec), 'proposed/accepted');
ROLLBACK;
-- a part added to or taken out of its whole from the Parts section takes no reason code
SELECT t_place() AS o_pa \gset
SELECT t_place() AS o_pw \gset
SELECT expect('entities-161 a part taken out, a part added: no reason asked',
  d_try(format('INSERT INTO curation_log (user_id, act, place_id, other_place_id, field) VALUES (1, %L, %s, %s, %L)', 'withdrew', :o_pa, :o_pw, 'part_of'))
  || '/' || d_try(format('INSERT INTO curation_log (user_id, act, place_id, other_place_id, field) VALUES (1, %L, %s, %s, %L)', 'stated', :o_pa, :o_pw, 'part_of')), 'ok/ok');
SELECT t_work() AS o_ws1 \gset
SELECT t_work() AS o_ws2 \gset
SELECT t_say(t_record(12, 'Q444000197', NULL, :o_ws2), 'copy_of', :o_ws1::text, rl => 'version') AS o_ws_src \gset
SELECT expect('entities-162 a version of another work, a curator answering Wikidata''s statement', d_try(format('SELECT t_say(t_cur_work(%s), %L, %L, rl => %L, ans => %s)', :o_ws2, 'copy_of', :o_ws1::text, 'version', :o_ws_src)), 'ok');
SELECT expect('entities-163 the undone curator''s read, on an undo only',
  d_try('INSERT INTO curation_log (user_id, act, reason_code, undone_seen_at) VALUES (1, ''undone'', ''other'', now())')
  || '/' || d_try('INSERT INTO curation_log (user_id, act, reason_code, undone_seen_at) VALUES (1, ''stated'', ''other'', now())'), 'ok/refused');
BEGIN;
SELECT t_place() AS o_apx \gset
SELECT t_record(12, 'Q444000097', :o_apx) AS o_apx_rec \gset
SELECT t_say(:o_apx_rec, 'location', pt(36.0, 1.0)) AS o_apx_v \gset
COMMIT;
-- the predicate answers why, so the visitor's sentence can say it: a whole degree is a whole minute
SELECT expect('entities-164 a coordinate on a whole degree is approximate, read from the record''s point (#1853)', record_coordinate_approximate(:o_apx_rec)::text, 'whole-minute');
SELECT expect('entities-165 a line''s list ordinal; zero is none',
  d_try(format('SELECT t_say(t_record(10, %L, t_place()), %L, %L)', '9993-002#1', 'list_ordinal', '2'))
  || '/' || d_try(format('SELECT t_say(t_record(10, %L, t_place()), %L, %L)', '9993-003#1', 'list_ordinal', '0')), 'ok/refused');
BEGIN;
SELECT t_place() AS o_barb \gset
SELECT t_record(2, 'Q444000098', :o_barb) AS o_barb_rec \gset
SELECT t_say(:o_barb_rec, 'name', 'Museum Barberini');
SELECT t_say(:o_barb_rec, 'location', pt(13.0601, 52.3953));
SELECT t_work() AS o_mw \gset
SELECT t_say(t_cur_work(:o_mw), 'name', 'Fixture masterpiece');
SELECT t_say(t_record(12, 'Q8190011', NULL, :o_mw), 'held_at', :o_barb::text, skey => 'b');
SELECT t_say(t_cur_work(:o_mw), 'iconic', 'true');
COMMIT;
SELECT t_arrive(:o_barb_rec, 'accepted');
SELECT expect('entities-166 holds a masterpiece', (SELECT holds_works || '/' || holds_masterpiece FROM memberships WHERE place_id = :o_barb AND kind_id = 2), 'true/true');
UPDATE claim_versions SET from_statement = 'Q444000097$a', until_statement = 'Q444000097$b' WHERE id = :o_apx_v;
SELECT expect('entities-167 each end keeps its statement', (SELECT from_statement || ',' || until_statement FROM claim_versions WHERE id = :o_apx_v), 'Q444000097$a,Q444000097$b');
BEGIN;
SELECT t_place() AS o_ev \gset
SELECT t_place() AS o_sh1 \gset
SELECT t_place() AS o_sh2 \gset
SELECT t_say(t_cur(:o_sh1), 'name', 'Fixture shrine');
SELECT t_say(t_cur(:o_sh2), 'name', 'Fixture second shrine');
SELECT t_say(t_cur(:o_ev), 'name', 'Fixture festival');
-- where an event is held is a source's statement here; a curator may also state it
SELECT t_say(t_record(12, 'Q8190012', :o_ev), 'held_at', :o_sh1::text, skey => 's1');
COMMIT;
INSERT INTO visits (user_id, place_id) VALUES (2, :o_ev);
SELECT (SELECT count(*) FROM visit_ground(2) WHERE place_id = :o_ev AND state = 'asked') AS o_one \gset
SELECT t_say(t_record(12, 'Q8190012', :o_ev), 'held_at', :o_sh2::text, skey => 's2');
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('entities-168 one undated held-at place asks nothing, two ask where', :'o_one' || '/' || (SELECT count(*) FROM visit_ground(2) WHERE place_id = :o_ev AND state = 'asked'), '0/1');

-- the casts of Louise Bourgeois's Maman are one whole, each cast a part of the role copy (ADR-0225 d24); a catalogue
-- check reads whole_leaves against its inputs
BEGIN;
SELECT t_place(8130) AS g_maman \gset
SELECT t_place(8131) AS g_mb \gset
SELECT t_place(8132) AS g_mo \gset
SELECT t_place(8133) AS g_mt \gset
SELECT t_say(t_cur(:g_maman), 'name', 'Maman (the casts)');
SELECT t_say(t_cur(:g_mb), 'name', 'Maman, Guggenheim Museum Bilbao'), t_say(t_cur(:g_mb), 'location', pt(-2.9340, 43.2687));
SELECT t_say(t_cur(:g_mo), 'name', 'Maman, National Gallery of Canada'), t_say(t_cur(:g_mo), 'location', pt(-75.6989, 45.4295));
SELECT t_say(t_cur(:g_mt), 'name', 'Maman, Roppongi Hills'), t_say(t_cur(:g_mt), 'location', pt(139.7293, 35.6604));
SELECT count(t_say(t_cur(x), 'part_of', :g_maman::text, skey => 'cast', rl => 'copy')) FROM unnest(ARRAY[:g_mb, :g_mo, :g_mt]) x;
SELECT settle_now();
SELECT expect('entities-169 Maman is one whole of three casts, shown by them', (SELECT has_parts || '/' || shape || '/' || (location IS NULL) FROM places WHERE id = :g_maman) || '/' || (SELECT count(*) FROM whole_leaves WHERE whole_id = :g_maman), 'true/none/true/3');
SELECT expect('entities-170 whole_leaves are in step with their inputs', (SELECT count(*) FROM whole_leaves_out_of_step() WHERE whole_id = :g_maman)::text, '0');
SET LOCAL ROLE tyr_settle; -- a hand-made miss is written as the settle role
DELETE FROM whole_leaves WHERE whole_id = :g_maman AND leaf_id = :g_mt;
RESET ROLE;
SELECT expect('entities-171 a leaf a missed mark left out is named, derived and not stored', (SELECT string_agg(leaf_id || ':' || stored || ':' || derived, ',') FROM whole_leaves_out_of_step() WHERE whole_id = :g_maman), :g_mt || ':false:true');
ROLLBACK;

-- a place with no geometry is no point; a class is none,
-- makes no whole of the places that are one of it, counts no leaf, and is placed by none
BEGIN;
SELECT t_place(8145) AS g_dish \gset
SELECT t_say(t_cur(:g_dish), 'name', 'Thieboudienne');
SELECT t_place(8146) AS g_kh \gset
SELECT t_record(12, 'Q8190146', :g_kh) AS g_kh_rec \gset
SELECT t_say(:g_kh_rec, 'name', 'Khachkar');
SELECT t_say(t_cur(:g_kh), 'is_class');
SELECT t_place(8147) AS g_nor \gset
SELECT t_record(12, 'Q8190147', :g_nor) AS g_nor_rec \gset
SELECT t_say(:g_nor_rec, 'name', 'Noratus cemetery');
SELECT t_say(:g_nor_rec, 'location', pt(45.1800, 40.3760));
SELECT t_say(:g_nor_rec, 'part_of', :g_kh::text, skey => 'p361', rl => 'member') AS g_nor_v \gset
SELECT expect('entities-172 a source''s pair to a class is asked (ADR-0218 d9)', (SELECT status FROM claim_versions WHERE id = :g_nor_v), 'proposed');
SELECT t_answer(:g_nor_v, 'accepted');
SELECT settle_now();
SELECT expect('entities-173 a dish has no shape on the ground and no pin', (SELECT shape || '/' || (location IS NULL) FROM places WHERE id = :g_dish), 'none/true');
SELECT expect('entities-174 the khachkar is none, makes no whole of Noratus, counts no leaf and is placed in no region', (SELECT is_class || '/' || has_parts || '/' || shape || '/' || (location IS NULL) FROM places WHERE id = :g_kh) || '/' || (SELECT count(*) FROM whole_leaves WHERE whole_id = :g_kh) || '/' || coalesce(t_regions(:g_kh), 'none'), 'true/false/none/true/0/none');
SELECT expect('entities-175 Noratus stays a place of its own, with its pin', (SELECT shape || '/' || ST_AsText(location) FROM places WHERE id = :g_nor), 'point/POINT(45.18 40.376)');
ROLLBACK;

-- Hadrian's Wall, whose forts lie 70 km apart and which holds no line of its own, is a collection of them (#1723); once
-- a curator states it one (#1723), any line a source draws for it is its drawing, never its shape or its pin, and only
-- a curator's new shape changes it
BEGIN;
SELECT t_place(8155) AS g_hw \gset
SELECT t_place(8156) AS g_hs \gset
SELECT t_place(8157) AS g_bo \gset
SELECT t_place(8158) AS g_se \gset
SELECT t_say(t_cur(:g_hw), 'name', 'Hadrian''s Wall');
SELECT t_say(t_record(12, 'Q8190156', :g_hs), 'location', pt(-2.3310, 55.0130));
SELECT t_say(t_record(12, 'Q8190157', :g_bo), 'location', pt(-2.6020, 54.9890));
SELECT t_say(t_record(12, 'Q8190158', :g_se), 'location', pt(-1.5330, 54.9880));
SELECT count(t_say(t_cur(x), 'part_of', :g_hw::text, skey => 'wall', rl => 'component')) FROM unnest(ARRAY[:g_hs, :g_bo, :g_se]) x;
SELECT settle_now();
SELECT expect('entities-176 the wall is a collection of its forts', (SELECT shape FROM places WHERE id = :g_hw), 'none');
SELECT t_say(t_cur(:g_hw), 'shape', 'none');
SELECT t_say(t_record(12, 'Q8190155', :g_hw), 'shape', 'line');
SELECT t_say(t_record(12, 'Q8190155', :g_hw), 'line', 'LINESTRING(-2.6020 54.9890, -2.3310 55.0130, -1.5330 54.9880)');
SELECT settle_now();
SELECT expect('entities-177 a source''s line, its shape and its course, leave the wall a curator stated a collection one, with no pin; the course is its drawing',
  (SELECT shape || '/' || (location IS NULL) || '/' || (line IS NOT NULL) FROM places WHERE id = :g_hw), 'none/true/true');
SELECT t_say(t_cur(:g_hw), 'shape', 'line');
SELECT settle_now();
SELECT expect('entities-178 a curator''s line shape for it stands, pinned on the course (the maintainer, 2026-11-19)', (SELECT shape || '/' || (location IS NOT NULL) FROM places WHERE id = :g_hw), 'line/true');
ROLLBACK;

-- a route a curator confirms as a series has no pin; a whole's span reads the parts below a series
BEGIN;
SELECT t_place(8160) AS g_vs \gset
SELECT t_record(12, 'Q8190160', :g_vs) AS g_vs_rec \gset
SELECT t_say(:g_vs_rec, 'name', 'Via Salaria'), t_say(:g_vs_rec, 'location', pt(12.4960, 41.9140));
SELECT t_say(t_cur(:g_vs), 'shape', 'none');
SELECT settle_now();
SELECT expect('entities-179 the Via Salaria, a series by a curator''s word, has no pin (ADR-0218 d3, d5)', (SELECT shape || '/' || (location IS NULL) FROM places WHERE id = :g_vs), 'none/true');
SELECT t_place(8161) AS g_fw \gset
SELECT t_place(8162) AS g_fs \gset
SELECT t_place(8163) AS g_f1 \gset
SELECT t_place(8164) AS g_f2 \gset
SELECT t_say(t_cur(:g_fw), 'name', 'A frontier of one section (fixture)');
-- its own coordinate: an area is pinned on what it holds, and a whole that holds no geometry is none
SELECT t_say(t_record(12, 'Q8190161', :g_fw), 'location', pt(12.4015, 42.0000));
SELECT t_say(t_cur(:g_fs), 'name', 'Its section (fixture)'), t_say(t_cur(:g_fs), 'shape', 'none');
SELECT t_say(t_record(12, 'Q8190163', :g_f1), 'location', pt(12.4000, 42.0000));
SELECT t_say(t_record(12, 'Q8190164', :g_f2), 'location', pt(12.4030, 42.0000));
SELECT t_say(t_cur(:g_fs), 'part_of', :g_fw::text, skey => 'w', rl => 'member');
SELECT count(t_say(t_cur(x), 'part_of', :g_fs::text, skey => 's', rl => 'member')) FROM unnest(ARRAY[:g_f1, :g_f2]) x;
SELECT settle_now();
SELECT expect('entities-180 the span reads the two forts 250 m apart below a section with no point: an area of two leaves, on its point', (SELECT shape || '/' || (location IS NOT NULL) FROM places WHERE id = :g_fw) || '/' || (SELECT count(*) FROM whole_leaves WHERE whole_id = :g_fw), 'area/true/2');
ROLLBACK;

-- Baalbek's item only refers to the World Heritage whole, and an id a curator removed is not written back: the word is
-- the identifier's own row, a curator's (ADR-0143 d5)
BEGIN;
SELECT t_place(8180) AS g_bwh \gset
SELECT t_place(8181) AS g_barch \gset
SELECT t_say(t_record(5, 'Q8190181', :g_barch), 'name', 'Baalbek');
SELECT t_say(t_record(1, '8180', :g_bwh), 'name', 'Baalbek (World Heritage)');
INSERT INTO identifiers (scheme, value, role, place_id, decided_by, decided_at, note) VALUES
  ('wikidata', 'Q8190181', 'refers', :g_bwh, 1, now(), 'the item is the archaeological site; the inscription is wider'),
  ('osm', 'relation/8190180', 'removed', :g_bwh, 1, now(), 'the town''s boundary, not the site''s');
SELECT expect('entities-181 the item refers to the whole, as the curator said', (SELECT role FROM identifiers WHERE scheme = 'wikidata' AND value = 'Q8190181' AND place_id = :g_bwh), 'refers');
SELECT expect_error('entities-182 the resolver cannot write back an id a curator removed', format('INSERT INTO identifiers (scheme, value, place_id) VALUES (%L, %L, %s)', 'osm', 'relation/8190180', :g_bwh), '23505');
SELECT expect_error('entities-183 a word on an id is a curator''s', format('UPDATE identifiers SET decided_by = 2, decided_at = now() WHERE scheme = %L AND value = %L AND place_id = %s', 'wikidata', 'Q8190181', :g_bwh), '23514');
ROLLBACK;

-- a run keeps its four notes
BEGIN;
INSERT INTO runs (source_id, withdrawal_skipped_reason, admission_sweep_skipped_reason, copies_read, component_items)
VALUES (12, 'listed 61% of the last run', 'a dry run', '{"enwiki": "2026-11-01"}', '{"opened": 3, "answered": 1}') RETURNING id AS g_run \gset
SELECT expect('entities-184 a run keeps its four notes', (SELECT withdrawal_skipped_reason || '/' || admission_sweep_skipped_reason || '/' || (copies_read ->> 'enwiki') || '/' || (component_items ->> 'opened') FROM runs WHERE id = :g_run), 'listed 61% of the last run/a dry run/2026-11-01/3');
ROLLBACK;
