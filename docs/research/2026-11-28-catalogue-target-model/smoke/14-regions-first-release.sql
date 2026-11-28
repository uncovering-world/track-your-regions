-- smoke/14-regions-first-release.sql: The substrate, the canon, its points of view and the views (model.sql § 5 and §
-- 13), the first release: its fixture, the provisional mirror, the yearly releases before it, the cases under it, the
-- views over it and the visits counted under it.
-- It publishes the canon's first release, which withdraws the provider's mirror; every file after it runs under the
-- canon's releases. Its cases that run under the provider's mirror are in smoke/04-regions.sql.
-- It holds ADR-0122, ADR-0224; the canon's D040, D041, D043, D045, D049, D066, D072, D073, D074, R046, R049, R055.
-- Cases regions-070 to regions-161, regions-976.
-- It needs from earlier files:
--   smoke/01-base.sql: the variables :scania, :wv
--   smoke/04-regions.sql: the variable :reef
-- and smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- Publishing the first canon release withdraws the mirror every file before this one reads.

-- a special place of the canon release: a record of the Canon source in Border curiosities (kind 10)
CREATE OR REPLACE FUNCTION c_special(ext text, nm text, outl geometry, p_place int DEFAULT NULL) RETURNS int LANGUAGE plpgsql AS $$
DECLARE p int; rec int;
BEGIN
  p := coalesce(p_place, t_place());
  rec := t_record(14, ext, p);
  PERFORM t_say(rec, 'name', nm);
  PERFORM t_say(rec, 'outline', ST_AsText(outl));
  PERFORM t_say(rec, 'admission', 'admitted', 10);
  RETURN p;
END $$;
-- a canon region in a release, created on first sight; a parent makes it Stage 2
CREATE OR REPLACE FUNCTION c_in(rel int, ext text, parent text DEFAULT NULL, nm text DEFAULT NULL) RETURNS int LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO canon_regions (external_id) VALUES (ext) ON CONFLICT (external_id) DO NOTHING; -- a name is a release's
  IF parent IS NOT NULL THEN
    INSERT INTO canon_regions (external_id) VALUES (parent) ON CONFLICT (external_id) DO NOTHING;
    INSERT INTO canon_region_releases (region_id, release_id, stage, name, access, access_evidence) VALUES (crid(parent), rel, 1, parent, 'ordinary', 'unverified') ON CONFLICT DO NOTHING;
  END IF;
  INSERT INTO canon_region_releases (region_id, release_id, stage, parent_region_id, name, access, access_evidence)
  VALUES (crid(ext), rel, CASE WHEN parent IS NULL THEN 1 ELSE 2 END, crid(parent), coalesce(nm, ext), 'ordinary', 'unverified') ON CONFLICT DO NOTHING;
  RETURN crid(ext);
END $$;
-- a region's include rules by unit id, the region made on first sight (a parent makes it Stage 2)
CREATE OR REPLACE FUNCTION c_units(rel int, ext text, units int[], parent text DEFAULT NULL, nm text DEFAULT NULL) RETURNS void LANGUAGE sql AS $$
  SELECT c_in(rel, ext, parent, nm);
  INSERT INTO canon_rules (release_id, region_id, division_id, role) SELECT rel, crid(ext), u, 'include' FROM unnest(units) u $$;
