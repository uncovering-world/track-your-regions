-- smoke/15-geometry.sql: Geometry and text (model.sql § 2, and the shapes of § 13): the functions the schema calls and
-- the shapes a release and a view draw.
-- It runs under the canon's releases.
-- Cases geometry-001 to geometry-010, geometry-870 to geometry-887, geometry-889 to geometry-894, geometry-900 to geometry-905 and geometry-930 to geometry-936 and geometry-950 to geometry-952.
-- It needs nothing from an earlier domain file: smoke.sql's helpers and the base layer (smoke/01-base.sql) are all it reads.

-- Martin is published unauthenticated, so a world view's tiles draw a public view only. A traveller's own map (private,
-- with a hull region under its root) beside a public view of the same shape.
INSERT INTO users (id, uuid, display_name, role) VALUES (9700, '00000000-0000-4000-8000-000000009700', 'Shape traveller (fixture)', 'user');
INSERT INTO world_views (id, name, kind, owner_user_id) VALUES (9700, 'My trips (Shape, fixture)', 'traveller', 9700);
INSERT INTO world_views (id, name, is_public) VALUES (9701, 'A public map (Shape, fixture)', true);
INSERT INTO regions (id, world_view_id, name) VALUES (9700, 9700, 'My Denmark (Shape)'), (9705, 9701, 'Denmark (Shape)');
INSERT INTO regions (id, world_view_id, name, parent_region_id) VALUES (9701, 9700, 'My Bornholm (Shape)', 9700), (9706, 9701, 'Bornholm (Shape)', 9705);
BEGIN; -- the geometry computation's write, deepest first; the admin's hull toggle (the hull is drawn from the outline)
UPDATE regions SET geom = box(14.7, 54.98, 15.2, 55.3), geom_area_km2 = geo_area_km2(box(14.7, 54.98, 15.2, 55.3)),
                   uses_hull = true WHERE id IN (9701, 9706);
UPDATE regions SET geom = ST_Multi(ST_Union(ARRAY[box(8.0, 55.06, 11.0, 57.8), box(8.66, 54.82, 11.0, 55.06), box(11.0, 54.55, 12.65, 56.1)])),
                   geom_area_km2 = geo_area_km2(ST_Multi(ST_Union(ARRAY[box(8.0, 55.06, 11.0, 57.8), box(8.66, 54.82, 11.0, 55.06), box(11.0, 54.55, 12.65, 56.1)]))) WHERE id IN (9700, 9705);
COMMIT;
SELECT t_draw() AS shape_sets \gset
SELECT expect('geometry-001 a traveller''s own map is not served unauthenticated: named by its id, its tile is empty and its region''s name in none; a public view''s tile draws its region',
  length(tile_view_regions(0, 0, 0, json_build_object('world_view_id', 9700)))
  || '/' || (SELECT count(*) FROM shapes WHERE region_id IN (9700, 9701))
  || '/' || (position('Denmark (Shape)' IN encode(tile_view_regions(0, 0, 0, json_build_object('world_view_id', 9701)), 'escape')) > 0),
  '0/2/true');
SELECT expect('geometry-002 nor are its children (named by parent_id alone, with its view, or with a public view''s id) or its leaves; a public view''s are',
  length(tile_view_regions(0, 0, 0, json_build_object('parent_id', 9700)))
  || ':' || length(tile_view_regions(0, 0, 0, json_build_object('world_view_id', 9700, 'parent_id', 9700)))
  || ':' || length(tile_view_regions(0, 0, 0, json_build_object('world_view_id', 9701, 'parent_id', 9700)))
  || ':' || length(tile_view_regions(0, 0, 0, json_build_object('world_view_id', 9700, 'leaves', true)))
  || '/' || (position('Bornholm (Shape)' IN encode(tile_view_regions(0, 0, 0, json_build_object('parent_id', 9705)), 'escape')) > 0)
  || ':' || (position('Bornholm (Shape)' IN encode(tile_view_regions(0, 0, 0, json_build_object('world_view_id', 9701, 'leaves', true)), 'escape')) > 0),
  '0:0:0:0/true:true');
SELECT expect('geometry-003 the islands layer is the view''s too: a public view''s hull region draws its real coastline under its hull to zoom 8, and from zoom 9 its outline alone; a request that names no view draws nothing',
  (position('islands' IN encode(tile_view_regions(0, 0, 0, json_build_object('world_view_id', 9701)), 'escape')) > 0)
  || '/' || (position('Bornholm (Shape)' IN encode(tile_view_regions(9, 277, 161, json_build_object('parent_id', 9705)), 'escape')) > 0)
  || ':' || (position('islands' IN encode(tile_view_regions(9, 277, 161, json_build_object('parent_id', 9705)), 'escape')) > 0)
  || '/' || length(tile_view_regions(0, 0, 0, '{}'::json)),
  'true/true:false/0');
-- the outline a release keeps on a leaf's shape, for the view regions that hold the leaf whole, is the canon's alone: a
-- view region's shape holds none
BEGIN;
SELECT expect_error('geometry-935 a view region''s shape holds no outline of its own: Denmark''s, on a public map, is refused one',
  'UPDATE shapes SET outline = ST_Multi(ST_Transform(geom, 4326)) WHERE region_id = 9705', '23514');
ROLLBACK;

-- a view's region is drawn with its siblings, never alone. Spain and Portugal under Iberia, their border winding; the
-- computation writes the three outlines in one transaction, then recomputes Spain alone.
INSERT INTO world_views (id, name) VALUES (9702, 'Iberia (Hull, fixture)');
INSERT INTO regions (id, world_view_id, name) VALUES (9702, 9702, 'Iberia (Hull)');
INSERT INTO regions (id, world_view_id, name, parent_region_id) VALUES (9703, 9702, 'Spain (Hull)', 9702), (9704, 9702, 'Portugal (Hull)', 9702);
BEGIN;
UPDATE regions SET geom = t_side(-1), geom_area_km2 = geo_area_km2(t_side(-1)) WHERE id = 9703;
UPDATE regions SET geom = t_side(-9.5), geom_area_km2 = geo_area_km2(t_side(-9.5)) WHERE id = 9704;
UPDATE regions SET geom = box(-9.5, 37.0, -1.0, 42.0), geom_area_km2 = geo_area_km2(box(-9.5, 37.0, -1.0, 42.0)) WHERE id = 9702;
COMMIT;
SELECT t_draw() AS shape_sets \gset
SELECT expect('geometry-004 Spain and Portugal are drawn as one coverage: on every rung their winding border is simplified once for both, with no overlap or gap along it',
  (SELECT count(*) FROM shapes WHERE region_id BETWEEN 9702 AND 9704) || '/' || t_seam(9703, 9704), '3/0/0.0:0.0,0.0:0.0,0.0:0.0');
UPDATE regions SET geom = t_side(3.3), geom_area_km2 = geo_area_km2(t_side(3.3)) WHERE id = 9703;
SELECT t_draw() AS shape_sets \gset
SELECT expect('geometry-005 Spain recomputed alone is drawn again with Portugal: its new outline, and still no sliver beside Portugal on any rung',
  (SELECT round(ST_X(ST_Transform(ST_SetSRID(ST_MakePoint(ST_XMax(geom), 0), 3857), 4326))::numeric, 1) FROM shapes WHERE region_id = 9703)
  || '/' || t_seam(9703, 9704), '3.3/0/0.0:0.0,0.0:0.0,0.0:0.0');
UPDATE regions SET geom = NULL, geom_area_km2 = NULL WHERE id = 9704;
SELECT t_draw() AS shape_sets \gset
SELECT expect('geometry-006 a region with no outline draws nothing, and its siblings keep the borders they shared with it; Iberia keeps its shape, since a child''s outline written clears no other (only a change of ground does)',
  (SELECT count(*) FROM shapes WHERE region_id = 9704) || '/' || (SELECT count(*) FROM shapes WHERE region_id = 9703)
  || '/' || (SELECT count(*) FROM shapes WHERE region_id = 9702), '0/1/1');

-- the base layer is a provider's units as it publishes them: its top units at the root, each unit's children under it
-- (a GADM-shaped provider's keys), no continent above them
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence) VALUES (9700, 'Border provider (fixture)', 'land', 'fixture', md5('fixture'), '2026-11-23', 'fixture');
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2) VALUES
  (9710, NULL, 'Spain (Border)', 9700, 'ESP', 0, true, t_side(-1), geo_area_km2(t_side(-1))),
  (9711, NULL, 'Portugal (Border)', 9700, 'PRT', 0, false, t_side(-9.5), geo_area_km2(t_side(-9.5))),
  (9712, 9710, 'Andalusia (Border)', 9700, 'ESP.1_1', 1, false, box(-6.5, 37.0, -2.0, 38.5), geo_area_km2(box(-6.5, 37.0, -2.0, 38.5)));
SELECT draw_divisions(9700::smallint) AS drawn_count \gset
SELECT expect('geometry-007 the base layer draws a provider''s root units (Spain and Portugal, as one coverage) and a unit''s children under it; a parent_id that does not read as an id draws nothing',
  :drawn_count || '/' || t_seam(9710, 9711)
  || '/' || (position('Spain (Border)' IN encode(tile_divisions(0, 0, 0, json_build_object('provider_id', 9700)), 'escape')) > 0)
  || ':' || (position('Portugal (Border)' IN encode(tile_divisions(0, 0, 0, json_build_object('provider_id', 9700)), 'escape')) > 0)
  || ':' || (position('Andalusia (Border)' IN encode(tile_divisions(0, 0, 0, json_build_object('provider_id', 9700)), 'escape')) > 0)
  || '/' || (position('Andalusia (Border)' IN encode(tile_divisions(0, 0, 0, json_build_object('parent_id', 9710)), 'escape')) > 0)
  || ':' || (position('Portugal (Border)' IN encode(tile_divisions(0, 0, 0, json_build_object('parent_id', 9710)), 'escape')) > 0)
  || '/' || length(tile_divisions(0, 0, 0, json_build_object('provider_id', 9700, 'parent_id', 'abc'))),
  '3/0/0.0:0.0,0.0:0.0,0.0:0.0/true:true:false/true:false/0');

-- one shape store, built by sibling_rungs, and one tile function per layer type
SELECT expect('geometry-008 no display column is left on regions or the base layer, canon_region_shapes is gone, and three tile functions draw every layer',
  (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN ('regions', 'administrative_divisions')
      AND (column_name LIKE '%3857%' OR column_name LIKE 'geom\_simplified%' OR column_name = 'geom_overview'))
  || '/' || (to_regclass('canon_region_shapes') IS NULL)
  || '/' || (SELECT string_agg(proname, ',' ORDER BY proname) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'tile\_%'),
  '0/true/tile_canon_regions,tile_divisions,tile_view_regions');
SET ROLE tyr_app;
SELECT expect_error('geometry-009 a shape is its drawer''s: a session that forges a rung is refused', 'UPDATE shapes SET overview = geom WHERE division_id = 9710', '42501');
RESET ROLE;

