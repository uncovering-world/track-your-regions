-- run/workload/report.sql (-v aborted): the workload lane's report, read back from the period: each transaction pgbench
-- logged (its class by the process, its operation by the script number), the windows the rare events opened, the
-- server's log of lock waits, the traveller's tables' counts at each mark. Lines start WORK; the lane fails after
-- printing them when an operation's p95, times work_clock (1.7: the measuring machine's thread against the target box's,
-- targets.md § 4), passes its budget in the quiet window or in a rare event's, when a lock wait lies on a traveller's
-- path (a traveller's write waiting on the background's re-derive of that traveller is accepted, round16-notes R16-21,
-- and reported with its length), when a pgbench client was aborted, or when a re-derive passes an hour.
\set ON_ERROR_STOP 1
\pset tuples_only on
\pset format unaligned
SET client_min_messages = warning;
SET statement_timeout = 0;
\if :{?work_clock}
\else
\set work_clock 1.7
\endif
CREATE TABLE work_tx_raw (line text);
\copy work_tx_raw FROM PROGRAM 'cd /o/log && grep -H "" * || true'
-- a line: client, transaction, latency (us, from its scheduled start), script, completion (epoch s, us), schedule lag (us)
CREATE TABLE work_tx AS
SELECT split_part(r.f, '.', 1) AS class, r.x[4]::int AS script_no,
       (r.x[3]::bigint - coalesce(r.x[7], '0')::bigint) / 1000.0 AS ms, coalesce(r.x[7], '0')::bigint / 1000.0 AS lag_ms,
       to_timestamp(r.x[5]::bigint + r.x[6]::bigint / 1e6) - make_interval(secs => (r.x[3]::bigint - coalesce(r.x[7], '0')::bigint) / 1e6) AS started
  FROM (SELECT split_part(line, ':', 1) AS f, string_to_array(split_part(line, ':', 2), ' ') AS x FROM work_tx_raw) r
 WHERE r.x[3] ~ '^[0-9]+$';
-- the windows: the quiet one from the period's start (its first ten seconds left out, the clients connecting) to the run;
-- each rare event's from its start to the end of its re-derive; and the whole period
CREATE TABLE work_windows AS
SELECT 'quiet' AS w, 1 AS o, p.t0 + interval '10 seconds' AS a, r.t0 AS b, true AS held FROM work_events p, work_events r WHERE p.name = 'period' AND r.name = 'run'
UNION ALL SELECT 'run', 2, r.t0, d.t1, true FROM work_events r, work_events d WHERE r.name = 'run' AND d.name = 'run re-derive'
UNION ALL SELECT 'release', 3, r.t0, d.t1, true FROM work_events r, work_events d WHERE r.name = 'release' AND d.name = 'release re-derive'
UNION ALL SELECT 'period', 4, p.t0, p.t1, false FROM work_events p WHERE p.name = 'period';
CREATE TABLE work_lines (o int, line text, fails int NOT NULL DEFAULT 0);

SELECT format('WORK windows: %s', string_agg(format('%s %s s', w, round(extract(epoch FROM b - a)::numeric, 1)), ', ' ORDER BY o)) FROM work_windows;
-- per operation and window
INSERT INTO work_lines
SELECT 10 + o.ord * 10 + w.o,
       format('WORK %s.%s %s | p50 %s ms | p95 %s ms (x%s on the target box %s) | p99 %s ms | n %s | budget %s ms | %s%s',
              o.class, o.op, w.w, round(x.p[1]::numeric, 1), round(x.p[2]::numeric, 1), :work_clock, round(x.p[2]::numeric * :work_clock, 1), round(x.p[3]::numeric, 1), x.n, o.budget_ms,
              CASE WHEN x.p[2] * :work_clock > o.budget_ms THEN 'OVER' ELSE 'within' END, CASE WHEN x.n < 20 THEN ' (few: indicative)' ELSE '' END),
       CASE WHEN x.p[2] * :work_clock > o.budget_ms AND w.held THEN 1 ELSE 0 END
  FROM work_ops o CROSS JOIN work_windows w
  CROSS JOIN LATERAL (SELECT count(*) AS n, percentile_cont(ARRAY[0.5, 0.95, 0.99]) WITHIN GROUP (ORDER BY t.ms) AS p
                        FROM work_op_log t WHERE t.class = o.class AND t.op = o.op AND t.started >= w.a AND t.started < w.b) x
 WHERE o.kept AND x.n > 0;
