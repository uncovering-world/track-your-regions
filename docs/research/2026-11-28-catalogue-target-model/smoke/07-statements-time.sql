-- smoke/07-statements-time.sql: Statements, the gate and what is shown (model.sql § 8 and § 14), time: the fields a
-- time asks for, the gate on a time, a dated closure, a yearly season, an end in one kind, first dates and changes,
-- and the facts on a place.
-- It runs under the provider's mirror, before the canon's first release. Its cases that read the canon's releases are
-- in smoke/20-statements.sql.
-- It holds ADR-0140, ADR-0182, ADR-0218.
-- Cases statements-219 to statements-288, statements-370.
-- It needs nothing from earlier files but smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- ---------------------------------------------------------------- the fields a time asks for
-- Notre-Dame de Paris closed after the fire of 15 April 2019 and reopened on 7 December 2024. Places of worship states
-- the closure; a closure is asked of a curator
BEGIN;
SELECT t_place() AS j_nd \gset
SELECT t_record(4, 'Q7200011', :j_nd) AS j_nd_rec \gset
SELECT t_say(:j_nd_rec, 'name', 'Notre-Dame de Paris');
SELECT t_say(:j_nd_rec, 'location', pt(2.3499, 48.8530));
COMMIT;
SELECT t_arrive(:j_nd_rec, 'accepted');
SELECT t_say(:j_nd_rec, 'closure', NULL, NULL, '2019-04-15', '2024-12-07', rsn => 'fire') AS j_nd_cl \gset
SELECT expect('statements-219 the closure waits for a curator', (SELECT status FROM claim_versions WHERE id = :j_nd_cl) || '/' || (SELECT ask FROM queue WHERE version_id = :j_nd_cl), 'proposed/proposal');
SELECT t_answer(:j_nd_cl, 'accepted');
SELECT expect('statements-220 accepted: closed in 2020, open in 2025, and still a place of worship in 2020', (SELECT (closed_days @> d('2020-06-01')) || '/' || (closed_days @> d('2025-06-01')) FROM places WHERE id = :j_nd) || '/' || offered(:j_nd, 4, d('2020-06-01')), 'true/false/true');
-- a field the registry does not hold is refused: its claim takes no datatype (23502)
SELECT expect_error('statements-221 there is no field "closed": a closure is one', format('SELECT t_say(%s, %L)', :j_nd_rec, 'closed'), '23502');
SELECT expect_error('statements-222 nor "used": a use is', format('SELECT t_say(%s, %L, %L)', :j_nd_rec, 'used', 'cathedral'), '23502');
SELECT expect_error('statements-223 nor "dedication": what it is dedicated to is an item', format('SELECT t_say(%s, %L, %L)', :j_nd_rec, 'dedication', 'Our Lady'), '23502');
SELECT t_say(t_cur(:j_nd), 'dedicated_to', 'Q7200012', skey => 'Q7200012') AS j_v3 \gset
SELECT expect('statements-224 a curator states whom it is dedicated to (fixture item)', (SELECT status FROM claim_versions WHERE id = NULLIF(:'j_v3', '')::int), 'accepted');
-- Sceilg Mhichil is open to landings from mid-May to the end of September (fixture dates); a season is a code, and a
-- season said in words is its rule
BEGIN;
SELECT t_place() AS j_skel \gset
SELECT t_say(t_cur(:j_skel), 'name', 'Sceilg Mhichil');
SELECT t_say(t_cur(:j_skel), 'location', pt(-10.5394, 51.7700));
COMMIT;
SELECT t_say(t_cur(:j_skel), 'season', 'open:05-15/09-30', skey => 'landings') AS j_v4 \gset
SELECT expect('statements-225 a curator states its season', (SELECT status FROM claim_versions WHERE id = NULLIF(:'j_v4', '')::int), 'accepted');
SELECT expect_error('statements-226 a season in words is not a season code', format('SELECT t_say(%s, %L, %L, skey => %L)', t_cur(:j_skel), 'season', 'May to October', 'words'), '23514');
SELECT t_say(t_cur(:j_skel), 'season_rule', 'Landings from mid-May to the end of September, weather permitting') AS j_v5 \gset
SELECT expect('statements-227 it is the season''s rule', (SELECT status FROM claim_versions WHERE id = NULLIF(:'j_v5', '')::int), 'accepted');
-- Hagia Sophia: a church, a mosque from 1453, a museum from 1935, a mosque again from 2020: each period its own statement
BEGIN;
SELECT t_place() AS j_hs \gset
SELECT t_say(t_cur(:j_hs), 'name', 'Hagia Sophia');
SELECT t_say(t_cur(:j_hs), 'location', pt(28.9802, 41.0086));
SELECT t_say(t_cur(:j_hs), 'use', 'church', NULL, '0537', '1453-05-29', skey => 'church');
SELECT t_say(t_cur(:j_hs), 'use', 'mosque', NULL, '1453-05-29', '1934-11-24', skey => 'mosque-1453');
SELECT t_say(t_cur(:j_hs), 'use', 'museum', NULL, '1935-02-01', '2020-07-23', skey => 'museum');
SELECT t_say(t_cur(:j_hs), 'use', 'mosque', NULL, '2020-07-24', skey => 'mosque-2020');
COMMIT;
SELECT expect('statements-228 Hagia Sophia is shown a mosque in 1500, a museum in 1950, a mosque today', (SELECT string_agg(coalesce((SELECT string_agg(value_text, '+') FROM shown_claims WHERE place_id = :j_hs AND field = 'use' AND shown_days @> dd), '-'), ',' ORDER BY dd) FROM unnest(ARRAY[d('1500-01-01'), d('1950-01-01'), today_day()]) dd), 'mosque,museum,mosque');
-- Nelson's Pillar in Dublin, designed by William Wilkins
BEGIN;
SELECT t_place() AS j_nelson \gset
SELECT t_say(t_cur(:j_nelson), 'name', 'Nelson''s Pillar');
SELECT t_say(t_cur(:j_nelson), 'location', pt(-6.2603, 53.3498));
SELECT t_say(t_cur(:j_nelson), 'stood', NULL, NULL, '1809', '1966-03-08', rsn => 'destroyed');
SELECT t_say(t_cur(:j_nelson), 'maker', 'William Wilkins', skey => 'William Wilkins', rl => 'architect') AS j_nelson_mk \gset
COMMIT;
SELECT expect('statements-229 a maker is stated with a role', (SELECT status || '/' || role FROM claim_versions WHERE id = :j_nelson_mk), 'accepted/architect');
-- Frick Madison: the Frick Collection in the Breuer building from 18 March 2021 to 3 March 2024. The museum stood
-- there; the building stands
BEGIN;
SELECT t_place() AS j_frick \gset
SELECT t_record(2, 'Q7200013', :j_frick) AS j_frick_rec \gset
SELECT t_say(:j_frick_rec, 'name', 'Frick Madison');
SELECT t_say(:j_frick_rec, 'location', pt(-73.9638, 40.7735));
SELECT t_say(:j_frick_rec, 'stood', NULL, 2, '2021-03-18', '2024-03-03', rsn => 'closed');
COMMIT;
SELECT t_arrive(:j_frick_rec, 'accepted');
SELECT expect('statements-230 Frick Madison was an art museum in 2022 and is none today; the building stands', offered(:j_frick, 2, d('2022-06-01')) || '/' || offered(:j_frick, 2, today_day()) || '/' || (SELECT stood_days @> today_day() FROM places WHERE id = :j_frick), 'true/false/true');