-- a hull is drawn on the sphere and never aborts its set (the view's roots): an archipelago across the antimeridian (Fiji's
-- shape), a landmass across it with its islets (Chukotka's), a country spanning half the world with its arctic islands
-- (Russia's), and an outline past the pole that PROJ refuses
BEGIN;
INSERT INTO world_views (id, name, is_public) VALUES (85000, 'Pacific hulls (fixture)', true);
INSERT INTO regions (id, world_view_id, name, geom) VALUES
  (85001, 85000, 'Fiji (Pacific hulls)',
   (SELECT ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_WrapX(ST_Collect(ST_Buffer(ST_SetSRID(ST_MakePoint(176 + (k % 7) * 0.9 + sin(k) * 0.2, -15.5 - (k / 7) * 0.6), 4326), 0.05 + 0.03 * (k % 3), 8)), 180, -360)), 3))
      FROM generate_series(0, 27) k)),
  (85002, 85000, 'Chukotka (Pacific hulls)',
   ST_Multi(ST_Union(ARRAY[ST_MakeEnvelope(170, 64, 180, 70, 4326), ST_MakeEnvelope(-180, 64, -169, 68, 4326)]
                     || ARRAY(SELECT ST_Buffer(ST_SetSRID(ST_MakePoint(171 + k, 71), 4326), 0.1, 4) FROM generate_series(0, 8) k)))),
  (85003, 85000, 'Russia (Pacific hulls)',
   ST_Multi(ST_Union(ARRAY[ST_MakeEnvelope(30, 50, 168, 62, 4326)]
                     || ARRAY(SELECT ST_Buffer(ST_SetSRID(ST_MakePoint(40 + k * 12, 75), 4326), 0.5, 4) FROM generate_series(0, 10) k)))),
  (85004, 85000, 'Past the pole (Pacific hulls)', box(10, 84, 11, 91));
SELECT string_agg(uses_hull::text, ':' ORDER BY id) AS asked_hulls FROM regions WHERE id BETWEEN 85001 AND 85004 \gset
UPDATE regions SET uses_hull = true WHERE id BETWEEN 85002 AND 85004;
SET CONSTRAINTS regions_queue_set IMMEDIATE;
SELECT t_try('SELECT t_draw()') AS drawn_hulls \gset
SELECT expect('geometry-870 a hull is drawn on the sphere, across the antimeridian too: Fiji asks for one, its 28 islands sparse once seen across 180, and it is two parts that meet there, each a few degrees wide and covering the islands; Chukotka and Russia, dense, ask for none, and drawn by one each is covered, never a band round the world',
  :'asked_hulls' || '/' || :'drawn_hulls'
  || '/' || (SELECT string_agg(concat_ws(':', s.hull_failure IS NULL, ST_NumGeometries(s.hull), ST_Covers(s.hull, s.geom),
                                         (SELECT max(ST_XMax(d.geom) - ST_XMin(d.geom)) < 160 FROM ST_Dump(ST_Transform(s.hull, 4326)) d)), ',' ORDER BY s.region_id)
               FROM shapes s WHERE s.region_id BETWEEN 85001 AND 85003)
  || '/' || (SELECT max(ST_XMax(d.geom) - ST_XMin(d.geom)) < 10 FROM shapes s, ST_Dump(ST_Transform(s.hull, 4326)) d WHERE s.region_id = 85001),
  'true:false:false:false/ok/t:2:t:t,t:2:t:t,t:1:t:t/true');
SELECT expect('geometry-871 a hull GEOS or PROJ refuses is the shape''s failure, recorded beside it: the set is drawn, and the outline past the pole draws its outline with no hull',
  (SELECT count(*) FROM shapes WHERE region_id BETWEEN 85001 AND 85004)
  || '/' || (SELECT (hull IS NULL) || ':' || (geom IS NOT NULL) || ':' || (hull_failure IS NOT NULL) FROM shapes WHERE region_id = 85004),
  '4/true:true:true');
ROLLBACK;

-- a shape whose widening reaches the antimeridian is centred on it too: Tuvalu's nine atolls lie between 176.1 and
-- 179.9 E, all west of 180, and the default 50 km widens Nukulaelae past it, so its hull is drawn back as two halves, each
-- a few degrees wide, the eastern one a sliver beyond 180, never a band round the world
BEGIN;
INSERT INTO world_views (id, name, is_public) VALUES (85005, 'Tuvalu hull (fixture)', true);
INSERT INTO regions (id, world_view_id, name, geom) VALUES (85005, 85005, 'Tuvalu (Tuvalu hull)',
  (SELECT ST_Multi(ST_Union(ST_Buffer(ST_SetSRID(ST_MakePoint(a.x, a.y), 4326), 0.03, 8)))
     FROM (VALUES (176.13, -5.66), (176.32, -6.29), (177.34, -6.11), (177.16, -7.22), (178.68, -7.48), (178.37, -8.00),
                  (179.19, -8.52), (179.83, -9.38), (179.47, -10.78)) a(x, y)));
UPDATE regions SET uses_hull = true WHERE id = 85005;
SET CONSTRAINTS regions_queue_set IMMEDIATE;
SELECT t_draw() AS tuvalu_sets \gset
SELECT expect('geometry-936 a hull whose widening crosses 180 is drawn on the sphere across it: Tuvalu''s, west of 180 by its atolls and past it by its 50 km, is two halves meeting there, each a few degrees wide and covering the atolls, the eastern a sliver beyond 180',
  (SELECT concat_ws(':', s.hull_failure IS NULL, ST_NumGeometries(s.hull), ST_Covers(s.hull, s.geom),
                    (SELECT max(ST_XMax(d.geom) - ST_XMin(d.geom)) < 10 FROM ST_Dump(ST_Transform(s.hull, 4326)) d),
                    (SELECT bool_or(ST_XMin(d.geom) < -179.99 AND ST_XMax(d.geom) BETWEEN -179.9 AND -179.4) FROM ST_Dump(ST_Transform(s.hull, 4326)) d))
     FROM shapes s WHERE s.region_id = 85005),
  't:2:t:t:t');
ROLLBACK;

-- a hull's parameters are the editor's, in km on the sphere: a Faroe-sized island widened by the default 50 km, and one
-- whose region saved 20 km; a saved set with a key the editor has not, or a negative number, is refused
BEGIN;
INSERT INTO world_views (id, name) VALUES (85001, 'North Atlantic hulls (fixture)');
INSERT INTO regions (id, world_view_id, name, geom) VALUES (85010, 85001, 'Faroes (North Atlantic hulls)', box(-7.0, 62.0, -6.5, 62.3)),
  (85011, 85001, 'A narrower Faroes (North Atlantic hulls)', box(-17.0, 62.0, -16.5, 62.3));
UPDATE regions SET uses_hull = true WHERE id IN (85010, 85011);
UPDATE regions SET hull_params = '{"bufferKm": 20}' WHERE id = 85011;
SET CONSTRAINTS regions_queue_set IMMEDIATE;
SELECT t_draw() AS shape_sets \gset
SELECT expect('geometry-872 a hull widens its outline by bufferKm on the sphere, east and north alike: 50 km by default, 20 km where the region saved 20; a saved set with an unknown key or a negative number is refused',
  (SELECT string_agg(round(ST_Distance(ST_MakePoint(e, 62.15)::geography, ST_MakePoint(ST_XMax(h), 62.15)::geography) / 5000) * 5
                     || ':' || round(ST_Distance(ST_MakePoint(e - 0.25, 62.3)::geography, ST_MakePoint(e - 0.25, ST_YMax(h))::geography) / 5000) * 5, '/' ORDER BY id)
     FROM (SELECT s.region_id AS id, ST_Transform(s.hull, 4326) AS h, CASE s.region_id WHEN 85010 THEN -6.5 ELSE -16.5 END AS e
             FROM shapes s WHERE s.region_id IN (85010, 85011)) x)
  || '/' || t_try($$UPDATE regions SET hull_params = '{"buffer": 20}' WHERE id = 85010$$)
  || ':' || t_try($$UPDATE regions SET hull_params = '{"bufferKm": -5}' WHERE id = 85010$$),
  '50:50/20:20/23514:23514');
ROLLBACK;

-- a tile reads the one rung its zoom needs, on every call of a session: a unit whose rungs differ fourfold and more in
-- size (an outline of 8 MB), and one whose outline is past the display budget (11 MB), measured in the blocks of the shapes'
-- TOAST table a tile fetches beyond what the same call fetches for a tile of the same zoom with no unit in it, so neither
-- what ran before nor the plan's way to the rows counts
CREATE FUNCTION pg_temp.t_ring(lon double precision, lat double precision, n int) RETURNS geometry LANGUAGE sql IMMUTABLE AS $$
  SELECT mercator(ST_Multi(ST_MakePolygon(ST_AddPoint(l, ST_StartPoint(l)))))
    FROM (SELECT ST_MakeLine(array_agg(ST_SetSRID(ST_MakePoint(lon + r * cos(2 * pi() * k / n), lat + r * sin(2 * pi() * k / n)), 4326) ORDER BY k)) AS l
            FROM (SELECT k, 1 + 0.001 * (abs(sin(k * 12.9898) * 43758.5453) - floor(abs(sin(k * 12.9898) * 43758.5453))) AS r
                    FROM generate_series(0, n - 1) k) p) x $$;
CREATE FUNCTION pg_temp.t_tile_reads(z int, lon double precision, lat double precision) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  t oid := (SELECT reltoastrelid FROM pg_class WHERE oid = 'shapes'::regclass);
  b bigint := pg_stat_get_xact_blocks_fetched(t);
BEGIN
  PERFORM tile_divisions(z, floor((lon + 180) / 360 * 2 ^ z)::int,
                         floor((1 - ln(tan(radians(lat)) + 1 / cos(radians(lat))) / pi()) / 2 * 2 ^ z)::int, json_build_object('provider_id', 8585));
  RETURN pg_stat_get_xact_blocks_fetched(t) - b;
END $$;
-- the largest rung of a unit's shape whose pages a read of so many blocks covers
CREATE FUNCTION pg_temp.t_rung_of(d int, blocks bigint) RETURNS text LANGUAGE sql AS $$
  SELECT r.name FROM shapes s, LATERAL (VALUES ('overview', s.overview), ('coarse', s.coarse), ('medium', s.medium), ('fine', s.fine), ('geom', s.geom)) r(name, g)
   WHERE s.division_id = d AND pg_column_size(r.g) / 8192 <= blocks ORDER BY pg_column_size(r.g) DESC LIMIT 1 $$;
BEGIN;
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence, url) VALUES (8585, 'Shape budget provider (fixture)', 'land', '1', md5('shape budget'), '2026-11-23', 'fixture', NULL);
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children) VALUES
  (85020, NULL, 'Ladder isle (Shape budget)', 8585, 'LAD', 0, false), (85021, NULL, 'Heavy isle (Shape budget)', 8585, 'HEA', 0, false);
INSERT INTO shapes (division_id, geom, fine, medium, coarse, overview)
VALUES (85020, pg_temp.t_ring(-140, -45, 512000), pg_temp.t_ring(-140, -45, 128000), pg_temp.t_ring(-140, -45, 16000), pg_temp.t_ring(-140, -45, 2000), pg_temp.t_ring(-140, -45, 250)),
       (85021, pg_temp.t_ring(40, -45, 720000), pg_temp.t_ring(40, -45, 4000), pg_temp.t_ring(40, -45, 64), pg_temp.t_ring(40, -45, 64), pg_temp.t_ring(40, -45, 64));
SELECT expect('geometry-873 a tile reads the rung its zoom needs and no other (the overview to zoom 2, the coarse to 4, the medium to 8, the fine to 10, the outline beyond), the fine one where the outline is past the display budget, and the same blocks on each of eight calls of a session',
  (SELECT string_agg(pg_temp.t_rung_of(85020, pg_temp.t_tile_reads(z, -140, -45) - pg_temp.t_tile_reads(z, -140, 45)), ':' ORDER BY z)
     FROM unnest(ARRAY[1, 3, 6, 10, 12]) z)
  || '/' || pg_temp.t_rung_of(85021, pg_temp.t_tile_reads(12, 40, -45) - pg_temp.t_tile_reads(12, 40, 45))
  || '/' || (SELECT count(DISTINCT pg_temp.t_tile_reads(6, -140, -45)) FROM generate_series(1, 8)),
  'overview:coarse:medium:fine:geom/fine/1');
