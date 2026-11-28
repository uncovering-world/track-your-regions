-- smoke/27-traveller-store.sql: The traveller store: what an event reaches, the pass, the drift check and the erasure, each rule with a case.
-- It runs under the canon's releases.
-- It holds ADR-0219.
-- Cases traveller-720 to traveller-730, traveller-732 to traveller-737.
-- It needs from earlier files:
--   smoke/09-traveller.sql: kind 4300, the fixture trails' kind, whose verb is walked
-- and smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- Fixture ids: travellers 97701-97737, kinds 9770 (sights) and 9771 (wildlife), Wikidata Q9772NNNNN-Q9773NNNNN. Every
-- case but the pass's beside another session runs in a transaction of its own, rolled back; that one commits in
-- sessions of its own and erases what it wrote.

-- ---------------------------------------------------------------- the pass takes first the traveller whose mark is oldest
BEGIN;
-- Roskilde Cathedral and Kronborg, each ticked by one traveller; a curator corrects Roskilde's pin, then Kronborg's, and
-- the background pass, with every other traveller's mark set aside, takes the traveller of Roskilde first
INSERT INTO kinds (id, name, slug) VALUES (9770, 'Store sights (fixture)', 'store-sights-fixture');
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 9770);
SELECT t_admitted_place('Roskilde Cathedral', 9770, 12.0803, 55.6426) AS st_roskilde, t_admitted_place('Kronborg', 9770, 12.6216, 56.0391) AS st_kronborg \gset
SELECT settle_now();
SELECT t_user(97701, 'traveller of Roskilde Cathedral (fixture)'), t_user(97702, 'traveller of Kronborg (fixture)');
INSERT INTO visits (user_id, place_id) VALUES (97701, :st_roskilde);
INSERT INTO visits (user_id, place_id) VALUES (97702, :st_kronborg);
DELETE FROM traveller_marks;
SELECT t_say(t_cur(:st_roskilde), 'location', pt(12.0805, 55.6427));
SELECT settle_now();
SELECT t_say(t_cur(:st_kronborg), 'location', pt(12.6214, 56.0390));
SELECT settle_now();
SELECT traveller_marked(97701) || '/' || traveller_marked(97702) AS st_both_marked \gset
SELECT settle_traveller(NULL) AS st_first \gset
SELECT expect('traveller-720 two travellers marked one after the other, Roskilde Cathedral''s pin corrected before Kronborg''s: the background pass takes the traveller of Roskilde first and leaves the other marked',
  :'st_both_marked' || '/' || :'st_first' || '/' || traveller_marked(97701) || '/' || traveller_marked(97702), 'true/true/97701/false/true');
ROLLBACK;

