-- model.sql § 13, the base layer's units and bricks: an edition's units cleaned as one coverage at its load (D079,
--   D082: clean_units(), clean_seams()), the trigger that holds the units under their bricks, and the whole bricks of
--   every leaf unit (seed_bricks()).

-- clean_units()'s work tables' row types (plpgsql_check_pragma(), § 0). A DO block, because CREATE TYPE has no IF NOT EXISTS.
DO $$ BEGIN
    IF to_regtype('clean_wk_row') IS NULL THEN
        CREATE TYPE clean_wk_row AS (id int, w bigint, geom geometry, seam_w bigint, clean geometry);
    END IF;
    IF to_regtype('clean_piece_row') IS NULL THEN
        CREATE TYPE clean_piece_row AS (id int, w bigint, geom geometry);
    END IF;
    IF to_regtype('clean_ring_row') IS NULL THEN
        CREATE TYPE clean_ring_row AS (seam_id int, id int);
    END IF;
END $$;

-- An edition's units cleaned as one coverage (D079, D082), before any brick is cut from them: what two units both draw
-- goes to the one it shares the longest border with, vertices within the snapping distance meet, no gap is filled
-- (ST_CoverageClean(geom, 0, snap, 'MERGE_LONGEST_BORDER')), so GADM's Benin and Togo draw Koalou's line once and
-- no ground is two units'. Its leaves alone (the units every unit's ground is read from: seed_bricks(), cut_parts()),
-- at their finest. The result is the one-window result; it is computed in windows cut by longitude (never by
-- country), each of at most p_vertex_budget vertices (a unit larger is a window of its own), so a window fits the slot
-- it runs in, one statement a window (its result computed once, never once for each row it updates), so no statement holds the results of the layer. A unit within p_reach degrees of
-- a unit of another window is a seam unit (clean_seams(), found on the units' pieces, never by joining whole units);
-- the seam units are cut into seam windows by longitude, each of at most the same budget counted over its units and
-- their context, and a seam window is cleaned again from its units' drawn geometry together with every unit within
-- reach of one of them, as context, and writes back its own seam units only: a unit that touches no other window keeps the
-- result its window gave it, so no unit outside a seam is cleaned against less than its neighbours. A unit the merge
-- leaves no ground is left with none. The edition states what it was
-- cleaned with (division_providers: the snap, the reach, the GEOS version), which a release's report shows and its
-- check compares with what the release states (release_problems()). A cleaned edition is cleaned once: its units are
-- the edition's, never cleaned again (units_under_bricks() keeps them once a brick names one). Returns the units the
-- cleaning changed.
CREATE OR REPLACE FUNCTION clean_units(p_provider smallint, p_vertex_budget bigint DEFAULT window_vertices(),
                                       p_snap double precision DEFAULT 1e-7, p_reach double precision DEFAULT 1e-6)
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  n int;
  wn bigint;
BEGIN
  IF (SELECT snap_deg FROM division_providers WHERE id = p_provider) IS NOT NULL
     OR EXISTS (SELECT 1 FROM bricks b JOIN administrative_divisions d ON d.id = b.division_id WHERE d.provider_id = p_provider) THEN
    RAISE EXCEPTION 'edition % is cleaned once, before any brick is cut from it', p_provider USING ERRCODE = 'check_violation';
  END IF;
  IF p_vertex_budget < 1 OR p_snap <= 0 OR p_reach < p_snap THEN
    RAISE EXCEPTION 'a cleaning needs a vertex budget, a snapping distance and a seam reach no shorter than the snap' USING ERRCODE = 'check_violation';
  END IF;
  -- its own work tables (own_work_tables(), as derive_release()'s), of their row types
  IF NOT own_work_tables('clean_wk', 'clean_piece', 'clean_ring') THEN
    CREATE TEMP TABLE clean_wk OF clean_wk_row (PRIMARY KEY (id), w WITH OPTIONS NOT NULL, geom WITH OPTIONS NOT NULL) ON COMMIT DELETE ROWS;
    CREATE TEMP TABLE clean_piece OF clean_piece_row (id WITH OPTIONS NOT NULL, w WITH OPTIONS NOT NULL, geom WITH OPTIONS NOT NULL) ON COMMIT DELETE ROWS;
    CREATE TEMP TABLE clean_ring OF clean_ring_row (PRIMARY KEY (seam_id, id)) ON COMMIT DELETE ROWS;
    CREATE INDEX clean_piece_geom ON clean_piece USING gist (geom);
    CREATE INDEX clean_piece_id ON clean_piece (id);
    CREATE INDEX clean_wk_w ON clean_wk (w);
  END IF;
  PERFORM plpgsql_check_pragma('table: clean_wk(LIKE clean_wk_row)', 'table: clean_piece(LIKE clean_piece_row)', 'table: clean_ring(LIKE clean_ring_row)');
  DELETE FROM clean_wk;
  DELETE FROM clean_piece;
  DELETE FROM clean_ring;
  INSERT INTO clean_wk (id, w, geom)
  SELECT x.id, floor((sum(x.np) OVER (ORDER BY x.lon, x.id) - 1) / p_vertex_budget)::bigint, x.geom
    FROM (SELECT d.id, d.geom, ST_NPoints(d.geom)::bigint AS np, ST_X(ST_PointOnSurface(d.geom)) AS lon
            FROM administrative_divisions d
           WHERE d.provider_id = p_provider AND d.geom IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM administrative_divisions c WHERE c.parent_id = d.id)) x;
  ANALYZE clean_wk;
  FOR wn IN SELECT DISTINCT w FROM clean_wk ORDER BY 1 LOOP
    WITH c AS MATERIALIZED (SELECT x.id, ST_CoverageClean(x.geom, 0, p_snap, 'MERGE_LONGEST_BORDER') OVER () AS g FROM clean_wk x WHERE x.w = wn)
    UPDATE clean_wk k SET clean = c.g FROM c WHERE c.id = k.id;
  END LOOP;
  PERFORM clean_seams(p_vertex_budget, p_reach);
  FOR wn IN SELECT DISTINCT seam_w FROM clean_wk WHERE seam_w IS NOT NULL ORDER BY 1 LOOP
    WITH c AS MATERIALIZED (SELECT x.id, ST_CoverageClean(x.geom, 0, p_snap, 'MERGE_LONGEST_BORDER') OVER () AS g
                              FROM clean_wk x
                             WHERE x.seam_w = wn OR x.id IN (SELECT r.id FROM clean_ring r JOIN clean_wk s ON s.id = r.seam_id WHERE s.seam_w = wn))
    UPDATE clean_wk k SET clean = c.g FROM c WHERE c.id = k.id AND k.seam_w = wn;
  END LOOP;
  UPDATE administrative_divisions d
     SET geom = c.g, geom_area_km2 = CASE WHEN c.g IS NOT NULL THEN geo_area_km2(c.g) END
    -- ST_CoverageClean answers in SRID 0: the column would set 4326 back on the write, but the comparison that counts
    -- a unit changed would see every unit differ and rewrite it, so the SRID is set before it
    FROM (SELECT k.id, CASE WHEN NOT ST_IsEmpty(ST_CollectionExtract(k.clean, 3))
                            THEN ST_SetSRID(ST_Multi(ST_CollectionExtract(k.clean, 3)), 4326) END AS g
            FROM clean_wk k) c
   WHERE d.id = c.id AND d.geom IS DISTINCT FROM c.g
     -- a unit is changed where its shape or its vertices changed (a neighbour's vertex noded into its border), never
     -- where only its ring starts at another vertex, which the cleaning's rebuilt rings often do
     AND (c.g IS NULL OR d.geom IS NULL OR ST_NPoints(d.geom) <> ST_NPoints(c.g) OR NOT ST_Equals(d.geom, c.g));
  GET DIAGNOSTICS n = ROW_COUNT;
  UPDATE division_providers SET snap_deg = p_snap, seam_reach_deg = p_reach, geos = substring(postgis_geos_version() FROM '^[0-9.]+')
   WHERE id = p_provider;
  RETURN n;
END $$;

-- clean_units()'s seams, on its work tables: every unit is cut into pieces of at most 256 vertices (as seed_bricks()
-- cuts them), the seam units are the units a piece of which lies within p_reach of a piece of another window's unit
-- (a whole unit against whole units holds a million-vertex polygon against hundreds of candidates for hours; its
-- pieces answer in seconds), clean_ring holds, for each seam unit, every unit within reach of it (the context its
-- window reads), and the seam units are numbered into seam windows by longitude, each of at most p_vertex_budget
-- vertices of its units and their context (counted per unit, so a neighbour two seam units share is counted twice:
-- a window is never larger than the budget unless one unit with its context is).
CREATE OR REPLACE FUNCTION clean_seams(p_vertex_budget bigint, p_reach double precision) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM plpgsql_check_pragma('table: clean_wk(LIKE clean_wk_row)', 'table: clean_piece(LIKE clean_piece_row)', 'table: clean_ring(LIKE clean_ring_row)');
  INSERT INTO clean_piece (id, w, geom)
  SELECT k.id, k.w, p.geom FROM clean_wk k CROSS JOIN LATERAL ST_Subdivide(k.geom, 256) p(geom);
  ANALYZE clean_piece;
  UPDATE clean_wk k SET seam_w = 0
   WHERE k.id IN (SELECT a.id FROM clean_piece a
                    JOIN clean_piece b ON b.w <> a.w AND b.geom && ST_Expand(a.geom, p_reach) AND ST_DWithin(a.geom, b.geom, p_reach));
  INSERT INTO clean_ring (seam_id, id)
  SELECT DISTINCT a.id, b.id
    FROM clean_wk s JOIN clean_piece a ON a.id = s.id
    JOIN clean_piece b ON b.id <> a.id AND b.geom && ST_Expand(a.geom, p_reach) AND ST_DWithin(a.geom, b.geom, p_reach)
   WHERE s.seam_w IS NOT NULL;
  UPDATE clean_wk k SET seam_w = s.sw
    FROM (SELECT x.id, floor((sum(x.np) OVER (ORDER BY x.lon, x.id) - 1) / p_vertex_budget)::bigint AS sw
            FROM (SELECT u.id, ST_X(ST_PointOnSurface(u.geom)) AS lon,
                         ST_NPoints(u.geom) + coalesce((SELECT sum(ST_NPoints(n.geom)) FROM clean_ring r JOIN clean_wk n ON n.id = r.id WHERE r.seam_id = u.id), 0) AS np
                    FROM clean_wk u WHERE u.seam_w IS NOT NULL) x) s
   WHERE k.id = s.id;
END $$;
-- The base layer under its bricks: a unit a brick names (its whole brick, or one it cut) keeps its ground, its parent
-- and its key, and stays, since every brick cut from it and every release that holds one read what it drew: a
-- corrected layer is a new provider edition, loaded beside it (D039). The delete is refused by the bricks' key.
CREATE OR REPLACE FUNCTION units_under_bricks() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM bricks b WHERE b.division_id = OLD.id OR b.cut_by_unit = OLD.id) THEN
    RAISE EXCEPTION 'unit % of edition % has bricks: its ground, parent and key stay; a corrected layer is a new edition', OLD.provider_key, OLD.provider_id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS units_under_bricks ON administrative_divisions;
