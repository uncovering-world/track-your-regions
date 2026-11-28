-- model.sql § 15, placement: the one function that places places, over its work tables, and the nearest leaf of a
--   point.

-- The leaves of a release within reach of a geometry, each once with its least distance: what a pin no leaf holds is
-- placed by (nearest) and asked about (a strait), and what a pin near a border is asked about. A leaf is one candidate
-- however many bricks of it lie near, so a pin between two shores of one counted region is that region's (the
-- Bosphorus Bridge, Istanbul on both shores). The box is widened in longitude for the geometry's poleward end, where a
-- degree is shortest (a trail from 65.8 to 68.35 degrees north reaches as far east at its northern end as at its
-- southern). Across the antimeridian too: the box is searched again shifted by 360
-- degrees, and the distance is the sphere's (a reef off Taveuni at 179.9 E finds land at 179.95 W).
CREATE OR REPLACE FUNCTION held_within_reach(g geometry, rel smallint, reach double precision DEFAULT nearest_leaf_reach_m())
RETURNS TABLE (region_id int, dist double precision)
LANGUAGE sql STABLE AS $$
  WITH box AS (
    SELECT ST_Expand(g, reach_deg(reach, greatest(abs(ST_YMin(g)), abs(ST_YMax(g))) + reach_deg(reach, 0)),
                     reach_deg(reach, 0)) AS b),
  boxes AS (
    SELECT b FROM box
    UNION ALL SELECT ST_Translate(b, -360, 0) FROM box WHERE ST_XMax(b) > 180
    UNION ALL SELECT ST_Translate(b, 360, 0) FROM box WHERE ST_XMin(b) < -180)
  SELECT crb.region_id, min(ST_Distance(bp.geom::geography, g::geography))
    FROM boxes CROSS JOIN LATERAL (SELECT bp.brick_id, bp.geom FROM brick_pieces bp WHERE bp.geom && boxes.b) bp
    JOIN canon_region_bricks crb ON crb.release_id = rel AND crb.brick_id = bp.brick_id
   WHERE ST_DWithin(bp.geom::geography, g::geography, reach)
   GROUP BY crb.region_id
$$;

-- The leaf of a release nearest a geometry at any distance, of the leaves given where some are, with its distance:
-- where ground no leaf reaches is listed by the country a source names (Oil Rocks, 36 km off Absheron, in Azerbaijan's
-- leaf there and never in Nakhchivan), and what a curator is shown of ground beyond reach (Khor Rori's coordinate,
-- 27.6 km from Sudh). The index hands the pieces nearest first, eight are measured on the sphere, across the
-- antimeridian too.
CREATE OR REPLACE FUNCTION nearest_leaf(p_g geometry, rel smallint, among int[] DEFAULT NULL)
RETURNS TABLE (region_id int, dist double precision)
LANGUAGE sql STABLE AS $$
  SELECT crb.region_id, ST_Distance(bp.geom::geography, p_g::geography) AS dist
    FROM (VALUES (p_g), (ST_Translate(p_g, 360, 0)), (ST_Translate(p_g, -360, 0))) q(qg)
   CROSS JOIN LATERAL (
     (SELECT p.brick_id, p.geom FROM brick_pieces p
       WHERE among IS NULL AND EXISTS (SELECT 1 FROM canon_region_bricks k WHERE k.release_id = rel AND k.brick_id = p.brick_id)
       ORDER BY p.geom <-> q.qg LIMIT 8)
     UNION ALL
     -- the leaves given: their own pieces, read first (OFFSET 0) and then ordered, never a walk of the index nearest
     -- first until eight of theirs turn up (a leaf of one piece is the whole index away)
     (SELECT x.brick_id, x.geom
        FROM (SELECT p.brick_id, p.geom FROM canon_region_bricks k JOIN brick_pieces p ON p.brick_id = k.brick_id
               WHERE among IS NOT NULL AND k.release_id = rel AND k.region_id = ANY (among) OFFSET 0) x
       ORDER BY x.geom <-> q.qg LIMIT 8)) bp
    JOIN canon_region_bricks crb ON crb.release_id = rel AND crb.brick_id = bp.brick_id
   ORDER BY 2, 1 LIMIT 1
$$;

-- The leaf of a release a point lies in (cause point), else the nearest within reach (nearest): where unread ground
-- puts a place (place_places step 5) and where a serial whole none of whose leaves is offered is placed by its record's
-- point (step 6, ADR-0207 d2). Nothing for a point past reach.
CREATE OR REPLACE FUNCTION leaf_or_nearest(g geometry, rel smallint) RETURNS TABLE (region_id int, cause text)
LANGUAGE sql STABLE AS $$
  SELECT x.region_id, x.cause FROM (
    SELECT crb.region_id, 'point'::text AS cause, 0::double precision AS dist
      FROM brick_pieces bp JOIN canon_region_bricks crb ON crb.release_id = rel AND crb.brick_id = bp.brick_id
     WHERE bp.geom && g AND ST_Intersects(bp.geom, g)
    UNION ALL
    SELECT h.region_id, 'nearest', h.dist FROM held_within_reach(g, rel) h) x
   ORDER BY x.dist, x.region_id LIMIT 1
$$;
-- place_places()'s work tables, a row type each, as derive_release()'s.
DO $$ BEGIN
    IF to_regtype('pp_ground_row') IS NULL THEN
        CREATE TYPE pp_ground_row AS (place_id int, g geometry, days int4multirange, cause text, point_only boolean, rec int);
        CREATE TYPE pp_named_row AS (place_id int, field text, curator boolean, days int4multirange, view_region_id int,
                                     canon_region_id int, country_id smallint, value_code text, in_force boolean);
        CREATE TYPE pp_cty_row AS (place_id int, country_id smallint, days int4multirange, has_leaves boolean, disagree boolean,
                                   held boolean);
        CREATE TYPE pp_near_row AS (place_id int, days int4multirange, cause text, region_id int, dist double precision, k bigint,
                                    strip boolean);
    END IF;
END $$;

