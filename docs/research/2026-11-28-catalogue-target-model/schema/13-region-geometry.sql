-- =============================================================================================
-- 13. The substrate's, the canon's and the views' functions (ADR-0075, ADR-0219, ADR-0224, ADR-0225): the region
--     triggers kept from today (focus, area, tile version); bricks, a release's derivation and its checks, the mirror,
--     the readers of countries per point of view, and a view's derivation from external ids.
-- =============================================================================================

-- model.sql § 13, region geometry: the tree of a view's regions, a region's and a unit's focus and area, the
--   simplification rungs, the shapes a view and a base layer draw, and the tile version.

-- The measuring allowance of brick comparison (ADR-0224 d5, ADR-0225 d32), its one declaration: 0.5 %. A
-- tolerance that admits, never one that excludes (#2579): a brick a region holds in pieces counts as held when they
-- leave at most this share of it out (derive_view: a drawn Greater London missing a sliver of the London leaf holds
-- it whole); a drawn region reaches a leaf when this share of the leaf lies inside the drawing or of the drawing lies
-- on the leaf (derive_view). Never a place's ground: that is ground_share_min()'s.
CREATE OR REPLACE FUNCTION brick_allowance() RETURNS double precision
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT 0.005::double precision $$;

-- A region and every OPEN region under it, each once (a cycle in parent_region_id ends the walk): what
-- its bricks and its ground are read over (ADR-0219 d4). A closed region's own members stay its ground.
CREATE OR REPLACE FUNCTION region_subtree(region integer) RETURNS SETOF integer
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE sub (id) AS (
    SELECT r.id FROM regions r WHERE r.id = region
    UNION
    SELECT c.id FROM sub JOIN regions c ON c.parent_region_id = sub.id WHERE NOT c.ended)
  SELECT sub.id FROM sub
$$;

-- A region and every region above it, to its root, each once: where a statement on it lists (a dish placed in Tuscany
-- lists in Italy and in Europe) and where a hidden_in on it hides.
CREATE OR REPLACE FUNCTION region_up(region integer) RETURNS SETOF integer
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE up (id, parent) AS (
    SELECT r.id, r.parent_region_id FROM regions r WHERE r.id = region
    UNION
    SELECT g.id, g.parent_region_id FROM up JOIN regions g ON g.id = up.parent)
  SELECT up.id FROM up
$$;

-- Whether a region is drawn by hand: it or an open region under it holds a drawing alone (a member with a cut and no
-- canon region or unit). A placement on a drawn region lists in that view only (ADR-0225 d34).
CREATE OR REPLACE FUNCTION region_drawn(region integer) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM region_subtree(region) s(id) JOIN region_members m ON m.region_id = s.id
                  WHERE m.cut_key IS NOT NULL AND m.canon_external_id IS NULL AND m.provider_key IS NULL)
$$;

-- The open regions of every view whose ground holds a region's ground: every leaf it holds whole they hold
-- whole, and every brick it holds of a leaf in part they hold, hold its leaf whole, or hold but for brick_allowance()
-- of it by their own bricks on that leaf (ADR-0225 d32: a tolerance on every brick, never an exact match). A
-- placement on the Balkans of a view of historical regions lists in a Europe of the continents' view and in any region
-- holding the same countries; two views' Florida Keys, each a cut of Monroe County by its own drawing, a simplified
-- shoreline apart, are two sets of bricks on one ground and cover each other.
CREATE OR REPLACE FUNCTION regions_covering(region integer) RETURNS SETOF integer
LANGUAGE sql STABLE AS $$
  WITH sg AS (SELECT rc.canon_region_id, rc.whole FROM region_canon rc WHERE rc.region_id = region),
  cand AS (
    SELECT DISTINCT x.region_id FROM (SELECT * FROM sg ORDER BY sg.whole DESC, sg.canon_region_id LIMIT 1) f
      JOIN region_canon x ON x.canon_region_id = f.canon_region_id
     WHERE x.region_id <> region)
  SELECT c.region_id FROM cand c JOIN regions g ON g.id = c.region_id AND NOT g.ended
   WHERE NOT EXISTS (SELECT 1 FROM sg WHERE sg.whole
                        AND NOT EXISTS (SELECT 1 FROM region_canon x WHERE x.region_id = c.region_id
                                           AND x.canon_region_id = sg.canon_region_id AND x.whole))
     AND NOT EXISTS (SELECT 1 FROM region_bricks b JOIN bricks bb ON bb.id = b.brick_id WHERE b.region_id = region
                        AND NOT EXISTS (SELECT 1 FROM region_bricks xb WHERE xb.region_id = c.region_id AND xb.brick_id = b.brick_id)
                        AND NOT EXISTS (SELECT 1 FROM region_canon x WHERE x.region_id = c.region_id AND x.canon_region_id = b.canon_region_id AND x.whole)
                        AND coalesce((SELECT geo_area_km2(ST_Multi(ST_CollectionExtract(ST_Intersection(bb.geom, ST_UnaryUnion(ST_Collect(xg.geom))), 3)))
                                        FROM region_bricks xb JOIN bricks xg ON xg.id = xb.brick_id
                                       WHERE xb.region_id = c.region_id AND xb.canon_region_id = b.canon_region_id AND xg.geom && bb.geom), 0)
                            < (1 - brick_allowance()) * bb.area_km2)
$$;


-- A division's area, anchor_point and focus_bbox, from its outline and by nothing else: geom_area_km2 is the brick's
-- weight in every comparison (Bamako 244 km2, 0.02 % of Mali); the frame is geometry_focus()'s (#674).
CREATE OR REPLACE FUNCTION update_division_focus_data()
RETURNS TRIGGER AS $$
DECLARE
  f record;
BEGIN
  -- NULL with no outline, 0 for an empty one: administrative_divisions_area_with_geom holds either way.
  NEW.geom_area_km2 := geo_area_km2(NEW.geom);
  NEW.updated_at := now();
  IF NEW.geom IS NULL THEN
    NEW.anchor_point := NULL;
    NEW.focus_bbox := NULL;
    RETURN NEW;
  END IF;

  SELECT * INTO f FROM geometry_focus(NEW.geom);
  NEW.focus_bbox := ARRAY[f.west, f.south, f.east, f.north];
  NEW.anchor_point := ST_SetSRID(ST_MakePoint(f.center_lng, f.center_lat), 4326);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_division_focus_data ON administrative_divisions;
