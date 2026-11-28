-- model.sql § 16, the ground a tick stands on and what a view paints of it: a visit's place, country and region, the
--   progress per country and the paint of a view.

-- The time axis of a traveller's ground: each stretch of days one live release speaks for (releases_on(): a backfill
-- its year, today's release today and onward, the mirror every day until a release replaces it), that release, and
-- the day the stretch is read on: today in today's stretch, else its last day, or its first where it runs on. The
-- days no release speaks for read the release nearest them, as a trip's do. Cut at every bound of a live release's
-- days and at today, and joined where one release speaks for neighbouring cuts.
CREATE OR REPLACE FUNCTION release_stretches() RETURNS TABLE (days int4range, release_id smallint, read_day int)
LANGUAGE sql STABLE AS $$
  WITH td AS (SELECT (SELECT today_day()) AS d),
  b AS (SELECT DISTINCT x.x FROM (SELECT lower(release_days(r.id)) FROM canon_releases r WHERE r.state = 'live'
                                  UNION ALL SELECT upper(release_days(r.id)) FROM canon_releases r WHERE r.state = 'live'
                                  UNION ALL SELECT td.d FROM td UNION ALL SELECT td.d + 1 FROM td) x(x)
         WHERE x.x IS NOT NULL),
  cuts AS (SELECT int4range(lag(b.x) OVER (ORDER BY b.x), b.x) AS days FROM b
           UNION ALL SELECT int4range(max(b.x), NULL) FROM b),
  i AS (SELECT c.days, current_release(int4range(r.d, r.d + 1)) AS rel
          FROM cuts c CROSS JOIN td
         CROSS JOIN LATERAL (SELECT CASE WHEN c.days @> td.d THEN td.d WHEN upper(c.days) IS NOT NULL THEN upper(c.days) - 1
                                         ELSE lower(c.days) END AS d) r),
  n AS (SELECT i.*, CASE WHEN i.rel IS NOT DISTINCT FROM lag(i.rel) OVER (ORDER BY lower(i.days) NULLS FIRST) THEN 0 ELSE 1 END AS step FROM i),
  g AS (SELECT n.days, n.rel, sum(n.step) OVER (ORDER BY lower(n.days) NULLS FIRST) AS grp FROM n),
  m AS (SELECT range_merge(range_agg(g.days)) AS days, min(g.rel) AS rel FROM g GROUP BY g.grp)
  SELECT m.days, m.rel,
         CASE WHEN m.days @> td.d THEN td.d WHEN upper(m.days) IS NOT NULL THEN upper(m.days) - 1 ELSE coalesce(lower(m.days), td.d) END
    FROM m CROSS JOIN td
$$;

-- Whether a place's country changed between a trip and today under a point of view (#2579: a change of country closes
-- the region): the countries of the leaf the place stood in on the trip's first day, as the release of that day
-- states them, share none with the countries of the leaves it stands in today. Crimea in 2013 is Ukraine's and today
-- Russia's under the canon's view, Ukraine's under Ukraine's: closed under the first, counted under the second. Only a
-- stated change closes: a day no release states reads no country (#616: "a date that no release
-- covers reads none"), and no change is read from it, so a trip to Florence in 2018, before the canon's first release,
-- counts Tuscany as an undated tick does while the trip itself shows no country; a leaf its release gives no row, or a
-- place with no country read today, is no change either. Today is the day p_day the ground is derived on.
CREATE OR REPLACE FUNCTION country_changed(p_place int, region_then int, rel_then smallint, day int, rel smallint, p_pov smallint, p_day int)
RETURNS boolean
LANGUAGE sql STABLE AS $$
  WITH thn AS (SELECT coalesce(c.country_id::text, c.no_country_basis) AS k FROM region_countries(rel_then, region_then, p_pov, day) c),
  nw AS (SELECT coalesce(c.country_id::text, c.no_country_basis) AS k
           FROM place_canon pc CROSS JOIN LATERAL region_countries(rel, pc.region_id, p_pov, release_day(rel)) c
          WHERE pc.place_id = p_place AND pc.release_id = rel AND pc.days @> p_day AND pc.listing = 'offered'
            AND pc.by_ground)
  SELECT EXISTS (SELECT 1 FROM thn) AND EXISTS (SELECT 1 FROM nw) AND NOT EXISTS (SELECT 1 FROM thn JOIN nw USING (k)) $$;

-- visit_ground()'s trips: each of the traveller's live visits with the days of each of its trips and the venue a trip
-- names (a visit with no dated trip read undated; one with no trip once, undated), and what the visit ticks; of the
-- ticks p_ticks only, every one when NULL.
CREATE OR REPLACE FUNCTION visit_trips_of(p_user int, p_ticks int[])
RETURNS TABLE (id int, days int4range, at_place int, place_id int, work_id int, country_id smallint, country_pov_id smallint,
               country_release_id smallint)
LANGUAGE sql STABLE AS $$
  SELECT DISTINCT v.id, t.days, (SELECT coalesce(f.merged_into_id, f.id) FROM places f WHERE f.id = t.at_place_id),
         v.place_id, v.work_id, v.country_id, v.country_pov_id, v.country_release_id
    FROM live_visits v LEFT JOIN visit_trips t ON t.visit_id = ANY (v.visit_ids)
   WHERE v.user_id = p_user AND (p_ticks IS NULL OR v.id = ANY (p_ticks))
     AND (t.visit_id IS NULL OR t.days IS NOT NULL OR t.at_place_id IS NOT NULL
          OR NOT EXISTS (SELECT 1 FROM visit_trips d WHERE d.visit_id = ANY (v.visit_ids) AND d.days IS NOT NULL))
$$;

-- Whether a tick on the place paints nothing: a class, or a place offered only in kinds whose ticks paint none
-- (kinds.tick_paints); a place in no kind paints.
CREATE OR REPLACE FUNCTION place_paints_no_tick(p_place int) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM places p
     WHERE p.id = p_place
       AND (p.is_class
            OR (EXISTS (SELECT 1 FROM memberships m WHERE m.place_id = p.id AND m.state <> 'refused')
                AND NOT EXISTS (SELECT 1 FROM memberships m JOIN kinds k ON k.id = m.kind_id
                                 WHERE m.place_id = p.id AND m.state <> 'refused' AND k.tick_paints))))
$$;

