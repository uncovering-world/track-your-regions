-- smoke/07-statements-gate.sql: Statements, the gate and what is shown (model.sql § 8 and § 14), the gate: what a
-- field accepts, the gate itself, and the curators' acts and accounts.
-- It runs under the provider's mirror, before the canon's first release. Its cases that read the canon's releases are
-- in smoke/20-statements.sql.
-- It holds ADR-0043, ADR-0059, ADR-0217, ADR-0218, ADR-0219, ADR-0225.
-- Cases statements-137 to statements-218.
-- It needs from earlier files:
--   smoke/02-time.sql: the variables :k_artsakh, :k_cur, :k_oceania, :k_trav, :kva, :kvb, :kvf
--   smoke/05-registers.sql: the variable :k_gion
--   smoke/06-entities-sources.sql: the variables :n_perg, :n_skellig
--   smoke/06-entities-facts.sql: the variables :n_concert, :n_concert_rec, :n_nelson_rec, :n_ref1
--   smoke/07-statements-values.sql: the temporary table n_towers
-- and smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- ---------------------------------------------------------------- minors
-- an http website is a website (fixture address)
SELECT t_say(t_record(12, 'Q' || (7260000 + :n_skellig), :n_skellig), 'website', 'http://skellig.example.org/', skey => 'http') AS n_http_v \gset
SELECT expect('statements-137 an http address is accepted', (SELECT status FROM claim_versions WHERE id = :n_http_v), 'accepted');
-- EDTF takes a millennium: Göbekli Tepe, raised in the 10th millennium BCE
BEGIN;
SELECT t_place() AS n_gobekli \gset
SELECT t_record(12, 'Q' || (7260000 + :n_gobekli), :n_gobekli) AS n_gobekli_rec \gset
SELECT t_say(:n_gobekli_rec, 'name', 'Göbekli Tepe');
SELECT t_say(:n_gobekli_rec, 'location', pt(38.9224, 37.2232));
SELECT t_say(:n_gobekli_rec, 'stood', NULL, NULL, '-9XXX');
COMMIT;
SELECT expect('statements-138 -9XXX and 1XXX are dates; Göbekli Tepe stands from the first day of the 10th millennium BCE',
  edtf_ok('-9XXX') || '/' || edtf_ok('1XXX') || '/' || (SELECT day_label(lower(stood_days)) FROM places WHERE id = :n_gobekli), 'true/true/-9999-01-01');
-- the part_of roles section, copy and seen_here, each held by and accepted: the Mutianyu section of the Great Wall; the
-- cast of Trajan's Column in the V&A's Cast Courts, one of the column's casts (a cast group, ADR-0225 d24); the Norsk
-- Folkemuseum in Oslo, where one of Norway's stave churches can be seen (Gol stave church stands in it), and is no
-- stave church itself
BEGIN;
SELECT t_place() AS n_wall \gset
SELECT t_record(12, 'Q' || (7260000 + :n_wall), :n_wall) AS n_wall_rec \gset
SELECT t_say(:n_wall_rec, 'name', 'Great Wall of China');
SELECT t_place() AS n_mutianyu \gset
SELECT t_record(12, 'Q' || (7260000 + :n_mutianyu), :n_mutianyu) AS n_mutianyu_rec \gset
SELECT t_say(:n_mutianyu_rec, 'name', 'Mutianyu');
SELECT t_say(:n_mutianyu_rec, 'location', pt(116.5704, 40.4319));
SELECT t_say(:n_mutianyu_rec, 'part_of', :n_wall::text, skey => 'p361', rl => 'section');
SELECT t_place() AS n_casts \gset
SELECT t_record(12, 'Q' || (7260000 + :n_casts), :n_casts) AS n_casts_rec \gset
SELECT t_say(:n_casts_rec, 'name', 'Trajan''s Column (the casts)');
SELECT t_place() AS n_trajan_cast \gset
SELECT t_record(12, 'Q' || (7260000 + :n_trajan_cast), :n_trajan_cast) AS n_trajan_cast_rec \gset
SELECT t_say(:n_trajan_cast_rec, 'name', 'Trajan''s Column, the cast in the Cast Courts, Victoria and Albert Museum');
SELECT t_say(:n_trajan_cast_rec, 'location', pt(-0.1719, 51.4966));
SELECT t_say(:n_trajan_cast_rec, 'part_of', :n_casts::text, skey => 'p361', rl => 'copy');
SELECT t_place() AS n_stave \gset
SELECT t_record(12, 'Q' || (7260000 + :n_stave), :n_stave) AS n_stave_rec \gset
SELECT t_say(:n_stave_rec, 'name', 'Stave churches of Norway');
SELECT t_say(:n_stave_rec, 'is_class');
SELECT t_place() AS n_folkemuseum \gset
SELECT t_record(12, 'Q' || (7260000 + :n_folkemuseum), :n_folkemuseum) AS n_folkemuseum_rec \gset
SELECT t_say(:n_folkemuseum_rec, 'name', 'Norsk Folkemuseum');
SELECT t_say(:n_folkemuseum_rec, 'location', pt(10.6850, 59.9070));
SELECT t_say(:n_folkemuseum_rec, 'part_of', :n_stave::text, skey => 'p361', rl => 'seen_here');
COMMIT;
BEGIN;
SELECT n_accept_parts(ARRAY[:n_mutianyu, :n_trajan_cast, :n_folkemuseum]);
COMMIT;
SELECT expect('statements-139 a section, a copy and a place where one can be seen are each shown; only the copy makes a whole, its cast group, that counts it',
  (SELECT string_agg(role, ',' ORDER BY role) FROM shown_claims WHERE place_id IN (:n_mutianyu, :n_trajan_cast, :n_folkemuseum) AND field = 'part_of')
  || '/' || (SELECT count(*) FROM whole_leaves WHERE whole_id IN (:n_wall, :n_casts, :n_stave)) || '/' || (SELECT is_class FROM places WHERE id = :n_stave),
  'copy,section,seen_here/1/true');