CREATE TRIGGER units_under_bricks
  BEFORE UPDATE OF geom, parent_id, provider_key ON administrative_divisions
  FOR EACH ROW
  WHEN (NOT coalesce(OLD.geom OPERATOR(public.=) NEW.geom, OLD.geom IS NULL AND NEW.geom IS NULL)   -- IS DISTINCT FROM, by its named operator (§ 0)
        OR OLD.parent_id IS DISTINCT FROM NEW.parent_id OR OLD.provider_key IS DISTINCT FROM NEW.provider_key)
  EXECUTE FUNCTION units_under_bricks();


-- The whole bricks of every leaf unit that has none yet, set-based (a provider's load: 356,508 GADM leaves). A place on a
-- new brick is marked for its ground (an offshore rock a new edition's unit covers, a place a curator entered before its
-- layer was loaded), so the settle finds the brick and every release derived after places the place by it.
CREATE OR REPLACE FUNCTION seed_bricks() RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  n int;
  hit int[];
BEGIN
  WITH ins AS (
    INSERT INTO bricks (division_id, geom, area_km2)
    SELECT d.id, d.geom, geo_area_km2(d.geom) FROM administrative_divisions d
     WHERE d.geom IS NOT NULL AND NOT EXISTS (SELECT 1 FROM administrative_divisions c WHERE c.parent_id = d.id)
       AND NOT EXISTS (SELECT 1 FROM bricks b WHERE b.division_id = d.id AND b.parent_brick_id IS NULL)
    RETURNING id, geom),
  pcs AS (
    INSERT INTO brick_pieces (brick_id, n, geom)
    SELECT ins.id, row_number() OVER (PARTITION BY ins.id), s FROM ins CROSS JOIN LATERAL brick_pieces_of(ins.geom) AS s
    RETURNING brick_id, geom)
  SELECT (SELECT count(DISTINCT pcs.brick_id)::int FROM pcs),
         ARRAY(SELECT DISTINCT p.id FROM pcs JOIN places p ON p.merged_into_id IS NULL
                                                         AND ((p.location && pcs.geom AND ST_Intersects(p.location, pcs.geom))
                                                              OR (p.outline && pcs.geom AND ST_Intersects(p.outline, pcs.geom))
                                                              OR (p.line && pcs.geom AND ST_Intersects(p.line, pcs.geom))))
    INTO n, hit;
  PERFORM mark_places(hit, true);
  RETURN n;
END $$;
