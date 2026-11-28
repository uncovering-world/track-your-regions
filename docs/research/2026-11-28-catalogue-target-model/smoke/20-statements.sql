-- smoke/20-statements.sql: Statements, the gate and what is shown (model.sql § 8 and § 14): every fact a source states,
-- its versions, the gate a gated source's value waits at, and the rule of what is shown.
-- It runs under the canon's releases. Its cases that run under the provider's mirror are in smoke/07-statements-*.sql.
-- It holds ADR-0059, ADR-0084, ADR-0085, ADR-0086, ADR-0099, ADR-0135, ADR-0139, ADR-0193, ADR-0200, ADR-0217,
-- ADR-0218.
-- Cases statements-289 to statements-355, statements-620 to statements-622, statements-701 to statements-704, statements-801 to statements-802.
-- It needs from earlier files:
--   smoke/02-time.sql: claim_versions holding rows, and the statistics and plans its commits kept, which
--     statements-318, statements-319 and statements-802 read
-- and smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- the step of the reading that named a subject is the version's reason, from @tyr/shared/commemorates: the Shaheed
-- Minar in Dhaka commemorates the language martyrs of 1952, read from its article's lead (fixture items)
BEGIN;
INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (9219);
SELECT t_record(6, 'Q9201901', 9219) AS ring_minar \gset
SELECT t_say(:ring_minar, 'commemorates', 'Q9201902', skey => 'Q9201902', rsn => 'lead') AS ring_minar_v \gset
SELECT expect('statements-289 commemorates, read from the lead', (SELECT field || ':' || reason FROM claim_versions WHERE id = :ring_minar_v), 'commemorates:lead');
SELECT expect_error('statements-290 a via outside the reading is refused', format('SELECT t_say(%s, %L, %L, skey => %L, rsn => %L)', :ring_minar, 'commemorates', 'Q9201903', 'Q9201903', 'wikipedia'), '23514');
SELECT expect_error('statements-291 the lead names whom a place is for, never what it shows', format('SELECT t_say(%s, %L, %L, skey => %L, rsn => %L)', :ring_minar, 'depicts', 'Q9201904', 'Q9201904', 'lead'), '23514');
ROLLBACK;

-- why a coordinate is approximate, read from its point in SQL alone: the World Heritage component lines of the Longmen
-- Grottoes on whole minutes, of Novgorod on a minute cut to five places, and of the Belize Barrier Reef given to the
-- second, 0.17" from a minute (Glovers Reef's latitude); holds UNESCO's own Longmen record
BEGIN;
INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (9223), (9224), (9225);
SELECT t_record(10, '1003-001#1', 9223) AS ring_longmen \gset
SELECT t_record(10, '604-001#1', 9224) AS ring_novgorod \gset
SELECT t_record(10, '764-003#1', 9225) AS ring_glovers \gset
SELECT t_say(:ring_longmen, 'location', pt(112.466667, 34.466667)), t_say(:ring_novgorod, 'location', pt(31.28333, 58.53333)),
       t_say(:ring_glovers, 'location', pt(-87.7695, 16.799952));
SELECT expect('statements-292 whole minutes, within a metre; the second is not',
  concat_ws('/', record_coordinate_approximate(:ring_longmen), record_coordinate_approximate(:ring_novgorod), coalesce(record_coordinate_approximate(:ring_glovers), '-')),
  'whole-minute/whole-minute/-');
ROLLBACK;

-- a curator sets any field by hand, and creates a place no source has (ADR-0218 d12); a curator's statement that
-- answers a source's proposal names the version it answers and may correct it in any part (its period, role, name or
-- value), and one that answers none is the curator's own, on a whole whose parts lie over 1 km apart too (its point,
-- line and shape, and an arrival point, kept and not read while it is shown by its parts); a run ranks nothing; nothing
-- is related to itself
BEGIN;
SELECT t_place(9106) AS c_herm \gset
SELECT t_place(9107) AS c_perg \gset
SELECT t_place(9108) AS c_mi \gset
SELECT t_record(12, 'Q9190106', :c_herm) AS c_herm_wd \gset
SELECT t_say(:c_herm_wd, 'name', 'State Hermitage Museum'), t_say(:c_herm_wd, 'location', pt(30.3146, 59.9398));
SELECT t_say(t_cur(:c_perg), 'name', 'Pergamon Museum'), t_say(t_cur(:c_perg), 'location', pt(13.3964, 52.5212)), t_say(t_cur(:c_mi), 'name', 'Museum Island');
SELECT t_work() AS c_altar \gset
SELECT t_record(12, 'Q9190109', NULL, :c_altar) AS c_altar_wd \gset
SELECT t_say(:c_altar_wd, 'name', 'Pergamon Altar');
-- the source's start is a fixture error: the Red Army took the altar to Leningrad in 1945, and it went back to Berlin in 1958
SELECT t_say(:c_altar_wd, 'held_at', :c_herm::text, NULL, '1944', '1958', skey => 'hermitage') AS c_altar_src \gset
SELECT t_say(:c_altar_wd, 'held_at', :c_perg::text, NULL, '1959', skey => 'pergamon');
SELECT t_say(t_cur_work(:c_altar), 'held_at', :c_perg::text, NULL, '1959', skey => 'pergamon') AS c_altar_own \gset
SELECT expect('statements-293 a curator''s Pergamon Museum that names no proposal is the curator''s own, and stands', (SELECT status || ':' || (answers_version_id IS NULL) FROM claim_versions WHERE id = :c_altar_own), 'accepted:true');
SELECT t_say(t_cur_work(:c_altar), 'held_at', :c_herm::text, NULL, '1945', '1958', skey => 'hermitage', ans => :c_altar_src) AS c_altar_v \gset
SELECT expect('statements-294 a curator''s Hermitage from 1945 corrects the source''s 1944-1958, and names it', (SELECT status || ':' || valid_from || '-' || valid_until || ':' || (answers_version_id = :c_altar_src) FROM claim_versions WHERE id = :c_altar_v), 'accepted:1945-1958:true');
SELECT t_arrival(:c_herm_wd, 'palace-square', pt(30.3141, 59.9401), 'entrance', 'Main entrance from Palace Square') AS c_herm_a \gset
SELECT t_arrival(t_cur(:c_herm), 'palace-square', pt(30.3141, 59.9401), 'ticket_office', 'Jordan staircase', :c_herm_a) AS c_herm_cur_a \gset
SELECT expect('statements-295 the same point named "Jordan staircase", a ticket office, corrects the source''s entrance', (SELECT status || ':' || role || ':' || value_text FROM claim_versions WHERE id = :c_herm_cur_a), 'accepted:ticket_office:Jordan staircase');
SELECT t_arrival(t_cur(:c_herm), 'courtyard', pt(30.3148, 59.9405), 'entrance', 'Great Courtyard') AS c_herm_own_a \gset
SELECT expect('statements-296 an arrival point no source proposes is the curator''s own, and stands', (SELECT status || ':' || (answers_version_id IS NULL) FROM claim_versions WHERE id = :c_herm_own_a), 'accepted:true');
SELECT expect_error('statements-297 an answer names a proposal of the same field: the Hermitage''s coordinate is none of its arrival points', format('SELECT t_arrival(t_cur(%s), %L, %L, %L, %L, %s)', :c_herm, 'courtyard', pt(30.3148, 59.9405), 'entrance', 'Great Courtyard', (SELECT v.id FROM claim_versions v JOIN claims c ON c.id = v.claim_id WHERE c.record_id = :c_herm_wd AND c.field = 'location')), '23514');
SELECT t_work() AS c_frieze \gset
SELECT expect_error('statements-298 and of the same subject: the altar''s Hermitage answers nothing of another work''s', format('SELECT t_say(t_cur_work(%s), %L, %L, NULL, %L, %L, skey => %L, ans => %s)', :c_frieze, 'held_at', :c_herm, '1945', '1958', 'hermitage', :c_altar_src), '23514');
SELECT expect_error('statements-299 a source answers nothing: only a curator names a proposal', format('SELECT t_say(%s, %L, %L, NULL, %L, skey => %L, ans => %s)', :c_altar_wd, 'held_at', :c_perg, '1959', 'pergamon2', :c_altar_src), '23514');
SELECT t_say(t_cur(:c_perg), 'within', :c_mi::text, skey => 'mi') AS c_perg_in \gset
SELECT expect('statements-300 (b7-1) a curator states by hand that the Pergamon Museum lies within Museum Island', (SELECT status FROM claim_versions WHERE id = :c_perg_in), 'accepted');
SELECT t_say(t_cur(:c_perg), 'outline', ST_AsText(box(13.3953, 52.5205, 13.3975, 52.5218))) AS c_perg_ol \gset
SELECT settle_now();
SELECT expect('statements-301 (#2471) a curator''s own outline is the place''s, credited to the curators', (SELECT (outline IS NOT NULL) || '/' || extent_source FROM places WHERE id = :c_perg), 'true/11');
SELECT t_place(9109) AS c_pillar \gset
SELECT t_place(9110) AS c_spire \gset
SELECT t_say(t_cur(:c_pillar), 'name', 'Nelson''s Pillar'), t_say(t_cur(:c_spire), 'name', 'Spire of Dublin');
-- Wikidata states no successor of Nelson's Pillar (Q2350741, no P1366) and no predecessor of the Spire (Q1134365, no
-- P1365): a curator who knows Dublin sets it from the pillar's card
SELECT t_say(t_cur(:c_pillar), 'replaced_by', :c_spire::text) AS c_pillar_by \gset
SELECT expect('statements-302 Nelson''s Pillar is replaced by the Spire of Dublin, by a curator''s hand alone', (SELECT status || ':' || (answers_version_id IS NULL) FROM claim_versions WHERE id = :c_pillar_by)
  || '/' || (SELECT string_agg(value_place_id::text, ',') FROM shown_claims WHERE place_id = :c_pillar AND field = 'replaced_by'), 'accepted:true/' || :c_spire);