SELECT expect_error('statements-140 a role outside the vocabulary is refused', format('SELECT t_say(%s, %L, %L, skey => %L, rl => %L)', :n_mutianyu_rec, 'part_of', :n_wall, 'branch', 'branch'), '23514');
-- the curation log names the crowding answer (a curator's statement of the crowding) and an identifier settled, each
-- with its reason
INSERT INTO curation_log (actor, user_id, act, place_id, kind_id, field, reason_code) SELECT 'curator', 1, 'stated', place, 7, 'crowding', 'other' FROM n_towers WHERE ord = 1;
INSERT INTO curation_log (actor, user_id, act, place_id, reason_code) VALUES ('curator', 1, 'identifier_settled', :n_ref1, 'source-text');
SELECT expect('statements-141 a crowding answer is stated as the crowding, and identifier_settled is an act', (SELECT string_agg(act || coalesce(':' || field, ''), ',' ORDER BY act) FROM curation_log WHERE ((act, place_id) = ('stated', (SELECT place FROM n_towers WHERE ord = 1)) AND field = 'crowding') OR (act, place_id) = ('identifier_settled', :n_ref1)), 'identifier_settled,stated:crowding');
-- a trip that no longer fits is read from one view. The Twin Towers of the World Trade Center (opened 4 April 1973,
-- destroyed 11 September 2001): a 2002 trip saved while the catalogue knew no end is flagged once it does
BEGIN;
SELECT t_place() AS n_wtc \gset
SELECT t_record(12, 'Q' || (7260000 + :n_wtc), :n_wtc) AS n_wtc_rec \gset
SELECT t_say(:n_wtc_rec, 'name', 'Twin Towers of the World Trade Center');
SELECT t_say(:n_wtc_rec, 'location', pt(-74.0134, 40.7116));
SELECT t_say(:n_wtc_rec, 'stood', NULL, NULL, '1973-04-04');
COMMIT;
INSERT INTO visits (user_id, place_id) VALUES (3, :n_wtc) RETURNING id AS n_wtc_visit \gset
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:n_wtc_visit, '2002'), (:n_wtc_visit, '1999-06');
SELECT t_say(:n_wtc_rec, 'stood', NULL, NULL, '1973-04-04', '2001-09-11', rsn => 'destroyed');
SELECT expect('statements-142 the 2002 trip no longer fits and is flagged, kept; the 1999 one fits',
  (SELECT string_agg(trip_date, ',') FROM visit_trips_unfit WHERE visit_id = :n_wtc_visit) || '/' || (SELECT count(*) FROM visit_trips WHERE visit_id = :n_wtc_visit), '2002/2');
-- a sighting with no venue needs one venue that held the work then: The Concert hung at the Isabella Stewart Gardner
-- Museum from its opening in 1903 until the theft of 18 March 1990
BEGIN;
SELECT t_place() AS n_gardner \gset
SELECT t_record(12, 'Q' || (7260000 + :n_gardner), :n_gardner) AS n_gardner_rec \gset
SELECT t_say(:n_gardner_rec, 'name', 'Isabella Stewart Gardner Museum');
SELECT t_say(:n_gardner_rec, 'location', pt(-71.0991, 42.3382));
SELECT t_say(:n_concert_rec, 'held_at', :n_gardner::text, NULL, '1903', skey => 'gardner');
COMMIT;
INSERT INTO visits (user_id, work_id) VALUES (3, :n_concert) RETURNING id AS n_concert_visit \gset
INSERT INTO visit_trips (visit_id, trip_date, at_place_id) VALUES (:n_concert_visit, '1995', :n_gardner);
SELECT t_say(:n_concert_rec, 'held_at', :n_gardner::text, NULL, '1903', '1990-03-18', skey => 'gardner');
SELECT expect('statements-143 after the theft is known, a 1995 sighting at the Gardner is flagged', (SELECT string_agg(trip_date, ',') FROM visit_trips_unfit WHERE visit_id = :n_concert_visit), '1995');
SELECT expect_error('statements-144 a 2020 sighting with no venue is refused: no venue held it', format('INSERT INTO visit_trips (visit_id, trip_date) VALUES (%s, %L)', :n_concert_visit, '2020'), '23514');
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:n_concert_visit, '1985');
SELECT expect('statements-145 a 1985 sighting with no venue fits: one venue held it', (SELECT count(*) FROM visit_trips WHERE visit_id = :n_concert_visit AND trip_date = '1985')::text, '1');
-- (Q4) replication mode is no path of the application: its role cannot set it; the owner who can is the operator,
-- outside the rules (triggers are ORIGIN), as a logical subscriber's apply is
SET ROLE tyr_app;
SELECT expect_error('statements-146 the application''s role cannot turn the triggers off', 'SET session_replication_role = replica', '42501');
RESET ROLE;
BEGIN;
SET LOCAL session_replication_role = replica;
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:n_concert_visit, '2020');
SELECT expect('statements-147 the operator''s replica mode is outside the rules, as DISABLE TRIGGER is: a 2020 sighting with no venue is applied as sent, as a subscriber applies its publisher''s rows',
  (SELECT count(*) FROM visit_trips WHERE visit_id = :n_concert_visit AND trip_date = '2020')::text, '1');
ROLLBACK;
SELECT expect('statements-148 the mode is back as found, and the sighting with it', current_setting('session_replication_role')
  || '/' || (SELECT count(*) FROM visit_trips WHERE visit_id = :n_concert_visit AND trip_date = '2020'), 'origin/0');
-- Nelson's Pillar was destroyed by a bomb and its stump demolished by the army; a run restating "destroyed" as
-- "demolished" writes a version, the same again none
SELECT t_run(6) AS n_nelson_run2 \gset
SELECT expect('statements-149 a new reason is a new version; restated, it is not',
  (t_say(:n_nelson_rec, 'stood', NULL, NULL, '1809', '1966-03-08', rsn => 'demolished') IS NOT NULL) || '/'
  || (t_say(:n_nelson_rec, 'stood', NULL, NULL, '1809', '1966-03-08', rsn => 'demolished') IS NULL), 'true/true');
