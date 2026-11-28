-- stats by date: the countries the traveller's trips of a year counted a leaf of, in that year's borders
-- (countries_in, read from the stored ground over time), the year drawn from the trips' span
\set r random(0, :wsum - 1)
SELECT user_id AS u FROM work_pick WHERE cum > :r ORDER BY cum LIMIT 1 \gset
SELECT round(extract(epoch FROM clock_timestamp()) * 1000, 3) AS c0 \gset
\set y random(2005, 2024)
SELECT * FROM countries_in(:u, int4range(civil_day(:y, 1, 1), civil_day(:y + 1, 1, 1)));
INSERT INTO work_op_log (class, op, started, ms) VALUES (substr(current_setting('application_name'), 6), 'year_countries', to_timestamp(:c0 / 1000.0), round(extract(epoch FROM clock_timestamp()) * 1000 - :c0, 3));
