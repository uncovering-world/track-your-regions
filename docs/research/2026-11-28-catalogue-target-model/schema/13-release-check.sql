-- model.sql § 13, a release's check: the problems that keep it from going live and the notes it reports beside them.

-- One edition's pieces two regions' units both draw (D078), with the release's own list read against them: each piece
-- the derivation gave by the longer border on an edition no one cleaned (contested_by), with its holder, the claimants
-- it was given over, its point and its area (the canon's measure of a part: square degrees at its latitude, 111.32 km a
-- degree, since read as geography a strip kilometres long and millimetres wide sums trapezoids that nearly cancel: 137
-- m² for a strip of 0.26 m²), a note (D074: nothing dropped silently); a listed piece whose holder is neither of its two
-- regions, the release's error; and a listed piece whose holder holds no ground within the release's
-- compare_within_deg of its point (the cleaning's merge, or the derivation's border, gave it to the other region),
-- where D074's test keeps it (ground_matters(), at its point and the area the canon states), and else a note. blocks:
-- whether it keeps the release from going live, read by release_problems(), the rest by release_notes().
CREATE OR REPLACE FUNCTION release_strips(rel smallint) RETURNS TABLE (problem text, subject text, geom geometry, km2 double precision, blocks boolean)
LANGUAGE sql STABLE AS $$
  SELECT 'ground two regions'' units both draw (D078)',
         hr.external_id || ' over ' || (SELECT string_agg(o.external_id, ', ' ORDER BY o.external_id COLLATE "C") FROM canon_regions o WHERE o.id = ANY (c.contested_by))
         || ' at ' || round(ST_X(ST_PointOnSurface(b.geom))::numeric, 3) || ' ' || round(ST_Y(ST_PointOnSurface(b.geom))::numeric, 3) || ', '
         || coalesce(trim_scale(round(m.m2::numeric, greatest(0, 1 - floor(log(nullif(m.m2, 0)::numeric))::int)))::text, '0') || ' m², '
         || 'by the longer border',
         b.geom, m.m2 / 1e6, false
    FROM canon_region_bricks c JOIN bricks b ON b.id = c.brick_id JOIN canon_regions hr ON hr.id = c.region_id
   CROSS JOIN LATERAL (SELECT ST_Area(b.geom) * 111320.0 ^ 2 * cos(radians(ST_Y(ST_PointOnSurface(b.geom)))) AS m2) m
   WHERE c.release_id = rel AND c.contested_by IS NOT NULL
  UNION ALL
  SELECT CASE WHEN x.neither THEN 'listed strip held by neither of its regions' ELSE 'listed strip held otherwise than the release states' END,
         ua.provider_key || ' / ' || ub.provider_key || ' at ' || round(ST_X(o.at)::numeric, 3) || ' ' || round(ST_Y(o.at)::numeric, 3)
         || ', held by ' || h.external_id,
         o.at, o.area_m2 / 1e6, x.neither OR ground_matters(o.at, 0, o.area_m2 / 1e6)
    FROM canon_overlaps o JOIN canon_releases r ON r.id = o.release_id
    JOIN administrative_divisions ua ON ua.id = o.unit_a_id JOIN administrative_divisions ub ON ub.id = o.unit_b_id
    JOIN canon_regions h ON h.id = o.holder_region_id
   CROSS JOIN LATERAL (SELECT o.holder_region_id NOT IN (o.region_a_id, o.region_b_id) AS neither, coalesce(r.compare_within_deg, 0) AS tol) x
   WHERE o.release_id = rel
     AND (x.neither OR NOT EXISTS (SELECT 1 FROM canon_region_bricks c JOIN brick_pieces bp ON bp.brick_id = c.brick_id
                                    WHERE c.release_id = rel AND c.region_id = o.holder_region_id
                                      AND bp.geom && ST_Expand(o.at, x.tol) AND ST_DWithin(bp.geom, o.at, x.tol)))
$$;

