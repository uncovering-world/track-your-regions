-- 319-a-region-is-closed-with-its-period.sql
--
-- A region of a world view has a period, and an end closes it as an entity (#2891, ADR-0219 decision 6,
-- ADR-0225 decisions 36 and 41): Artsakh, closed on 1 January 2024, is kept with its ticks and drawn on
-- no map of today. The period's columns and their check are already the schema's (migration 264). This
-- file adds the check that an end is entered only once its day has come, draws no closed region in the
-- three tiles of a world view's regions, and bumps the view's tiles when a region closes or opens again,
-- since db:migrate does not re-apply db/init/01-schema.sql.
-- db/init/09-placement.sql, 11-hand-placement.sql, 12-visits.sql and 13-countries.sql, re-applied after
-- this file, leave a closed region out of placement, covers, havens and offers, and hold a trip on a
-- region to its period. No region holds a period yet, so nothing is placed again.

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'regions_end_come' AND conrelid = 'regions'::regclass) THEN
    ALTER TABLE regions ADD CONSTRAINT regions_end_come CHECK (((NOT ended) OR (date_first(until_year, until_month, until_day, (until_span)::text) <= current_day_index())));
  END IF;
END $$;

COMMENT ON COLUMN regions.ended IS 'The region is closed as an entity, replaced by a change of country or power (ADR-0219 decision 6, ADR-0225 decision 36): kept with its ticks, drawn on no map of today, holding no derived placement and covering nothing. True exactly where its period has an end (until_*). Written with the period by db/regionWriter.ts alone (setRegionPeriod, #2891).';
COMMENT ON COLUMN regions.from_year IS 'When the region began, with from_month and from_day, to the precision an admin gave it: South Sudan from 9 July 2011. A dated trip before it is refused (trip_misfit(), ADR-0225 decision 41). Written by db/regionWriter.ts alone (setRegionPeriod, #2891).';
COMMENT ON COLUMN regions.until_year IS 'When the region ended, with until_month and until_day: Artsakh until 1 January 2024. An end closes the region (ended), and is entered only once its day has come (regions_end_come). Written by db/regionWriter.ts alone (setRegionPeriod, #2891).';

-- Class (d): a Martin tile function, the root regions of a world view; a closed region draws nothing.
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
        RETURN '';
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
            ST_AsMVTGeom(
                CASE
                    -- Precomputed; see simplify_for_overview(). A NULL here
                    -- means "not computed yet" and falls through to the low rung
                    -- so an un-backfilled database renders as it always did.
                    WHEN z <= 2 AND r.geom_overview IS NOT NULL
                        THEN r.geom_overview
                    WHEN z <= 4 AND r.geom_simplified_coarse IS NOT NULL
                        THEN r.geom_simplified_coarse
                    WHEN z <= 4 AND r.geom_simplified_low IS NOT NULL THEN r.geom_simplified_low
                    WHEN z <= 8 AND r.geom_simplified_medium IS NOT NULL THEN r.geom_simplified_medium
                    -- Display budget. What a tile costs is dominated by what it
                    -- has to read: the eight root divisions weigh 386 MB and take
                    -- 1.9 s to detoast, which is the floor under every tile that
                    -- touches them, at any zoom, even one answering 62 bytes.
                    -- pg_column_size() reads the TOAST header rather than the
                    -- geometry (0.4 ms for those same 386 MB), so a feature too
                    -- heavy to serve at full resolution is served one rung down.
                    WHEN pg_column_size(r.geom_3857) > 10485760
                         AND r.geom_simplified_medium IS NOT NULL
                        THEN r.geom_simplified_medium
                    ELSE r.geom_3857
                END,
                bounds, 4096, 64, true
            ) AS geom
        FROM regions r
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

-- Class (d): a Martin tile function, the regions under one region; a closed region draws nothing.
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
    p_parent_id integer;
BEGIN
    p_parent_id := query_param_int(query_params, 'parent_id');

    IF p_parent_id IS NULL THEN
        RETURN '';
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
            ST_AsMVTGeom(
                CASE
                    -- Precomputed; see simplify_for_overview(). A NULL here
                    -- means "not computed yet" and falls through to the low rung
                    -- so an un-backfilled database renders as it always did.
                    WHEN z <= 2 AND r.geom_overview IS NOT NULL
                        THEN r.geom_overview
                    WHEN z <= 4 AND r.geom_simplified_coarse IS NOT NULL
                        THEN r.geom_simplified_coarse
                    WHEN z <= 4 AND r.geom_simplified_low IS NOT NULL THEN r.geom_simplified_low
                    WHEN z <= 8 AND r.geom_simplified_medium IS NOT NULL THEN r.geom_simplified_medium
                    -- Display budget. What a tile costs is dominated by what it
                    -- has to read: the eight root divisions weigh 386 MB and take
                    -- 1.9 s to detoast, which is the floor under every tile that
                    -- touches them, at any zoom, even one answering 62 bytes.
                    -- pg_column_size() reads the TOAST header rather than the
                    -- geometry (0.4 ms for those same 386 MB), so a feature too
                    -- heavy to serve at full resolution is served one rung down.
                    WHEN pg_column_size(r.geom_3857) > 10485760
                         AND r.geom_simplified_medium IS NOT NULL
                        THEN r.geom_simplified_medium
                    ELSE r.geom_3857
                END,
                bounds, 4096, 64, true
            ) AS geom
        FROM regions r
        WHERE r.parent_region_id = p_parent_id
          AND NOT r.ended
          AND r.geom_3857 IS NOT NULL
          AND r.geom_3857 && bounds
    ) AS tile
    WHERE tile.geom IS NOT NULL;

    RETURN COALESCE(result, '');
END;
$$;

-- Class (d): a Martin tile function, the hulls of a world view's regions; a closed region draws nothing.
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
        RETURN '';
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
        RETURN '';
    END IF;

    bounds := ST_TileEnvelope(z, x, y);

    SELECT ST_AsMVT(tile, 'islands', 4096, 'geom', 'id') INTO result
    FROM (
        SELECT
            r.id,
            r.id as region_id,
            r.name,
            r.color,
            ST_AsMVTGeom(
                CASE
                    -- No cheap rung here on purpose: this layer exists to draw
                    -- the small parts drop_small_parts() throws away.
                    WHEN z <= 4 AND r.geom_simplified_low_real IS NOT NULL THEN r.geom_simplified_low_real
                    WHEN z <= 8 AND r.geom_simplified_medium_real IS NOT NULL THEN r.geom_simplified_medium_real
                    -- The display budget is orthogonal to that, and applies as
                    -- it does in the other five functions: the rows this layer
                    -- serves are hull regions, whose real geometry is every
                    -- island they are made of.
                    WHEN pg_column_size(r.geom_3857) > 10485760
                         AND r.geom_simplified_medium_real IS NOT NULL
                        THEN r.geom_simplified_medium_real
                    ELSE r.geom_3857
                END,
                bounds, 4096, 64, true
            ) AS geom
        FROM regions r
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

DROP TRIGGER IF EXISTS trg_regions_tile_version_attributes ON regions;
CREATE CONSTRAINT TRIGGER trg_regions_tile_version_attributes
    AFTER UPDATE OF name, color, parent_region_id, world_view_id, uses_hull, is_leaf, ended ON regions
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

COMMIT;