-- Places places (ADR-0219 d4, d7, ADR-0207, ADR-0225 d34, d38): the one placement function. settle() calls it for the
-- places whose ground moved, in every release that is not withdrawn; derive_release() for every place, in the release
-- it derived. It reads only its arguments and what is committed or written earlier in its transaction (the shown
-- versions through shown_claims, the cached ground on places, whole_leaves); its work tables are its own
-- (own_work_tables()) and emptied on each call, so nothing a session made beforehand is read.
--   1. place_bricks, for the places in rebrick: the bricks, at every level, each shown position lies on; every brick
--      its own line crosses, with the share of its length there, and those its ends and stated stops lie on; every
--      brick its own outline covers, with the share of its area there;
--   2. per release, read on a day the release speaks for: the leaves holding those bricks, a line's or an outline's
--      where they hold ground_share_min() of it or a stop (ADR-0207 d1: the Canal du Midi in every leaf it crosses);
--      for a position or an outline on no leaf, the nearest leaf within reach, of a country a source names where one
--      is within reach (the Pelješac Bridge, never Neum), unless a second leaf lies within strait_ratio() of that
--      distance (ADR-0207: unplaced, asked as a strait), or the position lies on a piece of one edition two regions'
--      units both draw, which D078 gave (contested_by: the leaves beside it as near as each other, whatever millimetres of it fall to
--      either, so the position is placed by no leaf and asked as a strait), or none does (asked as beyond reach, step 4);
--   3. a placed_in on a canon region lists the place there in a release that holds the region, whatever ground it
--      gained or lost (thieboudienne stays in Senegal, asking nothing); in one that does not,
--      it is carried from the nearest release that does (key_canon(): a merge the region continues in, or a split into
--      its own children, carries it; a split into other regions or a replacement asks, offering the regions it went
--      to); one on a view's region lists the place in that view
--      (place_view_regions, ADR-0225 d34) and, unless it is drawn by hand, in the smallest canon region holding all of
--      its ground. A placement places a record its ground does not place: one with a point, a line or an
--      outline its ground places is placed by that ground only (#2580: a museum pinned in Paris is not
--      moved by a curator's placement in Île-de-France), and a placement answers ground that places nowhere (a strait,
--      past reach);
--   4. the countries a source names that speak for the release: a state the registry holds whose days meet the
--      release's (a state of the past names nothing in a release of today, and an item the registry lacks names no
--      state: Stutthof's Nazi Germany, #1401, #757), on the days no curator's placement places the record (ADR-0219 d7: a
--      wine placed in a hand-drawn Chianti is not listed across Italy, and is again once that region is gone): past
--      reach, the named country's nearest leaf (Oil Rocks), and ground past reach is asked all the same, shown the leaf
--      and how far (Khor Rori's wrong coordinate looks alike); with no ground, the regions of each named country under
--      the release's own point of view (thieboudienne in Senegal); a point-only place whose sources agree is in the
--      nearest leaf within reach of each other country they name as well, as ground reached (a joint inscription,
--      #2135: Victoria Falls is the Zambia-Zimbabwe site, its point on one bank); a named country the ground holds
--      none of is asked, never placed; and a point-only place near another country's leaf, within the line's doubt and
--      its point's (near_border_m()), whose sources name none or disagree is asked which side it is on and placed by
--      its point only (#1054: the Aras chapel, its sources naming Iran and Azerbaijan, is Iran's
--      by its point; Castel Sant'Angelo, 657 m from the Vatican's wall, is asked nothing);
--   5. unread ground, for curators: an arrival's proposed point and a move waiting for a curator, in the leaf it lies
--      in or the nearest within reach, as fallback or scope (ADR-0197 d2, ADR-0207 d3); every row above is offered;
--   6. a whole, where its leaves are (part), offered where a leaf's offered row is, else scope or fallback; a serial
--      whole none of whose leaves is offered is offered where its record's point is (ADR-0207 d2: the Danube Limes
--      while every component waits), its part rows there scope.
-- A class object has no ground (ADR-0218 d9): only a placement places it. A region the place is shown hidden in is the
-- readers' to leave out; its ground stays here. Returns the rows of place_canon it wrote. The views' pairs of the places
-- are written last (derive_view_pairs()), unless pairs is false: a release's derivation, whose views pair at their own
-- derivation once it is live.
-- Each numbered step is a function of its own, as settle()'s are, after place_places_read() (the ground and what is
-- named, read once for every release): place_places_bricks(), then in each release place_places_leaves(),
-- place_places_reach() and place_places_nearest() (step 2), place_places_placements() (and place_places_view_named()),
-- place_places_countries(), place_places_country_regions() and place_places_border() (step 4), place_places_unread()
-- and place_places_wholes(), over its work tables; a step reads what the steps before it wrote, so none is called but by
-- place_places(), and each runs as tyr_settle, closed to the application (§ 17).
CREATE OR REPLACE FUNCTION place_places(ids int[], rels smallint[], rebrick int[], wholes int[], pairs boolean DEFAULT true) RETURNS integer
LANGUAGE plpgsql SET plan_cache_mode = force_custom_plan AS $$
DECLARE
  n int := 0;
  rel smallint;
  rday int;
  own smallint;
