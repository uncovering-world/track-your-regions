-- =============================================================================================
-- 15. Placement, the dirty set and settle: the section this file opens.
-- =============================================================================================

-- model.sql § 15, a place's pin and a serial whole's shape: whether an outline or a line is the place's own, and a
--   whole's depth, span, default shape and parts.

-- Whether an outline is the place's own: it holds the place's point or lies within a kilometre of it. One farther
-- away is another object of the same name (an outline of ancient Pergamon lies in Izmir Province, the altar stands in
-- Berlin), and it is neither cached nor placed (ADR-0207). Kept as origin/main has it.
CREATE OR REPLACE FUNCTION outline_reaches_place(outline geometry, point geometry) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT ST_DWithin(outline::geography, point::geography, 1000)
$$;

-- Whether a line is the place's own: it passes within 5 km of the place's point (ADR-0218 d6, ADR-0212 d2). The
-- Øresund Bridge's deck passes within metres of its Wikidata point; a namesake canal in another country does not.
CREATE OR REPLACE FUNCTION line_reaches_place(line geometry, point geometry) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT ST_DWithin(line::geography, point::geography, 5000)
$$;

-- A place's pin by its shape (ADR-0218 d5): an area that holds its own outline is pinned on it, the
-- source's coordinate left aside (Museum Island, Naqsh-e Jahan Square; Lake Baikal's pin falls on the water); a line
-- that holds its own line on the line's point nearest its middle (the Øresund Bridge's deck mid-strait); a point by
-- its coordinate, else its outline, else its line; a series ('none') has none and is shown by its parts.
CREATE OR REPLACE FUNCTION place_pin(shape text, location geometry, boundary geometry, path geometry)
RETURNS geometry LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE shape
    WHEN 'none' THEN NULL
    WHEN 'area' THEN COALESCE(ST_PointOnSurface(boundary), location)
    WHEN 'line' THEN COALESCE(ST_ClosestPoint(path, ST_Centroid(path)), location)
    ELSE COALESCE(location, ST_PointOnSurface(boundary), ST_ClosestPoint(path, ST_Centroid(path))) END
$$;

-- How far a pin no region holds may lie from the leaf it is placed in by distance alone, in metres: the Island of
-- Gorée in Dakar, 3 km off the coast; never Malpelo, 355 km out, which only the country its source names places.
CREATE OR REPLACE FUNCTION nearest_leaf_reach_m() RETURNS double precision
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT 25000::double precision $$;

