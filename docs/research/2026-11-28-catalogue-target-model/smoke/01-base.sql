-- smoke/01-base.sql: The base layer: a provider's units mirrored as the provisional release its loader states (ADR-0225
-- d33), the users every file reads, and the Test view grouping the mirror's leaves.
-- It runs under the provider's mirror, before the canon's first release.
-- It holds ADR-0225; the canon's D072.
-- Cases base-001 to base-003.
-- It is the base layer: it needs smoke.sql's helpers alone.

INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000000001', 'curator', 'curator'); -- user 1
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000000002', 'traveller', 'user'); -- user 2
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000000003', 'second traveller', 'user'); -- user 3
-- the substrate and the provisional canon, fixture boxes around real places: GADM-like top units (level 0) with their
-- GID_1 units (level 1) and, under three of them, GID_2 units (level 2), mirrored as the provisional release (the
-- Administrative view's depth, ADR-0225 d33), the GADM loader's reading of GID_0 its point of view; then one world view
-- grouping its leaves. A provider's edition is its loader's row, pinned by what it read (here a fixture's pin), with
-- the label the provider gives it beside it: GADM 4.1, and geoBoundaries 6.0 for the parts that read it
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence, url) VALUES
  (1, 'GADM', 'land', '4.1', md5('4.1'), '2026-11-23', 'non-commercial use, publication asked of its authors (ADR-0078)', 'https://gadm.org'),
  (2, 'geoBoundaries', 'land', '6.0', md5('6.0'), '2026-11-23', 'CC BY 4.0', 'https://www.geoboundaries.org');
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children, geom, geom_area_km2)
SELECT id, par, nm, 1, k, CASE WHEN par IS NULL THEN 0 WHEN par IN (151, 427, 475, 43202) THEN 2 ELSE 1 END, g IS NULL, g,
       CASE WHEN g IS NULL THEN NULL ELSE geo_area_km2(g) END FROM (VALUES
  (1, NULL::int, 'Denmark', 'DNK', NULL::geometry), (2, NULL, 'Sweden', 'SWE', NULL), (3, NULL, 'United Kingdom', 'GBR', NULL),
  (4, NULL, 'United States', 'USA', NULL), (5, NULL, 'Italy', 'ITA', NULL), (6, NULL, 'Ireland', 'IRL', NULL),
  (11, 1, 'Zealand', 'DNK.1_1', ST_Multi(ST_Union(box(11, 54.55, 12.8, 55.95), box(11, 55.95, 12.66, 56.15)))), (12, 1, 'Jutland', 'DNK.2_1', ST_Multi(ST_Union(ST_Union(box(8.0, 55.06, 11.0, 57.8), box(8.66, 54.82, 11.0, 55.06)), box(11.0, 56.5, 11.8, 57.4)))),
  (21, 2, 'Scania', 'SWE.1_1', ST_Multi(ST_Union(box(12.85, 55.3, 14.6, 56.5), box(12.66, 55.95, 12.8, 56.5)))),
  (22, 2, 'Svealand', 'SWE.2_1', ST_Multi(ST_Difference(ST_Union(ST_Union(ST_Union(ST_Union(box(12.85, 56.5, 19, 69), box(14.6, 55.3, 19, 56.5)), box(11, 57.4, 12.85, 59.05)), box(12, 56.5, 12.85, 57.4)), ST_Union(ST_Union(box(19, 62.5, 21.3, 64.5), box(19, 64.5, 23, 68.3)), box(23, 65.7, 24.14, 66.2))), ST_Union(ST_Union(ST_Union(ST_Union(box(12.85, 64, 14, 69), box(14, 65.5, 14.6, 66.5)), box(14, 66.5, 15.6, 69)), box(15.6, 67.4, 17.5, 69)), box(17.5, 68.45, 19, 69))))),
  (31, 3, 'London', 'GBR.1_1', box(-0.51, 51.28, 0.33, 51.70)),
  (32, 3, 'England', 'GBR.2_1', ST_Multi(ST_Difference(ST_Difference(ST_Difference(ST_MakeEnvelope(-5.8, 49.9, 1.8, 55.8, 4326), ST_MakeEnvelope(-0.51, 51.28, 0.33, 51.70, 4326)), box(-4.85, 54.04, -4.3, 54.42)), ST_Union(box(0.9, 49.9, 1.38, 50.07), box(1.38, 49.9, 1.8, 51.0))))),
  (41, 4, 'Mohave County', 'USA.1_1', box(-114.8, 34.0, -113.0, 36.9)),
  (51, 5, 'Rome', 'ITA.1_1', box(12.23, 41.65, 12.86, 42.14)),
  (61, 6, 'Dublin', 'IRL.1_1', box(-6.45, 53.22, -6.04, 53.45)),
  -- four countries of the Struve arc's stations
  (8, NULL, 'Norway', 'NOR', NULL), (81, 8, 'Finnmark', 'NOR.1_1', box(20.0, 69.5, 31.0, 71.5)),
  (9, NULL, 'Finland', 'FIN', NULL), (91, 9, 'Lapland', 'FIN.1_1', ST_Multi(ST_Difference(ST_Union(ST_Union(ST_Union(box(20.0, 59.8, 28.0, 69.5), box(28.0, 61.0, 28.8, 69.5)), box(28.8, 62.2, 30.2, 66.0)), ST_Union(box(28.8, 61.45, 29.75, 62.2), box(29.75, 61.7, 30.2, 62.2))), ST_Union(ST_Union(box(19.0, 62.5, 21.3, 64.5), box(19.0, 64.5, 23.0, 68.3)), box(23.0, 65.7, 24.14, 66.2))))),
  (10, NULL, 'Estonia', 'EST', NULL), (101, 10, 'Tartu', 'EST.1_1', ST_Multi(ST_Union(ST_Union(box(21.5, 57.6, 27.55, 59.7), box(27.55, 59.2, 28, 59.7)), box(28, 59.3, 28.2, 59.7)))),
  (13, NULL, 'Moldova', 'MDA', NULL), (131, 13, 'Soroca', 'MDA.1_1', ST_Multi(ST_Union(ARRAY[box(26.9, 47.8, 29.0, 48.4), box(27.5, 47.4, 29.25, 47.8), box(27.75, 46.8, 30.0, 47.4), box(28.15, 46.4, 30.0, 46.8), box(28.1, 45.9, 29.0, 46.4), box(28.1, 45.5, 28.5, 45.9)]))),
  -- Senegal and the Gambia, GADM's GIDs, one level deeper than the mirror counts (Gorée)
  (15, NULL, 'Senegal', 'SEN', NULL), (151, 15, 'Dakar', 'SEN.1_1', NULL),
  (1511, 151, 'Dakar (département)', 'SEN.1.1_1', box(-17.55, 14.62, -17.35, 14.78)), (1514, 151, 'Rufisque', 'SEN.1.4_1', box(-17.35, 14.62, -17.00, 14.85)),
  (16, NULL, 'Gambia', 'GMB', NULL), (161, 16, 'Banjul', 'GMB.1_1', box(-16.62, 13.40, -16.55, 13.49)),
  (17, NULL, 'Egypt', 'EGY', NULL), (171, 17, 'Giza', 'EGY.1_1', ST_Multi(ST_Difference(box(25, 22, 36, 31.6), ST_GeomFromText('POLYGON((34.226 31.6, 36.0 31.6, 36.0 26.5, 35.0 27.4, 34.6 27.95, 34.8 28.8, 34.92 29.5, 34.226 31.32, 34.226 31.6))', 4326)))),
  -- Australia, for the reef at sea, Brisbane in Queensland and Kakadu in the Northern Territory
  (14, NULL, 'Australia', 'AUS', NULL), (141, 14, 'Queensland', 'AUS.4_1', ST_Multi(ST_Union(box(138, -29, 153, -10), box(153, -28.17, 153.6, -26)))),
  (491, 14, 'Northern Territory (fixture)', 'AUS.x-nt', box(129.0, -26.0, 138.0, -10.9)),
  -- the canon's ground, fixture boxes around the places its cases name; GADM's keys where the release draft names them,
  -- x- keys where it does not. Kept off every coordinate the cases above use, so the rest of the world they stand on is
  -- unchanged
  (400, NULL, 'Ukraine', 'UKR', NULL), (401, 400, 'Crimea', 'UKR.4_1', box(32.5, 44.7, 36.6, 46.2)),
  (402, 400, 'Sevastopol', 'UKR.20_1', box(33.3, 44.4, 33.9, 44.7)), (403, 400, 'Lviv', 'UKR.x-lviv', ST_Multi(ST_GeomFromText('POLYGON((22.6 49.0, 25.0 49.0, 25.0 50.5, 24.05 50.5, 23.55 50.2, 22.95 49.8, 22.6 49.4, 22.6 49.0))', 4326))),
  (404, 400, 'the rest of Ukraine (fixture)', 'UKR.x-rest', ST_Multi(ST_GeomFromText('POLYGON((24.05 50.5, 25.0 50.5, 25.0 49.0, 22.6 49.0, 22.55 49.08, 22.4 48.85, 22.15 48.6, 22.9 47.95, 23.5 48.0, 23.9 47.97, 24.9 47.73, 26.0 47.98, 26.9 48.25, 26.9 48.4, 29.0 48.4, 29.0 47.8, 29.25 47.8, 29.25 47.4, 30.0 47.4, 30.0 46.4, 29.0 46.4, 29.0 45.9, 28.5 45.9, 28.5 45.5, 28.2 45.5, 28.2 45.2, 29.7 45.2, 30.3 46.1, 32.5 46.2, 36.6 46.2, 37.5 46.9, 38.2 47.1, 38.3 47.5, 39.8 47.9, 39.85 48.4, 40.2 48.8, 39.8 49.6, 38.2 50.1, 37.4 50.4, 36.6 50.3, 35.5 50.4, 34.4 51.25, 34.1 51.7, 33.5 52.35, 31.8 52.0, 30.2 52.0, 30.2 51.4, 29.4 51.4, 28.5 51.55, 27.5 51.55, 26.5 51.8, 25.5 51.9, 24.4 51.85, 23.6 51.6, 24.1 50.85, 24.05 50.5))', 4326))),
  (405, NULL, 'Russia', 'RUS', NULL), (406, 405, 'Russia west of the Urals (fixture)', 'RUS.x-west', ST_Multi(ST_Difference(box(28.2, 55.4, 60, 70), ST_Union(ST_Union(ST_Union(ST_Union(box(28.2, 61, 28.8, 69.5), box(28.8, 62.2, 30.2, 66)), ST_Union(box(28.8, 61.45, 29.75, 62.2), box(29.75, 61.7, 30.2, 62.2))), box(28.2, 69.5, 31, 70)), ST_GeomFromText('POLYGON((23.5 53.95, 23.6 53.6, 23.8 53.3, 23.93 53.1, 23.98 52.8, 23.7 52.5, 23.65 52.1, 23.6 51.6, 24.4 51.85, 25.5 51.9, 26.5 51.8, 27.5 51.55, 28.5 51.55, 29.4 51.4, 30.2 51.4, 30.2 52.0, 31.8 52.0, 31.6 52.6, 32.4 53.3, 32.6 53.8, 31.8 54.4, 31.0 55.1, 30.9 55.6, 29.9 55.9, 28.2 56.15, 27.6 55.8, 26.8 55.3, 26.6 55.0, 25.8 54.2, 24.4 53.9, 23.5 53.95))', 4326))))),
  (407, 405, 'Russia east of the Urals (fixture)', 'RUS.x-east', box(60.0, 55.4, 80.0, 70.0)),
  (408, NULL, 'Serbia', 'SRB', NULL), (409, 408, 'Vojvodina', 'SRB.1_1', ST_Multi(ST_Difference(ST_Union(box(19.0, 44.85, 20.6, 46.15), box(20.6, 44.85, 21.5, 45.35)), ST_GeomFromText('POLYGON((19.0 45.2, 19.4 45.2, 19.05 45.6, 19.0 45.6, 19.0 45.2))', 4326)))),
  (410, 408, 'Central Serbia (fixture)', 'SRB.x-central', ST_Multi(ST_Difference(ST_GeomFromText('POLYGON((19.35 44.85, 21.5 44.85, 21.5 44.75, 22.4 44.7, 22.7 44.5, 22.7 44.2, 22.45 43.9, 22.6 43.6, 22.95 43.2, 22.8 42.9, 22.45 42.6, 22.5 42.3, 20.0 42.3, 20.0 43.1, 19.5 43.5, 19.25 43.6, 19.5 43.75, 19.3 44.0, 19.1 44.35, 19.35 44.85))', 4326), ST_Union(ST_Union(box(20.0, 42.1, 21.6, 42.9), box(20.4, 42.9, 21.3, 43.1)), box(20.6, 43.1, 21.0, 43.25))))),
  (411, NULL, 'Kosovo', 'XKO', NULL), (412, 411, 'Prizren district', 'XKO.x-prizren', box(20.0, 42.1, 20.9, 42.5)),
  (413, 411, 'Pristina district', 'XKO.x-pristina', box(20.9, 42.2, 21.6, 42.9)),
  (414, NULL, 'Albania', 'ALB', NULL), (415, 414, 'Albania (fixture)', 'ALB.x', box(19.3, 39.65, 20, 42.3)),
  (416, NULL, 'North Macedonia', 'MKD', NULL), (417, 416, 'Polog (Tetovo)', 'MKD.x-polog', box(20.5, 41.5, 21.2, 42.1)),
  (418, 416, 'the rest of North Macedonia (fixture)', 'MKD.x-rest', ST_Multi(ST_Union(ST_Union(box(20.45, 41.1, 23.0, 41.5), box(20.72, 40.85, 22.0, 41.1)), box(21.2, 41.5, 23.0, 42.2)))),
  (419, NULL, 'Morocco', 'MAR', NULL), (420, 419, 'Morocco (fixture)', 'MAR.x', ST_Multi(ST_Difference(ST_GeomFromText('POLYGON((-13.0 27.7, -8.7 27.7, -8.7 28.7, -5.5 29.5, -3.6 30.0, -3.7 31.0, -2.8 31.6, -1.3 31.95, -1.0 32.1, -1.0 32.6, -1.65 33.5, -1.8 34.6, -2.2 35.2, -13.0 35.2, -13.0 27.7))', 4326), ST_Union(ST_MakeEnvelope(-4.3010, 35.1712, -4.2975, 35.1735, 4326), ST_MakeEnvelope(-2.4420, 35.1740, -2.4180, 35.1880, 4326))))),
  (421, NULL, 'Western Sahara', 'ESH', NULL), (422, 421, 'Western Sahara (fixture)', 'ESH.x', box(-17.0, 21.0, -8.7, 27.7)),
  (423, NULL, 'Spain', 'ESP', NULL), (424, 423, 'Madrid', 'ESP.x-madrid', box(-4.6, 39.9, -3.0, 41.2)),
  (425, 423, 'Catalonia (fixture: Lleida)', 'ESP.x-catalonia', ST_Multi(ST_Difference(box(0.2, 41.5, 1.5, 42.9), ST_Union(box(1.41, 42.43, 1.79, 42.66), box(0.2, 42.75, 0.62, 42.9))))),
  (426, 423, 'Andalusia (fixture: Granada)', 'ESP.x-andalusia', box(-4.5, 36.0, -1.6, 38.7)),
  (427, 423, 'Ceuta y Melilla', 'ESP.7_1', NULL), (428, 427, 'Ceuta', 'ESP.7.1_1', ST_Multi(ST_Union(ST_MakeEnvelope(-5.38, 35.87, -5.27, 35.92, 4326), ST_MakeEnvelope(-4.3010, 35.1712, -4.2975, 35.1735, 4326)))),
  (429, 427, 'Melilla', 'ESP.7.2_1', ST_Multi(ST_Union(ST_MakeEnvelope(-2.97, 35.26, -2.92, 35.32, 4326), ST_MakeEnvelope(-2.4420, 35.1740, -2.4180, 35.1880, 4326)))),
  -- GADM files the Peñón de Vélez de la Gomera under Ceuta and the Chafarinas under Melilla (the canon's
  -- gadm-binding/outputs/disputed_points.csv); fixture boxes around their Wikidata points, cut out of Morocco's box
  (430, NULL, 'China', 'CHN', NULL), (431, 430, 'China (fixture)', 'CHN.x', box(100, 25, 119.5, 41)),
  (432, 430, 'Hong Kong', 'CHN.HKG', box(113.8, 22.15, 114.4, 22.53)),
  (433, NULL, 'Taiwan', 'TWN', NULL), (434, 433, 'Kinmen', 'TWN.1_1', box(118.2, 24.35, 118.5, 24.55)),
  (435, 433, 'Taiwan (fixture)', 'TWN.x', box(120.0, 21.9, 122.0, 25.3)),
  -- Cyprus: GADM's line runs through Nicosia at 35.1757 and steps south at 33.6 E, so Famagusta is in the north; east of
  -- the step GADM's south reaches 35.10, north of where the buffer zone ends (35.08); the Sovereign Base Areas are XAD
  (436, NULL, 'Cyprus', 'CYP', NULL), (437, 436, 'Cyprus (fixture)', 'CYP.x', ST_Multi(ST_Difference(ST_Difference(box(32.3, 34.5, 34.6, 35.7), ST_Union(box(32.3, 35.1757, 33.6, 35.7), box(33.6, 35.10, 34.6, 35.7))), ST_Union(box(32.82, 34.62, 32.9, 34.69), box(32.9, 34.55, 33.05, 34.62))))),
  (438, NULL, 'Akrotiri and Dhekelia', 'XAD', NULL), (439, 438, 'Akrotiri', 'XAD.x', ST_Multi(ST_Union(box(32.82, 34.62, 32.9, 34.69), box(32.9, 34.55, 33.05, 34.62)))),
  (440, NULL, 'Northern Cyprus', 'ZNC', NULL), (441, 440, 'Northern Cyprus (fixture)', 'ZNC.x', ST_Multi(ST_Union(box(32.3, 35.1757, 33.6, 35.7), box(33.6, 35.10, 34.6, 35.7)))),
  (442, NULL, 'India', 'IND', NULL), (443, 442, 'India (fixture)', 'IND.x', ST_Multi(ST_Union(ST_Difference(box(68.2, 8, 79.5, 32), ST_GeomFromText('POLYGON((63.0 24.0, 71.0 24.0, 71.0 24.6, 70.3 25.2, 70.3 26.3, 69.6 27.0, 70.4 27.9, 72.0 28.5, 73.3 29.4, 73.35 29.9, 74.0 30.4, 74.55 31.0, 74.55 31.6, 74.55 31.8, 74.75 31.98, 74.98 32.04, 75.38 32.3, 74.7 32.62, 74.3 33.0, 74.0 33.4, 74.0 34.0, 73.75 34.4, 74.3 34.8, 74.5 34.9, 74.5 35.5, 71.5 35.5, 71.6 35.0, 71.1 34.5, 71.0 34.0, 70.0 33.7, 69.9 33.0, 69.4 31.9, 66.4 30.9, 66.3 29.8, 63.0 29.4, 63.0 24.0))', 4326)), box(75.6, 32, 79.5, 32.6)))),
  (444, NULL, 'India (Z01)', 'Z01', NULL), (445, 444, 'Jammu and Kashmir and Ladakh', 'Z01.x', ST_Multi(ST_Difference(box(73, 32, 80, 35.5), ST_Union(ST_Union(ST_GeomFromText('POLYGON((63.0 24.0, 71.0 24.0, 71.0 24.6, 70.3 25.2, 70.3 26.3, 69.6 27.0, 70.4 27.9, 72.0 28.5, 73.3 29.4, 73.35 29.9, 74.0 30.4, 74.55 31.0, 74.55 31.6, 74.55 31.8, 74.75 31.98, 74.98 32.04, 75.38 32.3, 74.7 32.62, 74.3 33.0, 74.0 33.4, 74.0 34.0, 73.75 34.4, 74.3 34.8, 74.5 34.9, 74.5 35.5, 71.5 35.5, 71.6 35.0, 71.1 34.5, 71.0 34.0, 70.0 33.7, 69.9 33.0, 69.4 31.9, 66.4 30.9, 66.3 29.8, 63.0 29.4, 63.0 24.0))', 4326), ST_GeomFromText('POLYGON((74.5 34.9, 77.0 35.0, 77.8 35.5, 74.5 35.5, 74.5 34.9))', 4326)), box(75.6, 32, 79.5, 32.6))))),
  (446, NULL, 'Pakistan', 'PAK', NULL), (447, 446, 'Pakistan (fixture)', 'PAK.x', ST_Multi(ST_GeomFromText('POLYGON((63.0 24.0, 71.0 24.0, 71.0 24.6, 70.3 25.2, 70.3 26.3, 69.6 27.0, 70.4 27.9, 72.0 28.5, 73.3 29.4, 73.35 29.9, 74.0 30.4, 74.55 31.0, 74.55 31.6, 74.55 31.8, 74.75 31.98, 74.98 32.04, 75.38 32.3, 74.7 32.62, 74.3 33.0, 74.0 33.4, 74.0 34.0, 73.75 34.4, 74.3 34.8, 74.5 34.9, 74.5 35.5, 71.5 35.5, 71.6 35.0, 71.1 34.5, 71.0 34.0, 70.0 33.7, 69.9 33.0, 69.4 31.9, 66.4 30.9, 66.3 29.8, 63.0 29.4, 63.0 24.0))', 4326))),
  (448, NULL, 'Pakistan (Z06)', 'Z06', NULL), (449, 448, 'Gilgit-Baltistan', 'Z06.6_1', ST_Multi(ST_Union(box(72.5, 35.5, 77.8, 37.1), ST_GeomFromText('POLYGON((74.5 34.9, 77.0 35.0, 77.8 35.5, 74.5 35.5, 74.5 34.9))', 4326)))),
  -- Azerbaijan with Nagorno-Karabakh and Nakhchivan; Armenia with GADM's misdrawn copy of the Artsvashen exclave (D072)
  (450, NULL, 'Azerbaijan', 'AZE', NULL),
  (451, 450, 'Azerbaijan (fixture)', 'AZE.x-main', ST_Multi(ST_Difference(ST_Difference(ST_GeomFromText('POLYGON((45.0 41.2, 45.25 41.05, 45.55 40.95, 45.45 40.8, 45.38 40.68, 45.38 40.55, 45.6 40.4, 45.95 40.25, 46.0 39.95, 46.45 39.7, 46.5 39.45, 46.55 39.2, 46.55 38.98, 47.5 38.98, 47.5 39.7, 48.2 39.7, 48.2 38.45, 49.0 38.45, 49.0 38.98, 50.4 38.98, 50.4 41.9, 46.45 41.9, 46.15 41.6, 46.0 41.2, 45.3 41.3, 45.0 41.2))', 4326), box(46.6, 39.3, 47.2, 40.3)), box(45.4, 40.6, 45.5, 40.66)))),
  (452, 450, 'Nagorno-Karabakh', 'AZE.x-artsakh', box(46.6, 39.3, 47.2, 40.3)), (453, 450, 'Nakhchivan', 'AZE.7_1', ST_Multi(ST_Union(ST_Union(ST_GeomFromText('POLYGON((44.8 39.65, 45.1 39.4, 45.4 38.98, 46.15 38.98, 45.9 39.3, 45.4 39.6, 44.8 39.75, 44.8 39.65))', 4326), box(45.6, 38.955, 45.7, 38.98)), box(45.75, 38.88, 46.15, 38.98)))),
  (454, NULL, 'Armenia', 'ARM', NULL), (455, 454, 'Armenia (fixture)', 'ARM.x', ST_Multi(ST_GeomFromText('POLYGON((43.47 41.13, 44.2 41.25, 45.0 41.2, 45.25 41.05, 45.55 40.95, 45.45 40.8, 45.38 40.68, 45.38 40.55, 45.6 40.4, 45.95 40.25, 46.0 39.95, 46.45 39.7, 46.5 39.45, 46.55 39.2, 46.55 38.88, 46.15 38.88, 46.15 38.98, 45.9 39.3, 45.4 39.6, 44.8 39.75, 44.4 40.0, 44.0 40.03, 43.65 40.1, 43.6 40.5, 43.6 40.8, 43.47 41.13))', 4326))),
  (456, 454, 'Artsvashen, as GADM draws it', 'ARM.x-artsvashen', box(45.40, 40.60, 45.50, 40.66)),
  (457, NULL, 'Iran', 'IRN', NULL), (458, 457, 'Iran (fixture)', 'IRN.x', ST_Multi(ST_GeomFromText('POLYGON((44.2 38.98, 44.3 39.4, 44.8 39.65, 45.1 39.4, 45.4 38.98, 45.60 38.98, 45.60 38.955, 45.70 38.955, 45.70 38.98, 45.75 38.98, 45.75 38.88, 46.55 38.88, 46.55 38.98, 47.5 38.98, 47.5 39.7, 48.2 39.7, 48.2 38.45, 49.0 38.45, 53.0 38.0, 53.9 37.3, 55.0 37.9, 56.0 38.1, 56.0 26.9, 55.5 26.6, 54.0 26.6, 52.6 27.4, 51.4 27.9, 50.8 28.9, 50.3 29.3, 49.5 30.0, 48.6 29.95, 48.05 30.45, 48.0 31.0, 47.7 31.4, 47.5 32.4, 46.0 33.1, 45.5 34.0, 45.45 34.5, 46.0 35.0, 46.1 35.25, 45.95 35.8, 45.6 36.0, 45.3 36.3, 45.0 36.7, 44.85 37.15, 44.6 37.3, 44.3 37.7, 44.2 38.1, 44.35 38.5, 44.2 38.98))', 4326))),
  -- GADM's Caspian Sea, a unit of the land provider that no release puts in a region
  (459, NULL, 'Caspian Sea', 'XCA', NULL), (460, 459, 'Caspian Sea', 'XCA.x', box(50.4, 38.98, 52.8, 41.9)),
  (461, NULL, 'Réunion', 'REU', NULL), (462, 461, 'Réunion (fixture)', 'REU.x', box(55.2, -21.4, 55.85, -20.85)),
  (463, NULL, 'France', 'FRA', NULL), (464, 463, 'France (fixture: Brittany)', 'FRA.x', ST_Multi(ST_Difference(box(-4.8, 47, -1, 48.9), box(-2.6, 47, -1, 47.45)))),
  (465, NULL, 'Antarctica', 'ATA', NULL),
  (466, 465, 'Antarctica (fixture)', 'ATA.x', (SELECT ST_Multi(ST_Collect(ST_Segmentize(ST_MakeEnvelope(tx + 0.001, -89.999, tx + 19.999, -60.0, 4326), 2)))
                                               FROM generate_series(-180, 160, 20) tx)),
  (467, NULL, 'Sudan', 'SDN', NULL), (468, 467, 'Sudan (fixture)', 'SDN.x', ST_Multi(ST_GeomFromText('POLYGON((25.0 22.0, 38.6 22.0, 38.6 18.0, 37.0 17.0, 36.5 15.0, 36.5 14.3, 36.1 12.7, 35.1 11.7, 34.1 10.6, 34.1 9.6, 33.0 10.8, 32.8 12.2, 32.3 12.0, 31.0 10.6, 29.5 9.8, 28.0 9.5, 26.0 10.3, 24.5 9.6, 23.5 10.4, 22.9 10.9, 22.4 12.0, 22.5 12.6, 22.3 13.4, 22.4 14.2, 22.9 15.0, 23.0 15.7, 24.0 15.7, 24.0 20.0, 25.0 20.0, 25.0 22.0))', 4326))),
  (469, NULL, 'Kazakhstan', 'KAZ', NULL), (470, 469, 'Kazakhstan (fixture)', 'KAZ.x', ST_Multi(ST_GeomFromText('POLYGON((46.5 48.5, 46.5 49.5, 47.4 50.3, 48.6 50.6, 48.7 51.0, 50.5 51.6, 52.0 51.6, 53.5 51.4, 55.0 50.8, 56.0 50.6, 57.5 50.9, 58.5 50.55, 59.5 50.6, 61.4 50.8, 61.6 51.3, 60.0 51.9, 61.0 53.0, 61.2 53.5, 61.8 53.9, 63.0 54.0, 65.0 54.6, 68.5 55.4, 70.5 55.2, 71.2 54.2, 73.5 54.0, 76.5 54.2, 77.5 53.5, 78.5 52.8, 80.0 51.3, 81.5 50.8, 83.0 51.0, 84.0 50.2, 85.5 49.2, 87.3 49.1, 86.0 48.5, 85.6 47.2, 83.0 47.2, 82.3 45.5, 80.1 45.0, 80.2 42.9, 79.0 42.75, 76.0 43.0, 75.0 42.95, 73.5 43.0, 71.0 42.3, 70.5 41.9, 69.1 41.4, 68.0 40.7, 66.5 42.0, 65.0 43.4, 61.0 44.4, 58.6 45.6, 56.0 45.0, 56.0 42.0, 52.8 42.0, 50.5 43.8, 50.0 44.6, 49.2 46.2, 46.5 48.5))', 4326))),
  (471, NULL, 'Greenland', 'GRL', NULL),
  (472, 471, 'Greenland (fixture), Hans Island with it', 'GRL.x', ST_Multi(ST_Difference(ST_Union(ST_Union(ST_Union(box(-66.4, 60, -25, 83), box(-25, 68, -11.5, 83)), box(-66.48, 80.82, -66.44, 80.835)), box(-73.5, 75.5, -66.5, 78)), ST_Union(box(-66.4, 81.2, -62, 83), box(-66.4, 60, -57.5, 74))))),
  (473, NULL, 'Canada', 'CAN', NULL), (474, 473, 'Canada (fixture)', 'CAN.x', ST_Multi(ST_Union(ST_Union(ST_Union(ST_Union(ST_Union(ST_Union(ST_Union(ST_Union(ST_Union(ST_Difference(box(-141.0, 49.0, -66.5, 83.0), ST_Union(ST_GeomFromText('POLYGON((-141.0 60.3, -139.0 60.0, -137.5 59.0, -135.5 59.8, -134.9 59.4, -133.4 58.4, -131.8 56.6, -130.0 55.9, -130.0 54.6, -141.0 54.6, -141.0 60.3))', 4326), box(-73.5, 75.5, -66.5, 78.0))), box(-124.5, 48.3, -123.2, 49.0)), box(-66.4, 81.2, -62.0, 83.0)), box(-66.4, 64.0, -61.3, 68.5)), box(-80.0, 43.6, -76.2, 49.0)), ST_GeomFromText('POLYGON((-76.2 44.25, -75.7 44.55, -75.5 44.7, -74.7 45.02, -74.7 45.0, -71.5 45.0, -71.5 49.0, -76.2 49.0, -76.2 44.25))', 4326)), box(-71.5, 46.4, -69.8, 49.0)), box(-69.8, 47.5, -60.0, 49.0)), box(-67.8, 45.2, -60.0, 47.5)), box(-66.5, 43.6, -60.0, 45.2)))),
  (475, 5, 'Toscana', 'ITA.x-toscana', NULL), (476, 475, 'Firenze', 'ITA.x-toscana.FI', box(10.7, 43.45, 11.75, 44.2)),
  (477, 475, 'Siena', 'ITA.x-toscana.SI', box(10.9, 42.8, 12.0, 43.45)),
  (478, 15, 'the rest of Senegal (fixture)', 'SEN.2_1', ST_Multi(ST_Union(ST_GeomFromText('POLYGON((-16.0 14.0, -11.6 14.0, -11.6 14.6, -12.3 14.95, -13.0 15.5, -13.5 16.0, -14.3 16.5, -15.0 16.68, -15.45 16.56, -15.8 16.5, -16.0 16.45, -16.0 14.0))', 4326), ST_GeomFromText('POLYGON((-16.0 14.0, -16.0 16.45, -16.3 16.3, -16.45 16.08, -16.55 15.95, -16.8 15.4, -17.15 14.9, -17.0 14.85, -17.0 14.62, -17.15 14.55, -17.0 14.4, -16.85 14.15, -16.75 14.0, -16.0 14.0))', 4326)))),
  -- Victoria Falls, on the Zambezi between Zambia and Zimbabwe
  (479, NULL, 'Zambia', 'ZMB', NULL), (480, 479, 'Zambia (fixture)', 'ZMB.x', ST_Multi(ST_GeomFromText('POLYGON((22.0 -13.0, 24.0 -13.0, 24.0 -11.0, 25.3 -11.2, 26.0 -11.9, 27.0 -12.0, 27.5 -12.3, 28.0 -12.4, 28.4 -12.6, 29.0 -13.3, 29.8 -13.45, 29.5 -12.0, 28.6 -11.0, 28.6 -9.3, 28.9 -8.5, 30.7 -8.25, 31.2 -8.6, 32.9 -9.4, 33.3 -9.6, 33.5 -10.8, 33.2 -12.0, 32.9 -13.5, 33.2 -14.0, 30.4 -15.65, 28.8 -16.6, 26.5 -17.93, 25.86 -17.93, 25.26 -17.785, 24.3 -17.485, 23.3 -17.55, 22.0 -16.2, 22.0 -13.0))', 4326))),
  (481, NULL, 'Zimbabwe', 'ZWE', NULL), (482, 481, 'Zimbabwe (fixture)', 'ZWE.x', ST_Multi(ST_GeomFromText('POLYGON((25.86 -17.93, 26.5 -17.93, 28.8 -16.6, 30.4 -15.65, 31.3 -16.0, 32.9 -16.7, 33.0 -17.5, 32.73 -18.95, 32.95 -20.0, 32.5 -21.3, 31.3 -22.4, 30.0 -22.27, 29.0 -22.2, 28.0 -21.6, 27.3 -20.5, 26.0 -19.5, 25.25 -18.0, 25.26 -17.785, 25.86 -17.93))', 4326))),
  -- Austria, Slovakia, Poland and Belarus: the banks of the Danube Limes and the two sides of Białowieża Forest
  (483, NULL, 'Austria', 'AUT', NULL), (484, 483, 'Austria (fixture)', 'AUT.x', ST_Multi(ST_Difference(box(13.0, 46.6, 16.98, 48.75), ST_Union(ST_Union(box(16.45, 46.6, 16.98, 47.75), box(13.0, 48.4, 13.75, 48.75)), box(16.95, 48.15, 16.98, 48.75))))),
  (485, NULL, 'Slovakia', 'SVK', NULL), (486, 485, 'Slovakia (fixture)', 'SVK.x', ST_Multi(ST_GeomFromText('POLYGON((16.98 48.0, 16.98 48.15, 16.95 48.15, 16.95 48.6, 17.2 48.85, 17.7 48.85, 18.1 49.05, 18.3 49.35, 19.0 49.5, 19.7 49.2, 20.5 49.4, 21.5 49.4, 22.15 49.2, 22.55 49.08, 22.4 48.85, 22.15 48.6, 22.0 48.4, 21.0 48.5, 20.0 48.2, 19.0 48.05, 18.75 47.8, 18.25 47.73, 18.13 47.75, 17.6 47.85, 16.98 48.0))', 4326))),
  (487, NULL, 'Poland', 'POL', NULL), (488, 487, 'Poland (fixture)', 'POL.x', ST_Multi(ST_GeomFromText('POLYGON((14.2 53.9, 14.2 54.85, 19.6 54.85, 19.6 54.45, 22.8 54.4, 23.4 54.2, 23.5 53.95, 23.6 53.6, 23.8 53.3, 23.93 53.1, 23.98 52.8, 23.7 52.5, 23.65 52.1, 23.6 51.6, 24.1 50.85, 24.05 50.5, 23.55 50.2, 22.95 49.8, 22.6 49.4, 22.15 49.2, 21.5 49.4, 20.5 49.4, 19.7 49.2, 19.0 49.5, 18.85 49.468, 18.6 49.9, 18.0 50.0, 17.7 50.2, 16.9 50.4, 16.4 50.3, 16.0 50.6, 15.0 50.85, 14.95 51.0, 15.02 51.2, 14.725 51.95, 14.7 52.1, 14.6 52.3, 14.556 52.35, 14.62 52.6, 14.42 53.3, 14.2 53.9))', 4326))),
  (489, NULL, 'Belarus', 'BLR', NULL), (490, 489, 'Belarus (fixture)', 'BLR.x', ST_Multi(ST_GeomFromText('POLYGON((23.5 53.95, 23.6 53.6, 23.8 53.3, 23.93 53.1, 23.98 52.8, 23.7 52.5, 23.65 52.1, 23.6 51.6, 24.4 51.85, 25.5 51.9, 26.5 51.8, 27.5 51.55, 28.5 51.55, 29.4 51.4, 30.2 51.4, 30.2 52.0, 31.8 52.0, 31.6 52.6, 32.4 53.3, 32.6 53.8, 31.8 54.4, 31.0 55.1, 30.9 55.6, 29.9 55.9, 28.2 56.15, 27.6 55.8, 26.8 55.3, 26.6 55.0, 25.8 54.2, 24.4 53.9, 23.5 53.95))', 4326))),
  -- the rest of France's regions as fixture boxes, Île-de-France in two units (Paris and the rest), and Clipperton, an
  -- atoll of France in the eastern Pacific, a unit of its own as an island is (staged: the 2025 release gives France its
  -- regions and Clipperton a region of its own)
  (43200, 463, 'Normandie (fixture)', 'FRA.x-normandie', ST_Multi(ST_Union(ST_Union(box(-1.0, 48.3, 1.8, 49.9), box(-1.95, 48.9, -1.0, 49.75)), box(0.9, 49.9, 1.38, 50.07)))),
  (43201, 463, 'Hauts-de-France (fixture)', 'FRA.x-hauts-de-france', ST_Multi(ST_Difference(ST_Union(box(1.8, 49.0, 3.5, 51.1), box(1.38, 49.9, 1.8, 51.0)), ST_GeomFromText('POLYGON((2.55 51.1, 3.5 51.1, 3.5 50.45, 3.3 50.55, 3.27 50.67, 3.2 50.725, 3.1 50.79, 2.85 50.72, 2.6 50.95, 2.55 51.1))', 4326)))),
  (43202, 463, 'Île-de-France', 'FRA.x-ile-de-france', NULL), (43203, 43202, 'Paris (fixture)', 'FRA.x-ile-de-france.75', box(2.22, 48.81, 2.47, 48.91)),
  (43204, 43202, 'the rest of Île-de-France (fixture)', 'FRA.x-ile-de-france.x', ST_Multi(ST_Difference(box(1.8, 48.1, 3.5, 49.0), box(2.22, 48.81, 2.47, 48.91)))),
  (43205, 463, 'Grand Est (fixture)', 'FRA.x-grand-est', ST_Multi(ST_GeomFromText('POLYGON((3.5 48.1, 4.2 48.1, 4.2 47.6, 7.55 47.6, 7.6 48.3, 7.8 48.6, 8.2 48.97, 7.95 49.05, 7.4 49.15, 6.95 49.2, 6.6 49.2, 6.37 49.47, 6.0 49.48, 5.82 49.55, 5.45 49.52, 5.1 49.68, 4.85 49.8, 4.85 50.15, 4.7 50.15, 4.7 49.97, 3.5 49.97, 3.5 48.1))', 4326))),
  (43206, 463, 'Pays de la Loire (fixture)', 'FRA.x-pays-de-la-loire', ST_Multi(ST_Union(box(-1, 46.3, 0.4, 48.3), box(-2.6, 46.3, -1, 47.45)))),
  (43207, 463, 'Centre-Val de Loire (fixture)', 'FRA.x-centre-val-de-loire', ST_Multi(ST_Union(box(0.4, 46.3, 1.8, 48.3), box(1.8, 46.3, 3.1, 48.1)))),
  (43208, 463, 'Bourgogne-Franche-Comté (fixture)', 'FRA.x-bourgogne-franche-comte', ST_Multi(ST_Difference(ST_Multi(ST_Union(ST_GeomFromText('POLYGON((3.1 46.2, 6.1 46.2, 6.1 46.45, 6.45 46.85, 6.7 47.05, 6.95 47.25, 7.0 47.45, 7.1 47.6, 3.1 47.6, 3.1 46.2))', 4326), box(3.1, 47.6, 4.2, 48.1))), box(6.04, 46.2, 6.1, 46.25)))),
  (43209, 463, 'Nouvelle-Aquitaine (fixture)', 'FRA.x-nouvelle-aquitaine', ST_Multi(ST_Difference(ST_Union(box(-1.78, 43, 0.9, 46.3), box(0.9, 44.9, 2.6, 46.3)), ST_Union(box(-1.78, 43, -1.45, 43.29), box(-1.45, 43, -1.3, 43.08))))),
  (43210, 463, 'Occitanie (fixture)', 'FRA.x-occitanie', ST_Multi(ST_Difference(ST_Union(box(1.5, 42.45, 4.8, 44.9), box(0.9, 42.9, 1.5, 44.9)), box(1.41, 42.43, 1.79, 42.66)))),
  (43211, 463, 'Auvergne-Rhône-Alpes (fixture)', 'FRA.x-auvergne-rhone-alpes', ST_Multi(ST_Difference(ST_Multi(ST_Union(box(2.6, 44.9, 3.1, 46.3), ST_GeomFromText('POLYGON((3.1 44.9, 6.63 44.9, 6.8 45.15, 7.15 45.45, 6.85 45.68, 7.04 45.92, 6.86 46.12, 6.85 46.2, 3.1 46.2, 3.1 44.9))', 4326))), box(5.96, 46.15, 6.2, 46.2)))),
  (43212, 463, 'Provence-Alpes-Côte d''Azur (fixture)', 'FRA.x-provence-alpes-cote-d-azur', ST_Multi(ST_Difference(ST_GeomFromText('POLYGON((4.8 43.0, 7.7 43.0, 7.53 43.79, 7.67 43.97, 7.56 44.15, 7.0 44.3, 6.9 44.42, 6.95 44.65, 6.93 44.79, 6.63 44.9, 4.8 44.9, 4.8 43.0))', 4326), box(7.409, 43.724, 7.44, 43.745)))),
  (43213, 463, 'Corse (fixture)', 'FRA.x-corse', box(8.5, 41.3, 9.6, 43.1)),
  (43214, 463, 'Clipperton Island (fixture)', 'FRA.x-clipperton', box(-109.25, 10.27, -109.19, 10.33)),
  -- the rest of the fixture world, as GADM covers every land: a pin no fixture box holds is on ground, but for four
  -- seas: the Coral Sea, the North Sea, the Alboran Sea (the Peñón de Alhucemas) and the Rockall Trough and the Øresund
  -- between the Zealand and Scania boxes, water as it is, so a line across it (the Øresund Bridge) is not placed in the
  -- rest of the world by a strip of fixture land 3 km wide
  (7, NULL, 'Rest of the world (fixture)', 'ZZZ', NULL), (71, 7, 'Rest of the world (fixture)', 'ZZZ.1_1', NULL)) v(id, par, nm, k, g);