ROLLBACK;

-- a layer clips its rung only on the rows it draws: a commune's tile at zoom 12 reads the commune's outline and never
-- that of a unit of another set whose box meets the tile (an 8 MB outline around it), even where the plan hashes the
-- join, which would clip every shape the box search finds if the clip sat in that scan
CREATE FUNCTION pg_temp.t_child_tile(z int, lon double precision, lat double precision, parent int) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  t oid := (SELECT reltoastrelid FROM pg_class WHERE oid = 'shapes'::regclass);
  b bigint := pg_stat_get_xact_blocks_fetched(t);
  tile bytea;
BEGIN
  tile := tile_divisions(z, floor((lon + 180) / 360 * 2 ^ z)::int,
                         floor((1 - ln(tan(radians(lat)) + 1 / cos(radians(lat))) / pi()) / 2 * 2 ^ z)::int, json_build_object('parent_id', parent));
  RETURN (length(tile) > 0) || ':' || (pg_stat_get_xact_blocks_fetched(t) - b < 100);
END $$;
BEGIN;
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence, url) VALUES (8585, 'Shape budget provider (fixture)', 'land', '1', md5('shape budget'), '2026-11-23', 'fixture', NULL);
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children) VALUES
  (85060, NULL, 'Clip county (Shape budget)', 8585, 'CLC', 0, true), (85061, 85060, 'Clip commune (Shape budget)', 8585, 'CLC.1', 1, false),
  (85062, NULL, 'Clip realm (Shape budget)', 8585, 'CLR', 0, false);
INSERT INTO shapes (division_id, geom, fine, medium, coarse, overview)
VALUES (85061, pg_temp.t_ring(-100, -45, 64), pg_temp.t_ring(-100, -45, 64), pg_temp.t_ring(-100, -45, 64), pg_temp.t_ring(-100, -45, 64), pg_temp.t_ring(-100, -45, 64)),
       (85062, pg_temp.t_ring(-100, -45, 512000), pg_temp.t_ring(-100, -45, 64), pg_temp.t_ring(-100, -45, 64), pg_temp.t_ring(-100, -45, 64), pg_temp.t_ring(-100, -45, 64));
SET LOCAL enable_nestloop = off;
SET LOCAL enable_mergejoin = off;
SELECT expect('geometry-881 a commune''s tile draws the commune and reads no other unit''s outline, though the plan hashes the join',
  pg_temp.t_child_tile(12, -100, -45, 85060), 'true:true');
ROLLBACK;

-- a provider that outlines only its leaves (GADM 4.1's layer) gets its parents' outlines from their children, deepest
-- first, and its roots draw: a realm whose north is split in two, and an archipelago its provider outlined itself
BEGIN;
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence, url) VALUES (8585, 'Shape budget provider (fixture)', 'land', '1', md5('shape budget'), '2026-11-23', 'fixture', NULL);
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2) VALUES
  (85030, NULL, 'Realm (Shape budget)', 8585, 'REA', 0, true, NULL, NULL),
  (85031, 85030, 'North (Shape budget)', 8585, 'REA.1_1', 1, true, NULL, NULL),
  (85032, 85030, 'South (Shape budget)', 8585, 'REA.2_1', 1, false, box(-60, -10, -50, 0), geo_area_km2(box(-60, -10, -50, 0))),
  (85033, 85031, 'North-west (Shape budget)', 8585, 'REA.1.1_1', 2, false, box(-60, 0, -55, 10), geo_area_km2(box(-60, 0, -55, 10))),
  (85034, 85031, 'North-east (Shape budget)', 8585, 'REA.1.2_1', 2, false, box(-55, 0, -50, 10), geo_area_km2(box(-55, 0, -50, 10))),
  (85035, NULL, 'Archipelago (Shape budget)', 8585, 'ARC', 0, true, box(-40, 0, -30, 10), geo_area_km2(box(-40, 0, -30, 10))),
  (85036, 85035, 'Main island (Shape budget)', 8585, 'ARC.1_1', 1, false, box(-36, 4, -34, 6), geo_area_km2(box(-36, 4, -34, 6)));
SELECT outline_parent_units(8585::smallint) || ',' || outline_parent_units(8585::smallint) || ',' || outline_parent_units(8585::smallint) AS outlined \gset
SELECT draw_divisions(8585::smallint) || ',' || draw_divisions(8585::smallint) AS drawn_units \gset
SELECT expect('geometry-874 a parent unit with no outline of its own gets its children''s union, deepest first, a batch a call until a call answers 0, and the base layer''s root tile draws it; a parent its provider outlined keeps its own',
  :'outlined' || '/' || (SELECT ST_Equals(geom, box(-60, -10, -50, 10)) || ':' || (anchor_point IS NOT NULL) FROM administrative_divisions WHERE id = 85030)
  || '/' || (SELECT ST_Equals(geom, box(-40, 0, -30, 10)) FROM administrative_divisions WHERE id = 85035)
  || '/' || :'drawn_units'
  || '/' || (position('Realm (Shape budget)' IN encode(tile_divisions(0, 0, 0, json_build_object('provider_id', 8585)), 'escape')) > 0)
  || ':' || (position('North (Shape budget)' IN encode(tile_divisions(0, 0, 0, json_build_object('parent_id', 85030)), 'escape')) > 0),
  '1,1,0/true:true/true/7,0/true:true');
ROLLBACK;

-- a set over the vertex budget is simplified in longitude bands: two neighbours along a winding east-west border, drawn
-- whole and in bands of at most 100 vertices
BEGIN;
CREATE TEMP TABLE budget_sides ON COMMIT DROP AS
WITH b AS (SELECT ST_SetSRID(ST_MakeLine(array_agg(ST_MakePoint(-30 + k * 0.1, 40 + 0.4 * sin(k * 0.37) + 0.1 * sin(k * 2.1)) ORDER BY k)), 4326) AS l
             FROM generate_series(0, 400) k)
SELECT 1::bigint AS id, mercator(ST_Multi(ST_MakePolygon(ST_AddPoint(ST_AddPoint(ST_AddPoint(l, ST_SetSRID(ST_MakePoint(10, 30), 4326)), ST_SetSRID(ST_MakePoint(-30, 30), 4326)), ST_StartPoint(l))))) AS g FROM b
UNION ALL
SELECT 2, mercator(ST_Multi(ST_MakePolygon(ST_AddPoint(ST_AddPoint(ST_AddPoint(l, ST_SetSRID(ST_MakePoint(10, 50), 4326)), ST_SetSRID(ST_MakePoint(-30, 50), 4326)), ST_StartPoint(l))))) FROM b;
DECLARE budget_whole CURSOR FOR SELECT id, g FROM budget_sides;
DECLARE budget_banded CURSOR FOR SELECT id, g FROM budget_sides;
-- as the drawers draw: the session's work tables are the definer's, made by the draws above
SET LOCAL ROLE tyr_settle;
CREATE TEMP TABLE budget_drawn_whole ON COMMIT DROP AS SELECT * FROM sibling_rungs('budget_whole');
CREATE TEMP TABLE budget_drawn_banded ON COMMIT DROP AS SELECT * FROM sibling_rungs('budget_banded', 100);
RESET ROLE;
SELECT expect('geometry-875 a set drawn in longitude bands is still one coverage on every rung, the two sides neither overlapping nor leaving a gap, and each side is the one drawn whole to a ten-thousandth of its area, with at most a tenth more vertices (the cuts'')',
  (SELECT count(*) FILTER (WHERE x.m IS NOT NULL) || ':' || count(*) FILTER (WHERE x.c IS NOT NULL) || ':' || count(*) FILTER (WHERE x.o IS NOT NULL)
     FROM (SELECT ST_CoverageInvalidEdges(medium, 0) OVER () AS m, ST_CoverageInvalidEdges(coarse, 0) OVER () AS c,
                  ST_CoverageInvalidEdges(overview, 0) OVER () AS o FROM budget_drawn_banded) x)
  || '/' || (SELECT round(ST_Area(ST_Intersection(a.medium, b.medium))) || ':' || round(ST_Area(ST_Difference(ST_Envelope(ST_Union(a.medium, b.medium)), ST_Union(a.medium, b.medium))))
               FROM budget_drawn_banded a, budget_drawn_banded b WHERE a.id = 1 AND b.id = 2)
  || '/' || (SELECT bool_and(ST_Area(ST_SymDifference(w.medium, b.medium)) < ST_Area(w.medium) / 1e4
                             AND ST_NPoints(b.medium) BETWEEN ST_NPoints(w.medium) + 1 AND ST_NPoints(w.medium) * 1.1)
               FROM budget_drawn_whole w JOIN budget_drawn_banded b USING (id)),
  '0:0:0/0:0/true');
ROLLBACK;
-- a band's cut keeps its corner on the coast: two neighbours whose border reaches the coast a metre from where a band is
-- cut, drawn in bands of at most 100 vertices. Each band's frame makes the cut an inner edge, so the corner where the cut
-- meets the coast is a node the simplification keeps, and the shape's two pieces join with no notch at the shore
BEGIN;
CREATE TEMP TABLE shore_sides ON COMMIT DROP AS
WITH c AS (SELECT array_agg(ST_MakePoint(k * 1000, CASE WHEN k % 2 = 0 THEN 0 ELSE -100 END) ORDER BY k) AS pts FROM generate_series(0, 1000) k)
SELECT 1::bigint AS id,
       ST_SetSRID(ST_Multi(ST_MakePolygon(ST_MakeLine(c.pts || ARRAY[ST_MakePoint(1000000, 500000), ST_MakePoint(500000, 1), ST_MakePoint(0, 500000), ST_MakePoint(0, 0)]))), 3857) AS g
  FROM c
UNION ALL
SELECT 2, ST_SetSRID(ST_Multi(ST_MakePolygon(ST_MakeLine(ARRAY[ST_MakePoint(0, 500000), ST_MakePoint(500000, 1), ST_MakePoint(1000000, 500000),
                                                              ST_MakePoint(1000000, 1000000), ST_MakePoint(0, 1000000), ST_MakePoint(0, 500000)]))), 3857);
DECLARE shore_whole CURSOR FOR SELECT id, g FROM shore_sides;
DECLARE shore_banded CURSOR FOR SELECT id, g FROM shore_sides;
SET LOCAL ROLE tyr_settle;
CREATE TEMP TABLE shore_drawn_whole ON COMMIT DROP AS SELECT * FROM sibling_rungs('shore_whole');
CREATE TEMP TABLE shore_drawn_banded ON COMMIT DROP AS SELECT * FROM sibling_rungs('shore_banded', 100);
RESET ROLE;
SELECT expect('geometry-894 a band''s cut keeps its corner on the coast where a border reaches the shore a metre from the cut: the southern neighbour drawn in bands holds the shore on both sides of the cut, as drawn whole',
  (SELECT string_agg(ST_Covers(d.fine, ST_SetSRID(ST_MakePoint(x, 0.5), 3857))::text, ',' ORDER BY x)
     FROM shore_drawn_whole d CROSS JOIN unnest(ARRAY[499999.9, 500000.1]) x WHERE d.id = 1) || '/'
  || (SELECT string_agg(ST_Covers(d.fine, ST_SetSRID(ST_MakePoint(x, 0.5), 3857))::text, ',' ORDER BY x)
        FROM shore_drawn_banded d CROSS JOIN unnest(ARRAY[499999.9, 500000.1]) x WHERE d.id = 1),
  'true,true/true,true');