-- ---------------------------------------------------------------- the pass passes over a traveller derived meanwhile
-- two travellers a run's batch reached, the first marked first; the pass's step starts and waits on the state rows'
-- table, which another session holds while it derives the first traveller and commits: the step finds the first
-- traveller unmarked, passes over them, and derives the second. Committed in sessions of their own (dblink), the
-- travellers erased after, and every other traveller's mark set aside for the case and put back after it
SELECT NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'dblink') AS st_dblink_new \gset
CREATE SCHEMA IF NOT EXISTS st_dblink;
CREATE EXTENSION IF NOT EXISTS dblink SCHEMA st_dblink;
SELECT current_setting('search_path') AS st_path \gset
SELECT set_config('search_path', :'st_path' || ', ' || (SELECT extnamespace::regnamespace::text FROM pg_extension WHERE extname = 'dblink'), false) IS NOT NULL AS st_path_set \gset
-- test-only: a session of this database named for its connection, on the suite's day
CREATE OR REPLACE FUNCTION st_open(conn text, day text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM dblink_connect(conn, format('dbname=%s user=%s application_name=%s', current_database(), session_user, conn));
  RETURN dblink_exec(conn, format('SET tyr.today = %L', day));
END $$;
-- test-only: whether the statement sent on a connection comes to wait on a lock (watched for up to 10 s)
CREATE OR REPLACE FUNCTION st_waits(conn text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  FOR i IN 1..200 LOOP
    PERFORM pg_stat_clear_snapshot();
    IF EXISTS (SELECT 1 FROM pg_stat_activity a WHERE a.application_name = conn AND a.datname = current_database() AND a.wait_event_type = 'Lock') THEN
      RETURN 'Lock';
    END IF;
    EXIT WHEN dblink_is_busy(conn) = 0;
    PERFORM pg_sleep(0.05);
  END LOOP;
  RETURN 'none';
END $$;
BEGIN;
SELECT t_user(97711, 'traveller the pass finds derived meanwhile (fixture)'), t_user(97712, 'traveller marked after them (fixture)');
SELECT rederive_traveller(97711), rederive_traveller(97712);
COMMIT;
SELECT count(*) AS st_marks_before FROM traveller_marks \gset
CREATE TEMP TABLE st_marks_aside AS SELECT m.id, m.user_id, m.cause, m.at FROM traveller_marks m;
DELETE FROM traveller_marks;
SELECT reach_travellers(ARRAY[97711], 'catalogue');
SELECT reach_travellers(ARRAY[97712], 'catalogue');
SELECT st_open('st_hold', :'today'), st_open('st_pass', :'today');
SELECT dblink_exec('st_hold', 'BEGIN'), dblink_exec('st_hold', 'LOCK TABLE traveller_state IN EXCLUSIVE MODE');
SELECT dblink_send_query('st_pass', 'SELECT settle_traveller(NULL)');
SELECT st_waits('st_pass') AS st_waited \gset
SELECT x::text AS st_meanwhile FROM dblink('st_hold', 'SELECT rederive_traveller(97711)') AS t(x boolean) \gset
SELECT dblink_exec('st_hold', 'COMMIT');
SELECT coalesce(t.u::text, 'none') AS st_taken FROM dblink_get_result('st_pass') AS t(u int) \gset
SELECT count(*) AS st_drained FROM dblink_get_result('st_pass') AS t(u int) \gset
SELECT expect('traveller-721 the pass''s step waiting while another session derives the first of two marked travellers takes the second: the first, derived meanwhile, holds no mark and is passed over',
  :'st_waited' || '/' || :'st_meanwhile' || '/' || :'st_taken' || '/' || traveller_marked(97711) || '/' || traveller_marked(97712), 'Lock/true/97712/false/false');
SELECT dblink_disconnect('st_hold'), dblink_disconnect('st_pass');
DELETE FROM users WHERE id IN (97711, 97712);
INSERT INTO traveller_marks (id, user_id, cause, at) OVERRIDING SYSTEM VALUE SELECT a.id, a.user_id, a.cause, a.at FROM st_marks_aside a;
DROP TABLE st_marks_aside;
DROP FUNCTION st_open(text, text), st_waits(text);
SELECT set_config('search_path', :'st_path', false) IS NOT NULL AS st_path_back \gset
\if :st_dblink_new
DROP EXTENSION dblink;
\endif
DROP SCHEMA IF EXISTS st_dblink;
SELECT expect('traveller-737 the case of the pass beside another session leaves nothing behind: no fixture traveller, no mark of theirs, every other mark as it was',
  (SELECT count(*) FROM users WHERE id IN (97711, 97712)) || '/' || (SELECT count(*) FROM traveller_marks WHERE user_id IN (97711, 97712)) || '/' || (SELECT count(*) FROM traveller_state WHERE user_id IN (97711, 97712)) || '/' || ((SELECT count(*) FROM traveller_marks) = :st_marks_before),
  '0/0/0/true');

-- ---------------------------------------------------------------- an erased traveller is never derived again
BEGIN;
-- a traveller ticked Roskilde Cathedral, a curator's correction of its pin marked them, and they closed their account
-- before the pass reached them: the pass's call naming them writes nothing
INSERT INTO kinds (id, name, slug) VALUES (9770, 'Store sights (fixture)', 'store-sights-fixture');
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 9770);
SELECT t_admitted_place('Roskilde Cathedral', 9770, 12.0803, 55.6426) AS st_roskilde \gset
SELECT settle_now();
SELECT t_user(97721, 'traveller who closes their account (fixture)');
INSERT INTO visits (user_id, place_id) VALUES (97721, :st_roskilde);
SELECT t_say(t_cur(:st_roskilde), 'location', pt(12.0805, 55.6427));
SELECT settle_now();
SELECT traveller_marked(97721)::text AS st_gone_marked \gset
DELETE FROM users WHERE id = 97721;
SELECT expect('traveller-722 a traveller marked, then erased before the pass: the pass''s call naming them derives nothing and writes no state row',
  :'st_gone_marked' || '/' || t_try('SELECT settle_traveller(97721)') || '/' || (SELECT count(*) FROM traveller_state WHERE user_id = 97721), 'true/ok/0');
ROLLBACK;

-- ---------------------------------------------------------------- a side moved derives the sighting at the place it is a side of
BEGIN;
-- Victoria Falls ticked from both banks, and a hippo seen at the falls with no side of its own: asked its side, since
-- the falls' sides lie on two leaves. The traveller moves the second bank's point: it was the Zambian bank too, a little
-- upstream. The write of that point alone derives again the falls' tick and the hippo's sighting at the falls: the
-- hippo is asked nothing, and the stored ground is what a derivation gives
INSERT INTO kinds (id, name, slug) VALUES (9770, 'Store sights (fixture)', 'store-sights-fixture');
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 9770);
INSERT INTO kinds (id, name, slug, verb) VALUES (9771, 'Store wildlife (fixture)', 'store-wildlife-fixture', 'seen');
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 9771);
SELECT t_admitted_place('Victoria Falls (Mosi-oa-Tunya)', 9770, 25.857, -17.924) AS st_falls \gset
SELECT t_say(t_cur(:st_falls), 'outline', ST_AsText(box(25.84, -17.95, 25.87, -17.91)));
SELECT t_place() AS st_hippo \gset
SELECT t_say(t_cur(:st_hippo), 'name', 'Hippopotamus'), t_say(t_cur(:st_hippo), 'is_class'),
       t_say(t_cur(:st_hippo), 'admission', 'admitted', 9771, rsn => 'curator-word');