SELECT expect_error('statements-150 an ending word outside the vocabulary is refused', format('SELECT t_say(%s, %L, NULL, NULL, %L, %L, rsn => %L)', :n_nelson_rec, 'stood', '1809', '1966-03-08', 'blown-up-by-nonsense'), '23514');
-- an OpenStreetMap tag is a claim, not evidence (ADR-0059 d2): the Pergamon Museum's tourism=museum
SELECT t_record(13, 'way/' || (7260000 + :n_perg), :n_perg) AS n_perg_osm \gset
SELECT t_say(:n_perg_osm, 'osm_tag', 'tourism=museum', skey => 'tourism');
SELECT t_arrive(:n_perg_osm, 'accepted');
SELECT expect('statements-151 the tag is a statement of OpenStreetMap''s', (SELECT source_id || ':' || value_code FROM eligible_versions WHERE place_id = :n_perg AND field = 'osm_tag'), '13:tourism=museum');
-- a construction start (#2008): the Sagrada Família, building since 19 March 1882, stands and is offered
BEGIN;
SELECT t_place() AS n_sagrada \gset
SELECT t_record(4, 'Q' || (7260000 + :n_sagrada), :n_sagrada) AS n_sagrada_rec \gset
SELECT t_say(:n_sagrada_rec, 'name', 'Sagrada Família');
SELECT t_say(:n_sagrada_rec, 'location', pt(2.1744, 41.4036));
SELECT t_say(:n_sagrada_rec, 'construction', NULL, NULL, '1882-03-19');
SELECT t_say(:n_sagrada_rec, 'admission', 'admitted', 4);
COMMIT;
SELECT t_arrive(:n_sagrada_rec, 'accepted');
SELECT expect('statements-152 under construction since 1882 and a place of worship today',
  (SELECT (valid @> today_day())::text FROM shown_claims WHERE place_id = :n_sagrada AND field = 'construction') || '/' || offered(:n_sagrada, 4, today_day()), 'true/true');
-- the Iconic badge is a work's: no membership carries it
SELECT expect('statements-153 works have is_iconic, memberships none',
  (SELECT string_agg(table_name::text, ',' ORDER BY table_name) FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'is_iconic' AND table_name IN ('works', 'memberships')), 'works');

-- the Pergamon Museum is closed from 2023-10-23 until 2027 (an Art Museums record, fixture item), and the Pergamon
-- Altar inside it is held there since 1930
BEGIN;
SELECT t_place() AS k_pmus \gset
SELECT t_run(2) AS k_am_run \gset
SELECT t_record(2, 'Q' || (7100000 + 5), :k_pmus) AS k_pmus_rec \gset
SELECT t_say(:k_pmus_rec, 'name', 'Pergamon Museum');
SELECT t_say(:k_pmus_rec, 'location', pt(13.3966, 52.5212));
SELECT t_say(:k_pmus_rec, 'stood', NULL, NULL, '1930');
SELECT t_say(:k_pmus_rec, 'admission', 'admitted', 2, rsn => 'admitted-by-readers');
SELECT t_work() AS k_altar \gset
SELECT t_record(12, 'Q' || (7100000 + 6), NULL, :k_altar) AS k_altar_rec \gset
SELECT t_say(:k_altar_rec, 'name', 'Pergamon Altar');
SELECT t_say(:k_altar_rec, 'held_at', :'k_pmus', vfrom => '1930', skey => 'pergamon-museum');
COMMIT;
SELECT t_arrive(:k_pmus_rec, 'accepted');
SELECT day_label(today_day() + 365) AS k_pmus_reopens, today_day() + 730 AS k_pmus_open \gset
SELECT t_say(:k_pmus_rec, 'closure', NULL, NULL, '2023-10-23', :'k_pmus_reopens') AS k_pmus_closure \gset
SELECT expect('statements-154 a closure waits for a curator, whatever the source', (SELECT status FROM claim_versions WHERE id = :k_pmus_closure) || '/' || (SELECT ask FROM queue WHERE version_id = :k_pmus_closure), 'proposed/proposal');
SELECT t_answer(:k_pmus_closure, 'accepted');
SELECT expect('statements-155 accepted: the museum stays in the list, marked closed today and not a year after it reopens', offered(:k_pmus, 2, today_day()) || '/' || (SELECT (closed_days @> today_day())::text || '/' || (closed_days @> :k_pmus_open) FROM memberships WHERE place_id = :k_pmus AND kind_id = 2), 'true/true/false');
INSERT INTO visits (user_id, work_id) VALUES (:k_trav, :k_altar) RETURNING id AS k_v_altar \gset
SELECT expect_error('statements-156 the Pergamon Altar seen at its museum in June 2025, while it is closed, is refused', format('INSERT INTO visit_trips (visit_id, trip_date, at_place_id) VALUES (%s, %L, %s)', :k_v_altar, '2025-06', :k_pmus), '23514');
INSERT INTO visit_trips (visit_id, trip_date, at_place_id) VALUES (:k_v_altar, '2023-06', :k_pmus);
SELECT expect('statements-157 seen there in June 2023, before the closure, fits', (SELECT count(*) FROM visit_trips WHERE visit_id = :k_v_altar)::text, '1');

-- The Concert (fixture item) hung in the Gardner until its theft on 1990-03-18, an end with no start
BEGIN;
SELECT t_place() AS k_gardner \gset
SELECT t_say(t_cur(:k_gardner), 'name', 'Isabella Stewart Gardner Museum');
SELECT t_work() AS k_concert \gset
SELECT t_record(12, 'Q' || (7100000 + 7), NULL, :k_concert) AS k_concert_rec \gset
SELECT t_say(:k_concert_rec, 'name', 'The Concert');
SELECT t_say(:k_concert_rec, 'held_at', :'k_gardner', vuntil => '1990-03-18', skey => 'gardner');
COMMIT;
INSERT INTO visits (user_id, work_id) VALUES (:k_trav, :k_concert) RETURNING id AS k_v_concert \gset
INSERT INTO visit_trips (visit_id, trip_date, at_place_id) VALUES (:k_v_concert, '1985', :k_gardner);
SELECT expect('statements-158 The Concert seen at the Gardner in 1985 fits', (SELECT count(*) FROM visit_trips WHERE visit_id = :k_v_concert)::text, '1');
SELECT expect_error('statements-159 seen in 2020 with no venue, when no museum held it, is refused', format('INSERT INTO visit_trips (visit_id, trip_date) VALUES (%s, %L)', :k_v_concert, '2020'), '23514');

-- a trip to the Museu Nacional in May 2019 is saved; then its Art Museums record gives the fire of 2018-09-02 as its
-- end (fixture item)
BEGIN;
SELECT t_place() AS k_mn \gset
SELECT t_record(2, 'Q' || (7100000 + 8), :k_mn) AS k_mn_rec \gset
SELECT t_say(:k_mn_rec, 'name', 'Museu Nacional');
SELECT t_say(:k_mn_rec, 'location', pt(-43.2263, -22.9056));
SELECT t_say(:k_mn_rec, 'admission', 'admitted', 2, rsn => 'admitted-by-readers');
SELECT t_say(:k_mn_rec, 'stood', NULL, NULL, '1818', skey => '1818');
COMMIT;
SELECT t_arrive(:k_mn_rec, 'accepted');
INSERT INTO visits (user_id, place_id) VALUES (:k_trav, :k_mn) RETURNING id AS k_v_mn \gset
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:k_v_mn, '2019-05') RETURNING id AS k_t_mn \gset
SELECT t_say(:k_mn_rec, 'stood', NULL, NULL, '1818', '2018-09-02', skey => '1818', rsn => 'destroyed') AS k_mn_end \gset
SELECT expect('statements-160 the end of a museum readers see today waits for a curator, as a change', (SELECT status FROM claim_versions WHERE id = :k_mn_end) || '/' || (SELECT ask FROM queue WHERE version_id = :k_mn_end) || '/' || offered(:k_mn, 2, today_day()), 'proposed/change/true');
SELECT t_answer(:k_mn_end, 'accepted');
SELECT expect('statements-161 accepted: no longer offered; the 2019 trip is kept and listed as no longer fitting', offered(:k_mn, 2, today_day()) || '/' || (SELECT count(*) FROM visit_trips WHERE id = :k_t_mn) || '/' || (SELECT count(*) FROM visit_trips_unfit WHERE trip_id = :k_t_mn), 'false/1/1');
UPDATE visit_trips SET updated_at = now() WHERE id = :k_t_mn;
SELECT expect('statements-162 the traveller can still touch the trip: a fit is checked when its date or referent moves', (SELECT count(*) FROM visit_trips WHERE id = :k_t_mn AND updated_at > created_at)::text, '1');