UPDATE administrative_divisions SET geom = x.g, geom_area_km2 = geo_area_km2(x.g)
  -- in tiles of 20 degrees with their edges cut every 2, so that the geography a distance is measured on reads the same
  -- ground as the plane (a world-wide box read as geography is a sliver across the antimeridian)
  FROM (SELECT ST_Multi(ST_CollectionExtract(ST_Collect(ST_Segmentize(ST_Difference(
                 ST_MakeEnvelope(tx + 0.001, ty + 0.001, tx + 19.999, ty + 19.999, 4326),
                 ST_Union((SELECT ST_Union(geom) FROM administrative_divisions WHERE geom IS NOT NULL),
                          ST_Union(ARRAY[ST_MakeEnvelope(153.0, -35.0, 175.0, 0.0, 4326), ST_MakeEnvelope(1.8, 53.0, 8.0, 58.0, 4326),
                                         ST_MakeEnvelope(-6.0, 35.2, -1.0, 36.0, 4326), ST_MakeEnvelope(-20.0, 55.0, -8.0, 62.0, 4326),
                                         ST_MakeEnvelope(12.80, 54.5, 12.85, 57.8, 4326)]))), 2)), 3)) AS g
          FROM generate_series(-180, 160, 20) tx, generate_series(-80, 60, 20) ty) x
