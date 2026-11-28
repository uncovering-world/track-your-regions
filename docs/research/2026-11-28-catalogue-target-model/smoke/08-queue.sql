-- smoke/08-queue.sql: The queue (model.sql § 9): what waits for a curator, an answer as one act, and the curation log.
-- It runs under the provider's mirror, before the canon's first release. Its cases that read the canon's releases are
-- in smoke/21-queue.sql.
-- It holds ADR-0043, ADR-0085, ADR-0128, ADR-0172, ADR-0173, ADR-0180, ADR-0206, ADR-0218, ADR-0225.
-- Cases queue-001 to queue-121.
-- It needs from earlier files:
--   smoke/01-base.sql: the variable :rome_r
--   smoke/02-time.sql: the temporary tables q_places, q_rome; the variables :j_nowhere, :j_rome, :j_trav, :j_wv,
--     :j_zmb, :q_agnese, :q_agnese_rec, :q_clemente_rec, :q_trastevere, :q_trastevere_rec, :q_vincoli, :q_vincoli_rec,
--     :q_vittoria, :q_vittoria_rec
--   smoke/06-entities-sources.sql: the variables :q_light3, :q_light3_rec, :q_serial
--   smoke/06-entities-wholes.sql: the variables :j_ls1, :j_ls2, :j_ls3, :j_neues, :j_refo, :j_refo_rec
--   smoke/07-statements-values.sql: the variables :q_abbey, :q_abbey_rec
--   smoke/07-statements-time.sql: the variables :j_hbf, :j_hbf_rec
-- and smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- the pairing pass asks whether a place that holds the whole's article item is the whole, a part of it, or unrelated;
-- the answers are's, and no other
BEGIN;
SELECT t_place() AS q_light_museum \gset
INSERT INTO q_places VALUES (:q_light_museum, 'museum by the whole');
SELECT t_say(t_record(12, 'Q' || (7400000 + :q_light_museum), :q_light_museum), 'name', 'Fixture lighthouse museum');
INSERT INTO identifiers (scheme, value, role, place_id) VALUES ('wikidata', 'Q' || (7400000 + :q_light_museum), 'refers', :q_serial);
COMMIT;
INSERT INTO questions (ask, place_id, other_place_id, basis, opener) VALUES ('pair', :q_light_museum, :q_serial, 'item', 'pass') RETURNING id AS q_pair \gset
SELECT expect_error('queue-001 a pair is not answered with another ask''s answer', format('UPDATE questions SET answer = %L, answered_by = 1, answered_at = now(), closed_at = now() WHERE id = %s', 'ended', :q_pair), '23514');
UPDATE questions SET answer = 'part', answered_by = 1, answered_at = now(), closed_at = now() WHERE id = :q_pair;
SELECT expect('queue-002 ''s "part" is an answer, and the pair leaves the queue', (SELECT answer FROM questions WHERE id = :q_pair) || '/' || (SELECT count(*) FROM queue WHERE question_id = :q_pair), 'part/0');

-- a question a run opened, and a record a run first saw, name the run
SELECT expect_error('queue-003 a run''s question names its run', format('INSERT INTO questions (ask, place_id, record_id, opener) VALUES (%L, %s, %s, %L)', 'missing', :q_light3, :q_light3_rec, 'run'), '23514');
SELECT expect_error('queue-004 a run''s record names the run that first saw it',
  format('WITH i AS (INSERT INTO identifiers (scheme, value, place_id) VALUES (%L, %L, %s) RETURNING id, place_id) INSERT INTO records (source_id, scheme, identifier_id, place_id) SELECT 12, %L, i.id, i.place_id FROM i',
         'wikidata', 'Q' || (7450000 + :q_abbey), :q_abbey, 'wikidata'), '23514');

-- Q16 and Q17 read the canon placement, under the GADM mirror. both read the readers, region_places and the pair, never
-- a test-only view; a hidden place is left out by the pair itself Rome's list holds the four offered churches by name,
-- each with its own picture's credit, read from the cache alone; the waiting arrival and the refused chapel are not on
-- it
SELECT expect('queue-005 Rome''s list: the four offered churches, each with its own credit',
  (SELECT string_agg(p.name || ' [' || (p.picture_credit->>'author') || ']', ', ' ORDER BY p.name COLLATE "C")
     FROM t_region_places(:rome_r) pr JOIN places p ON p.id = pr.place_id
    WHERE p.id IN (SELECT id FROM q_rome)
      AND EXISTS (SELECT 1 FROM memberships m WHERE m.place_id = p.id AND m.offered_days @> today_day() AND NOT m.crowded)),
  'San Clemente al Laterano [Fixture photographer 1], San Pietro in Vincoli [Fixture photographer 3], Sant''Agnese in Agone [Fixture photographer 4], Santa Maria in Trastevere [Fixture photographer 2]');
-- a region's count per kind counts the offered places it holds
SELECT expect('queue-006 Rome counts four places of worship of these',
  (SELECT string_agg(m.kind_id || ':' || count, ',') FROM (
     SELECT m.kind_id, count(DISTINCT pr.place_id) FROM t_region_places(:rome_r) pr JOIN memberships m ON m.place_id = pr.place_id
      WHERE m.offered_days @> today_day() AND NOT m.crowded
        AND pr.place_id IN (SELECT id FROM q_rome) GROUP BY m.kind_id) m),
  '4:4');
-- the markers in a box over the centre carry kind and type from the cache; a waiting arrival has no marker
SELECT expect('queue-007 four markers in central Rome, each a church of Places of worship',
  (SELECT count(*) || '/' || string_agg(DISTINCT m.kind_id || ':' || m.type, ',')
     FROM places p JOIN memberships m ON m.place_id = p.id AND m.offered_days @> today_day() AND NOT m.crowded
    WHERE p.location && ST_MakeEnvelope(12.44, 41.87, 12.53, 41.92, 4326) AND p.id IN (SELECT id FROM q_rome)),
  '4/4:church');
-- the region half of Q19 reads the canon placement, under the GADM mirror. Santa Maria della Vittoria shows no name,
-- point or region to a traveller, while the queue reads its proposed name and point, and finds it in Rome by that point
SELECT expect('queue-008 a waiting arrival: nothing for a traveller, its proposed name and point for the curator, found in Rome',
  (SELECT coalesce(name, '(none)') || '/' || (location IS NULL) || '/' || (SELECT count(*) FROM place_view_regions WHERE place_id = p.id AND listing = 'offered') || '/' || proposed_name -- a curator's fallback is no reader's
          || '/' || ST_Intersects(proposed_location, (SELECT geom FROM regions WHERE id = :rome_r)) FROM places p WHERE id = :q_vittoria)
  || '/' || (SELECT string_agg(q.ask, ',') FROM queue q JOIN places p ON p.id = q.place_id
              WHERE ST_Intersects(p.proposed_location, (SELECT geom FROM regions WHERE id = :rome_r)) AND q.place_id IN (SELECT id FROM q_rome)),
  '(none)/true/0/Santa Maria della Vittoria/true/arrival');
-- the queue page reads the waiting arrival's picture from its record; the place's cache holds none
SELECT expect('queue-009 the arrival''s picture is the queue''s to read, not the place''s',
  (SELECT count(*) FROM claim_versions v JOIN claims c ON c.id = v.claim_id WHERE c.record_id = :q_vittoria_rec AND c.field = 'picture' AND v.retracted_at IS NULL)
  || '/' || coalesce((SELECT picture_url FROM places WHERE id = :q_vittoria), '(none)'),
  '1/(none)');

-- The source's next run: a rename, the same picture with its credit restated, a new picture file
SELECT t_run(4) AS q_pow_run2 \gset
SELECT t_say(:q_clemente_rec, 'name', 'Basilica di San Clemente') AS q_clemente_rename \gset
SELECT t_say(:q_vincoli_rec, 'picture', 'https://commons.wikimedia.org/wiki/Special:FilePath/Fixture_church_3.jpg',
             cr => '{"author":"Fixture photographer 3 (as Commons now credits)","license":"CC BY-SA 4.0","licenseUrl":null,"detailsUrl":"https://commons.wikimedia.org/wiki/File:Fixture_church_3.jpg"}') AS q_vincoli_credit \gset
SELECT t_say(:q_agnese_rec, 'picture', 'https://commons.wikimedia.org/wiki/Special:FilePath/Fixture_church_4_facade.jpg',
             cr => '{"author":"Fixture photographer 4b","license":"CC BY 4.0","licenseUrl":null,"detailsUrl":"https://commons.wikimedia.org/wiki/File:Fixture_church_4_facade.jpg"}') AS q_agnese_pic \gset
-- a held rename is a change row, and the page shows the proposed value beside the value shown now
SELECT expect('queue-010 the queue shows the proposed name beside the name shown now',
  (SELECT q.ask || ': ' || v.value_text || ' <- ' || s.value_text
     FROM queue q JOIN claim_versions v ON v.id = q.version_id
     JOIN shown_claims s ON s.place_id = q.place_id AND s.field = q.field AND s.kind_key = coalesce(q.kind_id, 0) AND s.shown_days @> today_day()
    WHERE q.version_id = :q_clemente_rename),
  'change: Basilica di San Clemente <- San Clemente al Laterano');
-- the same file with its credit restated is not asked, and the new credit shows with the picture
SELECT expect('queue-011 a restated credit of the same file passes the gate and shows',
  (SELECT status FROM claim_versions WHERE id = :q_vincoli_credit) || '/' || (SELECT count(*) FROM queue WHERE version_id = :q_vincoli_credit)
  || '/' || (SELECT picture_credit->>'author' FROM places WHERE id = :q_vincoli),
  'accepted/0/Fixture photographer 3 (as Commons now credits)');
-- a new file waits; the old picture and its own credit stay shown together (ADR-0043)
SELECT expect('queue-012 a new picture file waits; the old picture stays with its own credit',
  (SELECT ask FROM queue WHERE version_id = :q_agnese_pic) || '/' || (SELECT picture_url || ' [' || (picture_credit->>'author') || ']' FROM places WHERE id = :q_agnese),
  'change/https://commons.wikimedia.org/wiki/Special:FilePath/Fixture_church_4.jpg [Fixture photographer 4]');
-- the queue's facets by ask and source
SELECT expect('queue-013 the queue''s facets: one arrival and two changes of Places of worship',
  (SELECT string_agg(ask || ':' || source_id || '=' || n, ',' ORDER BY ask) FROM (
     SELECT ask, source_id, count(*) AS n FROM queue WHERE place_id IN (SELECT id FROM q_rome) GROUP BY ask, source_id) f),
  'arrival:4=1,change:4=2');