-- Frick Madison, open as the Frick Collection's museum from 2021-03-18, closed on 2024-03-03 while the Breuer building
-- stands (fixture item, the closing in Art Museums only)
BEGIN;
SELECT t_place() AS k_frick \gset
SELECT t_record(2, 'Q' || (7100000 + 9), :k_frick) AS k_frick_rec \gset
SELECT t_say(:k_frick_rec, 'name', 'Frick Madison');
SELECT t_say(:k_frick_rec, 'location', pt(-73.9636, 40.7732));
SELECT t_say(:k_frick_rec, 'admission', 'admitted', 2, rsn => 'admitted-by-readers');
COMMIT;
SELECT t_arrive(:k_frick_rec, 'accepted');
SELECT t_say(:k_frick_rec, 'stood', NULL, 2, '2021-03-18', '2024-03-03', rsn => 'closed') AS k_frick_end \gset
SELECT expect('statements-163 an end that hides a museum readers see today waits for a curator', (SELECT status FROM claim_versions WHERE id = :k_frick_end), 'proposed');
SELECT t_answer(:k_frick_end, 'accepted');
SELECT expect('statements-164 Frick Madison was an art museum in 2023, is not today, and says why', offered(:k_frick, 2, d('2023-01-01')) || '/' || offered(:k_frick, 2, today_day()) || '/' || (SELECT reason FROM shown_claims WHERE place_id = :k_frick AND kind_key = 2 AND field = 'stood'), 'true/false/closed');
INSERT INTO visits (user_id, place_id) VALUES (:k_trav, :k_frick) RETURNING id AS k_v_frick \gset
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:k_v_frick, '2025-04');
SELECT expect('statements-165 the building still stands: a 2025 trip to it fits', (SELECT count(*) FROM visit_trips WHERE visit_id = :k_v_frick)::text, '1');

-- the Museum of San Marco in Florence, in Art Museums and in Places of worship (fixture item): a closure in Art Museums
-- marks that list only, and an end there leaves the other
BEGIN;
SELECT t_place() AS k_sm \gset
SELECT t_record(2, 'Q' || (7100000 + 27), :k_sm) AS k_sm_am \gset
SELECT t_record(4, 'Q' || (7100000 + 27)) AS k_sm_pow \gset
SELECT t_say(:k_sm_am, 'name', 'Museum of San Marco');
SELECT t_say(:k_sm_am, 'location', pt(11.2590, 43.7781));
SELECT t_say(:k_sm_am, 'admission', 'admitted', 2, rsn => 'admitted-by-readers');
SELECT t_say(:k_sm_pow, 'admission', 'admitted', 4, rsn => 'admitted-by-readers');
COMMIT;
SELECT t_arrive(:k_sm_am, 'accepted');
SELECT t_arrive(:k_sm_pow, 'accepted');
SELECT t_say(:k_sm_am, 'closure', NULL, 2, '2026-01-01', (:this_year + 1) || '-06-30') AS k_sm_cl \gset
SELECT t_answer(:k_sm_cl, 'accepted');
SELECT expect('statements-166 a closure in Art Museums marks that list only, and both keep San Marco', (SELECT string_agg(kind_id || ':' || (closed_days @> today_day()) || ':' || (offered_days @> today_day()), ',' ORDER BY kind_id) FROM memberships WHERE place_id = :k_sm), '2:true:true,4:false:true');
SELECT t_say(:k_sm_am, 'stood', NULL, 2, NULL, '2026-06-30', rsn => 'closed') AS k_sm_end \gset
SELECT t_answer(:k_sm_end, 'accepted');
SELECT expect('statements-167 an end in Art Museums leaves it a place of worship today', offered(:k_sm, 2, today_day()) || '/' || offered(:k_sm, 4, today_day()), 'false/true');

-- Artsakh, a region closed on 2024-01-01 (fixture outline) through the region's key
INSERT INTO visits (user_id, region_key_id) VALUES (:k_trav, t_view_key(:k_artsakh)) RETURNING id AS k_v_art \gset
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:k_v_art, '2019-09');
SELECT expect('statements-168 a 2019 trip to Artsakh fits', (SELECT count(*) FROM visit_trips WHERE visit_id = :k_v_art)::text, '1');
SELECT expect_error('statements-169 a 2025 trip to Artsakh, which ended in 2024, is refused', format('INSERT INTO visit_trips (visit_id, trip_date) VALUES (%s, %L)', :k_v_art, '2025-05'), '23514');
SELECT expect_error('statements-170 Artsakh is not deleted while a traveller''s tick is on it', format('DELETE FROM regions WHERE id = %s', :k_artsakh), '23503');