-- per class and window, and the clients' own lag (a client late to its schedule is the generator's, not the database's)
INSERT INTO work_lines
SELECT 900 + c.k * 10 + w.o,
       format('WORK class %s %s | p50 %s ms | p95 %s ms | p99 %s ms | n %s (%s a second) | schedule lag p95 %s ms',
              c.class, w.w, round(x.p[1]::numeric, 1), round(x.p[2]::numeric, 1), round(x.p[3]::numeric, 1), x.n,
              round(x.n / greatest(extract(epoch FROM w.b - w.a), 1)::numeric, 1), round(x.lag::numeric, 1))
  FROM (VALUES (1, 'read'), (2, 'write'), (3, 'curator'), (4, 'visitor')) c(k, class) CROSS JOIN work_windows w
  CROSS JOIN LATERAL (SELECT count(*) AS n, percentile_cont(ARRAY[0.5, 0.95, 0.99]) WITHIN GROUP (ORDER BY t.ms) AS p,
                             percentile_cont(0.95) WITHIN GROUP (ORDER BY t.lag_ms) AS lag
                        FROM work_tx t WHERE t.class = c.class AND t.started >= w.a AND t.started < w.b) x
 WHERE x.n > 0;
INSERT INTO work_lines SELECT 999, format('WORK pgbench clients aborted: %s', :aborted), CASE WHEN :aborted > 0 THEN 1 ELSE 0 END;

-- onboarding: each step of each tick of a new traveller's first session (mix/onboard.sql), by the server's clock, per
-- window: the picker (every tenth tick), the tick with its commit, the trip dated (a sixth of the ticks), then the map
-- paint and the progress read after it
CREATE TABLE work_ob AS
SELECT s.k, s.step, to_timestamp(l.t0 / 1000) AS started, s.ms
  FROM work_ob_log l
 CROSS JOIN LATERAL (VALUES (1, 'picker', CASE WHEN l.picked THEN l.t1 - l.t0 END), (2, 'tick', l.t2 - l.t1),
                            (3, 'trip', CASE WHEN l.tripped THEN l.t3 - l.t2 END), (4, 'paint', l.t4 - l.t3), (5, 'progress', l.t5 - l.t4)) s(k, step, ms)
 WHERE s.ms IS NOT NULL;
INSERT INTO work_lines
SELECT 600 + b.k * 10 + w.o,
       format('WORK onboard.%s %s | p50 %s ms | p95 %s ms (x%s on the target box %s) | p99 %s ms | n %s | budget %s ms | %s%s',
              b.step, w.w, round(x.p[1]::numeric, 1), round(x.p[2]::numeric, 1), :work_clock, round(x.p[2]::numeric * :work_clock, 1), round(x.p[3]::numeric, 1), x.n, b.budget,
              CASE WHEN x.p[2] * :work_clock > b.budget THEN 'OVER' ELSE 'within' END, CASE WHEN x.n < 20 THEN ' (few: indicative)' ELSE '' END),
       CASE WHEN x.p[2] * :work_clock > b.budget AND w.held THEN 1 ELSE 0 END
  FROM (VALUES (1, 'picker', 300), (2, 'tick', 50), (3, 'trip', 50), (4, 'paint', 100), (5, 'progress', 100)) b(k, step, budget)
 CROSS JOIN work_windows w
 CROSS JOIN LATERAL (SELECT count(*) AS n, percentile_cont(ARRAY[0.5, 0.95, 0.99]) WITHIN GROUP (ORDER BY o.ms) AS p
                       FROM work_ob o WHERE o.k = b.k AND o.started >= w.a AND o.started < w.b) x
 WHERE x.n > 0;
