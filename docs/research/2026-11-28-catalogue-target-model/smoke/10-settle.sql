-- smoke/10-settle.sql: Placement, the dirty set and settle (model.sql § 11 and § 15): what a commit derives, a place's
-- ground and its regions, memberships, fame and crowding.
-- It runs under the provider's mirror, before the canon's first release. Its cases that read the canon's releases are
-- in smoke/23-settle-*.sql.
-- It holds ADR-0172, ADR-0197, ADR-0207, ADR-0217, ADR-0218, ADR-0219, ADR-0225.
-- Cases settle-001 to settle-091, settle-364, settle-624.
-- It needs from earlier files:
--   smoke/01-base.sql: the variables :rome_r, :scania, :wv
--   smoke/02-time.sql: the helper t_rule; the temporary table q_places; the variable :placing_trav
--   smoke/06-entities-sources.sql: the variables :q_bldg, :q_bldg_b
-- and smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- settle makes its work tables once a session, as the settle role, and every commit empties them, so a later commit
-- makes none and a table a session made is never read as settle's
BEGIN;
SELECT t_say(t_cur(:q_bldg), 'subtitle', 'fixture town hall, curator''s subtitle');
COMMIT;
SELECT expect('settle-001 a commit''s settle leaves its work tables in the session, the settle role''s and empty',
  (SELECT string_agg(c.relname || ':' || pg_get_userbyid(c.relowner) || ':' || pg_relation_size(c.oid), ',' ORDER BY c.relname)
     FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relname IN ('settle_shown', 'settle_edges'))
  || '/' || (SELECT subtitle FROM places WHERE id = :q_bldg),
  'settle_edges:tyr_settle:0,settle_shown:tyr_settle:0/fixture town hall, curator''s subtitle');

-- folds Settle ("correct only under READ COMMITTED: state and assert the isolation level")
BEGIN ISOLATION LEVEL REPEATABLE READ;
SELECT t_say(t_cur(:q_bldg), 'subtitle', 'written under repeatable read');
SELECT expect_error('settle-002 settle refuses to run under REPEATABLE READ', 'SELECT settle_now()', '25000');
ROLLBACK;

-- the placement read here is the canon's, under the GADM mirror. a view is imported again; the import points the region
-- key at the new region, and the curator's placement follows with its value untouched. A fixture view of its own, far
-- from every other fixture (two boxes round Tristan da Cunha), removed at the end
INSERT INTO world_views (name, description) VALUES ('Fixture view (imported twice)', 'fixture regions') RETURNING id AS q_wv \gset
-- each import's island is drawn as a member's cut
SELECT w_draw(:q_wv, 'Fixture island (first import)', box(-12.40, -37.15, -12.20, -37.03)) AS q_r_old \gset
SELECT w_draw(:q_wv, 'Fixture island (second import)', box(-12.40, -37.15, -12.20, -37.03)) AS q_r_new \gset
INSERT INTO region_keys (region_id, world_view_id, label) VALUES (:q_r_old, :q_wv, 'Fixture island') RETURNING id AS q_key \gset
BEGIN;
SELECT t_place() AS q_beach \gset
INSERT INTO q_places VALUES (:q_beach, 'placed by a curator');
SELECT t_say(t_cur(:q_beach), 'name', 'Fixture beach');
SELECT t_say(t_cur(:q_beach), 'placed_in', :q_key::text, skey => 'island') AS q_beach_v \gset
COMMIT;
SELECT expect('settle-003 placed by the curator on the first import''s region', (SELECT string_agg(r.name || ':' || pr.cause, ',') FROM place_view_regions pr JOIN regions r ON r.id = pr.region_id WHERE pr.place_id = :q_beach AND r.world_view_id = :q_wv), 'Fixture island (first import):curator');
BEGIN;
UPDATE region_keys SET region_id = :q_r_new WHERE id = :q_key;
DELETE FROM regions WHERE id = :q_r_old;
COMMIT;
SELECT expect('settle-004 the re-import re-points the key: the placement follows, the curator''s version untouched',
  (SELECT string_agg(r.name || ':' || pr.cause, ',') FROM place_view_regions pr JOIN regions r ON r.id = pr.region_id WHERE pr.place_id = :q_beach AND r.world_view_id = :q_wv)
  || '/' || (SELECT (retracted_at IS NULL AND value_region_key = :q_key)::text FROM claim_versions WHERE id = :q_beach_v) || '/' || (SELECT count(*) FROM queue WHERE version_id = :q_beach_v),
  'Fixture island (second import):curator/true/0');
DELETE FROM world_views WHERE id = :q_wv;

-- the placement half of Q29 is the canon's, under the GADM mirror. a curator makes Santa Maria in Cosmedin by hand: its
-- tyr identifier, its name, its point and an admission, with no source's record. It is offered in its kind and placed
-- in Rome by its point
BEGIN;
SELECT t_place() AS q_cosmedin \gset
INSERT INTO q_places VALUES (:q_cosmedin, 'made by hand');
SELECT t_say(t_cur(:q_cosmedin), 'name', 'Santa Maria in Cosmedin');
SELECT t_say(t_cur(:q_cosmedin), 'location', pt(12.4817, 41.8881));
SELECT t_say(t_cur(:q_cosmedin), 'type', 'church', 4);
SELECT t_say(t_cur(:q_cosmedin), 'admission', 'admitted', 4, rsn => 'curator-created');
COMMIT;
SELECT expect('settle-005 a place made by hand is offered in its kind and placed by its point',
  (SELECT (value = :'q_cosmedin')::text FROM identifiers WHERE place_id = :q_cosmedin AND scheme = 'tyr') || '/' || offered(:q_cosmedin, 4, today_day())
  || '/' || (SELECT string_agg(pr.how, ',') FROM t_region_places(:rome_r) pr WHERE pr.place_id = :q_cosmedin),
  'true/true/point');

-- the two items of the town hall (Q1) turn out to be two buildings; a curator separates item B; its record follows its
-- identifier, and each place shows its own
BEGIN;
SELECT t_place() AS q_bldg2 \gset
INSERT INTO q_places VALUES (:q_bldg2, 'separated');
WITH m AS (UPDATE identifiers SET place_id = :q_bldg2 WHERE place_id = :q_bldg AND value = 'Q' || (7450000 + :q_bldg) RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, moved_by) SELECT id, :q_bldg, :q_bldg2, 'separation', 1 FROM m;
COMMIT;
SELECT expect('settle-006 separated: each place its own record, name and standing; the curator''s subtitle stays with the first',
  (SELECT name || ' ' || day_label(lower(stood_days)) || ' ' || coalesce(subtitle, '-') FROM places WHERE id = :q_bldg) || ' | '
  || (SELECT name || ' ' || day_label(lower(stood_days)) || ' ' || coalesce(subtitle, '-') FROM places WHERE id = :q_bldg2)
  || ' | ' || (SELECT (place_id = :q_bldg2)::text FROM records WHERE id = :q_bldg_b),
  'Fixture town hall (item A) 1850-01-01 fixture town hall, curator''s subtitle | Fixture town hall (item B) 1851-01-01 - | true');

-- the pair rows in Q33's digest are the canon placement's, under the GADM mirror (the stored pair). settling every
-- place of this block in one batch, and then each alone, gives what they hold already, and rewrites no place and no
-- membership
CREATE TEMP VIEW q_state AS
SELECT md5(coalesce((SELECT string_agg(concat_ws('|', p.id, p.name, p.other_names, p.description, p.description_source, p.description_adapted,
                                                 p.subtitle, p.picture_url, p.picture_credit, p.wikipedia_url, ST_AsText(p.location), p.stood_days,
                                                 p.has_parts, p.shape, t_countries(p.id), p.proposed_name), ';' ORDER BY p.id)
                       FROM places p WHERE p.id IN (SELECT id FROM q_places)), '')
           || coalesce((SELECT string_agg(concat_ws('|', m.place_id, m.kind_id, m.state, m.listed_days, m.offered_days,
                                                    m.type, m.tier, m.crowded), ';' ORDER BY m.place_id, m.kind_id)
                          FROM memberships m WHERE m.place_id IN (SELECT id FROM q_places)), '')
           || coalesce((SELECT string_agg(concat_ws('|', w.whole_id, w.leaf_id, w.depth, w.leaf_days), ';' ORDER BY w.whole_id, w.leaf_id)
                          FROM whole_leaves w WHERE w.whole_id IN (SELECT id FROM q_places)), '')
           || coalesce((SELECT string_agg(concat_ws('|', r.place_id, r.region_id, r.cause, r.days), ';' ORDER BY r.place_id, r.region_id, r.cause)
                          FROM place_view_regions r WHERE r.place_id IN (SELECT id FROM q_places)), '')) AS content,
       (SELECT string_agg(xmin::text, ',' ORDER BY id) FROM places WHERE id IN (SELECT id FROM q_places))
       || '|' || (SELECT string_agg(xmin::text, ',' ORDER BY place_id, kind_id) FROM memberships WHERE place_id IN (SELECT id FROM q_places)) AS written;
SELECT content AS q_content, written AS q_written FROM q_state \gset
BEGIN;
SELECT mark_places(ARRAY(SELECT id FROM q_places));
COMMIT;
SELECT expect('settle-007 one batch over every place here settles to what each holds, and rewrites none',
  ((SELECT content FROM q_state) = :'q_content')::text || '/' || ((SELECT written FROM q_state) = :'q_written'), 'true/true');
SELECT 'BEGIN', format('SELECT mark_places(ARRAY[%s])', id), 'COMMIT' FROM q_places ORDER BY id \gexec
SELECT expect('settle-008 and so does each place settled alone',
  ((SELECT content FROM q_state) = :'q_content')::text || '/' || ((SELECT written FROM q_state) = :'q_written'), 'true/true');

-- for every place here, each cached column of a card or a list row is the value shown today, and each membership's type
-- and tier are its shown ones
SELECT expect('settle-009 every cached column is the value shown today: none differs',
  (SELECT count(*) FROM places p
     CROSS JOIN LATERAL (
       SELECT max(s.value_text) FILTER (WHERE s.field = 'name') AS name, max(s.value_text) FILTER (WHERE s.field = 'description') AS description,
              max(s.source_id) FILTER (WHERE s.field = 'description') AS dsrc, max(s.value_text) FILTER (WHERE s.field = 'subtitle') AS subtitle,
              max(s.value_text) FILTER (WHERE s.field = 'picture') AS picture_url, (array_agg(s.credit) FILTER (WHERE s.field = 'picture'))[1] AS picture_credit,
              max(s.value_text) FILTER (WHERE s.field = 'wikipedia_url') AS wikipedia_url,
              (array_agg(s.value_geom) FILTER (WHERE s.field = 'location'))[1] AS location
         FROM shown_claims s WHERE s.place_id = p.id AND s.kind_key = 0 AND s.shown_days @> today_day()) x
    WHERE p.id IN (SELECT id FROM q_places)
      AND ((p.name, p.description, p.description_source, p.subtitle, p.picture_url, p.picture_credit, p.wikipedia_url)
           IS DISTINCT FROM (x.name, x.description, x.dsrc, x.subtitle, x.picture_url, x.picture_credit, x.wikipedia_url)
           OR (NOT p.has_parts AND coalesce(ST_AsText(p.location), '-') <> coalesce(ST_AsText(x.location), '-'))))
  || '/' || (SELECT count(*) FROM memberships m
     CROSS JOIN LATERAL (
       SELECT max(s.value_code) FILTER (WHERE s.field = 'type') AS type, max(s.value_code) FILTER (WHERE s.field = 'tier') AS tier
         FROM shown_claims s WHERE s.place_id = m.place_id AND s.kind_key = m.kind_id) x
    WHERE m.place_id IN (SELECT id FROM q_places) AND m.state <> 'waiting' AND (m.type, m.tier) IS DISTINCT FROM (x.type, x.tier))
  || '/' || (SELECT count(*) FROM places WHERE id IN (SELECT id FROM q_places) AND picture_url IS NOT NULL),
  '0/0/7');
