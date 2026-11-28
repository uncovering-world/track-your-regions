-- smoke/25-grants.sql: Grants and triggers (model.sql § 17): what each role may write, the trigger modes, the schema's
-- own inventory of its triggers and functions.
-- It runs under the canon's releases. Its cases that run under the provider's mirror are in smoke/12-grants.sql.
-- It holds ADR-0218.
-- Cases grants-014 to grants-042, grants-120, grants-131 to grants-134, grants-801 to grants-804, grants-150, grants-151, grants-153, grants-154, grants-810, grants-830.
-- It needs from earlier files:
--   smoke/10-settle.sql: the variable :placing_oil
-- and smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- ---------------------------------------------------------------- placement's work tables are the call's own
-- a table a session made beforehand under a work table's name, even one opened to every role,
-- is refused with the call and never read; the work tables stand for the session that made them, and its commit empties
-- them (Oil Rocks, placed again as it stands)
BEGIN;
DROP TABLE IF EXISTS pg_temp.pp_named;
CREATE TEMP TABLE pp_named (place_id int, field text, source_id smallint, days int4multirange, view_region_id int, canon_region_id int,
                            canon_release_id smallint, country_id smallint, in_force boolean) ON COMMIT DROP;
GRANT ALL ON pp_named TO PUBLIC;
SELECT expect_error('grants-014 a session''s own table under a work table''s name, open to every role, is refused with the call',
  format('SELECT place_places(ARRAY[%s], ARRAY[1]::smallint[], ARRAY[%s], %L::int[])', :placing_oil, :placing_oil, '{}'), '42501');
ROLLBACK;
BEGIN;
SELECT place_places(ARRAY[:placing_oil], ARRAY[current_release()], ARRAY[:placing_oil], '{}'::int[]) AS placement_oil_rows \gset
SELECT count(*) AS placement_tables_in FROM pg_class WHERE relnamespace = pg_my_temp_schema() AND relname IN ('pp_ground', 'pp_named', 'pp_cty', 'pp_near') \gset
COMMIT;
SELECT expect('grants-015 the work tables stand for the session that made them, and its commit empties them',
  :placement_tables_in || '/' || (SELECT count(*) || ':' || sum(pg_relation_size(oid)) FROM pg_class WHERE relnamespace = pg_my_temp_schema() AND relname IN ('pp_ground', 'pp_named', 'pp_cty', 'pp_near'))
  || '/' || t_regions(:placing_oil), '4/4:0/AZ:nearest');

-- canon_leaf_edges is derived, as shapes is: the application's role writes neither, and their writers
-- (build_canon_shapes, derive_release, draw_divisions, draw_region_sets) run as tyr_settle, which alone may
SET ROLE tyr_app;
SELECT expect('grants-016 a write to canon_leaf_edges or shapes is the settle role''s alone',
  has_table_privilege('canon_leaf_edges', 'INSERT, UPDATE, DELETE') || '/' || has_table_privilege('shapes', 'INSERT, UPDATE, DELETE')
  || '/' || has_table_privilege('tyr_settle', 'canon_leaf_edges', 'INSERT, UPDATE, DELETE') || '/' || has_table_privilege('tyr_settle', 'shapes', 'INSERT, UPDATE, DELETE')
  || '/' || (SELECT string_agg(DISTINCT pg_get_userbyid(p.proowner)::text || ':' || p.prosecdef, ',') FROM pg_proc p
              WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('build_canon_shapes', 'derive_release', 'draw_divisions', 'draw_region_sets')),
  'false/false/true/true/tyr_settle:true');
RESET ROLE;
-- Fixture ids 47000-47199 (a traveller, an admin, world views, regions);
SELECT expect('grants-017 every trigger of the model is enabled ORIGIN, the default: it fires in every session of the application, and a logical subscriber''s apply fires none',
  (SELECT count(*) FILTER (WHERE t.tgenabled <> 'O') || ' of ' || count(*) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
    WHERE NOT t.tgisinternal AND c.relnamespace = 'public'::regnamespace), '0 of ' || :'trigger_count');

-- what the application's role writes, as the backend's session
BEGIN;
SET LOCAL ROLE tyr_app;
SELECT t_place() AS closing_colosseum, t_place() AS closing_colosseum_twin, t_place() AS closing_perseus, t_place() AS closing_bust,
       t_work() AS closing_perseus_w, t_work() AS closing_bust_w \gset
SELECT t_say(t_cur(:closing_colosseum), 'name', 'Colosseum (views)');
SELECT expect_error('grants-018 the application''s role does not take back its marks: the Colosseum''s name stays marked', 'DELETE FROM dirty_places WHERE txid = pg_current_xact_id()', '42501');
SELECT expect_error('grants-019 nor rewrites one', 'UPDATE dirty_places SET ground = false', '42501');
SELECT expect_error('grants-020 nor drops its commit''s settle', 'DELETE FROM settle_due', '42501');
SELECT expect_error('grants-021 nor marks a view by hand', 'INSERT INTO dirty_views (world_view_id) VALUES (47001)', '42501');
SELECT expect('grants-022 its writes mark through mark_places(), mark_works() and mark_views(), which run as tyr_settle and are its to call',
  (SELECT count(*) FROM dirty_places WHERE txid = pg_current_xact_id() AND place_id = :closing_colosseum)
  || '/' || (SELECT string_agg(DISTINCT pg_get_userbyid(p.proowner)::text || ':' || p.prosecdef || ':' || has_function_privilege('tyr_app', p.oid, 'EXECUTE'), ',')
               FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('mark_places', 'mark_works', 'mark_views')), '1/tyr_settle:true:true');