BEGIN
  -- its own work tables (own_work_tables())
  IF NOT own_work_tables('pp_ground', 'pp_named', 'pp_cty', 'pp_near') THEN
    CREATE TEMP TABLE pp_ground OF pp_ground_row ON COMMIT DELETE ROWS;
    CREATE INDEX pp_ground_g ON pp_ground USING gist (g);
    CREATE TEMP TABLE pp_named OF pp_named_row ON COMMIT DELETE ROWS;
    CREATE TEMP TABLE pp_cty OF pp_cty_row ON COMMIT DELETE ROWS;
    CREATE TEMP TABLE pp_near OF pp_near_row ON COMMIT DELETE ROWS;
  END IF;
  PERFORM plpgsql_check_pragma('table: pp_ground(LIKE pp_ground_row)', 'table: pp_named(LIKE pp_named_row)',
                               'table: pp_cty(LIKE pp_cty_row)', 'table: pp_near(LIKE pp_near_row)');
  DELETE FROM pp_ground; DELETE FROM pp_named; DELETE FROM pp_cty; DELETE FROM pp_near;
  -- what every release reads: the ground of each place, and what a source and a curator name
  PERFORM place_places_read(ids);

  -- 1. bricks
  IF cardinality(rebrick) > 0 THEN
    PERFORM place_places_bricks(rebrick);
  END IF;

  -- a statement on a view's region is the stored pair's: derive_view_pairs() writes it at the end, nothing here

  FOREACH rel IN ARRAY rels LOOP
    DELETE FROM place_canon WHERE place_id = ANY (ids) AND release_id = rel AND cause <> 'part';
    DELETE FROM placement_asks WHERE place_id = ANY (ids) AND release_id = rel;
    -- the day the release is read on (release_day()), so its countries are the ones it states
    SELECT release_day(rel), cr.own_pov_id INTO rday, own FROM canon_releases cr WHERE cr.id = rel;
    -- 2. ground: a position's leaf; a line's or an outline's where its bricks hold ground_share_min() of it or a stop
    PERFORM place_places_leaves(ids, rel);
    IF (SELECT kind = 'backfill' FROM canon_releases WHERE id = rel) THEN
      -- a backfill states ground only where it differs (D049, Lviv in 1935): a place outside it is in none of its
      -- regions, is asked nothing, and reads its country from the releases that hold it; nothing is carried into it
      DELETE FROM place_canon WHERE place_id = ANY (wholes) AND release_id = rel AND cause = 'part';
      INSERT INTO place_canon (place_id, release_id, region_id, cause, days)
      SELECT wl.whole_id, rel, pc.region_id, 'part', range_agg(u)
        FROM whole_leaves wl JOIN place_canon pc ON pc.place_id = wl.leaf_id AND pc.release_id = rel
       CROSS JOIN LATERAL unnest(pc.days * wl.leaf_days) u
       WHERE wl.whole_id = ANY (wholes)
       GROUP BY 1, 2, 3;
      n := n + (SELECT count(*)::int FROM place_canon WHERE place_id = ANY (ids) AND release_id = rel);
      CONTINUE;
    END IF;
    --    ground on no leaf: the nearest leaf within reach, of a country a source names where one is, or asked
    PERFORM place_places_reach(rel, rday, own);
    PERFORM place_places_nearest(rel);
    -- 3. placed_in and held_in, where the ground places nothing in the release
    PERFORM place_places_placements(rel);
    -- 4. the countries a source names, where a curator's placement does not stand over them: ground past reach, the
    --    regions of each, and a pin near a border
    PERFORM place_places_countries(rel, rday, own);
    PERFORM place_places_country_regions(rel, rday, own);
    PERFORM place_places_border(rel, rday);
    -- 5. unread ground: an arrival's proposed point and a move waiting for a curator
    PERFORM place_places_unread(ids, rel);
    -- 6. wholes, where their leaves are
    PERFORM place_places_wholes(wholes, rel);
    n := n + (SELECT count(*)::int FROM place_canon WHERE place_id = ANY (ids) AND release_id = rel);
  END LOOP;
  IF pairs THEN
    PERFORM derive_view_pairs(ids || coalesce(wholes, '{}'));
  END IF;
  RETURN n;
END $$;