-- visit_ground()'s place and work ticks, a row a trip: the place it stood at (the visit's place, the venue the trip
-- names, or the one venue the work was at then; for an event, the one place it was held at then unless its own ground
-- places it), and whether the tick is asked where instead (a work at several venues, an event held at several places, a
-- place that paints no tick). An undated trip is read on the day p_day; trip_days is a dated trip's own days.
CREATE OR REPLACE FUNCTION visit_trip_places(p_user int, p_day int, p_ticks int[])
RETURNS TABLE (id int, days int4range, dated boolean, place_id int, asked boolean, trip_days int4range)
LANGUAGE sql STABLE AS $$
  WITH
  t AS (SELECT * FROM visit_trips_of(p_user, p_ticks) t WHERE t.place_id IS NOT NULL OR t.work_id IS NOT NULL),
  tp AS (
    SELECT t.id, coalesce(t.days, int4range(p_day, p_day + 1)) AS days, t.days IS NOT NULL AS dated, t.days AS trip_days,
           coalesce(t.place_id, t.at_place, CASE WHEN w.n = 1 THEN w.venue END) AS place_id,
           (t.work_id IS NOT NULL AND t.at_place IS NULL AND w.n > 1) OR place_paints_no_tick(t.place_id) AS asked
      FROM t
      LEFT JOIN LATERAL (
        SELECT count(DISTINCT wv.place_id) AS n, min(wv.place_id) AS venue FROM work_venues wv
         WHERE t.at_place IS NULL AND wv.work_id = t.work_id
           AND (t.days IS NULL OR wv.days && int4multirange(t.days))) w ON true),
  ev AS (
    SELECT tp.id, tp.days, h.n, h.venue
      FROM tp CROSS JOIN LATERAL (
        SELECT count(*) AS held, count(DISTINCT x.venue) FILTER (WHERE x.on_days) AS n, min(x.venue) FILTER (WHERE x.on_days) AS venue
          FROM (SELECT coalesce(f.merged_into_id, f.id) AS venue, NOT tp.dated OR s.shown_days && int4multirange(tp.days) AS on_days
                  FROM shown_claims s JOIN places f ON f.id = s.value_place_id
                 WHERE s.place_id = tp.place_id AND s.work_id IS NULL AND s.field = 'held_at') x) h
     WHERE h.held > 0 AND NOT tp.asked)
  SELECT tp.id, tp.days, tp.dated,
         CASE WHEN e.id IS NULL THEN tp.place_id
              WHEN e.n <> 1 THEN NULL
              WHEN EXISTS (SELECT 1 FROM place_canon g WHERE g.place_id = tp.place_id AND g.listing = 'offered' AND g.by_ground)
              THEN tp.place_id ELSE e.venue END,
         tp.asked OR coalesce(e.n <> 1, false), tp.trip_days
    FROM tp LEFT JOIN ev e ON e.id = tp.id AND e.days = tp.days
$$;

-- The leaves a place stood on in the days of a dated trip, as the release of those days lists them, and whether a
-- change since closed each by the release p_rel read under the point of view p_pov: a release since replaced the
-- region as an entity (a change of power), or its country then is not its country today (a change of country).
CREATE OR REPLACE FUNCTION trip_leaves_then(p_place int, p_days int4range, p_rel smallint, p_pov smallint, p_day int)
RETURNS TABLE (region_id int, closed boolean)
LANGUAGE sql STABLE AS $$
  SELECT pc.region_id,
         EXISTS (SELECT 1 FROM canon_carry(pc.region_id, s.rel, p_rel) c WHERE c.replaced)
         OR country_changed(p_place, pc.region_id, s.rel, lower(p_days), p_rel, p_pov, p_day)
    FROM (SELECT current_release(p_days) AS rel) s
    JOIN place_canon pc ON pc.place_id = p_place AND pc.release_id = s.rel AND pc.days && p_days AND pc.listing = 'offered'
     AND pc.by_ground
$$;

-- visit_ground()'s place and work ticks in the release p_rel read under the point of view p_pov: each trip on the
-- leaves its place stands on (counted, several or lighter), closed where every leaf it stood on then is, asked where
-- when unplaced and not answered; on the day p_day, of the ticks p_ticks (every one when NULL).
CREATE OR REPLACE FUNCTION visit_place_ground(p_user int, p_rel smallint, p_pov smallint, p_day int, p_ticks int[])
RETURNS TABLE (visit_id int, region_id int, state text, place_id int, trip_days int4range)
LANGUAGE sql STABLE AS $$
  WITH
  tq AS MATERIALIZED (SELECT * FROM visit_trip_places(p_user, p_day, p_ticks)),
  -- each dated trip, the leaves its place stood on then, and whether a change since closed them (#2579, ADR-0219 d6):
  -- the releases since replaced the region as an entity (a change of power: Artsakh, dissolved on 1 January 2024), or
  -- its country then is not its country today under the point of view (a change of country: Crimea in 2014). A
  -- redrawing carries the trip to today's region (Spain's split; Languedoc-Roussillon into Occitanie)
  tr AS (SELECT tq.id, tq.days, tq.dated, tq.place_id, tq.trip_days FROM tq WHERE tq.place_id IS NOT NULL AND NOT tq.asked),
  then_leaf AS (
    SELECT tr.id, tr.days, tr.place_id, l.region_id, l.closed
      FROM tr CROSS JOIN LATERAL trip_leaves_then(tr.place_id, tr.days, p_rel, p_pov, p_day) l WHERE tr.dated),
  -- a trip is closed when every leaf it stood on then is; the rest stand on today's ground
  shut AS (SELECT t.id, t.days, t.place_id FROM then_leaf t GROUP BY t.id, t.days, t.place_id HAVING bool_and(t.closed)),
  open AS (SELECT tr.* FROM tr WHERE NOT EXISTS (SELECT 1 FROM shut s WHERE s.id = tr.id AND s.days = tr.days AND s.place_id = tr.place_id)),
  pg AS (
    SELECT o.id, o.days, pc.region_id, pc.cause, pc.by_ground, o.place_id, o.trip_days
      FROM open o JOIN place_canon pc ON pc.place_id = o.place_id AND pc.release_id = p_rel AND pc.days && o.days
       AND pc.listing = 'offered'),
  ground AS (
    SELECT pg.id, pg.days, pg.region_id, pg.place_id, pg.trip_days FROM pg WHERE pg.by_ground),
  held AS (
    SELECT pg.id, pg.days, pg.region_id, pg.place_id, pg.trip_days FROM pg WHERE pg.cause = 'held'
       AND NOT EXISTS (SELECT 1 FROM ground g WHERE g.id = pg.id AND g.days = pg.days)),
  leafset AS (
    SELECT x.id, x.region_id, x.place_id, x.trip_days, count(*) OVER (PARTITION BY x.id, x.days) AS n,
           -- the release a parameter, so release_leaves() is inlined to a probe of the region: given as a sub-select,
           -- it is called for each row and reads every leaf
           EXISTS (SELECT 1 FROM release_leaves(p_rel) l WHERE l.region_id = x.region_id) AS leaf
      FROM (SELECT DISTINCT * FROM ground UNION SELECT DISTINCT * FROM held) x)
  SELECT DISTINCT * FROM (
    SELECT l.id, l.region_id, CASE WHEN NOT l.leaf THEN 'lighter' WHEN l.n = 1 THEN 'counted' ELSE 'several' END, l.place_id, l.trip_days
      FROM leafset l
    UNION ALL
    SELECT t.id, t.region_id, 'closed', t.place_id, t.days
      FROM then_leaf t WHERE t.closed AND EXISTS (SELECT 1 FROM shut s WHERE s.id = t.id AND s.days = t.days AND s.place_id = t.place_id)
    UNION ALL
    SELECT v.id, NULL, 'asked', v.place_id, NULL
      FROM live_visits v
     WHERE v.user_id = p_user AND v.id IN (SELECT tq.id FROM tq)
       AND (EXISTS (SELECT 1 FROM tq WHERE tq.id = v.id AND tq.asked)
            OR (NOT EXISTS (SELECT 1 FROM leafset l WHERE l.id = v.id) AND EXISTS (SELECT 1 FROM pg WHERE pg.id = v.id)))
       AND NOT EXISTS (SELECT 1 FROM visit_answers a WHERE a.visit_id = ANY (v.visit_ids) AND a.question = 'where')) g