SELECT settle_now();
SELECT t_user(97723, 'traveller at the falls from both banks (fixture)');
INSERT INTO visits (user_id, place_id) VALUES (97723, :st_falls) RETURNING id AS st_v_falls \gset
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (97723, 'the Zambian bank of the falls', ST_SetSRID(ST_MakePoint(25.857, -17.92), 4326), 200, 'map') RETURNING id AS st_zm_bank \gset
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (97723, 'the Zimbabwean side of the falls', ST_SetSRID(ST_MakePoint(25.857, -17.94), 4326), 200, 'map') RETURNING id AS st_zw_bank \gset
INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question) VALUES (:st_v_falls, :st_zm_bank, 97723, 'side');
INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question) VALUES (:st_v_falls, :st_zw_bank, 97723, 'side');
SELECT t_saw(97723, :st_hippo, :st_falls);
SELECT id AS st_v_hippo FROM visits WHERE user_id = 97723 AND place_id = :st_hippo \gset
SELECT count(*) AS st_hippo_asked FROM traveller_ground g WHERE g.user_id = 97723 AND g.visit_id = :st_v_hippo AND g.state = 'several' \gset
UPDATE visits SET own_point_location = ST_SetSRID(ST_MakePoint(25.856, -17.92), 4326) WHERE id = :st_zw_bank;
SELECT expect('traveller-723 Victoria Falls ticked from both banks, the hippo seen there asked its side; the second bank''s point moved to the Zambian bank: the hippo is asked nothing, its ground and the paint those a derivation gives',
  (:st_hippo_asked > 0) || '/' || (SELECT count(*) FROM traveller_ground g WHERE g.user_id = 97723 AND g.visit_id = :st_v_hippo AND g.state = 'several')
  || '/' || (SELECT count(*) FROM traveller_drift(97723) d WHERE d.family IN ('ground', 'paint')), 'true/0/0');
ROLLBACK;

-- ---------------------------------------------------------------- a write paints the region its several row's leaves share
BEGIN;
-- a traveller already holding a tick (Roskilde Cathedral) pins a camp where two leaves of one country meet, the pin's
-- radius over both, as a camp on the line between Tuscany and Lazio would be: the camp counts neither and paints
-- lighter the region the two share; the write's own derivation paints that region, so the stored paint is what a
-- derivation gives
INSERT INTO kinds (id, name, slug) VALUES (9770, 'Store sights (fixture)', 'store-sights-fixture');
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 9770);
SELECT t_admitted_place('Roskilde Cathedral', 9770, 12.0803, 55.6426) AS st_roskilde \gset
SELECT settle_now();
WITH lv AS (SELECT l.region_id, crr.parent_region_id AS par FROM release_leaves(current_release()) l
              JOIN canon_region_releases crr ON crr.release_id = current_release() AND crr.region_id = l.region_id WHERE crr.parent_region_id IS NOT NULL),
