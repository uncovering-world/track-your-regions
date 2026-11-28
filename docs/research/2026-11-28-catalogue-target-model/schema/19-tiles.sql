-- =============================================================================================
-- 19. Martin's tile functions (no table is published; a required parameter missing answers 204)
-- =============================================================================================

-- A tile source's integer parameter, NULL for a missing, empty or malformed one, so Martin answers 204 and never 500 (#664).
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

-- The rung a shape is served at zoom z to zoom 8 (ADR-0031), as the expression of shapes s a tile function reads, so a
-- tile reads that rung and no other: its hull where it is drawn by one; else the overview rung to zoom 2, the coarse one
-- to 4 and the medium one to 8. From zoom 9 a canon release's and a view's tiles read the shapes' pieces
-- (shape_pieces_drawn()), and the base layer, which reads one parent's children, its unit's fine rung to zoom 10 and its
-- outline beyond, or the fine rung where the outline is past the display budget of 10 MB (pg_column_size() reads the
-- TOAST header, not the outline: the weight of a 386 MB row is read in 0.4 ms where the row takes 1.9 s). An islands
-- layer (the real coastline under a hull) reads it without the hull. A layer clips its rung only on the rows it draws:
-- the clip is its query's output and nothing filters on it (ST_AsMVT leaves out a row whose clip is empty), so it runs
-- above the join, never in the scan of shapes, where it would run on every shape whose box meets the tile, a
-- continent's outline under a commune's.
CREATE OR REPLACE FUNCTION shape_rung(z integer, with_hull boolean DEFAULT true) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN z <= 8 AND with_hull THEN 'coalesce(s.hull, ' ELSE '(' END
         || CASE WHEN z <= 2 THEN 's.overview' WHEN z <= 4 THEN 's.coarse' WHEN z <= 8 THEN 's.medium' WHEN z <= 10 THEN 's.fine'
                 ELSE 'CASE WHEN pg_column_size(s.geom) > 10485760 THEN s.fine ELSE s.geom END' END || ')'
$$;

