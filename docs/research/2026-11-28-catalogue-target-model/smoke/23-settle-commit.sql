-- smoke/23-settle-commit.sql: Placement, the dirty set and settle (model.sql § 11 and § 15), what a commit settles:
-- two places of one outline, a World Heritage table, a version's key, the due set, a run's status moves, the arrival
-- gate, the checks that read the schema, the work tables and the statistics.
-- It runs under the canon's releases. Its cases that run under the provider's mirror are in smoke/10-settle.sql.
-- It holds ADR-0064, ADR-0204.
-- Cases settle-185 to settle-224, settle-250 to settle-252, settle-263, settle-620 to settle-623, settle-625 to settle-630,
-- settle-701 to settle-702, settle-950, settle-970 to settle-971, settle-280 to settle-283, settle-320 to settle-324,
-- settle-340 to settle-349, settle-360 to settle-363.
-- It needs from earlier files:
--   smoke/14-regions-first-release.sql: the helpers c_attr, c_copy_release, c_ground, c_rules
-- and smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- Two places of one outline carry nothing until a curator answers (the session's decision of 2026-11-20). The national
-- museum inside Castel Sant'Angelo and the castle, drawn with one outline: a walk round the castle counts no museum,
-- and a visit to the museum no castle, until a curator says the museum is seen only inside the castle; then a tick on
-- either visits both, for every traveller at once
BEGIN;
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000051020', 'placing traveller at the castle (fixture)', 'user'),
  ('00000000-0000-4000-8000-000000051021', 'placing traveller at the museum (fixture)', 'user');
SELECT id AS plc_ua FROM users WHERE uuid = '00000000-0000-4000-8000-000000051020' \gset
SELECT id AS plc_ub FROM users WHERE uuid = '00000000-0000-4000-8000-000000051021' \gset
INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (51020), (51021);
SELECT t_say(t_cur(51020), 'name', 'Museo Nazionale di Castel Sant''Angelo'), t_say(t_cur(51020), 'location', pt(12.4663, 41.9031)),
       t_say(t_cur(51020), 'outline', ST_AsText(box(12.4650, 41.9022, 12.4676, 41.9040))), t_say(t_cur(51020), 'admission', 'admitted', 2);
SELECT t_say(t_cur(51021), 'name', 'Castel Sant''Angelo'), t_say(t_cur(51021), 'location', pt(12.4663, 41.9031)),
       t_say(t_cur(51021), 'outline', ST_AsText(box(12.4650, 41.9022, 12.4676, 41.9040))), t_say(t_cur(51021), 'admission', 'admitted', 6);
SELECT settle_now(), t_open_due() >= 0;
INSERT INTO visits (user_id, place_id) VALUES (:plc_ua, 51021), (:plc_ub, 51020);
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('settle-185 one outline, no curator''s answer: one row of basis mutual, asked in the queue; the castle''s tick visits the castle alone, the museum''s the museum alone',
  (SELECT string_agg(basis, ',') FROM lies_within WHERE inner_id IN (51020, 51021) AND outer_id IN (51020, 51021))
  || '/' || (SELECT count(*) FROM queue WHERE ask = 'mutual' AND place_id IN (51020, 51021))
  || '/' || (SELECT string_agg(DISTINCT place_id::text, ',' ORDER BY place_id::text) FROM visited_places WHERE user_id = :plc_ua AND place_id IN (51020, 51021))
  || '/' || (SELECT string_agg(DISTINCT place_id::text, ',' ORDER BY place_id::text) FROM visited_places WHERE user_id = :plc_ub AND place_id IN (51020, 51021)),
  'mutual/1/51021/51020');
SELECT t_say(t_cur(51020), 'within', '51021', skey => 'castle', rl => 'only_inside');
SELECT settle_now(), t_open_due() >= 0;
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('settle-186 a curator says the museum is seen only inside the castle: the row is that answer, the queue asks no more, and both ticks visit both places',
  (SELECT string_agg(inner_id || '<' || outer_id || ':' || basis, ',') FROM lies_within WHERE inner_id IN (51020, 51021) AND outer_id IN (51020, 51021))
  || '/' || (SELECT count(*) FROM queue WHERE ask = 'mutual' AND place_id IN (51020, 51021))
  || '/' || (SELECT string_agg(DISTINCT place_id::text, ',' ORDER BY place_id::text) FROM visited_places WHERE user_id = :plc_ua AND place_id IN (51020, 51021))
  || '/' || (SELECT string_agg(DISTINCT place_id::text, ',' ORDER BY place_id::text) FROM visited_places WHERE user_id = :plc_ub AND place_id IN (51020, 51021)),
  '51020<51021:only_inside/0/51020,51021/51020,51021');
ROLLBACK;

-- The Fête de la Musique, held in France, ticked: in 2024 France is one leaf and the tick counts it; in a
-- 2025 release that gives France its thirteen regions the held row stands on the Stage 1 region, so the tick is
-- somewhere in France, painted lighter and counted on none of them. The baguette, which its source places in France by
-- country alone, is no ground and no event: it is asked where in both. Fixture release 512 (2025), places 51200-51201,
-- item Q5120101; rolled back.
BEGIN;
SELECT c_copy_release(24, 512, 'placing 2025 France (fixture)', '2025-12-31');
DELETE FROM canon_rules WHERE release_id = 512 AND region_id = crid('FR');
SELECT count(c_rules(512, 'fr/' || s, '+' || k, 'FR')) FROM (VALUES ('bretagne', 'FRA.x'), ('normandie', 'FRA.x-normandie'), ('hauts-de-france', 'FRA.x-hauts-de-france'), ('ile-de-france', 'FRA.x-ile-de-france'), ('grand-est', 'FRA.x-grand-est'), ('pays-de-la-loire', 'FRA.x-pays-de-la-loire'), ('centre-val-de-loire', 'FRA.x-centre-val-de-loire'), ('bourgogne-franche-comte', 'FRA.x-bourgogne-franche-comte'), ('nouvelle-aquitaine', 'FRA.x-nouvelle-aquitaine'), ('occitanie', 'FRA.x-occitanie'), ('auvergne-rhone-alpes', 'FRA.x-auvergne-rhone-alpes'), ('provence-alpes-cote-d-azur', 'FRA.x-provence-alpes-cote-d-azur'), ('corse', 'FRA.x-corse')) t(s, k);
SELECT c_rules(512, 'rule/fr-clipperton', '+FRA.x-clipperton');
UPDATE canon_region_releases SET access = 'expedition', access_evidence = 'expedition (fixture: no permanent civilian residents, no scheduled transport)'
 WHERE release_id = 512 AND region_id = crid('rule/fr-clipperton');
SELECT count(c_attr(512, 'canon', x, 'FR')) FROM (VALUES ('fr/bretagne'), ('fr/normandie'), ('fr/hauts-de-france'), ('fr/ile-de-france'), ('fr/grand-est'), ('fr/pays-de-la-loire'), ('fr/centre-val-de-loire'), ('fr/bourgogne-franche-comte'), ('fr/nouvelle-aquitaine'), ('fr/occitanie'), ('fr/auvergne-rhone-alpes'), ('fr/provence-alpes-cote-d-azur'), ('fr/corse'), ('rule/fr-clipperton')) t(x);
SELECT derive_release(512::smallint) > 0;
INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (51200), (51201);
SELECT t_say(t_cur(51200), 'name', 'Fête de la Musique'), t_say(t_cur(51200), 'held_in', t_canon_key('FR')::text, skey => 'fr');
SELECT t_record(12, 'Q5120101', 51201) AS baguette_rec \gset
SELECT t_say(:baguette_rec, 'name', 'Baguette'), t_say(:baguette_rec, 'country', 'FR', skey => 'FR');
SELECT settle_now(), t_open_due() >= 0;
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000051200', 'placing Fête de la Musique and a baguette (fixture)', 'user') RETURNING id AS baguette_user \gset
INSERT INTO visits (user_id, place_id) VALUES (:baguette_user, 51200), (:baguette_user, 51201);
SELECT expect('settle-187 an event held in France counts France''s one leaf in 2024; in 2025, France a Stage 1 region over its thirteen regions, the tick is lighter on France and counted on none of the thirteen; a dish its source places in France by country alone is asked where in both',
  c_ground(:baguette_user, 24) || ' > ' || c_ground(:baguette_user, 512)  || ' | ' || (SELECT count(*) FROM t_ground_in(:baguette_user, 512::smallint) g JOIN canon_regions cr ON cr.id = g.region_id WHERE cr.external_id LIKE 'fr/%')
  || ' | ' || (SELECT string_agg(x.access || ' ' || x.k || ' of ' || x.n, ', ' ORDER BY x.o) FROM t_progress_in(:baguette_user, 'FR', 512::smallint) WITH ORDINALITY x(access, k, n, o)),
  '-:asked,FR:counted > -:asked,FR:lighter | 0 | ordinary 0 of 13, expedition 0 of 1');
ROLLBACK;

-- World Heritage facts in a typed table (#2127), the gate's one read, settle's statistics and JIT, the rules held
-- without trigger depth, and two CHECKs no case wrote against. Fixtures: places made in one transaction rolled back,
-- World Heritage ids 5201-5209, items Q5200001-Q5200009, a world view named whs.
SELECT expect('settle-188 settle keeps no counter of its own: its calls are read from the function statistics',
  (to_regclass('settle_calls') IS NULL)::text || '/' || (calls() > 0), 'true/true');
SELECT expect('settle-189 JIT is off by the database''s setting alone, which log_settings() names for the backend to check at its start; no function sets it',
  (SELECT expected FROM log_settings() WHERE name = 'jit')
  || '/' || (SELECT count(*) FROM pg_db_role_setting s JOIN pg_database db ON db.oid = s.setdatabase
              WHERE db.datname = current_database() AND s.setrole = 0 AND 'jit=off' = ANY (s.setconfig))
  || '/' || (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND array_to_string(proconfig, ',') LIKE '%jit=%'),
  'off/1/0');
SELECT expect('settle-190 the gate reads the statement''s accepted version in its one probe of the statement''s versions, never in a read of its own, and keeps no flag nothing reads',
  (SELECT (position('was_any' IN prosrc) = 0) || '/' || (prosrc NOT LIKE '%FROM claim_versions%') || '/'
          || (length(prosrc) - length(replace(prosrc, 'version_said_before(', ''))) / length('version_said_before(')
     FROM pg_proc WHERE proname = 'claim_versions_gate' AND pronamespace = 'public'::regnamespace), 'true/true/1');
SELECT expect('settle-191 no rule of the model reads the trigger depth',
  (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND prosrc LIKE '%pg_trigger_depth%')::text, '0');
-- the curators' source written with UNESCO as its whole's source would publish the curators' waiting records whenever a
-- UNESCO arrival is accepted (publish_component_lines()), as the World Heritage components' lines are
SELECT expect_error('settle-192 the curators'' source names no source it is the components of',
  format('UPDATE sources SET components_of = %s WHERE role = %L', (SELECT components_of FROM sources WHERE role = 'components'), 'curator'), '23514');
SELECT expect_error('settle-193 nor is a components source the components of none',
  format('UPDATE sources SET components_of = NULL WHERE role = %L', 'components'), '23514');

BEGIN;
SELECT t_place() AS whi_cologne, t_place() AS whi_mzab \gset
SELECT t_record(1, '5201', :whi_cologne) AS whi_cologne_rec, t_record(1, '5202', :whi_mzab) AS whi_mzab_rec \gset
SELECT t_say(:whi_cologne_rec, 'name', 'Cologne Cathedral (whs)'), t_say(:whi_cologne_rec, 'location', pt(6.9583, 50.9413)),
       t_say(:whi_cologne_rec, 'listed', NULL, 1, '1996-12'), t_say(:whi_cologne_rec, 'danger', NULL, 1, '2004-07', '2006-07');
-- the M'Zab Valley as a run misread it (fixture: criterion iv for v)
SELECT t_say(:whi_mzab_rec, 'name', 'M''Zab Valley (whs)'), t_say(:whi_mzab_rec, 'location', pt(3.6833, 32.4833)),
       t_say(:whi_mzab_rec, 'listed', NULL, 1, '1982');
SELECT count(t_say(:whi_mzab_rec, 'criterion', c, 1, skey => c)) FROM unnest(ARRAY['iv', 'iii', 'ii']) c;
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-194 Cologne Cathedral''s stay on the Danger List is one typed period of its inscription, July 2004 to July 2006: in danger in 2005, not in 2003 nor in 2007 nor today',
  (SELECT count(*) FROM world_heritage_inscriptions w CROSS JOIN LATERAL unnest(w.danger_days) WHERE w.place_id = :whi_cologne)
  || '/' || t_in_danger(:whi_cologne, d('2005-06-01')) || '/' || t_in_danger(:whi_cologne, d('2003-06-01'))
  || '/' || t_in_danger(:whi_cologne, d('2007-06-01')) || '/' || t_in_danger(:whi_cologne, today_day()), '1/true/false/false/false');
SELECT array_to_string(criteria, ',') AS whi_mzab_read FROM world_heritage_inscriptions WHERE place_id = :whi_mzab \gset
-- a curator corrects the criteria through the gate: the set (ii), (iii), (v), which replaces the run's
SELECT count(t_say(t_cur(:whi_mzab), 'criterion', c, 1, skey => c)) FROM unnest(ARRAY['ii', 'iii', 'v']) c;
SELECT array_to_string(criteria, ',') AS whi_mzab_unsettled FROM world_heritage_inscriptions WHERE place_id = :whi_mzab \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-195 the M''Zab Valley''s criteria are read off its inscription, a set in the List''s order: the run''s reading, and the curator''s correction to (ii), (iii), (v) once the commit settles it',
  :'whi_mzab_read' || '/' || :'whi_mzab_unsettled' || '/' || (SELECT array_to_string(criteria, ',') FROM world_heritage_inscriptions WHERE place_id = :whi_mzab),
  'ii,iii,iv/ii,iii,iv/ii,iii,v');