g AS (SELECT lv.region_id, lv.par, ST_Union(b.geom) AS geom FROM lv JOIN canon_region_bricks crb ON crb.release_id = current_release() AND crb.region_id = lv.region_id
        JOIN bricks b ON b.id = crb.brick_id GROUP BY 1, 2)
SELECT a.par AS st_shared, ST_X(p.pt) AS st_camp_x, ST_Y(p.pt) AS st_camp_y
  FROM g a JOIN g b ON a.par = b.par AND a.region_id < b.region_id AND ST_Intersects(a.geom, b.geom)
 CROSS JOIN LATERAL (SELECT ST_PointOnSurface(ST_Intersection(ST_Boundary(a.geom), ST_Boundary(b.geom))) AS pt) p
 ORDER BY a.par, a.region_id, b.region_id LIMIT 1 \gset
SELECT t_user(97724, 'traveller who pins a camp on a border (fixture)');
INSERT INTO visits (user_id, place_id) VALUES (97724, :st_roskilde);
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (97724, 'a camp on the border (fixture)', ST_SetSRID(ST_MakePoint(:st_camp_x, :st_camp_y), 4326), 300, 'map');
SELECT expect('traveller-724 a camp pinned on the border of two leaves of one country, its radius over both: its write paints the region they share lighter, and the stored paint is what a derivation gives',
  coalesce((SELECT p.paint::text FROM traveller_paint p WHERE p.user_id = 97724 AND p.region_id = :st_shared AND p.valid_days @> today_day()), 'unpainted')
  || '/' || (SELECT count(*) FROM traveller_drift(97724) d WHERE d.family = 'paint'), 'lighter/0');
ROLLBACK;

-- ---------------------------------------------------------------- a stage untick takes the stretches it walked
BEGIN;
-- the Kungsleden's first stage, Abisko to Abiskojaure, walked whole, and the stretch along the Abiskojokk drawn on it:
-- the walker unticks the stage, and the stretch is walked no more
SELECT t_wd_place(977250001, 'Kungsleden (fixture)') AS st_kungsleden \gset
SELECT t_say(t_cur(:st_kungsleden), 'admission', 'admitted', 4300);
SELECT t_wd_place(977250002, 'Kungsleden: Abisko to Abiskojaure (fixture)') AS st_k_stage \gset
SELECT t_wd_place(977250003, 'Kungsleden: the stretch along the Abiskojokk (fixture)') AS st_k_stretch \gset
SELECT t_say(t_cur(:st_k_stage), 'part_of', :st_kungsleden::text, rl => 'section', skey => 'kungsleden');
SELECT t_say(t_cur(:st_k_stage), 'line', 'LINESTRING(18.79 68.36, 18.75 68.33, 18.70 68.30)');
SELECT t_say(t_cur(:st_k_stretch), 'line', 'LINESTRING(18.79 68.36, 18.75 68.33)');
SELECT settle_now();
SELECT t_user(97725, 'walker of the Kungsleden (fixture)');
INSERT INTO visits (user_id, place_id) VALUES (97725, :st_k_stage) RETURNING id AS st_k_visit \gset
INSERT INTO visit_walks (visit_id, user_id, walked_all) VALUES (:st_k_visit, 97725, true);
SELECT count(*) AS st_k_walked0 FROM traveller_walked WHERE user_id = 97725 AND stretch_id = :st_k_stretch \gset
DELETE FROM visits WHERE id = :st_k_visit;
SELECT expect('traveller-725 the Kungsleden''s first stage walked whole, then unticked: the stretch along the Abiskojokk drawn on it is walked no more, derived in place',
  :st_k_walked0 || '/' || (SELECT count(*) FROM traveller_walked WHERE user_id = 97725) || '/' || (SELECT count(*) FROM traveller_drift(97725) d WHERE d.family = 'walked'), '1/0/0');