SELECT t_place(9135) AS c_psl \gset
SELECT t_say(t_cur(:c_psl), 'name', 'Ponta de São Lourenço viewpoint'), t_say(t_cur(:c_psl), 'location', pt(-16.7111, 32.7458));
SELECT settle_now();
SELECT expect('statements-303 a curator creates a viewpoint on Madeira no source has: a place of the curators'' record alone, pinned on its point',
  (SELECT string_agg(DISTINCT source_id::text, ',') FROM records WHERE place_id = :c_psl) || '/' || (SELECT name || '/' || shape || '/' || ST_AsText(location) FROM places WHERE id = :c_psl),
  '11/Ponta de São Lourenço viewpoint/point/POINT(-16.7111 32.7458)');
SELECT t_place(9111) AS c_wall \gset
SELECT t_place(9112) AS c_hh \gset
SELECT t_place(9113) AS c_bo \gset
SELECT t_say(t_cur(:c_wall), 'name', 'Hadrian''s Wall');
SELECT t_say(t_cur(:c_hh), 'name', 'Housesteads Roman Fort'), t_say(t_cur(:c_hh), 'location', pt(-2.3313, 55.0131));
SELECT t_say(t_cur(:c_bo), 'name', 'Birdoswald Roman Fort'), t_say(t_cur(:c_bo), 'location', pt(-2.6022, 54.9894));
SELECT t_say(t_cur(:c_hh), 'part_of', :c_wall::text, skey => 'wall', rl => 'component'), t_say(t_cur(:c_bo), 'part_of', :c_wall::text, skey => 'wall', rl => 'component');
SELECT settle_now();
SELECT t_record(12, 'Q9190111', :c_wall) AS c_wall_wd \gset
SELECT t_arrival(:c_wall_wd, 'sill', pt(-2.3897, 54.9945), 'visitor_centre', 'The Sill') AS c_sill \gset
SELECT t_arrival(t_cur(:c_wall), 'sill', pt(-2.3897, 54.9945), 'visitor_centre', 'The Sill', :c_sill) AS c_sill_cur \gset
SELECT expect('statements-304 a place shown by its parts takes a curator''s arrival point answering a source''s, kept and not read: it has no navigation point',
  (SELECT status FROM claim_versions WHERE id = :c_sill_cur) || '/' || (navigation_point(:c_wall) IS NULL), 'accepted/true');
SELECT t_answer(:c_sill, 'accepted');
SELECT expect('statements-305 and a source''s, answered, is accepted', (SELECT status FROM claim_versions WHERE id = :c_sill), 'accepted');
SELECT t_say(t_cur(:c_wall), 'location', pt(-2.4500, 55.0000)) AS c_wall_pt \gset
SELECT t_say(t_cur(:c_wall), 'line', 'LINESTRING(-2.6022 54.9894, -2.3313 55.0131)') AS c_wall_ln \gset
SELECT expect('statements-306 (b8-1) Hadrian''s Wall, whose forts lie 17 km apart, takes a curator''s point (the maintainer, 2026-11-19)', (SELECT status FROM claim_versions WHERE id = :c_wall_pt), 'accepted');
SELECT expect('statements-307 (b1-2) and the line a curator draws for it, which no other source has', (SELECT status FROM claim_versions WHERE id = :c_wall_ln), 'accepted');
SELECT t_say(t_cur(:c_wall), 'shape', 'line') AS c_wall_sh \gset
SELECT settle_now();
SELECT expect('statements-308 and a shape: the wall a curator states a line is one, pinned on the line drawn, its forts still its parts',
  (SELECT status FROM claim_versions WHERE id = :c_wall_sh) || '/' || (SELECT shape || '/' || (location IS NOT NULL) || '/' || (line IS NOT NULL) || '/' || has_parts FROM places WHERE id = :c_wall),
  'accepted/line/true/true/true');
SELECT t_place(9114) AS c_kd \gset
SELECT t_say(t_cur(:c_kd), 'name', 'Cologne Cathedral');
SELECT expect_error('statements-309 (b8-3) Cologne Cathedral is no part of itself', format('SELECT t_say(t_cur(%s), %L, %L, skey => %L, rl => %L)', :c_kd, 'part_of', :c_kd, 'self', 'component'), '23514');
SELECT expect_error('statements-310 a run writes no statement ranked: a rank is a curator''s from the first row', format('INSERT INTO claims (record_id, field, statement_key, rank) VALUES (%s, %L, %L, %L)', :c_herm_wd, 'subtitle', '', 'preferred'), '23514');
ROLLBACK;

-- a free role is bounded by its CHECK alone: the Monument to the Heroic Defenders of Leningrad commemorates the siege's
-- defenders, a role of 34 characters. an unknown start is NULL, never ''
BEGIN;
SELECT t_place(9117) AS c_len \gset
SELECT t_record(12, 'Q9190117', :c_len) AS c_len_rec \gset
SELECT t_say(:c_len_rec, 'name', 'Monument to the Heroic Defenders of Leningrad'), t_say(:c_len_rec, 'location', pt(30.3215, 59.8338));
SELECT t_say(:c_len_rec, 'commemorates', 'Q9190118', rl => 'the defenders of the besieged city') AS c_len_v \gset
SELECT expect('statements-311 a role of 34 characters is taken', (SELECT status || ':' || length(role) FROM claim_versions WHERE id = :c_len_v), 'accepted:34');
SELECT expect_error('statements-312 one of 61 is refused, by the CHECK', format('SELECT t_say(%s, %L, %L, rl => %L)', :c_len_rec, 'commemorates', 'Q9190119', repeat('x', 61)), '23514');
SELECT expect_error('statements-313 an unknown start is NULL: the empty string is refused', format('SELECT t_say(%s, %L, NULL, NULL, %L, %L)', :c_len_rec, 'stood', '', '2125'), '23514');
ROLLBACK;

-- the box a place is framed by is its focus_bbox, and extent_source is its outline's source alone: the Øresund Bridge,
-- drawn by its line, names its line's source and no outline's
BEGIN;
SELECT t_place(9126) AS c_ore \gset
SELECT t_record(12, 'Q9190126', :c_ore) AS c_ore_rec \gset
SELECT t_say(:c_ore_rec, 'name', 'Øresund Bridge'), t_say(:c_ore_rec, 'line', 'LINESTRING(12.7542 55.5872, 12.9036 55.5654)');
SELECT settle_now();
SELECT expect('statements-314 the line''s source, no outline''s, and the line''s box', (SELECT coalesce(extent_source::text, '-') || '/' || line_source || '/' || array_to_string(ARRAY(SELECT round(x::numeric, 4) FROM unnest(focus_bbox) x), ',') FROM places WHERE id = :c_ore), '-/12/12.7542,55.5654,12.9036,55.5872');
ROLLBACK;

-- a standing, a listing and an occurrence pass as a gated source's first date; a use is asked, first or not. Hagia
-- Sophia's uses as the decree of 24 November 1934 dates them, the museum opening on 1 February 1935
BEGIN;
SELECT t_place(9133) AS c_hs \gset
SELECT t_record(4, 'Q9190133', :c_hs) AS c_hs_rec \gset
SELECT t_say(:c_hs_rec, 'name', 'Hagia Sophia'), t_say(:c_hs_rec, 'location', pt(28.9802, 41.0086));
SELECT t_arrive(:c_hs_rec, 'accepted');
SELECT t_say(:c_hs_rec, 'stood', NULL, NULL, '0537') AS c_hs_stood \gset
SELECT t_say(:c_hs_rec, 'use', 'mosque', NULL, '1453-05-29', '1934-11-24', skey => 'mosque1') AS c_hs_u1 \gset
SELECT expect('statements-315 a first standing passes; a first use waits for a curator', (SELECT status || ':' || passed_as FROM claim_versions WHERE id = :c_hs_stood) || '/' || (SELECT status FROM claim_versions WHERE id = :c_hs_u1), 'accepted:first-date/proposed');
SELECT t_say(:c_hs_rec, 'use', 'museum', NULL, '1935-02-01', '2020-07-23', skey => 'museum') AS c_hs_u2 \gset
SELECT t_say(:c_hs_rec, 'use', 'mosque', NULL, '2020-07-24', skey => 'mosque2') AS c_hs_u3 \gset
SELECT t_answer(:c_hs_u1, 'accepted'), t_answer(:c_hs_u2, 'accepted'), t_answer(:c_hs_u3, 'accepted');
SELECT expect('statements-316 a mosque to the decree''s day, nothing until the museum opens, a museum to 23 July 2020, a mosque since',
  (SELECT string_agg(coalesce((SELECT string_agg(s.value_text, ',') FROM shown_claims s WHERE s.place_id = :c_hs AND s.field = 'use' AND s.shown_days @> d(x)), '-'), '/' ORDER BY x)
     FROM unnest(ARRAY['1934-11-24', '1934-11-25', '1935-02-01', '2020-07-23', '2020-07-24']) x), 'mosque/-/museum/museum/mosque');