ROLLBACK;
-- the fine rung, what zoom 9 and 10 read, lies between the outline and the medium one: an island outlined with 20,000
-- points, drawn alone
BEGIN;
CREATE TEMP TABLE fine_isle ON COMMIT DROP AS
SELECT 1::bigint AS id, mercator(ST_Multi(ST_Buffer(ST_SetSRID(ST_MakePoint(-140, -45), 4326), 1.0, 5000))) AS g;
DECLARE fine_isle_c CURSOR FOR SELECT id, g FROM fine_isle;
-- as the drawers draw: the session's work tables are the definer's, made by the draws above
SET LOCAL ROLE tyr_settle;
CREATE TEMP TABLE fine_isle_drawn ON COMMIT DROP AS SELECT * FROM sibling_rungs('fine_isle_c');
RESET ROLE;
SELECT expect('geometry-880 the fine rung keeps a tenth of the outline''s vertices or fewer and more than twice the medium one''s, and stays within 300 m of the outline',
  (SELECT (ST_NPoints(geom) >= 10 * ST_NPoints(fine)) || ':' || (ST_NPoints(fine) > 2 * ST_NPoints(medium)) || ':' || (ST_HausdorffDistance(geom, fine) < 300)
     FROM fine_isle_drawn),
  'true:true:true');
ROLLBACK;

-- a region's ground over the vertex budget is unioned in longitude bands and is the ground unioned whole: two halves of a
-- land along a winding east-west border, the halves' outlines its parts, unioned whole and in bands of at most 100 vertices
BEGIN;
INSERT INTO world_views (id, name) VALUES (85050, 'Banded ground (fixture)');
INSERT INTO regions (id, world_view_id, name) VALUES (85051, 85050, 'The land (banded ground)');
INSERT INTO regions (id, world_view_id, parent_region_id, name, geom)
WITH b AS (SELECT ST_SetSRID(ST_MakeLine(array_agg(ST_MakePoint(-30 + k * 0.1, 40 + 0.4 * sin(k * 0.37) + 0.1 * sin(k * 2.1)) ORDER BY k)), 4326) AS l
             FROM generate_series(0, 400) k)
SELECT 85052, 85050, 85051, 'The south (banded ground)', ST_Multi(ST_MakePolygon(ST_AddPoint(ST_AddPoint(ST_AddPoint(l, ST_SetSRID(ST_MakePoint(10, 30), 4326)), ST_SetSRID(ST_MakePoint(-30, 30), 4326)), ST_StartPoint(l)))) FROM b
UNION ALL
SELECT 85053, 85050, 85051, 'The north (banded ground)', ST_Multi(ST_MakePolygon(ST_AddPoint(ST_AddPoint(ST_AddPoint(l, ST_SetSRID(ST_MakePoint(10, 50), 4326)), ST_SetSRID(ST_MakePoint(-30, 50), 4326)), ST_StartPoint(l)))) FROM b;
SELECT expect('geometry-877 a ground over the budget is cut into longitude bands, and their union is the ground unioned whole: one valid polygon, the same to a billionth of its area',
  (SELECT (cardinality(region_ground_cuts(p, -30, 10, 100)) > 0)::text FROM (SELECT region_ground_parts(85051) AS p) x)
  || ':' || (SELECT ST_IsValid(b) || ':' || ST_NumGeometries(b) || ':' || (ST_Area(ST_SymDifference(w, b)) < ST_Area(w) * 1e-9)
               FROM (SELECT region_ground_geom(85051) AS w, region_ground_geom(85051, 100) AS b) x),
  'true:true:1:true');
ROLLBACK;

-- a region's ground is unioned as one coverage where its parts meet edge to edge, and by overlay where they overlap: two
-- neighbours side by side, and two that hold the same strip (two regions holding one unit)
BEGIN;
INSERT INTO world_views (id, name) VALUES (85070, 'Coverage union (fixture)');
INSERT INTO regions (id, world_view_id, name) VALUES (85071, 85070, 'Side by side (coverage)'), (85072, 85070, 'Overlapping (coverage)');
INSERT INTO regions (id, world_view_id, parent_region_id, name, geom) VALUES
  (85073, 85070, 85071, 'West (coverage)', box(10, 50, 11, 51)), (85074, 85070, 85071, 'East (coverage)', box(11, 50, 12, 51)),
  (85075, 85070, 85072, 'West (overlapping)', box(20, 50, 21.5, 51)), (85076, 85070, 85072, 'East (overlapping)', box(20.5, 50, 22, 51));
SELECT expect('geometry-884 a ground whose parts meet edge to edge is their union, one polygon of their summed area; one whose parts overlap is their union by overlay, the overlap counted once',
  (SELECT ST_NumGeometries(g) || ':' || round(ST_Area(g)::numeric, 9) FROM (SELECT region_ground_geom(85071) AS g) x)
  || '/' || (SELECT ST_NumGeometries(g) || ':' || round(ST_Area(g)::numeric, 9) FROM (SELECT region_ground_geom(85072) AS g) x),
  '1:2.000000000/1:2.000000000');
ROLLBACK;

-- a view's set is drawn once, after its last outline: the computation writes a region a transaction and draws nothing,
-- and while an open sibling has ground and no outline yet the drawing worker draws the region named alone (Zealand and
-- Scania, the roots of one view)
BEGIN;
INSERT INTO world_views (id, name) VALUES (85040, 'Øresund drawn once (fixture)');
INSERT INTO regions (id, world_view_id, name) VALUES (85041, 85040, 'Zealand (drawn once)'), (85042, 85040, 'Scania (drawn once)');
INSERT INTO region_members (region_id, canon_external_id) VALUES (85041, 'mirror:DNK.1_1'), (85042, 'mirror:SWE.1_1');
SELECT settle_now();
SELECT compute_region_outlines(85040, ARRAY[85041]) AS once_n1 \gset
SELECT count(*) AS once_alone FROM shapes WHERE region_id IN (85041, 85042) \gset
SELECT tile_version AS once_tv FROM world_views WHERE id = 85040 \gset
SET CONSTRAINTS regions_queue_set, shapes_tile_version_drawn, shapes_tile_version_gone IMMEDIATE;
SELECT t_draw() AS once_sets1 \gset
SELECT count(*) || ':' || ((SELECT tile_version FROM world_views WHERE id = 85040) - :once_tv) AS once_drawn1 FROM shapes WHERE region_id IN (85041, 85042) \gset
SET CONSTRAINTS regions_queue_set DEFERRED;
SELECT compute_region_outlines(85040, ARRAY[85042]) AS once_n2 \gset
SET CONSTRAINTS regions_queue_set IMMEDIATE;
SELECT t_draw() AS once_sets2 \gset
SELECT expect('geometry-878 a set waits while a sibling with ground owes its outline: Zealand''s computation draws nothing, the drawing worker draws Zealand alone and bumps the tile version once, and after Scania''s computation it draws both, as one set',
  :once_n1 || ':' || :once_alone || ':' || :once_sets1 || ':' || :'once_drawn1' || '/' || :once_n2 || ':' || :once_sets2 || ':' || (SELECT count(*) FROM shapes WHERE region_id IN (85041, 85042))
  || '/' || (SELECT count(*) FROM region_sets_due WHERE world_view_id = 85040),
  '1:0:1:1:1/1:1:2/0');
ROLLBACK;

-- a save draws nothing: it names the set its write changed once, and the drawing worker draws it after the save, the
-- view given alone, and bumps that view's tile version. Two countries moved from one continent to another, then two
-- views each with a set due.
BEGIN;
INSERT INTO world_views (id, name) VALUES (85060, 'Moved countries (fixture)'), (85065, 'A view drawn (fixture)'), (85066, 'A view left due (fixture)');
INSERT INTO regions (id, world_view_id, name) VALUES (85061, 85060, 'Europe (moved)'), (85062, 85060, 'Asia (moved)');
INSERT INTO regions (id, world_view_id, name, parent_region_id, geom) VALUES
  (85063, 85060, 'Turkey (moved)', 85061, box(26, 36, 45, 42)), (85064, 85060, 'Cyprus (moved)', 85061, box(32.2, 34.5, 34.6, 35.7));
SET CONSTRAINTS regions_queue_set IMMEDIATE;
SELECT t_draw() AS moved_sets0 \gset
SELECT string_agg(region_id || ':' || ctid, ',' ORDER BY region_id) AS moved_shapes FROM shapes WHERE region_id IN (85063, 85064) \gset
SET CONSTRAINTS regions_queue_set DEFERRED;
UPDATE regions SET parent_region_id = 85062 WHERE id IN (85063, 85064);
SET CONSTRAINTS regions_queue_set IMMEDIATE;
SELECT (SELECT count(DISTINCT parent_region_id) FROM region_sets_due WHERE world_view_id = 85060 AND parent_region_id = 85062)
       || '/' || ((SELECT string_agg(region_id || ':' || ctid, ',' ORDER BY region_id) FROM shapes WHERE region_id IN (85063, 85064)) = :'moved_shapes') AS moved_due \gset
SELECT t_draw() AS moved_sets \gset
SELECT expect('geometry-882 a move of two countries into Asia names Asia''s set due once and draws nothing: their shapes stand as they were until the drawing worker draws the set',
  :'moved_due' || '/' || :moved_sets || '/' || ((SELECT string_agg(region_id || ':' || ctid, ',' ORDER BY region_id) FROM shapes WHERE region_id IN (85063, 85064)) = :'moved_shapes'),
  '1/true/1/false');
SET CONSTRAINTS regions_queue_set DEFERRED;
INSERT INTO regions (id, world_view_id, name, geom) VALUES (85068, 85066, 'Faroes (left due)', box(-7.7, 61.4, -6.2, 62.4)),
  (85067, 85065, 'Iceland (drawn)', box(-24, 63.3, -13.5, 66.6));
SET CONSTRAINTS regions_queue_set, shapes_tile_version_drawn, shapes_tile_version_gone IMMEDIATE;
SELECT tile_version AS drawn_tv FROM world_views WHERE id = 85065 \gset
SELECT tile_version AS due_tv FROM world_views WHERE id = 85066 \gset
SELECT draw_region_sets(85065) AS drawn_one \gset
SELECT expect('geometry-883 the drawing worker asked for one view draws its set alone and bumps its tile version, and the other view''s set stays due with its version',
  :drawn_one || '/' || (SELECT count(*) FROM shapes WHERE region_id = 85067) || ':' || (SELECT count(*) FROM shapes WHERE region_id = 85068)
  || '/' || (SELECT count(*) FROM region_sets_due WHERE world_view_id = 85065) || ':' || (SELECT count(*) FROM region_sets_due WHERE world_view_id = 85066)
  || '/' || ((SELECT tile_version FROM world_views WHERE id = 85065) - :drawn_tv) || ':' || ((SELECT tile_version FROM world_views WHERE id = 85066) - :due_tv),
  '1/1:0/0:1/1:0');
ROLLBACK;

-- a geometry write keeps a valid shape as it is and repairs an invalid one a polygon at a time, by the area its shells
-- enclose: a polygon whose shell loops over itself, two squares of one shape that overlap, and a valid square drawn with a
-- vertex on an edge
SELECT expect('geometry-879 a repair keeps the area a shape''s shells enclose: the looped shell is one polygon of 120, the overlapping squares their union of 175, and a valid shape keeps every vertex it was drawn with',
  (SELECT ST_NumGeometries(v) || ':' || round(ST_Area(v)) FROM (SELECT validate_multipolygon('POLYGON((0 0,10 0,10 10,2 10,2 -5,8 -5,8 5,0 5,0 0))'::geometry) v) x)
  || '/' || (SELECT ST_NumGeometries(v) || ':' || round(ST_Area(v)) FROM (SELECT validate_multipolygon('MULTIPOLYGON(((0 0,10 0,10 10,0 10,0 0)),((5 5,15 5,15 15,5 15,5 5)))'::geometry) v) x)
  || '/' || ST_NPoints(validate_multipolygon('POLYGON((0 0,5 0,10 0,10 10,0 10,0 0))'::geometry)),
  '1:120/1:175/6');
