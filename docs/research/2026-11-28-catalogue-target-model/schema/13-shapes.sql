-- model.sql § 13, the shapes of a release: a shape's hull and build_canon_shapes(), which draws every region of a
--   release.

-- A shape's hull, one rule for the canon's shapes and a view's regions (the hull editor previews it and saves only its
-- parameters): the concave hull of the outline's vertices (concavity as GEOS reads it: the longest edge kept, as a share
-- of the span from the triangulation's shortest edge to its longest; 1 is the convex hull), joined to the outline,
-- widened by bufferKm and simplified at simplifyTolerance degrees of arc (111.32 km a degree), on an azimuthal
-- equidistant plane centred on the shape, so a kilometre is one at 62 N (the Faroes) as at the equator. A shape at or
-- across the antimeridian (Fiji, Chukotka) is centred on it, and its hull is drawn back as its two halves. The
-- parameters are a region's saved ones over the defaults (hull_defaults()); the hull in 3857. A shape GEOS or PROJ
-- cannot hull is answered by its failure, never raised: the writers record it on the shape (shapes.hull_failure), which
-- draws its outline, and the rest of its set is drawn.
CREATE OR REPLACE FUNCTION shape_hull(g geometry, params jsonb DEFAULT NULL, OUT hull geometry, OUT failure text)
LANGUAGE plpgsql STABLE AS $$
DECLARE
  p jsonb := hull_defaults() || coalesce(params, '{}'::jsonb);
  tol double precision := (p ->> 'simplifyTolerance')::double precision * 111320;
  reach double precision := (p ->> 'bufferKm')::double precision * 1000;
  f record;
  across boolean;
  plane text;
  h geometry;
BEGIN
  IF g IS NULL OR ST_IsEmpty(g) THEN
    RETURN;
  END IF;
  SELECT * INTO f FROM geometry_focus(g);
  -- across: the shape or its widening reaches the antimeridian, at the shape's highest latitude
  across := f.west > f.east
            OR 180 - greatest(abs(f.west), abs(f.east))
               < reach_deg(reach + tol, greatest(abs(f.south), abs(f.north)));
  plane := format('+proj=aeqd +lat_0=%s +lon_0=%s +datum=WGS84 +units=m', f.center_lat, CASE WHEN across THEN 180 ELSE f.center_lng END);
  h := ST_MakeValid(ST_Simplify(ST_Transform(ST_Segmentize(g, 0.5), plane), tol, true));
  h := ST_SimplifyPreserveTopology(ST_Buffer(ST_Union(ST_ConcaveHull(ST_Points(h), (p ->> 'concavity')::double precision), h), reach), tol);
  IF across THEN
    -- on the plane the antimeridian is the line x = 0: west of it lies 180 E, east of it 180 W
    h := ST_Collect(ST_ShiftLongitude(ST_Transform(ST_Intersection(h, ST_MakeEnvelope(-1e8, -1e8, 0, 1e8)), plane, 4326)),
                    ST_Translate(ST_ShiftLongitude(ST_Transform(ST_Intersection(h, ST_MakeEnvelope(0, -1e8, 1e8, 1e8)), plane, 4326)), -360, 0));
  ELSE
    h := ST_Transform(h, plane, 4326);
  END IF;
  hull := mercator(h);
EXCEPTION WHEN internal_error THEN
  hull := NULL;
  failure := SQLERRM;
END $$;