-- ---------------------------------------------------------------- the gate on a time
-- a gated source's first stood date fills what nobody said, and asks nothing
BEGIN;
SELECT t_place() AS j_sv \gset
SELECT t_record(4, 'Q7200014', :j_sv) AS j_sv_rec \gset
SELECT t_say(:j_sv_rec, 'name', 'St. Vitus Cathedral');
SELECT t_say(:j_sv_rec, 'location', pt(14.4005, 50.0909));
COMMIT;
SELECT t_arrive(:j_sv_rec, 'accepted');
SELECT t_say(:j_sv_rec, 'stood', NULL, NULL, '1344') AS j_sv_st \gset
SELECT expect('statements-231 Places of worship''s "since 1344" is the first date said, and passes', (SELECT status FROM claim_versions WHERE id = :j_sv_st) || '/' || (SELECT count(*) FROM queue WHERE version_id = :j_sv_st), 'accepted/0');
-- the statue of Edward Colston in Bristol, 1895 until it was pulled down on 7 June 2020. Wikidata's statement of that
-- end would hide a monument offered today, so it waits
BEGIN;
SELECT t_place() AS j_colston \gset
SELECT t_record(6, 'Q7200015', :j_colston) AS j_colston_rec \gset
SELECT t_say(:j_colston_rec, 'name', 'Statue of Edward Colston');
SELECT t_say(:j_colston_rec, 'location', pt(-2.5958, 51.4535));
COMMIT;
SELECT t_arrive(:j_colston_rec, 'accepted');
SELECT t_record(12, 'Q7200015') AS j_colston_wd \gset
SELECT t_say(:j_colston_wd, 'stood', NULL, NULL, '1895', '2020-06-07', rsn => 'removed') AS j_colston_st \gset
SELECT expect('statements-232 the end waits for a curator, and the statue is still offered', (SELECT status FROM claim_versions WHERE id = :j_colston_st) || '/' || (SELECT ask FROM queue WHERE version_id = :j_colston_st) || '/' || offered(:j_colston, 6, today_day()), 'proposed/proposal/true');
-- the Hamburger Bahnhof was a railway terminus from 1847 to 1884, a museum since; Wikidata's station dates would hide
-- the art museum
BEGIN;
SELECT t_place() AS j_hbf \gset
SELECT t_record(2, 'Q7200016', :j_hbf) AS j_hbf_rec \gset
SELECT t_say(:j_hbf_rec, 'name', 'Hamburger Bahnhof');
SELECT t_say(:j_hbf_rec, 'location', pt(13.3720, 52.5283));
COMMIT;
SELECT t_arrive(:j_hbf_rec, 'accepted');
SELECT t_say(t_record(12, 'Q7200016'), 'stood', NULL, NULL, '1847', '1884', rsn => 'closed') AS j_hbf_st \gset
SELECT expect('statements-233 the station''s end is held and asked, and the museum is offered', (SELECT status FROM claim_versions WHERE id = :j_hbf_st) || '/' || (SELECT ask FROM queue WHERE version_id = :j_hbf_st) || '/' || offered(:j_hbf, 2, today_day()), 'proposed/proposal/true');
-- a gated source's own first stood that ends: a mural painted over in 2024 (fixture artwork and dates). The fill
-- passes only what hides nothing
BEGIN;
SELECT t_place() AS j_mural \gset
SELECT t_record(3, 'Q7200017', :j_mural) AS j_mural_rec \gset
SELECT t_say(:j_mural_rec, 'name', 'A mural painted over in 2024 (fixture)');
SELECT t_say(:j_mural_rec, 'location', pt(-0.0760, 51.5245));
COMMIT;
SELECT t_arrive(:j_mural_rec, 'accepted');
SELECT t_say(:j_mural_rec, 'stood', NULL, NULL, '1990', '2024-05-01', rsn => 'removed') AS j_mural_st \gset
SELECT expect('statements-234 Public art''s end of its own mural is held, though it is the first date said', (SELECT status FROM claim_versions WHERE id = :j_mural_st) || '/' || offered(:j_mural, 3, today_day()), 'proposed/true');
-- the Lenin statue on Bessarabska Square in Kyiv, 1946 until 8 December 2013. "Removed" restated as "destroyed" is a
-- new version, and its word is shown
BEGIN;
SELECT t_place() AS j_lenin \gset
SELECT t_say(t_cur(:j_lenin), 'name', 'Lenin monument, Bessarabska Square');
SELECT t_say(t_cur(:j_lenin), 'location', pt(30.5216, 50.4417));
SELECT t_say(t_cur(:j_lenin), 'stood', NULL, NULL, '1946', '2013-12-08', rsn => 'removed');
COMMIT;
SELECT t_say(t_cur(:j_lenin), 'stood', NULL, NULL, '1946', '2013-12-08', rsn => 'destroyed') AS j_lenin_v2 \gset
SELECT expect('statements-235 the ending word changes by a new version, and the new word is shown', (:'j_lenin_v2' <> '')::text || '/' || (SELECT string_agg(reason, ',') FROM shown_claims WHERE place_id = :j_lenin AND field = 'stood'), 'true/destroyed');
SELECT expect_error('statements-236 an ending word outside the vocabulary is refused', format('SELECT t_say(%s, %L, NULL, NULL, %L, %L, rsn => %L)', t_cur(:j_lenin), 'stood', '1946', '2013-12-08', 'toppled'), '23514');
-- the Jeddah Tower is a tower from its opening, fixture 2030; Machu Picchu is a World Heritage Site from 1983
BEGIN;
SELECT t_place() AS j_jt \gset
SELECT t_record(7, 'Q7200018', :j_jt) AS j_jt_rec \gset
SELECT t_say(:j_jt_rec, 'name', 'Jeddah Tower');
SELECT t_say(:j_jt_rec, 'location', pt(39.0829, 21.7340));
COMMIT;
SELECT t_arrive(:j_jt_rec, 'accepted');
SELECT day_label(today_day() + 1200) AS j_jt_from, today_day() + 1600 AS j_jt_after \gset
SELECT t_say(:j_jt_rec, 'stood', NULL, NULL, :'j_jt_from') AS j_jt_st \gset
SELECT expect('statements-237 a start in the future would hide a tower offered today, so it waits', (SELECT status FROM claim_versions WHERE id = :j_jt_st), 'proposed');
SELECT t_answer(:j_jt_st, 'accepted');
SELECT expect('statements-238 accepted: the Jeddah Tower is no tower to visit today, and is one once it stands', offered(:j_jt, 7, today_day()) || '/' || offered(:j_jt, 7, :j_jt_after), 'false/true');
BEGIN;
SELECT t_place() AS j_mp \gset
SELECT t_record(1, '7206', :j_mp) AS j_mp_rec \gset
SELECT t_say(:j_mp_rec, 'name', 'Historic Sanctuary of Machu Picchu');
SELECT t_say(:j_mp_rec, 'location', pt(-72.5450, -13.1631));
SELECT t_say(:j_mp_rec, 'listed', NULL, 1, '1983');
COMMIT;
SELECT expect('statements-239 in 1980 Machu Picchu stood but was not yet listed, so not offered; today it is', (SELECT (stood_days @> d('1980-06-01'))::text FROM places WHERE id = :j_mp) || '/' || (SELECT listed_days @> d('1980-06-01') FROM memberships WHERE place_id = :j_mp AND kind_id = 1) || '/' || offered(:j_mp, 1, d('1980-06-01')) || '/' || offered(:j_mp, 1, today_day()), 'true/false/false/true');

