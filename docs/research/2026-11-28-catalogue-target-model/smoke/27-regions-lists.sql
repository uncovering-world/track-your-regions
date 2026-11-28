-- smoke/27-regions-lists.sql: A view read on its release, each rule with a case.
-- It runs under the canon's releases, 2024 today's.
-- It holds ADR-0075, ADR-0122, ADR-0219 d5 and d9, ADR-0225; the canon's D049.
-- Cases regions-820 to regions-826: a mirror's regions hold the fighting and lapsed-rule flags unstated; an editor's
-- rename under the application's role bumps the view's tile version; while a release that went live waits for the pass,
-- a traveller's map by a day, their stored paint and a view's paint read the release and the days their rows stand on;
-- a region whose ground is one leaf held whole takes the leaf's outline.
-- It needs from earlier files:
--   smoke/01-base.sql: the provider's mirror, release 1
--   smoke/14-regions-first-release.sql: the helpers c_attr, c_copy_release, c_rules, c_user,
--     c_visit; the variables :c_chianti, :c_hk
-- and smoke.sql's helpers (crid, t_try, t_views_due, w_outline) and the base layer.

-- ---------------------------------------------------------------- what a mirror does not state
-- The provider's mirror (release 1, GADM's units as the canon's regions) states no fighting and no lapsed rule for any
-- region: each holds the flag unstated, never a no the provider never said
SELECT expect('regions-820 a release region that states no fighting flag holds it unstated, never a no: every region of the provider''s mirror has fighting NULL',
  ((SELECT count(*) FROM canon_region_releases WHERE release_id = 1) > 0) || '/' || (SELECT count(*) FROM canon_region_releases WHERE release_id = 1 AND fighting IS NOT NULL),
  'true/0');
SELECT expect('regions-821 a release region that states no lapsed-rule mark holds it unstated, never a no: every region of the provider''s mirror has rule_lapsed NULL',
  ((SELECT count(*) FROM canon_region_releases WHERE release_id = 1) > 0) || '/' || (SELECT count(*) FROM canon_region_releases WHERE release_id = 1 AND rule_lapsed IS NOT NULL),
  'true/0');

-- ---------------------------------------------------------------- a rename under the application's role
-- The admin's region editor writes as tyr_app. Chianti renamed Chianti Classico, nothing else written: the commit's
-- tile bump (bump_region_tile_version(), a trigger of the region's write) runs as tyr_settle, the one role that writes
-- tile_bumps, so the rename commits and the view's tile version moves by one
BEGIN;
SELECT w.id AS rl_wv, w.tile_version AS rl_tv0 FROM world_views w JOIN regions g ON g.world_view_id = w.id WHERE g.id = :c_chianti \gset
SET LOCAL ROLE tyr_app;
SELECT t_try(format('UPDATE regions SET name = %L WHERE id = %s; SET CONSTRAINTS trg_regions_tile_version_attributes IMMEDIATE', 'Chianti Classico', :c_chianti)) AS rl_rename \gset
RESET ROLE;
SELECT expect('regions-822 an editor''s rename of a region under the application''s role bumps its view''s tile version at the commit: Chianti renamed Chianti Classico commits, and the view''s tile version moves by one',
  :'rl_rename' || '/' || ((SELECT tile_version FROM world_views WHERE id = :rl_wv) - :rl_tv0) || '/' || (SELECT name FROM regions WHERE id = :c_chianti),
  'ok/1/Chianti Classico');
ROLLBACK;

-- ---------------------------------------------------------------- a traveller the pass has not reached
-- The canon's 2026 release draws Italy as one leaf again, and a backfill restates 2025 so, where 2024 has two, Tuscany
-- and the rest of Italy. A traveller derived before 2026 goes live, whom the pass has not reached, keeps the rows of
-- their own basis: Italy ticked as a view's region, derived on 2024, lies on 2024's two Italian leaves and counts
-- neither (several), painting Italy, the region they share, lighter. Until the pass, every dated read and every write
-- of theirs pairs those rows with the release and the days they were derived in, never with 2026's, in which those
-- leaves are gone, nor with the backfill's days
BEGIN;
-- 2025's backfill and 2026's release, each 2024 as it stands but for Italy, one leaf over all its units again
SELECT c_copy_release(24, 925, 'backfill-2025 (fixture)', '2025-12-31'), c_copy_release(24, 926, '2026 (fixture)', '2026-06-30');
UPDATE canon_releases SET kind = 'backfill' WHERE id = 925;
DELETE FROM canon_rules WHERE release_id IN (925, 926) AND region_id IN (crid('it/tuscany'), crid('it/rest'));
DELETE FROM attributions WHERE release_id IN (925, 926) AND region_id IN (crid('it/tuscany'), crid('it/rest'));
DELETE FROM canon_region_releases WHERE release_id IN (925, 926) AND region_id IN (crid('it/tuscany'), crid('it/rest'));
SELECT c_rules(925, 'IT', '+ITA'), c_rules(926, 'IT', '+ITA'), c_attr(925, 'canon', 'IT', 'IT'), c_attr(926, 'canon', 'IT', 'IT');
SELECT derive_release(925::smallint) > 0 AS rl_d925, build_canon_shapes(925::smallint) > 0 AS rl_s925 \gset
UPDATE canon_releases SET state = 'live' WHERE id = 925;
SET CONSTRAINTS release_goes_live IMMEDIATE;
SET CONSTRAINTS release_goes_live DEFERRED;
-- a view of Italy derived on 2024, and a traveller derived on 2024's basis, with the backfill's year on its axis
INSERT INTO world_views (name, description) VALUES ('Italy whole (pass fixture)', 'one region over Italy') RETURNING id AS rl_view \gset
INSERT INTO regions (world_view_id, name) VALUES (:rl_view, 'Italy') RETURNING id AS rl_italy \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES (:rl_italy, 'IT');
SELECT settle_now(), t_views_due() >= 1;
SELECT c_user('a traveller the pass has not reached (pass fixture)') AS rl_u1 \gset
SELECT c_visit(:rl_u1, :c_hk) IS NOT NULL AS rl_u1_hk \gset
SELECT basis_id AS rl_b1 FROM traveller_state WHERE user_id = :rl_u1 \gset
-- 2026 goes live; another traveller's first write makes today's basis, on 2026
SELECT derive_release(926::smallint) > 0 AS rl_d926, build_canon_shapes(926::smallint) > 0 AS rl_s926 \gset
UPDATE canon_releases SET state = 'live' WHERE id = 926;
SET CONSTRAINTS release_goes_live IMMEDIATE;
SET CONSTRAINTS release_goes_live DEFERRED;
SELECT c_user('a traveller derived on 2026 (pass fixture)') AS rl_u2 \gset
SELECT c_visit(:rl_u2, :c_hk) IS NOT NULL AS rl_u2_hk \gset
-- the first traveller's own write, derived on their own basis: Italy ticked as the view's region, with a trip in May 2026
INSERT INTO visits (user_id, region_key_id) VALUES (:rl_u1, t_view_key(:rl_italy)) RETURNING id AS rl_tick \gset
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:rl_tick, '2026-05');
SELECT expect('regions-823 a traveller''s map by a day paints in the release their rows read for that day: before the pass, the map of today of a traveller derived on 2024 paints Italy lighter, the region 2024''s two leaves under their tick share, never as 2026, which has no such leaves, would',
  current_release() || '/' || (SELECT g.release_id FROM traveller_basis(:rl_u1) g) || '/' || traveller_release_on(:rl_u1, today_day()) || '/'
  || coalesce((SELECT string_agg(cr.external_id || ':' || m.paint, ',' ORDER BY cr.external_id) FROM map_by(:rl_u1, today_day()) m
                JOIN canon_regions cr ON cr.id = m.region_id), 'nothing'),
  '926/24/24/IT:lighter');