-- place_places()'s first read, once for every release: the ground of each place (pp_ground) and what a source and a
-- curator name (pp_named).
CREATE OR REPLACE FUNCTION place_places_read(ids int[]) RETURNS void
LANGUAGE plpgsql SET plan_cache_mode = force_custom_plan AS $$
BEGIN
  PERFORM plpgsql_check_pragma('table: pp_ground(LIKE pp_ground_row)', 'table: pp_named(LIKE pp_named_row)');
  -- the ground, of a place that is no class object: each shown position (a serial whole's parts stand for it), the
  -- line's ends and stated stops, the outline; point_only: the place holds no line and no outline of its own; rec: the
  -- record whose position it is, whose doubt the border ask reads (record_coordinate_approximate())
  INSERT INTO pp_ground (place_id, g, days, cause, point_only, rec)
    SELECT sh.place_id, sh.value_geom, sh.shown_days, CASE sh.field WHEN 'location' THEN 'point' ELSE 'line' END,
           pp.outline IS NULL AND pp.line IS NULL, sh.record_id
      FROM shown_claims sh JOIN places pp ON pp.id = sh.place_id AND pp.merged_into_id IS NULL AND NOT pp.is_class
     WHERE sh.place_id = ANY (ids) AND sh.field IN ('location', 'stop')
       -- a line is placed by the line itself, its ends and its stated stops, never by its pin (the Via
       -- Salaria's pin), and an area holding its own outline by the outline (ADR-0218 d4: Naqsh-e Jahan Square's
       -- coordinate places nothing the square does not)
       AND (sh.field = 'stop' OR (pp.line IS NULL AND NOT pp.is_serial
                                  AND NOT (pp.shape = 'area' AND pp.outline IS NOT NULL)))
    UNION ALL
    SELECT pp.id, b.geom, '{(,)}', 'line', false, NULL
      FROM places pp CROSS JOIN LATERAL ST_Dump(ST_Boundary(pp.line)) b
     WHERE pp.id = ANY (ids) AND pp.line IS NOT NULL AND pp.merged_into_id IS NULL AND NOT pp.is_class
    UNION ALL
    SELECT pp.id, pp.outline, '{(,)}', 'outline', false, NULL
      FROM places pp WHERE pp.id = ANY (ids) AND pp.outline IS NOT NULL AND pp.merged_into_id IS NULL AND NOT pp.is_class;

  -- what a source and a curator name: regions by their keys, countries by the registry
  INSERT INTO pp_named (place_id, field, curator, days, view_region_id, canon_region_id, country_id, value_code)
    SELECT sh.place_id, sh.field, sh.curator, sh.shown_days AS days, rk.region_id AS view_region_id,
           rk.canon_region_id, country_of(sh.value_code, sh.value_item) AS country_id, sh.value_code
      FROM shown_claims sh LEFT JOIN region_keys rk ON rk.id = sh.value_region_key
      JOIN places pp ON pp.id = sh.place_id AND pp.merged_into_id IS NULL
     WHERE sh.place_id = ANY (ids) AND sh.field IN ('placed_in', 'held_in', 'country');
END $$;

-- place_places()'s step 1: place_bricks, for the places in rebrick: the bricks, at every level, each shown position
-- lies on; every brick its own line crosses, with the share of its length there, and those its ends and stated stops
-- lie on; every brick its own outline covers, with the share of its area there.
CREATE OR REPLACE FUNCTION place_places_bricks(rebrick int[]) RETURNS void
LANGUAGE plpgsql SET plan_cache_mode = force_custom_plan AS $$
BEGIN
  PERFORM plpgsql_check_pragma('table: pp_ground(LIKE pp_ground_row)');
  DELETE FROM place_bricks WHERE place_id = ANY (rebrick);
  INSERT INTO place_bricks (place_id, brick_id, cause, days)
  SELECT gr.place_id, bp.brick_id, 'point', range_agg(u)
    FROM pp_ground gr
   CROSS JOIN LATERAL (SELECT DISTINCT bp.brick_id FROM brick_pieces bp
                        WHERE bp.geom && gr.g AND ST_Intersects(bp.geom, gr.g)) bp
   CROSS JOIN LATERAL unnest(gr.days) u
   WHERE gr.place_id = ANY (rebrick) AND gr.cause = 'point'
   GROUP BY 1, 2;
  -- the line itself: every brick it crosses, with the share of its length there
  INSERT INTO place_bricks (place_id, brick_id, cause, days, share)
  SELECT pp.id, x.brick_id, 'line', '{(,)}', least(1, x.len / t.len)
    FROM places pp
   CROSS JOIN LATERAL (SELECT ST_Length(pp.line::geography) AS len) t
   CROSS JOIN LATERAL (SELECT bp.brick_id, sum(ST_Length(ST_Intersection(bp.geom, pp.line)::geography)) AS len
                         FROM brick_pieces bp WHERE bp.geom && pp.line AND ST_Intersects(bp.geom, pp.line)
                        GROUP BY bp.brick_id) x
   WHERE pp.id = ANY (rebrick) AND pp.line IS NOT NULL AND pp.merged_into_id IS NULL AND t.len > 0;
  -- its ends and stated stops, on the days a stop is shown: a brick holding one holds the line whatever its share
  INSERT INTO place_bricks (place_id, brick_id, cause, days, share, stop)
  SELECT gr.place_id, bp.brick_id, 'line', range_agg(u), 0, true
    FROM pp_ground gr
   CROSS JOIN LATERAL (SELECT DISTINCT bp.brick_id FROM brick_pieces bp
                        WHERE bp.geom && gr.g AND ST_Intersects(bp.geom, gr.g)) bp
   CROSS JOIN LATERAL unnest(gr.days) u
   WHERE gr.place_id = ANY (rebrick) AND gr.cause = 'line'
   GROUP BY 1, 2
  ON CONFLICT ON CONSTRAINT place_bricks_pkey DO UPDATE SET stop = true, days = place_bricks.days + EXCLUDED.days;
  INSERT INTO place_bricks (place_id, brick_id, cause, days, share)
  SELECT gr.place_id, bp.brick_id, 'outline', '{(,)}', least(1, bp.a / ST_Area(gr.g))
    FROM pp_ground gr
   CROSS JOIN LATERAL (SELECT bp.brick_id, sum(ST_Area(ST_Intersection(bp.geom, gr.g))) AS a FROM brick_pieces bp
                        WHERE bp.geom && gr.g AND ST_Intersects(bp.geom, gr.g) GROUP BY bp.brick_id) bp
   WHERE gr.place_id = ANY (rebrick) AND gr.cause = 'outline' AND ST_Area(gr.g) > 0 AND bp.a > 0;
END $$;

-- place_places()'s step 2, in a release: a position's leaf, unless the position lies on a piece of one edition D078 gave
-- (place_places_reach() asks it); a line's or an outline's where its bricks hold ground_share_min() of it or a stop.
CREATE OR REPLACE FUNCTION place_places_leaves(ids int[], rel smallint) RETURNS void
LANGUAGE plpgsql SET plan_cache_mode = force_custom_plan AS $$
BEGIN
  INSERT INTO place_canon (place_id, release_id, region_id, cause, days)
  SELECT pb.place_id, rel, crb.region_id, pb.cause, range_agg(pb.days)
    FROM place_bricks pb JOIN canon_region_bricks crb ON crb.release_id = rel AND crb.brick_id = pb.brick_id
   WHERE pb.place_id = ANY (ids) AND NOT (pb.cause = 'point' AND crb.contested_by IS NOT NULL)
   GROUP BY pb.place_id, crb.region_id, pb.cause
  HAVING pb.cause = 'point' OR bool_or(pb.stop) OR sum(pb.share) >= ground_share_min();
END $$;

-- place_places()'s step 2, in a release, for ground on no leaf: the countries a source names that speak for the
-- release (pp_cty, which step 4 reads too), then the two nearest leaves within reach, of a country a source names
-- where one is (pp_near; place_places_nearest() places by them).
CREATE OR REPLACE FUNCTION place_places_reach(rel smallint, rday int, own smallint) RETURNS void
LANGUAGE plpgsql SET plan_cache_mode = force_custom_plan AS $$
BEGIN
  PERFORM plpgsql_check_pragma('table: pp_ground(LIKE pp_ground_row)', 'table: pp_named(LIKE pp_named_row)',
                               'table: pp_cty(LIKE pp_cty_row)', 'table: pp_near(LIKE pp_near_row)');
  -- the countries a source names that speak for the release: a state the registry holds whose days meet the
  -- release's (an item it lacks names no state); disagree: the place's records name different sets of them, read
  -- once per place
  TRUNCATE pp_cty;
  INSERT INTO pp_cty (place_id, country_id, days, has_leaves, disagree, held)
    WITH said AS (
      SELECT ev.place_id, ev.record_id, array_agg(DISTINCT c.id ORDER BY c.id) AS named
        FROM eligible_versions ev JOIN countries c ON c.id = country_of(ev.value_code, ev.value_item)
       WHERE ev.place_id = ANY (ARRAY(SELECT DISTINCT nm.place_id FROM pp_named nm WHERE nm.field = 'country'))
         AND ev.field = 'country' AND NOT ev.curator AND NOT ev.withdrawn
         AND NOT isempty(int4multirange(coalesce(c.valid, '(,)'::int4range)) * int4multirange(coalesce(release_days(rel), '(,)'::int4range)))
       GROUP BY ev.place_id, ev.record_id),
    disagree AS (SELECT s.place_id FROM said s GROUP BY s.place_id HAVING count(DISTINCT s.named) > 1)
    SELECT nm.place_id, nm.country_id, nm.days,
           EXISTS (SELECT 1 FROM country_leaves(nm.country_id, rel, own, rday)),
           nm.place_id IN (SELECT d.place_id FROM disagree d), false
      FROM pp_named nm JOIN countries c ON c.id = nm.country_id
     WHERE nm.field = 'country'
       AND NOT isempty(nm.days * int4multirange(coalesce(c.valid, '(,)'::int4range))
                       * int4multirange(coalesce(release_days(rel), '(,)'::int4range)));
  -- the leaves within reach of ground on no leaf, nearest first: where some are of a country a source names, under
  -- the release's own point of view, only those (the Pelješac Bridge is Croatia's, though Neum is nearly as near);
  -- two leaves of one country stay two (the Danjiang Bridge, between New Taipei and the Taipei GADM draws downriver)
  TRUNCATE pp_near;
  -- strip: a position on a piece of one edition D078 gave (contested_by), where the leaves on either side are
  -- as near as each other, so a pin there is placed by no leaf and asked as a strait
  INSERT INTO pp_near (place_id, days, cause, region_id, dist, k, strip)
    SELECT gr.place_id, gr.days, gr.cause, nb.region_id, nb.dist, nb.k,
           EXISTS (SELECT 1 FROM brick_pieces bp JOIN canon_region_bricks crb ON crb.release_id = rel AND crb.brick_id = bp.brick_id
                    WHERE bp.geom && gr.g AND ST_Intersects(bp.geom, gr.g) AND crb.contested_by IS NOT NULL)
      FROM pp_ground gr
     CROSS JOIN LATERAL (
       SELECT f.region_id, f.dist, row_number() OVER (ORDER BY f.dist, f.region_id) AS k
         FROM (SELECT h.region_id, h.dist, x.fits, bool_or(x.fits) OVER () AS any_fits
                 FROM held_within_reach(gr.g, rel) h
                CROSS JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM pp_cty c JOIN region_countries(rel, h.region_id, own, rday) rc ON rc.country_id = c.country_id
                                                    WHERE c.place_id = gr.place_id) AS fits) x) f
        WHERE f.fits OR NOT f.any_fits
        ORDER BY f.dist, f.region_id LIMIT 2) nb
     WHERE CASE WHEN gr.cause = 'outline'
                -- an outline is on no leaf when no leaf holds ground_share_min() of it (a reef off a coast)
                THEN NOT EXISTS (SELECT 1 FROM place_canon pc WHERE pc.place_id = gr.place_id AND pc.release_id = rel AND pc.cause = 'outline')
                ELSE NOT EXISTS (SELECT 1 FROM brick_pieces bp JOIN canon_region_bricks crb ON crb.release_id = rel AND crb.brick_id = bp.brick_id
                                  WHERE bp.geom && gr.g AND ST_Intersects(bp.geom, gr.g) AND (crb.contested_by IS NULL OR gr.cause <> 'point')) END;
