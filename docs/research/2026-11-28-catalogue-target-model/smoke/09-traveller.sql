-- smoke/09-traveller.sql: The traveller (model.sql § 10 and § 16): a tick, a trip, a sighting, a walk, an answer, and
-- the readers that count them.
-- It runs under the provider's mirror, before the canon's first release. Its cases that read the canon's releases are
-- in smoke/22-traveller-*.sql.
-- It holds ADR-0046, ADR-0172, ADR-0202, ADR-0207, ADR-0218, ADR-0219, ADR-0224, ADR-0225.
-- Cases traveller-001 to traveller-074, traveller-980.
-- It needs from earlier files:
--   smoke/01-base.sql: the variables :scania, :wv
--   smoke/02-time.sql: the helpers t_visit_ground, t_visit_paint; the variables :liverpool, :visit_u1, :visit_u2,
--     :visit_u3, :visit_u4, :visit_u5, :visit_u6
--   smoke/06-entities-sources.sql: the variables :arc, :cologne
--   smoke/07-statements-values.sql: the variable :bamiyan
--   smoke/08-queue.sql: the variable :j_mona
-- and smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- ---------------------------------------------------------------- the dirty set settles once per transaction, at commit
SELECT calls() AS c0 \gset
BEGIN;
CREATE TEMP TABLE ten AS SELECT t_place() AS id FROM generate_series(1, 10);
SELECT count(*) FROM (SELECT t_say(t_cur(ten.id), 'name', 'fixture ' || ten.id || ' v' || g) FROM ten CROSS JOIN generate_series(1, 5) g ORDER BY ten.id, g) x;
SELECT count(*) FROM (SELECT t_rank(t_cur(id), 'name', 'preferred') FROM ten) x;
SELECT expect('traveller-001 inside the transaction nothing is settled yet', (SELECT count(*) FROM places WHERE name LIKE 'fixture %')::text, '0');
COMMIT;
SELECT expect('traveller-002 one settle for the transaction (50 versions, 10 ranks, 10 places)', (calls() - :c0)::text, '1');
SELECT expect('traveller-003 and its result is right', (SELECT count(*) FROM places p JOIN ten ON ten.id = p.id WHERE p.name LIKE 'fixture % v5')::text, '10');
-- a batch of answers: 20 arrivals answered one by one in one transaction, one settle
BEGIN;
CREATE TEMP TABLE twenty AS SELECT t_place() AS id FROM generate_series(1, 20);
ALTER TABLE twenty ADD COLUMN rec int;
UPDATE twenty SET rec = t_record(4, 'Q' || (900000 + id), id);
SELECT count(t_say(rec, 'admission', 'admitted', 4)) FROM twenty;
-- a place no language names is offered to no reader: each arrival brings its name
SELECT count(t_say(rec, 'name', 'fixture arrival ' || id)) FROM twenty;
COMMIT;
SELECT calls() AS c1 \gset
BEGIN;
SELECT format('SELECT t_arrive(%s, %L);', rec, 'accepted') FROM twenty ORDER BY rec \gexec
COMMIT;
SELECT expect('traveller-004 twenty answers, one settle', (calls() - :c1)::text, '1');
SELECT expect('traveller-005 all twenty offered', (SELECT count(*) FROM memberships m JOIN twenty t ON t.id = m.place_id WHERE m.kind_id = 4 AND m.offered_days @> today_day())::text, '20');
-- a writer that reads back inside its transaction settles early; the commit settles the rest
SELECT calls() AS c2 \gset
BEGIN;
SELECT t_place() AS rb \gset
SELECT t_say(t_cur(:rb), 'name', 'read back');
SELECT settle_now();
SELECT expect('traveller-006 settled inside the transaction on request', (SELECT name FROM places WHERE id = :rb), 'read back');
SELECT t_say(t_cur(:rb), 'name', 'read back, then changed');
COMMIT;
SELECT expect('traveller-007 the later write is settled at commit', (SELECT name FROM places WHERE id = :rb) || ' / ' || (calls() - :c2), 'read back, then changed / 2');