CREATE TRIGGER trigger_division_focus_data
  BEFORE INSERT OR UPDATE OF geom ON administrative_divisions
  FOR EACH ROW
  EXECUTE FUNCTION update_division_focus_data();


-- A region is a leaf while no OPEN region names it as parent: closing Artsakh under Azerbaijan leaves
-- Azerbaijan a leaf (ADR-0219 d6). Recomputed on both parents a move or a closing touches.
CREATE OR REPLACE FUNCTION update_is_leaf() RETURNS trigger AS $$
DECLARE
  parent integer;
BEGIN
  FOREACH parent IN ARRAY ARRAY[
      CASE WHEN TG_OP <> 'INSERT' THEN OLD.parent_region_id END,
      CASE WHEN TG_OP <> 'DELETE' THEN NEW.parent_region_id END] LOOP
    CONTINUE WHEN parent IS NULL;
    UPDATE regions p
       SET is_leaf = open_children.none_open
      FROM (SELECT NOT EXISTS (SELECT 1 FROM regions c
                                WHERE c.parent_region_id = parent AND NOT c.ended) AS none_open) open_children
     WHERE p.id = parent
       AND p.is_leaf IS DISTINCT FROM open_children.none_open;
  END LOOP;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_update_is_leaf ON regions;
CREATE TRIGGER trg_update_is_leaf
  AFTER INSERT OR UPDATE OF parent_region_id, valid_until OR DELETE ON regions
  FOR EACH ROW EXECUTE FUNCTION update_is_leaf();


-- Whether a shape is drawn by its hull: a small archipelago (Bermuda), a sparse one (Fiji), a lone islet no
-- neighbour of its layer touches (Nauru). Sparsity is measured in shifted longitudes for a shape across the antimeridian,
-- so Fiji is sparse and Chukotka, a landmass, is not. The canon's shapes (build_canon_shapes()) and the views' regions ask it.
CREATE OR REPLACE FUNCTION shape_wants_hull(p_geom geometry, p_touches_neighbour boolean) RETURNS boolean AS $$
    SELECT CASE
        WHEN p_geom IS NULL OR ST_IsEmpty(p_geom) THEN false
        -- (a) Small multi-part: island groups (Bermuda, Saint-Barthélemy)
        WHEN ST_NumGeometries(p_geom) >= 2
             AND ST_Area(p_geom::geography) / 1e6 < 5000 THEN true
        -- (b) Many-part with high sparsity: large archipelagos (Fiji, Indonesia)
        WHEN ST_NumGeometries(p_geom) >= 10
             AND (SELECT ST_Area(s.g) / NULLIF(ST_Area(ST_ConvexHull(s.g)), 0)
                    FROM (SELECT CASE WHEN f.west > f.east THEN ST_ShiftLongitude(p_geom) ELSE p_geom END AS g
                            FROM geometry_focus(p_geom) f) s) < 0.1
             THEN true
        -- (c) Single small isolated: tiny island not touching a neighbour
        WHEN ST_Area(p_geom::geography) / 1e6 < 100 AND NOT p_touches_neighbour THEN true
        ELSE false
    END;
$$ LANGUAGE SQL IMMUTABLE;

-- A region's area goes with the outline it measures, cleared with it (#763); uses_hull is detected on insert only.
CREATE OR REPLACE FUNCTION update_region_metadata()
RETURNS TRIGGER AS $$
BEGIN
    -- a cleared outline keeps the area of the last one, stale as the shape kept with it is (draw_region_sets(),
    -- view_regions_lacking_ground() names the region), so a map that still draws the region still shows its area;
    -- the next outline writes it again
    IF NEW.geom IS NULL THEN
        RETURN NEW;
    END IF;

    -- NOTE: anchor_point is computed by update_region_focus_data() which handles
    -- antimeridian-crossing and full-globe regions correctly. Do NOT set it here.
    -- geo_area_km2() answers 0 for an empty outline and never NULL, so the area pair holds.
    NEW.geom_area_km2 := geo_area_km2(NEW.geom);

    -- Auto-detect uses_hull ONLY on INSERT (new region).
    -- On UPDATE, always preserve the existing value: a derivation clears geom to
    -- NULL (derive_view_outlines()) before the computation writes it again, so
    -- NULL→non-NULL on UPDATE is NOT a "first time" scenario. The user may have manually set uses_hull=false.
    -- shape_wants_hull(), a region's neighbours being its OPEN siblings.
    IF TG_OP = 'INSERT' THEN
        NEW.uses_hull := shape_wants_hull(NEW.geom, EXISTS (
            SELECT 1 FROM regions r2
             WHERE r2.parent_region_id = NEW.parent_region_id AND r2.id <> NEW.id AND NOT r2.ended
               AND r2.geom IS NOT NULL AND ST_Intersects(r2.geom, NEW.geom)));
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_region_metadata ON regions;
CREATE TRIGGER trigger_region_metadata
    BEFORE INSERT OR UPDATE OF geom ON regions
    FOR EACH ROW
    EXECUTE FUNCTION update_region_metadata();


