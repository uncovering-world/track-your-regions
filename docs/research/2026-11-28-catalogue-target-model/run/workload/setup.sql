-- run/workload/setup.sql: the workload lane's pools and context, read once from the population perf.sql -v work=1 left
-- (its scale_* tables), before the period. A traveller is drawn by the long tail (work_pick: in proportion to their place
-- ticks, so the heaviest reads and writes the most); a write's target is drawn from a pool of rows it may write (every
-- place tick, every dated trip, a class tick with a place tick it may name, a tick asking its side), so a heavy
-- traveller is drawn as often as they hold rows. The places the curator merges are left out of every traveller pool, so
-- a traveller's write never names a place merged during the period. Writes /o/ctx.args (pgbench's -D values) and
-- /o/args.<class> (each class's -f scripts with their weights, an operation whose pool is empty left out).
\set ON_ERROR_STOP 1
\pset tuples_only on
\pset format unaligned
SET client_min_messages = warning;
SET statement_timeout = 0;

CREATE TABLE work_pick AS SELECT t.user_id, sum(t.n_place) OVER (ORDER BY t.ord)::bigint AS cum FROM scale_travellers t;
CREATE UNIQUE INDEX work_pick_cum ON work_pick (cum);
-- the curator's merges: two neighbouring places travellers tick, whole (no parts), every record accepted, no pair asked
CREATE TABLE work_c_merge AS
SELECT row_number() OVER (ORDER BY a.place_id)::int AS slot, a.place_id AS a, b.place_id AS b
  FROM scale_places a JOIN scale_places b ON b.place_id = a.place_id + 1
  JOIN places pa ON pa.id = a.place_id JOIN places pb ON pb.id = b.place_id
 WHERE a.place_id % 2 = 1 AND NOT pa.has_parts AND NOT pb.has_parts AND pa.merged_into_id IS NULL AND pb.merged_into_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM questions q WHERE q.ask = 'pair' AND (q.place_id IN (a.place_id, b.place_id) OR q.other_place_id IN (a.place_id, b.place_id)))
   AND NOT EXISTS (SELECT 1 FROM records r WHERE r.place_id IN (a.place_id, b.place_id) AND r.status <> 'accepted')
   AND a.place_id NOT IN (SELECT place_id FROM scale_sided) AND b.place_id NOT IN (SELECT place_id FROM scale_sided)
 ORDER BY a.place_id LIMIT 400;
CREATE TABLE work_merged AS SELECT a AS place_id FROM work_c_merge UNION SELECT b FROM work_c_merge;
ALTER TABLE work_merged ADD PRIMARY KEY (place_id);
-- the pairing pass opens pairs of places two apart, as perf_load_statements() opens its own, for the curator to answer
INSERT INTO questions (ask, place_id, other_place_id, basis, opener)
SELECT 'pair', a.place_id, b.place_id, 'similar', 'pass'
  FROM scale_places a JOIN scale_places b ON b.place_id = a.place_id + 2
 WHERE a.place_id % 4 = 0 AND a.place_id NOT IN (SELECT place_id FROM work_merged) AND b.place_id NOT IN (SELECT place_id FROM work_merged)
   AND NOT EXISTS (SELECT 1 FROM questions q WHERE q.ask = 'pair' AND least(q.place_id, q.other_place_id) = a.place_id AND greatest(q.place_id, q.other_place_id) = b.place_id)
 ORDER BY a.place_id LIMIT 300;
CREATE TABLE work_c_pair AS
SELECT row_number() OVER (ORDER BY q.id)::int AS slot, q.id AS question_id FROM questions q
 WHERE q.ask = 'pair' AND q.answer IS NULL AND q.closed_at IS NULL AND q.other_place_id IS NOT NULL
   AND q.place_id NOT IN (SELECT place_id FROM work_merged) AND q.other_place_id NOT IN (SELECT place_id FROM work_merged);
CREATE TABLE work_c_change AS
SELECT row_number() OVER (ORDER BY q.asked_at, q.version_id)::int AS slot, q.version_id FROM queue q
 WHERE q.ask = 'change' AND q.place_id NOT IN (SELECT place_id FROM work_merged);