-- the World Heritage Centre's page is the UNESCO link built from the site's whc id, never an official website the url
-- datatype accepts any host, so whc.unesco.org is taken as Machu Picchu's website
SELECT expect_error('statements-240 UNESCO''s page is not the sanctuary''s website', format('SELECT t_say(%s, %L, %L, skey => %L)', t_cur(:j_mp), 'website', 'https://whc.unesco.org/en/list/274/', 'whc'), '23514');

-- a criterion, a Danger List stay and an inscribed area are World Heritage's, never Places of worship's (Notre-Dame's
-- record) criterion, danger and area_ha are any kind's membership, and source_kinds lets Places of worship speak of
-- kind 4
SELECT expect('statements-241 Places of worship states no criterion, danger stay or area', (SELECT string_agg(t_try(s), ',') FROM unnest(ARRAY[format('SELECT t_say(%s, %L, %L, 4, skey => %L)', :j_nd_rec, 'criterion', 'i', 'i'), format('SELECT t_say(%s, %L, NULL, 4, %L)', :j_nd_rec, 'danger', '2019'), format('SELECT t_say(%s, %L, %L, 4)', :j_nd_rec, 'area_ha', '1.5')]) s), '23514,23514,23514');

-- a credit carries the keys a credit line reads, and no other (ADR-0182) the picture datatype checks only that the
-- credit is an object, so {"foo": 1} is a credit
SELECT expect_error('statements-242 a credit of unknown keys is refused', format('SELECT t_say(%s, %L, %L, cr => %L)', t_cur(:j_mp), 'picture', 'https://commons.wikimedia.org/wiki/Special:FilePath/Machu_Picchu_fixture.jpg', '{"foo": 1}'), '23514');

