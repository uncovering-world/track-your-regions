-- smoke/21-queue.sql: The queue (model.sql § 9): what waits for a curator, an answer as one act, and the curation log.
-- It runs under the canon's releases. Its cases that run under the provider's mirror are in smoke/08-queue.sql.
-- It holds ADR-0087, ADR-0102, ADR-0120, ADR-0141, ADR-0146, ADR-0201.
-- Cases queue-122 to queue-193, queue-200 to queue-215.
-- It needs from earlier files:
--   smoke/14-regions-guards-and-mirror.sql: the variable :series_before
--   smoke/14-regions-several-providers.sql: the helper t_acts_taken; the variable :acts_before
-- and smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- a candidate whose register code's group differs from the rest of the site's is marked by the finder, and a batch
-- confirmation of exact names leaves it to the card (a Struve Geodetic Arc station, fixture candidates)
BEGIN;
INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (9222);
SELECT t_record(10, '1187-021#1', 9222) AS ring_struve \gset
INSERT INTO item_candidates (record_id, item, label, distance_m, name_similarity, exact, basis, register_code, register_disagrees) VALUES
  (:ring_struve, 'Q9202201', 'Tartu Observatory (fixture candidate)', 40, 1, true, 'near', 'EE-27006', false),
  (:ring_struve, 'Q9202202', 'Tartu Observatory (fixture candidate, another register)', 60, 1, true, 'near', 'X-0001', true);
SELECT expect('queue-122 both are asked; the batch confirmation takes only the one whose register agrees',
  (SELECT count(*) FROM queue WHERE ask = 'component_item' AND record_id = :ring_struve) || '/'
  || (SELECT string_agg(item, ',') FROM item_candidates WHERE record_id = :ring_struve AND exact AND NOT register_disagrees AND answer IS NULL),
  '2/Q9202201');
ROLLBACK;

-- a run's disagreement with a curator's admission is a question of the run's record, answered by a curator; an undo
-- clears the answer, so it is asked again (Köln-Alteburg, the Roman fleet fort a curator admitted and Archaeology's
-- next run refuses); the model's "nothing to see" is a question of the record it read
BEGIN;
SELECT t_place(9101) AS c_alt \gset
SELECT t_record(5, 'Q9190101', :c_alt) AS c_alt_rec \gset
SELECT t_say(:c_alt_rec, 'name', 'Köln-Alteburg Roman fleet fort'), t_say(:c_alt_rec, 'location', pt(6.9670, 50.9050));
SELECT t_arrive(:c_alt_rec, 'accepted');
SELECT t_say(t_cur(:c_alt), 'admission', 'admitted', 5);
SELECT t_run(5) AS c_alt_run \gset
SELECT t_say(:c_alt_rec, 'admission', 'refused', 5, rsn => 'below-the-line') AS c_alt_no \gset
INSERT INTO questions (ask, place_id, record_id, version_id, opener, opened_run_id) VALUES ('admission', :c_alt, :c_alt_rec, :c_alt_no, 'run', :c_alt_run) RETURNING id AS c_alt_q \gset
SELECT expect('queue-123 the run''s disagreement is asked, of its record', (SELECT count(*) FROM queue WHERE ask = 'admission' AND question_id = :c_alt_q AND record_id = :c_alt_rec)::text, '1');
UPDATE questions SET answer = 'kept', answered_by = 1, answered_at = now(), closed_at = now() WHERE id = :c_alt_q;
SELECT expect('queue-124 kept, it is asked no more', (SELECT count(*) FROM queue WHERE question_id = :c_alt_q)::text, '0');
UPDATE questions SET answer = NULL, answered_by = NULL, answered_at = NULL, closed_at = NULL WHERE id = :c_alt_q;
SELECT expect('queue-125 the answer undone, it is asked again', (SELECT count(*) FROM queue WHERE question_id = :c_alt_q)::text, '1');
SELECT expect_error('queue-126 one open admission question per record', format('INSERT INTO questions (ask, place_id, record_id, version_id, opener, opened_run_id) VALUES (%L, %s, %s, %s, %L, %s)', 'admission', :c_alt, :c_alt_rec, :c_alt_no, 'run', :c_alt_run), '23505');
SELECT expect_error('queue-127 a visitability question names the record the model read', format('INSERT INTO questions (ask, place_id, opener) VALUES (%L, %s, %L)', 'visitable', :c_alt, 'pass'), '23514');
ROLLBACK;

-- a merge follows a curator's "same", never a traveller's: Fuglenes, a station of the Struve Geodetic Arc, paired with
-- the arc by name; an answer and a move name a curator, and an erased curator's answer stands
BEGIN;
SELECT t_place(9102) AS c_arc \gset
SELECT t_place(9103) AS c_fug \gset
SELECT t_say(t_cur(:c_arc), 'name', 'Struve Geodetic Arc'), t_say(t_cur(:c_fug), 'name', 'Fuglenes');
INSERT INTO questions (ask, place_id, other_place_id, basis, opener) VALUES ('pair', :c_fug, :c_arc, 'similar', 'pass') RETURNING id AS c_pair \gset
SELECT expect_error('queue-128 a traveller''s "same" is refused: the answer is a curator''s', format('UPDATE questions SET answer = %L, answered_by = 2, answered_at = now(), closed_at = now() WHERE id = %s', 'same', :c_pair), '23514');
SELECT expect_error('queue-129 an answer that names no one is refused too', format('UPDATE questions SET answer = %L, answered_at = now(), closed_at = now() WHERE id = %s', 'part', :c_pair), '23514');
INSERT INTO identifiers (scheme, value, place_id) VALUES ('wikidata', 'Q9190103', :c_fug) RETURNING id AS c_fug_id \gset
SELECT expect_error('queue-130 a move that names no one is refused', format('INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id) VALUES (%s, %s, %s, %L, %s)', :c_fug_id, :c_fug, :c_arc, 'merge', :c_pair), '23514');
SELECT expect_error('queue-131 nor is a traveller''s move taken', format('INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) VALUES (%s, %s, %s, %L, %s, 2)', :c_fug_id, :c_fug, :c_arc, 'merge', :c_pair), '23514');
SELECT t_record(10, '9102-001#1', :c_fug) AS c_fug_line \gset
SELECT expect_error('queue-132 an item a finder offers is a curator''s to accept', format('INSERT INTO item_candidates (record_id, item, label, distance_m, name_similarity, basis, answer, answered_by, answered_at) VALUES (%s, %L, %L, 0, 1, %L, %L, 2, now())', :c_fug_line, 'Q9190104', 'Fuglenes', 'near', 'accepted'), '23514');
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000009100001', 'catalogue curator (fixture)', 'curator') RETURNING id AS c_cur \gset
UPDATE questions SET answer = 'part', answered_by = :c_cur, answered_at = now(), closed_at = now() WHERE id = :c_pair;
UPDATE users SET deletion_requested_at = now() - interval '15 days' WHERE id = :c_cur;
DELETE FROM users WHERE id = :c_cur;
SELECT expect('queue-133 its curator erased, the answer stands, naming no one', (SELECT answer || ':' || (answered_by IS NULL) FROM questions WHERE id = :c_pair), 'part:true');
ROLLBACK;