-- a curator prefers Wikidata's picture of Santa Maria in Trastevere; the picture and its credit come from that one
-- version, never one source's file with another's credit
SELECT t_run(12) AS q_wd_run2 \gset
SELECT t_say(t_record(12, 'Q' || (7400000 + :q_trastevere)), 'picture', 'https://commons.wikimedia.org/wiki/Special:FilePath/Fixture_Trastevere_apse.jpg',
             cr => '{"author":"Fixture mosaicist","license":"CC BY 4.0","licenseUrl":null,"detailsUrl":"https://commons.wikimedia.org/wiki/File:Fixture_Trastevere_apse.jpg"}');
SELECT expect('queue-014 one item is one reading: Wikidata''s newer picture of the item Places of worship reads too shows, with its own credit (ADR-0085 d2)',
  (SELECT picture_url || ' [' || (picture_credit->>'author') || ']' FROM places WHERE id = :q_trastevere),
  'https://commons.wikimedia.org/wiki/Special:FilePath/Fixture_Trastevere_apse.jpg [Fixture mosaicist]');
SELECT t_rank(:q_trastevere_rec, 'picture', 'preferred');
SELECT expect('queue-015 the curator prefers Places of worship''s: its picture and its credit, together',
  (SELECT picture_url || ' [' || (picture_credit->>'author') || ']' FROM places WHERE id = :q_trastevere),
  'https://commons.wikimedia.org/wiki/Special:FilePath/Fixture_church_2.jpg [Fixture photographer 2]');

-- the admission tier is on the membership a list reads
SELECT expect('queue-016 the tier of each offered church is on its membership',
  (SELECT string_agg(r.nm || ':' || m.tier, ', ' ORDER BY r.n) FROM q_rome r JOIN memberships m ON m.place_id = r.id AND m.kind_id = 4 WHERE m.offered_days @> today_day()),
  'San Clemente al Laterano:surroundings, Santa Maria in Trastevere:world, San Pietro in Vincoli:surroundings, Sant''Agnese in Agone:surroundings');

-- an ungated run gives three subtitles, the next one restates each in a new form; its history lists three written and
-- three retracted
BEGIN;
SELECT count(t_say(t_record(12, 'Q' || (7400000 + id)), 'subtitle', 'Basilica in Rome (fixture)')) FROM q_rome WHERE n IN (1, 2, 3);
COMMIT;
SELECT t_run(12) AS q_wd_run3 \gset
BEGIN;
SELECT count(t_say(t_record(12, 'Q' || (7400000 + id)), 'subtitle', 'Basilica in Rome, Italy (fixture, new form)')) FROM q_rome WHERE n IN (1, 2, 3);
COMMIT;
SELECT expect('queue-017 the run''s history: what it wrote and what it retracted, by run',
  (SELECT count(*) FILTER (WHERE v.asserted_run_id = :q_wd_run3) || '/' || count(*) FILTER (WHERE v.retracted_run_id = :q_wd_run3)
     FROM claim_versions v JOIN claims c ON c.id = v.claim_id WHERE c.place_id IN (SELECT id FROM q_rome) AND c.field = 'subtitle')
  || '/' || (SELECT subtitle FROM places WHERE id = :q_vincoli),
  '3/3/Basilica in Rome, Italy (fixture, new form)');
-- the run sees its records again and restates every value; it writes no version, marks nothing, and no settle runs
SELECT calls() AS q_calls \gset
SELECT string_agg(xmin::text, ',' ORDER BY id) AS q_xmin FROM places WHERE id IN (SELECT id FROM q_rome) \gset
SELECT t_run(12) AS q_wd_run4 \gset
BEGIN;
UPDATE records SET last_seen_run_id = :q_wd_run4 WHERE source_id = 12 AND place_id IN (SELECT id FROM q_rome);
SELECT count(t_say(t_record(12, 'Q' || (7400000 + id)), 'subtitle', 'Basilica in Rome, Italy (fixture, new form)')) FROM q_rome WHERE n IN (1, 2, 3);
COMMIT;
SELECT expect('queue-018 a run that changed nothing: no version, no settle, no place rewritten',
  (SELECT count(*) FROM claim_versions WHERE asserted_run_id = :q_wd_run4) || '/' || (calls() - :q_calls) || '/'
  || ((SELECT string_agg(xmin::text, ',' ORDER BY id) FROM places WHERE id IN (SELECT id FROM q_rome)) = :'q_xmin'),
  '0/0/true');

-- a repair is a run of the record's own source, never another's; the abbey's UNESCO record gains its Commons picture by
-- a UNESCO run (ADR-0043: through Wikidata P757 and P18), and it is shown with its credit
SELECT t_run(1) AS q_unesco_repair_run \gset
INSERT INTO claims (record_id, field) VALUES (:q_abbey_rec, 'picture') RETURNING id AS q_abbey_pic_claim \gset
SELECT expect_error('queue-019 a repair by another source''s run is refused',
  format('INSERT INTO claim_versions (claim_id, value_text, credit, asserted_run_id) VALUES (%s, %L, %L, %s)', :q_abbey_pic_claim,
         'https://commons.wikimedia.org/wiki/Special:FilePath/Fixture_Abbey.jpg', '{"author": "Fixture Monk", "license": "CC BY 4.0", "licenseUrl": null, "detailsUrl": null}', :q_pow_run2), '23514');
SELECT t_say(:q_abbey_rec, 'picture', 'https://commons.wikimedia.org/wiki/Special:FilePath/Fixture_Abbey.jpg',
             cr => '{"author":"Fixture Monk","license":"CC BY 4.0","licenseUrl":null,"detailsUrl":"https://commons.wikimedia.org/wiki/File:Fixture_Abbey.jpg"}') AS q_abbey_pic \gset
SELECT expect('queue-020 the repair by UNESCO''s own run is shown, with its credit',
  (SELECT asserted_run_id = :q_unesco_repair_run FROM claim_versions WHERE id = :q_abbey_pic)::text || '/' || (SELECT picture_credit->>'author' FROM places WHERE id = :q_abbey),
  'true/Fixture Monk');

-- ---------------------------------------------------------------- 101 cycles in one transaction
-- 101 pairs of places, each saying it is part of the other (Wikidata statements).
BEGIN;
SELECT t_run(12);
CREATE TEMP TABLE ucyc AS SELECT g, t_place() AS a, t_place() AS b FROM generate_series(1, 101) g;
SELECT count(*) FROM (SELECT t_say(t_record(12, 'Q' || (7310000 + 2 * g), a), 'part_of', b::text, skey => 'p361', rl => 'member'),
                             t_say(t_record(12, 'Q' || (7310001 + 2 * g), b), 'part_of', a::text, skey => 'p361', rl => 'member') FROM ucyc) x;
COMMIT;
SELECT expect('queue-021 the run commits: its 202 edges wait for a curator', (SELECT count(*) FROM queue q JOIN ucyc c ON q.place_id IN (c.a, c.b) WHERE q.ask = 'proposal' AND q.field = 'part_of')::text, '202');
BEGIN;
SELECT count(*) FROM (SELECT t_answer(v.id, 'accepted') FROM claim_versions v JOIN claims cl ON cl.id = v.claim_id JOIN ucyc c ON cl.place_id IN (c.a, c.b)
                       WHERE v.field = 'part_of' AND v.status = 'proposed') x;
COMMIT;
SELECT expect('queue-022 the batch of 101 cycles commits: one edge of each is left out and asked, each pair one whole of one part', (SELECT count(*) FROM part_cycles pc JOIN ucyc c ON pc.part_id IN (c.a, c.b) WHERE pc.reason = 'cycle') || '/' || (SELECT count(*) FROM queue q JOIN ucyc c ON q.place_id IN (c.a, c.b) WHERE q.ask = 'cycle') || '/' || (SELECT count(*) FROM whole_leaves wl JOIN ucyc c ON wl.whole_id IN (c.a, c.b)), '101/101/101');

-- ---------------------------------------------------------------- a museum works run
-- four fixture art museums (Art Museums, gated, taken in by a curator), then two works runs of 20 works each, writing
-- a record of source 2 per work with a name, a picture and its credit, two makers and the museum
-- that holds it; each run's arrivals taken in by a curator in one batch
BEGIN;
SELECT t_run(2);
CREATE TEMP TABLE umus AS SELECT s.*, t_place() AS id FROM (VALUES
  (1, 'Fixture art museum A', 2.33, 48.86), (2, 'Fixture art museum B', 2.35, 48.86),
  (3, 'Fixture art museum C', 2.37, 48.86), (4, 'Fixture art museum D', 2.39, 48.86)) s(k, nm, lon, lat);
ALTER TABLE umus ADD COLUMN rec int;
UPDATE umus SET rec = t_record(2, 'Q' || (7320000 + k), id);
SELECT count(t_say(rec, 'name', nm)), count(t_say(rec, 'location', pt(lon, lat))), count(t_say(rec, 'admission', 'admitted', 2)) FROM umus;
COMMIT;
BEGIN;
SELECT count(*) FROM (SELECT t_arrive(rec, 'accepted') FROM umus) x;
COMMIT;
CREATE TEMP TABLE uworks (tag text, k int, work_id int);
CREATE OR REPLACE FUNCTION u_works_batch(n int, base int, tag text) RETURNS int LANGUAGE plpgsql AS $f$
DECLARE
  run int := (SELECT max(id) FROM runs WHERE source_id = 2);
  nmus int := (SELECT count(*) FROM umus);
BEGIN
  WITH nw AS (INSERT INTO works (merged_into_id) SELECT NULL FROM generate_series(1, n) RETURNING id)
  INSERT INTO uworks (tag, k, work_id) SELECT u_works_batch.tag, row_number() OVER (ORDER BY id), id FROM nw;
  INSERT INTO identifiers (scheme, value, work_id)
  SELECT 'wikidata', 'Q' || (base + u.k), u.work_id FROM uworks u WHERE u.tag = u_works_batch.tag ORDER BY u.k;
  INSERT INTO records (source_id, scheme, identifier_id, work_id, first_seen_run_id, last_seen_run_id)
  SELECT 2, 'wikidata', i.id, i.work_id, run, run FROM identifiers i JOIN uworks u ON u.work_id = i.work_id WHERE u.tag = u_works_batch.tag ORDER BY u.k;
  INSERT INTO claims (record_id, field, statement_key)
  SELECT r.id, f.field, f.skey FROM records r JOIN uworks u ON u.work_id = r.work_id AND u.tag = u_works_batch.tag
   CROSS JOIN (VALUES (1, 'name', ''), (2, 'picture', ''), (3, 'maker', 'm1'), (4, 'maker', 'm2'), (5, 'held_at', 'h1')) f(o, field, skey)
   ORDER BY u.k, f.o;
  INSERT INTO claim_versions (claim_id, value_text, value_place_id, credit, asserted_run_id)
  SELECT c.id,
         CASE c.field WHEN 'name' THEN 'Work ' || (base + u.k)
                      WHEN 'picture' THEN 'https://commons.wikimedia.org/wiki/Special:FilePath/Work_' || (base + u.k) || '.jpg'
                      WHEN 'maker' THEN 'Maker ' || c.statement_key END,
         CASE c.field WHEN 'held_at' THEN (SELECT mu.id FROM umus mu WHERE mu.k = 1 + u.k % nmus) END,
         CASE c.field WHEN 'picture' THEN '{"author":"A","license":"CC BY 4.0","licenseUrl":null,"detailsUrl":null}'::jsonb END,
         run
    FROM claims c JOIN uworks u ON u.work_id = c.work_id AND u.tag = u_works_batch.tag ORDER BY c.id;
  RETURN n;
