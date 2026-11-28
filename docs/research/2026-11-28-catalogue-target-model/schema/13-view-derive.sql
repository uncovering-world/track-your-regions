-- model.sql § 13, a view's derivation from external ids (derive_view() and its steps), the ground and outline of its
--   regions.

-- derive_view()'s work tables, a row type each, as derive_release()'s.
DO $$ BEGIN
    IF to_regtype('view_scope_row') IS NULL THEN
        CREATE TYPE view_scope_row AS (id int, depth int, ended boolean);
        CREATE TYPE view_was_c_row AS (region_id int, canon_region_id int, whole boolean);
        CREATE TYPE view_was_b_row AS (region_id int, brick_id bigint);
        CREATE TYPE view_leaf_row AS (region_id int, leaf int);
        CREATE TYPE view_own_row AS (region_id int, brick_id bigint, rel_brick bigint, leaf int, drawn boolean);
        CREATE TYPE view_stand_row AS (region_id int, leaf int, stands boolean);
        CREATE TYPE view_hold_row AS (region_id int, brick_id bigint, rel_brick bigint, leaf int, sliver boolean);
        CREATE TYPE view_new_c_row AS (region_id int, canon_region_id int, whole boolean);
        CREATE TYPE view_new_b_row AS (region_id int, brick_id bigint, canon_region_id int);
        CREATE TYPE view_dc_row AS (region_id int, canon_region_id int);
        CREATE TYPE view_db_row AS (region_id int, brick_id bigint);
    END IF;
