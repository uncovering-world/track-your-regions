-- smoke/06-entities-sources.sql: Entities (model.sql § 7), a place from its sources: Cologne Cathedral and the Struve
-- Geodetic Arc, a merge and the curated values after it, a works run, the settle at the commit, and the timed facts of
-- a closure, a season and an event.
-- It runs under the provider's mirror, before the canon's first release. Its cases that read the canon's releases are
-- in smoke/18-entities.sql.
-- It holds ADR-0043, ADR-0217.
-- Cases entities-001 to entities-057, entities-975.
-- It needs from earlier files:
--   smoke/02-time.sql: the temporary table q_places
--   smoke/04-regions.sql: the variables :n_se, :n_wva
-- and smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- ---------------------------------------------------------------- Cologne Cathedral, two sources, one place
BEGIN;
SELECT t_place() AS cologne \gset
SELECT t_record(1, '292bis', :cologne) AS cologne_unesco \gset
-- UNESCO's own match through Wikidata P757: the same place (ADR-0043); written by the record writer
INSERT INTO identifiers (scheme, value, place_id) VALUES ('wikidata', 'Q4176', :cologne);
SELECT t_say(:cologne_unesco, 'name', 'Cologne Cathedral');
SELECT t_say(:cologne_unesco, 'location', pt(6.9583, 50.9413));
SELECT t_say(:cologne_unesco, 'listed', NULL, 1, '1996-12');
SELECT t_say(:cologne_unesco, 'danger', NULL, 1, '2004-07', '2006-07');
SELECT t_say(:cologne_unesco, 'criterion', c, 1, skey => c) FROM unnest(ARRAY['i', 'ii', 'iv']) c;
SELECT t_say(:cologne_unesco, 'area_ha', '1.0', 1) AS area_v1 \gset
SELECT expect('entities-001 nothing is settled before the commit', coalesce((SELECT name FROM places WHERE id = :cologne), '(null)'), '(null)');
COMMIT;
SELECT expect('entities-002 settled at commit', (SELECT name FROM places WHERE id = :cologne), 'Cologne Cathedral');
SELECT expect('entities-003 a World Heritage Site today', offered(:cologne, 1, today_day())::text, 'true');
-- the Danger List stays are a World Heritage membership's dated statements, settled into its inscription, read by places_in_danger()
SELECT expect('entities-004 on the Danger List on 2005-06-01', t_in_danger(:cologne, d('2005-06-01'))::text, 'true');
SELECT expect('entities-005 not on it today', t_in_danger(:cologne, today_day())::text, 'false');
SELECT expect('entities-006 criteria', (SELECT array_to_string(criteria, ',') FROM world_heritage_inscriptions WHERE place_id = :cologne), 'i,ii,iv');
-- the Places of worship run (gated) finds the place by its identifier: no second place, and its record arrives proposed
BEGIN;
SELECT t_run(4) AS pow_run \gset
SELECT t_record(4, 'Q4176') AS cologne_pow \gset
SELECT t_say(:cologne_pow, 'name', 'Cologne Cathedral');
SELECT t_say(:cologne_pow, 'description', 'cathedral in Cologne, Germany');
SELECT t_say(:cologne_pow, 'admission', 'admitted', 4, rsn => 'admitted-by-readers');
COMMIT;
SELECT expect('entities-007 the arrival waits: not a place of worship yet', (SELECT state || '/' || isempty(offered_days) FROM memberships WHERE place_id = :cologne AND kind_id = 4), 'waiting/true');
SELECT expect('entities-008 its description is held with it', coalesce((SELECT description FROM places WHERE id = :cologne), '(null)'), '(null)');
SELECT expect('entities-009 the queue asks it as an arrival, with its name', (SELECT ask || ':' || p.proposed_name FROM queue q JOIN places p ON p.id = q.place_id WHERE q.record_id = :cologne_pow), 'arrival:Cologne Cathedral');
SELECT expect('entities-010 the name shown is UNESCO''s (priority)', (SELECT source_id::text FROM shown_claims WHERE place_id = :cologne AND field = 'name'), '1');
SELECT t_arrive(:cologne_pow, 'accepted');
SELECT expect('entities-011 accepted: a place of worship today', offered(:cologne, 4, today_day())::text, 'true');
SELECT expect('entities-012 Wikidata''s description is shown, credited to its source', (SELECT description || ' / ' || description_source FROM places WHERE id = :cologne), 'cathedral in Cologne, Germany / 4');
SELECT expect('entities-013 the next run restates it: no version, no question', (SELECT (t_say(:cologne_pow, 'description', 'cathedral in Cologne, Germany') IS NULL)::text || '/' || (SELECT count(*) FROM queue WHERE place_id = :cologne)), 'true/0');

-- ---------------------------------------------------------------- the Struve Geodetic Arc and its parts
BEGIN;
SELECT t_place() AS arc \gset
SELECT t_record(1, '1187', :arc) AS arc_rec \gset
SELECT t_say(:arc_rec, 'name', 'Struve Geodetic Arc');
SELECT t_say(:arc_rec, 'listed', NULL, 1, '2005-07');
-- the UNESCO dataset gives every site a coordinate, a serial one too
SELECT t_say(:arc_rec, 'location', pt(26.72, 58.38));
SELECT t_run(10) AS comp_run \gset
-- four of its 34 stations, each a place with its component line (references are fixtures)
CREATE TEMP TABLE stations AS
SELECT s.*, t_place() AS place_id FROM (VALUES
    ('Fuglenes', 23.66, 70.67, '1187-001', 'NO'), ('Aavasaksa', 23.72, 66.39, '1187-002', 'FI'),
    ('Tartu Observatory', 26.72, 58.38, '1187-003', 'EE'), ('Rudi', 27.88, 48.32, '1187-004', 'MD')) s(nm, lon, lat, ref, cc);