SELECT expect_error('settle-196 the criteria are a set in the List''s order: out of order, it is refused',
  format('UPDATE world_heritage_inscriptions SET criteria = %L WHERE place_id = %s', '{v,ii}', :whi_mzab), '23514');
SELECT expect_error('settle-197 and a criterion twice is refused',
  format('UPDATE world_heritage_inscriptions SET criteria = %L WHERE place_id = %s', '{ii,ii}', :whi_mzab), '23514');
SELECT expect_error('settle-198 and an area below nothing is refused',
  format('UPDATE world_heritage_inscriptions SET area_ha = -1 WHERE place_id = %s', :whi_mzab), '23514');
SELECT expect('settle-199 every inscription is its site''s shown statements of kind 1 across the catalogue (criteria, areas, buffer zone, danger), and every World Heritage membership has one',
  ((SELECT count(*) FROM world_heritage_inscriptions w
     CROSS JOIN LATERAL (SELECT criteria_set(coalesce(array_agg(s.value_code) FILTER (WHERE s.field = 'criterion'), '{}')) AS criteria,
                                min(s.value_num) FILTER (WHERE s.field = 'area_ha') AS area_ha,
                                min(s.value_num) FILTER (WHERE s.field = 'buffer_ha') AS buffer_ha,
                                (array_agg(ST_Multi(s.value_geom)) FILTER (WHERE s.field = 'buffer_outline'))[1] AS buffer_outline,
                                coalesce(range_agg(s.shown_days) FILTER (WHERE s.field = 'danger'), '{}') AS danger_days
                           FROM shown_claims s WHERE s.place_id = w.place_id AND s.kind_key = 1) x
    WHERE (w.criteria, w.area_ha, w.buffer_ha, w.buffer_outline, w.danger_days)
          IS DISTINCT FROM (x.criteria, x.area_ha, x.buffer_ha, x.buffer_outline, x.danger_days))
   + (SELECT count(*) FROM memberships m WHERE m.kind_id = 1
         AND NOT EXISTS (SELECT 1 FROM world_heritage_inscriptions w WHERE w.place_id = m.place_id)))::text, '0');

SELECT expect_error('settle-200 a statement is written only of a subject its scope fits: a World Heritage criterion stated of no kind is refused, never kept moot',
  format('INSERT INTO claims (record_id, field, statement_key) VALUES (%s, %L, %L)', :whi_mzab_rec, 'criterion', 'vi'), '23514');

-- thieboudienne, Saint-Louis's dish, placed there by a curator; a version's key moves only to another key of the same
-- region, so a write moving it to Dakar's is a new value and is refused
INSERT INTO world_views (name, description) VALUES ('whs regions of Senegal (fixture)', 'two cities, drawn') RETURNING id AS whi_wv \gset
SELECT w_draw(:whi_wv, 'Saint-Louis (whs)', box(-16.6, 15.8, -16.3, 16.2)) AS whi_stl, w_draw(:whi_wv, 'Dakar (whs)', box(-17.6, 14.5, -17.1, 14.9)) AS whi_dkr \gset
SELECT t_place() AS whi_thieb \gset
SELECT t_say(t_cur(:whi_thieb), 'name', 'Thieboudienne (whs)');
SELECT t_say(t_cur(:whi_thieb), 'placed_in', t_view_key(:whi_stl)::text, skey => 'saint-louis') AS whi_thieb_v \gset
SELECT expect_error('settle-201 a version''s region key moves only to another key of the region it names: to another region''s key it is a new value, refused',
  format('UPDATE claim_versions SET value_region_key = %s WHERE id = %s', t_view_key(:whi_dkr), :whi_thieb_v), '23514');

-- the application's role makes a trigger of its own, and from it writes at trigger depth 2 the Places of worship run's
-- record of the cathedral, taken in by a curator, with its name (gated, shown)
SELECT t_record(4, 'Q5200001', :whi_cologne) AS whi_pow_rec \gset
SELECT t_say(:whi_pow_rec, 'name', 'Kölner Dom (whs)') AS whi_pow_name \gset
SELECT t_arrive(:whi_pow_rec, 'accepted');
SELECT id AS whi_name_claim FROM claims WHERE record_id = :whi_cologne_rec AND field = 'name' \gset
SELECT settle_now(), t_open_due() >= 0;
SET ROLE tyr_app;
CREATE TEMP TABLE whi_depth (stmt text);
CREATE FUNCTION pg_temp.whi_depth_run() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN EXECUTE NEW.stmt; RETURN NULL; END $$;
CREATE TRIGGER whi_depth_t AFTER INSERT ON whi_depth FOR EACH ROW EXECUTE FUNCTION pg_temp.whi_depth_run();
SELECT expect_error('settle-202 a World Heritage arrival a list was read for never goes back to waiting, written from a trigger of the application''s own',
  format('INSERT INTO whi_depth VALUES (%L)', format('UPDATE records SET status = %L WHERE id = %s', 'proposed', :whi_cologne_rec)), '23514');
SELECT expect_error('settle-203 a gated source''s accepted shown value is not retracted by a write of the application''s, from a trigger of its own: the role holds no grant on a retraction, which only what supersedes it writes',
  format('INSERT INTO whi_depth VALUES (%L)', format('UPDATE claim_versions SET retracted_at = now() WHERE id = %s', :whi_pow_name)), '42501');
SELECT expect_error('settle-204 no writer sets a statement moot, from a trigger of the application''s own: it is its scope against its subject',
  format('INSERT INTO whi_depth VALUES (%L)', format('UPDATE claims SET moot = true WHERE id = %s', :whi_name_claim)), '428C9');
SELECT expect_error('settle-205 a statement''s subject is its record''s at any depth: moved from a trigger of the application''s own, the key refuses it',
  format('INSERT INTO whi_depth VALUES (%L)', format('UPDATE claims SET place_id = %s WHERE id = %s', :whi_mzab, :whi_name_claim)), '23503');
SELECT expect_error('settle-206 the inscription is settle''s alone: the application''s role writes none',
  format('UPDATE world_heritage_inscriptions SET criteria = %L WHERE place_id = %s', '{i}', :whi_mzab), '42501');
RESET ROLE;
-- the curator's answer to the run's newer name supersedes the accepted one once the answer is in, and names the curator
SELECT t_say(:whi_pow_rec, 'name', 'Hohe Domkirche St. Petrus (whs)') AS whi_pow_name2 \gset
SELECT t_answer(:whi_pow_name2, 'accepted');
SELECT expect('settle-207 a curator accepting a gated source''s newer value retracts the older one, naming the curator: the newer accepted version allows it',
  (SELECT status FROM claim_versions WHERE id = :whi_pow_name2) || '/'
  || (SELECT (retracted_at IS NOT NULL) || ':' || retracted_by FROM claim_versions WHERE id = :whi_pow_name), 'accepted/true:1');