SELECT expect('geometry-876 the hull, rung, parent, band, set and repair cases leave nothing behind',
  ((SELECT count(*) FROM world_views WHERE id BETWEEN 85000 AND 85999) + (SELECT count(*) FROM regions WHERE id BETWEEN 85000 AND 85999)
   + (SELECT count(*) FROM administrative_divisions WHERE id BETWEEN 85000 AND 85999 OR provider_id = 8585)
   + (SELECT count(*) FROM division_providers WHERE id = 8585)
   + (SELECT count(*) FROM shapes WHERE region_id BETWEEN 85000 AND 85999 OR division_id BETWEEN 85000 AND 85999))::text, '0');

-- the part's own rows
DELETE FROM users WHERE id = 9700; -- its own map and the map's regions go with it, and their shapes
DELETE FROM world_views WHERE id IN (9701, 9702);
DELETE FROM administrative_divisions WHERE provider_id = 9700;
DELETE FROM division_providers WHERE id = 9700;
SELECT expect('geometry-010 the part leaves nothing behind',
  ((SELECT count(*) FROM users WHERE id BETWEEN 9700 AND 9799) + (SELECT count(*) FROM world_views WHERE id BETWEEN 9700 AND 9799)
   + (SELECT count(*) FROM regions WHERE id BETWEEN 9700 AND 9799 OR world_view_id BETWEEN 9700 AND 9799)
   + (SELECT count(*) FROM administrative_divisions WHERE id BETWEEN 9700 AND 9799 OR provider_id = 9700)
   + (SELECT count(*) FROM division_providers WHERE id = 9700)
   + (SELECT count(*) FROM shapes WHERE region_id BETWEEN 9700 AND 9799 OR division_id BETWEEN 9700 AND 9799))::text, '0');

-- the antimeridian frame (#674), stored where a reader frames a shape: a unit and a release's region whose outline
-- crosses 180 (Taveuni, which the meridian cuts in two) are framed west > east with their anchor in that arc; a country
-- across it (Russia, from Moscow to Chukotka) gets one compact window, never [-180, ..., 180]; a near-global view parent
-- (Oceania, children on both sides of 180) is framed by its open children's arc, and a child that has ended does not
-- widen it; a place whose outline crosses 180 is framed across it too
BEGIN;
CREATE FUNCTION pg_temp.t_frame(b double precision[], a geometry) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT array_to_string(ARRAY(SELECT round(x::numeric, 1) FROM unnest(b) x), ',')
         || ':' || (a IS NULL OR ((b[1] <= b[3] AND ST_X(a) BETWEEN b[1] AND b[3]) OR (b[1] > b[3] AND (ST_X(a) >= b[1] OR ST_X(a) <= b[3])))
                    AND ST_Y(a) BETWEEN b[2] AND b[4]) $$;
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence, url) VALUES (8890, 'Antimeridian provider (fixture)', 'land', '1', md5('antimeridian'), '2026-11-23', 'fixture', NULL);
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2)
SELECT 89800 + id, 89800 + par, nm, 8890, k, CASE WHEN par IS NULL THEN 0 ELSE 1 END, g IS NULL, g, CASE WHEN g IS NULL THEN NULL ELSE geo_area_km2(g) END FROM (VALUES
  (1, NULL::int, 'Fiji (antimeridian)', 'FJI', NULL::geometry),
  (11, 1, 'Taveuni (antimeridian)', 'FJI.x-taveuni', ST_Multi(ST_Union(box(179.8, -17.1, 180.0, -16.7), box(-180.0, -17.0, -179.8, -16.8)))),
  (2, NULL, 'Russia (antimeridian)', 'RUS', NULL),
  (21, 2, 'Moscow Oblast (antimeridian)', 'RUS.x-moscow', box(35.0, 54.0, 40.0, 57.0)),
  (22, 2, 'Chukotka (antimeridian)', 'RUS.x-chukotka', ST_Multi(ST_Union(box(160.0, 62.0, 180.0, 70.0), box(-180.0, 64.0, -169.0, 68.0))))) v(id, par, nm, k, g);
SELECT outline_parent_units(8890::smallint) + outline_parent_units(8890::smallint) AS am_outlined \gset
INSERT INTO countries (key, iso_code, item, name, kind) VALUES ('FJ', 'FJ', 'Q712', 'Fiji', 'iso_entry'), ('RU', 'RU', 'Q159', 'Russia', 'iso_entry')
ON CONFLICT DO NOTHING;
INSERT INTO points_of_view (key, kind, source) VALUES ('antimeridian-fixture', 'provider', 'antimeridian fixture loader');
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (890, 'antimeridian fixture mirror', 'provisional', '2050-06-30', pov('antimeridian-fixture'));
INSERT INTO canon_release_editions (release_id, provider_id, pin, left_out) VALUES (890, 8890, md5('antimeridian'), '{}');
INSERT INTO canon_regions (external_id) VALUES ('mirror:FJI'), ('mirror:RUS') ON CONFLICT (external_id) DO NOTHING;
INSERT INTO attributions (release_id, pov_id, region_id, country_id) VALUES
  (890, pov('antimeridian-fixture'), crid('mirror:FJI'), ccid('FJ')), (890, pov('antimeridian-fixture'), crid('mirror:RUS'), ccid('RU'));
SELECT seed_bricks() > 0 AS am_seeded, mirror_provider(890::smallint) > 0 AS am_mirrored, derive_release(890::smallint) > 0 AS am_derived,
       build_canon_shapes(890::smallint) > 0 AS am_drawn \gset
SELECT expect('geometry-890 a unit and a release''s region whose outline crosses 180 (Taveuni) are framed west > east, their anchor in that arc',
  (SELECT pg_temp.t_frame(focus_bbox, anchor_point) FROM administrative_divisions WHERE id = 89811)
  || '/' || (SELECT pg_temp.t_frame(s.focus_bbox, s.anchor_point) FROM shapes s WHERE s.release_id = 890 AND s.canon_region_id = crid('mirror:FJI.x-taveuni'))
  || '/' || (SELECT pg_temp.t_frame(s.focus_bbox, s.anchor_point) FROM shapes s WHERE s.release_id = 890 AND s.canon_region_id = crid('mirror:FJI')),
  '179.8,-17.1,-179.8,-16.7:true/179.8,-17.1,-179.8,-16.7:true/179.8,-17.1,-179.8,-16.7:true');
SELECT expect('geometry-891 a country across 180 (Russia, Moscow to Chukotka) gets one compact window, on the base layer and in the release, never the whole world',
  (SELECT pg_temp.t_frame(focus_bbox, anchor_point) FROM administrative_divisions WHERE id = 89802)
  || '/' || (SELECT pg_temp.t_frame(s.focus_bbox, s.anchor_point) FROM shapes s WHERE s.release_id = 890 AND s.canon_region_id = crid('mirror:RUS')),
  '35.0,54.0,-169.0,70.0:true/35.0,54.0,-169.0,70.0:true');
INSERT INTO world_views (id, name, is_public) VALUES (89800, 'Antimeridian view (fixture)', true);
INSERT INTO regions (id, world_view_id, name) VALUES (89810, 89800, 'Oceania (antimeridian)');
INSERT INTO regions (id, world_view_id, name, parent_region_id, valid_until, geom) VALUES
  (89811, 89800, 'Australia (antimeridian)', 89810, NULL, box(113.0, -44.0, 154.0, -10.0)),
  (89812, 89800, 'Fiji (antimeridian view)', 89810, NULL, ST_Multi(ST_Union(box(177.0, -19.0, 180.0, -16.0), box(-180.0, -18.0, -178.0, -16.0)))),
  (89813, 89800, 'French Polynesia (antimeridian)', 89810, NULL, box(-155.0, -28.0, -134.0, -7.0)),
  (89814, 89800, 'Pacific Islands Trust Territory (antimeridian)', 89810, '1994-10-01', box(-10.0, 40.0, 10.0, 60.0));
UPDATE regions SET geom = (SELECT ST_Multi(ST_Union(geom)) FROM regions WHERE parent_region_id = 89810) WHERE id = 89810;
SELECT expect('geometry-892 a near-global view parent (Oceania, children on both sides of 180) is framed by its open children''s arc, Australia to French Polynesia across 180, and a child that has ended does not widen it',
  (SELECT pg_temp.t_frame(focus_bbox, anchor_point) FROM regions WHERE id = 89810)
  || '/' || (SELECT ended FROM regions WHERE id = 89814),
  '113.0,-44.0,-134.0,-7.0:true/true');
SELECT t_place(89820) AS am_taveuni \gset
SELECT t_say(t_cur(:am_taveuni), 'name', 'Taveuni (antimeridian)');
SELECT t_say(t_cur(:am_taveuni), 'location', pt(179.97, -16.85));
SELECT t_say(t_cur(:am_taveuni), 'outline', ST_AsText(ST_Multi(ST_Union(box(179.8, -17.1, 180.0, -16.7), box(-180.0, -17.0, -179.8, -16.8)))));
SELECT settle_now();
SELECT expect('geometry-893 a place whose outline crosses 180 (Taveuni) is framed across it',
  (SELECT pg_temp.t_frame(focus_bbox, NULL) FROM places WHERE id = :am_taveuni),
  '179.8,-17.1,-179.8,-16.7:true');
ROLLBACK;

-- a unit the map cannot draw ends the loader's calls: a root wholly north of the latitudes Web Mercator draws (86 to 87
-- degrees, open sea above Greenland) beside a drawable sibling in the Sahel is drawn as an empty shape, so the first call
-- draws the set and the second answers 0, and no tile shows the polar unit. Fixture ids 94000-94099 (provider 9494);
-- rolled back
BEGIN;
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence, url) VALUES (9494, 'Polar provider (fixture)', 'land', 'polar', md5('polar'), '2026-11-24', 'fixture', NULL);
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2) VALUES
  (94001, NULL, 'Sahel (fixture)', 9494, 'SAH', 0, false, box(10, 10, 11, 11), geo_area_km2(box(10, 10, 11, 11))),
  (94002, NULL, 'Polar sea (fixture)', 9494, 'POL', 0, false, box(10, 86, 11, 87), geo_area_km2(box(10, 86, 11, 87)));
SELECT draw_divisions(9494::smallint) || ',' || draw_divisions(9494::smallint) AS polar_calls \gset
SELECT expect('geometry-121 a unit the map cannot draw (a root north of 86 degrees) beside a drawable sibling ends the loader''s calls: the first draws both, the second answers 0, the polar unit''s shape is empty and no tile shows it',
  :'polar_calls' || '/'
  || (SELECT string_agg(d.provider_key || ':' || ST_IsEmpty(s.geom) || ':' || ST_IsEmpty(s.overview), ',' ORDER BY d.provider_key)
        FROM administrative_divisions d JOIN shapes s ON s.division_id = d.id WHERE d.provider_id = 9494) || '/'
  || (position('Sahel (fixture)' IN encode(tile_divisions(0, 0, 0, json_build_object('provider_id', 9494)), 'escape')) > 0) || ':'
  || (position('Polar sea (fixture)' IN encode(tile_divisions(0, 0, 0, json_build_object('provider_id', 9494)), 'escape')) > 0),
  '2,0/POL:true:true,SAH:false:false/true:false');