-- What the map draws of a release: each region's shape, every leaf in one gap-free coverage (sibling_rungs())
-- and each Stage 1 region the union of its leaves' rungs, so neither layer opens a sliver at a border; a small or sparse
-- archipelago, or a lone islet no other leaf touches, drawn by its hull to zoom 8 (shape_wants_hull(), shape_hull()), or
-- by its outline where the hull fails (shapes.hull_failure); each region's anchor and box (geometry_focus(), #674); and
-- the edges two leaves share. Each leaf's outline is the union of its bricks, kept on its shape (shapes.outline) for the
-- view regions that hold the leaf whole and nothing else, and each region above it the union of its leaves', one region
-- a statement, and the leaves' coverage is simplified in bands (window_vertices()), so no statement
-- holds the layer; the drawing is one transaction, since a release's shapes are drawn whole or not at all. A job's entry
-- point: the dump worker runs it as the application's role after a release is derived (ADR-0122), and nothing else
-- writes a release's shapes.
-- build_canon_shapes()'s work table's row type (plpgsql_check_pragma(), § 0). A DO block, because CREATE TYPE has no IF NOT EXISTS.
DO $$ BEGIN
    IF to_regtype('canon_outlines_row') IS NULL THEN
        CREATE TYPE canon_outlines_row AS (region_id int, is_leaf boolean, g geometry);
    END IF;
END $$;

-- The line two shapes' boundaries share, NULL where they share none (a rung that dropped the meeting of two leaves).
CREATE OR REPLACE FUNCTION shared_line(a geometry, b geometry) RETURNS geometry
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN ST_IsEmpty(x.l) THEN NULL ELSE x.l END
    FROM (SELECT ST_Multi(ST_CollectionExtract(ST_Intersection(ST_Boundary(a), ST_Boundary(b)), 2)) AS l) x $$;

CREATE OR REPLACE FUNCTION build_canon_shapes(rel smallint) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  n int;
  x record;
  cur refcursor;