-- ---------------------------------------------------------------- a place's days, its line, and a tick on it
-- a trip fits the days the place stood
BEGIN;
SELECT t_place() AS nelson \gset
SELECT t_record(6, 'Q990000013', :nelson) AS nelson_rec \gset
SELECT t_say(:nelson_rec, 'name', 'Nelson''s Pillar');
SELECT t_say(:nelson_rec, 'location', pt(-6.2603, 53.3498));
SELECT t_say(:nelson_rec, 'stood', NULL, NULL, '1809', '1966-03-08');
COMMIT;
SELECT t_arrive(:nelson_rec, 'accepted');
INSERT INTO visits (user_id, place_id) VALUES (2, :nelson) RETURNING id AS nelson_visit \gset
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:nelson_visit, '1966');
SELECT expect('traveller-008 a trip of 1966 fits Nelson''s Pillar', (SELECT count(*) FROM visit_trips WHERE visit_id = :nelson_visit)::text, '1');
SELECT expect_error('traveller-009 a trip of 1970 does not', format('INSERT INTO visit_trips (visit_id, trip_date) VALUES (%s, %L)', :nelson_visit, '1970'), '23514');
SELECT expect('traveller-010 it is placed in Dublin, and not offered today', (SELECT r.name FROM place_view_regions pr JOIN regions r ON r.id = pr.region_id WHERE pr.place_id = :nelson AND r.world_view_id = :wv) || '/' || offered(:nelson, 6, today_day()), 'Dublin/false');
-- the Buddhas of Bamiyan stood until March 2001; the valley stands
BEGIN;
SELECT t_place() AS buddhas \gset
SELECT t_say(t_cur(:buddhas), 'name', 'Buddhas of Bamiyan');
SELECT t_say(t_cur(:buddhas), 'stood', NULL, NULL, '0507', '2001-03');
SELECT t_say(t_cur(:buddhas), 'part_of', :bamiyan::text, skey => '208', rl => 'feature');
COMMIT;
INSERT INTO visits (user_id, place_id) VALUES (2, :buddhas) RETURNING id AS buddha_visit \gset
INSERT INTO visits (user_id, place_id) VALUES (2, :bamiyan) RETURNING id AS valley_visit \gset
SELECT expect_error('traveller-011 a trip of 2005 to the Buddhas is refused', format('INSERT INTO visit_trips (visit_id, trip_date) VALUES (%s, %L)', :buddha_visit, '2005'), '23514');
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:valley_visit, '2005');
SELECT expect('traveller-012 and to the valley it fits', (SELECT count(*) FROM visit_trips WHERE visit_id = :valley_visit)::text, '1');
-- the Mona Lisa and the copy painted beside it in Leonardo's workshop, each held at its own venue (ADR-0225 d26). The
-- Burghers of Calais' casts are places, one cast group
BEGIN;
SELECT t_place() AS louvre \gset
SELECT t_place() AS prado \gset
SELECT t_say(t_cur(:louvre), 'name', 'Louvre Museum');
SELECT t_say(t_cur(:prado), 'name', 'Museo del Prado');
SELECT t_work() AS gioconda \gset
SELECT t_work() AS gioconda_prado \gset
SELECT t_run(2) AS museum_run \gset
SELECT t_say(t_record(2, 'Q990000014', NULL, :gioconda), 'name', 'Mona Lisa');
SELECT t_say(t_record(2, 'Q990000014', NULL, :gioconda), 'held_at', :louvre::text, NULL, '1797', skey => 'louvre');
SELECT t_say(t_record(2, 'Q990000015', NULL, :gioconda_prado), 'copy_of', :gioconda::text);
SELECT t_say(t_record(2, 'Q990000015', NULL, :gioconda_prado), 'held_at', :prado::text, NULL, '1819', skey => 'prado');
COMMIT;
SELECT count(*) FROM (SELECT t_arrive(r.id, 'accepted') FROM records r WHERE r.source_id = 2 AND r.work_id IN (:gioconda, :gioconda_prado)) x;
SELECT expect('traveller-013 the original knows it has copies; each is held at its venue', (SELECT has_copies::text FROM works WHERE id = :gioconda) || '/' || (SELECT string_agg(p.name, ', ' ORDER BY p.name) FROM work_venues wv JOIN places p ON p.id = wv.place_id WHERE wv.work_id IN (:gioconda, :gioconda_prado)), 'true/Louvre Museum, Museo del Prado');
-- its line from OpenStreetMap is placed by its two ends, in both countries; the line credits OpenStreetMap, and no
-- outline's source is named
BEGIN;
SELECT t_place() AS oresund \gset
SELECT t_record(8, 'Q990000017', :oresund) AS ore_rec \gset
SELECT t_say(:ore_rec, 'name', 'Øresund Bridge');
SELECT t_say(:ore_rec, 'admission', 'admitted', 8);
SELECT t_run(13) AS osm_run \gset
SELECT t_record(13, 'way/1032001', :oresund) AS ore_osm \gset
SELECT t_say(:ore_osm, 'line', 'LINESTRING(12.72 55.585, 12.81 55.575, 12.905 55.565)');
COMMIT;
SELECT t_arrive(:ore_rec, 'accepted');
SELECT t_arrive(:ore_osm, 'accepted');
SELECT expect('traveller-014 placed on both shores by its line, in Denmark and Sweden, with a pin on the deck', (SELECT string_agg(r.name || ':' || pr.cause, ',' ORDER BY r.name) FROM place_view_regions pr JOIN regions r ON r.id = pr.region_id WHERE pr.place_id = :oresund AND r.world_view_id = :wv) || '/' || t_countries(:oresund) || '/' || (SELECT (location IS NOT NULL) || '/' || line_source || '/' || coalesce(extent_source::text, '-') FROM places WHERE id = :oresund), 'Scania:line,Zealand:line/DK,SE/true/13/-');
-- a line is placed by its ends and stated stops, never by its pin, so a region it only crosses holds nothing of it (the
-- Via Salaria's pin). Fixture: a line from Zealand across Scania to Svealand, its pin stated on the Scanian stretch a
-- line counts every leaf holding 1 % of its length (ADR-0207 d1), so the Scanian stretch places it in Scania too; still
-- never by its pin, which adds nothing the line does not
BEGIN;
SELECT t_place() AS crossing \gset
SELECT t_record(8, 'Q990000018', :crossing) AS cross_rec \gset
SELECT t_say(:cross_rec, 'name', 'a fixture road from Zealand across Scania');
SELECT t_say(:cross_rec, 'admission', 'admitted', 8);
SELECT t_say(:cross_rec, 'location', pt(13.8, 55.82));
SELECT t_record(13, 'way/1032002', :crossing) AS cross_osm \gset
SELECT t_say(:cross_osm, 'line', 'LINESTRING(12.3 55.5, 13.4 55.8, 15.2 55.9)');
COMMIT;
SELECT t_arrive(:cross_rec, 'accepted');
SELECT t_arrive(:cross_osm, 'accepted');
SELECT expect('traveller-015 a line is placed by its line and its ends: Zealand, Scania and Svealand, every leaf it crosses',
  t_regions(:crossing) || '/' || (SELECT (line IS NOT NULL)::text FROM places WHERE id = :crossing), 'Scania:line,Svealand:line,Zealand:line/true');
-- a tick on the bridge asks which side; the answer is a region tick
INSERT INTO visits (user_id, place_id) VALUES (2, :oresund) RETURNING id AS ore_visit \gset
-- the region tick names Scania through its key
INSERT INTO visits (user_id, region_key_id) VALUES (2, t_view_key(:scania)) RETURNING id AS scania_visit \gset
INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question, made_by_answer) VALUES (:ore_visit, :scania_visit, 2, 'side', true);
SELECT expect('traveller-016 the side tick is the region tick its answer made', (SELECT question || ':' || made_by_answer FROM visit_answers WHERE visit_id = :ore_visit), 'side:true');
-- one work held at two venues on one day; a dated sighting names its venue
BEGIN;
SELECT t_place() AS bm \gset
SELECT t_place() AS met \gset
SELECT t_place() AS tnm \gset
SELECT t_say(t_cur(:bm), 'name', 'British Museum');
SELECT t_say(t_cur(:met), 'name', 'Metropolitan Museum of Art');
SELECT t_say(t_cur(:tnm), 'name', 'Tokyo National Museum');
SELECT t_work() AS wave \gset
SELECT t_record(2, 'Q990000018', NULL, :wave) AS wave_rec \gset
SELECT t_say(:wave_rec, 'name', 'The Great Wave off Kanagawa');
SELECT t_say(:wave_rec, 'held_at', :bm::text, NULL, '1906', skey => 'bm');
SELECT t_say(:wave_rec, 'held_at', :met::text, NULL, '1929', skey => 'met');
SELECT t_say(:wave_rec, 'held_at', :tnm::text, NULL, '2023-05', '2023-07', skey => 'tnm-loan', rl => 'loan');
COMMIT;
SELECT t_arrive(:wave_rec, 'accepted');
INSERT INTO visits (user_id, work_id) VALUES (2, :wave) RETURNING id AS wave_visit \gset
SELECT expect_error('traveller-017 a sighting of 2022 with no venue is refused: two venues held it', format('INSERT INTO visit_trips (visit_id, trip_date) VALUES (%s, %L)', :wave_visit, '2022'), '23514');
INSERT INTO visit_trips (visit_id, trip_date, at_place_id) VALUES (:wave_visit, '2022', :bm), (:wave_visit, '2024', :met);
SELECT expect('traveller-018 at the British Museum in 2022 and at the Met in 2024 are two trips; Tokyo was a loan', (SELECT count(*) FROM visit_trips WHERE visit_id = :wave_visit) || '/' || (SELECT on_loan FROM work_venues WHERE work_id = :wave AND place_id = :tnm), '2/true');
-- a tower that stands until 2030 is offered until then, read with no job
BEGIN;
SELECT t_place() AS tower \gset
SELECT t_record(7, 'Q990000019', :tower) AS tower_rec \gset
SELECT t_say(:tower_rec, 'name', 'Fixture tower (to be taken down)');
SELECT day_label(today_day() + 1500) AS tower_down, today_day() + 1500 AS tower_last \gset
SELECT t_say(:tower_rec, 'stood', NULL, NULL, '1974', :'tower_down');
SELECT t_say(:tower_rec, 'type', 'observation-tower', 7);
COMMIT;
SELECT t_arrive(:tower_rec, 'accepted');
SELECT expect('traveller-019 offered today and on its last day, not the day after', offered(:tower, 7, today_day()) || '/' || offered(:tower, 7, :tower_last) || '/' || offered(:tower, 7, :tower_last + 1), 'true/true/false');
-- today's name, and every name it was known by for search
BEGIN;
SELECT t_place() AS hippodrome \gset
SELECT t_record(9, 'Q990000020', :hippodrome) AS hip_rec \gset
SELECT t_say(:hip_rec, 'name', 'Hippodrome of Constantinople', NULL, '0330', '1453-05-29', skey => 'hippodrome');
SELECT t_say(:hip_rec, 'name', 'Sultanahmet Square', NULL, '1453-05-30', NULL, skey => 'square');
COMMIT;
SELECT t_arrive(:hip_rec, 'accepted');
SELECT expect('traveller-020 named as it is today, found by its old name', (SELECT name || '/' || (search_text LIKE '%hippodrome%') FROM places WHERE id = :hippodrome), 'Sultanahmet Square/true');
-- a gated source's work waits, its venue too
BEGIN;
SELECT t_work() AS find \gset
SELECT t_place() AS find_museum \gset
SELECT t_say(t_cur(:find_museum), 'name', 'Fixture museum');
SELECT t_run(5) AS arch_run5 \gset
SELECT t_record(5, 'Q990000021', NULL, :find) AS find_rec \gset
SELECT t_say(:find_rec, 'name', 'Fixture find');
SELECT t_say(:find_rec, 'held_at', :find_museum::text, NULL, '1990', skey => 'museum');
COMMIT;
SELECT expect('traveller-021 waiting: no name, no venue', coalesce((SELECT name FROM works WHERE id = :find), '(none)') || '/' || (SELECT count(*) FROM work_venues WHERE work_id = :find) || '/' || (SELECT ask FROM queue WHERE record_id = :find_rec), '(none)/0/arrival');
SELECT t_arrive(:find_rec, 'accepted');
SELECT expect('traveller-022 accepted: named and held', (SELECT name FROM works WHERE id = :find) || '/' || (SELECT count(*) FROM work_venues WHERE work_id = :find), 'Fixture find/1');
-- Siena from the settlement list
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (2, 'Siena', ST_SetSRID(ST_MakePoint(11.3308, 43.3188), 4326), 3000, 'settlement');
SELECT expect('traveller-023 an own point is a visit', (SELECT count(*) FROM visits WHERE own_point_name = 'Siena')::text, '1');
SELECT expect_error('traveller-024 half an own point is refused', format('INSERT INTO visits (user_id, own_point_name) VALUES (2, %L)', 'a beach near Vernazza'), '23514');
-- Piazza Farnese is the eleventh (ADR-0172)
BEGIN;
SELECT t_run(9) AS sq_run \gset
CREATE TEMP TABLE squares AS SELECT s.*, t_place() AS id FROM (VALUES
    ('Piazza Navona', 12.4731, 41.8992, 60), ('Piazza di Spagna', 12.4823, 41.9058, 55), ('Piazza del Popolo', 12.4763, 41.9107, 50),
    ('Saint Peter''s Square', 12.4573, 41.9022, 48), ('Piazza del Campidoglio', 12.4826, 41.8934, 45), ('Piazza Venezia', 12.4823, 41.8960, 40),
    ('Piazza della Rotonda', 12.4768, 41.8989, 35), ('Campo de'' Fiori', 12.4722, 41.8955, 30), ('Piazza della Repubblica', 12.4964, 41.9025, 25),
    ('Piazza Barberini', 12.4886, 41.9036, 20), ('Piazza Farnese', 12.4712, 41.8946, 15), ('Piazza Mattei', 12.4775, 41.8939, 5)) s(nm, lon, lat, editions);