END $f$;
BEGIN;
SELECT t_run(2);
SELECT u_works_batch(20, 7330000, 'run1');
COMMIT;
SELECT expect('queue-023 a works run of a gated source: 20 arrivals asked, no work named yet, no museum holds one', (SELECT count(*) FROM queue q JOIN uworks u ON u.work_id = q.work_id WHERE q.ask = 'arrival') || '/' || (SELECT count(*) FROM works w JOIN uworks u ON u.work_id = w.id WHERE w.name IS NOT NULL) || '/' || (SELECT count(*) FROM work_venues wv JOIN uworks u ON u.work_id = wv.work_id), '20/0/0');
BEGIN;
SELECT count(*) FROM (SELECT t_arrive(r.id, 'accepted') FROM records r JOIN uworks u ON u.work_id = r.work_id) x;
COMMIT;
SELECT expect('queue-024 taken in: each work named, pictured with its credit, by its two makers in order, and held at its museum', (SELECT count(*) FILTER (WHERE w.name = 'Work ' || (7330000 + u.k)) || '/' || count(*) FILTER (WHERE w.picture_credit->>'author' = 'A') || '/' || count(*) FILTER (WHERE w.makers = '{"Maker m1","Maker m2"}') FROM works w JOIN uworks u ON u.work_id = w.id) || '/' || (SELECT count(DISTINCT wv.work_id) FROM work_venues wv JOIN uworks u ON u.work_id = wv.work_id JOIN umus m ON m.id = wv.place_id AND m.k = 1 + u.k % 4), '20/20/20/20');
SELECT expect('queue-025 each museum now holds works, so it is never crowded out (ADR-0173)', (SELECT string_agg(m.holds_works || ':' || (SELECT count(*) FROM work_venues wv WHERE wv.place_id = u.id), ',' ORDER BY u.k) FROM memberships m JOIN umus u ON u.id = m.place_id WHERE m.kind_id = 2), 'true:5,true:5,true:5,true:5');
-- the works' work table is read through an index by work and field, made with the table on each call
BEGIN;
SELECT t_say(t_cur_work((SELECT min(work_id) FROM uworks)), 'name', 'Work renamed (fixture)');
SELECT settle_now();
SELECT expect('queue-026 settle_works reads its work table by work and field', (SELECT count(*) FROM pg_indexes WHERE indexname = 'settle_work_shown_work_field' AND indexdef LIKE '%(work_id, field)%')::text, '1');
ROLLBACK;
SELECT string_agg(xmin::text, ',' ORDER BY id) AS second_wx FROM works WHERE id IN (SELECT work_id FROM uworks) \gset
BEGIN;
SELECT t_run(2);
SELECT u_works_batch(20, 7330100, 'run2');
COMMIT;
BEGIN;
SELECT count(*) FROM (SELECT t_arrive(r.id, 'accepted') FROM records r JOIN uworks u ON u.work_id = r.work_id AND u.tag = 'run2') x;
COMMIT;
SELECT expect('queue-027 a second run of 20 works leaves the first run''s works unwritten, and its own are held at the museums', ((SELECT string_agg(xmin::text, ',' ORDER BY id) FROM works WHERE id IN (SELECT work_id FROM uworks WHERE tag = 'run1')) = :'second_wx')::text || '/' || (SELECT count(*) FROM work_venues wv JOIN uworks u ON u.work_id = wv.work_id AND u.tag = 'run2'), 'true/20');
SELECT string_agg(xmin::text, ',' ORDER BY id) AS rerun_wx FROM works WHERE id IN (SELECT work_id FROM uworks) \gset
SELECT md5(string_agg(wv::text, ',' ORDER BY wv.work_id, wv.place_id)) AS rerun_wv FROM work_venues wv WHERE wv.work_id IN (SELECT work_id FROM uworks) \gset
SELECT string_agg(xmin::text, ',' ORDER BY place_id) AS rerun_mx FROM memberships WHERE place_id IN (SELECT id FROM umus) \gset
BEGIN;
SELECT mark_works(ARRAY(SELECT work_id FROM uworks));
COMMIT;
SELECT expect('queue-028 all 40 works settled again: no work, venue or museum membership moves', ((SELECT string_agg(xmin::text, ',' ORDER BY id) FROM works WHERE id IN (SELECT work_id FROM uworks)) = :'rerun_wx')::text || '/' || ((SELECT md5(string_agg(wv::text, ',' ORDER BY wv.work_id, wv.place_id)) FROM work_venues wv WHERE wv.work_id IN (SELECT work_id FROM uworks)) = :'rerun_wv') || '/' || ((SELECT string_agg(xmin::text, ',' ORDER BY place_id) FROM memberships WHERE place_id IN (SELECT id FROM umus)) = :'rerun_mx'), 'true/true/true');

-- ---------------------------------------------------------------- a missing question is moot once listed again
-- Places of worship stops listing Nidaros Cathedral and asks; its next run lists it again
BEGIN;
SELECT t_place() AS r_nid \gset
SELECT t_record(4, 'Q' || (7600000 + :r_nid), :r_nid) AS r_nid_rec \gset
SELECT t_say(:r_nid_rec, 'name', 'Nidaros Cathedral');
SELECT t_say(:r_nid_rec, 'admission', 'admitted', 4);
COMMIT;
SELECT t_arrive(:r_nid_rec, 'accepted');
SELECT t_run(4) AS r_pow_miss \gset
BEGIN;
UPDATE records SET missing_since = t_now() WHERE id = :r_nid_rec;
INSERT INTO questions (ask, place_id, record_id, opener, opened_run_id) VALUES ('missing', :r_nid, :r_nid_rec, 'run', :r_pow_miss) RETURNING id AS r_nid_q \gset
COMMIT;
SELECT expect('queue-029 missing: asked', (SELECT ask FROM queue WHERE question_id = :r_nid_q), 'missing');
SELECT t_run(4) AS r_pow_back \gset
UPDATE records SET missing_since = NULL, last_seen_run_id = :r_pow_back WHERE id = :r_nid_rec;
-- its commit's settle marked the question moot (questions_due); the run's after-step opens and closes what is due
SELECT t_open_due() >= 0;
SELECT expect('queue-030 listed again: the returning run closes the question moot (the return, with its run), and the queue asks it no more', (SELECT count(*) FROM queue WHERE question_id = :r_nid_q) || '/' || (SELECT (closed_at IS NOT NULL) || ':' || (closed_run_id = :r_pow_back) FROM questions WHERE id = :r_nid_q) || '/' || offered(:r_nid, 4, today_day()), '0/true:true/true');
SELECT t_run(4) AS r_pow_miss2 \gset
UPDATE records SET missing_since = t_now() WHERE id = :r_nid_rec;
INSERT INTO questions (ask, place_id, record_id, opener, opened_run_id) VALUES ('missing', :r_nid, :r_nid_rec, 'run', :r_pow_miss2) RETURNING id AS r_nid_q2 \gset
SELECT expect('queue-031 missing again: the run asks anew, the closed question stays closed', (SELECT string_agg(question_id::text, ',') FROM queue WHERE place_id = :r_nid AND ask = 'missing'), :'r_nid_q2');