-- ADR-0218 d3: the shape a place takes when no source or curator states one. A record whose every kind's tick meets no
-- ground (no_ground: an event attended, a dish tasted, kinds.verb) is 'none' whatever it holds: the Gion Matsuri's
-- coordinate is Yasaka Shrine's, where the festival is held, and the festival takes no pin of its own (d8, d9); it is
-- placed by that coordinate all the same. A bridge, tunnel or dam spanning 1 km or more end to end is a 'line' and a
-- shorter one a point (the Øresund Bridge; Charles Bridge's 503 m); a square an area and a street a line; a place
-- holding its own line is a line, parts or none (the Canal du Midi with its locks, the Ring of Kerry: d1, d2); an
-- outline held with no point of its own, or by a place with parts, is an area; a place with parts within 1 km of each
-- other is an area (ADR-0210 d1: Museum Island), and one whose parts lie farther apart, or that nothing locates, is
-- 'none' (a point that gains them); a place with no point, no outline, no line and no parts is 'none' (thieboudienne
-- is no point). Its caller makes 'none' a class object, and a record the World Heritage list gives components to
-- unless a curator states its shape; a curator's stated shape stands over every rule but the class's: a curator
-- confirms a series by stating it 'none' (the Egyptian pyramids, before any part arrives), with its members when it
-- has any.
-- ADR-0206's depth and ADR-0210 d1's span, one declaration each: a whole is walked at most four steps down to its leaves
-- (a depth of four, which narrows ADR-0206 d4's eight levels), and a whole whose parts lie within 1 km of each other
-- end to end is an area (Museum Island), one whose parts lie farther apart a series. Numbers of the placement rule,
-- moved only by a measured change of the model (#2634).
CREATE OR REPLACE FUNCTION whole_depth() RETURNS int
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT 4 $$;
CREATE OR REPLACE FUNCTION whole_span_m() RETURNS double precision
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT 1000::double precision $$;

CREATE OR REPLACE FUNCTION default_shape(has_parts boolean, parts_span_m double precision, types text[], line geometry,
                                         outline geometry, located boolean, no_ground boolean)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN no_ground THEN 'none'
    -- what the kinds declare for the type, a line over an area over a point
    -- BEGIN GENERATED by scripts/db-fields.mjs from @tyr/shared/fields (type shapes): do not edit here
    WHEN types && ARRAY['street', 'promenade'] THEN 'line'
    WHEN types && ARRAY['bridge', 'tunnel', 'dam', 'aqueduct'] AND line IS NOT NULL
      THEN CASE WHEN ST_Length(ST_LongestLine(line, line)::geography) >= 1000 THEN 'line' ELSE 'point' END
    WHEN types && ARRAY['square'] THEN 'area'
    -- END GENERATED
    WHEN line IS NOT NULL THEN 'line'
    WHEN outline IS NOT NULL AND (has_parts OR NOT located) THEN 'area'
    WHEN has_parts AND parts_span_m <= whole_span_m() THEN 'area'
    WHEN has_parts THEN 'none'
    WHEN NOT located THEN 'none'
    ELSE 'point' END
$$;

-- The shown part_of edges below the wholes given, as a whole's walk reads them: the one rule of which versions are
-- edges. An edge is a shown part_of version of a role that makes a whole (component, member, and copy: a cast group is
-- a whole of its casts, ADR-0225 d24), never to a class object (ADR-0218 d9), less the edges settle() listed as
-- cut (part_cycles), down to the fifth step, the one settle() cuts. settle() keeps them in its work table
-- (settle_edges) and cuts its bad walks there; the gate and the catalogue check read them as they are.
CREATE OR REPLACE FUNCTION part_edges(wholes int[]) RETURNS part_edge[]
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE down(id, depth) AS (
      SELECT x, 0 FROM unnest(wholes) x
      UNION
      SELECT n.id, n.depth FROM down dn CROSS JOIN LATERAL (
          SELECT f.id, dn.depth FROM places f WHERE f.merged_into_id = dn.id
          UNION ALL
          SELECT c.place_id, dn.depth + 1 FROM claim_versions v JOIN claims c ON c.id = v.claim_id
           WHERE v.value_place_id = dn.id AND v.field = 'part_of' AND v.retracted_at IS NULL AND c.place_id IS NOT NULL) n(id, depth)
       WHERE dn.depth < whole_depth() + 1)
  SELECT coalesce(array_agg(ROW(sc.version_id, sc.claim_id, sc.source_id, sc.place_id, sc.value_place_id, sc.role,
                                sc.shown_days)::part_edge), '{}')
    FROM shown_claims sc
   WHERE sc.place_id = ANY (ARRAY(SELECT DISTINCT dn.id FROM down dn WHERE dn.depth > 0))
     AND sc.field = 'part_of' AND sc.role IN ('component', 'member', 'copy')
     AND NOT EXISTS (SELECT 1 FROM part_cycles pc WHERE pc.version_id = sc.version_id)
     AND NOT EXISTS (SELECT 1 FROM shown_claims k WHERE k.place_id = sc.value_place_id AND k.field = 'is_class')
$$;

-- The walk down a whole's parts (ADR-0206 d2, d4): from each whole given, through the edges given, at most four steps
-- (a depth of four, which narrows ADR-0206 d4's eight levels),
-- through a serial part (shape 'none': Hadrian's Wall within the Frontiers of the Roman Empire) and stopping at a part
-- with a shape of its own, which counts as one (ADR-0218 d2: the Rideau Canal, not its lock stations); each leaf with
-- its least depth and the days it counts (its standing met with every part_of period on the way down).
-- settle() writes these rows into whole_leaves; the catalogue check derives them again.
CREATE OR REPLACE FUNCTION whole_walk(wholes int[], edges part_edge[])
RETURNS TABLE (whole_id int, leaf_id int, depth smallint, leaf_days int4multirange)
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE e AS MATERIALIZED (SELECT x.part, x.whole, x.days FROM unnest(edges) x),
  walk(whole, node, depth, days) AS (
      SELECT w, w, 0, '{(,)}'::int4multirange FROM unnest(wholes) w
      UNION ALL
      SELECT walk.whole, e.part, walk.depth + 1, walk.days * e.days
        FROM walk JOIN e ON e.whole = walk.node JOIN places np ON np.id = walk.node
       WHERE walk.depth < whole_depth() AND (walk.depth = 0 OR np.shape = 'none'))
  SELECT w.whole, w.node, min(w.depth)::smallint, range_agg(w.days) * p.stood_days
    FROM walk w JOIN places p ON p.id = w.node
   WHERE w.depth > 0 AND p.merged_into_id IS NULL
     AND (p.shape IS DISTINCT FROM 'none' OR NOT EXISTS (SELECT 1 FROM e e2 WHERE e2.whole = w.node))
   GROUP BY w.whole, w.node, p.stood_days
$$;

-- How far apart each whole's parts lie, end to end (#1723): every part down to the fourth step through the
-- edges given, each by its pin, else its shown point unless it is a serial whole, else its outline or line, so a series
-- of series spans its forts, and a part arriving with its relation is measured by the point it states (Birdoswald).
-- settle() reads it for the shape it derives (ADR-0218 d3), once for every whole it settles: one statement, planned
-- once, since a call a whole would plan its read of shown_claims each time (8 ms a whole, perf S). A whole none
-- of whose parts is located has no row.
CREATE OR REPLACE FUNCTION parts_span_m(wholes int[], edges part_edge[]) RETURNS TABLE (whole_id int, span_m double precision)
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE e AS (SELECT x.part, x.whole FROM unnest(edges) x),
  dn(whole, node, depth) AS (
      SELECT w, w, 0 FROM unnest(wholes) w
      UNION
      SELECT dn.whole, e.part, dn.depth + 1 FROM dn JOIN e ON e.whole = dn.node WHERE dn.depth < whole_depth())
  SELECT d.whole, ST_Length(ST_LongestLine(ST_Collect(g.g), ST_Collect(g.g))::geography)
    FROM (SELECT DISTINCT dn.whole, dn.node FROM dn WHERE dn.depth > 0) d
    JOIN places pl ON pl.id = d.node
   CROSS JOIN LATERAL (SELECT coalesce(pl.location,
                                       (SELECT t.value_geom FROM shown_claims t
                                         WHERE t.place_id = d.node AND t.field = 'location' AND t.kind_key = 0
                                           AND pl.shape IS DISTINCT FROM 'none'
                                         ORDER BY (t.shown_days @> (SELECT today_day())) DESC, t.version_id DESC LIMIT 1),
                                       pl.outline, pl.line) AS g) g
   WHERE g.g IS NOT NULL
   GROUP BY d.whole
$$;