-- The smallest longitude window round a region's OPEN children's boxes, as an arc on the circle (Oceania, #673).
CREATE OR REPLACE FUNCTION children_focus_arc(
  p_region_id integer,
  OUT west double precision,
  OUT south double precision,
  OUT east double precision,
  OUT north double precision,
  OUT center_lng double precision,
  OUT center_lat double precision,
  OUT covers_globe boolean
)
LANGUAGE plpgsql STABLE
AS $$
DECLARE
  gap_width double precision;
  gap_end double precision;   -- where the widest gap ends: the window starts here, in [0, 360)
  arc_width double precision;
BEGIN
  SELECT
    MIN(c.focus_bbox[2]),
    MAX(c.focus_bbox[4])
  INTO south, north
  FROM regions c
  WHERE c.parent_region_id = p_region_id
    AND c.focus_bbox IS NOT NULL
    AND NOT c.ended;

  IF south IS NULL THEN
    RETURN;  -- no children with focus data: every OUT stays NULL
  END IF;

  WITH raw AS (
    SELECT
      CASE WHEN c.focus_bbox[1] < 0 THEN c.focus_bbox[1] + 360 ELSE c.focus_bbox[1] END AS s,
      CASE WHEN c.focus_bbox[1] > c.focus_bbox[3]
           THEN c.focus_bbox[3] + 360 - c.focus_bbox[1]
           ELSE c.focus_bbox[3] - c.focus_bbox[1] END AS span
    FROM regions c
    WHERE c.parent_region_id = p_region_id
      AND c.focus_bbox IS NOT NULL
    AND NOT c.ended
  ),
  intervals AS (
    SELECT s, span FROM raw
    UNION ALL
    -- An interval running past 360 comes back round as [0, e - 360]: a
    -- Greenwich-crossing child starts near 355 and covers the first degrees
    -- of the circle too. Without this row the sweep, which only looks back,
    -- would read a gap there that the child fills.
    SELECT 0, s + span - 360 FROM raw WHERE s + span > 360
  ),
  reached AS (
    SELECT s, s + span AS e,
           MAX(s + span) OVER (ORDER BY s ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS reach_before
    FROM intervals
  ),
  gaps AS (
    SELECT s - reach_before AS width, s AS ends_at FROM reached WHERE reach_before IS NOT NULL
    UNION ALL
    SELECT (MIN(s) + 360) - MAX(e), MIN(s) FROM reached
  )
  SELECT width, ends_at INTO gap_width, gap_end
  FROM gaps
  ORDER BY width DESC
  LIMIT 1;

  -- The arc contains every child, so a child whose own box is global makes
  -- the arc global by construction -- no term of its own is needed for it.
  arc_width := 360 - GREATEST(gap_width, 0);
  covers_globe := gap_width <= 0 OR arc_width > near_global_deg();
  IF covers_globe THEN
    RETURN;  -- no window: the caller keeps geometry_focus()'s answer, latitudes included
  END IF;

  -- Back into [-180, 180]: the arc's end may sit past 360 -- France's western
  -- edge at 354.9 plus a 195-degree window reaches 550 -- so one subtraction
  -- is not enough; wrap by however many turns it takes. The two edges close
  -- the range at opposite ends on purpose. A window that starts on the
  -- antimeridian stores west = -180 and one that ends on it stores east = 180;
  -- either edge landing on the other side of the line would put west > east
  -- and read as a crossing for a box that only touches it.
  west := gap_end - 360 * floor((gap_end + 180) / 360);
  east := (gap_end + arc_width) - 360 * ceil((gap_end + arc_width - 180) / 360);
  center_lng := (gap_end + arc_width / 2) - 360 * ceil((gap_end + arc_width / 2 - 180) / 360);
  center_lat := (south + north) / 2;
END;
$$;

-- anchor_point and focus_bbox from geometry_focus(); a near-global parent takes its children's window (#674).
CREATE OR REPLACE FUNCTION update_region_focus_data()
RETURNS TRIGGER AS $$
DECLARE
  f record;                 -- geometry_focus() of it
  ch record;                -- children_focus_arc() of NEW.id, for a near-global parent
  -- Final values
  final_west double precision;
  final_east double precision;
  min_lat double precision;
  max_lat double precision;
  center_lng double precision;
  center_lat double precision;
BEGIN
  -- a cleared outline keeps the frame of the last one, with the shape kept until the region's set is drawn again
  -- (draw_region_sets()): a visitor who picks the region meanwhile is flown to it; the next outline frames it anew
  IF NEW.geom IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT * INTO f FROM geometry_focus(NEW.geom);
  final_west := f.west;
  final_east := f.east;
  min_lat := f.south;
  max_lat := f.north;
  center_lng := f.center_lng;
  center_lat := f.center_lat;

  IF f.near_global THEN
    -- Near-full-globe span in [-180,180]: either the geometry reaches both
    -- sides of the antimeridian, or it really does wrap the world.
    -- geometry_focus() has told them apart already -- but children have a
    -- tighter answer first, which they do for a parent whose own union is
    -- coarser than the boxes underneath it (Oceania). children_focus_arc()
    -- finds the window round them as an arc on the circle, and says
    -- covers_globe where no window would be a frame: a child whose own box is
    -- global, or children that between them leave no gap. That is how
    -- Antarctica's continent row once claimed a 347-degree window with a
    -- 13-degree gap over Queen Maud Land, and how a parent with Russia and
    -- France beneath it came out ending at France's western edge (#673).
    SELECT * INTO ch FROM children_focus_arc(NEW.id);

    IF ch.west IS NOT NULL AND NOT ch.covers_globe THEN
      -- Use the children's window
      final_west := ch.west;
      final_east := ch.east;
      center_lng := ch.center_lng;
      center_lat := ch.center_lat;
      min_lat := ch.south;
      max_lat := ch.north;
    END IF;
    -- Otherwise geometry_focus() already answered: a compact crossing window
    -- (the Far Eastern Federal District, Fiji, Russia) or, wide either way,
    -- the global box.
  END IF;

  -- Store bbox as [west, south, east, north]
  NEW.focus_bbox := ARRAY[final_west, min_lat, final_east, max_lat];
  NEW.anchor_point := ST_SetSRID(ST_MakePoint(center_lng, center_lat), 4326);

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_update_region_focus_data ON regions;
CREATE TRIGGER trigger_update_region_focus_data
  BEFORE INSERT OR UPDATE OF geom ON regions
  FOR EACH ROW
  EXECUTE FUNCTION update_region_focus_data();



-- Drops the parts of a MultiPolygon no reader can see at a zoom, keeping the largest (Aland never vanishes; ADR-0031).
CREATE OR REPLACE FUNCTION drop_small_parts(
    geom geometry,
    min_part_area double precision
) RETURNS geometry AS $$
    SELECT CASE WHEN $1 IS NULL THEN NULL ELSE (
        SELECT validate_multipolygon(ST_Collect(part.geom))
        FROM (
            SELECT d.geom AS geom,
                   ST_Area(d.geom) AS part_area,
                   row_number() OVER (ORDER BY ST_Area(d.geom) DESC) AS size_rank
            FROM ST_Dump($1) d
        ) part
        WHERE part.size_rank = 1 OR part.part_area >= $2
    ) END;
$$ LANGUAGE sql IMMUTABLE PARALLEL SAFE;

-- An outline in Web Mercator, cut at the latitudes it draws (85.06 degrees: Antarctica's pole has no point there); only
-- an outline that reaches past them pays for the cut.
CREATE OR REPLACE FUNCTION mercator(g geometry) RETURNS geometry
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT validate_multipolygon(ST_Transform(
           CASE WHEN ST_YMin(g) >= -85.06 AND ST_YMax(g) <= 85.06 THEN g
                ELSE ST_Intersection(g, ST_MakeEnvelope(-180, -85.06, 180, 85.06, 4326)) END, 3857))
$$;

-- The vertex budget of a window: the most of a layer one statement of a coverage operation holds, in vertices, so every
-- writer of shapes fits the record slot (5 GB, 6 cpus) whatever its set. sibling_rungs() simplifies a set in longitude
-- bands of at most this many vertices, and the writers' batches stop once they have drawn it.
CREATE OR REPLACE FUNCTION window_vertices() RETURNS bigint
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT 4000000::bigint $$;

-- sibling_rungs()'s work tables' row types (plpgsql_check_pragma(), § 0), and the row its cursor fetches. A DO block, because CREATE TYPE has no IF NOT EXISTS.
DO $$ BEGIN
    IF to_regtype('rungs_row') IS NULL THEN
        CREATE TYPE rungs_row AS (id bigint, rung smallint, g geometry);
    END IF;
    IF to_regtype('rung_pieces_row') IS NULL THEN
        CREATE TYPE rung_pieces_row AS (id bigint, g geometry);
    END IF;
    IF to_regtype('rung_source_row') IS NULL THEN
        CREATE TYPE rung_source_row AS (id bigint, g geometry);
    END IF;
END $$;

-- The one shape builder (ADR-0031, ADR-0036): the rungs of a set of sibling outlines in 3857, simplified together
-- as one coverage (ST_CoverageSimplify, which keeps every ring its source has), so two neighbours share every simplified
-- border (Spain and Portugal: no sliver, no overlap, where simplifying each alone leaves both). The fine rung (zoom
-- 9-10, 100 m) comes from the outline, the medium (zoom 5-8, 1 km) from the fine one, so the outline is simplified once;
-- the coarse (zoom 3-4, 10 km) and overview (zoom 0-2, 50 km) rungs from the medium one,
-- the parts below their own scale dropped first and the largest kept (Aland never vanishes): dropping a speck opens no
-- gap along a shared border. A rung that comes out empty is the next finer one, so every shape draws at every zoom. A set
-- over the vertex budget (window_vertices(): the continents of a view, a provider's countries) is simplified in longitude
-- bands of at most that many vertices: each band's pieces with a frame over the rest of the world, so the cut is an inner
-- edge each band keeps where it lies, and a shape's pieces join exactly; the cuts fall on whole metres and the pieces and
-- frames are snapped to one millimetre grid, so two neighbours cut at one point meet there. A band is never cut narrower
-- than a hundred times the rung's tolerance (10 km for the fine rung): a coastline that runs north-south (Norway's)
-- keeps its band over the budget rather than a simplification that cannot reach past the cut. A shape drawn by its hull
-- is in its set by its outline, which the islands layers draw. The set is a cursor of (id, g: the outline in 3857), read row by row into the session's work tables, so
-- no statement holds more of it than a band; each call and pass empties them with TRUNCATE, since its callers draw set
-- after set in one transaction (draw_divisions(), region_rungs() drawing each region alone) and rows a DELETE left would
-- be scanned by every later set of it; every writer of shapes draws through it, and nothing else simplifies a
-- drawn outline.
CREATE OR REPLACE FUNCTION sibling_rungs(src refcursor, budget bigint DEFAULT window_vertices())
RETURNS TABLE (id bigint, geom geometry, fine geometry, medium geometry, coarse geometry, overview geometry)
LANGUAGE plpgsql AS $$
#variable_conflict use_column
DECLARE
  cur refcursor := src;
  r rung_source_row;
  pass record;
BEGIN
  -- the outline is rung 0, the fine rung 1, the medium 2, the coarse 3, the overview 4; a pass's source less its small
  -- parts -rung
  IF NOT own_work_tables('rungs', 'rung_pieces') THEN
    CREATE TEMP TABLE rungs OF rungs_row (id WITH OPTIONS NOT NULL, rung WITH OPTIONS NOT NULL, g WITH OPTIONS NOT NULL) ON COMMIT DELETE ROWS;
    CREATE TEMP TABLE rung_pieces OF rung_pieces_row (id WITH OPTIONS NOT NULL, g WITH OPTIONS NOT NULL) ON COMMIT DELETE ROWS;
  END IF;
  PERFORM plpgsql_check_pragma('table: rungs(LIKE rungs_row)', 'table: rung_pieces(LIKE rung_pieces_row)');
  TRUNCATE rungs;
  LOOP
    FETCH cur INTO r;
    EXIT WHEN NOT FOUND;
    IF r.g IS NOT NULL AND NOT ST_IsEmpty(r.g) THEN
      INSERT INTO rungs (id, rung, g) VALUES (r.id, 0, r.g);
    END IF;
  END LOOP;
  FOR pass IN SELECT * FROM (VALUES (1::smallint, 0::smallint, 100::double precision, 0::double precision),
                                    (2::smallint, 1::smallint, 1000::double precision, 0::double precision),
                                    (3::smallint, 2::smallint, 10000::double precision, 10000.0 * 10000.0),
                                    (4::smallint, 2::smallint, 50000::double precision, 50000.0 * 50000.0)) v(rung, src, tol, small) LOOP
    PERFORM sibling_rungs_pass(pass.rung, pass.src, pass.tol, pass.small, budget);
  END LOOP;
  RETURN QUERY
  SELECT o.id, o.g, coalesce(f.g, o.g), coalesce(m.g, f.g, o.g), coalesce(c.g, m.g, f.g, o.g), coalesce(v.g, m.g, f.g, o.g)
    FROM rungs o LEFT JOIN rungs f ON f.id = o.id AND f.rung = 1 LEFT JOIN rungs m ON m.id = o.id AND m.rung = 2
    LEFT JOIN rungs c ON c.id = o.id AND c.rung = 3 LEFT JOIN rungs v ON v.id = o.id AND v.rung = 4
   WHERE o.rung = 0;
END $$;

-- One rung of sibling_rungs(): from the source rung, less its parts under the small area when one is given, simplified
-- at the tolerance as one coverage, in longitude bands when the source is over the budget (cut in two until a band is
-- within it or a hundred tolerances wide), each band's pieces unioned per shape into the rung.
CREATE OR REPLACE FUNCTION sibling_rungs_pass(p_rung smallint, p_src smallint, tol double precision, small double precision, budget bigint)
RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  s smallint := p_src;
  ext record;
  todo double precision[];
  a double precision;
  b double precision;
  n bigint;
BEGIN
  PERFORM plpgsql_check_pragma('table: rungs(LIKE rungs_row)', 'table: rung_pieces(LIKE rung_pieces_row)');
  IF small > 0 THEN
    s := -p_rung;
    INSERT INTO rungs (id, rung, g)
    SELECT x.id, s, x.g FROM (SELECT k.id, drop_small_parts(k.g, small) AS g FROM rungs k WHERE k.rung = p_src) x
     WHERE x.g IS NOT NULL;
  END IF;
  SELECT floor(min(ST_XMin(k.g))) AS x0, ceil(max(ST_XMax(k.g))) AS x1, sum(ST_NPoints(k.g)) AS n INTO ext FROM rungs k WHERE k.rung = s;
  IF ext.n IS NULL THEN
    RETURN;
  END IF;
  TRUNCATE rung_pieces;
  todo := ARRAY[ext.x0, ext.x1];
  WHILE cardinality(todo) > 0 LOOP
    a := todo[1];
    b := todo[2];
    todo := todo[3:];
    IF ext.n > budget THEN
      SELECT sum(ST_NPoints(ST_ClipByBox2D(k.g, ST_MakeEnvelope(a, -2.1e7, b, 2.1e7, 3857)))) INTO n
        FROM rungs k WHERE k.rung = s AND k.g && ST_MakeEnvelope(a, -2.1e7, b, 2.1e7, 3857);
      IF n > budget AND b - a >= 100 * tol THEN
        todo := ARRAY[a, round((a + b) / 2), round((a + b) / 2), b] || todo;
        CONTINUE;
      END IF;
    END IF;
    PERFORM sibling_rungs_band(s, tol, a, b, CASE WHEN ext.n > budget THEN ARRAY[ext.x0, ext.x1] END);
  END LOOP;
  INSERT INTO rungs (id, rung, g)
  SELECT p.id, p_rung, CASE WHEN count(*) = 1 THEN (array_agg(p.g))[1] ELSE validate_multipolygon(ST_UnaryUnion(ST_Collect(p.g))) END
    FROM rung_pieces p GROUP BY p.id;
  DELETE FROM rungs k WHERE k.rung = -p_rung;
END $$;

-- One band of a rung (sibling_rungs_pass()): the source rung's shapes between a and b simplified as one coverage. A band
-- of a banded set (span: the set's west and east edge) is each shape's piece in the band, with a frame over the rest of
-- the world on each inner side, noded at every vertex the pieces have on its edge (snapped to them, within half the grid), so the frame and
-- the pieces are one valid coverage: the cut is an edge the simplification keeps where it lies, and where the cut meets
-- a coast the corner is a node it keeps, so a shape's pieces join with no notch at the shore.
CREATE OR REPLACE FUNCTION sibling_rungs_band(s smallint, tol double precision, a double precision, b double precision, span double precision[])
RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM plpgsql_check_pragma('table: rungs(LIKE rungs_row)', 'table: rung_pieces(LIKE rung_pieces_row)');
  INSERT INTO rung_pieces (id, g)
  WITH p AS MATERIALIZED (
    SELECT k.id, CASE WHEN span IS NOT NULL
                      THEN validate_multipolygon(ST_SnapToGrid(ST_ClipByBox2D(k.g, ST_MakeEnvelope(a, -2.1e7, b, 2.1e7, 3857)), 0.001))
                      ELSE k.g END AS g
      FROM rungs k WHERE k.rung = s AND k.g && ST_MakeEnvelope(a, -2.1e7, b, 2.1e7, 3857))
  SELECT x.id, x.r FROM (
    SELECT c.id, validate_multipolygon(ST_SetSRID(ST_CoverageSimplify(c.g, tol) OVER (), 3857)) AS r
      FROM (SELECT p.id, p.g FROM p
            UNION ALL
            SELECT NULL, ST_Snap(ST_SnapToGrid(f.g, 0.001), (SELECT ST_Collect(p.g) FROM p), 0.0005)
              FROM (VALUES (a > span[1], ST_MakeEnvelope(-2.2e7, -2.1e7, a, 2.1e7, 3857)),
                           (b < span[2], ST_MakeEnvelope(b, -2.1e7, 2.2e7, 2.1e7, 3857))) f(inner_edge, g)
             WHERE f.inner_edge) c
     WHERE c.g IS NOT NULL) x
   WHERE x.id IS NOT NULL AND x.r IS NOT NULL;
END $$;

-- The base layer's parents' outlines where the provider publishes only its leaves' (GADM 4.1's layer gives a unit with
-- units below it no geometry): each is the union of its children's, from the deepest level up, so the base layer's
-- roots draw (tile_divisions) and a parent is framed on its own land. The children of a cleaned edition are one coverage,
-- so they are unioned as a region's ground parts are (ground_union(): one coverage, else an overlay). A call outlines the
-- parents whose children all have one, until it has read the vertex budget (window_vertices()), and answers how many it
-- wrote; the edition's loader calls it until it answers 0, each call its own transaction, before it draws the layer
-- (draw_divisions()). A parent the provider outlined itself keeps its own.
CREATE OR REPLACE FUNCTION outline_parent_units(provider smallint) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  par record;
  u geometry;
  spent bigint := 0::bigint;
  n int := 0;
BEGIN
  FOR par IN SELECT p.id FROM administrative_divisions p
              WHERE p.provider_id = provider AND p.geom IS NULL
                AND EXISTS (SELECT 1 FROM administrative_divisions c WHERE c.parent_id = p.id)
                AND NOT EXISTS (SELECT 1 FROM administrative_divisions c WHERE c.parent_id = p.id AND c.geom IS NULL)
              ORDER BY p.provider_level DESC, p.id LOOP
    u := validate_multipolygon(ground_union(ARRAY(SELECT c.geom FROM administrative_divisions c WHERE c.parent_id = par.id)));
    UPDATE administrative_divisions SET geom = u, geom_area_km2 = geo_area_km2(u) WHERE id = par.id;
    n := n + 1;
    spent := spent + ST_NPoints(u)::bigint;
    EXIT WHEN spent >= window_vertices();
  END LOOP;
  RETURN n;
END $$;

-- The base layer's shapes, one provider edition's: its root units and each unit's children as that provider publishes
-- them, one coverage per set (sibling_rungs()), so two neighbouring units share every simplified border. A unit changes
-- only by a load, so the edition's loader runs it after one, once its parents are outlined (outline_parent_units()), in
-- batches: a call draws, set by set, each set with a unit that has an outline and no shape, until it has drawn the vertex
-- budget (window_vertices()), and answers how many shapes it drew; the loader calls it until it answers 0, each call its
-- own transaction. A unit mercator() draws nothing of (wholly poleward of the latitudes a map draws) is drawn as an empty
-- shape, which no tile shows, so its set is done and the next call answers 0. Nothing else writes a unit's shape.
CREATE OR REPLACE FUNCTION draw_divisions(provider smallint) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  par record;
  cur refcursor;
  k int;
  v bigint;
  n int := 0;
  drawn bigint := 0::bigint;
BEGIN
  FOR par IN SELECT DISTINCT d.parent_id AS id FROM administrative_divisions d
              WHERE d.provider_id = provider AND d.geom IS NOT NULL
                AND NOT EXISTS (SELECT 1 FROM shapes s WHERE s.division_id = d.id) LOOP
    DELETE FROM shapes s USING administrative_divisions d
     WHERE s.division_id = d.id AND d.provider_id = provider AND (d.parent_id = par.id OR (par.id IS NULL AND d.parent_id IS NULL));
    OPEN cur FOR SELECT d.id::bigint AS id, mercator(d.geom) AS g FROM administrative_divisions d
                  WHERE d.provider_id = provider AND d.geom IS NOT NULL
                    AND (d.parent_id = par.id OR (par.id IS NULL AND d.parent_id IS NULL));
    WITH drawn AS MATERIALIZED (SELECT * FROM sibling_rungs(cur)),
    ins AS (
      INSERT INTO shapes (division_id, geom, fine, medium, coarse, overview)
      SELECT d.id, coalesce(b.geom, e.g), coalesce(b.fine, e.g), coalesce(b.medium, e.g), coalesce(b.coarse, e.g), coalesce(b.overview, e.g)
        FROM administrative_divisions d LEFT JOIN drawn b ON b.id = d.id
       CROSS JOIN (SELECT ST_SetSRID('MULTIPOLYGON EMPTY'::geometry, 3857)) e(g)
       WHERE d.provider_id = provider AND d.geom IS NOT NULL AND (d.parent_id = par.id OR (par.id IS NULL AND d.parent_id IS NULL))
      RETURNING ST_NPoints(geom) AS vertices)
    SELECT count(*)::int, coalesce(sum(vertices), 0::bigint) INTO k, v FROM ins;
    CLOSE cur;
    n := n + k;
    drawn := drawn + v;
    EXIT WHEN drawn >= window_vertices();
  END LOOP;
  RETURN n;
END $$;

-- Whether a set of open siblings (a view's roots when parent is NULL) still owes an outline: one of them has ground and
-- no outline yet, as while the geometry computation goes through it region by region (draw_region_sets()).
CREATE OR REPLACE FUNCTION region_set_owed(v integer, parent integer) RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
BEGIN
  RETURN EXISTS (SELECT 1 FROM regions g
                  WHERE g.world_view_id = v AND (g.parent_region_id = parent OR (parent IS NULL AND g.parent_region_id IS NULL))
                    AND g.geom IS NULL AND NOT g.ended AND region_has_ground(g.id));
END $$;

-- At the commit of a write that changes what a view's region draws (its outline, its hull's parameters or whether it is
-- drawn by one, its parent, its period), the region is named due with the set of OPEN siblings it is in, a view's roots
-- being one, once per region and transaction (region_sets_due, keyed by the transaction), and the drawing worker draws
-- it (draw_region_sets()); a closed region's shape goes at once, since it draws nothing, and the rest of its set keep the
-- borders they shared with it, which still meet. Nothing is drawn here: a save that moves a country into Asia commits
-- without drawing Asia's countries (ADR-0122).
CREATE OR REPLACE FUNCTION queue_region_set() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  r record;
BEGIN
  SELECT g.id, g.world_view_id AS v, g.parent_region_id AS p, g.ended AS gone INTO r
    FROM regions g WHERE g.id = NEW.id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF r.gone THEN
    DELETE FROM shapes WHERE region_id = r.id;
    RETURN NULL;
  END IF;
  INSERT INTO region_sets_due (world_view_id, parent_region_id, region_id) VALUES (r.v, r.p, r.id) ON CONFLICT DO NOTHING;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS regions_queue_set ON regions;
CREATE CONSTRAINT TRIGGER regions_queue_set
    AFTER INSERT OR UPDATE OF geom, hull_params, uses_hull, parent_region_id, valid_until ON regions
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW
    EXECUTE FUNCTION queue_region_set();

-- The shapes the regions ids of a view are drawn with, computed and written nowhere (ADR-0031, ADR-0036): through the
-- one shape builder (sibling_rungs()), as one coverage, so neighbours share every simplified border, or each alone
-- (alone). A region whose outline is the one canon leaf its ground is (region_canon_leaf(), the outline
-- region_ground_geom() took) takes that leaf's shape as its view's release drew it, rungs and all, never simplified
-- again: two such neighbours share every border, as the release's leaves do, and one beside a region drawn here is
-- apart from it by at most the rung's tolerance. A region drawn by its hull gets its hull from its outline and the
-- parameters it saved (shape_hull()), or the hull's failure. It reads and locks nothing an editor writes, so the
-- minutes a continent's set takes hold no save (draw_regions() writes what it answers).
CREATE OR REPLACE FUNCTION region_rungs(world_view int, ids int[], alone boolean)
RETURNS TABLE (id int, geom geometry, fine geometry, medium geometry, coarse geometry, overview geometry, hull geometry, hull_failure text)
LANGUAGE plpgsql AS $$
#variable_conflict use_column
DECLARE
  k int;
  cur refcursor;
  copied int[] := ARRAY(SELECT g.id FROM regions g JOIN world_views w ON w.id = g.world_view_id
                          JOIN shapes s ON s.release_id = w.derived_release_id AND s.canon_region_id = region_canon_leaf(g.id)
                         WHERE g.id = ANY (ids) AND g.world_view_id = region_rungs.world_view AND NOT g.ended AND g.geom = s.outline);
BEGIN
  RETURN QUERY
  SELECT g.id, s.geom, s.fine, s.medium, s.coarse, s.overview, h.hull, h.failure
    FROM regions g JOIN world_views w ON w.id = g.world_view_id
    JOIN shapes s ON s.release_id = w.derived_release_id AND s.canon_region_id = region_canon_leaf(g.id)
    LEFT JOIN LATERAL shape_hull(g.geom, g.hull_params) h ON g.uses_hull
   WHERE g.id = ANY (copied);
  -- the rest are drawn by the shape builder, a set at once or each alone
  FOREACH k IN ARRAY CASE WHEN alone THEN ARRAY(SELECT i FROM unnest(ids) i WHERE i <> ALL (copied)) ELSE ARRAY[0] END LOOP
    OPEN cur FOR SELECT g.id::bigint AS id, mercator(g.geom) AS g FROM regions g
                  WHERE (g.id = k OR (k = 0 AND g.id = ANY (ids) AND g.id <> ALL (copied)))
                    AND g.world_view_id = region_rungs.world_view AND g.geom IS NOT NULL AND NOT g.ended;
    RETURN QUERY SELECT b.id::int, b.geom, b.fine, b.medium, b.coarse, b.overview, h.hull, h.failure
                   FROM sibling_rungs(cur) b JOIN regions g ON g.id = b.id
                   LEFT JOIN LATERAL shape_hull(g.geom, g.hull_params) h ON g.uses_hull;
    CLOSE cur;
  END LOOP;
END $$;

-- The one writer of a view's drawings: the shapes region_rungs() computed for ids written over the old shapes of ids
-- and clear (a whole set's regions closed or with no outline any more), in one short step at the end of the drawing's
-- transaction. Before it writes it takes each region's key lock (FOR KEY SHARE, in id order) without waiting: a region
-- a save is deleting (a merge, a flattening) makes it write nothing and answer false, so the worker draws the set again
-- once the save commits, and the save never waits on its computation; a save that starts while it writes waits for that
-- step only, never for the minutes of the computation, and a rename, a move or an outline cleared takes no lock this one
-- blocks. A region closed by then gets no shape; one closed by a save that commits after it is drawn by no tile (the
-- tile functions read open regions only). Its commit bumps the view's tile version (bump_shape_tile_version()).
CREATE OR REPLACE FUNCTION draw_regions(world_view int, ids int[], alone boolean, clear int[] DEFAULT '{}') RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE
  every int[] := ARRAY(SELECT DISTINCT i FROM unnest(ids || clear) i ORDER BY i);
  r_id int[]; r_geom geometry[]; r_fine geometry[]; r_medium geometry[]; r_coarse geometry[]; r_overview geometry[];
  r_hull geometry[]; r_failure text[];
BEGIN
  SELECT array_agg(x.id), array_agg(x.geom), array_agg(x.fine), array_agg(x.medium), array_agg(x.coarse), array_agg(x.overview),
         array_agg(x.hull), array_agg(x.hull_failure)
    INTO r_id, r_geom, r_fine, r_medium, r_coarse, r_overview, r_hull, r_failure
    FROM region_rungs(world_view, ids, alone) x;
  BEGIN
    PERFORM 1 FROM regions g WHERE g.id = ANY (every) ORDER BY g.id FOR KEY SHARE NOWAIT;
  EXCEPTION WHEN lock_not_available THEN
    RETURN false;
  END;
  DELETE FROM shapes x WHERE x.region_id = ANY (every);
  INSERT INTO shapes (region_id, geom, fine, medium, coarse, overview, hull, hull_failure)
  SELECT d.id, d.geom, d.fine, d.medium, d.coarse, d.overview, d.hull, d.failure
    FROM unnest(r_id, r_geom, r_fine, r_medium, r_coarse, r_overview, r_hull, r_failure) d(id, geom, fine, medium, coarse, overview, hull, failure)
    JOIN regions g ON g.id = d.id AND NOT g.ended;
  RETURN true;
END $$;

-- The drawing worker's call (ADR-0122): takes the oldest name due (region_sets_due) of the view given, or of any view,
-- and the set it names. One drawing worker runs at a time, the computation, the drawing and a register change's
-- re-application one job after another in it (ADR-0122; the application's dump worker), so nothing here serves a second
-- one. A set none of whose open siblings with ground lacks its outline is drawn as one coverage (draw_regions()): Spain
-- redrawn is simplified with Portugal. While a sibling still owes its outline (one the geometry computation has not
-- reached, or one no one asked for), each region named in the set that has its outline is drawn alone instead, so a
-- country the computation outlined, or one whose hull's parameters changed, shows at once, and the set is drawn as one
-- when the outline that completes it names it again; a region the computation goes through region by region so has
-- each set drawn once, after its last outline. A region drawn alone, one of several parts (not one canon leaf, whose
-- shape is the leaf's), is apart from its neighbours' shapes by up to 4 px at zoom 8 and 2 px at zooms 2, 4 and 10
-- until the set is drawn as one, which is when the last sibling whose outline is owed has its outline computed: an
-- admin's action (ADR-0122 d4), so a set waits as long as no one asks for that sibling (Spain recomputed after a cut
-- while Portugal, its member added, is not, shows the seam on their border until Portugal is). A region over the vertex budget (window_vertices(): a continent) waits for
-- its set. Until it is drawn a region whose outline a derivation cleared keeps its last shape, so a public map shows the
-- outline it had, never a hole; a region with no outline and no ground has nothing to show, and its set's drawing
-- leaves it out. It deletes the names it read once the set is written, so a name a save writes while it draws stays for
-- the next call; a set a save is deleting a region of is left due (draw_regions() answers false) and the call answers 0,
-- so the worker looks again after its pause. The worker calls it, each call a transaction, until it answers 0; it
-- answers the number of sets it drew.
CREATE OR REPLACE FUNCTION draw_region_sets(world_view int DEFAULT NULL) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  s record;
  names bigint[];
  named int[];
  set_ids int[];
BEGIN
  SELECT q.world_view_id AS v, q.parent_region_id AS p INTO s FROM region_sets_due q
   WHERE draw_region_sets.world_view IS NULL OR q.world_view_id = draw_region_sets.world_view
   ORDER BY q.id LIMIT 1;
  IF NOT FOUND THEN
    RETURN 0;
  END IF;
  SELECT array_agg(d.id), array_agg(d.region_id) INTO names, named FROM region_sets_due d
   WHERE d.world_view_id = s.v AND d.parent_region_id IS NOT DISTINCT FROM s.p;
  set_ids := ARRAY(SELECT g.id FROM regions g
                    WHERE g.world_view_id = s.v AND (g.parent_region_id = s.p OR (s.p IS NULL AND g.parent_region_id IS NULL)));
  IF region_set_owed(s.v, s.p) THEN
    IF NOT draw_regions(s.v, ARRAY(SELECT g.id FROM regions g
                                    WHERE g.id = ANY (named) AND g.id = ANY (set_ids)
                                      AND g.geom IS NOT NULL AND NOT g.ended AND ST_NPoints(g.geom) <= window_vertices()), true) THEN
      RETURN 0;
    END IF;
  ELSIF NOT draw_regions(s.v, ARRAY(SELECT g.id FROM regions g WHERE g.id = ANY (set_ids) AND g.geom IS NOT NULL AND NOT g.ended),
                         false, set_ids) THEN
    RETURN 0;
  END IF;
  DELETE FROM region_sets_due d WHERE d.id = ANY (names);
  RETURN 1;
END $$;

-- The one writer of a view's tile_version (ADR-0075): bumped once a transaction however many of its regions and shapes
-- the transaction writes, so no tile of the old state is served as current. The transaction's bump is a row of
-- tile_bumps, keyed by the transaction, which the application's role cannot write; called at the commit by the
-- triggers below, of a region's write (bump_region_tile_version()) and of a shape's (bump_shape_tile_version()).
CREATE OR REPLACE FUNCTION bump_tile_version(world_view integer) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO tile_bumps (world_view_id) VALUES (world_view) ON CONFLICT DO NOTHING;
    IF FOUND THEN
        UPDATE world_views SET tile_version = COALESCE(tile_version, 0) + 1 WHERE id = world_view;
        -- under the view's row lock the bump just took, so two bumps of one view never wait on each other's deletes
        DELETE FROM tile_bumps b WHERE b.world_view_id = world_view AND b.txid < pg_snapshot_xmin(pg_current_snapshot());
    END IF;
END $$;

-- A write of a region that changes what a tile reads off it (closing it included; added, deleted, renamed, recoloured,
-- moved, hulled) bumps its view's tile version at the commit (bump_tile_version()).
CREATE OR REPLACE FUNCTION bump_region_tile_version()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
    world_view integer;
BEGIN
    FOREACH world_view IN ARRAY ARRAY[
        CASE WHEN TG_OP <> 'INSERT' THEN OLD.world_view_id END,
        CASE WHEN TG_OP <> 'DELETE' THEN NEW.world_view_id END
    ] LOOP
        CONTINUE WHEN world_view IS NULL;
        PERFORM bump_tile_version(world_view);
    END LOOP;
    RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_regions_tile_version_rows ON regions;
CREATE CONSTRAINT TRIGGER trg_regions_tile_version_rows
    AFTER INSERT OR DELETE ON regions
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW
    EXECUTE FUNCTION bump_region_tile_version();

-- A view region's shape drawn, redrawn or taken away bumps the region's view's tile version at the commit
-- (bump_tile_version()): what a tile draws is the shapes, so whoever writes one (the drawing worker, a closing) bumps
-- by this trigger and never by hand. A shape of the base layer or of a release belongs to no view; a shape a region's
-- deletion takes with it bumps nothing here, the region's own deletion does.
CREATE OR REPLACE FUNCTION bump_shape_tile_version()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    PERFORM bump_tile_version(g.world_view_id) FROM regions g
      WHERE g.id = CASE WHEN TG_OP = 'DELETE' THEN OLD.region_id ELSE NEW.region_id END;
    RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS shapes_tile_version_drawn ON shapes;
CREATE CONSTRAINT TRIGGER shapes_tile_version_drawn
    AFTER INSERT OR UPDATE ON shapes
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW
    WHEN (NEW.region_id IS NOT NULL)
    EXECUTE FUNCTION bump_shape_tile_version();

DROP TRIGGER IF EXISTS shapes_tile_version_gone ON shapes;
CREATE CONSTRAINT TRIGGER shapes_tile_version_gone
    AFTER DELETE ON shapes
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW
    WHEN (OLD.region_id IS NOT NULL)
    EXECUTE FUNCTION bump_shape_tile_version();

DROP TRIGGER IF EXISTS trg_regions_tile_version_attributes ON regions;
CREATE CONSTRAINT TRIGGER trg_regions_tile_version_attributes
    AFTER UPDATE OF name, color, parent_region_id, world_view_id, uses_hull, is_leaf, valid_until ON regions
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW
    WHEN (OLD.name IS DISTINCT FROM NEW.name
        OR OLD.color IS DISTINCT FROM NEW.color
        OR OLD.parent_region_id IS DISTINCT FROM NEW.parent_region_id
        OR OLD.world_view_id IS DISTINCT FROM NEW.world_view_id
        OR OLD.uses_hull IS DISTINCT FROM NEW.uses_hull
        OR OLD.is_leaf IS DISTINCT FROM NEW.is_leaf
        OR OLD.ended IS DISTINCT FROM NEW.ended)
    EXECUTE FUNCTION bump_region_tile_version();


-- A view becomes public only when every open region has ground and an outline (ADR-0224 d7, #2631); the
-- refusal names every failing region. The check reads what the last derivation holds, so a transaction that wrote the
-- view's regions or members and publishes it before its commit is refused until it settles them (settle_now()): a
-- publish is read on the ground the view will show, never on ground still to be derived. A trigger before the row's
-- write derives nothing, as the derivation writes this row's derived_release_id.
CREATE OR REPLACE FUNCTION guard_world_view_publish() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  failing integer[];
BEGIN
  IF NEW.is_public AND (TG_OP = 'INSERT' OR NOT OLD.is_public) THEN
    IF EXISTS (SELECT 1 FROM dirty_views dv WHERE dv.txid = pg_current_xact_id() AND dv.world_view_id = NEW.id) THEN
      RAISE EXCEPTION 'world view % cannot be public before its region writes are derived: settle_now() first', NEW.id
        USING ERRCODE = 'object_not_in_prerequisite_state';
    END IF;
    failing := ARRAY(SELECT view_regions_lacking_ground(NEW.id));
    IF cardinality(failing) > 0 THEN
      RAISE EXCEPTION 'world view % cannot be public: % open regions lack ground or an outline',
                      NEW.id, cardinality(failing)
        USING ERRCODE = 'check_violation',
              DETAIL = 'regions: ' || array_to_string(failing, ', ');
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_world_view_publish ON world_views;
CREATE TRIGGER guard_world_view_publish
  BEFORE INSERT OR UPDATE OF is_public ON world_views
  FOR EACH ROW EXECUTE FUNCTION guard_world_view_publish();
