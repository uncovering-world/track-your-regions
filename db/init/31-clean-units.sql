-- 31-clean-units.sql: an edition's units cleaned as one coverage at its load (#2982), so no ground is two units' and two
-- neighbours share one border. GADM's Benin and Togo both draw a strip at Koalou; after the cleaning one of them does.

-- How the edition's units were cleaned: the snapping distance and the seam reach in degrees, and the GEOS version.
ALTER TABLE division_providers ADD COLUMN IF NOT EXISTS snap_deg double precision;
ALTER TABLE division_providers ADD COLUMN IF NOT EXISTS seam_reach_deg double precision;
ALTER TABLE division_providers ADD COLUMN IF NOT EXISTS geos text;
ALTER TABLE division_providers DROP CONSTRAINT IF EXISTS division_providers_cleaned;
ALTER TABLE division_providers ADD CONSTRAINT division_providers_cleaned CHECK (
    num_nulls(snap_deg, seam_reach_deg, geos) IN (0, 3) AND snap_deg > 0 AND seam_reach_deg >= snap_deg);

-- The leaves being cleaned, emptied when the cleaning ends: a leaf's drawn shape, the window it is cleaned in, the seam
-- window it is cleaned in again where it has one, and the clean shape. Writer and reader: clean_units() and its steps.
CREATE UNLOGGED TABLE IF NOT EXISTS workbench.clean_leaves (
    id       int NOT NULL CONSTRAINT clean_leaves_pkey PRIMARY KEY,
    win      bigint NOT NULL,
    geom     geometry NOT NULL,
    seam_win bigint,
    clean    geometry
);
CREATE INDEX IF NOT EXISTS clean_leaves_win ON workbench.clean_leaves (win);
CREATE INDEX IF NOT EXISTS clean_leaves_seam ON workbench.clean_leaves (seam_win) WHERE seam_win IS NOT NULL;
COMMENT ON TABLE workbench.clean_leaves IS 'The leaves of an edition while clean_units() cleans them (#2982), empty between cleanings. Written and read by clean_units() and its steps.';

-- Those leaves in pieces of at most 256 vertices, to find who lies near whom. Writer and reader: clean_find_seams().
CREATE UNLOGGED TABLE IF NOT EXISTS workbench.clean_pieces (
    id   int NOT NULL,
    win  bigint NOT NULL,
    geom geometry NOT NULL
);
CREATE INDEX IF NOT EXISTS clean_pieces_geom ON workbench.clean_pieces USING gist (geom);
CREATE INDEX IF NOT EXISTS clean_pieces_id ON workbench.clean_pieces (id);
COMMENT ON TABLE workbench.clean_pieces IS 'The pieces of the leaves clean_units() cleans (#2982), empty between cleanings. Written and read by clean_find_seams().';

-- For each leaf of a seam, every leaf within reach of it. Writer: clean_find_seams(); reader: clean_seam_window().
CREATE UNLOGGED TABLE IF NOT EXISTS workbench.clean_neighbours (
    seam_id int NOT NULL,
    id      int NOT NULL,
    CONSTRAINT clean_neighbours_pkey PRIMARY KEY (seam_id, id)
);
COMMENT ON TABLE workbench.clean_neighbours IS 'The leaves beside a seam of two windows while clean_units() works (#2982), empty between cleanings. Written by clean_find_seams(), read by clean_seam_window().';

-- Class (b): a constant of the rule below.
-- How many vertices one statement of a cleaning holds, and up to one leaf's more, so it fits 5 GB whatever the edition's size.
CREATE OR REPLACE FUNCTION window_vertices() RETURNS bigint
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT 4000000::bigint $$;

-- Class (c): geometry over a whole coverage, which one statement has to see at once.
-- clean_units()'s seams. A leaf a piece of which lies within p_reach of a leaf of another window was cleaned without
-- that neighbour, so it is a seam leaf: its neighbours are noted, and the seam leaves are numbered into windows of their
-- own by longitude, each of p_budget vertices with what lies around them, and up to one leaf's more. Pieces and not whole leaves are
-- compared, since a million-vertex coast against hundreds of candidates takes hours.
CREATE OR REPLACE FUNCTION clean_find_seams(p_budget bigint, p_reach double precision) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO workbench.clean_pieces (id, win, geom)
  SELECT k.id, k.win, p.geom FROM workbench.clean_leaves k CROSS JOIN LATERAL ST_Subdivide(k.geom, 256) p(geom);
  UPDATE workbench.clean_leaves k SET seam_win = 0
   WHERE k.id IN (SELECT a.id FROM workbench.clean_pieces a
                    JOIN workbench.clean_pieces b
                      ON b.win <> a.win AND b.geom && ST_Expand(a.geom, p_reach) AND ST_DWithin(a.geom, b.geom, p_reach));
  INSERT INTO workbench.clean_neighbours (seam_id, id)
  SELECT DISTINCT a.id, b.id
    FROM workbench.clean_leaves s
    JOIN workbench.clean_pieces a ON a.id = s.id
    JOIN workbench.clean_pieces b ON b.id <> a.id AND b.geom && ST_Expand(a.geom, p_reach) AND ST_DWithin(a.geom, b.geom, p_reach)
   WHERE s.seam_win IS NOT NULL;
  UPDATE workbench.clean_leaves k SET seam_win = s.win
    FROM (SELECT x.id, floor((sum(x.np) OVER (ORDER BY x.lon, x.id) - 1) / p_budget)::bigint AS win
            FROM (SELECT u.id, ST_X(ST_PointOnSurface(u.geom)) AS lon,
                         ST_NPoints(u.geom) + coalesce((SELECT sum(ST_NPoints(n.geom)) FROM workbench.clean_neighbours r
                                                          JOIN workbench.clean_leaves n ON n.id = r.id
                                                         WHERE r.seam_id = u.id), 0) AS np
                    FROM workbench.clean_leaves u WHERE u.seam_win IS NOT NULL) x) s
   WHERE k.id = s.id;
