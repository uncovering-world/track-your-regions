-- The map's vector tiles (#3630, ADR-0325): the functions Martin publishes, one per layer the map draws,
-- and the one rule for which of a region's outlines a tile zoom is drawn from. The outlines themselves are
-- columns of regions and administrative_divisions, made by their triggers: the 250 m one here, the others in
-- 01-schema.sql.

-- The 250 m outline (ADR-0325 decision 3), between the 1 km one and the real one: what zoom 7 and 8 are drawn
-- from, and from zoom 9 on a region too heavy to be read whole. Chile's real outline is 45 MB and takes seconds
-- to draw at zoom 7; this one is 3. NULL means "not computed": the tile functions below then draw from the
-- 1 km one, so a database whose backfill (migration 367) was cut short draws a map all the same. In SRID 3857,
-- like every simplified column of regions.
ALTER TABLE regions ADD COLUMN IF NOT EXISTS geom_simplified_fine geometry(MultiPolygon, 3857);
-- The same of a hull region's coasts, for tile_region_islands. NULL on every other region, whose
-- geom_simplified_fine is its coasts already.
ALTER TABLE regions ADD COLUMN IF NOT EXISTS geom_simplified_fine_real geometry(MultiPolygon, 3857);
ALTER TABLE administrative_divisions ADD COLUMN IF NOT EXISTS geom_simplified_fine_3857 geometry(MultiPolygon, 3857);

-- Class (b): a region's 250 m outlines, made from the outline it is drawn by when that is written. The trigger
-- names the columns that choose it, so a write of a region's name never reads its outline, and it runs after
-- trg_regions_geom_3857, by name, which makes geom_3857.
CREATE OR REPLACE FUNCTION regions_fine_outline()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'INSERT'
       OR NEW.geom_3857 IS DISTINCT FROM OLD.geom_3857
       OR NEW.hull_geom_3857 IS DISTINCT FROM OLD.hull_geom_3857
       OR NEW.uses_hull IS DISTINCT FROM OLD.uses_hull THEN
        NEW.geom_simplified_fine := simplify_for_zoom(
            CASE WHEN NEW.uses_hull THEN COALESCE(NEW.hull_geom_3857, NEW.geom_3857) ELSE NEW.geom_3857 END,
            250, 0, 0);
        NEW.geom_simplified_fine_real := simplify_for_zoom(
            CASE WHEN NEW.uses_hull THEN NEW.geom_3857 END, 250, 0, 0);
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_regions_geom_fine ON regions;
CREATE TRIGGER trg_regions_geom_fine
    BEFORE INSERT OR UPDATE OF geom, geom_3857, hull_geom, hull_geom_3857, uses_hull ON regions
    FOR EACH ROW EXECUTE FUNCTION regions_fine_outline();

-- A write of the 250 m outline changes what a tile draws, as a write of the others does
-- (trg_regions_tile_version_geometry in 01-schema.sql, ADR-0075).
DROP TRIGGER IF EXISTS trg_regions_tile_version_fine ON regions;
CREATE CONSTRAINT TRIGGER trg_regions_tile_version_fine
    AFTER UPDATE OF geom_simplified_fine, geom_simplified_fine_real ON regions
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION bump_region_tile_version();

-- Class (b): a division's 250 m outline, as regions_fine_outline() makes a region's.
CREATE OR REPLACE FUNCTION divisions_fine_outline()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'INSERT' OR NEW.geom_3857 IS DISTINCT FROM OLD.geom_3857 THEN
        NEW.geom_simplified_fine_3857 := simplify_for_zoom(NEW.geom_3857, 250, 0, 0);
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_admin_div_geom_fine ON administrative_divisions;
CREATE TRIGGER trg_admin_div_geom_fine
    BEFORE INSERT OR UPDATE OF geom, geom_3857 ON administrative_divisions
    FOR EACH ROW EXECUTE FUNCTION divisions_fine_outline();

-- Class (c): coverage-aware simplification for sibling regions.
-- Uses ST_CoverageSimplify (requires GEOS 3.12+) for gap-free borders.
-- Call after computing region geometry to fix slivers between siblings.
-- Only affects non-hull regions (hull regions derive simplified from hull).
-- Tolerances are in SRID 3857 units (meters): 5000m low, 1000m medium.
CREATE OR REPLACE FUNCTION simplify_coverage_regions(
    p_parent_region_id integer,
    tolerance_low double precision DEFAULT 5000,
    tolerance_medium double precision DEFAULT 1000
) RETURNS integer AS $$
DECLARE
    sibling_count integer;
    -- Not parameters: the signature is what every caller passes today (the
    -- parent id alone), and widening it would leave an overload behind on every
    -- database that already holds the three-argument version — with both
    -- reachable, a one-argument call stops resolving at all.
    tolerance_overview constant double precision := 25000::double precision;
    tolerance_coarse constant double precision := 10000::double precision;
    tolerance_fine constant double precision := 250::double precision;