ROLLBACK;
-- A gate's lookups stay index probes at every size (#2634). PL/pgSQL plans a lookup at the tables' real size on its
-- first rows and keeps the plan. The case empties claim_versions so (rolled back), states 300 places' values one
-- statement at a time, as a run's driver does, and counts, after the first 20 places, the scans of claim_versions and
-- the index entries its scans read: a probe reads one claim's versions, and a lookup no index condition serves reads
-- every entry, as a full index scan where the gates' setting forbids the sequential one.
BEGIN;
TRUNCATE claim_versions CASCADE;
SELECT expect('statements-317 a TRUNCATE leaves claim_versions as a fresh catalogue holds it: empty and never analysed',
  (SELECT relpages || '/' || reltuples FROM pg_class WHERE oid = 'claim_versions'::regclass), '0/-1');
CREATE TEMP TABLE batch_fresh AS SELECT i, t_place() AS p FROM generate_series(1, 300) i;
ALTER TABLE batch_fresh ADD COLUMN rec int;
UPDATE batch_fresh SET rec = t_record(3, 'Q729' || lpad(i::text, 5, '0'), p);
SELECT count(t_say(rec, 'name', 'a fountain (fixture) ' || i)) + count(t_say(rec, 'description', 'a fountain')) FROM batch_fresh WHERE i <= 20;
SELECT seq_scan AS batch_seq0, (SELECT coalesce(sum(pg_stat_get_xact_tuples_returned(i.indexrelid)), 0) FROM pg_index i WHERE i.indrelid = 'claim_versions'::regclass) AS batch_idx0
  FROM pg_stat_xact_user_tables WHERE relname = 'claim_versions' \gset
SELECT count(t_say(rec, 'name', 'a fountain (fixture) ' || i)) + count(t_say(rec, 'description', 'a fountain')) FROM batch_fresh WHERE i > 20;
SELECT expect('statements-318 on a fresh catalogue the gates'' plans kept from its first places probe claim_versions'' indexes: 280 more places, stated one value a statement, read it at most once a statement (a scan of a table this small is planned only for a statement) and under 20 of its index entries a statement',
  (((SELECT seq_scan FROM pg_stat_xact_user_tables WHERE relname = 'claim_versions') - :batch_seq0) <= 560)::text || '/'
  || (((SELECT coalesce(sum(pg_stat_get_xact_tuples_returned(i.indexrelid)), 0) FROM pg_index i WHERE i.indrelid = 'claim_versions'::regclass) - :batch_idx0) < 560 * 20)::text,
  'true/true');
ROLLBACK;
-- statistics read while the catalogue was empty (a database-wide ANALYZE before a first import, a vacuum after a
-- rolled-back one) would plan the gates' lookups as scans, which PL/pgSQL keeps for every later row; the gates state no
-- planner setting, since the model's one rule for it is that statistics follow the writes (statements-801)
SELECT expect('statements-355 the version gate and the record gate state no planner setting: their plans stay index probes by statistics that follow the writes, never by a setting',
  (SELECT string_agg(p.proname || ':' || coalesce(array_to_string(p.proconfig, ','), '-'), ' ' ORDER BY p.proname)
     FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('claim_versions_gate', 'records_gate')),
  'claim_versions_gate:- records_gate:-');
SELECT expect('statements-319 the case leaves nothing: no fixture identifier, no work table, claim_versions holding rows again',
  (SELECT count(*) FROM identifiers WHERE value ~ '^Q729[0-9]{5}$') || '/' || (to_regclass('pg_temp.batch_fresh') IS NULL)
  || '/' || (SELECT count(*) > 0 FROM claim_versions), '0/true/true');

-- a curator says a work does not carry an id (the Great Wave's impression and the design's item, fixture items)
BEGIN;
SELECT t_work(41100) AS cur_wave \gset
SELECT t_record(2, 'Q4100001', NULL, :cur_wave) AS cur_wave_rec \gset
INSERT INTO identifiers (scheme, value, work_id) VALUES ('wikidata', 'Q4100002', :cur_wave);
SELECT expect('statements-320 a curator says the impression does not carry the design''s item, and the word stands',
  t_try(format('UPDATE identifiers SET role = %L, decided_by = 1, decided_at = now(), note = %L WHERE work_id = %s AND value = %L',
                'removed', 'the design''s item, not this impression''s', :cur_wave, 'Q4100002')), 'ok');
SELECT expect_error('statements-321 a work holds an id once: no run writes the removed item back beside the word',
  format('INSERT INTO identifiers (scheme, value, work_id) VALUES (%L, %L, %s)', 'wikidata', 'Q4100002', :cur_wave), '23505');
SELECT expect_error('statements-322 an id a source''s record of the work is keyed by is moved, never removed',
  format('UPDATE identifiers SET role = %L, decided_by = 1, decided_at = now() WHERE work_id = %s AND value = %L', 'removed', :cur_wave, 'Q4100001'), '23514');
ROLLBACK;

-- a curator makes Hadrian's Wall by hand, its forts (17 km apart) its parts, and draws its line, which no other source
-- has (fixture points and line)
BEGIN;
SELECT t_place(41020) AS cur_hw, t_place(41021) AS cur_hs, t_place(41022) AS cur_bo \gset
SELECT t_say(t_cur(:cur_hw), 'name', 'Hadrian''s Wall (curation)');
SELECT t_say(t_cur(:cur_hs), 'name', 'Housesteads (curation)'), t_say(t_cur(:cur_hs), 'location', pt(-2.3313, 55.0131));
SELECT t_say(t_cur(:cur_bo), 'name', 'Birdoswald (curation)'), t_say(t_cur(:cur_bo), 'location', pt(-2.6022, 54.9894));
SELECT t_say(t_cur(x), 'part_of', :cur_hw::text, skey => 'wall', rl => 'component') FROM unnest(ARRAY[:cur_hs, :cur_bo]) x;
SELECT t_say(t_cur(:cur_hw), 'line', 'LINESTRING(-2.6022 54.9894, -2.4500 55.0000, -2.3313 55.0131)') AS cur_hw_ln \gset
SELECT settle_now();
SELECT expect('statements-323 the line a curator draws stands: the wall is a line with its pin on it, and its forts are counted',
  (SELECT status FROM claim_versions WHERE id = :cur_hw_ln) || '/' || (SELECT shape || '/' || (location IS NOT NULL) FROM places WHERE id = :cur_hw)
  || '/' || (SELECT count(*) FROM whole_leaves WHERE whole_id = :cur_hw), 'accepted/line/true/2');
ROLLBACK;