INSERT INTO work_lines
SELECT 690, format('WORK onboard sessions: %s new travellers, ticks a traveller median %s, max %s (%s place ticks held in all), dated trips a traveller median %s, a session %s s at %s ticks a minute (median)',
                   count(*), percentile_disc(0.5) WITHIN GROUP (ORDER BY s.n), max(s.n), (SELECT count(*) FROM visits v JOIN work_ob_users u ON u.user_id = v.user_id),
                   percentile_disc(0.5) WITHIN GROUP (ORDER BY s.trips), round(percentile_cont(0.5) WITHIN GROUP (ORDER BY s.secs)::numeric, 1),
                   round(percentile_cont(0.5) WITHIN GROUP (ORDER BY s.n * 60 / greatest(s.secs, 1))::numeric, 1)), 0
  FROM (SELECT l.user_id, count(*) AS n, count(*) FILTER (WHERE l.tripped) AS trips, (max(l.t5) - min(l.t0)) / 1000 AS secs FROM work_ob_log l GROUP BY l.user_id) s
HAVING count(*) > 0;
-- the tick beside the admin's worker: a tick that started while a worker's step ran (work_admin_log) against one that
-- started while the worker was idle, the whole period
INSERT INTO work_lines
SELECT 692 + CASE WHEN x.busy THEN 0 ELSE 1 END,
       format('WORK onboard.tick with the worker %s | p50 %s ms | p95 %s ms (x%s on the target box %s) | n %s', CASE WHEN x.busy THEN 'running' ELSE 'idle' END,
              round(x.p[1]::numeric, 1), round(x.p[2]::numeric, 1), :work_clock, round(x.p[2]::numeric * :work_clock, 1), x.n), 0
  FROM (SELECT s.busy, count(*) AS n, percentile_cont(ARRAY[0.5, 0.95]) WITHIN GROUP (ORDER BY s.ms) AS p
          FROM (SELECT l.t2 - l.t1 AS ms,
                       EXISTS (SELECT 1 FROM work_admin_log a WHERE a.step LIKE 'worker:%' AND a.stmt_ms IS NOT NULL
                                  AND to_timestamp(l.t1 / 1000) BETWEEN a.t0 AND a.t0 + a.stmt_ms * interval '1 ms') AS busy
                  FROM work_ob_log l) s GROUP BY s.busy) x;
-- the statistics read again in the period, by table (ANALYZE by a statement, by autovacuum), the most first: each read
-- drops the plans of every session over the table
INSERT INTO work_lines
SELECT 694, 'WORK statistics read in the period: ' || coalesce(string_agg(format('%s %s (auto %s)', x.relname, x.manual + x.auto, x.auto), ', ' ORDER BY x.manual + x.auto DESC, x.relname), 'none'), 0
  FROM (SELECT s.relname, s.analyze_count - a.manual AS manual, s.autoanalyze_count - a.auto AS auto
          FROM pg_stat_user_tables s JOIN work_analyzed a ON a.relname = s.relname AND a.label = 'period start'
         WHERE s.analyze_count - a.manual + s.autoanalyze_count - a.auto > 0
         ORDER BY s.analyze_count - a.manual + s.autoanalyze_count - a.auto DESC LIMIT 20) x;
-- the burst marks no other traveller: the marks the onboarding ticks' and trips' own transactions wrote (mix/onboard.sql)
INSERT INTO work_lines
SELECT 691, format('WORK onboard marks of other travellers: %s marks written by %s onboarding ticks and their trips', coalesce(sum(l.marks), 0), count(*)),
       CASE WHEN coalesce(sum(l.marks), 0) > 0 THEN 1 ELSE 0 END
  FROM work_ob_log l;