-- ---------------------------------------------------------------- a whole's parts, as the list and the copies say
-- the M'Zab Valley's outline is one statement, and its buffer zone a membership fact of its listing, never a second
-- outline of the place (fixture reference and outlines) (ADR-0218 d2)
BEGIN;
SELECT t_place() AS j_mzab \gset
SELECT t_record(1, '7205', :j_mzab) AS j_mzab_rec \gset
SELECT t_say(:j_mzab_rec, 'name', 'M''Zab Valley');
SELECT t_say(:j_mzab_rec, 'outline', 'MULTIPOLYGON(((3.60 32.40, 3.75 32.40, 3.75 32.55, 3.60 32.55, 3.60 32.40)))');
SELECT t_say(:j_mzab_rec, 'listed', NULL, 1, '1982');
COMMIT;
SELECT expect_error('queue-032 the buffer zone is not the valley''s outline under another role', format('SELECT t_say(%s, %L, %L, rl => %L)', :j_mzab_rec, 'outline', 'MULTIPOLYGON(((3.50 32.30, 3.85 32.30, 3.85 32.65, 3.50 32.65, 3.50 32.30)))', 'buffer'), '23514');
SELECT expect_error('queue-033 nor a second outline statement of the place', format('SELECT t_say(%s, %L, %L, skey => %L)', :j_mzab_rec, 'outline', 'MULTIPOLYGON(((3.50 32.30, 3.85 32.30, 3.85 32.65, 3.50 32.65, 3.50 32.30)))', 'buffer'), '23514');
SELECT t_say(:j_mzab_rec, 'buffer_outline', 'MULTIPOLYGON(((3.50 32.30, 3.85 32.30, 3.85 32.65, 3.50 32.65, 3.50 32.30)))', 1) AS j_v1 \gset
SELECT expect('queue-034 the buffer zone is stated in the World Heritage listing', (SELECT status FROM claim_versions WHERE id = NULLIF(:'j_v1', '')::int), 'accepted');
-- the casts of The Thinker are one cast group, a whole whose parts are its casts, of the role copy (ADR-0225 d24, a
-- visit to one is a visit to The Thinker, which shows no count, ADR-0206 d6); the Musee Rodin's bronze and
-- Philadelphia's are two of one whole (fixture places)
BEGIN;
SELECT t_place() AS j_thinker \gset
SELECT t_place() AS j_cast \gset
SELECT t_place() AS j_cast_paris \gset
SELECT t_say(t_cur(:j_thinker), 'name', 'The Thinker (the casts, fixture)');
SELECT t_say(t_cur(:j_cast_paris), 'name', 'The Thinker, Musee Rodin (fixture)');
SELECT t_say(t_cur(:j_cast_paris), 'location', pt(2.3158, 48.8553));
SELECT t_say(t_cur(:j_cast_paris), 'part_of', :j_thinker::text, skey => 'cast', rl => 'copy');
SELECT t_say(t_cur(:j_cast), 'name', 'The Thinker, Rodin Museum Philadelphia (fixture)');
SELECT t_say(t_cur(:j_cast), 'location', pt(-75.1740, 39.9618));
SELECT t_say(t_cur(:j_cast), 'part_of', :j_thinker::text, skey => 'cast', rl => 'copy') AS j_cast_v \gset
COMMIT;
SELECT expect('queue-035 each cast is a copy, and The Thinker is a whole of two with no pin', (SELECT count(*) FROM shown_claims WHERE place_id = :j_cast AND field = 'part_of' AND role = 'copy') || '/' || (SELECT has_parts || '/' || shape || '/' || (location IS NULL) FROM places WHERE id = :j_thinker) || '/' || (SELECT count(*) FROM whole_leaves WHERE whole_id = :j_thinker), '1/true/none/true/2');
-- the khachkar is a class object. a museum holding one is where one can be seen (seen_here), Noratus is one of them
-- (member, a curator's answer to a source's pair: ADR-0218 d9); either way the class makes no whole, counts no leaf and
-- has no pin (fixture places)
BEGIN;
SELECT t_place() AS j_khach \gset
SELECT t_say(t_cur(:j_khach), 'name', 'Khachkar');
SELECT t_say(t_cur(:j_khach), 'is_class');
SELECT t_place() AS j_kh1 \gset
SELECT t_place() AS j_kh2 \gset
SELECT t_say(t_cur(:j_kh1), 'name', 'A museum holding one khachkar (fixture)');
SELECT t_say(t_record(12, 'Q8190002', :j_kh1), 'part_of', :j_khach::text, skey => 'khachkar', rl => 'seen_here') AS j_kh1_v \gset
SELECT t_say(t_cur(:j_kh2), 'name', 'Khachkars of Noratus (fixture)');
SELECT t_say(t_record(12, 'Q8190003', :j_kh2), 'part_of', :j_khach::text, skey => 'khachkar', rl => 'seen_here') AS j_kh2_src \gset
SELECT t_say(t_cur(:j_kh2), 'part_of', :j_khach::text, skey => 'khachkar', rl => 'member', ans => :j_kh2_src);
COMMIT;
-- the source's pair to a class is asked (ADR-0218 d9), and a curator keeps it as a place where one can be seen
SELECT t_answer(:j_kh1_v, 'accepted');
SELECT expect('queue-036 the khachkar is a class with a place where one can be seen and a member, and counts none as its parts', (SELECT is_class || '/' || has_parts || '/' || shape FROM places WHERE id = :j_khach) || '/' || (SELECT string_agg(role, ',' ORDER BY role) FROM shown_claims WHERE field = 'part_of' AND value_place_id = :j_khach) || '/' || (SELECT count(*) FROM whole_leaves WHERE whole_id = :j_khach), 'true/false/none/member,seen_here/0');
-- a Khajuraho-like serial site (fixture reference and item) whose Wikidata item another kind's record identifies. The
-- pair is one place only on a curator's "same"
BEGIN;
SELECT t_place() AS j_kha \gset
SELECT t_record(1, '7203', :j_kha) AS j_kha_rec \gset
SELECT t_say(:j_kha_rec, 'name', 'Khajuraho Group of Monuments (fixture serial site)');
SELECT t_say(:j_kha_rec, 'listed', NULL, 1, '1986');
INSERT INTO identifiers (scheme, value, role, place_id) VALUES ('wikidata', 'Q7200009', 'refers', :j_kha);
SELECT t_place() AS j_kha1 \gset
SELECT t_place() AS j_kha2 \gset
SELECT t_place() AS j_kha3 \gset
SELECT t_say(t_record(10, '7203-001#1', :j_kha1), 'part_of', :j_kha::text, skey => '7203', rl => 'component');
SELECT t_say(t_record(10, '7203-002#1', :j_kha2), 'part_of', :j_kha::text, skey => '7203', rl => 'component');
SELECT t_say(t_record(10, '7203-003#1', :j_kha3), 'part_of', :j_kha::text, skey => '7203', rl => 'component');
SELECT t_say(t_record(10, '7203-001#1'), 'location', pt(79.9199, 24.8518));
SELECT t_say(t_record(10, '7203-002#1'), 'location', pt(79.9330, 24.8510));
SELECT t_say(t_record(10, '7203-003#1'), 'location', pt(79.9410, 24.8380));
SELECT t_place() AS j_kpw \gset
SELECT t_record(4, 'Q7200009', :j_kpw) AS j_kpw_rec \gset
SELECT t_say(:j_kpw_rec, 'name', 'Khajuraho temples (fixture item)');
SELECT t_say(:j_kpw_rec, 'location', pt(79.92, 24.852));
COMMIT;
SELECT t_arrive(:j_kpw_rec, 'accepted');
BEGIN;
SET CONSTRAINTS places_merge_guard IMMEDIATE;
SELECT expect_error('queue-037 the temples are not folded into the site without a curator''s same', format('UPDATE places SET merged_into_id = %s WHERE id = %s', :j_kha, :j_kpw), '23514');
COMMIT;
BEGIN;
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', :j_kpw, :j_kha, 'item', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS j_kha_q \gset
-- an id is one row on a place (identifiers_once_per_place): merged, the site keeps the temples' row of the item, which
-- their record hangs on, in place of its own referring one
DELETE FROM identifiers WHERE place_id = :j_kha AND scheme = 'wikidata' AND value = 'Q7200009' AND role = 'refers';
WITH m AS (UPDATE identifiers SET place_id = :j_kha WHERE place_id = :j_kpw RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) SELECT id, :j_kpw, :j_kha, 'merge', :j_kha_q, 1 FROM m;
UPDATE places SET merged_into_id = :j_kha WHERE id = :j_kpw;
COMMIT;
SELECT expect('queue-038 after "same" the site is both a World Heritage Site and a place of worship, of three components, with no pin', (SELECT string_agg(kind_id || ':' || state || ':' || (offered_days @> today_day()), ',' ORDER BY kind_id) FROM memberships WHERE place_id = :j_kha) || '/' || (SELECT count(*) FROM whole_leaves WHERE whole_id = :j_kha) || '/' || (SELECT (location IS NULL) FROM places WHERE id = :j_kha), '1:admitted:true,4:admitted:true/3/true');
-- a whole may carry an identifying Wikidata item of its own (fixture reference and item)
BEGIN;
SELECT t_place() AS j_w2 \gset
SELECT t_say(t_record(10, '7204-001#1', t_place()), 'part_of', :j_w2::text, skey => '7204', rl => 'component');
COMMIT;
SELECT expect('queue-039 a serial site''s own Wikidata item identifies it', t_try(format('INSERT INTO identifiers (scheme, value, role, place_id) VALUES (%L, %L, %L, %s)', 'wikidata', 'Q7200010', 'identifies', :j_w2)), 'ok');

