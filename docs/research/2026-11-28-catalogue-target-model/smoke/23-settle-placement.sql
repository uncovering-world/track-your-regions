-- smoke/23-settle-placement.sql: Placement, the dirty set and settle (model.sql § 11 and § 15), a place's ground: a
-- placement on a region since deleted, a serial site whose components wait, a class object, a part named like its
-- whole, a pinned place, spans, and a short move.
-- It runs under the canon's releases. Its cases that run under the provider's mirror are in smoke/10-settle.sql.
-- It holds ADR-0048, ADR-0140, ADR-0206, ADR-0207, ADR-0210, ADR-0217, ADR-0218, ADR-0219, ADR-0225.
-- Cases settle-092 to settle-126.
-- It needs from earlier files:
--   smoke/14-regions-guards-and-mirror.sql: the helper t_placement_pairs
-- and smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- ---------------------------------------------------------------- a placement on a region since deleted
-- the placement stands over a source's country only on the days it places the record (ADR-0219 d7). Chianti Classico, a
-- wine Wikidata files under Italy, placed by a curator in a hand-drawn Chianti: once the view's region is deleted the
-- placement places nothing, so the wine lists in Italy again while the queue asks about the statement, and is never
-- listed nowhere
BEGIN;
INSERT INTO world_views (name, description) VALUES ('placement wine regions (fixture)', 'a hand-drawn Chianti') RETURNING id AS placement_wv \gset
SELECT w_draw(:placement_wv, 'Chianti (drawn, placement)', box(11.1, 43.25, 11.45, 43.65)) AS placement_chianti \gset
INSERT INTO region_keys (region_id, world_view_id, label) VALUES (:placement_chianti, :placement_wv, 'Chianti (placement)') RETURNING id AS placement_chianti_key \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT t_wd_place(9400001, 'Chianti Classico (wine)', NULL, NULL, '{IT}') AS placement_wine \gset
SELECT t_say(t_cur(:placement_wine), 'placed_in', :'placement_chianti_key', skey => 'Chianti (placement)');
SELECT settle_now(), t_open_due() >= 0;
SELECT coalesce(t_regions(:placement_wine), '-') AS placement_wine_placed \gset
DELETE FROM regions WHERE id = :placement_chianti;
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-092 placed in a Chianti since deleted, the wine lists in Italy by its source again, and the statement is asked',
  :'placement_wine_placed' || '|' || coalesce(t_regions(:placement_wine), '-') || '/' || (SELECT count(*) FROM queue WHERE place_id = :placement_wine AND ask = 'region_gone'),
  '-|IT:source/1');
ROLLBACK;

-- ---------------------------------------------------------------- a serial site whose components all wait
-- the Danube Limes, every component waiting for a curator, is offered where UNESCO's point lies, its components'
-- regions scope (ADR-0207 d2); once they are read, its parts place it and the point no longer does (UNESCO's point and
-- Carnuntum on Austria's bank, Iža on Slovakia's)
BEGIN;
SELECT t_place() AS placement_limes, t_place() AS placement_carnuntum, t_place() AS placement_iza \gset
SELECT t_record(1, '9402', :placement_limes) AS placement_limes_rec \gset
SELECT t_say(:placement_limes_rec, 'name', 'Frontiers of the Roman Empire – The Danube Limes (Western Segment)'), t_say(:placement_limes_rec, 'location', pt(16.8610, 48.1150));
SELECT t_record(10, '9402-001#1', :placement_carnuntum) AS placement_c_rec, t_record(10, '9402-002#1', :placement_iza) AS placement_i_rec \gset
SELECT t_say(:placement_c_rec, 'name', 'Carnuntum'), t_say(:placement_c_rec, 'component_ref', '9402-001'),
       t_say(:placement_c_rec, 'part_of', :placement_limes::text, skey => '9402', rl => 'component'),
       t_say(:placement_i_rec, 'name', 'Iža'), t_say(:placement_i_rec, 'component_ref', '9402-002'),
       t_say(:placement_i_rec, 'part_of', :placement_limes::text, skey => '9402', rl => 'component');
SELECT t_record(5, 'Q9400002', :placement_carnuntum) AS placement_c_arch, t_record(5, 'Q9400003', :placement_iza) AS placement_i_arch \gset
SELECT t_say(:placement_c_arch, 'name', 'Carnuntum'), t_say(:placement_c_arch, 'location', pt(16.8603, 48.1114)), t_say(:placement_c_arch, 'admission', 'admitted', 5),
       t_say(:placement_i_arch, 'name', 'Iža'), t_say(:placement_i_arch, 'location', pt(18.2000, 47.7414)), t_say(:placement_i_arch, 'admission', 'admitted', 5);
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-093 every component waiting for a curator, the Danube Limes is offered at its record''s point, its components'' regions scope',
  t_listing(:placement_limes) || '/' || coalesce(t_regions(:placement_limes), '-'), 'AT:part:scope,AT:point:offered,SK:part:scope/AT:point');
SELECT t_arrive(:placement_c_arch, 'accepted'), t_arrive(:placement_i_arch, 'accepted');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-094 read, its components place it, and its point no longer does', t_listing(:placement_limes), 'AT:part:offered,SK:part:offered');
ROLLBACK;