-- the lock waits the server logged past 10 ms, in the period: the waiter's class (its application_name), the holders'
CREATE TABLE work_log AS
SELECT x.n, m[1]::timestamptz AS at, m[2]::int AS pid, m[3] AS app, m[4] AS lvl, m[5] AS msg
  FROM regexp_split_to_table(coalesce(pg_read_file(pg_current_logfile()), ''), E'\n') WITH ORDINALITY x(l, n)
 CROSS JOIN LATERAL regexp_match(x.l, '^(\S+ \S+ \S+) \[(\d+)\] (\S*) ?(LOG|DETAIL|STATEMENT|ERROR|WARNING|FATAL|HINT|CONTEXT):\s+(.*)$') m
 WHERE m IS NOT NULL;
CREATE TABLE work_apps AS
SELECT pid, max(coalesce(nullif(nullif(app, ''), '[unknown]'), (regexp_match(msg, 'application_name=(\S+)'))[1])) AS app FROM work_log GROUP BY pid;
CREATE TABLE work_waits AS
SELECT w.at, w.pid, coalesce(a.app, 'other') AS waiter, (regexp_match(w.msg, 'still waiting for (.+) after'))[1] AS lock,
       (regexp_match(w.msg, 'after ([0-9.]+) ms'))[1]::numeric AS ms,
       coalesce((SELECT string_agg(DISTINCT coalesce(ha.app, 'other'), ',') FROM unnest(string_to_array((regexp_match(d.msg, 'holding the lock: ([0-9, ]+)\.'))[1], ', ')) h(p)
                  LEFT JOIN work_apps ha ON ha.pid = h.p::int), 'holders the log does not name') AS holders
  FROM work_log w LEFT JOIN work_apps a ON a.pid = w.pid
  LEFT JOIN work_log d ON d.n = w.n + 1 AND d.pid = w.pid AND d.lvl = 'DETAIL'
 WHERE w.lvl = 'LOG' AND w.msg LIKE 'process % still waiting for %' AND w.at >= (SELECT t0 FROM work_events WHERE name = 'period');
CREATE TABLE work_acquired AS
SELECT coalesce(a.app, 'other') AS waiter, (regexp_match(l.msg, 'after ([0-9.]+) ms'))[1]::numeric AS ms
  FROM work_log l LEFT JOIN work_apps a ON a.pid = l.pid
 WHERE l.lvl = 'LOG' AND l.msg LIKE 'process % acquired % after %' AND l.at >= (SELECT t0 FROM work_events WHERE name = 'period');
INSERT INTO work_lines
SELECT 1000, CASE WHEN (SELECT count(*) FROM work_log) = 0 THEN 'WORK lock waits: NOT READ (no server log file: the container runs without logging_collector)'
                  ELSE format('WORK lock waits past 10 ms in the period: %s (%s on a traveller''s path); deadlocks %s', (SELECT count(*) FROM work_waits),
                              (SELECT count(*) FROM work_waits WHERE waiter IN ('work_read', 'work_write', 'work_onboard', 'work_visitor')),
                              (SELECT count(*) FROM work_log WHERE msg LIKE 'deadlock detected%' AND at >= (SELECT t0 FROM work_events WHERE name = 'period'))) END,
       CASE WHEN (SELECT count(*) FROM work_log) = 0 THEN 1 ELSE 0 END;
INSERT INTO work_lines
SELECT 1001, format('WORK lock wait %s waiting on %s | %s waits | longest logged wait %s ms, waited in all at most %s ms | on %s | %s',
                    w.waiter, w.holders, count(*), max(w.ms), (SELECT max(q.ms) FROM work_acquired q WHERE q.waiter = w.waiter),
                    string_agg(DISTINCT w.lock, '; '), CASE WHEN w.waiter IN ('work_read', 'work_write', 'work_onboard', 'work_visitor') THEN 'a traveller''s path (the sampled pairs name the holder)' ELSE 'not a traveller''s' END),
       0
  FROM work_waits w GROUP BY w.waiter, w.holders;
