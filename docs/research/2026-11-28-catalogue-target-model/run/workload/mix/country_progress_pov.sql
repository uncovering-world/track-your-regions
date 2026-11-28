-- a traveller's read: the progress under a pickable point of view (a party's: CI); the traveller drawn by the long tail
\set r random(0, :wsum - 1)
SELECT user_id AS u FROM work_pick WHERE cum > :r ORDER BY cum LIMIT 1 \gset
SELECT round(extract(epoch FROM clock_timestamp()) * 1000, 3) AS c0 \gset
SELECT * FROM country_progress(:u, 'CI', pov('CI'));
INSERT INTO work_op_log (class, op, started, ms) VALUES (substr(current_setting('application_name'), 6), 'country_progress_pov', to_timestamp(:c0 / 1000.0), round(extract(epoch FROM clock_timestamp()) * 1000 - :c0, 3));