DROP VIEW q_state;

-- ---------------------------------------------------------------- a settle of places spread over the views
-- the placement is the canon's, under the GADM mirror settle's ground steps (countries, placement, what lies within
-- what, the crowding pins) run only where the ground moved: six places in six regions, settled again with nothing
-- changed, are not placed again; marked with their ground (a region write's drain, mark_all), they are placed again in
-- the same regions
BEGIN;
SELECT t_run(12);
CREATE TEMP TABLE uspread AS SELECT s.*, t_place() AS id FROM (VALUES
  (1, 'Tower of London', -0.0761, 51.5081), (2, 'Kronborg', 12.6216, 56.0390), (3, 'Malmöhus Castle', 12.9887, 55.6044),
  (4, 'Pantheon', 12.4768, 41.8986), (5, 'Trinity College Library', -6.2567, 53.3439),
  (6, 'Arizona Route 66 Museum', -114.0530, 35.1890)) s(k, nm, lon, lat);
ALTER TABLE uspread ADD COLUMN rec int;
UPDATE uspread SET rec = t_record(12, 'Q' || (7350000 + k), id);
SELECT count(t_say(rec, 'name', nm)), count(t_say(rec, 'location', pt(lon, lat))) FROM uspread;
COMMIT;
SELECT expect('settle-010 six places, each in its region', (SELECT string_agg(r.name, ',' ORDER BY u.k) FROM uspread u JOIN place_view_regions pr ON pr.place_id = u.id AND pr.cause = 'point' JOIN regions r ON r.id = pr.region_id AND r.world_view_id = :wv), 'London,Zealand,Scania,Rome,Dublin,Mohave County');
SELECT string_agg(pr.ctid::text || pr.xmin::text, ',' ORDER BY pr.place_id, pr.region_id, pr.cause) AS spread_rows FROM place_canon pr WHERE pr.place_id IN (SELECT id FROM uspread) \gset
SELECT md5(string_agg(pr::text, ',' ORDER BY pr.place_id, pr.region_id, pr.cause)) AS spread_md5 FROM place_view_regions pr WHERE pr.place_id IN (SELECT id FROM uspread) \gset
SELECT string_agg(xmin::text, ',' ORDER BY id) AS spread_px FROM places WHERE id IN (SELECT id FROM uspread) \gset
BEGIN;
SELECT mark_places(ARRAY(SELECT id FROM uspread));
COMMIT;
SELECT expect('settle-011 settled again with nothing changed: no place written, none placed again', ((SELECT string_agg(pr.ctid::text || pr.xmin::text, ',' ORDER BY pr.place_id, pr.region_id, pr.cause) FROM place_canon pr WHERE pr.place_id IN (SELECT id FROM uspread)) = :'spread_rows')::text || '/' || ((SELECT string_agg(xmin::text, ',' ORDER BY id) FROM places WHERE id IN (SELECT id FROM uspread)) = :'spread_px'), 'true/true');
BEGIN;
SELECT mark_places(ARRAY(SELECT id FROM uspread), true);
COMMIT;
SELECT expect('settle-012 marked with their ground: placed again, in the same regions', ((SELECT string_agg(pr.ctid::text || pr.xmin::text, ',' ORDER BY pr.place_id, pr.region_id, pr.cause) FROM place_canon pr WHERE pr.place_id IN (SELECT id FROM uspread)) = :'spread_rows')::text || '/' || ((SELECT md5(string_agg(pr::text, ',' ORDER BY pr.place_id, pr.region_id, pr.cause)) FROM place_view_regions pr WHERE pr.place_id IN (SELECT id FROM uspread)) = :'spread_md5'), 'false/true');

-- ---------------------------------------------------------------- the crowding count
-- Here nine fixture churches in Valletta (fixture points within 1 km of one another; editions are fixture numbers),
-- then two better-known ones arriving about 100 m from the least known; the kind's after-step scores the fame
-- (the fame step, ADR-0172), and the least known is the eleventh: crowded out (ten within 10 km, crowd_limit 10).
BEGIN;
SELECT t_run(4);
CREATE TEMP TABLE uch AS SELECT s.*, t_place() AS id FROM (VALUES
  (1, 14.5145, 35.8980, 30), (2, 14.5133, 35.8996, 28), (3, 14.5097, 35.8963, 25), (4, 14.5113, 35.8975, 20),
  (5, 14.5108, 35.8962, 18), (6, 14.5106, 35.8964, 16), (7, 14.5148, 35.8987, 14), (8, 14.5064, 35.8917, 12),
  (9, 14.5121, 35.8985, 5)) s(k, lon, lat, editions);
ALTER TABLE uch ADD COLUMN rec int;
UPDATE uch SET rec = t_record(4, 'Q' || (7340000 + k), id);
SELECT count(t_say(rec, 'name', 'Valletta fixture church ' || k)), count(t_say(rec, 'location', pt(lon, lat))),
       count(t_say(rec, 'type', 'church', 4)), count(t_say(rec, 'editions', editions::text)), count(t_say(rec, 'admission', 'admitted', 4)) FROM uch;
COMMIT;
BEGIN;
SELECT count(*) FROM (SELECT t_arrive(rec, 'accepted') FROM uch) x;
COMMIT;
SELECT t_score_fame(4) >= 9;
SELECT expect('settle-013 the least known of nine has eight better-known churches within 10 km (findn''s count) and is shown', (SELECT count(*) FROM uch o JOIN membership_fame mo ON mo.place_id = o.id AND mo.kind_id = 4 JOIN places po ON po.id = o.id
          JOIN uch t ON t.k = 9 JOIN membership_fame mt ON mt.place_id = t.id AND mt.kind_id = 4 JOIN places pt_ ON pt_.id = t.id
         WHERE o.k <> 9 AND mo.fame > mt.fame AND ST_DWithin(po.location::geography, pt_.location::geography, 10000)) || '/' || (SELECT count(*) FILTER (WHERE m.crowded) FROM memberships m JOIN uch u ON u.id = m.place_id WHERE m.kind_id = 4), '8/0');
BEGIN;
SELECT t_run(4);
INSERT INTO uch (k, lon, lat, editions, id) VALUES (10, 14.5130, 35.8988, 40, t_place()), (11, 14.5112, 35.8982, 35, t_place());
UPDATE uch SET rec = t_record(4, 'Q' || (7340000 + k), id) WHERE k > 9;
SELECT count(t_say(rec, 'name', 'Valletta fixture church ' || k)), count(t_say(rec, 'location', pt(lon, lat))),
       count(t_say(rec, 'type', 'church', 4)), count(t_say(rec, 'editions', editions::text)), count(t_say(rec, 'admission', 'admitted', 4)) FROM uch WHERE k > 9;
COMMIT;
BEGIN;
SELECT count(*) FROM (SELECT t_arrive(rec, 'accepted') FROM uch WHERE k > 9) x;
COMMIT;
SELECT expect('settle-014 two better-known arrivals accepted, not scored yet: no one is crowded out', (SELECT count(*) FILTER (WHERE m.crowded) || '/' || count(*) FILTER (WHERE f.fame IS NULL) FROM memberships m JOIN uch u ON u.id = m.place_id
   LEFT JOIN membership_fame f ON f.place_id = m.place_id AND f.kind_id = m.kind_id WHERE m.kind_id = 4), '0/2');
SELECT t_score_fame(4) >= 2;
SELECT expect('settle-015 scored: the least known, now eleventh, is crowded out; the tenth stays', (SELECT string_agg(u.k::text, ',' ORDER BY u.k) FROM memberships m JOIN uch u ON u.id = m.place_id WHERE m.kind_id = 4 AND m.crowded) || '/' || (SELECT count(*) FILTER (WHERE NOT m.crowded) FROM memberships m JOIN uch u ON u.id = m.place_id WHERE m.kind_id = 4), '9/10');
SELECT string_agg(xmin::text, ',' ORDER BY place_id) AS eleven_mx FROM memberships WHERE place_id IN (SELECT id FROM uch) \gset
BEGIN;
SELECT mark_places(ARRAY(SELECT id FROM uch));
COMMIT;
SELECT expect('settle-016 settling the eleven again moves nothing (the invariant tests under two commits)', ((SELECT string_agg(xmin::text, ',' ORDER BY place_id) FROM memberships WHERE place_id IN (SELECT id FROM uch)) = :'eleven_mx')::text, 'true');
-- the rivals are read as far as a neighbour's own neighbours reach, on the sphere: Helsinki Cathedral arrives (east of
-- the 0.2-degree cell line at 24.9 E), 8 km from Tapiola Church, whose better-known neighbours are the cathedral and
-- Espoo Cathedral, 9 km west of it and 16 km from the arrival; at 60 N a degree of longitude is half the equator's, so
-- only a reach widened at its latitude finds Espoo's. Editions are fixture numbers
BEGIN;
SELECT t_run(4);
CREATE TEMP TABLE hel AS SELECT s.*, t_place() AS id FROM (VALUES
  ('Helsinki Cathedral (fixture)', 24.9522, 60.1705, 60), ('Tapiola Church (fixture)', 24.8062, 60.1768, 25),
  ('Espoo Cathedral (fixture)', 24.6565, 60.2049, 40)) s(nm, lon, lat, editions);
ALTER TABLE hel ADD COLUMN rec int;
UPDATE hel SET rec = t_record(4, 'Q' || (7349000 + (SELECT count(*) FROM hel o WHERE o.nm <= hel.nm)), id);
SELECT count(t_say(rec, 'name', nm)), count(t_say(rec, 'location', pt(lon, lat))), count(t_say(rec, 'type', 'church', 4)),
       count(t_say(rec, 'editions', editions::text)), count(t_say(rec, 'admission', 'admitted', 4)) FROM hel;
SELECT count(*) FROM (SELECT t_arrive(rec, 'accepted') FROM hel WHERE nm <> 'Helsinki Cathedral (fixture)') x;
SELECT settle_now();
SELECT t_score_fame(4) >= 3;
SELECT settle_now();
SELECT m.better_near AS hel_before FROM memberships m JOIN hel h ON h.id = m.place_id AND h.nm = 'Tapiola Church (fixture)' WHERE m.kind_id = 4 \gset
SELECT t_arrive(rec, 'accepted') FROM hel WHERE nm = 'Helsinki Cathedral (fixture)';
SELECT settle_now();
SELECT expect('settle-364 an arrival recounts its neighbours against their own neighbours, as far as they reach at their latitude: Helsinki Cathedral accepted, Tapiola Church counts it and Espoo Cathedral, 16 km west of the arrival, as better known',
  :'hel_before' || '/' || (SELECT m.better_near FROM memberships m JOIN hel h ON h.id = m.place_id AND h.nm = 'Tapiola Church (fixture)' WHERE m.kind_id = 4)
  || '/' || (SELECT string_agg(m.state, ',' ORDER BY h.nm) FROM memberships m JOIN hel h ON h.id = m.place_id WHERE m.kind_id = 4),
  '1/2/admitted,admitted,admitted');