SET CONSTRAINTS settle_at_commit IMMEDIATE;
SELECT expect('grants-023 the settle takes the mark: the cache shows the name, and nothing is left marked',
  (SELECT name FROM places WHERE id = :closing_colosseum) || '/' || (SELECT count(*) FROM dirty_places WHERE txid = pg_current_xact_id()), 'Colosseum (views)/0');
SET CONSTRAINTS settle_at_commit DEFERRED;
SELECT expect_error('grants-024 a new place carries no cache: the Berlin Wall''s stood days are not copied into one', 'INSERT INTO places (stood_days, description_adapted) VALUES (''{[0,1)}'', true)', '42501');
SELECT expect_error('grants-025 nor is one written on a standing place', format('UPDATE places SET stood_days = %L WHERE id = %s', '{[0,1)}', :closing_colosseum), '42501');
SELECT expect_error('grants-026 nor on a work', format('UPDATE works SET name = %L WHERE id = %s', 'forged', :closing_bust_w), '42501');
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', :closing_colosseum, :closing_colosseum_twin, 'curator', 'curator', 1, 'same', 1, now(), now());
UPDATE places SET merged_into_id = :closing_colosseum WHERE id = :closing_colosseum_twin;
SELECT expect('grants-027 it makes a place and folds one on a curator''s "same", the one column of a place it writes, and no cache guard is left',
  (SELECT (merged_into_id = :closing_colosseum)::text FROM places WHERE id = :closing_colosseum_twin)
  || '/' || (to_regproc('places_cache_guard') IS NULL) || '/' || (to_regproc('works_cache_guard') IS NULL), 'true/true/true');
INSERT INTO curation_log (user_id, act, place_id, reason_code) VALUES (1, 'arrival_refused', :closing_colosseum, 'not-worth-a-visit') RETURNING id AS closing_refusal \gset
INSERT INTO curation_log (user_id, act, place_id, undoes_id, reason_code) VALUES (1, 'undone', :closing_colosseum, :closing_refusal, 'other') RETURNING id AS closing_undo \gset
UPDATE curation_log SET undone_seen_at = now() WHERE id = :closing_undo;
SELECT expect_error('grants-028 the application''s role does not rewrite an act: a refusal is not made a merge', format('UPDATE curation_log SET act = %L WHERE id = %s', 'merged', :closing_refusal), '42501');
SELECT expect_error('grants-029 nor deletes one', format('DELETE FROM curation_log WHERE id = %s', :closing_refusal), '42501');
SELECT expect_error('grants-030 nor edits an accepted debt: a new acceptance is a new row', 'UPDATE data_assertion_acceptances SET accepted_count = 0', '42501');
INSERT INTO data_assertion_acceptances (assertion_id, accepted_count, accepted_by) VALUES ('views-fixture', 3, 1) RETURNING id AS closing_debt \gset
SELECT expect('grants-031 it appends an act, the undo it marks read and an acceptance',
  (SELECT (undone_seen_at IS NOT NULL)::text FROM curation_log WHERE id = :closing_undo) || '/' || (SELECT count(*) FROM data_assertion_acceptances WHERE id = :closing_debt), 'true/1');
SELECT expect('grants-032 an act keeps its field under its name of the time, never a key into the registry: one the registry does not hold is taken',
  t_try(format('INSERT INTO curation_log (user_id, act, place_id, field, reason_code) VALUES (1, %L, %s, %L, %L)', 'stated', :closing_colosseum, 'closing_retired_field', 'other')), 'ok');
-- the Perseus, refused by Public art as a place, is handed over as a work, and the same step hands over a bust's record
SELECT t_record(3, 'Q47000042', :closing_perseus) AS closing_perseus_rec \gset
SELECT t_say(:closing_perseus_rec, 'name', 'Perseus with the Head of Medusa (views)');
SELECT t_arrive(:closing_perseus_rec, 'refused');
SELECT t_record(3, 'Q47000043', :closing_bust) AS closing_bust_rec \gset
SET CONSTRAINTS claims_record_place_fkey, claims_record_work_fkey, records_identifier_place_fkey, records_identifier_work_fkey DEFERRED;
INSERT INTO identifier_moves (identifier_id, from_place_id, to_work_id, cause, moved_by)
SELECT id, :closing_perseus, :closing_perseus_w, 'hand_over', 1 FROM identifiers WHERE scheme = 'wikidata' AND value = 'Q47000042' RETURNING id AS closing_move \gset
SELECT t_try(format('UPDATE records SET place_id = NULL, work_id = %s WHERE id = %s', :closing_bust_w, :closing_bust_rec))
  || '/' || t_try(format('UPDATE identifiers SET place_id = NULL, work_id = %s WHERE scheme = %L AND value = %L', :closing_bust_w, 'wikidata', 'Q47000043'))
  || '/' || t_try(format('INSERT INTO identifier_moves (identifier_id, from_place_id, to_work_id, cause, moved_by) SELECT id, %s, %s, %L, 1 FROM identifiers WHERE scheme = %L AND value = %L',
                          :closing_bust, :closing_bust_w, 'hand_over', 'wikidata', 'Q47000043'))
  || '/' || t_try('SET CONSTRAINTS claims_record_place_fkey, claims_record_work_fkey, records_identifier_place_fkey, records_identifier_work_fkey, identifiers_guard IMMEDIATE')
  AS closing_steps \gset