-- A licence and the holders a source names, read together (D056): the licence part by part and the holders one by one,
-- each list separated by ';' (the canon's '; ', which no name of a holder holds: a name the canon writes with one is
-- read as two holders and named, never guessed), and the n-th part held by the n-th holder where the two lists are
-- as long, as a file that combines inputs states them in the licence's order ('US government work; CC BY-IGO' by a
-- government, then by a working group). Where they differ in number no part is paired with any holder, never a
-- guess (release_problems() names such a file); named is how many holders the source names. A comma is a part's own
-- wording ('US government work, not subject to US copyright').
CREATE OR REPLACE FUNCTION licence_holders(licence text, whose text) RETURNS TABLE (n int, part text, holder text, named int)
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  WITH p AS (SELECT x.part, row_number() OVER (ORDER BY x.k)::int AS n
               FROM regexp_split_to_table(licence, '\s*;\s*') WITH ORDINALITY x(part, k) WHERE btrim(x.part) <> ''),
  h AS (SELECT x.holder, row_number() OVER (ORDER BY x.k)::int AS n
          FROM regexp_split_to_table(whose, '\s*;\s*') WITH ORDINALITY x(holder, k) WHERE btrim(x.holder) <> ''),
  c AS (SELECT (SELECT count(*) FROM h)::int AS named, (SELECT count(*) FROM p) = (SELECT count(*) FROM h) AS paired)
  SELECT p.n, p.part, CASE WHEN c.paired THEN h.holder END, c.named FROM p CROSS JOIN c LEFT JOIN h ON h.n = p.n
$$;