-- ---------------------------------------------------------------- a class object has no ground
-- the Svanetian tower, a type of tower Wikidata (Q16375698) gives Ushguli's coordinate, lies on no brick and in no
-- region, and a tick on it asks where (ADR-0218 d9)
BEGIN;
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000940001', 'traveller placement 1 (fixture)', 'user') RETURNING id AS placement_u1 \gset
SELECT t_wd_place(9400004, 'Svanetian tower', 43.0136, 42.9167) AS placement_tower \gset
SELECT t_say(t_record(12, 'Q9400004', :placement_tower), 'is_class');
SELECT settle_now(), t_open_due() >= 0;
INSERT INTO visits (user_id, place_id) VALUES (:placement_u1, :placement_tower) RETURNING id AS placement_tower_tick \gset
SELECT expect('settle-095 a class object with a source''s coordinate lies on no brick and in no region, and its tick asks where',
  coalesce(t_regions(:placement_tower), 'none') || '/' || (SELECT count(*) FROM place_bricks WHERE place_id = :placement_tower)
  || '/' || (SELECT string_agg(DISTINCT g.state, ',') FROM visit_ground(:placement_u1) g WHERE g.visit_id = :placement_tower_tick), 'none/0/asked');
ROLLBACK;

-- ---------------------------------------------------------------- chapels on the Aras
-- A record with its own point or outline is placed by its own ground only, and the near-border ask is read from the
-- ground's own rows: four chapels on the Iranian bank of the Aras, about 330 m from Nakhchivan as the sphere measures
-- it, placed together in one call. One whose sources are silent is asked which side it is on; one with an outline of
-- its own is not; one whose two sources both name Iran is not; and one whose sources disagree, Wikidata naming Iran and
-- the World Heritage list Iran and Azerbaijan, is in Iran alone by its point, and asked
BEGIN;
SELECT t_wd_place(9400011, 'a chapel on the Aras, its sources silent (fixture)', 45.52, 38.9791) AS placement_ch_silent,
       t_wd_place(9400012, 'a chapel on the Aras with its own outline (fixture)', 45.54, 38.979, '{}', box(45.539, 38.9785, 45.541, 38.9795)) AS placement_ch_outline,
       t_wd_place(9400013, 'a chapel on the Aras its sources agree is Iran''s (fixture)', 45.56, 38.9791, '{IR}') AS placement_ch_agree,
       t_wd_place(9400014, 'a chapel on the Aras its sources disagree about (fixture)', 45.58, 38.9791, '{IR}') AS placement_ch_disagree \gset
SELECT t_record(1, '9413', :placement_ch_agree) AS placement_agree_whc, t_record(1, '9414', :placement_ch_disagree) AS placement_disagree_whc \gset
SELECT t_say(:placement_agree_whc, 'country', 'IR', skey => 'IR'),
       t_say(:placement_disagree_whc, 'country', 'IR', skey => 'IR'), t_say(:placement_disagree_whc, 'country', 'AZ', skey => 'AZ');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-096 two sources disagreeing about a pin near the border: its point places it in Iran alone, and the side is asked',
  t_regions(:placement_ch_disagree) || '/' || t_asks(:placement_ch_disagree), 'IR:point/country border IR,rule/az-nakhchivan');
SELECT expect('settle-097 placed in one call, the asks are the ground''s: silent sources asked, an outline not, agreeing sources not, disagreeing asked',
  t_asks(:placement_ch_silent) || '|' || t_asks(:placement_ch_outline) || '|' || t_asks(:placement_ch_agree) || '|' || t_asks(:placement_ch_disagree),
  'country border IR,rule/az-nakhchivan|nothing asked|nothing asked|country border IR,rule/az-nakhchivan');
ROLLBACK;

-- ---------------------------------------------------------------- a component seen only inside another place
-- the Praetorium of Cologne, a component of the Lower German Limes, lies within the Archäologische Zone by a statement
-- that it is seen only inside it; a tick on the Zone is a visit to the Praetorium, so the Limes reads 1 of its 2
-- components, the fort at Dormagen unvisited
BEGIN;
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000940002', 'traveller placement 2 (fixture)', 'user') RETURNING id AS placement_u2 \gset
SELECT t_place() AS placement_lgl, t_place() AS placement_prae, t_place() AS placement_dormagen, t_place() AS placement_zone \gset
SELECT t_cur(:placement_lgl) AS placement_lgl_cur, t_cur(:placement_prae) AS placement_prae_cur, t_cur(:placement_dormagen) AS placement_dormagen_cur \gset
SELECT t_say(:placement_lgl_cur, 'name', 'Frontiers of the Roman Empire – The Lower German Limes (fixture)');
SELECT t_say(:placement_prae_cur, 'name', 'Praetorium of Cologne'), t_say(:placement_prae_cur, 'location', pt(6.9585, 50.9383)),
       t_say(:placement_prae_cur, 'part_of', :placement_lgl::text, skey => 'limes', rl => 'component');
SELECT t_say(:placement_dormagen_cur, 'name', 'Roman fort of Dormagen'), t_say(:placement_dormagen_cur, 'location', pt(6.8411, 51.0936)),
       t_say(:placement_dormagen_cur, 'part_of', :placement_lgl::text, skey => 'limes', rl => 'component');
SELECT t_record(5, 'Q9400005', :placement_zone) AS placement_zone_rec \gset
SELECT t_say(:placement_zone_rec, 'name', 'Archäologische Zone Köln'), t_say(:placement_zone_rec, 'location', pt(6.9580, 50.9385)),
       t_say(:placement_zone_rec, 'outline', ST_AsText(box(6.9560, 50.9370, 6.9600, 50.9395)));
