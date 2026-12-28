-- A placement made by a person (#2652, ADR-0219 decisions 4, 6 and 7, ADR-0224 decision 5, ADR-0225
-- decision 32, ADR-0227): which region of another world view holds the ground of a region, and what a
-- curator's manual row of experience_regions lists in every other view. Every region of every view
-- is assembled from the same divisions of the base layer (its bricks: its own members and those of
-- every region under it), so whether one region holds another is a comparison of their bricks,
-- weighed by area, and no outline is read for it. Thieboudienne, placed by hand in the Wikivoyage
-- Senegal, is listed in the Administrative Senegal and every region above it (basis named of
-- experience_shape_regions); a wine placed in a hand-drawn Chianti that holds no division is listed
-- in its own view only. When a region goes, db/regionWriter.ts moves the manual rows on it in the
-- same transaction, plainly where the region it hands them to holds the same bricks, and otherwise
-- marked for a curator's answer in the review queue.

-- Class (a): the one allowance of the comparison by bricks (ADR-0225 decision 32): a brick counts as
-- held when no more than this share of its area is missing, which is the largest difference measured
-- between a division and the divisions under it (a country of the Administrative view is 0.5 % off
-- the sum of its children). Nothing wider: a whole Spain holds no Europe, since the Canaries lie in
-- Africa (ADR-0224 decision 5).
CREATE OR REPLACE FUNCTION brick_allowance() RETURNS double precision
LANGUAGE sql IMMUTABLE AS $$ SELECT 0.005::double precision $$;
COMMENT ON FUNCTION brick_allowance() IS 'The share of a brick''s area that may be missing while it still counts as held (ADR-0225 decision 32): 0.5 %.';

-- Class (c): the bricks of each region given, a set walk over its branch: the divisions held by its
-- own members and by those of every region under it, each with its weight, its area in km2. A
-- division the region holds twice, itself and through a division above it, counts once (the higher
-- one); a cut member (custom_geom) is a brick of its own, weighed by its part, unless the region also
-- holds its division whole. The Wikivoyage Senegal holds the division Senegal; a Senegambia over it
-- and The Gambia holds both.
CREATE OR REPLACE FUNCTION region_bricks(regions integer[])
RETURNS TABLE (region_id integer, division_id integer, cut geometry, km2 double precision)
LANGUAGE sql STABLE AS $$
  -- UNION, so a parent link that loops (nothing refuses one) ends the walk rather than the edit.
  WITH RECURSIVE branch (region_id, member_region) AS (
    SELECT r.id, r.id FROM regions r WHERE r.id = ANY(regions)
    UNION
    SELECT branch.region_id, c.id FROM branch JOIN regions c ON c.parent_region_id = branch.member_region),
  held AS MATERIALIZED (
    SELECT DISTINCT branch.region_id, m.division_id, m.custom_geom AS cut
      FROM branch JOIN region_members m ON m.region_id = branch.member_region),
  whole AS MATERIALIZED (SELECT DISTINCT h.region_id, h.division_id FROM held h WHERE h.cut IS NULL),
  above (region_id, division_id, ancestor, depth) AS (
    SELECT DISTINCT h.region_id, h.division_id, d.parent_id, 1
      FROM held h JOIN administrative_divisions d ON d.id = h.division_id WHERE d.parent_id IS NOT NULL
    UNION ALL
    SELECT above.region_id, above.division_id, d.parent_id, above.depth + 1
      FROM above JOIN administrative_divisions d ON d.id = above.ancestor
     WHERE d.parent_id IS NOT NULL AND above.depth < 16),
  under_whole AS MATERIALIZED (
    SELECT DISTINCT above.region_id, above.division_id
      FROM above JOIN whole w ON w.region_id = above.region_id AND w.division_id = above.ancestor)
  SELECT h.region_id, h.division_id, h.cut,
         CASE WHEN h.cut IS NULL THEN d.geom_area_km2 ELSE ST_Area(h.cut::geography) / 1000000 END
    FROM held h
    JOIN administrative_divisions d ON d.id = h.division_id
   WHERE NOT EXISTS (SELECT 1 FROM under_whole u WHERE u.region_id = h.region_id AND u.division_id = h.division_id)
     AND (h.cut IS NULL OR NOT EXISTS (SELECT 1 FROM whole w
                                        WHERE w.region_id = h.region_id AND w.division_id = h.division_id))