CREATE SEQUENCE work_c_change_seq;
CREATE SEQUENCE work_c_pair_seq;
CREATE SEQUENCE work_c_merge_seq;
-- the travellers' pools
CREATE TABLE work_w_place AS
SELECT row_number() OVER (ORDER BY sp.rn)::int AS slot, sp.place_id FROM scale_places sp WHERE sp.place_id NOT IN (SELECT place_id FROM work_merged);
CREATE TABLE work_w_visit AS
SELECT row_number() OVER (ORDER BY v.id)::int AS slot, v.user_id, v.id AS visit_id
  FROM visits v JOIN scale_places sp ON sp.place_id = v.place_id WHERE v.place_id NOT IN (SELECT place_id FROM work_merged);
CREATE TABLE work_w_trip AS
SELECT row_number() OVER (ORDER BY t.id)::int AS slot, t.id AS trip_id
  FROM visit_trips t JOIN visits v ON v.id = t.visit_id JOIN scale_places sp ON sp.place_id = v.place_id
 WHERE t.trip_date IS NOT NULL AND v.place_id NOT IN (SELECT place_id FROM work_merged);
CREATE TABLE work_w_class AS
SELECT row_number() OVER (ORDER BY c.id, w.id)::int AS slot, c.user_id, c.id AS class_visit, w.id AS place_visit
  FROM visits c JOIN scale_classes sc ON sc.place_id = c.place_id
 CROSS JOIN LATERAL (SELECT v.id FROM visits v JOIN scale_places sp ON sp.place_id = v.place_id
                      WHERE v.user_id = c.user_id AND v.place_id NOT IN (SELECT place_id FROM work_merged)
                        AND NOT EXISTS (SELECT 1 FROM visit_answers a WHERE a.visit_id = c.id AND a.answer_visit_id = v.id)
                      ORDER BY md5(v.id || ':' || c.id) LIMIT 10) w;
CREATE TABLE work_w_side AS
SELECT row_number() OVER (ORDER BY v.id)::int AS slot, v.user_id, v.id AS visit_id, ss.key_id
  FROM visits v JOIN scale_sided ss ON ss.place_id = v.place_id
 WHERE ss.key_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM visit_answers a WHERE a.visit_id = v.id AND a.question = 'side');
-- onboarding: new travellers with no tick yet, one a session of period.sh's onboard process, and the log of their steps
-- (mix/onboard.sql: the server's clock in ms before the picker, the tick, the trip, the paint, the progress, and after;
-- the marks the tick's and the trip's transactions wrote)
INSERT INTO users (uuid, display_name, role) SELECT md5('onboard ' || i)::uuid, 'onboard ' || i, 'user' FROM generate_series(1, 400) i;
CREATE TABLE work_ob_users AS SELECT row_number() OVER (ORDER BY id)::int AS slot, id AS user_id FROM users WHERE display_name LIKE 'onboard %';
CREATE TABLE work_ob_log (user_id int NOT NULL, place_id int NOT NULL, picked boolean NOT NULL, tripped boolean NOT NULL,
                          t0 numeric NOT NULL, t1 numeric NOT NULL, t2 numeric NOT NULL, t3 numeric NOT NULL, t4 numeric NOT NULL, t5 numeric NOT NULL,
                          marks int NOT NULL);
-- the past-trip picker's day: a live backfill release's day where the fixture has one, else the first of 2005-06-15,
-- 2015-06-15 and thirty days ago on which CI's list holds a place (thirty days ago where none does)
CREATE TABLE work_pday AS
SELECT d.o, d.label, d.day,
       (SELECT count(*) FROM country_places('CI', current_release(int4range(d.day, d.day, '[]')), NULL, NULL, int4range(d.day, d.day, '[]'))) AS n
  FROM (SELECT 1 AS o, 'a live backfill release''s day' AS label,
               (SELECT min(r.situation_on - DATE '1970-01-01') FROM canon_releases r WHERE r.kind = 'backfill' AND r.state = 'live') AS day
        UNION ALL SELECT 2, '2005-06-15', civil_day(2005, 6, 15)
        UNION ALL SELECT 3, '2015-06-15', civil_day(2015, 6, 15)
        UNION ALL SELECT 4, 'thirty days ago', today_day() - 30) d
 WHERE d.day IS NOT NULL;