-- '+KEY' includes a unit of the land provider, '-KEY' excludes one
CREATE OR REPLACE FUNCTION c_rules(rel int, ext text, spec text, parent text DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE n int;
BEGIN
  PERFORM c_in(rel, ext, parent);
  INSERT INTO canon_rules (release_id, region_id, division_id, role) -- no precedence; the deepest include holds
  SELECT rel, crid(ext), d.id, CASE left(t, 1) WHEN '+' THEN 'include' ELSE 'exclude' END
    FROM unnest(string_to_array(spec, ' ')) t JOIN administrative_divisions d ON d.provider_id = 1 AND d.provider_key = substr(t, 2);
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> cardinality(string_to_array(spec, ' ')) THEN RAISE EXCEPTION 'fixture: % names a unit that is not there', spec; END IF;
END $$;
-- an own geometry's rule, with the regions it takes from (each a region of the release, its donors) and where the
-- release sends a donor's remnants ('AM>AZ', D072)
CREATE OR REPLACE FUNCTION c_own(rel int, ext text, og text, clip text[], holder geometry DEFAULT NULL, remnants text DEFAULT NULL, parent text DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE ru int;
BEGIN
  PERFORM c_in(rel, ext, parent);
  INSERT INTO canon_rules (release_id, region_id, own_geometry_id, role, holder_point)
  SELECT rel, crid(ext), g.id, 'include', holder FROM own_geometries g WHERE g.ref = og RETURNING id INTO ru;
  INSERT INTO canon_rule_donors (rule_id, release_id, donor_region_id, remnants_region_id)
  SELECT ru, rel, crid(c), CASE WHEN split_part(remnants, '>', 1) = c THEN crid(split_part(remnants, '>', 2)) END FROM unnest(clip) c;
END $$;
-- a part the canon's D073 pass cut off a donor, as its cut_off_D073.csv lists it: a point on it, its receiver (the
-- donor itself where it is kept, as wider than a rim), its area as the canon measures it (given here in square degrees,
-- written in km² at the point's latitude to four figures) and its inscribed radius
CREATE OR REPLACE FUNCTION c_piece(rel int, donor text, receiver text, lon float, lat float, deg2 float, radius int DEFAULT NULL) RETURNS void LANGUAGE sql AS $$
  INSERT INTO canon_cut_pieces (release_id, donor_region_id, receiver_region_id, at, area_km2, radius_m, outcome)
  SELECT rel, crid(donor), crid(receiver), ST_SetSRID(ST_MakePoint(lon, lat), 4326), round(k::numeric, 3 - floor(log(k::numeric))::int)::float,
         coalesce(radius, CASE WHEN donor = receiver THEN 2500 ELSE 1000 END), CASE WHEN donor = receiver THEN 'kept: wider than a rim' ELSE 'moved' END
    FROM (SELECT deg2 * 111.32 ^ 2 * cos(radians(lat)) AS k) x $$;
-- a release's rules copied into another, each own geometry with its donors, and the pieces it lists, but for the
-- regions skipped
CREATE OR REPLACE FUNCTION c_copy_rules(src int, dst int, skip int[] DEFAULT '{}') RETURNS int LANGUAGE plpgsql AS $$
DECLARE r record; nr int; n int := 0;
BEGIN
  FOR r IN SELECT * FROM canon_rules WHERE release_id = src AND NOT region_id = ANY (skip) ORDER BY id LOOP
    INSERT INTO canon_rules (release_id, region_id, division_id, own_geometry_id, role, holder_point)
    VALUES (dst, r.region_id, r.division_id, r.own_geometry_id, r.role, r.holder_point) RETURNING id INTO nr;
    INSERT INTO canon_rule_donors (rule_id, release_id, donor_region_id, remnants_region_id)
    SELECT nr, dst, d.donor_region_id, d.remnants_region_id FROM canon_rule_donors d WHERE d.rule_id = r.id;
    n := n + 1;
  END LOOP;
  INSERT INTO canon_cut_pieces (release_id, donor_region_id, receiver_region_id, at, area_km2, radius_m, outcome)
  SELECT dst, p.donor_region_id, p.receiver_region_id, p.at, p.area_km2, p.radius_m, p.outcome FROM canon_cut_pieces p
   WHERE p.release_id = src AND NOT p.donor_region_id = ANY (skip) AND NOT p.receiver_region_id = ANY (skip) ORDER BY p.id;
  RETURN n;
END $$;
-- a release imported again, as it stands, under another label (and situation date, when given): its editions, regions,
-- rules and attributions
CREATE OR REPLACE FUNCTION c_copy_release(src int, dst int, lbl text, sit date DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO canon_releases (id, label, kind, situation_on, manifest_sha256, own_pov_id)
  SELECT dst, lbl, kind, coalesce(sit, situation_on), manifest_sha256, own_pov_id FROM canon_releases WHERE id = src;
  INSERT INTO canon_release_editions (release_id, provider_id, pin, left_out)
  SELECT dst, provider_id, pin, left_out FROM canon_release_editions WHERE release_id = src;
  INSERT INTO canon_region_releases (region_id, release_id, stage, parent_region_id, name, formal_name, wikidata_id, basis, evidence, open, access,
                                     access_evidence, lessee_id, lease_until, stated_area_km2, rule_ids, unsettled_since,
                                     unsettled_holder_id, quiet_years, fighting, rule_lapsed)
  SELECT region_id, dst, stage, parent_region_id, name, formal_name, wikidata_id, basis, evidence, open, access, access_evidence,
         lessee_id, lease_until, stated_area_km2, rule_ids, unsettled_since, unsettled_holder_id, quiet_years, fighting, rule_lapsed
    FROM canon_region_releases WHERE release_id = src;
  PERFORM c_copy_rules(src, dst);
  INSERT INTO attributions (release_id, pov_id, region_id, country_id, no_country_basis)
  SELECT dst, pov_id, region_id, country_id, no_country_basis FROM attributions WHERE release_id = src;
END $$;
CREATE OR REPLACE FUNCTION c_attr(rel int, p text, ext text, ckey text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO attributions (release_id, pov_id, region_id, country_id, no_country_basis)
  VALUES (rel, pov(p), crid(ext), CASE WHEN ckey LIKE 'no:%' THEN NULL ELSE ccid(ckey) END,
          CASE WHEN ckey LIKE 'no:%' THEN substr(ckey, 4) END) $$;
-- a place's canon leaves in a release: its ground where it has some, else what names it
CREATE OR REPLACE FUNCTION c_rg(p int, rel int) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT string_agg(DISTINCT cr.external_id, ',' ORDER BY cr.external_id) FROM place_canon pc JOIN canon_regions cr ON cr.id = pc.region_id
   WHERE pc.place_id = p AND pc.release_id = rel
     AND (pc.by_ground OR NOT EXISTS (SELECT 1 FROM place_canon g WHERE g.place_id = p AND g.release_id = rel AND g.by_ground)) $$;
CREATE OR REPLACE FUNCTION c_rgc(p int, rel int) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT string_agg(DISTINCT cr.external_id || ':' || pc.cause, ',' ORDER BY cr.external_id || ':' || pc.cause) FROM place_canon pc JOIN canon_regions cr ON cr.id = pc.region_id
   WHERE pc.place_id = p AND pc.release_id = rel $$;
-- a place's countries on a day (today by default) under a point of view (the default one by default); a stated
-- reason for none reads as that reason
CREATE OR REPLACE FUNCTION c_cty(p int, pv text DEFAULT NULL, dy text DEFAULT NULL) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT string_agg(DISTINCT coalesce(c.key, x.no_country_basis), ',' ORDER BY coalesce(c.key, x.no_country_basis))
    FROM place_countries(ARRAY[p], coalesce(pov(pv), neutral_pov()), CASE WHEN dy IS NOT NULL THEN int4range(d(dy), d(dy) + 1) END) x
    LEFT JOIN countries c ON c.id = x.country_id $$;
CREATE OR REPLACE FUNCTION c_user(nm text) RETURNS int LANGUAGE sql AS $$
  INSERT INTO users (uuid, display_name, role) VALUES (md5('canon ' || nm)::uuid, nm, 'user') RETURNING id $$;
-- a place visit, with the trips' dates (EDTF)
CREATE OR REPLACE FUNCTION c_visit(u int, p int, VARIADIC dates text[] DEFAULT '{}') RETURNS int LANGUAGE plpgsql AS $$
DECLARE v int; t text;
BEGIN
  INSERT INTO visits (user_id, place_id) VALUES (u, p) RETURNING id INTO v;
  FOREACH t IN ARRAY dates LOOP INSERT INTO visit_trips (visit_id, trip_date) VALUES (v, t); END LOOP;
  RETURN v;
END $$;
-- each trip's countries, in trip order: what the visit's day says
CREATE OR REPLACE FUNCTION c_trips(v int, pv text DEFAULT NULL) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT string_agg(t.trip_date || ':' || coalesce((SELECT string_agg(DISTINCT coalesce(c.key, x.no_country_basis), ',')
                                                     FROM place_countries(ARRAY[vv.place_id], coalesce(pov(pv), neutral_pov()), t.days) x
                                                     LEFT JOIN countries c ON c.id = x.country_id), '-'), ' ' ORDER BY t.trip_date)
    FROM visit_trips t JOIN visits vv ON vv.id = t.visit_id WHERE t.visit_id = v $$;
CREATE OR REPLACE FUNCTION c_ground(u int, rel int) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT string_agg(DISTINCT coalesce(cr.external_id, '-') || ':' || g.state, ',' ORDER BY coalesce(cr.external_id, '-') || ':' || g.state)
    FROM t_ground_in(u, rel::smallint) g LEFT JOIN canon_regions cr ON cr.id = g.region_id $$;
-- a view region's countries under a point of view: the countries of the canon leaves it holds, wholly or in part
CREATE OR REPLACE FUNCTION c_gcty(region int, pv text DEFAULT NULL) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT string_agg(DISTINCT coalesce(c.key, x.no_country_basis), ',' ORDER BY coalesce(c.key, x.no_country_basis))
    FROM region_canon rc JOIN regions vg ON vg.id = rc.region_id JOIN world_views vw ON vw.id = vg.world_view_id CROSS JOIN LATERAL region_countries(vw.derived_release_id, rc.canon_region_id, coalesce(pov(pv), neutral_pov())) x
    LEFT JOIN countries c ON c.id = x.country_id
   WHERE rc.region_id = region $$;
CREATE OR REPLACE FUNCTION c_rprog(u int, region int) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT k || ' of ' || n FROM view_paint(u, (SELECT g.world_view_id FROM regions g WHERE g.id = region), NULL, region) $$;

-- ---------------------------------------------------------------- C fixture
-- Points of view: each party's, as Natural Earth's POV files or the register's sourced claims give it; Artsakh's
-- ended with it
INSERT INTO points_of_view (key, kind, party_country_id, source, valid_from, valid_until)
SELECT k, 'party', ccid(c), s, vf, vu FROM (VALUES
  ('UA', 'UA', 'Natural Earth POV', NULL::text, NULL::text), ('RU', 'RU', 'Natural Earth POV', NULL, NULL), ('RS', 'RS', 'register claims', NULL, NULL),
  ('MA', 'MA', 'Natural Earth POV', NULL, NULL), ('CN', 'CN', 'Natural Earth POV', NULL, NULL), ('CY', 'CY', 'Natural Earth POV', NULL, NULL),
  ('x-northern-cyprus', 'x-northern-cyprus', 'register claims', '1983-11-15', NULL),
  ('IN', 'IN', 'Natural Earth POV', NULL, NULL), ('PK', 'PK', 'Natural Earth POV', NULL, NULL), ('AZ', 'AZ', 'register claims', NULL, NULL),
  ('AM', 'AM', 'Natural Earth POV', NULL, NULL), ('x-artsakh', 'x-artsakh', 'register claims', '1991-09-02', '2023-12-31'),
  ('EG', 'EG', 'Natural Earth POV', NULL, NULL), ('SD', 'SD', 'register claims', NULL, NULL), ('AR', 'AR', 'Natural Earth POV', NULL, NULL)) t(k, c, s, vf, vu);
-- the release's own geometries (fixture shapes; the release ships them as files with their sources), each islet with
-- its land, which is the whole islet (the release's geometry/land/<file>, D074 (4))
INSERT INTO own_geometries (key, sha256, shape, geom, whose_line, land)
SELECT k, s, sh, g, w, CASE WHEN k IN ('penon-de-alhucemas', 'rockall', 'islet-on-kinmen') THEN g END FROM (VALUES
  ('western-sahara-moroccan-controlled', 'v1', 'area', ST_MakeEnvelope(-17, 21, -12, 27.7, 4326), 'the Berm, as the holder states it'),
  ('siachen-agpl', 'v1', 'line', ST_GeomFromText('LINESTRING(77.0 34.95, 77.0 35.0, 76.94 35.39, 76.77 35.6, 76.77 37.2)', 4326), 'OpenStreetMap, the Actual Ground Position Line (D066)'),
  ('bir-tawil', 'v1', 'area', ST_MakeEnvelope(33.2, 21.7, 34.1, 22.0, 4326), 'the 1899 and 1902 lines'),
  ('baikonur', 'v1', 'area', ST_MakeEnvelope(63.0, 45.5, 64.5, 46.4, 4326), 'the lease''s plot No. 1'),
  ('baikonur', 'v2', 'area', ST_MakeEnvelope(63.0, 45.4, 64.6, 46.4, 4326), 'the lease''s plot No. 1, redrawn'),
  ('hans-island-2022', 'v1', 'line', ST_GeomFromText('LINESTRING(-66.46 80.80, -66.46 80.85)', 4326), 'the treaty of 14 June 2022 (side illustrative)'),
  ('cyprus-buffer-zone', 'v1', 'area', ST_Union(ST_Union(ST_MakeEnvelope(32.2, 35.1750, 33.6, 35.1757, 4326), ST_MakeEnvelope(33.59, 35.0, 33.6, 35.1757, 4326)), ST_MakeEnvelope(33.6, 35.0, 34.7, 35.08, 4326)), 'UNFICYP, the ceasefire lines of 1974'),
  ('artsvashen', 'v1', 'area', ST_MakeEnvelope(45.43, 40.58, 45.53, 40.64, 4326), 'US Department of State (D062 rank 2)'),
  ('penon-de-alhucemas', 'v1', 'area', ST_MakeEnvelope(-3.8905, 35.2125, -3.8875, 35.2145, 4326), 'OpenStreetMap'),
  ('rockall', 'v1', 'area', ST_MakeEnvelope(-13.689, 57.595, -13.686, 57.597, 4326), 'OpenStreetMap'),
  -- the fixture's plazas de soberanía, which its membership does not cut out of Ceuta and Melilla: their land goes
  -- with the holder, Spain's main region (D045)
  ('penon-de-velez-de-la-gomera', 'v1', 'area', ST_MakeEnvelope(-4.3010, 35.1712, -4.2975, 35.1735, 4326), 'OpenStreetMap'),
  ('islas-chafarinas', 'v1', 'area', ST_MakeEnvelope(-2.4420, 35.1740, -2.4180, 35.1880, 4326), 'OpenStreetMap'),
  ('islet-on-kinmen', 'v1', 'area', ST_MakeEnvelope(118.2, 24.35, 118.3, 24.45, 4326), 'a probe: an empty clip_to over held land')) t(k, s, sh, g, w);
-- the places the cases name, as Wikidata states them; the dishes have no ground
BEGIN;
SELECT t_wd_place(NULL, 'Simferopol', 34.10, 44.95) AS c_simf, t_wd_place(NULL, 'Prizren', 20.74, 42.21) AS c_prizren,
       t_wd_place(NULL, 'Laayoune', -13.2, 27.15) AS c_laayoune, t_wd_place(NULL, 'Tifariti', -10.5670, 26.1580) AS c_tifariti,
       t_wd_place(NULL, 'Taipei', 121.5625, 25.0375) AS c_taipei, t_wd_place(NULL, 'Kinmen', 118.32, 24.44) AS c_kinmen,
       t_wd_place(NULL, 'Kyrenia', 33.32, 35.34) AS c_kyrenia, t_wd_place(NULL, 'Siachen Base Camp', 77.2014, 35.1986) AS c_siachen_bc,
       t_wd_place(NULL, 'Gilgit', 74.3083, 35.9208) AS c_gilgit, t_wd_place(NULL, 'Hong Kong, Central', 114.16, 22.28) AS c_hk,
       t_wd_place(NULL, 'Stepanakert', 46.75, 39.82) AS c_stepanakert, t_wd_place(NULL, 'Lviv', 24.03, 49.84) AS c_lviv,
       t_wd_place(NULL, 'Saint-Denis', 55.45, -20.88) AS c_stdenis, t_wd_place(NULL, 'Esperanza Base', -56.99, -63.40) AS c_esperanza,
       t_wd_place(NULL, 'Bir Tawil', 33.7478, 21.8692) AS c_birtawil, t_wd_place(NULL, 'Baikonur', 63.31, 45.62) AS c_baikonur,
       t_wd_place(NULL, 'Saran tracking station IP-9', 72.95, 49.75) AS c_saran, t_wd_place(NULL, 'Madrid', -3.70, 40.42) AS c_madrid,
       t_wd_place(NULL, 'A chapel on the Iranian bank of the Aras', 45.5, 38.977, '{AZ}', NULL) AS c_aras,
       t_wd_place(NULL, 'Empoli', 10.95, 43.72) AS c_empoli, t_wd_place(NULL, 'Kazan', 49.1, 55.8) AS c_kazan,
       t_wd_place(NULL, 'Tyumen', 65.5333, 57.1500) AS c_tyumen, t_wd_place(NULL, 'Tabriz', 46.3000, 38.0667, '{IR}', NULL) AS c_tabriz,
       t_wd_place(NULL, 'Ceuta', -5.32, 35.89) AS c_ceuta, t_wd_place(NULL, 'Leh', 77.58, 34.16) AS c_leh,
       t_wd_place(NULL, 'Novi Sad', 19.85, 45.25) AS c_novisad, t_wd_place(NULL, 'Belgrade', 20.46, 44.82) AS c_belgrade,
       t_wd_place(NULL, 'Pristina', 21.16, 42.66) AS c_pristina, t_wd_place(NULL, 'Tetovo', 20.97, 42.01) AS c_tetovo,
       t_wd_place(NULL, 'Pyla, a village inside the buffer zone', 33.6925, 35.0139) AS c_pyla,
       t_wd_place(NULL, 'a pin on the strip GADM gives Cyprus north of the buffer zone', 34.1, 35.09) AS c_strip,
       t_wd_place(NULL, 'Episkopi Cantonment (Akrotiri)', 32.8375, 34.6760) AS c_episkopi,
       t_wd_place(NULL, 'Neft Daşları (Oil Rocks)', 50.8583, 40.2361, '{AZ}', NULL) AS c_oilrocks,
       t_wd_place(NULL, 'Peñón de Alhucemas', -3.889, 35.2135, '{ES}', NULL) AS c_penon, t_wd_place(NULL, 'Rockall', -13.6875, 57.596, '{GB}', NULL) AS c_rockall,
       t_wd_place(NULL, 'a pin on what is left of GADM''s Artsvashen outside the outline', 45.41, 40.63) AS c_artsvashen,
       t_wd_place(NULL, 'Dakar', -17.45, 14.69) AS c_dakar,
       t_wd_place(NULL, 'the Venetian Walls of Nicosia (across the Green Line)', NULL, NULL, '{}', ST_MakeEnvelope(33.353, 35.166, 33.3745, 35.1803, 4326)) AS c_nicosia,
       t_wd_place(NULL, 'Victoria Falls (Mosi-oa-Tunya)', 25.857, -17.924, '{ZM,ZW}', ST_MakeEnvelope(25.83, -17.95, 25.88, -17.90, 4326)) AS c_vicfalls,
       t_wd_place(NULL, 'a pin in Kinmen, under an islet a probe gives China', 118.25, 24.40) AS c_kinmen_islet \gset
SELECT c_special('place/siachen', 'Siachen Glacier', ST_MakeEnvelope(76.98, 35.2, 77.25, 35.7, 4326)) AS c_sp_siachen,
       c_special('place/baikonur-saran-ip9', 'Baikonur lease: tracking station IP-9 at Saran', ST_MakeEnvelope(72.9, 49.7, 73.0, 49.8, 4326)) AS c_sp_saran,
       -- Hans Island is a marker of the release (R046), no special place: an island Wikidata brings, of no kind 10
       t_wd_place(NULL, 'Hans Island (Tartupaluk)', -66.458, 80.826, '{}', ST_MakeEnvelope(-66.48, 80.82, -66.44, 80.835, 4326)) AS c_sp_hans \gset
-- the canon's special places of the plazas de soberanía (special_places.csv: paper_claim, no resident civilians); the
-- Peñón de Alhucemas is the place a register already brought, the Canon source's record joins it
SELECT c_special('place/penon-de-alhucemas', 'Peñón de Alhucemas and islets', ST_MakeEnvelope(-3.8905, 35.2125, -3.8875, 35.2145, 4326), :c_penon) AS c_sp_penon,
       c_special('place/penon-de-velez-de-la-gomera', 'Peñón de Vélez de la Gomera', ST_MakeEnvelope(-4.3010, 35.1712, -4.2975, 35.1735, 4326)) AS c_sp_velez,
       c_special('place/islas-chafarinas', 'Chafarinas Islands', ST_MakeEnvelope(-2.4420, 35.1740, -2.4180, 35.1880, 4326)) AS c_sp_chafarinas \gset
SELECT t_say(t_record(14, 'place/penon-de-velez-de-la-gomera'), 'location', pt(-4.299722, 35.172222)),
       t_say(t_record(14, 'place/islas-chafarinas'), 'location', pt(-2.430399, 35.176525));
COMMIT;
-- three dishes, placed by a curator under the release on screen, and one that names its country
BEGIN;
SELECT t_place() AS c_thieb, t_place() AS c_besh, t_place() AS c_zhing \gset
SELECT t_say(t_cur(:c_thieb), 'name', 'Thieboudienne'), t_say(t_cur(:c_besh), 'name', 'Beshbarmak'), t_say(t_cur(:c_zhing), 'name', 'Zhingyalov hats');
COMMIT;
SELECT c_user('canon traveller 0 (no visits)') AS cu0, c_user('canon traveller 1') AS cu1, c_user('canon traveller 2') AS cu2,
       c_user('canon traveller 3') AS cu3, c_user('canon traveller 4') AS cu4, c_user('canon traveller 5') AS cu5,
       c_user('canon traveller 6') AS cu6, c_user('canon traveller 7') AS cu7, c_user('canon traveller 8') AS cu8,
       c_user('canon traveller 9') AS cu9, c_user('canon traveller 10') AS cu10, c_user('canon traveller 11') AS cu11,
       c_user('canon traveller 12') AS cu12, c_user('canon traveller 13') AS cu13, c_user('canon traveller 14') AS cu14 \gset

-- ---------------------------------------------------------------- until the first release: the GADM mirror
SELECT expect('regions-070 mirror: Simferopol is in a leaf of GADM''s level 1, Crimea reads UA as GADM draws it', c_rg(:c_simf, 1) || '/' || c_cty(:c_simf), 'mirror:UKR.4_1/UA');
SELECT expect('regions-071 mirror: Z01 is not a country; the loader reads it as India (Leh)', c_cty(:c_leh), 'IN');
SELECT expect('regions-072 mirror: GADM draws the Siachen Glacier in Z06, read as Pakistan (D066)', c_cty(:c_siachen_bc), 'PK');
SELECT expect('regions-073 mirror: Hong Kong reads CN, as GADM files it; Kyrenia reads GADM''s own top unit ZNC',
  c_cty(:c_hk) || '/' || c_cty(:c_kyrenia), 'CN/x-northern-cyprus');
SELECT expect('regions-074 mirror: the special places lie where GADM draws them: Hans Island all Greenland''s, the Siachen Glacier in Z06',
  c_rg(:c_sp_hans, 1) || '/' || c_rg(:c_sp_siachen, 1), 'mirror:GRL.x/mirror:Z06.6_1');
-- the mirror counts GADM's level 1, the Administrative view's depth, never the deepest leaves
SELECT expect('regions-075 mirror: Italy is Rome and Toscana, "0 of 2", never k of its provinces',
  (SELECT string_agg(crr.name, ',' ORDER BY crr.name) FROM country_leaves(ccid('IT'), 1::smallint, pov('gadm')) l
     JOIN canon_region_releases crr ON crr.region_id = l.region_id AND crr.release_id = 1) || '/' || t_progress(:cu0, 'IT'), 'Rome,Toscana/0 of 2');
-- GADM's Caspian is a unit of the land provider the mirror leaves out, as data; Oil Rocks touch it and fall through to
-- the leaves within reach (none: 36 km off Absheron), then to the country Wikidata names to that country's nearest
-- leaf, the mirror's mainland Azerbaijan, not its whole Stage 1 region; and asked as ground beyond reach, as a wrong
-- coordinate would be
SELECT expect('regions-076 mirror: the Caspian is left out, no problem is raised, and Oil Rocks are Azerbaijan''s by the country Wikidata names, asked as ground beyond reach',
  (SELECT count(*) FROM canon_regions WHERE external_id = 'mirror:XCA') || '/' || coalesce((SELECT string_agg(problem, ';') FROM release_problems(1::smallint)), 'none')
  || '/' || c_rgc(:c_oilrocks, 1) || '/' || (SELECT string_agg(ask || ' ' || reason, ',') FROM placement_asks WHERE place_id = :c_oilrocks AND release_id = 1),
  '0/none/mirror:AZE.x-main:nearest/unplaced beyond_reach');

-- ---------------------------------------------------------------- release 2022: Stage 1
INSERT INTO canon_releases (id, label, kind, situation_on, published_on, manifest_sha256, own_pov_id)
VALUES (22, '2022', 'release', '2022-12-31', '2023-03-01', 'fixture', pov('canon'));
INSERT INTO canon_release_editions (release_id, provider_id, pin, left_out) VALUES (22, 1, md5('4.1'), '{XCA}'); -- cut from GADM 4.1 alone
CREATE TEMP TABLE c_common (ext text, spec text);
INSERT INTO c_common VALUES
  -- the fixture's other ground, each top unit a region of its country
  ('DK', '+DNK'), ('SE', '+SWE'), ('GB', '+GBR'), ('US', '+USA'), ('IE', '+IRL'), ('NO', '+NOR'), ('FI', '+FIN'), ('EE', '+EST'),
  ('MD', '+MDA'), ('GM', '+GMB'), ('EG', '+EGY'), ('AU', '+AUS'), ('area/rest-of-the-fixture-world', '+ZZZ'),
  -- the fixture's membership: Crimea from Ukraine's two units, the plazas' cities each one unit
  ('UA', '+UKR -UKR.4_1 -UKR.20_1'), ('area/crimea', '+UKR.4_1 +UKR.20_1'), ('RU', '+RUS'), ('RS', '+SRB'), ('area/kosovo', '+XKO'),
  ('AL', '+ALB'), ('MK', '+MKD'), ('MA', '+MAR'), ('EH', '+ESH'), ('area/ceuta', '+ESP.7.1_1'), ('area/melilla', '+ESP.7.2_1'),
  ('CN', '+CHN -CHN.HKG'), ('HK', '+CHN.HKG'), ('TW', '+TWN -TWN.1_1'), ('area/kinmen-matsu', '+TWN.1_1'), ('CY', '+CYP'),
  ('area/northern-cyprus', '+ZNC'), ('area/akrotiri-dhekelia', '+XAD'), ('IN', '+IND'), ('area/indian-jammu-kashmir-ladakh', '+Z01'),
  ('PK', '+PAK'), ('area/gilgit-baltistan', '+Z06'), ('rule/az-nakhchivan', '+AZE.7_1'), ('AM', '+ARM'), ('IR', '+IRN'),
  ('RE', '+REU'), ('FR', '+FRA'), ('AQ', '+ATA'), ('SD', '+SDN'), ('KZ', '+KAZ'), ('GL', '+GRL'), ('CA', '+CAN'), ('ZM', '+ZMB'), ('ZW', '+ZWE'),
  ('AT', '+AUT'), ('SK', '+SVK'), ('PL', '+POL'), ('BY', '+BLR');
SELECT count(c_rules(22, ext, spec)) FROM c_common;
SELECT c_rules(22, 'ES', '+ESP -ESP.7.1_1 -ESP.7.2_1'), c_rules(22, 'IT', '+ITA'), c_rules(22, 'SN', '+SEN'),
       c_rules(22, 'AZ', '+AZE -AZE.7_1 -AZE.x-artsakh'), c_rules(22, 'area/artsakh', '+AZE.x-artsakh');
-- own geometries: an area cuts the bricks of the regions it takes from (its donors); a line splits them, the holder's
-- side to the region; an area with no donors takes from no one and adds only land no unit holds
SELECT c_own(22, 'area/western-sahara-moroccan-controlled', 'western-sahara-moroccan-controlled@v1', '{EH}'),
       c_own(22, 'area/indian-jammu-kashmir-ladakh', 'siachen-agpl@v1', '{area/gilgit-baltistan}', ST_SetSRID(ST_MakePoint(77.3, 35.8), 4326)),
       c_own(22, 'area/bir-tawil', 'bir-tawil@v1', '{EG,SD}'), c_own(22, 'area/baikonur', 'baikonur@v1', '{KZ}'),
       c_own(22, 'CA', 'hans-island-2022@v1', '{GL}', ST_SetSRID(ST_MakePoint(-66.47, 80.828), 4326)),
       c_own(22, 'area/cyprus-buffer-zone', 'cyprus-buffer-zone@v1', '{CY,area/northern-cyprus}'),
       c_own(22, 'area/artsvashen', 'artsvashen@v1', '{AZ,AM}', NULL, 'AM>AZ'), -- the release's AM>AZ (D072); the pair names donor and receiver
       c_own(22, 'GB', 'rockall@v1', '{}'),
       -- the minor Spanish sovereign places are special places held by Spain's main region, administered by the central
       -- government and not by Ceuta or Melilla, and no regions of their own while only a garrison lives there (D041,
       -- D045)
       c_own(22, 'ES', 'penon-de-alhucemas@v1', '{}'), c_own(22, 'ES', 'penon-de-velez-de-la-gomera@v1', '{area/ceuta}'),
       c_own(22, 'ES', 'islas-chafarinas@v1', '{area/melilla}');
-- the release's attributions under its own point of view, as the canon ships them: one country per region for the
-- situation at the end of 2022, stated for the days the release speaks for and no period of its own (D049, R055), and
-- the reasons it gives for none
SELECT count(c_attr(22, 'canon', a, c)) FROM (VALUES
  ('DK','DK'), ('SE','SE'), ('GB','GB'), ('US','US'), ('IE','IE'), ('NO','NO'), ('FI','FI'), ('EE','EE'), ('MD','MD'), ('GM','GM'),
  ('EG','EG'), ('AU','AU'), ('area/rest-of-the-fixture-world','x-rest-of-world'), ('SN','SN'), ('IT','IT'),
  ('UA','UA'), ('area/crimea','RU'), ('RU','RU'), ('RS','RS'), ('area/kosovo','XK'),
  ('AL','AL'), ('MK','MK'), ('MA','MA'), ('EH','EH'), ('area/western-sahara-moroccan-controlled','MA'),
  ('ES','ES'), ('area/ceuta','ES'), ('area/melilla','ES'), ('CN','CN'), ('HK','HK'), ('TW','TW'), ('area/kinmen-matsu','TW'),
  ('CY','CY'), ('area/northern-cyprus','x-northern-cyprus'), ('area/akrotiri-dhekelia','GB'), ('area/cyprus-buffer-zone','no:own_regime'),
  ('IN','IN'), ('area/indian-jammu-kashmir-ladakh','IN'), ('PK','PK'), ('area/gilgit-baltistan','PK'), ('AZ','AZ'),
  ('area/artsakh','x-artsakh'), ('rule/az-nakhchivan','AZ'), ('AM','AM'), ('area/artsvashen','AZ'), ('IR','IR'),
  ('RE','RE'), ('FR','FR'), ('AQ','AQ'), ('SD','SD'), ('area/bir-tawil','no:unclaimed'),
  ('KZ','KZ'), ('area/baikonur','KZ'), ('GL','GL'), ('CA','CA'), ('ZM','ZM'), ('ZW','ZW'), ('AT','AT'), ('SK','SK'), ('PL','PL'), ('BY','BY')) t(a, c);
-- the parties' sourced claims, where they differ from the release's
SELECT count(c_attr(22, p, a, c)) FROM (VALUES
  ('UA','area/crimea','UA'), ('RS','area/kosovo','RS'), ('MA','EH','MA'), ('MA','area/ceuta','MA'), ('MA','area/melilla','MA'),
  ('CN','TW','CN'), ('CN','area/kinmen-matsu','CN'), ('CY','area/northern-cyprus','CY'), ('CY','area/akrotiri-dhekelia','CY'),
  ('IN','area/gilgit-baltistan','IN'), ('PK','area/indian-jammu-kashmir-ladakh','PK'), ('AZ','area/artsakh','AZ'), ('AM','area/artsvashen','AM'),
  ('EG','area/bir-tawil','SD'), ('SD','area/bir-tawil','EG')) t(p, a, c);
-- the piece the canon's D073 pass cut off, as its cut_off_D073.csv lists it: the strip GADM gives Cyprus north of the
-- buffer zone, east of the step in GADM's line, goes to the north (1.0 by 0.02 degrees)
SELECT c_piece(22, 'CY', 'area/northern-cyprus', 34.1, 35.09, 0.02);
-- the release's own words on a region, shown with it
UPDATE canon_region_releases SET basis = 'leased area, the lessor''s', evidence = 'secondary', lessee_id = ccid('RU'), lease_until = '2050'
 WHERE release_id = 22 AND region_id = crid('area/baikonur');
-- own areas that take from each other in a cycle are refused before anything is cut (a probe release)
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (97, 'cycle probe', 'release', '2031-12-31', pov('canon'));
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (97, 1, md5('4.1'));
SELECT c_rules(97, 'SD', '+SDN'), c_rules(97, 'EG', '+EGY');
-- a donor is a region of the release, so the probe's Halaib is one before Bir Tawil names it
SELECT c_in(97, 'area/halaib');
SELECT c_own(97, 'area/bir-tawil', 'bir-tawil@v1', '{EG,SD,area/halaib}'), c_own(97, 'area/halaib', 'baikonur@v1', '{area/bir-tawil}');
SELECT expect_error('regions-077 own areas whose clip_to take from each other in a cycle stop the derivation', 'SELECT derive_release(97::smallint)', '23514');
DELETE FROM canon_releases WHERE id = 97;
-- two holders and no exclude stop the import
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (99, 'bad', 'release', '2030-12-31', pov('canon'));
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (99, 1, md5('4.1'));
SELECT c_rules(99, 'UA', '+UKR'), c_rules(99, 'area/crimea', '+UKR.4_1');
SELECT expect_error('regions-078 two holders without an exclude stop the import', 'SELECT derive_release(99::smallint)', '23514');
DELETE FROM canon_releases WHERE id = 99;

-- an empty clip_to over land the release already holds takes nothing, and the release says so
SELECT c_own(22, 'CN', 'islet-on-kinmen@v1', '{}');
SELECT t_try('SELECT derive_release(22::smallint)') AS c_derived22 \gset
-- a region's deepest rule on a unit decides for it: Ukraine includes Ukraine and excludes Crimea's units below it, which
-- area/crimea includes, so the ground has one holder
SELECT expect('regions-976 a region''s exclude of a unit below its include takes the unit out: Simferopol is area/crimea''s alone, and 2022 derives',
  :'c_derived22' || '/' || c_rg(:c_simf, 22), 'ok/area/crimea');
SELECT expect('regions-079 an empty clip_to over held land takes nothing: the Kinmen pin stays, the own area has no brick and the release cannot go live',
  c_rg(:c_kinmen_islet, 22) || '/' || (SELECT string_agg(problem || ' ' || subject, '; ') FROM release_problems(22::smallint)),
  'area/kinmen-matsu/own area with no brick islet-on-kinmen@v1');
DELETE FROM canon_rules WHERE release_id = 22 AND own_geometry_id = (SELECT id FROM own_geometries WHERE ref = 'islet-on-kinmen@v1');
-- a release that left nothing out would hold the Caspian in no region, and say so
UPDATE canon_release_editions SET left_out = '{}' WHERE release_id = 22;
SELECT expect('regions-080 with no universe stated, GADM''s Caspian is a unit in no region (and the derivation is older than the release)', (SELECT string_agg(problem || ' ' || subject, '; ') FROM release_problems(22::smallint)), 'derivation older than what it states 2022; unit in no region XCA.x');
UPDATE canon_release_editions SET left_out = '{XCA}' WHERE release_id = 22;
SELECT derive_release(22::smallint) > 0;
SELECT expect('regions-081 2022: derived, no problems, and still staged: the mirror is what readers read',
  coalesce((SELECT string_agg(problem || ' ' || subject, '; ') FROM release_problems(22::smallint)), 'none') || '/' || current_release(), 'none/1');
SELECT expect('regions-082 the derivation cut the units its own geometries cross, and made bricks of the land no unit holds',
  (SELECT string_agg(DISTINCT coalesce(d.provider_key, 'own:' || og.key), ',' ORDER BY coalesce(d.provider_key, 'own:' || og.key))
     FROM bricks b LEFT JOIN administrative_divisions d ON d.id = b.division_id LEFT JOIN own_geometries og ON og.id = b.own_geometry_id
    WHERE b.first_release_id = 22), -- a view's cut is no release's, so no brick name is read
  'ARM.x-artsvashen,AZE.x-main,CYP.x,ESH.x,ESP.7.1_1,ESP.7.2_1,GRL.x,KAZ.x,SDN.x,Z06.6_1,own:penon-de-alhucemas,own:rockall');
-- a live release keeps what it states, so the probes that write into 2022 run before it goes live the area a release
-- states for a region (: the canon does not ship it yet) is compared with its bricks; Réunion stated at its bricks'
-- area passes, stated at twice it is named
BEGIN;
UPDATE canon_region_releases SET stated_area_km2 = (SELECT sum(b.area_km2) FROM canon_region_bricks c JOIN bricks b ON b.id = c.brick_id WHERE c.release_id = 22 AND c.region_id = crid('RE'))
 WHERE release_id = 22 AND region_id = crid('RE');
SELECT count(*) AS c_area_ok FROM release_problems(22::smallint) WHERE problem = 'area off the stated one' \gset
UPDATE canon_region_releases SET stated_area_km2 = 2 * stated_area_km2 WHERE release_id = 22 AND region_id = crid('RE');
SELECT expect('regions-083 a stated area: Réunion at its bricks'' area raises nothing, at twice it is named',
  :c_area_ok || '/' || (SELECT string_agg(split_part(subject, ':', 1), ',') FROM release_problems(22::smallint) WHERE problem = 'area off the stated one'), '0/RE');
ROLLBACK;
SELECT expect_error('regions-084 an attribution names a country or a reason, never both', format('INSERT INTO attributions (release_id, pov_id, region_id, country_id, no_country_basis) VALUES (22, %s, %s, %s, %L)', pov('IN'), crid('area/bir-tawil'), ccid('EG'), 'unclaimed'), '23514');
-- staged, row 3 (the maintainer, 2026-11-19): while the provider's mirror is the only live release it is a test
-- administrative view with no history, and it speaks for every day
BEGIN;
SELECT c_user('staged mirror traveller') AS stg_mu \gset
SELECT t_wd_place(NULL, 'Florence Cathedral', 11.2560, 43.7731) AS stg_duomo \gset
SELECT settle_now();
SELECT c_visit(:stg_mu, :stg_duomo, '2018-04-10') AS stg_mv \gset
SELECT expect('regions-085 only the mirror is live: it speaks for 1950 and 2018 alike; a trip to Florence''s cathedral in 2018 reads the mirror''s Italy and counts its leaf Toscana, 1 of Italy''s 2',
  current_release() || '/' || (release_days(1::smallint) @> d('1950-06-01'))::text || '/' || c_trips(:stg_mv) || '/' || t_progress(:stg_mu, 'IT')
  || '/' || c_ground(:stg_mu, 1),
  '1/true/2018-04-10:IT/1 of 2/mirror:ITA.x-toscana:counted');
ROLLBACK;
-- a traveller derived while the mirror alone is live, whom the pass has not reached when 2022 goes live
SELECT c_user('a traveller the pass reaches after 2022') AS cu_mirror \gset
SELECT c_visit(:cu_mirror, :c_empoli) IS NOT NULL;
-- the release's regions are drawn for tiles from their bricks, with the edges their leaves share, before it goes live
SELECT build_canon_shapes(22::smallint) > 0;
UPDATE canon_releases SET state = 'live' WHERE id = 22;
SELECT t_views_due() >= 0 AS views_derived \gset
-- the dump worker's geometry computation of the views a publish re-derived (ADR-0122), as the fixture's stand-in
CREATE OR REPLACE FUNCTION c_compute_views() RETURNS void LANGUAGE sql AS $$
  UPDATE regions g SET geom = x.g, geom_area_km2 = geo_area_km2(x.g)
    -- every open region's outline is computed from its ground, a drawn one's too; no view row is the default
    FROM (SELECT r.id, region_ground_geom(r.id) AS g FROM regions r WHERE NOT r.ended) x
   WHERE g.id = x.id AND x.g IS NOT NULL AND g.geom IS DISTINCT FROM x.g $$;
SELECT c_compute_views();
-- the traveller's map of today names the release their rows read for it; Empoli's tile at zoom 5 (16, 11)
SELECT traveller_release_on(:cu_mirror, today_day()) AS cm_rel, traveller_marked(:cu_mirror) AS cm_marked \gset
SELECT (SELECT state FROM canon_releases WHERE id = :cm_rel) || ':' || (length(tile_canon_regions(5, 16, 11, json_build_object('release_id', :cm_rel))) > 0) AS cm_tile \gset
SELECT settle_traveller(:cu_mirror) = :cu_mirror AS cm_passed \gset
SELECT expect('regions-086 published: 2022 is the release readers read, the canon''s neutral view the fallback, and the mirror withdrawn; a traveller the pass has not reached is marked and their map of today names the mirror, whose tile is drawn by its id though withdrawn, so the paint and the borders speak of one release; after the pass, 2022 and its tile',
  current_release() || '/' || (SELECT key FROM points_of_view WHERE id = neutral_pov()) || '/' || (SELECT state FROM canon_releases WHERE id = 1)
  || '/' || :cm_rel || ':' || :'cm_marked' || ':' || :'cm_tile'
  || '/' || :'cm_passed' || ':' || traveller_release_on(:cu_mirror, today_day()) || ':' || traveller_marked(:cu_mirror)
  || ':' || (length(tile_canon_regions(5, 16, 11, json_build_object('release_id', traveller_release_on(:cu_mirror, today_day())))) > 0),
  '22/canon/withdrawn/1:t:withdrawn:true/t:22:false:true');
DELETE FROM users WHERE id = :cu_mirror;
-- C10a-C10g: a read is made under the reader's own point of view, the user's setting, pre-selected from the user's
-- country; the canon's neutral view stays every reader's to pick, and is the fallback when none is given or none
-- resolves, never a party's. Simferopol, today
CREATE OR REPLACE FUNCTION c_reads(p int, pv smallint) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT string_agg(DISTINCT c.key, ',' ORDER BY c.key) FROM place_countries(ARRAY[p], pv, int4range(today_day(), today_day() + 1)) x
    JOIN countries c ON c.id = x.country_id $$;
SELECT c_user('a traveller in Ukraine') AS cu_ua, c_user('a traveller in Russia') AS cu_ru,
       c_user('a traveller who switched to the neutral view') AS cu_neutral, c_user('a traveller who has not chosen') AS cu_none \gset
-- the screen pre-selected each one's view from the browser's region (uk-UA, ru-RU), and each saved it; the third
-- switched to the canon's
UPDATE users SET point_of_view_id = (SELECT pov_id FROM pickable_povs() WHERE country_key = 'UA') WHERE id = :cu_ua;
UPDATE users SET point_of_view_id = (SELECT pov_id FROM pickable_povs() WHERE country_key = 'RU') WHERE id = :cu_ru;
UPDATE users SET point_of_view_id = pov('canon') WHERE id = :cu_neutral;
SELECT expect('regions-087 a user in Ukraine reads Crimea as Ukraine''s', c_reads(:c_simf, t_reader_pov(:cu_ua)), 'UA');
SELECT expect('regions-088 a user in Russia reads it as Russia''s', c_reads(:c_simf, t_reader_pov(:cu_ru)), 'RU');
SELECT expect('regions-089 a user who switched to the canon''s neutral view reads what the canon states, whatever the browser suggests',
  (SELECT key FROM points_of_view WHERE id = t_reader_pov(:cu_neutral, 'UA')) || '/' || c_reads(:c_simf, t_reader_pov(:cu_neutral, 'UA')), 'canon/RU');
SELECT expect('regions-090 an anonymous reader with no suggestion reads the neutral view',
  (SELECT key FROM points_of_view WHERE id = t_reader_pov(NULL)) || '/' || c_reads(:c_simf, t_reader_pov(NULL)), 'canon/RU');
SELECT expect('regions-091 an anonymous reader, and a user who has chosen nothing, read the view the client suggests with the read',
  c_reads(:c_simf, t_reader_pov(NULL, 'UA')) || '/' || c_reads(:c_simf, t_reader_pov(:cu_none, 'UA')), 'UA/UA');
SELECT expect('regions-092 a suggestion that names no view a reader may pick reads the neutral one: an unknown key, the GADM loader''s reading, Artsakh''s view after 2024',
  (SELECT string_agg(coalesce((SELECT key FROM points_of_view WHERE id = t_reader_pov(NULL, s)), '?'), ',') FROM unnest(ARRAY['ZZ', 'gadm', 'x-artsakh']) s), 'canon,canon,canon');
SELECT expect('regions-093 the menu offers the neutral view and every party''s that stands today, never a provider''s; no reader is a party by default',
  (SELECT count(*) FILTER (WHERE kind = 'canon') || '/' || count(*) FILTER (WHERE kind = 'provider') || '/' || bool_or(key = 'x-artsakh') FROM pickable_povs())
  || '/' || (SELECT kind FROM points_of_view WHERE id = neutral_pov()), '1/0/false/canon');
SELECT expect('regions-094 one point, one region: every pin of the canon cases lies in one leaf of 2022',
  (SELECT count(*) FROM (VALUES (:c_simf), (:c_prizren), (:c_laayoune), (:c_tifariti), (:c_taipei), (:c_kinmen), (:c_kyrenia), (:c_siachen_bc),
     (:c_gilgit), (:c_hk), (:c_stepanakert), (:c_lviv), (:c_stdenis), (:c_esperanza), (:c_birtawil), (:c_baikonur), (:c_saran), (:c_madrid),
     (:c_aras), (:c_empoli), (:c_kazan), (:c_tyumen), (:c_tabriz), (:c_ceuta), (:c_leh), (:c_penon), (:c_rockall), (:c_artsvashen), (:c_dakar)) v(p)
    WHERE (SELECT count(DISTINCT region_id) FROM place_canon pc WHERE pc.place_id = v.p AND pc.release_id = 22 AND pc.cause = 'point') <> 1)::text, '0');
-- a grouping names a canon region by its stable id; the mirror's ids keep their ground after the first release, read as
-- the bricks they held, now in the release's regions (the Test view's Scania is now part of Sweden's leaf)
SELECT expect('regions-095 the mirror''s ids keep their ground: no view region lacks ground, and Scania is part of the leaf SE',
  (SELECT count(*) FROM view_regions_lacking_ground(:wv)) || '/' || (SELECT string_agg(cr.external_id || ':' || rc.whole, ',') FROM region_canon rc JOIN canon_regions cr ON cr.id = rc.canon_region_id JOIN regions vg ON vg.id = rc.region_id JOIN world_views vw ON vw.id = vg.world_view_id AND vw.derived_release_id = 22 WHERE rc.region_id = :scania),
  '0/SE:false');
-- a member names an id the canon has; a typo is refused, never silently empty
SELECT expect_error('regions-096 a member naming no canon region is refused', format('INSERT INTO region_members (region_id, canon_external_id) VALUES (%s, %L)', :scania, 'UA '), '23503');
-- the Peñón de Alhucemas and Rockall, land GADM has no polygon for, are bricks of their own geometries
SELECT expect('regions-097 the Peñón de Alhucemas: a special place of Border curiosities in Spain''s main region, by its own brick; not Melilla''s, and no region of its own (D041, D045)',
  c_rgc(:c_penon, 22) || '/' || c_cty(:c_penon) || '/' || (SELECT count(*) FROM bricks b JOIN own_geometries og ON og.id = b.own_geometry_id WHERE og.key = 'penon-de-alhucemas' AND b.division_id IS NULL)
  || '/' || (SELECT string_agg(m.state, ',') FROM memberships m WHERE m.kind_id = 10 AND m.place_id = :c_penon) || '/' || (SELECT count(*) FROM canon_regions WHERE external_id LIKE '%penon%'),
  'ES:outline,ES:point/ES/1/admitted/0');
SELECT expect('regions-098 Vélez de la Gomera and the Chafarinas, filed by GADM under Ceuta and Melilla, are cut out of them into Spain''s main region; Ceuta keeps its town; a paper claim with no residents is no region, so Morocco''s view reads them as their holder''s (D045)',
  c_rgc(:c_sp_velez, 22) || '/' || c_rgc(:c_sp_chafarinas, 22) || '/' || c_rg(:c_ceuta, 22) || '/' || c_cty(:c_sp_velez) || '/' || c_cty(:c_sp_chafarinas, 'MA'), 'ES:outline,ES:point/ES:outline,ES:point/area/ceuta/ES/ES');
SELECT expect('regions-099 Rockall: the United Kingdom''s, by its own brick', c_rgc(:c_rockall, 22) || '/' || c_cty(:c_rockall), 'GB:point/GB');
-- D072 on an area: the pin on what is left of GADM's Artsvashen goes where the release sends the remnants
SELECT expect('regions-100 Artsvashen: the remnant is Azerbaijan''s (AM>AZ), Armenia''s under its own view',
  c_rg(:c_artsvashen, 22) || '/' || c_cty(:c_artsvashen) || '/' || c_cty(:c_artsvashen, 'AM'), 'AZ/AZ/AZ');
-- D073: the strip GADM gives Cyprus north of the buffer zone is cut off, to the north, so Cyprus is one piece
SELECT expect('regions-101 the strip north of the buffer zone is the north''s; Cyprus''s leaf is one piece',
  c_rg(:c_strip, 22) || '/' || c_cty(:c_strip) || '/' || (SELECT ST_NumGeometries(ST_Union(b.geom)) FROM canon_region_bricks crb JOIN bricks b ON b.id = crb.brick_id WHERE crb.release_id = 22 AND crb.region_id = crid('CY')),
  'area/northern-cyprus/x-northern-cyprus/1');
-- no country is a stated reason, one per kind of none
SELECT expect('regions-102 Pyla, in the buffer zone: its own regime under the canon and under Cyprus''s view; Bir Tawil: land no state claims',
  c_rg(:c_pyla, 22) || '/' || c_cty(:c_pyla) || '/' || c_cty(:c_pyla, 'CY') || '/' || c_rg(:c_birtawil, 22) || '/' || c_cty(:c_birtawil), 'area/cyprus-buffer-zone/own_regime/own_regime/area/bir-tawil/unclaimed');
-- three placements a curator makes under the release on screen, as keys on canon regions of that release
SELECT t_canon_key('SN') AS c_key_sn, t_canon_key('KZ') AS c_key_kz, t_canon_key('area/artsakh') AS c_key_artsakh \gset
BEGIN;
SELECT t_say(t_cur(:c_thieb), 'placed_in', :c_key_sn::text, skey => 'sn'), t_say(t_cur(:c_besh), 'placed_in', :c_key_kz::text, skey => 'kz'),
       t_say(t_cur(:c_zhing), 'placed_in', :c_key_artsakh::text, skey => 'artsakh');
COMMIT;
SELECT expect('regions-103 under 2022, each dish is in the region the curator named', c_rgc(:c_thieb, 22) || '|' || c_rgc(:c_besh, 22) || '|' || c_rgc(:c_zhing, 22), 'SN:curator|KZ:curator|area/artsakh:curator');
-- ticks on canon regions as 2022 drew them (somewhere in Senegal, in Hong Kong, in Artsakh), read forward later each
-- canon region through its key
INSERT INTO visits (user_id, region_key_id) VALUES (:cu12, :c_key_sn), (:cu12, t_canon_key('HK')), (:cu12, :c_key_artsakh);
SELECT expect('regions-104 under 2022 the three region ticks count', c_ground(:cu12, 22), 'HK:counted,SN:counted,area/artsakh:counted');

-- ---------------------------------------------------------------- the yearly releases before 2022 (D049, R055)
-- the canon publishes one release a year, for the situation at the end of the year, and its regions do not change
-- between releases: a region's country over time is the series of those releases (the canon's #30 publishes one for
-- every year from 2000). The fixture's 2007, 2008, 2013, 2014 and 2017 are the 2022 release imported again with the
-- year's attributions. Crimea: Ukraine's until the seizure of 2014, then unsettled, kept with its last settled holder
-- until three quiet calendar years have passed (R049, D043): Russia's under the canon's view from the 2017 release on.
-- Kosovo: Serbia's in 2007, its own from the 2008 release on
SELECT c_copy_release(22, 217, '2017', '2017-12-31');
SELECT c_copy_release(22, 214, '2014', '2014-12-31');
SELECT c_copy_release(22, 213, '2013', '2013-12-31');
SELECT c_copy_release(22, 208, '2008', '2008-12-31');
SELECT c_copy_release(22, 207, '2007', '2007-12-31');
UPDATE attributions SET country_id = ccid('UA') WHERE release_id IN (207, 208, 213, 214) AND pov_id = pov('canon') AND region_id = crid('area/crimea');
DELETE FROM attributions WHERE release_id IN (207, 208, 213, 214) AND pov_id = pov('UA') AND region_id = crid('area/crimea');
-- the 2014 release's clock for it (D043 (2)): unsettled since 2014, held by Russia, the party the canon does not yet accept
UPDATE canon_region_releases SET unsettled_since = '2014', unsettled_holder_id = ccid('RU'), quiet_years = 0
 WHERE release_id = 214 AND region_id = crid('area/crimea');
-- Russia's claim in the 2014 release: the release states the situation at the end of 2014, with one cutoff (D049)
SELECT c_attr(214, 'RU', 'area/crimea', 'RU');
UPDATE attributions SET country_id = ccid('RS') WHERE release_id = 207 AND pov_id = pov('canon') AND region_id = crid('area/kosovo');
DELETE FROM attributions WHERE release_id = 207 AND pov_id = pov('RS') AND region_id = crid('area/kosovo');
SELECT count(*) FILTER (WHERE derive_release(r) > 0) = 5 FROM unnest('{207,208,213,214,217}'::smallint[]) r;
SELECT expect('regions-105 each yearly release goes live with no problem: an attribution stated for the release''s days, of a region another view attributes otherwise, is how every release states it (D049)',
  coalesce((SELECT string_agg(r || ':' || problem || ' ' || subject, '; ') FROM unnest('{207,208,213,214,217}'::smallint[]) r CROSS JOIN LATERAL release_problems(r)), 'none'), 'none');
SELECT count(*) FILTER (WHERE build_canon_shapes(r) > 0) = 5 FROM unnest('{207,208,213,214,217}'::smallint[]) r;
UPDATE canon_releases SET state = 'live' WHERE id = 207;
SELECT t_views_due() >= 0 AS views_derived \gset
UPDATE canon_releases SET state = 'live' WHERE id = 208;
SELECT t_views_due() >= 0 AS views_derived \gset
UPDATE canon_releases SET state = 'live' WHERE id = 213;
SELECT t_views_due() >= 0 AS views_derived \gset
UPDATE canon_releases SET state = 'live' WHERE id = 214;
SELECT t_views_due() >= 0 AS views_derived \gset
UPDATE canon_releases SET state = 'live' WHERE id = 217;
SELECT t_views_due() >= 0 AS views_derived \gset
SELECT c_compute_views();
SELECT expect('regions-106 each release speaks for its own years, to the next one''s, and 2022 stays the release readers read',
  (SELECT string_agg(r || ':' || extract(year FROM DATE '1970-01-01' + lower(release_days(r))) || '-' || extract(year FROM DATE '1970-01-01' + upper(release_days(r))), ',' ORDER BY r)
     FROM unnest('{207,208,213,214,217}'::smallint[]) r) || '/' || current_release(), '207:2007-2008,208:2008-2013,213:2013-2014,214:2014-2017,217:2017-2022/22');

-- ---------------------------------------------------------------- the cases under 2022
SELECT expect('regions-107 Crimea: Simferopol in area/crimea; the canon gives UA in 2013 and, unsettled, in 2014, RU in 2019; Ukraine''s view UA, Russia''s RU',
  c_rg(:c_simf, 22) || '/' || c_cty(:c_simf, NULL, '2013-07-01') || '/' || c_cty(:c_simf, NULL, '2014-07-01') || '/' || c_cty(:c_simf, NULL, '2019-07-01')
  || '/' || c_cty(:c_simf, 'UA', '2019-07-01') || '/' || c_cty(:c_simf, 'RU', '2019-07-01'),
  'area/crimea/UA/UA/RU/UA/RU');
CREATE OR REPLACE FUNCTION c_read_by(p int, pv text, dy text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT string_agg(DISTINCT x.release_id::text, ',') FROM place_countries(ARRAY[p], coalesce(pov(pv), neutral_pov()), int4range(d(dy), d(dy) + 1)) x $$;
SELECT expect('regions-108 a trip reads the release of its year: Crimea in 2013, 2016 and 2019 reads the 2013, 2014 and 2017 releases',
  c_read_by(:c_simf, NULL, '2013-07-01') || '/' || c_read_by(:c_simf, NULL, '2016-07-01') || '/' || c_read_by(:c_simf, NULL, '2019-07-01'), '213/214/217');
SELECT expect('regions-109 a row speaks for its release''s days, the situation at the end of its year: Russia''s claim in the 2014 release reads RU all through 2014, February as June, and 2019 is still the 2017 release''s',
  c_cty(:c_simf, 'RU', '2014-02-01') || '/' || c_cty(:c_simf, 'RU', '2014-06-01') || '/' || c_read_by(:c_simf, 'RU', '2019-07-01')
  || '/' || (SELECT string_agg(c.key, ',') FROM region_countries(214::smallint, crid('area/crimea'), pov('RU'), d('2014-02-01')) x JOIN countries c ON c.id = x.country_id), 'RU/RU/217/RU');
SELECT expect('regions-110 Kosovo: Prizren is XK under the canon, RS under Serbia''s view; RS in 2007 by the 2007 release, XK in 2008 by the 2008 release',
  c_cty(:c_prizren) || '/' || c_cty(:c_prizren, 'RS') || '/' || c_cty(:c_prizren, NULL, '2007-06-01') || '/' || c_cty(:c_prizren, NULL, '2008-06-01'), 'XK/RS/RS/XK');
SELECT expect('regions-111 a release speaks for its whole year, the situation at its end: a trip of January 2008 reads the 2008 release''s XK, a date within the year being the canon owner''s open question',
  c_cty(:c_prizren, NULL, '2008-01-15') || '/' || c_read_by(:c_prizren, NULL, '2008-01-15'), 'XK/208');
SELECT expect('regions-112 Western Sahara: Laayoune west of the Berm is MA''s by the release''s own area; Tifariti east of it EH, MA under Morocco''s view',
  c_rg(:c_laayoune, 22) || '/' || c_cty(:c_laayoune) || '/' || c_rg(:c_tifariti, 22) || '/' || c_cty(:c_tifariti) || '/' || c_cty(:c_tifariti, 'MA'),
  'area/western-sahara-moroccan-controlled/MA/EH/EH/MA');
SELECT expect('regions-113 Taiwan: TW, CN under China''s view; Kinmen its own region, CN under China''s view',
  c_cty(:c_taipei) || '/' || c_cty(:c_taipei, 'CN') || '/' || c_rg(:c_kinmen, 22) || '/' || c_cty(:c_kinmen, 'CN'), 'TW/CN/area/kinmen-matsu/CN');
SELECT expect('regions-114 Northern Cyprus: Kyrenia x-northern-cyprus, CY under Cyprus''s view; 1980, before the first release, reads no country',
  c_cty(:c_kyrenia) || '/' || c_cty(:c_kyrenia, 'CY') || '/' || coalesce(c_cty(:c_kyrenia, NULL, '1980-06-01'), 'none'), 'x-northern-cyprus/CY/none');
SELECT expect('regions-115 Siachen: the line gives the glacier to the Indian-administered region, Gilgit stays; IN, PK under Pakistan''s view, Gilgit IN under India''s',
  c_rg(:c_siachen_bc, 22) || '/' || c_rg(:c_gilgit, 22) || '/' || c_cty(:c_siachen_bc) || '/' || c_cty(:c_siachen_bc, 'PK') || '/' || c_cty(:c_gilgit, 'IN'),
  'area/indian-jammu-kashmir-ladakh/area/gilgit-baltistan/IN/PK/IN');
SELECT expect('regions-116 Siachen Glacier, a special place, lies in the region the line gave it', c_rg(:c_sp_siachen, 22), 'area/indian-jammu-kashmir-ladakh');
SELECT expect('regions-117 Hong Kong: HK under the canon in 2007 and in 2019 (an ISO entry since 1974); 1995, before the first release, reads no country',
  c_cty(:c_hk, NULL, '2007-03-01') || '/' || c_cty(:c_hk, NULL, '2019-03-01') || '/' || coalesce(c_cty(:c_hk, NULL, '1995-03-01'), 'none'), 'HK/HK/none');
SELECT expect('regions-118 Artsakh: Stepanakert in area/artsakh, x-artsakh in 2019, AZ under Azerbaijan''s view',
  c_rg(:c_stepanakert, 22) || '/' || c_cty(:c_stepanakert, NULL, '2019-05-01') || '/' || c_cty(:c_stepanakert, 'AZ', '2019-05-01'), 'area/artsakh/x-artsakh/AZ');
SELECT expect('regions-119 Réunion: its own region and country', c_rg(:c_stdenis, 22) || '/' || c_cty(:c_stdenis), 'RE/RE');
SELECT expect('regions-120 Antarctica: one region; AQ under the canon and under Argentina''s view (a claim is an overlay, D040)',
  c_rg(:c_esperanza, 22) || '/' || c_cty(:c_esperanza) || '/' || c_cty(:c_esperanza, 'AR'), 'AQ/AQ/AQ');
SELECT expect('regions-121 Bir Tawil: unclaimed; each party''s line leaves it to the other', c_cty(:c_birtawil, 'EG') || '/' || c_cty(:c_birtawil, 'SD'), 'SD/EG');
SELECT expect('regions-122 Baikonur: the leased area, a region of KZ, with the release''s basis shown; Saran a special place in KZ',
  c_rg(:c_baikonur, 22) || '/' || c_cty(:c_baikonur) || '/' || (SELECT basis || '; ' || c.name || ' (lessee, to ' || lease_until || ')' FROM canon_region_releases crr JOIN countries c ON c.id = crr.lessee_id WHERE release_id = 22 AND region_id = crid('area/baikonur'))
  || '/' || c_rg(:c_sp_saran, 22), 'area/baikonur/KZ/leased area, the lessor''s; Russia (lessee, to 2050)/KZ');
SELECT expect('regions-123 the special places are places of Border curiosities, admitted and tickable, and no canon region of any release',
  (SELECT string_agg(m.state, ',') FROM memberships m WHERE m.kind_id = 10 AND m.place_id IN (:c_sp_siachen, :c_sp_saran, :c_sp_hans)) || '/'
  || (SELECT count(*) FROM canon_regions WHERE external_id LIKE 'place/%'), 'admitted,admitted/0');
SELECT expect('regions-124 Hans Island: the 2022 line splits it, so the island lies in Canada''s and Greenland''s leaves', c_rg(:c_sp_hans, 22), 'CA,GL');
-- the Aras chapel: Wikidata names Azerbaijan for a chapel on the Iranian bank, 330 m from Nakhchivan (CLAUDE.md, the
-- seasoned traveller): the ground decides, and the named country no ground holds is asked; Tabriz is asked nothing
SELECT expect('regions-125 Aras: the chapel is Iran''s under every view, and a curator is asked about the named country; Tabriz is not',
  -- the ask is typed, its reason and the countries it names read from columns
  c_rg(:c_aras, 22) || '/' || c_cty(:c_aras) || '/' || c_cty(:c_aras, 'AZ') || '/' || (SELECT string_agg(ask || ' ' || reason || ' ' || (SELECT string_agg(c.key, ' ' ORDER BY c.key) FROM countries c WHERE c.id = ANY (pa.countries)), ',') FROM placement_asks pa WHERE place_id = :c_aras AND release_id = 22)
  || '/' || (SELECT count(*) FROM queue WHERE place_id = :c_aras AND ask = 'country') || '/' || (SELECT count(*) FROM placement_asks WHERE place_id = :c_tabriz),
  'IR/IR/IR/country named AZ/1/0');
-- Oil Rocks, 36 km out in the Caspian the release leaves out, beyond the 25 km reach: Azerbaijan's, by the country
-- Wikidata names, in its Stage 1 regions in the named country's nearest leaf, Azerbaijan's mainland on the Absheron
-- coast, never its exclaves' regions, so Armenia's view reads it as Azerbaijan's too and asked as ground beyond reach,
-- the leaf it is listed in offered
SELECT expect('regions-126 Oil Rocks: Azerbaijan''s nearest leaf, by the country named, Azerbaijan''s under Armenia''s view, and asked as ground beyond reach',
  c_rgc(:c_oilrocks, 22) || '/' || c_cty(:c_oilrocks) || '/' || c_cty(:c_oilrocks, 'AM') || '/'
  || (SELECT string_agg(pa.ask || ' ' || pa.reason || ' ' || (SELECT string_agg(cr.external_id, ',') FROM canon_regions cr WHERE cr.id = ANY (pa.offered)), ',') FROM placement_asks pa WHERE pa.place_id = :c_oilrocks AND pa.release_id = 22),
  'AZ:nearest/AZ/AZ/unplaced beyond_reach AZ');
-- the reef's sea brick is in no region of 2022 either: the reef falls through to Australia
SELECT expect('regions-127 the fixture reef off Queensland: the sea brick takes it from no country, Australia''s by the nearest leaf', c_rgc(:reef, 22) || '/' || c_cty(:reef), 'AU:nearest/AU');
-- a place on two counted regions: Victoria Falls on the Zambezi, the Walls of Nicosia across the Green Line
SELECT expect('regions-128 Victoria Falls lies in Zambia and Zimbabwe, as Wikidata names both, and nothing is asked of the place',
  c_rgc(:c_vicfalls, 22) || '/' || c_cty(:c_vicfalls) || '/' || (SELECT count(*) FROM placement_asks WHERE place_id = :c_vicfalls), 'ZM:outline,ZM:point,ZW:outline/ZM,ZW/0');
SELECT expect('regions-129 the Walls of Nicosia lie in Cyprus, the buffer zone and the north', c_rg(:c_nicosia, 22) || '/' || c_cty(:c_nicosia),
  'CY,area/cyprus-buffer-zone,area/northern-cyprus/CY,own_regime,x-northern-cyprus');

-- the settlement picker labels Kyrenia by where it lies, under the reader's point of view; no country is stored
-- (settlement id a fixture, not GeoNames')
INSERT INTO settlements (id, name, location, population, radius_m) VALUES (99000001, 'Kyrenia', ST_SetSRID(ST_MakePoint(33.32, 35.34), 4326), 33000, 3000);
SELECT expect('regions-130 the picker''s label: Kyrenia in the north, x-northern-cyprus under the canon and CY under Cyprus''s view, and settlements hold no country',
  (SELECT region_name || ', ' || coalesce(c.key, w.no_country_basis) FROM settlement_where(99000001) w LEFT JOIN countries c ON c.id = w.country_id) || '/'
  || (SELECT coalesce(c.key, w.no_country_basis) FROM settlement_where(99000001, pov('CY')) w LEFT JOIN countries c ON c.id = w.country_id) || '/'
  || (SELECT count(*) FROM information_schema.columns WHERE table_name = 'settlements' AND column_name LIKE '%country%'),
  'area/northern-cyprus, x-northern-cyprus/CY/0');
-- no table stores a single country for a region, a division, a place or a settlement
SELECT expect('regions-131 no country_code, is_country, country_field or country_codes column is left in the schema',
  (SELECT coalesce(string_agg(table_name || '.' || column_name, ','), 'none') FROM information_schema.columns
    WHERE table_schema = 'public' AND column_name IN ('country_code', 'is_country', 'country_field', 'country_codes', 'country_code_own')), 'none');

-- ---------------------------------------------------------------- views over 2022: groupings, a division, an overlay
INSERT INTO world_views (name, description, kind) VALUES ('Continents (canon fixture)', 'groupings above the canon', 'grouping') RETURNING id AS c_wv_cont \gset
INSERT INTO world_views (name, description, kind) VALUES ('Historical regions (canon fixture)', 'groupings above the canon', 'grouping') RETURNING id AS c_wv_hist \gset
INSERT INTO world_views (name, description, kind) VALUES ('Provinces of Italy (canon fixture)', 'divisions below the canon', 'division') RETURNING id AS c_wv_prov \gset
INSERT INTO world_views (name, description, kind) VALUES ('Antarctic claims (canon fixture)', 'an overlay beside the canon', 'overlay') RETURNING id AS c_wv_ant \gset
INSERT INTO regions (world_view_id, name) VALUES (:c_wv_cont, 'Europe') RETURNING id AS c_europe \gset
INSERT INTO regions (world_view_id, name) VALUES (:c_wv_cont, 'Asia') RETURNING id AS c_asia \gset
INSERT INTO regions (world_view_id, name) VALUES (:c_wv_cont, 'The Balkan Peninsula (south of the Sava and Danube)') RETURNING id AS c_balkans \gset
INSERT INTO regions (world_view_id, name) VALUES (:c_wv_cont, 'The Šar Mountains (Prizren and Polog)') RETURNING id AS c_sar \gset
INSERT INTO regions (world_view_id, name) VALUES (:c_wv_hist, 'Kashmir') RETURNING id AS c_kashmir \gset
INSERT INTO regions (world_view_id, name) VALUES (:c_wv_hist, 'The South Caucasus (Azerbaijan)') RETURNING id AS c_caucasus \gset
INSERT INTO regions (world_view_id, name) VALUES (:c_wv_prov, 'Firenze') RETURNING id AS c_firenze \gset
INSERT INTO regions (world_view_id, name) VALUES (:c_wv_prov, 'Siena') RETURNING id AS c_siena \gset
-- the claim is drawn as a member's cut
SELECT w_draw(:c_wv_ant, 'Argentine Antarctica', box(-74.0, -89.9, -25.0, -60.0)) AS c_claim_ar \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES
  (:c_europe, 'UA'), (:c_europe, 'area/crimea'), (:c_europe, 'ES'), (:c_asia, 'CN'), (:c_asia, 'HK'), (:c_asia, 'TW'),
  (:c_balkans, 'area/kosovo'), (:c_balkans, 'AL'), (:c_balkans, 'MK'),
  (:c_kashmir, 'area/indian-jammu-kashmir-ladakh'), (:c_kashmir, 'area/gilgit-baltistan'),
  (:c_caucasus, 'AZ'), (:c_caucasus, 'area/artsakh'), (:c_caucasus, 'rule/az-nakhchivan');
INSERT INTO region_members (region_id, provider_id, provider_key) VALUES
  (:c_europe, 1, 'RUS.x-west'), (:c_asia, 1, 'RUS.x-east'), (:c_balkans, 1, 'SRB.x-central'),
  (:c_sar, 1, 'XKO.x-prizren'), (:c_sar, 1, 'MKD.x-polog'), (:c_firenze, 1, 'ITA.x-toscana.FI'), (:c_siena, 1, 'ITA.x-toscana.SI');
SELECT c_compute_views();
SELECT expect('regions-132 Kashmir: its ground fixed, its countries per point of view', c_gcty(:c_kashmir) || ' | ' || c_gcty(:c_kashmir, 'IN') || ' | ' || c_gcty(:c_kashmir, 'PK'), 'IN,PK | IN | PK');
SELECT expect('regions-133 the Balkans: AL, MK, RS and XK under the canon; Serbia''s view has no Kosovo', c_gcty(:c_balkans) || ' | ' || c_gcty(:c_balkans, 'RS'), 'AL,MK,RS,XK | AL,MK,RS');
SELECT expect('regions-134 the Šar Mountains: MK and XK under the canon, MK and RS under Serbia''s view', c_gcty(:c_sar) || ' | ' || c_gcty(:c_sar, 'RS'), 'MK,XK | MK,RS');
SELECT expect('regions-135 Russia asks Europe or Asia: Kazan paints Europe, Tyumen Asia, and Kazan not Asia',
  (SELECT string_agg(g.name, ',' ORDER BY g.name) FROM place_view_regions pr JOIN regions g ON g.id = pr.region_id WHERE pr.place_id = :c_kazan AND g.world_view_id = :c_wv_cont)
  || '/' || (SELECT string_agg(g.name, ',' ORDER BY g.name) FROM place_view_regions pr JOIN regions g ON g.id = pr.region_id WHERE pr.place_id = :c_tyumen AND g.world_view_id = :c_wv_cont), 'Europe/Asia');
SELECT expect('regions-136 Spain paints Europe from Madrid, and Ceuta, in Africa, paints no continent of this view',
  (SELECT string_agg(g.name, ',') FROM place_view_regions pr JOIN regions g ON g.id = pr.region_id WHERE pr.place_id = :c_madrid AND g.world_view_id = :c_wv_cont)
  || '/' || (SELECT count(*) FROM place_view_regions pr JOIN regions g ON g.id = pr.region_id WHERE pr.place_id = :c_ceuta AND g.world_view_id = :c_wv_cont), 'Europe/0');
SELECT expect('regions-137 Tuscany: Empoli lies in the province Firenze; provinces lie within one leaf each',
  (SELECT string_agg(g.name, ',') FROM place_view_regions pr JOIN regions g ON g.id = pr.region_id WHERE pr.place_id = :c_empoli AND g.world_view_id = :c_wv_prov)
  || '/' || (SELECT count(*) FROM region_canon rc JOIN regions g ON g.id = rc.region_id JOIN world_views vw ON vw.id = g.world_view_id AND vw.derived_release_id = 22 WHERE g.world_view_id = :c_wv_prov GROUP BY rc.region_id ORDER BY count(*) DESC LIMIT 1), 'Firenze/1');
SELECT expect('regions-138 the Argentine claim, an overlay, holds Esperanza by geometry and attributes nothing: AQ',
  (SELECT string_agg(g.name, ',') FROM place_view_regions pr JOIN regions g ON g.id = pr.region_id WHERE pr.place_id = :c_esperanza AND g.world_view_id = :c_wv_ant) || '/' || c_cty(:c_esperanza, 'AR'),
  'Argentine Antarctica/AQ');
-- a regroup derives the regions it touched and their ancestors only: a new Iberia under Europe takes Spain. nobody
-- tells the derivation which regions: the rows mark themselves, so the wrong region cannot be told; the commit's
-- derivation equals a derive of the whole view, and Europe keeps Spain as a leaf held whole, no brick
CREATE FUNCTION c_view_rows(wv int) RETURNS SETOF text LANGUAGE sql AS $$
  SELECT 'b' || rb.region_id || ':' || rb.brick_id FROM region_bricks rb JOIN regions g ON g.id = rb.region_id WHERE g.world_view_id = wv
  UNION ALL
  SELECT 'c' || rc.region_id || ':' || rc.canon_region_id || ':' || rc.whole
    FROM region_canon rc JOIN regions g ON g.id = rc.region_id WHERE g.world_view_id = wv $$;
INSERT INTO regions (world_view_id, name, parent_region_id) VALUES (:c_wv_cont, 'Iberia', :c_europe) RETURNING id AS c_iberia \gset
UPDATE region_members SET region_id = :c_iberia WHERE region_id = :c_europe AND canon_external_id = 'ES';
CREATE TEMP TABLE c_rows_scoped AS SELECT * FROM c_view_rows(:c_wv_cont) x;
SELECT mark_views(ARRAY[:c_wv_cont]);
SELECT expect('regions-139 a regroup derived for the regions it touched equals the whole view derived, with no call',
  (SELECT count(*) FROM dirty_views)::text
  || '/' || (SELECT count(*) FROM ((SELECT * FROM c_rows_scoped EXCEPT SELECT * FROM c_view_rows(:c_wv_cont)) UNION ALL (SELECT * FROM c_view_rows(:c_wv_cont) EXCEPT SELECT * FROM c_rows_scoped)) x)
  || '/' || (SELECT string_agg(cr.external_id || ':' || rc.whole, ',' ORDER BY cr.external_id) FROM region_canon rc JOIN canon_regions cr ON cr.id = rc.canon_region_id
              JOIN regions vg ON vg.id = rc.region_id JOIN world_views vw ON vw.id = vg.world_view_id AND vw.derived_release_id = 22 WHERE rc.region_id = :c_iberia)
  || '/' || (SELECT count(*) FROM region_canon rc JOIN regions vg ON vg.id = rc.region_id JOIN world_views vw ON vw.id = vg.world_view_id AND vw.derived_release_id = 22 WHERE rc.region_id = :c_europe AND rc.canon_region_id = crid('ES')),
  '0/0/ES:true/1');
UPDATE region_members SET region_id = :c_europe WHERE region_id = :c_iberia;
DELETE FROM regions WHERE id = :c_iberia;
DROP TABLE c_rows_scoped;
DROP FUNCTION c_view_rows(int);
-- a member cut by an own geometry, the way the Florida Keys are the part of Monroe County inside their outline: the
-- Florentine Chianti is the part of the province Firenze inside its own area. The cut re-places the unit's places: San
-- Casciano in Val di Pesa lies in it, Empoli, west of the hills, does not; the region stands on Italy's leaf in part
SELECT t_wd_place(NULL, 'San Casciano in Val di Pesa', 11.18, 43.66) AS c_sancasciano \gset
INSERT INTO own_geometries (key, sha256, shape, geom, publisher, licence)
VALUES ('chianti-fiorentino', encode(sha256('chianti-fiorentino fixture'::bytea), 'hex'), 'area', box(11.0, 43.45, 11.4, 43.7), 'fixture', 'fixture');
INSERT INTO regions (world_view_id, name) VALUES (:c_wv_prov, 'Chianti (Florentine)') RETURNING id AS c_chianti \gset
INSERT INTO region_members (region_id, provider_id, provider_key, cut_key, cut_sha256, custom_name)
SELECT :c_chianti, 1, 'ITA.x-toscana.FI', key, sha256, 'the province Firenze inside the Chianti hills' FROM own_geometries WHERE key = 'chianti-fiorentino';
SELECT expect('regions-140 a cut member: San Casciano lies in the Florentine Chianti and Firenze, Empoli in Firenze only; the Chianti stands on Italy''s leaf in part',
  (SELECT string_agg(DISTINCT g.name, ',' ORDER BY g.name) FROM place_view_regions pr JOIN regions g ON g.id = pr.region_id WHERE pr.place_id = :c_sancasciano AND g.world_view_id = :c_wv_prov)
  || '/' || (SELECT string_agg(DISTINCT g.name, ',' ORDER BY g.name) FROM place_view_regions pr JOIN regions g ON g.id = pr.region_id WHERE pr.place_id = :c_empoli AND g.world_view_id = :c_wv_prov)
  || '/' || (SELECT string_agg(cr.external_id || ':' || rc.whole, ',') FROM region_canon rc JOIN canon_regions cr ON cr.id = rc.canon_region_id JOIN regions vg ON vg.id = rc.region_id JOIN world_views vw ON vw.id = vg.world_view_id AND vw.derived_release_id = 22 WHERE rc.region_id = :c_chianti),
  'Chianti (Florentine),Firenze/Firenze/IT:false');

-- ---------------------------------------------------------------- visits and "k of N" under 2022
SELECT c_user('canon traveller 15') AS cu15, c_user('canon traveller 16') AS cu16, c_user('canon traveller 17') AS cu17 \gset
SELECT c_visit(:cu1, :c_madrid, '2024-05-01');
SELECT c_visit(:cu3, :c_stepanakert, '2019-05-01', '2024-06-01') AS cv_stk \gset
SELECT c_visit(:cu4, :c_stdenis, '2023-01-01');
SELECT c_visit(:cu5, :c_baikonur, '2023-04-12'), c_visit(:cu5, :c_sp_saran, '2023-04-15');
SELECT c_visit(:cu6, :c_empoli, '2024-09-01');
SELECT c_visit(:cu8, :c_novisad, '2024-05-01'), c_visit(:cu9, :c_belgrade, '2024-05-01'), c_visit(:cu10, :c_pristina, '2024-05-01'), c_visit(:cu10, :c_tetovo, '2024-05-02');
SELECT c_visit(:cu11, :c_dakar, '2023-05-01');
SELECT c_visit(:cu15, :c_vicfalls, '2024-02-01') AS cv_vicfalls \gset
SELECT c_visit(:cu16, :c_nicosia, '2024-05-01') AS cv_nicosia \gset
SELECT c_visit(:cu17, :c_hk, '1995-03-01', '2019-03-01') AS cv_hk \gset
INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
VALUES (:cu7, 'the Canadian half of Hans Island', ST_SetSRID(ST_MakePoint(-66.47, 80.83), 4326), 100, 'map') RETURNING id AS cv_hans_pt \gset
SELECT c_visit(:cu7, :c_sp_hans, '2023-07-01') AS cv_hans \gset
SELECT expect('regions-141 Spain under 2022: Madrid counts 1 of 3 (Spain, Ceuta, Melilla); under Morocco''s view 1 of 1', t_progress(:cu1, 'ES', 22) || ', ' || t_progress(:cu1, 'ES', 22, 'MA'), '1 of 3, 1 of 1');
SELECT expect('regions-142 Réunion: France 0 of 1, Réunion 1 of 1', t_progress(:cu4, 'FR', 22) || ', ' || t_progress(:cu4, 'RE', 22), '0 of 1, 1 of 1');
SELECT expect('regions-143 Baikonur: the leased area and Saran''s KZ count 2 of 2; the special place adds no region to count', t_progress(:cu5, 'KZ', 22), '2 of 2');
SELECT expect('regions-144 Italy under 2022: Empoli counts 1 of 1, never k of the provinces', t_progress(:cu6, 'IT', 22), '1 of 1');
SELECT expect('regions-145 Dakar, visited in 2023, counts Senegal 1 of 1 under 2022', t_progress(:cu11, 'SN', 22), '1 of 1');
SELECT expect('regions-146 Hong Kong: each trip reads its own day: none in 1995, before the first release, and HK in 2019', c_trips(:cv_hk), '1995-03-01:- 2019-03-01:HK');
SELECT expect('regions-147 Serbia: Novi Sad counts 1 of 1 under the canon, 1 of 2 under Serbia''s view', t_progress(:cu8, 'RS', 22) || ' | ' || t_progress(:cu8, 'RS', 22, 'RS'), '1 of 1 | 1 of 2');
-- a grouping that cuts a leaf counts the leaf by the place's bricks: Novi Sad is in Serbia's leaf, not in the Balkans'
-- half of it
SELECT expect('regions-148 Novi Sad paints Serbia, not the Balkans: 0 of 4', c_rprog(:cu8, :c_balkans), '0 of 4');
SELECT expect('regions-149 Belgrade, south of the Sava, counts Serbia''s leaf in the Balkans: 1 of 4', c_rprog(:cu9, :c_balkans), '1 of 4');
SELECT expect('regions-150 Pristina counts Kosovo in the Balkans, and not in the Šar Mountains; Tetovo counts the Šar''s Macedonian half',
  c_rprog(:cu10, :c_balkans) || ' | ' || c_rprog(:cu10, :c_sar), '2 of 4 | 1 of 2');
-- a visit to a place on two counted regions counts no side and is asked which; the answer is a tick of its own
SELECT expect('regions-151 the Victoria Falls visit counts neither Zambia nor Zimbabwe, and is asked the side', c_ground(:cu15, 22) || '/' || t_progress(:cu15, 'ZM', 22) || ', ' || t_progress(:cu15, 'ZW', 22),
  'ZM:several,ZW:several/0 of 1, 0 of 1');
-- through the canon region's key
INSERT INTO visits (user_id, region_key_id) VALUES (:cu15, t_canon_key('ZW')) RETURNING id AS cv_vf_side \gset
INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question, made_by_answer) VALUES (:cv_vicfalls, :cv_vf_side, :cu15, 'side', true);
SELECT expect('regions-152 answered from the Zimbabwean side, the answer counts Zimbabwe', t_progress(:cu15, 'ZM', 22) || ', ' || t_progress(:cu15, 'ZW', 22), '0 of 1, 1 of 1');
SELECT expect('regions-153 the Walls of Nicosia: one visit, three leaves, none counted', c_ground(:cu16, 22), 'CY:several,area/cyprus-buffer-zone:several,area/northern-cyprus:several');
SELECT expect('regions-154 while the side is not said, the Walls of Nicosia, whose leaves share no region, paint nothing (ADR-0224 d1)',
  coalesce((SELECT string_agg(cr.external_id || ':' || vp.paint, ',' ORDER BY cr.external_id) FROM visit_paint(:cu16) vp JOIN canon_regions cr ON cr.id = vp.region_id), 'nothing'),
  'nothing');
SELECT expect('regions-155 Hans Island: the place visit asks the side; the own point on Canada''s half counts Canada',
  c_ground(:cu7, 22), 'CA:counted,CA:several,GL:several');
-- a tick on a country, as the point of view it was ticked under names it
INSERT INTO visits (user_id, country_id, country_pov_id, country_release_id) VALUES
  (:cu13, ccid('CY'), pov('x-northern-cyprus'), 22), (:cu14, ccid('CY'), pov('CY'), 22);
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('regions-156 "Cyprus" ticked under the north''s view is the leaf CY: counted, 1 of 1, and 1 of 3 under Cyprus''s view',
  c_ground(:cu13, 22) || '/' || t_progress(:cu13, 'CY', 22) || ' | ' || t_progress(:cu13, 'CY', 22, 'CY'), 'CY:counted/1 of 1 | 1 of 3');
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('regions-157 "Cyprus" ticked under Cyprus''s view is three leaves: painted lighter, counted nowhere',
  c_ground(:cu14, 22) || '/' || t_progress(:cu14, 'CY', 22) || ' | ' || t_progress(:cu14, 'CY', 22, 'CY') || ' | ' || t_progress(:cu14, 'GB', 22),
  'CY:lighter,area/akrotiri-dhekelia:lighter,area/northern-cyprus:lighter/0 of 1 | 0 of 3 | 0 of 2');
SELECT expect('regions-158 Cyprus N: 1 under the canon and the north''s view, 3 under Cyprus''s', t_progress(:cu0, 'CY', 22) || ' | ' || t_progress(:cu0, 'CY', 22, 'CY') || ' | ' || t_progress(:cu0, 'CY', 22, 'x-northern-cyprus'),
  '0 of 1 | 0 of 3 | 0 of 1');
-- a region, a view's or the canon's, is named one way, through its key; the release is not the tick's
SELECT expect('regions-159 the visits table names a region (through its key) and a country as referents', (SELECT string_agg(column_name, ',' ORDER BY column_name) FROM information_schema.columns
  WHERE table_name = 'visits' AND column_name IN ('region_id', 'canon_region_id', 'canon_release_id', 'region_key_id', 'country_id', 'country_pov_id', 'country_release_id')),
  'country_id,country_pov_id,country_release_id,region_key_id');
SELECT expect('regions-160 Pyla counts toward no country: Cyprus 0 of 3 under its own view, and the buffer zone is no leaf of Cyprus there', t_progress(:cu0, 'CY', 22, 'CY'), '0 of 3');
SELECT expect('regions-161 every region of 2022 has a shape, and a tile at Cyprus draws its leaves and the edges between them',
  (SELECT count(*) FROM canon_region_releases crr WHERE crr.release_id = 22 AND NOT EXISTS (SELECT 1 FROM shapes s WHERE s.release_id = 22 AND s.canon_region_id = crr.region_id))
  || '/' || (length(tile_canon_regions(6, 37, 25, json_build_object('release_id', 22))) > 0)
  || '/' || (SELECT count(*) FROM canon_leaf_edges WHERE release_id = 22 AND crid('CY') IN (a_region_id, b_region_id) AND crid('area/cyprus-buffer-zone') IN (a_region_id, b_region_id)),
  '0/true/1');
