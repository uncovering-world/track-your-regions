-- smoke/07-statements-values.sql: Statements, the gate and what is shown (model.sql § 8 and § 14), values: a held
-- value keeps its source's provenance, a value is a version and never an edit, what a gated source's dropped value
-- leaves, a curator's edit and first correction, and credits.
-- It runs under the provider's mirror, before the canon's first release. Its cases that read the canon's releases are
-- in smoke/20-statements.sql.
-- It holds ADR-0043, ADR-0085, ADR-0149, ADR-0172, ADR-0173, ADR-0180, ADR-0218, ADR-0219, ADR-0225.
-- Cases statements-001 to statements-136, statements-356.
-- It needs from earlier files:
--   smoke/01-base.sql: the variable :wv
--   smoke/02-time.sql: the temporary table q_places; the variables :liv_wd, :liverpool, :r_dub, :r_dub_whc
--   smoke/06-entities-sources.sql: the variables :arc, :area_v1, :cologne, :cologne_pow, :cologne_unesco, :q_keep
-- and smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- ---------------------------------------------------------------- Bamiyan, a held value keeps its source's provenance
BEGIN;
SELECT t_place() AS bamiyan \gset
SELECT t_record(1, '208', :bamiyan) AS bam_rec \gset
SELECT t_say(:bam_rec, 'name', 'Cultural Landscape and Archaeological Remains of the Bamiyan Valley');
SELECT t_say(:bam_rec, 'listed', NULL, 1, '2003-07');
SELECT t_say(:bam_rec, 'danger', NULL, 1, '2003-07', skey => '2003');
SELECT t_run(5) AS arch_run \gset
SELECT t_record(5, 'Q990000001', :bamiyan) AS bam_arch \gset
SELECT t_say(:bam_arch, 'admission', 'admitted', 5, rsn => 'admitted-by-readers');
COMMIT;
SELECT t_arrive(:bam_arch, 'accepted');
-- a later Archaeology run states its type: a gated source's shown fact waits for a curator
SELECT t_run(5) AS arch_run2 \gset
SELECT t_say(:bam_arch, 'type', 'site', 5) AS bam_type \gset
SELECT expect('statements-001 held: no type yet, and the queue asks it', coalesce((SELECT type FROM memberships WHERE place_id = :bamiyan AND kind_id = 5), '(none)') || '/' || (SELECT ask FROM queue WHERE version_id = :bam_type), '(none)/proposal');
SELECT t_answer(:bam_type, 'accepted');
SELECT expect('statements-002 accepted: an archaeological site', (SELECT type FROM memberships WHERE place_id = :bamiyan AND kind_id = 5), 'site');
SELECT expect('statements-003 the value is still Archaeology''s, accepted by a curator', (SELECT c.source_id || ' decided by ' || v.decided_by FROM claim_versions v JOIN claims c ON c.id = v.claim_id WHERE v.id = :bam_type), '5 decided by 1');
-- an overlapping stay of one record fails nothing: it is written and listed for a curator, and each day shows one value
SELECT t_say(:bam_rec, 'danger', NULL, 1, '2010', '2012', '2010') AS bam_overlap \gset
SELECT expect('statements-004 an overlapping stay is listed, and each day shows one', (SELECT ask FROM queue WHERE version_id = :bam_overlap) || '/' || (SELECT count(*) FROM shown_claims WHERE place_id = :bamiyan AND kind_key = 1 AND field = 'danger' AND shown_days @> d('2011-01-01')), 'overlap/1');

-- ---------------------------------------------------------------- a curator corrects UNESCO's area (fixture values)
SELECT t_say(t_cur(:cologne), 'area_ha', '1.2', 1, rsn => 'curator-correction') AS cur_area \gset
SELECT expect('statements-005 the curator''s area is shown', (SELECT value_num || ' from ' || source_id FROM shown_claims WHERE place_id = :cologne AND field = 'area_ha'), '1.2 from 11');
-- UNESCO's next run states another figure: a new version supersedes its own old one
SELECT t_run(1) AS unesco_run3 \gset
SELECT t_say(:cologne_unesco, 'area_ha', '1.1', 1) AS new_area \gset
SELECT expect('statements-006 the curator''s value stays shown', (SELECT value_num::text FROM shown_claims WHERE place_id = :cologne AND field = 'area_ha'), '1.2');
SELECT expect('statements-007 the field''s history is its versions (the changeset)', (SELECT string_agg(v.value_num || ':' || c.source_id || ':' || (v.retracted_at IS NULL), ' ' ORDER BY v.id) FROM claim_versions v JOIN claims c ON c.id = v.claim_id WHERE c.place_id = :cologne AND c.field = 'area_ha'), '1.0:1:false 1.2:11:true 1.1:1:true');
SELECT t_retract(:cur_area);
SELECT expect('statements-008 the curator takes theirs back: UNESCO''s shows', (SELECT value_num || ' from ' || source_id FROM shown_claims WHERE place_id = :cologne AND field = 'area_ha'), '1.1 from 1');

-- ---------------------------------------------------------------- nothing needs remembering
SELECT expect_error('statements-009 a raw DELETE of a version is refused: retract it', format('DELETE FROM claim_versions WHERE id = %s', :area_v1), '23514');
-- a merge moves identifiers; records, claims and questions follow by their keys; undo moves them back
BEGIN;
SELECT t_place() AS aachen \gset
SELECT t_record(1, '3', :aachen) AS aa_rec \gset
SELECT t_say(:aa_rec, 'name', 'Aachen Cathedral');
SELECT t_say(:aa_rec, 'listed', NULL, 1, '1978');
SELECT t_place() AS dup \gset
SELECT t_record(4, 'Q990000004', :dup) AS dup_rec \gset
SELECT t_say(:dup_rec, 'name', 'Aachen Cathedral');
SELECT t_say(:dup_rec, 'admission', 'admitted', 4);
SELECT t_cur(:dup) AS dup_cur \gset
SELECT t_say(:dup_cur, 'subtitle', 'Palatine Chapel (fixture)');
COMMIT;
SELECT t_arrive(:dup_rec, 'accepted');
BEGIN;
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', :aachen, :dup, 'similar', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS aa_pair \gset
WITH m AS (UPDATE identifiers SET place_id = :aachen WHERE place_id = :dup RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) SELECT id, :dup, :aachen, 'merge', :aa_pair, 1 FROM m;
UPDATE places SET merged_into_id = :aachen WHERE id = :dup;
COMMIT;
SELECT expect('statements-010 merged: one place in both kinds, the folded one in none', (SELECT string_agg(kind_id::text, ',' ORDER BY kind_id) FROM memberships WHERE place_id = :aachen AND offered_days @> today_day()) || ' / ' || (SELECT count(*) FROM memberships WHERE place_id = :dup AND NOT isempty(offered_days)), '1,4 / 0');
SELECT expect('statements-011 its record and claims followed the identifier', (SELECT count(*) FROM claims WHERE record_id = :dup_rec AND place_id = :aachen)::text, '2');
SELECT expect('statements-012 a curator''s statement on the folded place followed it too, by its tyr identifier', (SELECT (c.place_id = :aachen)::text || '/' || p.subtitle FROM claims c JOIN places p ON p.id = :aachen WHERE c.record_id = :dup_cur), 'true/Palatine Chapel (fixture)');
BEGIN;
WITH u AS (UPDATE identifier_moves SET undone_at = now(), undone_by = 1
            WHERE from_place_id = :dup AND to_place_id = :aachen AND cause = 'merge' AND undone_at IS NULL
            RETURNING identifier_id, from_place_id)
UPDATE identifiers i SET place_id = u.from_place_id FROM u WHERE i.id = u.identifier_id;
UPDATE places SET merged_into_id = NULL WHERE id = :dup;
COMMIT;
SELECT expect('statements-013 undone: each place back in its kind', (SELECT string_agg(place_id || ':' || kind_id, ',' ORDER BY place_id, kind_id) FROM memberships WHERE place_id IN (:aachen, :dup) AND offered_days @> today_day()), :'aachen' || ':1,' || :'dup' || ':4');
-- the daily job only marks; its settle changes nothing that a read of the day did not already say
SELECT md5(string_agg(m::text, '' ORDER BY place_id, kind_id)) AS before FROM memberships m \gset
BEGIN;
SELECT expect('statements-014 the job marks the places with a bound on 2021-07-22', (mark_bounds_passed(d('2021-07-22') - 1, d('2021-07-22')) >= 1)::text, 'true');
COMMIT;
SELECT expect('statements-015 and settling them changes nothing', (SELECT md5(string_agg(m::text, '' ORDER BY place_id, kind_id)) FROM memberships m), :'before');

-- ---------------------------------------------------------------- a value is a version, never an edit (no privilege needed)
SELECT expect_error('statements-016 a value is never edited in place, not even by the superuser', format('UPDATE claim_versions SET value_num = 9.9 WHERE id = %s', :new_area), '23514');
SELECT expect('statements-017 a curator may rank a statement', (SELECT count(*) FROM (SELECT t_rank(:cologne_unesco, 'area_ha', 'preferred', 1)) x)::text, '1');
SELECT expect('statements-018 and the ranked value shows', (SELECT value_num || ' from ' || source_id FROM shown_claims WHERE place_id = :cologne AND field = 'area_ha'), '1.1 from 1');

-- ---------------------------------------------------------------- cost, measured (000 places of an ungated kind)
-- Public art's reader is gated on a fresh seed; the measurement is of an ungated one, so the fixture opens it
UPDATE sources SET gated = false WHERE id = 3;
\timing on
BEGIN;
SELECT t_run(3) AS pa_run \gset
CREATE TEMP TABLE bulk AS SELECT t_place() AS id FROM generate_series(1, :bulk_n);
ALTER TABLE bulk ADD COLUMN rec int;
UPDATE bulk SET rec = t_record(3, 'Q' || (800000 + id), id);
-- the fountains stand at random points, seeded so that every run places them alike and reads the same counts
SELECT setseed(0.2634);
SELECT count(t_say(rec, 'name', 'a fountain')), count(t_say(rec, 'location', pt(-10 + random() * 40, 35 + random() * 25))),
       count(t_say(rec, 'stood', NULL, NULL, '1850')), count(t_say(rec, 'admission', 'admitted', 3)),
       count(t_say(rec, 'description', 'a fountain'))
  FROM bulk;
COMMIT;
\timing off
SELECT expect('statements-019 3,000 places settled in their one commit', (SELECT count(*) FROM memberships m JOIN bulk b ON b.id = m.place_id WHERE m.kind_id = 3 AND m.offered_days @> today_day())::text, :'bulk_n');
\timing on
BEGIN; -- 3,000 renames, written as versions: each supersedes its statement's old one
SELECT t_run(3) AS pa_run2 \gset
SELECT count(t_say(rec, 'name', 'a fountain, renamed')) FROM bulk;
COMMIT;
\timing off
SELECT expect('statements-020 the renames are shown after their one commit', (SELECT count(*) FROM places p JOIN bulk b ON b.id = p.id WHERE p.name = 'a fountain, renamed')::text, :'bulk_n');
\timing on
SELECT t_say(t_cur(:cologne), 'description', 'one curator write');
\timing off
UPDATE sources SET gated = true WHERE id = 3;

