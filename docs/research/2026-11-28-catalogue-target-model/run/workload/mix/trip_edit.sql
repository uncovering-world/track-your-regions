-- a dated trip's date edited
-- Each write client writes its own travellers (user_id modulo the clients, nwc), so two clients never write one
-- traveller at once and a wait between them is never the traveller's own concurrency.
\set s random(1, :ntrip)
\set y random(2005, 2024)
\set mo random(1, 12)
SELECT x.trip_id AS t FROM ((SELECT w.*, 0 AS o FROM work_w_trip w WHERE w.slot >= :s AND (SELECT v.user_id FROM visit_trips t JOIN visits v ON v.id = t.visit_id WHERE t.id = w.trip_id) % :nwc = :client_id ORDER BY w.slot LIMIT 1)
                     UNION ALL (SELECT w.*, 1 FROM work_w_trip w WHERE (SELECT v.user_id FROM visit_trips t JOIN visits v ON v.id = t.visit_id WHERE t.id = w.trip_id) % :nwc = :client_id ORDER BY w.slot LIMIT 1)) x ORDER BY x.o LIMIT 1 \gset
SELECT round(extract(epoch FROM clock_timestamp()) * 1000, 3) AS c0 \gset
UPDATE visit_trips SET trip_date = format('%s-%s', :y, lpad(:mo::text, 2, '0')), updated_at = now() WHERE id = :t;
INSERT INTO work_op_log (class, op, started, ms) VALUES (substr(current_setting('application_name'), 6), 'trip_edit', to_timestamp(:c0 / 1000.0), round(extract(epoch FROM clock_timestamp()) * 1000 - :c0, 3));
