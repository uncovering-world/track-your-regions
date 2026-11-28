-- model.sql § 15, where a place is settled and what is offered where: the readers of placements, kinds, countries and
--   a map's feeds.

-- The picker's label beside a settlement's name ("Siena, Tuscany"; "Kyrenia, Northern Cyprus"): the canon leaf its
-- point lies in, in the release readers read, and that leaf's countries under the reader's point of view, read when
-- shown and never stored: Kyrenia is x-northern-cyprus under the canon and CY under Cyprus's view. A point
-- in no brick (at sea, in a strait) has no row; the picker then shows the name alone.
CREATE OR REPLACE FUNCTION settlement_where(p_settlement int, p_pov smallint DEFAULT NULL)
RETURNS TABLE (region_id int, region_name text, country_id smallint, no_country_basis text)
LANGUAGE sql STABLE AS $$
  SELECT l.region_id, crr.name, rc.country_id, rc.no_country_basis
    FROM settlements s
   CROSS JOIN LATERAL (
     SELECT crb.region_id FROM brick_pieces bp
       JOIN canon_region_bricks crb ON crb.brick_id = bp.brick_id AND crb.release_id = current_release()
      WHERE bp.geom && s.location AND ST_Intersects(bp.geom, s.location)
      ORDER BY crb.region_id LIMIT 1) l
    JOIN canon_region_releases crr ON crr.release_id = current_release() AND crr.region_id = l.region_id
    LEFT JOIN LATERAL region_countries(current_release(), l.region_id, coalesce(p_pov, neutral_pov())) rc ON true
   WHERE s.id = p_settlement
$$;

-- The canon regions of a release each place is shown hidden in (the rule of today's notRejectedInSql,
-- descendant-aware): a hidden_in on a canon region, read in the release as a placement is (key_canon()), hides the
-- place in that region, in the regions under it and in the region above it, since a list of the region above holds
-- its places. The place keeps its ground (place_canon): a tick on it counts where it lies. A hide is never dated
-- (hidden_in takes no period), so a shown one speaks for every day and no day is read. Read through the keys, so
-- only the places a hidden_in names are read.
CREATE OR REPLACE FUNCTION canon_hidden(rel smallint)
RETURNS TABLE (place_id int, region_id int)
LANGUAGE plpgsql STABLE AS $$
#variable_conflict use_column
DECLARE
  said int[];
BEGIN
  said := ARRAY(
    SELECT DISTINCT c.place_id FROM region_keys rk
      JOIN claim_versions v ON v.value_region_key = rk.id AND v.field = 'hidden_in'
      JOIN claims c ON c.id = v.claim_id
     WHERE rk.canon_region_id IS NOT NULL AND c.place_id IS NOT NULL);
  IF cardinality(said) = 0 THEN
    RETURN;
  END IF;
  RETURN QUERY
  WITH h AS (
    SELECT DISTINCT sc.place_id AS p, cc.region_id AS g
      FROM shown_claims sc JOIN region_keys rk ON rk.id = sc.value_region_key AND rk.canon_region_id IS NOT NULL
     CROSS JOIN LATERAL key_canon(rk.canon_region_id, rel) cc
     WHERE sc.place_id = ANY (said) AND sc.field = 'hidden_in' AND cc.carried)
  SELECT h.p, u.region_id FROM h CROSS JOIN LATERAL canon_under(rel, h.g) u
  UNION
  SELECT h.p, crr.parent_region_id FROM h JOIN canon_region_releases crr ON crr.release_id = rel AND crr.region_id = h.g
   WHERE crr.parent_region_id IS NOT NULL;
END $$;