BEGIN
    -- Coverage needs ≥2 non-hull siblings with geometry
    SELECT count(*)::integer INTO sibling_count
    FROM regions
    WHERE parent_region_id = p_parent_region_id
      AND geom_3857 IS NOT NULL
      AND NOT COALESCE(uses_hull, false);

    IF sibling_count < 2 THEN
        RETURN 0;
    END IF;

    -- Gap-free: a border two siblings share is simplified once for both
    UPDATE regions r
    SET geom_simplified_low = sub.low,
        geom_simplified_medium = sub.medium,
        geom_simplified_fine = sub.fine
    FROM (
        SELECT id,
            validate_multipolygon(ST_CoverageSimplify(geom_3857, tolerance_low) OVER ()) AS low,
            validate_multipolygon(ST_CoverageSimplify(geom_3857, tolerance_medium) OVER ()) AS medium,
            validate_multipolygon(ST_CoverageSimplify(geom_3857, tolerance_fine) OVER ()) AS fine
        FROM regions
        WHERE parent_region_id = p_parent_region_id
          AND geom_3857 IS NOT NULL
          AND NOT COALESCE(uses_hull, false)
    ) sub
    WHERE r.id = sub.id;

    -- The two cheap rungs, gap-free, from the low rung the statement above
    -- has just made coverage-clean. They run last, because the low write fires
    -- the trigger that recomputes both per row, and these are the values that
    -- have to survive: at these tolerances a per-row border and its neighbour
    -- diverge by up to twice the tolerance, which is a white sliver wide enough
    -- to see — measured around the Alps at zoom 5, and across all of Scandinavia
    -- at zoom 2 before this pass existed.
    --
    -- The floor goes on before the coverage pass, not after: dropping a piece
    -- cannot open a gap along a shared border (a speck has no neighbour to share
    -- one with), while simplifying first would pay for every speck it is about
    -- to throw away.
    UPDATE regions r
    SET geom_overview = sub.overview,
        geom_simplified_coarse = sub.coarse
    FROM (
        SELECT id,
            validate_multipolygon(
                ST_CoverageSimplify(
                    drop_small_parts(geom_simplified_low, tolerance_overview * tolerance_overview),
                    tolerance_overview
                ) OVER ()
            ) AS overview,
            validate_multipolygon(
                ST_CoverageSimplify(
                    drop_small_parts(geom_simplified_low, tolerance_coarse * tolerance_coarse),
                    tolerance_coarse
                ) OVER ()
            ) AS coarse
        FROM regions
        WHERE parent_region_id = p_parent_region_id
          AND geom_simplified_low IS NOT NULL
          AND NOT COALESCE(uses_hull, false)
    ) sub
    WHERE r.id = sub.id;

    RETURN sibling_count;
END;
$$ LANGUAGE plpgsql;

-- Class (d): the coarsest outline a tile of this zoom may be drawn from, in metres of tolerance. A tile of zoom z is
-- drawn until the map reaches zoom z + 1, twice its size, and that is where a simplified coast is furthest
-- from the real one on the screen: 25 km is 1.3 pixels just before zoom 2 and 2.6 just before zoom 3.
-- An outline is served only while its tolerance stays within 2.05 pixels there (ADR-0325). The tolerance is
-- what the outline was made at: most of a coast is nearer than that, the tip of a narrow inlet can be further.
-- The limit is two pixels, and the five hundredths keep the 10 km outline at zoom 3 and the 5 km one at
-- zoom 4 (2.04 each); without them a zoom-3 tile of the continents costs 69 ms for 5, and a zoom-4 one 198
-- for 73. 78 271.517 m is a pixel of the map at zoom 0, where the world is one tile of 512 pixels.
CREATE OR REPLACE FUNCTION tile_outline_tolerance(z integer)
RETURNS double precision
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $$
    SELECT 2.05 * 78271.517 / power(2, z + 1)
$$;

COMMENT ON FUNCTION tile_outline_tolerance IS 'The largest tolerance, in SRID 3857 metres, an outline drawn in a tile of this zoom may have: 2.05 screen pixels just before the next tile zoom replaces it (ADR-0325)';