-- "somewhere in Oceania, 2019" on a root region no other view holds: the delete of its view finds nowhere to move the
-- tick and is refused (ADR-0219 d6) through the region's key
INSERT INTO visits (user_id, region_key_id, notes) VALUES (:k_trav, t_view_key(:k_oceania), 'somewhere in Oceania, 2019') RETURNING id AS k_v_oce \gset
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:k_v_oce, '2019');
SELECT expect('statements-171 the view''s tick has nowhere to go', (SELECT count(*) || '/' || count(*) FILTER (WHERE to_region IS NULL) FROM move_view_ticks(:kvf)), '1/1');
SELECT expect_error('statements-172 so the delete of the view is refused', format('DELETE FROM world_views WHERE id = %s', :kvf), '23503');
SELECT expect('statements-173 and the tick and its 2019 trip are kept', (SELECT count(*) FROM visits v JOIN region_keys rk ON rk.id = v.region_key_id JOIN visit_trips t ON t.visit_id = v.id WHERE v.id = :k_v_oce AND rk.region_id = :k_oceania AND t.trip_date = '2019')::text, '1'); -- through the key
-- the default view is never deleted. the default view is the live release browsed as itself, no row of world_views, so
-- there is no row to delete; its by-region list is canon_listing
SELECT expect('statements-174 the default view is no world view row, so nothing deletes it', (SELECT count(*) FROM information_schema.columns WHERE table_name = 'world_views' AND column_name = 'is_default')::text, '0');

-- ---------------------------------------------------------------- the gate
-- the Hamburger Bahnhof, a museum since 1996 (fixture item) (ADR-0217 d3). An end its Art Museums record gives (fixture
-- date) would take it out of the list and waits for a curator, and a run cannot name it accepted; the station's own
-- dates on its Wikidata item end no last standing while the museum's 1996 stands, and pass
BEGIN;
SELECT t_place() AS k_hbf \gset
SELECT t_record(2, 'Q' || (7100000 + 10), :k_hbf) AS k_hbf_rec \gset
SELECT t_say(:k_hbf_rec, 'name', 'Hamburger Bahnhof – Nationalgalerie der Gegenwart');
SELECT t_say(:k_hbf_rec, 'location', pt(13.3717, 52.5284));
SELECT t_say(:k_hbf_rec, 'admission', 'admitted', 2, rsn => 'admitted-by-readers');
SELECT t_say(:k_hbf_rec, 'stood', NULL, NULL, '1996');
COMMIT;
SELECT t_arrive(:k_hbf_rec, 'accepted');
SELECT t_say(:k_hbf_rec, 'stood', NULL, NULL, '1996', '2024-12-31') AS k_hbf_end2 \gset
SELECT expect('statements-175 Art Museums'' end for the open museum waits for a curator, as a change', (SELECT status FROM claim_versions WHERE id = :k_hbf_end2) || '/' || (SELECT ask FROM queue WHERE version_id = :k_hbf_end2) || '/' || offered(:k_hbf, 2, today_day()), 'proposed/change/true');
SELECT t_say(t_record(12, 'Q' || (7100000 + 10)), 'stood', NULL, NULL, '1847', '1884') AS k_hbf_end12 \gset
SELECT expect('statements-176 the station''s end from the ungated Wikidata statements hides nothing while the museum''s own period stands: shown unasked, and the museum stays in the list (ADR-0217 d3)', (SELECT status FROM claim_versions WHERE id = :k_hbf_end12) || '/' || offered(:k_hbf, 2, today_day()), 'accepted/true');
SELECT expect_error('statements-177 a run naming such an end accepted is refused', format('INSERT INTO claim_versions (claim_id, valid_from, valid_until, status, asserted_run_id) SELECT id, %L, %L, %L, (SELECT max(id) FROM runs WHERE source_id = 2) FROM claims WHERE record_id = %s AND field = %L', '1996', '2023-12-31', 'accepted', :k_hbf_rec, 'stood'), '23514');

-- the Frontiers of the Roman Empire (whc 430ter) hold Hadrian's Wall, itself a series of the list's lines, and a third
-- line directly (lines and items are fixtures). Hadrian's Wall's "part of" is stated in the transaction that gives the
-- Frontiers their first part, so holds it and a curator accepts it
BEGIN;
SELECT t_place() AS k_fr \gset
SELECT t_say(t_record(1, '430ter', :k_fr), 'name', 'Frontiers of the Roman Empire');
SELECT t_place() AS k_hw \gset
SELECT t_say(t_record(12, 'Q' || (7100000 + 15), :k_hw), 'name', 'Hadrian''s Wall');
SELECT t_say(t_record(12, 'Q' || (7100000 + 15)), 'part_of', :'k_fr', skey => 'p361', rl => 'component') AS k_hw_v \gset
SELECT t_place() AS k_h1 \gset
SELECT t_say(t_record(10, '430ter-001#1', :k_h1), 'part_of', :'k_hw', skey => '430ter', rl => 'component');
SELECT t_place() AS k_h2 \gset
SELECT t_say(t_record(10, '430ter-002#1', :k_h2), 'part_of', :'k_hw', skey => '430ter', rl => 'component');
SELECT t_place() AS k_g1 \gset
SELECT t_say(t_record(10, '430ter-020#1', :k_g1), 'part_of', :'k_fr', skey => '430ter', rl => 'component');
COMMIT;
SELECT expect('statements-178 Hadrian''s Wall as a part of the Frontiers, which had no part yet, waits for a curator', (SELECT status FROM claim_versions WHERE id = :k_hw_v), 'proposed');
SELECT t_answer(:k_hw_v, 'accepted');
SELECT expect('statements-179 the Frontiers count three lines through the Wall, and the Wall two', (SELECT count(*) FROM whole_leaves WHERE whole_id = :k_fr) || '/' || (SELECT count(*) FROM whole_leaves WHERE whole_id = :k_hw), '3/2');
BEGIN;
SELECT t_place() AS k_house \gset
SELECT t_run(5) AS k_arch_run \gset
SELECT t_record(5, 'Q' || (7100000 + 16), :k_house) AS k_house_rec \gset
SELECT t_say(:k_house_rec, 'name', 'Housesteads Roman Fort');
SELECT t_say(:k_house_rec, 'admission', 'admitted', 5, rsn => 'admitted-by-readers');
COMMIT;
SELECT t_arrive(:k_house_rec, 'accepted');
SELECT t_say(:k_house_rec, 'part_of', :'k_hw', skey => 'p361', rl => 'component') AS k_house_v \gset
SELECT expect('statements-180 Housesteads, from the gated Archaeology source, as a part of the Wall whose parts are confirmed: a claim with no card', (SELECT status FROM claim_versions WHERE id = :k_house_v) || '/' || (SELECT count(*) FROM queue WHERE version_id = :k_house_v), 'accepted/0');
SELECT expect('statements-181 the Wall counts three and the Frontiers four', (SELECT count(*) FROM whole_leaves WHERE whole_id = :k_hw) || '/' || (SELECT count(*) FROM whole_leaves WHERE whole_id = :k_fr), '3/4');
-- a traveller ticks the whole itself
INSERT INTO visits (user_id, place_id) VALUES (:k_trav, :k_fr);
SELECT expect('statements-182 a tick on the Frontiers as a whole is kept', (SELECT count(*) FROM visits WHERE user_id = :k_trav AND place_id = :k_fr)::text, '1');