ROLLBACK;
SELECT expect('geometry-122 the part leaves nothing behind',
  (SELECT count(*) FROM division_providers WHERE id = 9494) || '/' || (SELECT count(*) FROM administrative_divisions WHERE id BETWEEN 94000 AND 94099), '0/0');

-- a reach in metres is one span of degrees everywhere it is turned into a box or a radius: a meridian degree's worth at
-- the equator, a little over twice it at 60 degrees on a parallel (the cap's half-width, never the flat ratio), wider
-- still near a pole (64.7 degrees for 1 km at 89.99 S, where the flat ratio gave 51.8 and missed the far side), and the
-- whole circle once the reach holds the pole, so a reach at the Amundsen-Scott station finds every neighbour around it
SELECT expect('geometry-885 a reach in degrees: one at the equator, over two at 60 degrees, the whole circle at the pole, never short of the metres',
  round(reach_deg(110574, 0)::numeric, 6) || '/' || round(reach_deg(110574, 60)::numeric, 6) || '/' || round(reach_deg(1000, -89.99)::numeric, 1) || '/' || reach_deg(1000, -89.995) || '/' || reach_deg(1000, 90)
  || '/' || (ST_Distance(ST_MakePoint(0, -89.99)::geography, ST_MakePoint(reach_deg(1000, -89.99), -89.99)::geography) >= 1000)
  || '/' || (ST_Distance(ST_MakePoint(0, 0)::geography, ST_MakePoint(reach_deg(25000, 0), 0)::geography) >= 25000)
  || ':' || (ST_Distance(ST_MakePoint(0, 70)::geography, ST_MakePoint(reach_deg(25000, 70), 70)::geography) >= 25000),
  '1.000000/2.000305/64.7/180/180/true/true:true');

-- a view's tile version is bumped once a transaction however many of its regions the transaction adds or renames,
-- and the mark of that bump is the transaction's own row, which the application's role can neither write nor take back
BEGIN;
INSERT INTO world_views (id, name) VALUES (85080, 'Bumped once (fixture)');
SELECT tile_version AS bump_tv FROM world_views WHERE id = 85080 \gset
INSERT INTO regions (id, world_view_id, name) VALUES (85081, 85080, 'North (bumped)'), (85082, 85080, 'South (bumped)'), (85083, 85080, 'East (bumped)');
UPDATE regions SET name = name || ' renamed' WHERE id IN (85081, 85082);
SET CONSTRAINTS trg_regions_tile_version_rows, trg_regions_tile_version_attributes IMMEDIATE;
SELECT (SELECT tile_version FROM world_views WHERE id = 85080) - :bump_tv AS bump_delta \gset
SELECT count(*) AS bump_rows FROM tile_bumps WHERE world_view_id = 85080 AND txid = pg_current_xact_id() \gset
SET LOCAL ROLE tyr_app;
SELECT expect_error('geometry-886 a view''s tile bump is the transaction''s own row, closed to the application', 'DELETE FROM tile_bumps', '42501');
RESET ROLE;
SELECT expect('geometry-887 three regions added and two renamed in one transaction bump their view''s tile version once',
  :bump_delta || '/' || :bump_rows, '1/1');
ROLLBACK;

-- the drawing beside an editor's saves (ADR-0122): one drawing worker computes a set's shapes holding nothing an editor
-- writes, then writes them in one short step that takes each region's key lock without waiting
SELECT NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'dblink') AS rs_make_dblink \gset
\if :rs_make_dblink
CREATE SCHEMA rs_dblink;
CREATE EXTENSION dblink SCHEMA rs_dblink;
\endif
SELECT n.nspname AS rs_dbl FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'dblink' \gset
INSERT INTO world_views (id, name, is_public) VALUES (85090, 'Two drawers (fixture)', true);
INSERT INTO regions (id, world_view_id, name) VALUES (85091, 85090, 'Iberia (two drawers)');
INSERT INTO regions (id, world_view_id, name, parent_region_id, geom) VALUES
  (85092, 85090, 'Spain (two drawers)', 85091, box(-9, 36, 3, 43)), (85093, 85090, 'Portugal (two drawers)', 85091, box(-9.5, 37, -9.1, 42));
SELECT t_draw() >= 0 AS rs_first_drawn \gset
SELECT :"rs_dbl".dblink_connect('rs_h1', format('dbname=%s user=%s application_name=rs_h1', current_database(), session_user));
SELECT :"rs_dbl".dblink_connect('rs_h2', format('dbname=%s user=%s application_name=rs_h2', current_database(), session_user));
-- a merge folding Portugal away holds its commit: the drawing of Iberia's set writes nothing, waits for nothing and
-- leaves the set due; once the merge is taken back, the next call draws the set
INSERT INTO region_sets_due (world_view_id, parent_region_id, region_id) VALUES (85090, 85091, 85092);
SELECT :"rs_dbl".dblink_exec('rs_h1', 'BEGIN');
SELECT :"rs_dbl".dblink_exec('rs_h1', 'DELETE FROM regions WHERE id = 85093');
SET lock_timeout = '3s';
SELECT clock_timestamp() AS rs_t0 \gset
SELECT t_try('SELECT draw_region_sets(85090)') AS rs_backed \gset
SELECT (clock_timestamp() - :'rs_t0'::timestamptz < interval '1 second')::text AS rs_at_once \gset
RESET lock_timeout;
SELECT count(*) AS rs_still_due FROM region_sets_due WHERE world_view_id = 85090 \gset
SELECT :"rs_dbl".dblink_exec('rs_h1', 'ROLLBACK');
SELECT draw_region_sets(85090) AS rs_then \gset
SELECT expect('geometry-950 a set whose region a merge is deleting is not drawn and waits on nothing: the call ends at once (well inside the 3 s it would wait for the lock), the set stays due, and the next call draws it',
  :'rs_backed' || ':' || :'rs_at_once' || '/' || :rs_still_due || '/' || :rs_then || '/' || (SELECT count(*) FROM shapes WHERE region_id IN (85092, 85093)), 'ok:true/1/1/2');
-- a drawing holds its commit while an editor closes Spain: the close's commit waits for the drawing's short write step,
-- and the shape the drawing wrote for Spain, open when it read it, is drawn by no tile
INSERT INTO region_sets_due (world_view_id, parent_region_id, region_id) VALUES (85090, 85091, 85092);
SELECT :"rs_dbl".dblink_exec('rs_h2', 'BEGIN');
SELECT x AS rs_h2_drew FROM :"rs_dbl".dblink('rs_h2', 'SELECT draw_region_sets(85090)') AS t(x int) \gset
SELECT :"rs_dbl".dblink_send_query('rs_h1', format('UPDATE regions SET valid_until = %L WHERE id = 85092', '2026-01-01'));
SELECT pg_sleep(0.3) IS NOT NULL AS rs_slept \gset
SELECT :"rs_dbl".dblink_exec('rs_h2', 'COMMIT');
SELECT coalesce((SELECT status FROM :"rs_dbl".dblink_get_result('rs_h1', false) AS t(status text)), 'none') AS rs_closed \gset
SELECT count(*) FROM :"rs_dbl".dblink_get_result('rs_h1', false) AS t(status text);
SELECT view_tile_for(NULL, 4, 7, 6, json_build_object('world_view_id', 85090, 'parent_id', 85091)) AS rs_tile \gset
SELECT expect('geometry-951 a region closed while its set is drawn is drawn by no tile, whatever shape the drawing left it; its open sibling is drawn',
  :rs_h2_drew || '/' || :'rs_closed' || '/' || (SELECT ended::text FROM regions WHERE id = 85092)
  || '/' || (position(convert_to('Spain (two drawers)', 'UTF8') IN :'rs_tile'::bytea) > 0) || '/' || (position(convert_to('Portugal (two drawers)', 'UTF8') IN :'rs_tile'::bytea) > 0),
  '1/UPDATE 1/true/false/true');
SELECT :"rs_dbl".dblink_disconnect('rs_h2');
SELECT :"rs_dbl".dblink_disconnect('rs_h1');
DELETE FROM world_views WHERE id = 85090;
\if :rs_make_dblink
DROP EXTENSION dblink;
DROP SCHEMA rs_dblink;
\endif
SELECT expect('geometry-889 the two drawers leave nothing behind', (SELECT count(*) FROM regions WHERE id BETWEEN 85090 AND 85093) || '/' || (SELECT count(*) FROM region_sets_due WHERE world_view_id = 85090), '0/0');

-- the drawing worker holds no region's row: while a call draws Zealand alone (Scania, its sibling, still owes its
-- outline) and holds its commit, the editor renames Zealand and saves a member of it, whose derivation clears Zealand's
-- outline, and neither waits; the call's commit leaves the shape it drew, which the cleared outline keeps
SELECT NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'dblink') AS ds_make_dblink \gset
\if :ds_make_dblink
CREATE SCHEMA ds_dblink;
CREATE EXTENSION dblink SCHEMA ds_dblink;
\endif
SELECT n.nspname AS ds_dbl FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'dblink' \gset
INSERT INTO world_views (id, name) VALUES (85100, 'Drawn beside a save (fixture)');
INSERT INTO regions (id, world_view_id, name) VALUES (85101, 85100, 'Zealand (beside a save)'), (85102, 85100, 'Scania (beside a save)');
INSERT INTO region_members (region_id, canon_external_id) VALUES (85101, 'mirror:DNK.1_1'), (85102, 'mirror:SWE.1_1');
SELECT compute_region_outlines(85100, ARRAY[85101]) AS ds_outlined \gset
SELECT :"ds_dbl".dblink_connect('ds_h1', format('dbname=%s user=%s application_name=ds_h1', current_database(), session_user));
SELECT :"ds_dbl".dblink_exec('ds_h1', 'BEGIN');
SELECT x AS ds_drew FROM :"ds_dbl".dblink('ds_h1', 'SELECT draw_region_sets(85100)') AS t(x int) \gset
SET lock_timeout = '3s';
SELECT t_try('UPDATE regions SET name = ''Zealand renamed (beside a save)'' WHERE id = 85101') AS ds_rename \gset
SELECT t_try('INSERT INTO region_members (region_id, canon_external_id) VALUES (85101, ''mirror:DNK.2_1'')')
       || ':' || t_try('SELECT settle_now()') AS ds_member \gset
RESET lock_timeout;
SELECT :"ds_dbl".dblink_exec('ds_h1', 'COMMIT');
SELECT expect('geometry-900 the drawing worker holds no region''s row: while it draws Zealand alone and holds its commit, a rename of Zealand and a member saved to it, whose derivation clears its outline, wait on nothing, and the shape it drew stands for the cleared outline',
  :ds_outlined || '/' || :ds_drew || '/' || :'ds_rename' || ':' || :'ds_member' || '/' || (SELECT (geom IS NULL)::text FROM regions WHERE id = 85101)
  || ':' || (SELECT count(*) FROM shapes WHERE region_id IN (85101, 85102)),
  '1/1/ok:ok:ok/true:1');
SELECT :"ds_dbl".dblink_disconnect('ds_h1');
DELETE FROM world_views WHERE id = 85100;
\if :ds_make_dblink
DROP EXTENSION dblink;
DROP SCHEMA ds_dblink;
\endif