ALTER TABLE squares ADD COLUMN rec int;
UPDATE squares SET rec = t_record(9, 'Q' || (500000 + id), id);
SELECT count(t_say(rec, 'name', nm)), count(t_say(rec, 'location', pt(lon, lat))), count(t_say(rec, 'type', 'square', 9)),
       count(t_say(rec, 'editions', editions::text)) FROM squares;
COMMIT;
BEGIN;
SELECT count(*) FROM (SELECT t_arrive(rec, 'accepted') FROM squares) x;
COMMIT;
-- the run's after-step scores the kind (ADR-0172: the mean of three percentiles), and the commit crowds by it
SELECT t_score_fame(9);
SELECT expect('traveller-025 ten shown; Piazza Farnese and Piazza Mattei crowded out', (SELECT count(*) FILTER (WHERE NOT m.crowded) || '/' || string_agg(s.nm, ', ' ORDER BY s.nm) FILTER (WHERE m.crowded) FROM memberships m JOIN squares s ON s.id = m.place_id WHERE m.kind_id = 9), '10/Piazza Farnese, Piazza Mattei');
-- a kind's exempt types are an input of crowding (kinds_mark): squares exempted, none is crowded; restored, the two are
-- again
UPDATE kinds SET crowd_exempt_types = '{square}' WHERE id = 9;
SELECT t_settle_later() AS settled_later \gset
SELECT expect('traveller-026 exempting squares lifts the crowding', (SELECT count(*) FILTER (WHERE m.crowded)::text FROM memberships m JOIN squares s ON s.id = m.place_id WHERE m.kind_id = 9), '0');
UPDATE kinds SET crowd_exempt_types = '{}' WHERE id = 9;
SELECT t_settle_later() AS settled_later \gset
SELECT expect('traveller-027 the exemption taken back crowds them out again', (SELECT string_agg(s.nm, ', ' ORDER BY s.nm) FROM memberships m JOIN squares s ON s.id = m.place_id WHERE m.kind_id = 9 AND m.crowded), 'Piazza Farnese, Piazza Mattei');
-- an arrival its kind's crowding would keep out is not asked. Two squares arrive from the gated run among the twelve:
-- Piazza di Pietra (editions 3) would be the thirteenth, Piazza Colonna (editions 58) the second. the fame step scores a
-- waiting membership from its own record, and settle counts it at its proposed point against the admitted squares only,
-- so neither moves an admitted square
BEGIN;
SELECT t_place() AS sq_pietra \gset
SELECT t_place() AS sq_colonna \gset
SELECT t_record(9, 'Q' || (500000 + :sq_pietra), :sq_pietra) AS sq_pietra_rec \gset
SELECT t_record(9, 'Q' || (500000 + :sq_colonna), :sq_colonna) AS sq_colonna_rec \gset
SELECT t_say(:sq_pietra_rec, 'name', 'Piazza di Pietra'), t_say(:sq_pietra_rec, 'location', pt(12.4797, 41.8999)),
       t_say(:sq_pietra_rec, 'type', 'square', 9), t_say(:sq_pietra_rec, 'editions', '3');
SELECT t_say(:sq_colonna_rec, 'name', 'Piazza Colonna'), t_say(:sq_colonna_rec, 'location', pt(12.4801, 41.9010)),
       t_say(:sq_colonna_rec, 'type', 'square', 9), t_say(:sq_colonna_rec, 'editions', '58');
COMMIT;
SELECT t_score_fame(9);
SELECT expect('traveller-028 the thirteenth arrival is not asked; the better-known one is, and no admitted square moves',
  -- an arrival's place has no name of its own until it is accepted: named here by its fixture id
  (SELECT string_agg(CASE q.place_id WHEN :sq_colonna THEN 'Piazza Colonna' ELSE 'Piazza di Pietra' END, ', ') FROM queue q WHERE q.ask = 'arrival' AND q.place_id IN (:sq_pietra, :sq_colonna))
  || '/' || (SELECT string_agg(s.nm, ', ' ORDER BY s.nm) FROM memberships m JOIN squares s ON s.id = m.place_id WHERE m.kind_id = 9 AND m.crowded)
  || '/' || (SELECT m.state || ':' || m.crowded FROM memberships m WHERE m.place_id = :sq_pietra AND m.kind_id = 9),
  'Piazza Colonna/Piazza Farnese, Piazza Mattei/waiting:true');
-- accepted, Piazza Colonna is admitted and shown; it now outranks Piazza Barberini, which is crowded out in turn
SELECT t_arrive(:sq_colonna_rec, 'accepted');
SELECT expect('traveller-029 the admitted arrival counts against the others: Barberini is the eleventh now',
  (SELECT string_agg(p.name, ', ' ORDER BY p.name) FROM memberships m JOIN places p ON p.id = m.place_id WHERE m.kind_id = 9 AND m.crowded AND m.state = 'admitted'),
  'Piazza Barberini, Piazza Farnese, Piazza Mattei');
-- a second settle of unchanged inputs writes no place and no membership
SELECT string_agg(xmin::text, ',' ORDER BY id) AS px FROM places WHERE id IN (:cologne, :liverpool, :arc, :oresund, :hippodrome) \gset
SELECT string_agg(xmin::text, ',' ORDER BY place_id, kind_id) AS mx FROM memberships WHERE place_id IN (:cologne, :liverpool, :arc, :oresund, :hippodrome) \gset
SELECT mark_places(ARRAY[:cologne, :liverpool, :arc, :oresund, :hippodrome]);
SELECT expect('traveller-030 a second settle writes nothing', (SELECT string_agg(xmin::text, ',' ORDER BY id) FROM places WHERE id IN (:cologne, :liverpool, :arc, :oresund, :hippodrome)) || '|' || (SELECT string_agg(xmin::text, ',' ORDER BY place_id, kind_id) FROM memberships WHERE place_id IN (:cologne, :liverpool, :arc, :oresund, :hippodrome)), :'px' || '|' || :'mx');