ALTER TABLE work_ob_users ADD PRIMARY KEY (slot);
ALTER TABLE work_c_merge ADD PRIMARY KEY (slot);
ALTER TABLE work_c_pair ADD PRIMARY KEY (slot);
ALTER TABLE work_c_change ADD PRIMARY KEY (slot);
ALTER TABLE work_w_place ADD PRIMARY KEY (slot);
ALTER TABLE work_w_visit ADD PRIMARY KEY (slot);
ALTER TABLE work_w_trip ADD PRIMARY KEY (slot);
ALTER TABLE work_w_class ADD PRIMARY KEY (slot);
ALTER TABLE work_w_side ADD PRIMARY KEY (slot);

-- the context every script reads (pgbench -D)
CREATE TABLE work_ctx (k text PRIMARY KEY, v text);
INSERT INTO work_ctx VALUES
 ('wsum', (SELECT max(cum) FROM work_pick)::text),
 ('nplace', (SELECT count(*) FROM work_w_place)::text),
 ('nvisit', (SELECT count(*) FROM work_w_visit)::text),
 ('ntrip', (SELECT count(*) FROM work_w_trip)::text),
 ('nclass', (SELECT count(*) FROM work_w_class)::text),
 ('nside', (SELECT count(*) FROM work_w_side)::text),
 ('nchange', (SELECT count(*) FROM work_c_change)::text),
 ('npair', (SELECT count(*) FROM work_c_pair)::text),
 ('nmerge', (SELECT count(*) FROM work_c_merge)::text),
 ('wv', (SELECT wv FROM scale_globals)::text),
 ('pm', (SELECT pm FROM scale_globals)::text),
 ('pm_top', (SELECT pm_top FROM scale_globals)::text),
 ('pm_badge', (SELECT pm_badge FROM scale_globals)::text),
 ('whole', (SELECT ctx ->> 'whole' FROM scale_ctx WHERE who = 'median')),
 ('pday', coalesce((SELECT day FROM work_pday WHERE n > 0 ORDER BY o LIMIT 1), (SELECT day FROM work_pday WHERE o = 4))::text),
 -- the picker's year, the year of that day ("Italy, 2005"), and the key of the country it is asked of (CI's, perf.sql's pm_key)
 ('pyear', extract(year FROM DATE '1970-01-01' + coalesce((SELECT day FROM work_pday WHERE n > 0 ORDER BY o LIMIT 1), (SELECT day FROM work_pday WHERE o = 4)))::int::text),
 ('pm_key', (SELECT pm_key FROM scale_globals)::text);

-- the operations, and the pgbench script number each gets within its class (the order of its -f arguments)
CREATE TABLE work_ops (ord int PRIMARY KEY, class text NOT NULL, op text NOT NULL, weight int NOT NULL, budget text NOT NULL, needs text NOT NULL, why text NOT NULL);
\copy work_ops FROM PROGRAM 'grep -v "^#" run/workload/mix.tsv | grep .'
ALTER TABLE work_ops ADD kept boolean, ADD script_no int, ADD budget_ms numeric;
UPDATE work_ops o SET kept = o.needs = '-' OR coalesce((SELECT nullif(c.v, '')::numeric FROM work_ctx c WHERE c.k = o.needs), 0) > 0;
UPDATE work_ops o SET script_no = x.n FROM (SELECT ord, row_number() OVER (PARTITION BY class ORDER BY ord) - 1 AS n FROM work_ops WHERE kept) x WHERE x.ord = o.ord;
UPDATE work_ops o SET budget_ms = CASE WHEN o.budget LIKE 'line:%' THEN (SELECT l.budget FROM scale_lines l WHERE l.id = substr(o.budget, 6)) ELSE o.budget::numeric END;
UPDATE work_ops o SET why = o.why || ' (the scaling lane''s ' || substr(o.budget, 6) || ': ' || l.budget_why || ')' FROM scale_lines l WHERE o.budget LIKE 'line:%' AND l.id = substr(o.budget, 6);