-- a set a sibling still owes (Kosovo, whose outline no one asked for) is no reason to leave a change undrawn: Spain's
-- hull parameters change, and the drawing worker draws Spain alone with its new hull
BEGIN;
INSERT INTO world_views (id, name) VALUES (85110, 'Hull while owed (fixture)');
INSERT INTO regions (id, world_view_id, name, geom) VALUES (85111, 85110, 'Spain (hull while owed)', box(-9, 36, 3, 43));
UPDATE regions SET uses_hull = true WHERE id = 85111;
INSERT INTO regions (id, world_view_id, name) VALUES (85112, 85110, 'Kosovo (owed)');
INSERT INTO region_members (region_id, canon_external_id) VALUES (85112, 'mirror:DNK.1_1');
SELECT settle_now();
SET CONSTRAINTS regions_queue_set IMMEDIATE;
SELECT draw_region_sets(85110) + draw_region_sets(85110) AS owed_sets1 \gset
SELECT md5(ST_AsEWKB(hull)) AS owed_hull1 FROM shapes WHERE region_id = 85111 \gset
SET CONSTRAINTS regions_queue_set DEFERRED;
UPDATE regions SET hull_params = '{"bufferKm": 60}' WHERE id = 85111;
SET CONSTRAINTS regions_queue_set IMMEDIATE;
SELECT draw_region_sets(85110) + draw_region_sets(85110) AS owed_sets2 \gset
SELECT expect('geometry-901 a hull''s parameters changed while a sibling owes its outline are drawn: the worker draws Spain alone with its new hull, Kosovo stays owed and undrawn, and no name is left',
  :owed_sets1 || '/' || :owed_sets2 || '/' || (SELECT (md5(ST_AsEWKB(hull)) <> :'owed_hull1')::text FROM shapes WHERE region_id = 85111)
  || '/' || (SELECT count(*) FROM shapes WHERE region_id = 85112) || ':' || (SELECT (geom IS NULL)::text FROM regions WHERE id = 85112)
  || '/' || (SELECT count(*) FROM region_sets_due WHERE world_view_id = 85110),
  '1/1/true/0:true/0');
ROLLBACK;

-- a view's tile version follows its shapes: a shape taken away or rewritten bumps the region's view at the commit, once
-- a transaction, whoever writes it, and no function but bump_tile_version() writes the version
INSERT INTO world_views (id, name) VALUES (85120, 'Shapes bump (fixture)');
INSERT INTO regions (id, world_view_id, name, geom) VALUES
  (85121, 85120, 'Gotland (shapes bump)', box(18.1, 56.9, 19.1, 57.9)), (85122, 85120, 'Öland (shapes bump)', box(16.4, 56.2, 17.1, 57.4));
SELECT draw_region_sets(85120) + draw_region_sets(85120) AS bump_sets \gset
BEGIN;
SELECT tile_version AS bump_shapes_tv FROM world_views WHERE id = 85120 \gset
SET CONSTRAINTS shapes_tile_version_drawn, shapes_tile_version_gone IMMEDIATE;
DELETE FROM shapes WHERE region_id = 85121;
SELECT (SELECT tile_version FROM world_views WHERE id = 85120) - :bump_shapes_tv AS bump_gone \gset
UPDATE shapes SET hull = NULL WHERE region_id = 85122;
SELECT expect('geometry-902 a view region''s shape taken away bumps its view''s tile version at once by the shapes'' trigger, and a second shape rewritten in the same transaction bumps it no more',
  :bump_sets || '/' || :bump_gone || ':' || ((SELECT tile_version FROM world_views WHERE id = 85120) - :bump_shapes_tv), '1/1:1');
ROLLBACK;
DELETE FROM world_views WHERE id = 85120;
SELECT expect('geometry-903 a view''s tile version has one writer: bump_tile_version(), which the commit''s triggers of a region''s and a shape''s write call, and no drawer names it',
  (SELECT string_agg(p.proname, ',' ORDER BY p.proname) FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace AND p.prosrc ~* 'set\s+tile_version'
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e'))
  || '/' || (SELECT string_agg(p.proname, ',' ORDER BY p.proname) FROM pg_proc p
              WHERE p.pronamespace = 'public'::regnamespace AND p.prosrc ~* 'bump_tile_version\(' AND p.proname <> 'bump_tile_version'),
  'bump_tile_version/bump_region_tile_version,bump_shape_tile_version');
-- the rule "one coverage, else an overlay" for a union of outlines that meet edge to edge is written once
SELECT expect('geometry-904 one function unions parts as one coverage, else by overlay: ground_union(), which a region''s ground, its bands and a base layer''s parents call',
  (SELECT string_agg(p.proname, ',' ORDER BY p.proname) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prosrc ~* 'st_coverageunion'
                                                 AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e'))
  || '/' || (SELECT string_agg(p.proname, ',' ORDER BY p.proname) FROM pg_proc p
              WHERE p.pronamespace = 'public'::regnamespace AND p.prosrc ~* 'ground_union\(' AND p.proname <> 'ground_union'),
  'ground_union/outline_parent_units,region_ground_band,region_ground_geom');
SELECT expect('geometry-905 the drawing, the hull and the tile cases leave nothing behind',
  (SELECT count(*) FROM world_views WHERE id IN (85100, 85110, 85120)) || '/' || (SELECT count(*) FROM regions WHERE id BETWEEN 85100 AND 85129)
  || '/' || (SELECT count(*) FROM region_sets_due WHERE world_view_id IN (85100, 85110, 85120)), '0/0/0');

-- the tile functions as the tile server's role draws them, and the application's door to a private view: Martin's
-- role draws a public view, the base layer and the canon (a release named, a day, its Stage 1), from zoom 9 off the
-- pieces it reads, and never names a reader; the application draws a private view to its owner and to a curator,
-- never to another traveller. A traveller's own map and a public map, an isle each, and a provider's one unit.
INSERT INTO users (id, uuid, display_name, role) VALUES (9730, '00000000-0000-4000-8000-000000009730', 'Tile traveller (fixture)', 'user'),
  (9731, '00000000-0000-4000-8000-000000009731', 'Tile curator (fixture)', 'curator'),
  (9732, '00000000-0000-4000-8000-000000009732', 'Tile stranger (fixture)', 'user');
INSERT INTO world_views (id, name, kind, owner_user_id) VALUES (9730, 'My isles (Tiles, fixture)', 'traveller', 9730);
INSERT INTO world_views (id, name, is_public) VALUES (9731, 'Public isles (Tiles, fixture)', true);
INSERT INTO regions (id, world_view_id, name) VALUES (9730, 9730, 'My isle (Tiles)'), (9731, 9731, 'Public isle (Tiles)');
INSERT INTO regions (id, world_view_id, name, parent_region_id) VALUES (9733, 9731, 'Public islet (Tiles)', 9731);
INSERT INTO shapes (region_id, geom, fine, medium, coarse, overview)
SELECT r.id, g, g, g, g, g FROM (VALUES (9730), (9731), (9733)) r(id), LATERAL (SELECT pg_temp.t_ring(15.0, 55.1, 64) AS g) x;
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence) VALUES (9730, 'Tile provider (fixture)', 'land', 'fixture', md5('tile fixture'), '2026-11-23', 'fixture');
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children) VALUES (9730, NULL, 'Tile isle (Tiles)', 9730, 'TIL', 0, false);
INSERT INTO shapes (division_id, geom, fine, medium, coarse, overview)
SELECT 9730, g, g, g, g, g FROM (SELECT pg_temp.t_ring(15.0, 55.1, 64) AS g) x;
SELECT current_release() AS tile_rel, today_day() AS tile_day \gset
BEGIN;
SET LOCAL ROLE tyr_tiles;
SELECT (length(tile_view_regions(0, 0, 0, json_build_object('world_view_id', 9731))) > 0)
  || ':' || length(tile_view_regions(0, 0, 0, json_build_object('world_view_id', 9730)))
  || ':' || (length(tile_view_regions(9, 277, 161, json_build_object('parent_id', 9731))) > 0)
  || ':' || (length(tile_divisions(0, 0, 0, json_build_object('provider_id', 9730))) > 0)
  || ':' || (length(tile_canon_regions(0, 0, 0)) > 0)
  || ':' || (length(tile_canon_regions(0, 0, 0, json_build_object('stage', 1))) > 0)
  || ':' || (length(tile_canon_regions(0, 0, 0, json_build_object('release_id', :tile_rel))) > 0)
  || ':' || (length(tile_canon_regions(0, 0, 0, json_build_object('day', :tile_day))) > 0) AS tile_as_martin \gset
DO $$ BEGIN
  PERFORM view_tile_for(9730, 0, 0, 0, json_build_object('world_view_id', 9730));
  PERFORM set_config('tyr.tile_door', 'drawn', true);
EXCEPTION WHEN insufficient_privilege THEN
  PERFORM set_config('tyr.tile_door', 'refused', true);
END $$;
RESET ROLE;
SELECT current_setting('tyr.tile_door') AS tile_door \gset
SET LOCAL ROLE tyr_app;
SELECT (length(view_tile_for(9730, 0, 0, 0, json_build_object('world_view_id', 9730))) > 0)
  || ':' || (length(view_tile_for(9731, 0, 0, 0, json_build_object('world_view_id', 9730))) > 0)
  || ':' || length(view_tile_for(9732, 0, 0, 0, json_build_object('world_view_id', 9730)))
  || ':' || length(view_tile_for(NULL, 0, 0, 0, json_build_object('world_view_id', 9730)))
  || ':' || (length(view_tile_for(9732, 0, 0, 0, json_build_object('world_view_id', 9731))) > 0) AS tile_as_app \gset
RESET ROLE;
SELECT expect('geometry-930 the tile server''s role draws a public view (from zoom 9 too), the base layer and the canon by default, by Stage 1, by release and by day, never a private view, and cannot call the door that names a reader; the application''s door draws a private view to its owner and a curator, never to another traveller or to no one',
  :'tile_as_martin' || '/' || :'tile_door' || '/' || :'tile_as_app',
  'true:0:true:true:true:true:true:true/refused/true:true:0:0:true');
ROLLBACK;