-- ---------------------------------------------------------------- the visits as a reader counts them
-- a traveller ticked both the Trevi Fountain and its duplicate; a second ticked the duplicate only
BEGIN;
SELECT t_place() AS r_trevi \gset
SELECT t_place() AS r_trevi_dup \gset
SELECT t_say(t_cur(:r_trevi), 'name', 'Trevi Fountain');
SELECT t_say(t_cur(:r_trevi_dup), 'name', 'Fontana di Trevi (duplicate)');
COMMIT;
INSERT INTO visits (user_id, place_id) VALUES (2, :r_trevi), (2, :r_trevi_dup), (3, :r_trevi_dup);
BEGIN;
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', :r_trevi, :r_trevi_dup, 'similar', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS r_trevi_pair \gset
WITH m AS (UPDATE identifiers SET place_id = :r_trevi WHERE place_id = :r_trevi_dup RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) SELECT id, :r_trevi_dup, :r_trevi, 'merge', :r_trevi_pair, 1 FROM m;
UPDATE places SET merged_into_id = :r_trevi WHERE id = :r_trevi_dup;
COMMIT;
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('traveller-031 the first traveller''s two ticks read as one, on the survivor; the second''s is on the survivor too', (SELECT string_agg(user_id || ':' || n || ':' || ok, ',' ORDER BY user_id) FROM (SELECT user_id, count(*) AS n, bool_and(place_id = :r_trevi) AS ok FROM live_visits WHERE place_id IN (:r_trevi, :r_trevi_dup) GROUP BY user_id) x), '2:1:true,3:1:true');
SELECT expect('traveller-032 no visit row moved, so an undo of the merge has none to move back', (SELECT count(*) FROM visits WHERE place_id = :r_trevi_dup)::text, '2');

-- a work's readers readers is scope place, so a work's readers are refused
SELECT t_say(t_cur_work(:j_mona), 'readers', '1200000') AS j_v21 \gset
SELECT expect('traveller-033 the Mona Lisa''s readers', (SELECT status FROM claim_versions WHERE id = NULLIF(:'j_v21', '')::int), 'accepted');

-- ---------------------------------------------------------------- one way to name a region (-10)
-- a traveller's tick and a curator's scope name Rome's canon region the same way, through its one key
INSERT INTO visits (user_id, region_key_id) VALUES (:visit_u1, t_canon_key('mirror:ITA.1_1')) RETURNING id AS visit_rome_tick \gset
INSERT INTO curator_assignments (user_id, scope_type, region_key_id) VALUES (1, 'region', t_canon_key('mirror:ITA.1_1')) RETURNING id AS visit_rome_scope \gset
SELECT expect('traveller-034 a tick and a curator''s scope name Rome''s canon region through one key, and the tick counts Rome',
  (SELECT (v.region_key_id = a.region_key_id)::text FROM visits v, curator_assignments a WHERE v.id = :visit_rome_tick AND a.id = :visit_rome_scope)
  || '/' || t_visit_ground(:visit_u1, :visit_rome_tick), 'true/Rome:counted');
DELETE FROM curator_assignments WHERE id = :visit_rome_scope;
-- a view's region a scope names is not deleted under it: the scope is moved first
INSERT INTO world_views (name) VALUES ('Tasting view (fixture)') RETURNING id AS visit_wv \gset
-- drawn as a member's cut
SELECT w_draw(:visit_wv, 'Greater London (drawn)', box(-0.50, 51.29, 0.32, 51.69)) AS visit_london_drawn \gset
SELECT w_draw(:visit_wv, 'Great Belt shores (drawn)', box(10.6, 55.15, 11.4, 55.6)) AS visit_belt \gset
SELECT refresh_world_view_ground(ARRAY[:visit_wv]);
INSERT INTO curator_assignments (user_id, scope_type, region_key_id) VALUES (1, 'region', t_view_key(:visit_london_drawn)) RETURNING id AS visit_scope \gset
SELECT expect_error('traveller-035 a region a curator''s scope names through its key is not deleted while it does', format('DELETE FROM regions WHERE id = %s', :visit_london_drawn), '23503');
DELETE FROM curator_assignments WHERE id = :visit_scope;

-- ---------------------------------------------------------------- a sighting is held to its venue's opening on its day
-- the Pergamon Altar: in the Hermitage from 1945 to 1958 (no pin here), in the Pergamon Museum since 1959; the museum
-- closed from 23 October 2023 until 2027
BEGIN;
SELECT t_wd_place(8200001, 'Pergamon Museum', 13.3966, 52.5212) AS visit_pmus \gset
SELECT t_wd_place(8200002, 'State Hermitage Museum') AS visit_hermitage \gset
SELECT t_work() AS visit_altar \gset
SELECT t_record(12, 'Q8200003', NULL, :visit_altar) AS visit_altar_rec \gset
SELECT t_say(:visit_altar_rec, 'name', 'Pergamon Altar');
SELECT t_say(:visit_altar_rec, 'held_at', :visit_hermitage::text, NULL, '1945', '1958', skey => 'hermitage');
SELECT t_say(:visit_altar_rec, 'held_at', :visit_pmus::text, NULL, '1959', skey => 'pergamon');
COMMIT;
SELECT t_say(t_cur(:visit_pmus), 'closure', NULL, NULL, '2023-10-23', '2027', skey => '1') AS visit_pmus_closure \gset
SELECT t_answer(:visit_pmus_closure, 'accepted');
INSERT INTO visits (user_id, work_id) VALUES (:visit_u1, :visit_altar) RETURNING id AS visit_altar_visit \gset
SELECT expect_error('traveller-036 the Pergamon Altar seen in 2025 with no venue named is refused: the one venue that held it was closed all year',
  format('INSERT INTO visit_trips (visit_id, trip_date) VALUES (%s, %L)', :visit_altar_visit, '2025'), '23514');
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:visit_altar_visit, '1950') RETURNING id AS visit_altar_1950 \gset
SELECT expect('traveller-037 seen in 1950 with no venue named: the trip records the Hermitage, where it was then',
  (SELECT (at_place_id = :visit_hermitage)::text FROM visit_trips WHERE id = :visit_altar_1950), 'true');

-- ---------------------------------------------------------------- every venue with a sighting counts
-- the Great Wave off Kanagawa: impressions at the British Museum (since 1906) and the Met (since 1929)
BEGIN;
SELECT t_wd_place(8200004, 'British Museum', -0.1270, 51.5194) AS visit_bm \gset
SELECT t_wd_place(8200005, 'Metropolitan Museum of Art', -73.9632, 40.7794) AS visit_met \gset
SELECT t_work() AS visit_wave \gset
SELECT t_record(12, 'Q8200006', NULL, :visit_wave) AS visit_wave_rec \gset
SELECT t_say(:visit_wave_rec, 'name', 'The Great Wave off Kanagawa');
SELECT t_say(:visit_wave_rec, 'held_at', :visit_bm::text, NULL, '1906', skey => 'bm');
SELECT t_say(:visit_wave_rec, 'held_at', :visit_met::text, NULL, '1929', skey => 'met');
COMMIT;
INSERT INTO visits (user_id, work_id) VALUES (:visit_u1, :visit_wave) RETURNING id AS visit_wave_visit \gset
INSERT INTO visit_trips (visit_id, trip_date, at_place_id) VALUES (:visit_wave_visit, '2022', :visit_bm), (:visit_wave_visit, '2024', :visit_met);
SELECT expect('traveller-038 seen at the British Museum in 2022 and at the Met in 2024: each trip counts its venue''s leaf',
  t_visit_ground(:visit_u1, :visit_wave_visit), 'London:counted,Rest of the world (fixture):counted');
INSERT INTO visits (user_id, work_id) VALUES (:visit_u6, :visit_wave) RETURNING id AS visit_wave_undated \gset
SELECT expect('traveller-039 an undated sighting naming no venue, of a work two venues hold, counts nothing and is asked where',
  t_visit_ground(:visit_u6, :visit_wave_undated) || '/' || (SELECT count(*) FROM visit_ground(:visit_u6) WHERE visit_id = :visit_wave_undated AND state = 'asked'), '-:asked/1');