-- -----------------------------------------------------------------------------
-- Function: query_param_int
-- Class (d): a tile source's id parameter, or NULL when the request sent none that reads
-- as one
-- -----------------------------------------------------------------------------
-- Martin publishes these sources on an unauthenticated port, and a bare
-- `(query_params->>'x')::integer` raised on a value that is not an integer:
-- Martin answered HTTP 500 with the database's error text (#664). Read through
-- this instead, a missing, empty or malformed value is no scope at all, and the
-- source's own early return answers an empty tile (HTTP 204), as it does for a
-- request that named nothing. A guarded cast rather than an exception block,
-- which would open a subtransaction on every tile request; plpgsql, so the
-- digit check runs before the cast even when the planner is handed a constant.
-- It is never published itself: Martin serves only functions shaped
-- (z, x, y, query_params) returning bytea.
CREATE OR REPLACE FUNCTION query_param_int(query_params json, name text)
RETURNS integer
LANGUAGE plpgsql
IMMUTABLE
PARALLEL SAFE
AS $$
DECLARE
    raw text := query_params->>name;
BEGIN
    IF raw ~ '^[0-9]{1,10}$' THEN
        -- Ten digits reach past integer's range; the bigint compare keeps
        -- 9999999999 from raising where 'abc' does not.
        IF raw::bigint <= 2147483647 THEN
            RETURN raw::integer;
        END IF;
    END IF;
    RETURN NULL;
END;
$$;

COMMENT ON FUNCTION query_param_int IS 'A tile source''s integer parameter, or NULL for a missing, empty or malformed one (#664)';

