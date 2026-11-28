-- onboarding (period.sh's onboard process; not in mix.tsv): a new traveller entering years of past trips in a first
-- session, a tick a transaction. Every tenth tick is preceded by the past-trip picker (a new trip's page: trip_picker()
-- and the period map beside it, trip_ground(), as mix/past_picker.sql reads them), a sixth of the
-- ticks also date a trip, and after every tick the traveller reads the map paint and the progress. Each step is timed
-- between two reads of the server's clock and written to work_ob_log, so a tick's own time (its statement and its
-- commit) is reported apart from the reads after it, with the marks its transaction and its trip's wrote (none: a
-- traveller's own write reaches no other traveller). The traveller: slot ob_base + client_id + 1 of work_ob_users, a
-- new one for each session period.sh starts; the place: drawn from the travellers' pool (a place ticked already is
-- left as it is, as the application leaves it).
\set slot :ob_base + :client_id + 1
\set s random(1, :nplace)
\set y random(2005, 2024)
\set mo random(1, 12)
\set trip random(1, 6)
\set pick random(1, 10)
SELECT (SELECT user_id FROM work_ob_users WHERE slot = :slot) AS ou, (SELECT place_id FROM work_w_place WHERE slot = :s) AS p,
       round(extract(epoch FROM clock_timestamp()) * 1000, 3) AS t0 \gset
\if :pick = 1
SELECT * FROM trip_picker(:ou, :pm_key, int4range(civil_day(:pyear, 1, 1), civil_day(:pyear + 1, 1, 1)));
SELECT * FROM trip_ground(:ou, int4range(civil_day(:pyear, 1, 1), civil_day(:pyear + 1, 1, 1)), civil_day(:pyear, 12, 31));
\endif
SELECT round(extract(epoch FROM clock_timestamp()) * 1000, 3) AS t1 \gset
BEGIN;
INSERT INTO visits (user_id, place_id) VALUES (:ou, :p) ON CONFLICT (user_id, place_id) WHERE place_id IS NOT NULL DO NOTHING;
SELECT count(*) AS om FROM traveller_marks m WHERE m.xmin = pg_current_xact_id()::xid \gset
COMMIT;
SELECT round(extract(epoch FROM clock_timestamp()) * 1000, 3) AS t2 \gset
\set om2 0
\if :trip = 1
BEGIN;
INSERT INTO visit_trips (visit_id, trip_date)
SELECT v.id, format('%s-%s', :y, lpad(:mo::text, 2, '0')) FROM visits v WHERE v.user_id = :ou AND v.place_id = :p;
SELECT count(*) AS om2 FROM traveller_marks m WHERE m.xmin = pg_current_xact_id()::xid \gset
COMMIT;
\endif
SELECT round(extract(epoch FROM clock_timestamp()) * 1000, 3) AS t3 \gset
SELECT * FROM visit_paint(:ou);
SELECT round(extract(epoch FROM clock_timestamp()) * 1000, 3) AS t4 \gset
SELECT * FROM country_progress(:ou, 'CI');
SELECT round(extract(epoch FROM clock_timestamp()) * 1000, 3) AS t5 \gset
INSERT INTO work_ob_log (user_id, place_id, picked, tripped, t0, t1, t2, t3, t4, t5, marks)
VALUES (:ou, :p, :pick = 1, :trip = 1, :t0, :t1, :t2, :t3, :t4, :t5, :om + :om2);