-- ---------------------------------------------------------------- probes
-- a held change of an existing value: the stored value stays shown while it waits; a refusal keeps it
SELECT t_run(4) AS pow_run2 \gset
SELECT t_say(:cologne_pow, 'name', 'Hohe Domkirche St. Peter') AS rename_v \gset
SELECT expect('statements-021 a held rename: the old name stays, the queue asks a change', (SELECT name FROM places WHERE id = :cologne) || '/' || (SELECT ask FROM queue WHERE version_id = :rename_v), 'Cologne Cathedral/change');
SELECT t_answer(:rename_v, 'refused');
SELECT expect('statements-022 refused: still the old name, and the same value is never asked again', (SELECT name FROM places WHERE id = :cologne) || '/' || (t_say(:cologne_pow, 'name', 'Hohe Domkirche St. Peter') IS NULL) || '/' || (SELECT count(*) FROM queue WHERE place_id = :cologne), 'Cologne Cathedral/true/0');
-- an arrival refused: not admitted, and its name never shown
BEGIN;
SELECT t_place() AS x2 \gset
SELECT t_record(4, 'Q990000005', :x2) AS refused_rec \gset
SELECT t_say(:refused_rec, 'name', 'Refused chapel (fixture)');
SELECT t_say(:refused_rec, 'admission', 'admitted', 4);
COMMIT;
SELECT t_arrive(:refused_rec, 'refused');
SELECT expect('statements-023 a refused arrival is not admitted and shows no name', (SELECT state FROM memberships WHERE place_id = :x2 AND kind_id = 4) || '/' || coalesce((SELECT name FROM places WHERE id = :x2), '(none)') || '/' || (SELECT count(*) FROM eligible_versions WHERE place_id = :x2), 'refused/(none)/0');
SELECT expect('statements-024 a no is answered once: never back to proposed', (SELECT expect_error('statements-024', format('UPDATE records SET status = %L WHERE id = %s', 'proposed', :refused_rec), '23514') LIKE 'PASS%')::text, 'true');
-- the gate fails closed: a gated record written with no question waits, and a writer cannot name it accepted
SELECT t_place() AS x3 \gset
SELECT t_record(6, 'Q990000006', :x3) AS gated_rec \gset
SELECT expect('statements-025 a gated record arrives proposed with no question written', (SELECT status FROM records WHERE id = :gated_rec), 'proposed');
SELECT expect_error('statements-026 a writer cannot name a gated arrival accepted', format('INSERT INTO records (source_id, scheme, identifier_id, place_id, status, first_seen_run_id) SELECT 6, %L, i.id, i.place_id, %L, (SELECT max(id) FROM runs) FROM identifiers i WHERE i.value = %L', 'wikidata', 'accepted', 'Q990000006'), '23514');
SELECT expect_error('statements-027 nor a gated shown version', format('INSERT INTO claim_versions (claim_id, value_text, status, asserted_run_id) VALUES ((SELECT id FROM claims WHERE record_id = %s AND field = %L), %L, %L, %s)', :cologne_pow, 'name', 'Kölner Dom', 'accepted', :pow_run2), '23514');
-- two records of one source on one place (two items for one building): each holds its own periods; a merge never
-- conflicts
BEGIN;
SELECT t_place() AS x4a \gset
SELECT t_place() AS x4b \gset
SELECT t_record(3, 'Q700001', :x4a) AS x4a_rec \gset
SELECT t_record(3, 'Q700002', :x4b) AS x4b_rec \gset
SELECT t_say(:x4a_rec, 'name', 'Fontana di Trevi');
SELECT t_say(:x4b_rec, 'name', 'Trevi Fountain');
SELECT t_say(:x4a_rec, 'admission', 'admitted', 3);
SELECT t_say(:x4b_rec, 'admission', 'admitted', 3);
COMMIT;
-- Public art's reader is gated: a curator takes both arrivals in
SELECT t_arrive(:x4a_rec, 'accepted');
SELECT t_arrive(:x4b_rec, 'accepted');
BEGIN;
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', :x4a, :x4b, 'curator', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS merge_pair_a \gset
WITH m AS (UPDATE identifiers SET place_id = :x4a WHERE place_id = :x4b RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) SELECT id, :x4b, :x4a, 'merge', :merge_pair_a, 1 FROM m;
UPDATE places SET merged_into_id = :x4a WHERE id = :x4b;
COMMIT;
SELECT expect('statements-028 merged two Wikidata duplicates: both records stand, the lower record''s name shows', (SELECT count(*) FROM records WHERE place_id = :x4a AND source_id = 3) || '/' || (SELECT name FROM places WHERE id = :x4a), '2/Fontana di Trevi');
-- the registry is enforced: one current value per statement, one statement of a single untimed field, no period on an
-- untimed one
SELECT t_say(:x4a_rec, 'description', 'baroque fountain') AS x5a \gset
SELECT t_say(:x4a_rec, 'description', 'a baroque fountain in Rome') AS x5b \gset
SELECT expect('statements-029 a second value supersedes the first', (SELECT count(*) FROM claim_versions v JOIN claims c ON c.id = v.claim_id WHERE c.record_id = :x4a_rec AND c.field = 'description' AND v.retracted_at IS NULL)::text, '1');
SELECT expect_error('statements-030 a second statement of a single untimed field is refused', format('INSERT INTO claims (record_id, field, statement_key) VALUES (%s, %L, %L)', :x4a_rec, 'description', 'other'), '23514');
SELECT expect_error('statements-031 a period on an untimed field is refused', format('SELECT t_say(%s, %L, %L, vfrom => %L)', :x4a_rec, 'description', 'dated', '2001'), '23514');
-- two names of one record on one day fail nothing: the second, once accepted, is listed as an overlap
SELECT t_say(:x4a_rec, 'name', 'Trevi', skey => 'second') AS x5d \gset
SELECT t_answer(:x5d, 'accepted') WHERE (SELECT status FROM claim_versions WHERE id = :x5d) = 'proposed';
SELECT expect('statements-032 a second name on the same days is listed, not refused, and asked beside the merged duplicate''s name', (SELECT string_agg(ask, ',' ORDER BY ask) FROM queue WHERE version_id = :x5d), 'overlap,views');
-- value domains
SELECT expect_error('statements-033 admission ''Refused'' is not a verdict', format('SELECT t_say(%s, %L, %L, 3)', :x4a_rec, 'admission', 'Refused'), '23514');
SELECT expect_error('statements-034 criterion xiv does not exist', format('SELECT t_say(%s, %L, %L, 1, skey => %L)', :cologne_unesco, 'criterion', 'xiv', 'xiv'), '23514');
SELECT expect_error('statements-035 an area is not negative', format('SELECT t_say(%s, %L, %L, 1)', :cologne_unesco, 'area_ha', '-5'), '23514');
SELECT expect_error('statements-036 a type is the kind''s', format('SELECT t_say(%s, %L, %L, 3)', :x4a_rec, 'type', 'cathedral'), '23514');
SELECT expect_error('statements-037 Art Museums files no types: a type the vocabulary of @tyr/shared/placeTypes does not hold is refused', format('SELECT t_say(t_cur(%s), %L, %L, 2)', :cologne, 'type', 'art-museum'), '23514');
-- a membership fact only in a kind its source may speak of
SELECT expect_error('statements-038 UNESCO cannot admit a place to Places of worship', format('SELECT t_say(%s, %L, %L, 4)', :cologne_unesco, 'admission', 'admitted'), '23503');
-- merging a whole: its parts follow the survivor (the pair answered "same" first); each record already holds a part, so
-- both are serial objects and either may survive (ADR-0218 d14)
BEGIN;
SELECT t_place() AS world \gset
SELECT t_place() AS w8dup \gset
SELECT t_place() AS placing \gset
SELECT t_place() AS p8b \gset
SELECT t_record(1, '1001', :world) AS serial_rec \gset
SELECT t_record(12, 'Q990000007', :w8dup) AS w8dup_rec \gset
SELECT t_say(:serial_rec, 'name', 'Fixture serial site');
SELECT t_say(:serial_rec, 'listed', NULL, 1, '2000');
SELECT t_say(t_record(10, '1001-001#1', :placing), 'part_of', :w8dup::text, skey => '1001', rl => 'component');
SELECT t_say(t_record(10, '1001-002#1', :p8b), 'part_of', :world::text, skey => '1001', rl => 'component');
COMMIT;
BEGIN;
SET CONSTRAINTS places_merge_guard IMMEDIATE;
SELECT expect_error('statements-039 a whole is not folded without a curator''s same', format('UPDATE places SET merged_into_id = %s WHERE id = %s', :world, :w8dup), '23514');
COMMIT;
BEGIN;
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', :world, :w8dup, 'item', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS serial_pair \gset
WITH m AS (UPDATE identifiers SET place_id = :world WHERE place_id = :w8dup RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) SELECT id, :w8dup, :world, 'merge', :serial_pair, 1 FROM m;
UPDATE places SET merged_into_id = :world WHERE id = :w8dup;
COMMIT;
SELECT expect('statements-040 the survivor has the parts, its own and the folded record''s', (SELECT count(*) FROM whole_leaves WHERE whole_id = :world)::text || '/' || (SELECT count(*) FROM whole_leaves WHERE whole_id = :w8dup), '2/0');
-- the dome of St Peter's is a feature of the basilica, which keeps its dot and makes no whole
BEGIN;
SELECT t_place() AS stpeter \gset
SELECT t_place() AS dome \gset
SELECT t_say(t_cur(:stpeter), 'name', 'St. Peter''s Basilica');
SELECT t_say(t_cur(:stpeter), 'location', pt(12.4534, 41.9022));
SELECT t_say(t_cur(:dome), 'name', 'St. Peter''s dome');
SELECT t_say(t_cur(:dome), 'part_of', :stpeter::text, rl => 'feature', skey => 'basilica');
COMMIT;
SELECT expect('statements-041 a feature makes no whole', (SELECT has_parts::text || '/' || (location IS NOT NULL) FROM places WHERE id = :stpeter) || '/' || (SELECT count(*) FROM whole_leaves WHERE whole_id = :stpeter), 'false/true/0');
-- one bad edge in a 502-place batch of an ungated source: the batch commits, the edge is listed
BEGIN;
SELECT t_run(12) AS pair_run \gset
CREATE TEMP TABLE b502 AS SELECT g, t_place() AS id FROM generate_series(1, 502) g;
ALTER TABLE b502 ADD COLUMN rec int;
UPDATE b502 SET rec = t_record(12, 'Q' || (600000 + g), id);
SELECT count(t_say(rec, 'name', 'batch place ' || g)) FROM b502;
SELECT count(t_say(a.rec, 'part_of', b.id::text, skey => 'p361', rl => 'member')) FROM b502 a JOIN b502 b ON (a.g, b.g) IN ((1, 2), (2, 1));
COMMIT;
-- each edge names a place with no part yet, so each is a proposal; a curator accepts both in one batch
BEGIN;
SELECT count(*) FROM (SELECT t_answer(v.id, 'accepted') FROM claim_versions v JOIN b502 b ON b.rec = v.record_id
                       WHERE v.field = 'part_of' AND v.status = 'proposed') x;