ALTER TABLE stations ADD COLUMN rec int;
UPDATE stations SET rec = t_record(10, ref || '#1', place_id);
SELECT count(t_say(rec, 'name', nm)), count(t_say(rec, 'location', pt(lon, lat))), count(t_say(rec, 'component_ref', ref)),
       count(t_say(rec, 'country', cc, skey => cc)), count(t_say(rec, 'part_of', :arc::text, skey => '1187', rl => 'component'))
  FROM stations;
COMMIT;
SELECT place_id AS rudi FROM stations WHERE nm = 'Rudi' \gset
SELECT expect('entities-014 the arc reads N = 4 and has no dot of its own', (SELECT count(*) FILTER (WHERE leaf_days @> today_day()) FROM whole_leaves WHERE whole_id = :arc)::text || '/' || coalesce((SELECT ST_AsText(location) FROM places WHERE id = :arc), 'no dot'), '4/no dot');
SELECT expect('entities-015 its countries are where its stations stand', t_countries(:arc), 'EE,FI,MD,NO');
UPDATE records SET missing_since = t_now() WHERE place_id = :rudi AND source_id = 10;
SELECT expect('entities-016 a line the list stopped giving stays a part', (SELECT count(*) FROM whole_leaves WHERE whole_id = :arc)::text, '4');
-- a part that stands until a date counts before it and not after, with no sweep
BEGIN;
SELECT t_place() AS fx \gset
SELECT t_say(t_cur(:fx), 'name', 'Fixture station (stands until 2030-06-01)');
SELECT t_say(t_cur(:fx), 'part_of', :arc::text, skey => '1187', rl => 'component');
SELECT t_say(t_cur(:fx), 'stood', NULL, NULL, '1830', '2030-06-01');
COMMIT;
SELECT expect('entities-017 N = 5 on 2030-06-01 and 4 the day after, read with no job', (SELECT count(*) FILTER (WHERE leaf_days @> d('2030-06-01')) || '/' || count(*) FILTER (WHERE leaf_days @> d('2030-06-02')) FROM whole_leaves WHERE whole_id = :arc), '5/4');
-- an ungated source states "the arc is part of Rudi": a cycle. The run commits; the edge is left out and asked
SELECT t_record(12, 'Q990000003', :arc) AS arc_wd \gset
SELECT t_say(:arc_wd, 'part_of', :rudi::text, skey => 'Q-struve$p361', rl => 'component') AS cyc \gset
-- Rudi has no part yet, so a source's "part of Rudi" is a proposal a curator answers, ungated source or not
SELECT expect('entities-018 a part of a place with no parts waits for a curator', (SELECT status FROM claim_versions WHERE id = :cyc) || '/' || (SELECT ask FROM queue WHERE version_id = :cyc), 'proposed/proposal');
-- the curator accepts it by mistake: the cycle commits, and is left out and asked
SELECT t_answer(:cyc, 'accepted');
SELECT expect('entities-019 the cycle is no edge: listed, and asked', (SELECT reason FROM part_cycles WHERE version_id = :cyc) || '/' || (SELECT count(*) FROM whole_leaves WHERE whole_id = :arc) || '/' || (SELECT ask FROM queue WHERE version_id = :cyc), 'cycle/5/cycle');
SELECT t_rank(:arc_wd, 'part_of', 'deprecated', NULL, 'Q-struve$p361');
SELECT expect('entities-020 a curator deprecates it: nothing left to ask', (SELECT count(*) FROM queue WHERE version_id = :cyc)::text, '0');
SELECT t_rank(:arc_wd, 'part_of', 'normal', NULL, 'Q-struve$p361');
SELECT expect('entities-021 taking the deprecation back lists the cycle again, and fails nothing', (SELECT count(*) FROM part_cycles WHERE version_id = :cyc)::text, '1');
SELECT t_rank(:arc_wd, 'part_of', 'deprecated', NULL, 'Q-struve$p361');
SELECT expect_error('entities-022 a claim is never deleted, so no delete path skips the check', format('DELETE FROM claims WHERE record_id = %s', :arc_wd), '23514');
BEGIN;
CREATE TEMP TABLE chain AS SELECT g, t_place() AS id FROM generate_series(1, 6) g;
SELECT count(t_say(t_cur(c.id), 'part_of', p.id::text, skey => 'chain', rl => 'member')) FROM chain c JOIN chain p ON p.g = c.g - 1;
COMMIT;
SELECT expect('entities-023 a fifth step is left out and listed, the transaction stands', (SELECT reason || ':' || cardinality(path) FROM part_cycles pc JOIN chain c ON c.id = pc.part_id), 'depth:6');