-- ---------------------------------------------------------------- the twins' ticks read together (ADR-0046 d5, ADR-0202 d5)
-- the Trevi Fountain and its duplicate, each ticked with a trip, a note and a rating before the two were merged
BEGIN;
SELECT t_wd_place(8200010, 'Trevi Fountain', 12.4833, 41.9009) AS visit_trevi \gset
SELECT t_wd_place(8200011, 'Fontana di Trevi (duplicate)', 12.4833, 41.9009) AS visit_trevi_dup \gset
COMMIT;
INSERT INTO visits (user_id, place_id, notes, rating) VALUES (:visit_u1, :visit_trevi, 'threw a coin', 5) RETURNING id AS visit_tv1 \gset
INSERT INTO visits (user_id, place_id, notes, rating) VALUES (:visit_u1, :visit_trevi_dup, 'at night, without the crowds', 3) RETURNING id AS visit_tv2 \gset
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:visit_tv1, '2015-05'), (:visit_tv2, '2019-09');
BEGIN;
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', :visit_trevi, :visit_trevi_dup, 'similar', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS visit_trevi_pair \gset
WITH m AS (UPDATE identifiers SET place_id = :visit_trevi WHERE place_id = :visit_trevi_dup RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) SELECT id, :visit_trevi_dup, :visit_trevi, 'merge', :visit_trevi_pair, 1 FROM m;
UPDATE places SET merged_into_id = :visit_trevi WHERE id = :visit_trevi_dup;
COMMIT;
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('traveller-040 the twins'' two ticks read as one visit: both trips, both notes, and the rating given with the later trip (ADR-0046 d5)',
  (SELECT string_agg(cardinality(lv.visit_ids) || '/' || (SELECT count(*) FROM visit_trips t WHERE t.visit_id = ANY (lv.visit_ids))
                     || '/' || replace(lv.notes, E'\n\n', ' | ') || '/' || lv.rating || '/' || (lv.id = :visit_tv1), ';')
     FROM live_visits lv WHERE lv.user_id = :visit_u1 AND lv.place_id = :visit_trevi),
  '2/2/threw a coin | at night, without the crowds/3/true');

-- ---------------------------------------------------------------- walks (#1948, to)
-- the Camino Francés, its last section from Sarria to Santiago (a fixture line through Portomarín, Palas de Rei and
-- Arzúa, about 95 km), and an inscribed stretch from Palas de Rei to Arzúa lying on it. A walk is taken only on a trail
-- a kind whose point is the journey offers, or on its stages (#1948): the trails' kind is planned, so the Camino is
-- offered in a fixture kind of verb walked, kind 4300, which stays, as kind 82 does (other blocks walk on it too)
INSERT INTO kinds (id, name, slug, verb) VALUES (4300, 'Long-distance trails (fixture)', 'long-distance-trails-fixture', 'walked');
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 4300);
BEGIN;
SELECT t_wd_place(8200020, 'Camino Francés') AS visit_camino \gset
SELECT t_say(t_cur(:visit_camino), 'admission', 'admitted', 4300);
SELECT t_wd_place(8200021, 'Camino Francés: Sarria to Santiago de Compostela') AS visit_sarria \gset
SELECT t_wd_place(8200022, 'Camino Francés: Palas de Rei to Arzúa (stretch)') AS visit_stretch \gset
SELECT t_say(t_cur(:visit_sarria), 'part_of', :visit_camino::text, rl => 'section', skey => 'camino');
SELECT t_say(t_cur(:visit_sarria), 'line', 'LINESTRING(-7.4157 42.7806, -7.6158 42.8076, -7.8687 42.8737, -8.1633 42.9266, -8.5448 42.8806)');
SELECT t_say(t_cur(:visit_stretch), 'line', 'LINESTRING(-7.8687 42.8737, -8.1633 42.9266)');
COMMIT;
-- a section's length is the one its source states, the line a drawing for the map; the Sarria stage is 115 km by its
-- waymarks, while the fixture line measures about 95
SELECT t_say(t_record(12, 'Q8190132', :visit_sarria), 'length_km', '115');
INSERT INTO visits (user_id, place_id) VALUES (:visit_u1, :visit_sarria) RETURNING id AS visit_walk_visit \gset
INSERT INTO visit_walks (visit_id, user_id, km, from_km, to_km) VALUES (:visit_walk_visit, :visit_u1, 30, 0, 30), (:visit_walk_visit, :visit_u1, 30, 20, 50);
SELECT expect('traveller-041 walks from km 0 to 30 and from 20 to 50 are 50 km of the section walked, not 60, and not all of it; no stretch covered',
  (SELECT walked_km || '/' || walked_full FROM walk_progress(:visit_u1, :visit_camino)) || '/' || (SELECT count(*) FROM walked_stretches(:visit_u1)), '50.0/false/0');
SELECT expect_error('traveller-042 a walk to km 300 of a section stated as 115 km is refused', format('INSERT INTO visit_walks (visit_id, user_id, km, from_km, to_km) VALUES (%s, %s, 300, 0, 300)', :visit_walk_visit, :visit_u1), '23514');
INSERT INTO visit_walks (visit_id, user_id, km) VALUES (:visit_walk_visit, :visit_u1, 500);
SELECT expect('traveller-043 kilometres with no points are capped at the section''s length', (SELECT (walked_km = length_km AND NOT walked_full)::text FROM walk_progress(:visit_u1, :visit_camino)), 'true');
INSERT INTO visit_walks (visit_id, user_id, walked_all) VALUES (:visit_walk_visit, :visit_u1, true);
SELECT expect('traveller-044 walked it all: the section is walked in full, and the stretch from Palas de Rei to Arzúa on it is covered',
  (SELECT walked_full::text FROM walk_progress(:visit_u1, :visit_camino)) || '/' || (SELECT string_agg(p.name, ',') FROM walked_stretches(:visit_u1) w JOIN places p ON p.id = w.stretch_id),
  'true/Camino Francés: Palas de Rei to Arzúa (stretch)');
-- the stated length caps a walk, never the drawn line
BEGIN;
INSERT INTO visit_walks (visit_id, user_id, km, from_km, to_km) VALUES (:visit_walk_visit, :visit_u1, 10, 100, 110);
SELECT expect('traveller-045 the section''s stated 115 km caps a walk, not its drawn line of about 95: a walk from km 100 to 110 fits',
  section_length_km(:visit_sarria) || '/' || (SELECT count(*) FROM visit_walks WHERE visit_id = :visit_walk_visit AND to_km = 110), '115.0/1');
ROLLBACK;

-- ---------------------------------------------------------------- an own point given as where lies in the region (#1171)
INSERT INTO visits (user_id, region_key_id) VALUES (:visit_u3, t_canon_key('mirror:ITA.x-toscana')) RETURNING id AS visit_tuscany \gset
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (:visit_u3, 'Perugia', ST_SetSRID(ST_MakePoint(12.3888, 43.1107), 4326), 200, 'settlement') RETURNING id AS visit_perugia \gset
SELECT expect_error('traveller-046 Perugia, in Umbria, is refused as where in Tuscany the traveller was',
  format('INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question) VALUES (%s, %s, %s, %L)', :visit_tuscany, :visit_perugia, :visit_u3, 'where'), '23514');
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (:visit_u3, 'Montepulciano', ST_SetSRID(ST_MakePoint(11.7865, 43.0927), 4326), 200, 'settlement') RETURNING id AS visit_montepulciano \gset
INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question) VALUES (:visit_tuscany, :visit_montepulciano, :visit_u3, 'where');
SELECT expect('traveller-047 Montepulciano is where in Tuscany: the answer stands, and the point counts Tuscany',
  (SELECT count(*) FROM visit_answers WHERE visit_id = :visit_tuscany) || '/' || t_visit_ground(:visit_u3, :visit_montepulciano), '1/Toscana:counted');

-- ---------------------------------------------------------------- an undated event asks where, and counts nothing meanwhile (ADR-0225 d45)
-- Burning Man: held at Baker Beach, San Francisco, from 1986 to 1989, in the Black Rock Desert since 1990
BEGIN;
SELECT t_wd_place(8200030, 'Baker Beach', -122.4836, 37.7936) AS visit_baker \gset
SELECT t_wd_place(8200031, 'Black Rock Desert', -119.2065, 40.7864) AS visit_brd \gset
SELECT t_wd_place(8200032, 'Burning Man') AS visit_burning \gset
-- where an event is held is a source's statement here; a curator may also state it
SELECT t_record(12, 'Q8190130', :visit_burning) AS visit_burning_rec \gset
SELECT t_say(:visit_burning_rec, 'held_at', :visit_baker::text, NULL, '1986', '1989', skey => 'baker-beach');
SELECT t_say(:visit_burning_rec, 'held_at', :visit_brd::text, NULL, '1990', skey => 'black-rock');
COMMIT;
INSERT INTO visits (user_id, place_id) VALUES (:visit_u1, :visit_burning) RETURNING id AS visit_burning_visit \gset
SELECT expect('traveller-048 Burning Man ticked with no date asks where it was attended, and counts nothing meanwhile',
  t_visit_ground(:visit_u1, :visit_burning_visit) || '/' || (SELECT count(*) FROM visit_ground(:visit_u1) WHERE visit_id = :visit_burning_visit AND state = 'asked'), '-:asked/1');
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:visit_burning_visit, '2023-08');
SELECT expect('traveller-049 attended in August 2023, when it was held in the Black Rock Desert: counted there, and asked nothing',
  t_visit_ground(:visit_u1, :visit_burning_visit) || '/' || (SELECT count(*) FROM visit_ground(:visit_u1) WHERE visit_id = :visit_burning_visit AND state = 'asked'), 'Rest of the world (fixture):counted/0');