-- a retraction has one writer, the trigger that supersedes (a newer version, an answer accepting another, an accepted
-- drop): no other function of the model sets retracted_*, and the application's role may not
SELECT expect('settle-620 a retraction has one writer: only claim_versions_supersede() sets a version''s retracted_*, and the application''s role holds no grant to',
  (SELECT coalesce(string_agg(p.proname, ', ' ORDER BY p.proname), 'none') FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace AND p.proname <> 'claim_versions_supersede'
      AND regexp_replace(p.prosrc, '--[^\n]*', '', 'g') ~* '(\mSET|,)\s*retracted_(at|run_id|by)\s*=|\mNEW\.retracted_[a-z_]+\s*:=')
  || '/' || has_column_privilege('tyr_app', 'claim_versions', 'retracted_at', 'UPDATE')
  || '/' || has_column_privilege('tyr_app', 'claim_versions', 'retracted_by', 'INSERT'), 'none/false/false');
-- Myra's item holds two points, modern Demre and the theatre 1.2 km away (fixture points), and no outline or other view
-- decides between them (ADR-0204 d2, d5): the run states both, its choice (the first, Demre's) last
SELECT t_place() AS whi_myra \gset
SELECT t_record(5, 'Q5200002', :whi_myra) AS whi_myra_rec \gset
SELECT t_say(:whi_myra_rec, 'name', 'Myra (whs)');
SELECT t_say(:whi_myra_rec, 'location', pt(29.9853, 36.2585), skey => 'myra-theatre') AS whi_myra_v1 \gset
SELECT t_say(:whi_myra_rec, 'location', pt(29.9853, 36.2475), skey => 'myra-town') AS whi_myra_v2 \gset
SELECT t_arrive(:whi_myra_rec, 'accepted');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-208 a run''s choice among its item''s coordinates that nothing decides is a curator''s question: the overlap of its two points is asked, of the run''s choice, which the place shows meanwhile',
  (SELECT string_agg(ask || ':' || (version_id = :whi_myra_v2), ',') FROM queue WHERE place_id = :whi_myra AND ask = 'overlap')
  || '/' || (SELECT round(ST_Y(location)::numeric, 4) FROM places WHERE id = :whi_myra), 'overlap:true/36.2475');
SELECT t_rank(:whi_myra_rec, 'location', 'preferred', NULL, 'myra-theatre');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-209 a curator who prefers the theatre''s point answers it: shown, and asked no more',
  (SELECT count(*) FROM queue WHERE place_id = :whi_myra AND ask = 'overlap') || '/' || (SELECT round(ST_Y(location)::numeric, 4) FROM places WHERE id = :whi_myra), '0/36.2585');
ROLLBACK;
SELECT expect('settle-210 the part leaves nothing behind: its places, ids, view and the application''s own trigger are gone',
  ((SELECT count(*) FROM identifiers WHERE (scheme = 'whc' AND value LIKE '520_') OR (scheme = 'wikidata' AND value LIKE 'Q520000_'))
   + (SELECT count(*) FROM world_views WHERE name LIKE 'whs%') + (SELECT count(*) FROM places WHERE name LIKE '%(whs)')
   + (SELECT count(*) FROM pg_proc WHERE proname = 'whi_depth_run') + coalesce((SELECT 1 FROM pg_class WHERE relname = 'whi_depth'), 0))::text, '0');

-- Aachen Cathedral's UNESCO record held on a duplicate (63051) with its criteria (i), (ii), (iv) and (vi), beside the
-- cathedral's Places of worship record (63050): a curator's "same" folds the duplicate into the cathedral, so its World
-- Heritage membership goes at the commit and its inscription with it (#2127), and the cathedral's card reads the
-- criteria
BEGIN;
INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (63050), (63051);
SELECT t_record(4, 'Q63000050', 63050) AS placed_ac_rec \gset
SELECT t_say(:placed_ac_rec, 'name', 'Aachen Cathedral (placed)'), t_say(:placed_ac_rec, 'admission', 'admitted', 4);
SELECT t_arrive(:placed_ac_rec, 'accepted');
SELECT t_record(1, '6305', 63051) AS placed_wh_rec \gset
SELECT t_say(:placed_wh_rec, 'name', 'Aachen Cathedral (placed)'), t_say(:placed_wh_rec, 'listed', NULL, 1, '1978');
SELECT count(t_say(:placed_wh_rec, 'criterion', c, 1, skey => c)) FROM unnest(ARRAY['i', 'ii', 'iv', 'vi']) c;
SELECT settle_now(), t_open_due() >= 0;
SELECT coalesce((SELECT kind_id || ':' || array_to_string(criteria, ',') FROM world_heritage_inscriptions WHERE place_id = 63051), 'none') AS placed_wh_before \gset
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', 63050, 63051, 'similar', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS placed_ac_q \gset
WITH m AS (UPDATE identifiers SET place_id = 63050 WHERE place_id = 63051 RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) SELECT id, 63051, 63050, 'merge', :placed_ac_q, 1 FROM m;
UPDATE places SET merged_into_id = 63050 WHERE id = 63051;
SET CONSTRAINTS places_merge_guard, identifiers_guard IMMEDIATE;
SELECT t_try('SELECT settle_now()') AS placed_wh_settle \gset
SELECT expect('settle-211 the duplicate''s World Heritage membership and its inscription go at the commit''s settle, and the cathedral''s inscription reads the criteria',
  :'placed_wh_before' || '/' || :'placed_wh_settle'
  || '/' || (SELECT count(*) FROM memberships WHERE place_id = 63051) || ':' || (SELECT count(*) FROM world_heritage_inscriptions WHERE place_id = 63051)
  || '/' || coalesce((SELECT kind_id || ':' || array_to_string(criteria, ',') FROM world_heritage_inscriptions WHERE place_id = 63050), 'none'),
  '1:i,ii,iv,vi/ok/0:0/1:i,ii,iv,vi');
SELECT expect_error('settle-212 an inscription''s kind is World Heritage by construction: no writer names it',
  'UPDATE world_heritage_inscriptions SET kind_id = 4 WHERE place_id = 63050', '428C9');
ROLLBACK;

-- On the List in Danger on a day: Cologne Cathedral's stay, July 2004 to July 2006 (fixture record), read by the model's
-- one function, which the application's role executes as a card, a list and a trip do
BEGIN;
INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (63075);
SELECT t_record(1, '6307', 63075) AS placed_col_rec \gset
SELECT t_say(:placed_col_rec, 'name', 'Cologne Cathedral (placed)'), t_say(:placed_col_rec, 'location', pt(6.9583, 50.9413)),
       t_say(:placed_col_rec, 'listed', NULL, 1, '1996-12'), t_say(:placed_col_rec, 'danger', NULL, 1, '2004-07', '2006-07');
SELECT settle_now(), t_open_due() >= 0;
SET LOCAL ROLE tyr_app;
SELECT expect('settle-213 Cologne Cathedral is in danger on a trip of 2005, not on one of 2003 nor of 2007, nor today, as the model''s places_in_danger() reads it',
  t_in_danger(63075, d('2005-06-01')) || '/' || t_in_danger(63075, d('2003-06-01')) || '/' || t_in_danger(63075, d('2007-06-01'))
  || '/' || t_in_danger(63075, today_day()), 'true/false/false/false');
RESET ROLE;
ROLLBACK;

-- The due set (questions_due, ruling 117 amended): a question that follows a state is marked due by the write that
-- makes it so and opened by the application's opener (the smoke's stand-in, t_open_due()); a mark survives an opener
-- that rolls back and is asked by the next sweep. The Guggenheim refused by a rule change on Art Museums' next run.
BEGIN;
SELECT t_place(82001) AS due_gug \gset
SELECT t_run(2) AS due_run1 \gset
SELECT t_record(2, 'Q982000001', :due_gug) AS due_rec \gset
SELECT t_say(:due_rec, 'name', 'Solomon R. Guggenheim Museum (due fixture)'), t_say(:due_rec, 'location', pt(-73.9590, 40.7830)),
       t_say(:due_rec, 'admission', 'admitted', 2, rsn => 'admitted-by-readers');
SELECT t_arrive(:due_rec, 'accepted');
SELECT settle_now();
SELECT t_run(2) AS due_run2 \gset
SELECT t_say(:due_rec, 'admission', 'refused', 2, rsn => 'rule-change') AS due_no \gset
SELECT settle_now();
SELECT expect('settle-621 a settle marks a run''s question due, naming its record, the refusing version and its run, and opens none itself',
  coalesce((SELECT string_agg(record_id || ':' || version_id || ':' || run_id || ':' || closes, ',') FROM questions_due WHERE ask = 'admission' AND place_id = :due_gug), 'none')
  || '/' || (SELECT count(*) FROM questions WHERE place_id = :due_gug), :due_rec || ':' || :due_no || ':' || :due_run2 || ':false/0');
SAVEPOINT due_opener;
SELECT t_open_due('admission') >= 0;
SELECT count(*) AS due_opened FROM questions WHERE place_id = :due_gug AND ask = 'admission' \gset
ROLLBACK TO SAVEPOINT due_opener;
SELECT (SELECT count(*) FROM questions_due WHERE ask = 'admission' AND place_id = :due_gug) AS due_kept,
       (SELECT count(*) FROM questions WHERE place_id = :due_gug) AS due_none \gset
SELECT t_open_due('admission') >= 0;
SELECT expect('settle-622 an opener whose transaction rolls back leaves the mark due, and the next sweep asks it, once, as the run''s',
  :due_opened || '/' || :due_kept || '/' || :due_none || '/'
  || (SELECT count(*) || ':' || min(opener) || ':' || min(opened_run_id) FROM questions WHERE place_id = :due_gug AND ask = 'admission')
  || '/' || (SELECT count(*) FROM questions_due WHERE place_id = :due_gug), '1/1/0/1:run:' || :due_run2 || '/0');
ROLLBACK;
SELECT expect('settle-623 the due set is the database''s: the application''s role reads it and takes it through its one reader, and writes none of it',
  has_table_privilege('tyr_app', 'questions_due', 'SELECT') || '/' || has_table_privilege('tyr_app', 'questions_due', 'INSERT')
  || '/' || has_table_privilege('tyr_app', 'questions_due', 'DELETE') || '/' || has_function_privilege('tyr_app', 'take_due_questions(text, int)', 'EXECUTE')
  || '/' || has_table_privilege('tyr_settle', 'questions', 'INSERT') || '/' || (SELECT count(*) FROM pg_proc WHERE proname IN ('ask_outlines', 'outline_agreement_min')),
  'true/false/false/true/false/0');