-- ---------------------------------------------------------------- Q,
-- two items of one building, one source, on one place from the start. Each states its own standing; both are written
-- (no exclusion between records), and the lower record's is shown, not whichever row came first
BEGIN;
SELECT t_place() AS q_bldg \gset
INSERT INTO q_places VALUES (:q_bldg, 'two items');
SELECT t_run(12) AS q_wd_run1 \gset
SELECT t_record(12, 'Q' || (7400000 + :q_bldg), :q_bldg) AS q_bldg_a \gset
SELECT t_record(12, 'Q' || (7450000 + :q_bldg), :q_bldg) AS q_bldg_b \gset
SELECT t_say(:q_bldg_a, 'name', 'Fixture town hall (item A)');
SELECT t_say(:q_bldg_b, 'name', 'Fixture town hall (item B)');
SELECT t_say(:q_bldg_a, 'stood', NULL, NULL, '1850');
SELECT t_say(:q_bldg_b, 'stood', NULL, NULL, '1851');
COMMIT;
SELECT expect('entities-024 two items of one building both stand; the lower record''s standing and name are shown',
  (SELECT count(*) FROM claim_versions v JOIN claims c ON c.id = v.claim_id WHERE c.place_id = :q_bldg AND c.field = 'stood' AND v.retracted_at IS NULL AND v.status = 'accepted')
  || '/' || (SELECT day_label(lower(stood_days)) || '/' || name FROM places WHERE id = :q_bldg),
  '2/1850-01-01/Fixture town hall (item A)');

-- merging two places that each carry a standing of one source (the duplicates a merge exists for) commits; the survivor
-- holds both records. The folded place's open "missing" question follows its record to the survivor by the keys (M:
-- records, claims and questions follow the identifier)
BEGIN;
SELECT t_place() AS q_keep \gset
SELECT t_place() AS q_dupe \gset
INSERT INTO q_places VALUES (:q_keep, 'merge survivor'), (:q_dupe, 'merge folded');
SELECT t_record(12, 'Q' || (7400000 + :q_keep), :q_keep) AS q_keep_rec \gset
SELECT t_record(12, 'Q' || (7400000 + :q_dupe), :q_dupe) AS q_dupe_rec \gset
SELECT t_say(:q_keep_rec, 'name', 'Fixture mill');
SELECT t_say(:q_dupe_rec, 'name', 'Fixture mill (duplicate item)');
SELECT t_say(:q_keep_rec, 'stood', NULL, NULL, '1850');
SELECT t_say(:q_dupe_rec, 'stood', NULL, NULL, '1850');
UPDATE records SET missing_since = t_now() WHERE id = :q_dupe_rec;
INSERT INTO questions (ask, place_id, record_id, opener, opened_run_id) VALUES ('missing', :q_dupe, :q_dupe_rec, 'run', :q_wd_run1) RETURNING id AS q_dupe_missing \gset
COMMIT;
BEGIN;
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', :q_keep, :q_dupe, 'similar', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS q_dupe_pair \gset
WITH m AS (UPDATE identifiers SET place_id = :q_keep WHERE place_id = :q_dupe RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) SELECT id, :q_dupe, :q_keep, 'merge', :q_dupe_pair, 1 FROM m;
UPDATE places SET merged_into_id = :q_keep WHERE id = :q_dupe;
COMMIT;
SELECT expect('entities-025 a merge of two items of one source commits: one place, two records, one standing shown',
  (SELECT merged_into_id = :q_keep FROM places WHERE id = :q_dupe)::text || '/' || (SELECT count(*) FROM records WHERE place_id = :q_keep AND source_id = 12)
  || '/' || (SELECT day_label(lower(stood_days)) FROM places WHERE id = :q_keep) || '/' || (SELECT count(*) FROM memberships WHERE place_id = :q_dupe AND NOT isempty(offered_days)),
  'true/2/1850-01-01/0');
SELECT expect('entities-026 the folded place''s missing question followed its record to the survivor, and is asked there',
  (SELECT (place_id = :q_keep)::text FROM questions WHERE id = :q_dupe_missing) || '/' || (SELECT ask || ':' || (place_id = :q_keep) FROM queue WHERE question_id = :q_dupe_missing),
  'true/missing:true');

-- a fixture serial site of three lighthouses; the list stops giving the third line (it stays a part); the curator
-- answers "ended", deprecates the line's part_of and states its end, and N follows the date
BEGIN;
SELECT t_place() AS q_serial \gset
INSERT INTO q_places VALUES (:q_serial, 'serial whole');
SELECT t_record(1, '7402', :q_serial) AS q_serial_rec \gset
SELECT t_say(:q_serial_rec, 'name', 'Fixture serial site (three lighthouses)');
SELECT t_say(:q_serial_rec, 'listed', NULL, 1, '2004-07');
SELECT t_run(10) AS q_comp_run \gset
CREATE TEMP TABLE q_lights AS
SELECT l.*, t_place() AS place_id FROM (VALUES
    (1, 'Fixture lighthouse north', 8.10, 56.90), (2, 'Fixture lighthouse middle', 8.12, 56.50),
    (3, 'Fixture lighthouse south', 8.15, 56.10)) l(n, nm, lon, lat);
INSERT INTO q_places SELECT place_id, 'light ' || n FROM q_lights;
ALTER TABLE q_lights ADD COLUMN rec int;
UPDATE q_lights SET rec = t_record(10, '7402-00' || n || '#1', place_id);
SELECT count(t_say(rec, 'name', nm)), count(t_say(rec, 'location', pt(lon, lat))), count(t_say(rec, 'component_ref', '7402-00' || n)),
       count(t_say(rec, 'part_of', :q_serial::text, skey => '7402', rl => 'component')) FROM q_lights;