-- the sampler's waits, each wait one episode (a waiter's transaction on one holder), by the class pair: a traveller's
-- write waiting on the background's re-derive (one traveller a transaction, so theirs) is accepted (round16-notes
-- R16-21) and reported with its length; any other wait of a traveller's read or write on another class (a run, a
-- release, a curator) fails; two sessions of one traveller class are other travellers (each write client writes its
-- own), so that fails too, named apart
CREATE TABLE work_episodes AS
SELECT s.waiter, s.holder, s.waiter_pid, s.waiter_since, s.holder_pid, min(s.at) AS a, max(s.at) AS b, string_agg(DISTINCT s.lock, '; ') AS locks,
       (array_agg(s.holder_query ORDER BY s.at))[1] AS holder_query
  FROM work_lock_samples s WHERE s.at >= (SELECT t0 FROM work_events WHERE name = 'period')
 GROUP BY s.waiter, s.holder, s.waiter_pid, s.waiter_since, s.holder_pid;
INSERT INTO work_lines
SELECT 1002, format('WORK lock waits sampled every 20 ms in the period: %s (%s of a traveller''s read or write)', count(*),
                    count(*) FILTER (WHERE e.waiter IN ('work_read', 'work_write', 'work_onboard', 'work_visitor'))), 0
  FROM work_episodes e;
INSERT INTO work_lines
SELECT 1003, format('WORK lock wait pair %s on %s | %s waits | longest at least %s ms (sampled) | on %s | the holder: %s | %s',
                    e.waiter, e.holder, count(*), round(max(extract(epoch FROM e.b - e.a) * 1000)::numeric) + 20, string_agg(DISTINCT e.locks, '; '),
                    left((array_agg(e.holder_query ORDER BY e.b - e.a DESC))[1], 120),
                    CASE WHEN e.waiter NOT IN ('work_read', 'work_write', 'work_onboard', 'work_visitor') THEN 'not a traveller''s'
                         WHEN e.holder = 'work_rederive' AND e.waiter IN ('work_write', 'work_onboard') THEN 'accepted: a traveller''s write waiting on their own re-derive'
                         WHEN e.holder = e.waiter THEN 'FAIL: two travellers of one class'
                         ELSE 'FAIL: on a traveller''s path' END),
       CASE WHEN e.waiter IN ('work_read', 'work_write', 'work_onboard', 'work_visitor')
             AND NOT (e.holder = 'work_rederive' AND e.waiter IN ('work_write', 'work_onboard')) THEN 1 ELSE 0 END
  FROM work_episodes e GROUP BY e.waiter, e.holder;

-- the rare events: wall time, batches, the longest, the rows of the traveller's tables written in the window (and the
-- traffic's own share at the quiet window's rate), the re-derive's batches and rows
CREATE FUNCTION work_rows(a text, b text) RETURNS TABLE (ins bigint, upd bigint, del bigint) LANGUAGE sql AS $$
  SELECT sum(y.ins - x.ins), sum(y.upd - x.upd), sum(y.del - x.del)
    FROM work_stats x JOIN work_stats y ON y.relname = x.relname AND y.label = b WHERE x.label = a $$;
CREATE FUNCTION work_span(a text, b text) RETURNS numeric LANGUAGE sql AS $$
  SELECT extract(epoch FROM (SELECT max(at) FROM work_stats WHERE label = b) - (SELECT max(at) FROM work_stats WHERE label = a))::numeric $$;