ROLLBACK;

-- ---------------------------------------------------------------- an outline drawn round a ticked place reaches its holder
BEGIN;
-- the Arch of Titus ticked while the Roman Forum held only a pin; the Forum's outline, drawn since, takes the arch in:
-- the tick now visits the Forum too, so the commit marks its holder, and the pass derives them with the Forum reached
INSERT INTO kinds (id, name, slug) VALUES (9770, 'Store sights (fixture)', 'store-sights-fixture');
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 9770);
SELECT t_admitted_place('Roman Forum', 9770, 12.4853, 41.8925) AS st_forum, t_admitted_place('Arch of Titus', 9770, 12.4885, 41.8906) AS st_titus \gset
SELECT settle_now();
SELECT t_user(97726, 'traveller of the Arch of Titus (fixture)');
INSERT INTO visits (user_id, place_id) VALUES (97726, :st_titus);
SELECT count(*) AS st_forum_reach0 FROM traveller_reach WHERE user_id = 97726 AND place_id = :st_forum \gset
SELECT t_say(t_cur(:st_forum), 'outline', ST_AsText(box(12.4835, 41.8900, 12.4895, 41.8935)));
SELECT settle_now();
SELECT (SELECT count(*) FROM lies_within WHERE inner_id = :st_titus AND outer_id = :st_forum) || '/' || traveller_marked(97726) AS st_forum_drawn \gset
SELECT settle_traveller(97726) AS st_forum_pass \gset
SELECT expect('traveller-726 the Roman Forum''s outline drawn round the ticked Arch of Titus: the arch lies within the Forum, the commit marks the arch''s holder, and the pass derives them with the Forum visited',
  :st_forum_reach0 || '/' || :'st_forum_drawn' || '/' || (SELECT count(*) FROM traveller_reach WHERE user_id = 97726 AND place_id = :st_forum), '0/1/true/1');
ROLLBACK;

-- ---------------------------------------------------------------- a class made a whole reaches the holders of its parts
BEGIN;
-- Wikidata states the Antonine Wall a class (a slip between "an instance of" and "a subclass of"), so Rough Castle
-- Fort, a curator's part of it, makes no whole; Wikidata drops the statement: the wall is a whole of its fort, and the
-- fort's holder, who now visits the wall, is marked
INSERT INTO kinds (id, name, slug) VALUES (9770, 'Store sights (fixture)', 'store-sights-fixture');
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 9770);
SELECT t_wd_place(977270001, 'Antonine Wall') AS st_wall \gset
SELECT t_say(t_record(12, 'Q977270001', :st_wall), 'is_class') AS st_wall_class \gset
SELECT t_admitted_place('Rough Castle Fort', 9770, -3.8513, 55.9978) AS st_fort \gset
SELECT t_say(t_cur(:st_fort), 'part_of', :st_wall::text, skey => 'antonine', rl => 'component') AS st_fort_part \gset
SELECT t_answer(:st_fort_part, 'accepted');
SELECT settle_now();
SELECT t_user(97727, 'traveller of Rough Castle Fort (fixture)');
INSERT INTO visits (user_id, place_id) VALUES (97727, :st_fort);
SELECT count(*) AS st_wall_leaves0 FROM whole_leaves WHERE whole_id = :st_wall \gset
SELECT t_retract(:st_wall_class);
SELECT settle_now();
SELECT expect('traveller-727 the Antonine Wall stated a class, then not: Rough Castle Fort becomes its leaf, and the commit marks the fort''s holder, who now visits the wall',
  :st_wall_leaves0 || '/' || (SELECT count(*) FROM whole_leaves WHERE whole_id = :st_wall AND leaf_id = :st_fort) || '/' || traveller_marked(97727), '0/1/true');
ROLLBACK;