$$;

-- Class (c): geometry over a whole coverage, which one statement has to see at once.
-- One window cleaned: ground two leaves both draw goes to the one it shares the longest border with, vertices within
-- p_snap meet, and no gap is filled.
CREATE OR REPLACE FUNCTION clean_window(p_win bigint, p_snap double precision) RETURNS void
LANGUAGE sql AS $$
  WITH c AS MATERIALIZED (
    SELECT x.id, ST_CoverageClean(x.geom, 0, p_snap, 'MERGE_LONGEST_BORDER') OVER () AS geom
      FROM workbench.clean_leaves x WHERE x.win = p_win)
  UPDATE workbench.clean_leaves k SET clean = c.geom FROM c WHERE c.id = k.id;
$$;

-- Class (c): geometry over a whole coverage, which one statement has to see at once.
-- One seam window cleaned: its seam leaves with every leaf within reach, as the windows before it left them, and all of
-- them written back. So two leaves of two windows are decided once, together: were each decided in a window of its own,
-- both could keep the ground they share, or neither.
CREATE OR REPLACE FUNCTION clean_seam_window(p_win bigint, p_snap double precision) RETURNS void
LANGUAGE sql AS $$
  WITH c AS MATERIALIZED (
    SELECT x.id, ST_CoverageClean(x.clean, 0, p_snap, 'MERGE_LONGEST_BORDER') OVER () AS geom
      FROM workbench.clean_leaves x
     WHERE x.seam_win = p_win
        OR x.id IN (SELECT r.id FROM workbench.clean_neighbours r
                      JOIN workbench.clean_leaves s ON s.id = r.seam_id WHERE s.seam_win = p_win))
  UPDATE workbench.clean_leaves k SET clean = c.geom FROM c WHERE c.id = k.id;
$$;

-- Class (c): geometry over a whole coverage, which one statement has to see at once.
-- An edition's leaves cleaned as one coverage, once, by its loader (db/init-db.py) before anything is drawn from them.
-- The work is cut into windows of whole leaves by longitude, never by country, and then the leaves along a cut are
-- cleaned with their neighbours, one seam window after another. A leaf the merge leaves no ground
-- keeps its row and no shape. The edition states what it was cleaned with, and a second cleaning is refused. Returns
-- how many leaves changed: in shape or in vertices (a neighbour's vertex set into the border), never only in where a
-- ring starts.
CREATE OR REPLACE FUNCTION clean_units(
    p_provider smallint,
    p_budget bigint DEFAULT window_vertices(),
    p_snap double precision DEFAULT 1e-7,
    p_reach double precision DEFAULT 1e-6
) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  n int;
  w bigint;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM division_providers WHERE id = p_provider AND snap_deg IS NULL) THEN
    RAISE EXCEPTION 'edition % is not there, or is cleaned already: an edition is cleaned once', p_provider USING ERRCODE = 'check_violation';
  END IF;
  IF p_budget < 1 OR p_snap <= 0 OR p_reach < p_snap THEN
    RAISE EXCEPTION 'a cleaning needs a vertex budget, a snapping distance and a seam reach no shorter than the snap' USING ERRCODE = 'check_violation';
  END IF;
  TRUNCATE workbench.clean_leaves, workbench.clean_pieces, workbench.clean_neighbours;
  INSERT INTO workbench.clean_leaves (id, win, geom)
  SELECT x.id, floor((sum(x.np) OVER (ORDER BY x.lon, x.id) - 1) / p_budget)::bigint, x.geom
    FROM (SELECT d.id, d.geom, ST_NPoints(d.geom)::bigint AS np, ST_X(ST_PointOnSurface(d.geom)) AS lon
            FROM administrative_divisions d
           WHERE d.provider_id = p_provider AND d.geom IS NOT NULL AND NOT d.has_children) x;
  FOR w IN SELECT DISTINCT win FROM workbench.clean_leaves ORDER BY 1 LOOP
    PERFORM clean_window(w, p_snap);
  END LOOP;
  PERFORM clean_find_seams(p_budget, p_reach);
  FOR w IN SELECT DISTINCT seam_win FROM workbench.clean_leaves WHERE seam_win IS NOT NULL ORDER BY 1 LOOP
    PERFORM clean_seam_window(w, p_snap);
  END LOOP;
  UPDATE administrative_divisions d SET geom = c.geom
    -- ST_CoverageClean answers in SRID 0
    FROM (SELECT k.id, CASE WHEN NOT ST_IsEmpty(ST_CollectionExtract(k.clean, 3))
                            THEN ST_SetSRID(ST_Multi(ST_CollectionExtract(k.clean, 3)), 4326) END AS geom
            FROM workbench.clean_leaves k) c
   WHERE d.id = c.id AND (c.geom IS NULL OR ST_NPoints(d.geom) <> ST_NPoints(c.geom) OR NOT ST_Equals(d.geom, c.geom));
  GET DIAGNOSTICS n = ROW_COUNT;
  UPDATE division_providers
     SET snap_deg = p_snap, seam_reach_deg = p_reach, geos = substring(postgis_geos_version() FROM '^[0-9.]+')
   WHERE id = p_provider;
  TRUNCATE workbench.clean_leaves, workbench.clean_pieces, workbench.clean_neighbours;
  RETURN n;
END $$;
