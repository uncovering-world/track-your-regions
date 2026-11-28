-- smoke/26-cost.sql: Cost: what a measurement moved into the model, at smoke size and never as a timing.
-- It runs under the canon's releases.
-- It holds ADR-0210.
-- Cases cost-001 to cost-009, cost-110 to cost-119, cost-127 to cost-130.
-- It needs from earlier files:
--   smoke/14-regions-guards-and-mirror.sql: the variables :vw_arch, :vw_kronborg, :vw_oresund, :vw_palace, :vw_speyer,
--     :vw_u1, :vw_u2, :vw_u3, :vw_u4, :vw_v
--   smoke/22-traveller-ticks.sql: the variable :vw_frick
-- and smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- view_statements reads the ids given as a table, joined once to the places a view's region is stated for, and reads no
-- statement of a place outside them. The time at scale is measured apart; here, the plan's shape and the answer
SELECT t_plan(format('SELECT * FROM view_statements(ARRAY[%s, %s, %s])', :vw_kronborg, :vw_frick, :vw_speyer)) AS vw_vs_plan \gset
SELECT expect('cost-001 the ids are a table joined once, never an array scanned per row, and the answer is the whole''s for every place''s id; a place no view''s region is stated for reads none',
  (:'vw_vs_plan' LIKE '%Function Scan on unnest%') || '/' || (:'vw_vs_plan' NOT LIKE '%place_id = ANY%') || '/' || (:'vw_vs_plan' NOT LIKE '%Function Scan on view_statements%')
  || '/' || ((SELECT count(*) FROM view_statements(ARRAY(SELECT id FROM places))) = (SELECT count(*) FROM view_statements()))
  || '/' || (SELECT count(*) FROM view_statements(ARRAY[:vw_kronborg, :vw_frick])), 'true/true/true/true/0');

-- the part's end: its ticks, its view, its travellers and its role removed
DELETE FROM visits WHERE user_id IN (:vw_u1, :vw_u2, :vw_u3, :vw_u4);
DELETE FROM world_views WHERE id = :vw_v;
DELETE FROM own_geometries WHERE key LIKE 'drawn/' || :vw_v || '/%';
DELETE FROM users WHERE id IN (:vw_u1, :vw_u2, :vw_u3, :vw_u4);
DROP ROLE regroup_backend;
SELECT expect('cost-002 the part leaves no view, traveller, role, computation or question of its own',
  (SELECT count(*) FROM world_views WHERE name LIKE 'view %') || '/' || (SELECT count(*) FROM users WHERE uuid::text LIKE '00000000-0000-4000-8000-0000000096%')
  || '/' || (SELECT count(*) FROM pg_roles WHERE rolname = 'regroup_backend') || '/' || (SELECT count(*) FROM geometry_computations WHERE world_view_id = :vw_v)
  || '/' || (SELECT count(*) FROM queue WHERE place_id IN (:vw_kronborg, :vw_oresund, :vw_frick, :vw_speyer, :vw_arch, :vw_palace)), '0/0/0/0/0');

-- What the measurement moved: the queue's views asks are settle's (views_asks), and a whole's span is measured for
-- every whole of a settle in one statement. Places 49800-49806, items Q49800xx, World Heritage id 4980; every case
-- rolled back.
BEGIN;
INSERT INTO places (id) OVERRIDING SYSTEM VALUE SELECT g FROM generate_series(49800, 49806) g;
SELECT t_record(1, '4980', 49800) AS pf_wh \gset
SELECT t_say(:pf_wh, 'name', 'Pilgrimage Church of Wies (perf)', lng => 'en');
SELECT t_record(4, 'Q4980000', 49800) AS pf_pow \gset
SELECT t_say(:pf_pow, 'name', 'Wieskirche (perf)', lng => 'en');
SELECT t_arrive(:pf_pow, 'accepted');
SELECT settle_now();
SELECT ctid::text AS pf_ctid, version_id AS pf_v FROM views_asks WHERE place_id = 49800 \gset
SELECT mark_places(ARRAY[49800], true);
SELECT settle_now();
SELECT expect('cost-003 the views ask is settle''s (views_asks): the queue reads the newer version from it, and settling the place again rewrites nothing',
  (SELECT string_agg(ask || ':' || version_id || ':' || source_id, ',') FROM queue WHERE place_id = 49800 AND ask = 'views') || '/'
  || (SELECT (ctid::text = :'pf_ctid')::text FROM views_asks WHERE place_id = 49800),
  'views:' || :pf_v || ':4/true');