-- The days a by-region reader reads (#2008): a trip's days, or today when none is given. One expression, inlined into
-- its caller as today_day() is, so it reads today without a statement of its own (the one reading of today that is not
-- an InitPlan: its callers compare it per row with a range they read).
CREATE OR REPLACE FUNCTION read_days(on_days int4range) RETURNS int4range
LANGUAGE sql STABLE AS $$
  SELECT coalesce(on_days, int4range(today_day(), today_day(), '[]'))
$$;

-- The kinds a reader is offered a place in over the days read: a membership offered on one of them and not
-- crowded (crowding is today's, ADR-0172). The one predicate every by-region list and every count compose, so a list
-- holds exactly the places its counts count: a place in no kind, or crowded out of every kind it is in, is on neither.
CREATE OR REPLACE FUNCTION offered_kinds(p int, on_days int4range) RETURNS TABLE (kind_id int)
LANGUAGE sql STABLE AS $$
  SELECT m.kind_id::int FROM memberships m WHERE m.place_id = p AND m.offered_days && on_days AND NOT m.crowded
$$;

-- A country's places under a point of view: the by-region list and, with a box, its markers. A place on a border is
-- in each country its ground reaches. A place shown hidden in a region the country holds, in a region under it or in
-- the region above it is left out (canon_hidden: Victoria Falls hidden in Zimbabwe lists in Zambia's only, and a
-- tick on it still counts in both). Of the places offered in a kind on the days read (read_days(): today by default;
-- offered_kinds, as every list), with the kinds, lowest first: a place crowded out of every kind it is in, or in none,
-- is neither listed nor a marker; the hidden rule read on the last day read, as the canon's list reads it.
CREATE OR REPLACE FUNCTION country_places(country_key text, rel smallint DEFAULT NULL, p_pov smallint DEFAULT NULL, box geometry DEFAULT NULL,
                                          on_days int4range DEFAULT NULL)
RETURNS TABLE (place_id int, region_id int, cause text, location geometry, kinds int[])
LANGUAGE sql STABLE AS $$
  WITH r AS (SELECT coalesce(rel, current_release()) AS rel, read_days(on_days) AS dy),
  leaves AS MATERIALIZED (
    SELECT l.region_id FROM countries c CROSS JOIN r
     CROSS JOIN LATERAL country_leaves(c.id, r.rel, p_pov) l
     WHERE c.key = country_key),
  -- its leaves, and each Stage 1 region every leaf of which it holds (where a source's country places a dish)
  regs AS MATERIALIZED (
    SELECT leaves.region_id FROM leaves
    UNION
    SELECT crr.parent_region_id FROM r JOIN canon_region_releases crr ON crr.release_id = r.rel
     WHERE crr.region_id IN (SELECT leaves.region_id FROM leaves) AND crr.parent_region_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM canon_region_releases s WHERE s.release_id = r.rel AND s.parent_region_id = crr.parent_region_id
                          AND s.region_id NOT IN (SELECT leaves.region_id FROM leaves))),
  hid AS (
    SELECT h.place_id FROM r CROSS JOIN LATERAL canon_hidden(r.rel) h WHERE h.region_id IN (SELECT regs.region_id FROM regs))
  SELECT pc.place_id, pc.region_id, pc.cause::text, p.location, k.kinds
    FROM r JOIN place_canon pc ON pc.release_id = r.rel AND pc.listing = 'offered' AND pc.days && r.dy
    JOIN regs ON regs.region_id = pc.region_id
    JOIN places p ON p.id = pc.place_id
   CROSS JOIN LATERAL (SELECT array_agg(o.kind_id ORDER BY o.kind_id) AS kinds FROM offered_kinds(pc.place_id, r.dy) o) k
   WHERE (box IS NULL OR p.location && box) AND pc.place_id NOT IN (SELECT hid.place_id FROM hid) AND k.kinds IS NOT NULL
$$;

-- The kinds a subject is offered in on the days read (read_days(): today by default), read from the one offered
-- predicate (offered_kinds()): a place's own; a work's, those of the venues holding it then (work_venues), since a work
-- is shown where it is held. Empty where the subject is shown nowhere on those days. Every map reader asks "offered"
-- here.
CREATE OR REPLACE FUNCTION offered_subject_kinds(p_place int, p_work int, p_days int4range DEFAULT NULL) RETURNS TABLE (kind_id int)
LANGUAGE sql STABLE AS $$
  SELECT k.kind_id FROM offered_kinds(p_place, read_days(p_days)) k WHERE p_place IS NOT NULL
  UNION
  SELECT k.kind_id FROM work_venues wv CROSS JOIN LATERAL offered_kinds(wv.place_id, read_days(p_days)) k
   WHERE p_work IS NOT NULL AND wv.work_id = p_work AND wv.days && read_days(p_days)
$$;

-- Where and when a record is met (#1676), as its card says it: the regions it is placed in today, each with the
-- months it is met there (puffins placed in Iceland, 06/08), and the places it is met at, shown today as one of it
-- (part_of role member: Noratus, made of khachkars) or as a place where one can be seen (role seen_here: Látrabjarg,
-- 05-15/08-15~; a museum holding one khachkar), a seen_here statement with its months. The one reader of a statement's
-- months; a placement's region lists the record as every placement does (place_places()). A place is on the card only
-- where a reader may see it, offered in a kind (offered_subject_kinds(), the one offered predicate): a spot refused or
-- crowded out of every kind, or one waiting as an arrival, is no public "where to see".
CREATE OR REPLACE FUNCTION where_to_see(p_place int)
RETURNS TABLE (region_key_id int, place_id int, role text, months text)
LANGUAGE sql STABLE AS $$
  SELECT sc.value_region_key, NULL::int, NULL::text, sc.months FROM shown_claims sc
   WHERE sc.place_id = p_place AND sc.work_id IS NULL AND sc.field = 'placed_in' AND sc.shown_days @> (SELECT today_day())
  UNION ALL
  SELECT NULL, coalesce(f.merged_into_id, f.id), sc.role, sc.months
    FROM shown_claims sc JOIN places f ON f.id = sc.place_id
   WHERE sc.place_id = ANY (ARRAY(SELECT c.place_id FROM claim_versions v JOIN claims c ON c.id = v.claim_id
                                   WHERE v.value_place_id = p_place AND v.field = 'part_of' AND v.retracted_at IS NULL))
     AND sc.work_id IS NULL AND sc.field = 'part_of' AND sc.role IN ('member', 'seen_here')
     AND sc.value_place_id = p_place AND sc.shown_days @> (SELECT today_day())
     AND EXISTS (SELECT 1 FROM offered_subject_kinds(coalesce(f.merged_into_id, f.id), NULL))
$$;

-- A subject's sort, as a feed names it (feed_read_kinds() asks it of every statement settle_nodes settles).
CREATE OR REPLACE FUNCTION subject_sort(p_place int, p_work int) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN p_work IS NOT NULL THEN 'work' WHEN (SELECT p.is_class FROM places p WHERE p.id = p_place) THEN 'class' ELSE 'place' END
$$;

-- The kinds through which a map's feed reads a subject, or any of its feeds that classify (p_feed NULL): the
-- subject is of one of the feed's sorts and offered on the days read (today by default), a place or a class object in
-- one of the feed's kinds, a work in its venues' (a work is read wherever it is offered). The pairs (on every day, so a
-- subject destroyed keeps its nodes and its readers read it by date), the asks, the uncovered list and the coverage
-- (today) read this, and nothing else.
CREATE OR REPLACE FUNCTION feed_read_kinds(p_map smallint, p_feed text, p_place int, p_work int, p_days int4range DEFAULT NULL)
RETURNS TABLE (kind_id int)
LANGUAGE sql STABLE AS $$
  SELECT DISTINCT k.kind_id
    FROM map_feeds f CROSS JOIN LATERAL offered_subject_kinds(p_place, p_work, p_days) k
   WHERE f.map_id = p_map AND (f.feed = p_feed OR (p_feed IS NULL AND (f.feed ~ '^P' OR f.feed = 'own_item')))
     AND subject_sort(p_place, p_work) = ANY (f.subjects)
     AND (p_work IS NOT NULL
          OR NOT EXISTS (SELECT 1 FROM map_feed_kinds fk WHERE fk.map_id = f.map_id AND fk.feed = f.feed)
          OR EXISTS (SELECT 1 FROM map_feed_kinds fk WHERE fk.map_id = f.map_id AND fk.feed = f.feed AND fk.kind_id = k.kind_id))
$$;

-- A node's region keys: those its labels are resolved to.
CREATE OR REPLACE FUNCTION node_region_keys(p_node int) RETURNS TABLE (region_key_id int)
LANGUAGE sql STABLE AS $$
  SELECT DISTINCT t.region_key_id FROM map_node_terms nt
    JOIN map_terms t ON t.map_id = nt.map_id AND t.vocab = 'region' AND t.term = nt.term
   WHERE nt.node_id = p_node AND nt.vocab = 'region' AND t.region_key_id IS NOT NULL
$$;

-- The ground of a region, named as a traveller's count names it, in the release p_rel (the release readers read when
-- none is given): one row a leaf the region holds whole (brick_id NULL), and one a brick it holds of a leaf it holds in
-- part. A canon key's region as the release reads it (key_canon(): where the release holds it, else the regions the
-- correspondence carries it to, which together hold its ground: Yugoslavia named in 1985 is its successors) and every
-- leaf under it; a view key's region's leaves held whole (region_canon) and its bricks of a leaf held in part
-- (region_bricks: a West Holstein cut holds the marshes of a leaf, not Lübeck's old town); or a country's leaves under a
-- point of view (p_country, p_pov, with no key; country_leaves()). What a where is tested against (wheres_within()), a
-- key's list reads (key_places()) and a node's countries are read over (node_countries()).
CREATE OR REPLACE FUNCTION key_ground(p_key int, p_country text DEFAULT NULL, p_pov smallint DEFAULT NULL, p_rel smallint DEFAULT NULL)
RETURNS TABLE (region_id int, brick_id bigint)
LANGUAGE sql STABLE AS $$
  WITH r AS (SELECT coalesce(p_rel, current_release()) AS rel)
  SELECT u.region_id, NULL::bigint FROM r CROSS JOIN region_keys rk CROSS JOIN LATERAL key_canon(rk.canon_region_id, r.rel) kc
   CROSS JOIN LATERAL canon_under(r.rel, kc.region_id) u
   WHERE rk.id = p_key AND rk.canon_region_id IS NOT NULL
     AND u.region_id IN (SELECT l.region_id FROM release_leaves(r.rel) l)
  UNION
  SELECT rc.canon_region_id, NULL FROM region_keys rk JOIN region_canon rc ON rc.region_id = rk.region_id AND rc.whole WHERE rk.id = p_key
  UNION
  SELECT rb.canon_region_id, rb.brick_id FROM region_keys rk JOIN region_bricks rb ON rb.region_id = rk.region_id WHERE rk.id = p_key
  UNION
  SELECT l.region_id, NULL FROM r CROSS JOIN countries c CROSS JOIN LATERAL country_leaves(c.id, r.rel, p_pov) l WHERE c.key = p_country
$$;

-- A where's ground as wheres_within() tests it, a row a piece (where_ground()): the where (w), how it stands (b: a brick
-- of a place's or a pin's own ground on the leaf it is laid in, with whether it is the brick laid there and its share;
-- n: a leaf the release names a place in; k: a leaf or a brick of a region key's ground). A DO block, because CREATE
-- TYPE has no IF NOT EXISTS.
DO $$ BEGIN
    IF to_regtype('where_brick') IS NULL THEN
        CREATE TYPE where_brick AS (w int, how char(1), region_id int, brick_id bigint, root boolean, share float8);
    END IF;
END $$;

-- Where each where given stands in the release p_rel, decided by ground, never by leaf: each a place, a region by its
-- key or an own point with its radius (the w-th of p_places, p_keys, p_points and p_radii). A place's own ground
-- (place_bricks: its pin, its line, its outline), and only where it has none the leaves the release places it in (a
-- statement, a whole's parts), on any day, so a reserve closed since still answers where it stood; a key's ground
-- (key_ground()); the bricks within an own point's radius. A where with no ground, and no where, has no row. Located
-- once for a catalogue's question (grounds_within()) and stored for a traveller's sightings (traveller_seen_ground).
CREATE OR REPLACE FUNCTION where_ground(p_places int[], p_keys int[], p_points geometry[], p_radii int[], p_rel smallint)
RETURNS SETOF where_brick
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE
  wh AS (
    SELECT x.w::int AS w, x.place_id, x.key_id, x.point, x.radius
      FROM unnest(p_places, p_keys, p_points, p_radii) WITH ORDINALITY x (place_id, key_id, point, radius, w)),
  -- the bricks of each where's own ground, at every level, with a line's or an outline's share on each
  own AS (
    SELECT wh.w, pb.brick_id, pb.share FROM wh JOIN place_bricks pb ON pb.place_id = wh.place_id
    UNION ALL
    SELECT DISTINCT wh.w, bp.brick_id, NULL::float8 FROM wh JOIN brick_pieces bp
        ON ST_DWithin(bp.geom, wh.point, reach_deg(wh.radius, ST_Y(wh.point)))
       AND ST_DWithin(bp.geom::geography, wh.point::geography, wh.radius)
     WHERE wh.point IS NOT NULL),
  -- each brick with the chain above it to the brick the release places in a leaf
  chain (brick_id, anc) AS (
    SELECT DISTINCT o.brick_id, o.brick_id FROM own o
    UNION ALL
    SELECT c.brick_id, b.parent_brick_id FROM chain c JOIN bricks b ON b.id = c.anc WHERE b.parent_brick_id IS NOT NULL),
  laid AS (
    SELECT DISTINCT crb.region_id, c.brick_id, c.brick_id = crb.brick_id AS root FROM chain c JOIN canon_region_bricks crb ON crb.brick_id = c.anc
     WHERE crb.release_id = p_rel),
  -- each where's bricks on the leaves they are laid in
  on_leaf AS (SELECT o.w, ld.region_id, ld.brick_id, ld.root, o.share FROM own o JOIN laid ld ON ld.brick_id = o.brick_id)
  SELECT x.w, 'b'::char(1), x.region_id, x.brick_id, x.root, x.share FROM on_leaf x
  UNION ALL
  SELECT wh.w, 'n', u.region_id, NULL, NULL, NULL FROM wh
    JOIN place_canon pc ON pc.place_id = wh.place_id AND pc.release_id = p_rel AND pc.listing = 'offered'
   CROSS JOIN LATERAL canon_under(p_rel, pc.region_id) u
   WHERE NOT EXISTS (SELECT 1 FROM on_leaf x WHERE x.w = wh.w) AND u.region_id IN (SELECT l.region_id FROM release_leaves(p_rel) l)
  UNION ALL
  SELECT wh.w, 'k', g.region_id, g.brick_id, NULL, NULL FROM wh CROSS JOIN LATERAL key_ground(wh.key_id, NULL, NULL, p_rel) g
   WHERE wh.key_id IS NOT NULL
$$;

-- Which wheres lie within a region, of the ground given (where_ground()'s rows, p_ground): against the union of the
-- regions given by their keys (p_in: a map's sighting scope, a node's region labels, the region a count is read for) or a
-- country under a point of view, in the release p_rel the ground was located in. The region's ground is read once for
-- every where, so a node's subjects or a traveller's sightings are asked in one statement, never one by one. A where lies
-- within when, on every leaf it lies on, the regions hold the leaf whole, or hold bricks of it that hold its ground
-- there: a pin or a point on one of them, a line's or an outline's share of the leaf on them, a key's bricks under them.
-- Bricks that several views cut from one leaf overlap, so a brick is asked as itself, never as the only piece of its
-- leaf: St Mary's in Lübeck is not in a West Holstein cut that holds part of its leaf, nor Florence's Duomo in the
-- Florentine Chianti. A where that straddles an edge lies in a union that holds both sides (the Serengeti-Mara under
-- Kenya and Tanzania) and in neither half; a where with no ground lies in nothing.
CREATE OR REPLACE FUNCTION wheres_within(p_ground where_brick[], p_in int[], p_country text, p_pov smallint, p_rel smallint)
RETURNS TABLE (w int)
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE
  g AS (SELECT x.w, x.how, x.region_id, x.brick_id, x.root, x.share FROM unnest(p_ground) x),
  area AS (
    SELECT a.region_id, a.brick_id FROM unnest(p_in) k (id) CROSS JOIN LATERAL key_ground(k.id, NULL, NULL, p_rel) a
    UNION
    SELECT a.region_id, a.brick_id FROM key_ground(NULL, p_country, p_pov, p_rel) a WHERE p_country IS NOT NULL),
  fits AS (
    SELECT x.w, x.region_id,
           EXISTS (SELECT 1 FROM area a WHERE a.region_id = x.region_id AND a.brick_id IS NULL)
           OR CASE WHEN bool_and(x.share IS NULL) THEN bool_or(a.brick_id IS NOT NULL)
                   ELSE coalesce(sum(x.share) FILTER (WHERE a.brick_id IS NOT NULL), 0)
                        >= coalesce(sum(x.share) FILTER (WHERE x.root), 0) - 0.001 END AS ok
      FROM g x LEFT JOIN area a ON a.region_id = x.region_id AND a.brick_id = x.brick_id
     WHERE x.how = 'b'
     GROUP BY x.w, x.region_id),
  up (brick_id, anc) AS (
    SELECT DISTINCT k.brick_id, k.brick_id FROM g k WHERE k.how = 'k' AND k.brick_id IS NOT NULL
    UNION ALL
    SELECT u.brick_id, b.parent_brick_id FROM up u JOIN bricks b ON b.id = u.anc WHERE b.parent_brick_id IS NOT NULL)
  SELECT DISTINCT x.w FROM g x
   WHERE NOT EXISTS (SELECT 1 FROM fits f WHERE f.w = x.w AND NOT f.ok)
     AND NOT EXISTS (SELECT 1 FROM g n
                      WHERE n.w = x.w AND n.how = 'n' AND NOT EXISTS (SELECT 1 FROM area a WHERE a.region_id = n.region_id AND a.brick_id IS NULL))
     AND NOT EXISTS (SELECT 1 FROM g k
                      WHERE k.w = x.w AND k.how = 'k'
                        AND NOT EXISTS (SELECT 1 FROM area a
                                         WHERE a.region_id = k.region_id
                                           AND (a.brick_id IS NULL OR a.brick_id IN (SELECT up.anc FROM up WHERE up.brick_id = k.brick_id))))
$$;

-- Which of the wheres given (where_ground()'s, the w-th of p_places, p_keys, p_points and p_radii, its ordinal w returned)
-- lie within the regions p_in or the country p_country under p_pov (wheres_within()), in the release readers read: the
-- catalogue's question (a bounded node's subjects, a scale's). It is planned by the plan cache's own choice
-- (plan_cache_mode = auto), whatever its caller forces, and its setting keeps it out of its callers' statements: a node's
-- list asks it once a bounded list, and inlined there it would be planned into every list read, bounded or not.
CREATE OR REPLACE FUNCTION grounds_within(p_places int[], p_keys int[], p_points geometry[], p_radii int[], p_in int[],
                                          p_country text DEFAULT NULL, p_pov smallint DEFAULT NULL)
RETURNS TABLE (w int)
LANGUAGE sql STABLE SET plan_cache_mode = auto AS $$
  SELECT x.w FROM (SELECT current_release() AS rel) r
   CROSS JOIN LATERAL wheres_within(ARRAY(SELECT g FROM where_ground(p_places, p_keys, p_points, p_radii, r.rel) g), p_in, p_country, p_pov, r.rel) x
$$;

-- The place a map's place feeds name for a work (its find spot, for a map fed by found_at): what bounds a work at a
-- bounded node and places it for the date rule.
CREATE OR REPLACE FUNCTION work_feed_places(p_map smallint, p_work int) RETURNS TABLE (place_id int)
LANGUAGE sql STABLE AS $$
  SELECT DISTINCT s.value_place_id FROM shown_claims s JOIN map_feeds f ON f.map_id = p_map AND f.feed = s.field
   WHERE s.work_id = p_work AND f.feed !~ '^P' AND f.feed <> 'own_item' AND s.value_place_id IS NOT NULL AND s.shown_days @> (SELECT today_day())
$$;

-- The days of the year a window of a season holds (ADR-0217 d9), as the date rule compares them: from its first month,
-- on its day where known, to its last month, on its day where known or to the month's end, over the new year where it
-- wraps (a winter cluster from 27 November to 6 January). The days are numbered in a leap year, so 29 February has its
-- own. A window that shifts (~) holds its usual days: a movable anchor stays words until #2633 computes it. Read from a
-- season's value (held:07-01/07-31) and from a node's window alike. Strict: a node with no window, as most are, has no
-- days, so its call is skipped, never run (settle_nodes and settle_node_lists() read every node's, the lists through
-- the node_compositions table they keep). Not inlined (STRICT over a CASE), it states its own plan mode, the plan cache's
-- choice, since a caller forcing custom plans reaches it (settle()'s steps); timed equal either way (lg6.txt).
CREATE OR REPLACE FUNCTION season_days(w text) RETURNS int4multirange
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
SET plan_cache_mode = auto AS $$
  WITH p AS (SELECT regexp_match(w, '([0-9]{2})(-([0-9]{2}))?/([0-9]{2})(-([0-9]{2}))?') AS m),
  d AS (SELECT extract(doy FROM make_date(2000, m[1]::int, 1) + coalesce(m[3]::int, 1) - 1)::int AS a,
               extract(doy FROM CASE WHEN m[6] IS NULL THEN make_date(2000 + m[4]::int / 12, m[4]::int % 12 + 1, 1) - 1
                                     ELSE make_date(2000, m[4]::int, 1) + m[6]::int - 1 END)::int AS b
          FROM p WHERE m IS NOT NULL)
  SELECT CASE WHEN a <= b THEN int4multirange(int4range(a, b, '[]'))
              ELSE int4multirange(int4range(a, 366, '[]'), int4range(1, b, '[]')) END
    FROM d
$$;