-- The release check's two measures, one declaration each: a part, a listed piece or a region off what the canon states by
-- more than 1 % of it (the canon's measure, D073, R005), and a piece of ground over a hectare (0.01 km²) that no leaf
-- holds. Numbers of the check, moved only by a measured change of the model (#2634).
CREATE OR REPLACE FUNCTION release_off_share() RETURNS double precision
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT 0.01::double precision $$;
CREATE OR REPLACE FUNCTION release_piece_km2() RETURNS double precision
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT 0.01::double precision $$;

-- The release's own record against its state: a derivation older than what it states, a package the canon marks as no
-- release, an edition cleaned otherwise than it states, and for a backfill the ground of its year's live one it leaves
-- out (a step of release_problems()).
CREATE OR REPLACE FUNCTION release_record_problems(rel smallint) RETURNS TABLE (problem text, subject text)
LANGUAGE sql STABLE AS $$
  WITH r0 AS (SELECT * FROM canon_releases WHERE id = rel)
  SELECT 'derivation older than what it states', r0.label::text FROM r0 WHERE NOT r0.derived
  UNION ALL
  SELECT 'ground the live backfill of its year holds that it leaves out', cr.external_id || ' of ' || o.label
    FROM r0 JOIN canon_releases o ON r0.kind = 'backfill' AND o.kind = 'backfill' AND o.state = 'live' AND o.id <> r0.id
                                 AND extract(year FROM o.situation_on) = extract(year FROM r0.situation_on)
    CROSS JOIN LATERAL release_leaves(o.id) l
    JOIN canon_regions cr ON cr.id = l.region_id
    CROSS JOIN LATERAL (SELECT ST_Union(b.geom) AS g FROM canon_region_bricks c JOIN bricks b ON b.id = c.brick_id
                         WHERE c.release_id = o.id AND c.region_id = l.region_id) was
    CROSS JOIN LATERAL (SELECT ST_Union(b.geom) AS g FROM canon_region_bricks c JOIN bricks b ON b.id = c.brick_id
                         WHERE c.release_id = r0.id AND b.geom && was.g) restated
   WHERE ST_Area(ST_Difference(was.g, coalesce(restated.g, 'SRID=4326;GEOMETRYCOLLECTION EMPTY'::geometry)))
         > brick_allowance() * ST_Area(was.g)
  UNION ALL
  SELECT 'package the canon marks as no release', r0.label::text FROM r0 WHERE r0.draft
  UNION ALL
  SELECT 'edition cleaned otherwise than the release states',
         dp.name || ' ' || dp.label || ': snap ' || coalesce(dp.snap_deg::text, 'none') || ' against ' || r0.clean_snap_deg
    FROM r0 JOIN canon_release_editions e ON e.release_id = r0.id JOIN division_providers dp ON dp.id = e.provider_id
   WHERE r0.clean_snap_deg IS NOT NULL AND dp.coverage = 'land' AND dp.snap_deg IS DISTINCT FROM r0.clean_snap_deg
$$;
-- The ground of the release's stated editions that no region of it holds: a unit to hold, whole or in parts over the
-- cut's floor; ground two editions draw that no leaf holds; land it adds that the importer did not merge into its ground
-- (a step of release_problems()).
CREATE OR REPLACE FUNCTION release_unheld_ground(rel smallint) RETURNS TABLE (problem text, subject text)
LANGUAGE sql STABLE AS $$
  WITH r0 AS (SELECT * FROM canon_releases WHERE id = rel),
  eds AS (SELECT e.provider_id, e.left_out FROM canon_release_editions e WHERE e.release_id = rel),
  out_units AS (
    WITH RECURSIVE dn(id) AS (SELECT d.id FROM administrative_divisions d JOIN eds ON eds.provider_id = d.provider_id AND d.provider_key = ANY (eds.left_out)
                              UNION SELECT c.id FROM dn JOIN administrative_divisions c ON c.parent_id = dn.id)
    SELECT id FROM dn),
  held AS (
    -- the whole bricks of the leaf units whose ground the release is to hold
    SELECT b.id FROM bricks b JOIN administrative_divisions d ON d.id = b.division_id JOIN eds ON eds.provider_id = d.provider_id
     WHERE b.parent_brick_id IS NULL AND NOT d.has_children AND b.division_id NOT IN (SELECT id FROM out_units)),
  -- each unit to hold whose whole brick no region holds, one probe of the release's key each, and only for those the
  -- ground the release holds over it: every brick it holds whose inside meets the unit's, whatever cut it (a piece of
  -- the unit, of a unit of another edition, of an own area), so a part of the unit no brick covers is found as ground,
  -- never by its lineage (none: no ground of it held); a backfill states only the ground that differs (D049): it
  -- holds no unit it does not name
  unheld AS MATERIALIZED (
    SELECT d.provider_key, w.geom,
           (SELECT ST_Union(b.geom) FROM canon_region_bricks c JOIN bricks b ON b.id = c.brick_id
             WHERE c.release_id = rel AND b.geom && w.geom AND ST_Relate(b.geom, w.geom, '2********')) AS over
      FROM held h JOIN bricks w ON w.id = h.id JOIN administrative_divisions d ON d.id = w.division_id
     WHERE (SELECT kind FROM r0) <> 'backfill'
       AND NOT EXISTS (SELECT 1 FROM canon_region_bricks c WHERE c.release_id = rel AND c.brick_id = h.id)),
  -- the ground two stated editions draw that no leaf holds: where a unit one edition leaves out meets one
  -- another leaves out, each piece of their common ground no held brick covers, but only a seam between held ground.
  -- A piece that borders ground of either unit lying outside the other and held by none is the edge of ground the
  -- release leaves out (the Caspian, where another edition's coast reaches into it), not a gap. The two editions'
  -- bricks that meet are paired first, through the bricks' index, so held ground is read only for such a pair: a
  -- release of one edition (the mirror) reads none
  touching AS (
    SELECT a.id AS a_id, b.id AS b_id
      FROM bricks a JOIN administrative_divisions ad ON ad.id = a.division_id
      JOIN bricks b ON b.geom && a.geom AND b.parent_brick_id IS NULL AND b.division_id IN (SELECT id FROM out_units)
      JOIN administrative_divisions bd ON bd.id = b.division_id AND bd.provider_id > ad.provider_id
     WHERE a.parent_brick_id IS NULL AND a.division_id IN (SELECT id FROM out_units)),
  gap AS (
    SELECT a.division_id AS a_unit, b.division_id AS b_unit, g.geom
      FROM touching t JOIN bricks a ON a.id = t.a_id JOIN bricks b ON b.id = t.b_id AND ST_Intersects(a.geom, b.geom)
     CROSS JOIN LATERAL (
       SELECT ST_Difference(a.geom, x.h) AS ua, ST_Difference(b.geom, x.h) AS ub
         FROM (SELECT coalesce(ST_Union(h.geom), 'SRID=4326;GEOMETRYCOLLECTION EMPTY'::geometry) AS h
                 FROM canon_region_bricks c JOIN bricks h ON h.id = c.brick_id
                WHERE c.release_id = rel AND (h.geom && a.geom OR h.geom && b.geom)) x) u
     CROSS JOIN LATERAL (SELECT x.geom FROM ST_Dump(ST_CollectionExtract(ST_Intersection(u.ua, u.ub), 3)) x) g
     WHERE geo_area_km2(g.geom) > release_piece_km2()
       AND NOT EXISTS (
         SELECT 1 FROM ST_Dump(ST_CollectionExtract(ST_Collect(ST_Difference(u.ua, b.geom), ST_Difference(u.ub, a.geom)), 3)) e
          WHERE ST_Intersects(e.geom, g.geom) AND geo_area_km2(e.geom) > release_piece_km2()))
  SELECT 'unit in no region', uh.provider_key::text FROM unheld uh WHERE uh.over IS NULL
  UNION ALL
  SELECT 'unit in no region', uh.provider_key || ' at ' || round(ST_X(ST_PointOnSurface(x.geom))::numeric, 3) || ' '
         || round(ST_Y(ST_PointOnSurface(x.geom))::numeric, 3) || ', '
         || trim_scale(round(m.m2::numeric, greatest(0, 1 - floor(log(m.m2::numeric))::int))) || ' m²'
    FROM unheld uh
   CROSS JOIN LATERAL ST_Dump(ST_CollectionExtract(ST_Difference(uh.geom, uh.over), 3)) x
   CROSS JOIN LATERAL (SELECT ST_Area(x.geom) * 111320.0 ^ 2 * cos(radians(ST_Y(ST_PointOnSurface(x.geom)))) AS m2) m
   WHERE uh.over IS NOT NULL AND ST_Area(x.geom) > cut_floor()
  UNION ALL
  SELECT 'added land with no ground', p.piece_id
    FROM canon_added_pieces p WHERE p.release_id = rel AND p.basis <> 'undecided' AND p.own_geometry_id IS NULL
  UNION ALL
  SELECT 'ground two editions draw that no leaf holds',
         ad.provider_key || ' / ' || bd.provider_key || ' at ' || round(ST_X(ST_PointOnSurface(gp.geom))::numeric, 3) || ' '
         || round(ST_Y(ST_PointOnSurface(gp.geom))::numeric, 3) || ', ' || round(geo_area_km2(gp.geom)::numeric, 2) || ' km²'
    FROM gap gp JOIN administrative_divisions ad ON ad.id = gp.a_unit JOIN administrative_divisions bd ON bd.id = gp.b_unit
$$;

-- The release's rules against its editions and its bricks: a rule naming a unit of an edition it does not state, a line
-- that split none, a licence whose parts and named holders differ in number (a step of release_problems()).
CREATE OR REPLACE FUNCTION release_rule_problems(rel smallint) RETURNS TABLE (problem text, subject text)
LANGUAGE sql STABLE AS $$
  SELECT 'rule naming a unit of an edition it does not state', cr.external_id || ': ' || d.provider_key
    FROM canon_rules ru JOIN canon_regions cr ON cr.id = ru.region_id JOIN administrative_divisions d ON d.id = ru.division_id
   WHERE ru.release_id = rel AND d.provider_id NOT IN (SELECT e.provider_id FROM canon_release_editions e WHERE e.release_id = rel)
  UNION ALL
  SELECT 'line that splits nothing', og.ref
    FROM canon_rules ru JOIN own_geometries og ON og.id = ru.own_geometry_id AND og.shape = 'line'
   WHERE ru.release_id = rel AND ru.role = 'include'
     AND NOT EXISTS (SELECT 1 FROM canon_region_bricks c WHERE c.release_id = rel AND c.rule_id = ru.id AND c.region_id = ru.region_id)
  UNION ALL
  SELECT 'licence whose holders do not pair', og.ref || ': licence parts ' || count(*) || ', holders ' || max(h.named)
    FROM canon_rules ru JOIN own_geometries og ON og.id = ru.own_geometry_id
   CROSS JOIN LATERAL licence_holders(og.licence, og.publisher) h
   WHERE ru.release_id = rel AND h.named > 0
   GROUP BY og.ref HAVING bool_or(h.holder IS NULL)
$$;

-- The release's regions against its single-level partition: a leaf with no ground or no country under its own point
-- of view, a Stage 1 cell with ground of its own, a Stage 2 region whose cell is of stage 2 (a step of
-- release_problems()).
CREATE OR REPLACE FUNCTION release_region_problems(rel smallint) RETURNS TABLE (problem text, subject text)
LANGUAGE sql STABLE AS $$
  WITH leaves AS (SELECT region_id FROM release_leaves(rel))
  SELECT 'region with no ground', cr.external_id
    FROM leaves l JOIN canon_regions cr ON cr.id = l.region_id
   WHERE NOT EXISTS (SELECT 1 FROM canon_region_bricks c WHERE c.release_id = rel AND c.region_id = l.region_id)
  UNION ALL
  SELECT 'Stage 1 cell with ground of its own', cr.external_id
    FROM canon_region_releases crr JOIN canon_regions cr ON cr.id = crr.region_id
   WHERE crr.release_id = rel AND crr.region_id NOT IN (SELECT region_id FROM leaves)
     AND EXISTS (SELECT 1 FROM canon_region_bricks c WHERE c.release_id = rel AND c.region_id = crr.region_id)
  UNION ALL
  SELECT 'Stage 2 region whose cell is of stage 2', cr.external_id || ' under ' || pr.external_id
    FROM canon_region_releases crr JOIN canon_region_releases cell ON cell.release_id = rel AND cell.region_id = crr.parent_region_id AND cell.stage = 2
    JOIN canon_regions cr ON cr.id = crr.region_id JOIN canon_regions pr ON pr.id = cell.region_id
   WHERE crr.release_id = rel
  UNION ALL
  SELECT 'leaf with no country under the release''s own point of view', cr.external_id
    FROM leaves l JOIN canon_regions cr ON cr.id = l.region_id
   WHERE NOT EXISTS (SELECT 1 FROM attributions a JOIN canon_releases r ON r.id = a.release_id
                      WHERE a.release_id = rel AND a.region_id = l.region_id AND a.pov_id = r.own_pov_id)
$$;

-- What a region of the release states that its bricks do not show: a lease with no lessee, an area off the stated one
-- by more than 1 %, a correspondence to an earlier release (a step of release_problems()).
CREATE OR REPLACE FUNCTION release_region_statements(rel smallint) RETURNS TABLE (problem text, subject text)
LANGUAGE sql STABLE AS $$
  SELECT 'leased area with no lessee', cr.external_id
    FROM canon_region_releases crr JOIN canon_regions cr ON cr.id = crr.region_id
   WHERE crr.release_id = rel AND crr.basis ~* '^leased' AND crr.lessee_id IS NULL
  UNION ALL
  SELECT 'area off the stated one', cr.external_id || ': ' || round(x.km2::numeric, 1) || ' km² against ' || round(crr.stated_area_km2::numeric, 1)
    FROM canon_region_releases crr JOIN canon_regions cr ON cr.id = crr.region_id
    CROSS JOIN LATERAL (SELECT sum(b.area_km2) AS km2 FROM canon_under(rel, crr.region_id) u
                          JOIN canon_region_bricks c ON c.release_id = rel AND c.region_id = u.region_id JOIN bricks b ON b.id = c.brick_id) x
   WHERE crr.release_id = rel AND crr.stated_area_km2 IS NOT NULL
     AND abs(coalesce(x.km2, 0) - crr.stated_area_km2) > release_off_share() * crr.stated_area_km2
  UNION ALL
  SELECT 'correspondence the bricks do not show', fr.external_id || ' ' || cc.relation || ' ' || tr.external_id
    FROM canon_correspondence cc JOIN canon_regions fr ON fr.id = cc.from_region_id JOIN canon_regions tr ON tr.id = cc.to_region_id
   WHERE cc.to_release_id = rel
     AND NOT CASE cc.relation
               WHEN 'same' THEN cc.from_region_id = cc.to_region_id AND same_bricks(cc.from_release_id, cc.from_region_id, rel, cc.to_region_id)
               WHEN 'equal' THEN same_bricks(cc.from_release_id, cc.from_region_id, rel, cc.to_region_id)
               ELSE EXISTS (SELECT 1 FROM canon_under(cc.from_release_id, cc.from_region_id) u
                              CROSS JOIN LATERAL brick_successors(u.region_id, cc.from_release_id, rel) s
                              JOIN canon_under(rel, cc.to_region_id) v ON v.region_id = s.region_id) END
$$;

-- Each part an own area cut off its donor's main land along a border the two share that no listed piece accounts for,
-- with its point and its size in the canon's measure (a step of release_rough_problems()).
CREATE OR REPLACE FUNCTION release_cut_off_parts(rel smallint)
RETURNS TABLE (region_id int, geom geometry, at geometry, km2 double precision)
LANGUAGE sql STABLE AS $$
  WITH
  -- the ground of each region an own area took from, in its connected parts (ground_parts(), derive_release()'s step 4's);
  -- the largest is its main land. A part is
  -- cut off where an own area cut it along a border the two share: an island the donor had whole, or one a cut left
  -- apart from the outline, is none. The canon keeps a part in a hole of an outline, or one another own area covers
  -- more than 1 % of, and lists none of them
  donors AS (
    SELECT DISTINCT d.donor_region_id AS region_id FROM canon_rule_donors d JOIN canon_rules ru ON ru.id = d.rule_id
      JOIN own_geometries og ON og.id = ru.own_geometry_id AND og.shape = 'area'
     WHERE d.release_id = rel),
  areas AS (
    SELECT og.geom FROM canon_rules ru JOIN own_geometries og ON og.id = ru.own_geometry_id AND og.shape = 'area' WHERE ru.release_id = rel),
  dg AS MATERIALIZED (
    SELECT c.region_id, c.piece_id, b.geom,
           b.cut_side = 'out' AND EXISTS (SELECT 1 FROM own_geometries og WHERE og.id = b.cut_by AND ST_DWithin(og.geom, b.geom, 1e-9)) AS cut,
           gp.part AS k
      FROM (SELECT array_agg(c.brick_id) AS bs, array_agg(c.region_id) AS rs FROM canon_region_bricks c
             WHERE c.release_id = rel AND c.region_id IN (SELECT region_id FROM donors)) a
      CROSS JOIN LATERAL ground_parts(a.bs, a.rs) gp
      JOIN canon_region_bricks c ON c.release_id = rel AND c.brick_id = gp.brick_id JOIN bricks b ON b.id = c.brick_id),
  -- each part's size is read before any part is drawn, and only a part that may be cut off (not the largest, cut, and
  -- listed by no row) is united: never a donor's main land, which no test reads (Russia's, Brazil's, India's)
  parts AS (
    SELECT d.region_id, ST_Union(d.geom) AS geom
      FROM (SELECT dg.region_id, dg.k, bool_or(dg.piece_id IS NOT NULL) AS listed, bool_or(dg.cut) AS cut,
                   rank() OVER (PARTITION BY dg.region_id ORDER BY sum(ST_Area(dg.geom)) DESC, dg.k) AS size_rank
              FROM dg GROUP BY dg.region_id, dg.k) s
      JOIN dg d ON d.region_id = s.region_id AND d.k = s.k
     WHERE s.size_rank > 1 AND s.cut AND NOT s.listed
     GROUP BY d.region_id, d.k)
  SELECT pt.region_id, pt.geom, ST_PointOnSurface(pt.geom) AS at,
         ST_Area(pt.geom) * 111.32 ^ 2 * cos(radians(ST_Y(ST_PointOnSurface(pt.geom)))) AS km2
    FROM parts pt
   WHERE NOT EXISTS (SELECT 1 FROM areas a
                      WHERE a.geom && pt.geom
                        AND (ST_Area(ST_Intersection(a.geom, pt.geom)) > release_off_share() * ST_Area(pt.geom)
                             OR EXISTS (SELECT 1 FROM ST_Dump(a.geom) o
                                         WHERE ST_Covers(ST_MakePolygon(ST_ExteriorRing(o.geom)), ST_PointOnSurface(pt.geom)))))