SELECT expect('grants-033 a move writer that deferred the four keys for its step keeps its deferral past a hand-over: its next record goes to its work before the identifier, its move row written after, and the keys and the move rule hold when checked',
  :'closing_steps' || '/' || (SELECT count(*) FROM records WHERE id IN (:closing_perseus_rec, :closing_bust_rec) AND place_id IS NULL), 'ok/ok/ok/ok/2');
UPDATE identifier_moves SET undone_at = now(), undone_by = 1 WHERE id = :closing_move;
SELECT expect_error('grants-034 a move is history too: the application''s role writes its undo and nothing else of it', format('UPDATE identifier_moves SET to_work_id = %s WHERE id = %s', :closing_bust_w, :closing_move), '42501');
SELECT expect_error('grants-035 nor deletes it', format('DELETE FROM identifier_moves WHERE id = %s', :closing_move), '42501');
SELECT expect('grants-036 the undo took the Perseus back to its place', (SELECT (place_id = :closing_perseus)::text FROM records WHERE id = :closing_perseus_rec), 'true');
ROLLBACK;

-- the derived tables are held by the grants and the definers alone
SELECT expect('grants-037 no statement trigger or guard procedure is left, to let a trigger''s write through or to name a writer that went stale; the application''s role writes none of the seventeen derived tables, and tyr_settle writes and maintains each',
  (to_regproc('derived_written_by_settle') IS NULL) || '/' || (to_regproc('guard_derived') IS NULL)
  || '/' || (SELECT count(*) FROM pg_trigger WHERE tgname LIKE '%written\_by\_settle')
  || '/' || (SELECT count(*) FILTER (WHERE has_table_privilege('tyr_app', t, 'INSERT, UPDATE, DELETE, TRUNCATE'))
             || ' of ' || count(*) FILTER (WHERE has_table_privilege('tyr_settle', t, 'INSERT') AND has_table_privilege('tyr_settle', t, 'UPDATE')
                                              AND has_table_privilege('tyr_settle', t, 'DELETE') AND has_table_privilege('tyr_settle', t, 'MAINTAIN'))
       FROM unnest(ARRAY['memberships', 'whole_leaves', 'part_cycles', 'views_asks', 'place_bricks', 'place_canon', 'place_view_regions',
                         'placement_asks', 'lies_within', 'work_venues', 'region_bricks', 'region_canon', 'canon_region_bricks', 'shapes', 'canon_leaf_edges',
                         'bricks', 'brick_pieces']::regclass[]) t),
  'true/true/0/0 of 17');
SET ROLE tyr_app;
CREATE TEMP TABLE closing_bait (x int);
CREATE FUNCTION pg_temp.t_closing_forge() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN DELETE FROM memberships WHERE false; RETURN NULL; END $$;
CREATE TRIGGER t_closing_forge AFTER INSERT ON closing_bait FOR EACH ROW EXECUTE FUNCTION pg_temp.t_closing_forge();
SELECT expect_error('grants-038 a trigger of the application''s own that writes a derived table is refused as its statements are: the grant binds every write of the role, at any depth',
  'INSERT INTO closing_bait VALUES (1)', '42501');
DROP TABLE closing_bait;
DROP FUNCTION pg_temp.t_closing_forge();
RESET ROLE;

-- The Churches of Chiloé, a serial site whose churches lie far apart (63100), Places of worship's place of the group's
-- item (63103) and a curator's second place of the group (63104), each pair answered "same". The site is folded into
-- the kind's place, the wrong way round, and the kind's place into the curator's, at one commit: the site's fold is
-- carried by the second, and the repoint is held to the serial rule, so the commit refuses it (ADR-0218 d14)
BEGIN;
INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (63100), (63101), (63102), (63103), (63104);
SELECT t_say(t_cur(63100), 'name', 'Churches of Chiloé (placed)');
SELECT t_say(t_cur(63101), 'name', 'Church of Santa María de Loreto, Achao (placed)'), t_say(t_cur(63101), 'location', pt(-73.4917, -42.4719)),
       t_say(t_cur(63102), 'name', 'Church of San Francisco, Castro (placed)'), t_say(t_cur(63102), 'location', pt(-73.7651, -42.4815));
SELECT count(t_say(t_cur(x), 'part_of', '63100', skey => 'chiloe', rl => 'component')) FROM unnest(ARRAY[63101, 63102]) x;
SELECT t_record(4, 'Q63000103', 63103) AS placed_chi_rec \gset
SELECT t_say(:placed_chi_rec, 'name', 'Churches of Chiloé (placed)'), t_say(:placed_chi_rec, 'location', pt(-73.7651, -42.4815)),
       t_say(:placed_chi_rec, 'admission', 'admitted', 4);
