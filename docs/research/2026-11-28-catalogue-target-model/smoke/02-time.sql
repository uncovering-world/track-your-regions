-- smoke/02-time.sql: Time (model.sql § 1): a date of the world is an EDTF-subset string, a period two of them and the
-- range of the days they cover (ADR-0217).
-- It runs under the provider's mirror, before the canon's first release.
-- It holds ADR-0214, ADR-0217, ADR-0218, ADR-0219.
-- Cases time-001 to time-053, time-101 to time-104, time-620 to time-621.
-- It needs from earlier files:
--   smoke/01-base.sql: the variable :wv
-- and smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- ---------------------------------------------------------------- time
SELECT expect('time-001 day 0 is 1970-01-01', civil_day(1970, 1, 1)::text, '0');
SELECT expect('time-002 Göbekli Tepe -9600~ is a day', day_label(edtf_day('-9600~', true)), '-9600-01-01');
SELECT expect('time-003 the 1960s end on 1969-12-31', day_label(edtf_day('196X', false)), '1969-12-31');
SELECT expect('time-004 a century', day_label(edtf_day('15XX', true)) || '/' || day_label(edtf_day('15XX', false)), '1500-01-01/1599-12-31');
SELECT expect('time-005 a trip of "1966" fits Nelson''s Pillar 1809-1966-03-08', (edtf_days('1966', '1966') && edtf_days('1809', '1966-03-08'))::text, 'true');
SELECT expect('time-006 a trip of 1970 does not', (edtf_days('1970', '1970') && edtf_days('1809', '1966-03-08'))::text, 'false');
SELECT expect('time-007 a date outside the subset is refused at the CHECK', edtf_ok('1966/03/08')::text, 'false');