-- A run's status moves are @tyr/shared/runStatuses' list, emitted into guard_run_status_move() (#794): a run closes
-- from running and never runs again, and a stopped placement turns its success to partial; an import goes running ->
-- matching -> reviewing, or fails from either of the first two
BEGIN;
SELECT t_run(2) AS rs_run \gset
INSERT INTO import_runs (source_type) VALUES ('wikivoyage') RETURNING id AS rs_import \gset
SELECT expect('settle-625 a run moves as the shared list says, and no other way',
  t_try(format('UPDATE runs SET status = %L, completed_at = now() WHERE id = %s', 'success', :rs_run))
  || '/' || t_try(format('UPDATE runs SET status = %L WHERE id = %s', 'partial', :rs_run))
  || '/' || t_try(format('UPDATE runs SET status = %L WHERE id = %s', 'success', :rs_run))
  || '/' || t_try(format('UPDATE runs SET status = %L WHERE id = %s', 'failed', :rs_run))
  || '/' || t_try(format('UPDATE runs SET status = %L, completed_at = NULL WHERE id = %s', 'running', :rs_run)),
  'ok/ok/23514/23514/23514');
SELECT expect('settle-626 an import moves as the shared list says: it never skips matching, and nothing leaves a review',
  t_try(format('UPDATE import_runs SET status = %L WHERE id = %s', 'reviewing', :rs_import))
  || '/' || t_try(format('UPDATE import_runs SET status = %L WHERE id = %s', 'matching', :rs_import))
  || '/' || t_try(format('UPDATE import_runs SET status = %L WHERE id = %s', 'reviewing', :rs_import))
  || '/' || t_try(format('UPDATE import_runs SET status = %L WHERE id = %s', 'failed', :rs_import)),
  '23514/ok/ok/23514');
ROLLBACK;

-- The arrival gate (records_gate()): a gated source's record arrives waiting whatever its writer sends; a curator's no
-- to an arrival may be taken back; a decided World Heritage arrival never goes back to waiting; and publishing a site
-- publishes the component lines that still name it, never one whose relation the list took back
BEGIN;
SELECT t_run(4) AS ag_run4 \gset
SELECT t_place(82201) AS ag_p1, t_place(82202) AS ag_p2, t_place(82203) AS ag_site, t_place(82204) AS ag_c1, t_place(82205) AS ag_c2 \gset
INSERT INTO identifiers (scheme, value, place_id) SELECT id_scheme, 'Q82201', :ag_p1 FROM sources WHERE id = 4 RETURNING id AS ag_ident \gset
SELECT expect('settle-627 a Places of worship record its writer sends accepted is refused: a gated arrival waits for a curator',
  t_try(format('INSERT INTO records (source_id, scheme, identifier_id, place_id, first_seen_run_id, last_seen_run_id, status) SELECT 4, id_scheme, %s, %s, %s, %s, %L FROM sources WHERE id = 4',
               :ag_ident, :ag_p1, :ag_run4, :ag_run4, 'accepted')), '23514');
SELECT t_record(5, 'Q82202', :ag_p2) AS ag_fuladi \gset
SELECT t_say(:ag_fuladi, 'name', 'Fuladi caves');
UPDATE records SET status = 'refused', decided_by = 1 WHERE id = :ag_fuladi;
SELECT t_try(format('UPDATE records SET status = %L, decided_by = 1 WHERE id = %s', 'accepted', :ag_fuladi)) AS ag_taken_back \gset
SELECT expect('settle-628 a curator who refused the Fuladi caves as an arrival may accept them later',
  :'ag_taken_back' || '/' || (SELECT status FROM records WHERE id = :ag_fuladi), 'ok/accepted');
-- with UNESCO gated, as statements-701 holds it: the site and its lines arrive waiting
UPDATE sources SET gated = true WHERE id = 1;
SELECT t_record(1, '8227', :ag_site) AS ag_whs \gset
SELECT t_say(:ag_whs, 'name', 'A World Heritage site (fixture arrival)');
SELECT t_record(10, '8227-001#1', :ag_c1) AS ag_line1, t_record(10, '8227-002#1', :ag_c2) AS ag_line2 \gset
SELECT t_say(:ag_line1, 'part_of', :ag_site::text, skey => '8227', rl => 'component'),
       t_say(:ag_line2, 'part_of', :ag_site::text, skey => '8227', rl => 'component');
-- the list takes the second line's relation back before the site is published
SELECT t_drop(:ag_line2, 'part_of', NULL, '8227') IS NOT NULL;
SELECT t_arrive(:ag_whs, 'accepted');
SELECT expect('settle-629 publishing a site publishes the component line that names it, and leaves waiting the one whose relation was taken back',
  (SELECT string_agg(status, ',' ORDER BY id) FROM records WHERE id IN (:ag_line1, :ag_line2)), 'accepted,proposed');
SELECT expect('settle-630 a World Heritage arrival a curator decided never goes back to waiting, though no listing was read for it',
  t_try(format('UPDATE records SET status = %L WHERE id = %s', 'proposed', :ag_whs)), '23514');
ROLLBACK;

-- The checks that read the schema read it loaded (#2634, ADR-0064): owners.json, read whole at the top of this file,
-- against the catalogue (the triggers, the functions that return nothing, the entry points, the functions kept under a
-- forced plan mode, the tables a copier or a run step writes), the columns' names, and rowtypes.generated.ts against
-- what gen-rowtypes.sql reads from pg_proc. The model's functions: in public, not an extension's, never PUBLIC's (the
-- smoke's helpers are), each with the names it calls, read from its body with its comments left out and from its
-- arguments' defaults.
CREATE TEMP TABLE schema_fns AS
SELECT p.oid, p.proname::text AS name, l.lanname::text AS lang, p.prorettype, p.provolatile = 'v' AS writes,
       coalesce(p.proconfig, '{}') @> ARRAY['plan_cache_mode=force_custom_plan'] AS forcing,
       EXISTS (SELECT 1 FROM unnest(p.proconfig) s WHERE s LIKE 'plan\_cache\_mode=%') AS own_mode,
       ARRAY(SELECT DISTINCT lower(m[1]) FROM regexp_matches(regexp_replace(p.prosrc, '--[^\n]*', '', 'g'), '([A-Za-z_][A-Za-z0-9_]*)\s*\(', 'g') m) AS body_calls,
       ARRAY(SELECT DISTINCT lower(m[1]) FROM regexp_matches(pg_get_function_arguments(p.oid), '([A-Za-z_][A-Za-z0-9_]*)\s*\(', 'g') m) AS default_calls
  FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
 WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f' AND NOT has_function_privilege('public', p.oid, 'EXECUTE')
   AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e');
SELECT expect('settle-214 every trigger of the model is one owners.json allowed_triggers lists, on its table and running its function, and every one listed is created',
  (WITH allowed AS (SELECT a ->> 'trigger' AS trg, a ->> 'table' AS tbl, a ->> 'function' AS fn
                      FROM jsonb_array_elements(:'owners'::jsonb -> 'allowed_triggers') a),
        created AS (SELECT t.tgname::text AS trg, c.relname::text AS tbl, p.proname::text AS fn
                      FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_proc p ON p.oid = t.tgfoid
                     WHERE NOT t.tgisinternal AND c.relnamespace = 'public'::regnamespace)
   SELECT coalesce(string_agg(x, '; ' ORDER BY x), 'none') FROM (
     SELECT 'created, not allowed: ' || trg || ' ON ' || tbl || ' (' || fn || ')' AS x FROM (SELECT * FROM created EXCEPT SELECT * FROM allowed) d
     UNION ALL
     SELECT 'allowed, not created: ' || trg || ' ON ' || tbl || ' (' || fn || ')' FROM (SELECT * FROM allowed EXCEPT SELECT * FROM created) d) e),
  'none');
SELECT expect('settle-215 a function of the model that returns nothing, or a volatile one that returns something (a job''s step that answers what it did), is called by another, in its body or in an argument''s default, or is an entry point owners.json names',
  (SELECT coalesce(string_agg(g.oid::regprocedure::text, ', ' ORDER BY g.name), 'none')
     FROM schema_fns g
    WHERE (g.prorettype = 'void'::regtype OR (g.writes AND g.prorettype <> 'trigger'::regtype))
      AND NOT EXISTS (SELECT 1 FROM schema_fns q WHERE q.name <> g.name AND g.name = ANY (q.body_calls || q.default_calls))
      AND g.name NOT IN (SELECT e ->> 'function' FROM jsonb_array_elements(:'owners'::jsonb -> 'entry_points') e)),
  'none');
SELECT expect('settle-216 a call in an argument''s default is a call: held_within_reach() calls nearest_leaf_reach_m() in its reach''s default only',
  (SELECT bool_or('nearest_leaf_reach_m' = ANY (q.default_calls) AND NOT 'nearest_leaf_reach_m' = ANY (q.body_calls))::text
     FROM schema_fns q WHERE q.name = 'held_within_reach'),
  'true');
SELECT expect('settle-217 every function owners.json names as an entry point is a function of the model',
  (SELECT coalesce(string_agg(e ->> 'function', ', ' ORDER BY e ->> 'function'), 'none')
     FROM jsonb_array_elements(:'owners'::jsonb -> 'entry_points') e
    WHERE NOT EXISTS (SELECT 1 FROM schema_fns f WHERE f.name = e ->> 'function')),
  'none');
-- Whether the planner inlines a SQL function where a caller reads it: one that returns a set in a FROM, any other in a
-- select list, its arguments the columns of a subquery the planner keeps (OFFSET 0), so no constant folds the call
-- away. NULL where an argument is a pseudo-type no call can be built for.
CREATE FUNCTION pg_temp.t_schema_inlined(f oid) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
  p pg_proc;
  cols text;
  args text;
  plan text;
BEGIN
  SELECT * INTO p FROM pg_proc WHERE oid = f;
  IF EXISTS (SELECT 1 FROM unnest(p.proargtypes::oid[]) t JOIN pg_type y ON y.oid = t WHERE y.typtype = 'p') THEN
    RETURN NULL;
  END IF;
  SELECT string_agg(format('NULL::%s AS a%s', format_type(u.t, NULL), u.i), ', ' ORDER BY u.i),
         string_agg(CASE WHEN p.provariadic <> 0 AND u.i = p.pronargs THEN 'VARIADIC ' ELSE '' END || 's.a' || u.i, ', ' ORDER BY u.i)
    INTO cols, args
    FROM unnest(p.proargtypes::oid[]) WITH ORDINALITY u(t, i);
  IF p.proretset THEN
    EXECUTE format('EXPLAIN (VERBOSE, FORMAT JSON) SELECT * FROM (SELECT %s OFFSET 0) s, LATERAL public.%I(%s) x',
                   coalesce(cols, '1 AS a0'), p.proname, coalesce(args, '')) INTO plan;
    RETURN position(format('"Function Name": "%s"', p.proname) IN plan) = 0;
  END IF;
  EXECUTE format('EXPLAIN (VERBOSE, FORMAT JSON) SELECT public.%I(%s) FROM (SELECT %s OFFSET 0) s',
                 p.proname, coalesce(args, ''), coalesce(cols, '1 AS a0')) INTO plan;
  RETURN plan !~ ('\m' || p.proname || '\(');
END $$;
-- PostgreSQL 18 keeps a SQL function's statements in the plan cache, so a caller's plan_cache_mode reaches every SQL
-- function it calls that the planner does not inline, and a forced custom plan plans it again on every call
SELECT expect('settle-218 every SQL function a function forcing custom plans reaches, through callees that state no plan mode, and that the planner does not inline states its own plan mode or is kept in owners.json plan_cache_kept, and every one kept is such a function',
  (WITH RECURSIVE
     calls AS (SELECT DISTINCT f.oid AS caller, g.oid AS callee FROM schema_fns f JOIN schema_fns g ON g.name = ANY (f.body_calls) AND g.name <> f.name),
     reach (oid) AS (
       SELECT c.callee FROM schema_fns f JOIN calls c ON c.caller = f.oid JOIN schema_fns g ON g.oid = c.callee WHERE f.forcing AND NOT g.own_mode
       UNION
       SELECT c.callee FROM reach r JOIN calls c ON c.caller = r.oid JOIN schema_fns g ON g.oid = c.callee WHERE NOT g.own_mode),
     replanned AS (SELECT DISTINCT g.name FROM reach r JOIN schema_fns g ON g.oid = r.oid
                    WHERE g.lang = 'sql' AND NOT coalesce(pg_temp.t_schema_inlined(g.oid), false)),
     kept AS (SELECT k ->> 'function' AS name FROM jsonb_array_elements(:'owners'::jsonb -> 'plan_cache_kept') k)
   SELECT coalesce(string_agg(x, '; ' ORDER BY x), 'none') FROM (
     SELECT 'planned again on every call, with no plan mode of its own and not kept: ' || name AS x
       FROM (SELECT name FROM replanned EXCEPT SELECT name FROM kept) a
     UNION ALL
     SELECT 'kept, but no forced caller plans it again: ' || name FROM (SELECT name FROM kept EXCEPT SELECT name FROM replanned) b) d),
  'none');
SELECT expect('settle-219 every table owners.json names a copier''s or a run step''s is a table of the model the application may write',
  (SELECT coalesce(string_agg(w ->> 'table', ', ' ORDER BY w ->> 'table'), 'none')
     FROM jsonb_array_elements(:'owners'::jsonb -> 'table_writers') w
    WHERE CASE WHEN to_regclass('public.' || (w ->> 'table')) IS NULL THEN true
               ELSE NOT has_table_privilege('tyr_app', to_regclass('public.' || (w ->> 'table')), 'INSERT') END),
  'none');
SELECT expect('settle-220 no column of the model''s tables carries an SRID in its name: a geometry column''s type states it, as shapes.geom''s does',
  (SELECT coalesce(string_agg(c.relname || '.' || a.attname, ', ' ORDER BY c.relname, a.attname), 'none')
     FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND a.attnum > 0 AND NOT a.attisdropped
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e')
      AND a.attname ~* '(^|_)[0-9]{4,6}(_|$)|srid|epsg'),
  'none');
\ir ../gen-rowtypes.sql
\set rowtypes_file `cat rowtypes.generated.ts`
SELECT expect('settle-221 rowtypes.generated.ts is the reader shapes the loaded schema gives (gen-rowtypes.sql over pg_proc): every function the application may execute, with its arguments and its result, and no other',
  (SELECT CASE WHEN x.g = :'rowtypes_file' THEN 'same'
               ELSE (SELECT 'line ' || n || ': the schema gives ' || coalesce(a.l, '(the end)') || '; the file holds ' || coalesce(b.l, '(the end)')
                       FROM unnest(string_to_array(x.g, E'\n')) WITH ORDINALITY a(l, n)
                       FULL JOIN unnest(string_to_array(:'rowtypes_file', E'\n')) WITH ORDINALITY b(l, n) USING (n)
                      WHERE a.l IS DISTINCT FROM b.l ORDER BY n LIMIT 1) END
     FROM (SELECT pg_temp.rowtypes_ts() AS g) x),
  'same');
DROP TABLE schema_fns;
DROP FUNCTION pg_temp.t_schema_inlined(oid), pg_temp.rowtypes_ts(), pg_temp.rowtypes_ts_type(oid, text), pg_temp.rowtypes_catalog(oid),
              pg_temp.rowtypes_key(text), pg_temp.rowtypes_pascal(text), pg_temp.rowtypes_fns(), pg_temp.rowtypes_args(oid),
              pg_temp.rowtypes_ins(oid), pg_temp.rowtypes_outs(oid), pg_temp.rowtypes_base(oid, text, bigint),
              pg_temp.rowtypes_sig(oid, text), pg_temp.rowtypes_res(oid, boolean, oid), pg_temp.rowtypes_argl(oid, text, integer),
              pg_temp.rowtypes_rowl(oid, text), pg_temp.rowtypes_block(oid, text, boolean, oid, integer, bigint),
              pg_temp.rowtypes_enums();
SELECT expect('settle-222 the part leaves nothing: no table or function of its own',
  ((SELECT count(*) FROM pg_class WHERE relname = 'schema_fns')
   + (SELECT count(*) FROM pg_proc WHERE pronamespace = pg_my_temp_schema() AND (proname LIKE 'rowtypes\_%' OR proname LIKE 't\_schema\_%')))::text,
  '0');

-- The settle functions' work tables are made once a session and emptied by every commit: a later settling commit of the
-- session writes into the tables an earlier one made (the same relations, none made again), so it adds no table to the
-- system catalogue; and no function of the model quiets the notice a work table's making would raise, since none is
-- raised.
SELECT count(*) AS clear_places, min(id) AS clear_p FROM places WHERE merged_into_id IS NULL \gset
BEGIN;
SELECT mark_places(ARRAY[:clear_p], true);
COMMIT;
SELECT string_agg(c.relname || ':' || c.oid || ':' || pg_relation_filenode(c.oid), ',' ORDER BY c.relname) AS clear_tables
  FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relname IN ('settle_shown', 'settle_within', 'pp_ground') \gset
BEGIN;
SELECT mark_places(ARRAY[:clear_p], true);
COMMIT;
-- each table is the one the earlier commit left, on the same file: a call empties what an earlier call of its
-- transaction left with DELETE, and the commit empties the rest in place
SELECT expect('settle-223 a later settling commit of the session writes into the work tables an earlier one made, on their own files, and every commit empties them; no function quiets a notice of their making',
  ((SELECT string_agg(c.relname || ':' || c.oid || ':' || pg_relation_filenode(c.oid), ',' ORDER BY c.relname)
      FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relname IN ('settle_shown', 'settle_within', 'pp_ground')) = :'clear_tables')
  || '/' || (SELECT count(*) || ':' || sum(pg_relation_size(c.oid)) FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relname IN ('settle_shown', 'settle_within', 'pp_ground'))
  || '/' || (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
               AND (array_to_string(p.proconfig, ',') LIKE '%client_min_messages%' OR p.prosrc ~* 'CREATE\s+TEMP\s+TABLE\s+IF\s+NOT\s+EXISTS')),
  'true/3:0/0');
SELECT expect('settle-224 the part leaves nothing behind', (SELECT count(*) FROM places WHERE merged_into_id IS NULL)::text, :'clear_places');
-- A place reached by two ticks counts once in its kind: Vatican City, a World Heritage Site drawn as an area (fixture
-- outline), holds St. Peter's Basilica and the Vatican Museums (their real points), and a traveller who ticked both has
-- reached the city twice and seen one World Heritage Site
BEGIN;
INSERT INTO users (id, uuid, display_name, role) VALUES (75001, '00000000-0000-4000-8000-000000075001', 'traveller in the Vatican (fixture)', 'user');
SELECT t_place() AS ks_vat, t_place() AS ks_peter, t_place() AS ks_museums \gset
SELECT t_record(1, '7521', :ks_vat) AS ks_vat_rec \gset
SELECT t_say(:ks_vat_rec, 'name', 'Vatican City (fixture)'), t_say(:ks_vat_rec, 'listed', NULL, 1, '1984'),
       t_say(:ks_vat_rec, 'outline', ST_AsText(box(12.4440, 41.8990, 12.4600, 41.9080)));
SELECT t_say(t_cur(:ks_peter), 'name', 'St. Peter''s Basilica (fixture)'), t_say(t_cur(:ks_peter), 'location', pt(12.4534, 41.9022)),
       t_say(t_cur(:ks_museums), 'name', 'Vatican Museums (fixture)'), t_say(t_cur(:ks_museums), 'location', pt(12.4547, 41.9065));
INSERT INTO visits (user_id, place_id) VALUES (75001, :ks_peter), (75001, :ks_museums);
SELECT settle_now(), t_open_due() >= 0;
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('settle-701 the city is reached by both ticks and is one World Heritage Site seen',
  (SELECT count(*) FROM visited_places WHERE user_id = 75001 AND place_id = :ks_vat) || '/'
  || coalesce((SELECT string_agg(kind_id || ':' || places, ',' ORDER BY kind_id) FROM kind_visits(75001)), 'none'), '2/1:1');
ROLLBACK;
SELECT expect('settle-702 the part leaves nothing behind',
  (SELECT count(*) FROM users WHERE id = 75001) || '/' || (SELECT count(*) FROM identifiers WHERE value = '7521'), '0/0');
-- a mark of nothing is a no-op, so no caller guards one: no subject, view or map dirty, the commit not due
BEGIN;
SELECT mark_places(NULL), mark_works(NULL), mark_maps(NULL), mark_views(NULL), mark_views(NULL, NULL);
SELECT expect('settle-950 a mark of nothing marks nothing, and the daily job over days where no bound falls marks no view: nothing is dirty and the commit is not due',
  mark_bounds_passed(d('1900-01-01'), d('1900-01-02')) || '/' || (SELECT count(*) FROM dirty_places WHERE txid = pg_current_xact_id())
  || ',' || (SELECT count(*) FROM dirty_works WHERE txid = pg_current_xact_id()) || ',' || (SELECT count(*) FROM dirty_maps WHERE txid = pg_current_xact_id())
  || ',' || (SELECT count(*) FROM dirty_views WHERE txid = pg_current_xact_id()) || '/' || (SELECT count(*) FROM settle_due WHERE txid = pg_current_xact_id()),
  '0/0,0,0,0/0');
ROLLBACK;
-- statistics follow the statement that writes a catalogue input (follow_statistics()): those that read claim_versions as
-- empty are cleared before the statement's first row, so the version gate probes by index, and read again after it,
-- since the table outgrew them; those that read its rows near its size are kept
BEGIN;
SELECT t_place() AS fp_place \gset
-- read as empty over the pages it holds, as a vacuum after a rolled-back first import leaves them
SELECT pg_restore_relation_stats('schemaname', 'public', 'relname', 'claim_versions', 'reltuples', 0::real,
         'relpages', (pg_relation_size('claim_versions') / current_setting('block_size')::int)::integer) AS fp_emptied \gset
SELECT coalesce((SELECT seq_scan FROM pg_stat_xact_user_tables WHERE relname = 'claim_versions'), 0) AS fp_seq0 \gset
SELECT t_say(t_cur(:fp_place), 'name', 'Cologne Cathedral (statistics)');
SELECT coalesce((SELECT seq_scan FROM pg_stat_xact_user_tables WHERE relname = 'claim_versions'), 0) - :fp_seq0 AS fp_seq,
       (SELECT reltuples > 0 FROM pg_class WHERE oid = 'claim_versions'::regclass)::text AS fp_read_again \gset
ANALYZE claim_versions;
SELECT reltuples AS fp_kept FROM pg_class WHERE oid = 'claim_versions'::regclass \gset
SELECT t_say(t_cur(:fp_place), 'name', 'Cologne Cathedral (statistics, again)');
SELECT expect('settle-970 a statement writing versions on statistics that read the table as empty scans it for no row and leaves its statistics read again; statistics that read its rows are kept',
  :'fp_emptied' || '/' || :fp_seq || '/' || :'fp_read_again' || '/'
  || (SELECT (reltuples = :'fp_kept')::text FROM pg_class WHERE oid = 'claim_versions'::regclass),
  't/0/true/true');
ROLLBACK;
-- a statement writing a table whose statistics read it as far smaller than it is reads them again, and one writing a
-- table whose statistics read it near its size keeps them
SELECT pg_restore_relation_stats('schemaname', 'public', 'relname', 'records', 'reltuples', 1::real, 'relpages', 1::integer) AS fp_shrunk \gset
ANALYZE claims;
SELECT (pg_relation_size('records') / current_setting('block_size')::int > 10)::text AS fp_records_big,
       (SELECT reltuples FROM pg_class WHERE oid = 'claims'::regclass) AS fp_claims_read \gset
SELECT t_admitted_place('Speyer Cathedral (statistics)', 4, 8.4422, 49.3172, 'Q72971') AS fp_speyer \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-971 a statement writing a table whose statistics read it as far smaller than it is reads them again, and keeps those that read a table near its size',
  :'fp_shrunk' || '/' || :'fp_records_big' || '/' || (SELECT (reltuples > 0)::text FROM pg_class WHERE oid = 'records'::regclass)
  || '/' || (SELECT (reltuples = :'fp_claims_read')::text FROM pg_class WHERE oid = 'claims'::regclass),
  't/true/true/true');

-- two runs writing one catalogue input at once never wait on each other for its statistics: a batch that cleared them
-- or read them again holds the maintenance lock of places to its commit, and a second run's batch (dblink, a statement
-- timeout of three seconds, so a wait shows as an error) writes on without waiting while another holds it, leaving the
-- statistics to it: once while they read places as empty, once while they read it as far smaller than it is
SELECT NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'dblink') AS fw_dblink_new \gset
CREATE SCHEMA IF NOT EXISTS fw_dblink;
CREATE EXTENSION IF NOT EXISTS dblink SCHEMA fw_dblink;
SELECT extnamespace::regnamespace::text AS fw_dbl FROM pg_extension WHERE extname = 'dblink' \gset
SELECT :"fw_dbl".dblink_connect('fw_b', 'dbname=' || current_database() || ' user=' || session_user);
SELECT :"fw_dbl".dblink_exec('fw_b', 'SET statement_timeout = ''3s''');
SELECT pg_restore_relation_stats('schemaname', 'public', 'relname', 'places', 'reltuples', 0::real,
         'relpages', (pg_relation_size('places') / current_setting('block_size')::int)::integer);
