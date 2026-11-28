-- a side answered: the tick on one of the place's leaves the answer makes, and the answer, in one transaction
-- Each write client writes its own travellers (user_id modulo the clients, nwc), so two clients never write one
-- traveller at once and a wait between them is never the traveller's own concurrency.
\set s random(1, :nside)
SELECT x.user_id AS u, x.visit_id AS v, x.key_id AS k FROM ((SELECT w.*, 0 AS o FROM work_w_side w WHERE w.slot >= :s AND w.user_id % :nwc = :client_id ORDER BY w.slot LIMIT 1)
                     UNION ALL (SELECT w.*, 1 FROM work_w_side w WHERE w.user_id % :nwc = :client_id ORDER BY w.slot LIMIT 1)) x ORDER BY x.o LIMIT 1 \gset
SELECT round(extract(epoch FROM clock_timestamp()) * 1000, 3) AS c0 \gset
BEGIN;
INSERT INTO visits (user_id, region_key_id) VALUES (:u, :k) ON CONFLICT (user_id, region_key_id) WHERE region_key_id IS NOT NULL DO NOTHING;
INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question, made_by_answer)
SELECT :v, a.id, :u, 'side', true FROM visits a WHERE a.user_id = :u AND a.region_key_id = :k
    ON CONFLICT (visit_id, answer_visit_id, where_answer_id) WHERE answer_visit_id IS NOT NULL DO NOTHING;
COMMIT;
INSERT INTO work_op_log (class, op, started, ms) VALUES (substr(current_setting('application_name'), 6), 'answer', to_timestamp(:c0 / 1000.0), round(extract(epoch FROM clock_timestamp()) * 1000 - :c0, 3));