ROLLBACK;

-- ---------------------------------------------------------------- § 4 findings that had no probe file
-- the daily job catches up: last run four days ago, a curator's fixture chapel stood until the day before yesterday;
-- the job marks it today (the watermark is restored afterwards)
SELECT coalesce((SELECT day::text FROM bounds_watermark WHERE job = 'mark_bounds_passed'), 'none') AS due_mark \gset
BEGIN;
SELECT t_place() AS u11 \gset
SELECT t_say(t_cur(:u11), 'name', 'Fixture chapel (taken down the day before yesterday)');
SELECT t_say(t_cur(:u11), 'stood', NULL, NULL, '1990', day_label(today_day() - 2));
COMMIT;
BEGIN;
INSERT INTO bounds_watermark (job, day) VALUES ('mark_bounds_passed', today_day() - 4) ON CONFLICT (job) DO UPDATE SET day = EXCLUDED.day;
SELECT mark_bounds_passed() >= 1;
SELECT expect('settle-017 a job that missed three days marks the end that fell in them', (SELECT count(*) FROM dirty_places WHERE txid = pg_current_xact_id() AND place_id = :u11)::text || '/' || (SELECT day - today_day() FROM bounds_watermark WHERE job = 'mark_bounds_passed'), '1/0');
COMMIT;
SELECT :'due_mark' = 'none' AS due_none \gset
\if :due_none
DELETE FROM bounds_watermark WHERE job = 'mark_bounds_passed';
\else
UPDATE bounds_watermark SET day = :due_mark WHERE job = 'mark_bounds_passed';
\endif
SELECT expect('settle-018 the job''s watermark is left as it was', coalesce((SELECT day::text FROM bounds_watermark WHERE job = 'mark_bounds_passed'), 'none'), :'due_mark');
-- a missing question is moot once its record is listed again: the queue no longer asks it
BEGIN;
SELECT t_run(1);
SELECT t_place() AS u12 \gset
SELECT t_record(1, '7311', :u12) AS relisted_rec \gset
SELECT t_say(:relisted_rec, 'name', 'Fixture site (listed again)');
SELECT t_say(:relisted_rec, 'listed', NULL, 1, '2000');
COMMIT;
SELECT t_run(1) AS relisted_run \gset
BEGIN;
UPDATE records SET missing_since = t_now() WHERE id = :relisted_rec;
INSERT INTO questions (ask, place_id, record_id, opener, opened_run_id) VALUES ('missing', :u12, :relisted_rec, 'run', :relisted_run);
COMMIT;
SELECT expect('settle-019 the list no longer gives it: asked, and not offered today', (SELECT count(*) FROM queue WHERE place_id = :u12 AND ask = 'missing') || '/' || offered(:u12, 1, today_day()), '1/false');
SELECT t_run(1) AS relisted_run2 \gset
UPDATE records SET missing_since = NULL, last_seen_run_id = :relisted_run2 WHERE id = :relisted_rec;
-- its settle marked the question moot (questions_due); the run's after-step closes it
SELECT t_open_due() >= 0;
SELECT expect('settle-020 listed again by the next run: offered, and the question is moot by the queue', (SELECT count(*) FROM queue WHERE place_id = :u12 AND ask = 'missing') || '/' || offered(:u12, 1, today_day()), '0/true');
-- two ticks of one traveller on two places merged since read as one visit, on the survivor
BEGIN;
SELECT t_place() AS u13a \gset
SELECT t_place() AS u13b \gset
SELECT t_say(t_cur(:u13a), 'name', 'Fixture chapel (kept)');
SELECT t_say(t_cur(:u13b), 'name', 'Fixture chapel (its duplicate)');
COMMIT;
INSERT INTO visits (user_id, place_id) VALUES (3, :u13a), (3, :u13b);
BEGIN;
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', :u13a, :u13b, 'curator', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS merge_pair_b \gset
WITH m AS (UPDATE identifiers SET place_id = :u13a WHERE place_id = :u13b RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) SELECT id, :u13b, :u13a, 'merge', :merge_pair_b, 1 FROM m;
UPDATE places SET merged_into_id = :u13a WHERE id = :u13b;
COMMIT;
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('settle-021 two ticks stored, one visit read, on the survivor', (SELECT count(*) FROM visits WHERE user_id = 3 AND place_id IN (:u13a, :u13b)) || '/' || (SELECT count(*) || ':' || (min(place_id) = :u13a) FROM live_visits WHERE user_id = 3 AND place_id IN (:u13a, :u13b)), '2/1:true');
-- settle places at the commit, so a run's row names no place left unplaced
SELECT expect('settle-022 runs carry no list of unplaced places', (SELECT count(*) FROM information_schema.columns WHERE table_name = 'runs' AND column_name LIKE 'unplaced%')::text, '0');

-- ---------------------------------------------------------------- a region write marks, and the drain places
-- Redrawing it cuts new bricks and marks only the places that lie in them, never what its box reaches; the settle at
-- the writer's commit places them. the Royal Observatory stands by the meridian, 100 m west of the fixture Kent and 3
-- km east of the first Greater London: it lies in the canon's London leaf, in no region of this view (a view's drawn
-- region holds what it covers, and the nearest rule is the canon's, for ground no leaf holds)
INSERT INTO world_views (name, description) VALUES ('R part view', 'fixture regions round the Thames estuary') RETURNING id AS r_wv \gset
-- each region is drawn as a member's cut, and the member's commit derives it
SELECT w_draw(:r_wv, 'Greater London (fixture)', box(-0.51, 51.28, -0.05, 51.70)) AS r_glondon \gset
SELECT w_draw(:r_wv, 'Kent (fixture)', box(0.0, 51.0, 1.5, 51.5)) AS r_kent \gset
BEGIN;
SELECT t_place() AS r_obs \gset
SELECT t_say(t_cur(:r_obs), 'name', 'Royal Observatory, Greenwich');
SELECT t_say(t_cur(:r_obs), 'location', pt(-0.0015, 51.4769));
SELECT t_place() AS r_roch \gset
SELECT t_say(t_cur(:r_roch), 'name', 'Rochester Cathedral');
SELECT t_say(t_cur(:r_roch), 'location', pt(0.5032, 51.3890));
COMMIT;
SELECT expect('settle-023 before: the observatory is in the London leaf and no region of this view; Rochester in Kent',
  t_regions(:r_obs) || '/' || (SELECT string_agg(pr.place_id || ':' || r.name || ':' || pr.cause, ',' ORDER BY pr.place_id) FROM place_view_regions pr JOIN regions r ON r.id = pr.region_id WHERE r.world_view_id = :r_wv AND pr.place_id IN (:r_obs, :r_roch)),
  'London:point/' || :'r_roch' || ':Kent (fixture):point');
SELECT string_agg(xmin::text, ',' ORDER BY brick_id) AS r_roch_x0 FROM place_bricks WHERE place_id = :r_roch \gset
SELECT string_agg(xmin::text, ',' ORDER BY brick_id) AS r_obs_x0 FROM place_bricks WHERE place_id = :r_obs \gset
SELECT calls() AS r_c0 \gset
-- the redraw is the member's new cut, and the commit derives the view; nothing is called by hand
BEGIN;
SELECT w_redraw(:r_glondon, box(-0.51, 51.28, 0.20, 51.70));
SELECT expect('settle-024 the redraw places nothing before its commit', (calls() - :r_c0)::text, '0');
COMMIT;
SELECT expect('settle-025 it re-placed the observatory, in its new brick, and not Rochester, within its box''s reach but in no new brick',
  ((SELECT string_agg(xmin::text, ',' ORDER BY brick_id) FROM place_bricks WHERE place_id = :r_roch) = :'r_roch_x0')::text || '/'
  || ((SELECT string_agg(xmin::text, ',' ORDER BY brick_id) FROM place_bricks WHERE place_id = :r_obs) IS DISTINCT FROM :'r_obs_x0')::text, 'true/true');
SELECT expect('settle-026 settled at the writer''s commit: the observatory is in Greater London by its point, Rochester stays in Kent',
  (SELECT string_agg(pr.place_id || ':' || r.name || ':' || pr.cause, ',' ORDER BY pr.place_id) FROM place_view_regions pr JOIN regions r ON r.id = pr.region_id WHERE r.world_view_id = :r_wv AND pr.place_id IN (:r_obs, :r_roch)),
  :'r_obs' || ':Greater London (fixture):point,' || :'r_roch' || ':Kent (fixture):point');

-- ---------------------------------------------------------------- a missed day is caught up
-- folds -8 and. A fixture Struve station stands until 2031-03-10, so its bound falls on 11 March (the first day it is
-- gone). The stack is down on 11 March; the job of 12 March reads from the last day it ran (10 March), not its own day
-- only.
BEGIN;
SELECT t_place() AS r_station \gset
SELECT t_say(t_cur(:r_station), 'name', 'Fixture Struve station (stands until 2031-03-10)');
SELECT t_say(t_cur(:r_station), 'stood', NULL, NULL, '1816', '2031-03-10');
COMMIT;
BEGIN;
SELECT mark_bounds_passed(d('2031-03-11'), d('2031-03-12')) >= 0;
SELECT expect('settle-027 a job that reads its own day only misses the end of the 11th', (SELECT EXISTS (SELECT 1 FROM dirty_places WHERE txid = pg_current_xact_id() AND place_id = :r_station))::text, 'false');
COMMIT;
BEGIN;
SELECT mark_bounds_passed(d('2031-03-10'), d('2031-03-12')) >= 1;
SELECT expect('settle-028 read from the last day it ran, it marks the station', (SELECT EXISTS (SELECT 1 FROM dirty_places WHERE txid = pg_current_xact_id() AND place_id = :r_station))::text, 'true');
COMMIT;
-- the job's own call reads the watermark: a station whose end fell two days ago, while the job last ran four days ago
-- (the watermark is put back as it was found)
SELECT NOT EXISTS (SELECT 1 FROM bounds_watermark WHERE job = 'mark_bounds_passed') AS r_wm_none, coalesce((SELECT day FROM bounds_watermark WHERE job = 'mark_bounds_passed'), 0) AS r_wm_day \gset
SELECT day_label(today_day() - 3) AS r_three_days_ago \gset
BEGIN;
SELECT t_place() AS r_station2 \gset
SELECT t_say(t_cur(:r_station2), 'name', 'Fixture station (gone two days ago)');
SELECT t_say(t_cur(:r_station2), 'stood', NULL, NULL, '1816', :'r_three_days_ago');
COMMIT;
INSERT INTO bounds_watermark (job, day) VALUES ('mark_bounds_passed', today_day() - 4) ON CONFLICT (job) DO UPDATE SET day = EXCLUDED.day;
BEGIN;
SELECT mark_bounds_passed() >= 1;
SELECT expect('settle-029 the daily job catches up the days since it last ran, and moves its watermark to today', (SELECT EXISTS (SELECT 1 FROM dirty_places WHERE txid = pg_current_xact_id() AND place_id = :r_station2)) || '/' || (SELECT day = today_day() FROM bounds_watermark WHERE job = 'mark_bounds_passed'), 'true/true');
COMMIT;
BEGIN;
SELECT mark_bounds_passed() >= 0;
SELECT expect('settle-030 run again the same day, it marks the station no more', (SELECT EXISTS (SELECT 1 FROM dirty_places WHERE txid = pg_current_xact_id() AND place_id = :r_station2))::text, 'false');
COMMIT;
\if :r_wm_none
DELETE FROM bounds_watermark WHERE job = 'mark_bounds_passed';
\else
UPDATE bounds_watermark SET day = :r_wm_day WHERE job = 'mark_bounds_passed';
\endif
SELECT expect('settle-031 the job reads the bounds through an index on each end', (SELECT count(*) FROM pg_indexes WHERE schemaname = 'public' AND indexname IN ('claim_versions_lower_day', 'claim_versions_upper_day'))::text, '2');

