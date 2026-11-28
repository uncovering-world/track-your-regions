-- a traveller's read: a country's page with the traveller's marks on its places (country_places, a page of 500, each place ticked or not); the traveller drawn by the long tail
\set r random(0, :wsum - 1)
SELECT user_id AS u FROM work_pick WHERE cum > :r ORDER BY cum LIMIT 1 \gset
SELECT round(extract(epoch FROM clock_timestamp()) * 1000, 3) AS c0 \gset
SELECT c.place_id, c.kinds, EXISTS (SELECT 1 FROM visited_places vp WHERE vp.user_id = :u AND vp.place_id = c.place_id) AS ticked
  FROM country_places('CI') c ORDER BY c.place_id LIMIT 500;
INSERT INTO work_op_log (class, op, started, ms) VALUES (substr(current_setting('application_name'), 6), 'country_page', to_timestamp(:c0 / 1000.0), round(extract(epoch FROM clock_timestamp()) * 1000 - :c0, 3));