BEGIN;
SELECT t_place() IS NOT NULL;
SELECT coalesce((SELECT mode FROM pg_locks WHERE relation = 'places'::regclass AND pid = pg_backend_pid()
                    AND mode = 'ShareUpdateExclusiveLock'), 'none') AS fw_held_empty \gset
ROLLBACK;
SELECT pg_restore_relation_stats('schemaname', 'public', 'relname', 'places', 'reltuples', 0::real,
         'relpages', (pg_relation_size('places') / current_setting('block_size')::int)::integer);
BEGIN;
LOCK TABLE places IN SHARE UPDATE EXCLUSIVE MODE;
SELECT :"fw_dbl".dblink_exec('fw_b', 'BEGIN; SELECT t_place(); ROLLBACK', false) AS fw_b_empty \gset
ROLLBACK;
SELECT expect('settle-250 a second run writing places while another run''s batch clears their statistics read empty does not wait for its commit',
  :'fw_held_empty' || '/' || :'fw_b_empty', 'ShareUpdateExclusiveLock/ROLLBACK');
SELECT pg_restore_relation_stats('schemaname', 'public', 'relname', 'places', 'reltuples', 1::real, 'relpages', 1::integer);
BEGIN;
SELECT t_place() IS NOT NULL;
SELECT coalesce((SELECT mode FROM pg_locks WHERE relation = 'places'::regclass AND pid = pg_backend_pid()
                    AND mode = 'ShareUpdateExclusiveLock'), 'none') AS fw_held_outgrown \gset