$$;

-- The cut against the D073 list and the own areas: a part cut off that no listed piece accounts for
-- (release_cut_off_parts()), a listed piece the cut did not produce or off its area, an own area that placed no brick,
-- each but where D074 lets it stay rough (ground_matters(); a step of release_problems()).
CREATE OR REPLACE FUNCTION release_rough_problems(rel smallint) RETURNS TABLE (problem text, subject text)
LANGUAGE sql STABLE AS $$
  WITH
  pieces AS (
    SELECT p.*, x.geom, x.deg2 * 111.32 ^ 2 * cos(radians(ST_Y(p.at))) AS km2 FROM canon_cut_pieces p
      LEFT JOIN LATERAL (SELECT sum(ST_Area(b.geom)) AS deg2, ST_Union(b.geom) AS geom FROM canon_region_bricks c JOIN bricks b ON b.id = c.brick_id
                          WHERE c.release_id = rel AND c.piece_id = p.id) x ON true
     WHERE p.release_id = rel AND above_cut_floor(p.area_km2, p.at)),
  -- each with where a traveller could be (the part, or a listed piece's point and as far as a strip of its area and
  -- inscribed radius can reach from it, or an own area's land) and its size, for D074's test
  rough AS (
    SELECT 'cut-off part no listed piece accounts for' AS problem, cr.external_id || ' at ' || round(ST_X(co.at)::numeric, 3) || ' ' || round(ST_Y(co.at)::numeric, 3) || ', '
             || trim_scale(round(co.km2::numeric, greatest(0, 3 - floor(log(co.km2::numeric))::int))) || ' km²' AS subject,
           co.geom, 0::double precision AS reach, co.km2
      FROM release_cut_off_parts(rel) co JOIN canon_regions cr ON cr.id = co.region_id
    UNION ALL
    SELECT CASE WHEN pc.geom IS NULL THEN 'listed piece the cut did not produce' ELSE 'listed piece off its area' END,
           cr.external_id || ' at ' || round(ST_X(pc.at)::numeric, 3) || ' ' || round(ST_Y(pc.at)::numeric, 3)
           || coalesce(': ' || trim_scale(round(pc.km2::numeric, greatest(0, 3 - floor(log(pc.km2::numeric))::int))) || ' km² against '
                       || trim_scale(round(pc.area_km2::numeric, greatest(0, 3 - floor(log(pc.area_km2::numeric))::int))), ''),
           coalesce(pc.geom, pc.at), CASE WHEN pc.geom IS NULL THEN pc.area_km2 * 1e6 / (2 * greatest(pc.radius_m, 1)) ELSE 0 END,
           greatest(pc.km2, pc.area_km2)
      FROM pieces pc JOIN canon_regions cr ON cr.id = pc.donor_region_id
     WHERE pc.geom IS NULL OR abs(pc.km2 - pc.area_km2) > release_off_share() * pc.area_km2
    UNION ALL
    SELECT 'own area with no brick', og.ref, coalesce(og.land, og.geom), 0, geo_area_km2(coalesce(og.land, og.geom))
      FROM canon_rules ru JOIN own_geometries og ON og.id = ru.own_geometry_id AND og.shape = 'area'
     WHERE ru.release_id = rel AND ru.role = 'include'
       AND NOT EXISTS (SELECT 1 FROM canon_region_bricks c WHERE c.release_id = rel AND c.rule_id = ru.id AND c.region_id = ru.region_id)
       AND NOT own_area_redundant(rel, ru.region_id, coalesce(og.land, og.geom))
    )
  SELECT x.problem, x.subject FROM rough x WHERE ground_matters(x.geom, x.reach, x.km2)
$$;

-- What keeps a release from going live (contract C1, C3): a unit of a provider edition it states (one it does
-- not leave out) with ground no region holds (an edition it does not state is not its universe): the whole unit, or
-- each part over the cut's floor of its brick less the union of the bricks the release holds over it, measured in the
-- plane the cuts are made in, never by adding up areas on the spheroid, which a cut changes (a vertex it adds on a long
-- edge bends the great circle that edge is read as, so the pieces of a unit cut along a parallel do not add up to the
-- unit though they tile it); and a rule naming a unit of an edition it does not state; a piece of land the release adds
-- to a region (D081) that the importer did not merge into its ground (added_land()); ground two stated editions draw and no leaf holds, where both leave out the
-- unit that draws it (GADM's Poland and geoBoundaries' Germany along the Neisse, where their lines part: the canon is a
-- division with no gap), each piece over a hectare that borders no other ground of its two units that no leaf holds, since
-- one that does is the edge of what the release leaves out (the Caspian's shore drawn twice); the release's list of the
-- pieces two units of one edition both draw (D078, release_strips()) where it is wrong: a listed piece whose holder is
-- neither of its two regions, and one whose holder holds no ground at its point where D074's test keeps it
-- (ground_matters()), the piece the derivation gave by the longer border being a note; an own geometry whose licence's parts and named holders differ in
-- number, so neither is paired with the other (licence_holders()); a region with no ground,
-- a Stage 1 cell with ground of its own, and a Stage 2 region whose cell is of stage 2 (R005, V002: the leaves are the
-- release's single-level partition, and a cell only groups them; the key holds a cell to the release); a line that
-- split none (read from what placed each brick, never from a brick's name); an own area that placed no brick (its outline met none of its donors' units and its land lies wholly on
-- units) but where its rule's region already holds its ground (own_area_redundant(): a note of release_notes(), never a
-- problem), and the D073 list against the cut: a part an own area cut off its donor's main land that no listed
-- piece accounts for, a listed piece the cut did not produce, and one whose part is off its area by more than 1 % (the
-- canon's measure: square degrees at the row's latitude, 111.32 km a degree, written to four figures), each but where
-- D074 (R060) lets it stay rough: under 1 km² with no place a traveller can tick within 1 km of it (place_tickable(),
-- a serial site's component as any other), where which neighbour holds it changes nothing a traveller does; a listed
-- part under the cut's floor is one no cut keeps (above_cut_floor()), and is none;
-- a leased area that names no lessee (D047); a leaf its own point of view gives no row; a region whose bricks are off
-- its stated area by more than 1 %; a correspondence row whose geometry the bricks do not show (same or equal on
-- different bricks, redrawn on bricks that share none); a derivation older than what the release now states
-- (Ireland's rule made an exclude after it, the bricks still follow the include); for a backfill, ground the live
-- backfill of its year holds and it leaves out by more than brick_allowance() of a leaf, since publishing it withdraws
-- that one (release_goes_live(): a backfill is its year's release, D049); a package the canon marks as no release
-- (draft), derived and checked as any, never live; a land edition it states cleaned with another snapping distance
-- than its manifest states, or not cleaned (D079: the units a release is cut from are the cleaned coverage). Each a set.
-- Its steps, each a function the planner inlines into this one statement: release_record_problems(),
-- release_unheld_ground(), release_rule_problems(), release_region_problems(), release_region_statements(),
-- release_rough_problems(), and release_strips()'s rows that block.
CREATE OR REPLACE FUNCTION release_problems(rel smallint) RETURNS TABLE (problem text, subject text)
LANGUAGE sql STABLE SET plan_cache_mode = force_custom_plan AS $$
  SELECT * FROM release_record_problems(rel)
  UNION ALL
  SELECT * FROM release_unheld_ground(rel)
  UNION ALL
  SELECT * FROM release_rule_problems(rel)
  UNION ALL
  SELECT * FROM release_region_problems(rel)
  UNION ALL
  SELECT * FROM release_region_statements(rel)
  UNION ALL
  SELECT * FROM release_rough_problems(rel)
  UNION ALL
  SELECT x.problem, x.subject FROM release_strips(rel) x WHERE x.blocks
$$;

-- The pieces of a release D074 lets stay rough that a traveller does something near (R060, its test 3): each listed
-- D073 part under 1 km² and over the cut's floor with a place a traveller can tick within 1 km of it (place_tickable(),
-- a serial site's component as any other; its ground where the cut produced it, else its point), the place and how
-- far. Only the consumer knows its catalogue's points, and the canon fixes such a piece by hand once one lies within
-- 1 km of it, so the release's check shows each as an ask to the canon, never as a fix here; the release goes live with
-- them, the automatic rule's outcome standing until a release fixes it (D074).
CREATE OR REPLACE FUNCTION rough_pieces_near_places(rel smallint)
RETURNS TABLE (piece_id int, donor text, receiver text, area_km2 double precision, place_id int, distance_m double precision)
LANGUAGE sql STABLE AS $$
  WITH pc AS (
    SELECT p.id, p.donor_region_id, p.receiver_region_id, p.area_km2, coalesce(x.geom, p.at) AS geom
      FROM canon_cut_pieces p
      LEFT JOIN LATERAL (SELECT ST_Union(b.geom) AS geom FROM canon_region_bricks c JOIN bricks b ON b.id = c.brick_id
                          WHERE c.release_id = rel AND c.piece_id = p.id) x ON true
     WHERE p.release_id = rel AND p.area_km2 < rough_ground_km2() AND above_cut_floor(p.area_km2, p.at))
  SELECT pc.id, dn.external_id::text, rc.external_id::text, pc.area_km2, pl.id, ST_Distance(pl.location::geography, pc.geom::geography)
    FROM pc JOIN canon_regions dn ON dn.id = pc.donor_region_id JOIN canon_regions rc ON rc.id = pc.receiver_region_id
    JOIN places pl ON pl.merged_into_id IS NULL
     AND pl.location && ST_Expand(pc.geom, reach_deg(rough_ground_m(), ST_Y(ST_PointOnSurface(pc.geom))))
   WHERE ST_DWithin(pl.location::geography, pc.geom::geography, rough_ground_m())
     AND place_tickable(pl.id)
$$;

-- What a release's check reports beside its problems, none of which keeps it from going live: an own area
-- that placed no brick because its rule's region already holds its ground (own_area_redundant(): Northern Bhutan in
-- Kurtoed, Hans Island in Qaasuitsup, on GADM 4.1), its rule kept for a substrate that draws the units otherwise; each
-- piece two regions' units of one edition both draw, held by D078's longer border on an edition no one cleaned,
-- listed with its area (D074: nothing dropped silently), whose ground D078 decides whatever stands near it: a place
-- that comes to stand on it is asked its side, never placed by millimetres (place_places(), step 2); and a listed piece
-- held otherwise than the release states that D074 lets stay rough (release_strips()); and each piece of land the
-- release adds that it gives no region yet (D081: undecided), a gap counted nowhere.
-- The admin reads them with the problems before publishing.
CREATE OR REPLACE FUNCTION release_notes(rel smallint) RETURNS TABLE (note text, subject text)
LANGUAGE sql STABLE AS $$
  SELECT 'own area its region already holds', og.ref::text
    FROM canon_rules ru JOIN own_geometries og ON og.id = ru.own_geometry_id AND og.shape = 'area'
   WHERE ru.release_id = rel AND ru.role = 'include'
     AND NOT EXISTS (SELECT 1 FROM canon_region_bricks c WHERE c.release_id = rel AND c.rule_id = ru.id AND c.region_id = ru.region_id)
     AND own_area_redundant(rel, ru.region_id, coalesce(og.land, og.geom))
  UNION ALL
  SELECT x.problem, x.subject FROM release_strips(rel) x WHERE NOT x.blocks
  UNION ALL
  -- land the release adds to no region yet (D081's undecided pieces): a gap it reports, counted nowhere
  SELECT 'added land no region holds yet', p.piece_id || ', ' || p.area_km2 || ' km2'
    FROM canon_added_pieces p WHERE p.release_id = rel AND p.basis = 'undecided'
$$;
