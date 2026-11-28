-- model.sql § 13, bricks and cuts: the policy numbers the cuts and the placement read, and how a unit or an own
--   geometry is cut into bricks (cut_parts(), add_brick()).

-- The placement's policy numbers, one declaration each, read by place_places(); the reach is nearest_leaf_reach_m() (§ 15).
-- brick_allowance() (above) compares regions' ground (derive_view, brick_successors(), member_bricks()), never a place's.
-- ADR-0207 d1: a leaf holds a place's own outline or line when it holds at least 1 % of the outline's area or of the
-- line's length (a shoreline's sliver of a neighbour is not the Øresund Bridge's ground; the Canal du Midi is Aude's).
CREATE OR REPLACE FUNCTION ground_share_min() RETURNS double precision
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT 0.01::double precision $$;
CREATE OR REPLACE FUNCTION strait_ratio() RETURNS double precision
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT 1.5::double precision $$;   -- ADR-0207: two leaves nearly as near
-- How near a leaf of another country a point-only place may lie before a curator is asked which side it is on, when its
-- sources name no country or disagree (#1054): the line's doubt plus the point's, given why its record's
-- coordinate is approximate (record_coordinate_approximate()). The line's is 400 m, the deepest a provider's line has
-- been found to misfile a place (GADM's: Ledra Street 371 m inside its Northern Cyprus, the Darresham church 375 m
-- inside its Nakhchivan), until a provider's accuracy is measured along its lines; a line known to be drawn off is the
-- release's to fix, never a wider reach. The point's is 1,000 m for a whole-minute cell of about 1.8 by 1.5 km (the
-- Archaeological Site of Ani, 508 m from Armenia) or one point given for several places, and none for a point given
-- finer. So the chapel on the Iranian bank of the Aras is asked and Castel Sant'Angelo, 657 m from the Vatican's wall,
-- is not. Declared here alone: the catalogue check reads the 'border' asks placement raises, never a number of its own.
CREATE OR REPLACE FUNCTION near_border_m(approximate varchar DEFAULT NULL) RETURNS double precision
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT (400 + CASE WHEN approximate IS NULL THEN 0 ELSE 1000 END)::double precision $$;

-- The least part a cut keeps: 1e-12 square degrees, about 0.012 m² × cos(latitude), below which what an overlay leaves
-- is its rounding, never ground. Stated here once and read wherever a cut keeps or drops a part (cut_parts(), add_brick(),
-- derive_release(), derive_view()), and at the other end, where the canon's D073 list is matched against the cut: a
-- listed part under it is one no cut keeps (above_cut_floor()), so the derivation gives it no part, never the part
-- beside it, and the release's check reads it as nothing.
CREATE OR REPLACE FUNCTION cut_floor() RETURNS double precision
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT 1e-12::double precision $$;
-- Whether a part the canon lists, of km2 as the canon measures it (square degrees at the point's latitude, 111.32 km a
-- degree), is over the cut's floor: a part a cut can keep.
CREATE OR REPLACE FUNCTION above_cut_floor(km2 double precision, at geometry) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT km2 > cut_floor() * 111.32 ^ 2 * cos(radians(ST_Y(at))) $$;

-- A unit and every unit under it, as its provider draws them: a unit's ground is the whole bricks of these.
CREATE OR REPLACE FUNCTION unit_subtree(unit int) RETURNS SETOF int
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE dn (id) AS (SELECT unit UNION SELECT c.id FROM dn JOIN administrative_divisions c ON c.parent_id = dn.id)
  SELECT dn.id FROM dn
$$;

-- The parts of a brick an area or a unit cuts, the one statement of them (add_cut_bricks() makes the bricks of a cut from
-- one reading of it, and the derivation asks which there are): the inside, whole or, of a unit's cut within one edition, piece by piece (D078
-- gives each piece its holder), and the rest part by part (D073 moves a part, never a fraction of one), each side's
-- parts numbered by area, then west, then south; each is a valid shape, however the ground it cuts was drawn. The cut tiles the brick exactly: a part under the cut's floor
-- (cut_floor(), an overlay's rounding) is no brick of its own and joins the part of the same brick it shares the
-- longest border with (the nearest where it touches none), so no ground of the unit is left to no brick, whatever the
-- two drawings' noise, and where every part is under the floor the largest stands. The parts that join are those the
-- brick's unit keeps: of an own area's cut, both sides (the inside goes to the area, the rest stays the donor's); of a
-- unit's cut, both sides where the brick's unit is the one whose ground is cut in (the lower edition, of one edition
-- the lower unit: derive_release(), step 1b), and the rest alone where it is the other, whose inside is the first
-- one's ground, given here whole and as it is for a view that cuts by it.
CREATE OR REPLACE FUNCTION cut_parts(p_parent bigint, p_by int, p_unit int)
RETURNS TABLE (side text, part smallint, geom geometry)
LANGUAGE sql STABLE AS $$
  WITH par AS (SELECT b.geom, b.division_id FROM bricks b WHERE b.id = p_parent),
  cutter AS (
    SELECT og.geom AS g, true AS joins, false AS by_piece FROM own_geometries og WHERE og.id = p_by AND p_unit IS NULL AND og.shape = 'area'
    UNION ALL
    SELECT (SELECT ST_Union(w.geom) FROM bricks w WHERE w.parent_brick_id IS NULL AND w.division_id IN (SELECT s.id FROM unit_subtree(p_unit) s(id))),
           coalesce((pd.provider_id, pd.id) < (ud.provider_id, ud.id), true), coalesce(pd.provider_id = ud.provider_id, false)
      FROM par JOIN administrative_divisions ud ON ud.id = p_unit LEFT JOIN administrative_divisions pd ON pd.id = par.division_id
     WHERE p_by IS NULL),
  raw AS (
    SELECT 'in'::text AS side, d.geom FROM par, cutter c CROSS JOIN LATERAL ST_Dump(ST_CollectionExtract(ST_Intersection(par.geom, c.g), 3)) d
     WHERE c.by_piece
    UNION ALL
    SELECT 'in', ST_CollectionExtract(ST_Intersection(par.geom, c.g), 3) FROM par, cutter c WHERE NOT c.by_piece
    UNION ALL
    SELECT 'out', d.geom FROM par, cutter c CROSS JOIN LATERAL ST_Dump(ST_CollectionExtract(ST_Difference(par.geom, c.g), 3)) d),
  pool AS (
    SELECT r.side, r.geom, ST_Area(r.geom) AS a,
           row_number() OVER (ORDER BY ST_Area(r.geom) DESC, ST_XMin(r.geom), ST_YMin(r.geom), r.side) AS k
      FROM raw r, cutter c WHERE NOT ST_IsEmpty(r.geom) AND (r.side = 'out' OR c.joins)),
  kept AS (SELECT * FROM pool WHERE a > cut_floor() OR k = 1),
  joins AS (
    SELECT s.k, j.to_k, s.geom
      FROM pool s
     CROSS JOIN LATERAL (
       SELECT t.k AS to_k
         FROM kept t CROSS JOIN LATERAL (SELECT t.geom && s.geom AND ST_Intersects(t.geom, s.geom) AS touches) x
        WHERE t.k <> s.k
        ORDER BY NOT x.touches,
                 CASE WHEN x.touches THEN -ST_Length(ST_CollectionExtract(ST_Intersection(s.geom, ST_Intersection(t.geom, ST_Expand(s.geom, 1e-7))), 2)::geography)
                      ELSE ST_Distance(s.geom, t.geom) END,
                 t.k
        LIMIT 1) j
     WHERE s.k NOT IN (SELECT kept.k FROM kept)),
  merged AS (
    SELECT t.side, t.k, CASE WHEN count(*) = 1 THEN (array_agg(x.g))[1] ELSE ST_Union(x.g) END AS geom
      FROM kept t CROSS JOIN LATERAL (SELECT t.geom UNION ALL SELECT j.geom FROM joins j WHERE j.to_k = t.k) x(g)
     GROUP BY t.side, t.k)
  SELECT m.side, CASE WHEN m.side = 'out' OR c.by_piece THEN row_number() OVER (PARTITION BY m.side ORDER BY m.k) END::smallint,
         ST_Multi(ST_CollectionExtract(ST_MakeValid(m.geom), 3))
    FROM merged m, cutter c
  UNION ALL
  SELECT r.side, NULL, ST_Multi(ST_CollectionExtract(ST_MakeValid(r.geom), 3)) FROM raw r, cutter c WHERE r.side = 'in' AND NOT c.joins AND NOT ST_IsEmpty(r.geom)
$$;

-- The bricks of one cut of the brick p_parent, by the own area p_by or by the unit p_unit (another provider's, where
-- two providers' units overlap, or two of one edition's): every part cut_parts() states of it, of both sides or of the
-- side p_side ('in' the inside, of a unit's cut within one edition piece by piece; 'out' the rest, part by part), from one
-- statement of the cut. Each brick is computed here from what names it (own geometries are written once; a unit's ground
-- is its provider's leaves), so no caller makes a brick of a shape nothing states and the parts tile their parent (a
-- pre-seeded box under the Azores would become a unit's ground). A side is written whole by one call, so a side that has
-- its bricks is not cut again: the same cut a later release or view repeats is the same bricks, and their placements
-- stand. A side the cut leaves no land on has no brick. A line cuts left and right (add_brick()).
CREATE OR REPLACE FUNCTION add_cut_bricks(p_parent bigint, p_by int, p_unit int, p_release smallint, p_side text DEFAULT NULL)
RETURNS TABLE (side text, part smallint, brick_id bigint, geom geometry)
LANGUAGE plpgsql AS $$
#variable_conflict use_column
DECLARE
  par    bricks%ROWTYPE;
  sides  text[] := CASE WHEN p_side IS NULL THEN ARRAY['in', 'out'] ELSE ARRAY[p_side] END;
BEGIN
  SELECT * INTO par FROM bricks WHERE id = p_parent;
  IF par.id IS NULL OR num_nonnulls(p_by, p_unit) <> 1 OR p_side NOT IN ('in', 'out') THEN
    RAISE EXCEPTION 'a cut of a brick is by one own area or one unit, in, out or both (brick %, area %, unit %, side %)', p_parent, p_by, p_unit, p_side
      USING ERRCODE = 'check_violation';
  ELSIF p_by IS NOT NULL AND NOT EXISTS (SELECT 1 FROM own_geometries og WHERE og.id = p_by) THEN
    RAISE EXCEPTION 'a brick is cut by an own geometry or a unit, and % is no own geometry', p_by USING ERRCODE = 'foreign_key_violation';
  ELSIF EXISTS (SELECT 1 FROM own_geometries og WHERE og.id = p_by AND og.shape <> 'area') THEN
    RAISE EXCEPTION 'a line cuts a brick left and right, never in or out (own geometry %)', p_by USING ERRCODE = 'check_violation';
  ELSIF p_unit IS NOT NULL AND NOT EXISTS (SELECT 1 FROM bricks w WHERE w.parent_brick_id IS NULL AND w.division_id IN (SELECT s.id FROM unit_subtree(p_unit) s(id))) THEN
    RAISE EXCEPTION 'a brick is cut by an own geometry or a unit, and % is no unit with ground', p_unit USING ERRCODE = 'foreign_key_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(sides) s(sd)
              WHERE NOT EXISTS (SELECT 1 FROM bricks x WHERE x.parent_brick_id = p_parent AND x.cut_by IS NOT DISTINCT FROM p_by
                                   AND x.cut_by_unit IS NOT DISTINCT FROM p_unit AND x.cut_side = s.sd)) THEN
    WITH made AS (
      INSERT INTO bricks (division_id, own_geometry_id, parent_brick_id, cut_by, cut_by_unit, cut_side, cut_part, first_release_id, geom, area_km2)
      SELECT par.division_id, par.own_geometry_id, p_parent, p_by, p_unit, c.side, c.part, p_release, c.geom, geo_area_km2(c.geom)
        FROM cut_parts(p_parent, p_by, p_unit) c
       WHERE c.side = ANY (sides) AND NOT EXISTS (SELECT 1 FROM bricks x WHERE x.parent_brick_id = p_parent AND x.cut_by IS NOT DISTINCT FROM p_by
                            AND x.cut_by_unit IS NOT DISTINCT FROM p_unit AND x.cut_side = c.side AND x.cut_part IS NOT DISTINCT FROM c.part)
      RETURNING bricks.id, bricks.geom)
    INSERT INTO brick_pieces (brick_id, n, geom)
    SELECT m.id, p.n::int, p.g FROM made m CROSS JOIN LATERAL brick_pieces_of(m.geom) WITH ORDINALITY p(g, n);
  END IF;
  RETURN QUERY
    SELECT x.cut_side::text, x.cut_part, x.id, x.geom FROM bricks x
     WHERE x.parent_brick_id = p_parent AND x.cut_by IS NOT DISTINCT FROM p_by AND x.cut_by_unit IS NOT DISTINCT FROM p_unit
       AND x.cut_side = ANY (sides)
     ORDER BY x.cut_side, x.cut_part;
END $$;

-- A brick of a line's cut or of an own area's land, made once: the same cut a later release or view repeats is the same
-- brick, and its placements stand. A whole unit is its unit, seeded by its provider's load (seed_bricks()); the parts of
-- an area's or a unit's cut are add_cut_bricks()'; the land of an own area no brick holds (Mbanié, the Peñón de
-- Alhucemas, Rockall) is named by its shape. add_brick() takes no shape: it computes each from the stated geometries it
-- is named by (own_geometries are written once), so no caller makes a brick of a shape nothing states:
--   p_parent given: every piece of that brick's split by the line p_by on the side p_side, 'left' or 'right' as the line
--     runs (piece_side());
--   p_parent NULL: the land the own area p_by states (its land, never its outline) that none of the bricks p_minus
--     holds.
-- A shape under the cut's floor is refused: a caller asks only for a cut that leaves land.
CREATE OR REPLACE FUNCTION add_brick(p_parent bigint, p_by int, p_side text, p_release smallint, p_minus bigint[] DEFAULT '{}')
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  b      bigint;
  par    bricks%ROWTYPE;
  g      geometry;
  v_md5  text;
  v_own  int;
  v_cut  int;
BEGIN
  IF p_parent IS NULL THEN
    g := own_land_shape(p_by, p_side, p_minus);
    v_own := p_by;
  ELSE
    SELECT x.id INTO b FROM bricks x WHERE x.parent_brick_id = p_parent AND x.cut_by = p_by AND x.cut_side = p_side;
    IF b IS NOT NULL THEN
      RETURN b;
    END IF;
    g := line_cut_shape(p_parent, p_by, p_side);
    SELECT * INTO par FROM bricks WHERE id = p_parent;
    v_own := par.own_geometry_id;
    v_cut := p_by;
  END IF;
  g := ST_Multi(ST_CollectionExtract(ST_MakeValid(g), 3));
  IF g IS NULL OR ST_IsEmpty(g) OR ST_Area(g) <= cut_floor() THEN
    RAISE EXCEPTION 'the cut of % by % leaves no land', coalesce(p_parent::text, 'nothing'), (SELECT og.ref FROM own_geometries og WHERE og.id = p_by)
      USING ERRCODE = 'check_violation';
  END IF;
  IF p_parent IS NULL THEN
    v_md5 := md5(ST_AsBinary(g));
    SELECT x.id INTO b FROM bricks x WHERE x.parent_brick_id IS NULL AND x.own_geometry_id = p_by AND x.shape_md5 = v_md5;
    IF b IS NOT NULL THEN
      RETURN b;
    END IF;
  END IF;
  INSERT INTO bricks (division_id, own_geometry_id, parent_brick_id, cut_by, cut_side, shape_md5, first_release_id, geom, area_km2)
  VALUES (par.division_id, v_own, p_parent, v_cut, p_side, v_md5, p_release, g, geo_area_km2(g))
  RETURNING id INTO b;
  INSERT INTO brick_pieces (brick_id, n, geom) SELECT b, row_number() OVER (), s FROM brick_pieces_of(g) AS s;
  RETURN b;
END $$;

-- add_brick()'s shape of a line's cut: every piece of the brick p_parent the line p_by splits it into on the side p_side
-- ('left' or 'right', as the line runs: piece_side()); an area or a unit cuts in and out (add_cut_bricks()).
CREATE OR REPLACE FUNCTION line_cut_shape(p_parent bigint, p_by int, p_side text)
RETURNS geometry LANGUAGE plpgsql STABLE AS $$
DECLARE
  par    bricks%ROWTYPE;
  og     own_geometries%ROWTYPE;
BEGIN
  SELECT * INTO og FROM own_geometries WHERE id = p_by;
  IF og.id IS NULL THEN
    RAISE EXCEPTION 'a brick is cut by an own geometry or a unit, and % is no own geometry', p_by USING ERRCODE = 'foreign_key_violation';
  END IF;
  SELECT * INTO par FROM bricks WHERE id = p_parent;
  IF par.id IS NULL OR og.shape <> 'line' OR p_side IS NULL OR p_side NOT IN ('left', 'right') THEN
    RAISE EXCEPTION 'no cut of brick % by % % (a line cuts left and right, an area or a unit in and out)', p_parent, og.shape, p_side
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN (SELECT ST_Union(x.geom) FROM ST_Dump(ST_Split(par.geom, og.geom)) x WHERE piece_side(og.geom, x.geom) = p_side);
END $$;

-- add_brick()'s shape of an own area's land no brick holds: the land the own area p_by states (its land, never its
-- outline) that none of the bricks p_minus holds; only an area that states its land has one, and it is no cut.
CREATE OR REPLACE FUNCTION own_land_shape(p_by int, p_side text, p_minus bigint[])
RETURNS geometry LANGUAGE plpgsql STABLE AS $$
DECLARE
  og     own_geometries%ROWTYPE;
BEGIN
  SELECT * INTO og FROM own_geometries WHERE id = p_by;
  IF og.id IS NULL THEN
    RAISE EXCEPTION 'a brick is cut by an own geometry or a unit, and % is no own geometry', p_by USING ERRCODE = 'foreign_key_violation';
  END IF;
  IF og.land IS NULL OR p_side IS NOT NULL THEN
    RAISE EXCEPTION 'the ground of an own area no brick holds is the land it states, and % states none', og.ref
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN ST_CollectionExtract(ST_Difference(og.land, coalesce((SELECT ST_Union(m.geom) FROM bricks m WHERE m.id = ANY (p_minus)),
                                                              'SRID=4326;GEOMETRYCOLLECTION EMPTY'::geometry)), 3);
END $$;

-- A brick's pieces, cut at 256 vertices for the one geometry test placement makes (ADR-0054 d3). A shape the cut fails
-- on (GEOS refuses a ring it cannot clip) is kept whole as its one piece and named in a warning, as the ADR holds: the
-- derivation goes on, placement still finds every place on it (it reads pieces only), only slower on that brick.
CREATE OR REPLACE FUNCTION brick_pieces_of(g geometry) RETURNS SETOF geometry
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  pcs geometry[];
BEGIN
  BEGIN
    pcs := ARRAY(SELECT s FROM ST_Subdivide(g, 256) AS s);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'ADR-0054 d3: a brick of % vertices is kept whole, its cut failed: %', ST_NPoints(g), SQLERRM;
    pcs := ARRAY[g];
  END;
  RETURN QUERY SELECT unnest(pcs);
END $$;
