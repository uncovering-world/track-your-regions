-- One more outline of every region and division, 250 m off at most, between the 1 km one and the real one
-- (#3630, ADR-0325 decision 3), and the coarsest one made at 25 km in place of 50, since zoom 1 is drawn from it
-- again (ADR-0326). The columns are added here because the rows are filled here; db/init/23-tiles.sql,
-- applied after this file, keeps them filled and draws from them.
--
-- The rows are written a batch at a time and each batch is committed, so the map is served meanwhile, and a run
-- that is cut short is taken up where it stopped: only what is still NULL is computed. Until its row is filled a
-- region is drawn from the 1 km outline, as before. Run it while nothing computes a region's outline: the triggers
-- that would keep a filled row in step come with the domain file.
SET lock_timeout = '10s';
ALTER TABLE regions ADD COLUMN IF NOT EXISTS geom_simplified_fine geometry(MultiPolygon, 3857);
ALTER TABLE regions ADD COLUMN IF NOT EXISTS geom_simplified_fine_real geometry(MultiPolygon, 3857);
ALTER TABLE administrative_divisions ADD COLUMN IF NOT EXISTS geom_simplified_fine_3857 geometry(MultiPolygon, 3857);
RESET lock_timeout;

-- The two trigger functions of 01-schema.sql that make the coarsest outline take the new tolerance. It is the only
-- change that file makes to them, so it is made to the text the database holds, and a second run finds nothing left.
DO $$
DECLARE
    maker regproc;
BEGIN
    FOREACH maker IN ARRAY ARRAY['update_regions_geom_3857', 'update_admin_div_geom_3857']::regproc[] LOOP
        EXECUTE replace(pg_get_functiondef(maker), ', 50000)', ', 25000)');
    END LOOP;
END;
$$;

DO $$
DECLARE
    batch integer[];
    parent integer;
    done integer := 0;
BEGIN
    -- Divisions, row by row, as their other outlines are. A batch is 2,000 rows or 50 MB of outlines, whichever
    -- comes first: the continents come first by id, Europe's alone is 74 MB, and each is a batch of its own.
    LOOP
        SELECT array_agg(id) INTO batch FROM (
            SELECT id, sum(pg_column_size(geom_3857)) OVER (ORDER BY id) - pg_column_size(geom_3857) AS before
            FROM (
                SELECT id, geom_3857 FROM administrative_divisions
                WHERE id > done AND geom_simplified_fine_3857 IS NULL AND geom_3857 IS NOT NULL
                ORDER BY id LIMIT 2000
            ) following
        ) next
        WHERE before < 50000000;
        EXIT WHEN batch IS NULL;
        UPDATE administrative_divisions
        SET geom_simplified_fine_3857 = simplify_for_zoom(geom_3857, 250, 0, 0),
            geom_overview_3857 = simplify_for_overview(geom_simplified_low_3857, 25000)
        WHERE id = ANY(batch);
        COMMIT;
        SELECT max(b) INTO done FROM unnest(batch) b;
    END LOOP;

    -- Regions with siblings, a whole set at once: a border two of them share is simplified once for both.
    FOR parent IN
        SELECT parent_region_id FROM regions
        WHERE parent_region_id IS NOT NULL AND geom_3857 IS NOT NULL AND NOT COALESCE(uses_hull, false)
        GROUP BY parent_region_id
        HAVING count(*) > 1 AND count(*) > count(geom_simplified_fine)
        ORDER BY parent_region_id
    LOOP
        UPDATE regions r
        SET geom_simplified_fine = sub.fine,
            geom_overview = sub.overview
        FROM (
            SELECT id,
                validate_multipolygon(ST_CoverageSimplify(geom_3857, 250) OVER ()) AS fine,
                validate_multipolygon(ST_CoverageSimplify(
                    drop_small_parts(geom_simplified_low, 625000000), 25000) OVER ()) AS overview
            FROM regions
            WHERE parent_region_id = parent AND geom_3857 IS NOT NULL AND NOT COALESCE(uses_hull, false)
        ) sub
        WHERE r.id = sub.id;
        COMMIT;
    END LOOP;

    -- The rest: a world view's roots, a lone child, a hull region with its coasts beside its hull.
    LOOP
        SELECT array_agg(id) INTO batch FROM (
            SELECT id FROM regions
            WHERE geom_simplified_fine IS NULL AND geom_3857 IS NOT NULL
            ORDER BY id LIMIT 1
        ) next;
        EXIT WHEN batch IS NULL;
        UPDATE regions
        SET geom_simplified_fine = simplify_for_zoom(
                CASE WHEN uses_hull THEN COALESCE(hull_geom_3857, geom_3857) ELSE geom_3857 END, 250, 0, 0),
            geom_simplified_fine_real = simplify_for_zoom(CASE WHEN uses_hull THEN geom_3857 END, 250, 0, 0),
            geom_overview = simplify_for_overview(geom_simplified_low, 25000)
        WHERE id = ANY(batch);
        COMMIT;
    END LOOP;
END;
$$;

-- A tile is cached under its world view's version (ADR-0075). The trigger that bumps it for these columns comes with the domain file.
UPDATE world_views SET tile_version = COALESCE(tile_version, 0) + 1;