-- folds screens depicts (#2485, @tyr/shared/commemorates: a subject's role, "women"): the Neptune Fountain in Berlin
-- shows the four rivers as women (fixture items)
BEGIN;
SELECT t_place() AS j_neptun \gset
SELECT t_say(t_cur(:j_neptun), 'name', 'Neptune Fountain');
SELECT t_say(t_cur(:j_neptun), 'location', pt(13.4067, 52.5193));
COMMIT;
-- claim_versions_value_in_domain gives depicts no role (role IS NULL)
SELECT t_say(t_cur(:j_neptun), 'depicts', 'Q7200034', skey => 'Q7200034', rl => 'women') AS j_v22 \gset
SELECT expect('statements-243 the fountain depicts the Rhine as a woman', (SELECT status || '/' || role FROM claim_versions WHERE id = NULLIF(:'j_v22', '')::int), 'accepted/women');

-- the Venus of Willendorf was found at Willendorf, a spot no catalogue place holds (fixture item)
BEGIN;
SELECT t_work() AS j_venus \gset
SELECT t_say(t_cur_work(:j_venus), 'name', 'Venus of Willendorf');
COMMIT;
-- found_at is place-valued only, so a find site with no place row cannot be said
SELECT t_say(t_record(12, 'Q7200126', NULL, :j_venus), 'found_at_item', 'Q7200035') AS j_v23_src \gset
SELECT t_say(t_cur_work(:j_venus), 'found_at_item', 'Q7200035', ans => :j_v23_src) AS j_v23 \gset
SELECT expect('statements-244 the Venus was found at Willendorf, an item (Wikidata''s, which a curator adopts)', (SELECT status FROM claim_versions WHERE id = NULLIF(:'j_v23', '')::int), 'accepted');

-- ---------------------------------------------------------------- a dated closure
-- the Pergamon Museum, Berlin: closed from 23 October 2023, reopening the year after the suite's. Art Museums (gated) states it; a curator
-- answers; the museum stays offered, marked closed, and a visit made during the closure is kept as a visit.
BEGIN;
SELECT t_place() AS d_perg \gset
SELECT t_record(2, 'Q444000060', :d_perg) AS d_perg_rec \gset
SELECT t_say(:d_perg_rec, 'name', 'Pergamon Museum');
SELECT t_say(:d_perg_rec, 'location', pt(13.3966, 52.5212));
SELECT t_say(:d_perg_rec, 'stood', NULL, NULL, '1910');
COMMIT;
SELECT t_arrive(:d_perg_rec, 'accepted');
SELECT t_say(:d_perg_rec, 'closure', NULL, NULL, '2023-10-23', (:this_year + 1)::text) AS d_perg_cl \gset
SELECT expect('statements-245 a closure is a proposal a curator answers', (SELECT ask FROM queue WHERE version_id = :d_perg_cl), 'proposal');
SELECT t_answer(:d_perg_cl, 'accepted');
SELECT expect('statements-246 closed until next year: still offered, marked closed, open again the year after',
  offered(:d_perg, 2, today_day()) || '/' || (SELECT (closed_days @> today_day())::text FROM memberships WHERE place_id = :d_perg AND kind_id = 2)
  || '/' || (SELECT (closed_days @> d((:this_year + 2) || '-01-01'))::text FROM places WHERE id = :d_perg), 'true/true/false');
INSERT INTO visits (user_id, place_id) VALUES (2, :d_perg) RETURNING id AS d_perg_visit \gset
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:d_perg_visit, '2025-06');
SELECT expect('statements-247 a visit during a closure is a visit', (SELECT count(*)::text FROM visit_trips WHERE visit_id = :d_perg_visit), '1');
-- Notre-Dame de Paris, closed 15 April 2019 to 7 December 2024: an ungated source's closure is asked too
BEGIN;
SELECT t_place() AS d_nd \gset
SELECT t_record(12, 'Q444000021', :d_nd) AS d_nd_rec \gset
SELECT t_say(:d_nd_rec, 'name', 'Notre-Dame de Paris');
COMMIT;
SELECT t_say(:d_nd_rec, 'closure', NULL, NULL, '2019-04-15', '2024-12-07') AS d_nd_cl \gset
SELECT expect('statements-248 an ungated source''s closure waits for a curator', (SELECT status FROM claim_versions WHERE id = :d_nd_cl), 'proposed');

-- ---------------------------------------------------------------- a yearly season
-- Sceilg Mhichil: open mid-May to the end of September; a window over the new year is one statement; month 13 is no month
BEGIN;
SELECT t_place() AS d_sk \gset
SELECT t_record(12, 'Q444000022', :d_sk) AS d_sk_rec \gset
SELECT t_say(:d_sk_rec, 'name', 'Sceilg Mhichil');
COMMIT;
SELECT t_say(:d_sk_rec, 'season', 'open:05-15/09-30', skey => 'open:05-15/09-30') AS d_sk1 \gset
SELECT t_say(:d_sk_rec, 'season', 'closed:11-01/03-31', skey => 'closed:11-01/03-31') AS d_sk2 \gset
SELECT expect('statements-249 two windows, one over the new year, each asked', (SELECT string_agg(status, ',') FROM claim_versions WHERE id IN (:d_sk1, :d_sk2)), 'proposed,proposed');
SELECT expect_error('statements-250 month 13 is refused', format('SELECT t_say(%s, %L, %L, skey => %L)', :d_sk_rec, 'season', 'open:13-01/02-01', 'x'), '23514');

-- ---------------------------------------------------------------- an end in one kind
-- Frick Madison: the Frick Collection showed there from 18 March 2021 to 3 March 2024; the Breuer building stands
BEGIN;
SELECT t_place() AS d_frick \gset
SELECT t_record(2, 'Q444000026', :d_frick) AS d_frick_rec \gset
SELECT t_say(:d_frick_rec, 'name', 'Frick Madison');
SELECT t_say(:d_frick_rec, 'location', pt(-73.9636, 40.7735));
COMMIT;
SELECT t_arrive(:d_frick_rec, 'accepted');
SELECT t_say(:d_frick_rec, 'stood', NULL, 2, '2021-03-18', '2024-03-03', skey => '1', rsn => 'closed') AS d_frick_v \gset
SELECT expect('statements-251 the end of a shown museum waits; it stays offered meanwhile', (SELECT status FROM claim_versions WHERE id = :d_frick_v) || '/' || offered(:d_frick, 2, today_day()), 'proposed/true');
SELECT t_answer(:d_frick_v, 'accepted');
SELECT expect('statements-252 closed as a museum in 2024: offered in 2023, not today; the building stands; the card reads closed',
  offered(:d_frick, 2, d('2023-06-01')) || '/' || offered(:d_frick, 2, today_day()) || '/' || (SELECT (stood_days @> today_day())::text FROM places WHERE id = :d_frick)
  || '/' || (SELECT reason || ' ' || valid_until FROM shown_claims WHERE place_id = :d_frick AND field = 'stood'), 'true/false/true/closed 2024-03-03');
INSERT INTO visits (user_id, place_id) VALUES (2, :d_frick) RETURNING id AS d_frick_visit \gset
INSERT INTO visit_trips (visit_id, trip_date) VALUES (:d_frick_visit, '2025');
SELECT expect('statements-253 a 2025 trip to the building is not refused', (SELECT count(*)::text FROM visit_trips WHERE visit_id = :d_frick_visit), '1');
-- the Museum of San Marco, Florence: a museum (Art Museums) in a convent church (Places of worship)
BEGIN;
SELECT t_place() AS d_sm \gset
SELECT t_record(2, 'Q444000027', :d_sm) AS d_sm2 \gset
SELECT t_record(4, 'Q444000027', :d_sm) AS d_sm4 \gset
SELECT t_say(:d_sm2, 'name', 'Museum of San Marco');
SELECT t_say(:d_sm2, 'location', pt(11.2590, 43.7781));
COMMIT;
SELECT t_arrive(:d_sm2, 'accepted');
SELECT t_arrive(:d_sm4, 'accepted');
SELECT t_answer(t_say(:d_sm2, 'closure', NULL, 2, '2025-01', (:this_year + 1)::text, skey => '1'), 'accepted');
SELECT expect('statements-254 a pause in one kind: marked closed in Art Museums only, offered in both',
  (SELECT (closed_days @> today_day())::text FROM memberships WHERE place_id = :d_sm AND kind_id = 2) || '/' || (SELECT (closed_days @> today_day())::text FROM memberships WHERE place_id = :d_sm AND kind_id = 4)
  || '/' || offered(:d_sm, 2, today_day()) || '/' || offered(:d_sm, 4, today_day()), 'true/false/true/true');
