-- run/workload/admin.sql (-v round): one round of the admin's session beside the travellers (targets.md § 6), each step
-- its own transaction, a second between steps as a person works: the Grid view opened at a level and a cell beside the
-- base layer's units, then the saves the map editor sends (db/regionWriter.ts) - a rename, a move under another root
-- and back, a member removed and added back, a cut of a unit and its undoing, a region added and merged into its
-- neighbour, a child added and flattened into its parent - then the view opened again. Once in the period: a view
-- imported (round 1), a rule re-applied to the largest crowded kind and restored (rounds 2 and 4), and the imported
-- view published once the worker has outlined it. The worker (work_admin_worker()) computes and draws what the saves
-- cleared and settles the rule's batches beside it, never awaited.
\set ON_ERROR_STOP 1
\pset tuples_only on
\pset format unaligned
SET client_min_messages = warning;
\set ON_ERROR_STOP 0
SELECT v AS member_key FROM work_admin_keys WHERE k = 'member' \gset
SELECT v AS cut_unit FROM work_admin_keys WHERE k = 'cut_unit' \gset
SELECT v AS cut_box FROM work_admin_keys WHERE k = 'cut_box' \gset
SELECT v AS grid FROM work_admin_ctx WHERE k = 'grid' \gset
SELECT v AS root FROM work_admin_ctx WHERE k = 'root' \gset
SELECT v AS root_b FROM work_admin_ctx WHERE k = 'root_b' \gset
SELECT v AS c_rename FROM work_admin_ctx WHERE k = 'rename' \gset
SELECT v AS c_move FROM work_admin_ctx WHERE k = 'move' \gset
SELECT v AS c_member FROM work_admin_ctx WHERE k = 'member' \gset
SELECT v AS c_cut FROM work_admin_ctx WHERE k = 'cut' \gset
SELECT v AS c_merge FROM work_admin_ctx WHERE k = 'merge' \gset
SELECT v AS c_flat FROM work_admin_ctx WHERE k = 'flatten' \gset
SELECT v AS rule_kind FROM work_admin_ctx WHERE k = 'rule_kind' \gset
SELECT v AS rule_limit FROM work_admin_ctx WHERE k = 'rule_limit' \gset

-- the import (once): a division of every 35th unit of level 1 into rows of its leaf units, as a view import writes it
SELECT :round = 1 AS do_import \gset
\if :do_import
SELECT clock_timestamp() AS t0 \gset
BEGIN;
INSERT INTO world_views (name, description, kind) VALUES ('Imported (the admin''s)', 'every 35th unit of level 1 in rows of its leaf units', 'division') RETURNING id AS imported \gset
INSERT INTO regions (world_view_id, name)
SELECT :imported, p.provider_key FROM administrative_divisions p
 WHERE p.provider_id = 1 AND p.parent_id IS NOT NULL AND p.has_children AND p.id % 35 = 0;
INSERT INTO region_members (region_id, provider_id, provider_key)
SELECT g.id, 1, d.provider_key FROM regions g JOIN administrative_divisions p ON p.provider_id = 1 AND p.provider_key = g.name
  JOIN administrative_divisions d ON d.parent_id = p.id
 WHERE g.world_view_id = :imported;
SELECT clock_timestamp() AS t1 \gset
COMMIT;
INSERT INTO work_admin_ctx VALUES ('imported', :imported);
INSERT INTO work_admin_log (step, label, t0, stmt_ms, commit_ms, n)
SELECT 'import a view', 'regions with their members', :'t0', extract(epoch FROM :'t1'::timestamptz - :'t0'::timestamptz) * 1000,
       extract(epoch FROM clock_timestamp() - :'t1'::timestamptz) * 1000, (SELECT count(*) FROM regions WHERE world_view_id = :imported);
\endif
SELECT pg_sleep(1);

-- the opens
CALL work_admin_open('open: a view''s map at a level', 'Grid at zoom 2', json_build_object('world_view_id', :grid), false);
SELECT pg_sleep(1);
CALL work_admin_open('open: a region beside its divisions', 'a cell of Grid', json_build_object('parent_id', :c_cut), true);
SELECT pg_sleep(1);

-- the saves
CALL work_admin_save('save: rename', 'a cell', ARRAY[format('UPDATE regions SET name = %L WHERE id = %s', 'cell renamed in round ' || :round, :c_rename)]);
SELECT pg_sleep(1);
CALL work_admin_save('save: move', 'a cell under root B', ARRAY[format('UPDATE regions SET parent_region_id = %s WHERE id = %s', :root_b, :c_move)]);
SELECT pg_sleep(1);
CALL work_admin_save('save: move', 'and back', ARRAY[format('UPDATE regions SET parent_region_id = %s WHERE id = %s', :root, :c_move)]);
SELECT pg_sleep(1);
CALL work_admin_save('save: member removed', 'a unit of level 1', ARRAY[format('DELETE FROM region_members WHERE region_id = %s AND canon_external_id = %L', :c_member, :'member_key')]);
SELECT pg_sleep(1);
CALL work_admin_save('save: member added', 'the unit back', ARRAY[format('INSERT INTO region_members (region_id, canon_external_id) VALUES (%s, %L)', :c_member, :'member_key')]);
SELECT pg_sleep(1);
CALL work_admin_save('save: cut', 'a leaf unit''s box', ARRAY[
  format('INSERT INTO own_geometries (key, sha256, shape, geom, publisher, licence) VALUES (%L, %L, %L, ST_Multi(ST_GeomFromText(%L, 4326)), %L, %L) ON CONFLICT DO NOTHING',
         'admin-cut', encode(sha256(ST_AsBinary(ST_Multi(ST_GeomFromText(:'cut_box', 4326)))), 'hex'), 'area', :'cut_box', 'workload', 'workload'),
  format('INSERT INTO region_members (region_id, provider_id, provider_key, cut_key, cut_sha256, custom_name) VALUES (%s, 1, %L, %L, %L, %L)',
         :c_cut, :'cut_unit', 'admin-cut', encode(sha256(ST_AsBinary(ST_Multi(ST_GeomFromText(:'cut_box', 4326)))), 'hex'), 'the part inside the box')]);