WHERE provider_key = 'ZZZ.1_1';
INSERT INTO countries (key, iso_code, item, name, kind) VALUES
  ('DK', 'DK', 'Q35', 'Denmark', 'iso_entry'), ('SE', 'SE', 'Q34', 'Sweden', 'iso_entry'), ('GB', 'GB', 'Q145', 'United Kingdom', 'iso_entry'),
  ('US', 'US', 'Q30', 'United States', 'iso_entry'), ('IT', 'IT', 'Q38', 'Italy', 'iso_entry'), ('IE', 'IE', 'Q27', 'Ireland', 'iso_entry'),
  ('NO', 'NO', 'Q20', 'Norway', 'iso_entry'), ('FI', 'FI', 'Q33', 'Finland', 'iso_entry'), ('EE', 'EE', 'Q191', 'Estonia', 'iso_entry'),
  ('MD', 'MD', 'Q217', 'Moldova', 'iso_entry'), ('AU', 'AU', 'Q408', 'Australia', 'iso_entry'),
  ('SN', 'SN', 'Q1041', 'Senegal', 'iso_entry'), ('GM', 'GM', 'Q1005', 'Gambia', 'iso_entry'), ('EG', 'EG', 'Q79', 'Egypt', 'iso_entry'),
  ('IR', 'IR', 'Q794', 'Iran', 'iso_entry'), ('x-rest-of-world', NULL, NULL, 'the rest of the fixture world', 'de_facto_state'),
  -- the canon's: ISO 3166-1 entries, and the de facto states the registry adds with their periods
  ('UA', 'UA', 'Q212', 'Ukraine', 'iso_entry'), ('RU', 'RU', 'Q159', 'Russia', 'iso_entry'), ('RS', 'RS', 'Q403', 'Serbia', 'iso_entry'),
  ('AL', 'AL', 'Q222', 'Albania', 'iso_entry'), ('MK', 'MK', 'Q221', 'North Macedonia', 'iso_entry'), ('MA', 'MA', 'Q1028', 'Morocco', 'iso_entry'),
  ('EH', 'EH', 'Q6250', 'Western Sahara', 'iso_entry'), ('ES', 'ES', 'Q29', 'Spain', 'iso_entry'), ('CN', 'CN', 'Q148', 'China', 'iso_entry'),
  ('HK', 'HK', 'Q8646', 'Hong Kong', 'iso_entry'), ('TW', 'TW', 'Q865', 'Taiwan', 'iso_entry'), ('CY', 'CY', 'Q229', 'Cyprus', 'iso_entry'),
  ('IN', 'IN', 'Q668', 'India', 'iso_entry'), ('PK', 'PK', 'Q843', 'Pakistan', 'iso_entry'), ('AZ', 'AZ', 'Q227', 'Azerbaijan', 'iso_entry'),
  ('AM', 'AM', 'Q399', 'Armenia', 'iso_entry'), ('RE', 'RE', 'Q17070', 'Réunion', 'iso_entry'), ('FR', 'FR', 'Q142', 'France', 'iso_entry'),
  ('AQ', 'AQ', 'Q51', 'Antarctica', 'iso_entry'), ('SD', 'SD', 'Q1049', 'Sudan', 'iso_entry'), ('KZ', 'KZ', 'Q232', 'Kazakhstan', 'iso_entry'),
  ('GL', 'GL', 'Q223', 'Greenland', 'iso_entry'), ('CA', 'CA', 'Q16', 'Canada', 'iso_entry'), ('PL', 'PL', 'Q36', 'Poland', 'iso_entry'), ('AT', 'AT', 'Q40', 'Austria', 'iso_entry'),
  ('SK', 'SK', 'Q214', 'Slovakia', 'iso_entry'), ('BY', 'BY', 'Q184', 'Belarus', 'iso_entry'),
  ('AR', 'AR', 'Q414', 'Argentina', 'iso_entry'), ('ZM', 'ZM', 'Q953', 'Zambia', 'iso_entry'), ('ZW', 'ZW', 'Q954', 'Zimbabwe', 'iso_entry');
