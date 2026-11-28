-- smoke/27-geometry-drawing.sql: The admin's drawing and its tiles: the tile server's role and what a tile draws from zoom 9,
-- a set drawn while a sibling owes its outline, a rename's tile version, the tile bumps kept, and the
-- drawing beside a save.
-- It holds ADR-0054, ADR-0075 and ADR-0122.
-- Cases geometry-700 to geometry-710.
-- It needs from earlier files: smoke.sql's helpers (t_draw, t_try, w_draw, w_outline), a live canon release with its
-- shapes and pieces, and the base layer's mirror units (mirror:DNK.1_1, mirror:SWE.1_1). Fixture ids 86300-86399.

-- a tile's coordinates at zoom z over a point
CREATE OR REPLACE FUNCTION pg_temp.t_cxy(z int, lon double precision, lat double precision) RETURNS int[] LANGUAGE sql IMMUTABLE AS $$
  SELECT ARRAY[floor((lon + 180) / 360 * 2 ^ z)::int, floor((1 - ln(tan(radians(lat)) + 1 / cos(radians(lat))) / pi()) / 2 * 2 ^ z)::int] $$;

-- the canon's tiles draw a leaf from its pieces from zoom 9, and the tile server's role reads them: the canon tile over
-- a live leaf at zoom 9 and 11, asked as Martin asks it
SELECT ST_X(p) AS dr_lon, ST_Y(p) AS dr_lat
  FROM (SELECT ST_Transform(ST_PointOnSurface(s.geom), 4326) AS p FROM shapes s
         WHERE s.release_id = current_release() AND s.canon_region_id IN (SELECT l.region_id FROM release_leaves(current_release()::smallint) l)
         ORDER BY s.canon_region_id LIMIT 1) x \gset
SELECT (pg_temp.t_cxy(9, :dr_lon, :dr_lat))[1] AS dr_x9, (pg_temp.t_cxy(9, :dr_lon, :dr_lat))[2] AS dr_y9,
       (pg_temp.t_cxy(11, :dr_lon, :dr_lat))[1] AS dr_x11, (pg_temp.t_cxy(11, :dr_lon, :dr_lat))[2] AS dr_y11 \gset
SELECT (length(tile_canon_regions(9, :dr_x9, :dr_y9)) > 0) || ':' || (length(tile_canon_regions(11, :dr_x11, :dr_y11)) > 0) AS dr_drawn \gset
BEGIN;
SET LOCAL ROLE tyr_tiles;
SELECT t_try(format('SELECT tile_canon_regions(9, %s, %s)', :dr_x9, :dr_y9)) || ':' || t_try(format('SELECT tile_canon_regions(11, %s, %s)', :dr_x11, :dr_y11)) AS dr_role \gset
ROLLBACK;
SELECT expect('geometry-700 the tile server''s role draws the canon from zoom 9, where a tile reads a leaf''s pieces, and the tile over a live leaf holds it',
  :'dr_role' || '/' || :'dr_drawn', 'ok:ok/true:true');