SELECT pg_sleep(1);
CALL work_admin_save('save: cut', 'undone', ARRAY[format('DELETE FROM region_members WHERE region_id = %s AND cut_key = %L', :c_cut, 'admin-cut')]);
SELECT pg_sleep(1);
-- a region added with one of a cell's members, then merged back into the cell
SELECT m.canon_external_id AS merge_key FROM region_members m WHERE m.region_id = :c_merge ORDER BY m.canon_external_id DESC LIMIT 1 \gset
CALL work_admin_save('save: a region added', 'with a cell''s member', ARRAY[
  format('INSERT INTO regions (world_view_id, parent_region_id, name) VALUES (%s, %s, %L)', :grid, :root, 'added in round ' || :round),
  format('UPDATE region_members SET region_id = (SELECT id FROM regions WHERE world_view_id = %s AND name = %L) WHERE region_id = %s AND canon_external_id = %L',
         :grid, 'added in round ' || :round, :c_merge, :'merge_key')]);
SELECT pg_sleep(1);
SELECT coalesce((SELECT id FROM regions WHERE world_view_id = :grid AND name = 'added in round ' || :round), 0) AS added \gset
CALL work_admin_save('save: merge', 'the added region into the cell', ARRAY[
  format('INSERT INTO region_changes (world_view_id, region_id, region_name, kind, act, successor_region_id) VALUES (%s, %s, %L, %L, %L, %s)',
         :grid, :added, 'added in round ' || :round, 'redrawn', 'merged', :c_merge),
  format('UPDATE region_members SET region_id = %s WHERE region_id = %s', :c_merge, :added),
  format('DELETE FROM regions WHERE id = %s', :added)]);
SELECT pg_sleep(1);
-- a child added under a cell with one of its members, then flattened into it
SELECT m.canon_external_id AS flat_key FROM region_members m WHERE m.region_id = :c_flat ORDER BY m.canon_external_id DESC LIMIT 1 \gset
CALL work_admin_save('save: a region added', 'a child of a cell', ARRAY[
  format('INSERT INTO regions (world_view_id, parent_region_id, name) VALUES (%s, %s, %L)', :grid, :c_flat, 'child in round ' || :round),
  format('UPDATE region_members SET region_id = (SELECT id FROM regions WHERE world_view_id = %s AND name = %L) WHERE region_id = %s AND canon_external_id = %L',
         :grid, 'child in round ' || :round, :c_flat, :'flat_key')]);
SELECT pg_sleep(1);
SELECT coalesce((SELECT id FROM regions WHERE world_view_id = :grid AND name = 'child in round ' || :round), 0) AS child \gset
CALL work_admin_save('save: flatten', 'the child into its cell', ARRAY[
  format('INSERT INTO region_changes (world_view_id, region_id, region_name, kind, act, successor_region_id) VALUES (%s, %s, %L, %L, %L, %s)',
         :grid, :child, 'child in round ' || :round, 'redrawn', 'flattened', :c_flat),
  format('UPDATE region_members SET region_id = %s WHERE region_id = %s', :c_flat, :child),
  format('DELETE FROM regions WHERE id = %s', :child)]);
SELECT pg_sleep(1);

-- the rule re-applied (round 2) and restored (round 4): the register change commits at once; the worker settles the
-- kind's places in batches
SELECT :round IN (2, 4) AS do_rule \gset
\if :do_rule
CALL work_admin_save('save: a rule changed', 'the largest crowded kind''s limit', ARRAY[
  format('UPDATE kinds SET crowd_limit = %s WHERE id = %s', CASE WHEN :round = 2 THEN :rule_limit + 1 ELSE :rule_limit END, :rule_kind)]);
SELECT pg_sleep(1);
\endif

-- the re-open, with what the saves cleared still drawn by its last shapes until the worker draws it
CALL work_admin_open('open: a view''s map at a level', 'Grid again', json_build_object('world_view_id', :grid), false);
SELECT pg_sleep(1);

-- the imported view published once the worker has outlined every region of it
SELECT coalesce((SELECT v FROM work_admin_ctx WHERE k = 'imported'), 0) AS imported \gset
SELECT :imported > 0 AND NOT (SELECT is_public FROM world_views WHERE id = :imported)
       AND NOT EXISTS (SELECT 1 FROM view_regions_lacking_ground(:imported)) AS do_publish \gset
\if :do_publish
CALL work_admin_save('publish a view', 'the imported view', ARRAY[format('UPDATE world_views SET is_public = true WHERE id = %s', :imported)]);
\endif
SELECT pg_sleep(2);