SELECT t_arrive(:placement_zone_rec, 'accepted');
SELECT t_say(:placement_prae_cur, 'within', :placement_zone::text, skey => 'zone', rl => 'only_inside');
SELECT settle_now(), t_open_due() >= 0;
INSERT INTO visits (user_id, place_id) VALUES (:placement_u2, :placement_zone);
SELECT expect('settle-098 a tick on the Archäologische Zone counts the Praetorium inside it: the Lower German Limes reads 1 of 2',
  (SELECT k || ' of ' || n FROM whole_progress(:placement_u2, :placement_lgl)), '1 of 2');
ROLLBACK;

-- ---------------------------------------------------------------- a part named like its whole
-- a part named like its site is told apart by where it stands (ADR-0210 d4). Białowieża Forest's two parts, each named
-- like the site, read by country (Poland's side and Belarus's); Kakadu National Park's main part, beside two islands
-- named for themselves, reads by the region it stands in (in the fixture's 2022 canon, Australia, whose leaf it is,
-- West Arnhem in a canon that divides it), and an island by its own name. Nothing reads the substrate for it:
-- divisions_holding is gone
BEGIN;
SELECT t_place() AS placement_bf, t_place() AS placement_bf_pl, t_place() AS placement_bf_by,
       t_place() AS placement_kk, t_place() AS placement_kk_main, t_place() AS placement_kk_field, t_place() AS placement_kk_barron \gset
SELECT t_record(1, '9406', :placement_bf) AS placement_bf_rec, t_record(1, '9407', :placement_kk) AS placement_kk_rec \gset
SELECT t_say(:placement_bf_rec, 'name', 'Białowieża Forest'), t_say(:placement_kk_rec, 'name', 'Kakadu National Park');
SELECT t_record(10, '9406-001#1', :placement_bf_pl) AS placement_bf_pl_rec, t_record(10, '9406-002#1', :placement_bf_by) AS placement_bf_by_rec,
       t_record(10, '9407-001#1', :placement_kk_main) AS placement_kk_main_rec, t_record(10, '9407-002#1', :placement_kk_field) AS placement_kk_field_rec,
       t_record(10, '9407-003#1', :placement_kk_barron) AS placement_kk_barron_rec \gset
SELECT t_say(:placement_bf_pl_rec, 'name', 'Białowieża Forest'), t_say(:placement_bf_pl_rec, 'location', pt(23.8667, 52.7000)),
       t_say(:placement_bf_pl_rec, 'component_ref', '9406-001'), t_say(:placement_bf_pl_rec, 'part_of', :placement_bf::text, skey => '9406', rl => 'component'),
       t_say(:placement_bf_by_rec, 'name', 'Bialowieza Forest'), t_say(:placement_bf_by_rec, 'location', pt(23.7992, 52.5608)),
       t_say(:placement_bf_by_rec, 'component_ref', '9406-002'), t_say(:placement_bf_by_rec, 'part_of', :placement_bf::text, skey => '9406', rl => 'component');
SELECT t_say(:placement_kk_main_rec, 'name', 'Kakadu National Park'), t_say(:placement_kk_main_rec, 'location', pt(132.6000, -13.1000)),
       t_say(:placement_kk_main_rec, 'component_ref', '9407-001'), t_say(:placement_kk_main_rec, 'part_of', :placement_kk::text, skey => '9407', rl => 'component'),
       t_say(:placement_kk_field_rec, 'name', 'Field Island'), t_say(:placement_kk_field_rec, 'location', pt(132.3833, -12.1000)),
       t_say(:placement_kk_field_rec, 'component_ref', '9407-002'), t_say(:placement_kk_field_rec, 'part_of', :placement_kk::text, skey => '9407', rl => 'component'),
       t_say(:placement_kk_barron_rec, 'name', 'an island of the park (fixture)'), t_say(:placement_kk_barron_rec, 'location', pt(132.4500, -12.1500)),
       t_say(:placement_kk_barron_rec, 'component_ref', '9407-003'), t_say(:placement_kk_barron_rec, 'part_of', :placement_kk::text, skey => '9407', rl => 'component');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-099 two parts named like Białowieża Forest read by the country each stands in',
  part_name_apart(:placement_bf_pl, :placement_bf) || ' | ' || part_name_apart(:placement_bf_by, :placement_bf), 'Białowieża Forest (PL) | Białowieża Forest (BY)');
SELECT expect('settle-100 Kakadu''s main part beside two islands reads by its own leaf, an island as itself, and nothing reads the substrate for a name',
  part_name_apart(:placement_kk_main, :placement_kk) || ' | ' || part_name_apart(:placement_kk_field, :placement_kk) || ' | ' || (SELECT count(*) FROM pg_proc WHERE proname = 'divisions_holding'),
  'Kakadu National Park (AU) | Field Island | 0');
ROLLBACK;

