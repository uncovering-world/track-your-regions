-- a tick on a place, by a traveller drawn by the long tail, on a place drawn from the pool (a place ticked already is
-- left as it is, as the application leaves it)
-- Each write client writes its own travellers (user_id modulo the clients, nwc), so two clients never write one
-- traveller at once and a wait between them is never the traveller's own concurrency.
\set r random(0, :wsum - 1)
\set s random(1, :nplace)
SELECT (SELECT x.user_id FROM ((SELECT k.user_id, 0 AS o FROM work_pick k WHERE k.cum > :r AND k.user_id % :nwc = :client_id ORDER BY k.cum LIMIT 1)
                               UNION ALL (SELECT k.user_id, 1 FROM work_pick k WHERE k.user_id % :nwc = :client_id ORDER BY k.cum LIMIT 1)) x ORDER BY x.o LIMIT 1) AS u,
       (SELECT place_id FROM work_w_place WHERE slot = :s) AS p \gset
SELECT round(extract(epoch FROM clock_timestamp()) * 1000, 3) AS c0 \gset
INSERT INTO visits (user_id, place_id) VALUES (:u, :p) ON CONFLICT (user_id, place_id) WHERE place_id IS NOT NULL DO NOTHING;
INSERT INTO work_op_log (class, op, started, ms) VALUES (substr(current_setting('application_name'), 6), 'tick', to_timestamp(:c0 / 1000.0), round(extract(epoch FROM clock_timestamp()) * 1000 - :c0, 3));