ROLLBACK;
SELECT pg_restore_relation_stats('schemaname', 'public', 'relname', 'places', 'reltuples', 1::real, 'relpages', 1::integer);
BEGIN;
LOCK TABLE places IN SHARE UPDATE EXCLUSIVE MODE;
SELECT :"fw_dbl".dblink_exec('fw_b', 'BEGIN; SELECT t_place(); ROLLBACK', false) AS fw_b_outgrown \gset
ROLLBACK;
SELECT expect('settle-251 a second run outgrowing the statistics of places while another run''s batch reads them again does not wait for its commit',
  :'fw_held_outgrown' || '/' || :'fw_b_outgrown', 'ShareUpdateExclusiveLock/ROLLBACK');
SELECT :"fw_dbl".dblink_disconnect('fw_b');
ANALYZE places;
\if :fw_dblink_new
DROP EXTENSION dblink;
\endif
DROP SCHEMA IF EXISTS fw_dblink;
-- a run that leaves the statistics to another run's batch says nothing: both arms take the maintenance lock first,
-- without waiting, and only then clear or read the statistics, so no skipped ANALYZE warns once a statement
SELECT expect('settle-263 the statistics of a catalogue input are cleared or read again only under the lock taken without waiting, never by a skipping ANALYZE that warns',
  (SELECT (p.prosrc ~ 'SHARE UPDATE EXCLUSIVE MODE NOWAIT')::text || '/' || (p.prosrc !~* 'SKIP_LOCKED')::text
          || '/' || (regexp_count(p.prosrc, 'LOCK TABLE'))::text || '/' || (p.prosrc ~ 'EXCEPTION WHEN lock_not_available')::text
     FROM pg_proc p WHERE p.proname = 'follow_statistics' AND p.pronamespace = 'public'::regnamespace),
  'true/true/1/true');

-- the version gate asks whether a statement holds an eligible value through eligible_versions, the rule's one
-- statement, never a spelling of its own: a first date, and the standings left beside an end
SELECT expect('settle-252 the gate''s first-date class and its end-of-offer test read eligible_versions',
  (SELECT string_agg(p.proname || ':' || (p.prosrc ~ 'FROM eligible_versions e')::text || ':' || (p.prosrc !~ 'claims o JOIN claim_versions')::text, ',' ORDER BY p.proname)
     FROM pg_proc p WHERE p.proname IN ('version_passes_as', 'version_ends_offer') AND p.pronamespace = 'public'::regnamespace),
  'version_ends_offer:true:true,version_passes_as:true:true');

-- ---------------------------------------------------------------- a settle marks the travellers it reaches
-- What settle derives (a place's canon, its wholes, what it lies within, its memberships, a work's venues, a view's
-- regions) a traveller's state reads, so the last step of the commit's settle marks every traveller holding what it
-- settled, and no other, for the background pass; and after every event of the suite every traveller's stored state is what a derivation
-- gives
SELECT expect('settle-280 after every event of the suite (releases gone live, merges, keys landed and moved, ticks folded, sides answered) every traveller''s stored state is what a derivation from scratch gives',
  coalesce((SELECT count(*) || ' rows, the first ' || min(d.family || ' ' || d.side || ' ' || d.row_text) FROM traveller_drift() d HAVING count(*) > 0), 'none'),
  'none');
BEGIN;
INSERT INTO users (id, uuid, display_name, role) VALUES (90101, '00000000-0000-4000-8000-000000090101', 'traveller a settle reaches (fixture)', 'user');
SELECT min(pc.place_id) AS sr_p FROM place_canon pc JOIN places x ON x.id = pc.place_id AND x.merged_into_id IS NULL
 WHERE pc.release_id = current_release() AND pc.listing = 'offered' AND pc.by_ground AND place_tickable(pc.place_id) \gset
INSERT INTO visits (user_id, place_id) VALUES (90101, :sr_p);
SELECT ctid::text AS sr_g0 FROM traveller_state WHERE user_id = 90101 \gset
SELECT mark_places(ARRAY[:sr_p], true);
SELECT settle_now();
SELECT (SELECT (s.ctid::text = :'sr_g0')::text FROM traveller_state s WHERE s.user_id = 90101) || '/' || traveller_marked(90101) AS sr_before \gset
SELECT (t_settle_travellers(100000) >= 1)::text AS sr_settled \gset
SELECT expect('settle-281 a settle that took a ticked place marks its traveller, deriving nothing in its transaction, and the background pass derives them in step',
  :'sr_before' || '/' || :'sr_settled' || '/' || traveller_marked(90101) || '/' || (SELECT count(*) FROM traveller_drift(90101)),
  'true/true/true/false/0');
