-- smoke/05-registers.sql: The catalogue's registers (model.sql § 6 and § 18): kinds, sources, the kinds each source
-- speaks of, and the fields a claim may state.
-- It runs under the provider's mirror, before the canon's first release. Its cases that read the canon's releases are
-- in smoke/17-registers.sql.
-- It holds ADR-0145.
-- Cases registers-001 to registers-016.
-- It needs nothing from an earlier domain file: smoke.sql's helpers and the base layer (smoke/01-base.sql) are all it reads.

-- ---------------------------------------------------------------- the gate holds an end that would hide a shown place
-- the Hamburger Bahnhof, Berlin: the terminus of the Berlin-Hamburg railway until 1884, a museum of contemporary art
-- today (Art Museums). Wikidata's statement of the station's dates would end the museum's standing.
BEGIN;
SELECT t_place() AS n_hbf \gset
SELECT t_record(2, 'Q' || (7260000 + :n_hbf), :n_hbf) AS n_hbf_rec \gset
SELECT t_say(:n_hbf_rec, 'name', 'Hamburger Bahnhof - Nationalgalerie der Gegenwart');
SELECT t_say(:n_hbf_rec, 'location', pt(13.3718, 52.5284));
SELECT t_say(:n_hbf_rec, 'admission', 'admitted', 2);
COMMIT;
SELECT t_arrive(:n_hbf_rec, 'accepted');
SELECT expect('registers-001 Art Museums and Public art are gated sources', (SELECT string_agg(gated::text, ',' ORDER BY id) FROM sources WHERE id IN (2, 3)), 'true,true');
-- an ungated source's end of a place offered today waits for a curator, and the museum stays offered
SELECT t_record(12, 'Q' || (7260000 + :n_hbf), :n_hbf) AS n_hbf_wd \gset
SELECT t_say(:n_hbf_wd, 'stood', NULL, NULL, '1847', '1884', skey => '1', rsn => 'closed') AS n_hbf_end \gset
SELECT expect('registers-002 Wikidata''s 1884 end is asked, and the museum is still an art museum today',
  (SELECT status FROM claim_versions WHERE id = :n_hbf_end) || '/' || (SELECT ask FROM queue WHERE version_id = :n_hbf_end) || '/' || offered(:n_hbf, 2, today_day()),
  'proposed/proposal/true');
SELECT t_answer(:n_hbf_end, 'refused');
SELECT expect('registers-003 refused, it is never asked again, and the museum stands',
  (t_say(:n_hbf_wd, 'stood', NULL, NULL, '1847', '1884', skey => '1', rsn => 'closed') IS NULL) || '/' || offered(:n_hbf, 2, today_day()), 'true/true');
-- a gated source's first date for a place passes: Art Museums' opening year, with no end
SELECT t_run(2) AS n_hbf_run2 \gset
SELECT t_say(:n_hbf_rec, 'stood', NULL, NULL, '1847', skey => '1') AS n_hbf_first \gset
SELECT expect('registers-004 Art Museums'' first date of the building is accepted without a question',
  (SELECT status FROM claim_versions WHERE id = :n_hbf_first) || '/' || (SELECT count(*) FROM queue WHERE version_id = :n_hbf_first), 'accepted/0');