-- ---------------------------------------------------------------- a venue moved reaches the holders of its works
BEGIN;
-- the Night Watch ticked as a work, held at the Rijksmuseum, which its tick stands on; a curator corrects the
-- museum's pin: the work's holder is marked, the venue's move moving their ground
INSERT INTO kinds (id, name, slug) VALUES (9770, 'Store sights (fixture)', 'store-sights-fixture');
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 9770);
SELECT t_admitted_place('Rijksmuseum', 9770, 4.8852, 52.3600) AS st_rijks \gset
SELECT t_work() AS st_nightwatch \gset
SELECT t_record(12, 'Q977280001', NULL, :st_nightwatch) AS st_nightwatch_rec \gset
SELECT t_say(:st_nightwatch_rec, 'name', 'The Night Watch'), t_say(:st_nightwatch_rec, 'held_at', :st_rijks::text);
SELECT settle_now();
SELECT t_user(97728, 'traveller of the Night Watch (fixture)');
INSERT INTO visits (user_id, work_id) VALUES (97728, :st_nightwatch);
SELECT count(*) AS st_rijks_ground FROM traveller_ground WHERE user_id = 97728 AND place_id = :st_rijks \gset
SELECT t_say(t_cur(:st_rijks), 'location', pt(4.8853, 52.3599));
SELECT settle_now();
SELECT expect('traveller-728 the Night Watch ticked, its tick standing on the Rijksmuseum; the museum''s pin corrected: the commit marks the work''s holder',
  (:st_rijks_ground > 0) || '/' || traveller_marked(97728), 'true/true');
ROLLBACK;

-- ---------------------------------------------------------------- a work changed reaches the holders of its casts
BEGIN;
-- Rodin's The Kiss is one work, and its public casts one object with it; the cast in the garden of the Ny Carlsberg
-- Glyptotek, ticked, is The Kiss seen. Wikidata restates the work's name: the cast's holder is marked
INSERT INTO kinds (id, name, slug) VALUES (9770, 'Store sights (fixture)', 'store-sights-fixture');
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 9770);
SELECT t_wd_work(977290001, 'The Kiss') AS st_kiss \gset
SELECT t_wd_place(977290001, 'The Kiss, the casts') AS st_kiss_casts \gset
SELECT t_admitted_place('The Kiss, the cast at the Ny Carlsberg Glyptotek', 9770, 12.5732, 55.6726) AS st_kiss_cph \gset
SELECT t_say(t_cur(:st_kiss_cph), 'part_of', :st_kiss_casts::text, skey => 'cast', rl => 'copy');
SELECT settle_now();
SELECT t_user(97729, 'traveller of the cast of The Kiss in Copenhagen (fixture)');
INSERT INTO visits (user_id, place_id) VALUES (97729, :st_kiss_cph);
SELECT count(*) AS st_kiss_seen FROM traveller_ticks WHERE user_id = 97729 AND seen_work_id = :st_kiss \gset
SELECT t_say(t_record(12, 'Q977290001', NULL, :st_kiss), 'name', 'The Kiss (Le Baiser)');
SELECT settle_now();
SELECT expect('traveller-729 the cast of The Kiss in Copenhagen ticked is The Kiss seen; the work renamed: the commit marks the cast''s holder',
  :st_kiss_seen || '/' || traveller_marked(97729), '1/true');
ROLLBACK;

-- ---------------------------------------------------------------- a trip's venue placed reaches its traveller
BEGIN;
-- a painting by Hammershøi seen at Kunsthal Charlottenborg, the trip naming the venue, while the venue had no pin yet,
-- so the tick stands on no ground; a curator gives the venue its pin: the traveller of the trip is marked
INSERT INTO kinds (id, name, slug) VALUES (9770, 'Store sights (fixture)', 'store-sights-fixture');
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 9770);
SELECT t_place() AS st_venue \gset
SELECT t_say(t_cur(:st_venue), 'name', 'Kunsthal Charlottenborg'), t_say(t_cur(:st_venue), 'admission', 'admitted', 9770, rsn => 'curator-word');
SELECT t_work() AS st_painting \gset
SELECT t_record(12, 'Q977300001', NULL, :st_painting) AS st_painting_rec \gset
SELECT t_say(:st_painting_rec, 'name', 'Interior with a Woman at the Piano'), t_say(:st_painting_rec, 'held_at', :st_venue::text);
SELECT settle_now();
SELECT t_user(97730, 'traveller of a trip to Charlottenborg (fixture)');
INSERT INTO visits (user_id, work_id) VALUES (97730, :st_painting) RETURNING id AS st_v_painting \gset
INSERT INTO visit_trips (visit_id, trip_date, at_place_id) VALUES (:st_v_painting, '2025-06', :st_venue);
SELECT count(*) AS st_venue_ground FROM traveller_ground WHERE user_id = 97730 AND place_id = :st_venue \gset
SELECT t_say(t_cur(:st_venue), 'location', pt(12.5873, 55.6800));
SELECT settle_now();
SELECT expect('traveller-730 a trip naming Kunsthal Charlottenborg as the venue, the venue with no pin yet: the venue given its pin, the commit marks the trip''s traveller',
  :st_venue_ground || '/' || traveller_marked(97730), '0/true');