-- ---------------------------------------------------------------- no tick on a place no reader sees
BEGIN;
SELECT t_place() AS visit_arrival \gset
SELECT t_record(4, 'Q8200040', :visit_arrival) AS visit_arrival_rec \gset
SELECT t_say(:visit_arrival_rec, 'name', 'Fixture chapel, an arrival waiting for a curator');
COMMIT;
SELECT expect_error('traveller-050 a waiting arrival, which no reader sees, takes no tick', format('INSERT INTO visits (user_id, place_id) VALUES (%s, %s)', :visit_u1, :visit_arrival), '23514');
SELECT t_arrive(:visit_arrival_rec, 'accepted');
INSERT INTO visits (user_id, place_id) VALUES (:visit_u1, :visit_arrival) RETURNING id AS visit_arrival_visit \gset
SELECT expect('traveller-051 accepted, it takes the tick', (SELECT count(*) FROM visits WHERE id = :visit_arrival_visit)::text, '1');

-- ---------------------------------------------------------------- a tick over several leaves paints the region they share
INSERT INTO visits (user_id, region_key_id) VALUES (:visit_u4, t_view_key(:visit_belt)) RETURNING id AS visit_belt_tick \gset
SELECT expect('traveller-052 a tick on a region drawn over both shores of the Great Belt counts neither leaf, and paints Denmark, the region they share, lighter (ADR-0224 d4)',
  t_visit_ground(:visit_u4, :visit_belt_tick) || '/' || t_visit_paint(:visit_u4), 'Jutland:several,Zealand:several/Denmark:lighter');
-- a dish tasted paints nothing by itself, though its item carries a pin: the product asks where (kinds.tick_paints)
INSERT INTO kinds (id, name, slug, verb, tick_paints, live) VALUES (82, 'Dishes (tasting fixture)', 'dishes-tasting-fixture', 'tasted', false, false);
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 82);
BEGIN;
SELECT t_wd_place(8200041, 'Smørrebrød', 12.5683, 55.6761) AS visit_smorrebrod \gset
SELECT t_say(t_cur(:visit_smorrebrod), 'admission', 'admitted', 82);
COMMIT;
INSERT INTO visits (user_id, place_id) VALUES (:visit_u4, :visit_smorrebrod) RETURNING id AS visit_smor_visit \gset
SELECT expect('traveller-053 smørrebrød, tasted, paints nothing and asks where, though its item has a pin in Copenhagen (ADR-0224 d6)',
  t_visit_ground(:visit_u4, :visit_smor_visit) || '/' || t_visit_paint(:visit_u4), '-:asked/Denmark:lighter');

-- ---------------------------------------------------------------- a tick on a place handed over to a work is a sighting of it (#2278)
-- the Perseus with the Head of Medusa, ticked as a place of Public art, then handed over as a work held in the Loggia
-- dei Lanzi since 1554
BEGIN;
SELECT t_place() AS visit_perseus \gset
SELECT t_record(3, 'Q8200050', :visit_perseus) AS visit_perseus_rec \gset
SELECT t_say(:visit_perseus_rec, 'name', 'Perseus with the Head of Medusa');
SELECT t_say(:visit_perseus_rec, 'location', pt(11.2556, 43.7692));
SELECT t_wd_place(8200051, 'Loggia dei Lanzi', 11.2556, 43.7692) AS visit_loggia \gset
SELECT t_work() AS visit_perseus_w \gset
SELECT t_say(t_record(12, 'Q8190131', NULL, :visit_perseus_w), 'held_at', :visit_loggia::text, NULL, '1554', skey => 'loggia'); -- a source's statement
COMMIT;
SELECT t_arrive(:visit_perseus_rec, 'accepted');
INSERT INTO visits (user_id, place_id) VALUES (:visit_u4, :visit_perseus) RETURNING id AS visit_perseus_visit \gset
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:visit_perseus_visit, '2018-04');
INSERT INTO identifier_moves (identifier_id, from_place_id, to_work_id, cause, moved_by)
SELECT identifier_id, :visit_perseus, :visit_perseus_w, 'hand_over', 1 FROM records WHERE id = :visit_perseus_rec;
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('traveller-054 the tick on the Perseus, handed over, reads as a sighting of the work, at the Loggia dei Lanzi in 2018, counting the Loggia''s leaf: a day no release states closes nothing',
  (SELECT (place_id IS NULL AND work_id = :visit_perseus_w)::text FROM live_visits WHERE id = :visit_perseus_visit)
  || '/' || (SELECT string_agg(DISTINCT g.state || ':' || (g.place_id = :visit_loggia) || ':' || (g.region_id = pc.region_id), ',')
               FROM visit_ground(:visit_u4) g JOIN place_canon pc ON pc.place_id = :visit_loggia AND pc.release_id = current_release()
              WHERE g.visit_id = :visit_perseus_visit),
  'true/counted:true:true');

-- ---------------------------------------------------------------- a separation's "which" answer is a visit answer (one table)
BEGIN;
SELECT t_wd_place(8200060, 'Mont-Saint-Michel') AS visit_msm \gset
SELECT t_wd_place(8200061, 'Mont-Saint-Michel Abbey') AS visit_msm_abbey \gset
COMMIT;
INSERT INTO visits (user_id, place_id) VALUES (:visit_u1, :visit_msm) RETURNING id AS visit_msm_visit \gset
INSERT INTO visit_answers (visit_id, user_id, question, other_place_id, choice) VALUES (:visit_msm_visit, :visit_u1, 'which', :visit_msm_abbey, 'separated');
SELECT expect('traveller-055 "which of the two did you visit" is answered in visit_answers, and the separate table is gone',
  (SELECT question || ':' || choice FROM visit_answers WHERE visit_id = :visit_msm_visit) || '/' || coalesce(to_regclass('separated_visit_answers')::text, 'gone'), 'which:separated/gone');
SELECT expect_error('traveller-056 "both" names the tick the answer made', format('INSERT INTO visit_answers (visit_id, user_id, question, other_place_id, choice) VALUES (%s, %s, %L, %s, %L)', :visit_msm_visit, :visit_u1, 'which', :visit_msm_abbey, 'both'), '23514');