SELECT expect('regions-824 a traveller''s write derives their paint on their own basis, never on a newer one another traveller''s derivation made: the tick on Italy, written after 2026 went live, stores Italy lighter for today, as 2024 reads the two leaves it lies on',
  ((SELECT max(b.id) FROM traveller_bases b) > :rl_b1) || '/' || ((SELECT basis_id FROM traveller_state WHERE user_id = :rl_u1) = :rl_b1) || '/'
  || coalesce((SELECT string_agg(cr.external_id || ':' || p.paint, ',' ORDER BY cr.external_id) FROM visit_paint(:rl_u1) p
                JOIN canon_regions cr ON cr.id = p.region_id), 'nothing'),
  'true/true/HK:visited,IT:lighter');
SELECT expect('regions-825 a view''s paint reads the traveller''s ground on the day of their basis where the view''s release is the one their rows read: Italy, a view derived on 2024, paints the tick on it lighter as today''s rows hold it, never as the rows of the backfill''s 2025 would',
  (SELECT derived_release_id FROM world_views WHERE id = :rl_view) || '/'
  || (SELECT coalesce(p.paint, '-') || ':' || p.k || ' of ' || p.n FROM view_paint(:rl_u1, :rl_view, NULL, :rl_italy) p),
  '24/lighter:0 of 2');
ROLLBACK;

-- ---------------------------------------------------------------- a region over one leaf held whole
-- Tuscany as a view's one region, holding 2024's leaf whole and nothing else: its outline is the leaf's as the release
-- unioned it (Florence's and Siena's units), never unioned again
BEGIN;
INSERT INTO world_views (name, description) VALUES ('Tuscany whole (outline fixture)', 'one region over a canon leaf') RETURNING id AS rl_tv \gset
INSERT INTO regions (world_view_id, name) VALUES (:rl_tv, 'Tuscany') RETURNING id AS rl_tuscany \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES (:rl_tuscany, 'it/tuscany');
SELECT settle_now(), t_views_due() >= 1;
SELECT w_outline(:rl_tv);
SELECT expect('regions-826 a region whose ground is one canon leaf held whole takes the leaf''s outline as its release unioned it: Tuscany over 2024''s leaf draws that leaf''s outline, never a union of it again',
  (SELECT (region_canon_leaf(r.id) = crid('it/tuscany')) || ':' || (r.geom = s.outline)
     FROM regions r JOIN world_views w ON w.id = r.world_view_id
     JOIN shapes s ON s.release_id = w.derived_release_id AND s.canon_region_id = crid('it/tuscany')
    WHERE r.id = :rl_tuscany),
  'true:true');
ROLLBACK;