-- the world tier is the membership's; the Iconic badge is a work's, and no membership carries one. Museum Barberini in
-- Potsdam (fixture item)
BEGIN;
SELECT t_place() AS j_barb \gset
SELECT t_record(2, 'Q7200022', :j_barb) AS j_barb_rec \gset
SELECT t_say(:j_barb_rec, 'name', 'Museum Barberini');
SELECT t_say(:j_barb_rec, 'location', pt(13.0610, 52.3946));
SELECT t_say(:j_barb_rec, 'tier', 'world', 2);
SELECT t_say(:j_barb_rec, 'readers', '90000');
COMMIT;
SELECT t_arrive(:j_barb_rec, 'accepted');
SELECT expect('queue-040 the museum is in the world tier, and no membership is "iconic"', (SELECT tier FROM memberships WHERE place_id = :j_barb AND kind_id = 2) || '/' || (SELECT count(*) FROM information_schema.columns WHERE table_name = 'memberships' AND column_name ~ 'iconic'), 'world/0');
-- the Binnenhof in The Hague closed for its renovation from 2021, its reopening not yet dated, so the closure is still
-- so (an end of '' would say it ended on a day not known, fixture start month)
BEGIN;
SELECT t_place() AS j_binn \gset
SELECT t_say(t_cur(:j_binn), 'name', 'Binnenhof');
SELECT t_say(t_cur(:j_binn), 'location', pt(4.3127, 52.0799));
SELECT t_say(t_cur(:j_binn), 'closure', NULL, NULL, '2021-01', rsn => 'renovation') AS j_binn_cl \gset
COMMIT;
SELECT expect('queue-041 a curator''s closure with no end yet: the Binnenhof is closed today, closed since 2021', (SELECT status FROM claim_versions WHERE id = :j_binn_cl) || '/' || (SELECT (closed_days @> today_day()) || '/' || (closed_days @> d('2020-06-01')) FROM places WHERE id = :j_binn), 'accepted/true/false');
-- no "holds a masterpiece" statement; a venue that holds a work a reader is shown is derived (memberships.holds_works).
-- The Hamburger Bahnhof holds Joseph Beuys's "Das Kapital Raum 1970-1977"
SELECT expect_error('queue-042 there is no field "holds_masterpiece"', format('SELECT t_say(%s, %L, NULL, 2)', :j_hbf_rec, 'holds_masterpiece'), '23502');
BEGIN;
SELECT t_work() AS j_kapital \gset
SELECT t_say(t_cur_work(:j_kapital), 'name', 'Das Kapital Raum 1970-1977');
SELECT t_say(t_cur_work(:j_kapital), 'maker', 'Joseph Beuys', skey => 'Joseph Beuys', rl => 'artist');
-- where a work is held is a source's proposal here, which a curator may answer or state by hand
SELECT t_say(t_record(12, 'Q8190004', NULL, :j_kapital), 'held_at', :j_hbf::text, NULL, '2004', skey => :'j_hbf');
COMMIT;
SELECT expect('queue-043 the Hamburger Bahnhof holds a work, derived', (SELECT holds_works::text FROM memberships WHERE place_id = :j_hbf AND kind_id = 2), 'true');
-- a coordinate on whole minutes (the Longmen Grottoes, 34 deg 28 min N, 112 deg 28 min E) is kept as given; that it is
-- rough is derived on read (record_coordinate_approximate), so no version carries a precision qualifier
BEGIN;
SELECT t_place() AS j_longmen \gset
SELECT t_record(1, '7216', :j_longmen) AS j_longmen_rec \gset
SELECT t_say(:j_longmen_rec, 'name', 'Longmen Grottoes');
SELECT t_say(:j_longmen_rec, 'location', pt(112.466667, 34.466667));
COMMIT;
SELECT expect('queue-044 the whole-minute point is the pin as given, and no version carries a precision: its roughness is read from the point (#1853)', (SELECT ST_AsText(location) FROM places WHERE id = :j_longmen) || '/' || (SELECT count(*) FROM information_schema.columns WHERE table_name = 'claim_versions' AND column_name ~ 'precision') || '/' || record_coordinate_approximate(:j_longmen_rec), 'POINT(112.466667 34.466667)/0/whole-minute');
-- a festival is a place held at another. The Gion Matsuri is held at Yasaka Shrine every July; the kecak dance is
-- performed at Uluwatu Temple at sunset
BEGIN;
SELECT t_place() AS j_yasaka \gset
SELECT t_say(t_cur(:j_yasaka), 'name', 'Yasaka Shrine');
SELECT t_say(t_cur(:j_yasaka), 'location', pt(135.7785, 35.0037));
SELECT t_place() AS j_gion \gset
SELECT t_say(t_cur(:j_gion), 'name', 'Gion Matsuri');
-- where an event is held is a source's statement here; a curator may also state it
SELECT t_say(t_record(12, 'Q8190005', :j_gion), 'held_at', :j_yasaka::text, NULL, '0869', skey => :'j_yasaka') AS j_gion_v \gset
SELECT t_place() AS j_uluwatu \gset
SELECT t_say(t_cur(:j_uluwatu), 'name', 'Uluwatu Temple');
SELECT t_say(t_cur(:j_uluwatu), 'location', pt(115.0849, -8.8291));
SELECT t_place() AS j_kecak \gset
SELECT t_say(t_cur(:j_kecak), 'name', 'Kecak at Uluwatu');
SELECT t_say(t_record(12, 'Q8190006', :j_kecak), 'held_at', :j_uluwatu::text, skey => :'j_uluwatu') AS j_kecak_v \gset
COMMIT;
SELECT expect('queue-045 a festival and a dance are held at their temples', (SELECT string_agg(status, ',' ORDER BY id) FROM claim_versions WHERE id IN (:j_gion_v, :j_kecak_v)) || '/' || (SELECT count(*) FROM shown_claims WHERE field = 'held_at' AND place_id IN (:j_gion, :j_kecak)), 'accepted,accepted/2');
-- a festival held in a region is region-valued. The Kuomboka is held in Zambia's Western Province, here the fixture
-- Zambia
INSERT INTO region_keys (region_id, world_view_id, label) VALUES (:j_zmb, :j_wv, 'Zambia (fixture J)') RETURNING id AS j_zmb_key \gset
BEGIN;
SELECT t_place() AS j_kuomboka \gset
SELECT t_say(t_cur(:j_kuomboka), 'name', 'Kuomboka');
SELECT t_say(t_cur(:j_kuomboka), 'held_in', :j_zmb_key::text, skey => :'j_zmb_key') AS j_kuomboka_v \gset
COMMIT;
SELECT expect('queue-046 the Kuomboka is held in a region', (SELECT status FROM claim_versions WHERE id = :j_kuomboka_v), 'accepted');
-- a record refused as a place of its own is handed over to a work by a curator's answer, and the move is kept for undo.
-- The Bamberg Horseman, refused by Public art, inside Bamberg Cathedral (fixture item)
BEGIN;
SELECT t_place() AS j_horse \gset
SELECT t_record(3, 'Q7200023', :j_horse) AS j_horse_rec \gset
SELECT t_say(:j_horse_rec, 'name', 'Bamberg Horseman');
SELECT t_work() AS j_horse_w \gset
COMMIT;
SELECT t_arrive(:j_horse_rec, 'refused');
SELECT expect('queue-047 the Horseman''s hand-over to a work is kept as a move', t_try(format('INSERT INTO identifier_moves (identifier_id, from_place_id, to_work_id, cause, moved_by) SELECT identifier_id, %s, %s, %L, 1 FROM records WHERE id = %s', :j_horse, :j_horse_w, 'hand_over', :j_horse_rec)), 'ok');
SELECT expect_error('queue-048 nor is a pair answered "held in"', format('INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at) VALUES (%L, %s, %s, %L, %L, 1, %L, 1, now(), now())', 'pair', :j_horse, :j_kha, 'curator', 'curator', 'held_in'), '23514');
-- a region tick with a trip of 2015 and an undated trip; one tick per referent
BEGIN;
-- through the region's key
INSERT INTO visits (user_id, region_key_id) VALUES (:j_trav, t_view_key(:j_rome)) RETURNING id AS j_rv \gset
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:j_rv, '2015'), (:j_rv, NULL);
COMMIT;
SELECT expect('queue-049 Rome ticked, with a trip in 2015 and one undated', (SELECT count(*) || '/' || count(trip_date) FROM visit_trips WHERE visit_id = :j_rv), '2/1');
-- through the region's key
SELECT expect_error('queue-050 a second tick of Rome is the same tick', format('INSERT INTO visits (user_id, region_key_id) VALUES (%s, %s)', :j_trav, t_view_key(:j_rome)), '23505');
-- a region with no ground takes no tick; Old St. Peter's Basilica, pulled down from 1506, is history and takes none
-- through the region's key
SELECT expect_error('queue-051 a region with no ground takes no tick', format('INSERT INTO visits (user_id, region_key_id) VALUES (%s, %s)', :j_trav, t_view_key(:j_nowhere)), '23514');
BEGIN;
SELECT t_place() AS j_oldsp \gset
SELECT t_say(t_cur(:j_oldsp), 'name', 'Old St. Peter''s Basilica');
SELECT t_say(t_cur(:j_oldsp), 'location', pt(12.4534, 41.9022));
SELECT t_say(t_cur(:j_oldsp), 'stood', NULL, NULL, '0360', '1506', rsn => 'demolished');
COMMIT;
SELECT expect_error('queue-052 Old St. Peter''s takes no tick', format('INSERT INTO visits (user_id, place_id) VALUES (%s, %s)', :j_trav, :j_oldsp), '23514');
-- a planned kind is a kinds row not yet live. A curator files the National Museum of Ethiopia under a planned "Natural
-- history museums" (fixture kind 7200, rolled back): it belongs, and nothing offers it
BEGIN;
INSERT INTO kinds (id, name, slug, live) VALUES (7200, 'Natural history museums (planned, fixture J)', 'natural-history-museums-j', false);
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 7200);
SELECT t_place() AS j_nme \gset
SELECT t_say(t_cur(:j_nme), 'name', 'National Museum of Ethiopia');
SELECT t_say(t_cur(:j_nme), 'location', pt(38.7613, 9.0390));
SELECT t_say(t_cur(:j_nme), 'admission', 'admitted', 7200);
SELECT settle_now();
SELECT expect('queue-053 filed under the planned kind, and not offered in it', (SELECT state || '/' || (offered_days @> today_day()) FROM memberships WHERE place_id = :j_nme AND kind_id = 7200), 'admitted/false');
ROLLBACK;
-- fame is the score of readers, guide editions and editions, so more readers rank a museum higher (Museum Barberini
-- against a fixture museum with fewer readers, rolled back) (ADR-0172)
BEGIN;
SELECT t_place() AS j_small \gset
SELECT t_record(2, 'Q7200024', :j_small) AS j_small_rec \gset
SELECT t_say(:j_small_rec, 'name', 'A small town museum (fixture)');
SELECT t_say(:j_small_rec, 'location', pt(13.0700, 52.4000));
SELECT t_say(:j_small_rec, 'readers', '900');
SELECT t_arrive(:j_small_rec, 'accepted');
SELECT settle_now();
SELECT t_score_fame(2);
-- the score is the fame step's, an input the crowding reads
SELECT expect('queue-054 the museum with more readers has the higher fame', (SELECT (b.fame > s.fame)::text FROM membership_fame b, membership_fame s WHERE b.place_id = :j_barb AND b.kind_id = 2 AND s.place_id = :j_small AND s.kind_id = 2), 'true');
ROLLBACK;
-- a curator's statement logs its reason code, and words only if the curator gives any
SELECT expect('queue-055 "stated" is logged with its code and no words', t_try(format('INSERT INTO curation_log (actor, user_id, act, place_id, reason_code) VALUES (%L, 1, %L, %s, %L)', 'curator', 'stated', :j_binn, 'other')), 'ok');
-- Art Museums and Public art arrivals wait (fixture items); closure, season and its rule are fields
BEGIN;
SELECT t_place() AS j_arr1 \gset
SELECT t_record(2, 'Q7200025', :j_arr1) AS j_arr1_rec \gset
SELECT t_say(:j_arr1_rec, 'name', 'National Museum of Ethiopia (an arrival, fixture item)');
SELECT t_place() AS j_arr2 \gset
SELECT t_record(3, 'Q7200026', :j_arr2) AS j_arr2_rec \gset
COMMIT;
SELECT expect('queue-056 both arrivals wait in the queue', (SELECT string_agg(r.status || ':' || q.ask, ',' ORDER BY r.id) FROM records r JOIN queue q ON q.record_id = r.id AND q.ask = 'arrival' WHERE r.id IN (:j_arr1_rec, :j_arr2_rec)), 'proposed:arrival,proposed:arrival');
SELECT expect('queue-057 closure, season and season_rule are fields', (SELECT string_agg(name, ',' ORDER BY name) FROM fields WHERE name IN ('closure', 'season', 'season_rule')), 'closure,season,season_rule');
-- an arrival from a gated source shows the curator its proposed name and point before anything is accepted.
-- Sant'Ignazio in Rome (fixture item)
BEGIN;
SELECT t_place() AS j_ign \gset
SELECT t_record(4, 'Q7200027', :j_ign) AS j_ign_rec \gset
SELECT t_say(:j_ign_rec, 'name', 'Sant''Ignazio di Loyola in Campo Marzio');
SELECT t_say(:j_ign_rec, 'location', pt(12.4797, 41.8990));
COMMIT;
SELECT expect('queue-058 the queue reads its proposed name and point', (SELECT proposed_name || '/' || ST_AsText(proposed_location) FROM places WHERE id = :j_ign), 'Sant''Ignazio di Loyola in Campo Marzio/POINT(12.4797 41.899)');

-- ---------------------------------------------------------------- crowding, ranked and pinned
-- eleven churches of the Old Town of Krakow inside 10 km, a crowd limit of ten (ADR-0180, ADR-0173). Readers are
-- fixture figures, from St. Mary's down to St. Barbara's; points approximate
BEGIN;
CREATE TEMP TABLE j_krakow (n int, nm text, lon float, lat float, rd int, p int, rec int);
INSERT INTO j_krakow (n, nm, lon, lat, rd) VALUES
  (1, 'St. Mary''s Basilica', 19.9395, 50.0617, 1100), (2, 'Church of Saints Peter and Paul', 19.9384, 50.0567, 1000),
  (3, 'Church of St. Andrew', 19.9376, 50.0563, 900), (4, 'Basilica of St. Francis of Assisi', 19.9343, 50.0588, 800),
  (5, 'Dominican Church of the Holy Trinity', 19.9393, 50.0585, 700), (6, 'St. Anne''s Church', 19.9341, 50.0620, 600),
  (7, 'Corpus Christi Basilica', 19.9440, 50.0496, 500), (8, 'Church of St. Catherine', 19.9405, 50.0490, 400),
  (9, 'Skalka', 19.9365, 50.0480, 300), (10, 'St. Florian''s Basilica', 19.9420, 50.0670, 200),
  (11, 'St. Barbara''s Church', 19.9396, 50.0612, 100);