INSERT INTO work_lines
SELECT 1100 + e.k,
       format('WORK event %s | wall %s ms from its start to its re-derive''s end (the event %s ms, its re-derive %s) | %s | traveller''s tables written in the window: +%s ~%s -%s rows (the traffic alone, at the quiet rate: about %s) | re-derive: %s',
              e.ev, round(extract(epoch FROM d.t1 - r.t0)::numeric * 1000, 1), round(extract(epoch FROM r.t1 - r.t0)::numeric * 1000, 1),
              round(extract(epoch FROM d.t1 - d.t0)::numeric * 1000, 1),
              CASE e.ev WHEN 'run' THEN format('%s places in %s batches, the longest %s ms (statements, commit with its settle, the driver''s ANALYZE)',
                                               r.info ->> 'places', r.info ->> 'batches',
                                               (SELECT max((regexp_match(l, 'statements ([0-9.]+) ms'))[1]::numeric + (regexp_match(l, 'settle\) ([0-9.]+) ms'))[1]::numeric
                                                           + (regexp_match(l, 'ANALYZE ([0-9.]+) ms'))[1]::numeric)
                                                  FROM jsonb_array_elements_text(r.info -> 'lines') l WHERE l LIKE 'LOAD places %'))
                        ELSE format('staged %s ms, derived %s ms, drawn %s ms, ANALYZE %s ms, published %s ms (its commit %s ms)', r.info ->> 'stage ms', r.info ->> 'derive ms',
                                    r.info ->> 'shapes ms', r.info ->> 'analyze ms', r.info ->> 'publish statements ms', r.info ->> 'publish commit ms') END,
              rw.ins, rw.upd, rw.del,
              round(coalesce(q.ins + q.upd + q.del, 0) / greatest(work_span('period start', 'run start'), 1) * work_span(e.ev || ' start', e.ev || ' re-derive end')),
              CASE WHEN d.info ? 'absent' THEN 'no re-derive step in this model'
                   ELSE format('%s batches of %s, the longest %s ms, %s rows written; travellers marked at its start %s, still marked at its end by the changes made meanwhile %s',
                               d.info ->> 'batches', d.info ->> 'batch',
                               (SELECT max(b.ms) FROM work_batches b WHERE b.event = e.ev), (SELECT sum(b.rows_written) FROM work_batches b WHERE b.event = e.ev),
                               d.info ->> 'reached', d.info ->> 'after') END),
       0
  FROM (VALUES (1, 'run'), (2, 'release')) e(k, ev)
  JOIN work_events r ON r.name = e.ev JOIN work_events d ON d.name = e.ev || ' re-derive'
  CROSS JOIN LATERAL work_rows(e.ev || ' start', e.ev || ' re-derive end') rw
  CROSS JOIN LATERAL work_rows('period start', 'run start') q;
INSERT INTO work_lines
SELECT 1110 + e.k,
       format('WORK background after the %s | %s | reported (round16-notes R16-21: minutes at 1,000 travellers; an hour flags it) | %s', e.ev,
              CASE WHEN d.info ? 'absent' THEN 'no re-derive step in this model' ELSE round(extract(epoch FROM d.t1 - d.t0)::numeric * 1000, 1) || ' ms' END,
              CASE WHEN d.info ? 'absent' THEN 'not measured' WHEN d.t1 - d.t0 > interval '1 hour' THEN 'OVER' ELSE 'within' END),
       CASE WHEN NOT d.info ? 'absent' AND d.t1 - d.t0 > interval '1 hour' THEN 1 ELSE 0 END
  FROM (VALUES (1, 'run'), (2, 'release')) e(k, ev) JOIN work_events d ON d.name = e.ev || ' re-derive';
-- the traveller's tables after the release's re-derive, before and after a VACUUM of them
INSERT INTO work_lines
SELECT 1200 + row_number() OVER (ORDER BY b.relname),
       format('WORK table %s after the release''s re-derive | live %s, dead %s, %s MB | after VACUUM: dead %s, %s MB',
              b.relname, b.live, b.dead, round(b.bytes / 1048576.0, 1), v.dead, round(v.bytes / 1048576.0, 1)), 0
  FROM work_stats b JOIN work_stats v ON v.relname = b.relname AND v.label = 'after VACUUM' WHERE b.label = 'before VACUUM';