SELECT mark_places(ARRAY(SELECT p.id FROM places p WHERE p.id <> :sr_p AND NOT EXISTS (SELECT 1 FROM visits v WHERE v.place_id = p.id)
                          AND NOT EXISTS (SELECT 1 FROM lies_within l WHERE :sr_p IN (l.inner_id, l.outer_id)) ORDER BY p.id LIMIT 1));
SELECT settle_now();
SELECT expect('settle-282 a settle of a place no traveller reaches marks no traveller',
  traveller_marked(90101)::text, 'false');
ROLLBACK;
SELECT expect('settle-283 the cases above leave nothing behind: no fixture traveller, no row of theirs',
  (SELECT count(*) FROM users WHERE id = 90101) || '/' || (SELECT count(*) FROM traveller_state WHERE user_id = 90101), '0/0');

-- ---------------------------------------------------------------- a run moves a ticked place while its traveller is marked
-- A run moves a place a traveller ticked from Rome to Kars: until the background pass derives the traveller again they
-- read the rows before the move whole, the tick on Rome's leaf, and every count of theirs is taken from those rows,
-- never k from one ground and N from another; the pass moves the tick with it
BEGIN;
INSERT INTO users (id, uuid, display_name, role) VALUES (92020, '00000000-0000-4000-8000-000000092020', 'traveller whose ticked place a run moves (fixture)', 'user');
INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (92020) RETURNING id AS mv_p \gset
SELECT t_record(12, 'Q920200001', :mv_p) AS mv_rec \gset
SELECT t_say(:mv_rec, 'name', 'A chapel a run moves (fixture)'), t_say(:mv_rec, 'location', pt(12.4922, 41.8902)),
       t_say(t_cur(:mv_p), 'admission', 'admitted', 6);
SELECT settle_now(), t_open_due() >= 0;
SELECT t_regions(:mv_p) AS mv_regions0 \gset
SELECT expect('settle-320 the place the run will move is offered on one leaf, by its point',
  (SELECT count(*) FROM place_canon pc WHERE pc.place_id = :mv_p AND pc.release_id = current_release() AND pc.by_ground AND pc.listing = 'offered')
  || '/' || (:'mv_regions0' ~ ':point$'), '1/true');
SELECT pc.region_id AS mv_from FROM place_canon pc WHERE pc.place_id = :mv_p AND pc.release_id = current_release() AND pc.by_ground AND pc.listing = 'offered' \gset
INSERT INTO visits (user_id, place_id) VALUES (92020, :mv_p);
SELECT ctid::text AS mv_g0 FROM traveller_state WHERE user_id = 92020 \gset
SELECT k AS mv_k0 FROM country_progress(92020, NULL) WHERE access = 'ordinary' \gset
SELECT t_say(:mv_rec, 'location', pt(43.0975, 40.6013));
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-321 the run moves the place to Kars and marks its traveller, who still reads the rows before the move: the tick on Lazio',
  (t_regions(:mv_p) IS DISTINCT FROM :'mv_regions0') || '/' || traveller_marked(92020) || '/' || (SELECT (g.ctid::text = :'mv_g0')::text FROM traveller_state g WHERE g.user_id = 92020)
  || '/' || (SELECT string_agg(DISTINCT (g.region_id = :mv_from)::text, ',') FROM visit_ground(92020) g),
  'true/true/true/true');
SELECT expect('settle-322 meanwhile every count is taken from those rows: k of N on every line, the world''s as before the move',
  (SELECT bool_and(c.k <= c.n)::text FROM country_progress(92020, NULL) c) || '/'
  || (SELECT (c.k = :mv_k0)::text FROM country_progress(92020, NULL) c WHERE c.access = 'ordinary'),
  'true/true');
SELECT (t_settle_travellers(50) >= 1)::text AS mv_settled \gset
SELECT expect('settle-323 the background pass derives the traveller again: the tick off Lazio with its place, k of N from the new rows, nothing pending, in step',
  :'mv_settled' || '/' || (SELECT string_agg(DISTINCT (g.region_id = :mv_from)::text, ',') FROM visit_ground(92020) g)
  || '/' || (SELECT bool_and(c.k <= c.n)::text FROM country_progress(92020, NULL) c)
  || '/' || traveller_marked(92020) || '/' || (SELECT count(*) FROM traveller_drift(92020)),
  'true/false/true/false/0');
ROLLBACK;
SELECT expect('settle-324 the moved place''s cases leave nothing behind: no fixture traveller, place or mark',
  (SELECT count(*) FROM users WHERE id = 92020) || '/' || (SELECT count(*) FROM traveller_marks WHERE user_id = 92020)
  || '/' || (SELECT count(*) FROM traveller_state WHERE user_id = 92020) || '/' || (SELECT count(*) FROM places WHERE id = :mv_p),
  '0/0/0/0');

-- ---------------------------------------------------------------- a run reaches the travellers holding what it touched
-- A run's batch restates the name of one ticked place, Santa Maria in Aracoeli, which OpenStreetMap's run identifies for
-- the first time, and moves another from Rome to Kars: the settle of their commit marks the holders of the places they
-- touched, and the background pass derives them again, the moved place's tick off Lazio
BEGIN;
INSERT INTO users (id, uuid, display_name, role) VALUES
  (95001, '00000000-0000-4000-8000-000000095001', 'traveller of a place a run renames (fixture)', 'user'),
  (95002, '00000000-0000-4000-8000-000000095002', 'traveller of a place a run moves (fixture)', 'user');
SELECT t_place(95010) AS nw_named, t_place(95011) AS nw_moved \gset
SELECT t_record(12, 'Q950100001', :nw_named) AS nw_named_rec, t_record(12, 'Q950110001', :nw_moved) AS nw_moved_rec \gset
SELECT t_say(:nw_named_rec, 'name', 'Santa Maria in Aracoeli (fixture)'), t_say(:nw_named_rec, 'location', pt(12.4828, 41.8937)),
       t_say(t_cur(:nw_named), 'admission', 'admitted', 6),
       t_say(:nw_moved_rec, 'name', 'A chapel a run moves (fixture)'), t_say(:nw_moved_rec, 'location', pt(12.4922, 41.8902)),
       t_say(t_cur(:nw_moved), 'admission', 'admitted', 6);
SELECT settle_now(), t_open_due() >= 0;
INSERT INTO visits (user_id, place_id) VALUES (95001, :nw_named);
INSERT INTO visits (user_id, place_id) VALUES (95002, :nw_moved);
SELECT ctid::text AS nw_g1 FROM traveller_state WHERE user_id = 95001 \gset
SELECT ctid::text AS nw_g2 FROM traveller_state WHERE user_id = 95002 \gset
SELECT pc.region_id AS nw_from FROM place_canon pc
 WHERE pc.place_id = :nw_moved AND pc.release_id = current_release() AND pc.by_ground AND pc.listing = 'offered' \gset
SELECT t_say(:nw_named_rec, 'name', 'Basilica di Santa Maria in Aracoeli (fixture)'), t_record(13, 'way/950100001', :nw_named) > 0,
       t_say(:nw_moved_rec, 'location', pt(43.0975, 40.6013));
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-340 a run''s batch restating a ticked place''s name and a move of another place: the settle of their commit marks the holder of each, deriving nothing: the rows read the same',
  traveller_marked(95001) || '/' || traveller_marked(95002) || '/' || (SELECT (g.ctid::text = :'nw_g1')::text FROM traveller_state g WHERE g.user_id = 95001)
  || '/' || (SELECT (g.ctid::text = :'nw_g2')::text FROM traveller_state g WHERE g.user_id = 95002),
  'true/true/true/true');
SELECT (t_settle_travellers(100000) >= 1)::text AS nw_settled1 \gset
SELECT expect('settle-341 the background pass derives both again: the moved place''s tick off Lazio, both in step, nothing marked',
  :'nw_settled1' || '/' || (SELECT string_agg(DISTINCT (g.region_id = :nw_from)::text, ',') FROM visit_ground(95002) g)
  || '/' || ((SELECT count(*) FROM traveller_drift(95001)) + (SELECT count(*) FROM traveller_drift(95002))) || '/' || traveller_marked(95001) || '/' || traveller_marked(95002),
  'true/false/0/false/false');
-- an identifier naming a ticked place alone ties it to no work, and a traveller's rows read no identifier but a tie's:
-- the place's holder stays unmarked
INSERT INTO identifiers (scheme, value, place_id) VALUES ('osm', 'node/950100002', :nw_named);
SELECT expect('settle-348 an identifier naming a ticked place alone, tying it to no work, marks no holder',
  traveller_marked(95001)::text, 'false');
-- a traveller's report on the place they ticked arrives as a proposal a curator answers: it moves nothing a traveller's
-- rows read, so its commit settles the place (its question) and reaches no holder; accepted, the commit's settle reaches
-- the holder, once, being the one reach of a place's holders
INSERT INTO records (source_id, scheme, identifier_id, place_id) SELECT 15, 'tyr', identifier_id, place_id FROM records WHERE id = t_cur(:nw_named)
RETURNING id AS nw_rep \gset
INSERT INTO claims (record_id, field, statement_key) VALUES (:nw_rep, 'visible', '') RETURNING id AS nw_rep_c \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
INSERT INTO claim_versions (claim_id, value_code, asserted_by) VALUES (:nw_rep_c, 'nothing', 95001) RETURNING id AS nw_rep_v \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-360 a traveller''s report on a ticked place, a proposal waiting for a curator, settles the place at the commit and reaches no holder',
  (SELECT status FROM claim_versions WHERE id = :nw_rep_v) || '/' || traveller_marked(95001), 'proposed/false');
