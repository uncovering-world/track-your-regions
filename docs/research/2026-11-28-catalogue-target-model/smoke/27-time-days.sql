-- smoke/27-time-days.sql: Days and spans read across a change of borders, each rule with a case.
-- It runs under the canon's releases: 2013 (Crimea Ukraine's under every view), 2014 (Ukraine's under the canon's,
-- Russia's under Russia's view), 2017 (Artsakh standing), 2024 (Artsakh replaced by Azerbaijan, today's).
-- It holds ADR-0219 d6 and #2579; the canon's D049.
-- Cases time-700 to time-702: the countries of a span in the borders of its last day, and the past-trip picker over a
-- span: ticked on a trip that meets it, placed as the release of those days placed it.
-- It needs from earlier files:
--   smoke/14-regions-first-release.sql: the helpers c_user, c_visit; the variables :c_key_artsakh, :c_simf
-- and smoke.sql's helpers (d, pov, t_admitted_place, t_canon_key, t_name) and the base layer (smoke/01-base.sql).

-- ---------------------------------------------------------------- a winter in Simferopol across Crimea's change
-- Two trips to Simferopol, on 28 December 2013 and 10 February 2014. The 2013 release gives Crimea to Ukraine under every
-- view; the 2014 release states the end of 2014, Russia's under Russia's view
BEGIN;
SELECT c_user('a winter in Simferopol, 2013 to 2014 (days fixture)') AS dy_crim_u \gset
SELECT c_visit(:dy_crim_u, :c_simf, '2013-12-28', '2014-02-10') AS dy_crim_v \gset
SELECT expect('time-700 the countries of a span are read in the borders of its last day: a winter in Simferopol from 20 December 2013 to 2 April 2014, under Russia''s view, reads Crimea in the 2014 release, Russian, and the same view''s December 2013 alone in the 2013 release, Ukrainian',
  coalesce((SELECT string_agg(c.key, ',' ORDER BY c.key) FROM countries_in(:dy_crim_u, int4range(d('2013-12-20'), d('2014-04-03')), pov('RU')) x
              JOIN countries c ON c.id = x.country_id), 'none')
  || '/' || coalesce((SELECT string_agg(c.key, ',' ORDER BY c.key) FROM countries_in(:dy_crim_u, int4range(d('2013-12-20'), d('2014-01-01')), pov('RU')) x
                       JOIN countries c ON c.id = x.country_id), 'none'),
  'RU/UA');
-- the past-trip picker over six weeks of early 2014: Neapolis Scythica, the Scythian capital on Simferopol's edge, ticked
-- on the same two trips, is ticked then by the trip of 10 February, inside those weeks (no one trip holds them all)
INSERT INTO kinds (id, name, slug) VALUES (9700, 'Sights (days fixture)', 'sights-days-fixture');
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 9700);
SELECT t_admitted_place('Neapolis Scythica', 9700, 34.0819, 44.9631) AS dy_neapolis \gset
SELECT settle_now();
SELECT c_visit(:dy_crim_u, :dy_neapolis, '2013-12-28', '2014-02-10') IS NOT NULL AS dy_neapolis_ticked, t_canon_key('area/crimea') AS dy_key_crimea \gset
SELECT expect('time-701 the picker''s "ticked then" is a trip that meets the days: Neapolis Scythica, picked for 15 January to 28 February 2014, is ticked then by the trip of 10 February, which lies inside the span and holds none of its other days',
  coalesce((SELECT string_agg(DISTINCT x.ticked || ':' || x.ticked_then, ',') FROM trip_picker(:dy_crim_u, :dy_key_crimea, int4range(d('2014-01-15'), d('2014-03-01'))) x
             WHERE x.place_id = :dy_neapolis), 'not listed'),
  'true:true');
ROLLBACK;

-- ---------------------------------------------------------------- the picker over Artsakh's last years
-- A traveller picking places for a trip to Artsakh in May 2019, after the fact: the picker reads the release that spoke
-- for May 2019, the 2017 one, in which Artsakh stood, and offers the We Are Our Mountains monument in Stepanakert; today's
-- release replaced Artsakh by Azerbaijan, whose leaf would offer every Azerbaijani place, the Maiden Tower in Baku among
-- them
BEGIN;
INSERT INTO kinds (id, name, slug) VALUES (9700, 'Sights (days fixture)', 'sights-days-fixture');
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 9700);
SELECT t_admitted_place('We Are Our Mountains, Stepanakert', 9700, 46.7517, 39.8350) AS dy_mountains,
       t_admitted_place('Maiden Tower, Baku', 9700, 49.8372, 40.3661) AS dy_maiden \gset
SELECT settle_now();
SELECT c_user('a trip to Artsakh in May 2019 (days fixture)') AS dy_stk_u \gset
SELECT expect('time-702 the past-trip picker places a region''s places as the release of the days placed them: Artsakh picked for May 2019 offers the We Are Our Mountains monument, as the 2017 release placed it, and not the Maiden Tower in Baku, which today''s release puts in Artsakh''s stead',
  coalesce((SELECT string_agg(DISTINCT t_name(x.place_id, NULL), ', ') FROM trip_picker(:dy_stk_u, :c_key_artsakh, int4range(d('2019-05-01'), d('2019-05-16'))) x
             WHERE x.place_id IN (:dy_mountains, :dy_maiden)), 'none'),
  'We Are Our Mountains, Stepanakert');
ROLLBACK;