-- the Guggenheim, admitted, then refused by a rule change on the next run (fixture item): out of Art Museums, offered
-- on no day
BEGIN;
SELECT t_place() AS k_gug \gset
SELECT t_record(2, 'Q' || (7100000 + 17), :k_gug) AS k_gug_rec \gset
SELECT t_say(:k_gug_rec, 'name', 'Solomon R. Guggenheim Museum');
SELECT t_say(:k_gug_rec, 'admission', 'admitted', 2, rsn => 'admitted-by-readers');
COMMIT;
SELECT t_arrive(:k_gug_rec, 'accepted');
SELECT t_say(:k_gug_rec, 'admission', 'refused', 2, rsn => 'rule-change');
SELECT expect('statements-183 refused by the rule: out of the kind on every day', (SELECT state || '/' || isempty(offered_days) FROM memberships WHERE place_id = :k_gug AND kind_id = 2), 'refused/true');

-- Sceilg Mhichíl (whc 757) is open from mid-May to the end of September when the sea allows a landing (fixture dates):
-- a season and its rule wait for a curator, and a season that is not a window is refused
BEGIN;
SELECT t_place() AS k_skellig \gset
SELECT t_record(1, '757', :k_skellig) AS k_skellig_rec \gset
SELECT t_say(:k_skellig_rec, 'name', 'Sceilg Mhichíl');
SELECT t_say(:k_skellig_rec, 'listed', NULL, 1, '1996');
COMMIT;
SELECT t_say(:k_skellig_rec, 'season', 'open:05-15/09-30', skey => 's1') AS k_season_v \gset
SELECT t_say(:k_skellig_rec, 'season_rule', 'landings only when the sea allows') AS k_rule_v \gset
SELECT expect('statements-184 the season and its rule wait for a curator', (SELECT string_agg(status, ',' ORDER BY id) FROM claim_versions WHERE id IN (:k_season_v, :k_rule_v)), 'proposed,proposed');
SELECT expect_error('statements-185 a season that is no window of days is refused', format('SELECT t_say(%s, %L, %L, skey => %L)', :k_skellig_rec, 'season', 'open:May-September', 's2'), '23514');

-- Hagia Sophia, a mosque from 1453 to the decree of 24 November 1934, a museum from 1 February 1935 to 23 July 2020 and
-- a mosque again since 2020-07-24 (fixture item): each named use waits for a curator
BEGIN;
SELECT t_place() AS k_hs \gset
SELECT t_record(12, 'Q' || (7100000 + 21), :k_hs) AS k_hs_rec \gset
SELECT t_say(:k_hs_rec, 'name', 'Hagia Sophia');
COMMIT;
SELECT t_say(:k_hs_rec, 'use', 'mosque', NULL, '1453-05-29', '1934-11-24', skey => 'u1') AS k_hs_v1 \gset
SELECT t_say(:k_hs_rec, 'use', 'museum', NULL, '1935-02-01', '2020-07-23', skey => 'u2') AS k_hs_v2 \gset
SELECT t_say(:k_hs_rec, 'use', 'mosque', NULL, '2020-07-24', skey => 'u3') AS k_hs_v3 \gset
SELECT expect('statements-186 each use waits for a curator', (SELECT count(*) FROM queue WHERE version_id IN (:k_hs_v1, :k_hs_v2, :k_hs_v3) AND ask = 'proposal')::text, '3');
SELECT t_answer(:k_hs_v1, 'accepted');
SELECT t_answer(:k_hs_v2, 'accepted');
SELECT expect('statements-187 Hagia Sophia was a museum in 2010', (SELECT string_agg(value_text, ',') FROM shown_claims WHERE place_id = :k_hs AND field = 'use' AND shown_days @> d('2010-01-01')), 'museum');
-- (the third use is answered by the curator erased below, K accounts)
SELECT expect('statements-188 the registry holds what a place commemorates and depicts', (SELECT string_agg(name, ',' ORDER BY name) FROM fields WHERE name IN ('commemorates', 'depicts')), 'commemorates,depicts');

-- Nelson's Pillar, 1809 until it was blown up on 1966-03-08 (fixture item): an ending word outside the vocabulary is
-- refused, and a new word is a new version
BEGIN;
SELECT t_place() AS k_np \gset
SELECT t_record(12, 'Q' || (7100000 + 24), :k_np) AS k_np_rec \gset
SELECT t_say(:k_np_rec, 'name', 'Nelson''s Pillar');
COMMIT;
SELECT expect_error('statements-189 an ending word nobody knows is refused', format('SELECT t_say(%s, %L, NULL, NULL, %L, %L, rsn => %L)', :k_np_rec, 'stood', '1809', '1966-03-08', 'blown-up-by-nonsense'), '23514');
SELECT expect_error('statements-190 so is a misspelt one', format('SELECT t_say(%s, %L, NULL, NULL, %L, %L, rsn => %L)', :k_np_rec, 'stood', '1809', '1966-03-08', 'demolised'), '23514');
SELECT t_say(:k_np_rec, 'stood', NULL, NULL, '1809', '1966-03-08', rsn => 'destroyed');
SELECT expect('statements-191 "destroyed" restated as "demolished" is a new version', (SELECT t_say(:k_np_rec, 'stood', NULL, NULL, '1809', '1966-03-08', rsn => 'demolished') IS NOT NULL)::text, 'true');