-- ---------------------------------------------------------------- 101 cycles fail nothing
-- one Wikidata statements batch states 101 pairs of fixture items each "part of" the other. holds each edge (it names a
-- place with no parts yet), and a curator accepts all 202 in one batch: the batch commits, and each cycle is cut once
-- and asked
BEGIN;
SELECT t_run(12) AS r_cyc_run \gset
CREATE TEMP TABLE r_cyc AS SELECT g, t_place() AS a, t_place() AS b FROM generate_series(1, 101) g;
SELECT count(t_say(t_record(12, 'Q' || (7600000 + a), a), 'name', 'Fixture pair ' || g || ' a')),
       count(t_say(t_record(12, 'Q' || (7600000 + b), b), 'name', 'Fixture pair ' || g || ' b')) FROM r_cyc;
SELECT count(t_say(t_record(12, 'Q' || (7600000 + a), a), 'part_of', b::text, skey => 'p361', rl => 'member')),
       count(t_say(t_record(12, 'Q' || (7600000 + b), b), 'part_of', a::text, skey => 'p361', rl => 'member')) FROM r_cyc;
COMMIT;
BEGIN;
SELECT count(*) FROM (SELECT t_answer(v.id, 'accepted') FROM claim_versions v JOIN claims c ON c.id = v.claim_id
                       WHERE c.place_id IN (SELECT a FROM r_cyc UNION SELECT b FROM r_cyc) AND c.field = 'part_of' AND v.status = 'proposed') x;
COMMIT;
SELECT expect('settle-032 101 cycles in one batch commit: each cut once, each asked', (SELECT count(*) || ':' || string_agg(DISTINCT reason, ',') FROM part_cycles WHERE part_id IN (SELECT a FROM r_cyc UNION SELECT b FROM r_cyc)) || '/' || (SELECT count(*) FROM queue WHERE ask = 'cycle' AND place_id IN (SELECT a FROM r_cyc UNION SELECT b FROM r_cyc)), '101:cycle/101');
SELECT expect('settle-033 the other edge of each pair stands: 101 wholes with one part each', (SELECT count(*) || ':' || min(n) || '-' || max(n) FROM (SELECT whole_id, count(*) AS n FROM whole_leaves WHERE whole_id IN (SELECT a FROM r_cyc UNION SELECT b FROM r_cyc) GROUP BY whole_id) x), '101:1-1');

-- the Arabian Oryx Sanctuary (whc 654, inscribed 1994, delisted 2007-06-28). Wikidata's statements (fixture item) say
-- it was listed, and a listing alone makes no membership; they admit it to no kind. It arrives through the World
-- Heritage source under its id, written 'proposed' by the run, and waits for a curator (ADR-0217 d10); answered, it is
-- a World Heritage Site of 2000 and not of today
BEGIN;
SELECT t_place() AS k_oryx \gset
SELECT t_record(12, 'Q' || (7100000 + 18), :k_oryx) AS k_oryx_wd \gset
SELECT t_say(:k_oryx_wd, 'name', 'Arabian Oryx Sanctuary');
SELECT t_say(:k_oryx_wd, 'listed', NULL, 1, '1994', '2007-06-28', skey => '1994');
COMMIT;
SELECT expect('settle-034 a listing alone makes no membership', (SELECT count(*) FROM memberships WHERE place_id = :k_oryx)::text, '0');
BEGIN;
INSERT INTO identifiers (scheme, value, place_id) VALUES ('whc', '654', :k_oryx) RETURNING id AS k_oryx_whc \gset
INSERT INTO records (source_id, scheme, identifier_id, place_id, status, first_seen_run_id, last_seen_run_id)
SELECT 1, 'whc', :k_oryx_whc, :k_oryx, 'proposed', max(id), max(id) FROM runs WHERE source_id = 1 RETURNING id AS k_oryx_rec \gset
SELECT t_say(:k_oryx_rec, 'admission', 'admitted', 1);
COMMIT;
SELECT t_arrive(:k_oryx_rec, 'accepted');
SELECT expect('settle-035 answered, it was a World Heritage Site in 2000, not today', (SELECT state || '/' || (offered_days @> d('2000-01-01')) || '/' || (offered_days @> today_day()) FROM memberships WHERE place_id = :k_oryx AND kind_id = 1), 'admitted/true/false');

-- Yakushima (whc 662) has a core and a buffer zone (fixture outlines): the core is the place's outline, the buffer the
-- World Heritage membership's
BEGIN;
SELECT t_place() AS k_yak \gset
SELECT t_record(1, '662', :k_yak) AS k_yak_rec \gset
SELECT t_say(:k_yak_rec, 'name', 'Yakushima');
SELECT t_say(:k_yak_rec, 'listed', NULL, 1, '1993');
SELECT t_say(:k_yak_rec, 'outline', ST_AsText(box(130.4, 30.25, 130.6, 30.40)));
SELECT t_say(:k_yak_rec, 'buffer_outline', ST_AsText(box(130.3, 30.2, 130.7, 30.45)), 1);
COMMIT;
SELECT expect('settle-036 Yakushima''s outline is its core, and its buffer zone is kept beside it, in its inscription', (SELECT ST_Equals(outline, box(130.4, 30.25, 130.6, 30.40))::text FROM places WHERE id = :k_yak) || '/' || (SELECT ST_Equals(buffer_outline, box(130.3, 30.2, 130.7, 30.45))::text FROM world_heritage_inscriptions WHERE place_id = :k_yak), 'true/true');

-- a World Heritage Site in the world tier (fixture whc 7101) carries the tier on its membership, and no membership
-- carries an iconic mark
BEGIN;
SELECT t_place() AS k_tier \gset
SELECT t_record(1, '7101', :k_tier) AS k_tier_rec \gset
SELECT t_say(:k_tier_rec, 'name', 'A World Heritage Site in the world tier (fixture)');
SELECT t_say(:k_tier_rec, 'listed', NULL, 1, '1996');
SELECT t_say(:k_tier_rec, 'tier', 'world', 1);
COMMIT;
SELECT expect('settle-037 the tier is the membership''s, and memberships have no iconic mark', (SELECT tier FROM memberships WHERE place_id = :k_tier AND kind_id = 1) || '/' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'memberships' AND column_name = 'is_iconic'), 'world/0');

-- the Alexander Column (fixture item) stands in Palace Square, a square of Squares & streets (gated, fixture item and
-- outline)
BEGIN;
SELECT t_place() AS k_sq \gset
SELECT t_record(9, 'Q' || (7100000 + 39), :k_sq) AS k_sq_rec \gset
SELECT t_say(:k_sq_rec, 'name', 'Palace Square');
SELECT t_say(:k_sq_rec, 'outline', ST_AsText(ST_MakeEnvelope(30.3135, 59.9375, 30.3185, 59.9405, 4326)));
SELECT t_say(:k_sq_rec, 'admission', 'admitted', 9, rsn => 'admitted-by-readers');
SELECT t_say(:k_sq_rec, 'type', 'square', 9);
SELECT t_place() AS k_col \gset
SELECT t_record(12, 'Q' || (7100000 + 40), :k_col) AS k_col_rec \gset
SELECT t_say(:k_col_rec, 'name', 'Alexander Column');
SELECT t_say(:k_col_rec, 'location', pt(30.3158, 59.9391));
COMMIT;
SELECT t_arrive(:k_sq_rec, 'accepted');
SELECT expect('settle-038 the Alexander Column lies within Palace Square, by its point', coalesce((SELECT basis FROM lies_within WHERE inner_id = :k_col AND outer_id = :k_sq), 'none'), 'point');

-- ---------------------------------------------------------------- a planned kind
-- a curator files Postojna Cave under Caves, a kind decided and not yet built (a fixture kind, inside a transaction
-- that is rolled back so the register is left as found); nothing offers it until the kind goes live
BEGIN;
INSERT INTO kinds (id, name, slug, live) VALUES (71, 'K Caves (fixture planned kind)', 'k-caves', false);
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 71);
SELECT t_place() AS k_cave \gset
SELECT t_say(t_cur(:k_cave), 'name', 'Postojna Cave');
SELECT t_say(t_cur(:k_cave), 'admission', 'admitted', 71);
SELECT settle_now();
SELECT expect('settle-039 filed under the planned kind and offered on no day', (SELECT state || '/' || isempty(offered_days) FROM memberships WHERE place_id = :k_cave AND kind_id = 71), 'admitted/true');
UPDATE kinds SET live = true WHERE id = 71;
SELECT t_settle_later() AS settled_later \gset
SELECT expect('settle-040 the kind goes live: the cave is offered today', offered(:k_cave, 71, today_day())::text, 'true');
ROLLBACK;

-- ---------------------------------------------------------------- a joint inscription's other bank is ground
-- Victoria Falls (Mosi-oa-Tunya), the Zambia-Zimbabwe site, with Wikidata's pin on the Zambian bank (670 m from the
-- fixture border) and no outline: the Zimbabwean leaf within reach is ground reached, as nearest, so the place lists in
-- both, reads both countries and asks no curator
BEGIN;
SELECT t_wd_place(8300001, 'Victoria Falls (Mosi-oa-Tunya), its pin alone', 25.857, -17.924, '{ZM,ZW}', NULL) AS placing_vf \gset
COMMIT;
SELECT expect('settle-041 Victoria Falls by its pin alone: Zambia''s by the point, Zimbabwe''s by the country named within reach, as ground; nothing asked, the border near included',
  t_regions(:placing_vf, 1) || '/' || t_countries(:placing_vf) || '/' || (SELECT count(*) FROM placement_asks WHERE place_id = :placing_vf),
  'Zambia (fixture):point,Zimbabwe (fixture):nearest/ZM,ZW/0');
-- a traveller's tick on it counts neither leaf by itself and asks the side (#2579)
INSERT INTO visits (user_id, place_id) VALUES (:placing_trav, :placing_vf);
SELECT expect('settle-042 a tick on Victoria Falls is on two counted regions: it counts neither until the side is answered',
  (SELECT string_agg(DISTINCT crr.name || ':' || g.state, ',' ORDER BY crr.name || ':' || g.state) FROM t_ground_in(:placing_trav, 1::smallint) g
     JOIN canon_region_releases crr ON crr.region_id = g.region_id AND crr.release_id = 1 WHERE g.place_id = :placing_vf),
  'Zambia (fixture):several,Zimbabwe (fixture):several');