-- a canon tile asked for what it cannot mean draws nothing, as a parent_id that does not read as an id (#664): a trip
-- of 1985 whose client sent the ISO date never gets today's borders
SELECT expect('geometry-931 a canon tile draws nothing for a release_id, a day or a stage that does not read as one (an ISO date for the day) and for a stage of neither level; the same tile asked well, or with the keys empty, draws',
  length(tile_canon_regions(0, 0, 0, json_build_object('release_id', 'abc')))
  || ':' || length(tile_canon_regions(0, 0, 0, json_build_object('day', '1985-06-15')))
  || ':' || length(tile_canon_regions(0, 0, 0, json_build_object('stage', 'x')))
  || ':' || length(tile_canon_regions(0, 0, 0, json_build_object('stage', 3)))
  || '/' || (length(tile_canon_regions(0, 0, 0, json_build_object('day', :tile_day))) > 0)
  || ':' || (length(tile_canon_regions(0, 0, 0, json_build_object('release_id', '', 'day', '', 'stage', ''))) > 0),
  '0:0:0:0/true:true');

-- a withdrawn release is drawn named by its id while a traveller's rows read it, and its shapes and edges go once
-- none does: the release keeps its row
BEGIN;
ALTER TABLE canon_releases DISABLE TRIGGER guard_release_live;
UPDATE canon_releases SET state = 'withdrawn' WHERE id = :tile_rel;
ALTER TABLE canon_releases ENABLE TRIGGER guard_release_live;
WITH b AS (INSERT INTO traveller_bases (epoch, release_id, day, povs, povs_same) VALUES (-9700, :tile_rel, :tile_day, '{}', '{}') RETURNING id),
     x AS (INSERT INTO traveller_basis_stretches (basis_id, days, release_id, read_day) SELECT b.id, '(,)'::int4range, :tile_rel, :tile_day FROM b)
INSERT INTO traveller_state (user_id, basis_id) SELECT 9730, b.id FROM b
ON CONFLICT (user_id) DO UPDATE SET basis_id = EXCLUDED.basis_id;
SELECT (tile_canon_regions(0, 0, 0, json_build_object('day', :tile_day)) IS DISTINCT FROM tile_canon_regions(0, 0, 0, json_build_object('release_id', :tile_rel)))
       || ':' || (length(tile_canon_regions(0, 0, 0, json_build_object('release_id', :tile_rel))) > 0) AS tile_withdrawn_read \gset
SELECT release_shapes_unread() >= 0 AS tile_swept_read \gset
SELECT :'tile_withdrawn_read' || '/' || (SELECT count(*) > 0 FROM shapes WHERE release_id = :tile_rel) AS tile_withdrawn_read \gset
DELETE FROM traveller_state;
SELECT release_shapes_unread() > 0 AS tile_swept \gset
SELECT expect('geometry-932 a withdrawn release is not the day''s tile and draws named by its id while a traveller''s rows read it, its shapes kept; once no traveller''s do, its shapes and edges go and the release keeps its row',
  :'tile_withdrawn_read' || '/' || :'tile_swept'::boolean || ':' || (SELECT count(*) FROM shapes WHERE release_id = :tile_rel)
  || ':' || (SELECT count(*) FROM canon_leaf_edges WHERE release_id = :tile_rel)
  || ':' || length(tile_canon_regions(0, 0, 0, json_build_object('release_id', :tile_rel)))
  || ':' || (SELECT count(*) FROM canon_releases WHERE id = :tile_rel),
  'true:true/true/true:0:0:0:1');
ROLLBACK;

-- from zoom 9 a tile reads the pieces near it, never a whole outline: a region of a public view with an 8 MB outline,
-- its tile on its coast and its tile off its land but within its box, in the blocks of the shapes' TOAST table fetched
-- and the pieces read
CREATE FUNCTION pg_temp.t_view_tile_reads(z int, lon double precision, lat double precision, parent int) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  t oid := (SELECT reltoastrelid FROM pg_class WHERE oid = 'shapes'::regclass);
  b bigint := pg_stat_get_xact_blocks_fetched(t);
  pc bigint := pg_stat_get_xact_blocks_fetched('shape_pieces'::regclass);
  tile bytea;
BEGIN
  tile := tile_view_regions(z, floor((lon + 180) / 360 * 2 ^ z)::int,
                            floor((1 - ln(tan(radians(lat)) + 1 / cos(radians(lat))) / pi()) / 2 * 2 ^ z)::int, json_build_object('parent_id', parent));
  RETURN (length(tile) > 0) || ':' || (pg_stat_get_xact_blocks_fetched(t) - b) || ':' || (pg_stat_get_xact_blocks_fetched('shape_pieces'::regclass) - pc > 0);
END $$;
BEGIN;
INSERT INTO regions (id, world_view_id, name, parent_region_id) VALUES (9737, 9731, 'Heavy isle (Tiles)', 9731);
INSERT INTO shapes (region_id, geom, fine, medium, coarse, overview)
VALUES (9737, pg_temp.t_ring(-140, -45, 512000), pg_temp.t_ring(-140, -45, 128000), pg_temp.t_ring(-140, -45, 16000), pg_temp.t_ring(-140, -45, 2000), pg_temp.t_ring(-140, -45, 250));
SELECT (SELECT max(ST_NPoints(p.geom)) <= 256 AND count(DISTINCT p.outline) = 2 FROM shape_pieces p JOIN shapes s ON s.id = p.shape_id WHERE s.region_id = 9737)::text AS tile_pieces_cut \gset
UPDATE shapes SET fine = pg_temp.t_ring(-140, -45, 500) WHERE region_id = 9737;
SELECT expect('geometry-933 a view region''s shape is cut into pieces of at most 256 vertices, its outline''s and its fine rung''s, again as its fine rung is rewritten; from zoom 9 its tile on its coast draws it off its pieces and one off its land within its box draws nothing, neither fetching its outline',
  :'tile_pieces_cut' || '/' || (SELECT count(*) <= 4 FROM shape_pieces p JOIN shapes s ON s.id = p.shape_id WHERE s.region_id = 9737 AND NOT p.outline)
  || '/' || pg_temp.t_view_tile_reads(12, -139.0, -45.0, 9731) || '/' || pg_temp.t_view_tile_reads(12, -139.2, -44.2, 9731)
  || '/' || pg_temp.t_view_tile_reads(9, -139.0, -45.0, 9731),
  'true/true/true:0:true/false:0:true/true:0:true');
ROLLBACK;

-- the canon reads its pieces from zoom 9 as a view does, and its rungs to zoom 8; each edge two leaves share is kept at
-- every rung, the line their rungs share, and a tile dashes the rung its zoom draws
CREATE FUNCTION pg_temp.t_xy(z int, lon double precision, lat double precision) RETURNS int[] LANGUAGE sql IMMUTABLE AS $$
  SELECT ARRAY[floor((lon + 180) / 360 * 2 ^ z)::int, floor((1 - ln(tan(radians(lat)) + 1 / cos(radians(lat))) / pi()) / 2 * 2 ^ z)::int] $$;
SELECT ST_X(p) AS leaf_lon, ST_Y(p) AS leaf_lat
  FROM (SELECT ST_Transform(ST_PointOnSurface(s.geom), 4326) AS p FROM shapes s
         WHERE s.release_id = :tile_rel AND s.canon_region_id IN (SELECT l.region_id FROM release_leaves(:tile_rel::smallint) l)
         ORDER BY s.canon_region_id LIMIT 1) x \gset
CREATE FUNCTION pg_temp.t_canon_tile_reads(z int, lon double precision, lat double precision) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  pc bigint := pg_stat_get_xact_blocks_fetched('shape_pieces'::regclass);
  c int[] := pg_temp.t_xy(z, lon, lat);
  tile bytea := tile_canon_regions(z, c[1], c[2]);
BEGIN
  RETURN (length(tile) > 0) || ':' || (pg_stat_get_xact_blocks_fetched('shape_pieces'::regclass) - pc > 0);
END $$;
BEGIN;
SELECT e.a_region_id AS edge_a, e.b_region_id AS edge_b, ST_X(ST_Transform(ST_PointOnSurface(e.geom), 4326)) AS edge_lon,
       ST_Y(ST_Transform(ST_PointOnSurface(e.geom), 4326)) AS edge_lat
  FROM canon_leaf_edges e WHERE e.release_id = :tile_rel ORDER BY e.a_region_id, e.b_region_id LIMIT 1 \gset
UPDATE canon_leaf_edges SET medium = ST_Translate(geom, 20000, 0) WHERE release_id = :tile_rel AND a_region_id = :edge_a AND b_region_id = :edge_b;
CREATE FUNCTION pg_temp.t_edges(z int, col text) RETURNS bytea LANGUAGE plpgsql AS $$
DECLARE
  c int[] := pg_temp.t_xy(z, current_setting('tyr.edge_lon')::float8, current_setting('tyr.edge_lat')::float8);
  r bytea;
BEGIN
  EXECUTE format('SELECT ST_AsMVT(t, ''edges'', 4096, ''geom'') FROM (SELECT e.a_region_id, e.b_region_id, ST_AsMVTGeom(e.%I, ST_TileEnvelope($1, $2, $3), 4096, 64, true) AS geom
                    FROM canon_leaf_edges e WHERE e.release_id = $4 AND e.geom && ST_TileEnvelope($1, $2, $3) AND e.%I IS NOT NULL) t', col, col)
    INTO r USING z, c[1], c[2], current_setting('tyr.tile_rel')::int;
  RETURN r;
END $$;
SELECT set_config('tyr.edge_lon', :'edge_lon', true), set_config('tyr.edge_lat', :'edge_lat', true), set_config('tyr.tile_rel', :'tile_rel', true) \gset
SELECT expect('geometry-934 a canon tile reads its pieces from zoom 9 and its rungs to zoom 8; every edge of two leaves is kept at every rung on both leaves'' rung, and a tile dashes the rung its zoom draws (the medium to zoom 8, the outline from 11)',
  pg_temp.t_canon_tile_reads(11, :leaf_lon, :leaf_lat) || '/' || pg_temp.t_canon_tile_reads(6, :leaf_lon, :leaf_lat)
  || '/' || (SELECT bool_and(e.medium IS NOT NULL AND e.fine IS NOT NULL
                             AND ST_Covers(ST_Buffer(ST_Boundary(a.fine), 1), e.fine) AND ST_Covers(ST_Buffer(ST_Boundary(b.fine), 1), e.fine))
               FROM canon_leaf_edges e JOIN shapes a ON a.release_id = e.release_id AND a.canon_region_id = e.a_region_id
               JOIN shapes b ON b.release_id = e.release_id AND b.canon_region_id = e.b_region_id
              WHERE e.release_id = :tile_rel AND NOT (e.a_region_id = :edge_a AND e.b_region_id = :edge_b))
  || '/' || (SELECT position(pg_temp.t_edges(6, 'medium') IN tile_canon_regions(6, c[1], c[2])) > 0
                    AND position(pg_temp.t_edges(6, 'geom') IN tile_canon_regions(6, c[1], c[2])) = 0
               FROM pg_temp.t_xy(6, :edge_lon, :edge_lat) c)
  || ':' || (SELECT position(pg_temp.t_edges(12, 'geom') IN tile_canon_regions(12, c[1], c[2])) > 0 FROM pg_temp.t_xy(12, :edge_lon, :edge_lat) c),
  'true:true/true:false/true/true:true');
ROLLBACK;
DELETE FROM users WHERE id BETWEEN 9730 AND 9732; -- the traveller's map and its region go with it, and their shapes
DELETE FROM world_views WHERE id = 9731;
DELETE FROM administrative_divisions WHERE provider_id = 9730;
DELETE FROM division_providers WHERE id = 9730;

-- the shape builder empties its work tables whole at each call: the base layer's loader draws set after set in one
-- transaction (draw_divisions()), and its thirtieth set scans no row of the twenty-nine before it
BEGIN;
SET LOCAL ROLE tyr_settle;
DO $d$
DECLARE c refcursor; first_size bigint; first_pieces bigint;
BEGIN
  FOR i IN 1..30 LOOP
    OPEN c FOR SELECT k::bigint, ST_SetSRID(ST_Multi(ST_MakeEnvelope(k * 1000, 0, k * 1000 + 1000, 1000)), 3857) FROM generate_series(1, 50) k;
    PERFORM count(*) FROM sibling_rungs(c);
    CLOSE c;
    IF i = 1 THEN first_size := pg_relation_size('pg_temp.rungs'); first_pieces := pg_relation_size('pg_temp.rung_pieces'); END IF;
  END LOOP;
  PERFORM set_config('t.rung_sizes', first_size || ':' || pg_relation_size('pg_temp.rungs') || ':' || first_pieces || ':' || pg_relation_size('pg_temp.rung_pieces'), true);
END $d$;
RESET ROLE;
SELECT expect('geometry-952 a set drawn after twenty-nine others in one transaction leaves the shape builder''s work tables, its rungs and a pass''s pieces, the size the first left them',
  (split_part(current_setting('t.rung_sizes'), ':', 1)::bigint > 0) || '/' || (split_part(current_setting('t.rung_sizes'), ':', 1) = split_part(current_setting('t.rung_sizes'), ':', 2))
  || '/' || (split_part(current_setting('t.rung_sizes'), ':', 3)::bigint > 0) || '/' || (split_part(current_setting('t.rung_sizes'), ':', 3) = split_part(current_setting('t.rung_sizes'), ':', 4)),
  'true/true/true/true');
ROLLBACK;