-- a work has no description of its own (the screens show none, fixture item)
BEGIN;
SELECT t_work() AS k_lisa \gset
SELECT t_record(12, 'Q' || (7100000 + 25), NULL, :k_lisa) AS k_lisa_rec \gset
SELECT t_say(:k_lisa_rec, 'name', 'Mona Lisa');
COMMIT;
SELECT expect_error('statements-192 a description stated of a work is refused', format('SELECT t_say(%s, %L, %L)', :k_lisa_rec, 'description', 'painting by Leonardo da Vinci'), '23514');
-- the Mona Lisa, begun in 1503, states its year stood is scoped any_or_kind, so a work states the year it was begun
-- (claim_scope_fits)
SELECT t_say(:k_lisa_rec, 'stood', NULL, NULL, '1503') AS k_lisa_year \gset
SELECT expect('statements-193 the Mona Lisa states the year it was begun, 1503', (SELECT status || '/' || valid_from FROM claim_versions WHERE id = :k_lisa_year), 'accepted/1503');

-- a picture we host needs its credit (ADR-0043); a Flickr picture is refused even with one, a Commons file with one is
-- taken (fixture files)
BEGIN;
SELECT t_place() AS k_pic \gset
SELECT t_say(t_cur(:k_pic), 'name', 'A place with a picture (fixture)');
COMMIT;
SELECT expect_error('statements-194 a hosted picture with no credit is refused', format('SELECT t_say(t_cur(%s), %L, %L)', :k_pic, 'picture', '/images/k-7100026.jpg'), '23514');
SELECT t_say(t_cur(:k_pic), 'picture', '/images/k-7100026.jpg', cr => '{"author":"K curator","license":"CC BY 4.0","licenseUrl":null,"detailsUrl":null}');
SELECT expect('statements-195 with its credit it is shown, credited', (SELECT picture_url || ' / ' || (picture_credit ->> 'author') FROM places WHERE id = :k_pic), '/images/k-7100026.jpg / K curator');
SELECT expect_error('statements-196 a Flickr picture is refused even with a credit', format('SELECT t_say(t_record(12, %L, %s), %L, %L, cr => %L::jsonb)', 'Q' || (7100000 + 26), :k_pic, 'picture', 'https://live.staticflickr.com/65535/1_x.jpg', '{"author": "fixture"}'), '23514');
SELECT t_say(t_record(12, 'Q' || (7100000 + 26), :k_pic), 'picture', 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Fixture.jpg', cr => '{"author":"fixture","license":null,"licenseUrl":null,"detailsUrl":null}') AS k_pic_v \gset
SELECT expect('statements-197 a Commons file with its credit is taken', (SELECT status FROM claim_versions WHERE id = :k_pic_v), 'accepted');

-- Maman, a Public art place (gated, fixture item), made by Louise Bourgeois
BEGIN;
SELECT t_place() AS k_maman \gset
SELECT t_run(3) AS k_pa_run \gset
SELECT t_record(3, 'Q' || (7100000 + 29), :k_maman) AS k_maman_rec \gset
SELECT t_say(:k_maman_rec, 'name', 'Maman');
SELECT t_say(:k_maman_rec, 'admission', 'admitted', 3, rsn => 'admitted-by-readers');
COMMIT;
SELECT t_arrive(:k_maman_rec, 'accepted');
SELECT t_say(:k_maman_rec, 'maker', 'Louise Bourgeois', skey => 'p170', rl => 'creator') AS k_maman_v \gset
SELECT expect('statements-198 a gated source''s maker of a place waits for a curator', (SELECT status FROM claim_versions WHERE id = :k_maman_v), 'proposed');
SELECT t_answer(:k_maman_v, 'accepted');
SELECT expect('statements-199 accepted: Maman''s creator is Louise Bourgeois', (SELECT value_text || '/' || role FROM shown_claims WHERE place_id = :k_maman AND field = 'maker'), 'Louise Bourgeois/creator');

-- Yellowstone's north entrance (fixture item and point) is an arrival point, not a stop with a role
BEGIN;
SELECT t_place() AS k_yell \gset
SELECT t_record(12, 'Q' || (7100000 + 30), :k_yell) AS k_yell_rec \gset
SELECT t_say(:k_yell_rec, 'name', 'Yellowstone National Park');
-- the park's coordinate: a place with none is of shape none, and an arrival point it is given is kept and not read (ADR-0218 d3, d7)
SELECT t_say(:k_yell_rec, 'location', pt(-110.5885, 44.4280));
-- an arrival point has a role, and a source's is a proposal a curator answers (ADR-0218 d7)
SELECT t_say(:k_yell_rec, 'arrival_point', pt(-110.70, 45.03), skey => 'north', rl => 'entrance') AS k_yell_v \gset
COMMIT;
SELECT expect('statements-200 an arrival point is proposed', (SELECT status FROM claim_versions WHERE id = :k_yell_v), 'proposed');
SELECT t_answer(:k_yell_v, 'accepted');
SELECT expect('statements-201 a curator''s answer stores it', (SELECT status FROM claim_versions WHERE id = :k_yell_v), 'accepted');
SELECT expect_error('statements-202 a stop with the role entrance is refused', format('SELECT t_say(%s, %L, %L, rl => %L, skey => %L)', :k_yell_rec, 'stop', pt(-110.70, 45.03), 'entrance', 'north'), '23514');

-- a monument's dedication (fixture items: the monument and the item it names)
BEGIN;
SELECT t_place() AS k_ded \gset
SELECT t_record(12, 'Q' || (7100000 + 31), :k_ded) AS k_ded_rec \gset
SELECT t_say(:k_ded_rec, 'name', 'A memorial (fixture)');
SELECT t_say(:k_ded_rec, 'dedicated_to', 'Q' || (7100000 + 32), skey => 'p825') AS k_ded_v \gset
COMMIT;
SELECT expect('statements-203 a dedication is stored and shown', (SELECT value_item FROM shown_claims WHERE place_id = :k_ded AND field = 'dedicated_to'), 'Q' || (7100000 + 32));

-- Museum Island (whc 896) with the Pergamon Museum as its part. The museum's "part of" names an island with no part
-- yet: holds it, and a curator accepts it
BEGIN;
SELECT t_place() AS k_island \gset
SELECT t_record(1, '896', :k_island) AS k_island_rec \gset
SELECT t_say(:k_island_rec, 'name', 'Museumsinsel (Museum Island), Berlin');
SELECT t_say(:k_island_rec, 'location', pt(13.3986, 52.5210));
SELECT t_say(:k_island_rec, 'listed', NULL, 1, '1999');
COMMIT;
SELECT t_say(:k_pmus_rec, 'part_of', :'k_island', skey => 'p361', rl => 'component') AS k_pmus_po \gset
SELECT t_answer(:k_pmus_po, 'accepted');
SELECT expect('statements-204 Museum Island with a part and no outline is an area with a pin', (SELECT has_parts || '/' || shape || '/' || (location IS NOT NULL) FROM places WHERE id = :k_island), 'true/area/true');
SELECT t_say(:k_island_rec, 'outline', ST_AsText(box(13.392, 52.517, 13.402, 52.524)));
SELECT expect('statements-205 with its outline it keeps its pin', (SELECT shape || '/' || (location IS NOT NULL) || '/' || (outline IS NOT NULL) FROM places WHERE id = :k_island), 'area/true/true');

-- ---------------------------------------------------------------- curators, their acts and their accounts
-- a curator's act carries its reason (#863). A refusal does today:
SELECT expect_error('statements-206 a curator''s refusal of an arrival with no reason is refused', format('INSERT INTO curation_log (user_id, act, record_id) VALUES (1, %L, %s)', 'arrival_refused', :k_gug_rec), '23514');
-- and so must an addition, an override and an undo ("choosing a reason for a curator's act is required")
-- curation_log_reason_required names the refusals, withdrawals, statements, ranks, words on an identifier and undos
SELECT expect_error('statements-207 a curator''s statement with no reason is refused', format('INSERT INTO curation_log (user_id, act, place_id) VALUES (1, %L, %s)', 'stated', :k_pic), '23514');
-- the same CHECK
SELECT expect_error('statements-208 a curator''s ranking with no reason is refused', format('INSERT INTO curation_log (user_id, act, place_id) VALUES (1, %L, %s)', 'ranked', :k_pic), '23514');
-- the same CHECK
SELECT expect_error('statements-209 a curator''s undo with no reason is refused', format('INSERT INTO curation_log (user_id, act, place_id) VALUES (1, %L, %s)', 'undone', :k_pic), '23514');
-- the K curator undoes another curator's statement, and the undo names it
INSERT INTO curation_log (user_id, act, place_id, reason_code) VALUES (1, 'stated', :k_pic, 'source-text') RETURNING id AS k_log1 \gset
INSERT INTO curation_log (user_id, act, place_id, undoes_id, reason_code) VALUES (:k_cur, 'undone', :k_pic, :k_log1, 'other') RETURNING id AS k_log2 \gset
SELECT expect('statements-210 an undo names the other curator''s act it undoes', (SELECT (undoes_id = :k_log1 AND user_id <> 1)::text FROM curation_log WHERE id = :k_log2), 'true');

-- the K curator states a subtitle, answers Hagia Sophia's third use and ranks its statement, asks for the account to be
-- deleted, and is erased 14 days later
INSERT INTO claims (record_id, field) VALUES (t_cur(:k_gion), 'subtitle') RETURNING id AS k_cur_claim \gset
INSERT INTO claim_versions (claim_id, value_text, asserted_by) VALUES (:k_cur_claim, 'the festival of the Yasaka Shrine', :k_cur) RETURNING id AS k_cur_v \gset
UPDATE claim_versions SET status = 'accepted', decided_by = :k_cur WHERE id = :k_hs_v3;
UPDATE claims SET rank = 'preferred', ranked_by = :k_cur, ranked_at = now() WHERE id = (SELECT claim_id FROM claim_versions WHERE id = :k_hs_v3);
SELECT expect('statements-211 Hagia Sophia is a mosque today', (SELECT string_agg(value_text, ',') FROM shown_claims WHERE place_id = :k_hs AND field = 'use' AND shown_days @> today_day()), 'mosque');
UPDATE users SET deletion_requested_at = now() - interval '15 days' WHERE id = :k_cur;
DELETE FROM users WHERE id = :k_cur AND deletion_requested_at < now() - interval '14 days';
SELECT expect('statements-212 erased: the statement, the answer, the ranking and the log stay, naming no account', (SELECT (asserted_by IS NULL)::text FROM claim_versions WHERE id = :k_cur_v) || '/' || (SELECT (decided_by IS NULL)::text FROM claim_versions WHERE id = :k_hs_v3) || '/' || (SELECT rank || ':' || (ranked_by IS NULL) FROM claims WHERE id = (SELECT claim_id FROM claim_versions WHERE id = :k_hs_v3)) || '/' || (SELECT (user_id IS NULL)::text FROM curation_log WHERE id = :k_log2) || '/' || (SELECT count(*) FROM users WHERE id = :k_cur), 'true/true/preferred:true/true/0');
SELECT expect('statements-213 and what the curator said is still shown', (SELECT subtitle FROM places WHERE id = :k_gion), 'the festival of the Yasaka Shrine');
-- inside a transaction rolled back, with the K admin the only admin
BEGIN;
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000007100003', 'K admin', 'admin') RETURNING id AS k_adm \gset
UPDATE users SET role = 'curator' WHERE role = 'admin' AND id <> :k_adm;
SELECT expect_error('statements-214 the last admin is not demoted', format('UPDATE users SET role = %L WHERE id = %s', 'curator', :k_adm), '23514');
SELECT expect_error('statements-215 nor asks for the account to be deleted', format('UPDATE users SET deletion_requested_at = now() WHERE id = %s', :k_adm), '23514');
SELECT expect_error('statements-216 nor is erased', format('DELETE FROM users WHERE id = %s', :k_adm), '23514');
ROLLBACK;

-- ---------------------------------------------------------------- K cleanup: the block's traveller, views and divisions
DELETE FROM users WHERE id = :k_trav;
DELETE FROM world_views WHERE id IN (:kva, :kvb, :kvf);
DELETE FROM administrative_divisions WHERE id IN (7100002, 7100003);
DELETE FROM administrative_divisions WHERE id = 7100001;
SELECT expect('statements-217 the part leaves no account, view or division of its own', (SELECT count(*) FROM users WHERE uuid LIKE '00000000-0000-4000-8000-0000071000%') || '/' || (SELECT count(*) FROM world_views WHERE name LIKE 'K %') || '/' || (SELECT count(*) FROM administrative_divisions WHERE id BETWEEN 7100000 AND 7199999), '0/0/0');
SELECT expect('statements-218 an /images/ path that climbs out of /images/ is no picture (security rule 4)', is_picture_url('/images/../api/x.jpg')::text || '/' || is_picture_url('/images/./x.jpg')::text || '/' || is_picture_url('/images/sites/a.jpg')::text, 'false/false/true');
