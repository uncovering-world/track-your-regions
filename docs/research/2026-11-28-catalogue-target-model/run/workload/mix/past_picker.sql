-- the past-trip picker ("Italy, 2005"), as the application reads it: the places a country listed in a past year, placed
-- by the release of that year, each with the traveller's marks (trip_picker(), the scaling lane's T41), and the period
-- map beside it, the ground of the traveller's trips of that year in that year's borders (trip_ground(), T37's reader);
-- the traveller drawn by the long tail. The fixture has no dated region, so the region is a country (CI's key, pm_key);
-- the year is setup.sql's pyear, the year of pday (a live backfill release's day, where the fixture has one)
\set r random(0, :wsum - 1)
SELECT user_id AS u FROM work_pick WHERE cum > :r ORDER BY cum LIMIT 1 \gset
SELECT round(extract(epoch FROM clock_timestamp()) * 1000, 3) AS c0 \gset
SELECT * FROM trip_picker(:u, :pm_key, int4range(civil_day(:pyear, 1, 1), civil_day(:pyear + 1, 1, 1)));
SELECT * FROM trip_ground(:u, int4range(civil_day(:pyear, 1, 1), civil_day(:pyear + 1, 1, 1)), civil_day(:pyear, 12, 31));
INSERT INTO work_op_log (class, op, started, ms) VALUES (substr(current_setting('application_name'), 6), 'past_picker', to_timestamp(:c0 / 1000.0), round(extract(epoch FROM clock_timestamp()) * 1000 - :c0, 3));