ROLLBACK;

-- ---------------------------------------------------------------- a point of view's days corrected marks every traveller
BEGIN;
-- a party's point of view a reader may pick, every traveller derived with it; its first day corrected, still one a
-- reader may pick today: every traveller is marked, the days their rows' exceptions are cut at having moved
SELECT t_user(97732, 'traveller derived with a party''s point of view (fixture)');
SELECT rederive_traveller(97732);
INSERT INTO points_of_view (key, kind, party_country_id, source, valid_from)
SELECT 'x-store-fixture', 'party', c.id, 'register claims (fixture)', '1991-08-24'
  FROM countries c WHERE NOT EXISTS (SELECT 1 FROM points_of_view v WHERE v.party_country_id = c.id) ORDER BY c.id LIMIT 1
RETURNING id AS st_pov \gset
SELECT (t_settle_travellers(100000) >= 1)::text AS st_pov_derived \gset
SELECT count(*) AS st_pov_marks0 FROM traveller_marks \gset
UPDATE points_of_view SET valid_from = '1991-12-01' WHERE id = :st_pov;
SELECT expect('traveller-732 a party''s point of view, every traveller derived with it; its first day corrected, the view still one a reader may pick: every traveller is marked',
  :'st_pov_derived' || '/' || :st_pov_marks0 || '/' || (SELECT count(*) FROM traveller_state s WHERE NOT traveller_marked(s.user_id)) || '/' || traveller_marked(97732),
  'true/0/0/true');
ROLLBACK;

-- ---------------------------------------------------------------- the check names a basis on another release
BEGIN;
-- a state row whose basis names a release other than the one read today, its epoch and axis today's: a basis written
-- wrong, since every change of a release's state moves the epoch; the check names it
SELECT t_user(97733, 'traveller whose basis names another release (fixture)');
SELECT rederive_traveller(97733);
SELECT count(*) AS st_rel_state0 FROM traveller_drift(97733) d WHERE d.family = 'state' \gset
UPDATE traveller_bases b SET release_id = (SELECT r.id FROM canon_releases r WHERE r.state = 'live' AND r.id <> b.release_id ORDER BY r.id LIMIT 1)
  FROM traveller_state s WHERE s.user_id = 97733 AND b.id = s.basis_id;
SELECT expect('traveller-733 a state row whose basis names another release than today''s, its epoch and axis today''s, is named by the check',
  :st_rel_state0 || '/' || (SELECT count(*) FROM traveller_drift(97733) d WHERE d.family = 'state'), '0/1');
ROLLBACK;

-- ---------------------------------------------------------------- the check names an axis not today's
BEGIN;
-- a state row whose axis gives today's stretch another release than the one read today, its epoch today's: the check
-- names it
SELECT t_user(97734, 'traveller whose axis is not today''s (fixture)');
SELECT rederive_traveller(97734);
SELECT count(*) AS st_axis_state0 FROM traveller_drift(97734) d WHERE d.family = 'state' \gset
UPDATE traveller_basis_stretches u SET release_id = (SELECT r.id FROM canon_releases r WHERE r.state = 'live' AND r.id <> u.release_id ORDER BY r.id LIMIT 1)
  FROM traveller_state s WHERE s.user_id = 97734 AND u.basis_id = s.basis_id AND u.release_id = current_release();
SELECT expect('traveller-734 a state row whose axis reads another release on today''s stretch, its epoch and release today''s, is named by the check',
  :st_axis_state0 || '/' || (SELECT count(*) FROM traveller_drift(97734) d WHERE d.family = 'state'), '0/1');
ROLLBACK;