-- the log names the region open when acting by its key, as every reference to a region does. only a part added to or
-- taken from its whole in the Parts section is let off its reason; Nelson's Pillar stated replaced by the Spire of
-- Dublin needs one. 'gone' is no reason
BEGIN;
INSERT INTO world_views (name) VALUES ('catalogue view (fixture)') RETURNING id AS c_wv \gset
INSERT INTO regions (world_view_id, name) VALUES (:c_wv, 'Casamance') RETURNING id AS c_reg \gset
INSERT INTO region_keys (region_id, world_view_id, label) VALUES (:c_reg, :c_wv, 'Casamance') RETURNING id AS c_rk \gset
SELECT t_place(9128) AS c_log \gset
INSERT INTO curation_log (user_id, act, place_id, region_key_id, reason_code) VALUES (1, 'stated', :c_log, :c_rk, 'source-text') RETURNING id AS c_log1 \gset
SELECT expect('queue-134 the log names the region by its key', (SELECT rk.label FROM curation_log l JOIN region_keys rk ON rk.id = l.region_key_id WHERE l.id = :c_log1), 'Casamance');
SELECT t_place(9129) AS c_pillar \gset
SELECT t_place(9130) AS c_spire \gset
SELECT expect_error('queue-135 a stated successor needs its reason', format('INSERT INTO curation_log (user_id, act, place_id, other_place_id, field) VALUES (1, %L, %s, %s, %L)', 'stated', :c_pillar, :c_spire, 'replaced_by'), '23514');
SELECT t_place(9131) AS c_hh \gset
SELECT t_place(9132) AS c_wall \gset
INSERT INTO curation_log (user_id, act, place_id, other_place_id, field) VALUES (1, 'stated', :c_hh, :c_wall, 'part_of') RETURNING id AS c_log2 \gset
SELECT expect('queue-136 Housesteads added to Hadrian''s Wall from the Parts section needs none', (SELECT count(*) FROM curation_log WHERE id = :c_log2)::text, '1');
SELECT expect_error('queue-137 "gone" is no reason', format('INSERT INTO curation_log (user_id, act, place_id, reason_code) VALUES (1, %L, %s, %L)', 'arrival_refused', :c_log, 'gone'), '23514');
ROLLBACK;