-- ---------------------------------------------------------------- Liverpool, delisted on 21 July 2021
BEGIN;
SELECT t_place() AS liverpool \gset
SELECT t_record(1, '1150', :liverpool) AS liv_unesco \gset
SELECT t_say(:liv_unesco, 'name', 'Liverpool – Maritime Mercantile City');
SELECT t_say(:liv_unesco, 'listed', NULL, 1, '2004-07');
SELECT t_say(:liv_unesco, 'danger', NULL, 1, '2012-06', skey => '2012');
COMMIT;
-- the UNESCO run no longer lists it: the record is missing, and the run asks a curator
SELECT t_run(1) AS unesco_run2 \gset
BEGIN;
UPDATE records SET missing_since = '2021-07-29 10:00+00', last_seen_run_id = :unesco_run2 - 1 WHERE id = :liv_unesco;
INSERT INTO questions (ask, place_id, record_id, opener, opened_run_id) VALUES ('missing', :liverpool, :liv_unesco, 'run', :unesco_run2) RETURNING id AS liv_missing \gset
COMMIT;
SELECT expect('time-008 a World Heritage Site in 2015', offered(:liverpool, 1, d('2015-01-01'))::text, 'true');
SELECT expect('time-009 not today: the miss caps it, and no version holds the run''s date', offered(:liverpool, 1, today_day())::text || '/' || (SELECT count(*) FROM claim_versions v JOIN claims c ON c.id = v.claim_id WHERE c.place_id = :liverpool AND v.valid_until IS NOT NULL)::text, 'false/0');
-- Wikidata states the dates (#2643: the run does not write them); UNESCO's open listing outranks them until a curator prefers them
BEGIN;
SELECT t_run(12) AS wd_run \gset
SELECT t_record(12, 'Q990000002', :liverpool) AS liv_wd \gset
SELECT t_say(:liv_wd, 'listed', NULL, 1, '2004-07', '2021-07-21', skey => 'Q-liv$listed') AS liv_wd_listed \gset
SELECT t_say(:liv_wd, 'danger', NULL, 1, '2012-06', '2021-07-21', skey => 'Q-liv$danger') AS liv_wd_danger \gset
COMMIT;
SELECT expect('time-010 stated, not yet shown', (SELECT count(*) FROM shown_claims WHERE record_id = :liv_wd)::text, '0');
BEGIN;
SELECT t_rank(:liv_wd, 'listed', 'preferred', 1, 'Q-liv$listed');
SELECT t_rank(:liv_wd, 'danger', 'preferred', 1, 'Q-liv$danger');
-- a timed field is ranked per day, so a dated statement no longer erases another record's later days; the curator's
-- "ended" deprecates UNESCO's open listing and stay, which the list no longer states
SELECT t_rank(:liv_unesco, 'listed', 'deprecated', 1);
SELECT t_rank(:liv_unesco, 'danger', 'deprecated', 1, '2012');
UPDATE questions SET answer = 'ended', answered_by = 1, answered_at = now(), closed_at = now() WHERE id = :liv_missing;
COMMIT;
SELECT expect('time-011 listed on 21 July 2021, not on the 22nd', offered(:liverpool, 1, d('2021-07-21'))::text || '/' || offered(:liverpool, 1, d('2021-07-22'))::text, 'true/false');
SELECT expect('time-012 the section reads "delisted 21 July 2021"', (SELECT day_label(max(upper(r)) - 1) FROM memberships m, unnest(m.offered_days) r WHERE m.place_id = :liverpool AND m.kind_id = 1), '2021-07-21');
-- read through places_in_danger(), on the day asked
SELECT expect('time-013 in danger on a trip of 2015, not today', t_in_danger(:liverpool, d('2015-05-01'))::text || '/' || t_in_danger(:liverpool, today_day())::text, 'true/false');
SELECT expect('time-014 the shown dates are Wikidata''s', (SELECT string_agg(DISTINCT source_id::text, ',') FROM shown_claims WHERE place_id = :liverpool AND kind_key = 1 AND field IN ('listed', 'danger')), '12');

-- today (the suite's pinned day) and a timestamp's day are the same day count civil_day makes (both inlined date arithmetic)
SELECT expect('time-015 today_day() and utc_day() count days as civil_day() does',
  (today_day() = civil_day(extract(year FROM :'today'::date)::int, extract(month FROM :'today'::date)::int, extract(day FROM :'today'::date)::int)
   AND utc_day('2021-07-21 23:30+00') = d('2021-07-21') AND utc_day('1969-12-31 12:00+00') = -1)::text, 'true');

-- Fixture ids: Wikidata items 'Q' || (7400000 + place id) (a second item of one place: 7450000, a work's: 7480000),
-- World Heritage ids 7401-7409 and their lines; none is a real id. Every place made here is listed in q_places, and
-- every assertion reads those places only.
CREATE TEMP TABLE q_places (id int PRIMARY KEY, tag text NOT NULL);

-- ---------------------------------------------------------------- Rome at smoke size: what its lists read and write, a merge and a grouped settle
-- The fixture of Rome, at smoke size: six places of worship of a gated source near the centre (real churches, points to
-- about 100 m, items are fixtures). Four are accepted, one still waits on its arrival, and a chapel in a petrol station
-- is refused. Each states its picture with its own credit.
BEGIN;
SELECT t_run(4) AS q_pow_run1 \gset
CREATE TEMP TABLE q_rome AS
SELECT c.*, t_place() AS id FROM (VALUES
    (1, 'San Clemente al Laterano', 12.4975, 41.8894, 'surroundings', 'accepted'),
    (2, 'Santa Maria in Trastevere', 12.4700, 41.8894, 'world', 'accepted'),
    (3, 'San Pietro in Vincoli', 12.4930, 41.8937, 'surroundings', 'accepted'),
    (4, 'Sant''Agnese in Agone', 12.4729, 41.8987, 'surroundings', 'accepted'),
    (5, 'Santa Maria della Vittoria', 12.4943, 41.9046, 'surroundings', 'waiting'),
    (6, 'Fixture chapel in a petrol station', 12.5200, 41.8800, 'surroundings', 'refused')) c(n, nm, lon, lat, tier, answer);
INSERT INTO q_places SELECT id, 'rome ' || n FROM q_rome;
ALTER TABLE q_rome ADD COLUMN rec int;
UPDATE q_rome SET rec = t_record(4, 'Q' || (7400000 + id), id);
SELECT count(t_say(rec, 'name', nm)), count(t_say(rec, 'location', pt(lon, lat))), count(t_say(rec, 'type', 'church', 4)),
       count(t_say(rec, 'tier', tier, 4)), count(t_say(rec, 'admission', 'admitted', 4, rsn => 'admitted-by-readers')),
       count(t_say(rec, 'picture', 'https://commons.wikimedia.org/wiki/Special:FilePath/Fixture_church_' || n || '.jpg',
                   cr => jsonb_build_object('author', 'Fixture photographer ' || n, 'license', 'CC BY-SA 4.0', 'licenseUrl', NULL,
                                            'detailsUrl', 'https://commons.wikimedia.org/wiki/File:Fixture_church_' || n || '.jpg')))
  FROM q_rome;
COMMIT;
BEGIN;
SELECT count(*) FROM (SELECT t_arrive(rec, answer) FROM q_rome WHERE answer <> 'waiting') x;
COMMIT;
SELECT id AS q_clemente, rec AS q_clemente_rec FROM q_rome WHERE n = 1 \gset
SELECT id AS q_trastevere, rec AS q_trastevere_rec FROM q_rome WHERE n = 2 \gset
SELECT id AS q_vincoli, rec AS q_vincoli_rec FROM q_rome WHERE n = 3 \gset
SELECT id AS q_agnese, rec AS q_agnese_rec FROM q_rome WHERE n = 4 \gset
SELECT id AS q_vittoria, rec AS q_vittoria_rec FROM q_rome WHERE n = 5 \gset

-- Fixture ids use the base 7300000 (Q73…, whc 73NN, node/73…); values marked "fixture" are stand-ins chosen for the
-- test, not figures read from a source.


-- ---------------------------------------------------------------- a curator corrects one period
BEGIN;
SELECT t_run(12);
SELECT t_place() AS y1 \gset
SELECT t_record(12, 'Q7360001', :y1) AS bridge_rec \gset
SELECT t_say(:bridge_rec, 'name', 'London Bridge (1831, fixture item)');
SELECT t_say(:bridge_rec, 'location', pt(-0.0877, 51.5079), NULL, '1831', '1968', 'g-london');
SELECT t_say(:bridge_rec, 'location', pt(-114.347, 34.4717), NULL, '1971', NULL, 'g-havasu');
COMMIT;
SELECT t_say(t_cur(:y1), 'location', pt(-0.0880, 51.5081), NULL, '1831', '1968', '1831');
-- read the shown rule; reads the canon placement, under the GADM mirror
SELECT expect('time-016 the curator corrects only 1831-1968: the pin stays at Lake Havasu today', (SELECT round(ST_X(location)::numeric, 3)::text FROM places WHERE id = :y1), '-114.347');
SELECT expect('time-017 in London in 1900, in Mohave County in 1975: the 1971 placement is not erased', (SELECT string_agg(r.name || ':' || (pr.days @> d('1900-01-01')) || ':' || (pr.days @> d('1975-01-01')), ',' ORDER BY r.name) FROM place_view_regions pr JOIN regions r ON r.id = pr.region_id WHERE pr.place_id = :y1 AND r.world_view_id = :wv), 'London:true:false,Mohave County:false:true');
SELECT expect('time-018 the curator''s point shows for 1831-1968, Wikidata''s from 1971', (SELECT string_agg(source_id || ':' || (shown_days @> d('1900-01-01')) || ':' || (shown_days @> d('1975-01-01')), ',' ORDER BY source_id) FROM shown_claims WHERE place_id = :y1 AND field = 'location'), '11:true:false,12:false:true');

-- Fixture ids: Wikidata items are 'Q' || (7600000 + the place's id), OpenStreetMap nodes 'node/' || (7600000 + id),
-- World Heritage ids 7601 on, divisions 7600001 on: none of them a real id. Coordinates are a real place's where the
-- place is named, rounded; dates and figures marked fixture are not.

-- ---------------------------------------------------------------- the shown rule ranks a timed field per day
-- a curator corrects only the 1831-1968 point; Lake Havasu from 1971 stands
BEGIN;
SELECT t_place() AS r_lb \gset
SELECT t_record(12, 'Q' || (7600000 + :r_lb), :r_lb) AS r_lb_wd \gset
SELECT t_say(:r_lb_wd, 'name', 'London Bridge (1831)');
SELECT t_say(:r_lb_wd, 'location', pt(-0.0877, 51.5079), NULL, '1831', '1968', '1831');
SELECT t_say(:r_lb_wd, 'location', pt(-114.3474, 34.4716), NULL, '1971', NULL, '1971');
COMMIT;
SELECT t_say(t_cur(:r_lb), 'location', pt(-0.0880, 51.5081), NULL, '1831', '1968', '1831');
SELECT expect('time-019 a curator''s London point for 1831-1968 leaves the bridge at Lake Havasu today', (SELECT round(ST_X(location)::numeric, 2)::text FROM places WHERE id = :r_lb), '-114.35');
-- reads the canon placement on the days of each point
SELECT expect('time-020 in London in 1900, in Mohave County in 1975: the Arizona placement stays', (SELECT string_agg(r.name || ':' || (pr.days @> d('1900-01-01')) || ':' || (pr.days @> d('1975-01-01')), ',' ORDER BY r.name) FROM place_view_regions pr JOIN regions r ON r.id = pr.region_id WHERE pr.place_id = :r_lb AND r.world_view_id = :wv), 'London:true:false,Mohave County:false:true');
SELECT expect('time-021 1900 is shown by the curator''s point, 1975 by Wikidata''s', (SELECT string_agg(source_id::text, ',' ORDER BY source_id) FILTER (WHERE shown_days @> d('1900-01-01')) || '/' || string_agg(source_id::text, ',' ORDER BY source_id) FILTER (WHERE shown_days @> d('1975-01-01')) FROM shown_claims WHERE place_id = :r_lb AND field = 'location'), '11/12');
-- UNESCO's 1991-1998 stay (Dubrovnik's, under a fixture id) is shown on its days when a curator adds a second stay
-- (fixture dates)
BEGIN;
SELECT t_place() AS r_dub \gset
SELECT t_record(1, '7601', :r_dub) AS r_dub_whc \gset
SELECT t_say(:r_dub_whc, 'name', 'Old City of Dubrovnik (fixture id)');
SELECT t_say(:r_dub_whc, 'listed', NULL, 1, '1979', NULL, '1979');
SELECT t_say(:r_dub_whc, 'danger', NULL, 1, '1991', '1998', '1991');
COMMIT;
SELECT t_say(t_cur(:r_dub), 'danger', NULL, 1, '2012', '2014', '2012');
-- read through places_in_danger(), on the day asked
SELECT expect('time-022 in danger in 1995 and in 2013, not in 2005', t_in_danger(:r_dub, d('1995-06-01')) || '/' || t_in_danger(:r_dub, d('2013-06-01')) || '/' || t_in_danger(:r_dub, d('2005-06-01')), 'true/true/false');
-- a curator's "no value" with a period deletes exactly its days (fixture: "not in danger before 1992")
SELECT t_say(t_cur(:r_dub), 'danger', NULL, 1, '1991', '1991', 'not-1991', wd => true);
SELECT expect('time-023 a dated "no value" hides 1991 only: 1995 and 2013 stay', t_in_danger(:r_dub, d('1991-06-01')) || '/' || t_in_danger(:r_dub, d('1995-06-01')) || '/' || t_in_danger(:r_dub, d('2013-06-01')), 'false/true/true');

-- Fixture ids: a place's Wikidata item is 'Q' || (7260000 + its id), a work's 'Q' || (7270000 + its id), an item a
-- place commemorates or is dedicated to 'Q' || (7280000 + id); an OpenStreetMap way 'way/' || (7260000 + id); the World
-- Heritage references 7261 and 7262 are fixtures, and so is the kind row 50 (Caves), which stays. The two world views
-- made here are deleted at the end. Coordinates are the real places' to about 100 m unless marked otherwise.
\set ON_ERROR_STOP 1

-- ---------------------------------------------------------------- the shown rule keeps a place's other periods
-- The Cathedral of Christ the Saviour, Moscow: consecrated in 1883, blown up on 5 December 1931, consecrated again in
-- 2000. Places of worship's item states both periods, two slots of one record.
BEGIN;
SELECT t_place() AS n_cts \gset
SELECT t_record(4, 'Q' || (7260000 + :n_cts), :n_cts) AS n_cts_rec \gset
SELECT t_say(:n_cts_rec, 'name', 'Cathedral of Christ the Saviour');
SELECT t_say(:n_cts_rec, 'location', pt(37.6056, 55.7446));
SELECT t_say(:n_cts_rec, 'stood', NULL, NULL, '1883', '1931', skey => 'first', rsn => 'demolished');
SELECT t_say(:n_cts_rec, 'stood', NULL, NULL, '2000', skey => 'second');
SELECT t_say(:n_cts_rec, 'admission', 'admitted', 4);
COMMIT;
SELECT t_arrive(:n_cts_rec, 'accepted');
SELECT expect('time-024 two periods of one place: standing in 1900, gone in 1950, standing today, and a place of worship today',
  (SELECT (stood_days @> d('1900-06-01')) || '/' || (stood_days @> d('1950-06-01')) || '/' || (stood_days @> today_day())
     FROM places WHERE id = :n_cts) || '/' || offered(:n_cts, 4, today_day()), 'true/false/true/true');
-- a curator corrects the first end to the day: the correction is its own statement and deprecates only the statement it
-- corrects, so the second period stays shown
BEGIN;
SELECT t_rank(:n_cts_rec, 'stood', 'deprecated', NULL, 'first');
SELECT t_say(t_cur(:n_cts), 'stood', NULL, NULL, '1883', '1931-12-05', skey => '1', rsn => 'demolished');
COMMIT;
SELECT expect('time-025 the curator''s 5 December 1931: standing on the 4th, gone on the 20th, standing today, still offered',
  (SELECT (stood_days @> d('1931-12-04')) || '/' || (stood_days @> d('1931-12-20')) || '/' || (stood_days @> today_day())
     FROM places WHERE id = :n_cts) || '/' || offered(:n_cts, 4, today_day()), 'true/false/true/true');
-- a curator's period that covers the source's first one hides it without a rank, and the second stays
SELECT t_place() AS n_cts2 \gset
SELECT t_record(12, 'Q' || (7260000 + :n_cts2), :n_cts2) AS n_cts2_rec \gset
SELECT t_say(:n_cts2_rec, 'name', 'Cathedral of Christ the Saviour (second item, fixture)');
SELECT t_say(:n_cts2_rec, 'stood', NULL, NULL, '1883', '1931-12-05', skey => 'first');
SELECT t_say(:n_cts2_rec, 'stood', NULL, NULL, '2000', skey => 'second');
SELECT t_say(t_cur(:n_cts2), 'stood', NULL, NULL, '1883', '1931-12-06', skey => '1');
SELECT expect('time-026 a curator''s correction of the first period leaves the second: two periods, standing today',
  (SELECT (SELECT count(*) FROM unnest(stood_days))::text || '/' || (stood_days @> today_day()) FROM places WHERE id = :n_cts2), '2/true');
-- a trip is held to the periods: 1950 to neither, May 2019 to the second
INSERT INTO visits (user_id, place_id) VALUES (2, :n_cts) RETURNING id AS n_cts_visit \gset
SELECT expect_error('time-027 a trip of 1950 is refused: the cathedral stood in neither period then', format('INSERT INTO visit_trips (visit_id, trip_date) VALUES (%s, %L)', :n_cts_visit, '1950'), '23514');
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:n_cts_visit, '2019-05');
SELECT expect('time-028 a trip of May 2019 fits the second period', (SELECT count(*) FROM visit_trips WHERE visit_id = :n_cts_visit)::text, '1');
-- any timed field (London Bridge's two positions): a curator's London point for 1831-1968 leaves Wikidata's Lake Havasu
-- point from 1971 shown
BEGIN;
SELECT t_place() AS n_lb \gset
SELECT t_record(12, 'Q' || (7260000 + :n_lb), :n_lb) AS n_lb_rec \gset
SELECT t_say(:n_lb_rec, 'name', 'London Bridge (1831)');
SELECT t_say(:n_lb_rec, 'location', pt(-0.0877, 51.5079), NULL, '1831', '1968', skey => 'london');
SELECT t_say(:n_lb_rec, 'location', pt(-114.3474, 34.4716), NULL, '1971', NULL, skey => 'havasu');
COMMIT;
SELECT t_say(t_cur(:n_lb), 'location', pt(-0.0880, 51.5080), NULL, '1831', '1968', skey => '1');
SELECT expect('time-029 a curator''s London point leaves Lake Havasu: the pin is in Arizona today, the curator''s point in 1900',
  (SELECT round(ST_X(location)::numeric, 2)::text FROM places WHERE id = :n_lb) || '/'
  || (SELECT source_id || ':' || round(ST_X(value_geom)::numeric, 3) FROM shown_claims WHERE place_id = :n_lb AND field = 'location' AND shown_days @> d('1900-01-01')),
  '-114.35/11:-0.088');

-- every row it makes is its own (ids and QIDs from the base 7100000 are fixtures), it reads no global count and leaves
-- every global setting as it found it. Its views, divisions and the planned kind are removed at the end.
\set ON_ERROR_STOP 1

-- ---------------------------------------------------------------- K fixture: a curator, a traveller, divisions and views
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000007100001', 'K curator', 'curator') RETURNING id AS k_cur \gset
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000007100002', 'K traveller', 'user') RETURNING id AS k_trav \gset
-- the base fixture's Senegal, Egypt and Australia, grouped by three fixture views (a view groups canon regions)
INSERT INTO world_views (name, description) VALUES ('K view A', 'fixture regions of part k') RETURNING id AS kva \gset
INSERT INTO world_views (name, description) VALUES ('K view B', 'fixture regions of part k') RETURNING id AS kvb \gset
INSERT INTO world_views (name, description) VALUES ('K far view', 'fixture regions of part k') RETURNING id AS kvf \gset
INSERT INTO regions (world_view_id, name) VALUES (:kva, 'K Senegal A') RETURNING id AS k_sen_a \gset
INSERT INTO regions (world_view_id, name) VALUES (:kvb, 'K Senegal B') RETURNING id AS k_sen_b \gset
INSERT INTO regions (world_view_id, name) VALUES (:kva, 'K Egypt A') RETURNING id AS k_egy_a \gset
INSERT INTO regions (world_view_id, name) VALUES (:kva, 'K Australia A') RETURNING id AS k_aus_a \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES (:k_sen_a, 'mirror:SEN'), (:k_sen_b, 'mirror:SEN'), (:k_egy_a, 'mirror:EGY'), (:k_aus_a, 'mirror:AUS');
-- Artsakh, a region replaced as an entity on 2024-01-01 (ADR-0219 d6); a hand-drawn fixture box drawn as a member's
-- cut, closed with its period
SELECT w_draw(:kva, 'K Artsakh', box(46.3, 39.3, 47.1, 40.3), '2024-01-01') AS k_artsakh \gset
-- Wikivoyage's Oceania as a root region drawn by hand, which no other view holds
SELECT w_draw(:kvf, 'K Oceania', box(110.0, -50.0, 180.0, 0.0)) AS k_oceania \gset

-- ---------------------------------------------------------------- a tick and a trip against the days a referent stood
-- Old St. Peter's (fixture item), which stood from 0360 until it was demolished in 1506, is history and takes no tick,
-- dated or not
BEGIN;
SELECT t_place() AS k_oldsp \gset
SELECT t_record(12, 'Q' || (7100000 + 2), :k_oldsp) AS k_oldsp_rec \gset
SELECT t_say(:k_oldsp_rec, 'name', 'Old St. Peter''s Basilica');
SELECT t_say(:k_oldsp_rec, 'location', pt(12.4534, 41.9022));
SELECT t_say(:k_oldsp_rec, 'stood', NULL, NULL, '0360', '1506', rsn => 'demolished');
COMMIT;
SELECT expect_error('time-030 an undated tick on Old St. Peter''s, gone in 1506, is refused', format('INSERT INTO visits (user_id, place_id) VALUES (%s, %s)', :k_trav, :k_oldsp), '23514');

-- the Cathedral of Christ the Saviour stood 1883–1931-12-05 and stands again from 2000, two periods of one Places of
-- worship record (fixture item, slots by label)
BEGIN;
SELECT t_place() AS k_cts \gset
SELECT t_run(4) AS k_pow_run \gset
SELECT t_record(4, 'Q' || (7100000 + 3), :k_cts) AS k_cts_rec \gset
SELECT t_say(:k_cts_rec, 'name', 'Cathedral of Christ the Saviour');
SELECT t_say(:k_cts_rec, 'location', pt(37.6056, 55.7446));
SELECT t_say(:k_cts_rec, 'admission', 'admitted', 4, rsn => 'admitted-by-readers');
SELECT t_say(:k_cts_rec, 'stood', NULL, NULL, '1883', '1931-12-05', skey => '1883', rsn => 'destroyed');
SELECT t_say(:k_cts_rec, 'stood', NULL, NULL, '2000', skey => '2000');
COMMIT;
SELECT t_arrive(:k_cts_rec, 'accepted');
SELECT expect('time-031 Christ the Saviour did not stand in 1950 and stands today', (SELECT (stood_days @> d('1950-01-01'))::text || '/' || (stood_days @> today_day()) FROM places WHERE id = :k_cts), 'false/true');
SELECT expect('time-032 so it was no place of worship to visit in 1950, and is one today', offered(:k_cts, 4, d('1950-01-01')) || '/' || offered(:k_cts, 4, today_day()), 'false/true');
INSERT INTO visits (user_id, place_id) VALUES (:k_trav, :k_cts) RETURNING id AS k_v_cts \gset
SELECT expect_error('time-033 a trip there in 1990, when the site was a swimming pool, is refused', format('INSERT INTO visit_trips (visit_id, trip_date) VALUES (%s, %L)', :k_v_cts, '1990-08'), '23514');
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:k_v_cts, '2005-05');
SELECT expect('time-034 a trip in 2005 fits', (SELECT count(*) FROM visit_trips WHERE visit_id = :k_v_cts AND trip_date = '2005-05')::text, '1');

-- the Jeddah Tower stands from 2028 (fixture date): a tower to visit only then
BEGIN;
SELECT t_place() AS k_jed \gset
SELECT t_run(7) AS k_tow_run \gset
SELECT t_record(7, 'Q' || (7100000 + 4), :k_jed) AS k_jed_rec \gset
SELECT t_say(:k_jed_rec, 'name', 'Jeddah Tower');
SELECT t_say(:k_jed_rec, 'admission', 'admitted', 7, rsn => 'admitted-by-readers');
SELECT day_label(today_day() + 730) AS k_jed_from, today_day() + 1095 AS k_jed_after \gset
SELECT t_say(:k_jed_rec, 'stood', NULL, NULL, :'k_jed_from');
COMMIT;
SELECT t_arrive(:k_jed_rec, 'accepted');
SELECT expect('time-035 the Jeddah Tower, standing from a day two years on, is no tower to visit today, and is one a year after that day', offered(:k_jed, 7, today_day()) || '/' || offered(:k_jed, 7, :k_jed_after), 'false/true');

-- the Arch of Neutrality stood in central Ashgabat until 2010 and since 2011 at the city's south edge: two positions of
-- one record (fixture item and coordinates, slots by label)
BEGIN;
SELECT t_place() AS k_arch \gset
SELECT t_record(12, 'Q' || (7100000 + 28), :k_arch) AS k_arch_rec \gset
SELECT t_say(:k_arch_rec, 'name', 'Arch of Neutrality');
SELECT t_say(:k_arch_rec, 'location', pt(58.3830, 37.9375), NULL, '1998', '2010', skey => 'centre');
SELECT t_say(:k_arch_rec, 'location', pt(58.3600, 37.8800), NULL, '2011', skey => 'south');
COMMIT;
SELECT expect('time-036 the pin is today''s position, the 2011 one', (SELECT ST_AsText(location) FROM places WHERE id = :k_arch), 'POINT(58.36 37.88)');

-- a brick of a fixture release is placed by a rule (canon_region_bricks names what placed it); these fixture releases
-- are written by hand, so each region gets one include rule of its own. A rule is an input, the release import's to
-- write, never the settle role's (tyr_settle reads canon_rules only), so the helper writes it as the schema's owner
-- while a fixture writes a release's bricks as tyr_settle
CREATE OR REPLACE FUNCTION t_rule(rel smallint, region int) RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r int;
BEGIN
  SELECT id INTO r FROM canon_rules WHERE release_id = rel AND region_id = region ORDER BY id LIMIT 1;
  IF r IS NULL THEN
    INSERT INTO canon_rules (release_id, region_id, division_id, role)
    VALUES (rel, region, (SELECT min(id) FROM administrative_divisions), 'include') RETURNING id INTO r;
  END IF;
  RETURN r;
END $$;

-- Fixture ids: Wikidata Q83000NN, OpenStreetMap way/830000NN, World Heritage 83NN, the traveller
-- 00000000-0000-4000-8000-0000008300NN; real names label the cases, and every point, box, line and date is a fixture
-- stand-in. Its traveller and view are removed at the end; its places stay, as every block's do.

INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000830001', 'traveller placing (fixture)', 'user') RETURNING id AS placing_trav \gset

-- Fixture ids: Wikidata Q72000NN and Q72001NN, World Heritage 72NN with its lines 72NN-00N#N, OpenStreetMap
-- relation/72000NN, kind 7200. Real names label the cases; every id, box, point, figure and date marked "fixture" is a
-- stand-in.


-- ---------------------------------------------------------------- J fixture: a traveller and one view of fixture regions
-- (no base-layer rows: no case here reads a country or a placement)
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000007200001', 'traveller J (fixture)', 'user') RETURNING id AS j_trav \gset
INSERT INTO world_views (name, description) VALUES ('Fixture view J', 'fixture regions of part J') RETURNING id AS j_wv \gset
-- each drawn as a member's cut
SELECT w_draw(:j_wv, 'Zambia (fixture J)', box(25.0, -17.93, 26.0, -17.0));
SELECT w_draw(:j_wv, 'Rome (fixture J)', box(12.23, 41.65, 12.86, 42.14));
-- a region with no ground at all
INSERT INTO regions (world_view_id, name) VALUES (:j_wv, 'Nowhere drawn (fixture J)') RETURNING id AS j_nowhere \gset
SELECT id AS j_zmb FROM regions WHERE world_view_id = :j_wv AND name = 'Zambia (fixture J)' \gset
SELECT id AS j_rome FROM regions WHERE world_view_id = :j_wv AND name = 'Rome (fixture J)' \gset

-- ---------------------------------------------------------------- what is shown is decided per day
-- the Cathedral of Christ the Saviour stood from 1839 until it was blown up on 5 December 1931, and stands again since
-- 2000. Places of worship (gated) states both periods, each in its slot; a curator corrects the first end (fixture
-- correction: 6 December)
BEGIN;
SELECT t_place() AS j_cts \gset
SELECT t_record(4, 'Q7200001', :j_cts) AS j_cts_rec \gset
SELECT t_say(:j_cts_rec, 'name', 'Cathedral of Christ the Saviour');
SELECT t_say(:j_cts_rec, 'location', pt(37.6056, 55.7446));
SELECT t_say(:j_cts_rec, 'stood', NULL, NULL, '1839', '1931-12-05', skey => 'first', rsn => 'demolished');
SELECT t_say(:j_cts_rec, 'stood', NULL, NULL, '2000', skey => 'rebuilt');
COMMIT;
SELECT t_arrive(:j_cts_rec, 'accepted');
SELECT expect('time-037 Christ the Saviour stands today and is a place of worship', (SELECT (stood_days @> today_day())::text FROM places WHERE id = :j_cts) || '/' || offered(:j_cts, 4, today_day()), 'true/true');
SELECT t_say(t_cur(:j_cts), 'stood', NULL, NULL, '1839', '1931-12-06', skey => 'first', rsn => 'demolished');
SELECT expect('time-038 the curator''s end shows: standing on 6 December 1931, gone in 1950, standing again today', (SELECT (stood_days @> d('1931-12-06')) || '/' || (stood_days @> d('1950-01-01')) || '/' || (stood_days @> today_day()) FROM places WHERE id = :j_cts), 'true/false/true');
SELECT expect('time-039 and Places of worship still offers it today', offered(:j_cts, 4, today_day())::text, 'true');
-- a second copy of the case, where the curator prefers Wikidata's 1839 statement instead of correcting it
BEGIN;
SELECT t_place() AS j_cts2 \gset
SELECT t_record(4, 'Q7200002', :j_cts2) AS j_cts2_rec \gset
SELECT t_say(:j_cts2_rec, 'name', 'Cathedral of Christ the Saviour (second copy, fixture)');
SELECT t_say(:j_cts2_rec, 'stood', NULL, NULL, '1839', '1931-12-05', skey => 'first', rsn => 'demolished');
SELECT t_say(:j_cts2_rec, 'stood', NULL, NULL, '2000', skey => 'rebuilt');
COMMIT;
SELECT t_arrive(:j_cts2_rec, 'accepted');
SELECT t_rank(:j_cts2_rec, 'stood', 'preferred', NULL, 'first');
SELECT expect('time-040 preferring the 1839 statement leaves the rebuilt cathedral standing today', (SELECT (stood_days @> today_day())::text FROM places WHERE id = :j_cts2), 'true');

-- ---------------------------------------------------------------- a time a source cannot name to the day (EDTF)
-- Gobekli Tepe's millennium, a century, a decade, a year about 1500, and the ten-thousandth year before the era
SELECT expect('time-041 a millennium, a century, a decade, an approximate year and a five-digit year are dates', (SELECT string_agg(edtf_ok(t)::text, ',') FROM unnest(ARRAY['-9XXX', '1XXX', '-3XXX', '15XX', '150X', '1500~', '-9999']) t), 'true,true,true,true,true,true,true');
SELECT expect('time-042 a century BC runs from 1 January -699 to 31 December -600, each year as the subset numbers it (ADR-0214 d2: 699 BC is -699)', day_label(edtf_day('-06XX', true)) || '/' || day_label(edtf_day('-06XX', false)), '-699-01-01/-600-12-31');
SELECT expect('time-043 a day of the year with no year is not a date (a season is its own field)', edtf_ok('--05-15')::text || '/' || edtf_ok('05-15'), 'false/false');

-- Bamiyan's Buddhas in danger (ADR-0217); an unknown start is NULL, never the empty string, which would read the day
-- the source said it as the start (a place whose start is unknown would stand only from the day it was read); a 1990
-- trip does not read them in danger once the start is given (fixture site and dates)
BEGIN;
SELECT t_place() AS j_bamiyan \gset
SELECT t_record(1, '7218', :j_bamiyan) AS j_bamiyan_rec \gset
SELECT t_say(:j_bamiyan_rec, 'name', 'Cultural Landscape and Archaeological Remains of the Bamiyan Valley');
SELECT t_say(:j_bamiyan_rec, 'listed', NULL, 1, '2003');
COMMIT;
SELECT expect_error('time-044 an unknown start is NULL: the empty string is refused', format('SELECT t_say(%s, %L, NULL, 1, %L, %L)', :j_bamiyan_rec, 'danger', '', '2026'), '23514');
SELECT t_say(:j_bamiyan_rec, 'danger', NULL, 1, '2003') AS j_bam_danger \gset
SELECT expect('time-045 in danger from 2003: not on a trip of 1990, in danger today', (SELECT status FROM claim_versions WHERE id = NULLIF(:'j_bam_danger', '')::int) || '/' || (SELECT t_in_danger(:j_bamiyan, d('1990-06-01')) || '/' || t_in_danger(:j_bamiyan, today_day())), 'accepted/false/true');

-- one visit's ground in the release readers read, as leaf:state ('-' for no region)
CREATE OR REPLACE FUNCTION t_visit_ground(u int, v int) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(DISTINCT coalesce(crr.name, '-') || ':' || g.state, ',' ORDER BY coalesce(crr.name, '-') || ':' || g.state), 'nothing')
    FROM visit_ground(u) g LEFT JOIN canon_region_releases crr ON crr.region_id = g.region_id AND crr.release_id = current_release()
   WHERE g.visit_id = v $$;
-- what the map paints for a traveller, as region:paint
CREATE OR REPLACE FUNCTION t_visit_paint(u int) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(crr.name || ':' || vp.paint, ',' ORDER BY crr.name), 'nothing')
    FROM visit_paint(u) vp JOIN canon_region_releases crr ON crr.region_id = vp.region_id AND crr.release_id = current_release() $$;