END $$;
-- Derives a view's ground against a release (ADR-0219 d4): each region's
-- own holdings from its members by their external ids, then its subtree's, then the canon leaves they reach, whole or
-- in part. A member on a canon region the release holds holds that region's leaves whole, and no brick; one the
-- release does not hold (the mirror's ids after the first release, a closed Artsakh) holds the bricks it had in the
-- last release that held it, as this one holds them (member_bricks). A member on a unit of an edition the release
-- is cut from holds the release's bricks of it and of the units under it, the ground it shares with another provider's
-- unit among them (cut in by it), clipped to a canon region where it says so; on a unit of an edition the
-- release is not cut from (geoBoundaries' Berlin, in a release of GADM's Germany alone), the release's ground inside
-- the unit's, cut by it as a release cuts two providers' overlap. A
-- member's cut keeps what lies inside the own geometry, cut as a release cuts, so the same cut is the same brick. A
-- drawing alone, a region drawn by hand, cuts every brick under it the same way and keeps every piece, so the
-- City of London (2.9 km2, a tenth of a percent of the London leaf) lists St Paul's; it reaches a leaf it holds in
-- part when at least brick_allowance() of the leaf lies inside it or of the drawing lies on the leaf (ADR-0224 d4,
-- #2579: the City on London, Monaco under a drawn Cote d'Azur; never a shoreline's sliver of a third oblast). A
-- member counts on the days its period holds, read on the day derived; the daily marking derives the view again
-- on the day a bound passes (mark_bounds_passed: Croatia into a Schengen area on 2023-01-01). Per leaf: whole when a member or
-- an open child holds it whole, or holds every brick of it, a brick held in pieces counting as held when they leave at
-- most brick_allowance() of it out (ADR-0225 d32's gap); a leaf held whole keeps no brick. A closed region keeps
-- its own members' ground and gives its parent none. touched names the regions a write changed (dirty_views): those
-- and their ancestors are derived and the view's other regions keep their rows, so a regroup of ten countries costs
-- what their two continents hold, not what the world holds; NULL derives the whole view, as a view derived against
-- another release always is. It derives against the release readers read (current_release()) and no other, and
-- stamps it on the view (derived_release_id), the one home of a view's release. What moved is handed on: the places
-- on a leaf or a brick whose holding changed (every leaf, when the release changed), and those a statement places on
-- a view's region, get their pairs again (derive_view_pairs); those inside a brick cut here for the first time are
-- marked, so settle gives them the new brick. The outline of exactly the regions whose ground changed, and of every
-- region above one, is cleared: a regroup clears the continents it moved, a member's end the region it left, a
-- release only the regions on a leaf it redrew. It queues no computation: a geometry is computed only on an admin's
-- ask (ADR-0122 d4), and the view names the regions it lacks meanwhile (view_regions_lacking_ground()), each drawn by its
-- last shape until then (draw_region_sets()). Its caller holds the placement lock alone (refresh_world_view_ground());
-- it takes the view's lock first (lock_space('view') with the view's id), so two derivations of a view take turns; the
-- geometry computation takes no lock and writes no outline whose ground a derivation changed (the outline's epoch,
-- compute_region_outlines()), so a save never waits on it (ADR-0122). Run by refresh_world_view_ground() at the commit
-- of a transaction that marked the view.
-- Its steps are functions of their own, as settle()'s are: derive_view_scope(), derive_view_members(),
-- derive_view_cuts(), derive_view_holdings() (by depth: derive_view_hold(), derive_view_leaves(), derive_view_store()),
-- derive_view_changes() and derive_view_outlines(), over the work tables
-- the call made (view_scope: the regions derived); a step reads what the steps before it wrote, so none is called but
-- by derive_view(), and each runs as tyr_settle, closed to the application (§ 17).
CREATE OR REPLACE FUNCTION derive_view(world_view int, touched int[] DEFAULT NULL) RETURNS integer
LANGUAGE plpgsql SET plan_cache_mode = force_custom_plan AS $$
DECLARE
  r smallint;
  was smallint;
  day int := today_day();
  n integer := 0;
  before bigint;
  scoped boolean;
BEGIN
  PERFORM pg_advisory_xact_lock(lock_space('view'), world_view);
  r := current_release();
  was := (SELECT w.derived_release_id FROM world_views w WHERE w.id = world_view);
  scoped := touched IS NOT NULL AND r IS NOT NULL AND was = r;
  -- its own work tables (own_work_tables(), as settle()'s), made once a session and emptied per call
  IF NOT own_work_tables('view_scope', 'view_was_c', 'view_was_b', 'view_leaf', 'view_own', 'view_stand',
                         'view_hold', 'view_new_c', 'view_new_b', 'view_dc', 'view_db') THEN
    CREATE TEMP TABLE view_scope OF view_scope_row (PRIMARY KEY (id), depth WITH OPTIONS NOT NULL, ended WITH OPTIONS NOT NULL) ON COMMIT DELETE ROWS;
    CREATE TEMP TABLE view_was_c OF view_was_c_row ON COMMIT DELETE ROWS;
    CREATE TEMP TABLE view_was_b OF view_was_b_row ON COMMIT DELETE ROWS;
    CREATE TEMP TABLE view_leaf OF view_leaf_row (PRIMARY KEY (region_id, leaf)) ON COMMIT DELETE ROWS;
    CREATE TEMP TABLE view_own OF view_own_row (PRIMARY KEY (region_id, brick_id), rel_brick WITH OPTIONS NOT NULL, leaf WITH OPTIONS NOT NULL,
                                                drawn WITH OPTIONS NOT NULL) ON COMMIT DELETE ROWS;
    CREATE TEMP TABLE view_stand OF view_stand_row (PRIMARY KEY (region_id, leaf), stands WITH OPTIONS NOT NULL) ON COMMIT DELETE ROWS;
    CREATE TEMP TABLE view_hold OF view_hold_row ON COMMIT DELETE ROWS;
    CREATE TEMP TABLE view_new_c OF view_new_c_row (PRIMARY KEY (region_id, canon_region_id)) ON COMMIT DELETE ROWS;
    CREATE TEMP TABLE view_new_b OF view_new_b_row (PRIMARY KEY (region_id, brick_id)) ON COMMIT DELETE ROWS;
    CREATE TEMP TABLE view_dc OF view_dc_row ON COMMIT DELETE ROWS;
    CREATE TEMP TABLE view_db OF view_db_row ON COMMIT DELETE ROWS;
  END IF;
  PERFORM plpgsql_check_pragma('table: view_scope(LIKE view_scope_row)', 'table: view_was_c(LIKE view_was_c_row)',
                               'table: view_was_b(LIKE view_was_b_row)', 'table: view_leaf(LIKE view_leaf_row)',
                               'table: view_own(LIKE view_own_row)', 'table: view_stand(LIKE view_stand_row)',
                               'table: view_hold(LIKE view_hold_row)', 'table: view_new_c(LIKE view_new_c_row)',
                               'table: view_new_b(LIKE view_new_b_row)', 'table: view_dc(LIKE view_dc_row)',
                               'table: view_db(LIKE view_db_row)');
  DELETE FROM view_scope; DELETE FROM view_was_c; DELETE FROM view_was_b; DELETE FROM view_leaf; DELETE FROM view_own;
  DELETE FROM view_stand; DELETE FROM view_hold; DELETE FROM view_new_c; DELETE FROM view_new_b;
  DELETE FROM view_dc; DELETE FROM view_db;
  -- 1. the scope: the regions derived (those touched and every region above one, or the whole view) and what they
  --    held before
  PERFORM derive_view_scope(world_view, touched, scoped);
  SELECT coalesce(max(id), 0) INTO before FROM bricks;
  IF r IS NULL THEN
    DELETE FROM region_bricks rb USING view_scope s WHERE rb.region_id = s.id;
    DELETE FROM region_canon rc USING view_scope s WHERE rc.region_id = s.id;
  ELSE
    -- 2. what the members on a canon region or on a unit hold: a held region's leaves whole, else the release's bricks
    PERFORM derive_view_members(r, day);
    -- 3. members with a cut, and drawings alone: the inside of each brick under them; a drawing's reach of each leaf
    PERFORM derive_view_cuts(r, day);
    -- 4. deepest first: what each region and its open children hold, by leaf, written as a difference
    n := derive_view_holdings(r);
  END IF;
  -- 5. what changed, handed on: the view's release stamped, and the places that moved paired again
  PERFORM derive_view_changes(world_view, r, was);
  -- 6. the outlines whose ground changed cleared, with every region above one
  PERFORM derive_view_outlines(touched, r, was);
  -- the places in the bricks cut here for the first time get them (settle, at the commit)
  PERFORM mark_places(ARRAY(
    SELECT DISTINCT pb.place_id FROM bricks nb JOIN place_bricks pb ON pb.brick_id = nb.parent_brick_id
     WHERE nb.id > before), true);
  RETURN n;
END $$;

-- derive_view()'s step 1: the regions derived (view_scope: those touched and every region above one, or, when the
-- view is not scoped, every region of the view, each with its depth and whether it is closed), and what they held
-- before (view_was_c, view_was_b), so only the difference is written and what moved is handed on.
CREATE OR REPLACE FUNCTION derive_view_scope(world_view int, touched int[], scoped boolean) RETURNS void
LANGUAGE plpgsql SET plan_cache_mode = force_custom_plan AS $$
BEGIN
  PERFORM plpgsql_check_pragma('table: view_scope(LIKE view_scope_row)', 'table: view_was_c(LIKE view_was_c_row)',
                               'table: view_was_b(LIKE view_was_b_row)');
  INSERT INTO view_scope
  WITH RECURSIVE t(id, depth, ended) AS (
      SELECT g.id, 0, g.ended FROM regions g
        LEFT JOIN regions p ON p.id = g.parent_region_id AND p.world_view_id = world_view
       WHERE g.world_view_id = world_view AND p.id IS NULL
      UNION ALL
      SELECT c.id, t.depth + 1, c.ended FROM t JOIN regions c ON c.parent_region_id = t.id AND c.world_view_id = world_view),
  up(id) AS (
      SELECT x FROM unnest(touched) x
      UNION
      SELECT g.parent_region_id FROM up JOIN regions g ON g.id = up.id WHERE g.parent_region_id IS NOT NULL)
  SELECT t.id, t.depth, t.ended FROM t WHERE NOT scoped OR t.id IN (SELECT id FROM up);
  -- the scope's own size for the planner: a cell's save scopes two regions, and every step below planned for a table of
  -- no statistics read each member of every view and every canon region to find a cell's ten
  ANALYZE view_scope;
  -- what the scope held before, so only the difference is written and what moved is handed on
  INSERT INTO view_was_c SELECT rc.region_id, rc.canon_region_id, rc.whole FROM region_canon rc JOIN view_scope s ON s.id = rc.region_id;
  INSERT INTO view_was_b SELECT rb.region_id, rb.brick_id FROM region_bricks rb JOIN view_scope s ON s.id = rb.region_id;
END $$;

-- derive_view()'s step 2: what the members on a canon region or on a unit hold, read on the day derived: a canon
-- region the release holds, its leaves whole (view_leaf); one it does not hold, the bricks it had as this release
-- holds them; a unit of an edition the release is cut from, the release's bricks of it and of the units under it,
-- clipped to a canon region where the member says so (view_own).
CREATE OR REPLACE FUNCTION derive_view_members(r smallint, day int) RETURNS void
LANGUAGE plpgsql SET plan_cache_mode = force_custom_plan AS $$
BEGIN
  PERFORM plpgsql_check_pragma('table: view_scope(LIKE view_scope_row)', 'table: view_leaf(LIKE view_leaf_row)',
                               'table: view_own(LIKE view_own_row)');
  -- members on a canon region the release holds: its leaves, whole
  INSERT INTO view_leaf
  SELECT DISTINCT rm.region_id, u.region_id
    FROM region_members rm JOIN view_scope g ON g.id = rm.region_id
    JOIN canon_regions cr ON cr.external_id = rm.canon_external_id
    CROSS JOIN LATERAL canon_under(r, cr.id) u
   WHERE rm.cut_key IS NULL AND rm.valid @> day
     AND EXISTS (SELECT 1 FROM canon_region_bricks c WHERE c.release_id = r AND c.region_id = u.region_id);
  -- each brick a member holds, with the release's brick it is or was cut from, that brick's leaf, and whether a
  -- drawing alone holds it
  -- members on a canon region the release does not hold: the bricks it had, as this release holds them
  -- (the view's members first, materialized: a plan driven from every region the release lacks walked the bricks of
  -- all 4,001 of the mirror's)
  INSERT INTO view_own
  WITH m AS MATERIALIZED (
    SELECT rm.region_id, cr.id AS canon_id
      FROM region_members rm JOIN view_scope g ON g.id = rm.region_id
      JOIN canon_regions cr ON cr.external_id = rm.canon_external_id
     WHERE rm.cut_key IS NULL AND rm.valid @> day
       AND NOT EXISTS (SELECT 1 FROM canon_region_releases x WHERE x.release_id = r AND x.region_id = cr.id))
  SELECT DISTINCT m.region_id, c.brick_id, c.brick_id, c.region_id, false
    FROM m CROSS JOIN LATERAL member_bricks(m.canon_id, r) mbk
    JOIN canon_region_bricks c ON c.release_id = r AND c.brick_id = mbk.brick_id
  ON CONFLICT DO NOTHING;
  -- members on a unit: the release's bricks cut from it or from a unit under it, clipped to a canon region. Each step
  -- narrows the one before (the members and their units materialized, then those units' bricks, each a probe of the
  -- release's), so the plan never starts from the release's whole brick set (every brick of the world) and never depends on the
  -- statistics a release just written has yet to get.
  INSERT INTO view_own
  WITH m AS MATERIALIZED (
    SELECT rm.region_id, top.id AS top_id, rm.clip_external_id
      FROM region_members rm JOIN view_scope g ON g.id = rm.region_id
      JOIN administrative_divisions top ON top.provider_id = rm.provider_id AND top.provider_key = rm.provider_key
     WHERE rm.cut_key IS NULL AND rm.valid @> day
       AND EXISTS (SELECT 1 FROM canon_release_editions e WHERE e.release_id = r AND e.provider_id = rm.provider_id)),
  u AS MATERIALIZED (
    SELECT m.region_id, m.clip_external_id, dn.id FROM m CROSS JOIN LATERAL unit_subtree(m.top_id) dn(id)),
  ub AS (
    SELECT u.region_id, u.clip_external_id, b.id AS brick_id FROM u JOIN bricks b ON b.division_id = u.id
    UNION
    -- the ground another provider's unit shares with it, which hangs from that unit's brick, cut in by this one
    SELECT u.region_id, u.clip_external_id, k.id FROM u CROSS JOIN LATERAL (
      WITH RECURSIVE k(id) AS (SELECT b.id FROM bricks b WHERE b.cut_by_unit = u.id AND b.cut_side = 'in'
                               UNION SELECT c.id FROM k JOIN bricks c ON c.parent_brick_id = k.id)
      SELECT id FROM k) k
    UNION
    -- the land a release adds where no unit draws any, attached to the unit (D081: Venice under Veneto)
    SELECT u.region_id, u.clip_external_id, b.id FROM u JOIN own_geometries og ON og.attaches_to = u.id
      JOIN bricks b ON b.own_geometry_id = og.id)
  SELECT DISTINCT ub.region_id, crb.brick_id, crb.brick_id, crb.region_id, false
    FROM ub CROSS JOIN LATERAL (SELECT c.brick_id, c.region_id FROM canon_region_bricks c
                                 WHERE c.release_id = r AND c.brick_id = ub.brick_id OFFSET 0) crb
   WHERE ub.clip_external_id IS NULL OR crb.region_id IN (SELECT k.region_id FROM canon_under_key(r, ub.clip_external_id) k)
  ON CONFLICT DO NOTHING;
END $$;

-- derive_view_cuts()'s members of the views in scope that cut: each by an own geometry, and each on a unit of an
-- edition the release is not cut from, by that unit's ground as its provider's leaves draw it; a member drawn when it
-- names no canon region and no unit. A unit's ground is a union of its leaves' bricks (a country's: seconds), so the
-- members it is computed for are chosen first, in scope and off the release's editions, and the union runs for them
-- alone: a plan that joins the scope or the editions after the union computes it for members it then drops.
CREATE OR REPLACE FUNCTION view_cut_members(r smallint, day int)
RETURNS TABLE (region_id int, g geometry, og_id int, cut_unit int, canon_external_id text, provider_id smallint, provider_key text,
               clip_external_id text, drawn boolean, g_m2 double precision)
LANGUAGE plpgsql STABLE AS $$
#variable_conflict use_column
BEGIN
  PERFORM plpgsql_check_pragma('table: view_scope(LIKE view_scope_row)');
  RETURN QUERY
  SELECT mm.region_id, og.geom AS g, og.id AS og_id, NULL::int AS cut_unit, mm.canon_external_id::text, mm.provider_id, mm.provider_key::text,
         mm.clip_external_id::text, mm.canon_external_id IS NULL AND mm.provider_key IS NULL AS drawn,
         ST_Area(og.geom::geography) AS g_m2
    FROM region_members mm JOIN view_scope vs ON vs.id = mm.region_id
    JOIN own_geometries og ON og.key = mm.cut_key AND og.sha256 = mm.cut_sha256
   WHERE mm.valid @> day
  UNION ALL
  -- members on a unit of an edition the release is not cut from: its ground, as its provider's leaves draw it
  (WITH off AS MATERIALIZED (
     SELECT mm.region_id, top.id AS top, mm.clip_external_id::text AS clip
       FROM region_members mm JOIN view_scope vs ON vs.id = mm.region_id
       JOIN administrative_divisions top ON top.provider_id = mm.provider_id AND top.provider_key = mm.provider_key
      WHERE mm.cut_key IS NULL AND mm.valid @> day
        AND NOT EXISTS (SELECT 1 FROM canon_release_editions e WHERE e.release_id = r AND e.provider_id = mm.provider_id))
   SELECT off.region_id, ug.g, NULL::int, off.top, NULL::text, NULL::smallint, NULL::text, off.clip, false, NULL::double precision
     FROM off
    CROSS JOIN LATERAL (
      SELECT ST_Union(w.geom) AS g FROM bricks w
       WHERE w.parent_brick_id IS NULL AND w.division_id IN (SELECT s.id FROM unit_subtree(off.top) s(id))) ug
    WHERE ug.g IS NOT NULL);
END $$;

-- derive_view()'s step 3: members with a cut, and drawings alone: the inside of each brick under them, every piece
-- kept (view_own), and a drawing's reach of each leaf it touches (view_stand); a member on a unit of an edition the
-- release is not cut from cuts the release's ground by the unit's.
CREATE OR REPLACE FUNCTION derive_view_cuts(r smallint, day int) RETURNS void
LANGUAGE plpgsql SET plan_cache_mode = force_custom_plan AS $$
DECLARE
  mb record;
BEGIN
  PERFORM plpgsql_check_pragma('table: view_own(LIKE view_own_row)', 'table: view_stand(LIKE view_stand_row)');
  FOR mb IN
    SELECT * FROM view_cut_members(r, day)
  LOOP
    -- the release's bricks under the member (of its canon region, its unit, its clip), each cut by it where it does
    -- not cover it, then held by the region; a drawing alone stands on a leaf it covers brick_allowance() of
    WITH hit AS MATERIALIZED (
      SELECT * FROM member_hits(r, mb.g, mb.canon_external_id, mb.provider_id, mb.provider_key, mb.clip_external_id)),
    cut AS MATERIALIZED (
      SELECT h.leaf, h.rel_brick, ST_Area(h.part::geography) AS inside_m2,
             CASE WHEN h.covers THEN h.rel_brick
                  ELSE (SELECT k.brick_id FROM add_cut_bricks(h.rel_brick, mb.og_id, mb.cut_unit, r, 'in') k) END AS brick_id
        FROM hit h WHERE ST_Area(h.part) > cut_floor()),
    -- a brick the region holds already is drawn only where every member holding it is; a leaf stands where one does
    -- (an update of what the statement found, an insert of the rest: the work tables' keys are not the checker's)
    own_was AS (
      UPDATE view_own o SET drawn = o.drawn AND mb.drawn FROM cut c WHERE o.region_id = mb.region_id AND o.brick_id = c.brick_id),
    own AS (
      INSERT INTO view_own (region_id, brick_id, rel_brick, leaf, drawn)
      SELECT DISTINCT mb.region_id, c.brick_id, c.rel_brick, c.leaf, mb.drawn FROM cut c
       WHERE NOT EXISTS (SELECT 1 FROM view_own o WHERE o.region_id = mb.region_id AND o.brick_id = c.brick_id)),
    stand AS MATERIALIZED (
      SELECT c.leaf, sum(c.inside_m2) >= brick_allowance() * l.m2 OR sum(c.inside_m2) >= brick_allowance() * mb.g_m2 AS stands
        FROM cut c
       CROSS JOIN LATERAL (SELECT sum(b2.area_km2) * 1e6 AS m2 FROM canon_region_bricks c2 JOIN bricks b2 ON b2.id = c2.brick_id
                            WHERE c2.release_id = r AND c2.region_id = c.leaf) l
       WHERE mb.drawn
       GROUP BY c.leaf, l.m2),
    stand_was AS (
      UPDATE view_stand s SET stands = s.stands OR st.stands FROM stand st WHERE s.region_id = mb.region_id AND s.leaf = st.leaf)
    INSERT INTO view_stand (region_id, leaf, stands)
    SELECT mb.region_id, st.leaf, st.stands FROM stand st
     WHERE NOT EXISTS (SELECT 1 FROM view_stand s WHERE s.region_id = mb.region_id AND s.leaf = st.leaf);
  END LOOP;
END $$;

-- derive_view_cuts()'s reach of one member's shape g: the release's bricks it meets, of its canon region, its unit and
-- its clip where it names them, each with its leaf, whether g covers it, and the part of it g holds.
CREATE OR REPLACE FUNCTION member_hits(r smallint, g geometry, canon_key text, provider smallint, unit_key text, clip_key text)
RETURNS TABLE (rel_brick bigint, leaf int, covers boolean, part geometry)
LANGUAGE sql STABLE AS $$
  SELECT b.id, crb.region_id, ST_Covers(g, b.geom), ST_CollectionExtract(ST_Intersection(b.geom, g), 3)
    FROM canon_region_bricks crb JOIN bricks b ON b.id = crb.brick_id
   WHERE crb.release_id = r AND b.geom && g AND ST_Intersects(b.geom, g)
     AND (canon_key IS NULL OR crb.region_id IN (SELECT k.region_id FROM canon_under_key(r, canon_key) k))
     AND (unit_key IS NULL
          OR b.division_id IN (SELECT s.id FROM administrative_divisions dv CROSS JOIN LATERAL unit_subtree(dv.id) s(id)
                                WHERE dv.provider_id = provider AND dv.provider_key = unit_key))
     AND (clip_key IS NULL OR crb.region_id IN (SELECT k.region_id FROM canon_under_key(r, clip_key) k))
$$;

-- derive_view()'s step 4, deepest first: what each region and its open children hold, by leaf; a child's leaf held
-- whole is whole here, and only a leaf it holds in part is counted again, from the bricks the children hold of it;
-- each depth written as a difference against what its regions hold. Returns the rows it wrote.
CREATE OR REPLACE FUNCTION derive_view_holdings(r smallint) RETURNS integer
LANGUAGE plpgsql SET plan_cache_mode = force_custom_plan AS $$
DECLARE
  n integer := 0;
  d integer;
BEGIN
  PERFORM plpgsql_check_pragma('table: view_scope(LIKE view_scope_row)');
  FOR d IN SELECT DISTINCT s.depth FROM view_scope s ORDER BY 1 DESC LOOP
    PERFORM derive_view_hold(r, d);
    PERFORM derive_view_leaves(r, d);
    n := n + derive_view_store(d);
  END LOOP;
  RETURN n;
END $$;

-- derive_view_holdings()'s holding at one depth d: each brick each region of the scope there holds, from its own
-- members and its open children, by leaf (view_hold).
CREATE OR REPLACE FUNCTION derive_view_hold(r smallint, d int) RETURNS void
LANGUAGE plpgsql SET plan_cache_mode = force_custom_plan AS $$
BEGIN
  PERFORM plpgsql_check_pragma('table: view_scope(LIKE view_scope_row)', 'table: view_own(LIKE view_own_row)',
                               'table: view_stand(LIKE view_stand_row)', 'table: view_hold(LIKE view_hold_row)');
  TRUNCATE view_hold;
  INSERT INTO view_hold
  SELECT vo.region_id, vo.brick_id, vo.rel_brick, vo.leaf, vo.drawn AND NOT coalesce(st.stands, false)
    FROM view_own vo JOIN view_scope s ON s.id = vo.region_id AND s.depth = d
    LEFT JOIN view_stand st ON st.region_id = vo.region_id AND st.leaf = vo.leaf
  UNION ALL
  SELECT s.id, rb.brick_id, coalesce(c0.brick_id, b.parent_brick_id), rb.canon_region_id,
         NOT EXISTS (SELECT 1 FROM region_canon x WHERE x.region_id = c.id AND x.canon_region_id = rb.canon_region_id)
    FROM view_scope s JOIN regions c ON c.parent_region_id = s.id AND NOT c.ended
    JOIN region_bricks rb ON rb.region_id = c.id JOIN bricks b ON b.id = rb.brick_id
    LEFT JOIN canon_region_bricks c0 ON c0.release_id = r AND c0.brick_id = rb.brick_id
   WHERE s.depth = d AND NOT s.ended;
END $$;

-- derive_view_holdings()'s leaves at one depth d: the leaves each region there holds whole or in part (view_new_c) and
-- the bricks of those it holds in part (view_new_b).
CREATE OR REPLACE FUNCTION derive_view_leaves(r smallint, d int) RETURNS void
LANGUAGE plpgsql SET plan_cache_mode = force_custom_plan AS $$
BEGIN
  PERFORM plpgsql_check_pragma('table: view_scope(LIKE view_scope_row)', 'table: view_leaf(LIKE view_leaf_row)',
                               'table: view_hold(LIKE view_hold_row)', 'table: view_new_c(LIKE view_new_c_row)',
                               'table: view_new_b(LIKE view_new_b_row)');
  TRUNCATE view_new_c, view_new_b;
  INSERT INTO view_new_c (region_id, canon_region_id, whole)
  WITH lw AS (
    SELECT vl.region_id, vl.leaf FROM view_leaf vl JOIN view_scope s ON s.id = vl.region_id AND s.depth = d
    UNION
    SELECT s.id, x.canon_region_id FROM view_scope s JOIN regions c ON c.parent_region_id = s.id AND NOT c.ended
      JOIN region_canon x ON x.region_id = c.id AND x.whole
     WHERE s.depth = d AND NOT s.ended),
  -- each brick of a leaf held in part: held when it is held as it is, or its pieces leave at most
  -- brick_allowance() of it out (ADR-0225 d32)
  pb AS (
    SELECT h.region_id, h.leaf, h.rel_brick, bool_and(h.sliver) AS sliver,
           CASE WHEN bool_or(h.brick_id = h.rel_brick) THEN true
                WHEN count(DISTINCT h.brick_id) = 1 THEN max(pc.area_km2) >= (1 - brick_allowance()) * rb.area_km2
                ELSE geo_area_km2(ST_Multi(ST_CollectionExtract(ST_UnaryUnion(ST_Collect(pc.geom)), 3))) >= (1 - brick_allowance()) * rb.area_km2
           END AS held
      FROM view_hold h JOIN bricks pc ON pc.id = h.brick_id JOIN bricks rb ON rb.id = h.rel_brick
     WHERE NOT EXISTS (SELECT 1 FROM lw WHERE lw.region_id = h.region_id AND lw.leaf = h.leaf)
     GROUP BY h.region_id, h.leaf, h.rel_brick, rb.area_km2),
  pl AS (SELECT pb.region_id, pb.leaf, count(*) FILTER (WHERE pb.held) AS held, bool_and(pb.sliver) AS sliver FROM pb GROUP BY 1, 2),
  sz AS (SELECT c.region_id AS leaf, count(*) AS n FROM canon_region_bricks c
          WHERE c.release_id = r AND c.region_id IN (SELECT pl.leaf FROM pl) GROUP BY 1)
  SELECT lw.region_id, lw.leaf, true FROM lw
  UNION ALL
  SELECT pl.region_id, pl.leaf, pl.held = sz.n FROM pl JOIN sz ON sz.leaf = pl.leaf
   WHERE pl.held = sz.n OR NOT pl.sliver;
  -- the bricks of the leaves held in part, a drawing's slivers among them
  INSERT INTO view_new_b (region_id, brick_id, canon_region_id)
  SELECT DISTINCT h.region_id, h.brick_id, h.leaf FROM view_hold h
   WHERE NOT EXISTS (SELECT 1 FROM view_new_c x WHERE x.region_id = h.region_id AND x.canon_region_id = h.leaf AND x.whole);
END $$;

-- derive_view_holdings()'s write of one depth d, the count of rows written.
CREATE OR REPLACE FUNCTION derive_view_store(d int) RETURNS integer
LANGUAGE plpgsql SET plan_cache_mode = force_custom_plan AS $$
DECLARE
  n integer := 0;
  k integer;
BEGIN
  PERFORM plpgsql_check_pragma('table: view_scope(LIKE view_scope_row)', 'table: view_new_c(LIKE view_new_c_row)',
                               'table: view_new_b(LIKE view_new_b_row)');
  -- written as a difference against what each region holds: a regroup of ten countries rewrites what moved of
  -- their continents, not each continent whole
  DELETE FROM region_canon x USING view_scope s
   WHERE s.depth = d AND x.region_id = s.id
     AND NOT EXISTS (SELECT 1 FROM view_new_c c WHERE c.region_id = x.region_id AND c.canon_region_id = x.canon_region_id
                        AND c.whole = x.whole);
  INSERT INTO region_canon (region_id, canon_region_id, whole)
  SELECT c.region_id, c.canon_region_id, c.whole FROM view_new_c c
   WHERE NOT EXISTS (SELECT 1 FROM region_canon x WHERE x.region_id = c.region_id AND x.canon_region_id = c.canon_region_id);
  GET DIAGNOSTICS k = ROW_COUNT;
  n := n + k;
  -- a brick the region keeps under another leaf is written again: canon_region_id is the brick's leaf in the release
  -- derived (Paris, a unit of Île-de-France, in the leaf France and then in the leaf Île-de-France)
  DELETE FROM region_bricks x USING view_scope s
   WHERE s.depth = d AND x.region_id = s.id
     AND NOT EXISTS (SELECT 1 FROM view_new_b b WHERE b.region_id = x.region_id AND b.brick_id = x.brick_id
                        AND b.canon_region_id = x.canon_region_id);
  INSERT INTO region_bricks (region_id, brick_id, canon_region_id)
  SELECT b.region_id, b.brick_id, b.canon_region_id FROM view_new_b b
   WHERE NOT EXISTS (SELECT 1 FROM region_bricks x WHERE x.region_id = b.region_id AND x.brick_id = b.brick_id);
  GET DIAGNOSTICS k = ROW_COUNT;
  n := n + k;
  RETURN n;
END $$;

-- derive_view()'s step 5: what changed in the scope (view_dc, view_db), the view's release stamped on it, and the
-- places that moved handed to derive_view_pairs().
CREATE OR REPLACE FUNCTION derive_view_changes(world_view int, r smallint, was smallint) RETURNS void
LANGUAGE plpgsql SET plan_cache_mode = force_custom_plan AS $$
DECLARE
  moved int[];
  changed boolean;
BEGIN
  PERFORM plpgsql_check_pragma('table: view_scope(LIKE view_scope_row)', 'table: view_was_c(LIKE view_was_c_row)',
                               'table: view_was_b(LIKE view_was_b_row)', 'table: view_dc(LIKE view_dc_row)',
                               'table: view_db(LIKE view_db_row)');
  -- what changed, region by region: a leaf it holds, or whether whole, and a brick it holds
  INSERT INTO view_dc
    WITH now_c AS (SELECT rc.region_id, rc.canon_region_id, rc.whole FROM region_canon rc JOIN view_scope s ON s.id = rc.region_id)
    SELECT x.region_id, x.canon_region_id FROM ((SELECT * FROM view_was_c EXCEPT SELECT * FROM now_c)
                                                UNION (SELECT * FROM now_c EXCEPT SELECT * FROM view_was_c)) x;
  INSERT INTO view_db
    WITH now_b AS (SELECT rb.region_id, rb.brick_id FROM region_bricks rb JOIN view_scope s ON s.id = rb.region_id)
    SELECT x.region_id, x.brick_id FROM ((SELECT * FROM view_was_b EXCEPT SELECT * FROM now_b)
                                         UNION (SELECT * FROM now_b EXCEPT SELECT * FROM view_was_b)) x;
  changed := was IS DISTINCT FROM r OR EXISTS (SELECT 1 FROM view_dc) OR EXISTS (SELECT 1 FROM view_db);
  -- the view's one home of its release, before the pairs read it
  UPDATE world_views SET derived_release_id = r WHERE id = world_view AND derived_release_id IS DISTINCT FROM r;
  -- what moved: the places on a leaf whose holding changed, or on any leaf the scope held or holds when the release
  -- changed (a whole through its parts' bricks; its leaves are its own place_canon rows), on a brick whose holding
  -- changed, and those a statement places on a view's region: on one of these regions, or on any once a holding
  -- changed, since a region of another view may now hold the ground it names or no longer
  moved := ARRAY(
    WITH l0 AS (
      SELECT d.canon_region_id AS id FROM view_dc d
      UNION SELECT w.canon_region_id FROM view_was_c w WHERE was IS DISTINCT FROM r
      UNION SELECT rc.canon_region_id FROM region_canon rc JOIN view_scope s ON s.id = rc.region_id WHERE was IS DISTINCT FROM r),
    l AS (
      SELECT l0.id FROM l0
      UNION
      SELECT crr.parent_region_id FROM l0 JOIN canon_region_releases crr ON crr.release_id IN (r, was) AND crr.region_id = l0.id
       WHERE crr.parent_region_id IS NOT NULL)
    SELECT pc.place_id FROM l JOIN place_canon pc ON pc.region_id = l.id AND pc.release_id IN (r, was)
    UNION
    SELECT pb.place_id FROM view_db d JOIN place_bricks pb ON pb.brick_id = d.brick_id
    UNION
    SELECT wl.whole_id FROM view_db d JOIN place_bricks pb ON pb.brick_id = d.brick_id JOIN whole_leaves wl ON wl.leaf_id = pb.place_id
    UNION
    SELECT vs.place_id FROM view_statements(NULL) vs WHERE changed OR vs.region_id IN (SELECT id FROM view_scope));
  PERFORM derive_view_pairs(moved);
END $$;

-- derive_view()'s step 6: the outlines of exactly the regions whose ground changed, and of every region above one,
-- cleared, and the travellers holding a key of one marked; none is computed here (ADR-0122 d4).
CREATE OR REPLACE FUNCTION derive_view_outlines(touched int[], r smallint, was smallint) RETURNS void
LANGUAGE plpgsql SET plan_cache_mode = force_custom_plan AS $$
DECLARE
  cleared int[];
BEGIN
  PERFORM plpgsql_check_pragma('table: view_scope(LIKE view_scope_row)', 'table: view_dc(LIKE view_dc_row)',
                               'table: view_db(LIKE view_db_row)');
  -- the outlines whose ground changed: a leaf or a brick a region holds, a leaf it holds whole that the release
  -- redrew (its bricks differ from those of the release the view was derived against), or a drawing at sea it holds
  -- (region_drawings: the Dogger Bank) written or not drawn yet; each with every region above it
  cleared := ARRAY(
    WITH RECURSIVE redrawn AS (
      SELECT l.id FROM (SELECT DISTINCT rc.canon_region_id AS id FROM region_canon rc JOIN view_scope s ON s.id = rc.region_id
                         WHERE rc.whole AND was IS DISTINCT FROM r) l
       WHERE EXISTS ((SELECT c.brick_id FROM canon_region_bricks c WHERE c.release_id = was AND c.region_id = l.id
                      EXCEPT SELECT c.brick_id FROM canon_region_bricks c WHERE c.release_id = r AND c.region_id = l.id)
                     UNION ALL
                     (SELECT c.brick_id FROM canon_region_bricks c WHERE c.release_id = r AND c.region_id = l.id
                      EXCEPT SELECT c.brick_id FROM canon_region_bricks c WHERE c.release_id = was AND c.region_id = l.id))),
    -- the regions a drawing at sea could stand under: those with a member that names no canon region and no unit, and
    -- every region above one; region_drawings() walks a region's subtree, so it is asked only of these (a view of no
    -- drawing asks it of none, its root's whole subtree never walked for a cell's save)
    drawn_at(id) AS (
      SELECT m.region_id FROM region_members m JOIN regions x ON x.id = m.region_id
       WHERE m.cut_key IS NOT NULL AND m.canon_external_id IS NULL AND m.provider_key IS NULL
         AND x.world_view_id IN (SELECT g.world_view_id FROM view_scope s JOIN regions g ON g.id = s.id)
      UNION
      SELECT g.parent_region_id FROM drawn_at JOIN regions g ON g.id = drawn_at.id WHERE g.parent_region_id IS NOT NULL),
    base AS (
      SELECT d.region_id AS id FROM view_dc d
      UNION SELECT d.region_id FROM view_db d
      UNION SELECT rc.region_id FROM region_canon rc JOIN view_scope s ON s.id = rc.region_id JOIN redrawn x ON x.id = rc.canon_region_id
      UNION SELECT g.id FROM view_scope s JOIN regions g ON g.id = s.id
             WHERE (g.geom IS NULL OR g.id = ANY (touched)) AND g.id IN (SELECT drawn_at.id FROM drawn_at)
               AND EXISTS (SELECT 1 FROM region_drawings(g.id))),
    up(id) AS (
      SELECT base.id FROM base
      UNION
      SELECT g.parent_region_id FROM up JOIN regions g ON g.id = up.id WHERE g.parent_region_id IS NOT NULL)
    SELECT up.id FROM up);
  -- each cleared region's epoch moves, one lacking its outline too, so a computation that read its ground before this
  -- derivation writes nothing (compute_region_outlines())
  UPDATE regions SET geom = NULL, ground_epoch = ground_epoch + 1 WHERE id = ANY (cleared);
  -- the travellers holding a key of one have their rows derived again (the background pass): a cell's save marks the
  -- holders of the cell and of the regions above it, never every holder of the view
  PERFORM reach_travellers(ARRAY(SELECT v.user_id FROM region_keys k JOIN visits v ON v.region_key_id = k.id WHERE k.region_id = ANY (cleared)), 'catalogue');
END $$;

-- The drawings a region holds that lie on no land (ADR-0219 d7: a placement "on a region drawn by hand that holds no
-- division"): the outline an admin drew of it, or of an open region under it, that reaches no leaf and no brick (the
-- Dogger Bank), counted on the days its member does. Its own ground and outline (region_has_ground,
-- region_ground_geom), as a drawing on land is its bricks.
CREATE OR REPLACE FUNCTION region_drawings(region integer) RETURNS SETOF geometry
LANGUAGE sql STABLE AS $$
  SELECT og.geom FROM region_subtree(region) s(id)
    JOIN region_members m ON m.region_id = s.id AND m.cut_key IS NOT NULL AND m.canon_external_id IS NULL AND m.provider_key IS NULL
                         AND m.valid @> (SELECT today_day())
    JOIN own_geometries og ON og.key = m.cut_key AND og.sha256 = m.cut_sha256
   WHERE NOT EXISTS (SELECT 1 FROM region_canon rc WHERE rc.region_id = s.id)
     AND NOT EXISTS (SELECT 1 FROM region_bricks rb WHERE rb.region_id = s.id)
$$;

-- Whether a region has ground (ADR-0224 d1: "A region with neither bricks nor an outline cannot be ticked"): it or an
-- open region under it reaches a canon leaf or holds a brick, as the commit derived it (derive_view), or it holds a
-- drawing at sea (region_drawings: the Dogger Bank takes a placement and a tick). The one answer
-- view_regions_lacking_ground() and every refusal read: a curator's placement on it (placement_has_ground), a
-- tick (visits_fit) and publishing are refused without it (ADR-0219 d3, d7). A writer that adds members and then reads
-- it in the same transaction derives first (settle_now()).
CREATE OR REPLACE FUNCTION region_has_ground(region integer) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM region_canon rc WHERE rc.region_id = region)
      OR EXISTS (SELECT 1 FROM region_bricks rb WHERE rb.region_id = region)
      OR EXISTS (SELECT 1 FROM region_drawings(region))
$$;

-- The open regions of a view a public view may not hold: no ground, or no computed outline (ADR-0224 d7, #2631). Read,
-- never stored: the publish guard and the admin panel's flag on a public view read it, so the flag clears the moment
-- the computation an admin asked for writes the outline (ADR-0122 d4).
CREATE OR REPLACE FUNCTION view_regions_lacking_ground(world_view integer) RETURNS SETOF integer
LANGUAGE sql STABLE AS $$
  SELECT r.id FROM regions r
   WHERE r.world_view_id = world_view AND NOT r.ended
     AND (r.geom IS NULL OR NOT region_has_ground(r.id))
   ORDER BY r.id
$$;

-- The one canon leaf a region's ground is, when it is one: it and every open region under it reach that leaf alone and
-- hold it whole, and hold no drawing at sea (a country the canon draws as one leaf; Canada held whole over its provinces
-- held as units by its children); NULL otherwise. Such a region's outline and rungs are the leaf's, as its view's
-- release drew them (region_ground_geom(), draw_regions()): only a region of several parts is unioned.
CREATE OR REPLACE FUNCTION region_canon_leaf(region integer) RETURNS integer
LANGUAGE sql STABLE AS $$
  SELECT min(rc.canon_region_id) FROM region_canon rc WHERE rc.region_id = region
  HAVING count(*) = 1 AND bool_and(rc.whole) AND NOT EXISTS (SELECT 1 FROM region_drawings(region))
$$;

-- The parts of a region's ground (region_ground_geom()): its open children's outlines; each canon leaf it holds whole
-- that no outlined child reaches, as one part, the leaf's outline as its view's release unioned it (shapes.outline),
-- or the leaf's bricks where the release has not drawn it; the bricks it holds of a leaf in part and the bricks of a
-- whole leaf a child reaches, each that no outlined child holds by either way; and its drawings at sea. A brick a
-- child holds is in that child's outline, so leaving it out changes no union and keeps the parts one coverage (Canada
-- held whole by the canon over its provinces held as units: twice its ground, unioned by overlay); a whole leaf is one
-- part rather than its bricks (the United Kingdom: its four nations' outlines, not 9,112 bricks).
CREATE OR REPLACE FUNCTION region_ground_parts(region integer) RETURNS geometry[]
LANGUAGE plpgsql STABLE AS $$
BEGIN
  RETURN (SELECT array_agg(x.g) FROM (
    WITH kids AS (SELECT c.id, c.geom FROM regions c WHERE c.parent_region_id = region AND NOT c.ended AND c.geom IS NOT NULL),
    rel AS (SELECT w.derived_release_id AS id FROM regions g JOIN world_views w ON w.id = g.world_view_id WHERE g.id = region),
    held AS (
      SELECT kb.brick_id FROM kids k JOIN region_bricks kb ON kb.region_id = k.id
      UNION
      SELECT crb.brick_id FROM kids k JOIN region_canon kc ON kc.region_id = k.id AND kc.whole
        JOIN canon_region_bricks crb ON crb.release_id = (SELECT rel.id FROM rel) AND crb.region_id = kc.canon_region_id),
    whole_drawn AS MATERIALIZED (
      SELECT rc.canon_region_id AS id, s.outline FROM region_canon rc
        JOIN shapes s ON s.release_id = (SELECT rel.id FROM rel) AND s.canon_region_id = rc.canon_region_id AND s.outline IS NOT NULL
       WHERE rc.region_id = region AND rc.whole
         AND NOT EXISTS (SELECT 1 FROM kids k JOIN region_canon kc ON kc.region_id = k.id AND kc.canon_region_id = rc.canon_region_id))
    SELECT k.geom AS g FROM kids k
    UNION ALL
    SELECT wd.outline FROM whole_drawn wd
    UNION ALL
    SELECT b.geom FROM bricks b
     WHERE b.id IN (SELECT rb.brick_id FROM region_bricks rb WHERE rb.region_id = region
                    UNION
                    SELECT crb.brick_id FROM region_canon rc
                      JOIN canon_region_bricks crb ON crb.release_id = (SELECT rel.id FROM rel) AND crb.region_id = rc.canon_region_id
                     WHERE rc.region_id = region AND rc.whole
                       AND NOT EXISTS (SELECT 1 FROM whole_drawn wd WHERE wd.id = rc.canon_region_id))
       AND NOT EXISTS (SELECT 1 FROM held WHERE held.brick_id = b.id)
    UNION ALL
    SELECT d FROM region_drawings(region) d) x);
END $$;

-- Where a region's ground is cut into longitude bands (region_ground_geom()): halving from its west to its east edge
-- until each band holds at most the vertex budget or is two degrees wide, each cut on a whole degree.
CREATE OR REPLACE FUNCTION region_ground_cuts(parts geometry[], x0 double precision, x1 double precision, budget bigint)
RETURNS double precision[]
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  cuts double precision[] := ARRAY[]::double precision[];
  todo double precision[] := ARRAY[x0, x1];
  a double precision;
  b double precision;
  n bigint;
BEGIN
  WHILE cardinality(todo) > 0 LOOP
    a := todo[1];
    b := todo[2];
    todo := todo[3:];
    SELECT sum(ST_NPoints(ST_ClipByBox2D(u, ST_MakeEnvelope(a, -90, b, 90, 4326)))) INTO n
      FROM unnest(parts) u WHERE ST_XMax(u) >= a AND ST_XMin(u) <= b;
    IF n > budget AND b - a >= 2 THEN
      todo := ARRAY[a, round((a + b) / 2), round((a + b) / 2), b] || todo;
      cuts := cuts || round((a + b) / 2);
    END IF;
  END LOOP;
  RETURN cuts;
END $$;

-- The union of a region's ground parts, and of its bands (region_ground_geom(), region_ground_band()), the one place
-- the rule "one coverage, else an overlay" is written: its bricks, and its children's and its whole leaves' outlines,
-- which are unions of bricks, meet edge to edge, so they are unioned as one coverage, which removes the shared
-- edges rather than overlaying every part (Brazil's 5,572 municipalities' bricks: seconds, where the overlay took half a
-- minute); where the parts are not one (two children holding the same ground, a drawing over land) GEOS refuses them or
-- the union comes out invalid or smaller than the parts, and they are unioned by overlay.
CREATE OR REPLACE FUNCTION ground_union(parts geometry[]) RETURNS geometry
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  g geometry;
  s double precision := (SELECT sum(ST_Area(u)) FROM unnest(parts) u);
BEGIN
  BEGIN
    g := (SELECT ST_CoverageUnion(u) FROM unnest(parts) u);
  EXCEPTION WHEN internal_error THEN
    g := NULL;
  END;
  IF g IS NULL OR NOT ST_IsValid(g) OR abs(ST_Area(g) - s) > s * 1e-9 THEN
    g := ST_UnaryUnion(ST_Collect(parts));
  END IF;
  RETURN ST_Multi(ST_CollectionExtract(g, 3));
END $$;

-- One band of a region's ground (region_ground_geom()), from longitude a (exclusive) to b: the union of the parts in it,
-- a part a cut crosses split at every cut once, each piece in the band its envelope's centre falls in. Both sides of a
-- cut so hold the same points along it, which the union keeps (an overlay in floating point adds no point to an edge no
-- other edge crosses), and the bands meet edge for edge.
CREATE OR REPLACE FUNCTION region_ground_band(parts geometry[], cuts double precision[], a double precision, b double precision)
RETURNS geometry
LANGUAGE sql IMMUTABLE AS $$
  SELECT ground_union(array_agg(f.g))
    FROM unnest(parts) u
   CROSS JOIN LATERAL (SELECT d.geom AS g
                         FROM ST_Dump(CASE WHEN EXISTS (SELECT 1 FROM unnest(cuts) c WHERE c > ST_XMin(u) AND c < ST_XMax(u))
                                           THEN ST_CollectionExtract(ST_Split(u, (SELECT ST_SetSRID(ST_Collect(ST_MakeLine(ST_MakePoint(c, -90), ST_MakePoint(c, 90))), 4326)
                                                                                    FROM unnest(cuts) c WHERE c > ST_XMin(u) AND c < ST_XMax(u))), 3)
                                           ELSE u END) d) f
   WHERE ST_XMax(u) > a AND ST_XMin(u) < b AND ST_X(ST_Centroid(ST_Envelope(f.g))) > a AND ST_X(ST_Centroid(ST_Envelope(f.g))) <= b
$$;

-- The outline a view's region draws: the union of its ground, the bricks it holds, the bricks of the leaves it
-- holds whole in its view's release, and its drawings at sea (region_drawings), which compute_region_outlines() writes
-- (ADR-0122). A ground that is one canon leaf held whole (region_canon_leaf()) is that leaf's outline as its release
-- unioned it, never unioned again (Brazil; Canada over its provinces). A drawing on land is drawn as the land under it
-- has it. An open child that has its outline stands for the ground it holds (the ground of every region under it is in
-- its own, and a change of it clears its outline and every one above: derive_view_outlines()), so Europe is the union
-- of its countries' outlines and the bricks no child holds, never of every brick under it. Parts over the vertex budget
-- (window_vertices()) are unioned in longitude bands: a part a cut crosses is split once, so both sides of the cut hold
-- the same points along it, and the bands are joined as the parts are (ground_union()), which matches the edges along
-- a cut rather than overlaying the whole, so no overlay holds more of a continent than one band.
CREATE OR REPLACE FUNCTION region_ground_geom(region integer, budget bigint DEFAULT window_vertices()) RETURNS geometry
LANGUAGE plpgsql STABLE AS $$
DECLARE
  parts geometry[];
  cuts double precision[];
  pieces geometry[] := ARRAY[]::geometry[];
  ext record;
  a double precision;
  b double precision;
  g geometry;
BEGIN
  g := (SELECT s.outline FROM regions r JOIN world_views w ON w.id = r.world_view_id
          JOIN shapes s ON s.release_id = w.derived_release_id AND s.canon_region_id = region_canon_leaf(region)
         WHERE r.id = region);
  IF g IS NOT NULL THEN
    RETURN g;
  END IF;
  parts := region_ground_parts(region);
  IF parts IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT min(ST_XMin(u)) AS x0, max(ST_XMax(u)) AS x1, sum(ST_NPoints(u)) AS n INTO ext FROM unnest(parts) u;
  IF ext.n <= budget THEN
    RETURN ground_union(parts);
  END IF;
  cuts := region_ground_cuts(parts, ext.x0, ext.x1, budget);
  FOR a, b IN SELECT lag(c, 1, ext.x0 - 1) OVER (ORDER BY c), c FROM unnest(cuts || (ext.x1 + 1)) c ORDER BY c LOOP
    g := region_ground_band(parts, cuts, a, b);
    IF g IS NOT NULL AND NOT ST_IsEmpty(g) THEN
      pieces := pieces || g;
    END IF;
  END LOOP;
  RETURN ground_union(pieces);
END $$;

-- The geometry computation's one write of an outline (ADR-0122): for the regions given of a view, each that has no
-- outline gets its ground's (region_ground_geom()), and one that has an outline keeps it. It takes no lock while it
-- computes, so an editor's save, whose commit derives the view, never waits on it: it reads each region's ground and
-- its epoch in one snapshot, then writes the outlines whose epoch no derivation moved meanwhile (derive_view_outlines()
-- moves the epoch of every outline it clears), so an outline of a ground an edit changed is never written, and the
-- region stays lacking until the admin asks again (view_regions_lacking_ground()). A region another transaction is
-- writing (a derivation clearing it) is skipped, not waited for, and one whose ground draws nothing (no member, or none
-- outlined yet) is not written, so it names no set due. The application's role writes every other column of a
-- region and never its outline (the grants below), so this is the one writer of an outline and derive_view() the one
-- clear. The geometry computation (controllers/worldView/computationRun.ts) calls it one region a transaction, the
-- deepest first, so an outline above is the union of its children's (region_ground_geom()), and no transaction holds
-- more than one region, and that only for its write. It draws nothing: each outline it writes names the region and its
-- set due at its commit (queue_region_set()), and the drawing worker draws the region alone while an open sibling
-- still owes its outline, or the whole set once none does (draw_region_sets()), each in a transaction of its own that
-- writes shapes and holds no region, so a save beside it waits on no drawing. Returns the number of outlines written.
CREATE OR REPLACE FUNCTION compute_region_outlines(world_view int, regions int[]) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  ids int[];
  epochs int[];
  gs geometry[];
  n int;
BEGIN
  SELECT array_agg(r.id ORDER BY r.id), array_agg(r.ground_epoch ORDER BY r.id), array_agg(region_ground_geom(r.id) ORDER BY r.id)
    INTO ids, epochs, gs
    FROM regions r
   WHERE r.world_view_id = compute_region_outlines.world_view AND r.id = ANY (compute_region_outlines.regions) AND r.geom IS NULL;
  UPDATE regions g SET geom = c.g
    FROM unnest(ids, epochs, gs) c(id, epoch, g)
   WHERE g.id = c.id AND g.ground_epoch = c.epoch AND g.geom IS NULL AND c.g IS NOT NULL
     AND g.id IN (SELECT r.id FROM regions r WHERE r.id = ANY (ids) FOR NO KEY UPDATE SKIP LOCKED);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