SELECT t_arrive(:placed_chi_rec, 'accepted');
SELECT t_say(t_cur(63104), 'name', 'Iglesias de Chiloé (placed)'), t_say(t_cur(63104), 'location', pt(-73.7651, -42.4815));
SELECT settle_now();
SELECT string_agg(id || ':' || is_serial, ',' ORDER BY id) AS placed_chi_serial FROM places WHERE id IN (63100, 63103, 63104) \gset
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', 63100, 63103, 'item', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS placed_chi_q1 \gset
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', 63103, 63104, 'similar', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS placed_chi_q2 \gset
WITH m AS (UPDATE identifiers SET place_id = 63103 WHERE place_id = 63100 RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) SELECT id, 63100, 63103, 'merge', :placed_chi_q1, 1 FROM m;
UPDATE places SET merged_into_id = 63103 WHERE id = 63100;
WITH m AS (UPDATE identifiers SET place_id = 63104 WHERE place_id = 63103 RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) SELECT id, 63103, 63104, 'merge', :placed_chi_q2, 1 FROM m;
UPDATE places SET merged_into_id = 63104 WHERE id = 63103;
SELECT expect('grants-040 the serial site, folded into the kind''s place and carried on into a third at the same commit, is refused there: the site survives every fold with a kind''s place',
  :'placed_chi_serial' || '/' || (SELECT string_agg(id || ':' || merged_into_id, ',' ORDER BY id) FROM places WHERE id IN (63100, 63103))
  || '/' || t_try('SET CONSTRAINTS places_merge_guard, identifiers_guard IMMEDIATE'),
  '63100:true,63103:false,63104:false/63100:63104,63103:63104/23514');
ROLLBACK;

SELECT expect('grants-041 the part leaves nothing behind',
  ((SELECT count(*) FROM places WHERE id BETWEEN 63000 AND 63999) + (SELECT count(*) FROM works WHERE id BETWEEN 63000 AND 63999)
   + (SELECT count(*) FROM identifiers WHERE (scheme = 'wikidata' AND value LIKE 'Q63000___') OR (scheme = 'whc' AND value LIKE '630_'))
   + (SELECT count(*) FROM users WHERE uuid::text LIKE '00000000-0000-4000-8000-000000063%')
   + (SELECT count(*) FROM pg_proc WHERE proname = 'placed_try'))::text, '0');

