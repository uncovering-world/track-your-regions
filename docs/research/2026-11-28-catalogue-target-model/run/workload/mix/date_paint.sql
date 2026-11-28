-- a trip's period map: the map on a day of a year drawn from the trips' span, in the borders of the release that
-- speaks for that day (visit_paint_on(), the stored paint holding the day)
\set r random(0, :wsum - 1)
SELECT user_id AS u FROM work_pick WHERE cum > :r ORDER BY cum LIMIT 1 \gset
SELECT round(extract(epoch FROM clock_timestamp()) * 1000, 3) AS c0 \gset
\set y random(2005, 2024)
SELECT * FROM visit_paint_on(:u, civil_day(:y, 6, 1));
INSERT INTO work_op_log (class, op, started, ms) VALUES (substr(current_setting('application_name'), 6), 'date_paint', to_timestamp(:c0 / 1000.0), round(extract(epoch FROM clock_timestamp()) * 1000 - :c0, 3));
