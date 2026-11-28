-- a sighting: a class tick's where answered by one of the traveller's place ticks (one answered already is left)
-- Each write client writes its own travellers (user_id modulo the clients, nwc), so two clients never write one
-- traveller at once and a wait between them is never the traveller's own concurrency.
\set s random(1, :nclass)
SELECT x.user_id AS u, x.class_visit AS c, x.place_visit AS v FROM ((SELECT w.*, 0 AS o FROM work_w_class w WHERE w.slot >= :s AND w.user_id % :nwc = :client_id ORDER BY w.slot LIMIT 1)
                     UNION ALL (SELECT w.*, 1 FROM work_w_class w WHERE w.user_id % :nwc = :client_id ORDER BY w.slot LIMIT 1)) x ORDER BY x.o LIMIT 1 \gset
SELECT round(extract(epoch FROM clock_timestamp()) * 1000, 3) AS c0 \gset
INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question) VALUES (:c, :v, :u, 'where')
    ON CONFLICT (visit_id, answer_visit_id, where_answer_id) WHERE answer_visit_id IS NOT NULL DO NOTHING;
INSERT INTO work_op_log (class, op, started, ms) VALUES (substr(current_setting('application_name'), 6), 'sighting', to_timestamp(:c0 / 1000.0), round(extract(epoch FROM clock_timestamp()) * 1000 - :c0, 3));