-- ---------------------------------------------------------------- a placement does not move a pinned place
-- a museum pinned in Copenhagen, which a curator places in Sweden on the canon and in a view's Sweden, stays where its
-- point is: in Denmark, and listed in the view's Denmark, never its Sweden
BEGIN;
INSERT INTO world_views (name, description) VALUES ('placement countries (fixture)', 'Denmark and Sweden, grouped') RETURNING id AS placement_wvc \gset
INSERT INTO regions (world_view_id, name) VALUES (:placement_wvc, 'Denmark (placement)') RETURNING id AS placement_dk \gset
INSERT INTO regions (world_view_id, name) VALUES (:placement_wvc, 'Sweden (placement)') RETURNING id AS placement_se \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES (:placement_dk, 'DK'), (:placement_se, 'SE');
SELECT settle_now(), t_open_due() >= 0;
SELECT t_wd_place(9400015, 'a museum pinned in Copenhagen (fixture)', 12.5683, 55.6761, '{DK}') AS placement_museum \gset
SELECT t_cur(:placement_museum) AS placement_museum_cur \gset
SELECT t_say(:placement_museum_cur, 'placed_in', t_canon_key('SE')::text, skey => 'SE');
SELECT t_say(:placement_museum_cur, 'placed_in', t_view_key(:placement_se)::text, skey => 'sweden');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-101 a pinned museum is placed by its point alone: in Denmark, listed in the view''s Denmark and not its Sweden',
  t_regions(:placement_museum) || '/' || t_countries(:placement_museum) || '/' || t_placement_pairs(:placement_museum, :placement_wvc)
  || '/' || (SELECT count(*) FROM place_canon WHERE place_id = :placement_museum AND cause = 'curator'), 'DK:point/DK/Denmark (placement):point/0');
ROLLBACK;

-- ---------------------------------------------------------------- a state the registry lacks names nothing
-- Stutthof, which Wikidata files under Nazi Germany, a key the registry lacks, is placed by its point and asked
-- nothing; Danziger Goldwasser, a liqueur filed under the Free City of Danzig and nowhere else, has no ground and no
-- state named, so it is in no region and asked nothing
BEGIN;
SELECT t_wd_place(9400016, 'Stutthof', 19.15, 54.33, '{x-nazi-germany}') AS placement_stutthof,
       t_wd_place(9400017, 'Danziger Goldwasser', NULL, NULL, '{x-free-city-of-danzig}') AS placement_goldwasser \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-102 a state the registry lacks places nothing and asks nothing: the ground decides, and with none the place is in no region',
  t_regions(:placement_stutthof) || '/' || t_asks(:placement_stutthof) || '|' || coalesce(t_regions(:placement_goldwasser), 'none') || '/' || t_asks(:placement_goldwasser),
  'PL:point/nothing asked|none/nothing asked');
ROLLBACK;

-- ---------------------------------------------------------------- a hide is read once
-- a hide is read as shown wherever a list leaves a place out, a view's region as a canon region: hidden in a view's
-- Denmark, a church pinned in Zealand leaves that list and keeps its ground; places holds no copy of the hide
BEGIN;
INSERT INTO world_views (name, description) VALUES ('placement countries (fixture)', 'Denmark, grouped') RETURNING id AS placement_wvh \gset
INSERT INTO regions (world_view_id, name) VALUES (:placement_wvh, 'Denmark (placement)') RETURNING id AS placement_dkh \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES (:placement_dkh, 'DK');
SELECT settle_now(), t_open_due() >= 0;
SELECT t_wd_place(9400018, 'a church pinned in Zealand (fixture)', 11.8, 55.5) AS placement_church \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT t_placement_pairs(:placement_church, :placement_wvh) AS placement_listed \gset
SELECT t_say(t_cur(:placement_church), 'hidden_in', t_view_key(:placement_dkh)::text, skey => 'denmark');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-103 hidden in a view''s region, it leaves its list and keeps its ground; places holds no copy of the hide',
  :'placement_listed' || '|' || t_placement_pairs(:placement_church, :placement_wvh) || '/' || t_regions(:placement_church)
  || '/' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'places' AND column_name = 'hidden_in'),
  'Denmark (placement):point|none/DK:point/0');
ROLLBACK;

-- ---------------------------------------------------------------- one span, one walk
-- how far a whole's parts lie apart, and what a whole counts, are each one rule, read by settle and the catalogue check
-- alike (ADR-0206 d4). Hadrian's Wall (fixture forts 18 and 70 km apart), its forts stated as its parts in the same
-- transaction as a curator's line shape for it: the shape is taken, and with no line drawn to pin it the wall settles
-- as a collection of the three, which the check finds in step
BEGIN;
SELECT t_place() AS placement_hw, t_place() AS placement_hs, t_place() AS placement_bo, t_place() AS placement_se \gset
SELECT t_cur(:placement_hw) AS placement_hw_cur \gset
SELECT t_say(:placement_hw_cur, 'name', 'Hadrian''s Wall (placement)');
SELECT t_say(t_record(12, 'Q9400020', :placement_hs), 'location', pt(-2.3310, 55.0130)),
       t_say(t_record(12, 'Q9400021', :placement_bo), 'location', pt(-2.6020, 54.9890)),
       t_say(t_record(12, 'Q9400022', :placement_se), 'location', pt(-1.5330, 54.9880));