BEGIN
  DELETE FROM shapes WHERE release_id = rel;
  DELETE FROM canon_leaf_edges WHERE release_id = rel;
  -- its own work table (own_work_tables(), as settle()'s), made once a session and emptied per call: a table of its
  -- name that a session made stops the drawing (42501), never read
  IF NOT own_work_tables('canon_outlines') THEN
    CREATE TEMP TABLE canon_outlines OF canon_outlines_row (PRIMARY KEY (region_id), is_leaf WITH OPTIONS NOT NULL, g WITH OPTIONS NOT NULL) ON COMMIT DELETE ROWS;
  END IF;
  PERFORM plpgsql_check_pragma('table: canon_outlines(LIKE canon_outlines_row)');
  DELETE FROM canon_outlines;
  FOR x IN SELECT l.region_id FROM release_leaves(rel) l LOOP
    INSERT INTO canon_outlines
    SELECT x.region_id, true, ST_Multi(ST_CollectionExtract(ST_UnaryUnion(ST_Collect(b.geom)), 3))
      FROM canon_region_bricks c JOIN bricks b ON b.id = c.brick_id
     WHERE c.release_id = rel AND c.region_id = x.region_id
    HAVING count(*) > 0;
  END LOOP;
  FOR x IN SELECT crr.region_id FROM canon_region_releases crr
            WHERE crr.release_id = rel AND NOT EXISTS (SELECT 1 FROM canon_outlines o WHERE o.region_id = crr.region_id) LOOP
    INSERT INTO canon_outlines
    SELECT x.region_id, false, ST_Multi(ST_CollectionExtract(ST_UnaryUnion(ST_Collect(o.g)), 3))
      FROM canon_under(rel, x.region_id) u JOIN canon_outlines o ON o.region_id = u.region_id AND o.is_leaf
    HAVING count(*) > 0;
  END LOOP;
  OPEN cur FOR SELECT o.region_id::bigint AS id, mercator(o.g) AS g FROM canon_outlines o WHERE o.is_leaf;
  INSERT INTO shapes (release_id, canon_region_id, geom, fine, medium, coarse, overview, anchor_point, focus_bbox, outline)
  SELECT rel, b.id, b.geom, b.fine, b.medium, b.coarse, b.overview,
         ST_SetSRID(ST_MakePoint(f.center_lng, f.center_lat), 4326), ARRAY[f.west, f.south, f.east, f.north], o.g
    FROM sibling_rungs(cur) b
    JOIN canon_outlines o ON o.region_id = b.id
   CROSS JOIN LATERAL geometry_focus(o.g) f;
  CLOSE cur;
  UPDATE shapes s SET (hull, hull_failure) = (SELECT h.hull, h.failure FROM shape_hull(o.g) h)
    FROM canon_outlines o
   WHERE s.release_id = rel AND s.canon_region_id = o.region_id
     AND shape_wants_hull(o.g, EXISTS (SELECT 1 FROM shapes t WHERE t.release_id = rel AND t.canon_region_id <> s.canon_region_id
                                          AND t.geom && s.geom AND ST_Intersects(t.geom, s.geom)));
  INSERT INTO canon_leaf_edges (release_id, a_region_id, b_region_id, geom, fine, medium, coarse, overview)
  SELECT rel, a.canon_region_id, b.canon_region_id, e.l, shared_line(a.fine, b.fine), shared_line(a.medium, b.medium),
         shared_line(a.coarse, b.coarse), shared_line(a.overview, b.overview)
    FROM shapes a JOIN shapes b ON b.release_id = rel AND a.canon_region_id < b.canon_region_id
     AND a.geom && b.geom AND ST_Intersects(a.geom, b.geom)
   CROSS JOIN LATERAL shared_line(a.geom, b.geom) e(l) WHERE a.release_id = rel AND e.l IS NOT NULL;
  INSERT INTO shapes (release_id, canon_region_id, geom, fine, medium, coarse, overview, anchor_point, focus_bbox)
  SELECT rel, o.region_id, mercator(o.g), u.fine, u.medium, u.coarse, u.overview,
         ST_SetSRID(ST_MakePoint(f.center_lng, f.center_lat), 4326), ARRAY[f.west, f.south, f.east, f.north]
    FROM (SELECT ch.parent_region_id AS region_id,
                 validate_multipolygon(ST_UnaryUnion(ST_Collect(c.fine))) AS fine,
                 validate_multipolygon(ST_UnaryUnion(ST_Collect(coalesce(c.hull, c.medium)))) AS medium,
                 validate_multipolygon(ST_UnaryUnion(ST_Collect(coalesce(c.hull, c.coarse)))) AS coarse,
                 validate_multipolygon(ST_UnaryUnion(ST_Collect(coalesce(c.hull, c.overview)))) AS overview
            FROM canon_region_releases ch JOIN shapes c ON c.release_id = rel AND c.canon_region_id = ch.region_id
           WHERE ch.release_id = rel AND ch.parent_region_id IS NOT NULL GROUP BY ch.parent_region_id) u
    JOIN canon_outlines o ON o.region_id = u.region_id
   CROSS JOIN LATERAL geometry_focus(o.g) f;
  SELECT count(*)::int INTO n FROM shapes WHERE release_id = rel;
  RETURN n;
END $$;

-- A canon release's or a view region's shape is cut into its pieces (shape_pieces) as its outline or fine rung is
-- written: its outline's for the tiles from zoom 11, its fine rung's for zoom 9 and 10, each of at most 256 vertices.
-- A unit's shape has none (the trigger's WHEN). A shape's other writes (its hull) leave them.
CREATE OR REPLACE FUNCTION shape_pieces_follow() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    DELETE FROM shape_pieces WHERE shape_id = NEW.id;
  END IF;
  INSERT INTO shape_pieces (shape_id, outline, n, geom)
  SELECT NEW.id, v.outline, row_number() OVER (PARTITION BY v.outline), p.geom
    FROM (VALUES (true, NEW.geom), (false, NEW.fine)) v(outline, g)
   CROSS JOIN LATERAL ST_Subdivide(v.g, 256) p(geom);
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS shape_pieces_follow ON shapes;
CREATE TRIGGER shape_pieces_follow
  AFTER INSERT OR UPDATE OF geom, fine ON shapes
  FOR EACH ROW WHEN (NEW.division_id IS NULL) EXECUTE FUNCTION shape_pieces_follow();