END $$;

-- The canon regions an ask offers a curator, in one order on every load of the same release: by the canon's external id
-- compared byte by byte (COLLATE "C", as D078's tie is), never by the ids the regions took, which two loads of one
-- edition number differently (the Johor-Singapore Causeway's two shores, offered alike on the edition as published and
-- cleaned). Each region once; NULL stays NULL.
CREATE OR REPLACE FUNCTION canon_region_order(p_regions int[]) RETURNS int[]
LANGUAGE sql STABLE SET plan_cache_mode = force_custom_plan AS $$
  SELECT CASE WHEN p_regions IS NOT NULL
              THEN ARRAY(SELECT cr.id FROM canon_regions cr WHERE cr.id = ANY (p_regions) ORDER BY cr.external_id COLLATE "C") END
$$;

-- place_places()'s step 2, the nearest leaf of ground on no leaf, as place_places_reach() leaves them; two leaves
-- nearly as near, or a piece of one edition D078 gave, asked as a strait.
CREATE OR REPLACE FUNCTION place_places_nearest(rel smallint) RETURNS void
LANGUAGE plpgsql SET plan_cache_mode = force_custom_plan AS $$
BEGIN
  PERFORM plpgsql_check_pragma('table: pp_named(LIKE pp_named_row)', 'table: pp_near(LIKE pp_near_row)');
  INSERT INTO place_canon (place_id, release_id, region_id, cause, days)
  SELECT a.place_id, rel, a.region_id, 'nearest', range_agg(u)
    FROM pp_near a CROSS JOIN LATERAL unnest(a.days) u
   WHERE a.k = 1
     AND NOT EXISTS (SELECT 1 FROM pp_near b WHERE b.place_id = a.place_id AND b.k = 2 AND b.days = a.days
                        AND (b.dist < strait_ratio() * a.dist OR a.strip))
   GROUP BY 1, 2, 3
  ON CONFLICT DO NOTHING;
  -- two leaves nearly as near are two counted regions, so the pin is asked: one leaf's two shores are one candidate
  INSERT INTO placement_asks (place_id, release_id, ask, reason, offered)
  SELECT a.place_id, rel, 'unplaced', 'strait', canon_region_order(array_agg(DISTINCT x.region_id))
    FROM pp_near a JOIN pp_near x ON x.place_id = a.place_id AND x.days = a.days
   WHERE a.k = 1 AND EXISTS (SELECT 1 FROM pp_near b WHERE b.place_id = a.place_id AND b.k = 2 AND b.days = a.days
                               AND (b.dist < strait_ratio() * a.dist OR a.strip))
     AND NOT EXISTS (SELECT 1 FROM pp_named nm WHERE nm.place_id = a.place_id AND nm.field = 'placed_in')
   GROUP BY a.place_id
  ON CONFLICT DO NOTHING;
END $$;

-- place_places()'s step 3, in a release: placed_in and held_in, where the ground places nothing in the release: on a
-- canon region, carried by key_canon() or asked; on a view's region, in the smallest canon region holding all of its
-- ground.
CREATE OR REPLACE FUNCTION place_places_placements(rel smallint) RETURNS void
LANGUAGE plpgsql SET plan_cache_mode = force_custom_plan AS $$
BEGIN
  PERFORM plpgsql_check_pragma('table: pp_named(LIKE pp_named_row)');
  UPDATE pp_named nm SET in_force = nm.field IN ('placed_in', 'held_in')
     AND NOT EXISTS (SELECT 1 FROM place_canon g WHERE g.place_id = nm.place_id AND g.release_id = rel
                        AND g.by_ground AND g.cause <> 'part');
  INSERT INTO place_canon (place_id, release_id, region_id, cause, days)
  SELECT nm.place_id, rel, c.region_id, CASE WHEN nm.field = 'held_in' THEN 'held' WHEN nm.curator THEN 'curator' ELSE 'source' END, range_agg(u)
    FROM pp_named nm CROSS JOIN LATERAL key_canon(nm.canon_region_id, rel) c
   CROSS JOIN LATERAL unnest(nm.days) u
   WHERE nm.in_force AND nm.canon_region_id IS NOT NULL AND c.carried
   GROUP BY 1, 2, 3, 4
  ON CONFLICT DO NOTHING;
  INSERT INTO placement_asks (place_id, release_id, ask, reason, region_id, offered)
  SELECT nm.place_id, rel, 'placement', CASE WHEN bool_or(c.replaced) THEN 'replaced' ELSE 'split' END,
         min(nm.canon_region_id), canon_region_order(array_agg(DISTINCT c.region_id))
    FROM pp_named nm CROSS JOIN LATERAL key_canon(nm.canon_region_id, rel) c
   WHERE nm.in_force AND nm.canon_region_id IS NOT NULL AND NOT c.carried
   GROUP BY nm.place_id
  ON CONFLICT DO NOTHING;
  PERFORM place_places_view_named(rel);
END $$;

-- place_places_placements()'s placements on a view's region: in force on a region no drawing alone holds, the one
-- canon leaf the region holds, else its one Stage 1 region, in the release the view was derived against.
CREATE OR REPLACE FUNCTION place_places_view_named(rel smallint) RETURNS void
LANGUAGE plpgsql SET plan_cache_mode = force_custom_plan AS $$
BEGIN
  PERFORM plpgsql_check_pragma('table: pp_named(LIKE pp_named_row)');
  INSERT INTO place_canon (place_id, release_id, region_id, cause, days)
  SELECT nm.place_id, rel, cv.region_id, CASE WHEN nm.field = 'held_in' THEN 'held' WHEN nm.curator THEN 'curator' ELSE 'source' END, range_agg(u)
    FROM pp_named nm JOIN regions vr ON vr.id = nm.view_region_id AND NOT region_drawn(vr.id)
   CROSS JOIN LATERAL (
     SELECT CASE WHEN count(DISTINCT rc.canon_region_id) = 1 THEN min(rc.canon_region_id)
                 WHEN count(DISTINCT coalesce(crr.parent_region_id, rc.canon_region_id)) = 1 THEN min(coalesce(crr.parent_region_id, rc.canon_region_id)) END AS region_id
       FROM region_canon rc JOIN canon_region_releases crr ON crr.release_id = rel AND crr.region_id = rc.canon_region_id
      WHERE rc.region_id = vr.id AND (SELECT w.derived_release_id FROM world_views w WHERE w.id = vr.world_view_id) = rel) cv
   CROSS JOIN LATERAL unnest(nm.days) u
   WHERE nm.in_force AND cv.region_id IS NOT NULL
   GROUP BY 1, 2, 3, 4
  ON CONFLICT DO NOTHING;
END $$;

-- place_places()'s step 4, in a release: the countries a source names. A curator's placement stands over them on the
-- days it places the record: a canon region it carried, or a view's region its key still holds (ADR-0219 d7; a region
-- gone places nothing, so the source's country speaks again)
CREATE OR REPLACE FUNCTION place_places_countries(rel smallint, rday int, own smallint) RETURNS void
LANGUAGE plpgsql SET plan_cache_mode = force_custom_plan AS $$
BEGIN
  PERFORM plpgsql_check_pragma('table: pp_ground(LIKE pp_ground_row)', 'table: pp_named(LIKE pp_named_row)',
                               'table: pp_cty(LIKE pp_cty_row)', 'table: pp_near(LIKE pp_near_row)');
  UPDATE pp_cty c SET days = c.days - p.days
    FROM (SELECT x.place_id, range_agg(u) AS days
            FROM (SELECT pc.place_id, pc.days FROM place_canon pc
                   WHERE pc.place_id IN (SELECT o.place_id FROM pp_cty o) AND pc.release_id = rel AND pc.cause = 'curator'
                  UNION ALL
                  SELECT nm.place_id, nm.days FROM pp_named nm
                   WHERE nm.in_force AND nm.field = 'placed_in' AND nm.curator AND nm.view_region_id IS NOT NULL) x
           CROSS JOIN LATERAL unnest(x.days) u
           GROUP BY x.place_id) p
   WHERE p.place_id = c.place_id;
  DELETE FROM pp_cty c WHERE isempty(c.days);
  -- past reach, the nearest leaf of each named country, at any distance (Oil Rocks, in Azerbaijan's leaf on the
  -- Absheron coast and never Armenia's under any view)
  INSERT INTO place_canon (place_id, release_id, region_id, cause, days)
  SELECT c.place_id, rel, f.region_id, 'nearest', range_agg(u)
    FROM pp_cty c
   CROSS JOIN LATERAL (
     SELECT n.region_id FROM pp_ground gr
      CROSS JOIN LATERAL nearest_leaf(gr.g, rel, ARRAY(SELECT l.region_id FROM country_leaves(c.country_id, rel, own, rday) l)) n
      WHERE gr.place_id = c.place_id
      ORDER BY n.dist, n.region_id LIMIT 1) f
   CROSS JOIN LATERAL unnest(c.days) u
   WHERE c.has_leaves
     AND EXISTS (SELECT 1 FROM pp_ground gr WHERE gr.place_id = c.place_id)
     AND NOT EXISTS (SELECT 1 FROM place_canon g WHERE g.place_id = c.place_id AND g.release_id = rel)
     AND NOT EXISTS (SELECT 1 FROM pp_near a WHERE a.place_id = c.place_id)
   GROUP BY 1, 2, 3
  ON CONFLICT DO NOTHING;
  -- ground no leaf holds or reaches is asked, listed meanwhile or not: a pin 30 km out at sea may be an oil platform
  -- or a wrong coordinate (Oil Rocks; Khor Rori, a degree east of its ruins), so the curator is shown the leaves it is
  -- listed in, else the release's nearest, and how far the ground lies from them
  INSERT INTO placement_asks (place_id, release_id, ask, reason, offered, distance_m)
  SELECT o.place_id, rel, 'unplaced', 'beyond_reach', canon_region_order(o.offered),
         CASE WHEN cardinality(o.offered) > 0
              THEN (SELECT round(min(n.dist))::int FROM pp_ground gr CROSS JOIN LATERAL nearest_leaf(gr.g, rel, o.offered) n
                     WHERE gr.place_id = o.place_id) END
    FROM (SELECT g.place_id,
                 coalesce((SELECT array_agg(DISTINCT pc.region_id ORDER BY pc.region_id) FROM place_canon pc
                            WHERE pc.place_id = g.place_id AND pc.release_id = rel AND pc.cause = 'nearest'),
                          ARRAY(SELECT n.region_id FROM pp_ground gr CROSS JOIN LATERAL nearest_leaf(gr.g, rel) n
                                 WHERE gr.place_id = g.place_id ORDER BY n.dist, n.region_id LIMIT 1)) AS offered
            FROM (SELECT DISTINCT gr.place_id FROM pp_ground gr) g
           WHERE NOT EXISTS (SELECT 1 FROM place_canon pc WHERE pc.place_id = g.place_id AND pc.release_id = rel
                                AND pc.cause IN ('point', 'line', 'outline'))
             AND NOT EXISTS (SELECT 1 FROM pp_near a WHERE a.place_id = g.place_id)
             AND NOT EXISTS (SELECT 1 FROM pp_named nm WHERE nm.place_id = g.place_id AND nm.field = 'placed_in')) o
  ON CONFLICT DO NOTHING;
END $$;

-- place_places()'s step 4, the regions of the countries a source names: with no ground, each country's; placed by its
-- ground, whether its leaves hold the country (held), a joint inscription's other sides, and the ask where they hold
-- none.
CREATE OR REPLACE FUNCTION place_places_country_regions(rel smallint, rday int, own smallint) RETURNS void
LANGUAGE plpgsql SET plan_cache_mode = force_custom_plan AS $$
BEGIN
  PERFORM plpgsql_check_pragma('table: pp_ground(LIKE pp_ground_row)', 'table: pp_cty(LIKE pp_cty_row)');
  -- with no ground, the regions of each named country
  INSERT INTO place_canon (place_id, release_id, region_id, cause, days)
  SELECT c.place_id, rel, cl.region_id, 'source', range_agg(u)
    FROM pp_cty c
   CROSS JOIN LATERAL (
     -- the country's Stage 1 regions every leaf of which it holds, else its leaves
     SELECT coalesce(crr.parent_region_id, l.region_id) AS region_id
       FROM country_leaves(c.country_id, rel, own, rday) l
       JOIN canon_region_releases crr ON crr.release_id = rel AND crr.region_id = l.region_id
      WHERE crr.parent_region_id IS NULL
         OR NOT EXISTS (SELECT 1 FROM canon_region_releases sib WHERE sib.release_id = rel AND sib.parent_region_id = crr.parent_region_id
                           AND sib.region_id NOT IN (SELECT region_id FROM country_leaves(c.country_id, rel, own, rday)))
     UNION
     SELECT l.region_id
       FROM country_leaves(c.country_id, rel, own, rday) l
       JOIN canon_region_releases crr ON crr.release_id = rel AND crr.region_id = l.region_id
      WHERE crr.parent_region_id IS NOT NULL
        AND EXISTS (SELECT 1 FROM canon_region_releases sib WHERE sib.release_id = rel AND sib.parent_region_id = crr.parent_region_id
                       AND sib.region_id NOT IN (SELECT region_id FROM country_leaves(c.country_id, rel, own, rday)))) cl
   CROSS JOIN LATERAL unnest(c.days) u
   -- a record with a point, an outline or a line is placed by its ground only: a pin in a strait is
   -- asked, never spread over its country
   WHERE NOT EXISTS (SELECT 1 FROM pp_ground gr WHERE gr.place_id = c.place_id)
     AND NOT EXISTS (SELECT 1 FROM place_canon g WHERE g.place_id = c.place_id AND g.release_id = rel
                        AND g.by_ground AND g.cause <> 'part')
   GROUP BY 1, 2, 3
  ON CONFLICT DO NOTHING;
  -- held: the ground's leaves hold the named country under the release's own point of view
  UPDATE pp_cty c SET held = true
    FROM (SELECT DISTINCT pc.place_id, rc.country_id
            FROM place_canon pc CROSS JOIN LATERAL region_countries(rel, pc.region_id, own, rday) rc
           WHERE pc.place_id IN (SELECT o.place_id FROM pp_cty o) AND pc.release_id = rel
             AND pc.by_ground AND pc.cause <> 'part') h
   WHERE h.place_id = c.place_id AND h.country_id = c.country_id;
  -- a joint inscription: where the sources of a point-only place agree, the nearest leaf within reach of each other
  -- country they name is ground reached, so the place lists in each and a visit asks the side
  INSERT INTO place_canon (place_id, release_id, region_id, cause, days)
  SELECT c.place_id, rel, h.region_id, 'nearest', range_agg(u)
    FROM pp_cty c
   CROSS JOIN LATERAL (
     SELECT x.region_id FROM pp_ground gr CROSS JOIN LATERAL held_within_reach(gr.g, rel) x
      WHERE gr.place_id = c.place_id AND gr.cause = 'point' AND gr.point_only
        AND x.region_id IN (SELECT l.region_id FROM country_leaves(c.country_id, rel, own, rday) l)
      ORDER BY x.dist LIMIT 1) h
   CROSS JOIN LATERAL unnest(c.days) u
   WHERE NOT c.held AND NOT c.disagree
     AND EXISTS (SELECT 1 FROM pp_cty o WHERE o.place_id = c.place_id AND o.held)
   GROUP BY 1, 2, 3
  ON CONFLICT DO NOTHING;
  -- placed by its ground, it holds none of the countries named: asked
  INSERT INTO placement_asks (place_id, release_id, ask, reason, countries)
  SELECT c.place_id, rel, 'country', 'named', array_agg(DISTINCT c.country_id)
    FROM pp_cty c
   WHERE EXISTS (SELECT 1 FROM place_canon pc WHERE pc.place_id = c.place_id AND pc.release_id = rel AND pc.by_ground AND pc.cause <> 'part')
   GROUP BY c.place_id
  HAVING NOT bool_or(c.held)
  ON CONFLICT DO NOTHING;
END $$;

-- place_places()'s step 4, a point near a border, asked its side.
CREATE OR REPLACE FUNCTION place_places_border(rel smallint, rday int) RETURNS void
LANGUAGE plpgsql SET plan_cache_mode = force_custom_plan AS $$
BEGIN
  PERFORM plpgsql_check_pragma('table: pp_ground(LIKE pp_ground_row)', 'table: pp_named(LIKE pp_named_row)',
                               'table: pp_cty(LIKE pp_cty_row)');
  -- near a border: a point-only place whose sources name no country that speaks for the release or disagree (a joint
  -- inscription one source names on both banks agrees with itself), with no curator's countries, within
  -- near_border_m() of its record's doubt of a leaf whose countries differ from its own leaf's under some point of
  -- view; the curator is offered both sides. A curator's placed_in leaves it asked: the ground places the place, so the
  -- placement places nothing (step 3, #2580), and the chapel stays where its point lies
  INSERT INTO placement_asks (place_id, release_id, ask, reason, offered)
  SELECT x.place_id, rel, 'country', 'border', canon_region_order(array_agg(DISTINCT x.region_id) FILTER (WHERE x.region_id = x.home OR x.differs))
    FROM (
      SELECT gr.place_id, w.region_id, w.home,
             w.region_id <> w.home AND EXISTS (
               SELECT 1 FROM points_of_view v
                WHERE v.valid @> rday
                  AND ARRAY(SELECT rc.country_id FROM region_countries(rel, w.region_id, v.id, rday) rc ORDER BY 1)
                      IS DISTINCT FROM ARRAY(SELECT rc.country_id FROM region_countries(rel, w.home, v.id, rday) rc ORDER BY 1)) AS differs
        -- the reach, once a position (OFFSET 0), so a record's doubt is read only for a place the tests leave
        FROM (SELECT gr.place_id, gr.g, near_border_m(record_coordinate_approximate(gr.rec)) AS reach FROM pp_ground gr
               WHERE gr.cause = 'point' AND gr.point_only
                 AND NOT EXISTS (SELECT 1 FROM pp_named cu WHERE cu.place_id = gr.place_id AND cu.curator AND cu.field = 'country')
                 AND NOT EXISTS (SELECT 1 FROM pp_cty c WHERE c.place_id = gr.place_id AND NOT c.disagree)
              OFFSET 0) gr
       CROSS JOIN LATERAL (SELECT h.region_id, first_value(h.region_id) OVER (ORDER BY h.dist, h.region_id) AS home
                             FROM held_within_reach(gr.g, rel, gr.reach) h) w) x
   -- the home leaf is the place's own ground, looked up for each row (a join here was driven from the release's rows
   -- just written, which the statistics do not hold yet)
   WHERE (SELECT true FROM place_canon pc WHERE pc.place_id = x.place_id AND pc.release_id = rel AND pc.region_id = x.home
             AND pc.cause IN ('point', 'nearest') LIMIT 1)
   GROUP BY x.place_id
  HAVING bool_or(x.differs)
  ON CONFLICT DO NOTHING;
END $$;

-- place_places()'s step 5, in a release: unread ground: an arrival's proposed point (no read ground: fallback) and a
-- location a source proposes for a record a curator has read (a move waiting: scope where read ground does not put
-- it), in the leaf the point lies in, else the nearest within reach; never asked, and no reader reads it
-- (ADR-0197 d2)
CREATE OR REPLACE FUNCTION place_places_unread(ids int[], rel smallint) RETURNS void
LANGUAGE plpgsql SET plan_cache_mode = force_custom_plan AS $$
BEGIN
  INSERT INTO place_canon (place_id, release_id, region_id, cause, days, listing)
  SELECT u.place_id, rel, l.region_id, l.cause, '{(,)}',
         CASE WHEN EXISTS (SELECT 1 FROM place_canon o WHERE o.place_id = u.place_id AND o.release_id = rel AND o.listing = 'offered')
              THEN 'scope' ELSE 'fallback' END
    FROM (SELECT pp.id AS place_id, pp.proposed_location AS g FROM places pp
           WHERE pp.id = ANY (ids) AND pp.merged_into_id IS NULL AND NOT pp.is_class AND pp.location IS NULL AND pp.proposed_location IS NOT NULL
          UNION
          SELECT c.place_id, v.value_geom FROM claims c JOIN claim_versions v ON v.claim_id = c.id
            JOIN records r ON r.id = c.record_id AND r.status = 'accepted'
            JOIN places pp ON pp.id = c.place_id AND pp.merged_into_id IS NULL AND NOT pp.is_class
           WHERE c.place_id = ANY (ids) AND c.field = 'location' AND v.status = 'proposed' AND v.retracted_at IS NULL
             AND NOT v.dropped AND v.value_geom IS NOT NULL) u
   CROSS JOIN LATERAL leaf_or_nearest(u.g, rel) l
   WHERE NOT EXISTS (SELECT 1 FROM place_canon o WHERE o.place_id = u.place_id AND o.release_id = rel AND o.region_id = l.region_id)
  ON CONFLICT DO NOTHING;
END $$;

-- place_places()'s step 6, in a release: wholes. A serial whole none of whose leaves is offered is offered where its
-- record's point is (ADR-0207 d2: the Danube Limes while every component waits for a curator). Then each leaf's
-- region: offered where a leaf's offered row is; where only unread leaves are, scope when the whole is offered
-- elsewhere (Malta's Ċentrali, its seventh temple unread), else fallback
CREATE OR REPLACE FUNCTION place_places_wholes(wholes int[], rel smallint) RETURNS void
LANGUAGE plpgsql SET plan_cache_mode = force_custom_plan AS $$
BEGIN
  DELETE FROM place_canon pc USING places w
   WHERE pc.place_id = ANY (wholes) AND pc.release_id = rel AND w.id = pc.place_id
     AND (pc.cause = 'part' OR (w.is_serial AND pc.cause IN ('point', 'nearest')));
  INSERT INTO place_canon (place_id, release_id, region_id, cause, days)
  SELECT sh.place_id, rel, l.region_id, l.cause, range_agg(sh.shown_days)
    FROM shown_claims sh
    JOIN places w ON w.id = sh.place_id AND w.is_serial AND w.merged_into_id IS NULL
   CROSS JOIN LATERAL leaf_or_nearest(sh.value_geom, rel) l
   WHERE sh.place_id = ANY (wholes) AND sh.field = 'location'
     AND NOT EXISTS (SELECT 1 FROM whole_leaves wl JOIN place_canon pc ON pc.place_id = wl.leaf_id AND pc.release_id = rel
                      WHERE wl.whole_id = sh.place_id AND pc.listing = 'offered')
   GROUP BY 1, 2, 3, 4
  ON CONFLICT DO NOTHING;
  INSERT INTO place_canon (place_id, release_id, region_id, cause, days, listing)
  SELECT x.whole_id, rel, x.region_id, 'part', x.days,
         CASE WHEN x.offered THEN 'offered'
              WHEN bool_or(x.offered) OVER (PARTITION BY x.whole_id)
                OR EXISTS (SELECT 1 FROM place_canon o WHERE o.place_id = x.whole_id AND o.release_id = rel AND o.cause <> 'part' AND o.listing = 'offered')
              THEN 'scope' ELSE 'fallback' END
    FROM (SELECT wl.whole_id, pc.region_id, range_agg(u) AS days, bool_or(pc.listing = 'offered') AS offered
            FROM whole_leaves wl JOIN place_canon pc ON pc.place_id = wl.leaf_id AND pc.release_id = rel
           CROSS JOIN LATERAL unnest(pc.days * wl.leaf_days) u
           WHERE wl.whole_id = ANY (wholes)
           GROUP BY 1, 2) x;
END $$;
