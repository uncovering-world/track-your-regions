-- smoke/27-traveller-days.sql: A traveller's readers by day and by span, each rule with a case.
-- It runs under the canon's releases (the 2013, 2014 and 2017 releases, 2022 and 2024 live, 2024 today's).
-- It holds ADR-0219 d9; the canon's D049.
-- Cases traveller-780 to traveller-783: a traveller with no rows reads the day's release, the map by a day holds that
-- day's trips, a trip's ground holds a pin's rows on the trip's days, and a merge's move of a tick marks the traveller.
-- It needs from earlier files:
--   smoke/14-regions-first-release.sql: the helpers c_user, c_visit; the variables :c_chianti, :c_hk, :c_siena
-- and smoke.sql's helpers (d, edtf_days, edtf_day, t_view_key) and the base layer (smoke/01-base.sql).

-- ---------------------------------------------------------------- a traveller with no rows yet
-- A new traveller has no state row: a dated read of theirs (the tile of their map of a past trip) reads the release that
-- speaks for the day, as it will once they are derived, never today's
BEGIN;
SELECT c_user('a traveller with no rows yet (days fixture)') AS dy_new \gset
SELECT expect('traveller-780 a traveller with no rows yet reads the release that speaks for the day: a new traveller''s map of a trip in June 2013 is drawn in the 2013 release, never in today''s',
  (SELECT count(*) FROM traveller_state WHERE user_id = :dy_new) || '/' || traveller_release_on(:dy_new, d('2013-06-01')) || '/'
  || (traveller_release_on(:dy_new, d('2013-06-01')) <> current_release()),
  '0/213/true');
ROLLBACK;

-- ---------------------------------------------------------------- the map by a day holds that day's trips
-- A day trip to Hong Kong on New Year's Eve 2024: the map "by the end of 2024" is the map of 31 December, so it holds
-- the trip made that day; the map of the day before does not
BEGIN;
SELECT c_user('a day in Hong Kong on 31 December 2024 (days fixture)') AS dy_hk \gset
SELECT c_visit(:dy_hk, :c_hk, '2024-12-31') IS NOT NULL AS dy_hk_ticked \gset
SELECT expect('traveller-781 the map by a day holds the trips made on that day: a day trip to Hong Kong on 31 December 2024 is on the map by the end of 2024, and not on the map of the day before',
  coalesce((SELECT string_agg(cr.external_id || ':' || m.paint, ',' ORDER BY cr.external_id) FROM map_by(:dy_hk, d('2024-12-31')) m
              JOIN canon_regions cr ON cr.id = m.region_id), 'nothing')
  || '/' || coalesce((SELECT string_agg(cr.external_id || ':' || m.paint, ',' ORDER BY cr.external_id) FROM map_by(:dy_hk, d('2024-12-30')) m
                       JOIN canon_regions cr ON cr.id = m.region_id), 'nothing'),
  'HK:visited/nothing');
ROLLBACK;

-- ---------------------------------------------------------------- a pin's rows on its trip's days
-- A pin dropped on Lviv's market square, with a trip in May 2019: its ground rows name no trip of their own (a pin's ground is
-- the pin's, whatever the day), and the tick holds a trip in 2019, so the year's reads hold them: Ukraine among the
-- countries of 2019, and Lviv's leaf on the map by the end of 2019
BEGIN;
SELECT c_user('a pin on Lviv in May 2019 (days fixture)') AS dy_pin_u \gset
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (:dy_pin_u, 'Lviv, Rynok Square', ST_SetSRID(ST_MakePoint(24.0316, 49.8419), 4326), 100, 'map') RETURNING id AS dy_pin \gset
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:dy_pin, '2019-05');
SELECT expect('traveller-782 a trip''s ground holds the rows of a tick that name no trip of their own where the tick holds a trip on those days: a pin on Lviv with a trip in May 2019 counts Ukraine among the countries of 2019 and paints Lviv''s leaf on the map by the end of 2019',
  coalesce((SELECT string_agg(c.key, ',' ORDER BY c.key) FROM countries_in(:dy_pin_u, edtf_days('2019', '2019')) x JOIN countries c ON c.id = x.country_id), 'none')
  || '/' || coalesce((SELECT string_agg(cr.external_id || ':' || m.paint, ',' ORDER BY cr.external_id) FROM map_by(:dy_pin_u, d('2019-12-31')) m
                       JOIN canon_regions cr ON cr.id = m.region_id), 'nothing')
  || '/' || coalesce((SELECT string_agg(cr.external_id || ':' || m.paint, ',' ORDER BY cr.external_id) FROM map_by(:dy_pin_u, d('2018-12-31')) m
                       JOIN canon_regions cr ON cr.id = m.region_id), 'nothing'),
  'UA/UA:visited/nothing');
ROLLBACK;

-- ---------------------------------------------------------------- a merge's move of a tick
-- Chianti merged into the province of Siena: the region writer moves Chianti's ticks onto Siena's key. Those statements
-- are settle's own, never the traveller's (move_key_ticks() runs as tyr_settle), so the traveller is marked for the
-- background pass and not derived in the merge's transaction, however few travellers it moves
BEGIN;
SELECT c_user('a tick on Chianti (days fixture)') AS dy_chianti_u \gset
INSERT INTO visits (user_id, region_key_id) VALUES (:dy_chianti_u, t_view_key(:c_chianti)) RETURNING id AS dy_chianti_v \gset
SELECT traveller_marked(:dy_chianti_u) AS dy_marked_before \gset
SELECT move_key_holders(t_view_key(:c_chianti), t_view_key(:c_siena));
SELECT expect('traveller-783 a merge''s move of a tick is settle''s statement, never the traveller''s: the tick on Chianti moved onto Siena''s key marks its traveller for the background pass, even when it moves one traveller''s tick alone',
  :'dy_marked_before' || '/' || (SELECT count(*) FROM visits WHERE id = :dy_chianti_v AND region_key_id = t_view_key(:c_siena)) || '/' || traveller_marked(:dy_chianti_u),
  'f/1/true');
ROLLBACK;
