-- model.sql § 13, countries per point of view: what a region, a leaf and a place are read as under a point of view
--   and release.

-- The countries of a release's regions, under a point of view, on a day (contract C2): that view's row where it states
-- one, else the release's own row (a view that states no row for a region reads the release's own, never
-- nothing); a row speaks only on its release's days (attributions). Several rows are not a tie to break: there are
-- none (the key), and "no country" is an answer. Every region carries its own rows, a Stage 2 leaf as its Stage 1
-- region does (contract C2): nothing is read from the
-- region above. Given no point of view it reads the neutral one, as every country reader does (neutral_pov()):
-- Denmark's leaves are one answer, whichever asks; given no day, the day the release is read on (release_day()). The
-- one reader of the rule: region_countries() and country_leaves() filter it, and the map reads it over the release's
-- leaves (release_leaves(), what it colours the leaves by and dashes a border between).
CREATE OR REPLACE FUNCTION attributions_on(rel smallint, p_pov smallint DEFAULT NULL, day int DEFAULT NULL)
RETURNS TABLE (region_id int, country_id smallint, no_country_basis text)
LANGUAGE sql STABLE AS $$
  SELECT a.region_id, a.country_id, a.no_country_basis::text
    FROM (SELECT r.own_pov_id AS own, coalesce(p_pov, neutral_pov()) AS pv, coalesce(day, release_day(rel)) AS dy
            FROM canon_releases r WHERE r.id = rel) d
    JOIN attributions a ON a.release_id = rel AND a.pov_id IN (d.pv, d.own)
   WHERE release_days(rel) @> d.dy
     AND (a.pov_id = d.pv
          OR NOT EXISTS (SELECT 1 FROM attributions x WHERE x.release_id = rel AND x.pov_id = d.pv AND x.region_id = a.region_id))
$$;

-- A region's countries in a release (attributions_on() of that region), with the reason where it has none, and the
-- line a reader shows beside them where the release leases the region (D047, D057): 'leased to Russia until 2050',
-- 'leased to the United States, with no fixed end'. The lease sets no country and changes no count.
CREATE OR REPLACE FUNCTION region_countries(rel smallint, region int, p_pov smallint, day int DEFAULT NULL)
RETURNS TABLE (country_id smallint, no_country_basis text, lease text)
LANGUAGE sql STABLE AS $$
  SELECT a.country_id, a.no_country_basis,
         (SELECT 'leased to ' || c.name || coalesce(' until ' || crr.lease_until, ', with no fixed end')
            FROM canon_region_releases crr JOIN countries c ON c.id = crr.lessee_id
           WHERE crr.release_id = rel AND crr.region_id = region)
    FROM attributions_on(rel, p_pov, day) a WHERE a.region_id = region
$$;