SELECT t_answer(t_say(:d_sm2, 'stood', NULL, 2, '1869', '2025-06', skey => '1', rsn => 'closed'), 'accepted');
SELECT expect('statements-255 an end in one kind: out of Art Museums, still in Places of worship', offered(:d_sm, 2, today_day()) || '/' || offered(:d_sm, 4, today_day()), 'false/true');

-- ---------------------------------------------------------------- the ending words, restated
BEGIN;
SELECT t_place() AS d_bar \gset
SELECT t_record(12, 'Q444000024', :d_bar) AS d_bar_rec \gset
SELECT t_say(:d_bar_rec, 'name', 'Fixture fountain');
SELECT t_say(:d_bar_rec, 'stood', NULL, NULL, '1939', '1951', skey => '1', rsn => 'removed');
COMMIT;
SELECT expect_error('statements-256 a misspelt ending is refused', format('SELECT t_say(%s, %L, NULL, NULL, %L, %L, skey => %L, rsn => %L)', :d_bar_rec, 'stood', '1939', '1951', '1', 'demolised'), '23514');
SELECT t_say(:d_bar_rec, 'stood', NULL, NULL, '1939', '1951', skey => '1', rsn => 'destroyed') AS d_bar_v2 \gset
SELECT expect('statements-257 removed restated as destroyed is a new version, shown', (:'d_bar_v2' <> '')::text || '/' || (SELECT reason FROM shown_claims WHERE place_id = :d_bar AND field = 'stood'), 'true/destroyed');

-- ---------------------------------------------------------------- first dates and changes
-- the Hamburger Bahnhof: Wikidata dates the station's end (1906); the museum is open
BEGIN;
SELECT t_place() AS d_hbf \gset
SELECT t_record(2, 'Q444000030', :d_hbf) AS d_hbf_rec \gset
SELECT t_say(:d_hbf_rec, 'name', 'Hamburger Bahnhof');
SELECT t_say(:d_hbf_rec, 'location', pt(13.3720, 52.5283));
COMMIT;
SELECT t_arrive(:d_hbf_rec, 'accepted');
SELECT t_say(t_record(12, 'Q444000030', :d_hbf), 'stood', NULL, NULL, '1847', '1906', skey => '1') AS d_hbf_end \gset
SELECT expect('statements-258 an ungated source''s end of a shown place is asked; offered meanwhile', (SELECT ask FROM queue WHERE version_id = :d_hbf_end) || '/' || offered(:d_hbf, 2, today_day()), 'proposal/true');
SELECT t_say(:d_hbf_rec, 'stood', NULL, NULL, '1996', NULL, skey => '1') AS d_hbf_fill \gset
SELECT t_say(:d_hbf_rec, 'stood', NULL, NULL, '1996-11', NULL, skey => '1') AS d_hbf_change \gset
SELECT expect('statements-259 a gated source''s first date passes, a change of it is asked', (SELECT status FROM claim_versions WHERE id = :d_hbf_fill) || '/' || (SELECT status FROM claim_versions WHERE id = :d_hbf_change), 'accepted/proposed');

-- ---------------------------------------------------------------- two coordinates and a pin
-- Messene: two normal-rank coordinates on one item; the commit stands and the queue asks
BEGIN;
SELECT t_place() AS d_mes \gset
SELECT t_record(12, 'Q444000032', :d_mes) AS d_mes_rec \gset
SELECT t_say(:d_mes_rec, 'name', 'Ancient Messene');
SELECT t_say(:d_mes_rec, 'location', pt(21.92, 37.18), skey => '1');
SELECT t_say(:d_mes_rec, 'location', pt(21.98, 37.30), skey => '2');
COMMIT;
INSERT INTO questions (ask, place_id, version_id, other_version_id, opener, evidence)
SELECT 'pin', :d_mes, min(v.id), max(v.id), 'pass', '{"km": 13.8}'
  FROM claim_versions v JOIN claims c ON c.id = v.claim_id WHERE c.record_id = :d_mes_rec AND c.field = 'location';
SELECT expect('statements-260 two coordinates are asked, and so is the pin', (SELECT string_agg(ask, ',' ORDER BY ask) FROM queue WHERE place_id = :d_mes), 'overlap,pin');

-- ---------------------------------------------------------------- makers and kind facts on a place
-- the Arc de Triomphe: architects Jean Chalgrin (Wikidata, P84) and Jean-Arnaud Raymond (a curator, from the card)
BEGIN;
SELECT t_place() AS d_arc \gset
SELECT t_record(6, 'Q444000033', :d_arc) AS d_arc_rec \gset
SELECT t_say(:d_arc_rec, 'name', 'Arc de Triomphe');
SELECT t_say(:d_arc_rec, 'maker', 'Jean Chalgrin', skey => 'Q444000034', rl => 'architect') AS d_arc_mk \gset
COMMIT;
SELECT t_say(t_cur(:d_arc), 'maker', 'Jean-Arnaud Raymond', skey => 'Q444000035', rl => 'architect') AS d_arc_cmk \gset
SELECT t_say(t_cur(:d_arc), 'dedicated_to', 'Q444000036', skey => 'Q444000036') AS d_arc_ded \gset
SELECT t_say(t_cur(:d_arc), 'commemorates', 'Q444000037', skey => 'Q444000037') AS d_arc_com \gset
SELECT expect('statements-261 a place''s makers with their role, by a source and by a curator; a dedication and a commemoration',
  (SELECT status FROM claim_versions WHERE id = :d_arc_mk) || '/' || (SELECT status FROM claim_versions WHERE id = :d_arc_cmk)
  || '/' || (SELECT string_agg(DISTINCT role, ',') FROM shown_claims WHERE place_id = :d_arc AND field = 'maker')
  || '/' || (SELECT string_agg(status, ',') FROM claim_versions WHERE id IN (:d_arc_ded, :d_arc_com)), 'accepted/accepted/architect/accepted,accepted');