SELECT count(t_say(t_cur(x), 'part_of', :placement_hw::text, skey => 'wall', rl => 'component')) FROM unnest(ARRAY[:placement_hs, :placement_bo, :placement_se]) x;
SELECT t_say(:placement_hw_cur, 'shape', 'line') AS placement_hw_line \gset
SELECT expect('settle-104 a curator''s line shape for a whole whose parts were stated a moment before is taken (the maintainer, 2026-11-19)',
  (SELECT status FROM claim_versions WHERE id = :placement_hw_line), 'accepted');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-105 settled, the wall is a collection of its three forts, and the catalogue check derives the same',
  (SELECT shape FROM places WHERE id = :placement_hw) || '/' || (SELECT count(*) FROM whole_leaves WHERE whole_id = :placement_hw)
  || '/' || (SELECT count(*) FROM whole_leaves_out_of_step() WHERE whole_id = :placement_hw), 'none/3/0');
ROLLBACK;

-- ---------------------------------------------------------------- a whole of casts shows no count
-- The Burghers of Calais, cast in Calais, London and Copenhagen, is one cast group (ADR-0206 d6, ADR-0225 d24); a tick
-- on the London cast is a visit to it and shows no "1 of 3". A series of members, two Breton lighthouses, does show its
-- count. The catalogue check derives the cast group as settle does
BEGIN;
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000940003', 'traveller placement 3 (fixture)', 'user') RETURNING id AS placement_u3 \gset
SELECT t_place() AS placement_burghers, t_place() AS placement_b_calais, t_place() AS placement_b_london, t_place() AS placement_b_copenhagen,
       t_place() AS placement_lights, t_place() AS placement_eckmuhl, t_place() AS placement_jardin \gset
SELECT t_say(t_cur(:placement_burghers), 'name', 'The Burghers of Calais');
SELECT t_say(t_cur(:placement_lights), 'name', 'Lighthouses of Brittany (fixture series)');
SELECT t_say(t_record(12, 'Q9400030', :placement_b_calais), 'location', pt(1.8590, 50.9513)),
       t_say(t_record(12, 'Q9400031', :placement_b_london), 'location', pt(-0.1253, 51.4979)),
       t_say(t_record(12, 'Q9400032', :placement_b_copenhagen), 'location', pt(12.5728, 55.6729)),
       t_say(t_record(12, 'Q9400033', :placement_eckmuhl), 'location', pt(-4.3742, 47.7983)),
       t_say(t_record(12, 'Q9400034', :placement_jardin), 'location', pt(-2.0814, 48.6717));
SELECT count(t_say(t_cur(x), 'part_of', :placement_burghers::text, skey => 'cast', rl => 'copy')) FROM unnest(ARRAY[:placement_b_calais, :placement_b_london, :placement_b_copenhagen]) x;
SELECT count(t_say(t_cur(x), 'part_of', :placement_lights::text, skey => 'series', rl => 'member')) FROM unnest(ARRAY[:placement_eckmuhl, :placement_jardin]) x;
SELECT settle_now(), t_open_due() >= 0;
INSERT INTO visits (user_id, place_id) VALUES (:placement_u3, :placement_b_london), (:placement_u3, :placement_eckmuhl);
SELECT expect('settle-106 a tick on one of the Burghers'' casts shows no count; a series of members shows 1 of 2; the check finds the cast group in step',
  (SELECT count(*) FROM whole_progress(:placement_u3, :placement_burghers)) || '/' || (SELECT k || ' of ' || n FROM whole_progress(:placement_u3, :placement_lights))
  || '/' || (SELECT count(*) FROM whole_leaves WHERE whole_id = :placement_burghers)
  || '/' || (SELECT count(*) FROM whole_leaves_out_of_step() WHERE whole_id IN (:placement_burghers, :placement_lights)), '0/1 of 2/3/0');
ROLLBACK;

-- ---------------------------------------------------------------- a regional source's own unit
-- Kyoto's list of the city's cultural properties covers the city, which no canon region is, so its unit is the source's
-- own geometry of it (ADR-0048 d3); a unit is one or the other, never both and never neither
BEGIN;
INSERT INTO own_geometries (key, sha256, shape, geom, publisher, licence)
VALUES ('placement/kyoto-city', encode(sha256('placement kyoto-city'::bytea), 'hex'), 'area', box(135.62, 34.88, 135.85, 35.32), 'fixture', 'fixture') RETURNING id AS placement_kyoto \gset
INSERT INTO sources (id, name, kind_id, id_scheme, gated, priority, licence) VALUES
  (9401, 'Fixture list of the cultural properties of Kyoto', 4, 'wikidata', true, 30, 'CC0 1.0');
INSERT INTO source_units (source_id, own_geometry_id, native) VALUES (9401, :placement_kyoto, true);
SELECT expect('settle-107 a city''s own list covers the city by its own geometry of it',
  coalesce((SELECT string_agg(x::text, ',') FROM regional_tier_sources(4::smallint, own_unit => :placement_kyoto) x), 'none'), '9401');
SELECT expect_error('settle-108 a unit is a canon region or an own geometry, not both',
  format('INSERT INTO source_units (source_id, canon_region_id, own_geometry_id, native) VALUES (9401, %s, %s, true)', crid('mirror:DNK.1_1'), :placement_kyoto), '23514');
SELECT expect_error('settle-109 nor neither', 'INSERT INTO source_units (source_id, native) VALUES (9401, true)', '23514');
ROLLBACK;