-- two wholes settled by one commit, each of two parts: 2.2 km apart, and 110 m apart (ADR-0210 d1)
SELECT t_say(t_cur(49801), 'name', 'Fixture whole A (perf)'), t_say(t_cur(49801), 'location', pt(12.4810, 41.9000));
SELECT t_say(t_cur(49804), 'name', 'Fixture whole B (perf)'), t_say(t_cur(49804), 'location', pt(12.5006, 41.9100));
SELECT t_say(t_cur(49802), 'location', pt(12.4680, 41.9000)), t_say(t_cur(49803), 'location', pt(12.4945, 41.9000));
SELECT t_say(t_cur(49805), 'location', pt(12.5000, 41.9100)), t_say(t_cur(49806), 'location', pt(12.5013, 41.9100));
SELECT settle_now();
SELECT count(t_say(t_cur(x), 'part_of', '49801', skey => 'pf', rl => 'component')) FROM unnest(ARRAY[49802, 49803]) x;
SELECT count(t_say(t_cur(x), 'part_of', '49804', skey => 'pf', rl => 'component')) FROM unnest(ARRAY[49805, 49806]) x;
SELECT settle_now();
SELECT expect('cost-004 two wholes settled by one commit are each measured by their own parts: the one whose parts lie 2.2 km apart is none, the one whose parts lie 110 m apart an area',
  (SELECT string_agg(id || ':' || shape, ',' ORDER BY id) FROM places WHERE id IN (49801, 49804)), '49801:none,49804:area');
ROLLBACK;
SELECT expect('cost-005 the part leaves nothing behind',
  ((SELECT count(*) FROM places WHERE id BETWEEN 49800 AND 49806) + (SELECT count(*) FROM identifiers WHERE value LIKE 'Q49800%' OR value = '4980'))::text, '0');

-- a region carried between two live releases is carried once a dated trip's leaf, hundreds of times in one traveller's
-- derivation: its statements are planned once a session, never again on every call (the time is measured apart)
SELECT expect('cost-006 a carry between releases plans its statements once a session and keeps them',
  (SELECT array_to_string(proconfig, ',') FROM pg_proc WHERE oid = 'canon_carry(int, smallint, smallint)'::regprocedure),
  'plan_cache_mode=force_generic_plan');
-- a traveller's write derives that traveller's rows by the same statements every time, which differ only in their
-- parameters: they are planned once a session, never again on every write (the time is measured apart)
SELECT expect('cost-008 a traveller''s write plans its derivation''s statements once a session and keeps them',
  (SELECT ('plan_cache_mode=force_generic_plan' = ANY (proconfig))::text FROM pg_proc WHERE oid = 'traveller_derive(int, int[])'::regprocedure),
  'true');
SELECT expect('cost-009 an answer''s check plans its statement once a session and keeps it',
  (SELECT ('plan_cache_mode=force_generic_plan' = ANY (proconfig))::text FROM pg_proc
    WHERE oid = 'answer_misfit(int, text, int, geometry, int, int)'::regprocedure),
  'true');