-- ---------------------------------------------------------------- a class object is "I saw one" (ADR-0218 d9, #2581, #2248)
-- the khachkar and the nuraghe are classes; Su Nuraxi is one nuraghe; Noratus, its field of khachkars, is one of them
-- (the maintainer's own case, ADR-0218 d9); a museum holding one khachkar is where one can be seen (seen_here)
BEGIN;
SELECT t_wd_place(8200070, 'Khachkar') AS visit_khachkar \gset
SELECT t_wd_place(8200071, 'Nuraghe') AS visit_nuraghe \gset
SELECT t_say(t_record(12, 'Q8200070', :visit_khachkar), 'is_class');
SELECT t_say(t_record(12, 'Q8200071', :visit_nuraghe), 'is_class');
SELECT t_wd_place(8200072, 'Su Nuraxi di Barumini', 8.9906, 39.7065) AS visit_nuraxi \gset
SELECT t_say(t_record(12, 'Q8200072', :visit_nuraxi), 'part_of', :visit_nuraghe::text, rl => 'member', skey => 'nuraghe') AS visit_nx_member \gset
SELECT t_wd_place(8200073, 'Noratus cemetery') AS visit_noratus \gset
SELECT t_say(t_record(12, 'Q8200073', :visit_noratus), 'part_of', :visit_khachkar::text, rl => 'member', skey => 'khachkar') AS visit_no_member \gset
SELECT t_wd_place(8200074, 'a museum holding one khachkar (fixture)') AS visit_khmuseum \gset
SELECT t_say(t_record(12, 'Q8200074', :visit_khmuseum), 'part_of', :visit_khachkar::text, rl => 'seen_here', skey => 'khachkar') AS visit_km_seen \gset
COMMIT;
-- a part is asked before it is shown: a curator accepts the statements
SELECT t_answer(:visit_nx_member, 'accepted'), t_answer(:visit_no_member, 'accepted'), t_answer(:visit_km_seen, 'accepted');
INSERT INTO visits (user_id, place_id) VALUES (:visit_u5, :visit_khachkar) RETURNING id AS visit_kh_tick \gset
INSERT INTO visits (user_id, place_id) VALUES (:visit_u5, :visit_nuraxi) RETURNING id AS visit_nx_tick \gset
INSERT INTO visits (user_id, place_id) VALUES (:visit_u6, :visit_noratus) RETURNING id AS visit_no_tick \gset
INSERT INTO visits (user_id, place_id) VALUES (:visit_u6, :visit_khmuseum) RETURNING id AS visit_km_tick \gset
SELECT expect('traveller-057 a tick on the khachkar, a class, paints nothing and asks where; Su Nuraxi counts its own leaf',
  t_visit_ground(:visit_u5, :visit_kh_tick) || '/' || t_visit_ground(:visit_u5, :visit_nx_tick), '-:asked/Rest of the world (fixture):counted');
SELECT expect('traveller-058 the khachkar''s tick is "I saw one" as it stands, where not said yet, and Su Nuraxi, one nuraghe, ticks the nuraghe there; Noratus, one of the khachkars, ticks the khachkar there, and a museum where one can be seen ticks no class',
  (SELECT string_agg(p.name || ':' || coalesce(o.name, 'where not said'), ',' ORDER BY p.name) FROM class_sightings(:visit_u5) cs JOIN places p ON p.id = cs.class_id LEFT JOIN places o ON o.id = cs.where_place_id)
  || '/' || (SELECT string_agg(p.name || ':' || o.name, ',') FROM class_sightings(:visit_u6) cs JOIN places p ON p.id = cs.class_id JOIN places o ON o.id = cs.where_place_id),
  'Khachkar:where not said,Nuraghe:Su Nuraxi di Barumini/Khachkar:Noratus cemetery');

-- ---------------------------------------------------------------- two ticks landing on one region keep both notes; every move writes its row
-- the second traveller ticked London (the canon's leaf) and Greater London (drawn in the view); the view goes
INSERT INTO visits (user_id, region_key_id, notes) VALUES (:visit_u2, t_canon_key('mirror:GBR.1_1'), 'Camden Market') RETURNING id AS visit_london_tick \gset
INSERT INTO visits (user_id, region_key_id, notes) VALUES (:visit_u2, t_view_key(:visit_london_drawn), 'the British Museum, 2022') RETURNING id AS visit_bloom_tick \gset
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:visit_bloom_tick, '2022-04');
SELECT coalesce(max(id), 0) AS visit_m0 FROM traveller_marks \gset
BEGIN;
SELECT expect('traveller-059 the view''s ticks move: the Great Belt shores to Denmark, lighter; Greater London to London, counted',
  (SELECT string_agg(f.name || '>' || coalesce(t.name, 'nowhere') || ':' || coalesce(m.counted::text, '-'), ', ' ORDER BY f.name)
     FROM move_view_ticks(:visit_wv) m JOIN regions f ON f.id = m.from_region LEFT JOIN canon_region_releases t ON t.region_id = m.to_canon_region AND t.release_id = current_release()),
  'Great Belt shores (drawn)>Denmark:false, Greater London (drawn)>London:true');
DELETE FROM world_views WHERE id = :visit_wv;
COMMIT;
-- the move is one rare event for the traveller whatever number of its statements moved their ticks (the change rows,
-- the key, the fold): marked, and derived once by the background pass
SELECT ((SELECT count(*) FROM traveller_marks m WHERE m.user_id = :visit_u2 AND m.id > :visit_m0) > 0)::text AS visit_marked,
       (SELECT count(*) FROM traveller_ticks t WHERE t.user_id = :visit_u2 AND :visit_bloom_tick = ANY (t.visit_ids)) AS visit_stale \gset
SELECT (t_settle_travellers(100000) >= 1)::text AS visit_settled \gset
SELECT expect('traveller-980 the view''s deletion marks the second traveller, deriving nothing at its statements (the stored ticks still name the folded tick), and the background pass derives them once, after every tick of theirs moved, in step',
  :'visit_marked' || '/' || :visit_stale || '/' || :'visit_settled'
  || '/' || traveller_marked(:visit_u2) || '/' || (SELECT count(*) FROM traveller_drift(:visit_u2)),
  'true/1/true/false/0');
SELECT expect('traveller-060 London and Greater London are one visit now: both notes, the trip, and the counted move''s change row (ADR-0219 d6)',
  (SELECT count(*) FROM visits WHERE user_id = :visit_u2) || '/' || (SELECT replace(notes, E'\n\n', ' | ') FROM visits WHERE id = :visit_london_tick)
  || '/' || (SELECT count(*) FROM visit_trips WHERE visit_id = :visit_london_tick)
  || '/' || (SELECT count(*) FROM region_changes WHERE region_name = 'Greater London (drawn)' AND act = 'view_deleted' AND successor_canon_region_id = crid('mirror:GBR.1_1')),
  '1/Camden Market | the British Museum, 2022/1/1');

-- leave no traveller behind: their ticks, trips, answers and walks go with them
DELETE FROM users WHERE id BETWEEN 8201 AND 8206;

-- ---------------------------------------------------------------- sightings and ticks
SELECT t_work() AS d_concert \gset
SELECT t_place() AS d_gardner \gset
BEGIN;
SELECT t_say(t_cur(:d_gardner), 'name', 'Isabella Stewart Gardner Museum');
SELECT t_say(t_cur_work(:d_concert), 'name', 'The Concert');
-- where a work is held is a source's statement here (Wikidata's); a curator may also state it
SELECT t_say(t_record(12, 'Q8190008', NULL, :d_concert), 'held_at', :d_gardner::text, NULL, '1903', '1990-03-18', skey => 'g');
COMMIT;
INSERT INTO visits (user_id, work_id) VALUES (2, :d_concert) RETURNING id AS d_concert_visit \gset
SELECT expect_error('traveller-061 The Concert in 2020, no venue held it', format('INSERT INTO visit_trips (visit_id, trip_date) VALUES (%s, %L)', :d_concert_visit, '2020'), '23514');
SELECT t_work() AS d_altar \gset
SELECT t_place() AS d_pm \gset
BEGIN;
SELECT t_say(t_cur(:d_pm), 'name', 'Pergamon Museum (venue)');
SELECT t_say(t_cur(:d_pm), 'closure', NULL, NULL, '2023-10-23', '2027');
SELECT t_say(t_cur_work(:d_altar), 'name', 'Pergamon Altar');
SELECT t_say(t_record(12, 'Q8190009', NULL, :d_altar), 'held_at', :d_pm::text, skey => 'pm');
COMMIT;
INSERT INTO visits (user_id, work_id) VALUES (2, :d_altar) RETURNING id AS d_altar_visit \gset
INSERT INTO visit_trips (visit_id, trip_date, at_place_id) VALUES (:d_altar_visit, '2022', :d_pm);
SELECT expect_error('traveller-062 the Pergamon Altar in 2025, its museum closed', format('INSERT INTO visit_trips (visit_id, trip_date, at_place_id) VALUES (%s, %L, %s)', :d_altar_visit, '2025', :d_pm), '23514');
BEGIN;
SELECT t_place() AS d_oldsp \gset
SELECT t_say(t_cur(:d_oldsp), 'name', 'Old St. Peter''s Basilica');
SELECT t_say(t_cur(:d_oldsp), 'stood', NULL, NULL, '0360', '1506', skey => '1', rsn => 'demolished');
COMMIT;
SELECT expect_error('traveller-063 Old St. Peter''s takes no tick, dated or not', format('INSERT INTO visits (user_id, place_id) VALUES (2, %s)', :d_oldsp), '23514');
BEGIN;
SELECT t_place() AS d_tower \gset
SELECT t_say(t_cur(:d_tower), 'name', 'Fixture tower');
SELECT t_say(t_cur(:d_tower), 'stood', NULL, NULL, '1990', NULL, skey => '1');
COMMIT;
INSERT INTO visits (user_id, place_id) VALUES (2, :d_tower) RETURNING id AS d_tower_visit \gset
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:d_tower_visit, '2025-05');
SELECT t_say(t_cur(:d_tower), 'stood', NULL, NULL, '1990', '2020', skey => '1', rsn => 'demolished');
SELECT expect('traveller-064 a trip that no longer fits is flagged and kept', (SELECT count(*) FROM visit_trips_unfit WHERE visit_id = :d_tower_visit) || '/' || (SELECT count(*) FROM visit_trips WHERE visit_id = :d_tower_visit), '1/1');
SELECT t_work() AS d_fossil \gset
SELECT t_place() AS d_rio \gset
BEGIN;
SELECT t_say(t_cur(:d_rio), 'name', 'Museu Nacional, Rio de Janeiro');
SELECT t_say(t_cur_work(:d_fossil), 'name', 'Fixture fossil');
SELECT t_say(t_record(12, 'Q8190010', NULL, :d_fossil), 'held_at', :d_rio::text, NULL, '1900', NULL, skey => 'rio');
COMMIT;
INSERT INTO visits (user_id, work_id) VALUES (2, :d_fossil) RETURNING id AS d_fossil_visit \gset
INSERT INTO visit_trips (visit_id, trip_date, at_place_id) VALUES (:d_fossil_visit, '2019', :d_rio);
SELECT t_say(t_record(12, 'Q8190010', NULL, :d_fossil), 'held_at', :d_rio::text, NULL, '1900', '2018-09-02', skey => 'rio');
SELECT expect('traveller-065 a 2019 sighting at the Museu Nacional, burned in 2018, is flagged', (SELECT count(*)::text FROM visit_trips_unfit WHERE visit_id = :d_fossil_visit), '1');