-- the schema's own triggers only: an extension's (postgis_topology's layer_integrity_checks) is not the model's
SELECT expect('grants-042 trigger inventory', (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE NOT t.tgisinternal AND n.nspname = 'public')::text, :'trigger_count');
-- Advisory locks: every one taken in a space lock_space() declares, where it is needed, and in no other key
SELECT expect('grants-801 every advisory lock a function takes is a transaction lock in a declared space, each named where it is taken, and none is taken another way',
  (SELECT string_agg(p.proname || ':' || m[2] || CASE WHEN m[3] IS NULL THEN '' ELSE '+key' END || CASE WHEN m[1] IS NULL THEN '' ELSE ' shared' END,
                     ',' ORDER BY p.proname COLLATE "C", m[2])
     FROM pg_proc p CROSS JOIN LATERAL regexp_matches(p.prosrc, 'pg_advisory_xact_lock(_shared)?\(lock_space\(''([a-z_]+)''\)(,)?', 'g') m
    WHERE p.pronamespace = 'public'::regnamespace)
  || '/' || (SELECT count(*) FROM pg_proc p
              WHERE p.pronamespace = 'public'::regnamespace AND p.prosrc ~ 'pg_(try_)?advisory_[a-z_]*\((?!lock_space\()'),
  'derive_release:release,derive_view:view+key,keep_one_admin:admin,map_lock:map+key,refresh_world_view_ground:placement,settle_node_lists:map_tree+key,settle_scope:kind_crowding+key,settle_scope:placement shared,t_score_fame:kind_crowding+key/0');
BEGIN;
SELECT pg_advisory_xact_lock(lock_space('admin')), pg_advisory_xact_lock(lock_space('release')), pg_advisory_xact_lock(lock_space('placement')), map_lock(7::smallint),
       pg_advisory_xact_lock(lock_space('view'), 76001), pg_advisory_xact_lock(lock_space('kind_crowding'), 7), pg_advisory_xact_lock(lock_space('map_tree'), 7);
SELECT expect('grants-802 each lock is taken in its own space: a single thing in its space alone, a map, a view, a kind and a map''s tree as the pair (space, key), and no two share a key',
  (SELECT string_agg(l.classid::int || '/' || l.objid::int || '/' || l.objsubid, ' ' ORDER BY l.classid::int, l.objid::int)
     FROM pg_locks l WHERE l.locktype = 'advisory' AND l.pid = pg_backend_pid() AND l.granted),
  '0/1/1 0/5/1 0/6/1 2/7/2 3/76001/2 4/7/2 7/7/2');
ROLLBACK;
SELECT expect('grants-803 the seven spaces are seven numbers, none the number of an issue or a negative one',
  (SELECT count(DISTINCT lock_space(n))::text || '/' || bool_and(lock_space(n) BETWEEN 1 AND 99)::text
     FROM unnest(ARRAY['admin', 'map', 'view', 'kind_crowding', 'release', 'placement', 'map_tree']) n), '7/true');
SELECT expect_error('grants-804 a lock space no one declared is refused, never taken as nothing', 'SELECT lock_space(''crowding'')', '22023');

-- a pair of outlines' measure is derived state: the application's role reads it and writes none, and its one writer,
-- record_outline_measure(), runs as tyr_settle, which records a measure and never rewrites one (ADR-0146 d3, #2583)
SELECT expect('grants-120 the outline measures are their definer''s alone: the application''s role writes none and calls the writer, which runs as tyr_settle, and tyr_settle records a measure and never rewrites one',
  has_table_privilege('tyr_app', 'outline_agreements', 'INSERT') || '/' || has_table_privilege('tyr_app', 'outline_agreements', 'UPDATE, DELETE, TRUNCATE')
  || '/' || (SELECT string_agg(pg_get_userbyid(p.proowner)::text || ':' || p.prosecdef || ':' || has_function_privilege('tyr_app', p.oid, 'EXECUTE'), ',')
               FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'record_outline_measure')
  || '/' || has_table_privilege('tyr_settle', 'outline_agreements', 'INSERT') || '/' || has_table_privilege('tyr_settle', 'outline_agreements', 'UPDATE, DELETE, TRUNCATE'),
  'false/false/tyr_settle:true:true/true/false');

-- a traveller's stored state is derived: the application's role reads it and writes none, and its writers, the
-- traveller's derivation, run as tyr_settle and are closed to the application, whose writes of visits reach them
-- through the triggers alone
SELECT expect('grants-131 the application''s role reads every table of a traveller''s stored state and writes none',
  (SELECT string_agg(t || ':' || has_table_privilege('tyr_app', t, 'SELECT') || ':' || has_table_privilege('tyr_app', t, 'INSERT, UPDATE, DELETE, TRUNCATE'), ',' ORDER BY t)
     FROM unnest(ARRAY['canon_epoch', 'traveller_bases', 'traveller_basis_stretches', 'traveller_ground', 'traveller_ground_pov', 'traveller_marks',
                       'traveller_paint', 'traveller_paint_pov', 'traveller_reach', 'traveller_state', 'traveller_ticks']) t),
  'canon_epoch:true:false,traveller_bases:true:false,traveller_basis_stretches:true:false,traveller_ground:true:false,traveller_ground_pov:true:false,traveller_marks:true:false,traveller_paint:true:false,traveller_paint_pov:true:false,traveller_reach:true:false,traveller_state:true:false,traveller_ticks:true:false');
SELECT expect('grants-132 every writer of a traveller''s stored state runs as tyr_settle and is closed to the application''s role',
  (SELECT string_agg(DISTINCT pg_get_userbyid(p.proowner)::text || ':' || p.prosecdef || ':' || has_function_privilege('tyr_app', p.oid, 'EXECUTE'), ',')
     FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
      AND p.proname IN ('traveller_drop_rows', 'traveller_basis_today', 'traveller_derive_ticks', 'traveller_derive_ground', 'traveller_derive_povs',
                        'traveller_derive_paint', 'traveller_derive_paint_povs', 'traveller_derive', 'rederive_traveller')),
  'tyr_settle:true:false');
BEGIN;
SET LOCAL ROLE tyr_app;
SELECT expect_error('grants-133 the application''s role cannot derive a traveller again on its own', 'SELECT rederive_traveller(2)', '42501');
SELECT expect_error('grants-134 nor write a traveller''s stored rows', 'DELETE FROM traveller_ticks WHERE user_id = 2', '42501');
ROLLBACK;
SELECT expect('grants-150 the application''s role reads what a traveller saw, where, and walked, and writes none of it; their writers run as tyr_settle, closed to it',
  (SELECT string_agg(t || ':' || has_table_privilege('tyr_app', t, 'SELECT') || ':' || has_table_privilege('tyr_app', t, 'INSERT, UPDATE, DELETE, TRUNCATE'), ',' ORDER BY t)
     FROM unnest(ARRAY['traveller_seen', 'traveller_seen_ground', 'traveller_walked']) t)
  || ' ' || (SELECT string_agg(DISTINCT pg_get_userbyid(p.proowner)::text || ':' || p.prosecdef || ':' || has_function_privilege('tyr_app', p.oid, 'EXECUTE'), ',')
               FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('traveller_derive_seen', 'traveller_derive_walked')),
  'traveller_seen:true:false,traveller_seen_ground:true:false,traveller_walked:true:false tyr_settle:true:false');
-- a traveller's screen reaches a release only through a day (ADR-0219 d9 as narrowed): the reads the application calls take no
-- release, and no traveller read names one, so no session of the application sends a traveller's read into a derivation
SELECT expect('grants-151 a traveller''s reads take no release and are the application''s; no traveller read names a release',
  (SELECT string_agg(p.proname || ':' || has_function_privilege('tyr_app', p.oid, 'EXECUTE') || ':' || coalesce('rel' = ANY (p.proargnames), false), ',' ORDER BY p.proname)
     FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
      AND p.proname IN ('visit_ground', 'visit_paint', 'country_progress'))
  || ' ' || (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
               AND p.proname IN ('visit_ground_in', 'visit_paint_in', 'country_progress_in'))
  || ' ' || (SELECT pronargs FROM pg_proc WHERE oid = 'visit_paint_of'::regproc),
  'country_progress:true:false,visit_ground:true:false,visit_paint:true:false 0 6');

-- every entry point owners.json names, run as the application's role on the fixture, each in a subtransaction undone
-- after it: none is refused a privilege, its own or one of a function it calls (a function that runs with its caller's
-- rights checks EXECUTE on each it calls as that caller); an entry point with no call here fails the first case
CREATE TEMP TABLE entry_calls (fn text, stmt text);
INSERT INTO entry_calls VALUES
  ('take_due_questions', 'SELECT count(*) FROM take_due_questions(NULL, 10)'),
  ('record_outline_measure', 'SELECT record_outline_measure(p.id, (SELECT min(v.id) FROM claim_versions v), (SELECT max(v.id) FROM claim_versions v)) FROM places p ORDER BY p.id LIMIT 1'),
  ('settle_now', 'SELECT settle_now()'),
  ('mark_bounds_passed', 'SELECT mark_bounds_passed()'),
  ('mark_bounds_passed', 'SELECT mark_bounds_passed((SELECT today_day()) - 800, (SELECT today_day()))'),
  ('move_view_ticks', 'SELECT count(*) FROM move_view_ticks((SELECT k.world_view_id FROM region_keys k JOIN visits v ON v.region_key_id = k.id JOIN world_views w ON w.id = k.world_view_id WHERE w.kind <> ''traveller'' ORDER BY v.id LIMIT 1))'),
  ('mark_all', 'SELECT mark_all()'),
  ('seed_bricks', 'SELECT seed_bricks()'),
  ('mirror_provider', 'SELECT mirror_provider(current_release())'),
  ('derive_release', 'SELECT derive_release(current_release())'),
  ('rough_pieces_near_places', 'SELECT count(*) FROM rough_pieces_near_places(current_release())'),
  ('release_notes', 'SELECT count(*) FROM release_notes(current_release())'),
  ('clean_units', 'SELECT count(*) FROM clean_units(1::smallint)'),
  ('release_edition', 'SELECT count(*) FROM release_edition(current_release(), ''gadm'', md5(''4.1''), ''GADM 4.1'')'),
  ('added_land', 'SELECT count(*) FROM added_land(current_release(), ARRAY[''entry-land''], ARRAY[box(0.1, 0.1, 0.2, 0.2)], ''entry point (fixture)'', ''CC0-1.0'')'),
  ('build_canon_shapes', 'SELECT build_canon_shapes(current_release())'),
  ('compute_region_outlines', 'SELECT compute_region_outlines(g.world_view_id, ARRAY[g.id]) FROM regions g WHERE g.geom IS NULL ORDER BY g.id LIMIT 1'),
  ('draw_region_sets', 'SELECT draw_region_sets(NULL)'),
  ('settle_later_batch', 'SELECT settle_later_batch(10)'),
  ('derive_view_due', 'SELECT derive_view_due()'),
  ('mark_views', 'SELECT mark_views(ARRAY(SELECT w.id FROM world_views w ORDER BY w.id LIMIT 2))'),
  ('region_place_kinds', 'SELECT count(*) FROM region_place_kinds((SELECT min(g.id) FROM regions g))'),
  ('view_counts', 'SELECT count(*) FROM view_counts((SELECT min(w.id) FROM world_views w WHERE w.is_public))'),
  ('canon_listing_kinds', 'SELECT count(*) FROM canon_listing_kinds(ARRAY(SELECT c.id FROM canon_regions c ORDER BY c.id LIMIT 3))'),
  ('canon_region_counts', 'SELECT count(*) FROM canon_region_counts()'),
  ('view_coverage_gaps', 'SELECT count(*) FROM view_coverage_gaps((SELECT min(w.id) FROM world_views w WHERE w.is_public))'),
  ('draw_divisions', 'SELECT draw_divisions(1::smallint)'),
  ('outline_parent_units', 'SELECT outline_parent_units(1::smallint)'),
  ('log_settings', 'SELECT count(*) FROM log_settings()'),
  ('land_region_key', 'SELECT land_region_key(k.id, r.id) FROM region_keys k JOIN visits v ON v.region_key_id = k.id JOIN regions r ON r.world_view_id = k.world_view_id AND r.id <> k.region_id JOIN world_views w ON w.id = k.world_view_id WHERE w.kind <> ''traveller'' ORDER BY v.id, r.id LIMIT 1'),
  ('view_paint', 'SELECT count(*) FROM view_paint((SELECT min(v.user_id) FROM visits v), (SELECT min(w.id) FROM world_views w WHERE w.is_public))'),
  ('kind_visits', 'SELECT count(*) FROM kind_visits((SELECT min(v.user_id) FROM visits v))'),
  ('settle_traveller', 'SELECT settle_traveller(NULL) FROM (SELECT reach_travellers(ARRAY(SELECT v.user_id FROM visits v ORDER BY v.id LIMIT 1), ''day'')) m'),
  ('traveller_drift', 'SELECT count(*) FROM traveller_drift((SELECT min(v.user_id) FROM visits v))'),
  ('release_shapes_unread', 'SELECT release_shapes_unread()');
SELECT expect('grants-153 every entry point owners.json names has a call that runs it as the application''s role, and every call names one',
  coalesce((SELECT string_agg(e ->> 'function', ',' ORDER BY e ->> 'function') FROM jsonb_array_elements(:'owners'::jsonb -> 'entry_points') e
             WHERE NOT EXISTS (SELECT 1 FROM entry_calls c WHERE c.fn = e ->> 'function')), 'none')
  || '/' || coalesce((SELECT string_agg(DISTINCT c.fn, ',') FROM entry_calls c
                       WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(:'owners'::jsonb -> 'entry_points') e WHERE e ->> 'function' = c.fn)), 'none'),
  'none/none');
CREATE TEMP TABLE entry_runs (fn text, state text);
GRANT INSERT ON entry_runs TO tyr_app;
DO $do$
DECLARE
  c record;
  st text;
BEGIN
  FOR c IN SELECT * FROM entry_calls LOOP
    BEGIN
      SET LOCAL ROLE tyr_app;
      EXECUTE c.stmt;
      RAISE EXCEPTION 'ran' USING ERRCODE = 'P0099';
    EXCEPTION WHEN OTHERS THEN
      st := SQLSTATE;
    END;
    INSERT INTO entry_runs VALUES (c.fn, st);
  END LOOP;
END $do$;
SELECT expect('grants-154 run as the application''s role, no entry point is refused a privilege on the way: the day''s job, a view''s deletion, a key''s landing and the background pass mark and derive the travellers they reach',
  coalesce((SELECT string_agg(r.fn, ',' ORDER BY r.fn) FROM entry_runs r WHERE r.state = '42501'), 'none')
  || '/' || (SELECT count(*) FROM entry_runs r WHERE r.fn IN ('mark_bounds_passed', 'move_view_ticks', 'land_region_key', 'settle_traveller') AND r.state = 'P0099'),
  'none/5');
DROP TABLE entry_calls, entry_runs;
-- a view's tile version is bumped by the commits of its regions' and shapes' writes, never by a call: its one writer is
-- closed to the application's role
SET ROLE tyr_app;
SELECT expect_error('grants-810 the application''s role cannot bump a view''s tile version by a call', 'SELECT bump_tile_version(1)', '42501');
RESET ROLE;
-- a worker's batch and a page's length are the caller's, named where it calls with its reason: the questions the opener
-- takes, the batch the later-settle worker settles and the lines the region page lists declare no default for it
-- (region_suggestions keeps the defaults of its filters)
SELECT expect('grants-830 a worker''s batch and a page''s length have no default: take_due_questions, settle_later_batch and region_suggestions take them from their caller',
  (SELECT string_agg(p.proname || ':' || (pg_get_function_arguments(p.oid) ~ '\m(p_limit|n) integer DEFAULT'), ',' ORDER BY p.proname)
     FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('region_suggestions', 'settle_later_batch', 'take_due_questions')),
  'region_suggestions:false,settle_later_batch:false,take_due_questions:false');
-- a function a CHECK, an index's expression or predicate, a default, a generated column or a trigger's condition
-- reaches, itself or through what it calls (a model function named in its body), names the model's functions, tables
-- and types as public.x or carries its own search_path: pg_restore evaluates them with an empty one, where an
-- unqualified name is not found and the restore stops (a body is read without its strings and comments)
SELECT expect('grants-831 every function a constraint, an index, a default, a generated column or a trigger''s condition reaches, directly or through its callees, names the model''s functions, tables and types schema-qualified or carries SET search_path, so a restore with an empty search_path finds what it calls',
  coalesce((WITH RECURSIVE model_fn AS (
      SELECT p.oid, p.proname, regexp_replace(regexp_replace(p.prosrc, '''[^'']*''', '''''', 'g'), E'--[^\n]*', '', 'g') AS src
        FROM pg_proc p
       WHERE p.pronamespace = 'public'::regnamespace
         AND NOT EXISTS (SELECT 1 FROM pg_depend e WHERE e.classid = 'pg_proc'::regclass AND e.objid = p.oid AND e.deptype = 'e')),
    model_name AS (
      SELECT c.relname::text AS n FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm')
         AND NOT EXISTS (SELECT 1 FROM pg_depend e WHERE e.classid = 'pg_class'::regclass AND e.objid = c.oid AND e.deptype = 'e')
      UNION
      SELECT t.typname::text FROM pg_type t WHERE t.typnamespace = 'public'::regnamespace AND t.typtype IN ('d', 'e', 'c', 'r') AND t.typrelid = 0
         AND NOT EXISTS (SELECT 1 FROM pg_depend e WHERE e.classid = 'pg_type'::regclass AND e.objid = t.oid AND e.deptype = 'e')),
    roots AS (
      SELECT d.refobjid AS fn FROM pg_depend d JOIN model_fn m ON m.oid = d.refobjid
       WHERE d.refclassid = 'pg_proc'::regclass
         AND (d.classid IN ('pg_constraint'::regclass, 'pg_attrdef'::regclass)
              OR (d.classid = 'pg_class'::regclass AND (SELECT c.relkind FROM pg_class c WHERE c.oid = d.objid) IN ('i', 'I'))
              OR (d.classid = 'pg_trigger'::regclass AND d.refobjid <> (SELECT t.tgfoid FROM pg_trigger t WHERE t.oid = d.objid)))),
    reach AS (
      SELECT r.fn FROM roots r
      UNION
      SELECT c.oid FROM reach r JOIN model_fn p ON p.oid = r.fn JOIN model_fn c ON c.oid <> p.oid AND p.src ~ ('\m' || c.proname || '\s*\('))
    SELECT string_agg(r.fn::regprocedure::text || ' names ' || u.names, '; ' ORDER BY r.fn::regprocedure::text)
      FROM reach r JOIN model_fn s ON s.oid = r.fn JOIN pg_proc p ON p.oid = r.fn
      CROSS JOIN LATERAL (
        SELECT string_agg(x.n, ',' ORDER BY x.n) AS names FROM (
          SELECT m.proname::text || '()' AS n FROM model_fn m
           WHERE m.oid <> s.oid AND s.src ~ ('(^|[^.\w"])' || m.proname || '\s*\(')
          UNION
          SELECT mn.n FROM model_name mn WHERE s.src ~ ('(^|[^.\w"])' || mn.n || '\M')) x) u
     WHERE u.names IS NOT NULL AND NOT EXISTS (SELECT 1 FROM unnest(p.proconfig) g WHERE g LIKE 'search_path=%')), 'none')
  || ' / ' || (SELECT count(*) FROM pg_proc p WHERE p.proname = 'immutable_unaccent' AND p.pronamespace = 'public'::regnamespace
                AND EXISTS (SELECT 1 FROM unnest(p.proconfig) g WHERE g LIKE 'search_path=%')),
  'none / 1');
-- and each trigger condition, CHECK (a table's or a domain's), exclusion constraint and index with an expression or a predicate is accepted
-- as a restore writes it: printed and created again under an empty search_path (beside the original, rolled back), the
-- CHECK over the rows it holds. A restore prints IS DISTINCT FROM and NULLIF without their operator's schema, so an
-- extension's type compared that way finds no operator (units_under_bricks' condition names OPERATOR(public.=))
CREATE TEMP TABLE rt_fails (what text);
CREATE TEMP TABLE rt_seen (n int);
DO $do$
DECLARE
  o record;
  def text;
  st text;
  n int := 0;
  path text := current_setting('search_path');