-- the ground of a traveller's ticks reads that traveller's ticks alone, at any number of travellers (the time is the
-- scaling lane's): its read of the stored ticks is keyed by the traveller
SELECT expect('cost-007 the ground of a traveller''s ticks reads that traveller''s ticks alone, by the traveller',
  (pg_get_functiondef('visit_ground_of'::regproc) ~ 'FROM live_visits l WHERE l\.user_id = p_user AND')::text, 'true');

-- ---------------------------------------------------------------- a traveller's reads and writes keyed by the traveller
-- Each read of a traveller's stored rows is keyed by the traveller, so a probe by a place or a tick reads the
-- traveller's rows alone at any number of travellers; an answer finds the tick it asks and the tick it is by each
-- visit, one probe an answer; and the travellers a catalogue write reaches by a trip's venue are probed by the place
-- (ADR-0219 d9 as narrowed)
SELECT expect('cost-110 the past-trip picker probes the traveller''s ticks on each listed place by the traveller and the place together',
  (pg_get_functiondef('trip_picker'::regproc) ~ 't\.user_id = p_user AND t\.place_id IN \(SELECT l\.place_id FROM l\)')::text, 'true');
SELECT expect('cost-111 an answer''s check finds the asked tick among the traveller''s own stored ticks, never through the view over every traveller''s',
  (pg_get_functiondef('answer_misfit'::regproc) ~ 'FROM traveller_ticks t\s+WHERE t\.user_id = uid')
  || '/' || (pg_get_functiondef('answer_misfit'::regproc) ~ 'live_visits'), 'true/false');
SELECT expect('cost-112 a tick''s sides and a sighting''s where find the ticks they ask and are by each visit, an equality, never by a pair of the traveller''s ticks',
  (pg_get_functiondef('visit_ground_of'::regproc) ~ 'a\.visit_id = t\.vid')
  || '/' || (pg_get_functiondef('visit_ground_of'::regproc) ~ 's\.vid = a\.answer_visit_id')
  || '/' || (pg_get_functiondef('visit_ground_of'::regproc) ~ 'ANY \((s|t|sv)\.visit_ids\)'), 'true/true/false');
SELECT expect('cost-116 a write''s exceptions under a point of view ask whether the view disputes the regions the traveller''s dated trips stood on, never every region of every live release',
  (pg_get_functiondef('pov_exceptions'::regproc) ~ 'pov_disputes_region\(p_pov, r\.id, r\.own_pov_id, pc\.region_id\)')
  || '/' || (pg_get_functiondef('pov_exceptions'::regproc) ~ 'pov_disputes\('), 'true/false');
SELECT expect('cost-117 a traveller''s sides are read with their ticks by each visit, the traveller''s ticks read once, never once a side answered',
  (pg_get_functiondef('seen_of'::regproc) ~ 'CROSS JOIN LATERAL unnest\(t\.visit_ids\) tv \(vid\)\s+JOIN visit_answers a ON a\.visit_id = tv\.vid')
  || '/' || (pg_get_functiondef('seen_of'::regproc) ~ 'visit_ids @> ARRAY\[a\.visit_id\]'), 'true/false');
SELECT expect('cost-118 the marks queue keeps its pages when a vacuum finds it drained, so an event''s insert never waits on its truncation',
  (SELECT 'vacuum_truncate=false' = ANY (c.reloptions) FROM pg_class c WHERE c.oid = 'traveller_marks'::regclass)::text, 'true');
SELECT expect('cost-119 the paint reads the stored ground alone (a day''s, or a period''s trips), so no paint plans a derivation of the ground',
  (pg_get_functiondef('visit_paint_of'::regproc) !~ 'visit_ground_of')::text || '/' || (pg_get_functiondef('visit_paint_of'::regproc) ~ 'visit_ground_on\(p_user, p_day, p_pov\)')::text,
  'true/true');
SELECT expect('cost-127 a view''s paint reads whether an asked thing counts anywhere in the same pass over the ground, never a second read of it a row',
  (pg_get_functiondef('view_paint'::regproc) ~ 'bool_or\(g\.state = ''counted''\) OVER \(PARTITION BY g\.visit_id\)')
  || '/' || (pg_get_functiondef('view_paint'::regproc) ~ 'NOT EXISTS \(SELECT 1 FROM gr c'), 'true/false');
SELECT expect('cost-129 a view''s paint finds the regions holding every leaf of an asked thing by the leaves'' count, never grouping by their list, and counts each such region''s leaves once',
  (pg_get_functiondef('view_paint'::regproc) ~ 'GROUP BY s\.visit_id, s\.place_id, rc\.region_id, s\.n\s+HAVING count\(DISTINCT rc\.canon_region_id\) = s\.n')
  || '/' || (pg_get_functiondef('view_paint'::regproc) ~ 'GROUP BY [a-z_., ]*s\.leaves')
  || '/' || (pg_get_functiondef('view_paint'::regproc) ~ 'FROM \(SELECT DISTINCT h\.id FROM holding h\) h'), 'true/false/true');
SELECT expect('cost-130 a traveller''s ticks find their visits by the traveller as well as the visit, so a read of their country ticks reads no other traveller''s visits',
  (pg_get_viewdef('live_visits'::regclass) ~ 'JOIN visits v ON \(\(\(v\.id = t\.id\) AND \(v\.user_id = t\.user_id\)\)\)')::text, 'true');
BEGIN;
SET LOCAL enable_seqscan = off;
SELECT expect('cost-114 the travellers a catalogue write reaches by a trip''s venue are probed by the place (travellers_reached())',
  (t_plan('SELECT t.visit_id FROM visit_trips t WHERE t.at_place_id = 7') ~ 'visit_trips_at_place')::text, 'true');
ROLLBACK;
SELECT expect('cost-115 the cases above leave nothing behind: the planner''s settings as they were',
  current_setting('enable_seqscan'), 'on');