SELECT t_answer(:nw_rep_v, 'accepted');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-361 the report accepted reaches the place''s holder at the commit with one mark, the commit''s settle being the one reach of a place''s holders',
  traveller_marked(95001) || '/' || (SELECT count(*) FROM traveller_marks WHERE user_id = 95001), 'true/1');
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
-- the same of a work: Pinturicchio's frescoes in the Bufalini Chapel of the basilica, ticked by a traveller, renamed by
-- the art museums' run (a gated source, so a proposal a curator answers): the commit settles the work and reaches no
-- holder; accepted, the commit's settle reaches the work's holder, once
INSERT INTO users (id, uuid, display_name, role) VALUES (95007, '00000000-0000-4000-8000-000000095007', 'traveller of a work a run renames (fixture)', 'user');
SELECT t_work(95041) AS nw_work \gset
SELECT t_record(2, 'Q950410001', NULL, :nw_work) AS nw_work_rec \gset
SELECT t_say(:nw_work_rec, 'name', 'Frescoes of the Bufalini Chapel (fixture)'), t_say(:nw_work_rec, 'held_at', :nw_named::text);
SELECT t_arrive(:nw_work_rec, 'accepted');
SELECT settle_now(), t_open_due() >= 0;
INSERT INTO visits (user_id, work_id) VALUES (95007, :nw_work);
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT t_say(:nw_work_rec, 'name', 'Frescoes of the life of Saint Bernardino, Bufalini Chapel (fixture)') AS nw_work_v \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-362 a run''s rename of a ticked work, a proposal waiting for a curator, settles the work at the commit and reaches no holder',
  (SELECT status FROM claim_versions WHERE id = :nw_work_v) || '/' || traveller_marked(95007), 'proposed/false');
SELECT t_answer(:nw_work_v, 'accepted');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-363 the rename accepted reaches the work''s holder at the commit with one mark',
  traveller_marked(95007) || '/' || (SELECT count(*) FROM traveller_marks WHERE user_id = 95007), 'true/1');
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
-- a kind's tick rule changed (whether a tick on its members paints) moves what its members' holders paint: they are
-- marked at the statement, and the background pass derives them in step; the rule put back the same way
SELECT m.kind_id AS nw_kind FROM memberships m WHERE m.place_id = :nw_named AND m.state <> 'refused' ORDER BY m.kind_id LIMIT 1 \gset
UPDATE kinds SET tick_paints = NOT tick_paints WHERE id = :nw_kind;
SELECT traveller_marked(95001)::text AS nw_kind_at_statement \gset
SELECT t_settle_later() >= 1 AS nw_kind_later \gset
SELECT traveller_marked(95001)::text AS nw_kind_marked \gset
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
SELECT expect('settle-349 a kind''s tick rule changed names its members for the worker, marking no holder at its statement; each batch''s settle marks the holders of the members it settled, and the background pass derives them in step',
  :'nw_kind_at_statement' || '/' || :'nw_kind_later' || '/' || :'nw_kind_marked' || '/' || (SELECT count(*) FROM traveller_drift(95001)), 'false/t/true/0');
UPDATE kinds SET tick_paints = NOT tick_paints WHERE id = :nw_kind;
SELECT t_settle_later() >= 1 AS nw_kind_later \gset
SELECT t_settle_travellers(100000) >= 0 AS pass_done \gset
-- a stretch's line drawn over a walked stage (fixture lines near Faycelles), a place made a class of which a ticked
-- place is a member, and a ticked place made a class with no member (a species, whose tick becomes a sighting): the
-- commit's settle marks the stage's walker, the member's traveller and the species' traveller, and the background pass
-- derives the three in step
INSERT INTO users (id, uuid, display_name, role) VALUES
  (95004, '00000000-0000-4000-8000-000000095004', 'traveller who walked a stage (fixture)', 'user'),
  (95005, '00000000-0000-4000-8000-000000095005', 'traveller of a member of a class (fixture)', 'user'),
  (95006, '00000000-0000-4000-8000-000000095006', 'traveller who ticked a place made a class of no member (fixture)', 'user');
SELECT t_place(95014) AS nw_route, t_place(95015) AS nw_stage, t_place(95016) AS nw_stretch, t_place(95017) AS nw_class, t_place(95018) AS nw_member,
       t_place(95019) AS nw_species \gset
SELECT t_say(t_cur(:nw_route), 'name', 'A trail (fixture)'), t_say(t_cur(:nw_route), 'admission', 'admitted', 4300),
       t_say(t_cur(:nw_stage), 'name', 'A stage of the trail (fixture)'), t_say(t_cur(:nw_stage), 'part_of', :nw_route::text, rl => 'section', skey => 'nw'),
       t_say(t_cur(:nw_stage), 'line', 'LINESTRING(1.9786 44.5636, 1.9036 44.5336)'),
       t_say(t_cur(:nw_stretch), 'name', 'A stretch over the stage (fixture)'),
       t_say(t_cur(:nw_class), 'name', 'A group of places (fixture)'), t_say(t_cur(:nw_species), 'name', 'A species (fixture)'),
       t_say(t_cur(:nw_member), 'name', 'A member of the group (fixture)'), t_say(t_cur(:nw_member), 'location', pt(1.95, 44.55)),
       t_say(t_cur(:nw_member), 'part_of', :nw_class::text, rl => 'member', skey => 'nw');
SELECT settle_now();
INSERT INTO visits (user_id, place_id) VALUES (95004, :nw_stage) RETURNING id AS nw_walk_v \gset
INSERT INTO visit_walks (visit_id, user_id, walked_all) VALUES (:nw_walk_v, 95004, true);
INSERT INTO visits (user_id, place_id) VALUES (95005, :nw_member);
INSERT INTO visits (user_id, place_id) VALUES (95006, :nw_species);
SELECT ctid::text AS nw_g4 FROM traveller_state WHERE user_id = 95004 \gset
SELECT ctid::text AS nw_g5 FROM traveller_state WHERE user_id = 95005 \gset
SELECT ctid::text AS nw_g6 FROM traveller_state WHERE user_id = 95006 \gset
SELECT t_say(t_cur(:nw_stretch), 'line', 'LINESTRING(1.9700 44.5600, 1.9400 44.5480)'), t_say(t_cur(:nw_class), 'is_class'), t_say(t_cur(:nw_species), 'is_class');
SELECT settle_now();
SELECT expect('settle-343 a stretch''s line drawn over a walked stage and a place made a class mark, at the commit''s settle, the stage''s walker, the class''s member''s traveller and the species'' traveller',
  traveller_marked(95004) || '/' || traveller_marked(95005) || '/' || traveller_marked(95006), 'true/true/true');
SELECT (t_settle_travellers(100000) >= 1)::text AS nw_settled2 \gset
SELECT expect('settle-344 the background pass derives again the stage''s walker, the traveller of the class''s member and the one who ticked a place made a class of no member (a sighting now), all in step',
  :'nw_settled2' || '/' || (SELECT (g.ctid::text <> :'nw_g4')::text FROM traveller_state g WHERE g.user_id = 95004) || '/' || (SELECT (g.ctid::text <> :'nw_g5')::text FROM traveller_state g WHERE g.user_id = 95005)
  || '/' || (SELECT (g.ctid::text <> :'nw_g6')::text FROM traveller_state g WHERE g.user_id = 95006)
  || '/' || (SELECT count(*) FROM traveller_drift(95004)) + (SELECT count(*) FROM traveller_drift(95005)) + (SELECT count(*) FROM traveller_drift(95006)),
  'true/true/true/true/0');
-- a fort of a wall (fixture) listed in it until tomorrow: a day passing that end moves no settled row, but the reach a
-- traveller's rows hold was read on the day they were derived, so the day's job reaches the fort's traveller itself
INSERT INTO users (id, uuid, display_name, role) VALUES (95003, '00000000-0000-4000-8000-000000095003', 'traveller of a fort a day takes off its wall (fixture)', 'user');
SELECT t_place(95012) AS nw_wall, t_place(95013) AS nw_fort \gset
SELECT t_say(t_cur(:nw_wall), 'name', 'A wall (fixture)'), t_say(t_cur(:nw_fort), 'name', 'A fort of the wall (fixture)'),
       t_say(t_cur(:nw_fort), 'location', pt(-2.3306, 55.0134));
SELECT settle_now();
SELECT t_say(t_cur(:nw_fort), 'part_of', :nw_wall::text, vfrom => '1987', vuntil => (DATE :'today' + 1)::text, skey => 'wall', rl => 'member');
SELECT settle_now();
INSERT INTO visits (user_id, place_id) VALUES (95003, :nw_fort);
SELECT today_day() AS nw_day \gset
SELECT set_config('tyr.today', (DATE :'today' + 5)::text, true) IS NOT NULL AS nw_later \gset
SELECT mark_bounds_passed(:nw_day, :nw_day + 5) >= 1 AS nw_job \gset
SELECT settle_now();
SELECT expect('settle-345 a day passing the end of a fort''s listing in its wall reaches the fort''s traveller, whose rows still visit the wall: marked for the day',
  EXISTS (SELECT 1 FROM traveller_marks m WHERE m.user_id = 95003 AND m.cause = 'day') || '/' || traveller_marked(95003)
  || '/' || EXISTS (SELECT 1 FROM visited_places vp WHERE vp.user_id = 95003 AND vp.place_id = :nw_wall),
  'true/true/true');
SELECT (t_settle_travellers(100000) >= 1)::text AS nw_settled \gset
SELECT expect('settle-346 the background pass derives the traveller again on the new day: the fort no longer visits the wall, in step',
  :'nw_settled' || '/' || EXISTS (SELECT 1 FROM visited_places vp WHERE vp.user_id = 95003 AND vp.place_id = :nw_wall)
  || '/' || (SELECT count(*) FROM traveller_drift(95003)),
  'true/false/0');
ROLLBACK;
SELECT expect('settle-347 the run''s, the line''s, the class''s and the day''s cases leave nothing behind: no fixture traveller, place or mark',
  (SELECT count(*) FROM users WHERE id BETWEEN 95001 AND 95006) || '/' || (SELECT count(*) FROM traveller_marks WHERE user_id BETWEEN 95001 AND 95006)
  || '/' || (SELECT count(*) FROM traveller_state WHERE user_id BETWEEN 95001 AND 95006) || '/' || (SELECT count(*) FROM places WHERE id BETWEEN 95010 AND 95019),
  '0/0/0/0');

-- the worker's batch after a register change takes at most the batch it is given: three places named, a batch of two
BEGIN;
INSERT INTO settle_later (place_id) SELECT p.id FROM places p ORDER BY p.id LIMIT 3;
SELECT count(*) AS sl_named FROM settle_later \gset
SELECT settle_later_batch(2) AS sl_took \gset
SELECT expect('settle-780 the worker''s batch takes at most the batch it is given: of three places named, a batch of two takes two and leaves one',
  :sl_took || '/' || (:sl_named - (SELECT count(*) FROM settle_later)), '2/2');
ROLLBACK;
