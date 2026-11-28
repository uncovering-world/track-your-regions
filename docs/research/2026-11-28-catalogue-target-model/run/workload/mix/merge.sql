-- a curator merges two places answered same (perf.sql W6's statements): the question, the identifier moved with its
-- move recorded, the place merged; a pair merged already is left
SELECT a AS ma, b AS mb FROM work_c_merge WHERE slot = (SELECT 1 + (nextval('work_c_merge_seq') - 1) % :nmerge) \gset
SELECT round(extract(epoch FROM clock_timestamp()) * 1000, 3) AS c0 \gset
BEGIN;
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', :ma, :mb, 'curator', 'curator', 1, 'same', 1, now(), now()) ON CONFLICT DO NOTHING;
WITH m AS (UPDATE identifiers SET place_id = :ma WHERE place_id = :mb RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by)
SELECT m.id, :mb, :ma, 'merge', (SELECT q.id FROM questions q WHERE q.ask = 'pair' AND q.place_id = :ma AND q.other_place_id = :mb), 1 FROM m;
UPDATE places SET merged_into_id = :ma WHERE id = :mb AND merged_into_id IS NULL;
COMMIT;
INSERT INTO work_op_log (class, op, started, ms) VALUES (substr(current_setting('application_name'), 6), 'merge', to_timestamp(:c0 / 1000.0), round(extract(epoch FROM clock_timestamp()) * 1000 - :c0, 3));
