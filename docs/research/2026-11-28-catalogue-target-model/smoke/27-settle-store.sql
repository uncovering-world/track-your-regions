-- smoke/27-settle-store.sql: The traveller store's settle steps, each rule with a case.
-- It runs under the canon's releases.
-- It holds ADR-0219, ADR-0122.
-- Cases settle-720 to settle-722.
-- It needs nothing from earlier files but smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- Fixture ids: travellers 97740-97741, view 97750 and its regions 97751-97752, Wikidata Q977400001. Each case runs in a
-- transaction of its own, rolled back.

-- ---------------------------------------------------------------- a run's proposed rename of a ticked place reaches no holder
BEGIN;
-- Thorvaldsens Museum, ticked; the art museums' run, a gated source, renames it: a proposal waiting for a curator moves
-- nothing a traveller's rows read, so its commit settles the museum and marks no holder
SELECT t_place() AS st_museum \gset
SELECT t_record(2, 'Q977400001', :st_museum) AS st_museum_rec \gset
SELECT t_say(:st_museum_rec, 'name', 'Thorvaldsens Museum'), t_say(:st_museum_rec, 'location', pt(12.5776, 55.6767));
SELECT t_arrive(:st_museum_rec, 'accepted');
SELECT t_say(t_cur(:st_museum), 'admission', 'admitted', 2);
SELECT settle_now();
SELECT t_user(97740, 'traveller of a museum a run renames (fixture)');
INSERT INTO visits (user_id, place_id) VALUES (97740, :st_museum);
SELECT t_say(:st_museum_rec, 'name', 'Thorvaldsen Museum') AS st_rename \gset
SELECT settle_now();
SELECT expect('settle-720 the art museums'' run renames the ticked Thorvaldsens Museum, a proposal waiting for a curator: the commit settles the museum and marks no holder',
  (SELECT status FROM claim_versions WHERE id = :st_rename) || '/' || traveller_marked(97740), 'proposed/false');
ROLLBACK;

-- ---------------------------------------------------------------- a subject marked to reach and not to reach in one transaction reaches
BEGIN;
-- in one transaction a curator restates the ticked museum's name, then the art museums' run proposes another: the
-- curator's change reaches the holder, whatever the proposal marked after it
SELECT t_place() AS st_museum \gset
SELECT t_record(2, 'Q977400001', :st_museum) AS st_museum_rec \gset
SELECT t_say(:st_museum_rec, 'name', 'Thorvaldsens Museum'), t_say(:st_museum_rec, 'location', pt(12.5776, 55.6767));
SELECT t_arrive(:st_museum_rec, 'accepted');
SELECT t_say(t_cur(:st_museum), 'admission', 'admitted', 2);
SELECT settle_now();
SELECT t_user(97741, 'traveller of a museum renamed twice (fixture)');
INSERT INTO visits (user_id, place_id) VALUES (97741, :st_museum);
SELECT t_say(t_cur(:st_museum), 'name', 'Thorvaldsens Museum, Copenhagen');
SELECT t_say(:st_museum_rec, 'name', 'Thorvaldsen Museum') AS st_rename \gset
SELECT settle_now();
SELECT expect('settle-721 a curator''s rename of the ticked museum, then the run''s proposal of another name, in one transaction: the commit marks the holder',
  (SELECT status FROM claim_versions WHERE id = :st_rename) || '/' || traveller_marked(97741), 'proposed/true');
ROLLBACK;

-- ---------------------------------------------------------------- a transaction names a region's set once
BEGIN;
-- Denmark drawn in a view of the Nordic countries, then its outline saved twice in the same transaction (Bornholm
-- taken in, then the Wadden coast corrected): the region is named due once, however many of its writes the
-- transaction holds
INSERT INTO world_views (id, name) VALUES (97750, 'Nordic countries (fixture)');
INSERT INTO regions (id, world_view_id, name) VALUES (97751, 97750, 'Scandinavia (fixture)');
INSERT INTO regions (id, world_view_id, name, parent_region_id, geom) VALUES (97752, 97750, 'Denmark (fixture)', 97751, box(8.0, 54.6, 12.7, 57.8));
UPDATE regions SET geom = box(8.0, 54.6, 15.2, 57.8) WHERE id = 97752;
UPDATE regions SET geom = box(8.1, 54.6, 15.2, 57.8) WHERE id = 97752;
SET CONSTRAINTS regions_queue_set IMMEDIATE;
SELECT expect('settle-722 Denmark drawn, then its outline saved twice in one transaction: it is named due once',
  (SELECT count(*) FROM region_sets_due WHERE region_id = 97752)::text, '1');
SET CONSTRAINTS regions_queue_set DEFERRED;
ROLLBACK;
