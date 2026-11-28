-- a traveller's read (subject_badges); the traveller drawn by the long tail (work_pick: in proportion to their place ticks)
\set r random(0, :wsum - 1)
SELECT user_id AS u FROM work_pick WHERE cum > :r ORDER BY cum LIMIT 1 \gset
SELECT round(extract(epoch FROM clock_timestamp()) * 1000, 3) AS c0 \gset
SELECT * FROM subject_badges(:pm_badge, p_user => :u);
INSERT INTO work_op_log (class, op, started, ms) VALUES (substr(current_setting('application_name'), 6), 'subject_badges', to_timestamp(:c0 / 1000.0), round(extract(epoch FROM clock_timestamp()) * 1000 - :c0, 3));