COMMIT;
SELECT expect('statements-042 the batch stands; one edge listed', (SELECT count(*) FROM places p JOIN b502 b ON b.id = p.id WHERE p.name LIKE 'batch place %') || '/' || (SELECT count(*) FROM part_cycles pc JOIN b502 b ON b.id = pc.part_id), '502/1');
-- a proposal the next run supersedes is moot: only the newest is asked, the old one is not answered
SELECT t_run(4) AS pow_run3 \gset
SELECT t_say(:cologne_pow, 'name', 'Kölner Dom') AS x11a \gset
SELECT t_run(4) AS pow_run4 \gset
SELECT t_say(:cologne_pow, 'name', 'Kölner Dom (Hohe Domkirche)') AS x11b \gset
SELECT expect('statements-043 one change asked, the newest', (SELECT string_agg(version_id::text, ',') FROM queue WHERE place_id = :cologne), :'x11b');
SELECT expect_error('statements-044 the superseded proposal is not answered', format('SELECT t_answer(%s, %L)', :x11a, 'accepted'), '23514');
SELECT t_answer(:x11b, 'refused');
-- a source priority is an input: the caches follow it
SELECT t_say(t_record(12, 'Q4176'), 'name', 'Kölner Dom (Wikidata)');
SELECT expect('statements-045 UNESCO''s name shows by priority', (SELECT name FROM places WHERE id = :cologne), 'Cologne Cathedral');
UPDATE sources SET priority = 5 WHERE id = 12;
SELECT t_settle_later() AS settled_later \gset
SELECT expect('statements-046 Wikidata first after a priority change: the cache follows', (SELECT name FROM places WHERE id = :cologne), 'Kölner Dom (Wikidata)');
UPDATE sources SET priority = 40 WHERE id = 12;
SELECT t_settle_later() AS settled_later \gset
SELECT expect('statements-047 and back', (SELECT name FROM places WHERE id = :cologne), 'Cologne Cathedral');
-- a source's role is an input too: a source made a curator's ranks its statements first, and its places follow
UPDATE sources SET role = 'curator' WHERE id = 12;
SELECT t_settle_later() AS settled_role \gset
SELECT name AS role_name FROM places WHERE id = :cologne \gset
UPDATE sources SET role = 'run' WHERE id = 12;
SELECT t_settle_later() AS settled_role2 \gset
SELECT expect('statements-356 a source''s role changed settles its places: a curator''s statements rank first, and back',
  :settled_role || ':' || :'role_name' || '/' || :settled_role2 || ':' || (SELECT name FROM places WHERE id = :cologne),
  :settled_role || ':Kölner Dom (Wikidata)/' || :settled_role2 || ':Cologne Cathedral');
-- a calendar day is checked
SELECT expect('statements-048 2021-02-31 is not a day', edtf_ok('2021-02-31')::text || '/' || edtf_ok('2024-02-29')::text || '/' || edtf_ok('2023-02-29')::text, 'false/true/false');
SELECT expect_error('statements-049 and is refused at the CHECK', format('SELECT t_say(%s, %L, NULL, 1, %L)', :cologne_unesco, 'danger', '2021-02-31'), '23514');
-- caches and derived tables are settle's alone: the application's role is granted neither
SET ROLE tyr_app;
SELECT expect_error('statements-050 a cached column is not written by hand', format('UPDATE places SET name = %L WHERE id = %s', 'hand-written', :cologne), '42501');
SELECT expect_error('statements-051 nor a derived table', format('DELETE FROM memberships WHERE place_id = %s', :cologne), '42501');
SELECT expect_error('statements-052 nor a new place with a cache', format('INSERT INTO places (name) VALUES (%L)', 'hand-made'), '42501');
RESET ROLE;
-- a held period change while the old stays shown: no exclusion error
SELECT t_run(5) AS arch_run3 \gset
SELECT t_say(:bam_arch, 'stood', NULL, NULL, '-0200') AS stood_old \gset
SELECT t_answer(:stood_old, 'accepted');
SELECT t_run(5) AS arch_run4 \gset
SELECT t_say(:bam_arch, 'stood', NULL, NULL, '-0300') AS stood_new \gset
SELECT expect('statements-053 the old period stays shown beside the held one, and the commit stood', (SELECT valid_from FROM shown_claims WHERE place_id = :bamiyan AND field = 'stood') || '/' || (SELECT status FROM claim_versions WHERE id = :stood_new), '-0200/proposed');
SELECT t_answer(:stood_new, 'accepted');
SELECT expect('statements-054 accepted: it replaces the old', (SELECT valid_from FROM shown_claims WHERE place_id = :bamiyan AND field = 'stood'), '-0300');
-- a curator's rank belongs to the statement and survives the source restating (Liverpool)
SELECT t_run(12) AS wd_run2 \gset
SELECT t_say(:liv_wd, 'listed', NULL, 1, '2004-07-01', '2021-07-21', skey => 'Q-liv$listed');
SELECT expect('statements-055 Wikidata restates the start: still delisted 21 July 2021', (SELECT day_label(max(upper(r)) - 1) FROM memberships m, unnest(m.offered_days) r WHERE m.place_id = :liverpool AND m.kind_id = 1) || '/' || (SELECT rank FROM claims WHERE record_id = :liv_wd AND field = 'listed'), '2021-07-21/preferred');

-- a statement written twice in one INSERT: the later value stands and retracts the earlier (claim_versions_supersede)
SELECT t_place() AS x1c \gset
SELECT t_record(12, 'Q990000022', :x1c) AS x1c_rec \gset
SELECT t_say(:x1c_rec, 'name', 'First') IS NOT NULL;
INSERT INTO claim_versions (claim_id, value_text, asserted_run_id)
SELECT c.id, x.v, (SELECT max(id) FROM runs WHERE source_id = 12)
  FROM claims c CROSS JOIN (VALUES (1, 'Second'), (2, 'Third')) x(o, v)
 WHERE c.record_id = :x1c_rec AND c.field = 'name' ORDER BY x.o;
SELECT expect('statements-056 two versions of one statement in one INSERT: the later stands, the earlier is retracted',
  (SELECT string_agg(v.value_text || ':' || CASE WHEN v.retracted_at IS NULL THEN 'current' ELSE 'retracted' END, ',' ORDER BY v.id)
     FROM claim_versions v JOIN claims c ON c.id = v.claim_id WHERE c.record_id = :x1c_rec AND c.field = 'name')
  || ' / ' || (SELECT name FROM places WHERE id = :x1c), 'First:retracted,Second:retracted,Third:current / Third');
-- A, then B and A again in one statement: A is written anew, since B superseded it first
INSERT INTO claim_versions (claim_id, value_text, asserted_run_id)
SELECT c.id, x.v, (SELECT max(id) FROM runs WHERE source_id = 12)
  FROM claims c CROSS JOIN (VALUES (1, 'Fourth'), (2, 'Third')) x(o, v)
 WHERE c.record_id = :x1c_rec AND c.field = 'name' ORDER BY x.o;
SELECT expect('statements-057 B then A in one statement leaves A standing, not B',
  (SELECT string_agg(v.value_text || ':' || CASE WHEN v.retracted_at IS NULL THEN 'current' ELSE 'retracted' END, ',' ORDER BY v.id)
     FROM claim_versions v JOIN claims c ON c.id = v.claim_id WHERE c.record_id = :x1c_rec AND c.field = 'name')
  || ' / ' || (SELECT name FROM places WHERE id = :x1c), 'First:retracted,Second:retracted,Third:retracted,Fourth:retracted,Third:current / Third');

-- ---------------------------------------------------------------- probes
-- a picture with its credit, the subtitle, the article, the UNESCO link and the country names have homes
SELECT t_say(:cologne_unesco, 'picture', 'https://commons.wikimedia.org/wiki/Special:FilePath/Kölner_Dom_von_Osten.jpg',
             cr => '{"author": "Fixture Author", "license": "CC BY-SA 4.0", "licenseUrl": "https://creativecommons.org/licenses/by-sa/4.0/", "detailsUrl": "https://commons.wikimedia.org/wiki/File:K%C3%B6lner_Dom_von_Osten.jpg"}');