-- Hadrian's Wall, its forts 17 km apart, first with OpenStreetMap's line of it accepted and no curator's word
-- (ADR-0218, #1723); then a wall a curator states none, who draws a line of it, and OpenStreetMap's is accepted too
-- (fixture ids and lines)
BEGIN;
SELECT t_place(41023) AS cur_hw2, t_place(41024) AS cur_hs2, t_place(41025) AS cur_bo2,
       t_place(41026) AS cur_hw3, t_place(41027) AS cur_hs3, t_place(41028) AS cur_bo3 \gset
SELECT t_say(t_cur(:cur_hw2), 'name', 'Hadrian''s Wall (curation, its line)'), t_say(t_cur(:cur_hw3), 'name', 'Hadrian''s Wall (curation, a collection)');
SELECT t_say(t_cur(x), 'location', pt(-2.3313, 55.0131)) FROM unnest(ARRAY[:cur_hs2, :cur_hs3]) x;
SELECT t_say(t_cur(x), 'location', pt(-2.6022, 54.9894)) FROM unnest(ARRAY[:cur_bo2, :cur_bo3]) x;
SELECT t_say(t_cur(x), 'part_of', :cur_hw2::text, skey => 'wall', rl => 'component') FROM unnest(ARRAY[:cur_hs2, :cur_bo2]) x;
SELECT t_say(t_cur(x), 'part_of', :cur_hw3::text, skey => 'wall', rl => 'component') FROM unnest(ARRAY[:cur_hs3, :cur_bo3]) x;
SELECT t_record(13, 'way/4100002', :cur_hw2) AS cur_hw2_osm \gset
SELECT t_say(:cur_hw2_osm, 'line', 'LINESTRING(-2.6020 54.9890, -2.4510 55.0010, -2.3310 55.0130)');
SELECT t_arrive(:cur_hw2_osm, 'accepted');
SELECT t_say(t_cur(:cur_hw3), 'shape', 'none');
SELECT settle_now();
SELECT expect('statements-324 a whole of parts 17 km apart that holds an accepted line of its own, with no curator''s word, is a line with its pin on it',
  (SELECT shape || '/' || (location IS NOT NULL) || '/' || (line IS NOT NULL) FROM places WHERE id = :cur_hw2), 'line/true/true');
SELECT t_say(t_cur(:cur_hw3), 'line', 'LINESTRING(-2.6022 54.9894, -2.4500 55.0000, -2.3313 55.0131)') AS cur_hw3_ln \gset
SELECT t_record(13, 'way/4100003', :cur_hw3) AS cur_hw3_osm \gset
SELECT t_say(:cur_hw3_osm, 'line', 'LINESTRING(-2.6020 54.9890, -2.4510 55.0010, -2.3310 55.0130)');
SELECT t_arrive(:cur_hw3_osm, 'accepted');
SELECT settle_now();
SELECT expect('statements-325 stated none by a curator, the wall is a collection of its forts with no pin, and every line it holds, the curator''s own or OpenStreetMap''s, is its drawing',
  (SELECT status FROM claim_versions WHERE id = :cur_hw3_ln) || '/' || (SELECT shape || '/' || (location IS NULL) || '/' || (line IS NOT NULL) FROM places WHERE id = :cur_hw3),
  'accepted/none/true/true');
ROLLBACK;

-- Stari Most, a World Heritage site offered today (fixture reference and item, destroyed 9 November 1993, rebuilt
-- 2004), and a building whose demolition is planned (ADR-0217 d2)
BEGIN;
SELECT t_place(41030) AS cur_wh, t_place(41031) AS cur_pl \gset
SELECT t_record(1, '4102', :cur_wh) AS cur_wh_rec \gset
SELECT t_say(:cur_wh_rec, 'name', 'Old Bridge Area of the Old City of Mostar (curation)'), t_say(:cur_wh_rec, 'location', pt(17.8150, 43.3373));
SELECT t_say(:cur_wh_rec, 'listed', NULL, 1, '2005');
SELECT settle_now();
SELECT t_say(:cur_wh_rec, 'listed', NULL, 1, '2005', (:this_year + 4)::text) AS cur_wh_end \gset
SELECT expect('statements-326 an end to come of the listing of a site offered today waits for a curator, whatever the source',
  (SELECT status FROM claim_versions WHERE id = :cur_wh_end) || '/' || offered(:cur_wh, 1, today_day()), 'proposed/true');
SELECT t_record(12, 'Q4100030', :cur_wh) AS cur_wh_wd \gset
SELECT t_say(:cur_wh_wd, 'stood', NULL, NULL, '2004', skey => '2');
SELECT t_say(:cur_wh_wd, 'stood', NULL, NULL, '1566', '1993', skey => '1', rsn => 'destroyed') AS cur_sm_v1 \gset
SELECT t_say(:cur_wh_wd, 'stood', NULL, NULL, '1566', '1993-11-09', skey => '1', rsn => 'destroyed') AS cur_sm_v2 \gset
SELECT expect('statements-327 the bridge''s closed first period, and its end refined to 9 November 1993, hide nothing while its 2004 stands: shown unasked',
  (SELECT string_agg(status, ',' ORDER BY id) FROM claim_versions WHERE id IN (:cur_sm_v1, :cur_sm_v2)) || '/' || offered(:cur_wh, 1, today_day()), 'accepted,accepted/true');
SELECT t_record(12, 'Q4100031', :cur_pl) AS cur_pl_wd \gset
SELECT t_say(:cur_pl_wd, 'name', 'Fixture building to be demolished (curation)');
SELECT t_say(:cur_pl_wd, 'stood', NULL, NULL, '1960', (:this_year + 4)::text, rsn => 'demolished') AS cur_pl_end \gset
SELECT expect('statements-328 a standing that ends after today waits for a curator, on a place no reader sees too', (SELECT status FROM claim_versions WHERE id = :cur_pl_end), 'proposed');
ROLLBACK;

-- the Wieskirche, read by UNESCO and Places of worship (ADR-0084 d4, ADR-0085 d2, ADR-0218 d5); a temple whose item
-- Places of worship and Archaeology both read; a place two equal-priority kinds point at under two items (fixture ids
-- and points)
BEGIN;
SELECT t_place(41040) AS cur_wies, t_place(41041) AS cur_tmp, t_place(41042) AS cur_two \gset
SELECT t_record(1, '4103', :cur_wies) AS cur_wies_wh \gset
SELECT t_say(:cur_wies_wh, 'name', 'Pilgrimage Church of Wies', lng => 'en'), t_say(:cur_wies_wh, 'listed', NULL, 1, '1983');
SELECT t_record(4, 'Q4100040', :cur_wies) AS cur_wies_pow \gset
SELECT t_say(:cur_wies_pow, 'name', 'Wieskirche', lng => 'en');
SELECT t_arrive(:cur_wies_pow, 'accepted');
SELECT settle_now();
SELECT expect('statements-329 UNESCO''s "Pilgrimage Church of Wies" beside Places of worship''s "Wieskirche" is asked of a curator',
  (SELECT string_agg(ask || ':' || field || ':' || source_id, ',') FROM queue WHERE place_id = :cur_wies AND ask = 'views'), 'views:name:4');
SELECT t_say(t_cur(:cur_wies), 'name', 'Wieskirche', lng => 'en');
SELECT settle_now();
SELECT expect('statements-330 a curator''s name answers it', (SELECT count(*) FROM queue WHERE place_id = :cur_wies AND ask = 'views')::text, '0');
-- UNESCO's next run, a day later, sends a name newer than the curator's answer
INSERT INTO claim_versions (claim_id, value_text, lang, asserted_run_id, asserted_at)
SELECT c.id, 'Pilgrimage Church of Wies (Wieskirche)', 'en', t_run(1), now() + interval '1 day' FROM claims c WHERE c.record_id = :cur_wies_wh AND c.field = 'name';
SELECT settle_now();
SELECT expect('statements-331 a source that sends something newer than the curator''s answer is asked again',
  (SELECT string_agg(ask || ':' || field || ':' || source_id, ',') FROM queue WHERE place_id = :cur_wies AND ask = 'views'), 'views:name:1');
SELECT t_record(4, 'Q4100041', :cur_tmp) AS cur_tmp_pow \gset
SELECT t_say(:cur_tmp_pow, 'name', 'Fixture temple', lng => 'en');
SELECT t_record(5, 'Q4100041') AS cur_tmp_arc \gset
SELECT t_say(:cur_tmp_arc, 'name', 'Fixture temple ruins', lng => 'en');
SELECT t_arrive(:cur_tmp_pow, 'accepted'), t_arrive(:cur_tmp_arc, 'accepted');
SELECT settle_now();
SELECT expect('statements-332 two sources'' readings of one item are one reading: the newer shows, and nothing is asked',
  (SELECT name FROM places WHERE id = :cur_tmp) || '/' || (SELECT count(*) FROM queue WHERE place_id = :cur_tmp AND ask = 'views'), 'Fixture temple ruins/0');
SELECT t_record(5, 'Q4100042', :cur_two) AS cur_two_arc \gset
SELECT t_say(:cur_two_arc, 'location', pt(12.4900, 41.8900));
SELECT t_record(4, 'Q4100043', :cur_two) AS cur_two_pow \gset
SELECT t_say(:cur_two_pow, 'location', pt(12.4910, 41.8905));
SELECT t_arrive(:cur_two_arc, 'accepted'), t_arrive(:cur_two_pow, 'accepted');
SELECT settle_now();
SELECT expect('statements-333 of two sources of one priority under two items, the lower kind''s point is the place''s: Places of worship before Archaeology',
  (SELECT ST_AsText(location) FROM places WHERE id = :cur_two), 'POINT(12.491 41.8905)');
-- ADR-0218 d5's "admitted before refused", by stated facts: Places of worship's record of a fixture church says by its
-- rule that the church is refused in the kind, and Archaeology's, read later, admits its ruins; then a curator's no
-- refuses a second church in Places of worship over its record's own yes (fixture items and points)
SELECT t_place(41043) AS cur_ref, t_place(41044) AS cur_cno \gset
SELECT t_record(4, 'Q4100044', :cur_ref) AS cur_ref_pow \gset
SELECT t_say(:cur_ref_pow, 'location', pt(12.4920, 41.8910)), t_say(:cur_ref_pow, 'admission', 'refused', 4, rsn => 'not-this-kind');
SELECT t_record(5, 'Q4100045', :cur_ref) AS cur_ref_arc \gset
SELECT t_say(:cur_ref_arc, 'location', pt(12.4930, 41.8915)), t_say(:cur_ref_arc, 'admission', 'admitted', 5);
SELECT t_arrive(:cur_ref_pow, 'accepted'), t_arrive(:cur_ref_arc, 'accepted');
SELECT t_record(4, 'Q4100046', :cur_cno) AS cur_cno_pow \gset
SELECT t_say(:cur_cno_pow, 'location', pt(12.4940, 41.8920)), t_say(:cur_cno_pow, 'admission', 'admitted', 4);
SELECT t_record(5, 'Q4100047', :cur_cno) AS cur_cno_arc \gset
SELECT t_say(:cur_cno_arc, 'location', pt(12.4950, 41.8925)), t_say(:cur_cno_arc, 'admission', 'admitted', 5);
SELECT t_arrive(:cur_cno_pow, 'accepted'), t_arrive(:cur_cno_arc, 'accepted');
SELECT t_say(t_cur(:cur_cno), 'admission', 'refused', 4);
SELECT settle_now();
SELECT expect('statements-334 a point of a kind the place is admitted in shows before the lower kind''s it is refused in by its record''s rule',
  (SELECT ST_AsText(location) FROM places WHERE id = :cur_ref), 'POINT(12.493 41.8915)');
SELECT expect('statements-335 and by a curator''s no over the record''s own yes',
  (SELECT ST_AsText(location) FROM places WHERE id = :cur_cno), 'POINT(12.495 41.8925)');
ROLLBACK;

-- Manneken Pis in Public art, a site in Archaeology, and Saint Peter's Basilica in Places of worship, each a gated
-- source's accepted record (fixture ids, files) (ADR-0135 d1, ADR-0193 d4, ADR-0139 d2, ADR-0099 d1)
BEGIN;
SELECT t_place(41050) AS cur_mp, t_place(41051) AS cur_ar, t_place(41052) AS cur_sp \gset
SELECT t_record(3, 'Q4100050', :cur_mp) AS cur_mp_rec \gset
SELECT t_say(:cur_mp_rec, 'name', 'Manneken Pis (curation)'), t_say(:cur_mp_rec, 'admission', 'admitted', 3);
SELECT t_arrive(:cur_mp_rec, 'accepted');
SELECT t_say(:cur_mp_rec, 'type', 'sculpture', 3) AS cur_mp_t1 \gset
SELECT t_say(:cur_mp_rec, 'type', 'fountain', 3) AS cur_mp_t2 \gset
SELECT expect('statements-336 Public art''s first type, and its retype from sculpture to fountain within its words, pass the gate, each named',
  (SELECT string_agg(status || ':' || passed_as, ',' ORDER BY id) FROM claim_versions WHERE id IN (:cur_mp_t1, :cur_mp_t2)), 'accepted:type-first,accepted:type-within');
SELECT t_record(5, 'Q4100051', :cur_ar) AS cur_ar_rec \gset
SELECT t_say(:cur_ar_rec, 'name', 'Fixture site (curation)');
SELECT t_arrive(:cur_ar_rec, 'accepted');
SELECT t_say(:cur_ar_rec, 'type', 'site', 5) AS cur_ar_t \gset
SELECT expect('statements-337 Archaeology''s type still waits: its sources declare none', (SELECT status FROM claim_versions WHERE id = :cur_ar_t), 'proposed');
SELECT t_record(4, 'Q4100052', :cur_sp) AS cur_sp_rec \gset
SELECT t_say(:cur_sp_rec, 'name', 'Saint Peter''s Basilica', lng => 'en');
SELECT t_say(:cur_sp_rec, 'picture', 'https://commons.wikimedia.org/wiki/Special:FilePath/CUR10_basilica.jpg',
             cr => '{"author":"A (fixture)","license":"CC BY-SA 4.0","licenseUrl":null,"detailsUrl":null}');
SELECT t_arrive(:cur_sp_rec, 'accepted');
SELECT t_say(:cur_sp_rec, 'name', 'Saint Peter’s Basilica', lng => 'en') AS cur_sp_n2 \gset
SELECT t_say(:cur_sp_rec, 'name', 'Saint Peter’s Basilica, Vatican City', lng => 'en') AS cur_sp_n3 \gset
SELECT expect('statements-338 a typographic rewrite of the name passes, named', (SELECT status || ':' || passed_as FROM claim_versions WHERE id = :cur_sp_n2), 'accepted:typography');
SELECT expect('statements-339 the stored name followed by a qualifier passes, named', (SELECT status || ':' || passed_as FROM claim_versions WHERE id = :cur_sp_n3), 'accepted:qualifier');
SELECT t_say(:cur_sp_rec, 'picture', 'https://commons.wikimedia.org/wiki/Special:FilePath/CUR10_basilica.jpg',
             cr => '{"author":"B (fixture)","license":"CC BY-SA 4.0","licenseUrl":null,"detailsUrl":null}') AS cur_sp_p2 \gset
SELECT t_say(:cur_sp_rec, 'picture', 'https://commons.wikimedia.org/wiki/Special:FilePath/CUR10_basilica.jpg',
             cr => '{"author":"B (fixture)","license":null,"licenseUrl":null,"detailsUrl":null}') AS cur_sp_p3 \gset
SELECT expect('statements-340 a new credit of the same file passes under the licence it stated, and one that drops the licence waits',
  (SELECT string_agg(status || ':' || coalesce(passed_as, '-'), ',' ORDER BY id) FROM claim_versions WHERE id IN (:cur_sp_p2, :cur_sp_p3)), 'accepted:new-credit,proposed:-');
ROLLBACK;
-- The gate's typography class passes one way (ADR-0139 d2 narrowed by ADR-0160 d2): a source that drops a trailing
-- literal escape, mends one of the World Heritage list's defects or gives a name its first capital corrects the text;
-- one that adds an escape or a defect, or lowercases a capital, is asked. Each a gated source's rename of a stored name
BEGIN;
SELECT t_run(4);
CREATE TEMP TABLE ty_cases (n int, k text, was text, nw text, p int, rec int, v int);
INSERT INTO ty_cases (n, k, was, nw) VALUES
  (1, 'escape-added', 'Wieskirche', 'Wieskirche\n'),
  (2, 'escape-dropped', 'Maltepe Tumulus\t', 'Maltepe Tumulus'),
  (3, 'defect-mended', 'Southern Kamchatka" Regional Nature Park', 'Southern Kamchatka Regional Nature Park'),
  (4, 'defect-added', 'Shoal Tower, Kingston', 'Shoal Tower,Kingston'),
  (5, 'capital-given', 'place de la République', 'Place de la République'),
  (6, 'capital-taken', 'Place Vendôme', 'place Vendôme'),
  (7, 'own-capital', 'al-Azhar Mosque', 'Al-Azhar Mosque');
UPDATE ty_cases SET p = t_place(82100 + n);
UPDATE ty_cases SET rec = t_record(4, 'Q821000' || n, p);
SELECT count(t_say(rec, 'name', was, lng => 'en')) FROM ty_cases;
SELECT count(t_arrive(rec, 'accepted')) FROM ty_cases;
UPDATE ty_cases SET v = t_say(rec, 'name', nw, lng => 'en');
CREATE TEMP VIEW ty_seen AS
  SELECT t.n, t.k || '=' || v.status || ':' || coalesce(v.passed_as, '-') AS seen FROM ty_cases t JOIN claim_versions v ON v.id = t.v;
SELECT expect('statements-620 a trailing literal escape is typography one way: Wieskirche restated with a \n is asked, Maltepe Tumulus losing its \t passes',
  (SELECT string_agg(seen, ',' ORDER BY n) FROM ty_seen WHERE n IN (1, 2)), 'escape-added=proposed:-,escape-dropped=accepted:typography');
SELECT expect('statements-621 the list''s defects are typography one way: a stray quote mended passes, a comma''s space taken away is asked',
  (SELECT string_agg(seen, ',' ORDER BY n) FROM ty_seen WHERE n IN (3, 4)), 'defect-mended=accepted:typography,defect-added=proposed:-');
SELECT expect('statements-622 a name''s first capital is typography one way, and never over a first word with a capital of its own',
  (SELECT string_agg(seen, ',' ORDER BY n) FROM ty_seen WHERE n IN (5, 6, 7)), 'capital-given=accepted:typography,capital-taken=proposed:-,own-capital=proposed:-');
ROLLBACK;

-- Yellowstone's OpenStreetMap polygon corrected at one edge by a curator (fixture boxes) (ADR-0059 d3)
BEGIN;
SELECT t_place(41060) AS cur_ys \gset
SELECT t_say(t_record(12, 'Q4100060', :cur_ys), 'location', pt(-110.5885, 44.4280));
SELECT t_record(13, 'relation/4100060', :cur_ys) AS cur_ys_osm \gset
SELECT t_say(:cur_ys_osm, 'outline', ST_AsText(box(-111.15, 44.13, -109.83, 45.11))) AS cur_ys_ol \gset
SELECT t_arrive(:cur_ys_osm, 'accepted');
SELECT t_say(t_cur(:cur_ys), 'outline', ST_AsText(box(-111.15, 44.13, -109.80, 45.11)), ans => :cur_ys_ol);
SELECT settle_now();
SELECT expect('statements-341 a curator''s correction of OpenStreetMap''s outline is shown and still credited to OpenStreetMap',
  (SELECT (outline IS NOT NULL) || '/' || extent_source FROM places WHERE id = :cur_ys), 'true/13');
ROLLBACK;

-- the Arabian Oryx Sanctuary (fixture reference), delisted in 2007, written by its run with no status (ADR-0217 d10)
BEGIN;
SELECT t_place(41070) AS cur_oryx, t_place(41071) AS cur_wh2 \gset
SELECT t_record(1, '4104', :cur_oryx) AS cur_oryx_rec \gset
SELECT t_say(:cur_oryx_rec, 'name', 'Arabian Oryx Sanctuary (curation)');
SELECT t_say(:cur_oryx_rec, 'listed', NULL, 1, '1994', '2007');
SELECT expect('statements-342 a World Heritage record read while its list no longer held the site waits for a curator, whatever its writer sent',
  (SELECT status FROM records WHERE id = :cur_oryx_rec) || '/' || (SELECT count(*) FROM queue WHERE ask = 'arrival' AND record_id = :cur_oryx_rec), 'proposed/1');
SELECT t_record(1, '4105', :cur_wh2) AS cur_wh2_rec \gset
SELECT t_say(:cur_wh2_rec, 'listed', NULL, 1, '1994');
SELECT expect('statements-343 a site its list holds arrives accepted', (SELECT status FROM records WHERE id = :cur_wh2_rec), 'accepted');
ROLLBACK;

-- a curator's viewpoint at Ponta de São Lourenço, stated a point before its coordinate (fixture) (ADR-0218 d5)
BEGIN;
SELECT t_place(41090) AS cur_vp \gset
SELECT t_say(t_cur(:cur_vp), 'name', 'Ponta de São Lourenço viewpoint (curation)'), t_say(t_cur(:cur_vp), 'shape', 'point');
SELECT settle_now();
SELECT expect('statements-344 a curator''s point with no coordinate yet shows as none, and is asked',
  (SELECT shape FROM places WHERE id = :cur_vp) || '/' || (SELECT string_agg(ask, ',') FROM queue WHERE place_id = :cur_vp), 'none/unpinned');
SELECT t_say(t_cur(:cur_vp), 'location', pt(-16.7180, 32.7450));
SELECT settle_now();
SELECT expect('statements-345 given its coordinate, it is a point with its pin, and nothing is asked',
  (SELECT shape || '/' || (location IS NOT NULL) FROM places WHERE id = :cur_vp) || '/' || (SELECT count(*) FROM queue WHERE place_id = :cur_vp), 'point/true/0');
ROLLBACK;

-- Naqsh-e Jahan Square, an area holding its own outline (fixture box), its source's coordinate moved 500 m within it
-- (ADR-0218 d4)
BEGIN;
SELECT t_place(41091) AS cur_nj \gset
SELECT t_record(9, 'Q4100091', :cur_nj) AS cur_nj_rec \gset
SELECT t_say(:cur_nj_rec, 'name', 'Naqsh-e Jahan Square (curation)'), t_say(:cur_nj_rec, 'admission', 'admitted', 9);
SELECT t_say(:cur_nj_rec, 'location', pt(51.6777, 32.6590)), t_say(:cur_nj_rec, 'outline', ST_AsText(box(51.6745, 32.6520, 51.6800, 32.6630)));
SELECT t_say(:cur_nj_rec, 'type', 'square', 9);
SELECT t_arrive(:cur_nj_rec, 'accepted');
SELECT settle_now();
SELECT t_say(:cur_nj_rec, 'location', pt(51.6770, 32.6545)) AS cur_nj_mv \gset
SELECT expect('statements-346 a move of the square''s coordinate its own outline still holds passes, named: no curator is asked which point is the square',
  (SELECT shape FROM places WHERE id = :cur_nj) || '/' || (SELECT status || ':' || passed_as FROM claim_versions WHERE id = :cur_nj_mv), 'area/accepted:own-ground');
ROLLBACK;

-- Wikidata says the Taj Mahal is "based on" Humayun's Tomb, inspiration and no copy (fixture item)
BEGIN;
SELECT t_place(41092) AS cur_taj, t_place(41093) AS cur_hum \gset
SELECT t_say(t_record(12, 'Q4100092', :cur_taj), 'replica_of', :cur_hum::text) AS cur_taj_rep \gset
SELECT expect('statements-347 a source''s replica_of waits for a curator', (SELECT status FROM claim_versions WHERE id = :cur_taj_rep), 'proposed');
ROLLBACK;

-- Hadrian's Wall as OpenStreetMap's record states it, a line with its own line along the wall, its forts
-- Housesteads and Birdoswald (17 km apart) its parts and no curator's word on it: a source's shape for a whole whose
-- parts lie far apart is none only while the whole holds no line or outline of its own (fixture ids and line)
BEGIN;
\set l1m1c_hw 51100
\set l1m1c_hs 51101
\set l1m1c_bo 51102
INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (:l1m1c_hw), (:l1m1c_hs), (:l1m1c_bo);
SELECT t_say(t_cur(:l1m1c_hs), 'location', pt(-2.3313, 55.0131)), t_say(t_cur(:l1m1c_bo), 'location', pt(-2.6022, 54.9894));
SELECT count(t_say(t_cur(x), 'part_of', :l1m1c_hw::text, skey => 'wall', rl => 'component')) FROM unnest(ARRAY[:l1m1c_hs, :l1m1c_bo]) x;
-- stated before the arrival is answered, as a run's first read is: its versions stand with the record
SELECT t_record(13, 'way/5110001', :l1m1c_hw) AS l1m1c_osm \gset
SELECT t_say(:l1m1c_osm, 'name', 'Hadrian''s Wall (placing)');
SELECT t_say(:l1m1c_osm, 'shape', 'line') AS l1m1c_sh \gset
SELECT t_say(:l1m1c_osm, 'line', 'LINESTRING(-2.6020 54.9890, -2.4510 55.0010, -2.3310 55.0130)');
SELECT t_arrive(:l1m1c_osm, 'accepted');
SELECT settle_now();
SELECT expect('statements-348 OpenStreetMap states the wall a line and holds its line along it, its forts 17 km apart: no curator''s word, and the wall stays a line with its pin on its line, no serial object',
  (SELECT status FROM claim_versions WHERE id = :l1m1c_sh) || '/'
  || (SELECT shape || '/' || coalesce(ST_DWithin(location, line, 1e-9), false) || '/' || is_serial FROM places WHERE id = :l1m1c_hw),
  'accepted/line/true/false');
ROLLBACK;

-- Aachen Cathedral, held twice (UNESCO's record and a Places of worship record of the same church), merged on a
-- curator's "same". A later run of Places of worship meets a new Wikidata item of the cathedral (a split item; fixture)
-- and its writer, holding the duplicate's id from a page read before the fold, writes the item and its record there:
-- refused at the commit, since the record would sit on a place no reader shows (ADR-0086). Written on Aachen, it passes
BEGIN;
INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (63001), (63002);
SELECT t_record(1, '6301', 63001) AS placed_aa_rec \gset
SELECT t_say(:placed_aa_rec, 'name', 'Aachen Cathedral (placed)'), t_say(:placed_aa_rec, 'listed', NULL, 1, '1978');
SELECT t_record(4, 'Q63000002', 63002) AS placed_dup_rec \gset
SELECT t_say(:placed_dup_rec, 'name', 'Aachen Cathedral (placed)'), t_say(:placed_dup_rec, 'admission', 'admitted', 4);
SELECT t_arrive(:placed_dup_rec, 'accepted');
SELECT settle_now();
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', 63001, 63002, 'similar', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS placed_aa_q \gset
WITH m AS (UPDATE identifiers SET place_id = 63001 WHERE place_id = 63002 RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) SELECT id, 63002, 63001, 'merge', :placed_aa_q, 1 FROM m;
UPDATE places SET merged_into_id = 63001 WHERE id = 63002;
SET CONSTRAINTS places_merge_guard, identifiers_guard IMMEDIATE;
SELECT settle_now();
SET CONSTRAINTS identifiers_guard DEFERRED;
SAVEPOINT placed_split;
SELECT t_record(4, 'Q63000003', 63002) IS NOT NULL AS placed_split_written;
SELECT expect_error('statements-349 a new item of Aachen Cathedral and its record, written on the duplicate folded into it, are refused at the commit: the record would sit on a place no reader shows',
  'SET CONSTRAINTS identifiers_guard IMMEDIATE', '23514');
ROLLBACK TO SAVEPOINT placed_split;
SELECT t_record(4, 'Q63000003', 63001) IS NOT NULL AS placed_split_written;
SELECT t_try('SET CONSTRAINTS identifiers_guard IMMEDIATE') AS placed_split_commit \gset
SELECT t_try('SELECT settle_now()') AS placed_split_settle \gset
SELECT expect('statements-350 written on Aachen itself, the place the duplicate was folded into, the item and its record pass, and Aachen is a World Heritage Site and a place of worship',
  :'placed_split_commit' || '/' || :'placed_split_settle'
  || '/' || (SELECT string_agg(kind_id::text, ',' ORDER BY kind_id) FROM memberships WHERE place_id = 63001 AND offered_days @> today_day())
  || '/' || (SELECT count(*) FROM identifiers WHERE place_id = 63002), 'ok/ok/1,4/0');
ROLLBACK;

-- A removal of an identifier is a curator's word (ADR-0200 d4): it passes only beside a merge that brings the same item
-- to its subject in the same transaction. Cellini's Perseus with the Head of Medusa (63063, a work) refers to the
-- statue's item (a row no curator spoke of), and Public art's place of the statue (63064) identifies by it; a curator
-- hands the place over to the work, the work's referring row deleted beside it: no merge, refused at the commit.
-- The Khajuraho Group of Monuments (63060) refers to the temples' item, which Places of worship's place of the temples
-- (63061) identifies by; on an earlier day the two merged on a curator's "same", the referring row giving way to the
-- item, then the item was separated to a place of its own (63062) and the site referred to it again (each step
-- checked as its commit checks it, and its moves dated a day back). Today the item is moved back to the site by a
-- separation, the site's referring row deleted beside it: the earlier merge brings it there no more, so refused
BEGIN;
INSERT INTO works (id) OVERRIDING SYSTEM VALUE VALUES (63063);
INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (63060), (63061), (63062), (63064);
INSERT INTO identifiers (scheme, value, role, work_id) VALUES ('wikidata', 'Q63000063', 'refers', 63063);
INSERT INTO identifiers (scheme, value, place_id) VALUES ('wikidata', 'Q63000063', 63064) RETURNING id AS placed_ps_item \gset
INSERT INTO identifiers (scheme, value, role, place_id) VALUES ('wikidata', 'Q63000060', 'refers', 63060);
INSERT INTO identifiers (scheme, value, place_id) VALUES ('wikidata', 'Q63000060', 63061) RETURNING id AS placed_kh_item \gset
SET CONSTRAINTS identifiers_guard, identifiers_delete_guard, places_merge_guard IMMEDIATE;
SET CONSTRAINTS identifiers_guard, identifiers_delete_guard, places_merge_guard DEFERRED;
SAVEPOINT placed_ps;
DELETE FROM identifiers WHERE work_id = 63063 AND scheme = 'wikidata' AND value = 'Q63000063';
INSERT INTO identifier_moves (identifier_id, from_place_id, to_work_id, cause, moved_by) VALUES (:placed_ps_item, 63064, 63063, 'hand_over', 1);
SELECT expect_error('statements-351 the Perseus''s referring row deleted beside a curator''s hand-over of the statue''s place to the work is refused at the commit: a hand-over is no merge',
  'SET CONSTRAINTS identifiers_delete_guard IMMEDIATE', '23514');
ROLLBACK TO SAVEPOINT placed_ps;
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', 63060, 63061, 'item', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS placed_kh_q \gset
DELETE FROM identifiers WHERE place_id = 63060 AND scheme = 'wikidata' AND value = 'Q63000060';
UPDATE identifiers SET place_id = 63060 WHERE id = :placed_kh_item;
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) VALUES (:placed_kh_item, 63061, 63060, 'merge', :placed_kh_q, 1);
UPDATE places SET merged_into_id = 63060 WHERE id = 63061;
SET CONSTRAINTS identifiers_guard, identifiers_delete_guard, places_merge_guard IMMEDIATE;
SET CONSTRAINTS identifiers_guard, identifiers_delete_guard DEFERRED;
UPDATE identifiers SET place_id = 63062 WHERE id = :placed_kh_item;
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, moved_by) VALUES (:placed_kh_item, 63060, 63062, 'separation', 1);
INSERT INTO identifiers (scheme, value, role, place_id) VALUES ('wikidata', 'Q63000060', 'refers', 63060);
SET CONSTRAINTS identifiers_guard, identifiers_delete_guard IMMEDIATE;
SET CONSTRAINTS identifiers_guard, identifiers_delete_guard DEFERRED;
UPDATE identifier_moves SET moved_at = moved_at - interval '1 day' WHERE identifier_id = :placed_kh_item;
DELETE FROM identifiers WHERE place_id = 63060 AND scheme = 'wikidata' AND value = 'Q63000060' AND role = 'refers';
UPDATE identifiers SET place_id = 63060 WHERE id = :placed_kh_item;
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, moved_by) VALUES (:placed_kh_item, 63062, 63060, 'separation', 1);
SELECT expect_error('statements-352 the site''s referring row deleted beside today''s separation of the item back to it is refused: the merge that once brought the item there is an earlier day''s',
  'SET CONSTRAINTS identifiers_delete_guard IMMEDIATE', '23514');
