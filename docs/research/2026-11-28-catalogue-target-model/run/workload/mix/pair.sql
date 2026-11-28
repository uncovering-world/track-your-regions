-- a curator answers the next open pair: two places, unrelated
SELECT question_id AS q FROM work_c_pair WHERE slot = (SELECT 1 + (nextval('work_c_pair_seq') - 1) % :npair) \gset
SELECT round(extract(epoch FROM clock_timestamp()) * 1000, 3) AS c0 \gset
UPDATE questions SET answer = 'unrelated', answered_by = 1, answered_at = now(), closed_at = now() WHERE id = :q AND answer IS NULL AND closed_at IS NULL;
INSERT INTO work_op_log (class, op, started, ms) VALUES (substr(current_setting('application_name'), 6), 'pair', to_timestamp(:c0 / 1000.0), round(extract(epoch FROM clock_timestamp()) * 1000 - :c0, 3));