-- ---------------------------------------------------------------- a short move, from where a curator read it
-- a short move is measured from the point a curator last read, and judged against the canon's leaves (ADR-0140 d1). St.
-- Bendt's Church in Ringsted refined 240 m east in one run passes; 240 m further in the next is 480 m from where the
-- curator read it, and is asked. A church in Tuscany moved 220 m across the line between the provinces of Siena and
-- Florence, which the canon does not count, stays in its one canon leaf, Tuscany, and passes
BEGIN;
SELECT t_place() AS placement_ringsted, t_place() AS placement_tuscan \gset
SELECT t_record(4, 'Q9400040', :placement_ringsted) AS placement_ri_rec, t_record(4, 'Q9400041', :placement_tuscan) AS placement_tu_rec \gset
SELECT t_say(:placement_ri_rec, 'name', 'St. Bendt''s Church, Ringsted'), t_say(:placement_ri_rec, 'location', pt(11.7870, 55.4426)),
       t_say(:placement_ri_rec, 'admission', 'admitted', 4),
       t_say(:placement_tu_rec, 'name', 'a parish church on the line between Siena and Florence (fixture)'), t_say(:placement_tu_rec, 'location', pt(11.0, 43.4490)),
       t_say(:placement_tu_rec, 'admission', 'admitted', 4);
SELECT t_arrive(:placement_ri_rec, 'accepted'), t_arrive(:placement_tu_rec, 'accepted');
SELECT settle_now(), t_open_due() >= 0;
SELECT t_run(4);
SELECT t_say(:placement_ri_rec, 'location', pt(11.7908, 55.4426)) AS placement_ri_v1 \gset
SELECT t_say(:placement_tu_rec, 'location', pt(11.0, 43.4510)) AS placement_tu_v1 \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT t_run(4);
SELECT t_say(:placement_ri_rec, 'location', pt(11.7946, 55.4426)) AS placement_ri_v2 \gset
SELECT expect('settle-110 a church refined 240 m in one run passes; 240 m more in the next, 480 m from where a curator read it, is asked',
  (SELECT status || '/' || coalesce(passed_as, '-') FROM claim_versions WHERE id = :placement_ri_v1) || '|'
  || (SELECT status || '/' || coalesce(passed_as, '-') FROM claim_versions WHERE id = :placement_ri_v2), 'accepted/short-move|proposed/-');
SELECT expect('settle-111 a move of 220 m across a line the canon does not count, inside its one canon leaf, passes',
  t_regions(:placement_tuscan) || '/' || (SELECT status || '/' || coalesce(passed_as, '-') FROM claim_versions WHERE id = :placement_tu_v1), 'it/tuscany:point/accepted/short-move');
ROLLBACK;

-- the part's end: its helpers dropped; every case rolled back
DROP FUNCTION t_placement_pairs(int, int);
SELECT expect('settle-112 the part leaves nothing behind',
  ((SELECT count(*) FROM users WHERE uuid::text LIKE '00000000-0000-4000-8000-0000009400%') + (SELECT count(*) FROM world_views WHERE name LIKE 'placement %')
   + (SELECT count(*) FROM identifiers WHERE value ~ '^(Q94000[0-9]{2}|94[0-9]{2})($|-)') + (SELECT count(*) FROM sources WHERE id BETWEEN 9400 AND 9499)
   + (SELECT count(*) FROM own_geometries WHERE key LIKE 'placement/%') + (SELECT count(*) FROM pg_proc WHERE proname LIKE 't\_placement\_%'))::text, '0');

-- the shape follows the geometry present: thieboudienne, a dish a source states is a point and gives no coordinate, has
-- no pin and settles as none (ADR-0218 d4); no place holds a shape without its pin
BEGIN;
SELECT t_place(9115) AS c_thie \gset
SELECT t_record(12, 'Q9190115', :c_thie) AS c_thie_rec \gset
SELECT t_say(:c_thie_rec, 'name', 'Thieboudienne'), t_say(:c_thie_rec, 'shape', 'point');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-113 a stated point with no coordinate settles as none, with no pin', (SELECT shape || '/' || (location IS NULL) FROM places WHERE id = :c_thie), 'none/true');
SET LOCAL ROLE tyr_settle;
SELECT expect_error('settle-114 no place holds a point without its pin, whoever writes it', format('UPDATE places SET shape = %L WHERE id = %s', 'point', :c_thie), '23514');
RESET ROLE;
ROLLBACK;

-- the Arabian Oryx Sanctuary, delisted in 2007: Wikidata's statements admit to no kind (ADR-0217 d10); the site arrives
-- through the World Heritage source under its id, written 'proposed' by the run, held for a curator
BEGIN;
SELECT t_place(9116) AS c_oryx \gset
SELECT t_record(12, 'Q9190116', :c_oryx) AS c_oryx_wd \gset
SELECT t_say(:c_oryx_wd, 'name', 'Arabian Oryx Sanctuary');
SELECT expect_error('settle-115 Wikidata''s statements admit to no kind', format('SELECT t_say(%s, %L, %L, 1)', :c_oryx_wd, 'admission', 'admitted'), '23514');
SELECT t_run(1) AS c_whc_run \gset
INSERT INTO identifiers (scheme, value, place_id) VALUES ('whc', '9116', :c_oryx) RETURNING id AS c_oryx_whc \gset
INSERT INTO records (source_id, scheme, identifier_id, place_id, status, first_seen_run_id, last_seen_run_id)
VALUES (1, 'whc', :c_oryx_whc, :c_oryx, 'proposed', :c_whc_run, :c_whc_run) RETURNING id AS c_oryx_rec \gset
SELECT t_say(:c_oryx_rec, 'admission', 'admitted', 1);
SELECT expect('settle-116 the World Heritage source''s record waits for a curator', (SELECT status FROM records WHERE id = :c_oryx_rec) || '/' || (SELECT count(*) FROM queue WHERE ask = 'arrival' AND record_id = :c_oryx_rec), 'proposed/1');
ROLLBACK;