COMMIT;
SELECT place_id AS q_light1, rec AS q_light1_rec FROM q_lights WHERE n = 1 \gset
SELECT place_id AS q_light2 FROM q_lights WHERE n = 2 \gset
SELECT place_id AS q_light3, rec AS q_light3_rec FROM q_lights WHERE n = 3 \gset
BEGIN;
UPDATE records SET missing_since = t_now(), last_seen_run_id = :q_comp_run WHERE id = :q_light3_rec;
INSERT INTO questions (ask, place_id, record_id, opener, opened_run_id) VALUES ('missing', :q_light3, :q_light3_rec, 'run', :q_comp_run) RETURNING id AS q_light3_missing \gset
COMMIT;
SELECT expect('entities-027 a line the list stopped giving stays a part until a curator answers: N = 3, and the queue asks',
  (SELECT count(*) FILTER (WHERE leaf_days @> today_day()) FROM whole_leaves WHERE whole_id = :q_serial) || '/' || (SELECT ask FROM queue WHERE question_id = :q_light3_missing),
  '3/missing');
BEGIN;
UPDATE questions SET answer = 'ended', answered_by = 1, answered_at = now(), closed_at = now() WHERE id = :q_light3_missing;
SELECT t_rank(:q_light3_rec, 'part_of', 'deprecated', NULL, '7402');
SELECT t_say(t_cur(:q_light3), 'part_of', :q_serial::text, NULL, '2004-07', '2015-06-30', skey => 'curator-7402', rl => 'component');
COMMIT;
SELECT expect('entities-028 "ended": the third lighthouse counts in 2010, not today; N = 3 then, 2 now; nothing left to ask',
  (SELECT (leaf_days @> d('2010-06-01')) || '/' || (leaf_days @> today_day()) FROM whole_leaves WHERE whole_id = :q_serial AND leaf_id = :q_light3)
  || '/' || (SELECT count(*) FILTER (WHERE leaf_days @> d('2010-06-01')) || '/' || count(*) FILTER (WHERE leaf_days @> today_day()) FROM whole_leaves WHERE whole_id = :q_serial)
  || '/' || (SELECT count(*) FROM queue WHERE question_id = :q_light3_missing),
  'true/false/3/2/0');

BEGIN;
SET CONSTRAINTS places_merge_guard IMMEDIATE;
SELECT expect_error('entities-029 two lighthouses of one serial site are not merged without a curator''s "same"',
  format('UPDATE places SET merged_into_id = %s WHERE id = %s', :q_light2, :q_light1), '23514');
COMMIT;

-- a part shows its own picture and credit, the whole its own (fixture Commons files)
BEGIN;
SELECT t_say(t_cur(:q_light1), 'picture', 'https://commons.wikimedia.org/wiki/Special:FilePath/Fixture_lighthouse_north.jpg',
             cr => '{"author":"Fixture North","license":"CC BY-SA 4.0","licenseUrl":null,"detailsUrl":"https://commons.wikimedia.org/wiki/File:Fixture_lighthouse_north.jpg"}');
SELECT t_say(t_cur(:q_serial), 'picture', 'https://commons.wikimedia.org/wiki/Special:FilePath/Fixture_three_lighthouses.jpg',
             cr => '{"author":"Fixture Coast","license":"CC BY 4.0","licenseUrl":null,"detailsUrl":"https://commons.wikimedia.org/wiki/File:Fixture_three_lighthouses.jpg"}');
COMMIT;
SELECT expect('entities-030 a part holds its own picture and credit, the whole its own',
  (SELECT picture_credit->>'author' FROM places WHERE id = :q_light1) || ' | ' || (SELECT picture_credit->>'author' FROM places WHERE id = :q_serial)
  || ' | ' || coalesce((SELECT picture_credit->>'author' FROM places WHERE id = :q_light2), '(none)'),
  'Fixture North | Fixture Coast | (none)');

-- ---------------------------------------------------------------- curated values after a merge
-- the duplicate's curator record is the older one; its subtitle is given
-- first, the survivor's later; then the duplicate is folded into the survivor
BEGIN;
SELECT t_run(12);
SELECT t_place() AS u5s \gset
SELECT t_place() AS u5f \gset
SELECT t_say(t_record(12, 'Q7300006', :u5s), 'name', 'Merge survivor (fixture)');
SELECT t_say(t_record(12, 'Q7300007', :u5f), 'name', 'Merge duplicate (fixture)');
SELECT t_cur(:u5f) AS u5f_cur \gset
SELECT t_cur(:u5s) AS u5s_cur \gset
SELECT t_say(:u5f_cur, 'subtitle', 'subtitle the curator gave the duplicate');
COMMIT;
SELECT t_say(:u5s_cur, 'subtitle', 'subtitle the curator gave the survivor, later');
BEGIN;
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', :u5s, :u5f, 'curator', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS u5q \gset
WITH m AS (UPDATE identifiers SET place_id = :u5s WHERE place_id = :u5f RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) SELECT id, :u5f, :u5s, 'merge', :u5q, 1 FROM m;
UPDATE places SET merged_into_id = :u5s WHERE id = :u5f;
COMMIT;
SELECT expect('entities-031 merged: the survivor holds two curator records and shows the newest curator word, not the older record''s', (SELECT count(*) FROM records WHERE source_id = 11 AND place_id = :u5s) || '/' || (SELECT subtitle FROM places WHERE id = :u5s), '2/subtitle the curator gave the survivor, later');
SELECT t_say(:u5s_cur, 'subtitle', 'the curator edits the subtitle after the merge');
SELECT expect('entities-032 the curator edits the survivor after the merge: the edit shows', (SELECT subtitle FROM places WHERE id = :u5s), 'the curator edits the subtitle after the merge');
SELECT t_say(:u5f_cur, 'subtitle', 'a later edit, on the folded place''s curator record');
SELECT expect('entities-033 a later edit through the other curator record shows too: the newest word wins, whichever record holds it', (SELECT subtitle FROM places WHERE id = :u5s), 'a later edit, on the folded place''s curator record');
BEGIN;
WITH u AS (UPDATE identifier_moves SET undone_at = now(), undone_by = 1
            WHERE from_place_id = :u5f AND to_place_id = :u5s AND cause = 'merge' AND undone_at IS NULL
            RETURNING identifier_id, from_place_id)