-- What a tile from zoom 9 draws of the shapes the condition on shapes s (and what it joins) names: per shape, its
-- pieces whose box meets the tile ($1), the fine rung's to zoom 10 and the outline's beyond, each clipped to the tile and
-- then united, so a shape is one feature with no seam between its pieces; a derived table p(shape_id, geom). A tile
-- reads the pieces near it and never a whole outline: Canada, the United States and Russia in a Toronto tile cost what
-- their few pieces there cost (ADR-0054).
CREATE OR REPLACE FUNCTION shape_pieces_drawn(z integer, joins text, cond text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT format('(SELECT p.shape_id, ST_CollectionExtract(ST_UnaryUnion(ST_Collect(ST_AsMVTGeom(p.geom, $1, 4096, 64, true))), 3) AS geom
                    FROM shape_pieces p JOIN shapes s ON s.id = p.shape_id %s
                   WHERE p.outline = %L AND p.geom && $1 AND %s
                   GROUP BY p.shape_id) p', joins, z >= 11, cond)
$$;

-- The edge column of canon_leaf_edges e a tile at zoom z reads: the rung its regions are drawn at, the outline's from 11.
CREATE OR REPLACE FUNCTION edge_rung(z integer) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN z <= 2 THEN 'e.overview' WHEN z <= 4 THEN 'e.coarse' WHEN z <= 8 THEN 'e.medium' WHEN z <= 10 THEN 'e.fine' ELSE 'e.geom' END
$$;

-- Martin: a canon release's regions, the real coastline of its leaves drawn by a hull (to zoom 8; the outline itself
-- beyond), and the edges its leaves share, each at its zoom's rung. stage 1 draws the Stage 1 regions, 2 the leaves; the
-- release named, else the one that speaks for the day named (a trip's period map: Dubrovnik in 1985 in Yugoslavia's
-- borders, a day before 1970 negative), else the one readers read today. A live release is drawn, and a withdrawn one
-- named by its id: a traveller's map of a day names the release their rows read for it (traveller_release_on()), never
-- the day alone, so the tile draws the borders the painted rows stand on, the release a new one replaced among them
-- until the pass reaches the traveller; its shapes go once no traveller reads it (release_shapes_unread()). A staged
-- release draws nothing, and so does a request that names what it cannot mean: a release_id, day or stage sent that
-- does not read as one (an ISO date for the day: never today's borders for a trip of 1985), as a parent_id (#664).
-- Each leaf carries its own id
-- and its Stage 1 region's, and an edge both sides' ids, so the client colours by the countries a point of view gives
-- (one call of country_leaves() per view, cached by the client) and dashes an edge whose two sides it gives two
-- countries: no border is stored per point of view. No user data, so published like the base layer. Its statements are
-- planned for each call (EXECUTE), so a tile costs the same on every call of a pooled session, and read only the rung
-- its zoom needs (shape_rung(), shape_pieces_drawn(), edge_rung()).
CREATE OR REPLACE FUNCTION tile_canon_regions(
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
    p_day text := nullif(query_params->>'day', '');
    p_named integer := query_param_int(query_params, 'release_id');
    p_release integer := coalesce(p_named,
                                  CASE WHEN p_day ~ '^-?[0-9]{1,7}$' THEN current_release(int4range(p_day::int, p_day::int + 1)) END,
                                  current_release());
    p_stage integer := coalesce(query_param_int(query_params, 'stage'), 2);
    bounds geometry := ST_TileEnvelope(z, x, y);
    regs bytea;
    isl bytea;
    edges bytea;
BEGIN
    IF (p_named IS NULL AND coalesce(query_params->>'release_id', '') <> '') OR (p_day IS NOT NULL AND p_day !~ '^-?[0-9]{1,7}$')
       OR (query_param_int(query_params, 'stage') IS NULL AND coalesce(query_params->>'stage', '') <> '') OR p_stage NOT IN (1, 2)
       OR NOT EXISTS (SELECT 1 FROM canon_releases r WHERE r.id = p_release
                         AND (r.state = 'live' OR (r.state = 'withdrawn' AND p_named IS NOT NULL))) THEN
        RETURN ''::bytea;
    END IF;
    EXECUTE format($q$
        SELECT ST_AsMVT(t, 'regions', 4096, 'geom', 'id') FROM (
            SELECT s.canon_region_id AS id, s.canon_region_id AS region_id, cr.external_id, crr.name, crr.parent_region_id,
                   crr.stage, l.is_leaf, %s AS geom
              FROM %s JOIN canon_regions cr ON cr.id = s.canon_region_id
              JOIN canon_region_releases crr ON crr.release_id = s.release_id AND crr.region_id = s.canon_region_id
             CROSS JOIN LATERAL (SELECT s.canon_region_id IN (SELECT lf.region_id FROM release_leaves($2::smallint) lf) AS is_leaf) l
             WHERE s.release_id = $2 AND %s
               AND (CASE WHEN $3 = 1 THEN crr.stage = 1 ELSE l.is_leaf END)
        ) AS t$q$,
        CASE WHEN z <= 8 THEN format('ST_AsMVTGeom(%s, $1, 4096, 64, true)', shape_rung(z)) ELSE 'p.geom' END,
        CASE WHEN z <= 8 THEN 'shapes s' ELSE shape_pieces_drawn(z, '', 's.release_id = $2') || ' JOIN shapes s ON s.id = p.shape_id' END,
        CASE WHEN z <= 8 THEN '(s.geom && $1 OR s.hull && $1)' ELSE 'true' END) INTO regs USING bounds, p_release, p_stage;
    IF z <= 8 THEN
        EXECUTE format($q$
            SELECT ST_AsMVT(t, 'islands', 4096, 'geom', 'id') FROM (
                SELECT s.canon_region_id AS id, s.canon_region_id AS region_id, ST_AsMVTGeom(%s, $1, 4096, 64, true) AS geom
                  FROM shapes s WHERE s.release_id = $2 AND s.hull IS NOT NULL AND s.geom && $1
            ) AS t$q$, shape_rung(z, false)) INTO isl USING bounds, p_release;
    END IF;
    EXECUTE format($q$
        SELECT ST_AsMVT(t, 'edges', 4096, 'geom') FROM (
            SELECT e.a_region_id, e.b_region_id, ST_AsMVTGeom(%1$s, $1, 4096, 64, true) AS geom
              FROM canon_leaf_edges e WHERE e.release_id = $2 AND e.geom && $1 AND %1$s IS NOT NULL
        ) AS t$q$, edge_rung(z)) INTO edges USING bounds, p_release;
    RETURN coalesce(regs, '') || coalesce(isl, '') || coalesce(edges, '');
END;
$$;

-- A view's OPEN regions in the layer 'regions': its roots, a region's children (parent_id), or every leaf
-- (leaves=true); and in the layer 'islands', to zoom 8, the real coastline of the view's regions drawn by a hull (all
-- of the view's, or the children's of parent_id), which the hull hides. The view is world_view_id, else parent_id's; a
-- request that names neither (#662) answers an empty tile, and so does a view the reader may not read: a public view
-- is anyone's; a private one (a traveller's own map, a view an admin imported and is building, which is published only
-- once every region has its outline) is its owner's and every curator's and admin's (is_curator()). p_user NULL reads
-- the public views alone. The application's door, for the editor and a traveller's own map (the backend names the
-- signed-in reader); Martin's is tile_view_regions(), and the tile server's role executes this one not.
-- A parent_id sent that does not read as an id narrows to nothing (#664). A closed region, or one never drawn, has no
-- shape and is in no tile; one whose outline a derivation cleared is drawn by its last shape until the drawing worker draws
-- it again (draw_region_sets()). Its statements are planned for each call and read the rung its zoom needs, as the
-- canon's: from zoom 9 the shapes' pieces, so a view's leaves in Toronto do not clip Canada's and Russia's outlines.
CREATE OR REPLACE FUNCTION view_tile_for(
    p_user integer,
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
    p integer := query_param_int(query_params, 'parent_id');
    v integer := coalesce(query_param_int(query_params, 'world_view_id'), (SELECT r.world_view_id FROM regions r WHERE r.id = p));
    leaves boolean := coalesce(query_params->>'leaves', '') = 'true';
    bounds geometry := ST_TileEnvelope(z, x, y);
    regs bytea;
    isl bytea;
    picked text := 'NOT r.ended AND r.world_view_id = $2 AND (CASE WHEN $3 IS NOT NULL THEN r.parent_region_id = $3 WHEN $4 THEN r.is_leaf ELSE r.parent_region_id IS NULL END)';
BEGIN
    IF p IS NULL AND coalesce(query_params ->> 'parent_id', '') <> '' THEN
        RETURN ''::bytea;
    END IF;
    -- two branches, so a public read never asks the accounts (Martin's door runs as a role that reads none)
    IF p_user IS NULL THEN
        IF NOT EXISTS (SELECT 1 FROM world_views w WHERE w.id = v AND w.is_public) THEN
            RETURN ''::bytea;
        END IF;
    ELSIF NOT EXISTS (SELECT 1 FROM world_views w WHERE w.id = v AND (w.is_public OR w.owner_user_id = p_user OR is_curator(p_user))) THEN
        RETURN ''::bytea;
    END IF;
    EXECUTE format($q$
        SELECT ST_AsMVT(t, 'regions', 4096, 'geom', 'id') FROM (
            SELECT r.id, r.id AS region_id, r.name, r.world_view_id, r.parent_region_id, r.color, r.uses_hull,
                   NOT r.is_leaf AS has_subregions, s.hull IS NOT NULL AS using_hull, %s AS geom
              FROM %s JOIN regions r ON r.id = s.region_id
             WHERE %s AND %s
        ) AS t$q$,
        CASE WHEN z <= 8 THEN format('ST_AsMVTGeom(%s, $1, 4096, 64, true)', shape_rung(z)) ELSE 'p.geom' END,
        CASE WHEN z <= 8 THEN 'shapes s' ELSE shape_pieces_drawn(z, 'JOIN regions r ON r.id = s.region_id', picked) || ' JOIN shapes s ON s.id = p.shape_id' END,
        picked,
        CASE WHEN z <= 8 THEN '(s.geom && $1 OR s.hull && $1)' ELSE 'true' END) INTO regs USING bounds, v, p, leaves;
    IF z <= 8 THEN
        EXECUTE format($q$
            SELECT ST_AsMVT(t, 'islands', 4096, 'geom', 'id') FROM (
                SELECT r.id, r.id AS region_id, r.name, r.color, ST_AsMVTGeom(%s, $1, 4096, 64, true) AS geom
                  FROM regions r JOIN shapes s ON s.region_id = r.id
                 WHERE NOT r.ended AND r.world_view_id = $2 AND s.hull IS NOT NULL AND ($3 IS NULL OR r.parent_region_id = $3)
                   AND s.geom && $1
            ) AS t$q$, shape_rung(z, false)) INTO isl USING bounds, v, p;
    END IF;
    RETURN coalesce(regs, ''::bytea) || coalesce(isl, ''::bytea);
END;
$$;

-- Martin: a PUBLIC view's tile (view_tile_for() with no reader). Martin is published unauthenticated, so a private view
-- answers an empty tile here, and its owner or a curator reads it through the application's door. A definer that runs as
-- tyr_settle, so the tile server's role executes this door and never the one that names a reader.
CREATE OR REPLACE FUNCTION tile_view_regions(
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
  SELECT view_tile_for(NULL, z, x, y, query_params)
$$;
-- the two doors of a view's tile, granted here since § 17 runs before this file: Martin's runs as tyr_settle and is the
-- tile server's role's alone; the one that names its reader is the application's alone
ALTER FUNCTION tile_view_regions(integer, integer, integer, json) OWNER TO tyr_settle;
ALTER FUNCTION tile_view_regions(integer, integer, integer, json) SECURITY DEFINER SET search_path = public, pg_temp;
REVOKE EXECUTE ON FUNCTION tile_view_regions(integer, integer, integer, json) FROM tyr_app;
REVOKE EXECUTE ON FUNCTION view_tile_for(integer, integer, integer, integer, json) FROM tyr_tiles;

-- Martin: the base layer, one provider edition's units as it publishes them: its root units (provider_id), or a unit's
-- children (parent_id), in the layer 'divisions'. The roots are asked of one edition by name: a release may be cut from
-- several, so none is the provider, and two providers' or two editions' roots are never drawn over each other;
-- a root tile asked without one is empty. A parent_id sent that does not read as an id narrows to nothing (#664). No
-- user data, so published unauthenticated. Its statement is planned for each call and reads the rung its zoom needs, as
-- the canon's.
CREATE OR REPLACE FUNCTION tile_divisions(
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
    p integer := query_param_int(query_params, 'parent_id');
    prov integer := query_param_int(query_params, 'provider_id');
    bounds geometry := ST_TileEnvelope(z, x, y);
    result bytea;
BEGIN
    IF p IS NULL AND (coalesce(query_params ->> 'parent_id', '') <> '' OR prov IS NULL) THEN
        RETURN ''::bytea;
    END IF;
    EXECUTE format($q$
        SELECT ST_AsMVT(t, 'divisions', 4096, 'geom', 'id') FROM (
            SELECT d.id, d.id AS division_id, d.name, d.parent_id, d.has_children, ST_AsMVTGeom(%s, $1, 4096, 64, true) AS geom
              FROM administrative_divisions d JOIN shapes s ON s.division_id = d.id
             WHERE (CASE WHEN $2 IS NULL THEN d.parent_id IS NULL AND d.provider_id = $3 ELSE d.parent_id = $2 END)
               AND s.geom && $1
        ) AS t$q$, shape_rung(z, false)) INTO result USING bounds, p, prov;
    RETURN coalesce(result, ''::bytea);
END;
$$;