-- a view's tile from zoom 9 draws a region's shape off its pieces as polygons: Bornholm, the one region of a public
-- view, drawn and then read at zoom 10 over its middle (a polygon feature is type 3 in the tile's encoding)
BEGIN;
INSERT INTO world_views (id, name, is_public) VALUES (86300, 'Bornholm drawn (fixture)', true);
INSERT INTO regions (id, world_view_id, name, geom) VALUES (86301, 86300, 'Bornholm (drawn)', box(14.68, 54.99, 15.16, 55.30));
SET CONSTRAINTS regions_queue_set IMMEDIATE;
SELECT t_draw() AS bh_sets \gset
SELECT tile_view_regions((10), (pg_temp.t_cxy(10, 14.92, 55.14))[1], (pg_temp.t_cxy(10, 14.92, 55.14))[2], json_build_object('world_view_id', 86300)) AS bh_tile \gset
SELECT expect('geometry-701 a view''s tile at zoom 10 draws Bornholm off its pieces as a polygon, never as its border''s lines',
  (:bh_sets >= 1) || '/' || (SELECT count(*) > 0 FROM shape_pieces p JOIN shapes s ON s.id = p.shape_id WHERE s.region_id = 86301)
  || '/' || (position(convert_to('Bornholm (drawn)', 'UTF8') IN :'bh_tile'::bytea) > 0)
  || '/' || (position('\x1803'::bytea IN :'bh_tile'::bytea) > 0) || ':' || (position('\x1802'::bytea IN :'bh_tile'::bytea) = 0),
  'true/true/true/true:true');
ROLLBACK;

-- while a sibling with ground still owes its outline, the drawing worker draws only the regions named, each alone, and
-- leaves the others' shapes as they stand: Zealand redrawn after its outline changed, Funen's shape untouched, Jutland
-- (ground, no outline yet) owed
BEGIN;
INSERT INTO world_views (id, name) VALUES (86310, 'Danish isles drawn alone (fixture)');
INSERT INTO regions (id, world_view_id, name, geom) VALUES
  (86311, 86310, 'Zealand (drawn alone)', box(11.0, 54.95, 12.65, 56.15)),
  (86312, 86310, 'Funen (drawn alone)', box(9.65, 54.85, 10.95, 55.65));
INSERT INTO regions (id, world_view_id, name) VALUES (86313, 86310, 'Jutland (drawn alone)');
INSERT INTO region_members (region_id, canon_external_id) VALUES (86313, 'mirror:SWE.1_1');
SELECT settle_now();
SET CONSTRAINTS regions_queue_set IMMEDIATE;
SELECT t_draw() AS da_first \gset
SELECT (SELECT ctid::text FROM shapes WHERE region_id = 86312) AS da_funen, region_set_owed(86310, NULL)::text AS da_owed \gset
UPDATE regions SET geom = box(11.05, 54.95, 12.65, 56.15) WHERE id = 86311;
SELECT t_draw() AS da_second \gset
SELECT expect('geometry-702 a set whose sibling owes its outline draws the region named alone: Zealand redrawn, Funen''s shape left as it stood, Jutland owed and undrawn',
  :'da_owed' || '/' || :da_second || '/' || ((SELECT ctid::text FROM shapes WHERE region_id = 86312) = :'da_funen')
  || '/' || (SELECT count(*) FROM shapes WHERE region_id = 86311) || ':' || (SELECT count(*) FROM shapes WHERE region_id = 86313),
  'true/1/true/1:0');
ROLLBACK;

-- a rename alone changes what a tile draws (the name is a feature's property), so its commit bumps the view's tile
-- version: Zealand renamed Sjælland, nothing else written in its transaction
INSERT INTO world_views (id, name) VALUES (86320, 'Renamed alone (fixture)');
INSERT INTO regions (id, world_view_id, name) VALUES (86321, 86320, 'Zealand (renamed alone)');
SELECT tile_version AS rn_tv FROM world_views WHERE id = 86320 \gset
UPDATE regions SET name = 'Sjælland (renamed alone)' WHERE id = 86321;
SELECT tile_version - :rn_tv AS rn_delta FROM world_views WHERE id = 86320 \gset
-- and a bump takes away the bump rows of the view's transactions every snapshot has seen: one row is left, the rename's
SELECT count(*) AS rn_bumps FROM tile_bumps WHERE world_view_id = 86320 \gset
DELETE FROM world_views WHERE id = 86320;
SELECT expect('geometry-703 a rename alone, Zealand to Sjælland, bumps its view''s tile version once',
  :'rn_delta', '1');
SELECT expect('geometry-704 a view''s bump takes away the older transactions'' bump rows of that view: after the region''s insert and its rename, one row is left',
  :'rn_bumps', '1');
DELETE FROM tile_bumps WHERE world_view_id = 86320;


-- a region whose ground is one canon leaf takes the leaf's shape only while its outline is the leaf's: Denmark held
-- whole, its outline then written otherwise (shifted a kilometre east), is drawn from its own outline, not the leaf's
BEGIN;
INSERT INTO world_views (id, name) VALUES (86330, 'Denmark drawn off its outline (fixture)');
INSERT INTO regions (id, world_view_id, name) VALUES (86331, 86330, 'Denmark (own outline)');
INSERT INTO region_members (region_id, canon_external_id) VALUES (86331, 'DK');
SELECT settle_now();
SELECT w_outline(86330);
UPDATE regions SET geom = ST_Translate(geom, 0.015, 0) WHERE id = 86331;
SET CONSTRAINTS regions_queue_set IMMEDIATE;
SELECT t_draw() AS ow_sets \gset
SELECT expect('geometry-705 Denmark, one canon leaf held whole, whose outline is no longer the leaf''s is drawn from its own outline, not given the leaf''s shape',
  (region_canon_leaf(86331) = crid('DK')) || '/' || (:ow_sets >= 1)
  || '/' || (SELECT (x.geom = s.geom)::text FROM shapes x JOIN world_views w ON w.id = 86330
               JOIN shapes s ON s.release_id = w.derived_release_id AND s.canon_region_id = crid('DK') WHERE x.region_id = 86331),
  'true/true/false');
ROLLBACK;

-- a region holding one canon leaf whole and a drawing at sea below it is not that leaf: Denmark over the Dogger Bank,
-- drawn at sea as its child, has a ground that holds the bank
BEGIN;
INSERT INTO world_views (id, name) VALUES (86340, 'Denmark over the Dogger Bank (fixture)');
INSERT INTO regions (id, world_view_id, name) VALUES (86341, 86340, 'Denmark (over the Dogger Bank)');
INSERT INTO region_members (region_id, canon_external_id) VALUES (86341, 'DK');
SELECT w_draw(86340, 'Dogger Bank (under Denmark)', box(2.0, 54.3, 3.2, 55.3), NULL, 86341) AS sea_bank \gset
SELECT settle_now();
SELECT expect('geometry-706 Denmark held whole over the Dogger Bank drawn at sea is no one canon leaf, and its ground holds the bank',
  coalesce(region_canon_leaf(86341)::text, 'none') || '/' || ST_Covers(region_ground_geom(86341), ST_SetSRID(ST_MakePoint(2.6, 54.8), 4326)),
  'none/true');
ROLLBACK;

-- a parent holding a leaf whole that an outlined child holds whole too takes none of that leaf's bricks again: the
-- child's outline stands for them. Scandinavia holds Denmark and Sweden whole, and its child Denmark holds Denmark
-- whole: its ground's parts are Denmark's outline and Sweden's, never Denmark's bricks over them
BEGIN;
INSERT INTO world_views (id, name) VALUES (86350, 'Scandinavia over Denmark (fixture)');
INSERT INTO regions (id, world_view_id, name) VALUES (86351, 86350, 'Scandinavia (over Denmark)');
INSERT INTO regions (id, world_view_id, name, parent_region_id) VALUES (86352, 86350, 'Denmark (under Scandinavia)', 86351);
INSERT INTO region_members (region_id, canon_external_id) VALUES (86351, 'DK'), (86351, 'SE'), (86352, 'DK');
SELECT settle_now();
SELECT w_outline(86350);
SELECT expect('geometry-707 Scandinavia, holding Denmark and Sweden whole over its child Denmark, has two parts, Denmark''s outline and Sweden''s, and none of Denmark''s bricks',
  ((SELECT count(*) FROM canon_region_bricks crb JOIN world_views w ON w.id = 86350 WHERE crb.release_id = w.derived_release_id AND crb.region_id = crid('DK')) > 0)::text
  || '/' || (SELECT count(*) FROM unnest(region_ground_parts(86351)) p)
  || ':' || (SELECT count(*) FROM unnest(region_ground_parts(86351)) p WHERE p = (SELECT geom FROM regions WHERE id = 86352)),
  'true/2:1');
ROLLBACK;

-- the drawing beside a save that commits while it computes: the drawing writes no shape for a region the save closed
-- (Spain, closed before the drawing writes), and deletes only the names it read, so the name the save gave Portugal
-- (its hull's parameters changed) stays for the next call. Spain's outline is a circle of 160,000 points, so the
-- computation outlasts the save
SELECT NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'dblink') AS sd_make_dblink \gset
\if :sd_make_dblink
CREATE SCHEMA sd_dblink;
CREATE EXTENSION dblink SCHEMA sd_dblink;
\endif
SELECT n.nspname AS sd_dbl FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'dblink' \gset
INSERT INTO world_views (id, name) VALUES (86360, 'Iberia drawn slowly (fixture)');
INSERT INTO regions (id, world_view_id, name) VALUES (86361, 86360, 'Iberia (drawn slowly)');
INSERT INTO regions (id, world_view_id, name, parent_region_id, geom) VALUES
  (86362, 86360, 'Spain (drawn slowly)', 86361, ST_Multi(ST_Buffer(ST_SetSRID(ST_MakePoint(-3.7, 40.2), 4326), 3.0, 40000))),
  (86363, 86360, 'Portugal (drawn slowly)', 86361, box(-9.5, 37.0, -7.0, 42.0));
SELECT (t_draw() >= 1)::text AS sd_first \gset
INSERT INTO region_sets_due (world_view_id, parent_region_id, region_id) VALUES (86360, 86361, 86362);
SELECT :"sd_dbl".dblink_connect('sd_h', format('dbname=%s user=%s application_name=sd_h', current_database(), session_user));
SELECT :"sd_dbl".dblink_exec('sd_h', 'BEGIN');
SELECT :"sd_dbl".dblink_send_query('sd_h', 'SELECT draw_region_sets(86360)');
SELECT pg_sleep(0.2) IS NOT NULL AS sd_slept \gset
BEGIN;
UPDATE regions SET valid_until = '2026-01-01' WHERE id = 86362;
UPDATE regions SET hull_params = '{"bufferKm": 20}'::jsonb WHERE id = 86363;
COMMIT;
SELECT (:"sd_dbl".dblink_is_busy('sd_h') = 1)::text AS sd_still_drawing \gset
SELECT x AS sd_drew FROM :"sd_dbl".dblink_get_result('sd_h') AS t(x int) \gset
SELECT count(*) FROM :"sd_dbl".dblink_get_result('sd_h') AS t(x int);
SELECT :"sd_dbl".dblink_exec('sd_h', 'COMMIT');
SELECT :"sd_dbl".dblink_disconnect('sd_h');
SELECT expect('geometry-708 a region closed by a save that commits while its set is drawn gets no shape from the drawing: Spain closed, its shape gone',
  :'sd_first' || '/' || :'sd_still_drawing' || '/' || :sd_drew || '/' || (SELECT count(*) FROM shapes WHERE region_id = 86362),
  'true/true/1/0');
SELECT expect('geometry-709 the drawing deletes only the names it read: Portugal''s, which the save wrote while it drew, stays due',
  (SELECT count(*) FROM region_sets_due WHERE world_view_id = 86360 AND region_id = 86363)::text, '1');
DELETE FROM world_views WHERE id = 86360;
DELETE FROM region_sets_due WHERE world_view_id = 86360;
\if :sd_make_dblink
DROP EXTENSION dblink;
DROP SCHEMA sd_dblink;
\endif
SELECT expect('geometry-710 the drawing cases leave nothing behind',
  ((SELECT count(*) FROM world_views WHERE id BETWEEN 86300 AND 86399) + (SELECT count(*) FROM regions WHERE id BETWEEN 86300 AND 86399)
   + (SELECT count(*) FROM shapes WHERE region_id BETWEEN 86300 AND 86399) + (SELECT count(*) FROM region_sets_due WHERE world_view_id BETWEEN 86300 AND 86399))::text, '0');