UPDATE j_krakow SET p = t_place();
UPDATE j_krakow SET rec = t_record(4, 'Q72001' || lpad(n::text, 2, '0'), p);
SELECT count(t_say(rec, 'name', nm)) + count(t_say(rec, 'location', pt(lon, lat))) + count(t_say(rec, 'type', 'church', 4)) + count(t_say(rec, 'readers', rd::text)) FROM j_krakow;
UPDATE records SET status = 'accepted', decided_by = 1 WHERE id IN (SELECT rec FROM j_krakow);
COMMIT;
SELECT p AS j_mary FROM j_krakow WHERE n = 1 \gset
SELECT p AS j_florian FROM j_krakow WHERE n = 10 \gset
SELECT p AS j_barbara FROM j_krakow WHERE n = 11 \gset
SELECT expect('queue-059 before any fame is scored, no church is crowded', (SELECT count(*) FILTER (WHERE m.crowded) || '/' || count(*) FILTER (WHERE m.type = 'church') FROM memberships m JOIN j_krakow k ON k.p = m.place_id AND m.kind_id = 4), '0/11');
BEGIN;
SELECT t_score_fame(4);
SELECT settle_now();
SELECT expect('queue-060 with fame scored, the eleventh church, St. Barbara''s, is crowded out', (SELECT string_agg(k.n::text, ',') FROM memberships m JOIN j_krakow k ON k.p = m.place_id AND m.kind_id = 4 WHERE m.crowded), '11');
SELECT t_say(t_cur(:j_barbara), 'crowding', 'list', 4);
SELECT settle_now();
SELECT expect('queue-061 a curator''s "list" pin keeps St. Barbara''s and crowds out St. Florian''s instead', (SELECT string_agg(k.n::text, ',') FROM memberships m JOIN j_krakow k ON k.p = m.place_id AND m.kind_id = 4 WHERE m.crowded), '10');
SELECT t_work() AS j_florian_w \gset
SELECT t_say(t_cur_work(:j_florian_w), 'name', 'An altarpiece at St. Florian''s (fixture work)');
-- a source's statement of where the work is held
SELECT t_say(t_record(12, 'Q8190007', NULL, :j_florian_w), 'held_at', :j_florian::text, skey => :'j_florian');
SELECT settle_now();
SELECT expect('queue-062 a church holding a work is never crowded out', (SELECT holds_works || '/' || crowded FROM memberships WHERE place_id = :j_florian AND kind_id = 4), 'true/false');
SELECT t_say(t_cur(:j_mary), 'crowding', 'shadow', 4);
SELECT settle_now();
SELECT expect('queue-063 a curator''s "shadow" pin keeps even St. Mary''s out of the lists', (SELECT crowding_pin || '/' || crowded FROM memberships WHERE place_id = :j_mary AND kind_id = 4), 'shadow/true');
ROLLBACK;
SELECT expect('queue-064 rolled back: no fame and no pin left on the churches', (SELECT count(*) FILTER (WHERE f.fame IS NOT NULL OR m.crowding_pin IS NOT NULL OR m.crowded)::text FROM memberships m JOIN (SELECT place_id FROM records WHERE source_id = 4 AND identifier_id IN (SELECT id FROM identifiers WHERE value LIKE 'Q72001%')) k ON k.place_id = m.place_id AND m.kind_id = 4
   LEFT JOIN membership_fame f ON f.place_id = m.place_id AND f.kind_id = m.kind_id), '0');
-- the Lincoln Memorial, shadowed by a curator in Monuments & memorials; a source cannot pin (fixture item)
BEGIN;
SELECT t_place() AS j_lincoln \gset
SELECT t_record(6, 'Q7200028', :j_lincoln) AS j_lincoln_rec \gset
SELECT t_say(:j_lincoln_rec, 'name', 'Lincoln Memorial');
SELECT t_say(:j_lincoln_rec, 'location', pt(-77.0502, 38.8893));
COMMIT;
SELECT t_arrive(:j_lincoln_rec, 'accepted');
SELECT t_say(t_cur(:j_lincoln), 'crowding', 'shadow', 6);
SELECT expect('queue-065 the curator''s shadow is cached, and the memorial is out of the lists', (SELECT crowding_pin || '/' || crowded FROM memberships WHERE place_id = :j_lincoln AND kind_id = 6), 'shadow/true');
SELECT expect_error('queue-066 Monuments & memorials cannot pin its own crowding', format('SELECT t_say(%s, %L, %L, 6)', :j_lincoln_rec, 'crowding', 'list'), '23514');

-- ---------------------------------------------------------------- what the screens show
-- the Lincoln Memorial commemorates Abraham Lincoln (fixture item); an item is stored without its label
SELECT t_say(t_cur(:j_lincoln), 'commemorates', 'Q7200029', skey => 'Q7200029') AS j_v6 \gset
SELECT expect('queue-067 what a memorial commemorates is an item', (SELECT status FROM claim_versions WHERE id = NULLIF(:'j_v6', '')::int), 'accepted');
SELECT expect_error('queue-068 an item stored with its label beside it is refused: the label is read from the item', format('INSERT INTO claim_versions (claim_id, value_item, value_text, asserted_by) SELECT id, %L, %L, 1 FROM claims WHERE record_id = %s AND field = %L', 'Q7200030', 'Abraham Lincoln', t_cur(:j_lincoln), 'commemorates'), '23514');
-- a monument's makers, with their roles: Henry Bacon its architect, Daniel Chester
-- French the sculptor of its statue
SELECT t_say(t_cur(:j_lincoln), 'maker', 'Henry Bacon', skey => 'Henry Bacon', rl => 'architect') AS j_v7 \gset
SELECT t_say(t_cur(:j_lincoln), 'maker', 'Daniel Chester French', skey => 'Daniel Chester French', rl => 'creator') AS j_v8 \gset
SELECT expect('queue-069 the memorial''s architect and sculptor are stated on the place', (SELECT string_agg(status || ':' || role, ',' ORDER BY id) FROM claim_versions WHERE id IN (NULLIF(:'j_v7', '')::int, NULLIF(:'j_v8', '')::int)), 'accepted:architect,accepted:creator');
-- Monuments & memorials states the Arc de Triomphe's architect, Jean Chalgrin; a maker is shown, so the gated source's
-- statement waits for a curator (fixture item)
BEGIN;
SELECT t_place() AS j_arc \gset
SELECT t_record(6, 'Q7200036', :j_arc) AS j_arc_rec \gset
SELECT t_say(:j_arc_rec, 'name', 'Arc de Triomphe');
SELECT t_say(:j_arc_rec, 'location', pt(2.2950, 48.8738));
COMMIT;
SELECT t_arrive(:j_arc_rec, 'accepted');
SELECT t_say(:j_arc_rec, 'maker', 'Jean Chalgrin', skey => 'Jean Chalgrin', rl => 'architect') AS j_arc_mk \gset
SELECT expect('queue-070 the source''s architect of the Arc de Triomphe waits for a curator', (SELECT status || '/' || role FROM claim_versions WHERE id = :j_arc_mk) || '/' || (SELECT ask FROM queue WHERE version_id = :j_arc_mk), 'proposed/architect/proposal');
-- a work's type; the membership's "type" is not a work's
BEGIN;
SELECT t_work() AS j_mona \gset
SELECT t_say(t_cur_work(:j_mona), 'name', 'Mona Lisa');
COMMIT;
SELECT t_say(t_cur_work(:j_mona), 'work_type', 'painting') AS j_v9 \gset
SELECT t_say(t_cur_work(:j_mona), 'maker', 'Leonardo da Vinci', skey => 'Leonardo da Vinci') AS j_mona_mk \gset
SELECT expect('queue-071 a work''s maker needs no role', (SELECT status || '/' || coalesce(role, 'none') FROM claim_versions WHERE id = :j_mona_mk), 'accepted/none');
SELECT expect('queue-072 the Mona Lisa is a painting', (SELECT status FROM claim_versions WHERE id = NULLIF(:'j_v9', '')::int), 'accepted');
SELECT expect_error('queue-073 a work has no membership type', format('SELECT t_say(%s, %L, %L)', t_cur_work(:j_mona), 'type', 'painting'), '23514');
-- an official website over http or https (fixture hosts)
SELECT t_say(t_cur(:j_lincoln), 'website', 'http://www.lincoln-memorial.example.org/', skey => 'http') AS j_v10 \gset
SELECT t_say(t_cur(:j_lincoln), 'website', 'https://www.nps.gov/linc/', skey => 'https') AS j_v11 \gset
SELECT expect('queue-074 an http and an https website', (SELECT string_agg(status, ',') FROM claim_versions WHERE id IN (NULLIF(:'j_v10', '')::int, NULLIF(:'j_v11', '')::int)), 'accepted,accepted');
-- Jev's reading of a place, no traveller visit; a "visit" reading names a visit
SELECT expect('queue-075 a visitability reading of a place is kept', t_try(format('INSERT INTO suggestions (task, place_id, asked, judgement, model) VALUES (%L, %s, %L, %L, %L)', 'visitability', :j_lincoln, '{}', 'visit', 'fixture-model')), 'ok');
SELECT expect_error('queue-076 a traveller-visit reading with no visit is refused', format('INSERT INTO suggestions (task, place_id, asked, judgement, model) VALUES (%L, %s, %L, %L, %L)', 'visit', :j_lincoln, '{}', 'visit', 'fixture-model'), '23514');
-- a work found at a catalogue place (the Pergamon Altar, found at Pergamon; fixture place)
BEGIN;
SELECT t_place() AS j_pergamon_site \gset
SELECT t_say(t_cur(:j_pergamon_site), 'name', 'Pergamon');
SELECT t_say(t_cur(:j_pergamon_site), 'location', pt(27.1840, 39.1320));
SELECT t_work() AS j_altar \gset
SELECT t_say(t_cur_work(:j_altar), 'name', 'Pergamon Altar');
COMMIT;
SELECT t_say(t_record(12, 'Q7200092', NULL, :j_altar), 'found_at', :j_pergamon_site::text) AS j_v12_src \gset
SELECT t_say(t_cur_work(:j_altar), 'found_at', :j_pergamon_site::text, ans => :j_v12_src) AS j_v12 \gset
SELECT t_say(t_cur_work(:j_altar), 'iconic') AS j_v13 \gset
SELECT expect('queue-077 the altar was found at Pergamon (Wikidata''s statement, which a curator adopts), and is iconic', (SELECT string_agg(status, ',') FROM claim_versions WHERE id IN (NULLIF(:'j_v12', '')::int, NULLIF(:'j_v13', '')::int)), 'accepted,accepted');
-- a picture's credit (fixture file and credit)
SELECT t_say(t_cur(:j_lincoln), 'picture', 'https://commons.wikimedia.org/wiki/Special:FilePath/Lincoln_Memorial_fixture.jpg', cr => '{"author":"A photographer (fixture)","license":"CC BY-SA 4.0","licenseUrl":"https://creativecommons.org/licenses/by-sa/4.0/","detailsUrl":"https://commons.wikimedia.org/wiki/File:Lincoln_Memorial_fixture.jpg","attributionRequired":true}') AS j_v14 \gset
SELECT expect('queue-078 a picture with its credit', (SELECT status FROM claim_versions WHERE id = NULLIF(:'j_v14', '')::int), 'accepted');
-- a traveller's note and rating on a tick
SELECT expect('queue-079 a tick keeps a note and a rating', t_try(format('UPDATE visits SET notes = %L, rating = 5 WHERE id = %s', 'Climbed at dusk (fixture note)', :j_rv)), 'ok');
-- a curator's verdict on an identifier and its note are logged; the acts the screens show exist, and an act
-- a screen once named for a kind added is "stated"
SELECT expect('queue-080 an identifier verdict with its note, and a crowding answer, are logged with their reasons', t_try(format('INSERT INTO curation_log (actor, user_id, act, place_id, details, reason_code, field, kind_id) VALUES (%L, 1, %L, %s, %L, %L, NULL, NULL), (%L, 1, %L, %s, NULL, %L, %L, 6)', 'curator', 'identifier_settled', :j_lincoln, '{"verdict": "refers", "note": "the item is the statue, not the memorial (fixture)"}', 'source-text', 'curator', 'stated', :j_lincoln, 'other', 'crowding')), 'ok');
SELECT expect_error('queue-081 there is no act "kind_added": adding a kind is a statement', format('INSERT INTO curation_log (actor, user_id, act, place_id) VALUES (%L, 1, %L, %s)', 'curator', 'kind_added', :j_lincoln), '23514');
-- a work's Wikipedia editions and article
SELECT t_say(t_cur_work(:j_mona), 'editions', '180') AS j_v15 \gset
SELECT t_say(t_cur_work(:j_mona), 'wikipedia_url', 'https://en.wikipedia.org/wiki/Mona_Lisa') AS j_v16 \gset
SELECT expect('queue-082 the Mona Lisa''s editions and article', (SELECT string_agg(status, ',') FROM claim_versions WHERE id IN (NULLIF(:'j_v15', '')::int, NULLIF(:'j_v16', '')::int)), 'accepted,accepted');
-- see the closure and the season above (Notre-Dame, Sceilg Mhichil)
-- a work may carry a subtitle, never a place's description
SELECT t_say(t_cur_work(:j_mona), 'subtitle', 'Leonardo da Vinci, about 1503-1519') AS j_v17 \gset
SELECT expect('queue-083 a work''s subtitle', (SELECT status FROM claim_versions WHERE id = NULLIF(:'j_v17', '')::int), 'accepted');
SELECT expect_error('queue-084 a work has no description field of its own', format('SELECT t_say(%s, %L, %L)', t_cur_work(:j_mona), 'description', 'A portrait (fixture text)'), '23514');