-- the lock-wait sampler (period.sh's sampler, application_name work_sampler): every 20 ms each session of the database
-- waiting on a lock, with each session holding what it waits for (pg_blocking_pids), both classes (application_name)
-- and the holder's statement, until the period's 'sampler stop' event; a wait shorter than a sample may be missed (the
-- server's log_lock_waits counts those past 10 ms)
CREATE TABLE work_lock_samples (at timestamptz NOT NULL, waiter_pid int NOT NULL, waiter text NOT NULL, waiter_since timestamptz,
                                lock text, holder_pid int, holder text, holder_query text);
CREATE PROCEDURE work_sample_locks() LANGUAGE plpgsql AS $p$
BEGIN
  LOOP
    INSERT INTO work_lock_samples
    SELECT clock_timestamp(), w.pid, coalesce(nullif(w.application_name, ''), 'other'), w.xact_start, w.wait_event_type || ' ' || w.wait_event,
           b.pid, coalesce(nullif(h.application_name, ''), 'other'), left(h.query, 160)
      FROM pg_stat_activity w CROSS JOIN LATERAL unnest(pg_blocking_pids(w.pid)) b(pid) LEFT JOIN pg_stat_activity h ON h.pid = b.pid
     WHERE w.wait_event_type = 'Lock' AND w.datname = current_database() AND w.pid <> pg_backend_pid();
    COMMIT;
    EXIT WHEN EXISTS (SELECT 1 FROM work_events WHERE name = 'sampler stop');
    PERFORM pg_sleep(0.02);
  END LOOP;
END $p$;
-- what the rare events and the re-derive record
-- each operation's own time by the server's clock (mix/*.sql: from after its pick of ids to the end of its last statement,
-- its commit included), so the session's figures are the model's and never the client's pick or its transfer
CREATE TABLE work_op_log (class text NOT NULL, op text NOT NULL, started timestamptz NOT NULL, ms numeric NOT NULL);
CREATE TABLE work_events (name text NOT NULL, t0 timestamptz NOT NULL, t1 timestamptz, info jsonb NOT NULL DEFAULT '{}');
CREATE TABLE work_batches (event text NOT NULL, batch_no int NOT NULL, ms numeric NOT NULL, returned bigint, rows_written bigint NOT NULL);
-- the traveller's tables: the scaling lane's inventory, and every table a traveller's derived state is stored in
CREATE FUNCTION work_traveller_tables() RETURNS SETOF name LANGUAGE sql STABLE AS $$
  SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
   WHERE c.relkind IN ('r', 'p') AND (c.relname IN (SELECT i.object FROM scale_inventory i WHERE i.what = 'table') OR c.relname LIKE 'traveller\_%') $$;
CREATE TABLE work_stats (label text NOT NULL, at timestamptz NOT NULL, relname name NOT NULL, ins bigint, upd bigint, del bigint, live bigint, dead bigint, bytes bigint);
-- and every table's count of statistics read (ANALYZE by a statement, by autovacuum): a statistics read drops every
-- session's plans over the table, which their next call plans again
CREATE TABLE work_analyzed (label text NOT NULL, relname name NOT NULL, manual bigint, auto bigint);
CREATE FUNCTION work_snap(label text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO work_stats SELECT label, clock_timestamp(), s.relname, s.n_tup_ins, s.n_tup_upd, s.n_tup_del, s.n_live_tup, s.n_dead_tup, pg_total_relation_size(s.relid)
    FROM pg_stat_user_tables s WHERE s.relname IN (SELECT work_traveller_tables());
  INSERT INTO work_analyzed SELECT label, s.relname, s.analyze_count, s.autoanalyze_count FROM pg_stat_user_tables s $$;
-- the background pass after a rare event: settle_traveller(NULL), a traveller a call and a transaction, until every
-- traveller marked when it starts (the event's, and those a curator's change left before it) is derived again, or it
-- returns 0: a curator's changes go on marking travellers meanwhile, which the batches take in the order they were
-- marked, so the event's background ends when its own marks are settled, and the travellers still marked then are
-- recorded; each batch's rows written to the traveller's tables read from its own transaction's counts
CREATE PROCEDURE work_rederive(ev text) LANGUAGE plpgsql AS $p$
DECLARE
  t0 timestamptz := clock_timestamp();
  upto bigint := (SELECT coalesce(max(m.id), 0) FROM traveller_marks m);
  reached bigint := (SELECT count(DISTINCT m.user_id) FROM traveller_marks m);
  b0 timestamptz;
  got bigint;
  wrote bigint;
  k int := 0;
BEGIN
  LOOP
    b0 := clock_timestamp();
    EXECUTE 'SELECT CASE WHEN settle_traveller(NULL) IS NULL THEN 0 ELSE 1 END' INTO got;
    SELECT coalesce(sum(s.n_tup_ins + s.n_tup_upd + s.n_tup_del), 0) INTO wrote
      FROM pg_stat_xact_user_tables s WHERE s.relname IN (SELECT work_traveller_tables());
    COMMIT;
    k := k + 1;
    INSERT INTO work_batches VALUES (ev, k, round((extract(epoch FROM clock_timestamp() - b0) * 1000)::numeric, 1), got, wrote);
    COMMIT;
    EXIT WHEN coalesce(got, 0) = 0 OR NOT EXISTS (SELECT 1 FROM traveller_marks m WHERE m.id <= upto);
  END LOOP;
  INSERT INTO work_events (name, t0, t1, info)
  VALUES (ev || ' re-derive', t0, clock_timestamp(),
          jsonb_build_object('batches', k, 'batch', 1, 'reached', reached,
                             'after', (SELECT count(DISTINCT m.user_id) FROM traveller_marks m)));
END $p$;
ANALYZE work_ob_users, work_pick, work_w_place, work_w_visit, work_w_trip, work_w_class, work_w_side, work_c_change, work_c_pair, work_c_merge, work_merged;

\o /o/ctx.args
SELECT string_agg(format('-D %s=%s', k, v), ' ' ORDER BY k) FROM work_ctx WHERE v IS NOT NULL;
\o /o/args.read
SELECT string_agg(format('-f run/workload/mix/%s.sql@%s', op, weight), ' ' ORDER BY ord) FROM work_ops WHERE kept AND class = 'read';
\o /o/args.write
SELECT string_agg(format('-f run/workload/mix/%s.sql@%s', op, weight), ' ' ORDER BY ord) FROM work_ops WHERE kept AND class = 'write';
\o /o/args.visitor
SELECT string_agg(format('-f run/workload/mix/%s.sql@%s', op, weight), ' ' ORDER BY ord) FROM work_ops WHERE kept AND class = 'visitor';
\o /o/args.curator
SELECT string_agg(format('-f run/workload/mix/%s.sql@%s', op, weight), ' ' ORDER BY ord) FROM work_ops WHERE kept AND class = 'curator';
\o
SELECT format('CHECK work pools: %s travellers (%s place ticks drawn by), %s places to tick, %s place ticks, %s dated trips, %s class ticks with a place to name, %s ticks asking a side; the curator: %s held changes, %s open pairs, %s pairs to merge',
  (SELECT count(*) FROM work_pick), (SELECT v FROM work_ctx WHERE k = 'wsum'), (SELECT v FROM work_ctx WHERE k = 'nplace'),
  (SELECT v FROM work_ctx WHERE k = 'nvisit'), (SELECT v FROM work_ctx WHERE k = 'ntrip'), (SELECT v FROM work_ctx WHERE k = 'nclass'),
  (SELECT v FROM work_ctx WHERE k = 'nside'), (SELECT v FROM work_ctx WHERE k = 'nchange'), (SELECT v FROM work_ctx WHERE k = 'npair'),
  (SELECT v FROM work_ctx WHERE k = 'nmerge'));
SELECT format('CHECK work past-trip picker: %s (CI''s list on each day tried: %s); onboarding: %s new travellers',
  coalesce((SELECT label || ', day ' || day FROM work_pday WHERE n > 0 ORDER BY o LIMIT 1), 'no day on which CI''s list holds a place: the picker reads thirty days ago, an empty list'),
  (SELECT string_agg(label || ' ' || n, ', ' ORDER BY o) FROM work_pday), (SELECT count(*) FROM work_ob_users));
SELECT 'CHECK work operation ' || class || ' ' || op || ': ' || CASE WHEN kept THEN 'weight ' || weight || ', budget ' || budget_ms || ' ms' ELSE 'left out, its pool (' || needs || ') is empty' END
  FROM work_ops ORDER BY ord;