-- ---------------------------------------------------------------- a tick no other view holds (ADR-0219 d6)
INSERT INTO world_views (name) VALUES ('Fixture Oceania view') RETURNING id AS d_ov \gset
-- drawn as a member's cut, and over Queensland too: a drawing now stands on every leaf that holds 0.5 % of it, so one
-- over the fixture's rest of the world alone would land on that one leaf
SELECT w_draw(:d_ov, 'Oceania (fixture)', box(140.0, -50.0, 180.0, -10.0)) AS d_oceania \gset
-- through the region's key
INSERT INTO visits (user_id, region_key_id) VALUES (2, t_view_key(:d_oceania));
SELECT expect('traveller-066 the tick has no successor', (SELECT string_agg(coalesce(to_region::text, 'nowhere'), ',') FROM move_view_ticks(:d_ov)), 'nowhere');
SELECT expect_error('traveller-067 the view''s delete is refused while the tick stands', format('DELETE FROM world_views WHERE id = %s', :d_ov), '23503');

-- the cases owed for, and
BEGIN;
SELECT t_place(8190) AS g_sult \gset
SELECT t_record(9, 'Q8190190', :g_sult) AS g_sult_rec \gset
SELECT t_say(:g_sult_rec, 'name', 'Sultanahmet Square (the Hippodrome of Constantinople)');
SELECT t_say(:g_sult_rec, 'location', pt(28.9753, 41.0063));
SELECT t_say(:g_sult_rec, 'type', 'square', 9);
SELECT t_arrive(:g_sult_rec, 'accepted');
SELECT settle_now();
SELECT expect('traveller-068 the Hippodrome is a square of Squares & streets', (SELECT state || '/' || type FROM memberships WHERE place_id = :g_sult AND kind_id = 9), 'admitted/square');
SELECT expect_error('traveller-069 there is no type "hippodrome": such items come in by the run''s class list', format('SELECT t_say(%s, %L, %L, 9)', :g_sult_rec, 'type', 'hippodrome'), '23514');
SELECT t_place(8191) AS g_lvm \gset
SELECT t_place(8192) AS g_lvp \gset
SELECT t_record(2, 'Q8190191', :g_lvm) AS g_lvm_rec \gset
SELECT t_say(:g_lvm_rec, 'name', 'Louvre Museum'), t_say(:g_lvm_rec, 'location', pt(2.3376, 48.8606));
SELECT t_record(12, 'Q8190192', :g_lvp) AS g_lvp_rec \gset
SELECT t_say(:g_lvp_rec, 'name', 'Louvre Palace'), t_say(:g_lvp_rec, 'location', pt(2.3360, 48.8610));
SELECT t_arrive(:g_lvm_rec, 'accepted');
SELECT settle_now();
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', :g_lvm, :g_lvp, 'near', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS g_lpair \gset
WITH m AS (UPDATE identifiers SET place_id = :g_lvm WHERE place_id = :g_lvp RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) SELECT id, :g_lvp, :g_lvm, 'merge', :g_lpair, 1 FROM m;
UPDATE places SET merged_into_id = :g_lvm WHERE id = :g_lvp;
SELECT settle_now();
SELECT expect('traveller-070 the Louvre''s museum and palace are one place on a curator''s "same"', (SELECT count(*) FROM records WHERE place_id = :g_lvm) || '/' || (SELECT merged_into_id = :g_lvm FROM places WHERE id = :g_lvp), '2/true');
SELECT t_place(8193) AS g_her \gset
SELECT t_place(8194) AS g_wp \gset
SELECT t_record(2, 'Q8190193', :g_her) AS g_her_rec \gset
SELECT t_say(:g_her_rec, 'name', 'State Hermitage Museum'), t_say(:g_her_rec, 'location', pt(30.3146, 59.9398));
SELECT t_say(:g_her_rec, 'outline', ST_AsText(box(30.3100, 59.9390, 30.3220, 59.9430)));
SELECT t_arrive(:g_her_rec, 'accepted');
SELECT t_record(12, 'Q8190194', :g_wp) AS g_wp_rec \gset
SELECT t_say(:g_wp_rec, 'name', 'Winter Palace'), t_say(:g_wp_rec, 'location', pt(30.3139, 59.9404));
SELECT settle_now();
SELECT expect('traveller-071 the Winter Palace lies within the Hermitage by its point', (SELECT basis FROM lies_within WHERE inner_id = :g_wp AND outer_id = :g_her), 'point');
SELECT t_place(8195) AS g_ct \gset
SELECT t_place(8196) AS g_ct1 \gset
SELECT t_place(8197) AS g_ct2 \gset
SELECT t_record(12, 'Q8190195', :g_ct) AS g_ct_rec \gset
SELECT t_say(:g_ct_rec, 'name', 'A container site (fixture)'), t_say(:g_ct_rec, 'location', pt(10.0000, 45.0000));
SELECT count(t_say(t_cur(x), 'shape', 'none')) FROM unnest(ARRAY[:g_ct1, :g_ct2]) x;
SELECT count(t_say(t_cur(x), 'part_of', :g_ct::text, skey => 'c', rl => 'member')) FROM unnest(ARRAY[:g_ct1, :g_ct2]) x;
SELECT settle_now();
SELECT expect('traveller-072 a container of series nothing locates is none, with no pin', (SELECT shape || '/' || (location IS NULL) FROM places WHERE id = :g_ct), 'none/true');
SELECT t_say(t_cur(:g_ct), 'shape', 'area');
SELECT settle_now();
SELECT expect('traveller-073 a curator''s area gives it its pin, its coordinate', (SELECT shape || '/' || ST_AsText(location) FROM places WHERE id = :g_ct), 'area/POINT(10 45)');
SELECT t_place(8198) AS g_kd2 \gset
SELECT t_record(1, '8198bis', :g_kd2) AS g_kd2_rec \gset
SELECT t_say(:g_kd2_rec, 'name', 'Cologne Cathedral (fixture 8198bis)'), t_say(:g_kd2_rec, 'location', pt(6.9583, 50.9413)), t_say(:g_kd2_rec, 'listed', NULL, 1, '1996');
SELECT t_record(10, '8198bis#1', :g_kd2) AS g_kd2_line \gset
SELECT t_say(:g_kd2_line, 'name', 'Cologne Cathedral'), t_say(:g_kd2_line, 'location', pt(6.9583, 50.9413));
SELECT settle_now();
SELECT expect('traveller-074 a site that is its own list line is one place with two records: a point, no parts', (SELECT count(*) FROM records WHERE place_id = :g_kd2) || '/' || (SELECT shape || '/' || has_parts FROM places WHERE id = :g_kd2), '2/point/false');
ROLLBACK;
