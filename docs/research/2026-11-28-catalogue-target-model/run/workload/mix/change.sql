-- a curator accepts the next held change (perf.sql W5's statement; one answered already is left)
SELECT version_id AS cv FROM work_c_change WHERE slot = (SELECT 1 + (nextval('work_c_change_seq') - 1) % :nchange) \gset
SELECT round(extract(epoch FROM clock_timestamp()) * 1000, 3) AS c0 \gset
UPDATE claim_versions SET status = 'accepted', decided_by = 1 WHERE id = :cv AND status = 'proposed';
INSERT INTO work_op_log (class, op, started, ms) VALUES (substr(current_setting('application_name'), 6), 'change', to_timestamp(:c0 / 1000.0), round(extract(epoch FROM clock_timestamp()) * 1000 - :c0, 3));