-- whether a site was in danger is its shown statements', settled into its inscription at the commit: the card, the
-- badge and a list all read the inscription, so a stay written in a transaction counts once it is settled, and every
-- reader answers the same
BEGIN;
SELECT t_place(9124) AS c_dang \gset
SELECT t_record(1, '9124', :c_dang) AS c_dang_rec \gset
SELECT t_say(:c_dang_rec, 'name', 'A site on the Danger List (fixture)');
SELECT t_say(:c_dang_rec, 'danger', NULL, 1, '2004-07', '2006-07');
SELECT t_in_danger(:c_dang, d('2005-01-01'))::text AS c_dang_card \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-117 in danger in 2005, not in 2007: every reader reads the inscription settle writes, so the stay counts once settled',
  :'c_dang_card' || '/' || t_in_danger(:c_dang, d('2005-01-01')) || '/' || t_in_danger(:c_dang, d('2007-01-01')), 'false/true/false');
ROLLBACK;

-- settle makes its work tables once a session, as the settle role; a table a session made under one of their names is
-- never read: settle refuses to run beside it (the settle role's own, standing from an earlier commit, is dropped
-- first: a fresh session of the application's has none)
BEGIN;
SELECT t_place(9134) AS c_tmp \gset
SELECT t_say(t_cur(:c_tmp), 'name', 'A place settled beside a planted table (fixture)');
DROP TABLE IF EXISTS pg_temp.settle_edges;
CREATE TEMP TABLE settle_edges (whole int, part int) ON COMMIT DROP;
INSERT INTO settle_edges VALUES (:c_tmp, :c_tmp);
SELECT expect_error('settle-118 a session''s own settle_edges is never settle''s: settle refuses rather than read it', 'SELECT settle_now()', '42501');
ROLLBACK;

-- a World Heritage component seen only inside a larger place carries that place's record into its kind, admitted with
-- the component as its reason (#2125, #2060). The Praetorium of Cologne, component 1631-076 of the Lower German Limes,
-- is seen only on the underground route of the Archäologische Zone Köln, which Archaeology's own rule refuses below the
-- line (3 Wikipedia editions against 22, fixture, a site, so of the kind). What says "only inside" is the component's
-- within statement with the role only_inside: the visitability question says there is nothing to see, and a shape none
-- no ground, while the Praetorium has both; a component may stand within a place and still be visited on its own, which
-- only the statement tells apart. The Limes, the fort at Dormagen and the Zone (fixture items and outline) are made by
-- t_site_limes, with the Praetorium's within of the role given
CREATE FUNCTION t_site_limes(zone_role text, OUT site_lgl int, OUT site_lgl_rec int, OUT site_prae int, OUT site_prae_cur int,
                         OUT site_dorm int, OUT site_zone int, OUT site_zone_rec int) LANGUAGE plpgsql AS $$
BEGIN
  site_lgl := t_place(); site_prae := t_place(); site_dorm := t_place(); site_zone := t_place();
  site_lgl_rec := t_record(1, '9940', site_lgl);
  PERFORM t_say(site_lgl_rec, 'name', 'Frontiers of the Roman Empire – The Lower German Limes'), t_say(site_lgl_rec, 'listed', NULL, 1, '2021-07');
  site_prae_cur := t_cur(site_prae);
  PERFORM t_say(site_prae_cur, 'name', 'Praetorium of Cologne'), t_say(site_prae_cur, 'location', pt(6.9585, 50.9383)),
          t_say(site_prae_cur, 'part_of', site_lgl::text, skey => 'limes', rl => 'component'),
          t_say(site_prae_cur, 'within', site_zone::text, skey => 'zone', rl => zone_role);
  PERFORM t_say(t_cur(site_dorm), 'name', 'Roman fort of Dormagen'), t_say(t_cur(site_dorm), 'location', pt(6.8411, 51.0936)),
          t_say(t_cur(site_dorm), 'part_of', site_lgl::text, skey => 'limes', rl => 'component');
  site_zone_rec := t_record(5, 'Q9940002', site_zone);
  PERFORM t_say(site_zone_rec, 'name', 'Archäologische Zone Köln'), t_say(site_zone_rec, 'location', pt(6.9580, 50.9385)),
          t_say(site_zone_rec, 'outline', ST_AsText(box(6.9560, 50.9370, 6.9600, 50.9395))), t_say(site_zone_rec, 'type', 'site', 5),
          t_say(site_zone_rec, 'admission', 'refused', 5, rsn => 'below-the-line');
END $$;
BEGIN;
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000994005', 'traveller Visitor 5 (fixture)', 'user') RETURNING id AS site_u5 \gset
SELECT * FROM t_site_limes('only_inside') \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-119 the Zone''s arrival still waits: nothing is carried into a kind before a curator reads it',
  (SELECT state || '/' || coalesce(admitted_through::text, 'none') FROM memberships WHERE place_id = :site_zone AND kind_id = 5), 'waiting/none');
SELECT t_arrive(:site_zone_rec, 'accepted');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-120 the Archäologische Zone Köln is offered in Archaeology through the Praetorium, seen only inside it, whatever the line says',
  (SELECT state || '/' || (admitted_through = :site_prae) || '/' || (offered_days @> today_day()) FROM memberships WHERE place_id = :site_zone AND kind_id = 5)
  || '/' || (SELECT basis FROM lies_within WHERE inner_id = :site_prae AND outer_id = :site_zone),
  'admitted/true/true/only_inside');