-- ---------------------------------------------------------------- a buffer zone
BEGIN;
SELECT t_place() AS d_bz \gset
SELECT t_record(1, '9996', :d_bz) AS d_bz_rec \gset
SELECT t_say(:d_bz_rec, 'name', 'Fixture site with a buffer zone');
SELECT t_say(:d_bz_rec, 'outline', ST_AsText(ST_MakeEnvelope(2.30, 48.80, 2.40, 48.90, 4326)));
COMMIT;
SELECT t_say(:d_bz_rec, 'buffer_outline', ST_AsText(ST_MakeEnvelope(2.25, 48.75, 2.45, 48.95, 4326)), 1) AS d_bz_v \gset
SELECT expect('statements-262 a buffer zone is its own outline in the World Heritage kind', (SELECT status FROM claim_versions WHERE id = :d_bz_v), 'accepted');

-- a gated source's coordinate refined by under 250 m in the same leaf, nearer no other offered place, passes as a short
-- move (ADR-0140 d1); anything else is asked
BEGIN;
SELECT t_place(8110) AS g_p9 \gset
SELECT t_record(4, 'Q8190110', :g_p9) AS g_p9_rec \gset
SELECT t_say(:g_p9_rec, 'name', 'Fixture church (statements)');
SELECT t_say(:g_p9_rec, 'location', pt(12.0000, 55.6000));
SELECT t_say(:g_p9_rec, 'admission', 'admitted', 4);
SELECT t_arrive(:g_p9_rec, 'accepted');
SELECT settle_now();
SELECT t_run(4);
SELECT t_say(:g_p9_rec, 'location', pt(12.0006, 55.6001)) AS g_p9_v2 \gset
SELECT expect('statements-263 a 40 m refinement in one leaf passes as a short move, its class kept', (SELECT status || '/' || passed_as FROM claim_versions WHERE id = :g_p9_v2), 'accepted/short-move');
SELECT settle_now();
SELECT expect('statements-264 and it is the pin', (SELECT ST_AsText(location) FROM places WHERE id = :g_p9), 'POINT(12.0006 55.6001)');
SELECT t_say(:g_p9_rec, 'location', pt(12.0050, 55.6001)) AS g_p9_v3 \gset
SELECT expect('statements-265 a move of 280 m is asked', (SELECT status || '/' || coalesce(passed_as, '-') FROM claim_versions WHERE id = :g_p9_v3), 'proposed/-');
SELECT t_place(8111) AS g_edge \gset
SELECT t_record(4, 'Q8190111', :g_edge) AS g_edge_rec \gset
SELECT t_say(:g_edge_rec, 'name', 'Fixture church on Jutland''s edge');
SELECT t_say(:g_edge_rec, 'location', pt(10.9997, 56.0000));
SELECT t_arrive(:g_edge_rec, 'accepted');
SELECT t_say(:g_edge_rec, 'location', pt(11.0003, 56.0000)) AS g_edge_v \gset
SELECT expect('statements-266 a 37 m move across into Zealand is asked', (SELECT status FROM claim_versions WHERE id = :g_edge_v), 'proposed');
-- nearer no other offered place is measured on the sphere: in Alta, at 70 N, the Northern Lights Cathedral refined 80 m
-- east, toward the town square, which stands 55 m from the new point, is asked, though a degree of longitude there is a
-- third of the equator's; Alta Church refined as far with nothing near passes
SELECT t_place() AS g_alta \gset
SELECT t_place() AS g_alta_ch \gset
SELECT t_place() AS g_alta_sq \gset
SELECT t_record(4, 'Q8190370', :g_alta) AS g_alta_rec, t_record(4, 'Q8190371', :g_alta_ch) AS g_alta_ch_rec, t_record(9, 'Q8190372', :g_alta_sq) AS g_alta_sq_rec \gset
SELECT t_say(:g_alta_rec, 'name', 'Northern Lights Cathedral (fixture)'), t_say(:g_alta_rec, 'location', pt(23.2714, 69.9675)),
       t_say(:g_alta_rec, 'admission', 'admitted', 4),
       t_say(:g_alta_ch_rec, 'name', 'Alta Church (fixture)'), t_say(:g_alta_ch_rec, 'location', pt(23.3170, 69.9745)),
       t_say(:g_alta_ch_rec, 'admission', 'admitted', 4),
       t_say(:g_alta_sq_rec, 'name', 'Alta town square (fixture)'), t_say(:g_alta_sq_rec, 'location', pt(23.2747, 69.9671)),
       t_say(:g_alta_sq_rec, 'type', 'square', 9);
SELECT t_arrive(:g_alta_rec, 'accepted'), t_arrive(:g_alta_ch_rec, 'accepted'), t_arrive(:g_alta_sq_rec, 'accepted');
SELECT settle_now();
SELECT t_run(4);
SELECT t_say(:g_alta_rec, 'location', pt(23.2734, 69.9673)) AS g_alta_v, t_say(:g_alta_ch_rec, 'location', pt(23.3190, 69.9743)) AS g_alta_ch_v \gset
SELECT expect('statements-370 an 80 m refinement is asked where another offered place stands nearer the new point, measured at its latitude (the Northern Lights Cathedral, the town square 55 m off), and passes with nothing near (Alta Church)',
  (SELECT status || '/' || coalesce(passed_as, '-') FROM claim_versions WHERE id = :g_alta_v) || '|' || (SELECT status || '/' || coalesce(passed_as, '-') FROM claim_versions WHERE id = :g_alta_ch_v)
  || '|' || offered(:g_alta_sq, 9, today_day()),
  'proposed/-|accepted/short-move|true');
SELECT t_place(8112) AS g_c \gset
SELECT t_place(8113) AS g_n \gset
SELECT t_record(4, 'Q8190112', :g_c) AS g_c_rec \gset
SELECT t_record(4, 'Q8190113', :g_n) AS g_n_rec \gset
SELECT t_say(:g_c_rec, 'name', 'Fixture church'), t_say(:g_c_rec, 'location', pt(11.6000, 55.6000));
SELECT t_say(:g_n_rec, 'name', 'Fixture chapel beside it'), t_say(:g_n_rec, 'location', pt(11.6003, 55.6000));
SELECT t_arrive(:g_c_rec, 'accepted'), t_arrive(:g_n_rec, 'accepted');
SELECT settle_now();
SELECT t_say(:g_c_rec, 'location', pt(11.6005, 55.6000)) AS g_c_v \gset
SELECT expect('statements-267 a 31 m move onto the offered chapel beside it is asked', (SELECT status FROM claim_versions WHERE id = :g_c_v), 'proposed');
ROLLBACK;