SELECT t_say(:cologne_pow, 'subtitle', 'Catholic cathedral in Cologne') AS subtitle_ver \gset
SELECT t_answer(:subtitle_ver, 'accepted');
SELECT t_say(t_record(12, 'Q4176'), 'wikipedia_url', 'https://en.wikipedia.org/wiki/Cologne_Cathedral');
SELECT expect('statements-058 the card''s fields have homes', (SELECT picture_credit->>'author' || ' | ' || subtitle || ' | ' || wikipedia_url FROM places WHERE id = :cologne), 'Fixture Author | Catholic cathedral in Cologne | https://en.wikipedia.org/wiki/Cologne_Cathedral');
SELECT expect('statements-059 the UNESCO link is the site''s own id; a country''s name is the base layer''s', (SELECT value FROM identifiers WHERE place_id = :cologne AND scheme = 'whc') || ' | ' || (SELECT name FROM countries WHERE key = 'SE'), '292bis | Sweden');
SELECT expect_error('statements-060 a picture with no credit is refused', format('SELECT t_say(%s, %L, %L)', :cologne_unesco, 'picture', 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Dom.jpg'), '23514');
SELECT expect_error('statements-061 a picture from elsewhere is refused (ADR-0043)', format('SELECT t_say(%s, %L, %L, cr => %L)', :cologne_unesco, 'picture', 'https://whc.unesco.org/uploads/sites/gallery/original/site_0292_0001.jpg', '{"author": "x", "license": "CC BY-SA 4.0", "licenseUrl": null, "detailsUrl": null}'), '23514');
-- the identifier key admits Maloti-Drakensberg, Baalbek and the Pergamon Altar
BEGIN;
SELECT t_place() AS sehlabathebe \gset
SELECT t_place() AS ukhahlamba \gset
SELECT t_say(t_record(10, '985ter-001#1', :sehlabathebe), 'component_ref', '985ter-001');
SELECT t_say(t_record(10, '985ter-001#2', :ukhahlamba), 'component_ref', '985ter-001');
COMMIT;
SELECT expect('statements-062 one reference names two standing places', (SELECT count(DISTINCT place_id) FROM shown_claims WHERE field = 'component_ref' AND value_code = '985ter-001')::text, '2');
BEGIN;
SELECT t_place() AS baalbek_arch \gset
SELECT t_place() AS baalbek_whs \gset
SELECT t_say(t_record(5, 'Q990000008', :baalbek_arch), 'name', 'Baalbek');
SELECT t_say(t_record(1, '294', :baalbek_whs), 'name', 'Baalbek');
INSERT INTO identifiers (scheme, value, role, place_id) VALUES ('wikidata', 'Q990000008', 'refers', :baalbek_whs);
COMMIT;
SELECT expect('statements-063 Archaeology''s Baalbek is the item; the World Heritage site refers to it', (SELECT string_agg(role || ':' || (place_id = :baalbek_arch), ',' ORDER BY role) FROM identifiers WHERE value = 'Q990000008'), 'identifies:true,refers:false');
SELECT expect_error('statements-064 a record never arrives on an id that only refers', format('INSERT INTO records (source_id, scheme, identifier_id, identifier_role, place_id, first_seen_run_id) SELECT 12, %L, i.id, %L, i.place_id, (SELECT max(id) FROM runs WHERE source_id = 12) FROM identifiers i WHERE i.value = %L AND i.role = %L', 'wikidata', 'refers', 'Q990000008', 'refers'), '23514');
BEGIN;
SELECT t_place() AS pergamon_p \gset
SELECT t_work() AS pergamon_w \gset
SELECT t_record(5, 'Q990000009', :pergamon_p) AS perg_pr \gset
SELECT t_record(2, 'Q990000009', NULL, :pergamon_w) AS perg_wr \gset
COMMIT;
SELECT expect('statements-065 the Pergamon Altar is one place and one work under one item', (SELECT count(*) FROM place_work_ties WHERE value = 'Q990000009')::text, '1');
-- a part in wholes of two sources counts in each
BEGIN;
SELECT t_place() AS twin_w1 \gset
SELECT t_place() AS twin_w2 \gset
SELECT t_place() AS twin_p \gset
SELECT t_say(t_record(1, '1314', :twin_w1), 'name', 'Wadden Sea');
SELECT t_say(t_record(12, 'Q990000010', :twin_w2), 'name', 'Fixture national park');
SELECT t_say(t_record(10, '1314-001#1', :twin_p), 'part_of', :twin_w1::text, skey => '1314', rl => 'component');
SELECT t_say(t_record(12, 'Q990000011', :twin_p), 'part_of', :twin_w2::text, skey => 'p361', rl => 'member') AS twin_v \gset
COMMIT;
-- the park has no part yet, so Wikidata's "part of" is a proposal; a curator accepts it
SELECT t_answer(:twin_v, 'accepted');
SELECT expect('statements-066 the part counts in both wholes', (SELECT string_agg((whole_id = :twin_w1)::text, ',' ORDER BY whole_id) FROM whole_leaves WHERE leaf_id = :twin_p), 'true,false');
-- a curator adds the block to a third whole from its card: its own statement for its own target, so the block stays in
-- the other two (the curators' priority 0 outranks no statement of another target)
BEGIN;
SELECT t_place() AS twin_w3 \gset
SELECT t_say(t_record(12, 'Q990000023', :twin_w3), 'name', 'Fixture trilateral reserve');
SELECT t_say(t_cur(:twin_p), 'part_of', :twin_w3::text, skey => 'curator-' || :twin_w3, rl => 'member');
COMMIT;
SELECT expect('statements-067 in all three wholes', (SELECT count(*)::text FROM whole_leaves WHERE leaf_id = :twin_p AND leaf_days @> today_day()), '3');
-- the curator says it is not part of the second whole: a withdrawn statement for that target takes it out of that whole alone
SELECT t_say(t_cur(:twin_p), 'part_of', :twin_w2::text, skey => 'curator-' || :twin_w2, rl => 'member', wd => true);
SELECT t_rank(t_cur(:twin_p), 'part_of', 'preferred', skey => 'curator-' || :twin_w2);
SELECT expect('statements-068 out of the second whole only', (SELECT string_agg(CASE whole_id WHEN :twin_w1 THEN 'W1' WHEN :twin_w2 THEN 'W2' ELSE 'W3' END, ',' ORDER BY whole_id) FROM whole_leaves WHERE leaf_id = :twin_p), 'W1,W3');
-- settle respects periods: London Bridge moved; a component that left in 2010
BEGIN;
SELECT t_place() AS lbridge \gset
SELECT t_record(8, 'Q990000012', :lbridge) AS lb_rec \gset
SELECT t_say(:lb_rec, 'name', 'London Bridge (1831)');
SELECT t_say(:lb_rec, 'location', pt(-0.0877, 51.5079), NULL, '1831', '1968', skey => '1831');
SELECT t_say(:lb_rec, 'location', pt(-114.3474, 34.4716), NULL, '1971', NULL, skey => '1971');
COMMIT;
SELECT t_arrive(:lb_rec, 'accepted');
SELECT expect('statements-069 London Bridge stands at Lake Havasu today', (SELECT round(ST_X(location)::numeric, 2)::text FROM places WHERE id = :lbridge), '-114.35');
SELECT expect('statements-070 in London in 1900, in Mohave County in 1975, nowhere in 1970', (SELECT string_agg(r.name || ':' || (pr.days @> d('1900-01-01')) || ':' || (pr.days @> d('1975-01-01')), ',' ORDER BY r.name) FROM place_view_regions pr JOIN regions r ON r.id = pr.region_id WHERE pr.place_id = :lbridge AND r.world_view_id = :wv) || '/' || (SELECT count(*) FROM place_view_regions WHERE place_id = :lbridge AND days @> d('1970-01-01')), 'London:true:false,Mohave County:false:true/0');
BEGIN;
SELECT t_place() AS gone_part \gset
SELECT t_say(t_record(10, '1187-005#1', :gone_part), 'part_of', :arc::text, NULL, '2005', '2010', skey => '1187', rl => 'component');
COMMIT;
SELECT expect('statements-071 a component that left in 2010 counts in 2005, not today', (SELECT (leaf_days @> d('2005-09-01'))::text || '/' || (leaf_days @> today_day())::text FROM whole_leaves WHERE whole_id = :arc AND leaf_id = :gone_part), 'true/false');
-- a whole keeps no dot of its own, whatever its source states
SELECT expect('statements-072 the arc''s UNESCO point is stated, not drawn', (SELECT count(*) FROM shown_claims WHERE place_id = :arc AND field = 'location')::text || '/' || coalesce((SELECT ST_AsText(location) FROM places WHERE id = :arc), 'no dot'), '1/no dot');
-- an outline is the place's ground only where it reaches its point. A fixture square drawn round Bergama on a place
-- standing in Berlin is neither cached nor placed; a fixture outline round the place's own point is.
BEGIN;
SELECT t_place() AS altar \gset
SELECT t_record(12, 'Q990000024', :altar) AS altar_rec \gset
SELECT t_say(:altar_rec, 'name', 'Pergamon Altar (outline fixture)');
SELECT t_say(:altar_rec, 'location', pt(13.3966, 52.5212));
SELECT t_say(:altar_rec, 'outline', ST_AsText(ST_MakeEnvelope(27.15, 39.10, 27.20, 39.14, 4326)));
SELECT t_place() AS museum_island \gset
SELECT t_record(12, 'Q990000025', :museum_island) AS island_rec \gset
SELECT t_say(:island_rec, 'name', 'Museum Island (outline fixture)');
SELECT t_say(:island_rec, 'location', pt(13.3966, 52.5212));
SELECT t_say(:island_rec, 'outline', ST_AsText(ST_MakeEnvelope(13.392, 52.517, 13.402, 52.524, 4326)));
COMMIT;
SELECT expect('statements-073 the far outline is not the altar''s ground; the near one is the island''s', (SELECT (outline IS NULL)::text FROM places WHERE id = :altar) || '/' || (SELECT count(*) FROM place_view_regions WHERE place_id = :altar AND cause = 'outline') || '/' || (SELECT (outline IS NOT NULL)::text FROM places WHERE id = :museum_island), 'true/0/true');
-- deleting a world view never fails: a curator's placement is asked again
INSERT INTO world_views (name) VALUES ('Doomed view') RETURNING id AS wv2 \gset
-- the shore is drawn as a member's cut, and its commit derives it before the curator places on it
SELECT w_draw(:wv2, 'Malmö shore', box(12.9, 55.5, 13.1, 55.7)) AS doomed \gset
INSERT INTO region_keys (region_id, world_view_id, label) VALUES (:doomed, :wv2, 'Malmö shore') RETURNING id AS doomed_key \gset
SELECT t_place() AS l6 \gset
SELECT t_say(t_cur(:l6), 'name', 'Fixture beach');
SELECT t_say(t_cur(:l6), 'placed_in', :doomed_key::text, skey => 'shore') AS shore_v \gset
-- a tick and a scope name the region through its key
INSERT INTO visits (user_id, region_key_id) VALUES (3, :doomed_key);
INSERT INTO curator_assignments (user_id, scope_type, region_key_id) VALUES (1, 'region', :doomed_key);
SELECT expect('statements-074 placed by the curator', (SELECT cause FROM place_view_regions WHERE place_id = :l6 AND region_id = :doomed), 'curator');
-- the world-view writer moves the travellers' ticks before it deletes the view (ADR-0219 d6, ADR-0225 d39). the tick on
-- Malmö shore lands on the canon leaf Scania, the one leaf it lies in, and counts it: a traveller who stood on the
-- shore stood in Scania, so nothing is lost and nothing is asked
BEGIN;
SELECT expect('statements-075 the tick moves to the leaf that covers it, and counts it', (SELECT count(*) || '/' || string_agg(crr.name || ':' || m.counted, ',') FROM move_view_ticks(:wv2) m JOIN canon_region_releases crr ON crr.region_id = m.to_canon_region AND crr.release_id = current_release()), '1/Scania:true');
DELETE FROM world_views WHERE id = :wv2;
COMMIT;
SELECT expect('statements-076 the traveller still holds the tick, now on the leaf Scania, with no question', (SELECT crr.name || '/' || coalesce(v.region_change_id::text, 'no question') || '/' || (SELECT k || ' of ' || n FROM country_progress(3, 'SE')) FROM visits v JOIN region_keys rk ON rk.id = v.region_key_id JOIN LATERAL (SELECT c.name FROM canon_region_releases c WHERE c.region_id = rk.canon_region_id ORDER BY c.release_id DESC LIMIT 1) crr ON true WHERE v.user_id = 3 AND crr.name = 'Scania'), 'Scania/no question/1 of 2');
-- the tick's region is read through its key (above); the counted move wrote its change row too
SELECT expect('statements-077 the view is gone, the key emptied, the fact asked again', (SELECT count(*) FROM regions WHERE id = :doomed) || '/' || coalesce((SELECT region_id::text FROM region_keys WHERE id = :doomed_key), 'null') || '/' || (SELECT ask FROM queue WHERE version_id = :shore_v) || '/' || (SELECT count(*) FROM place_view_regions WHERE place_id = :l6), '0/null/region_gone/0');
-- the application's role cannot log in and runs no settle function; an accepted arrival is never asked again
SELECT expect('statements-078 the application''s role cannot log in, and cannot settle, place, derive or cut',
  (SELECT rolcanlogin::text FROM pg_roles WHERE rolname = 'tyr_app') || '/'
  || (SELECT bool_or(has_function_privilege('tyr_app', p.oid, 'EXECUTE'))::text FROM pg_proc p
       WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('settle', 'place_places', 'derive_view', 'add_brick', 'settle_at_commit')), 'false/false');
SELECT expect_error('statements-079 an accepted arrival does not go back to the queue', format('UPDATE records SET status = %L WHERE id = %s', 'proposed', :cologne_pow), '23514');
-- a question names a pair, once
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_run_id) VALUES ('pair', :x4a, :stpeter, 'near', 'run', :pair_run);
SELECT expect('statements-080 the pair is asked', (SELECT ask FROM queue WHERE place_id = :x4a AND other_place_id = :stpeter), 'pair');
SELECT expect_error('statements-081 the same pair is asked once, whichever way round', format('INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_run_id) VALUES (%L, %s, %s, %L, %L, %s)', 'pair', :stpeter, :x4a, 'near', 'run', :pair_run), '23505');

-- a record that states criterion ii twice states it once, and UNESCO's French name is an alias in its language: the
-- English name is shown, the French found
BEGIN;
SELECT t_place() AS q_abbey \gset
INSERT INTO q_places VALUES (:q_abbey, 'abbey');
SELECT t_record(1, '7401', :q_abbey) AS q_abbey_rec \gset
SELECT t_say(:q_abbey_rec, 'name', 'Fixture Abbey');
SELECT t_say(:q_abbey_rec, 'alias', 'Abbaye fixture', skey => 'fr', lng => 'fr');
SELECT t_say(:q_abbey_rec, 'listed', NULL, 1, '1991-12');
SELECT t_say(:q_abbey_rec, 'criterion', 'ii', 1, skey => 'ii');
COMMIT;
SELECT expect('statements-082 criterion ii said twice is one statement, shown once',
  (t_say(:q_abbey_rec, 'criterion', 'ii', 1, skey => 'ii') IS NULL)::text || '/' || (SELECT count(*) FROM shown_claims WHERE place_id = :q_abbey AND field = 'criterion' AND value_code = 'ii'),
  'true/1');
SELECT expect('statements-083 the French name is an alias in French: the name shown is English, and a search finds the French',
  (SELECT name || '/' || ('Abbaye fixture' = ANY (other_names)) || '/' || (search_text LIKE '%abbaye%') FROM places WHERE id = :q_abbey)
  || '/' || (SELECT lang FROM shown_claims WHERE place_id = :q_abbey AND field = 'alias'),
  'Fixture Abbey/true/true/fr');

-- two names of one work's record on the same days are listed for a curator, as a place's are
BEGIN;
SELECT t_work() AS q_work \gset
SELECT t_run(2) AS q_museum_run \gset
SELECT t_record(2, 'Q' || (7480000 + :q_work), NULL, :q_work) AS q_work_rec \gset
SELECT t_say(:q_work_rec, 'name', 'Fixture altarpiece');
COMMIT;
SELECT t_arrive(:q_work_rec, 'accepted');
SELECT t_say(:q_work_rec, 'name', 'Fixture altarpiece (second title)', skey => 'second') AS q_work_v2 \gset
SELECT t_answer(:q_work_v2, 'accepted');
SELECT expect('statements-084 a work''s two names on one day are listed as an overlap, on the work',
  (SELECT ask || ':' || (work_id = :q_work) FROM queue WHERE version_id = :q_work_v2) || '/' || (SELECT name FROM works WHERE id = :q_work),
  'overlap:true/Fixture altarpiece (second title)');

-- folds Suggestions ("a visit task has no visit, a merge question has no subject")
SELECT expect_error('statements-085 a model''s visit suggestion names its visit', format('INSERT INTO suggestions (task, place_id, asked, judgement, model) VALUES (%L, %s, %L, %L, %L)', 'visit', :q_abbey, '{}', 'seen', 'fixture-model'), '23514');
SELECT expect_error('statements-086 a merge suggestion names both places', format('INSERT INTO suggestions (task, place_id, asked, judgement, model) VALUES (%L, %s, %L, %L, %L)', 'merge', :q_keep, '{}', 'same', 'fixture-model'), '23514');

-- ---------------------------------------------------------------- Q,
-- a curator's edit of UNESCO's text is cached as an adaptation, so a list row credits UNESCO's CC BY-SA text
-- (ADR-0149); a curator's own text carries no such credit
SELECT t_say(:q_abbey_rec, 'description', 'A Benedictine abbey founded around 1100 (fixture text).');
SELECT expect('statements-087 UNESCO''s text is shown, credited to UNESCO', (SELECT description_source || '/' || description_adapted FROM places WHERE id = :q_abbey), '1/false');
SELECT t_say(t_cur(:q_abbey), 'description', 'A Benedictine abbey founded around 1100 and rebuilt after 1700 (fixture adaptation).', rsn => 'adapted-from-unesco');
SELECT expect('statements-088 a curator''s adaptation is cached as one, so a list credits UNESCO beside it', (SELECT description_source || '/' || description_adapted FROM places WHERE id = :q_abbey), '11/true');
SELECT t_say(t_cur(:q_abbey), 'description', 'The curators'' own words on the abbey (fixture).', rsn => 'own');
SELECT expect('statements-089 the curator''s own text carries no adaptation credit', (SELECT description_source || '/' || description_adapted FROM places WHERE id = :q_abbey), '11/false');

-- ---------------------------------------------------------------- a gated source's dropped value
-- A fixture church in Rome: Places of worship's point and picture (source 4, gated), OpenStreetMap's point, Wikidata
-- statements' picture. Source 4 stops giving both.
BEGIN;
SELECT t_run(4) AS pic_run4 \gset
SELECT t_place() AS u1 \gset
SELECT t_record(4, 'Q7300001', :u1) AS pic_rec4 \gset
SELECT t_say(:pic_rec4, 'name', 'Fixture church (Rome)');
SELECT t_say(:pic_rec4, 'admission', 'admitted', 4);
SELECT t_say(:pic_rec4, 'location', pt(12.50, 41.90));
-- Wikidata's statements read the item first, so Places of worship's reading of it is the newer one (ADR-0085 d2)
SELECT t_run(12);
SELECT t_say(t_record(12, 'Q7300001', :u1), 'picture', 'https://commons.wikimedia.org/wiki/Special:FilePath/U1_wd.jpg', cr => '{"author":"Y","license":"CC BY 4.0","licenseUrl":null,"detailsUrl":null}');
SELECT t_say(:pic_rec4, 'picture', 'https://commons.wikimedia.org/wiki/Special:FilePath/U1_pow.jpg', cr => '{"author":"X","license":"CC BY 4.0","licenseUrl":null,"detailsUrl":null}') AS pic_value \gset
SELECT t_run(13);
SELECT t_record(13, 'node/7300001', :u1) AS pic_rec13 \gset
SELECT t_say(:pic_rec13, 'location', pt(12.5003, 41.9002));
COMMIT;
SELECT t_arrive(:pic_rec4, 'accepted');
SELECT t_arrive(:pic_rec13, 'accepted');
SELECT expect('statements-090 the church shows Places of worship''s picture and point', (SELECT picture_url || ' ' || ST_AsText(location) FROM places WHERE id = :u1), 'https://commons.wikimedia.org/wiki/Special:FilePath/U1_pow.jpg POINT(12.5 41.9)');
SELECT t_run(4) AS pic_run4b \gset
SELECT expect_error('statements-091 a gated source''s shown value is not retracted with no newer accepted version, whoever writes the retraction: the source writes a drop', format('UPDATE claim_versions SET retracted_at = now() WHERE id = %s', :pic_value), '23514');
SELECT t_drop(:pic_rec4, 'picture') AS pic_drop \gset
SELECT t_drop(:pic_rec4, 'location') AS pic_drop_loc \gset
SELECT expect('statements-092 both drops wait for a curator, and the values stay shown meanwhile', (SELECT string_agg(ask || ':' || field, ',' ORDER BY field) FROM queue WHERE place_id = :u1) || ' / ' || (SELECT (picture_url LIKE '%U1_pow.jpg')::text || '/' || (location IS NOT NULL) FROM places WHERE id = :u1), 'drop:location,drop:picture / true/true');
SELECT t_answer(:pic_drop, 'accepted');
SELECT t_answer(:pic_drop_loc, 'accepted');
SELECT expect('statements-093 accepted: the church keeps Wikidata''s picture with its credit and OpenStreetMap''s point, and stays on the map', (SELECT picture_url || ' ' || (picture_credit->>'author') || ' ' || ST_AsText(location) FROM places WHERE id = :u1) || ' / asked ' || (SELECT count(*) FROM queue WHERE place_id = :u1), 'https://commons.wikimedia.org/wiki/Special:FilePath/U1_wd.jpg Y POINT(12.5003 41.9002) / asked 0');
SELECT expect('statements-094 an accepted drop retracts the value and itself; nothing of source 4 is current there', (SELECT string_agg(v.dropped || ':' || v.status || ':' || (v.retracted_at IS NOT NULL), ',' ORDER BY v.id) FROM claim_versions v JOIN claims c ON c.id = v.claim_id WHERE c.record_id = :pic_rec4 AND c.field = 'picture'), 'false:accepted:true,true:accepted:true');
SELECT expect('statements-095 the next run drops it again: nothing stands, so no version', (t_drop(:pic_rec4, 'picture') IS NULL)::text, 'true');
-- a curator says no to a drop: the value stays, and the same drop is never asked again
SELECT t_drop(:pic_rec4, 'name') AS pic_drop_name \gset
SELECT t_answer(:pic_drop_name, 'refused');
SELECT t_run(4);
SELECT expect('statements-096 a refused drop keeps the name, and restated it is not asked again', (SELECT name FROM places WHERE id = :u1) || '/' || (t_drop(:pic_rec4, 'name') IS NULL) || '/' || (SELECT count(*) FROM queue WHERE place_id = :u1), 'Fixture church (Rome)/true/0');

-- ---------------------------------------------------------------- a curator's edit and a view choice
BEGIN;
SELECT t_run(1);
SELECT t_place() AS u2 \gset
SELECT t_record(1, '7302', :u2) AS cathedral_rec1 \gset
SELECT t_say(:cathedral_rec1, 'name', 'Fixture cathedral (statements)');
SELECT t_say(:cathedral_rec1, 'picture', 'https://commons.wikimedia.org/wiki/Special:FilePath/U2_unesco.jpg', cr => '{"author":"U","license":"CC BY 4.0","licenseUrl":null,"detailsUrl":null}');
SELECT t_run(12);
SELECT t_record(12, 'Q7300002', :u2) AS cathedral_rec12 \gset
SELECT t_say(:cathedral_rec12, 'picture', 'https://commons.wikimedia.org/wiki/Special:FilePath/U2_wd.jpg', cr => '{"author":"W","license":"CC BY 4.0","licenseUrl":null,"detailsUrl":null}');
COMMIT;
SELECT t_rank(:cathedral_rec12, 'picture', 'preferred');
SELECT expect('statements-097 a curator prefers Wikidata''s picture over UNESCO''s: it shows', (SELECT picture_url FROM places WHERE id = :u2), 'https://commons.wikimedia.org/wiki/Special:FilePath/U2_wd.jpg');
SELECT t_say(t_cur(:u2), 'picture', 'https://commons.wikimedia.org/wiki/Special:FilePath/U2_curator.jpg', cr => '{"author":"C","license":"CC BY 4.0","licenseUrl":null,"detailsUrl":null}') AS cathedral_cur \gset
SELECT expect('statements-098 then states their own: the curator''s picture shows, with its credit', (SELECT picture_url || ' ' || (picture_credit->>'author') FROM places WHERE id = :u2), 'https://commons.wikimedia.org/wiki/Special:FilePath/U2_curator.jpg C');
SELECT t_retract(:cathedral_cur);
SELECT expect('statements-099 takes it back: the preferred statement shows again', (SELECT picture_url FROM places WHERE id = :u2), 'https://commons.wikimedia.org/wiki/Special:FilePath/U2_wd.jpg');

-- ---------------------------------------------------------------- a statement is read by a run of its source
SELECT t_run(4) AS ident_run4 \gset
SELECT id AS ident_claim FROM claims WHERE record_id = :cathedral_rec1 AND field = 'name' \gset
SELECT expect_error('statements-100 a UNESCO statement written under a Places of worship run is refused', format('INSERT INTO claim_versions (claim_id, value_text, asserted_run_id) VALUES (%s, %L, %s)', :ident_claim, 'renamed by another run', :ident_run4), '23514');
SELECT t_place() AS u3 \gset
INSERT INTO identifiers (scheme, value, place_id) VALUES ('whc', '7303', :u3) RETURNING id AS ident_row \gset
SELECT expect_error('statements-101 nor is a UNESCO record first seen by another source''s run', format('INSERT INTO records (source_id, scheme, identifier_id, place_id, first_seen_run_id) VALUES (1, %L, %s, %s, %s)', 'whc', :ident_row, :u3, :ident_run4), '23514');

-- ---------------------------------------------------------------- a curator's first correction
-- curatorRecord(): the place's own id under scheme tyr, and the curators' record on it, each written once however often
-- the writer asks (ON CONFLICT ... DO NOTHING); the correction is one claim with one version, named by its curator
SELECT t_place() AS u6 \gset
SELECT format('INSERT INTO identifiers (scheme, value, place_id) VALUES (%L, %L, %s) ON CONFLICT (scheme, value) WHERE role = %L AND place_id IS NOT NULL DO NOTHING', 'tyr', :u6, :u6, 'identifies') AS fold_ident_sql \gset
SELECT format('INSERT INTO records (source_id, scheme, identifier_id, place_id) SELECT 11, %L, i.id, i.place_id FROM identifiers i WHERE i.scheme = %L AND i.value = %L AND i.role = %L ON CONFLICT (source_id, identifier_id) DO NOTHING', 'tyr', 'tyr', :u6, 'identifies') AS fold_rec_sql \gset
:fold_ident_sql;
:fold_rec_sql;
:fold_ident_sql;
:fold_rec_sql;
SELECT t_say(t_cur(:u6), 'subtitle', 'a curator''s first correction');
SELECT expect('statements-102 a curator''s first correction costs one identifier, one record, one claim, one version, and names no run', (SELECT count(*) FROM identifiers WHERE scheme = 'tyr' AND place_id = :u6) || '/' || (SELECT count(*) FROM records WHERE source_id = 11 AND place_id = :u6) || '/' || (SELECT count(*) FROM claims WHERE place_id = :u6) || '/' || (SELECT count(*) || ':' || min(v.asserted_by) || ':' || count(v.asserted_run_id) FROM claim_versions v JOIN claims c ON c.id = v.claim_id WHERE c.place_id = :u6) || '/' || (SELECT subtitle FROM places WHERE id = :u6), '1/1/1/1:1:0/a curator''s first correction');

-- ---------------------------------------------------------------- a gated source re-keys a timed statement
-- Archaeology's tell: its standing from -500 restated from -450 under a new GUID. The writer keys stood by its slot
-- (the period's ordinal), so the new GUID restates the same statement: one change, no withdrawal of the old one
BEGIN;
SELECT t_run(5);
SELECT t_place() AS y3 \gset
SELECT t_record(5, 'Q7360004', :y3) AS tell_rec \gset
SELECT t_say(:tell_rec, 'name', 'Tell fixture');
SELECT t_say(:tell_rec, 'admission', 'admitted', 5);
SELECT t_say(:tell_rec, 'stood', NULL, NULL, '-0500');
COMMIT;
SELECT t_arrive(:tell_rec, 'accepted');
SELECT t_run(5);
SELECT t_say(:tell_rec, 'stood', NULL, NULL, '-0450') AS tell_new \gset
SELECT expect('statements-103 one change asked, -500 to -450, and the old standing stays shown meanwhile', (SELECT string_agg(ask, ',') FROM queue WHERE place_id = :y3) || '/' || (SELECT valid_from FROM shown_claims WHERE place_id = :y3 AND field = 'stood'), 'change/-0500');
BEGIN;
SELECT t_answer(:tell_new, 'accepted');
COMMIT;
SELECT expect('statements-104 accepted, the commit stands: the tell stood from -450, nothing left asked', (SELECT day_label(lower(stood_days)) FROM places WHERE id = :y3) || '/' || (SELECT count(*) FROM queue WHERE place_id = :y3), '-450-01-01/0');

-- ---------------------------------------------------------------- a new credit for the same picture file
BEGIN;
SELECT t_run(4);
SELECT t_place() AS y4 \gset
SELECT t_record(4, 'Q7360005', :y4) AS chapel_rec \gset
SELECT t_say(:chapel_rec, 'name', 'A chapel (fixture)');
SELECT t_say(:chapel_rec, 'picture', 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Chapel.jpg', cr => '{"author":"J. Smith","license":"CC BY-SA 4.0","licenseUrl":null,"detailsUrl":null}');
COMMIT;
SELECT t_arrive(:chapel_rec, 'accepted');
SELECT t_run(4);
SELECT t_say(:chapel_rec, 'picture', 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Chapel.jpg', cr => '{"author":"John Smith","license":"CC BY-SA 4.0","licenseUrl":null,"detailsUrl":null}');
SELECT expect('statements-105 Commons edits the author''s name: nothing is asked, and the credit follows', (SELECT count(*) FROM queue WHERE place_id = :y4) || '/' || (SELECT picture_credit->>'author' FROM places WHERE id = :y4), '0/John Smith');
SELECT t_say(:chapel_rec, 'picture', 'https://upload.wikimedia.org/wikipedia/commons/c/cd/Chapel_interior.jpg', cr => '{"author":"John Smith","license":"CC BY-SA 4.0","licenseUrl":null,"detailsUrl":null}');
SELECT expect('statements-106 another file is a change, and the shown picture stays until a curator answers', (SELECT string_agg(ask, ',') FROM queue WHERE place_id = :y4) || '/' || (SELECT picture_url FROM places WHERE id = :y4), 'change/https://upload.wikimedia.org/wikipedia/commons/a/ab/Chapel.jpg');

-- ---------------------------------------------------------------- a curator's danger stay beside UNESCO's
-- a fixture site in the shape of Dubrovnik's record (in danger 1991-1998); a curator adds a fixture stay of 2012-2014
BEGIN;
SELECT t_run(1);
SELECT t_place() AS y7 \gset
SELECT t_record(1, '7361', :y7) AS whs_rec \gset
SELECT t_say(:whs_rec, 'name', 'A World Heritage site (fixture)');
SELECT t_say(:whs_rec, 'listed', NULL, 1, '1986', NULL, '1986');
SELECT t_say(:whs_rec, 'danger', NULL, 1, '1991', '1998', '1991');
COMMIT;
SELECT t_say(t_cur(:y7), 'danger', NULL, 1, '2012', '2014', '2012');
-- read through places_in_danger(), on the day asked
SELECT expect('statements-107 in danger in 1995 and in 2013, not in 2005: the curator''s stay hides none of UNESCO''s', t_in_danger(:y7, d('1995-01-01')) || '/' || t_in_danger(:y7, d('2013-01-01')) || '/' || t_in_danger(:y7, d('2005-01-01')), 'true/true/false');

-- ---------------------------------------------------------------- a refused value is never asked again
BEGIN;
SELECT t_run(4);
SELECT t_place() AS y8 \gset
SELECT t_record(4, 'Q7360008', :y8) AS stmary_rec \gset
SELECT t_say(:stmary_rec, 'name', 'St Mary (fixture)');
COMMIT;
SELECT t_arrive(:stmary_rec, 'accepted');
SELECT t_run(4);
SELECT t_say(:stmary_rec, 'name', 'VANDAL') AS stmary_v1 \gset
SELECT t_answer(:stmary_v1, 'refused');
SELECT t_say(:stmary_rec, 'name', 'St Mary''s Church') AS stmary_v2 \gset
SELECT t_answer(:stmary_v2, 'refused');
SELECT expect('statements-108 VANDAL, refused, then another name refused: VANDAL restated is no version and not asked', (t_say(:stmary_rec, 'name', 'VANDAL') IS NULL) || '/' || (SELECT count(*) FROM queue WHERE place_id = :y8) || '/' || (SELECT name FROM places WHERE id = :y8), 'true/0/St Mary (fixture)');

-- ---------------------------------------------------------------- a single field is keyed by its slot; an overlap is asked
-- the Archaeology batch commits, both records with it, and the second coordinate is a version beside the first
BEGIN;
SELECT t_run(5) AS r_arch_run \gset
SELECT t_place() AS r_fine \gset
SELECT t_record(5, 'Q' || (7600000 + :r_fine), :r_fine) AS r_fine_rec \gset
SELECT t_say(:r_fine_rec, 'name', 'A museum that is fine (fixture)');
SELECT t_place() AS r_mess \gset
SELECT t_record(5, 'Q' || (7600000 + :r_mess), :r_mess) AS r_mess_rec \gset
SELECT t_say(:r_mess_rec, 'name', 'Ancient Messene');
SELECT t_say(:r_mess_rec, 'location', pt(21.9187, 37.1766), skey => 'messene-guid-1') AS r_mess_v1 \gset
SELECT t_say(:r_mess_rec, 'location', pt(21.9206, 37.1781), skey => 'messene-guid-2') AS r_mess_v2 \gset
COMMIT;
SELECT expect('statements-109 the batch commits: both records, both coordinates', (SELECT count(*) FROM records WHERE id IN (:r_fine_rec, :r_mess_rec)) || '/' || (SELECT count(*) FROM claim_versions WHERE id IN (:r_mess_v1, :r_mess_v2) AND retracted_at IS NULL), '2/2');
BEGIN;
SELECT t_arrive(:r_fine_rec, 'accepted');
SELECT t_arrive(:r_mess_rec, 'accepted');
COMMIT;
SELECT expect('statements-110 the overlap is asked once, of the newer, which is shown meanwhile', (SELECT string_agg(ask || ':' || (version_id = :r_mess_v2), ',') FROM queue WHERE place_id = :r_mess) || '/' || (SELECT count(*) FROM shown_claims WHERE place_id = :r_mess AND field = 'location' AND shown_days @> today_day()) || '/' || (SELECT round(ST_X(location)::numeric, 4) FROM places WHERE id = :r_mess), 'overlap:true/1/21.9206');
-- "rank one statement, or keep both and add a queue arm that asks". A curator who prefers one coordinate has answered
-- the overlap, and the view still asks it (defect: the arm reads deprecation only, see the report)
SELECT t_rank(:r_mess_rec, 'location', 'preferred', NULL, 'messene-guid-1');
SELECT expect('statements-111 the curator prefers one coordinate: shown, and the overlap is answered', (SELECT count(*) FROM queue WHERE place_id = :r_mess) || '/' || (SELECT round(ST_X(location)::numeric, 4) FROM places WHERE id = :r_mess), '0/21.9187');
SELECT t_rank(:r_mess_rec, 'location', 'normal', NULL, 'messene-guid-1');
SELECT t_rank(:r_mess_rec, 'location', 'deprecated', NULL, 'messene-guid-2');
SELECT expect('statements-112 the curator deprecates the stray coordinate: nothing left to ask, the other one shown', (SELECT count(*) FROM queue WHERE place_id = :r_mess) || '/' || (SELECT round(ST_X(location)::numeric, 4) FROM places WHERE id = :r_mess), '0/21.9187');

-- Archaeology re-keys its stood statement (start -500 becomes -450, a new Wikidata GUID). The writer keys a single
-- field by its slot, so the new GUID restates slot 1: one change, and accepting it commits
BEGIN;
SELECT t_place() AS r_tell \gset
SELECT t_record(5, 'Q' || (7600000 + :r_tell), :r_tell) AS r_tell_rec \gset
SELECT t_say(:r_tell_rec, 'name', 'A tell (fixture)');
SELECT t_say(:r_tell_rec, 'stood', NULL, NULL, '-0500', NULL, '1');
COMMIT;
SELECT t_arrive(:r_tell_rec, 'accepted');
SELECT t_run(5) AS r_arch_run2 \gset
SELECT t_say(:r_tell_rec, 'stood', NULL, NULL, '-0450', NULL, '1') AS r_tell_v2 \gset
SELECT expect('statements-113 a re-keyed start is one change, "-500 -> -450"', (SELECT string_agg(ask || ':' || (version_id = :r_tell_v2), ',') FROM queue WHERE place_id = :r_tell), 'change:true');
BEGIN;
SELECT t_answer(:r_tell_v2, 'accepted');
COMMIT;
SELECT expect('statements-114 accepted, it commits: the tell stood from -450, nothing left to ask', (SELECT string_agg(valid_from, ',') FROM shown_claims WHERE place_id = :r_tell AND field = 'stood') || '/' || (SELECT count(*) FROM queue WHERE place_id = :r_tell), '-0450/0');
SELECT expect_error('statements-115 a single field is never keyed by a source''s GUID', format('INSERT INTO claims (record_id, field, statement_key) VALUES (%s, %L, %L)', :r_tell_rec, 'stood', 'Q' || (7600000 + :r_tell) || '$g2'), '23514');

-- ---------------------------------------------------------------- a new credit for the same picture file passes the gate
-- Places of worship (gated) restates the same Commons file with the photographer's full name
BEGIN;
SELECT t_place() AS r_ros \gset
SELECT t_record(4, 'Q' || (7600000 + :r_ros), :r_ros) AS r_ros_rec \gset
SELECT t_say(:r_ros_rec, 'name', 'Rosslyn Chapel');
SELECT t_say(:r_ros_rec, 'picture', 'https://commons.wikimedia.org/wiki/Special:FilePath/Rosslyn_Chapel_fixture.jpg', cr => '{"author":"J. Smith","license":"CC BY-SA 4.0","licenseUrl":null,"detailsUrl":null}');
COMMIT;
SELECT t_arrive(:r_ros_rec, 'accepted');
SELECT t_run(4) AS r_pow_run \gset
SELECT t_say(:r_ros_rec, 'picture', 'https://commons.wikimedia.org/wiki/Special:FilePath/Rosslyn_Chapel_fixture.jpg', cr => '{"author":"John Smith","license":"CC BY-SA 4.0","licenseUrl":null,"detailsUrl":null}') AS r_ros_v2 \gset
SELECT expect('statements-116 a credit-only change is not asked: the card credits John Smith', (SELECT status FROM claim_versions WHERE id = :r_ros_v2) || '/' || (SELECT count(*) FROM queue WHERE place_id = :r_ros) || '/' || (SELECT picture_credit->>'author' FROM places WHERE id = :r_ros), 'accepted/0/John Smith');
SELECT t_say(:r_ros_rec, 'picture', 'https://commons.wikimedia.org/wiki/Special:FilePath/Rosslyn_Chapel_other_fixture.jpg', cr => '{"author":"John Smith","license":"CC BY-SA 4.0","licenseUrl":null,"detailsUrl":null}') AS r_ros_v3 \gset
SELECT expect('statements-117 a new file is still held: the old picture stays while the change waits', (SELECT ask FROM queue WHERE version_id = :r_ros_v3) || '/' || (SELECT picture_url LIKE '%Rosslyn_Chapel_fixture.jpg' FROM places WHERE id = :r_ros), 'change/true');

-- ---------------------------------------------------------------- a no is never asked again
-- VANDAL refused, another name refused, then VANDAL restated by a later run
BEGIN;
SELECT t_place() AS r_mary \gset
SELECT t_record(4, 'Q' || (7600000 + :r_mary), :r_mary) AS r_mary_rec \gset
SELECT t_say(:r_mary_rec, 'name', 'St Mary (fixture)');
COMMIT;
SELECT t_arrive(:r_mary_rec, 'accepted');
SELECT t_run(4) AS r_pow_run2 \gset
SELECT t_say(:r_mary_rec, 'name', 'VANDAL') AS r_mary_v1 \gset
SELECT t_answer(:r_mary_v1, 'refused');
SELECT t_run(4) AS r_pow_run3 \gset
SELECT t_say(:r_mary_rec, 'name', 'St Mary''s Church (fixture)') AS r_mary_v2 \gset
SELECT t_answer(:r_mary_v2, 'refused');
SELECT t_run(4) AS r_pow_run4 \gset
SELECT (t_say(:r_mary_rec, 'name', 'VANDAL') IS NULL) AS r_mary_none \gset
SELECT expect('statements-118 VANDAL restated after another refusal is no new version and is not asked', :'r_mary_none' || '/' || (SELECT count(*) FROM queue WHERE place_id = :r_mary) || '/' || (SELECT name FROM places WHERE id = :r_mary), 't/0/St Mary (fixture)');

-- Commons edits the credit of a file the curator refused (another building, fixture files). A picture is its file, so
-- the no stands.
BEGIN;
SELECT t_place() AS r_giles \gset
SELECT t_record(4, 'Q' || (7600000 + :r_giles), :r_giles) AS r_giles_rec \gset
SELECT t_say(:r_giles_rec, 'name', 'St Giles'' Cathedral');
SELECT t_say(:r_giles_rec, 'admission', 'admitted', 4);
SELECT t_say(:r_giles_rec, 'picture', 'https://commons.wikimedia.org/wiki/Special:FilePath/St_Giles_Cathedral_fixture.jpg', cr => '{"author":"A (fixture)","license":"CC BY 4.0","licenseUrl":null,"detailsUrl":null}');
COMMIT;
SELECT t_arrive(:r_giles_rec, 'accepted');
SELECT t_run(4) AS r_pow_run5 \gset
SELECT t_say(:r_giles_rec, 'picture', 'https://commons.wikimedia.org/wiki/Special:FilePath/Tron_Kirk_fixture.jpg', cr => '{"author":"J. Smith","license":"CC BY 4.0","licenseUrl":null,"detailsUrl":null}') AS r_giles_wrong \gset
SELECT t_answer(:r_giles_wrong, 'refused');
SELECT t_run(4) AS r_pow_run5b \gset
SELECT (t_say(:r_giles_rec, 'picture', 'https://commons.wikimedia.org/wiki/Special:FilePath/Tron_Kirk_fixture.jpg', cr => '{"author":"J. Smith","license":"CC BY 4.0","licenseUrl":null,"detailsUrl":null}') IS NULL) AS r_giles_same \gset
SELECT expect('statements-119 the refused file restated with its refused credit is not asked', :'r_giles_same' || '/' || (SELECT count(*) FROM queue WHERE place_id = :r_giles), 't/0');
SELECT (t_say(:r_giles_rec, 'picture', 'https://commons.wikimedia.org/wiki/Special:FilePath/Tron_Kirk_fixture.jpg', cr => '{"author":"John Smith","license":"CC BY 4.0","licenseUrl":null,"detailsUrl":null}') IS NULL) AS r_giles_none \gset
SELECT expect('statements-120 the refused file restated under a new credit is the same no: not asked, the cathedral''s picture stays', :'r_giles_none' || '/' || (SELECT count(*) FROM queue WHERE place_id = :r_giles) || '/' || (SELECT picture_url LIKE '%St_Giles_Cathedral_fixture.jpg' FROM places WHERE id = :r_giles), 't/0/true');

-- ---------------------------------------------------------------- a gated source stops stating a value
-- Santa Maria in Trastevere's point and picture come from Places of worship (gated); OpenStreetMap states a point and
-- Wikidata statements a picture. Places of worship stops giving both: that is no "no value". Each drop waits as a
-- question while the old value stays, and once accepted the others' values show.
BEGIN;
SELECT t_place() AS r_smt \gset
SELECT t_record(4, 'Q' || (7600000 + :r_smt), :r_smt) AS r_smt_pow \gset
SELECT t_say(:r_smt_pow, 'name', 'Santa Maria in Trastevere');
SELECT t_say(:r_smt_pow, 'admission', 'admitted', 4);
SELECT t_say(:r_smt_pow, 'location', pt(12.4697, 41.8894)) AS r_smt_loc4 \gset
-- Wikidata's statements read the item first: Places of worship's reading of it is the newer one (ADR-0085 d2)
SELECT t_say(t_record(12, 'Q' || (7600000 + :r_smt), :r_smt), 'picture', 'https://commons.wikimedia.org/wiki/Special:FilePath/Santa_Maria_in_Trastevere_wd_fixture.jpg', cr => '{"author":"Y (fixture)","license":"CC BY 4.0","licenseUrl":null,"detailsUrl":null}');
SELECT t_say(:r_smt_pow, 'picture', 'https://commons.wikimedia.org/wiki/Special:FilePath/Santa_Maria_in_Trastevere_pow_fixture.jpg', cr => '{"author":"X (fixture)","license":"CC BY 4.0","licenseUrl":null,"detailsUrl":null}') AS r_smt_pic4 \gset
SELECT t_run(13) AS r_osm_run \gset
SELECT t_record(13, 'node/' || (7600000 + :r_smt), :r_smt) AS r_smt_osm \gset
SELECT t_say(:r_smt_osm, 'location', pt(12.46985, 41.88950));
COMMIT;
BEGIN;
SELECT t_arrive(:r_smt_pow, 'accepted');
SELECT t_arrive(:r_smt_osm, 'accepted');
COMMIT;
SELECT t_run(4) AS r_pow_run6 \gset
SELECT expect_error('statements-121 a gated source''s value is never retracted with no newer accepted version: its run drops it', format('UPDATE claim_versions SET retracted_at = now() WHERE id = %s', :r_smt_pic4), '23514');
SELECT t_drop(:r_smt_pow, 'location') AS r_smt_dl \gset
SELECT t_drop(:r_smt_pow, 'picture') AS r_smt_dp \gset
SELECT expect('statements-122 each drop is asked, and the church keeps its point and picture meanwhile', (SELECT string_agg(ask || ':' || field, ',' ORDER BY field) FROM queue WHERE place_id = :r_smt) || '/' || (SELECT (picture_url LIKE '%pow_fixture.jpg') || '/' || round(ST_X(location)::numeric, 4) FROM places WHERE id = :r_smt), 'drop:location,drop:picture/true/12.4697');
BEGIN;
SELECT t_answer(:r_smt_dl, 'accepted');
SELECT t_answer(:r_smt_dp, 'accepted');
COMMIT;
-- the next case's last figure is the canon placement's count
SELECT expect('statements-123 accepted: OpenStreetMap''s point and Wikidata''s picture show, and the church stays on the map', (SELECT (picture_url LIKE '%wd_fixture.jpg') || '/' || round(ST_X(location)::numeric, 5) || '/' || (SELECT count(*) FROM place_view_regions pr JOIN regions r ON r.id = pr.region_id WHERE pr.place_id = :r_smt AND r.world_view_id = :wv) FROM places WHERE id = :r_smt), 'true/12.46985/1');
SELECT expect('statements-124 the dropped values and the drops are retracted, nothing is left to ask', (SELECT count(*) FROM claim_versions WHERE id IN (:r_smt_loc4, :r_smt_pic4, :r_smt_dl, :r_smt_dp) AND retracted_at IS NULL) || '/' || (SELECT count(*) FROM queue WHERE place_id = :r_smt), '0/0');
SELECT expect('statements-125 a drop of nothing that stands is no statement', (t_drop(:r_smt_pow, 'location') IS NULL)::text, 'true');

-- ---------------------------------------------------------------- a curator's own edit beats a preferred statement
-- a curator prefers Wikidata's picture of a cathedral (a view choice), then states their own (fixture id and files)
BEGIN;
SELECT t_place() AS r_chartres \gset
SELECT t_record(1, '7603', :r_chartres) AS r_chartres_whc \gset
SELECT t_say(:r_chartres_whc, 'name', 'Chartres Cathedral (fixture id)');
SELECT t_say(:r_chartres_whc, 'picture', 'https://commons.wikimedia.org/wiki/Special:FilePath/Chartres_unesco_fixture.jpg', cr => '{"author":"U (fixture)","license":"CC BY 4.0","licenseUrl":null,"detailsUrl":null}');
SELECT t_record(12, 'Q' || (7600000 + :r_chartres), :r_chartres) AS r_chartres_wd \gset
SELECT t_say(:r_chartres_wd, 'picture', 'https://commons.wikimedia.org/wiki/Special:FilePath/Chartres_wikidata_fixture.jpg', cr => '{"author":"W (fixture)","license":"CC BY 4.0","licenseUrl":null,"detailsUrl":null}');
COMMIT;
SELECT t_rank(:r_chartres_wd, 'picture', 'preferred');
SELECT expect('statements-126 the view choice shows Wikidata''s picture', (SELECT picture_url LIKE '%wikidata_fixture.jpg' FROM places WHERE id = :r_chartres)::text, 'true');
SELECT t_say(t_cur(:r_chartres), 'picture', 'https://commons.wikimedia.org/wiki/Special:FilePath/Chartres_curator_fixture.jpg', cr => '{"author":"C (fixture)","license":"CC BY 4.0","licenseUrl":null,"detailsUrl":null}');
SELECT expect('statements-127 the curator''s own picture then shows, over the preferred statement', (SELECT (picture_url LIKE '%curator_fixture.jpg') || '/' || (picture_credit->>'author') FROM places WHERE id = :r_chartres), 'true/C (fixture)');

-- ---------------------------------------------------------------- a value is read by a run of its own source
-- folds
SELECT t_run(4) AS r_pow_run7 \gset
SELECT expect_error('statements-128 a UNESCO statement written under a Places of worship run is refused', format('INSERT INTO claim_versions (claim_id, value_text, asserted_run_id) VALUES ((SELECT id FROM claims WHERE record_id = %s AND field = %L), %L, %s)', :r_dub_whc, 'name', 'Dubrovnik', :r_pow_run7), '23514');
INSERT INTO identifiers (scheme, value, place_id) VALUES ('wikidata', 'Q' || (7600000 + :r_dub), :r_dub);
SELECT expect_error('statements-129 a Wikidata statements record first seen by another source''s run is refused', format('INSERT INTO records (source_id, scheme, identifier_id, place_id, first_seen_run_id) SELECT 12, %L, i.id, i.place_id, %s FROM identifiers i WHERE i.scheme = %L AND i.value = %L', 'wikidata', :r_pow_run7, 'wikidata', 'Q' || (7600000 + :r_dub)), '23514');
INSERT INTO runs (source_id, pass_run_id) VALUES (12, :r_pow_run7) RETURNING id AS r_wd_run2 \gset
INSERT INTO records (source_id, scheme, identifier_id, place_id, first_seen_run_id, last_seen_run_id)
SELECT 12, 'wikidata', i.id, i.place_id, :r_wd_run2, :r_wd_run2 FROM identifiers i WHERE i.scheme = 'wikidata' AND i.value = 'Q' || (7600000 + :r_dub) RETURNING id AS r_dub_wd \gset
SELECT expect('statements-130 under a Wikidata statements run of its own, within the Places of worship pass, it is written', (SELECT r.source_id || ':' || (r.first_seen_run_id = :r_wd_run2) || ':' || (ru.pass_run_id = :r_pow_run7) FROM records r JOIN runs ru ON ru.id = r.first_seen_run_id WHERE r.id = :r_dub_wd), '12:true:true');

-- ---------------------------------------------------------------- crowding keeps the curator's pin and its exemption
-- twelve towers of San Gimignano, a tower-house town, within a few hundred metres (positions and editions fixtures):
-- Towers crowd at 10 better-known of a type within 10 km, so the two least known are kept out
CREATE TEMP TABLE n_towers (ord int, name text, lon float, lat float, editions int, place int, rec int);
INSERT INTO n_towers (ord, name, lon, lat, editions) VALUES
  (1, 'Torre Grossa', 11.0434, 43.4676, 120), (2, 'Torre Rognosa', 11.0429, 43.4674, 110),
  (3, 'Torre Chigi', 11.0436, 43.4679, 100), (4, 'Torri dei Salvucci', 11.0432, 43.4681, 90),
  (5, 'Torre dei Becci', 11.0438, 43.4672, 80), (6, 'Torre dei Cugnanesi', 11.0440, 43.4670, 70),
  (7, 'Torre del Diavolo', 11.0442, 43.4668, 60), (8, 'Torri degli Ardinghelli', 11.0437, 43.4684, 50),
  (9, 'Torre Pettini', 11.0428, 43.4686, 40), (10, 'Torre Campatelli', 11.0425, 43.4683, 30),
  (11, 'Torre dei Ficherelli', 11.0445, 43.4666, 20), (12, 'Casa-torre Pesciolini', 11.0448, 43.4664, 10);
BEGIN;
UPDATE n_towers SET place = t_place();
UPDATE n_towers SET rec = t_record(7, 'Q' || (7260000 + place), place);
SELECT count(*) FROM (SELECT t_say(rec, 'name', name), t_say(rec, 'location', pt(lon, lat)), t_say(rec, 'type', 'fortified-tower', 7),
                             t_say(rec, 'admission', 'admitted', 7), t_say(rec, 'editions', editions::text) FROM n_towers) x;
COMMIT;
SELECT count(*) FROM (SELECT t_arrive(rec, 'accepted') FROM n_towers) x;
-- ADR-0172's score is the application's fame step's after a run of the kind (t_score_fame), an input the crowding reads
BEGIN;
SELECT t_score_fame(7) > 0 AS n_scored \gset
COMMIT;
SELECT expect('statements-131 ranked by fame, the two least known towers are crowded out',
  (SELECT string_agg(t.ord::text, ',' ORDER BY t.ord) FROM n_towers t JOIN memberships m ON m.place_id = t.place AND m.kind_id = 7 WHERE m.crowded), '11,12');
SELECT expect('statements-132 the score follows the order of the signals', (SELECT bool_and(af.fame > bf.fame)::text FROM n_towers ta JOIN memberships a ON a.place_id = ta.place AND a.kind_id = 7 LEFT JOIN membership_fame af ON af.place_id = a.place_id AND af.kind_id = a.kind_id
  JOIN n_towers tb ON tb.ord = ta.ord + 1 JOIN memberships b ON b.place_id = tb.place AND b.kind_id = 7 LEFT JOIN membership_fame bf ON bf.place_id = b.place_id AND bf.kind_id = b.kind_id), 'true');
-- a curator's 'list' pin (ADR-0180): the Casa-torre Pesciolini is always listed and outranks every unpinned tower
SELECT t_say(t_cur(place), 'crowding', 'list', 7) FROM n_towers WHERE ord = 12;
SELECT expect('statements-133 the pinned tower is shown, and the tenth and eleventh make way for it',
  (SELECT string_agg(t.ord::text, ',' ORDER BY t.ord) FROM n_towers t JOIN memberships m ON m.place_id = t.place AND m.kind_id = 7 WHERE m.crowded), '10,11');
-- a 'shadow' pin keeps Torre Grossa out (a curator's choice, fixture) and makes it nobody's rival
SELECT t_say(t_cur(place), 'crowding', 'shadow', 7) FROM n_towers WHERE ord = 1;
SELECT expect('statements-134 the shadowed tower is out, and frees the tenth''s place',
  (SELECT string_agg(t.ord::text, ',' ORDER BY t.ord) FROM n_towers t JOIN memberships m ON m.place_id = t.place AND m.kind_id = 7 WHERE m.crowded), '1,11');
-- a place holding a work a reader is shown is never crowded out (ADR-0173): a fixture work held at the eleventh
BEGIN;
SELECT t_work() AS n_tower_work \gset
SELECT t_record(12, 'Q' || (7270000 + :n_tower_work), NULL, :n_tower_work) AS n_tower_work_rec \gset
SELECT t_say(:n_tower_work_rec, 'name', 'Fixture fresco');
SELECT t_say(:n_tower_work_rec, 'held_at', place::text, NULL, '1990', skey => 'tower') FROM n_towers WHERE ord = 11;
COMMIT;
SELECT expect('statements-135 the tower holding a work stays shown; only the shadowed one is out',
  (SELECT string_agg(t.ord::text, ',' ORDER BY t.ord) FROM n_towers t JOIN memberships m ON m.place_id = t.place AND m.kind_id = 7 WHERE m.crowded)
  || '/' || (SELECT holds_works FROM n_towers t JOIN memberships m ON m.place_id = t.place AND m.kind_id = 7 WHERE t.ord = 11), '1/true');
SELECT expect_error('statements-136 only a curator pins crowding: a source''s pin is refused',
  format('SELECT t_say(%s, %L, %L, %s)', (SELECT rec FROM n_towers WHERE ord = 5), 'crowding', 'list', 7), '23514');