BEGIN
  PERFORM set_config('search_path', '', true);
  FOR o IN
    SELECT 'trigger' AS k, t.tgname::text AS nm, pg_get_triggerdef(t.oid) AS def FROM pg_trigger t
     WHERE NOT t.tgisinternal AND t.tgqual IS NOT NULL AND t.tgrelid::regclass::text LIKE 'public.%'
    UNION ALL
    SELECT 'constraint', k.conname::text, format('ALTER TABLE %s ADD CONSTRAINT %I %s', k.conrelid::regclass, k.conname || '_rt', pg_get_constraintdef(k.oid))
      FROM pg_constraint k WHERE k.contype IN ('c', 'x') AND k.connamespace = 'public'::regnamespace AND k.conrelid <> 0
    UNION ALL
    SELECT 'domain', k.conname::text, format('ALTER DOMAIN %s ADD CONSTRAINT %I %s', k.contypid::regtype, k.conname || '_rt', pg_get_constraintdef(k.oid))
      FROM pg_constraint k WHERE k.contype = 'c' AND k.connamespace = 'public'::regnamespace AND k.contypid <> 0
    UNION ALL
    SELECT 'index', c.relname::text, pg_get_indexdef(i.indexrelid) FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
     WHERE c.relnamespace = 'public'::regnamespace AND (i.indexprs IS NOT NULL OR i.indpred IS NOT NULL)
       AND NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conindid = i.indexrelid)
  LOOP
    def := CASE o.k WHEN 'trigger' THEN regexp_replace(o.def, ' TRIGGER ' || o.nm || ' ', ' TRIGGER ' || o.nm || '_rt ')
                    WHEN 'index' THEN regexp_replace(o.def, ' INDEX ' || o.nm || ' ON ', ' INDEX ' || o.nm || '_rt ON ')
                    ELSE o.def END;
    BEGIN
      EXECUTE def;
      RAISE EXCEPTION 'restored' USING ERRCODE = 'P0099';
    EXCEPTION WHEN OTHERS THEN
      st := SQLSTATE;
      IF st <> 'P0099' THEN INSERT INTO rt_fails VALUES (o.k || ' ' || o.nm || ': ' || SQLERRM); END IF;
    END;
    n := n + 1;
  END LOOP;
  PERFORM set_config('search_path', path, true);
  INSERT INTO rt_seen VALUES (n);
END $do$;
SELECT expect('grants-832 every trigger condition, CHECK, exclusion constraint and index with an expression or a predicate is created again as a restore prints it, under an empty search_path, and holds its rows',
  coalesce((SELECT string_agg(f.what, '; ' ORDER BY f.what) FROM rt_fails f), 'none') || ' / ' || ((SELECT n FROM rt_seen) > 100),
  'none / true');
DROP TABLE rt_fails, rt_seen;