-- a curator states where a work or an event is held, an arrival point and a class's pair by hand, or answers a source's
-- proposal of one, naming it (ADR-0218 d7)
BEGIN;
SELECT t_place(8115) AS g_venue \gset
SELECT t_say(t_cur(:g_venue), 'name', 'Fixture gallery');
SELECT t_work() AS g_w \gset
SELECT t_say(t_cur_work(:g_w), 'name', 'Fixture altarpiece');
SELECT t_say(t_cur_work(:g_w), 'held_at', :g_venue::text, skey => 'own') AS g_w_own \gset
SELECT expect('statements-268 a curator''s own "held at", no source''s proposal behind it, stands', (SELECT status || ':' || (answers_version_id IS NULL) FROM claim_versions WHERE id = :g_w_own), 'accepted:true');
SELECT t_place(8116) AS g_cls \gset
SELECT t_say(t_cur(:g_cls), 'name', 'Nuraghe');
SELECT t_say(t_cur(:g_cls), 'is_class');
SELECT t_place(8117) AS g_nur \gset
SELECT t_say(t_cur(:g_nur), 'name', 'Su Nuraxi di Barumini'), t_say(t_cur(:g_nur), 'location', pt(8.9906, 39.7059));
SELECT t_say(t_cur(:g_nur), 'part_of', :g_cls::text, skey => 'c', rl => 'member') AS g_nur_pair \gset
SELECT expect('statements-269 a curator makes Su Nuraxi one of the nuraghi by hand', (SELECT status FROM claim_versions WHERE id = :g_nur_pair), 'accepted');
SELECT t_arrival(t_cur(:g_nur), 'gate', pt(8.9890, 39.7060), 'ticket_office', 'Ticket office') AS g_nur_gate \gset
SELECT expect('statements-270 a curator''s own arrival point stands', (SELECT status FROM claim_versions WHERE id = :g_nur_gate), 'accepted');
SELECT t_say(t_record(12, 'Q8190115', NULL, :g_w), 'held_at', :g_venue::text, skey => 'v') AS g_w_src \gset
SELECT t_say(t_cur_work(:g_w), 'held_at', :g_venue::text, skey => 'v', ans => :g_w_src) AS g_w_cur \gset
SELECT expect('statements-271 once a source proposes it, the curator''s same answer stands', (SELECT status FROM claim_versions WHERE id = :g_w_cur), 'accepted');
SELECT t_say(t_cur(:g_nur), 'held_at', :g_venue::text, skey => 'none', wd => true) AS g_nur_none \gset
SELECT expect('statements-272 a curator''s "no value" needs no source', (SELECT status FROM claim_versions WHERE id = :g_nur_none), 'accepted');
ROLLBACK;

-- Yellowstone's arrival points have a role and a name, are proposed and answered (ADR-0218 d7); the navigation link
-- leads to the main one, else the only one, else the pin; the pin never moves
BEGIN;
SELECT t_place(8120) AS g_yell \gset
SELECT t_record(12, 'Q8190120', :g_yell) AS g_yell_wd \gset
SELECT t_say(:g_yell_wd, 'name', 'Yellowstone National Park');
SELECT t_say(:g_yell_wd, 'location', pt(-110.5885, 44.4280));
SELECT t_record(13, 'node/8190120', :g_yell) AS g_yell_osm \gset
SELECT t_arrive(:g_yell_osm, 'accepted');
SELECT t_arrival(:g_yell_wd, 'north', pt(-110.7008, 45.0290), 'entrance', 'North Entrance') AS g_north \gset
SELECT t_arrival(:g_yell_osm, 'albright', pt(-110.6995, 44.9765), 'visitor_centre', 'Albright Visitor Center') AS g_albright \gset
SELECT expect('statements-273 a source''s arrival points are proposed, each with its role and name', (SELECT string_agg(status || ':' || role || ':' || value_text, ',' ORDER BY id) FROM claim_versions WHERE id IN (:g_north, :g_albright)), 'proposed:entrance:North Entrance,proposed:visitor_centre:Albright Visitor Center');
SELECT t_answer(:g_north, 'accepted'), t_answer(:g_albright, 'accepted');
SELECT settle_now();
SELECT expect('statements-274 with two and no main one, the navigation link leads to the pin', ST_AsText(navigation_point(:g_yell)), 'POINT(-110.5885 44.428)');
SELECT t_rank(:g_yell_wd, 'arrival_point', 'preferred', NULL, 'north');
SELECT settle_now();
SELECT expect('statements-275 the main one leads the link, and the pin stays in the park', ST_AsText(navigation_point(:g_yell)) || '/' || (SELECT ST_AsText(location) FROM places WHERE id = :g_yell), 'POINT(-110.7008 45.029)/POINT(-110.5885 44.428)');
SELECT t_rank(:g_yell_osm, 'arrival_point', 'preferred', NULL, 'albright');
SELECT expect('statements-276 two main arrival points (as a merge leaves them) are taken, and the older one leads the link', ST_AsText(navigation_point(:g_yell)), 'POINT(-110.7008 45.029)');
SELECT expect_error('statements-277 an arrival point has a role', format('SELECT t_arrival(%s, %L, %L, NULL, %L)', :g_yell_wd, 'west', pt(-111.1043, 44.6574), 'West Entrance'), '23514');
SELECT t_place(8121) AS g_sk \gset
SELECT t_record(12, 'Q8190121', :g_sk) AS g_sk_rec \gset
SELECT t_say(:g_sk_rec, 'name', 'Sceilg Mhichíl'), t_say(:g_sk_rec, 'location', pt(-10.5390, 51.7720));
SELECT t_arrival(:g_sk_rec, 'landing', pt(-10.5375, 51.7700), 'landing', 'Blind Man''s Cove') AS g_sk_v \gset
SELECT t_answer(:g_sk_v, 'accepted');
SELECT expect('statements-278 the only arrival point leads the link', ST_AsText(navigation_point(:g_sk)), 'POINT(-10.5375 51.77)');
ROLLBACK;