ROLLBACK;

-- A statement is written only of a subject its scope fits: a curator's kind answer on Rodin's The Thinker (63070, a
-- work) names its kind (#1753). Places of worship states Hagia Sophia's name anew while "Hagia Sophia" stands accepted;
-- a curator refuses the new name, then takes the no back: the newer accepted, the older is retracted, and the place
-- is named by the newer
BEGIN;
INSERT INTO works (id) OVERRIDING SYSTEM VALUE VALUES (63070);
SELECT t_cur_work(63070) AS placed_thinker_rec \gset
SELECT expect_error('statements-353 a kind answer on The Thinker that names no kind is refused, never kept moot',
  format('INSERT INTO claims (record_id, field, statement_key) VALUES (%s, %L, %L)', :placed_thinker_rec, 'kind_answer', ''), '23514');
INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (63071);
SELECT t_record(4, 'Q63000071', 63071) AS placed_hs_rec \gset
SELECT t_say(:placed_hs_rec, 'name', 'Hagia Sophia') AS placed_hs_v1 \gset
SELECT t_arrive(:placed_hs_rec, 'accepted');
SELECT settle_now();
SELECT t_say(:placed_hs_rec, 'name', 'Ayasofya-i Kebir Camii') AS placed_hs_v2 \gset
SELECT t_answer(:placed_hs_v2, 'refused');
SELECT settle_now();
SELECT name AS placed_hs_named FROM places WHERE id = 63071 \gset
SELECT t_try(format('SELECT t_answer(%s, %L)', :placed_hs_v2, 'accepted')) AS placed_hs_take \gset
SELECT t_try('SELECT settle_now()') AS placed_hs_settle \gset
SELECT expect('statements-354 the refusal of "Ayasofya-i Kebir Camii" taken back while "Hagia Sophia" stands accepted retracts "Hagia Sophia", naming the curator, and the place is named anew',
  :'placed_hs_named' || '/' || :'placed_hs_take' || '/' || :'placed_hs_settle'
  || '/' || (SELECT status || ':' || (retracted_at IS NOT NULL) || ':' || coalesce(retracted_by::text, '-') FROM claim_versions WHERE id = :placed_hs_v1)
  || '/' || (SELECT status FROM claim_versions WHERE id = :placed_hs_v2) || '/' || (SELECT name FROM places WHERE id = 63071),
  'Hagia Sophia/ok/ok/accepted:true:1/accepted/Ayasofya-i Kebir Camii');
ROLLBACK;
SELECT coalesce(max(id), 0) AS st_runs0 FROM runs \gset
-- Publishing a site's arrival publishes its own waiting component lines and no other site's: with UNESCO gated, the
-- Churches of Chiloé's lines wait in the component source beside the Frontiers of the Roman Empire's, and accepting the
-- first site's arrival accepts the first's lines alone
BEGIN;
UPDATE sources SET gated = true WHERE id = 1;
SELECT t_place() AS st_ga, t_place() AS st_gb, t_place() AS st_l1, t_place() AS st_l2 \gset
SELECT t_record(1, '7511', :st_ga) AS st_ra, t_record(1, '7512', :st_gb) AS st_rb \gset
SELECT t_say(:st_ra, 'name', 'Churches of Chiloé (fixture)'), t_say(:st_rb, 'name', 'Frontiers of the Roman Empire (fixture)');
SELECT t_say(t_record(10, '7511-001#1', :st_l1), 'part_of', :st_ga::text, skey => '7511', rl => 'component'),
       t_say(t_record(10, '7512-001#1', :st_l2), 'part_of', :st_gb::text, skey => '7512', rl => 'component');
SELECT expect('statements-701 both sites and both lines arrive waiting',
  (SELECT string_agg(r.status, ',' ORDER BY r.source_id, r.id) FROM records r WHERE r.id IN (:st_ra, :st_rb) OR (r.source_id = 10 AND r.place_id IN (:st_l1, :st_l2))), 'proposed,proposed,proposed,proposed');
SELECT t_arrive(:st_ra, 'accepted');
SELECT expect('statements-702 the first site''s arrival accepted publishes its own component line and leaves the other site''s line waiting',
  (SELECT string_agg(r.status, ',' ORDER BY r.source_id, r.id) FROM records r WHERE r.id IN (:st_ra, :st_rb) OR (r.source_id = 10 AND r.place_id IN (:st_l1, :st_l2))), 'accepted,proposed,accepted,proposed');
ROLLBACK;

-- A refused value is never asked again, a refused value with other months is: a curator refused that humpback whales
-- are seen off Húsavík from June to August; a source that later says April to October is asked
BEGIN;
SELECT t_place() AS st_whale, t_place() AS st_hus \gset
SELECT t_say(t_cur(:st_whale), 'name', 'Humpback whale (fixture)'), t_say(t_cur(:st_whale), 'is_class');
SELECT t_record(12, 'Q75000061', :st_hus) AS st_hus_rec \gset
SELECT t_say(:st_hus_rec, 'name', 'Húsavík (fixture)');
SELECT t_say(:st_hus_rec, 'part_of', :st_whale::text, rl => 'seen_here', skey => 'whale', mth => '06/08') AS st_whale_v1 \gset
SELECT t_answer(:st_whale_v1, 'refused');
SELECT (t_say(:st_hus_rec, 'part_of', :st_whale::text, rl => 'seen_here', skey => 'whale', mth => '06/08') IS NULL)::text AS st_again,
       coalesce(t_say(:st_hus_rec, 'part_of', :st_whale::text, rl => 'seen_here', skey => 'whale', mth => '04/10')::text, 'none') AS st_whale_v2 \gset
SELECT expect('statements-703 the refused months stated again are no version, and other months are a new one, asked',
  :'st_again' || '/' || coalesce((SELECT v.status || ':' || v.months FROM claim_versions v WHERE v.id::text = :'st_whale_v2'), 'none'), 'true/proposed:04/10');
ROLLBACK;
SELECT expect('statements-704 the part leaves nothing behind',
  (SELECT count(*) FROM identifiers WHERE value IN ('7511', '7512', '7511-001#1', '7512-001#1', 'Q75000061')) || '/' || (SELECT count(*) FROM runs WHERE id > :st_runs0), '0/0');
-- A curator's batch of answers publishes every answered site's waiting component lines, read once for the batch: one
-- statement accepting the Churches of Chiloé and the Frontiers of the Roman Empire publishes both sites' lines, and
-- leaves waiting the line of the Wadden Sea, whose arrival the statement did not answer; a statement that moves no
-- arrival publishes nothing
BEGIN;
UPDATE sources SET gated = true WHERE id = 1;
SELECT t_place() AS pf_ga, t_place() AS pf_gb, t_place() AS pf_gc, t_place() AS pf_l1, t_place() AS pf_l2, t_place() AS pf_l3 \gset
SELECT t_record(1, '8801', :pf_ga) AS pf_ra, t_record(1, '8802', :pf_gb) AS pf_rb, t_record(1, '8803', :pf_gc) AS pf_rc \gset
SELECT t_say(:pf_ra, 'name', 'Churches of Chiloé (fixture)'), t_say(:pf_rb, 'name', 'Frontiers of the Roman Empire (fixture)'),
       t_say(:pf_rc, 'name', 'Wadden Sea (fixture)');
SELECT t_say(t_record(10, '8801-001#1', :pf_l1), 'part_of', :pf_ga::text, skey => '8801', rl => 'component'),
       t_say(t_record(10, '8802-001#1', :pf_l2), 'part_of', :pf_gb::text, skey => '8802', rl => 'component'),
       t_say(t_record(10, '8803-001#1', :pf_l3), 'part_of', :pf_gc::text, skey => '8803', rl => 'component');
UPDATE records SET missing_since = now() WHERE id IN (:pf_ra, :pf_rb, :pf_rc);
SELECT (SELECT string_agg(r.status, ',' ORDER BY r.place_id) FROM records r WHERE r.source_id = 10 AND r.place_id IN (:pf_l1, :pf_l2, :pf_l3)) AS pf_moved_none \gset
UPDATE records SET status = 'accepted', decided_by = 1 WHERE id IN (:pf_ra, :pf_rb);
SELECT expect('statements-952 one statement answering two sites'' arrivals publishes both sites'' waiting component lines and no other site''s; a statement that moves no arrival publishes none',
  :'pf_moved_none' || ' / ' || (SELECT string_agg(r.status, ',' ORDER BY r.source_id, r.place_id) FROM records r
                                 WHERE r.id IN (:pf_ra, :pf_rb, :pf_rc) OR (r.source_id = 10 AND r.place_id IN (:pf_l1, :pf_l2, :pf_l3))),
  'proposed,proposed,proposed / accepted,accepted,proposed,accepted,accepted,proposed');
ROLLBACK;
SELECT expect('statements-953 the batch''s case leaves nothing behind',
  (SELECT count(*) FROM identifiers WHERE value ~ '^880[1-3](-|$)') || '/' || (SELECT count(*) FROM runs WHERE id > :st_runs0), '0/0');
-- Statistics follow a bulk write: statistics read while claim_versions was empty (a database-wide ANALYZE before a
-- first import) are cleared by the first statement writing it, and read again by each statement that outgrows them,
-- which drops the plans kept from the load's first rows. The case empties claim_versions and analyzes it
-- so, states 1,100 places' values a statement at a time as a run's driver does, settles them as the commit does (the
-- table now far larger than its statistics read), then states 200 places more and counts the scans of claim_versions those statements made
BEGIN;
TRUNCATE claim_versions CASCADE;
ANALYZE claim_versions;
CREATE TEMP TABLE bulk_fresh AS SELECT i, t_place() AS p FROM generate_series(1, 1300) i;
ALTER TABLE bulk_fresh ADD COLUMN rec int;
UPDATE bulk_fresh SET rec = t_record(3, 'Q76' || lpad(i::text, 7, '0'), p);
SELECT relpages || '/' || reltuples AS bulk_stats0 FROM pg_class WHERE oid = 'claim_versions'::regclass \gset
SELECT count(t_say(rec, 'name', 'a fountain (fixture) ' || i)) FROM bulk_fresh WHERE i <= 1100;
SELECT settle_now();
SELECT seq_scan AS bulk_seq0 FROM pg_stat_xact_user_tables WHERE relname = 'claim_versions' \gset
SELECT count(t_say(rec, 'name', 'a fountain (fixture) ' || i)) FROM bulk_fresh WHERE i > 1100;
-- the scans are counted before the case's own count of the table, which is one
SELECT seq_scan - :bulk_seq0 AS bulk_seq1 FROM pg_stat_xact_user_tables WHERE relname = 'claim_versions' \gset
SELECT expect('statements-801 on statistics read empty, after a bulk write the statistics read the table within half its size and the gates probe by index: 200 more places stated one value a statement never scan claim_versions',
  :'bulk_stats0' || '/' || (SELECT reltuples * 2 >= (SELECT count(*) FROM claim_versions) FROM pg_class WHERE oid = 'claim_versions'::regclass)::text || '/' || :bulk_seq1,
  '0/0/true/0');
ROLLBACK;
SELECT expect('statements-802 the case leaves nothing: no fixture identifier, no work table, claim_versions holding rows again',
  (SELECT count(*) FROM identifiers WHERE value ~ '^Q76[0-9]{7}$') || '/' || (to_regclass('pg_temp.bulk_fresh') IS NULL)
  || '/' || (SELECT count(*) > 0 FROM claim_versions), '0/true/true');

-- A gated source's held change restated by its next run is no new version: the newest version of the statement is the
-- open proposal, so the restatement writes nothing and that proposal stays the one a curator answers (the
-- Mosque-Cathedral of Córdoba renamed by Places of worship). Fixtures: place 89201, item Q8920001.
BEGIN;
SELECT t_place(89201) AS gs_cordoba \gset
SELECT t_record(4, 'Q8920001', :gs_cordoba) AS gs_rec \gset
SELECT t_say(:gs_rec, 'name', 'Mosque-Cathedral of Córdoba (fixture)'), t_say(:gs_rec, 'admission', 'admitted', 4);
SELECT t_arrive(:gs_rec, 'accepted');
SELECT t_run(4) IS NOT NULL;
SELECT t_say(:gs_rec, 'name', 'Mezquita of Córdoba (fixture)') AS gs_held \gset
SELECT t_run(4) IS NOT NULL;
SELECT expect('statements-980 a gated source''s held change restated by its next run is no new version: the proposal stays the one a curator answers',
  (SELECT status FROM claim_versions WHERE id = :gs_held) || '/' || (t_say(:gs_rec, 'name', 'Mezquita of Córdoba (fixture)') IS NULL)::text
  || '/' || (SELECT count(*) FROM claim_versions v JOIN claims c ON c.id = v.claim_id WHERE c.record_id = :gs_rec AND c.field = 'name'),
  'proposed/true/2');
ROLLBACK;
SELECT expect('statements-981 the held change''s case leaves nothing behind',
  (SELECT count(*) FROM identifiers WHERE value = 'Q8920001') || '/' || (SELECT count(*) FROM places WHERE id = 89201), '0/0');
