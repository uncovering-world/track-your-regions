-- a traveller's read (trip_page): a trip's page, the stored ground of the traveller's trips of a year as it stands
-- today (trip_ground); the traveller drawn by the long tail (work_pick: in proportion to their place ticks), the year
-- drawn from the trips' span
\set r random(0, :wsum - 1)
\set y random(2005, 2024)
SELECT user_id AS u FROM work_pick WHERE cum > :r ORDER BY cum LIMIT 1 \gset
SELECT round(extract(epoch FROM clock_timestamp()) * 1000, 3) AS c0 \gset
SELECT * FROM trip_ground(:u, int4range(civil_day(:y, 1, 1), civil_day(:y + 1, 1, 1)), (SELECT today_day()));
INSERT INTO work_op_log (class, op, started, ms) VALUES (substr(current_setting('application_name'), 6), 'trip_page', to_timestamp(:c0 / 1000.0), round(extract(epoch FROM clock_timestamp()) * 1000 - :c0, 3));