UPDATE identifiers i SET place_id = u.from_place_id FROM u WHERE i.id = u.identifier_id;
UPDATE places SET merged_into_id = NULL WHERE id = :u5f;
-- the commit's guard, asked here: each identifier moves back with the undo of the move that brought it
SELECT expect('entities-975 a merge''s undo moves each identifier back with the undo of its move, and the guard lets it stand',
  t_try('SET CONSTRAINTS identifiers_guard IMMEDIATE'), 'ok');
COMMIT;
SELECT expect('entities-034 undone: each place shows its own curator''s latest subtitle', (SELECT string_agg(subtitle, ' | ' ORDER BY id) FROM places WHERE id IN (:u5s, :u5f)), 'the curator edits the subtitle after the merge | a later edit, on the folded place''s curator record');

-- the two subtitles in one transaction tie on asserted_at (now is the transaction's), so the shown rule falls to the
-- lower record, the duplicate's, and the survivor shows the duplicate's subtitle after the merge. The later word of the
-- transaction should win, as the newer version does within one record (claim_versions_supersede). shown_claims breaks
-- the tie: one transaction's curator words tie on now, and the later version wins
BEGIN;
SELECT t_run(12);
SELECT t_place() AS u5d_f \gset
SELECT t_place() AS u5d_s \gset
SELECT t_say(t_cur(:u5d_f), 'subtitle', 'subtitle the curator gave the duplicate');
SELECT t_say(t_cur(:u5d_s), 'subtitle', 'subtitle the curator gave the survivor');
SELECT t_say(t_record(12, 'Q7300016', :u5d_s), 'name', 'U5d survivor (fixture)');
SELECT t_say(t_record(12, 'Q7300017', :u5d_f), 'name', 'U5d duplicate (fixture)');
COMMIT;
BEGIN;
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', :u5d_s, :u5d_f, 'curator', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS u5d_q \gset
WITH m AS (UPDATE identifiers SET place_id = :u5d_s WHERE place_id = :u5d_f RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) SELECT id, :u5d_f, :u5d_s, 'merge', :u5d_q, 1 FROM m;
UPDATE places SET merged_into_id = :u5d_s WHERE id = :u5d_f;
COMMIT;
SELECT expect('entities-035 two curator words of one transaction: after the merge the survivor shows the later one, its own', (SELECT subtitle FROM places WHERE id = :u5d_s), 'subtitle the curator gave the survivor');

-- ---------------------------------------------------------------- two unqualified P625 statements of one item
-- the run's writer keys a single-valued field by its slot: the item's two GUIDs are two slots, '1' and '2' (t_key);
-- fixture items and points in Berlin
BEGIN;
SELECT t_run(2);
SELECT t_place() AS y2a \gset
SELECT t_record(2, 'Q7360002', :y2a) AS y2a_rec \gset
SELECT t_say(:y2a_rec, 'name', 'A museum that is fine (fixture)');
SELECT t_place() AS y2b \gset
SELECT t_record(2, 'Q7360003', :y2b) AS y2b_rec \gset
SELECT t_say(:y2b_rec, 'name', 'A museum with two coordinates (fixture)');
SELECT t_say(:y2b_rec, 'location', pt(13.40, 52.52), NULL, NULL, NULL, 'Q7360003$guid-1');
SELECT t_say(:y2b_rec, 'location', pt(13.41, 52.52), NULL, NULL, NULL, 'Q7360003$guid-2');
COMMIT;
SELECT expect('entities-036 the batch commits: both records stand, the second museum''s arrival and its overlap are asked', (SELECT count(*) FROM records WHERE id IN (:y2a_rec, :y2b_rec)) || '/' || (SELECT string_agg(ask, ',' ORDER BY ask) FROM queue WHERE place_id = :y2b), '2/arrival,overlap');
SELECT t_arrive(:y2a_rec, 'accepted');
SELECT t_arrive(:y2b_rec, 'accepted');
SELECT expect('entities-037 taken in: one pin, the newer, while the overlap stays asked', (SELECT round(ST_X(location)::numeric, 2)::text FROM places WHERE id = :y2b) || '/' || (SELECT string_agg(ask, ',') FROM queue WHERE place_id = :y2b), '13.41/overlap');

-- ---------------------------------------------------------------- a works run settles in one grouped pass
-- a museum works run past the 500 works that make settle_works analyse its table, settled at the commit of its
-- arrivals. Correctness only: the cost is measured apart. Real works at their real museums; the other 518 and the
-- Commons file are fixtures.
BEGIN;
SELECT t_run(2) AS r_museum_run \gset
SELECT t_place() AS r_rijks \gset
SELECT t_say(t_cur(:r_rijks), 'name', 'Rijksmuseum');
SELECT t_place() AS r_mauritshuis \gset
SELECT t_say(t_cur(:r_mauritshuis), 'name', 'Mauritshuis');
CREATE TEMP TABLE r_works AS SELECT g, t_work() AS id FROM generate_series(1, 520) g;
ALTER TABLE r_works ADD COLUMN rec int;
UPDATE r_works SET rec = t_record(2, 'Q' || (7690000 + id), NULL, id);
SELECT count(t_say(rec, 'name', CASE g WHEN 1 THEN 'The Night Watch' WHEN 2 THEN 'The Garden of Eden with the Fall of Man' ELSE 'Fixture work ' || g END)),
       count(t_say(rec, 'held_at', (CASE WHEN g % 2 = 1 THEN :r_rijks ELSE :r_mauritshuis END)::text, NULL, '1900', skey => 'venue'))
  FROM r_works;
SELECT t_say(rec, 'maker', 'Rembrandt', skey => 'Rembrandt', rl => 'artist') FROM r_works WHERE g = 1;
SELECT t_say(rec, 'maker', m.name, skey => m.name, rl => 'artist') FROM r_works, unnest(ARRAY['Peter Paul Rubens', 'Jan Brueghel the Elder']) WITH ORDINALITY m(name, o) WHERE g = 2 ORDER BY m.o;
SELECT t_say(rec, 'picture', 'https://commons.wikimedia.org/wiki/Special:FilePath/Night_Watch_fixture.jpg', cr => '{"author":"Rijksmuseum","license":"Public domain","licenseUrl":null,"detailsUrl":null}') FROM r_works WHERE g = 1;
COMMIT;
BEGIN;
SELECT count(*) FROM (SELECT t_arrive(rec, 'accepted') FROM r_works) x;
COMMIT;
SELECT expect('entities-038 520 works settled in one commit: each named and held at its museum', (SELECT count(*) FROM works w JOIN r_works r ON r.id = w.id WHERE w.name IS NOT NULL) || '/' || (SELECT count(*) FROM work_venues wv JOIN r_works r ON r.id = wv.work_id WHERE wv.days @> today_day()), '520/520');
SELECT expect('entities-039 two makers in the order stated, a picture with its credit', (SELECT array_to_string(makers, ' and ') FROM works w JOIN r_works r ON r.id = w.id WHERE r.g = 2) || ' / ' || (SELECT name || ' by ' || array_to_string(makers, ',') || ', ' || (picture_credit->>'author') FROM works w JOIN r_works r ON r.id = w.id WHERE r.g = 1), 'Peter Paul Rubens and Jan Brueghel the Elder / The Night Watch by Rembrandt, Rijksmuseum');
BEGIN;
SELECT t_say(t_cur_work((SELECT min(id) FROM r_works)), 'name', 'Work renamed (fixture)');
SELECT settle_now();
SELECT expect('entities-040 the works settle reads its shown versions through an index by work and field', (SELECT count(*) FROM pg_indexes WHERE schemaname = pg_my_temp_schema()::regnamespace::text AND tablename = 'settle_work_shown' AND indexdef LIKE '%(work_id, field)%')::text, '1');
ROLLBACK;

-- ---------------------------------------------------------------- after a merge the newest curator record wins
-- a duplicate and a survivor each hold a curator's subtitle, the duplicate's record the older (lower id) and its
-- subtitle the older too (fixture texts)
BEGIN;
SELECT t_place() AS r_dupl \gset
SELECT t_place() AS r_surv \gset
SELECT t_say(t_record(12, 'Q' || (7600000 + :r_dupl), :r_dupl), 'name', 'Sainte-Chapelle (duplicate fixture)');
SELECT t_say(t_record(12, 'Q' || (7600000 + :r_surv), :r_surv), 'name', 'Sainte-Chapelle');
COMMIT;
SELECT t_cur(:r_dupl) AS r_dupl_cur \gset
SELECT t_say(:r_dupl_cur, 'subtitle', 'royal chapel (the duplicate''s subtitle, fixture)');
SELECT t_cur(:r_surv) AS r_surv_cur \gset
SELECT t_say(:r_surv_cur, 'subtitle', 'Gothic royal chapel on the Île de la Cité (fixture)');
BEGIN;
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', :r_surv, :r_dupl, 'similar', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS r_sc_pair \gset
WITH m AS (UPDATE identifiers SET place_id = :r_surv WHERE place_id = :r_dupl RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) SELECT id, :r_dupl, :r_surv, 'merge', :r_sc_pair, 1 FROM m;
UPDATE places SET merged_into_id = :r_surv WHERE id = :r_dupl;
COMMIT;
SELECT expect('entities-041 merged: the survivor holds both curator records and shows its own, newer subtitle', (SELECT count(*) FROM records WHERE source_id = 11 AND place_id = :r_surv) || '/' || (SELECT subtitle FROM places WHERE id = :r_surv), '2/Gothic royal chapel on the Île de la Cité (fixture)');
SELECT t_say(:r_dupl_cur, 'subtitle', 'Gothic royal chapel, edited after the merge (fixture)');
SELECT expect('entities-042 an edit after the merge shows, whichever of the two records it lands on', (SELECT subtitle FROM places WHERE id = :r_surv), 'Gothic royal chapel, edited after the merge (fixture)');
SELECT t_say(:r_surv_cur, 'subtitle', 'Gothic royal chapel, edited again (fixture)');
SELECT expect('entities-043 and the next edit shows too', (SELECT subtitle FROM places WHERE id = :r_surv), 'Gothic royal chapel, edited again (fixture)');

-- ---------------------------------------------------------------- settle places at the commit, so a run names nothing unplaced
SELECT expect('entities-044 runs keeps no unplaced places', (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'runs' AND column_name LIKE 'unplaced%')::text, '0');

-- ---------------------------------------------------------------- a closure, a season and an occurrence are timed facts
-- the Pergamon Museum, Berlin: closed for its renovation since 23 October 2023, the hall of the altar to reopen in 2027;
-- the Pergamon Altar back on show there since 1959 (it was in Leningrad 1945-1958)
BEGIN;
SELECT t_place() AS n_perg \gset
SELECT t_record(2, 'Q' || (7260000 + :n_perg), :n_perg) AS n_perg_rec \gset
SELECT t_say(:n_perg_rec, 'name', 'Pergamon Museum');
SELECT t_say(:n_perg_rec, 'location', pt(13.3966, 52.5212));
SELECT t_say(:n_perg_rec, 'admission', 'admitted', 2);
SELECT t_work() AS n_altar \gset
SELECT t_record(12, 'Q' || (7270000 + :n_altar), NULL, :n_altar) AS n_altar_rec \gset
SELECT t_say(:n_altar_rec, 'name', 'Pergamon Altar');
SELECT t_say(:n_altar_rec, 'held_at', :n_perg::text, NULL, '1959', skey => 'pergamon');
COMMIT;
SELECT t_arrive(:n_perg_rec, 'accepted');
-- a later Art Museums run reads the closure: asked whatever the source (ADR-0217 d2), so held until a curator says yes
SELECT t_run(2) AS n_perg_run2 \gset
SELECT t_say(:n_perg_rec, 'closure', NULL, NULL, '2023-10-23', (:this_year + 1)::text, skey => '1') AS n_perg_closure \gset
SELECT expect('entities-045 the closure is asked before it is shown: a proposal, and the museum not yet marked closed',
  (SELECT ask FROM queue WHERE version_id = :n_perg_closure) || '/' || (SELECT isempty(closed_days) FROM places WHERE id = :n_perg), 'proposal/true');
SELECT t_answer(:n_perg_closure, 'accepted');
SELECT expect('entities-046 accepted: closed today, still offered as an art museum, its membership marked closed too',
  (SELECT (closed_days @> today_day())::text FROM places WHERE id = :n_perg) || '/' || offered(:n_perg, 2, today_day())
  || '/' || (SELECT closed_days @> today_day() FROM memberships WHERE place_id = :n_perg AND kind_id = 2), 'true/true/true');
-- a sighting of the altar at the museum is held to the venue's closure: 2025 is refused, 2013 and 2023 fit
INSERT INTO visits (user_id, work_id) VALUES (2, :n_altar) RETURNING id AS n_altar_visit \gset
SELECT expect_error('entities-047 the Pergamon Altar seen at the museum in 2025 is refused: the museum was closed all year',
  format('INSERT INTO visit_trips (visit_id, trip_date, at_place_id) VALUES (%s, %L, %s)', :n_altar_visit, '2025', :n_perg), '23514');
INSERT INTO visit_trips (visit_id, trip_date, at_place_id) VALUES (:n_altar_visit, '2013-08', :n_perg), (:n_altar_visit, '2023', :n_perg);
SELECT expect('entities-048 seen there in August 2013 and in 2023 (open until 22 October): both trips kept',
  (SELECT count(*) FROM visit_trips WHERE visit_id = :n_altar_visit)::text, '2');
-- Notre-Dame de Paris: closed after the fire of 15 April 2019, reopened on 7 December 2024
BEGIN;
SELECT t_place() AS n_nd \gset
SELECT t_record(4, 'Q' || (7260000 + :n_nd), :n_nd) AS n_nd_rec \gset
SELECT t_say(:n_nd_rec, 'name', 'Notre-Dame de Paris');
SELECT t_say(:n_nd_rec, 'location', pt(2.3499, 48.8530));
SELECT t_say(:n_nd_rec, 'admission', 'admitted', 4);
COMMIT;
SELECT t_arrive(:n_nd_rec, 'accepted');
SELECT t_run(4) AS n_nd_run2 \gset
SELECT t_say(:n_nd_rec, 'closure', NULL, NULL, '2019-04-15', '2024-12-07', skey => '1') AS n_nd_closure \gset
SELECT t_answer(:n_nd_closure, 'accepted');
SELECT expect('entities-049 Notre-Dame closed in June 2020 and open today, a place of worship all along',
  (SELECT (closed_days @> d('2020-06-01')) || '/' || (closed_days @> today_day()) FROM places WHERE id = :n_nd)
  || '/' || offered(:n_nd, 4, d('2020-06-01')) || '/' || offered(:n_nd, 4, today_day()), 'true/false/true/true');
-- Sceilg Mhichíl: boats land from mid-May to the end of September, weather permitting; a season is asked too
BEGIN;
SELECT t_place() AS n_skellig \gset
SELECT t_record(12, 'Q' || (7260000 + :n_skellig), :n_skellig) AS n_skellig_rec \gset
SELECT t_say(:n_skellig_rec, 'name', 'Sceilg Mhichíl');
SELECT t_say(:n_skellig_rec, 'location', pt(-10.5395, 51.7720));
COMMIT;
SELECT t_say(:n_skellig_rec, 'season', 'open:05-15/09-30~', skey => 'open') AS n_skellig_season \gset
SELECT t_say(:n_skellig_rec, 'season_rule', 'Landings from mid-May to the end of September, weather permitting') AS n_skellig_rule \gset
SELECT expect('entities-050 a season and its rule wait for a curator, whatever the source', (SELECT string_agg(ask, ',' ORDER BY version_id) FROM queue WHERE version_id IN (:n_skellig_season, :n_skellig_rule)), 'proposal,proposal');
SELECT t_answer(:n_skellig_season, 'accepted');
SELECT t_answer(:n_skellig_rule, 'accepted');
SELECT expect('entities-051 accepted: open mid-May to the end of September, shown with its rule',
  (SELECT string_agg(value_code, ',') FROM shown_claims WHERE place_id = :n_skellig AND field = 'season') || ' / '
  || (SELECT value_text FROM shown_claims WHERE place_id = :n_skellig AND field = 'season_rule'),
  'open:05-15/09-30~ / Landings from mid-May to the end of September, weather permitting');
SELECT expect_error('entities-052 a season that is not month-day to month-day is refused', format('SELECT t_say(%s, %L, %L, skey => %L)', :n_skellig_rec, 'season', 'open:5-15/9-30', 'bad'), '23514');
-- the Gion Matsuri, Kyoto: held through July, each year an occurrence of its own
BEGIN;
SELECT t_place() AS n_gion \gset
SELECT t_record(12, 'Q' || (7260000 + :n_gion), :n_gion) AS n_gion_rec \gset
SELECT t_say(:n_gion_rec, 'name', 'Gion Matsuri');
SELECT t_say(:n_gion_rec, 'location', pt(135.7785, 35.0037));
SELECT t_say(:n_gion_rec, 'occurrence', NULL, NULL, '2025-07-01', '2025-07-31', skey => '2025');
SELECT t_say(:n_gion_rec, 'occurrence', NULL, NULL, '2026-07-01', '2026-07-31', skey => '2026');
COMMIT;
SELECT expect('entities-053 the festival happens on 17 July 2025 and 2026, not on 15 August 2025',
  (SELECT (range_agg(valid) @> d('2025-07-17')) || '/' || (range_agg(valid) @> d('2026-07-17')) || '/' || (range_agg(valid) @> d('2025-08-15'))
     FROM shown_claims WHERE place_id = :n_gion AND field = 'occurrence'), 'true/true/false');

-- ---------------------------------------------------------------- an event is held somewhere
-- the Gion Matsuri is the festival of Yasaka Shrine: held_at names a place for a place too
BEGIN;
SELECT t_place() AS n_yasaka \gset
SELECT t_record(12, 'Q' || (7260000 + :n_yasaka), :n_yasaka) AS n_yasaka_rec \gset
SELECT t_say(:n_yasaka_rec, 'name', 'Yasaka Shrine');
SELECT t_say(:n_yasaka_rec, 'location', pt(135.7785, 35.0037));
SELECT t_say(:n_gion_rec, 'held_at', :n_yasaka::text, skey => 'yasaka');
COMMIT;
SELECT expect('entities-054 the Gion Matsuri is held at Yasaka Shrine', (SELECT p.name FROM shown_claims s JOIN places p ON p.id = s.value_place_id WHERE s.place_id = :n_gion AND s.field = 'held_at'), 'Yasaka Shrine');
-- an event held in a region: Midsummer in Sweden, held in the region of the fixture view
INSERT INTO region_keys (region_id, world_view_id, label) VALUES (:n_se, :n_wva, 'Sweden (bricks)') RETURNING id AS n_se_key \gset
BEGIN;
SELECT t_place() AS n_mids \gset
SELECT t_say(t_cur(:n_mids), 'name', 'Midsummer');
SELECT t_say(t_cur(:n_mids), 'held_in', :n_se_key::text, skey => 'sweden');
COMMIT;
SELECT expect('entities-055 Midsummer is held in Sweden', (SELECT rk.label FROM shown_claims s JOIN region_keys rk ON rk.id = s.value_region_key WHERE s.place_id = :n_mids AND s.field = 'held_in'), 'Sweden (bricks)');
-- a kind says what its tick is: a festival is attended, a dish tasted; a verb outside them is refused
SELECT expect('entities-056 every seeded kind is visited and paints its region', (SELECT string_agg(DISTINCT verb || ':' || tick_paints, ',') FROM kinds WHERE id BETWEEN 1 AND 9), 'visited:true');
SELECT expect_error('entities-057 a tick verb outside the vocabulary is refused', format('INSERT INTO kinds (id, name, slug, verb) VALUES (%s, %L, %L, %L)', 90, 'Dishes (fixture)', 'dishes-fixture', 'eaten'), '23514');