-- the series-candidate check asks of one place by its signal (#2126). The Svanetian tower, a class item whose article
-- reads like a sight in Svaneti, is asked by that signal; the curator answers "series" by stating Ushguli's and
-- Mestia's towers its members, the class mark withdrawn
BEGIN;
SELECT t_place(9960), t_place(9961), t_place(9962);
SELECT t_record(12, 'Q99500060', 9960) AS series_svan_wd \gset
SELECT t_say(:series_svan_wd, 'name', 'Svanetian tower'), t_say(:series_svan_wd, 'is_class');
SELECT t_say(t_cur(9961), 'location', pt(43.0136, 42.9167)), t_say(t_cur(9962), 'location', pt(42.7296, 43.0453));
SELECT settle_now();
INSERT INTO questions (ask, place_id, basis, opener) VALUES ('series', 9960, 'class_sight', 'pass') RETURNING id AS series_svan_q \gset
SELECT expect_error('queue-138 a place is asked once by one signal', format('INSERT INTO questions (ask, place_id, basis, opener) VALUES (%L, 9960, %L, %L)', 'series', 'class_sight', 'pass'), '23505');
SELECT expect('queue-139 the candidate waits in the queue', (SELECT count(*) FROM queue WHERE ask = 'series' AND place_id = 9960)::text, '1');
SELECT expect_error('queue-140 a traveller does not answer it', format('UPDATE questions SET answer = %L, answered_by = 2, answered_at = now(), closed_at = now() WHERE id = %s', 'series', :series_svan_q), '23514');
SELECT t_say(t_cur(9960), 'is_class', wd => true);
SELECT t_say(t_cur(9961), 'part_of', '9960', skey => 'svan', rl => 'member'), t_say(t_cur(9962), 'part_of', '9960', skey => 'svan', rl => 'member');
UPDATE questions SET answer = 'series', answered_by = 1, answered_at = now(), closed_at = now() WHERE id = :series_svan_q;
SELECT settle_now();
SELECT expect('queue-141 answered "series", the tower is a whole of the two towers and is asked no more',
  (SELECT is_class || '/' || has_parts FROM places WHERE id = 9960) || '/' || (SELECT count(*) FROM whole_leaves WHERE whole_id = 9960)
  || '/' || (SELECT count(*) FROM queue WHERE ask = 'series' AND place_id = 9960), 'false/true/2/0');
UPDATE questions SET answer = NULL, answered_by = NULL, answered_at = NULL, closed_at = NULL WHERE id = :series_svan_q;
SELECT expect('queue-142 an undo clears the answer, and it is asked again', (SELECT count(*) FROM queue WHERE ask = 'series' AND place_id = 9960)::text, '1');
ROLLBACK;
-- Medinet Habu (9964) is asked as an ensemble; the curator answers that it is the same place as the Mortuary Temple of
-- Ramesses III (9965), 56 m away. Both are members of the Theban Necropolis (9963), so they merge only on that "same"
BEGIN;
SELECT t_place(9963), t_place(9964), t_place(9965);
SELECT t_say(t_cur(9964), 'part_of', '9963', skey => 'thebes', rl => 'member'), t_say(t_cur(9965), 'part_of', '9963', skey => 'thebes', rl => 'member');
SELECT settle_now();
INSERT INTO questions (ask, place_id, basis, opener) VALUES ('series', 9964, 'ensemble', 'pass') RETURNING id AS series_mh_q \gset
SELECT expect_error('queue-143 "same" names the place it is the same as', format('UPDATE questions SET answer = %L, answered_by = 1, answered_at = now(), closed_at = now() WHERE id = %s', 'same', :series_mh_q), '23514');
SET CONSTRAINTS places_merge_guard IMMEDIATE;
SELECT expect_error('queue-144 two parts of one whole do not merge before the answer', 'UPDATE places SET merged_into_id = 9964 WHERE id = 9965', '23514');
UPDATE questions SET answer = 'same', other_place_id = 9965, answered_by = 1, answered_at = now(), closed_at = now() WHERE id = :series_mh_q;
WITH m AS (UPDATE identifiers SET place_id = 9964 WHERE place_id = 9965 RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) SELECT id, 9965, 9964, 'merge', :series_mh_q, 1 FROM m;
UPDATE places SET merged_into_id = 9964 WHERE id = 9965;
SELECT expect('queue-145 answered "same", the temple is folded into Medinet Habu', (SELECT merged_into_id FROM places WHERE id = 9965)::text, '9964');
ROLLBACK;

-- two sources' outlines of one place that disagree are a curator's choice (ADR-0146 d3, #2583). The Nazca Lines: the
-- World Heritage protected area against an OpenStreetMap outline of the lines alone (fixture boxes)
BEGIN;
SELECT t_place(9970);
SELECT t_record(1, '9970', 9970) AS series_naz_whc, t_record(13, 'way/9950001', 9970) AS series_naz_osm \gset
SELECT t_say(:series_naz_whc, 'outline', ST_AsText(box(-75.25, -14.85, -74.95, -14.55)));
SELECT t_say(:series_naz_osm, 'outline', ST_AsText(box(-75.15, -14.75, -75.05, -14.68)));
SELECT t_arrive(:series_naz_osm, 'accepted');
-- the arrival's acceptance settles the place, which marks it due; the opener asks, and a second sweep finds nothing
SELECT settle_now();
SELECT (SELECT count(*) FROM questions_due WHERE ask = 'outline' AND place_id = 9970) AS series_naz_due \gset
SELECT t_open_due('outline') >= 0;
SELECT (SELECT count(*) FROM questions WHERE ask = 'outline' AND place_id = 9970) AS series_naz_n1 \gset
SELECT t_open_due('outline') >= 0;
SELECT (SELECT count(*) FROM questions WHERE ask = 'outline' AND place_id = 9970) AS series_naz_n2 \gset
SELECT expect('queue-146 the two outlines are marked due once and asked about once, and their measure is the pair''s',
  :series_naz_due || '/' || :series_naz_n1 || '/' || :series_naz_n2
  || '/' || (SELECT count(*) FROM queue WHERE ask = 'outline' AND place_id = 9970)
  || '/' || (SELECT string_agg((a.agreement < 0.8)::text, ',') FROM questions q
              JOIN outline_agreements a ON (a.version_id, a.other_version_id) = (q.version_id, q.other_version_id)
             WHERE q.ask = 'outline' AND q.place_id = 9970), '1/1/1/1/true');
-- the curator ranks the protected area preferred, and it is shown whatever a later source's priority says
SELECT t_rank(:series_naz_whc, 'outline', 'preferred');
UPDATE questions SET answer = 'preferred', answered_by = 1, answered_at = now(), closed_at = now() WHERE ask = 'outline' AND place_id = 9970;
SELECT settle_now();
SELECT expect('queue-147 answered by a preferred rank, the preferred outline is shown',
  (SELECT extent_source || '/' || ST_Equals(outline, box(-75.25, -14.85, -74.95, -14.55)) FROM places WHERE id = 9970)
  || '/' || (SELECT count(*) FROM queue WHERE ask = 'outline' AND place_id = 9970), '1/true/0');
-- the World Heritage list restates the area after a boundary change: a new version, so the pair is asked again
SELECT t_say(:series_naz_whc, 'outline', ST_AsText(box(-75.26, -14.86, -74.94, -14.54)));
SELECT settle_now();
SELECT t_open_due('outline') >= 0;
SELECT (SELECT count(*) FROM questions WHERE ask = 'outline' AND place_id = 9970) AS series_naz_n3 \gset
SELECT settle_now();
SELECT t_open_due('outline') >= 0;
SELECT (SELECT count(*) FROM questions WHERE ask = 'outline' AND place_id = 9970) AS series_naz_n4 \gset
SELECT expect('queue-148 a changed outline asks again, once', :series_naz_n3 || '/' || :series_naz_n4
  || '/' || (SELECT count(*) FROM queue WHERE ask = 'outline' AND place_id = 9970), '2/2/1');
-- a curator's own outline answers it: the question leaves the queue, nothing more is asked, and the curator's is shown
SELECT t_say(t_cur(9970), 'outline', ST_AsText(box(-75.2, -14.8, -75.0, -14.6)));
SELECT settle_now();
SELECT t_open_due('outline') >= 0;
SELECT expect('queue-149 a curator''s own outline answers it', (SELECT count(*) FROM queue WHERE ask = 'outline' AND place_id = 9970)
  || '/' || (SELECT count(*) FROM questions WHERE ask = 'outline' AND place_id = 9970) || '/' || (SELECT extent_source FROM places WHERE id = 9970), '0/2/11');
UPDATE questions SET answer = 'own', answered_by = 1, answered_at = now(), closed_at = now() WHERE ask = 'outline' AND place_id = 9970 AND closed_at IS NULL;
ROLLBACK;
-- Karnak (9971): Archaeology's precinct shows by priority until the curator ranks OpenStreetMap's temple footprint
-- preferred; and two tracings of one footprint (9972) agree, so nothing is asked
BEGIN;
SELECT t_place(9971), t_place(9972);
SELECT t_record(5, 'Q99500071', 9971) AS series_kar_arch, t_record(13, 'way/9950002', 9971) AS series_kar_osm \gset
SELECT t_say(:series_kar_arch, 'outline', ST_AsText(box(32.652, 25.715, 32.664, 25.725))), t_say(:series_kar_osm, 'outline', ST_AsText(box(32.6565, 25.7175, 32.6595, 25.7195)));
SELECT t_arrive(:series_kar_arch, 'accepted'), t_arrive(:series_kar_osm, 'accepted');
SELECT settle_now();
SELECT t_open_due('outline') >= 0;
SELECT expect('queue-150 the precinct shows by priority, and the pair is asked', (SELECT extent_source FROM places WHERE id = 9971) || '/'
  || (SELECT count(*) FROM questions WHERE ask = 'outline' AND place_id = 9971), '5/1');
SELECT t_rank(:series_kar_osm, 'outline', 'preferred');
UPDATE questions SET answer = 'preferred', answered_by = 1, answered_at = now(), closed_at = now() WHERE ask = 'outline' AND place_id = 9971;
SELECT settle_now();
SELECT expect('queue-151 the temple''s own footprint ranked preferred is shown', (SELECT extent_source || '/' || ST_Equals(outline, box(32.6565, 25.7175, 32.6595, 25.7195)) FROM places WHERE id = 9971), '13/true');
SELECT t_say(t_record(1, '9972', 9972), 'outline', ST_AsText(box(10.0, 10.0, 10.010, 10.010)));
SELECT t_record(13, 'way/9950003', 9972) AS series_two_osm \gset
SELECT t_say(:series_two_osm, 'outline', ST_AsText(box(10.0005, 10.0, 10.0105, 10.010)));
SELECT t_arrive(:series_two_osm, 'accepted');
SELECT settle_now();
SELECT (SELECT count(*) FROM questions_due WHERE ask = 'outline' AND place_id = 9972) AS series_two_due \gset
SELECT t_open_due('outline') >= 0;
SELECT expect('queue-152 two outlines that agree are marked due and the opener asks nothing', :series_two_due || '/' || (SELECT count(*) FROM questions WHERE place_id = 9972)
  || '/' || (SELECT count(*) FROM questions_due WHERE place_id = 9972), '1/0/0');
ROLLBACK;

-- a replica candidate is a pair, asked once whichever check brings it: the replica check reads Lascaux IV as a copy of
-- the Lascaux cave, and the curator answers by stating replica_of (#2581)
BEGIN;
SELECT t_place(9980), t_place(9981);
INSERT INTO questions (ask, place_id, other_place_id, basis, opener) VALUES ('pair', 9981, 9980, 'replica', 'pass') RETURNING id AS series_lx_q \gset
SELECT expect_error('queue-153 the pair is asked once, whichever check brings it', format('INSERT INTO questions (ask, place_id, other_place_id, basis, opener) VALUES (%L, 9980, 9981, %L, %L)', 'pair', 'similar', 'pass'), '23505');
SELECT t_say(t_cur(9981), 'replica_of', '9980');
UPDATE questions SET answer = 'replica', answered_by = 1, answered_at = now(), closed_at = now() WHERE id = :series_lx_q;
SELECT expect('queue-154 answered "replica", Lascaux IV is a replica of the cave and is asked no more',
  (SELECT value_place_id FROM shown_claims WHERE place_id = 9981 AND field = 'replica_of') || '/' || (SELECT count(*) FROM queue WHERE question_id = :series_lx_q), '9980/0');
ROLLBACK;

SELECT t_left(9950, 9996, 'Q99500%') AS series_after \gset
SELECT expect('queue-155 the part leaves nothing behind', (:series_after - :series_before)::text, '0');

-- an act one click made over many rows names its one scope. A batch call (three arrivals accepted from a selection on
-- the review page, the Copenhagen region open) names the call, and the run each row answers is read through its record;
-- a run's bulk publish (everything an Archaeology run brought, released at once) names the run. Never both, and the run
-- a bulk act names cannot be deleted from under it
BEGIN;
SELECT t_run(4) AS site_run4 \gset
SELECT t_place() AS site_c1, t_place() AS site_c2, t_place() AS site_c3 \gset
SELECT t_record(4, 'Q9940011', :site_c1) AS site_c1_rec, t_record(4, 'Q9940012', :site_c2) AS site_c2_rec, t_record(4, 'Q9940013', :site_c3) AS site_c3_rec \gset
SELECT t_canon_key('DK') AS site_dk_key, gen_random_uuid() AS site_batch \gset
INSERT INTO curation_log (user_id, act, place_id, record_id, kind_id, region_key_id, batch_id)
SELECT 1, 'arrival_accepted', r.place_id, r.id, 4, :site_dk_key, :'site_batch'::uuid FROM records r WHERE r.id IN (:site_c1_rec, :site_c2_rec, :site_c3_rec);
SELECT expect('queue-156 a batch call is read back as one act: three rows, one curator, one region open, and the one run they answer, through their records',
  (SELECT count(*) || '/' || count(DISTINCT l.user_id) || '/' || count(DISTINCT l.region_key_id) || '/' || count(DISTINCT r.first_seen_run_id)
          || '/' || bool_and(r.first_seen_run_id = :site_run4) || '/' || count(*) FILTER (WHERE l.run_id IS NULL)
     FROM curation_log l JOIN records r ON r.id = l.record_id WHERE l.batch_id = :'site_batch'::uuid),
  '3/1/1/1/true/3');
SELECT t_run(5) AS site_run5 \gset
SELECT t_place() AS site_a1, t_place() AS site_a2 \gset
SELECT t_record(5, 'Q9940014', :site_a1) AS site_a1_rec, t_record(5, 'Q9940015', :site_a2) AS site_a2_rec \gset
INSERT INTO curation_log (user_id, act, place_id, record_id, kind_id, run_id)
SELECT 1, 'arrival_accepted', r.place_id, r.id, 5, :site_run5 FROM records r WHERE r.id IN (:site_a1_rec, :site_a2_rec);
SELECT expect('queue-157 a run''s bulk publish is read back by its run: both rows, each a record the run brought, and no batch',
  (SELECT count(*) || '/' || count(*) FILTER (WHERE r.first_seen_run_id = l.run_id) || '/' || count(*) FILTER (WHERE l.batch_id IS NULL)
     FROM curation_log l JOIN records r ON r.id = l.record_id WHERE l.run_id = :site_run5),
  '2/2/2');
SELECT expect_error('queue-158 an act names one scope, never a run and a batch',
  format('INSERT INTO curation_log (user_id, act, record_id, kind_id, run_id, batch_id) VALUES (1, %L, %s, 5, %s, %L)', 'arrival_accepted', :site_a1_rec, :site_run5, :'site_batch'),
  '23514');
SELECT t_run(6) AS site_run6 \gset
INSERT INTO curation_log (user_id, act, kind_id, run_id) VALUES (1, 'arrival_accepted', 6, :site_run6);
SELECT expect('queue-159 the run a bulk act names has no delete action, as a record''s run has none',
  (SELECT string_agg(conname || ':' || confdeltype::text, ',' ORDER BY conname) FROM pg_constraint
    WHERE conname IN ('curation_log_run_id_fkey', 'records_first_seen_run_id_fkey')),
  'curation_log_run_id_fkey:a,records_first_seen_run_id_fkey:a');
SELECT expect_error('queue-160 deleting the run a bulk publish names is refused, so the act never reads as considered',
  format('DELETE FROM runs WHERE id = %s', :site_run6), '23503');
SET LOCAL enable_seqscan = off;
SELECT expect('queue-161 each scope is read back by its own index',
  (t_plan(format('SELECT id FROM curation_log WHERE batch_id = %L', :'site_batch')) LIKE '%curation_log_batch%')
  || '/' || (t_plan(format('SELECT id FROM curation_log WHERE run_id = %s', :site_run5)) LIKE '%curation_log_run%'),
  'true/true');
ROLLBACK;

-- a Struve Arc station's line and its candidate items (ADR-0141). The catalogue accepts the line's only exact
-- candidate, the station's own name 7 m from its point, and names no one; the history shows it as the catalogue's. A
-- partial name, an exact one a heritage register disagrees with (on another line), and a candidate a curator took back
-- are never the catalogue's to accept; a curator's later answer keeps the take-back's mark
BEGIN;
SELECT t_place(42230), t_place(42231);
SELECT t_record(10, '4220-002#1', 42230) AS acts_line \gset
SELECT t_record(10, '4220-003#1', 42231) AS acts_line2 \gset
SELECT t_say(:acts_line, 'name', 'Fuglenes (fixture line)');
SELECT t_say(:acts_line2, 'name', 'Lille-Reipas (fixture line)');
INSERT INTO item_candidates (record_id, item, label, distance_m, name_similarity, exact, basis, register_code, register_disagrees) VALUES
  (:acts_line, 'Q4220030', 'Fuglenes', 7, 1, true, 'near', 'NOR-1', false),
  (:acts_line, 'Q4220031', 'Fuglenes harbour', 140, 0.7, false, 'near', NULL, false),
  (:acts_line2, 'Q4220032', 'Lille-Reipas', 9, 1, true, 'near', 'NOR-9', true);
UPDATE item_candidates SET answer = 'accepted', answered_at = now(), answered_by_catalogue = true
 WHERE record_id = :acts_line AND item = 'Q4220030' RETURNING id AS acts_ic \gset
INSERT INTO curation_log (actor, act, place_id, record_id, item_candidate_id, details)
VALUES ('catalogue', 'candidate_answered', 42230, :acts_line, :acts_ic, '{"catalogue": "exact"}') RETURNING id AS acts_ic_log \gset
SELECT expect('queue-162 the catalogue accepts the station''s own name at its point, naming no one, and the history shows the catalogue',
  (SELECT answer || ':' || (answered_by IS NULL) || ':' || answered_by_catalogue FROM item_candidates WHERE id = :acts_ic) || '/'
  || (SELECT actor || ':' || act || ':' || (user_id IS NULL) || ':' || (details ->> 'catalogue') FROM curation_log WHERE id = :acts_ic_log)
  || '/' || (SELECT count(*) FROM queue WHERE ask = 'component_item' AND record_id = :acts_line),
  'accepted:true:true/catalogue:candidate_answered:true:exact/1');
SELECT expect_error('queue-163 a partial name is never the catalogue''s to accept',
  format('UPDATE item_candidates SET answer = %L, answered_at = now(), answered_by_catalogue = true WHERE record_id = %s AND item = %L', 'accepted', :acts_line, 'Q4220031'), '23514');
SELECT expect_error('queue-164 nor an exact name a heritage register disagrees with',
  format('UPDATE item_candidates SET answer = %L, answered_at = now(), answered_by_catalogue = true WHERE record_id = %s AND item = %L', 'accepted', :acts_line2, 'Q4220032'), '23514');
SELECT expect_error('queue-165 a traveller''s acceptance is not passed off as the catalogue''s',
  format('UPDATE item_candidates SET answer = %L, answered_by = 2, answered_at = now(), answered_by_catalogue = true WHERE record_id = %s AND item = %L', 'accepted', :acts_line, 'Q4220031'), '23514');
-- taken back from the history: open again and marked, the undo naming the catalogue's act
UPDATE item_candidates SET answer = NULL, answered_at = NULL, answered_by_catalogue = false, taken_back_at = now() WHERE id = :acts_ic;
INSERT INTO curation_log (user_id, act, place_id, item_candidate_id, undoes_id, reason_code) VALUES (1, 'undone', 42230, :acts_ic, :acts_ic_log, 'wrong-place');
SELECT expect_error('queue-166 a candidate taken back is never the catalogue''s to accept again',
  format('UPDATE item_candidates SET answer = %L, answered_at = clock_timestamp(), answered_by_catalogue = true WHERE id = %s', 'accepted', :acts_ic), '23514');
UPDATE item_candidates SET answer = 'accepted', answered_by = 1, answered_at = clock_timestamp() WHERE id = :acts_ic;
SELECT expect('queue-167 a curator accepts it later, and the take-back''s mark stays',
  (SELECT answer || ':' || answered_by || ':' || (taken_back_at IS NOT NULL) || ':' || answered_by_catalogue FROM item_candidates WHERE id = :acts_ic), 'accepted:1:true:false');
SELECT expect('queue-168 the candidate''s answer and its take-back are in the history, the undo naming the answer',
  (SELECT string_agg(act || ':' || coalesce((undoes_id = :acts_ic_log)::text, '-'), ',' ORDER BY id) FROM curation_log WHERE item_candidate_id = :acts_ic),
  'candidate_answered:-,undone:true');
ROLLBACK;

-- the Kalkalpen line Urlach and its candidates. One whose item identifies a place the pairing pass asks about with the
-- line's place reaches a curator once, as the pair; one whose item a merge brought to the line's place (the Temple of
-- Artemis line merged with the sanctuary) is moot; one no place holds is asked
BEGIN;
SELECT t_place(42240), t_place(42241), t_place(42242);
SELECT t_record(10, '4220-004#1', 42240) AS acts_urlach \gset
SELECT t_say(:acts_urlach, 'name', 'Urlach (fixture line)');
SELECT t_say(t_record(12, 'Q4220041', 42241), 'name', 'Urlach');
SELECT t_say(t_record(12, 'Q4220042', 42242), 'name', 'Temple of Artemis (fixture)');
INSERT INTO item_candidates (record_id, item, label, distance_m, name_similarity, exact, basis) VALUES
  (:acts_urlach, 'Q4220041', 'Urlach', 30, 1, true, 'near'),
  (:acts_urlach, 'Q4220042', 'Temple of Artemis', 300, 0.4, false, 'near'),
  (:acts_urlach, 'Q4220043', 'Urlach valley', 800, 0.6, false, 'toponym');
INSERT INTO questions (ask, place_id, other_place_id, basis, opener) VALUES ('pair', 42240, 42241, 'near', 'pass');
SELECT expect('queue-169 the candidate whose place the pair asks about reaches a curator once, as the pair',
  (SELECT count(*) FROM queue WHERE ask = 'pair' AND place_id = 42240 AND other_place_id = 42241) || '/'
  || (SELECT count(*) FROM queue WHERE ask = 'component_item' AND record_id = :acts_urlach), '1/2');
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', 42240, 42242, 'curator', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS acts_art \gset
WITH m AS (UPDATE identifiers SET place_id = 42240 WHERE place_id = 42242 RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) SELECT id, 42242, 42240, 'merge', :acts_art, 1 FROM m;
UPDATE places SET merged_into_id = 42240 WHERE id = 42242;
SELECT expect('queue-170 merged, the line''s place holds the item and its candidate is moot; the one no place holds is asked',
  (SELECT count(*) FROM queue WHERE ask = 'component_item' AND record_id = :acts_urlach)::text, '1');
ROLLBACK;

-- an answer is one act, question_answered, naming its question, which names its ask: the Svanetian tower's series
-- question answered "series", and Köln-Alteburg's visitable and admission questions answered "kept" and "released", are
-- told apart by the questions they name (#863); no act is named for one ask or for something else
BEGIN;
SELECT t_place(42250), t_place(42251);
SELECT t_record(5, 'Q4220051', 42251) AS acts_alt_rec \gset
SELECT t_say(:acts_alt_rec, 'admission', 'refused', 5, rsn => 'below-the-line') AS acts_alt_no \gset
INSERT INTO questions (ask, place_id, basis, opener, answer, answered_by, answered_at, closed_at)
VALUES ('series', 42250, 'class_sight', 'pass', 'series', 1, now(), now()) RETURNING id AS acts_sq \gset
INSERT INTO questions (ask, place_id, record_id, opener, answer, answered_by, answered_at, closed_at)
VALUES ('visitable', 42251, :acts_alt_rec, 'pass', 'kept', 1, now(), now()) RETURNING id AS acts_vq \gset
INSERT INTO questions (ask, place_id, record_id, version_id, opener, opened_run_id, answer, answered_by, answered_at, closed_at)
VALUES ('admission', 42251, :acts_alt_rec, :acts_alt_no, 'run', (SELECT max(id) FROM runs WHERE source_id = 5), 'released', 1, now(), now()) RETURNING id AS acts_aq \gset
INSERT INTO curation_log (user_id, act, place_id, question_id) SELECT 1, 'question_answered', q.place_id, q.id FROM questions q WHERE q.id IN (:acts_sq, :acts_vq, :acts_aq);
SELECT expect('queue-171 the series, visitable and admission answers are one act each, told apart by the question they name',
  (SELECT string_agg(l.act || ':' || q.ask || ':' || q.answer, ',' ORDER BY q.ask) FROM curation_log l JOIN questions q ON q.id = l.question_id WHERE q.id IN (:acts_sq, :acts_vq, :acts_aq)),
  'question_answered:admission:released,question_answered:series:series,question_answered:visitable:kept');
SELECT expect_error('queue-172 an answer act names what it answers', format('INSERT INTO curation_log (user_id, act, place_id) VALUES (1, %L, 42250)', 'question_answered'), '23514');
SELECT expect('queue-173 no act is named for one ask, a traveller''s question or something else any more',
  t_acts_taken(ARRAY['missing_answered', 'pair_answered', 'pin_answered', 'visit_question_answered', 'crowding_answered', 'overlap_answered', 'merge_undone', 'work_edited']), 'none');
-- a word on an identifier, a work's correction and a crowding override carry a reason, as a place's statement does; an
-- answer, from its ask's closed list, carries none
SELECT expect_error('queue-174 a curator''s word on an identifier with no reason is refused',
  format('INSERT INTO curation_log (user_id, act, place_id) VALUES (1, %L, 42250)', 'identifier_settled'), '23514');
SELECT t_work() AS acts_w \gset
SELECT expect_error('queue-175 a work''s maker corrected with no reason is refused, as a place''s statement is',
  format('INSERT INTO curation_log (user_id, act, work_id, field) VALUES (1, %L, %s, %L)', 'stated', :acts_w, 'maker'), '23514');
INSERT INTO curation_log (user_id, act, work_id, field, reason_code) VALUES (1, 'stated', :acts_w, 'maker', 'source-text');
SELECT expect('queue-176 with its reason the correction is logged, and the three answers carry none',
  (SELECT count(*) FROM curation_log WHERE work_id = :acts_w AND act = 'stated') || '/' || (SELECT count(*) FROM curation_log WHERE question_id IN (:acts_sq, :acts_vq, :acts_aq) AND reason_code IS NULL), '1/3');
-- an arrival of a church that was never built, a project on paper only, is refused with its own code
INSERT INTO curation_log (user_id, act, record_id, reason_code, reason_text)
VALUES (1, 'arrival_refused', :acts_alt_rec, 'never-built', 'a project on paper only (fixture)') RETURNING reason_code AS acts_code \gset
SELECT expect('queue-177 "Gone or not built" has its code for a place never built', :'acts_code', 'never-built');
ROLLBACK;

-- "Where is this shown?" The Khufu ship, which its source places nowhere, is asked with the Grand Egyptian Museum among
-- its candidate venues; a work is asked once in its lifetime; the question leaves the queue once a held_at places the
-- work, or when a curator answers "nowhere" (not shown anywhere a visitor can go)
BEGIN;
SELECT t_place(42260);
SELECT t_say(t_cur(42260), 'name', 'Grand Egyptian Museum (fixture)');
SELECT t_work() AS acts_ship \gset
SELECT t_work() AS acts_find \gset
SELECT t_record(2, 'Q4220061', NULL, :acts_ship) AS acts_ship_rec \gset
SELECT t_say(:acts_ship_rec, 'name', 'Khufu ship (fixture)');
SELECT t_arrive(:acts_ship_rec, 'accepted');
INSERT INTO questions (ask, work_id, opener, opened_run_id, evidence)
VALUES ('venue', :acts_ship, 'run', (SELECT max(id) FROM runs WHERE source_id = 2),
        jsonb_build_object('candidates', jsonb_build_array(jsonb_build_object('place_id', 42260, 'name', 'Grand Egyptian Museum'))))
RETURNING id AS acts_wq \gset
INSERT INTO questions (ask, work_id, opener, opened_run_id) VALUES ('venue', :acts_find, 'run', (SELECT max(id) FROM runs WHERE source_id = 2)) RETURNING id AS acts_wq2 \gset
SELECT expect('queue-178 the Khufu ship is asked where it is shown: the work named, no place',
  (SELECT string_agg(ask || ':' || (work_id = :acts_ship) || ':' || (place_id IS NULL), ',') FROM queue WHERE question_id = :acts_wq), 'venue:true:true');
SELECT expect_error('queue-179 a work''s venue is asked once in its lifetime',
  format('INSERT INTO questions (ask, work_id, opener) VALUES (%L, %s, %L)', 'venue', :acts_ship, 'pass'), '23505');
SELECT expect_error('queue-180 a venue question names a work and no place',
  format('INSERT INTO questions (ask, place_id, opener) VALUES (%L, 42260, %L)', 'venue', 'pass'), '23514');
SELECT t_say(t_cur_work(:acts_ship), 'held_at', '42260', skey => 'gem');
SELECT settle_now();
SELECT expect('queue-181 once a held_at places it at the museum, the question is moot',
  (SELECT count(*) FROM work_venues WHERE work_id = :acts_ship AND place_id = 42260) || '/' || (SELECT count(*) FROM queue WHERE question_id = :acts_wq), '1/0');
UPDATE questions SET answer = 'nowhere', answered_by = 1, answered_at = now(), closed_at = now() WHERE id = :acts_wq2;
SELECT expect('queue-182 a work answered "nowhere" leaves the queue', (SELECT count(*) FROM queue WHERE question_id = :acts_wq2)::text, '0');
ROLLBACK;

-- Căpâlna, one of the Dacian fortresses of the Orăştie Mountains, where UNESCO's component point and Wikidata's lie 3
-- km apart (#1367). The pin question names the two points it compares and is asked once per pair: answered "kept", it
-- is not asked again while neither source moves; a new Wikidata point asks again
BEGIN;
SELECT t_place(42270);
SELECT t_say(t_record(10, '4220-005#1', 42270), 'location', pt(23.6800, 45.8250)) AS acts_pin_u \gset
SELECT t_say(t_record(12, 'Q4220071', 42270), 'location', pt(23.7150, 45.8370)) AS acts_pin_w \gset
INSERT INTO questions (ask, place_id, version_id, other_version_id, opener, evidence)
VALUES ('pin', 42270, :acts_pin_u, :acts_pin_w, 'pass', '{"km": 3}') RETURNING id AS acts_pq \gset
UPDATE questions SET answer = 'kept', answered_by = 1, answered_at = now(), closed_at = now() WHERE id = :acts_pq;
SELECT expect_error('queue-183 answered, the same two points are not asked about again, whichever way round',
  format('INSERT INTO questions (ask, place_id, version_id, other_version_id, opener) VALUES (%L, 42270, %s, %s, %L)', 'pin', :acts_pin_w, :acts_pin_u, 'pass'), '23505');
SELECT expect_error('queue-184 a pin question names the two points it compares',
  format('INSERT INTO questions (ask, place_id, opener) VALUES (%L, 42270, %L)', 'pin', 'pass'), '23514');
SELECT t_say(t_record(12, 'Q4220071', 42270), 'location', pt(23.6810, 45.8260)) AS acts_pin_w2 \gset
INSERT INTO questions (ask, place_id, version_id, other_version_id, opener) VALUES ('pin', 42270, :acts_pin_u, :acts_pin_w2, 'pass') RETURNING id AS acts_pq2 \gset
SELECT expect('queue-185 a new Wikidata point asks again', (SELECT ask FROM queue WHERE question_id = :acts_pq2), 'pin');
ROLLBACK;

-- the pairing pass names the signal that found a pair: Geghard and "Monastery of Geghard and the Upper Azat Valley" by
-- every word of one name standing in the other, the words in the evidence (ADR-0120, #2194). A model's reading stands
-- beside what it helps answer, an answer refused at the boundary with no pick, and a pass finds an earlier ask of the
-- same input by its key (ADR-0087 d3, d4, #2218, ADR-0201)
BEGIN;
SELECT t_place(42280), t_place(42281), t_place(42282);
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, evidence)
VALUES ('pair', 42280, 42281, 'words', 'pass', '{"words": ["geghard"]}') RETURNING id AS acts_gq \gset
SELECT expect('queue-186 the pair names its signal, words, and the words it matched', (SELECT basis || ':' || (evidence -> 'words' ->> 0) FROM questions WHERE id = :acts_gq), 'words:geghard');
SELECT expect_error('queue-187 "name" is no signal: the names'' similarity and their words are told apart',
  format('INSERT INTO questions (ask, place_id, other_place_id, basis, opener) VALUES (%L, 42281, 42282, %L, %L)', 'pair', 'name', 'pass'), '23514');
INSERT INTO suggestions (task, place_id, asked, judgement, model) VALUES
  ('visitability', 42280, '{"options": ["something to see", "nothing to see"], "place": "Geghard (fixture)"}', NULL, 'jev-fixture'),
  ('type', 42282, '{"options": ["statue", "church"], "place": "Christ the Redeemer (fixture)"}', 'statue', 'jev-fixture'),
  ('dedication', 42280, '{"providers": ["wikidata", "osm"], "place": "Geghard (fixture)"}', 'Q4220089', 'jev-fixture'),
  ('access', 42280, '{"osm_access": "private", "place": "Geghard (fixture)"}', 'restricted', 'jev-fixture');
SELECT expect('queue-188 an answer refused at the boundary is kept with no pick', (SELECT coalesce(judgement, '-') FROM suggestions WHERE task = 'visitability' AND place_id = 42280), '-');
SELECT expect('queue-189 Christ the Redeemer read as a statue and a dedication two providers read alike are kept, and a pass finds the same input by its key',
  (SELECT string_agg(task || ':' || judgement, ',' ORDER BY task) FROM suggestions WHERE task IN ('type', 'dedication') AND place_id IN (42280, 42282)) || '/'
  || (SELECT count(*) FROM suggestions WHERE task = 'type' AND asked_key = md5('{"options": ["statue", "church"], "place": "Christ the Redeemer (fixture)"}'::jsonb::text)),
  'dedication:Q4220089,type:statue/1');
SELECT expect('queue-190 Jev''s reading of an access state is kept for a curator to state', (SELECT judgement FROM suggestions WHERE task = 'access' AND place_id = 42280), 'restricted');
ROLLBACK;

-- Public art refuses Bernini's Ecstasy of Saint Teresa as inside the Cornaro chapel, then Santa Maria della Vittoria,
-- though the catalogue never held the item: the refusal is the run's row, with the places it is held in nearest first,
-- and a works run that admits the church finds the work there (ADR-0102 d1)
BEGIN;
INSERT INTO hand_overs (source_id, item, label, reason, held_in, run_id)
VALUES (3, 'Q4220091', 'Ecstasy of Saint Teresa (fixture)', 'inside a chapel', ARRAY['Q4220092', 'Q4220093'], (SELECT max(id) FROM runs WHERE source_id = 3));
SELECT expect('queue-191 an item the catalogue never held is handed over, and the works run finds it by the church',
  (SELECT string_agg(item || ':' || array_position(held_in, 'Q4220093'), ',') FROM hand_overs WHERE held_in && ARRAY['Q4220093']::varchar[])
  || '/' || (SELECT count(*) FROM identifiers WHERE value = 'Q4220091'), 'Q4220091:2/0');
SELECT expect_error('queue-192 a hand-over names where the item is held',
  format('INSERT INTO hand_overs (source_id, item, reason, held_in) VALUES (3, %L, %L, %L)', 'Q4220094', 'inside a chapel', '{}'), '23514');
ROLLBACK;

SELECT t_left(42200, 42399, 'Q42200%') AS acts_after \gset
DROP FUNCTION t_acts_taken(text[]);
SELECT expect('queue-193 the part leaves nothing behind', (:acts_after - :acts_before + (SELECT count(*) FROM pg_proc WHERE proname = 't_acts_taken'))::text, '0');

-- The outline question reads its pairs from one reader (outline_pairs()): settle marks a pair with its two versions, and
-- the opener measures it once (outline_agreements), asked or not. The Tower of London's World Heritage boundary and
-- OpenStreetMap's outline of the castle agree: measured once, and neither a curator naming the Tower nor a plain settle
-- marks it again, while OpenStreetMap's new tracing is a new pair (ADR-0146 d3, #2583)
SELECT t_left(91000, 91999, 'Q9100%') AS outline_before \gset
BEGIN;
SELECT t_place(91001);
SELECT t_record(1, '488', 91001) AS outline_whc, t_record(13, 'way/9100001', 91001) AS outline_osm \gset
SELECT t_say(:outline_whc, 'outline', ST_AsText(box(-0.0790, 51.5068, -0.0735, 51.5095))) AS outline_whc_v \gset
SELECT t_say(:outline_osm, 'outline', ST_AsText(box(-0.0788, 51.5068, -0.0735, 51.5094))) AS outline_osm_v \gset
SELECT t_arrive(:outline_osm, 'accepted');
SELECT settle_now();
SELECT coalesce((SELECT string_agg(version_id || ':' || other_version_id, ',') FROM questions_due WHERE ask = 'outline' AND place_id = 91001), 'none') AS outline_due_pair \gset
SELECT t_open_due('outline') >= 0;
SELECT expect('queue-200 the pair is marked with its two versions, and the opener records its measure and asks nothing of two outlines that agree',
  :'outline_due_pair' || '/' || (SELECT count(*) FROM questions WHERE place_id = 91001)
  || '/' || (SELECT count(*) || ':' || bool_and(agreement BETWEEN 0.8 AND 0.99) FROM outline_agreements
              WHERE (version_id, other_version_id) = (least(:outline_whc_v, :outline_osm_v), greatest(:outline_whc_v, :outline_osm_v)))
  || '/' || (SELECT count(*) FROM questions_due WHERE place_id = 91001),
  least(:outline_whc_v, :outline_osm_v) || ':' || greatest(:outline_whc_v, :outline_osm_v) || '/0/1:true/0');
-- two settles of the Tower that touch neither outline: a curator names it, then a plain mark
SELECT t_say(t_cur(91001), 'name', 'Tower of London (fixture)');
SELECT settle_now();
SELECT (SELECT count(*) FROM questions_due WHERE ask = 'outline' AND place_id = 91001) AS outline_due_named \gset
SELECT mark_places(ARRAY[91001]);
SELECT settle_now();
SELECT expect('queue-201 a measured pair is marked no more: a curator naming the place and a plain settle mark nothing',
  :outline_due_named || '/' || (SELECT count(*) FROM questions_due WHERE ask = 'outline' AND place_id = 91001)
  || '/' || (SELECT count(*) FROM outline_agreements WHERE :outline_osm_v IN (version_id, other_version_id)), '0/0/1');
-- OpenStreetMap redraws the castle and a curator accepts the change: a new version, so a new pair, marked and measured
SELECT t_say(:outline_osm, 'outline', ST_AsText(box(-0.0789, 51.5068, -0.0735, 51.5095))) AS outline_osm_v2 \gset
SELECT t_answer(:outline_osm_v2, 'accepted');
SELECT settle_now();
SELECT coalesce((SELECT string_agg(version_id || ':' || other_version_id, ',') FROM questions_due WHERE ask = 'outline' AND place_id = 91001), 'none') AS outline_due_new \gset
SELECT t_open_due('outline') >= 0;
SELECT expect('queue-202 a new tracing of one outline is a new pair: marked with the new version and measured, and the place is asked nothing',
  :'outline_due_new' || '/' || (SELECT count(*) FROM outline_agreements WHERE :outline_whc_v IN (version_id, other_version_id))
  || '/' || (SELECT count(*) FROM questions WHERE place_id = 91001),
  least(:outline_whc_v, :outline_osm_v2) || ':' || greatest(:outline_whc_v, :outline_osm_v2) || '/2/0');
-- the Nazca Lines with three sources' outlines: the World Heritage protected area, OpenStreetMap's outline of the lines
-- alone and Archaeology's area. Three pairs, each marked and measured once; the two that disagree are asked
SELECT t_place(91002);
SELECT t_record(1, '700', 91002) AS outline_naz_whc, t_record(13, 'way/9100002', 91002) AS outline_naz_osm,
       t_record(5, 'Q9100002', 91002) AS outline_naz_arch \gset
SELECT t_say(:outline_naz_whc, 'outline', ST_AsText(box(-75.25, -14.85, -74.95, -14.55)));
SELECT t_say(:outline_naz_osm, 'outline', ST_AsText(box(-75.15, -14.75, -75.05, -14.68)));
SELECT t_say(:outline_naz_arch, 'outline', ST_AsText(box(-75.25, -14.85, -74.96, -14.55)));
SELECT t_arrive(:outline_naz_osm, 'accepted'), t_arrive(:outline_naz_arch, 'accepted');
SELECT settle_now();
SELECT (SELECT count(*) FROM questions_due WHERE ask = 'outline' AND place_id = 91002) AS outline_naz_due \gset
SELECT t_open_due('outline') >= 0;
SELECT mark_places(ARRAY[91002]);
SELECT settle_now();
SELECT expect('queue-203 three sources'' outlines are three pairs, each marked and measured once, the two that disagree asked, and a settle marks none again',
  :outline_naz_due || '/' || (SELECT count(*) FROM outline_agreements a JOIN claim_versions v ON v.id = a.version_id JOIN claims c ON c.id = v.claim_id WHERE c.place_id = 91002)
  || '/' || (SELECT count(*) FROM questions WHERE ask = 'outline' AND place_id = 91002)
  || '/' || (SELECT count(*) FROM questions_due WHERE ask = 'outline' AND place_id = 91002), '3/3/2/0');
-- the pair alone, as settle reads it, measures nothing: the reader is inlined, and its agreement computed only where read
CREATE FUNCTION pg_temp.t_plan_verbose(q text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  l text;
  o text := '';
BEGIN
  FOR l IN EXECUTE 'EXPLAIN (VERBOSE, COSTS OFF) ' || q LOOP
    o := o || l || E'\n';
  END LOOP;
  RETURN o;
END $$;
SELECT expect('queue-204 a caller that reads the pair alone measures nothing, and one that reads the agreement measures it',
  (position('st_intersection' IN lower(pg_temp.t_plan_verbose('SELECT p.place_id, p.version_id, p.other_version_id FROM outline_pairs(ARRAY[91002]) p'))) = 0)
  || '/' || (position('st_intersection' IN lower(pg_temp.t_plan_verbose('SELECT p.agreement FROM outline_pairs(ARRAY[91002]) p'))) > 0), 'true/true');
SELECT expect_error('queue-205 an outline mark names its pair, the lower version first',
  format('INSERT INTO questions_due (ask, place_id, version_id, other_version_id) VALUES (%L, 91001, %s, %s)', 'outline',
         greatest(:outline_whc_v, :outline_osm_v), least(:outline_whc_v, :outline_osm_v)), '23514');
SELECT expect_error('queue-206 no other mark names a second version',
  format('INSERT INTO questions_due (ask, place_id, record_id, version_id, other_version_id) VALUES (%L, 91001, %s, %s, %s)', 'admission',
         :outline_whc, :outline_whc_v, :outline_osm_v), '23514');
SELECT expect('queue-207 the application''s role reads a measure and writes none, and settle reads it',
  has_table_privilege('tyr_app', 'outline_agreements', 'INSERT') || '/' || has_table_privilege('tyr_app', 'outline_agreements', 'UPDATE')
  || '/' || has_table_privilege('tyr_app', 'outline_agreements', 'DELETE') || '/' || has_table_privilege('tyr_settle', 'outline_agreements', 'SELECT'),
  'false/false/false/true');
ROLLBACK;
SELECT t_left(91000, 91999, 'Q9100%') AS outline_after \gset
SELECT expect('queue-208 the outline pairs leave nothing behind',
  (:outline_after - :outline_before + (SELECT count(*) FROM outline_agreements a JOIN claim_versions v ON v.id = a.version_id
                                       JOIN claims c ON c.id = v.claim_id WHERE c.place_id BETWEEN 91000 AND 91999))::text, '0');

-- An outline measure is the pair reader's number (outline_pairs()), recorded by one writer the opener calls
-- (record_outline_measure()), and an outline question references its measure. The Nazca Lines: the World Heritage
-- protected area against OpenStreetMap's outline of the lines alone, which agree far under the line; the Tower of
-- London's World Heritage boundary and OpenStreetMap's outline of the castle, which agree (ADR-0146 d3, #2583)
SELECT t_left(96000, 96999, 'Q9600%') AS measure_before \gset
BEGIN;
SELECT t_place(96001), t_place(96002);
SELECT t_record(1, '9601', 96001) AS measure_naz_whc, t_record(13, 'way/9600101', 96001) AS measure_naz_osm,
       t_record(1, '9602', 96002) AS measure_tower_whc, t_record(13, 'way/9600201', 96002) AS measure_tower_osm \gset
SELECT t_say(:measure_naz_whc, 'outline', ST_AsText(box(-75.25, -14.85, -74.95, -14.55))) AS measure_naz_whc_v \gset
SELECT t_say(:measure_naz_osm, 'outline', ST_AsText(box(-75.15, -14.75, -75.05, -14.68))) AS measure_naz_osm_v \gset
SELECT t_say(:measure_naz_whc, 'name', 'Lines and Geoglyphs of Nasca (measure)') AS measure_naz_name_v \gset
SELECT t_say(:measure_tower_whc, 'outline', ST_AsText(box(-0.0790, 51.5068, -0.0735, 51.5095))) AS measure_tower_whc_v \gset
SELECT t_say(:measure_tower_osm, 'outline', ST_AsText(box(-0.0788, 51.5068, -0.0735, 51.5094))) AS measure_tower_osm_v \gset
SELECT t_arrive(:measure_naz_osm, 'accepted'), t_arrive(:measure_tower_osm, 'accepted');
SELECT settle_now();
SELECT least(:measure_naz_whc_v, :measure_naz_osm_v) AS measure_naz_lo, greatest(:measure_naz_whc_v, :measure_naz_osm_v) AS measure_naz_hi,
       least(:measure_tower_whc_v, :measure_tower_osm_v) AS measure_tower_lo, greatest(:measure_tower_whc_v, :measure_tower_osm_v) AS measure_tower_hi,
       (SELECT count(*) FROM questions_due WHERE ask = 'outline' AND place_id IN (96001, 96002)) AS measure_due \gset
SET ROLE tyr_app;
SELECT expect_error('queue-209 the application''s role records no measure of its own: the Nazca pair written as agreeing is refused',
  format('INSERT INTO outline_agreements (version_id, other_version_id, agreement) VALUES (%s, %s, 0.99)', :measure_naz_lo, :measure_naz_hi), '42501');
SELECT expect_error('queue-210 nor asks a pair whose measure no one recorded: an outline question names its measure',
  format('INSERT INTO questions (ask, place_id, version_id, other_version_id, opener) VALUES (%L, 96001, %s, %s, %L)', 'outline',
         :measure_naz_lo, :measure_naz_hi, 'pass'), '23503');
-- two versions the reader states as no pair: the Tower's outline against the Nazca Lines', and a name against an outline
SELECT coalesce(record_outline_measure(96001, least(:measure_tower_whc_v, :measure_naz_whc_v), greatest(:measure_tower_whc_v, :measure_naz_whc_v))::text, 'none')
       || '/' || coalesce(record_outline_measure(96001, least(:measure_naz_name_v, :measure_naz_osm_v), greatest(:measure_naz_name_v, :measure_naz_osm_v))::text, 'none')
       AS measure_no_pair \gset
RESET ROLE;
SELECT expect('queue-211 the writer records only what the pair reader states: two places'' outlines, and a name against an outline, answer nothing and are recorded nowhere',
  :measure_due || '/' || :'measure_no_pair' || '/' || (SELECT count(*) FROM outline_agreements
                                                         WHERE :measure_tower_whc_v IN (version_id, other_version_id) OR :measure_naz_name_v IN (version_id, other_version_id)),
  '2/none/none/0');
SELECT t_open_due('outline') >= 0;
SELECT expect('queue-212 the opener records each pair through the writer at the reader''s measure, and asks the Nazca Lines, far under the line, and not the Tower of London',
  (SELECT string_agg(round(a.agreement::numeric, 2) || ':' || (SELECT count(*) FROM questions q WHERE q.ask = 'outline' AND q.version_id = a.version_id
                                                                 AND q.other_version_id = a.other_version_id), ',' ORDER BY a.agreement)
     FROM outline_agreements a WHERE (a.version_id, a.other_version_id) IN ((:measure_naz_lo, :measure_naz_hi), (:measure_tower_lo, :measure_tower_hi)))
  || '/' || (SELECT count(*) FROM outline_agreements a JOIN outline_pairs(ARRAY[96001, 96002]) p USING (version_id, other_version_id)
              WHERE a.agreement = p.agreement), '0.08:1,0.93:0/2');
-- two settles of both places: a plain mark, then a curator naming the Tower
SELECT mark_places(ARRAY[96001, 96002]);
SELECT settle_now();
SELECT t_say(t_cur(96002), 'name', 'Tower of London (measure)');
SELECT settle_now();
SELECT expect('queue-213 a recorded pair is marked no more: the Nazca Lines'' question stays open in the queue, and the Tower is asked nothing',
  (SELECT count(*) FROM questions_due WHERE place_id IN (96001, 96002)) || '/' || (SELECT count(*) FROM queue WHERE ask = 'outline' AND place_id = 96001)
  || '/' || (SELECT count(*) FROM questions WHERE place_id = 96002), '0/1/0');
SELECT expect('queue-214 the writer answers a recorded pair''s measure again and records it once',
  round(record_outline_measure(96002, :measure_tower_lo, :measure_tower_hi)::numeric, 2)
  || '/' || (SELECT count(*) FROM outline_agreements WHERE (version_id, other_version_id) = (:measure_tower_lo, :measure_tower_hi)), '0.93/1');
ROLLBACK;
SELECT t_left(96000, 96999, 'Q9600%') AS measure_after \gset
SELECT expect('queue-215 the outline measures leave nothing behind',
  (:measure_after - :measure_before + (SELECT count(*) FROM outline_agreements a JOIN claim_versions v ON v.id = a.version_id
                                       JOIN claims c ON c.id = v.claim_id WHERE c.place_id BETWEEN 96000 AND 96999))::text, '0');