-- ---------------------------------------------------------------- past reach, the named country's nearest leaf
-- Neft Daşları (Oil Rocks), 36 km out in the Caspian the mirror leaves out, beyond the 25 km reach, Azerbaijan's by
-- Wikidata's country: in that country's nearest leaf, mainland Azerbaijan, never the whole country (whose Stage 1
-- region would put it in Nakhchivan and, in a release, in Armenia's view of Artsvashen)
BEGIN;
SELECT t_wd_place(8300002, 'Neft Daşları (Oil Rocks)', 50.8583, 40.2361, '{AZ}', NULL) AS placing_oil \gset
SELECT t_wd_place(8300003, 'a pin in the open Coral Sea, filed under a country with no leaf in the release', 165.0, -20.0, '{AR}', NULL) AS placing_far \gset
-- Khor Rori: Wikidata's coordinate lies a degree east of the ruins, at sea 27.6 km from Sudh;
-- the fixture's stand-in is a pin in the Caspian 27.5 km off mainland Azerbaijan, its source naming Azerbaijan
SELECT t_wd_place(8300019, 'Khor Rori, its coordinate a degree east of the ruins (fixture)', 50.72, 39.5, '{AZ}', NULL) AS placing_khor \gset
COMMIT;
-- ground past reach is asked as well, since a platform 36 km out and a coordinate a degree off look alike; Oil Rocks is
-- listed in its leaf meanwhile
SELECT expect('settle-043 Oil Rocks: in the nearest leaf of the country named, mainland Azerbaijan, as nearest, and asked as ground beyond reach',
  t_regions(:placing_oil, 1) || '/' || t_countries(:placing_oil) || '/' || t_asks(:placing_oil, 1), 'Azerbaijan (fixture):nearest/AZ/unplaced beyond_reach Azerbaijan (fixture)');
SELECT expect('settle-044 ground past reach whose named country has no leaf in the release is placed nowhere and asked as beyond reach, the release''s nearest leaf offered',
  coalesce(t_regions(:placing_far, 1), '-') || '/' || t_asks(:placing_far, 1), '-/unplaced beyond_reach Rest of the world (fixture)');
SELECT expect('settle-045 a coordinate at sea past reach reaches the curator''s queue, with the leaf it is listed in and how far it lies from it',
  t_regions(:placing_khor, 1) || '/' || t_asks(:placing_khor, 1) || '/'
  || (SELECT round(distance_m / 1000.0, 1) FROM placement_asks WHERE place_id = :placing_khor AND release_id = 1) || ' km/'
  || (SELECT count(*) FROM queue WHERE place_id = :placing_khor AND ask = 'unplaced'),
  'Azerbaijan (fixture):nearest/unplaced beyond_reach Azerbaijan (fixture)/'
  || (SELECT round((ST_Distance(pt(50.72, 39.5)::geography, geom::geography) / 1000)::numeric, 1) FROM administrative_divisions WHERE provider_key = 'AZE.x-main')
  || ' km/1');

-- ---------------------------------------------------------------- a split into a region's own children carries
-- : thieboudienne, placed by a curator in Senegal; a release that gives Senegal two children (Dakar and the rest) keeps
-- Senegal and all its ground, so the placement stays on Senegal, "somewhere in it", and nothing is asked; a release
-- that hands part of Senegal's ground to the Gambia asks. Staged fixture releases of 2040 and 2041 on the mirror's
-- Senegal and Gambia bricks, rolled back
BEGIN;
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES
  (83, 'placing fixture 2040', 'release', '2040-12-31', pov('canon')), (84, 'placing fixture 2041', 'release', '2041-12-31', pov('canon'));
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (83, 1, md5('4.1')), (84, 1, md5('4.1'));
INSERT INTO canon_regions (external_id) VALUES ('placing/sn'), ('placing/sn-dakar'), ('placing/sn-rest'), ('placing/gm');
INSERT INTO canon_region_releases (region_id, release_id, stage, parent_region_id, name, access, access_evidence) VALUES
  (crid('placing/sn'), 83, 1, NULL, 'Senegal', 'ordinary', 'unverified'), (crid('placing/gm'), 83, 1, NULL, 'Gambia', 'ordinary', 'unverified'),
  (crid('placing/sn'), 84, 1, NULL, 'Senegal', 'ordinary', 'unverified'), (crid('placing/sn-dakar'), 84, 2, crid('placing/sn'), 'Dakar', 'ordinary', 'unverified'),
  (crid('placing/sn-rest'), 84, 2, crid('placing/sn'), 'the rest of Senegal', 'ordinary', 'unverified'), (crid('placing/gm'), 84, 1, NULL, 'Gambia', 'ordinary', 'unverified');
SET ROLE tyr_settle; -- a fixture release is written as its writer would
INSERT INTO canon_region_bricks (release_id, brick_id, region_id, rule_id)
SELECT x.r, x.b, x.g, t_rule(x.r::smallint, x.g) FROM (
SELECT 83, crb.brick_id, CASE WHEN crb.region_id = crid('mirror:GMB.1_1') THEN crid('placing/gm') ELSE crid('placing/sn') END
  FROM canon_region_bricks crb WHERE crb.release_id = 1 AND crb.region_id IN (crid('mirror:SEN.1_1'), crid('mirror:SEN.2_1'), crid('mirror:GMB.1_1'))
UNION ALL
SELECT 84, crb.brick_id, CASE crb.region_id WHEN crid('mirror:GMB.1_1') THEN crid('placing/gm') WHEN crid('mirror:SEN.1_1') THEN crid('placing/sn-dakar') ELSE crid('placing/sn-rest') END
  FROM canon_region_bricks crb WHERE crb.release_id = 1 AND crb.region_id IN (crid('mirror:SEN.1_1'), crid('mirror:SEN.2_1'), crid('mirror:GMB.1_1'))) x(r, b, g);
RESET ROLE;
INSERT INTO canon_correspondence (from_release_id, from_region_id, to_release_id, to_region_id, relation, entity) VALUES
  (83, crid('placing/sn'), 84, crid('placing/sn-dakar'), 'split', 'continues'), (83, crid('placing/sn'), 84, crid('placing/sn-rest'), 'split', 'continues');
SELECT expect('settle-046 a release that splits Senegal into its own children carries a placement on Senegal to Senegal, which still holds all its ground',
  (SELECT string_agg(cr.external_id || ':' || c.carried, ',') FROM canon_carry(crid('placing/sn'), 83::smallint, 84::smallint) c JOIN canon_regions cr ON cr.id = c.region_id),
  'placing/sn:true');
SELECT t_place() AS placing_thieb \gset
SELECT t_say(t_cur(:placing_thieb), 'name', 'Thieboudienne (placing)');
SELECT t_say(t_cur(:placing_thieb), 'placed_in', t_canon_key('placing/sn')::text, skey => 'placing/sn');
SELECT settle_now();
SELECT expect('settle-047 a curator''s thieboudienne in Senegal stays in Senegal in the release that splits it, and nothing is asked there',
  t_regions(:placing_thieb, 84) || '/' || coalesce(t_asks(:placing_thieb, 84), 'nothing asked'), 'Senegal:curator/nothing asked');
-- the same release, redrawn so that the rest of Senegal goes to the Gambia: Senegal lost ground
DELETE FROM canon_correspondence WHERE from_release_id = 83 AND to_region_id = crid('placing/sn-rest');
SET ROLE tyr_settle; -- a fixture release is written as its writer would
UPDATE canon_region_bricks SET region_id = crid('placing/gm') WHERE release_id = 84 AND region_id = crid('placing/sn-rest');
RESET ROLE;
DELETE FROM canon_region_releases WHERE release_id = 84 AND region_id = crid('placing/sn-rest');
INSERT INTO canon_correspondence (from_release_id, from_region_id, to_release_id, to_region_id, relation, entity) VALUES (83, crid('placing/sn'), 84, crid('placing/gm'), 'split', 'continues');
SELECT settle_now();
SELECT expect('settle-048 a release where Senegal loses ground to the Gambia still holds Senegal: the placement stays there, whatever ground it lost, and nothing is asked',
  (SELECT string_agg(cr.external_id || ':' || c.carried, ',') FROM key_canon(crid('placing/sn'), 84::smallint) c JOIN canon_regions cr ON cr.id = c.region_id)
  || '/' || t_regions(:placing_thieb, 84) || '/' || coalesce(t_asks(:placing_thieb, 84), 'nothing asked'),
  'placing/sn:true/Senegal:curator/nothing asked');
ROLLBACK;

-- ---------------------------------------------------------------- a strait is asked between counted regions only
-- The maintainer's word for "ask about a placement only when candidates differ on a counted region or a country under
-- some point of view (Bosphorus Bridge has Istanbul on both shores)". A candidate is a leaf, a counted region, however
-- many of its bricks lie near. Fixture: a pin mid-Øresund, 1.6 km from Zealand and from Scania
BEGIN;
SELECT t_wd_place(8300004, 'a pin mid-Øresund, between Zealand and Scania (fixture)', 12.825, 55.6) AS placing_sound \gset
-- the Pelješac Bridge (Dubrovnik-Neretva 880 m, Bosnia's Neum 1.2 km), wholly Croatian: its
-- source's country decides between two countries' leaves nearly as near. Fixture: a pin in the Øresund 1.3 km from
-- Scania and 1.8 km from Zealand, its source naming Denmark
SELECT t_wd_place(8300017, 'the Pelješac Bridge, as a pin nearly as near two countries'' leaves (fixture)', 12.829, 55.6, '{DK}', NULL) AS placing_peljesac \gset
COMMIT;
SELECT expect('settle-049 a pin between two counted regions nearly as near is placed in neither and asked, both offered',
  coalesce(t_regions(:placing_sound, 1), '-') || '/' || t_asks(:placing_sound, 1), '-/unplaced strait Scania,Zealand');
SELECT expect('settle-050 of two countries'' leaves nearly as near, the one of the country its source names is the pin''s, the farther here, and nothing is asked',
  t_regions(:placing_peljesac, 1) || '/' || coalesce(t_asks(:placing_peljesac, 1), 'nothing asked'), 'Zealand:nearest/nothing asked');
-- staged fixture releases: 2040 makes the two shores one leaf (the Bosphorus Bridge in Istanbul), 2041 two leaves of
-- one country (two counted regions, still asked); the same pin, placed in each, rolled back
BEGIN;
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES
  (83, 'placing fixture 2040', 'release', '2040-12-31', pov('canon')), (84, 'placing fixture 2041', 'release', '2041-12-31', pov('canon'));
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (83, 1, md5('4.1')), (84, 1, md5('4.1'));
INSERT INTO canon_regions (external_id) VALUES ('placing/both-shores'), ('placing/dk-west'), ('placing/dk-east');
INSERT INTO canon_region_releases (region_id, release_id, stage, name, access, access_evidence) VALUES
  (crid('placing/both-shores'), 83, 1, 'Both shores', 'ordinary', 'unverified'), (crid('placing/dk-west'), 84, 1, 'West shore', 'ordinary', 'unverified'), (crid('placing/dk-east'), 84, 1, 'East shore', 'ordinary', 'unverified');
SET ROLE tyr_settle; -- a fixture release is written as its writer would
INSERT INTO canon_region_bricks (release_id, brick_id, region_id, rule_id)
SELECT x.r, x.b, x.g, t_rule(x.r::smallint, x.g) FROM (
SELECT 83, crb.brick_id, crid('placing/both-shores') FROM canon_region_bricks crb WHERE crb.release_id = 1 AND crb.region_id IN (crid('mirror:DNK.1_1'), crid('mirror:SWE.1_1'))
UNION ALL
SELECT 84, crb.brick_id, CASE WHEN crb.region_id = crid('mirror:DNK.1_1') THEN crid('placing/dk-west') ELSE crid('placing/dk-east') END
  FROM canon_region_bricks crb WHERE crb.release_id = 1 AND crb.region_id IN (crid('mirror:DNK.1_1'), crid('mirror:SWE.1_1'))) x(r, b, g);
RESET ROLE;
INSERT INTO attributions (release_id, pov_id, region_id, country_id) VALUES
  (83, pov('canon'), crid('placing/both-shores'), ccid('DK')), (84, pov('canon'), crid('placing/dk-west'), ccid('DK')),
  (84, pov('canon'), crid('placing/dk-east'), ccid('DK'));
SELECT t_wd_place(8300005, 'a bridge between two countries, as a pin mid-Øresund (fixture)', 12.825, 55.6) AS placing_bos \gset
-- the Danjiang Bridge (New Taipei 236 m, Taipei 294 m; both banks are New Taipei) and Nagore Dargah (Karaikal 739 m,
-- Tamil Nadu 874 m; the shrine is in Nagore, its coordinate offshore): two leaves of the one country the source names
SELECT t_wd_place(8300018, 'a bridge between two leaves of the country its source names, as a pin mid-Øresund (fixture)', 12.825, 55.6, '{DK}', NULL) AS placing_danjiang \gset
SELECT t_wd_place(8300020, 'a shrine whose coordinate lies offshore, nearer the wrong leaf of the country named (fixture)', 12.829, 55.6, '{DK}', NULL) AS placing_nagore \gset
SELECT settle_now();
SELECT expect('settle-051 a pin between two shores of one counted region (the Bosphorus Bridge, Istanbul on both shores) is placed in it and asks nothing',
  t_regions(:placing_bos, 83) || '/' || coalesce(t_asks(:placing_bos, 83), 'nothing asked'), 'Both shores:nearest/nothing asked');
SELECT expect('settle-052 between two counted regions of one country it is asked, both offered',
  coalesce(t_regions(:placing_bos, 84), '-') || '/' || t_asks(:placing_bos, 84), '-/unplaced strait East shore,West shore');
SELECT expect('settle-053 between two leaves of the one country its source names it is still asked: the country does not tell them apart',
  coalesce(t_regions(:placing_danjiang, 84), '-') || '/' || t_asks(:placing_danjiang, 84) || '|' || t_regions(:placing_danjiang, 83),
  '-/unplaced strait East shore,West shore|Both shores:nearest');
SELECT t_asks(:placing_nagore, 84) AS placing_nagore_before \gset
SELECT t_say(t_cur(:placing_nagore), 'placed_in', t_canon_key('placing/dk-west')::text, skey => 'placing/dk-west');
SELECT settle_now();
SELECT expect('settle-054 a coordinate offshore nearer the wrong leaf is asked, and the curator''s answer places it',
  :'placing_nagore_before' || '|' || t_regions(:placing_nagore, 84) || '/' || coalesce(t_asks(:placing_nagore, 84), 'nothing asked'),
  'unplaced strait East shore,West shore|West shore:curator/nothing asked');
ROLLBACK;

-- ---------------------------------------------------------------- a line counts every leaf it crosses
-- ADR-0207 d1 ("line: the leaves holding at least 1% of its line's length"), with its two ends (ADR-0225 d38): a
-- fixture road from Jutland across Zealand to Scania (the Canal du Midi through Aude, whose ends lie in Haute-Garonne
-- and Hérault); a loop with no end (the Ring of Kerry, the Ringstraße); and a road that clips a neighbour's corner
-- for 0.5 % of its length, and one that crosses it for half
BEGIN;
SELECT t_place() AS placing_jzs, t_place() AS placing_loop, t_place() AS placing_clip, t_place() AS placing_cross \gset
SELECT t_record(8, 'Q8300006', :placing_jzs) AS placing_jzs_rec, t_record(9, 'Q8300007', :placing_loop) AS placing_loop_rec,
       t_record(8, 'Q8300008', :placing_clip) AS placing_clip_rec, t_record(8, 'Q8300009', :placing_cross) AS placing_cross_rec \gset
SELECT t_say(:placing_jzs_rec, 'name', 'a fixture road from Jutland across Zealand to Scania'), t_say(:placing_jzs_rec, 'admission', 'admitted', 8),
       t_say(:placing_loop_rec, 'name', 'a fixture ring road in Zealand'), t_say(:placing_loop_rec, 'admission', 'admitted', 9),
       t_say(:placing_clip_rec, 'name', 'a fixture road that clips a corner'), t_say(:placing_clip_rec, 'admission', 'admitted', 8),
       t_say(:placing_cross_rec, 'name', 'a fixture road that crosses a neighbour'), t_say(:placing_cross_rec, 'admission', 'admitted', 8);
SELECT t_record(13, 'way/83000006', :placing_jzs) AS placing_jzs_osm, t_record(13, 'way/83000007', :placing_loop) AS placing_loop_osm,
       t_record(13, 'way/83000008', :placing_clip) AS placing_clip_osm, t_record(13, 'way/83000009', :placing_cross) AS placing_cross_osm \gset
SELECT t_say(:placing_jzs_osm, 'line', 'LINESTRING(9.5 56.0, 11.9 56.0, 13.5 56.0)'),
       t_say(:placing_loop_osm, 'line', 'LINESTRING(11.5 55.5, 12.0 55.5, 12.0 56.0, 11.5 56.0, 11.5 55.5)'),
       t_say(:placing_clip_osm, 'line', 'LINESTRING(9.0 57.7, 10.5 57.8005, 12.0 57.7)'),
       t_say(:placing_cross_osm, 'line', 'LINESTRING(9.0 57.7, 10.5 57.9, 12.0 57.7)');
COMMIT;
SELECT count(*) FROM (SELECT t_arrive(r.id, 'accepted') FROM records r WHERE r.place_id IN (:placing_jzs, :placing_loop, :placing_clip, :placing_cross) AND r.status = 'proposed') x;
SELECT expect('settle-055 a line from Jutland to Scania is in Zealand too, which it crosses between its ends',
  t_regions(:placing_jzs, 1) || '/' || (SELECT round(sum(share)::numeric, 2) FROM place_bricks pb JOIN canon_region_bricks crb ON crb.brick_id = pb.brick_id AND crb.release_id = 1
                                    WHERE pb.place_id = :placing_jzs AND crb.region_id = crid('mirror:DNK.1_1')),
  'Jutland:line,Scania:line,Zealand:line/0.42');
SELECT expect('settle-056 a loop, with no end, is placed in the leaf it lies in, and nothing is asked',
  coalesce(t_regions(:placing_loop, 1), '-') || '/' || (SELECT count(*) FROM placement_asks WHERE place_id = :placing_loop), 'Zealand:line/0');
SELECT expect('settle-057 a corner a road clips for 0.5 % of its length holds nothing of it; one it crosses for half holds it',
  t_regions(:placing_clip, 1) || '|' || t_regions(:placing_cross, 1), 'Jutland:line,Svealand:line|Jutland:line,Rest of the world (fixture):line,Svealand:line');
-- a tick on a line across several counted regions asks the side
INSERT INTO visits (user_id, place_id) VALUES (:placing_trav, :placing_jzs);
SELECT expect('settle-058 a tick on the road across three leaves counts none of them by itself',
  (SELECT string_agg(DISTINCT crr.name || ':' || g.state, ',' ORDER BY crr.name || ':' || g.state) FROM t_ground_in(:placing_trav, 1::smallint) g
     JOIN canon_region_releases crr ON crr.region_id = g.region_id AND crr.release_id = 1 WHERE g.place_id = :placing_jzs),
  'Jutland:several,Scania:several,Zealand:several');

-- ---------------------------------------------------------------- near a border, silent or disagreeing sources ask
-- and #2135 ("A point-only place near a border whose sources are silent or disagree is a curator question"), #1054
-- ("Every disputed or unclear placement goes to a curator"): a chapel on the Iranian bank of the Aras, 330 m from
-- Nakhchivan as the sphere measures it (a box's edge is a great circle, north of the plane's line by about 230 m
-- there), first with no country named, then answered by a curator's; a second whose two sources disagree; a pin 300 m
-- from the line between two Danish leaves, which no view sets apart
BEGIN;
SELECT t_wd_place(8300010, 'a chapel on the Iranian bank of the Aras, its sources silent on its country', 45.5, 38.9791) AS placing_chapel \gset
SELECT t_wd_place(8300011, 'a chapel on the Iranian bank of the Aras, its sources disagreeing', 45.51, 38.9791, '{IR}', NULL) AS placing_chapel2 \gset
SELECT t_wd_place(8300012, 'a pin 300 m from the line between Jutland and Zealand, its sources silent', 10.995, 56.0) AS placing_inner \gset
SELECT t_record(1, '8311', :placing_chapel2) AS placing_chapel2_whc \gset
SELECT t_say(:placing_chapel2_whc, 'country', 'IR', skey => 'IR'), t_say(:placing_chapel2_whc, 'country', 'AZ', skey => 'AZ');
COMMIT;
SELECT expect('settle-059 a point-only place 330 m from another country''s leaf, its sources silent, is asked which side it is on, both offered, in the queue',
  t_regions(:placing_chapel, 1) || '/' || t_asks(:placing_chapel, 1) || '/' || (SELECT count(*) FROM queue WHERE place_id = :placing_chapel AND ask = 'country'),
  'Iran (fixture):point/country border Iran (fixture),Nakhchivan/1');
SELECT t_say(t_cur(:placing_chapel), 'country', 'IR', skey => 'IR');
SELECT expect('settle-060 a curator''s countries answer it', coalesce(t_asks(:placing_chapel, 1), 'nothing asked'), 'nothing asked');
-- the point places it, in Iran only; Azerbaijan, which one source names, is no ground reached
SELECT expect('settle-061 two sources naming different countries for a pin near the border is asked as well, and its point alone places it',
  t_regions(:placing_chapel2, 1) || '/' || (SELECT ask || ' ' || reason FROM placement_asks WHERE place_id = :placing_chapel2 AND release_id = 1), 'Iran (fixture):point/country border');
SELECT t_say(t_cur(:placing_chapel2), 'country', 'IR', skey => 'IR');
SELECT expect('settle-062 a curator''s countries answer two sources that disagree', coalesce(t_asks(:placing_chapel2, 1), 'nothing asked'), 'nothing asked');
SELECT expect('settle-063 near the line between two leaves of one country under every view, nothing is asked',
  t_regions(:placing_inner, 1) || '/' || coalesce(t_asks(:placing_inner, 1), 'nothing asked'), 'Jutland:point/nothing asked');

-- ---------------------------------------------------------------- a state of the past names nothing today
-- a country speaks only for a release whose days its registry days meet, and a key the registry lacks names no state,
-- so the ground decides and nothing is asked; a de facto state whose days meet the release's still speaks and is asked
-- when the ground holds none of it. Fixture: Stutthof's pin stands in the fixture's Poland; the registry holds no row
-- for Nazi Germany
BEGIN;
SELECT t_wd_place(8300013, 'Stutthof (fixture: Wikidata''s country a state of the past)', 19.15, 54.33, '{x-nazi-germany}', NULL) AS placing_stutthof \gset
SELECT t_wd_place(8300014, 'a pin a source files under Artsakh, far from it (fixture)', 19.25, 54.33, '{x-artsakh}', NULL) AS placing_far_artsakh \gset
COMMIT;
SELECT expect('settle-064 a source naming a state the registry lacks asks nothing of a release of today: its ground decides',
  t_regions(:placing_stutthof, 1) || '/' || coalesce(t_asks(:placing_stutthof, 1), 'nothing asked'), 'Poland (fixture):point/nothing asked');
SELECT expect('settle-065 a de facto state whose days meet the release''s still speaks, and a place its ground does not hold is asked', t_asks(:placing_far_artsakh, 1), 'country named x-artsakh');
-- a release a later one replaced is read on its own last day, not today, which it no longer speaks for: its countries
-- still tell a pin's leaf apart (a staged fixture release of 2011, Zealand's bricks Denmark's and Scania's Sweden's),
-- rolled back
BEGIN;
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (83, 'placing fixture 2011', 'release', '2011-12-31', pov('canon'));
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (83, 1, md5('4.1'));
INSERT INTO canon_regions (external_id) VALUES ('placing/west'), ('placing/east');
INSERT INTO canon_region_releases (region_id, release_id, stage, name, access, access_evidence) VALUES (crid('placing/west'), 83, 1, 'West of the sound', 'ordinary', 'unverified'), (crid('placing/east'), 83, 1, 'East of the sound', 'ordinary', 'unverified');
SET ROLE tyr_settle; -- a fixture release is written as its writer would
INSERT INTO canon_region_bricks (release_id, brick_id, region_id, rule_id)
SELECT x.r, x.b, x.g, t_rule(x.r::smallint, x.g) FROM (
SELECT 83, crb.brick_id, CASE WHEN crb.region_id = crid('mirror:DNK.1_1') THEN crid('placing/west') ELSE crid('placing/east') END
  FROM canon_region_bricks crb WHERE crb.release_id = 1 AND crb.region_id IN (crid('mirror:DNK.1_1'), crid('mirror:SWE.1_1'))) x(r, b, g);
RESET ROLE;
INSERT INTO attributions (release_id, pov_id, region_id, country_id) VALUES
  (83, pov('canon'), crid('placing/west'), ccid('DK')), (83, pov('canon'), crid('placing/east'), ccid('SE'));
SELECT t_wd_place(8300021, 'the Pelješac Bridge''s pin, read in a release a later one replaced (fixture)', 12.829, 55.6, '{DK}', NULL) AS placing_past \gset
SELECT settle_now();
SELECT expect('settle-066 a release a later one replaced is read on its own last day: its countries still tell the pin''s leaf, and nothing is asked',
  (upper(release_days(83::smallint)) <= today_day())::text || '/' || t_regions(:placing_past, 83) || '/' || coalesce(t_asks(:placing_past, 83), 'nothing asked'),
  'true/West of the sound:nearest/nothing asked');
ROLLBACK;

-- ---------------------------------------------------------------- a curator's placement stands over a source's country
-- ADR-0219 d7 ("a curator's placement standing over it"), ADR-0225 d34 (a region drawn by hand lists it in that view
-- only),: a wine Wikidata files under Italy alone lists across Italy; placed by a curator in a hand-drawn Chianti
-- (fixture box over Florence's and Siena's provinces), it lists there and no longer across Italy
INSERT INTO world_views (name, description) VALUES ('Fixture view placing', 'fixture regions of part placing') RETURNING id AS placing_wv \gset
-- drawn as a member's cut
SELECT w_draw(:placing_wv, 'Chianti (drawn, placing)', box(11.1, 43.25, 11.45, 43.65)) AS placing_chianti \gset
INSERT INTO region_keys (region_id, world_view_id, label) VALUES (:placing_chianti, :placing_wv, 'Chianti (placing)') RETURNING id AS placing_chianti_key \gset
BEGIN;
SELECT t_place() AS placing_wine \gset
SELECT t_record(12, 'Q8300015', :placing_wine) AS placing_wine_rec \gset
SELECT t_say(:placing_wine_rec, 'name', 'Chianti Classico (wine)'), t_say(:placing_wine_rec, 'country', 'IT', skey => 'IT');
COMMIT;
SELECT expect('settle-067 a wine its source files under Italy alone is in Italy', t_regions(:placing_wine, 1), 'Italy:source');
SELECT t_say(t_cur(:placing_wine), 'placed_in', :'placing_chianti_key', skey => 'Chianti (placing)');
SELECT expect('settle-068 placed by a curator in a hand-drawn Chianti, it is listed there, in that view only, and no longer across Italy',
  coalesce(t_regions(:placing_wine, 1), '-') || '/' || (SELECT string_agg(r.name || ':' || pv.cause, ',') FROM place_view_regions pv JOIN regions r ON r.id = pv.region_id WHERE pv.place_id = :placing_wine AND r.world_view_id IN (:wv, :placing_wv))
  || '/' || coalesce(t_asks(:placing_wine, 1), 'nothing asked'), '-/Chianti (drawn, placing):curator/nothing asked');

-- ---------------------------------------------------------------- hidden_in keeps the ground
-- the readers leave a place out of a region it is hidden in; placement keeps its ground there
BEGIN;
SELECT t_wd_place(8300016, 'a pin in Zealand a curator hides there (fixture)', 11.5, 55.5) AS placing_hidden \gset
COMMIT;
SELECT t_say(t_cur(:placing_hidden), 'hidden_in', t_canon_key('mirror:DNK.1_1')::text, skey => 'mirror:DNK.1_1');
SELECT expect('settle-069 a region the place is shown hidden in keeps the place''s ground: its leaf is still Zealand',
  coalesce(t_regions(:placing_hidden, 1), '-'), 'Zealand:point');

-- ---------------------------------------------------------------- every row says whether a reader reads it
-- ADR-0197 d2 and ADR-0207 d3: each place-region row carries its listing. An arrival waiting for a curator lies at its
-- proposed point as fallback, and no reader reads it there; read, the row is offered. A move a source proposes for a
-- read record is scope where only it puts the place. A serial site whose seventh temple is still unread is in that
-- temple's region as scope (Malta's Ċentrali): offered where its read temples lie
BEGIN;
SELECT t_place() AS placing_arr, t_place() AS placing_mv \gset
SELECT t_record(4, 'Q8300022', :placing_arr) AS placing_arr_rec, t_record(4, 'Q8300023', :placing_mv) AS placing_mv_rec \gset
SELECT t_say(:placing_arr_rec, 'name', 'a chapel in Zealand waiting for a curator (fixture)'), t_say(:placing_arr_rec, 'location', pt(11.6, 55.4)),
       t_say(:placing_arr_rec, 'admission', 'admitted', 4),
       t_say(:placing_mv_rec, 'name', 'a chapel in Zealand a source moves to Scania (fixture)'), t_say(:placing_mv_rec, 'location', pt(11.6, 55.45)),
       t_say(:placing_mv_rec, 'admission', 'admitted', 4);
COMMIT;
SELECT expect('settle-070 an arrival waiting for a curator is in its region as fallback, and no reader reads it there',
  t_listing(:placing_arr, 1) || '/' || coalesce(t_regions(:placing_arr, 1), '-'), 'Zealand:point:fallback/-');
SELECT t_arrive(:placing_arr_rec, 'accepted');
SELECT t_arrive(:placing_mv_rec, 'accepted');
SELECT expect('settle-071 read, it is offered there', t_listing(:placing_arr, 1) || '/' || t_regions(:placing_arr, 1), 'Zealand:point:offered/Zealand:point');
SELECT t_say(:placing_mv_rec, 'location', pt(13.5, 55.9)) AS placing_mv_v \gset
-- settle re-places a place when its read ground changes, so the case marks it
SELECT mark_places(ARRAY[:placing_mv], true);
SELECT expect('settle-072 a move a source proposes waits, and only curators read the region it would put the place in, as scope',
  (SELECT status FROM claim_versions WHERE id = :placing_mv_v) || '/' || t_listing(:placing_mv, 1) || '/' || t_regions(:placing_mv, 1),
  'proposed/Scania:point:scope,Zealand:point:offered/Zealand:point');
BEGIN;
SELECT t_place() AS placing_malta, t_place() AS placing_temple1, t_place() AS placing_temple7 \gset
SELECT t_record(1, '8325', :placing_malta) AS placing_malta_rec \gset
SELECT t_say(:placing_malta_rec, 'name', 'the Megalithic Temples, as a fixture serial site');
SELECT t_record(10, '8325-001#1', :placing_temple1) AS placing_t1_rec, t_record(10, '8325-007#1', :placing_temple7) AS placing_t7_rec \gset
SELECT t_say(:placing_t1_rec, 'name', 'the first temple (fixture)'), t_say(:placing_t1_rec, 'location', pt(11.3, 55.3)),
       t_say(:placing_t1_rec, 'component_ref', '8325-001'), t_say(:placing_t1_rec, 'part_of', :placing_malta::text, skey => '8325', rl => 'component'),
       t_say(:placing_t7_rec, 'name', 'the seventh temple (fixture)'), t_say(:placing_t7_rec, 'component_ref', '8325-007'),
       t_say(:placing_t7_rec, 'part_of', :placing_malta::text, skey => '8325', rl => 'component');
SELECT t_record(5, 'Q8300024', :placing_temple7) AS placing_t7_arch \gset
SELECT t_say(:placing_t7_arch, 'name', 'the seventh temple (fixture)'), t_say(:placing_t7_arch, 'location', pt(13.9, 56.1)), t_say(:placing_t7_arch, 'admission', 'admitted', 5);
COMMIT;
SELECT expect('settle-073 a serial site is offered where its read temple lies and scope where only its unread seventh temple does; readers read the first',
  (SELECT r.status FROM records r WHERE r.id = :placing_t7_arch) || '/' || t_listing(:placing_temple7, 1) || '/' || t_listing(:placing_malta, 1) || '/' || t_regions(:placing_malta, 1),
  'proposed/Scania:point:fallback/Scania:part:scope,Zealand:part:offered/Zealand:part');
-- every reader of placement reads offered rows only
SELECT expect('settle-074 readers read offered rows only: the waiting move stays in Denmark, and neither it nor the serial site is a Scanian place',
  t_countries(:placing_mv) || '/' || t_countries(:placing_malta) || '/' || t_in(:placing_mv, :scania) || '/' || t_in(:placing_malta, :scania) || '/'
  || (SELECT count(*) FROM country_places('SE') x WHERE x.place_id IN (:placing_mv, :placing_malta)), 'DK/DK/false/false/0');

-- ---------------------------------------------------------------- a placement question in typed columns
-- the ask's reason, the countries it names and the region it cannot carry are columns, not text
SELECT expect('settle-075 placement_asks holds no free text: ask, reason, region, countries, the regions offered and how far',
  (SELECT string_agg(column_name || ':' || data_type, ',' ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'placement_asks'),
  'place_id:integer,release_id:smallint,ask:character varying,reason:character varying,region_id:integer,countries:ARRAY,offered:ARRAY,distance_m:integer');

-- ---------------------------------------------------------------- a dish known by its country (#2135, ADR-0219)
-- a dish known by its country is placed in the country's Stage 1 regions under the release's own point of view, and a
-- country code carries its item.
BEGIN;
SELECT t_place() AS d_dish \gset
SELECT t_say(t_record(12, 'Q444000081', :d_dish), 'name', 'Fixture dish');
SELECT t_record(12, 'Q444000081', :d_dish) AS d_dish_rec \gset
INSERT INTO claims (record_id, field, statement_key) VALUES (:d_dish_rec, 'country', 'DK') RETURNING id AS d_dish_cc \gset
INSERT INTO claim_versions (claim_id, value_code, value_item, asserted_run_id) VALUES (:d_dish_cc, 'DK', 'Q35', (SELECT max(id) FROM runs WHERE source_id = 12)) RETURNING id AS d_dish_c \gset
COMMIT;
SELECT expect('settle-076 A dish''s country, with its item, places it and gives its countries', t_countries(:d_dish) || '/' || t_regions(:d_dish) || '/' || (SELECT value_item FROM claim_versions WHERE id = :d_dish_c), 'DK/Denmark:source/Q35');

-- the Praetorium of Cologne, a component of the Lower German Limes, lies inside the Archäologische Zone by a within
-- statement, where its point alone may not put it
BEGIN;
SELECT t_place(8135) AS g_prae \gset
SELECT t_place(8136) AS g_limes \gset
SELECT t_place(8137) AS g_zone \gset
SELECT t_say(t_cur(:g_limes), 'name', 'Frontiers of the Roman Empire - The Lower German Limes (fixture)');
SELECT t_say(t_cur(:g_prae), 'name', 'Praetorium of Cologne'), t_say(t_cur(:g_prae), 'location', pt(6.9585, 50.9383));
SELECT t_say(t_cur(:g_prae), 'part_of', :g_limes::text, skey => 'limes', rl => 'component');
SELECT t_record(5, 'Q8190137', :g_zone) AS g_zone_rec \gset
SELECT t_say(:g_zone_rec, 'name', 'Archäologische Zone Köln');
SELECT t_say(:g_zone_rec, 'location', pt(6.9580, 50.9385));
SELECT t_say(:g_zone_rec, 'outline', ST_AsText(box(6.9560, 50.9370, 6.9600, 50.9395)));
SELECT t_arrive(:g_zone_rec, 'accepted');
SELECT settle_now();
SELECT expect('settle-077 a component''s point alone never puts it inside', (SELECT count(*) FROM lies_within WHERE inner_id = :g_prae)::text, '0');
SELECT t_say(t_record(12, 'Q8190135', :g_prae), 'within', :g_zone::text, skey => 'zone') AS g_prae_src \gset
SELECT t_say(t_cur(:g_prae), 'within', :g_zone::text, skey => 'zone', ans => :g_prae_src);
SELECT settle_now();
SELECT expect('settle-078 a within statement does (Wikidata''s, which a curator adopts)', (SELECT string_agg(outer_id || ':' || basis, ',') FROM lies_within WHERE inner_id = :g_prae), :g_zone || ':stated');
ROLLBACK;

-- an area that holds its own outline is pinned on it (ADR-0218 d5); a point keeps its coordinate; an outline or a
-- whole's leaves give the box a reader frames it by
BEGIN;
SELECT t_place(8140) AS g_nj \gset
SELECT t_record(9, 'Q8190140', :g_nj) AS g_nj_rec \gset
SELECT t_say(:g_nj_rec, 'name', 'Naqsh-e Jahan Square');
SELECT t_say(:g_nj_rec, 'location', pt(51.6777, 32.6590));
SELECT t_say(:g_nj_rec, 'outline', ST_AsText(box(51.6758, 32.6530, 51.6790, 32.6610)));
SELECT t_say(:g_nj_rec, 'type', 'square', 9);
SELECT t_arrive(:g_nj_rec, 'accepted');
SELECT settle_now();
SELECT expect('settle-079 a square that holds its own outline is pinned on it, not on the source''s point', (SELECT shape || '/' || ST_Equals(location, ST_PointOnSurface(outline)) || '/' || ST_Equals(location, ST_SetSRID(ST_MakePoint(51.6777, 32.6590), 4326)) FROM places WHERE id = :g_nj), 'area/true/false');
SELECT t_place(8141) AS g_mi \gset
SELECT t_record(12, 'Q8190141', :g_mi) AS g_mi_rec \gset
SELECT t_say(:g_mi_rec, 'name', 'Museum Island');
SELECT t_say(:g_mi_rec, 'location', pt(13.3990, 52.5190));
SELECT t_say(:g_mi_rec, 'outline', ST_AsText(box(13.3940, 52.5170, 13.4020, 52.5230)));
SELECT settle_now();
SELECT expect('settle-080 a point keeps its coordinate, its outline a drawing', (SELECT shape || '/' || ST_AsText(location) FROM places WHERE id = :g_mi), 'point/POINT(13.399 52.519)');
SELECT t_say(t_cur(:g_mi), 'shape', 'area');
SELECT settle_now();
SELECT expect('settle-081 a curator''s area moves the pin onto the island''s own outline', (SELECT shape || '/' || ST_Equals(location, ST_PointOnSurface(outline)) FROM places WHERE id = :g_mi), 'area/true');
SELECT expect('settle-082 its outline gives Museum Island its box and the zoom from which it reads', (SELECT array_to_string(ARRAY(SELECT round(x::numeric, 4) FROM unnest(focus_bbox) x), ',') || '/' || (shape_min_zoom = bbox_min_zoom(focus_bbox)) FROM places WHERE id = :g_mi), '13.3940,52.5170,13.4020,52.5230/true');
SELECT t_place(8150) AS g_sev \gset
SELECT t_place(8151) AS g_sev1 \gset
SELECT t_place(8152) AS g_sev2 \gset
SELECT t_place(8153) AS g_sev3 \gset
SELECT t_say(t_cur(:g_sev), 'name', 'Cathedral, Alcázar and Archivo de Indias in Seville');
SELECT t_say(t_record(12, 'Q8190151', :g_sev1), 'location', pt(-5.9931, 37.3858));
SELECT t_say(t_record(12, 'Q8190152', :g_sev2), 'location', pt(-5.9914, 37.3831));
SELECT t_say(t_record(12, 'Q8190153', :g_sev3), 'location', pt(-5.9926, 37.3845));
SELECT count(t_say(t_cur(x), 'part_of', :g_sev::text, skey => 'site', rl => 'component')) FROM unnest(ARRAY[:g_sev1, :g_sev2, :g_sev3]) x;
SELECT settle_now();
SELECT expect('settle-083 Seville''s site is framed by its three leaves, from the zoom that box gives', (SELECT array_to_string(ARRAY(SELECT round(x::numeric, 4) FROM unnest(focus_bbox) x), ',') || '/' || (shape_min_zoom = bbox_min_zoom(focus_bbox)) FROM places WHERE id = :g_sev), '-5.9931,37.3831,-5.9914,37.3858/true');
SELECT expect('settle-084 a point has no box', (SELECT (focus_bbox IS NULL)::text FROM places WHERE id = :g_sev1), 'true');
ROLLBACK;

-- the inscription and the Danger List stays are a typed row of the site (world_heritage_inscriptions, #2127), settled
-- from its shown statements, in one day form; what a rule read is a typed table too
BEGIN;
SELECT t_place(8170) AS g_wh \gset
SELECT t_record(1, '8170', :g_wh) AS g_wh_rec \gset
SELECT t_say(:g_wh_rec, 'name', 'A World Heritage Site (fixture)');
SELECT t_say(:g_wh_rec, 'listed', NULL, 1, '1996');
SELECT count(t_say(:g_wh_rec, 'criterion', c, 1, skey => c)) FROM unnest(ARRAY['i', 'iv']) c;
SELECT t_say(:g_wh_rec, 'area_ha', '12.5', 1);
SELECT t_say(:g_wh_rec, 'buffer_ha', '40', 1);
SELECT t_say(:g_wh_rec, 'danger', NULL, 1, '2004-07', '2006-07');
SELECT settle_now();
SELECT expect('settle-085 the inscription is one typed row settled from the site''s shown statements: its criteria, its area and its buffer zone''s', (SELECT array_to_string(criteria, ',') || '/' || area_ha || '/' || buffer_ha FROM world_heritage_inscriptions WHERE place_id = :g_wh), 'i,iv/12.5/40');
SELECT expect('settle-086 on the Danger List from July 2004 to July 2006, by the days of its statement', t_in_danger(:g_wh, d('2004-06-30')) || '/' || t_in_danger(:g_wh, d('2004-07-01')) || '/' || t_in_danger(:g_wh, d('2006-07-31')) || '/' || t_in_danger(:g_wh, d('2006-08-01')), 'false/true/true/false');
SELECT expect('settle-087 the inscription is the one typed home of the facts: no other table holds them, and a membership holds no danger', (to_regclass('danger_stays') IS NULL AND to_regclass('heritage_inscriptions') IS NULL AND NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'memberships'::regclass AND attname = 'danger_days' AND NOT attisdropped))::text, 'true');
SELECT t_place(8171) AS g_arch \gset
SELECT t_record(5, 'Q8190171', :g_arch) AS g_arch_rec \gset
INSERT INTO record_rule_reads (run_id, record_id, rule, classes, works) SELECT first_seen_run_id, id, 'admitted-by-class', '{Q839954}', 0 FROM records WHERE id = :g_arch_rec;
SELECT expect('settle-088 what a rule read is a typed row of the run and the record', (SELECT rule || '/' || array_to_string(classes, ',') FROM record_rule_reads WHERE record_id = :g_arch_rec), 'admitted-by-class/Q839954');
SELECT expect_error('settle-089 a class is an item', format('UPDATE record_rule_reads SET classes = %L WHERE record_id = %s', '{archaeological site}', :g_arch_rec), '23514');
ROLLBACK;

-- the score is the application's fame step's, written into one input the crowding reads (membership_fame); no derived
-- table holds a copy and no function of the model writes it
SELECT expect('settle-090 the score is one input, membership_fame, and no derived table holds a copy of it',
  (to_regclass('membership_fame') IS NOT NULL) || '/' || (SELECT count(*) FROM information_schema.columns WHERE table_name = 'memberships' AND column_name IN ('readers', 'guide_editions', 'editions', 'fame', 'scored_at')),
  'true/0');
SELECT expect('settle-091 the application writes a score and settle reads it: no function of the model writes membership_fame, tyr_settle may not',
  (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND NOT has_function_privilege('public', p.oid, 'EXECUTE')
      AND regexp_replace(p.prosrc, '--[^\n]*', '', 'g') ~* '(insert\s+into|update)\s+membership_fame') || '/' || (SELECT count(*) FROM pg_proc WHERE proname = 'refresh_fame')
  || '/' || has_table_privilege('tyr_app', 'membership_fame', 'INSERT') || '/' || has_table_privilege('tyr_settle', 'membership_fame', 'UPDATE')
  || '/' || has_table_privilege('tyr_settle', 'membership_fame', 'SELECT'),
  '0/0/true/false/true');
SET ROLE tyr_app;
SELECT expect_error('settle-624 the application writes no crowding: a membership is derived', 'UPDATE memberships SET crowded = true WHERE kind_id = 7', '42501');
RESET ROLE;