INSERT INTO countries (key, item, name, kind, valid_from, valid_until) VALUES
  ('XK', 'Q1246', 'Kosovo', 'de_facto_state', '2008-02-17', NULL),
  ('x-northern-cyprus', 'Q23681', 'Northern Cyprus', 'de_facto_state', '1983-11-15', NULL),
  ('x-artsakh', 'Q244165', 'Artsakh', 'de_facto_state', '1991-09-02', '2023-12-31');
-- the GADM loader's statements, as it writes them into the staged mirror release: each GID_0 unit a region of the
-- mirror and the country it reads the code as under the 'gadm' view. The mirror leaves out GADM's Caspian Sea, as the
-- canon's releases do: a release states its universe as data
CREATE TEMP TABLE gadm_gid0 (k text, c text);
INSERT INTO gadm_gid0 VALUES
  ('DNK', 'DK'), ('SWE', 'SE'), ('GBR', 'GB'), ('USA', 'US'), ('ITA', 'IT'), ('IRL', 'IE'), ('NOR', 'NO'), ('FIN', 'FI'),
  ('EST', 'EE'), ('MDA', 'MD'), ('AUS', 'AU'), ('SEN', 'SN'), ('GMB', 'GM'), ('EGY', 'EG'), ('ZZZ', 'x-rest-of-world'), ('UKR', 'UA'),
  ('RUS', 'RU'), ('SRB', 'RS'), ('XKO', 'XK'), ('ALB', 'AL'), ('MKD', 'MK'), ('MAR', 'MA'), ('ESH', 'EH'), ('ESP', 'ES'),
  ('CHN', 'CN'), ('TWN', 'TW'), ('CYP', 'CY'), ('XAD', 'GB'), ('ZNC', 'x-northern-cyprus'), ('IND', 'IN'), ('Z01', 'IN'), ('PAK', 'PK'),
  ('Z06', 'PK'), ('AZE', 'AZ'), ('ARM', 'AM'), ('IRN', 'IR'), ('REU', 'RE'), ('FRA', 'FR'), ('ATA', 'AQ'), ('SDN', 'SD'),
  ('KAZ', 'KZ'), ('GRL', 'GL'), ('CAN', 'CA'), ('ZMB', 'ZM'), ('ZWE', 'ZW'), ('AUT', 'AT'), ('SVK', 'SK'), ('POL', 'PL'),
  ('BLR', 'BY');
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (1, 'gadm-4.1 (fixture)', 'provisional', '2022-07-16', pov('gadm'));
INSERT INTO canon_release_editions (release_id, provider_id, pin, left_out) VALUES (1, 1, md5('4.1'), '{XCA}');
INSERT INTO canon_regions (external_id) SELECT 'mirror:' || k FROM gadm_gid0;
INSERT INTO attributions (release_id, pov_id, region_id, country_id) SELECT 1, pov('gadm'), crid('mirror:' || k), ccid(c) FROM gadm_gid0;
SELECT expect('base-001 one brick per leaf unit', seed_bricks()::text, '88');
SELECT expect('base-002 the mirror: a Stage 1 region per GID_0 unit the loader states (49: the Caspian is left out) and a Stage 2 one per GID_1 unit under it (83), each its country under the gadm view', mirror_provider(1::smallint)::text, '132');
SELECT derive_release(1::smallint) > 0;
SELECT build_canon_shapes(1::smallint) > 0;
UPDATE canon_releases SET state = 'live' WHERE id = 1;
SELECT t_views_due() >= 0 AS views_derived \gset
SELECT expect('base-003 the mirror is the release readers read; the neutral view reads it as its loader does', (current_release() = 1 AND neutral_pov() = pov('canon'))::text || '/' || coalesce((SELECT string_agg(c.key, ',') FROM region_countries(1::smallint, (SELECT region_id FROM canon_region_releases WHERE release_id = 1 AND name = 'Denmark' LIMIT 1), neutral_pov()) x JOIN countries c ON c.id = x.country_id), 'none'), 'true/DK');
INSERT INTO world_views (name, description, kind) VALUES ('Test view', 'fixture regions grouping the mirror''s leaves', 'grouping') RETURNING id AS wv \gset
INSERT INTO regions (world_view_id, name) VALUES (:wv, 'Zealand'), (:wv, 'Scania'), (:wv, 'London'), (:wv, 'Mohave County'), (:wv, 'Rome'), (:wv, 'Dublin');
INSERT INTO region_members (region_id, canon_external_id)
SELECT r.id, 'mirror:' || k FROM regions r JOIN (VALUES ('Zealand', 'DNK.1_1'), ('Scania', 'SWE.1_1'), ('London', 'GBR.1_1'),
  ('Mohave County', 'USA.1_1'), ('Rome', 'ITA.1_1'), ('Dublin', 'IRL.1_1')) m(n, k) ON m.n = r.name WHERE r.world_view_id = :wv;
-- the members' commit derived the view; no writer calls a derivation
UPDATE regions SET geom = region_ground_geom(id), geom_area_km2 = geo_area_km2(region_ground_geom(id)) WHERE world_view_id = :wv;
SELECT id AS zealand FROM regions WHERE name = 'Zealand' \gset
SELECT id AS scania FROM regions WHERE name = 'Scania' \gset
SELECT id AS london_r FROM regions WHERE name = 'London' \gset
SELECT id AS mohave FROM regions WHERE name = 'Mohave County' \gset
SELECT id AS rome_r FROM regions WHERE name = 'Rome' \gset
SELECT crid('mirror:DNK.1_1') AS c_zealand, crid('mirror:SWE.1_1') AS c_scania, crid('mirror:GBR.1_1') AS c_london,
       crid('mirror:USA.1_1') AS c_mohave, crid('mirror:ITA.1_1') AS c_rome \gset