-- ---------------------------------------------------------------- what a statement's value is held to
-- an ending word outside the stood vocabulary is refused (the Lenin case above); an admission's reason is a code,
-- never a sentence, and a curator's words are the curation log's (#2446)
SELECT t_say(t_cur(:j_refo), 'admission', 'refused', 2, rsn => 'not-this-kind') AS j_v18 \gset
SELECT expect('queue-085 a refusal says why by its code', (SELECT status || ':' || reason FROM claim_versions WHERE id = NULLIF(:'j_v18', '')::int), 'accepted:not-this-kind');
-- a region's end is its period's; "ended" is derived and cannot be set
SELECT expect_error('queue-086 a region is not ended by hand', format('UPDATE regions SET ended = true WHERE id = %s', :j_rome), '428C9');
-- the Burghers of Calais' casts are one cast group, parts of the role copy, as the Thinker's above (ADR-0225 d24);
-- an empty description
SELECT expect_error('queue-087 a description of spaces is refused', format('SELECT t_say(%s, %L, %L)', t_cur(:j_lincoln), 'description', '   '), '23514');
-- a curator states a part with no question asked (the lockstations and the Neues Museum above)
SELECT expect('queue-088 a curator''s "part of" is accepted outright', (SELECT string_agg(DISTINCT v.status, ',') FROM claim_versions v JOIN claims c ON c.id = v.claim_id WHERE c.source_id = 11 AND c.field = 'part_of' AND c.place_id IN (:j_ls1, :j_ls2, :j_ls3, :j_neues)), 'accepted');
-- a series is a whole of member parts and a class object has none (ADR-0225 d25: each is told by
-- its own mark); a candidate is a question asked by its signal, never a suggestion
SELECT expect_error('queue-089 a series question names the signal that asks it', format('INSERT INTO questions (ask, place_id, opener, opened_by) VALUES (%L, %s, %L, 1)', 'series', :j_khach, 'curator'), '23514');
SELECT expect_error('queue-090 nor is a pair answered "series"', format('INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at) VALUES (%L, %s, %s, %L, %L, 1, %L, 1, now(), now())', 'pair', :j_kh1, :j_kh2, 'curator', 'curator', 'series'), '23514');
SELECT expect_error('queue-091 no suggestion is a series candidate', format('INSERT INTO suggestions (task, place_id, asked, judgement, model) VALUES (%L, %s, %L, %L, %L)', 'series', :j_kh1, '{}', 'series', 'fixture-model'), '23514');
-- a kind suggestion names the record it is about
SELECT expect_error('queue-092 a kind suggestion with no record is refused', format('INSERT INTO suggestions (task, place_id, asked, judgement, model) VALUES (%L, %s, %L, %L, %L)', 'kind', :j_arr1, '{}', 'natural-history-museums', 'fixture-model'), '23514');
SELECT expect('queue-093 with its record it is kept', t_try(format('INSERT INTO suggestions (task, place_id, record_id, asked, judgement, model) VALUES (%L, %s, %s, %L, %L, %L)', 'kind', :j_arr1, :j_arr1_rec, '{}', 'natural-history-museums', 'fixture-model')), 'ok');
-- (concepts 5, ADR-0218 d2): a place stated a part of itself is a cycle, asked (Archaeology, fixture item). holds the
-- statement (Wikidata's "part of" toward a place with no parts yet), so a curator accepts it first
BEGIN;
SELECT t_place() AS j_self \gset
SELECT t_record(5, 'Q7200031', :j_self) AS j_self_rec \gset
SELECT t_say(:j_self_rec, 'name', 'A site Wikidata states part of itself (fixture)');
COMMIT;
SELECT t_arrive(:j_self_rec, 'accepted');
SELECT t_say(:j_self_rec, 'part_of', :j_self::text, skey => 'Q7200031$self', rl => 'member') AS j_self_v \gset
SELECT t_answer(:j_self_v, 'accepted');
SELECT expect('queue-094 the self part is no whole and no leaf, and is asked as a cycle', (SELECT has_parts::text FROM places WHERE id = :j_self) || '/' || (SELECT count(*) FROM whole_leaves WHERE whole_id = :j_self) || '/' || (SELECT string_agg(reason, ',') FROM part_cycles WHERE part_id = :j_self) || '/' || (SELECT count(*) FROM queue WHERE ask = 'cycle' AND place_id = :j_self), 'false/0/cycle/1');

-- ---------------------------------------------------------------- a curator's word and what it is held to
-- a curator takes the Giralda out of the Cathedral of Seville's site and says nothing more than the code (fixture
-- reference)
BEGIN;
SELECT t_place() AS j_sevilla \gset
SELECT t_record(1, '7217', :j_sevilla) AS j_sevilla_rec \gset
SELECT t_say(:j_sevilla_rec, 'name', 'Cathedral, Alcazar and Archivo de Indias in Seville');
SELECT t_place() AS j_giralda \gset
SELECT t_say(t_cur(:j_giralda), 'name', 'Giralda');
SELECT t_say(t_cur(:j_giralda), 'part_of', :j_sevilla::text, skey => 'seville', rl => 'member');
COMMIT;
SELECT t_say(t_cur(:j_giralda), 'part_of', :j_sevilla::text, skey => 'seville', rl => 'member', wd => true);
SELECT expect('queue-095 the curator''s withdrawal is logged with its code and no words', t_try(format('INSERT INTO curation_log (actor, user_id, act, place_id, other_place_id, reason_code) VALUES (%L, 1, %L, %s, %s, %L)', 'curator', 'withdrew', :j_giralda, :j_sevilla, 'not-one-place')), 'ok');

-- the Mona Lisa, begun about 1503
SELECT t_say(t_cur_work(:j_mona), 'stood', NULL, NULL, '1503~') AS j_v19 \gset
SELECT expect('queue-096 the Mona Lisa was made from about 1503', (SELECT status FROM claim_versions WHERE id = NULLIF(:'j_v19', '')::int), 'accepted');

-- an official website in a language (the Lincoln Memorial's Spanish page, fixture URL) claim_versions_lang_on_text
-- allows a language on text only, not on a url
SELECT t_say(t_cur(:j_lincoln), 'website', 'https://www.nps.gov/linc/es/', skey => 'es', lng => 'es') AS j_v20 \gset
SELECT expect('queue-097 a website says its language', (SELECT status || '/' || lang FROM claim_versions WHERE id = NULLIF(:'j_v20', '')::int), 'accepted/es');

-- a Wikipedia link is a Wikipedia article wikipedia_url is any https url
SELECT expect_error('queue-098 a Wikipedia link to another site is refused', format('SELECT t_say(%s, %L, %L)', t_cur(:j_lincoln), 'wikipedia_url', 'https://www.nps.gov/linc/'), '23514');

-- Cloud Gate's name as a bare Q id, with an HTML tag and a double space, with a newline the text datatype asks only
-- btrim(value_text) <> '', so each is stored as a name
SELECT expect('queue-099 a name is stored in its tidy form, never an id or markup', (SELECT string_agg(t_try(format('SELECT t_say(%s, %L, %L)', t_cur(:j_lincoln), 'name', n)), ',') FROM unnest(ARRAY['Q7200032', '<b>Cloud  Gate</b>', E'Cloud Gate\n ']) n), '23514,23514,23514');

-- a point off the earth the geometry datatype checks ST_IsValid only, so POINT(200 95) is a location
SELECT expect_error('queue-100 a point off the earth is refused', format('SELECT t_say(%s, %L, %L)', t_cur(:j_lincoln), 'location', 'POINT(200 95)'), '23514');

-- an act is undone once
INSERT INTO curation_log (actor, user_id, act, place_id, reason_code) VALUES ('curator', 1, 'stated', :j_lincoln, 'other') RETURNING id AS j_act \gset
INSERT INTO curation_log (actor, user_id, act, place_id, undoes_id, reason_code) VALUES ('curator', 1, 'undone', :j_lincoln, :j_act, 'other');
-- curation_log has no unique index on undoes_id, so a second undo of the same act is logged
SELECT expect_error('queue-101 a second undo of the same act is refused', format('INSERT INTO curation_log (actor, user_id, act, place_id, undoes_id, reason_code) VALUES (%L, 1, %L, %s, %s, %L)', 'curator', 'undone', :j_lincoln, :j_act, 'other'), '23505');

-- a listing period means the same in every list, so a Wikidata kind may state one beside its run's presence (the
-- Lincoln Memorial in Monuments & memorials)
BEGIN;
SELECT expect('queue-102 Monuments & memorials may state a listing period', t_try(format('SELECT t_say(%s, %L, NULL, 6, %L)', :j_lincoln_rec, 'listed', '1922')), 'ok');
ROLLBACK;

-- a component-item reading names a Wikidata item no catalogue place has yet (a fixture item near Khajuraho's site)
-- suggestions_pair_names_two asks a component_item suggestion for two places, and suggestions has no item column
SELECT expect('queue-103 a component item not in the catalogue is suggested', t_try(format('INSERT INTO suggestions (task, place_id, item, asked, judgement, model) VALUES (%L, %s, %L, %L, %L, %L)', 'component_item', :j_kha, 'Q7200033', '{}', 'component', 'fixture-model')), 'ok');

-- the curator admits the refused gallery quarter (#1367); Art Museums' next run refuses it again, and its admission
-- sweep asks
SELECT t_say(t_cur(:j_refo), 'admission', 'admitted', 2) AS j_refo_pin \gset
SELECT t_run(2) AS j_refo_run \gset
-- the run states its refusal as before, which is no new version: the question names the refusal the run still states
SELECT t_say(:j_refo_rec, 'admission', 'refused', 2, rsn => 'below-the-line');
SELECT max(v.id) AS j_refo_again FROM claim_versions v JOIN claims c ON c.id = v.claim_id
 WHERE c.record_id = :j_refo_rec AND c.field = 'admission' AND v.retracted_at IS NULL \gset
INSERT INTO questions (ask, place_id, record_id, version_id, opener, opened_run_id) VALUES ('admission', :j_refo, :j_refo_rec, :j_refo_again, 'run', :j_refo_run) RETURNING id AS j_refo_q \gset
SELECT expect('queue-104 the run''s disagreement with the curator''s pin is asked', (SELECT count(*)::text FROM queue WHERE ask = 'admission' AND place_id = :j_refo AND record_id = :j_refo_rec), '1');

-- the Temple of Artemis at Ephesus, one column standing in a marsh (ADR-0128)
BEGIN;
SELECT t_place() AS j_artemis \gset
SELECT t_say(t_cur(:j_artemis), 'name', 'Temple of Artemis, Ephesus');
SELECT t_say(t_cur(:j_artemis), 'location', pt(27.3639, 37.9497));
COMMIT;
INSERT INTO questions (ask, place_id, record_id, opener) VALUES ('visitable', :j_artemis, t_cur(:j_artemis), 'pass') RETURNING id AS j_artemis_q \gset
INSERT INTO suggestions (task, place_id, question_id, asked, judgement, model) VALUES ('visitability', :j_artemis, :j_artemis_q, '{}', 'nothing', 'fixture-model');
SELECT expect('queue-105 Jev''s "nothing to see" is put to a curator', (SELECT count(*)::text FROM queue WHERE ask = 'visitable' AND place_id = :j_artemis), '1');

-- an answer names a curator. A Places of worship arrival, then a change to it.
BEGIN;
INSERT INTO users (id, uuid, display_name, role) VALUES (8101, '00000000-0000-4000-8000-000000008101', 'fixture traveller', 'user');
SELECT t_place(8101) AS g_ch \gset
SELECT t_record(4, 'Q8190101', :g_ch) AS g_ch_rec \gset
SELECT t_say(:g_ch_rec, 'name', 'St. Mary''s Church (fixture)');
SELECT expect_error('queue-106 an arrival answered by nobody is refused', format('UPDATE records SET status = %L WHERE id = %s', 'accepted', :g_ch_rec), '23514');
SELECT expect_error('queue-107 an arrival answered in a traveller''s name is refused', format('UPDATE records SET status = %L, decided_by = 8101 WHERE id = %s', 'accepted', :g_ch_rec), '23514');
SELECT t_arrive(:g_ch_rec, 'accepted');
SELECT expect('queue-108 a curator''s answer stands', (SELECT status || '/' || decided_by FROM records WHERE id = :g_ch_rec), 'accepted/1');
SELECT t_say(:g_ch_rec, 'name', 'Church of St. Mary (fixture)') AS g_ch_v \gset
SELECT expect_error('queue-109 a change answered by nobody is refused', format('UPDATE claim_versions SET status = %L WHERE id = %s', 'accepted', :g_ch_v), '23514');
SELECT expect_error('queue-110 a change answered in a traveller''s name is refused', format('UPDATE claim_versions SET status = %L, decided_by = 8101 WHERE id = %s', 'refused', :g_ch_v), '23514');
SELECT t_answer(:g_ch_v, 'accepted');
SELECT expect('queue-111 a curator''s answer to the change stands', (SELECT status || '/' || decided_by FROM claim_versions WHERE id = :g_ch_v), 'accepted/1');
SELECT t_say(t_cur(:g_ch), 'subtitle', 'A parish church (fixture)') AS g_ch_sub \gset
SELECT expect_error('queue-112 a statement in the curators'' name by a traveller is refused', format('INSERT INTO claim_versions (claim_id, value_text, asserted_by) VALUES ((SELECT claim_id FROM claim_versions WHERE id = %s), %L, 8101)', :g_ch_sub, 'A chapel'), '23514');
SELECT expect_error('queue-113 a rank in a traveller''s name is refused', format('UPDATE claims SET rank = %L, ranked_by = 8101, ranked_at = now() WHERE id = (SELECT claim_id FROM claim_versions WHERE id = %s)', 'preferred', :g_ch_v), '23514');
ROLLBACK;

-- Köln-Alteburg's "nothing to see" is asked once; a traveller's report is a proposal of the travellers' reports
BEGIN;
SELECT t_place(8165) AS g_alt \gset
SELECT t_say(t_cur(:g_alt), 'name', 'Köln-Alteburg Roman fleet fort');
INSERT INTO questions (ask, place_id, record_id, opener) VALUES ('visitable', :g_alt, t_cur(:g_alt), 'pass') RETURNING id AS g_alt_q \gset
INSERT INTO suggestions (task, place_id, question_id, asked, judgement, model, asked_at) VALUES ('visitability', :g_alt, :g_alt_q, '{}', 'nothing', 'fixture', now() - interval '2 days');
SELECT expect('queue-114 nothing to see is asked, of the record the model read', (SELECT count(*) FROM queue WHERE ask = 'visitable' AND place_id = :g_alt AND record_id = t_cur(:g_alt))::text, '1');
UPDATE questions SET answer = 'kept', answered_by = 1, answered_at = now(), closed_at = now() WHERE id = :g_alt_q;
SELECT expect_error('queue-115 answered once, it is not asked again whatever a later reading says', format('INSERT INTO questions (ask, place_id, record_id, opener) VALUES (%L, %s, %s, %L)', 'visitable', :g_alt, t_cur(:g_alt), 'pass'), '23505');
SELECT t_place(8166) AS g_rp \gset
SELECT t_cur(:g_rp) AS g_rp_cur \gset
SELECT t_say(:g_rp_cur, 'name', 'A Roman villa (fixture)');
INSERT INTO visits (user_id, place_id) VALUES (2, :g_rp);
INSERT INTO records (source_id, scheme, identifier_id, place_id) SELECT 15, 'tyr', identifier_id, place_id FROM records WHERE id = :g_rp_cur RETURNING id AS g_rep \gset
INSERT INTO claims (record_id, field, statement_key) VALUES (:g_rep, 'visible', '') RETURNING id AS g_rep_c \gset
INSERT INTO claim_versions (claim_id, value_code, asserted_by) VALUES (:g_rep_c, 'nothing', 2) RETURNING id AS g_rep_v \gset
SELECT expect('queue-116 a traveller''s report is a proposal a curator answers', (SELECT status FROM claim_versions WHERE id = :g_rep_v) || '/' || (SELECT string_agg(ask, ',') FROM queue WHERE version_id = :g_rep_v), 'proposed/proposal');
INSERT INTO claims (record_id, field, statement_key) VALUES (:g_rep, 'name', '') RETURNING id AS g_rep_n \gset
SELECT expect_error('queue-117 a traveller reports what there is to see, not a name', format('INSERT INTO claim_versions (claim_id, value_text, asserted_by) VALUES (%s, %L, 2)', :g_rep_n, 'Villa'), '23514');
SELECT expect_error('queue-118 a report names its traveller', format('INSERT INTO claim_versions (claim_id, value_code) VALUES (%s, %L)', :g_rep_c, 'something'), '23514');
ROLLBACK;

-- a Struve Arc station's three candidate items, each with its evidence, asked until answered (#1272)
BEGIN;
SELECT t_place(8177) AS g_st \gset
SELECT t_record(10, '1187-008#1', :g_st) AS g_st_rec \gset
SELECT t_say(:g_st_rec, 'name', 'Tartu Observatory (fixture line)');
INSERT INTO item_candidates (record_id, item, label, item_point, distance_m, name_similarity, exact, basis, register_code, opened_run_id)
SELECT r.id, x.item, x.label, ST_SetSRID(ST_MakePoint(x.lon, x.lat), 4326), x.d, x.sim, x.ex, x.basis, x.code, r.first_seen_run_id
  FROM records r, (VALUES ('Q8190177', 'Tartu Observatory', 26.7200, 58.3787, 12, 0.92, true, 'part_of', 'EST-1'),
                          ('Q8190178', 'Old Observatory hill', 26.7190, 58.3790, 85, 0.71, false, 'near', NULL),
                          ('Q8190179', 'Toomemägi', 26.7180, 58.3800, 240, 0.30, false, 'toponym', NULL)) x(item, label, lon, lat, d, sim, ex, basis, code)
 WHERE r.id = :g_st_rec;
SELECT expect('queue-119 three candidates are asked', (SELECT count(*) FROM queue WHERE ask = 'component_item' AND record_id = :g_st_rec)::text, '3');
UPDATE item_candidates SET answer = 'accepted', answered_by = 1, answered_at = now() WHERE record_id = :g_st_rec AND item = 'Q8190177';
UPDATE item_candidates SET answer = 'refused', answered_by = 1, answered_at = now() WHERE record_id = :g_st_rec AND item = 'Q8190179';
SELECT expect('queue-120 an answered candidate is asked no more', (SELECT count(*) FROM queue WHERE ask = 'component_item' AND record_id = :g_st_rec)::text, '1');
SELECT expect_error('queue-121 a candidate taken back is open again, never answered and taken back at once', format('UPDATE item_candidates SET taken_back_at = now() WHERE record_id = %s AND item = %L', :g_st_rec, 'Q8190177'), '23514');
ROLLBACK;