$$;
COMMENT ON FUNCTION region_bricks(integer[]) IS 'The bricks of each region given: the divisions its members and those of every region under it hold, each once, with its area in km2 (ADR-0219 decision 4).';

-- The form that took one region, before the visits read asked for many at once (#2653).
DROP FUNCTION IF EXISTS region_brick_shares(integer, integer);
DROP FUNCTION IF EXISTS regions_holding(integer, integer);

-- Class (c): how much of each brick of each of `regions` each region of `world_view` holds, a set
-- walk up the division tree from both sides and never down to the leaves, the view's side walked once
-- for all the regions given: whole, when the region holds the brick's division or a division above it
-- (the Administrative Mali, one division, holds all of the import's eight regions of Mali); else the
-- km2 of the divisions under the brick it holds, a division under another it holds counted once, and
-- of the cuts of the brick's division or of one under it. Against a cut brick each of them counts its
-- overlap with the cut (a Firenze held whole holds all of a cut of Toscana that lies in Firenze), the
-- one place an outline is read: where a region holds a cut of the brick, all it holds of the brick is
-- measured as one union, so two cuts that overlap, or a cut and a division it covers, count their
-- ground once, and a cut of a division it holds whole counts nothing more. A region holds what its
-- members and every region under it hold. Each brick is numbered once across all the regions given.
-- A division counted under another the region holds is found by a join on its path (shadowed), never
-- by a test of the path's membership, which the planner can only run as a loop over every pair of
-- rows: two seconds for the 25 ticks of a heavy traveller on the Administrative view.
CREATE OR REPLACE FUNCTION region_brick_shares(regions integer[], world_view integer)
RETURNS TABLE (region_id integer, holder integer, brick bigint, whole boolean, km2 double precision, brick_km2 double precision)
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE asked AS MATERIALIZED (
    SELECT b.region_id, row_number() OVER () AS brick, b.division_id, b.cut, b.km2 FROM region_bricks(regions) b),
  asked_up (brick, division_id, depth) AS (
    SELECT a.brick, a.division_id, 0 FROM asked a
    UNION ALL
    SELECT u.brick, d.parent_id, u.depth + 1 FROM asked_up u JOIN administrative_divisions d ON d.id = u.division_id
     WHERE d.parent_id IS NOT NULL AND u.depth < 16),
  members AS MATERIALIZED (
    SELECT m.region_id, m.division_id, m.custom_geom AS cut
      FROM region_members m JOIN regions r ON r.id = m.region_id WHERE r.world_view_id = world_view),
  member_up (region_id, division_id, cut, ancestor, path, depth) AS (
    SELECT m.region_id, m.division_id, m.cut, d.parent_id, ARRAY[]::integer[], 1
      FROM members m JOIN administrative_divisions d ON d.id = m.division_id WHERE d.parent_id IS NOT NULL
    UNION ALL
    SELECT u.region_id, u.division_id, u.cut, d.parent_id, u.path || u.ancestor, u.depth + 1
      FROM member_up u JOIN administrative_divisions d ON d.id = u.ancestor
     WHERE d.parent_id IS NOT NULL AND u.depth < 16),
  pieces AS MATERIALIZED (
    SELECT m.region_id, u.brick, true AS whole, m.division_id, m.cut, ARRAY[]::integer[] AS path,
           0::double precision AS km2, NULL::geometry AS ground
      FROM asked_up u JOIN members m ON m.division_id = u.division_id AND m.cut IS NULL
    UNION ALL
    SELECT u.region_id, a.brick, false, u.division_id, u.cut, u.path,
           CASE WHEN a.cut IS NULL AND u.cut IS NULL THEN d.geom_area_km2 END,
           CASE WHEN a.cut IS NULL THEN u.cut ELSE ST_Intersection(a.cut, COALESCE(u.cut, d.geom)) END
      FROM asked a JOIN member_up u ON u.ancestor = a.division_id
      JOIN administrative_divisions d ON d.id = u.division_id
    UNION ALL
    SELECT m.region_id, a.brick, false, m.division_id, m.cut, ARRAY[]::integer[], NULL,
           CASE WHEN a.cut IS NULL THEN m.cut ELSE ST_Intersection(a.cut, m.cut) END
      FROM asked a JOIN members m ON m.division_id = a.division_id AND m.cut IS NOT NULL),
  holders (member_region, holder) AS (
    SELECT DISTINCT p.region_id, p.region_id FROM pieces p
    UNION
    SELECT h.member_region, r.parent_region_id FROM holders h JOIN regions r ON r.id = h.holder
     WHERE r.parent_region_id IS NOT NULL),
  held AS MATERIALIZED (
    SELECT DISTINCT h.holder, p.brick, p.whole, p.division_id, p.cut, p.path, p.km2, p.ground
      FROM pieces p JOIN holders h ON h.member_region = p.region_id),
  shadowed AS MATERIALIZED (
    SELECT DISTINCT h.holder, h.brick, h.path FROM held h CROSS JOIN LATERAL unnest(h.path) AS p(division_id)
      JOIN held above ON above.holder = h.holder AND above.brick = h.brick AND above.division_id = p.division_id
                     AND NOT above.whole AND above.cut IS NULL),
  counted AS MATERIALIZED (
    SELECT held.* FROM held
     WHERE NOT EXISTS (SELECT 1 FROM shadowed s WHERE (s.holder, s.brick, s.path) = (held.holder, held.brick, held.path))
       AND (held.cut IS NULL OR NOT EXISTS (SELECT 1 FROM held same
                                             WHERE same.holder = held.holder AND same.brick = held.brick
                                               AND NOT same.whole AND same.cut IS NULL
                                               AND same.division_id = held.division_id))),
  cut AS MATERIALIZED (SELECT DISTINCT c.holder, c.brick FROM counted c WHERE c.ground IS NOT NULL)
  SELECT a.region_id, c.holder, c.brick, bool_or(c.whole),
         COALESCE(sum(c.km2) FILTER (WHERE x.holder IS NULL), 0)
           + COALESCE(ST_Area(ST_Union(COALESCE(c.ground, (SELECT d.geom FROM administrative_divisions d
                                                             WHERE d.id = c.division_id)))
                                FILTER (WHERE x.holder IS NOT NULL AND NOT c.whole)::geography) / 1000000, 0),
         max(a.km2)
    FROM counted c JOIN asked a ON a.brick = c.brick
    LEFT JOIN cut x ON x.holder = c.holder AND x.brick = c.brick
   GROUP BY a.region_id, c.holder, c.brick
$$;
COMMENT ON FUNCTION region_brick_shares(integer[], integer) IS 'For each region given and each of its bricks, each region of a world view holding some of it: whether it holds the brick whole, else the km2 of it it holds, beside the brick''s own km2 (ADR-0219 decision 4).';

-- Class (c): for each of `regions`, the regions of `world_view` that hold all of its bricks, each
-- brick within brick_allowance() of its area (ADR-0219 decision 4, ADR-0224 decision 5). The share is
-- divided by all of the region's bricks, never by the part another view happens to hold. A region
-- with no bricks (drawn by hand, or holding no division yet) is held by none. Tuscany against a
-- Tuscany matched to the same divisions, or to Toscana's provinces: held, 1.0000; the import's Mali
-- lacking Bamako against the Administrative Mali: held, 0.9998.
CREATE OR REPLACE FUNCTION regions_holding(regions integer[], world_view integer)
RETURNS TABLE (region_id integer, holder integer)
LANGUAGE sql STABLE AS $$
  WITH bricks AS MATERIALIZED (SELECT b.region_id, count(*) AS n FROM region_bricks(regions) b GROUP BY b.region_id)
  SELECT s.region_id, s.holder
    FROM region_brick_shares(regions, world_view) s
    JOIN bricks ON bricks.region_id = s.region_id
   WHERE s.whole OR s.km2 >= (1 - brick_allowance()) * s.brick_km2
   GROUP BY s.region_id, s.holder
  HAVING count(*) = max(bricks.n)
$$;
COMMENT ON FUNCTION regions_holding(integer[], integer) IS 'For each region given, the regions of a world view holding every one of its bricks, but for brick_allowance() of each (ADR-0219 decision 4, ADR-0224 decision 5).';

-- Class (c): the covering region of each of `regions` in `world_view` (ADR-0219 decision 4): the
-- smallest region holding all of its bricks, which is one region, or one on each branch where a view
-- lists the same ground twice (the Wikivoyage view's two Caucasus branches), or none where no region
-- holds all of it (a whole Turkey against the Administrative view, whose Europe and Asia each hold a
-- part). A closed region covers nothing (ADR-0219 decision 6, #2891): Artsakh, closed on 1 January
-- 2024, is never the region a tick or a placement of another view is read in. The view's members are
-- walked once for all the regions given: the visited state of a traveller's regions
-- (backend/src/db/regionVisits.ts) reads the covers of all their ticks made in other views in one call.
CREATE OR REPLACE FUNCTION covering_regions(regions integer[], world_view integer)
RETURNS TABLE (region_id integer, cover integer)
LANGUAGE sql STABLE AS $$
  WITH holding AS MATERIALIZED (
    SELECT h.region_id, h.holder FROM regions_holding(regions, world_view) h
      JOIN regions held_by ON held_by.id = h.holder AND NOT held_by.ended)
  SELECT h.region_id, h.holder FROM holding h
   WHERE NOT EXISTS (SELECT 1 FROM holding below JOIN regions r ON r.id = below.holder
                      WHERE below.region_id = h.region_id AND r.parent_region_id = h.holder)
$$;
COMMENT ON FUNCTION covering_regions(integer[], integer) IS 'For each region given, the smallest region of a world view holding all of its bricks, one per branch, or none (ADR-0219 decision 4).';

DROP FUNCTION IF EXISTS covering_region(integer, integer);

-- Class (c): whether the two regions hold the same bricks, each all of the other's but for
-- brick_allowance() (ADR-0219 decision 4): where a hand placement's region goes, its row moves plainly
-- only to a region of the same bricks (decision 7). Tuscany and Umbria made one leaf hold the same
-- bricks as neither; a single child merged into its parent holds the parent's.
CREATE OR REPLACE FUNCTION regions_hold_same_bricks(one integer, other integer)
RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM regions_holding(ARRAY[one], (SELECT r.world_view_id FROM regions r WHERE r.id = other)) h
                  WHERE h.holder = other)
     AND EXISTS (SELECT 1 FROM regions_holding(ARRAY[other], (SELECT r.world_view_id FROM regions r WHERE r.id = one)) h
                  WHERE h.holder = one)
$$;
COMMENT ON FUNCTION regions_hold_same_bricks(integer, integer) IS 'Whether two regions hold the same bricks, each all of the other''s but for brick_allowance() (ADR-0219 decisions 4 and 7).';

-- Class (c): whether a person may place a record in the region, or tick it (ADR-0219 decisions 3 and
-- 7): it holds bricks, or an outline. Most of the Wikivoyage view's regions hold neither yet (Casamance
-- under the Senegal that holds the division), and a placement there would list the record on no
-- ground. A region holds bricks when a member of it or of a region under it is found: every member
-- names a division, so the first one answers, without measuring what region_bricks() measures, and
-- the region list asks it of every row it shows.
CREATE OR REPLACE FUNCTION region_placeable(region integer) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM regions r WHERE r.id = region AND r.geom IS NOT NULL)
      OR EXISTS (
        WITH RECURSIVE branch (id) AS (
          SELECT region
          UNION
          SELECT c.id FROM branch JOIN regions c ON c.parent_region_id = branch.id)
        SELECT 1 FROM branch JOIN region_members m ON m.region_id = branch.id)
$$;
COMMENT ON FUNCTION region_placeable(integer) IS 'Whether a record may be placed in the region by hand: it holds bricks or an outline (ADR-0219 decision 7).';

-- Class (c): the regions a curator is offered for a hand placement whose region went into `region`
-- (ADR-0219 decision 6): the regions under it as they stand, then the regions above it, nearest
-- first, each one a record may be placed in, and none of `leaving`, the regions the same edit
-- deletes, nor a closed region (#2891). Senegal merged into Senegambia offers Senegambia's regions,
-- then West Africa and Africa.
CREATE OR REPLACE FUNCTION region_offers(region integer, leaving integer[]) RETURNS integer[]
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE up (id, depth) AS (
    SELECT r.parent_region_id, 1 FROM regions r WHERE r.id = region AND r.parent_region_id IS NOT NULL
    UNION ALL
    SELECT r.parent_region_id, up.depth + 1 FROM up JOIN regions r ON r.id = up.id
     WHERE r.parent_region_id IS NOT NULL AND up.depth < 32)
  SELECT ARRAY(
    SELECT o.id FROM (
      SELECT c.id, 0 AS depth, c.name FROM regions c
       WHERE c.parent_region_id = region AND NOT c.id = ANY(leaving)
      UNION ALL
      SELECT up.id, up.depth, NULL FROM up) o
     WHERE region_placeable(o.id) AND NOT EXISTS (SELECT 1 FROM regions c WHERE c.id = o.id AND c.ended)
     ORDER BY o.depth, o.name, o.id)
$$;
COMMENT ON FUNCTION region_offers(integer, integer[]) IS 'The regions a curator is offered for a hand placement moved into the region given: those under it, then those above it, each placeable (ADR-0219 decision 6).';

DROP FUNCTION IF EXISTS place_named_regions(integer[]);

-- Class (c): the regions of every other world view each hand placement of these places lists its
-- record in (ADR-0219 decision 7, basis named): the covering region of its own region in that view, and
-- the regions above it. Thieboudienne in the Wikivoyage Senegal is in the Administrative Senegal, West
-- Africa's continent and the root above; a wine in a hand-drawn Chianti that holds no division is in no
-- other view. A placement a curator is asked about lists what it listed when it was asked: Senegal went,
-- and the row waits on Senegambia, which nobody said it is in. That list is the row's own, so another
-- placement of the same place goes on following its region. A placement on a closed region
-- lists nothing.
CREATE OR REPLACE FUNCTION hand_placement_listings(places integer[])
RETURNS TABLE (placement_id integer, experience_id integer, region_ids integer[])
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE placed AS MATERIALIZED (
    SELECT er.id, er.experience_id, er.region_id, r.world_view_id, r.ended,
           er.offered_region_ids IS NOT NULL AS asked, er.listed_region_ids
      FROM experience_regions er JOIN regions r ON r.id = er.region_id
     WHERE er.assignment_type = 'manual' AND er.experience_id = ANY(places)),
  listed (placed_in, region_id) AS (
    SELECT c.region_id, c.cover
      FROM world_views w
     CROSS JOIN LATERAL covering_regions(
       ARRAY(SELECT DISTINCT p.region_id FROM placed p WHERE p.world_view_id <> w.id AND NOT p.ended AND NOT p.asked),
       w.id) c
    UNION
    SELECT l.placed_in, r.parent_region_id
      FROM listed l JOIN regions r ON r.id = l.region_id WHERE r.parent_region_id IS NOT NULL)
  SELECT p.id, p.experience_id,
         COALESCE(array_agg(l.region_id ORDER BY l.region_id) FILTER (WHERE l.region_id IS NOT NULL), '{}')
    FROM placed p LEFT JOIN listed l ON l.placed_in = p.region_id
   WHERE NOT p.asked
   GROUP BY p.id, p.experience_id
  UNION ALL
  SELECT p.id, p.experience_id, p.listed_region_ids FROM placed p WHERE p.asked
$$;
COMMENT ON FUNCTION hand_placement_listings(integer[]) IS 'For each hand placement of these places, the regions of every other world view it lists the place in: the covering region of its own with the regions above, or, while a curator is asked about it, the list it had (ADR-0219 decision 7).';

DROP FUNCTION IF EXISTS hand_placed_over(integer[], integer);

-- Class (c): the places whose hand placements an edit of region trees may list elsewhere (ADR-0219
-- decision 7), so an edit of one Senegal reads the placements around Senegal and not every one there is.
-- A placement lists its place by the bricks of its own region and by which regions of the other views
-- hold them, so it is read again where its region
--   holders: is one of these, which gained or lost ground or a child, or stands above one: West Africa,
--     once Senegambia has left it;
--   divisions, branches: holds ground these divisions, or the branches of these regions as they stand,
--     hold some of, itself or in a region under it, whether the place was listed there or not: a kora
--     maker placed in the Administrative Africa, once the Wikivoyage Mali is back under Africa.
--   branches: is in one of these or under it, since the regions above it list its place too: Chianti, which
--     holds no division, once it is moved from Tuscany to Umbria.
-- What one asked about lists in the other views follows no edit, and is read again only where a region it
-- lists closed, opened or came back by an undo (branches): a region closed or gone gives it no row meanwhile.
CREATE OR REPLACE FUNCTION places_listed_around(holders integer[], divisions integer[], branches integer[])
RETURNS integer[]
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE ground AS MATERIALIZED (
    SELECT unnest(divisions) AS id UNION SELECT b.division_id FROM region_bricks(branches) b),
  over (id) AS (
    SELECT g.id FROM ground g
    UNION
    SELECT d.parent_id FROM over o JOIN administrative_divisions d ON d.id = o.id WHERE d.parent_id IS NOT NULL),
  under (id) AS (
    SELECT g.id FROM ground g
    UNION
    SELECT d.id FROM under u JOIN administrative_divisions d ON d.parent_id = u.id),
  around (id) AS (
    SELECT unnest(holders)
    UNION
    (WITH reached AS (SELECT o.id FROM over o UNION SELECT u.id FROM under u)
     SELECT m.region_id FROM region_members m JOIN reached ON reached.id = m.division_id)
    UNION
    SELECT r.parent_region_id FROM around a JOIN regions r ON r.id = a.id WHERE r.parent_region_id IS NOT NULL),
  below (id) AS (
    SELECT unnest(branches) UNION SELECT r.id FROM below b JOIN regions r ON r.parent_region_id = b.id)
  SELECT ARRAY(
    SELECT er.experience_id FROM experience_regions er
     WHERE er.assignment_type = 'manual'
       AND (er.region_id IN (SELECT a.id FROM around a UNION SELECT b.id FROM below b)
            OR er.offered_region_ids IS NOT NULL AND er.listed_region_ids && branches)
     GROUP BY er.experience_id ORDER BY er.experience_id)
$$;
COMMENT ON FUNCTION places_listed_around(integer[], integer[], integer[]) IS 'The places whose hand placements an edit of region trees may list elsewhere: placed in or above a region that gained or lost ground, or on ground that moved (ADR-0219 decision 7, #3351).';

-- Class (b): writes what each hand placement of these places (NULL: every place a manual row or a named
-- row names) lists on its row (hand_placement_listings()), then the places' basis named rows of
-- experience_shape_regions from what their rows list, writing only what differs, then their
-- experience_regions rows (refresh_place_regions()), under their region keys. Returns how many named
-- rows it wrote or removed. In its own view a placement lists the place in every region above its own too: a
-- place put in Tuscany is in Italy's list. A listed region that is gone or closed gives no row, and gives it again once
-- an undo has put the region back under its id.
CREATE OR REPLACE FUNCTION refresh_place_named_regions(places integer[]) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  affected integer[];
  written integer;
BEGIN
  affected := COALESCE(places, ARRAY(
    SELECT er.experience_id FROM experience_regions er WHERE er.assignment_type = 'manual'
    UNION SELECT esr.experience_id FROM experience_shape_regions esr WHERE esr.basis = 'named'));
  PERFORM lock_place_regions(affected);
  UPDATE experience_regions er SET listed_region_ids = l.region_ids
    FROM hand_placement_listings(affected) l
   WHERE er.id = l.placement_id AND er.listed_region_ids IS DISTINCT FROM l.region_ids;
  WITH RECURSIVE above (experience_id, region_id) AS (
    SELECT er.experience_id, r.parent_region_id
      FROM experience_regions er JOIN regions r ON r.id = er.region_id AND NOT r.ended
     WHERE er.assignment_type = 'manual' AND er.experience_id = ANY(affected)
       AND r.parent_region_id IS NOT NULL
    UNION
    SELECT a.experience_id, r.parent_region_id
      FROM above a JOIN regions r ON r.id = a.region_id WHERE r.parent_region_id IS NOT NULL),
  expected AS MATERIALIZED (
    SELECT er.experience_id, r.id AS region_id
      FROM experience_regions er JOIN regions r ON r.id = ANY(er.listed_region_ids) AND NOT r.ended
     WHERE er.assignment_type = 'manual' AND er.experience_id = ANY(affected)
    UNION
    SELECT a.experience_id, a.region_id FROM above a JOIN regions r ON r.id = a.region_id AND NOT r.ended),
  removed AS (
    DELETE FROM experience_shape_regions esr
     WHERE esr.basis = 'named' AND esr.experience_id = ANY(affected)
       AND NOT EXISTS (SELECT 1 FROM expected x
                        WHERE x.experience_id = esr.experience_id AND x.region_id = esr.region_id)
    RETURNING 1),
  put AS (
    INSERT INTO experience_shape_regions (experience_id, region_id, basis)
    SELECT x.experience_id, x.region_id, 'named' FROM expected x ORDER BY x.experience_id, x.region_id
    ON CONFLICT DO NOTHING
    RETURNING 1)
  SELECT count(*)::integer INTO written FROM (SELECT 1 FROM removed UNION ALL SELECT 1 FROM put) AS w;
  PERFORM refresh_place_regions(affected);
  RETURN written;
END;
$$;
COMMENT ON FUNCTION refresh_place_named_regions(integer[]) IS 'Writes what each hand placement of these places lists (NULL: every place a hand placement or a named row names), then the places'' basis named rows and their experience_regions rows from it (ADR-0219 decision 7).';
