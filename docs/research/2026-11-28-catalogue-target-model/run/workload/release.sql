-- run/workload/release.sql: the period's release going live, as perf.sql's G3 and G4 publish the canon's first: a
-- correction of the live canon release, staged as its importer stages one (its editions, regions, rules, donors and
-- attributions as the live release states them, with the border through Rome moved east by a new own area), derived
-- (its own transaction), drawn (build_canon_shapes, the dump worker's), read by ANALYZE as autovacuum would have read
-- it, then published: its commit withdraws the release it corrects and derives every view over it. Each step's time
-- is recorded.
\set ON_ERROR_STOP 1
\pset tuples_only on
\pset format unaligned
SET client_min_messages = warning;
SET statement_timeout = 0;
SELECT work_snap('release start');
SELECT clock_timestamp() AS t0 \gset
SELECT id AS rel_old FROM canon_releases WHERE state = 'live' AND kind = 'release' ORDER BY id DESC LIMIT 1 \gset
SELECT id AS og_old FROM own_geometries WHERE ref = 'perf-border-through-rome@v1' \gset
BEGIN;
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id)
SELECT (SELECT max(id) + 1 FROM canon_releases), 'workload correction of ' || r.id, r.kind, r.situation_on, r.own_pov_id FROM canon_releases r WHERE r.id = :rel_old
RETURNING id AS rel_new \gset
INSERT INTO canon_release_editions (release_id, provider_id, pin, left_out)
SELECT :rel_new, e.provider_id, e.pin, e.left_out FROM canon_release_editions e WHERE e.release_id = :rel_old;
INSERT INTO canon_region_releases (region_id, release_id, stage, parent_region_id, name, formal_name, wikidata_id, basis, evidence, open, access,
                                   access_evidence, lessee_id, lease_until, stated_area_km2, rule_ids, unsettled_since, unsettled_holder_id, quiet_years)
SELECT c.region_id, :rel_new, c.stage, c.parent_region_id, c.name, c.formal_name, c.wikidata_id, c.basis, c.evidence, c.open, c.access,
       c.access_evidence, c.lessee_id, c.lease_until, c.stated_area_km2, c.rule_ids, c.unsettled_since, c.unsettled_holder_id, c.quiet_years
  FROM canon_region_releases c WHERE c.release_id = :rel_old;
INSERT INTO own_geometries (key, sha256, shape, geom, whose_line)
VALUES ('workload-border-through-rome', 'v1', 'area', ST_MakeEnvelope(12.55, 41.6, 13.0, 42.2, 4326), 'a fixture line') RETURNING id AS og_new \gset
INSERT INTO canon_rules (release_id, region_id, division_id, own_geometry_id, role, holder_point)
SELECT :rel_new, r.region_id, r.division_id, CASE WHEN r.own_geometry_id = :og_old THEN :og_new ELSE r.own_geometry_id END, r.role, r.holder_point
  FROM canon_rules r WHERE r.release_id = :rel_old ORDER BY r.id;
INSERT INTO canon_rule_donors (rule_id, release_id, donor_region_id, remnants_region_id)
SELECT n.id, :rel_new, d.donor_region_id, d.remnants_region_id
  FROM canon_rule_donors d JOIN canon_rules o ON o.id = d.rule_id
  JOIN canon_rules n ON n.release_id = :rel_new AND n.region_id = o.region_id AND n.role = o.role AND n.division_id IS NOT DISTINCT FROM o.division_id
                    AND n.own_geometry_id IS NOT DISTINCT FROM CASE WHEN o.own_geometry_id = :og_old THEN :og_new ELSE o.own_geometry_id END
 WHERE d.release_id = :rel_old;
INSERT INTO attributions (release_id, pov_id, region_id, country_id, no_country_basis)
SELECT :rel_new, a.pov_id, a.region_id, a.country_id, a.no_country_basis FROM attributions a WHERE a.release_id = :rel_old;
COMMIT;
SELECT clock_timestamp() AS t1 \gset
BEGIN;
SELECT derive_release(:rel_new::smallint) AS held \gset
COMMIT;
SELECT clock_timestamp() AS t2 \gset
SELECT build_canon_shapes(:rel_new::smallint) AS shapes \gset
SELECT clock_timestamp() AS t3 \gset
ANALYZE;
SELECT clock_timestamp() AS t4 \gset
BEGIN;
SET CONSTRAINTS release_goes_live IMMEDIATE;
UPDATE canon_releases SET state = 'live' WHERE id = :rel_new;
SELECT clock_timestamp() AS t5 \gset
COMMIT;
INSERT INTO work_events (name, t0, t1, info)
SELECT 'release', :'t0', clock_timestamp(), jsonb_build_object('release', :rel_new, 'replaces', :rel_old, 'bricks held', :held, 'shapes', :shapes,
       'stage ms', msd(:'t0', :'t1'), 'derive ms', msd(:'t1', :'t2'), 'shapes ms', msd(:'t2', :'t3'), 'analyze ms', msd(:'t3', :'t4'),
       'publish statements ms', msd(:'t4', :'t5'), 'publish commit ms', msd(:'t5', clock_timestamp()), 'live', current_release());
SELECT format('WORK release %s live (replacing %s): staged %s ms, derived %s ms (%s bricks held), drawn %s ms, ANALYZE %s ms, published %s ms (its commit %s ms)',
  :rel_new, :rel_old, msd(:'t0', :'t1'), msd(:'t1', :'t2'), :held, msd(:'t2', :'t3'), msd(:'t3', :'t4'), msd(:'t4', clock_timestamp()), msd(:'t5', clock_timestamp()));