-- the admin's session (targets.md § 6): each step's p95, times work_clock, against its budget (a simple save, a rename,
-- 300 ms, a structural save 1 s, an open
-- 2 s, a view's publishing 2 s: a step over fails), the import and the worker's jobs stated; the release's act against
-- its 2 s; and the admin's waits on its own worker, of which there may be none
INSERT INTO work_lines
SELECT 1300 + row_number() OVER (ORDER BY s.step),
       format('WORK admin %s | n %s | p50 %s ms | p95 %s ms (x%s on the target box %s) | max %s ms%s | %s',
              s.step, s.n, s.p50, s.p95, :work_clock, round(s.p95 * :work_clock, 1), s.mx, coalesce(' | its commit p95 ' || s.cp95 || ' ms', ''),
              CASE WHEN s.budget IS NULL THEN 'stated' WHEN s.p95 * :work_clock > s.budget THEN 'OVER its budget of ' || s.budget || ' ms'
                   ELSE 'within its budget of ' || s.budget || ' ms' END),
       CASE WHEN s.budget IS NOT NULL AND s.p95 * :work_clock > s.budget THEN 1 ELSE 0 END
  FROM (SELECT l.step, count(*) AS n,
               round(percentile_cont(0.5) WITHIN GROUP (ORDER BY l.stmt_ms + coalesce(l.commit_ms, 0))::numeric, 1) AS p50,
               round(percentile_cont(0.95) WITHIN GROUP (ORDER BY l.stmt_ms + coalesce(l.commit_ms, 0))::numeric, 1) AS p95,
               round(max(l.stmt_ms + coalesce(l.commit_ms, 0)), 1) AS mx,
               round(percentile_cont(0.95) WITHIN GROUP (ORDER BY l.commit_ms)::numeric, 1) AS cp95,
               CASE WHEN l.step LIKE 'save:%' OR l.step LIKE 'open:%' THEN CASE WHEN l.step LIKE 'save: rename%' THEN 300 WHEN l.step LIKE 'save:%' THEN 1000 ELSE 2000 END
                    WHEN l.step = 'publish a view' THEN 2000 END AS budget
          FROM work_admin_log l WHERE l.note IS NULL OR l.note NOT LIKE 'error:%' GROUP BY l.step) s;
INSERT INTO work_lines
SELECT 1390, format('WORK admin errors: %s (%s)', count(*), coalesce(string_agg(DISTINCT left(note, 160), '; '), 'none')), CASE WHEN count(*) > 0 THEN 1 ELSE 0 END
  FROM work_admin_log WHERE note LIKE 'error:%';
INSERT INTO work_lines
SELECT 1391, format('WORK admin waits on its own worker (sampled every 20 ms): %s, the longest at least %s ms', count(*),
                    coalesce(round(max(extract(epoch FROM e.b - e.a) * 1000)::numeric) + 20, 0)),
       CASE WHEN count(*) > 0 THEN 1 ELSE 0 END
  FROM work_episodes e WHERE e.waiter = 'work_admin' AND e.holder = 'work_admin_bg';
INSERT INTO work_lines
SELECT 1392, format('WORK admin publish a release | the act %s ms (statements %s, its commit %s; x%s on the target box %s) | budget 2000 ms | %s | its computations before it: staged %s ms, derived %s ms, drawn %s ms; after it, the travellers'' re-derive in the background',
                    a.ms, r.info ->> 'publish statements ms', r.info ->> 'publish commit ms', :work_clock, round(a.ms * :work_clock, 1),
                    CASE WHEN a.ms * :work_clock > 2000 THEN 'OVER' ELSE 'within' END, r.info ->> 'stage ms', r.info ->> 'derive ms', r.info ->> 'shapes ms'),
       CASE WHEN a.ms * :work_clock > 2000 THEN 1 ELSE 0 END
  FROM work_events r CROSS JOIN LATERAL (SELECT (r.info ->> 'publish statements ms')::numeric + (r.info ->> 'publish commit ms')::numeric AS ms) a
 WHERE r.name = 'release';
INSERT INTO work_lines
SELECT 1393, format('WORK admin opens drew: %s opens, the least %s bytes, the most %s (an open that drew nothing read no tile of the view)',
                    count(*), coalesce(min(n), 0), coalesce(max(n), 0)),
       CASE WHEN count(*) = 0 OR min(n) = 0 THEN 1 ELSE 0 END
  FROM work_admin_log WHERE step LIKE 'open:%';
SELECT line FROM work_lines ORDER BY o, line;
SELECT perf_holds(format('WORK verdict: %s failing of %s lines (a p95 over its budget in the quiet window or a rare event''s, a lock wait on a traveller''s path, an aborted client, a re-derive over an hour)',
                         sum(fails), count(*)), sum(fails)) FROM work_lines;