-- The leaves a country holds under a point of view on a day, in a release (attributions_on() of that country, on the
-- release's leaves): what "k of N" counts N over and what a country's list reads (the country's leaves are picked
-- by the country's index, never every leaf of the world).
CREATE OR REPLACE FUNCTION country_leaves(p_country smallint, rel smallint, p_pov smallint, day int DEFAULT NULL)
RETURNS TABLE (region_id int)
LANGUAGE sql STABLE AS $$
  SELECT a.region_id FROM attributions_on(rel, p_pov, day) a
   WHERE a.country_id = p_country AND a.region_id IN (SELECT l.region_id FROM release_leaves(rel) l)
$$;



-- The countries of what each place's ground lies in, on days, under a point of view, read over the live releases that
-- speak for them: each release for the days it speaks for, ranked as releases_on() ranks them for the
-- days, and a later-ranked one only for days a better one does not cover for the place (a backfill holds only the
-- ground it redraws). Within a release, the point of view's rows and the release's own where it states none. A
-- trip to Crimea in 2013 reads the 2013 release, in 2019 the 2017 one (D049); a day no release covers reads nothing. A
-- set: the Walls of Nicosia read two answers and none is chosen. Given no point of view, the neutral one. Over
-- an array of places, so a page reads its rows' countries in one call; a card passes one. Each answer comes with
-- the days it holds within the days read, a row for each unbroken run of them, as the EDTF days a card prints (§ 1):
-- valid_from its first, valid_until its last, NULL where the run is open (a trip across New Year 2014 to Crimea
-- reads each year's release for its own days).
CREATE OR REPLACE FUNCTION place_countries(p_places int[], p_pov smallint, d int4range DEFAULT NULL)
RETURNS TABLE (place_id int, country_id smallint, no_country_basis text, release_id smallint, valid_from text, valid_until text)
LANGUAGE sql STABLE AS $$
  WITH q AS (SELECT coalesce(d, int4range((SELECT today_day()), (SELECT today_day()) + 1)) AS d, coalesce(p_pov, neutral_pov()) AS pv),
  o AS MATERIALIZED (
    SELECT x.release_id, x.rank, cr.own_pov_id, int4multirange(release_days(x.release_id)) AS rd
      FROM q CROSS JOIN LATERAL releases_on(q.d) x JOIN canon_releases cr ON cr.id = x.release_id),
  r AS (
    SELECT pc.place_id, pc.release_id, pc.region_id, pc.days * int4multirange(q.d) * o.rd AS days, o.own_pov_id, o.rank
      FROM o JOIN place_canon pc ON pc.release_id = o.release_id CROSS JOIN q
     WHERE pc.place_id = ANY (p_places) AND pc.listing = 'offered'   -- an unread position lists nothing
       -- ground where there is some; what a statement names (a source's country, a curator's placed_in, an event's
       -- region) where there is none: thieboudienne is Senegal's because its source says so
       AND (pc.by_ground
            OR NOT EXISTS (SELECT 1 FROM place_canon g WHERE g.place_id = pc.place_id AND g.release_id = pc.release_id
                              AND g.listing = 'offered' AND g.by_ground))),
  a0 AS (
    SELECT r.place_id, r.release_id, r.region_id, r.rank, a.country_id, a.no_country_basis::text AS basis,
           a.pov_id = q.pv AS mine, r.days AS span
      FROM r CROSS JOIN q JOIN attributions a ON a.release_id = r.release_id AND a.region_id = r.region_id AND a.pov_id IN (q.pv, r.own_pov_id)),
  -- the regions the point of view states a row for: the release's own rows speak for the rest only
  a AS (
    SELECT a0.place_id, a0.release_id, a0.rank, a0.country_id, a0.basis, a0.span
      FROM a0
     WHERE a0.mine OR NOT EXISTS (SELECT 1 FROM a0 m WHERE m.mine AND m.place_id = a0.place_id AND m.release_id = a0.release_id
                                     AND m.region_id = a0.region_id)),
  cover AS (
    SELECT a.place_id, a.release_id, min(a.rank) AS rank, range_agg(u) AS span
      FROM a CROSS JOIN LATERAL unnest(a.span) u GROUP BY a.place_id, a.release_id),
  better AS (
    SELECT c.place_id, c.release_id,
           coalesce(range_agg(b.span) FILTER (WHERE b.release_id IS NOT NULL), '{}'::int4multirange) AS covered
      FROM cover c LEFT JOIN (SELECT cv.place_id, cv.release_id, cv.rank, u AS span FROM cover cv CROSS JOIN LATERAL unnest(cv.span) u) b
        ON b.place_id = c.place_id AND b.rank < c.rank
     GROUP BY c.place_id, c.release_id)
  SELECT s.place_id, s.country_id, s.basis, s.release_id, day_label(lower(s.run)), day_label(upper(s.run) - 1)
    FROM (SELECT a.place_id, a.country_id, a.basis, a.release_id, unnest(range_agg(u)) AS run
            FROM a JOIN better b ON b.place_id = a.place_id AND b.release_id = a.release_id
           CROSS JOIN LATERAL unnest(a.span - b.covered) u
           GROUP BY a.place_id, a.country_id, a.basis, a.release_id) s
$$;

-- A country by its registry key, else by its Wikidata item: how a source's country statement is read.
CREATE OR REPLACE FUNCTION country_of(p_key text, p_item text) RETURNS smallint
LANGUAGE sql STABLE AS $$
  SELECT coalesce((SELECT c.id FROM countries c WHERE c.key = p_key),
                  (SELECT c.id FROM countries c WHERE c.item = p_item))
$$;