INSERT INTO visits (user_id, place_id) VALUES (:site_u5, :site_zone);
SELECT expect('settle-121 a tick on the Zone visits the Praetorium inside it: the Lower German Limes reads 1 of 2, and the tick counts in World Heritage and Archaeology',
  (SELECT k || ' of ' || n FROM whole_progress(:site_u5, :site_lgl)) || '/' || (SELECT string_agg(kind_id || ':' || places, ',' ORDER BY kind_id) FROM kind_visits(:site_u5)),
  '1 of 2/1:1,5:1');
SELECT expect_error('settle-122 a within statement takes no other role',
  format('SELECT t_say(%s, %L, %L, skey => %L, rl => %L)', :site_prae_cur, 'within', :site_zone, 'zone-2', 'component'), '23514');
ROLLBACK;
-- a statement naming a place folded since names the survivor: a second place made for the Zone, which the Praetorium's
-- statement names, is folded into the Zone, and the carry still admits the Zone
BEGIN;
SELECT * FROM t_site_limes('only_inside') \gset
SELECT t_place() AS site_zone_dup \gset
SELECT t_say(t_cur(:site_zone_dup), 'name', 'Archäologische Zone Köln (a second place, fixture)');
SELECT t_say(:site_prae_cur, 'within', :site_zone_dup::text, skey => 'zone', rl => 'only_inside');
SELECT t_arrive(:site_zone_rec, 'accepted');
SELECT settle_now(), t_open_due() >= 0;
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', :site_zone, :site_zone_dup, 'curator', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS site_zone_q \gset
WITH m AS (UPDATE identifiers SET place_id = :site_zone WHERE place_id = :site_zone_dup RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) SELECT id, :site_zone_dup, :site_zone, 'merge', :site_zone_q, 1 FROM m;
UPDATE places SET merged_into_id = :site_zone WHERE id = :site_zone_dup;
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-123 a within naming a place folded since reads the survivor: the Zone is still carried into Archaeology through the Praetorium',
  (SELECT state || '/' || (admitted_through = :site_prae) FROM memberships WHERE place_id = :site_zone AND kind_id = 5)
  || '/' || (SELECT basis FROM lies_within WHERE inner_id = :site_prae AND outer_id = :site_zone), 'admitted/true/only_inside');
ROLLBACK;
BEGIN;
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000994006', 'traveller Visitor 6 (fixture)', 'user') RETURNING id AS site_u6 \gset
SELECT * FROM t_site_limes(NULL) \gset
SELECT t_arrive(:site_zone_rec, 'accepted');
SELECT settle_now(), t_open_due() >= 0;
INSERT INTO visits (user_id, place_id) VALUES (:site_u6, :site_zone);
SELECT expect('settle-124 a Praetorium stated within the Zone but visitable on its own carries nothing: the Zone stays refused, so no place a reader sees holds the Praetorium, and a tick there is no visit to it',
  (SELECT state || '/' || coalesce(admitted_through::text, 'none') || '/' || (offered_days @> today_day()) FROM memberships WHERE place_id = :site_zone AND kind_id = 5)
  || '/' || coalesce((SELECT basis FROM lies_within WHERE inner_id = :site_prae AND outer_id = :site_zone), 'none')
  || '/' || (SELECT k || ' of ' || n FROM whole_progress(:site_u6, :site_lgl)),
  'refused/none/false/none/0 of 2');
ROLLBACK;
BEGIN;
SELECT * FROM t_site_limes('only_inside') \gset
SELECT t_say(t_cur(:site_zone), 'admission', 'refused', 5, rsn => 'not-worth-a-visit');
SELECT t_arrive(:site_zone_rec, 'accepted');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-125 a curator''s refusal of the Zone in Archaeology holds against the carry',
  (SELECT state || '/' || coalesce(admitted_through::text, 'none') || '/' || (offered_days @> today_day()) FROM memberships WHERE place_id = :site_zone AND kind_id = 5),
  'refused/none/false');
ROLLBACK;
BEGIN;
SELECT * FROM t_site_limes('only_inside') \gset
SELECT t_arrive(:site_zone_rec, 'accepted');
SELECT settle_now(), t_open_due() >= 0;
SELECT state AS site_zone_before FROM memberships WHERE place_id = :site_zone AND kind_id = 5 \gset
-- were UNESCO to stop listing the Limes (fixture): its record goes missing, and nothing else is written
UPDATE records SET missing_since = '2025-06-30 10:00+00' WHERE id = :site_lgl_rec;
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-126 the Limes off the list takes the Zone out of Archaeology in the same settle: the carry follows the site''s offer',
  :'site_zone_before' || '/' || offered(:site_lgl, 1, today_day())
  || '/' || (SELECT state || '/' || coalesce(admitted_through::text, 'none') || '/' || (offered_days @> today_day()) FROM memberships WHERE place_id = :site_zone AND kind_id = 5),
  'admitted/false/refused/none/false');
ROLLBACK;
DROP FUNCTION t_site_limes(text);
