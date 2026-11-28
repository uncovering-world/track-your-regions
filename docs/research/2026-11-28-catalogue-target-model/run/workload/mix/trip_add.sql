-- a trip added under one of a traveller's place ticks (the pool holds every place tick, so a heavy traveller adds more)
-- Each write client writes its own travellers (user_id modulo the clients, nwc), so two clients never write one
-- traveller at once and a wait between them is never the traveller's own concurrency.
\set s random(1, :nvisit)
\set y random(2005, 2024)
\set mo random(1, 12)
SELECT x.visit_id AS v FROM ((SELECT w.*, 0 AS o FROM work_w_visit w WHERE w.slot >= :s AND w.user_id % :nwc = :client_id ORDER BY w.slot LIMIT 1)
                     UNION ALL (SELECT w.*, 1 FROM work_w_visit w WHERE w.user_id % :nwc = :client_id ORDER BY w.slot LIMIT 1)) x ORDER BY x.o LIMIT 1 \gset
SELECT round(extract(epoch FROM clock_timestamp()) * 1000, 3) AS c0 \gset
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:v, format('%s-%s', :y, lpad(:mo::text, 2, '0')));
INSERT INTO work_op_log (class, op, started, ms) VALUES (substr(current_setting('application_name'), 6), 'trip_add', to_timestamp(:c0 / 1000.0), round(extract(epoch FROM clock_timestamp()) * 1000 - :c0, 3));