-- a gated source's first date never replaces another source's shown one (Cologne Cathedral's 1880 beside Wikidata's
-- 1248); it fills only where the place shows none
BEGIN;
SELECT t_place(8125) AS g_kd \gset
SELECT t_record(12, 'Q8190125', :g_kd) AS g_kd_wd \gset
SELECT t_say(:g_kd_wd, 'name', 'Cologne Cathedral (fixture)');
SELECT t_say(:g_kd_wd, 'stood', NULL, NULL, '1248', skey => 'built');
SELECT t_record(4, 'Q8190125', :g_kd) AS g_kd_pw \gset
SELECT t_arrive(:g_kd_pw, 'accepted');
SELECT t_say(:g_kd_pw, 'stood', NULL, NULL, '1880', skey => 'built') AS g_kd_v \gset
SELECT expect('statements-279 Places of worship''s 1880 is asked, Wikidata''s 1248 stays shown', (SELECT status || '/' || coalesce(passed_as, '-') FROM claim_versions WHERE id = :g_kd_v) || '/' || (SELECT string_agg(lower(shown_days)::text, ',') FROM shown_claims WHERE place_id = :g_kd AND field = 'stood'), 'proposed/-/' || d('1248'));
SELECT t_place(8126) AS g_chap \gset
SELECT t_record(4, 'Q8190126', :g_chap) AS g_chap_pw \gset
SELECT t_say(:g_chap_pw, 'name', 'Fixture chapel');
SELECT t_arrive(:g_chap_pw, 'accepted');
SELECT t_say(:g_chap_pw, 'stood', NULL, NULL, '1900', skey => 'built') AS g_chap_v \gset
SELECT expect('statements-280 a first date where the place shows none fills it', (SELECT status || '/' || passed_as FROM claim_versions WHERE id = :g_chap_v), 'accepted/first-date');
ROLLBACK;

-- why a coordinate is approximate
BEGIN;
SELECT t_place(8183) AS g_e1 \gset
SELECT t_place(8184) AS g_e2 \gset
SELECT t_place(8185) AS g_e3 \gset
SELECT t_record(12, 'Q8190183', :g_e1) AS g_e1_rec \gset
SELECT t_record(12, 'Q8190184', :g_e2) AS g_e2_rec \gset
SELECT t_record(12, 'Q8190185', :g_e3) AS g_e3_rec \gset
SELECT t_say(:g_e1_rec, 'name', 'Etchmiadzin Cathedral'), t_say(:g_e1_rec, 'location', pt(44.2905, 40.1621));
SELECT t_say(:g_e2_rec, 'name', 'A chapel of the Mother See (fixture)'), t_say(:g_e2_rec, 'location', pt(44.2905, 40.1621));
SELECT t_say(:g_e3_rec, 'name', 'Saint Hripsime Church'), t_say(:g_e3_rec, 'location', pt(44.3095, 40.1665));
SELECT expect('statements-281 two churches on one coordinate are approximate because they share it; a precise one is not', coalesce(record_coordinate_approximate(:g_e1_rec), '-') || '/' || coalesce(record_coordinate_approximate(:g_e3_rec), '-'), 'shared/-');
ROLLBACK;

-- the rough-point card is asked once in a part's lifetime (#2243)
BEGIN;
SELECT t_place(8187) AS g_rough \gset
SELECT t_say(t_cur(:g_rough), 'name', 'A station on a rough point (fixture)');
INSERT INTO questions (ask, place_id, opener) VALUES ('rough', :g_rough, 'pass') RETURNING id AS g_rq \gset
SELECT expect('statements-282 the rough point is asked', (SELECT count(*) FROM queue WHERE question_id = :g_rq)::text, '1');
UPDATE questions SET answer = 'kept', answered_by = 1, answered_at = now(), closed_at = now() WHERE id = :g_rq;
SELECT expect('statements-283 answered, it is asked no more', (SELECT count(*) FROM queue WHERE question_id = :g_rq)::text, '0');
SELECT expect_error('statements-284 and never opened again for the place', format('INSERT INTO questions (ask, place_id, opener) VALUES (%L, %s, %L)', 'rough', :g_rough, 'pass'), '23505');
ROLLBACK;

-- Olivenza, the canon's special place, by its kind of claim, its why and the claimant
BEGIN;
SELECT t_place(8188) AS g_oli \gset
SELECT t_record(14, 'place/olivenza-fixture', :g_oli) AS g_oli_rec \gset
SELECT t_say(:g_oli_rec, 'name', 'Olivenza and Táliga');
SELECT t_say(:g_oli_rec, 'type', 'paper_claim', 10);
SELECT t_say(:g_oli_rec, 'subtitle', 'Spain holds it; Portugal has claimed it since 1801 and not pressed the claim');
SELECT t_say(:g_oli_rec, 'claimed_by', 'PT', NULL, '1801', skey => 'PT');
SELECT settle_now();
SELECT expect('statements-285 a special place is typed from the canon''s list, its why is its subtitle, and the claim a dated statement', (SELECT type FROM memberships WHERE place_id = :g_oli AND kind_id = 10) || '/' || (SELECT subtitle FROM places WHERE id = :g_oli) || '/' || (SELECT value_code || ' since ' || valid_from FROM shown_claims WHERE place_id = :g_oli AND field = 'claimed_by'), 'paper_claim/Spain holds it; Portugal has claimed it since 1801 and not pressed the claim/PT since 1801');
SELECT expect_error('statements-286 a kind of special place the canon does not name is refused', format('SELECT t_say(%s, %L, %L, 10)', :g_oli_rec, 'type', 'enclave'), '23514');
ROLLBACK;

-- A name that is an item id: the label service's answer for an item with no
-- label is no name, and the database refuses it; the run leaves it out and the record's other statements stand
BEGIN;
SELECT t_place(8199) AS g_qn \gset
SELECT t_record(12, 'Q8190199', :g_qn) AS g_qn_rec \gset
SELECT expect_error('statements-287 a name that is an item id is refused', format('SELECT t_say(%s, %L, %L)', :g_qn_rec, 'name', 'Q8190199'), '23514');
SELECT t_say(:g_qn_rec, 'location', pt(12.3000, 55.7000));
SELECT settle_now();
SELECT expect('statements-288 left out, the record''s coordinate stands and the place shows no name', (SELECT ST_AsText(location) || '/' || coalesce(name, '-') FROM places WHERE id = :g_qn), 'POINT(12.3 55.7)/-');
ROLLBACK;