-- ---------------------------------------------------------------- the check names a marked traveller with no state row
BEGIN;
-- two friends tick the Little Mermaid in one save: a statement writing two travellers is no write of either, so both
-- are marked, neither derived; the check names each as a traveller with visits and no state row
INSERT INTO kinds (id, name, slug) VALUES (9770, 'Store sights (fixture)', 'store-sights-fixture');
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 9770);
SELECT t_admitted_place('The Little Mermaid', 9770, 12.5993, 55.6929) AS st_mermaid \gset
SELECT settle_now();
SELECT t_user(97735, 'traveller ticking with a friend (fixture)'), t_user(97736, 'the friend (fixture)');
INSERT INTO visits (user_id, place_id) VALUES (97735, :st_mermaid), (97736, :st_mermaid);
SELECT expect('traveller-735 the Little Mermaid ticked for two travellers in one statement: each marked with no state row, and the check names each so',
  traveller_marked(97735) || '/' || traveller_marked(97736) || '/' || coalesce((SELECT string_agg(d.family || ':' || d.row_text, ',') FROM traveller_drift(97735) d), 'none'),
  'true/true/state:visits and no state row');
ROLLBACK;

-- ---------------------------------------------------------------- a sighting's own point reaches every brick within its radius
BEGIN;
-- the radius reaches 500 m past the nearest ground of a second leaf, whatever the release draws there
SELECT ceil(max(d.m))::int + 500 AS st_sound_m FROM (
  SELECT crb.region_id, min(ST_Distance(b.geom::geography, ST_SetSRID(ST_MakePoint(12.6216, 56.0391), 4326)::geography)) AS m
    FROM canon_region_bricks crb JOIN bricks b ON b.id = crb.brick_id WHERE crb.release_id = current_release()
   GROUP BY crb.region_id ORDER BY 2 LIMIT 2) d \gset
-- a harbour porpoise seen from the ferry pier at Helsingør, the point drawn with a radius across the Øresund to the
-- shore at Helsingborg: the sighting's ground is every leaf with ground within the radius, the far shore's as well as
-- the pier's
INSERT INTO kinds (id, name, slug, verb) VALUES (9771, 'Store wildlife (fixture)', 'store-wildlife-fixture', 'seen');
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 9771);
SELECT t_place() AS st_porpoise \gset
SELECT t_say(t_cur(:st_porpoise), 'name', 'Harbour porpoise'), t_say(t_cur(:st_porpoise), 'is_class'),
       t_say(t_cur(:st_porpoise), 'admission', 'admitted', 9771, rsn => 'curator-word');
SELECT settle_now();
SELECT t_user(97737, 'traveller who saw a porpoise in the Øresund (fixture)');
INSERT INTO visits (user_id, place_id) VALUES (97737, :st_porpoise) RETURNING id AS st_v_porpoise \gset
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (97737, 'the ferry pier at Helsingør', ST_SetSRID(ST_MakePoint(12.6216, 56.0391), 4326), :st_sound_m, 'map') RETURNING id AS st_pier \gset
INSERT INTO visit_answers (visit_id, user_id, question, answer_visit_id, made_by_answer) VALUES (:st_v_porpoise, 97737, 'where', :st_pier, true);
SELECT string_agg(DISTINCT cr.external_id, ',' ORDER BY cr.external_id) AS st_sound_leaves
  FROM canon_region_bricks crb JOIN bricks b ON b.id = crb.brick_id JOIN canon_regions cr ON cr.id = crb.region_id
 WHERE crb.release_id = current_release() AND ST_DWithin(b.geom::geography, ST_SetSRID(ST_MakePoint(12.6216, 56.0391), 4326)::geography, :st_sound_m) \gset
SELECT expect('traveller-736 a porpoise seen from the pier at Helsingør with a radius across the Øresund: its sighting''s ground is every leaf within the radius, Zealand''s and the Swedish shore''s',
  (SELECT string_agg(DISTINCT cr.external_id, ',' ORDER BY cr.external_id) FROM traveller_seen_ground x JOIN canon_regions cr ON cr.id = x.region_id
    WHERE x.user_id = 97737 AND x.how = 'b') || '/' || (cardinality(string_to_array(:'st_sound_leaves', ',')) >= 2),
  :'st_sound_leaves' || '/true');
ROLLBACK;