$$;

-- visit_ground()'s country ticks in the release p_rel: the leaves each trip stands on, closed, counted or
-- lighter; on the day p_day, of the ticks p_ticks (every one when NULL).
CREATE OR REPLACE FUNCTION visit_country_ground(p_user int, p_rel smallint, p_day int, p_ticks int[])
RETURNS TABLE (visit_id int, region_id int, state text, trip_days int4range)
LANGUAGE sql STABLE AS $$
  WITH
  -- a country tick: each dated trip reads the release of its days on its first day, an undated one the
  -- release read today; where that gives the country no leaf (days no release speaks for, a country gone since:
  -- x-artsakh), the release it was ticked in on its own days. It stands on the country's leaves of the main count, the
  -- ordinary ones (decision Б: a tick on France is no landing on Clipperton), or on all of them where it has none
  -- (Antarctica). The leaves are carried to the release read: one a release replaced since, or, for a dated trip, one
  -- that holds no leaf of the country now under the point of view, is closed (#2579); one leaf counts, several, or a
  -- region the release read divides (Russia ticked in 2024, read in a release that gives it oblasts), are painted
  -- lighter (Cyprus under Cyprus's view)
  ctr AS (
    SELECT DISTINCT t.id, t.country_id, t.country_pov_id, t.country_release_id, t.days, t.days IS NOT NULL AS dated
      FROM visit_trips_of(p_user, p_ticks) t WHERE t.country_id IS NOT NULL),
  ctry_try AS (
    SELECT c.*, o.ord, o.s, o.dy
      FROM ctr c CROSS JOIN LATERAL (VALUES
        (1, CASE WHEN c.dated THEN current_release(c.days) ELSE p_rel END, coalesce(lower(c.days), p_day)),
        (2, c.country_release_id, greatest(lower(release_days(c.country_release_id)),
                                           least(coalesce(lower(c.days), p_day), upper(release_days(c.country_release_id)) - 1)))) o(ord, s, dy)),
  ctry_hit AS (
    SELECT h.id, h.days, h.dated, h.ord, h.s, h.country_id, h.country_pov_id, h.region_id
      FROM (SELECT t.id, t.days, t.dated, t.ord, t.s, t.country_id, t.country_pov_id, l.region_id, crr.access,
                   bool_or(crr.access = 'ordinary') OVER (PARTITION BY t.id, t.days, t.ord) AS main
              FROM ctry_try t CROSS JOIN LATERAL country_leaves(t.country_id, t.s, t.country_pov_id, t.dy) l
              JOIN canon_region_releases crr ON crr.release_id = t.s AND crr.region_id = l.region_id) h
     WHERE h.access = 'ordinary' OR NOT h.main),
  ctry_then AS (
    SELECT h.* FROM ctry_hit h
     WHERE h.ord = (SELECT min(x.ord) FROM ctry_hit x WHERE x.id = h.id AND x.days IS NOT DISTINCT FROM h.days)),
  ctry_now AS (
    SELECT DISTINCT c.id, CASE WHEN c.dated THEN c.days END AS trip_days, CASE WHEN k.replaced THEN c.region_id ELSE k.region_id END AS region_id,
           k.replaced OR (c.dated AND NOT EXISTS (SELECT 1 FROM canon_under(p_rel, k.region_id) u
                                                    JOIN country_leaves(c.country_id, p_rel, c.country_pov_id) l ON l.region_id = u.region_id)) AS closed
      FROM ctry_then c CROSS JOIN LATERAL canon_carry(c.region_id, c.s, p_rel) k),
  -- one leaf open over all the tick's trips counts, as one ground the tick stands on
  cn AS (SELECT x.id, count(DISTINCT x.region_id) FILTER (WHERE NOT x.closed) AS n FROM ctry_now x GROUP BY x.id),
  ctry AS (
    SELECT x.id, x.region_id, x.closed, x.trip_days, cn.n,
           EXISTS (SELECT 1 FROM release_leaves(p_rel) l WHERE l.region_id = x.region_id) AS leaf
      FROM ctry_now x JOIN cn ON cn.id = x.id)
  SELECT DISTINCT c.id, c.region_id, CASE WHEN c.closed THEN 'closed' WHEN c.n = 1 AND c.leaf THEN 'counted' ELSE 'lighter' END, c.trip_days
    FROM ctry c
$$;

-- visit_ground()'s ticks, each on its own ground: the place and work ticks, the country ticks, and the region and
-- own-point ticks, in the release p_rel under the point of view p_pov on the day p_day, of the ticks p_ticks (every one
-- when NULL).
CREATE OR REPLACE FUNCTION visit_tick_ground(p_user int, p_rel smallint, p_pov smallint, p_day int, p_ticks int[])
RETURNS TABLE (visit_id int, region_id int, state text, place_id int, own_point geometry, own_radius_m int, view_region_id int,
               trip_days int4range)
LANGUAGE sql STABLE AS $$
  WITH r AS (SELECT p_rel AS rel, p_pov AS pv),
  v AS (SELECT lv.id, lv.region_id, lv.canon_region_id, lv.region_change_id, lv.own_point_location, lv.own_point_radius_m
          FROM live_visits lv WHERE lv.user_id = p_user AND (p_ticks IS NULL OR lv.id = ANY (p_ticks))),
  carried AS (
    SELECT DISTINCT v.id, CASE WHEN c.replaced THEN v.canon_region_id ELSE c.region_id END AS region_id, c.carried, c.replaced,
           count(*) OVER (PARTITION BY v.id) AS n
      FROM r CROSS JOIN v CROSS JOIN LATERAL key_canon(v.canon_region_id, r.rel) c
     WHERE v.canon_region_id IS NOT NULL),
  pt AS (
    SELECT v.id, w.region_id, count(*) OVER (PARTITION BY v.id) AS n, v.own_point_location, v.own_point_radius_m
      FROM v CROSS JOIN LATERAL held_within_reach(v.own_point_location, (SELECT rel FROM r), v.own_point_radius_m) w
     WHERE v.own_point_location IS NOT NULL),
  vr AS (
    SELECT v.id, rc.canon_region_id AS region_id, count(*) OVER (PARTITION BY v.id) AS n, v.region_change_id, vg.ended, v.region_id AS view_region_id
      FROM v JOIN region_canon rc ON rc.region_id = v.region_id
      JOIN regions vg ON vg.id = v.region_id JOIN world_views vw ON vw.id = vg.world_view_id AND vw.derived_release_id = (SELECT rel FROM r)
     WHERE v.region_id IS NOT NULL)
  -- the place and work ticks, the country ticks, and the region and own-point ticks read here
  SELECT DISTINCT * FROM (
    SELECT p.visit_id, p.region_id, p.state, p.place_id, NULL::geometry, NULL::int, NULL::int, p.trip_days
      FROM r CROSS JOIN LATERAL visit_place_ground(p_user, r.rel, r.pv, p_day, p_ticks) p
    UNION ALL
    SELECT c.id, c.region_id,
           CASE WHEN c.replaced THEN 'closed'
                WHEN c.carried AND c.n = 1 AND EXISTS (SELECT 1 FROM r CROSS JOIN LATERAL release_leaves(r.rel) l WHERE l.region_id = c.region_id)
                THEN 'counted' ELSE 'lighter' END, NULL, NULL, NULL, NULL, NULL
      FROM carried c
    UNION ALL
    SELECT c.visit_id, c.region_id, c.state, NULL, NULL, NULL, NULL, c.trip_days FROM r CROSS JOIN LATERAL visit_country_ground(p_user, r.rel, p_day, p_ticks) c
    UNION ALL
    SELECT p.id, p.region_id, CASE WHEN p.n = 1 THEN 'counted' ELSE 'several' END, NULL, p.own_point_location, p.own_point_radius_m, NULL, NULL FROM pt p
    UNION ALL
    SELECT x.id, x.region_id, CASE WHEN x.ended THEN 'closed' WHEN x.region_change_id IS NOT NULL THEN 'lighter' WHEN x.n = 1 THEN 'counted' ELSE 'several' END,
           NULL, NULL, NULL, x.view_region_id, NULL
      FROM vr x) g
$$;

-- The ground a traveller's visits stand on, in a release, as the counting layer reads it (ADR-0219 d3, d5, d6, d8;
-- ADR-0224 d4, d6). Stored for the traveller over the time axis of their basis, under the canon's point of view
-- (traveller_ground, ADR-0219 d9 as narrowed), with the exceptions of each point of view a reader may pick
-- (traveller_ground_pov); derived (visit_ground_of()) only by the traveller's derivation and its check. One row per visit and canon region, with what it does there:
--   counted  the visit counts the leaf;
--   several  one trip's ground lies on more than one leaf, or a region drawn over several (Lake Baikal over Irkutsk and
--            Buryatia: ADR-0224 d4): it counts none, is painted lighter on the region they share, and asks
--            which side (the Øresund Bridge, the Walls of Nicosia, Victoria Falls); a side's answer is a tick of
--            its own (visit_answers 'side', made_by_answer), counted as a tick. A sighting at a place whose tick's
--            sides lie on different leaves (a hippo at Victoria Falls, ticked from both banks), with no side of its
--            own, asks its side too, on the tick's leaves and naming the place (place_id), until the traveller
--            answers that sighting (visit_answers.where_answer_id): the hippo's sighting at the Øresund Bridge, ticked
--            from both landfalls, is asked on, its falls answered;
--   lighter  painted, never counted: a tick on a region the counting layer divides ("somewhere in Tuscany"), one
--            whose region split since (offered, asked where), a country tick that is not one leaf (Cyprus;
--            Russia ticked in 2024 and read in a release that gives it oblasts);
--   closed   a region a change closed since the visit (#2579): a region tick on one a release
--            replaced as an entity, or on a view's region closed since (the Estonian SSR), a trip on ground
--            whose region was replaced (Stepanakert in 2019: Artsakh) or whose country changed under the point of view
--            (Crimea in 2013, under the canon's view). Kept on that region, shown, counted nowhere today, never toward
--            the country that holds the ground now; a redrawing carries. A day no release states closes nothing: no
--            change is stated (#616; Florence in 2018 counts Tuscany).
-- A row counts whatever access mark its leaf carries (D075: the mark decides no count by itself); "k of N" splits by it.
-- A region tick's row names the view region ticked (view_region_id), which view_paint() counts within.
--   asked    the visit stands nowhere until the traveller says where (its answers are ticks): a dish (thieboudienne),
--            a class object (the khachkar: ADR-0219 d5), a place whose kinds' ticks paint nothing
--            (kinds.tick_paints), an event held at two places or on periods the trip misses (Burning Man undated: the rule
--            as ADR-0225 d45 narrows it), a sighting naming no venue of a work two venues held. The
--            one reader of "asked where", until a 'where' answer is given.
-- Each trip is read on its own days: its place's ground then, a work's venue of that trip (the Great Wave at the
-- British Museum in 2022 and at the Met in 2024 counts London and New York), else the one venue that held it on the
-- trip's days; an undated sighting the one venue that ever held the work (The Concert, at the Gardner until 1990),
-- asked where when several did (the Pergamon Altar, in the Hermitage from 1945 to 1958, then in Berlin); an event the
-- one place it was held at then. An undated trip is read today only where the visit has no dated trip, or where it
-- names a venue. The twins' ticks are read as one visit.
-- The rule, derived from a traveller's ticks (p_ticks: those only, every one when NULL) in the release p_rel under the
-- point of view p_pov on the day p_day: the one statement of the ground, which fills the stored ground
-- (traveller_ground) and its points of view's exceptions.
CREATE OR REPLACE FUNCTION visit_ground_of(p_user int, p_rel smallint, p_pov smallint, p_day int, p_ticks int[])
RETURNS TABLE (visit_id int, region_id int, state text, place_id int, own_point geometry, own_radius_m int, view_region_id int,
               trip_days int4range)
LANGUAGE sql STABLE AS $$
  WITH g AS MATERIALIZED (SELECT * FROM visit_tick_ground(p_user, p_rel, p_pov, p_day, p_ticks)),
  -- the traveller's ticks: an answer and the tick it is are one traveller's (visit_answers_answer_visit_fkey), so no
  -- other traveller's tick is read
  lv AS (SELECT l.id, l.place_id, l.visit_ids FROM live_visits l WHERE l.user_id = p_user AND (p_ticks IS NULL OR l.id = ANY (p_ticks))),
  -- each visit of those ticks with its tick, so an answer finds the tick it asks and the tick it is by an equality,
  -- one probe an answer, never one a pair of ticks
  lvv AS (SELECT l.id, l.place_id, x.vid FROM lv l CROSS JOIN LATERAL unnest(l.visit_ids) x(vid)),
  -- a tick whose own sides lie on different leaves (Victoria Falls from both banks)
  torn AS (
    SELECT t.id FROM lvv t JOIN visit_answers a ON a.visit_id = t.vid AND a.question = 'side' AND a.where_answer_id IS NULL
      JOIN lvv s ON s.vid = a.answer_visit_id JOIN g ON g.visit_id = s.id AND g.state = 'counted'
     GROUP BY t.id HAVING count(DISTINCT g.region_id) > 1)
  SELECT * FROM g
  UNION ALL
  -- a sighting at such a tick with no side of its own asks its side as the tick did, on the leaves the tick stands on
  SELECT DISTINCT sv.id, g.region_id, 'several', t.place_id, NULL::geometry, NULL::int, NULL::int, NULL::int4range
    FROM lvv sv JOIN visit_answers w ON w.visit_id = sv.vid AND w.question = 'where'
    JOIN lvv t ON t.vid = w.answer_visit_id AND t.id IN (SELECT torn.id FROM torn)
    JOIN g ON g.visit_id = t.id AND g.state = 'several'
   WHERE NOT EXISTS (SELECT 1 FROM visit_answers o WHERE o.where_answer_id = w.id)
$$;

-- The traveller's ground on the day p_day, in the borders of the release their basis reads for it (the map of a trip's
-- period: Dubrovnik in 1985 on Yugoslavia's leaf), under the point of view p_pov (the canon's when NULL): the stored
-- rows holding the day, less those the view drops and with those it adds (none for a view that reads as the canon's
-- does). A view the traveller's rows hold neither way is refused (traveller_pov_held()), never derived.
CREATE OR REPLACE FUNCTION visit_ground_on(p_user int, p_day int, p_pov smallint DEFAULT NULL)
RETURNS TABLE (visit_id int, region_id int, state text, place_id int, own_point geometry, own_radius_m int, view_region_id int)
LANGUAGE sql STABLE AS $$
  WITH t AS (SELECT t.user_id FROM traveller_basis(p_user) t WHERE traveller_pov_held(p_user, p_pov)),
  s AS (
    SELECT g.visit_id, g.region_id, g.state::text AS state, g.place_id, g.view_region_id, g.own_point
      FROM t JOIN traveller_ground g ON g.user_id = t.user_id AND g.valid_days @> p_day
    EXCEPT
    SELECT x.visit_id, x.region_id, x.state, x.place_id, x.view_region_id, x.own_point
      FROM t JOIN traveller_ground_pov x ON x.user_id = t.user_id AND x.pov_id = p_pov AND x.valid_days @> p_day AND NOT x.added
    UNION
    SELECT x.visit_id, x.region_id, x.state, x.place_id, x.view_region_id, x.own_point
      FROM t JOIN traveller_ground_pov x ON x.user_id = t.user_id AND x.pov_id = p_pov AND x.valid_days @> p_day AND x.added)
  SELECT s.visit_id, s.region_id, s.state, s.place_id,
         (SELECT v.own_point_location FROM visits v WHERE v.id = s.visit_id AND s.own_point),
         (SELECT v.own_point_radius_m FROM visits v WHERE v.id = s.visit_id AND s.own_point), s.view_region_id
    FROM s
$$;

-- The ground over the stretches of a basis's time axis (p_basis: each stretch read in its release on its read day)
-- under the point of view p_pov, of the ticks p_ticks (every one when NULL) read with the ticks p_read: a row a tick,
-- region and state over the days of every stretch that agrees on it, joined. What the stored ground holds, and what
-- the check derives it against.
CREATE OR REPLACE FUNCTION ground_over_time(p_user int, p_basis int, p_pov smallint, p_ticks int[], p_read int[])
RETURNS TABLE (visit_id int, region_id int, state text, place_id int, view_region_id int, own_point boolean, trip_days int4range,
               valid_days int4range)
LANGUAGE sql STABLE AS $$
  SELECT x.visit_id, x.region_id, x.state, x.place_id, x.view_region_id, x.own_point, x.trip_days, m.days
    FROM (SELECT d.visit_id, d.region_id, d.state, d.place_id, d.view_region_id, d.own_point IS NOT NULL AS own_point, d.trip_days,
                 range_agg(s.days) AS days
            FROM traveller_basis_stretches s
           CROSS JOIN LATERAL visit_ground_of(p_user, s.release_id, p_pov, s.read_day, p_read) d
           WHERE s.basis_id = p_basis AND (p_ticks IS NULL OR d.visit_id = ANY (p_ticks))
           GROUP BY d.visit_id, d.region_id, d.state, d.place_id, d.view_region_id, d.own_point IS NOT NULL, d.trip_days) x
   CROSS JOIN LATERAL unnest(x.days) m(days)
$$;


-- The ground as a traveller's screen reads it (visit_ground_of()'s rule): the traveller's stored ground on the day
-- their rows were derived on (visit_ground_on()), under the canon's point of view or a view their rows hold
-- (traveller_povs()): while a release that just went live is waiting to be derived for the traveller, the rows before
-- it are read whole. It takes no release: a screen reaches a release only through a day, and the map of a past day, in
-- the borders of the release that speaks for it, is visit_ground_on()'s, so no read a traveller's screen makes derives.
-- A row a tick and region, whichever trips put it there (a trip's own rows are the stored ground's, trip_days).
CREATE OR REPLACE FUNCTION visit_ground(p_user int, p_pov smallint DEFAULT NULL)
RETURNS TABLE (visit_id int, region_id int, state text, place_id int, own_point geometry, own_radius_m int, view_region_id int)
LANGUAGE sql STABLE AS $$
  SELECT g.* FROM traveller_basis(p_user) t CROSS JOIN LATERAL visit_ground_on(p_user, t.day, p_pov) g
$$;

-- No traveller read names a release: a release read as if it spoke today (a staged one, a withdrawn one) is the rule's
-- (visit_ground_of(), country_lines()), which the schema's owner calls.

-- A trip's page and the dated reads ("countries in 2019", "my map by the end of 2010"): the stored ground of the
-- traveller's trips on the days p_days as it stands on the day p_on (a trip's page today, a year's count in that
-- year's borders), a row a tick and region: the rows a dated trip on those days gives (trip_days), and the rows no
-- trip gives of a tick holding a trip on them (a pin, a region). An event keeps the place it was held at on the trip's
-- days (ADR-0224).
CREATE OR REPLACE FUNCTION trip_ground(p_user int, p_days int4range, p_on int)
RETURNS TABLE (visit_id int, region_id int, state text, place_id int, view_region_id int)
LANGUAGE sql STABLE AS $$
  SELECT DISTINCT g.visit_id, g.region_id, g.state::text, g.place_id, g.view_region_id
    FROM traveller_basis(p_user) t JOIN traveller_ground g ON g.user_id = t.user_id AND g.valid_days @> p_on
   WHERE g.trip_days && p_days
      OR (g.trip_days IS NULL
          AND EXISTS (SELECT 1 FROM traveller_ticks k JOIN visit_trips d ON d.visit_id = ANY (k.visit_ids)
                       WHERE k.user_id = t.user_id AND k.id = g.visit_id AND d.days && p_days))
$$;

-- What the map paints for a traveller (ADR-0219 d5, d9), under a point of view (Crimea, visited in 2013, paints
-- under Ukraine's view and not under the canon's): a leaf a visit counts is visited; a region a visit paints lighter,
-- or the region several leaves of one visit share (Lake Baikal: Russia's Stage 1 region), is lighter where
-- nothing counts it. Leaves that share no region paint nothing until the side is said (ADR-0224 d1,
-- the Walls of Nicosia paint neither the Republic nor the north). Stored for the traveller over time, as the
-- ground is (traveller_paint), with the exceptions of each point of view a reader may pick (traveller_paint_pov).
-- The rule over the stored ground under the point of view p_pov on the day p_day (visit_ground_on()), whose release
-- p_rel is (the release the traveller's basis reads for the day): the one statement of the paint, which fills the
-- stored paint (traveller_paint) and its points of view's exceptions. p_regions: the regions asked, every one when
-- NULL; a region's paint reads the rows on it and the asked things that lie on several leaves, whose shared region it
-- may be. p_days: the trips on those days alone (trip_ground()), on the day p_day.
CREATE OR REPLACE FUNCTION visit_paint_of(p_user int, p_rel smallint, p_pov smallint, p_regions int[], p_days int4range, p_day int)
RETURNS TABLE (region_id int, paint text)
LANGUAGE sql STABLE AS $$
  WITH g AS (SELECT g.visit_id, g.region_id, g.state, g.place_id FROM visit_ground_on(p_user, p_day, p_pov) g
              WHERE p_days IS NULL AND p_day IS NOT NULL
             UNION ALL
             SELECT d.visit_id, d.region_id, d.state, d.place_id FROM trip_ground(p_user, p_days, p_day) d WHERE p_days IS NOT NULL),
  -- each asked thing apart: a tick, or one sighting of it at a place (a hippo at the falls and at the bridge)
  sev AS (
    SELECT g.visit_id, CASE WHEN count(DISTINCT coalesce(crr.parent_region_id, g.region_id)) = 1
                            THEN min(coalesce(crr.parent_region_id, g.region_id)) END AS shared
      FROM g JOIN canon_region_releases crr ON crr.release_id = p_rel AND crr.region_id = g.region_id
     WHERE g.state = 'several' GROUP BY g.visit_id, g.place_id),
  painted AS (
    SELECT g.region_id, 'visited' AS paint FROM g WHERE g.state = 'counted'
    UNION SELECT g.region_id, 'lighter' FROM g WHERE g.state = 'lighter'
    UNION SELECT s.shared, 'lighter' FROM sev s WHERE s.shared IS NOT NULL)
  SELECT DISTINCT ON (p.region_id) p.region_id, p.paint FROM painted p
   WHERE p.region_id IS NOT NULL AND (p_regions IS NULL OR p.region_id = ANY (p_regions))
   ORDER BY p.region_id, p.paint = 'visited' DESC
$$;

-- The paint over the stretches of a basis's time axis (as ground_over_time()), of the regions p_regions (every one when
-- NULL), from the stored ground: a row a region and paint over the days of every stretch that agrees on it, joined.
CREATE OR REPLACE FUNCTION paint_over_time(p_user int, p_basis int, p_regions int[])
RETURNS TABLE (region_id int, paint text, valid_days int4range)
LANGUAGE sql STABLE AS $$
  SELECT x.region_id, x.paint, m.days
    FROM (SELECT p.region_id, p.paint, range_agg(s.days) AS days
            FROM traveller_basis_stretches s
           CROSS JOIN LATERAL visit_paint_of(p_user, s.release_id, NULL, p_regions, NULL, s.read_day) p
           WHERE s.basis_id = p_basis
           GROUP BY p.region_id, p.paint) x
   CROSS JOIN LATERAL unnest(x.days) m(days)
$$;

-- The map of the day p_day, in the borders of the release the traveller's basis reads for it (a trip's period), under
-- the point of view p_pov (the canon's when NULL): the stored paint holding the day, less the rows the view drops and
-- with those it adds (none for a view that paints as the canon's does). A view the traveller's rows hold neither way is
-- refused (traveller_pov_held()), never derived.
CREATE OR REPLACE FUNCTION visit_paint_on(p_user int, p_day int, p_pov smallint DEFAULT NULL)
RETURNS TABLE (region_id int, paint text)
LANGUAGE sql STABLE AS $$
  WITH t AS (SELECT t.user_id FROM traveller_basis(p_user) t WHERE traveller_pov_held(p_user, p_pov))
  SELECT s.region_id, s.paint::text FROM t JOIN traveller_paint s ON s.user_id = t.user_id AND s.valid_days @> p_day
  EXCEPT
  SELECT x.region_id, x.paint::text FROM t JOIN traveller_paint_pov x ON x.user_id = t.user_id AND x.pov_id = p_pov AND x.valid_days @> p_day AND NOT x.added
  UNION
  SELECT x.region_id, x.paint::text FROM t JOIN traveller_paint_pov x ON x.user_id = t.user_id AND x.pov_id = p_pov AND x.valid_days @> p_day AND x.added
$$;

-- The paint as a traveller's screen reads it: today's map, as visit_paint_on() reads it on the day the traveller's
-- rows were derived on. It takes no release: the map of a past day, in the borders of the release that speaks for
-- it, is visit_paint_on()'s.
CREATE OR REPLACE FUNCTION visit_paint(p_user int, p_pov smallint DEFAULT NULL)
RETURNS TABLE (region_id int, paint text)
LANGUAGE sql STABLE AS $$
  SELECT p.* FROM traveller_basis(p_user) t CROSS JOIN LATERAL visit_paint_on(p_user, t.day, p_pov) p
$$;

-- The countries a traveller's trips on the days p_days counted a leaf of ("countries in 2019"), in the borders of their
-- last day (today's for days that run on), under the point of view p_pov (the canon's when NULL): the stored rows of
-- that day, their regions' countries asked of the release their basis reads for it (traveller_release_on()) as that
-- release reads them (on the day it is read on, release_day(): a release that went live since may have ended its
-- days before the trip's), so while a release that just went live waits for the pass, the count is the one before it,
-- whole, never 2022's leaf asked of 2024's countries.
CREATE OR REPLACE FUNCTION countries_in(p_user int, p_days int4range, p_pov smallint DEFAULT NULL)
RETURNS TABLE (country_id smallint)
LANGUAGE sql STABLE AS $$
  WITH o AS (SELECT coalesce(upper(p_days) - 1, (SELECT today_day())) AS d)
  SELECT DISTINCT c.country_id
    FROM o CROSS JOIN LATERAL trip_ground(p_user, p_days, o.d) g
    CROSS JOIN LATERAL region_countries(traveller_release_on(p_user, o.d), g.region_id, coalesce(p_pov, neutral_pov()), NULL) c
   WHERE g.state = 'counted' AND c.country_id IS NOT NULL
$$;

-- What the map paints of the trips made by the day p_day, in that day's borders ("my map by the end of 2010"): the
-- stored rows of that day in the release the traveller's basis reads for it (traveller_release_on()), the release whose
-- tile the screen draws them on.
CREATE OR REPLACE FUNCTION map_by(p_user int, p_day int)
RETURNS TABLE (region_id int, paint text)
LANGUAGE sql STABLE AS $$
  SELECT p.* FROM visit_paint_of(p_user, traveller_release_on(p_user, p_day), NULL, NULL, int4range(NULL, p_day + 1), p_day) p
$$;

-- The past-trip picker ("Italy, 2005", ticked after the fact): the places the region a key names listed on the days
-- p_days, placed as the release of those days placed them (a backfill release where one speaks for them), each kind
-- it was offered in then, with the traveller's marks from their stored ticks: ticked, and ticked on a trip on those
-- days. A read of the catalogue's dated lists beside the one traveller's rows, never of another traveller's.
CREATE OR REPLACE FUNCTION trip_picker(p_user int, p_key int, p_days int4range)
RETURNS TABLE (place_id int, kind_id int, ticked boolean, ticked_then boolean)
LANGUAGE sql STABLE AS $$
  WITH l AS (
    SELECT c.place_id, c.kind_id FROM region_keys rk
     CROSS JOIN LATERAL (SELECT current_release(p_days) AS rel) r
     CROSS JOIN LATERAL canon_listing_kinds(ARRAY(SELECT kc.region_id FROM key_canon(rk.canon_region_id, r.rel) kc), r.rel, p_days) c
     WHERE rk.id = p_key AND rk.canon_region_id IS NOT NULL
    UNION
    SELECT v.place_id, v.kind_id FROM region_keys rk CROSS JOIN LATERAL region_place_kinds(rk.region_id, p_days) v
     WHERE rk.id = p_key AND rk.region_id IS NOT NULL),
  -- the traveller a value, so every probe of a listed place is keyed by it and reads no other traveller's
  k AS (SELECT t.place_id, t.visit_ids FROM traveller_ticks t
         WHERE t.user_id = p_user AND t.place_id IN (SELECT l.place_id FROM l))
  SELECT l.place_id, l.kind_id, k.place_id IS NOT NULL,
         EXISTS (SELECT 1 FROM visit_trips d WHERE d.visit_id = ANY (k.visit_ids) AND d.days && p_days)
    FROM l LEFT JOIN k ON k.place_id = l.place_id
$$;

-- The lines of a country's "k of N" (the world's when country_key is NULL) in the release p_rel under the point of view
-- p_pov, the leaves p_counted holds counted: the count country_progress() gives, of a ground it reads, so it derives
-- nothing.
CREATE OR REPLACE FUNCTION country_lines(country_key text, p_rel smallint, p_pov smallint, p_counted int[])
RETURNS TABLE (access text, k int, n int)
LANGUAGE sql STABLE AS $$
  WITH leaves AS (
    SELECT l.region_id FROM countries c CROSS JOIN LATERAL country_leaves(c.id, p_rel, p_pov) l WHERE c.key = country_key
    UNION ALL
    SELECT l.region_id FROM release_leaves(p_rel) l WHERE country_key IS NULL)
  SELECT x.access, (count(*) FILTER (WHERE x.hit))::int, count(*)::int
    FROM (SELECT crr.access::text AS access, l.region_id = ANY (p_counted) AS hit
            FROM leaves l JOIN canon_region_releases crr ON crr.release_id = p_rel AND crr.region_id = l.region_id) x
   GROUP BY x.access
   ORDER BY x.access <> 'ordinary', x.access
$$;

-- "k of N" for a country, or for the world where none is named (ADR-0219 d3): N its leaves under the point of view (the
-- world: every leaf of the release), k those a visit counts, one line per access mark the leaves carry (D075, decision
-- Б): the main count over the ordinary ones and a line each for the expedition and the closed ones, so a screen shows
-- "France: 3 of 13", then "expedition: Clipperton", and the world "k of N", then "expeditions: k of M". A tick on an
-- expedition region counts on its line and never lowers the main one. The mark is a column of the answer, never a
-- filter, so a setting that folds the lines into one adds them up. The main line first. Today's count is the
-- release the traveller's rows read, leaves and ground alike, so while a release that just went live is waiting to be
-- derived for them the count is the one before it, whole. Picked by the country's index: under 50 ms
-- at mirror scale (perf.out).
CREATE OR REPLACE FUNCTION country_progress(p_user int, country_key text, p_pov smallint DEFAULT NULL)
RETURNS TABLE (access text, k int, n int)
LANGUAGE sql STABLE AS $$
  SELECT x.* FROM (SELECT coalesce((SELECT g.release_id FROM traveller_basis(p_user) g), current_release()) AS rel) r
   CROSS JOIN LATERAL country_lines(country_key, r.rel, p_pov,
                                    ARRAY(SELECT DISTINCT g.region_id FROM visit_ground(p_user, p_pov) g WHERE g.state = 'counted')) x
$$;


-- Whether a counted tick on a leaf the region holds in part lies in the region: its place on the region's bricks, its
-- own point on them, or its view's region (the tick's region_id) all on bricks the region holds or cut from them.
CREATE OR REPLACE FUNCTION tick_in_region(region int, place int, own_point geometry, view_region int) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT (place IS NOT NULL AND EXISTS (SELECT 1 FROM place_bricks pb JOIN region_bricks rb ON rb.brick_id = pb.brick_id
                                         WHERE pb.place_id = place AND rb.region_id = region))
      OR (own_point IS NOT NULL AND EXISTS (SELECT 1 FROM region_bricks rb JOIN brick_pieces bp ON bp.brick_id = rb.brick_id
                                             WHERE rb.region_id = region AND ST_Intersects(bp.geom, own_point)))
      OR (view_region IS NOT NULL
          AND EXISTS (SELECT 1 FROM region_bricks tb WHERE tb.region_id = view_region)
          AND NOT EXISTS (
            SELECT 1 FROM region_bricks tb
             WHERE tb.region_id = view_region
               AND NOT EXISTS (
                 WITH RECURSIVE up(id) AS (
                   SELECT tb.brick_id
                   UNION ALL
                   SELECT b.parent_brick_id FROM up JOIN bricks b ON b.id = up.id WHERE b.parent_brick_id IS NOT NULL)
                 SELECT 1 FROM up JOIN region_bricks rb ON rb.region_id = region AND rb.brick_id = up.id)))
$$;

-- What the map paints of a world view for a traveller (ADR-0219 d5, #1168), and each region's "k of N": the
-- traveller's stored ground read once (visit_ground_on(), under a point of view as there) on the day the view's release
-- speaks for, today's where it is today's release or the one the traveller's rows read, and counted on that
-- release's leaves, the one home of it (derived_release_id): a view derived on 2022 reads the ground stored for 2022's
-- days, and nothing is derived for the read. N is the canon leaves a region's ground reaches; k those a visit counts on the part of
-- them the region holds: a place's own bricks inside the region's, an own point on its bricks, a tick on the leaf only
-- where the leaf lies wholly in the region (a grouping that cuts a leaf, the Šar Mountains across Kosovo and North
-- Macedonia, counts a visit to Prizren in it and one to Pristina not), and a tick on a view region where every brick the
-- ticked region holds lies in the region's, held as it is or as the brick it was cut from (#1159, #2579: a tick
-- on Firenze, a division below the leaf Tuscany, counts in Firenze, in every region holding it, and in another view's
-- region whose bricks hold Firenze's; never in Siena). k and N come one line per access mark the leaves carry, as
-- country_progress() splits them (decision Б). A region is painted visited where a line has k > 0; else lighter where
-- it is the smallest region of the view holding every leaf of a visit that counts none (several: the Øresund Bridge,
-- on Zealand and Scania, paints a Scandinavia holding both, as visit_paint paints the canon region they share);
-- else nothing (paint NULL). Every open region of the view, or the one region asked, closed or not (a region's page
-- asks its own: its "k of N", a line per access mark, the main line first); a region that reaches no leaf is one line
-- with no mark, 0 of 0. While a release that just went live is waiting to be derived for the traveller, the
-- ground read is the one before it (visit_ground()), counted on the leaves the view's release still holds: a leaf the
-- release replaced counts again once the traveller is derived, and nothing is derived for the read.
CREATE OR REPLACE FUNCTION view_paint(p_user int, world_view int, p_pov smallint DEFAULT NULL, region int DEFAULT NULL)
RETURNS TABLE (region_id int, paint text, access text, k int, n int)
LANGUAGE sql STABLE AS $$
  WITH w AS (SELECT vw.derived_release_id AS rel FROM world_views vw WHERE vw.id = world_view),
  regs AS (
    SELECT g.id FROM regions g
     WHERE g.world_view_id = world_view AND (g.id = region OR (region IS NULL AND NOT g.ended))),
  -- the traveller's stored ground, read once for the counts and the shared regions
  gr AS (SELECT g.* FROM traveller_basis(p_user) t CROSS JOIN w
          CROSS JOIN LATERAL visit_ground_on(p_user, CASE WHEN w.rel IS NULL OR w.rel = t.release_id OR w.rel = current_release()
                                                          THEN t.day ELSE release_day(w.rel) END, p_pov) g),
  lv AS (
    SELECT rc.region_id AS id, rc.canon_region_id, rc.whole, crr.access::text AS access
      FROM regs JOIN region_canon rc ON rc.region_id = regs.id
      JOIN canon_region_releases crr ON crr.release_id = (SELECT w.rel FROM w) AND crr.region_id = rc.canon_region_id),
  kc AS (
    SELECT lv.id, lv.access, count(DISTINCT lv.canon_region_id) AS k
      FROM lv JOIN gr c ON c.region_id = lv.canon_region_id AND c.state = 'counted'
     WHERE lv.whole OR tick_in_region(lv.id, c.place_id, c.own_point, c.view_region_id)
     GROUP BY lv.id, lv.access),
  nc AS (SELECT lv.id, lv.access, count(*) AS n FROM lv GROUP BY lv.id, lv.access),
  -- each asked thing apart, as visit_paint() reads it; whether a visit counts anywhere is read in the same pass over the
  -- ground (a window over the visit), so the statement sorts the traveller's rows once, however many they hold
  -- and its leaves' count, which the regions holding them all are grouped by, never the list: a tick on a region over
  -- thousands of leaves (a view's root) carries a list as long, and a grouping by it sorts every list once a region
  sev AS (
    SELECT s.visit_id, s.place_id, array_agg(DISTINCT s.region_id) AS leaves, count(DISTINCT s.region_id) AS n
      FROM (SELECT g.visit_id, g.place_id, g.region_id, g.state, bool_or(g.state = 'counted') OVER (PARTITION BY g.visit_id) AS counted
              FROM gr g) s
     WHERE s.state = 'several' AND s.region_id IS NOT NULL AND NOT s.counted
     GROUP BY s.visit_id, s.place_id),
  holding AS (
    SELECT s.visit_id, s.place_id, rc.region_id AS id
      FROM sev s JOIN region_canon rc ON rc.canon_region_id = ANY (s.leaves)
      JOIN regions g ON g.id = rc.region_id AND g.world_view_id = world_view AND NOT g.ended
     GROUP BY s.visit_id, s.place_id, rc.region_id, s.n
    HAVING count(DISTINCT rc.canon_region_id) = s.n),
  -- each region holding them counted once, however many asked things it holds
  size AS (SELECT h.id, (SELECT count(*) FROM region_canon z WHERE z.region_id = h.id) AS n FROM (SELECT DISTINCT h.id FROM holding h) h),
  shared AS (
    SELECT DISTINCT ON (h.visit_id, h.place_id) h.visit_id, h.id
      FROM holding h JOIN size z ON z.id = h.id
     ORDER BY h.visit_id, h.place_id, z.n, h.id)
  SELECT regs.id,
         CASE WHEN EXISTS (SELECT 1 FROM kc WHERE kc.id = regs.id) THEN 'visited' WHEN EXISTS (SELECT 1 FROM shared sh WHERE sh.id = regs.id) THEN 'lighter' END,
         nc.access, coalesce(kc.k, 0)::int, coalesce(nc.n, 0)::int
    FROM regs LEFT JOIN nc ON nc.id = regs.id LEFT JOIN kc ON kc.id = nc.id AND kc.access = nc.access
   ORDER BY regs.id, nc.access IS DISTINCT FROM 'ordinary', nc.access
$$;

-- The k of a traveller's "k of N" per kind (ADR-0217 d8): the places they have visited (visited_places) in each
-- kind they are offered in on the days the screen shows (offered_kinds() over read_days(): today unless a date is
-- given), each once, so k is counted over the places N counts: a place crowded out of its kind counts toward no total
-- though its tick stands (Piazza Barberini, below ten better-known squares within 10 km, until a curator's pin keeps it
-- in). No
-- count reads when a visit happened; a trip decides only whether a tick fits (visit_trips_fit). Frick Madison, the
-- Frick Collection in the Breuer building from 18 March 2021 to 3 March 2024, visited in 2022 or in 2025, counts among
-- art museums as of 2023 and in none today; Liverpool, visited in 2023, two years after it left the World Heritage
-- List, counts among the World Heritage Sites of 2015 and not today's; Machu Picchu, visited in 1980, counts today. A
-- place a tick visits counts as the tick does: Old Faithful's counts Yellowstone among World Heritage Sites.
CREATE OR REPLACE FUNCTION kind_visits(p_user int, on_days int4range DEFAULT NULL)
RETURNS TABLE (kind_id int, places int)
LANGUAGE sql STABLE AS $$
  SELECT o.kind_id, count(DISTINCT vp.place_id)::int
    FROM visited_places vp CROSS JOIN LATERAL offered_kinds(vp.place_id, read_days(on_days)) o
   WHERE vp.user_id = p_user
   GROUP BY o.kind_id
$$;