-- ---------------------------------------------------------------- what a source can say (the registry)
-- the fields the registry holds
SELECT expect('registers-005 the registry holds a closure, a season and its rule, an occurrence, a construction, an access, an arrival point and a successor', (SELECT string_agg(name, ',' ORDER BY name) FROM fields WHERE name IN ('closure', 'season', 'season_rule', 'occurrence', 'construction', 'access', 'arrival_point', 'replaced_by')), 'access,arrival_point,closure,construction,occurrence,replaced_by,season,season_rule');
-- the Gion Matsuri is held at the Yasaka Shrine, every July (fixture items, its source's coordinate is a fixture); a
-- festival has no shape, so no pin
BEGIN;
SELECT t_place() AS k_yasaka \gset
SELECT t_record(12, 'Q' || (7100000 + 19), :k_yasaka) AS k_yasaka_rec \gset
SELECT t_say(:k_yasaka_rec, 'name', 'Yasaka Shrine');
SELECT t_say(:k_yasaka_rec, 'location', pt(135.7785, 35.0037));
SELECT t_place() AS k_gion \gset
SELECT t_record(12, 'Q' || (7100000 + 20), :k_gion) AS k_gion_rec \gset
SELECT t_say(:k_gion_rec, 'name', 'Gion Matsuri');
SELECT t_say(:k_gion_rec, 'held_at', :'k_yasaka', skey => 'yasaka');
SELECT t_say(:k_gion_rec, 'location', pt(135.7786, 35.0037));
SELECT t_say(:k_gion_rec, 'shape', 'none');
SELECT t_say(:k_gion_rec, 'occurrence', NULL, NULL, '2026-07-01', '2026-07-31', skey => '2026');
COMMIT;
SELECT expect('registers-006 the Gion Matsuri is held at the Yasaka Shrine', (SELECT string_agg(value_place_id::text, ',') FROM shown_claims WHERE place_id = :k_gion AND field = 'held_at'), :'k_yasaka');
SELECT expect('registers-007 a festival stated with no shape has no pin, though its source gives a coordinate', (SELECT shape || '/' || coalesce(ST_AsText(location), 'no pin') FROM places WHERE id = :k_gion), 'none/no pin');
SELECT expect('registers-008 its 2026 edition runs through July, and between editions it is no gone festival', (SELECT (shown_days @> d('2026-07-17'))::text FROM shown_claims WHERE place_id = :k_gion AND field = 'occurrence') || '/' || (SELECT (stood_days @> today_day())::text FROM places WHERE id = :k_gion), 'true/true');
SELECT expect('registers-009 a kind says what a tick on it is and whether it paints the region', (SELECT string_agg(column_name, ',' ORDER BY column_name) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'kinds' AND column_name IN ('verb', 'tick_paints')), 'tick_paints,verb');

-- a field's shape is fixed once claims hold it; widening a scope is a new field
BEGIN;
SELECT t_say(t_record(5, 'Q84000001', t_place()), 'use', 'capital', NULL, '0784', '0794', skey => 'capital');
SELECT expect_error('registers-010 widening the scope of a field claims hold is refused', $q$UPDATE fields SET scope = 'any' WHERE name = 'use'$q$, '23503');
ROLLBACK;

-- a source's licence is one the product can honour sources.licence is unchecked, so "all rights reserved" is a source's
-- licence
SELECT expect_error('registers-011 "all rights reserved" is no source licence', $$UPDATE sources SET licence = 'all rights reserved' WHERE id = 13$$, '23514');

-- a source's description, whether it runs, its Wikidata reader and its new-badge window; a kind's display order sources
-- and kinds hold none of them
SELECT expect('registers-012 the source and kind settings the admin panel shows', (SELECT count(*)::text FROM information_schema.columns WHERE (table_name, column_name) IN (('sources', 'description'), ('sources', 'is_active'), ('sources', 'wikidata_reader'), ('sources', 'new_badge_days'), ('kinds', 'display_priority'))), '5');

-- ---------------------------------------------------------------- a planned kind
INSERT INTO kinds (id, name, slug, live) VALUES (99, 'Caves (fixture)', 'caves-fixture', false);
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 99);
BEGIN;
SELECT t_place() AS d_cave \gset
SELECT t_say(t_cur(:d_cave), 'name', 'Fixture cave');
SELECT t_say(t_cur(:d_cave), 'admission', 'admitted', 99);
COMMIT;
SELECT expect('registers-013 a curator files a museum under a planned kind: kept, not offered', (SELECT state FROM memberships WHERE place_id = :d_cave AND kind_id = 99) || '/' || offered(:d_cave, 99, today_day()), 'admitted/false');
UPDATE kinds SET live = true WHERE id = 99;
SELECT expect('registers-050 a kind going live commits at once: its places wait, each named once, for the worker''s batches', offered(:d_cave, 99, today_day()) || '/' || (SELECT count(*) FROM settle_later WHERE place_id = :d_cave), 'false/1');
SELECT t_settle_later() AS settled_later \gset
SELECT expect('registers-014 the kind goes live: offered, with no second question', offered(:d_cave, 99, today_day())::text, 'true');

-- the units a regional source covers (ADR-0145); Mali has no regional tier
BEGIN;
-- a canon region's name is its release's; the fixture regions need none here
INSERT INTO canon_regions (id, external_id) VALUES (8101, 'fixture:mali'), (8102, 'fixture:senegal');
INSERT INTO sources (id, name, kind_id, id_scheme, gated, priority, licence) VALUES
  (8101, 'Fixture national register of Senegal', 4, 'wikidata', true, 30, 'CC0 1.0'),
  (8102, 'Fixture global source read per country', 4, 'wikidata', true, 35, 'CC0 1.0');
INSERT INTO source_units (source_id, canon_region_id, native) VALUES (8102, 8102, false);
SELECT expect('registers-015 Mali has no regional tier; Senegal reads the global source', coalesce((SELECT string_agg(x::text, ',') FROM regional_tier_sources(4::smallint, 8101) x), 'none') || '/' || (SELECT string_agg(x::text, ',') FROM regional_tier_sources(4::smallint, 8102) x), 'none/8102');
INSERT INTO source_units (source_id, canon_region_id, native, since) VALUES (8101, 8102, true, '2026-11-01');
SELECT expect('registers-016 a native source takes the unit from the global one', (SELECT string_agg(x::text, ',') FROM regional_tier_sources(4::smallint, 8102) x), '8101');
ROLLBACK;