-- one visit's ground in a release under a point of view, as canon external id:state
CREATE OR REPLACE FUNCTION t_visit_cground(u int, v int, rel int, pv text DEFAULT NULL) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(DISTINCT coalesce(cr.external_id, '-') || ':' || g.state, ',' ORDER BY coalesce(cr.external_id, '-') || ':' || g.state), 'nothing')
    FROM t_ground_in(u, rel::smallint, pov(pv)) g LEFT JOIN canon_regions cr ON cr.id = g.region_id
   WHERE g.visit_id = v $$;
SELECT t_user(8201, 'tasting traveller') AS visit_u1, t_user(8202, 'tasting traveller 2') AS visit_u2, t_user(8203, 'tasting traveller 3') AS visit_u3,
       t_user(8204, 'tasting traveller 4') AS visit_u4, t_user(8205, 'tasting traveller 5') AS visit_u5, t_user(8206, 'tasting traveller 6') AS visit_u6 \gset

-- Fixture ids: Wikidata items 'Q4440000NN', World Heritage references 9990-9999, the OpenStreetMap way 'way/4440000NN',
-- the kind row 99 (a planned kind, which stays). Coordinates are the real places' to about 100 m.
\set ON_ERROR_STOP 1
CREATE OR REPLACE FUNCTION d_try(stmt text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN EXECUTE stmt; RETURN 'ok'; EXCEPTION WHEN OTHERS THEN RETURN 'refused'; END $$;

-- ---------------------------------------------------------------- a movable event
-- Holy Week in Seville: its rule in words, and the 2026 dates as one occurrence; the event itself stands today
BEGIN;
SELECT t_place() AS d_hw \gset
SELECT t_record(12, 'Q444000023', :d_hw) AS d_hw_rec \gset
SELECT t_say(:d_hw_rec, 'name', 'Holy Week in Seville');
COMMIT;
SELECT t_say(:d_hw_rec, 'season_rule', 'from Palm Sunday to Easter Sunday') AS d_hw_rule \gset
SELECT t_say(:d_hw_rec, 'occurrence', NULL, NULL, '2026-03-29', '2026-04-05', skey => '1') AS d_hw_occ \gset
SELECT expect('time-046 the rule is asked, the 2026 occurrence is held, the event stands today',
  (SELECT status FROM claim_versions WHERE id = :d_hw_rule) || '/' || (SELECT status FROM claim_versions WHERE id = :d_hw_occ)
  || '/' || (SELECT (stood_days @> today_day())::text FROM places WHERE id = :d_hw), 'proposed/accepted/true');

-- ---------------------------------------------------------------- a curator ends a period
-- the shown rule is per day: a curator's shorter period hides only its own days of the source's. A card that ends a
-- closure or a place earlier than the source says also ranks the source's statement deprecated, in the same act.
BEGIN;
SELECT t_place() AS d_mus \gset
SELECT t_record(12, 'Q444000070', :d_mus) AS d_mus_rec \gset
SELECT t_say(:d_mus_rec, 'name', 'Fixture museum closed for works');
COMMIT;
SELECT t_answer(t_say(:d_mus_rec, 'closure', NULL, NULL, '2024-01', '2027'), 'accepted');
SELECT t_say(t_cur(:d_mus), 'closure', NULL, NULL, '2024-01', '2026-03');
SELECT expect('time-047 a curator''s earlier reopening alone leaves the source''s later days closed', (SELECT (closed_days @> d('2026-06-01'))::text FROM places WHERE id = :d_mus), 'true');
SELECT t_rank(:d_mus_rec, 'closure', 'deprecated');
SELECT expect('time-048 with the source''s closure deprecated it reopens in March 2026',
  (SELECT (closed_days @> d('2026-06-01'))::text || '/' || (closed_days @> d('2025-06-01'))::text FROM places WHERE id = :d_mus), 'false/true');
BEGIN;
SELECT t_place() AS d_twr \gset
SELECT t_record(12, 'Q444000071', :d_twr) AS d_twr_rec \gset
SELECT t_say(:d_twr_rec, 'name', 'Fixture water tower');
SELECT t_say(:d_twr_rec, 'stood', NULL, NULL, '1910', NULL, skey => '1');
COMMIT;
SELECT t_say(t_cur(:d_twr), 'stood', NULL, NULL, '1910', '2020', skey => '1', rsn => 'demolished');
SELECT expect('time-049 a curator''s end alone leaves the source''s open period standing', (SELECT (stood_days @> today_day())::text FROM places WHERE id = :d_twr), 'true');
SELECT t_rank(:d_twr_rec, 'stood', 'deprecated', NULL, '1');
SELECT expect('time-050 with the source''s period deprecated the tower is gone today and stood in 1950',
  (SELECT (stood_days @> today_day())::text || '/' || (stood_days @> d('1950-01-01'))::text FROM places WHERE id = :d_twr), 'false/true');

-- ---------------------------------------------------------------- uses
-- Nagaoka-kyo was the capital from 784 to 794; the site stands and is offered in Archaeology
BEGIN;
SELECT t_place() AS d_ng \gset
SELECT t_record(5, 'Q444000029', :d_ng) AS d_ng_rec \gset
SELECT t_say(:d_ng_rec, 'name', 'Nagaoka-kyo');
SELECT t_say(:d_ng_rec, 'location', pt(135.70, 34.93));
SELECT t_say(:d_ng_rec, 'stood', NULL, NULL, '0784');
SELECT t_say(:d_ng_rec, 'use', 'capital', NULL, '0784', '0794', skey => 'capital');
COMMIT;
SELECT t_arrive(:d_ng_rec, 'accepted');
SELECT expect('time-051 a use that ended does not end the place', offered(:d_ng, 5, today_day())::text, 'true');

-- ---------------------------------------------------------------- dates of any precision
SELECT expect('time-052 a millennium, BC too', edtf_ok('1XXX') || '/' || edtf_ok('-9XXX') || '/' || day_label(edtf_day('1XXX', true)), 'true/true/1000-01-01');

-- ---------------------------------------------------------------- today, as the suite states it
SELECT (today_day() = d(:'today'))::text AS today_stated \gset
BEGIN;
SET LOCAL tyr.today = '';
SELECT expect('time-620 today is the suite''s stated day, and with no day stated it is the clock''s latest day on Earth',
  :'today_stated' || '/' || (today_day() = (now() AT TIME ZONE 'Etc/GMT-14')::date - DATE '1970-01-01')::text, 'true/true');
ROLLBACK;
SELECT expect('time-621 no function of the model reads the clock for a day but today_day()',
  coalesce((SELECT string_agg(p.proname, ',' ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname = 'public' AND p.proname <> 'today_day' AND p.prosrc ~* '(current_date|localtimestamp|Etc/GMT|now\(\)[^,;]*::date|tyr\.today)'), 'none'), 'none');

-- a session of the application that states a day moves none: tyr.today is honoured only for a login role that holds
-- tyr_clock without inheriting it, which the suite's login is and neither an application's login role nor a superuser is
CREATE ROLE tyr_app_login LOGIN IN ROLE tyr_app;
SELECT NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'dblink') AS tc_dblink_new \gset
CREATE SCHEMA IF NOT EXISTS tc_dblink;
CREATE EXTENSION IF NOT EXISTS dblink SCHEMA tc_dblink;
SELECT extnamespace::regnamespace::text AS tc_dbl FROM pg_extension WHERE extname = 'dblink' \gset
SELECT :"tc_dbl".dblink_connect('tc_app', 'dbname=' || current_database() || ' user=tyr_app_login');
SELECT :"tc_dbl".dblink_exec('tc_app', format('SET tyr.today = %L', :'today'));
SELECT expect('time-101 a session of tyr_app that sets tyr.today reads the clock''s day; the suite''s session reads the day it states',
  (SELECT x FROM :"tc_dbl".dblink('tc_app', 'SELECT (today_day() = (now() AT TIME ZONE ''Etc/GMT-14'')::date - DATE ''1970-01-01'')::text || ''/'' || pg_has_role(''tyr_clock'', ''MEMBER'')') AS t(x text))
  || '/' || (today_day() = d(:'today'))::text,
  'true/false/true');
SELECT :"tc_dbl".dblink_disconnect('tc_app');
SELECT :"tc_dbl".dblink_connect('tc_su', 'dbname=' || current_database() || ' user=' || (SELECT rolname FROM pg_roles WHERE oid = 10));
SELECT :"tc_dbl".dblink_exec('tc_su', format('SET tyr.today = %L', :'today'));
SELECT expect('time-102 a superuser login that sets tyr.today reads the clock''s day: a superuser holds every role, tyr_clock among them, and so moves no day',
  (SELECT x FROM :"tc_dbl".dblink('tc_su', 'SELECT (today_day() = (now() AT TIME ZONE ''Etc/GMT-14'')::date - DATE ''1970-01-01'')::text || ''/'' || pg_has_role(''tyr_clock'', ''MEMBER'')') AS t(x text)),
  'true/true');
SELECT :"tc_dbl".dblink_disconnect('tc_su');
SELECT expect('time-103 the suite logs in as a role that is no superuser and holds tyr_clock without inheriting it',
  (SELECT (NOT rolsuper)::text FROM pg_roles WHERE rolname = session_user) || '/' || pg_has_role(session_user, 'tyr_clock', 'MEMBER')
  || '/' || pg_has_role(session_user, 'tyr_clock', 'USAGE'),
  'true/true/false');
DROP ROLE tyr_app_login;
\if :tc_dblink_new
DROP EXTENSION dblink;
\endif
DROP SCHEMA IF EXISTS tc_dblink;
-- today is read once a statement, before its rows (the planner's InitPlan), never a role test a row
SELECT expect('time-104 every reading of today_day() in a function of the model is (SELECT today_day()) or a PL/pgSQL assignment of it; read_days() alone, one expression, is inlined into its callers',
  coalesce((SELECT string_agg(DISTINCT p.proname, ',' ORDER BY p.proname)
              FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace AND n.nspname = 'public'
              CROSS JOIN LATERAL regexp_split_to_table(p.prosrc, E'\n') l(t)
             WHERE p.proowner <> current_user::regrole AND p.proname NOT IN ('today_day', 'read_days')
               AND regexp_replace(regexp_replace(regexp_replace(l.t, '--.*$', ''), '\(SELECT today_day\(\)\)', '', 'g'),
                                  ':=\s*today_day\(\)\s*;', '', 'g') ~ 'today_day\(\)'), 'none'),
  'none');

SELECT expect('time-053 the fixture ids 8100-8199 are free', (SELECT count(*) FROM places WHERE id BETWEEN 8100 AND 8199) || '/' || (SELECT count(*) FROM users WHERE id BETWEEN 8100 AND 8199), '0/0');