-- Class (d): whether a request sent a parameter at all: present and not empty. The island
-- source asks it of its optional parent_id, so that one sent malformed narrows
-- to nothing where one left out means the whole world view. A source reads
-- query_params only through these two helpers (tileScopeGuards.test.ts).
CREATE OR REPLACE FUNCTION query_param_sent(query_params json, name text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $$
    SELECT COALESCE(query_params->>name, '') <> ''
$$;

COMMENT ON FUNCTION query_param_sent IS 'Whether a tile request sent a parameter: present and not empty (#664)';

-- -----------------------------------------------------------------------------
-- Function: tile_past_the_meridian
-- Class (d): a tile's outline with its land carried past the edge of the world
-- -----------------------------------------------------------------------------
-- A region on both sides of the 180th meridian is stored cut there (geometry-columns.md), and
-- the cut is no border: a line there would cross Chukotka, Wrangel Island and Taveuni (#3771).
-- The map draws nothing of a tile outside the tile, so in the two columns at the world's edge
-- the land goes on past the cut, into the margin, and takes the edge with it. What
-- lies within 250 m of the meridian counts as the cut, the last steps of a coast that meets it
-- included: the cut has steps of its own, and they lean as a coast does. A tile elsewhere gets its outline back untouched.
CREATE OR REPLACE FUNCTION tile_past_the_meridian(outline geometry, bounds geometry)
RETURNS geometry
LANGUAGE plpgsql
IMMUTABLE
PARALLEL SAFE
AS $$
DECLARE
    -- Half the world's width in SRID 3857, less 250 m: the provider's cut stands up to 233 m short of the meridian.
    edge constant double precision := 20037258::double precision;
    width double precision;
    near geometry;
    beyond geometry;
BEGIN
    IF ST_XMin(bounds) > -edge AND ST_XMax(bounds) < edge THEN
        RETURN outline;
    END IF;

    width := ST_XMax(bounds) - ST_XMin(bounds);
    -- Twice the margin ST_AsMVTGeom keeps, which is 64 of 4096. The outline is read here once and
    -- never again: Russia's weighs 12 MB, and a second reading cost more than all the rest.
    near := ST_ClipByBox2D(outline, ST_Expand(bounds, width / 32));
    SELECT ST_Union(ST_MakeEnvelope(
               LEAST(cut.from_x, cut.to_x, sign(cut.from_x) * (edge + 250 + width / 32)), cut.south,
               GREATEST(cut.from_x, cut.to_x, sign(cut.from_x) * (edge + 250 + width / 32)), cut.north, 3857))
      INTO beyond
      FROM (SELECT ST_X(ST_StartPoint(s.geom)) AS from_x, ST_X(ST_EndPoint(s.geom)) AS to_x,
                   ST_YMin(s.geom) AS south, ST_YMax(s.geom) AS north
              FROM ST_DumpSegments(ST_Boundary(near)) s) cut
     WHERE abs(cut.from_x) > edge AND abs(cut.to_x) > edge AND cut.from_x * cut.to_x > 0 AND cut.north > cut.south;

    IF beyond IS NULL THEN
        RETURN near;
    END IF;
    RETURN ST_Union(ST_MakeValid(near), beyond);
END;
$$;

COMMENT ON FUNCTION tile_past_the_meridian IS 'The outline a tile draws, its land carried past the 180th meridian in the tiles at the edge of the world, so that the cut there is not drawn as a border (#3771)';

-- -----------------------------------------------------------------------------
-- Function: tile_shapes
-- Class (d): what a tile holds of one outline, in the tile's own units
-- -----------------------------------------------------------------------------
-- The flat map ends at 85.05 degrees, and on the globe the map carries a fill from the tile's own edge there
-- to the pole. Land that goes on into the margin is carried from both sides of that edge, so its fill lay on the
-- pole twice, and the end of the margin was drawn as a ring round it (#3816). In the first and the last row the
-- land therefore ends on the edge itself, marked at_pole for the lines of the map to leave out, and
-- its border comes beside it as a line without that edge. Everywhere else an outline is one row.
CREATE OR REPLACE FUNCTION tile_shapes(outline geometry, bounds geometry)
RETURNS TABLE (geom geometry, at_pole boolean)
LANGUAGE plpgsql
IMMUTABLE
PARALLEL SAFE
ROWS 1
AS $$
DECLARE
    -- Half the world's height in SRID 3857, less a metre.
    pole constant double precision := 20037507::double precision;
    -- A tile counts its rows from the north: the first row's edge is at 0, the last one's at 4096.
    north constant integer := CASE WHEN ST_YMax(bounds) > pole THEN 0 ELSE -64 END;
    south constant integer := CASE WHEN ST_YMin(bounds) < -pole THEN 4096 ELSE 4160 END;
    drawn constant geometry := ST_AsMVTGeom(tile_past_the_meridian(outline, bounds), bounds, 4096, 64, true);
    kept geometry;
BEGIN
    IF drawn IS NULL OR NOT (north = 0 AND ST_YMin(drawn) <= 0 OR south = 4096 AND ST_YMax(drawn) >= 4096) THEN
        RETURN QUERY SELECT drawn, NULL::boolean;
        RETURN;
    END IF;

    kept := ST_MakeEnvelope(-64, north, 4160, south, ST_SRID(drawn));
    RETURN QUERY
    SELECT shape.part, shape.is_land
      FROM (VALUES (ST_CollectionExtract(ST_Intersection(ST_MakeValid(drawn), kept), 3), true),
                   (ST_CollectionExtract(ST_Intersection(ST_Boundary(drawn), ST_Expand(kept, 0, -1)), 2), NULL)
           ) AS shape(part, is_land)
     WHERE NOT ST_IsEmpty(shape.part);
END;
$$;

COMMENT ON FUNCTION tile_shapes IS 'The rows a tile holds of one outline: the outline, and in the rows at the poles its land up to the edge of the flat map with its border beside it as a line (#3816)';

-- -----------------------------------------------------------------------------
-- Function: tile_world_view_root_regions
-- Class (d): a tile source Martin publishes. Returns root-level regions for a world view as MVT
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION tile_world_view_root_regions(
    z integer,
    x integer,
    y integer,
    query_params json DEFAULT '{}'::json
)
RETURNS bytea
LANGUAGE plpgsql
STABLE
PARALLEL SAFE
AS $$
DECLARE
    result bytea;
    bounds geometry;
    -- See tile_outline_tolerance(): an outline is served where its own is no larger.
    tolerance constant double precision := tile_outline_tolerance(z);
    p_world_view_id integer;
BEGIN
    p_world_view_id := query_param_int(query_params, 'world_view_id');

    -- Required, the way parent_id is on the two subdivision sources and
    -- world_view_id is on the island one: a tile parameter whose answer is
    -- meaningless without it is refused rather than defaulted. Otherwise the
    -- only other filter here is parent_region_id IS NULL, which every world
    -- view's roots satisfy, so a request that named none answered with all of
    -- them at once (#662). Nothing draws that way -- useTileUrls names the
    -- world view on both URLs it builds from this function -- but Martin is
    -- published unauthenticated, so what this answers to a request the
    -- application never makes is reachable all the same.
    IF p_world_view_id IS NULL THEN
        RETURN ''::bytea;
    END IF;

    bounds := ST_TileEnvelope(z, x, y);

    SELECT ST_AsMVT(tile, 'regions', 4096, 'geom', 'id') INTO result
    FROM (
        SELECT
            r.id,
            r.id as region_id,
            r.name,
            r.world_view_id,
            r.parent_region_id,
            r.color,
            r.uses_hull,
            EXISTS(SELECT 1 FROM regions c WHERE c.parent_region_id = r.id LIMIT 1) as has_subregions,
            (r.uses_hull AND r.hull_geom IS NOT NULL) as using_hull,
            shape.geom,
            shape.at_pole
        FROM regions r
        CROSS JOIN LATERAL tile_shapes(CASE
            -- Precomputed; see simplify_for_overview(). A NULL here
            -- means "not computed yet" and falls through to the low rung
            -- so an un-backfilled database renders as it always did.
            WHEN tolerance >= 25000 AND r.geom_overview IS NOT NULL
                THEN r.geom_overview
            WHEN tolerance >= 10000 AND r.geom_simplified_coarse IS NOT NULL
                THEN r.geom_simplified_coarse
            WHEN tolerance >= 5000 AND r.geom_simplified_low IS NOT NULL THEN r.geom_simplified_low
            WHEN tolerance >= 1000 AND r.geom_simplified_medium IS NOT NULL THEN r.geom_simplified_medium
            -- Display budget. What a tile costs is dominated by what it
            -- has to read: the eight roots of a base layer loaded by name weigh 386 MB and take
            -- 1.9 s to detoast, which is the floor under every tile that
            -- touches them, at any zoom, even one answering 62 bytes.
            -- pg_column_size() reads the TOAST header rather than the
            -- geometry (0.4 ms for those same 386 MB), so a feature too
            -- heavy to serve at full resolution is served one outline down.
            WHEN tolerance >= 250 OR pg_column_size(r.geom_3857) > 10485760
                THEN COALESCE(r.geom_simplified_fine, r.geom_simplified_medium, r.geom_3857)
            ELSE r.geom_3857
            END, bounds) AS shape
        WHERE r.parent_region_id IS NULL
          AND r.world_view_id = p_world_view_id
          AND NOT r.ended
          AND r.geom_3857 IS NOT NULL
          AND r.geom_3857 && bounds
    ) AS tile
    WHERE tile.geom IS NOT NULL;

    RETURN COALESCE(result, '');
END;
$$;

COMMENT ON FUNCTION tile_world_view_root_regions IS 'MVT tiles for root regions of a world view. Query params: world_view_id (required)';

-- -----------------------------------------------------------------------------
-- Function: tile_region_subregions
-- Class (d): a tile source Martin publishes. Returns subregions of a parent region as MVT
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION tile_region_subregions(
    z integer,
    x integer,
    y integer,
    query_params json DEFAULT '{}'::json
)
RETURNS bytea
LANGUAGE plpgsql
STABLE
PARALLEL SAFE
AS $$
DECLARE
    result bytea;
    bounds geometry;
    -- See tile_outline_tolerance(): an outline is served where its own is no larger.
    tolerance constant double precision := tile_outline_tolerance(z);
    p_parent_id integer;
BEGIN
    p_parent_id := query_param_int(query_params, 'parent_id');

    IF p_parent_id IS NULL THEN
        RETURN ''::bytea;
    END IF;

    bounds := ST_TileEnvelope(z, x, y);

    SELECT ST_AsMVT(tile, 'regions', 4096, 'geom', 'id') INTO result
    FROM (
        SELECT
            r.id,
            r.id as region_id,
            r.name,
            r.world_view_id,
            r.parent_region_id,
            r.color,
            r.uses_hull,
            EXISTS(SELECT 1 FROM regions c WHERE c.parent_region_id = r.id LIMIT 1) as has_subregions,
            (r.uses_hull AND r.hull_geom IS NOT NULL) as using_hull,
            shape.geom,
            shape.at_pole
        FROM regions r
        CROSS JOIN LATERAL tile_shapes(CASE
            -- Precomputed; see simplify_for_overview(). A NULL here
            -- means "not computed yet" and falls through to the low rung
            -- so an un-backfilled database renders as it always did.
            WHEN tolerance >= 25000 AND r.geom_overview IS NOT NULL
                THEN r.geom_overview
            WHEN tolerance >= 10000 AND r.geom_simplified_coarse IS NOT NULL
                THEN r.geom_simplified_coarse
            WHEN tolerance >= 5000 AND r.geom_simplified_low IS NOT NULL THEN r.geom_simplified_low
            WHEN tolerance >= 1000 AND r.geom_simplified_medium IS NOT NULL THEN r.geom_simplified_medium
            -- Display budget. What a tile costs is dominated by what it
            -- has to read: the eight roots of a base layer loaded by name weigh 386 MB and take
            -- 1.9 s to detoast, which is the floor under every tile that
            -- touches them, at any zoom, even one answering 62 bytes.
            -- pg_column_size() reads the TOAST header rather than the
            -- geometry (0.4 ms for those same 386 MB), so a feature too
            -- heavy to serve at full resolution is served one outline down.
            WHEN tolerance >= 250 OR pg_column_size(r.geom_3857) > 10485760
                THEN COALESCE(r.geom_simplified_fine, r.geom_simplified_medium, r.geom_3857)
            ELSE r.geom_3857
            END, bounds) AS shape
        WHERE r.parent_region_id = p_parent_id
          AND NOT r.ended
          AND r.geom_3857 IS NOT NULL
          AND r.geom_3857 && bounds
    ) AS tile
    WHERE tile.geom IS NOT NULL;

    RETURN COALESCE(result, '');
END;
$$;

COMMENT ON FUNCTION tile_region_subregions IS 'MVT tiles for subregions of a parent region. Query params: parent_id (required)';

-- -----------------------------------------------------------------------------
-- Function: tile_root_divisions
-- Class (d): a tile source Martin publishes. Returns the base layer's root divisions (country units) as MVT. The name says
-- no provider: the base layer is whichever dataset administrative_divisions
-- holds (ADR-0018), and this name is the public tile URL
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION tile_root_divisions(
    z integer,
    x integer,
    y integer,
    query_params json DEFAULT '{}'::json
)
RETURNS bytea
LANGUAGE sql
STABLE
PARALLEL SAFE
AS $$
    SELECT COALESCE((
        SELECT ST_AsMVT(tile, 'divisions', 4096, 'geom', 'id')
        FROM (
            SELECT
                d.id,
                d.id as division_id,
                d.name,
                d.parent_id,
                d.has_children,
                shape.geom,
                shape.at_pole
            FROM administrative_divisions d
            CROSS JOIN tile_outline_tolerance(z) AS tolerance
            CROSS JOIN LATERAL tile_shapes(CASE
                -- Precomputed; see simplify_for_overview(). NULL here means
                -- "not computed yet" and falls through to the low rung.
                WHEN tolerance >= 25000 AND d.geom_overview_3857 IS NOT NULL THEN d.geom_overview_3857
                WHEN tolerance >= 10000 AND d.geom_simplified_coarse_3857 IS NOT NULL
                    THEN d.geom_simplified_coarse_3857
                WHEN tolerance >= 5000 AND d.geom_simplified_low_3857 IS NOT NULL THEN d.geom_simplified_low_3857
                WHEN tolerance >= 1000 AND d.geom_simplified_medium_3857 IS NOT NULL THEN d.geom_simplified_medium_3857
                -- Display budget, as in tile_world_view_root_regions: North
                -- America's division weighs 86 MB, and a zoom-9 tile over
                -- Lisbon spent 2,746 ms reading rows like it to answer 62
                -- bytes. One rung down answers the same tile in 83 ms.
                WHEN tolerance >= 250 OR pg_column_size(d.geom_3857) > 10485760
                    THEN COALESCE(d.geom_simplified_fine_3857, d.geom_simplified_medium_3857, d.geom_3857)
                ELSE d.geom_3857
                END, ST_TileEnvelope(z, x, y)) AS shape
            WHERE d.parent_id IS NULL
              AND d.geom_3857 IS NOT NULL
              AND d.geom_3857 && ST_TileEnvelope(z, x, y)
        ) AS tile
        WHERE tile.geom IS NOT NULL
    ), ''::bytea)
$$;

COMMENT ON FUNCTION tile_root_divisions IS 'MVT tiles for the root divisions of the administrative base layer (country units)';

-- -----------------------------------------------------------------------------
-- Function: tile_division_subdivisions
-- Class (d): a tile source Martin publishes. Returns the subdivisions of a parent division as MVT
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION tile_division_subdivisions(
    z integer,
    x integer,
    y integer,
    query_params json DEFAULT '{}'::json
)
RETURNS bytea
LANGUAGE plpgsql
STABLE
PARALLEL SAFE
AS $$
DECLARE
    result bytea;
    bounds geometry;
    -- See tile_outline_tolerance(): an outline is served where its own is no larger.
    tolerance constant double precision := tile_outline_tolerance(z);
    p_parent_id integer;
BEGIN
    p_parent_id := query_param_int(query_params, 'parent_id');

    IF p_parent_id IS NULL THEN
        RETURN ''::bytea;
    END IF;

    bounds := ST_TileEnvelope(z, x, y);

    SELECT ST_AsMVT(tile, 'divisions', 4096, 'geom', 'id') INTO result
    FROM (
        SELECT
            d.id,
            d.id as division_id,
            d.name,
            d.parent_id,
            d.has_children,
            shape.geom,
            shape.at_pole
        FROM administrative_divisions d
        CROSS JOIN LATERAL tile_shapes(CASE
            -- Precomputed; see simplify_for_overview(). NULL here means
            -- "not computed yet" and falls through to the low rung.
            WHEN tolerance >= 25000 AND d.geom_overview_3857 IS NOT NULL THEN d.geom_overview_3857
            WHEN tolerance >= 10000 AND d.geom_simplified_coarse_3857 IS NOT NULL
                THEN d.geom_simplified_coarse_3857
            WHEN tolerance >= 5000 AND d.geom_simplified_low_3857 IS NOT NULL THEN d.geom_simplified_low_3857
            WHEN tolerance >= 1000 AND d.geom_simplified_medium_3857 IS NOT NULL THEN d.geom_simplified_medium_3857
            -- Display budget, as in tile_world_view_root_regions: North
            -- America's division weighs 86 MB, and a zoom-9 tile over
            -- Lisbon spent 2,746 ms reading rows like it to answer 62
            -- bytes. One rung down answers the same tile in 83 ms.
            WHEN tolerance >= 250 OR pg_column_size(d.geom_3857) > 10485760
                THEN COALESCE(d.geom_simplified_fine_3857, d.geom_simplified_medium_3857, d.geom_3857)
            ELSE d.geom_3857
            END, bounds) AS shape
        WHERE d.parent_id = p_parent_id
          AND d.geom_3857 IS NOT NULL
          AND d.geom_3857 && bounds
    ) AS tile
    WHERE tile.geom IS NOT NULL;

    RETURN COALESCE(result, '');
END;
$$;

COMMENT ON FUNCTION tile_division_subdivisions IS 'MVT tiles for the subdivisions of a parent division. Query params: parent_id (required)';

-- -----------------------------------------------------------------------------
-- Function: tile_region_islands
-- Class (d): a tile source Martin publishes. Returns real island boundaries for regions using hull display
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION tile_region_islands(
    z integer,
    x integer,
    y integer,
    query_params json DEFAULT '{}'::json
)
RETURNS bytea
LANGUAGE plpgsql
STABLE
PARALLEL SAFE
AS $$
DECLARE
    result bytea;
    bounds geometry;
    -- See tile_outline_tolerance(): an outline is served where its own is no larger.
    tolerance constant double precision := tile_outline_tolerance(z);
    p_world_view_id integer;
    p_parent_id integer;
BEGIN
    p_world_view_id := query_param_int(query_params, 'world_view_id');
    p_parent_id := query_param_int(query_params, 'parent_id');

    -- Optional, so NULL means the whole world view; a parent_id that was sent
    -- and does not read as an id narrows to nothing rather than widening to
    -- that (#664). An empty one is what a URL built from an unset variable
    -- carries, and reads as absent.
    IF p_parent_id IS NULL AND query_param_sent(query_params, 'parent_id') THEN
        RETURN ''::bytea;
    END IF;

    -- Required, the way parent_id is on the two subdivision sources: a tile
    -- parameter whose answer is meaningless without it is refused rather than
    -- defaulted. This one filters on uses_hull alone otherwise, so a request
    -- that named no scope answered with the islands of every hull region in the
    -- database: drawn over whichever world view was open, above the main source,
    -- and clickable there (#660). A parent id belongs to one world view already;
    -- what the root of a world view asks for is the whole of it, and that is
    -- the request that carried nothing. The two other world-view sources
    -- require theirs the same way (#662).
    IF p_world_view_id IS NULL THEN
        RETURN ''::bytea;
    END IF;

    bounds := ST_TileEnvelope(z, x, y);

    SELECT ST_AsMVT(tile, 'islands', 4096, 'geom', 'id') INTO result
    FROM (
        SELECT
            r.id,
            r.id as region_id,
            r.name,
            r.color,
            shape.geom,
            shape.at_pole
        FROM regions r
        CROSS JOIN LATERAL tile_shapes(CASE
            -- No cheap rung here on purpose: this layer exists to draw
            -- the small parts drop_small_parts() throws away.
            WHEN tolerance >= 5000 AND r.geom_simplified_low_real IS NOT NULL THEN r.geom_simplified_low_real
            WHEN tolerance >= 1000 AND r.geom_simplified_medium_real IS NOT NULL THEN r.geom_simplified_medium_real
            -- The display budget is orthogonal to that, and applies as
            -- it does in the other five functions: the rows this layer
            -- serves are hull regions, whose real geometry is every
            -- island they are made of.
            WHEN tolerance >= 250 OR pg_column_size(r.geom_3857) > 10485760
                THEN COALESCE(r.geom_simplified_fine_real, r.geom_simplified_medium_real, r.geom_3857)
            ELSE r.geom_3857
            END, bounds) AS shape
        WHERE r.world_view_id = p_world_view_id
          AND r.uses_hull = true
          AND NOT r.ended
          AND r.hull_geom IS NOT NULL
          AND r.geom_3857 IS NOT NULL
          AND (p_parent_id IS NULL OR r.parent_region_id = p_parent_id)
          AND r.geom_3857 && bounds
    ) AS tile
    WHERE tile.geom IS NOT NULL;

    RETURN COALESCE(result, '');
END;
$$;

COMMENT ON FUNCTION tile_region_islands IS 'MVT tiles for real island boundaries of hull regions. Query params: world_view_id (required), parent_id (optional)';

-- -----------------------------------------------------------------------------
-- Function: tile_world_view_all_leaf_regions
-- Class (d): a tile source Martin publishes. Returns ALL leaf regions (regions without subregions) for a world view
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION tile_world_view_all_leaf_regions(
    z integer,
    x integer,
    y integer,
    query_params json DEFAULT '{}'::json
)
RETURNS bytea
LANGUAGE plpgsql
STABLE
PARALLEL SAFE
AS $$
DECLARE
    result bytea;
    bounds geometry;
    -- See tile_outline_tolerance(): an outline is served where its own is no larger.
    tolerance constant double precision := tile_outline_tolerance(z);
    p_world_view_id integer;
BEGIN
    p_world_view_id := query_param_int(query_params, 'world_view_id');

    -- Required, as on the root-region source above and for the same reason.
    -- This one is the broader leak of the two: is_leaf is a property of a row
    -- rather than a scope, so an unscoped request answered with every leaf
    -- region in the database -- the whole of every world view, at the zoom a
    -- world view's own map opens on (#662).
    IF p_world_view_id IS NULL THEN
        RETURN ''::bytea;
    END IF;

    bounds := ST_TileEnvelope(z, x, y);

    SELECT ST_AsMVT(tile, 'regions', 4096, 'geom', 'id') INTO result
    FROM (
        SELECT
            r.id,
            r.id as region_id,
            r.name,
            r.world_view_id,
            r.parent_region_id,
            r.color,
            r.uses_hull,
            false as has_subregions,
            (r.uses_hull AND r.hull_geom IS NOT NULL) as using_hull,
            shape.geom,
            shape.at_pole
        FROM regions r
        CROSS JOIN LATERAL tile_shapes(CASE
            -- Precomputed; see simplify_for_overview(). A NULL here
            -- means "not computed yet" and falls through to the low rung
            -- so an un-backfilled database renders as it always did.
            WHEN tolerance >= 25000 AND r.geom_overview IS NOT NULL
                THEN r.geom_overview
            WHEN tolerance >= 10000 AND r.geom_simplified_coarse IS NOT NULL
                THEN r.geom_simplified_coarse
            WHEN tolerance >= 5000 AND r.geom_simplified_low IS NOT NULL THEN r.geom_simplified_low
            WHEN tolerance >= 1000 AND r.geom_simplified_medium IS NOT NULL THEN r.geom_simplified_medium
            -- Display budget. What a tile costs is dominated by what it
            -- has to read: the eight roots of a base layer loaded by name weigh 386 MB and take
            -- 1.9 s to detoast, which is the floor under every tile that
            -- touches them, at any zoom, even one answering 62 bytes.
            -- pg_column_size() reads the TOAST header rather than the
            -- geometry (0.4 ms for those same 386 MB), so a feature too
            -- heavy to serve at full resolution is served one outline down.
            WHEN tolerance >= 250 OR pg_column_size(r.geom_3857) > 10485760
                THEN COALESCE(r.geom_simplified_fine, r.geom_simplified_medium, r.geom_3857)
            ELSE r.geom_3857
            END, bounds) AS shape
        WHERE r.world_view_id = p_world_view_id
          AND r.geom_3857 IS NOT NULL
          AND r.geom_3857 && bounds
          AND r.is_leaf = true
    ) AS tile
    WHERE tile.geom IS NOT NULL;

    RETURN COALESCE(result, '');
END;
$$;

COMMENT ON FUNCTION tile_world_view_all_leaf_regions IS 'MVT tiles for all leaf regions (no subregions) of a world view. Query params: world_view_id (required)';

GRANT EXECUTE ON FUNCTION tile_world_view_root_regions TO PUBLIC;
GRANT EXECUTE ON FUNCTION tile_region_subregions TO PUBLIC;
GRANT EXECUTE ON FUNCTION tile_root_divisions TO PUBLIC;
GRANT EXECUTE ON FUNCTION tile_division_subdivisions TO PUBLIC;
GRANT EXECUTE ON FUNCTION tile_region_islands TO PUBLIC;
GRANT EXECUTE ON FUNCTION tile_world_view_all_leaf_regions TO PUBLIC;
