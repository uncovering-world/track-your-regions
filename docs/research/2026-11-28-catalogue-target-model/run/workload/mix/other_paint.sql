-- another traveller's public map: the map paint of a traveller the reader opens, both drawn by the long tail
\set r random(0, :wsum - 1)
SELECT user_id AS u FROM work_pick WHERE cum > :r ORDER BY cum LIMIT 1 \gset
\set r2 random(0, :wsum - 1)
SELECT user_id AS o FROM work_pick WHERE cum > :r2 ORDER BY cum LIMIT 1 \gset
SELECT round(extract(epoch FROM clock_timestamp()) * 1000, 3) AS c0 \gset
SELECT * FROM visit_paint(:o);
INSERT INTO work_op_log (class, op, started, ms) VALUES (substr(current_setting('application_name'), 6), 'other_paint', to_timestamp(:c0 / 1000.0), round(extract(epoch FROM clock_timestamp()) * 1000 - :c0, 3));
