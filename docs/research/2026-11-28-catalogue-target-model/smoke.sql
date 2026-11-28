-- smoke.sql: the model's executable specification, run against a fresh database once model.sql is loaded. Each case
-- prints a row PASS <case> <what it holds>, or FAIL <case> <what it holds> with what it got and what it expected; the
-- run ends with the row SMOKE END.
--
-- The verdict: the smoke passes when both loads exit 0, no row says FAIL, no ERROR is printed, the run reaches SMOKE
-- END, and every case label written in this file or in a file it includes (smoke/NN-<domain>.sql) printed a PASS. A
-- label is <domain>-<nnn>, a stable id: a case keeps its label wherever it moves, and a new case takes the next free
-- number of its domain; the text after the label states the invariant the case holds.
--
-- The layout: the settings, the test-only helpers (a writer does the same in TypeScript), then one file per domain of
-- the model, in model.sql's section order where execution allows. The base layer (smoke/01-base.sql) runs first. The
-- files before smoke/14-regions-first-release.sql run under the provider's mirror, the provisional release the base
-- layer publishes (ADR-0225 d33); smoke/14-regions-first-release.sql publishes the canon's first release, which
-- withdraws the mirror, and the files after it run under the canon's releases. A domain whose cases run on both sides
-- of the first release has a file on each. A file's header names what it reads from the files before it (the helpers
-- and the \gset variables they leave, and the rows its cases find there): a file that reads nothing runs alone after
-- the base layer, with this driver's helper block and smoke/01-base.sql before it, in a database that holds the model;
-- this driver, with its \ir lines below, is the one way to run the whole suite. smoke/fixtures holds the fixture
-- exports the maps' cases read (the export's own format, only the rows the cases need) and the files that write a map
-- from an export's files.
--
-- Which files run alone after the base layer (checked by loading the model into a database of its own and running
-- smoke/01-base.sql and the file, run/run-alone.sh): 02, 03, 04, 05, 11, 13, 15, 16, 17, 18 and 19 (its files
-- together: run-alone.sh takes the files of one run as a list joined by commas). Every other file reads what an
-- earlier file's cases build, and each such fixture stays in the file whose cases pass it through the states they
-- assert (a name settled at its commit, an arrival waiting and then accepted, a view drawn and published, a release
-- made live), because a copy in the base layer would hold the end state and none of those cases. What each one reads:
--   06  the places and views smoke/02-time.sql, smoke/04-regions.sql and smoke/05-registers.sql build, and the time
--       file's registry of its places (q_places)
--   07  the same, and the places of smoke/06-entities-*.sql
--   08  the time file's Rome churches and the arrivals answered there, and the places of 06 and 07
--   09  Liverpool and the six visits of the time file, and the places of 06, 07 and 08
--   10  the time file's travellers and registry, and two buildings of 06
--   12  the parts and views of 04 and the places of 10
--   14  the time file's visit helper, a reef of 04 and a visit of 09
--   20  the claims the earlier commits left, and the statistics and plans they kept (statements-318, statements-319,
--       statements-802): state, which no fixture gives
--   21  the helpers and counts of 14, taken before and after its cases
--   22 to 26  the canon's releases and views, with the helpers and variables 14, 09, 10 and 22 leave
-- The runners are in run/: smoke.sh runs the whole suite on the target image (run-smoke-remote.sh is its remote half),
-- run-alone.sh runs files alone after the base layer, run-driver.sh a psql driver of one's own, and counts.sql,
-- run-counts-remote.sh, run-perf-remote.sh, run-relprobe-remote.sh and sql-gate/ are the measurements and the SQL
-- complexity gate; each takes the model's folder as its argument.

\set ON_ERROR_STOP 1
\pset tuples_only on
\pset format unaligned
SET client_min_messages = notice;
-- settle's calls are counted by the function statistics (calls()), so the model keeps no counter of its own
SET track_functions = 'pl';
-- the suite's today (today_day()): every case reads the calendar through it, so the suite answers the same on any date
-- it runs. A write's timestamp is the clock's; a case whose timestamp a rule reads as a day (a record missing since)
-- writes the suite's day instead (t_now())
\if :{?today}
\else
\set today 2026-11-23
\endif
-- the suite logs in as tyr_suite (suite-login.sql, which every runner applies after the model): no superuser, holding
-- tyr_clock without inheriting it, the one kind of login whose sessions may state a day; its sessions take a
-- superuser role by default for the fixtures' writes, which leaves the login, and so the day, as it is
SELECT set_config('tyr.today', :'today', false) IS NOT NULL AS today_pinned \gset
-- the suite's year: a case that states a date still to come states it from this year (the year after, four on)
SELECT extract(year FROM :'today'::date)::int AS this_year \gset
-- owners.json, read whole: the triggers the model declares (allowed_triggers, each with its table, function and kind),
-- its entry points and the functions kept under a forced plan mode, which the catalogue cases near the end hold the
-- loaded schema to; trigger_count is the number of triggers it allows
\set owners `cat owners.json`
SELECT jsonb_array_length(:'owners'::jsonb -> 'allowed_triggers') AS trigger_count \gset
-- the size of the cost case (3,000; a quicker run passes -v bulk_n=300)
\if :{?bulk_n}
\else
\set bulk_n 3000
\endif

-- ---------------------------------------------------------------- helpers (test-only, a writer does the same in TypeScript)
-- the model executes its own functions by its grants alone (no PUBLIC); the run's helpers are executed by every role a
-- case takes, a plain role's session included
ALTER DEFAULT PRIVILEGES GRANT EXECUTE ON FUNCTIONS TO PUBLIC;
-- every case reports: a failed check is a FAIL row, never a raised error, so one red case hides no later one; the
-- runner reads the rows (a FAIL row, an ERROR, or a case of the file that printed no PASS is red)
CREATE OR REPLACE FUNCTION expect(label text, got text, want text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  IF got IS DISTINCT FROM want THEN
    RETURN format('FAIL %s: got %s, want %s', label, coalesce(got, '<NULL>'), coalesce(want, '<NULL>'));
  END IF;
  RETURN 'PASS ' || label;
END $$;
-- runs stmt in a subtransaction and expects it to fail with the SQLSTATE given; a statement that does not fail is
-- undone (the sentinel error rolls its subtransaction back) and reported
CREATE OR REPLACE FUNCTION expect_error(label text, stmt text, state text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE stmt;
    RAISE EXCEPTION USING ERRCODE = 'TYR00', MESSAGE = 'no error';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = state THEN RETURN 'PASS ' || label || ' (' || SQLERRM || ')'; END IF;
    IF SQLSTATE = 'TYR00' THEN RETURN format('FAIL %s: no error', label); END IF;
    RETURN format('FAIL %s: %s (%s), want %s', label, SQLERRM, SQLSTATE, state);
  END;
END $$;
CREATE OR REPLACE FUNCTION d(t text) RETURNS int LANGUAGE sql IMMUTABLE AS $$ SELECT edtf_day(t, true) $$;
-- noon UTC of the suite's day, offset by days: the timestamp a case writes where a rule reads it as a day
CREATE OR REPLACE FUNCTION t_now(days int DEFAULT 0) RETURNS timestamptz LANGUAGE sql STABLE AS $$
  SELECT ((DATE '1970-01-01' + today_day() + days) + time '12:00') AT TIME ZONE 'UTC'
$$;
-- the endpoint's grouping of a list's rows (region_place_kinds(), canon_listing_kinds()): a place once a cause, with the
-- kinds it is offered in, lowest first, as the by-region page reads it
CREATE OR REPLACE FUNCTION t_region_places(view_region int, on_days int4range DEFAULT NULL)
RETURNS TABLE (place_id int, how text, kinds int[]) LANGUAGE sql STABLE AS $$
  SELECT k.place_id, k.how, array_agg(k.kind_id ORDER BY k.kind_id) FROM region_place_kinds(view_region, on_days) k GROUP BY k.place_id, k.how $$;
CREATE OR REPLACE FUNCTION t_canon_listing(regions int[], rel smallint DEFAULT NULL, on_days int4range DEFAULT NULL)
RETURNS TABLE (region_id int, place_id int, how text, kinds int[]) LANGUAGE sql STABLE AS $$
  SELECT k.region_id, k.place_id, k.how, array_agg(k.kind_id ORDER BY k.kind_id)
    FROM canon_listing_kinds(regions, rel, on_days) k GROUP BY k.region_id, k.place_id, k.how $$;
-- the application's choice of a reader's point of view (#771) as the SQL it sends (readerPov, the model holds none):
-- the user's own setting, else the view the client suggests, where either is one the reader may pick today
-- (pickable_povs()), else the canon's neutral one
CREATE OR REPLACE FUNCTION t_reader_pov(p_user int, p_suggested text DEFAULT NULL) RETURNS smallint LANGUAGE sql STABLE AS $$
  SELECT coalesce((SELECT k.pov_id FROM users u JOIN pickable_povs() k ON k.pov_id = u.point_of_view_id WHERE u.id = p_user),
                  (SELECT k.pov_id FROM pickable_povs() k WHERE k.key = p_suggested),
                  neutral_pov()) $$;
-- the opener's arm for a mark that closes: the questions the mark names, closed with the run that read them
CREATE OR REPLACE FUNCTION t_open_closing(d questions_due) RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  k int;
BEGIN
  UPDATE questions q SET closed_at = now(), closed_run_id = d.run_id
   WHERE q.closed_at IS NULL AND q.ask = d.ask
     AND q.map_value_id IS NOT DISTINCT FROM d.map_value_id AND q.map_node_term_id IS NOT DISTINCT FROM d.map_node_term_id
     AND (d.ask NOT IN ('missing', 'admission') OR q.record_id = d.record_id AND (d.ask = 'missing' OR q.version_id = d.version_id));
  GET DIAGNOSTICS k = ROW_COUNT;
  RETURN k;
END $$;
-- the opener's arm for a release's member
CREATE OR REPLACE FUNCTION t_open_member(d questions_due) RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  k int;
BEGIN
  INSERT INTO questions (ask, region_member_id, canon_region_id, opener) VALUES ('member', d.region_member_id, d.canon_region_id, 'release')
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS k = ROW_COUNT;
  RETURN k;
END $$;
-- the opener's arm for a map's ask
CREATE OR REPLACE FUNCTION t_open_map(d questions_due) RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  k int;
BEGIN
  INSERT INTO questions (ask, map_value_id, map_node_term_id, opener) VALUES (d.ask, d.map_value_id, d.map_node_term_id, 'pass')
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS k = ROW_COUNT;
  RETURN k;
END $$;
-- the opener's arm for a settle's admission
CREATE OR REPLACE FUNCTION t_open_admission(d questions_due) RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  k int;
BEGIN
  INSERT INTO questions (ask, place_id, record_id, version_id, opener, opened_run_id)
  SELECT 'admission', d.place_id, d.record_id, d.version_id, CASE WHEN d.run_id IS NULL THEN 'pass' ELSE 'run' END, d.run_id
   WHERE NOT EXISTS (SELECT 1 FROM questions q WHERE q.version_id = d.version_id AND q.ask = 'admission')
     AND EXISTS (SELECT 1 FROM claim_versions v WHERE v.id = d.version_id AND v.retracted_at IS NULL)
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS k = ROW_COUNT;
  RETURN k;
END $$;
-- the opener's arm for a pair of two sources' outlines (backend/src/services/questions/dueOpener.ts): the measure's
-- writer records the pair as outline_pairs() states it and answers its agreement, asked or not, and the arm asks the
-- pair where the two agree less than the opener's line; a pair the reader no longer states answers nothing
CREATE OR REPLACE FUNCTION t_open_outline(d questions_due) RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  measured double precision := record_outline_measure(d.place_id, d.version_id, d.other_version_id);
  k int;
BEGIN
  IF measured IS NULL OR measured >= 0.8 THEN
    RETURN 0;
  END IF;
  INSERT INTO questions (ask, place_id, version_id, other_version_id, opener)
  VALUES ('outline', d.place_id, d.version_id, d.other_version_id, 'pass')
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS k = ROW_COUNT;
  RETURN k;
END $$;
-- the application's opener, backend/src/services/questions/dueOpener.ts, as the SQL it sends (the model holds none): it
-- takes the due marks (take_due_questions()) and opens or closes the questions they name in the caller's transaction,
-- a release's member, a map's ask and a settle's admission as marked, its moot closings with the run that read them,
-- and a pair of two sources' outlines as outline_pairs() reads it, while it is one: it has record_outline_measure()
-- record the pair's measure (outline_agreements), asked or not, and asks it where the two agree less than its line, 0.8 of the land
-- either holds: a redrawing of one object keeps four fifths of it, while a precinct or a protected area holds its
-- monument several times over
CREATE OR REPLACE FUNCTION t_open_due(p_ask text DEFAULT NULL) RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  d questions_due;
  n int := 0;
BEGIN
  FOR d IN SELECT * FROM take_due_questions(p_ask, 100000) ORDER BY id LOOP
    n := n + CASE WHEN d.closes THEN t_open_closing(d)
                  WHEN d.ask = 'member' THEN t_open_member(d)
                  WHEN d.ask IN ('map_reason', 'map_flag') THEN t_open_map(d)
                  WHEN d.ask = 'admission' THEN t_open_admission(d)
                  ELSE t_open_outline(d) END;
  END LOOP;
  RETURN n;
END $$;
-- the kind's memberships that are admitted or waiting, each with the three signals of its place (an eligible version's, or
-- a waiting arrival's proposed one) and whether it is a candidate of its type today
CREATE OR REPLACE FUNCTION t_fame_signals(kind integer)
RETURNS TABLE (place_id int, kind_id smallint, type text, state text, readers real, guide real, editions real, cand boolean)
LANGUAGE sql STABLE AS $$
    SELECT m.place_id, m.kind_id, coalesce(m.type, '')::text, m.state::text, e.readers, e.guide, e.editions,
           m.state = 'admitted' AND m.offered_days @> today_day() AND p.location IS NOT NULL
      FROM memberships m JOIN places p ON p.id = m.place_id
      LEFT JOIN (SELECT ev.place_id,
                        max(ev.value_num) FILTER (WHERE ev.field = 'readers')::real AS readers,
                        max(ev.value_num) FILTER (WHERE ev.field = 'guide_editions')::real AS guide,
                        max(ev.value_num) FILTER (WHERE ev.field = 'editions')::real AS editions
                   FROM (SELECT ev.place_id, ev.field, ev.value_num FROM eligible_versions ev
                          WHERE ev.field IN ('readers', 'guide_editions', 'editions')
                            AND ev.place_id IN (SELECT mm.place_id FROM memberships mm WHERE mm.kind_id = t_fame_signals.kind AND mm.state = 'admitted')
                         UNION ALL
                         SELECT r.place_id, c.field, v.value_num
                           FROM memberships mm JOIN records r ON r.place_id = mm.place_id AND r.status = 'proposed'
                           JOIN sources so ON so.id = r.source_id AND so.kind_id = mm.kind_id
                           JOIN claims c ON c.record_id = r.id AND c.field IN ('readers', 'guide_editions', 'editions')
                           JOIN claim_versions v ON v.claim_id = c.id AND v.status <> 'refused' AND v.retracted_at IS NULL AND NOT v.dropped
                          WHERE mm.kind_id = t_fame_signals.kind AND mm.state = 'waiting') ev
                  GROUP BY ev.place_id) e ON e.place_id = m.place_id
     WHERE m.kind_id = t_fame_signals.kind AND m.state IN ('admitted', 'waiting')
$$;
-- the fame of each admitted place of the kind: the mean of its signals' percentiles among the candidates of its type
CREATE OR REPLACE FUNCTION t_fame_admitted(kind integer)
RETURNS TABLE (place_id int, kind_id smallint, readers real, guide real, editions real, fame real) LANGUAGE sql STABLE AS $$
  SELECT sig.place_id, sig.kind_id, sig.readers, sig.guide, sig.editions,
         CASE WHEN sig.cand THEN
           ((coalesce(CASE WHEN sig.readers IS NOT NULL THEN percent_rank() OVER (PARTITION BY sig.type, sig.cand, sig.readers IS NULL ORDER BY sig.readers) END, 0)
           + coalesce(CASE WHEN sig.guide IS NOT NULL THEN percent_rank() OVER (PARTITION BY sig.type, sig.cand, sig.guide IS NULL ORDER BY sig.guide > 0) END, 0)
           + coalesce(CASE WHEN sig.editions IS NOT NULL THEN percent_rank() OVER (PARTITION BY sig.type, sig.cand, sig.editions IS NULL ORDER BY sig.editions) END, 0))
           / nullif(num_nonnulls(sig.readers, sig.guide, sig.editions), 0))::real END AS fame
    FROM t_fame_signals(kind) sig WHERE sig.state = 'admitted'
$$;
-- the fame of each waiting arrival of the kind where it would stand among the candidates: on each signal it has, the share of
-- those that have it below it
CREATE OR REPLACE FUNCTION t_fame_waiting(kind integer)
RETURNS TABLE (place_id int, kind_id smallint, readers real, guide real, editions real, fame real) LANGUAGE sql STABLE AS $$
  SELECT w.place_id, w.kind_id, w.readers, w.guide, w.editions,
         ((SELECT coalesce(CASE WHEN w.readers IS NOT NULL
                                THEN coalesce(count(*) FILTER (WHERE a.readers < w.readers)::real / nullif(count(a.readers), 0), 0) END, 0)
                + coalesce(CASE WHEN w.guide IS NOT NULL
                                THEN coalesce(count(*) FILTER (WHERE w.guide > 0 AND NOT a.guide > 0)::real / nullif(count(a.guide), 0), 0) END, 0)
                + coalesce(CASE WHEN w.editions IS NOT NULL
                                THEN coalesce(count(*) FILTER (WHERE a.editions < w.editions)::real / nullif(count(a.editions), 0), 0) END, 0)
             FROM t_fame_signals(kind) a WHERE a.cand AND a.type = w.type)
          / nullif(num_nonnulls(w.readers, w.guide, w.editions), 0))::real
    FROM t_fame_signals(kind) w WHERE w.state = 'waiting'
$$;
-- the application's fame step as the SQL it sends (the model holds no scorer: ADR-0172's score is a tunable policy, and
-- the crowding reads it as an input, membership_fame): under the kind's crowding lock, as settle() takes it, it reads
-- the kind's memberships and their signals, scores each candidate as the mean of its signals' percentiles among the
-- candidates of its type worldwide (a signal no source gives left out, ADR-0055; a guide edition read as presence,
-- ADR-0177), a waiting arrival as the share of the candidates below it, and writes the scores that moved, in one
-- transaction; returns how many it wrote
CREATE OR REPLACE FUNCTION t_score_fame(kind integer) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  moved int[];
BEGIN
  -- the kind's crowding lock, as settle() takes it, so two scorings of a kind, or a scoring and a settle, never interleave
  PERFORM pg_advisory_xact_lock(lock_space('kind_crowding'), kind);
  WITH ranked AS (
    SELECT * FROM t_fame_admitted(kind)
    UNION ALL
    SELECT * FROM t_fame_waiting(kind)),
  -- the scores that moved, into the input the crowding reads; each row written marks its place
  up AS (
    INSERT INTO membership_fame AS mf (place_id, kind_id, readers, guide_editions, editions, fame, scored_at)
    SELECT r.place_id, r.kind_id, r.readers, r.guide, r.editions, r.fame, now() FROM ranked r
     WHERE num_nonnulls(r.readers, r.guide, r.editions, r.fame) > 0
        OR EXISTS (SELECT 1 FROM membership_fame x WHERE x.place_id = r.place_id AND x.kind_id = r.kind_id)
    ON CONFLICT (place_id, kind_id) DO UPDATE
       SET readers = EXCLUDED.readers, guide_editions = EXCLUDED.guide_editions, editions = EXCLUDED.editions,
           fame = EXCLUDED.fame, scored_at = now()
     WHERE (mf.readers, mf.guide_editions, mf.editions, mf.fame)
           IS DISTINCT FROM (EXCLUDED.readers, EXCLUDED.guide_editions, EXCLUDED.editions, EXCLUDED.fame)
    RETURNING mf.place_id)
  SELECT array_agg(up.place_id) INTO moved FROM up;
  RETURN coalesce(cardinality(moved), 0);
END $$;
CREATE OR REPLACE FUNCTION pov(p_key text) RETURNS smallint LANGUAGE sql STABLE AS $$ SELECT id FROM points_of_view WHERE key = p_key $$;
-- one place's danger on a day, asked of places_in_danger() as a card asks it of the place it shows
CREATE OR REPLACE FUNCTION t_in_danger(p int, day int) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM places_in_danger(ARRAY[p], day)) $$;
-- settle()'s calls so far in this session's database: those flushed to the statistics, and this backend's not yet flushed
CREATE OR REPLACE FUNCTION calls() RETURNS bigint LANGUAGE sql VOLATILE AS $$
  SELECT coalesce(pg_stat_get_function_calls(f), 0) + coalesce(pg_stat_get_xact_function_calls(f), 0)
    FROM (SELECT 'settle(int[], int[])'::regprocedure::oid AS f) x $$;
CREATE OR REPLACE FUNCTION shown_days(p int, k int, f text) RETURNS int4multirange LANGUAGE sql STABLE AS $$
  SELECT coalesce(range_agg(valid), '{}') FROM shown_claims WHERE place_id = p AND kind_key = coalesce(k, 0) AND field = f $$;
CREATE OR REPLACE FUNCTION offered(p int, k int, day int) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT coalesce((SELECT offered_days @> day FROM memberships WHERE place_id = p AND kind_id = k), false) $$;
CREATE OR REPLACE FUNCTION t_run(src int) RETURNS int LANGUAGE sql AS $$ INSERT INTO runs (source_id) VALUES (src) RETURNING id $$;
-- the worker's derivation of the views a release's publish named due (derive_view_due()), every one in the caller's
-- transaction, derived at its commit: what a reader reads once the worker is through
CREATE OR REPLACE FUNCTION t_views_due() RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  n int := 0;
BEGIN
  WHILE derive_view_due() > 0 LOOP
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;
CREATE OR REPLACE FUNCTION t_place() RETURNS int LANGUAGE sql AS $$ INSERT INTO places DEFAULT VALUES RETURNING id $$;
CREATE OR REPLACE FUNCTION t_work() RETURNS int LANGUAGE sql AS $$ INSERT INTO works DEFAULT VALUES RETURNING id $$;
-- a source's record of the subject its identifier names: the identifier is made on p (or w) when new
CREATE OR REPLACE FUNCTION t_record(src int, val text, p int DEFAULT NULL, w int DEFAULT NULL) RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  sch text;
  iid int;
  ip int;
  iw int;
  run int;
  rid int;
BEGIN
  SELECT id_scheme INTO sch FROM sources WHERE id = src;
  SELECT i.id, i.place_id, i.work_id INTO iid, ip, iw FROM identifiers i
   WHERE i.scheme = sch AND i.value = val AND i.role = 'identifies' AND (i.work_id IS NOT NULL) = (w IS NOT NULL);
  IF iid IS NULL THEN
    INSERT INTO identifiers (scheme, value, place_id, work_id) VALUES (sch, val, p, w) RETURNING id, place_id, work_id INTO iid, ip, iw;
  END IF;
  SELECT r.id INTO rid FROM records r WHERE r.source_id = src AND r.identifier_id = iid;
  IF rid IS NOT NULL THEN
    RETURN rid;
  END IF;
  IF src <> 11 THEN
    SELECT max(id) INTO run FROM runs WHERE source_id = src;
    IF run IS NULL THEN run := t_run(src); END IF;
  END IF;
  INSERT INTO records (source_id, scheme, identifier_id, place_id, work_id, first_seen_run_id, last_seen_run_id)
  VALUES (src, sch, iid, ip, iw, run, run) RETURNING id INTO rid;
  RETURN rid;
END $$;
CREATE OR REPLACE FUNCTION t_cur(p int) RETURNS int LANGUAGE plpgsql AS $$
DECLARE rid int;
BEGIN
  SELECT r.id INTO rid FROM records r WHERE r.source_id = 11 AND r.place_id = p;
  RETURN coalesce(rid, t_record(11, p::text, p));
END $$;
CREATE OR REPLACE FUNCTION t_cur_work(w int) RETURNS int LANGUAGE plpgsql AS $$
DECLARE rid int;
BEGIN
  SELECT r.id INTO rid FROM records r WHERE r.source_id = 11 AND r.work_id = w;
  RETURN coalesce(rid, t_record(11, w::text, NULL, w));
END $$;
-- a statement's key: a many field's is the value's identity, a single field's a slot ('' or an ordinal). The cases name
-- a slot by a label ('2003', 'hippodrome') for reading; t_key numbers each label of a statement's field.
CREATE TABLE IF NOT EXISTS t_slots (rec int, kind_key int, fld text, label text, ord int GENERATED ALWAYS AS IDENTITY,
                                    PRIMARY KEY (rec, kind_key, fld, label));
CREATE OR REPLACE FUNCTION t_key(rec int, kind int, fld text, skey text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  o int;
BEGIN
  IF skey = '' OR skey ~ '^[1-9][0-9]{0,2}$' OR (SELECT many FROM fields WHERE name = fld) THEN
    RETURN skey;
  END IF;
  INSERT INTO t_slots (rec, kind_key, fld, label) VALUES (rec, coalesce(kind, 0), fld, skey) ON CONFLICT DO NOTHING;
  SELECT 1 + (SELECT count(*) FROM t_slots s2 WHERE s2.rec = s.rec AND s2.kind_key = s.kind_key AND s2.fld = s.fld AND s2.ord < s.ord)
    INTO o FROM t_slots s WHERE s.rec = t_key.rec AND s.kind_key = coalesce(kind, 0) AND s.fld = t_key.fld AND s.label = skey;
  RETURN o::text;
END $$;
-- a source states field = value of its record's subject, in its latest run (a curator: user 1); the version's id,
-- NULL when the gate found it a restatement
CREATE OR REPLACE FUNCTION t_say(rec int, fld text, val text DEFAULT NULL, kind int DEFAULT NULL, vfrom text DEFAULT NULL,
    vuntil text DEFAULT NULL, skey text DEFAULT '', rl text DEFAULT NULL, wd boolean DEFAULT false, cr jsonb DEFAULT NULL,
    rsn text DEFAULT NULL, lng text DEFAULT NULL, ans int DEFAULT NULL, ord int DEFAULT NULL, mth text DEFAULT NULL) RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  src int;
  dt text;
  cid int;
  vid int;
BEGIN
  SELECT source_id INTO src FROM records WHERE id = rec;
  SELECT datatype INTO dt FROM fields WHERE name = fld;
  skey := t_key(rec, kind, fld, skey);
  SELECT id INTO cid FROM claims WHERE record_id = rec AND kind_key = coalesce(kind, 0) AND field = fld AND statement_key = skey;
  IF cid IS NULL THEN
    INSERT INTO claims (record_id, kind_id, field, statement_key) VALUES (rec, kind, fld, skey) RETURNING id INTO cid;
  END IF;
  INSERT INTO claim_versions (claim_id, value_text, value_code, value_num, value_place_id, value_work_id, value_item,
                              value_geom, value_region_key, credit, lang, role, ordinal, months, valid_from, valid_until, withdrawn, reason,
                              asserted_run_id, asserted_by, answers_version_id)
  VALUES (cid,
          CASE WHEN dt IN ('text', 'url', 'picture') THEN val END,
          CASE WHEN dt IN ('code', 'country') THEN val END,
          CASE WHEN dt = 'number' THEN val::numeric END,
          CASE WHEN dt = 'place' THEN val::int END,
          CASE WHEN dt = 'work' THEN val::int END,
          CASE WHEN dt = 'item' THEN val END,
          CASE WHEN dt = 'geometry' THEN ST_SetSRID(ST_GeomFromText(val), 4326) END,
          CASE WHEN dt = 'region' THEN val::int END,
          cr, lng, rl, ord, mth, vfrom, vuntil, wd, rsn,
          CASE WHEN src <> 11 THEN (SELECT max(id) FROM runs WHERE source_id = src) END,
          CASE WHEN src = 11 THEN 1 END, ans)
  RETURNING id INTO vid;
  RETURN vid;
END $$;
-- a curator's answer to a proposal; a version the gate let through already (a first date) is left as it is
CREATE OR REPLACE FUNCTION t_answer(v int, answer text) RETURNS void LANGUAGE sql AS $$
  UPDATE claim_versions SET status = answer, decided_by = 1 WHERE id = v AND status IS DISTINCT FROM answer $$;
CREATE OR REPLACE FUNCTION t_arrive(rec int, answer text) RETURNS void LANGUAGE sql AS $$
  UPDATE records SET status = answer, decided_by = 1 WHERE id = rec $$;
-- a curator accepts every waiting "part of" of the places given: holds a part of a whole with no part yet
CREATE OR REPLACE FUNCTION n_accept_parts(ids int[]) RETURNS bigint LANGUAGE sql AS $$
  SELECT count(*) FROM (SELECT t_answer(v.id, 'accepted') FROM claim_versions v JOIN claims c ON c.id = v.claim_id
                         WHERE c.place_id = ANY (ids) AND c.field = 'part_of' AND v.status = 'proposed'
                           AND v.retracted_at IS NULL) x $$;
CREATE OR REPLACE FUNCTION t_rank(rec int, fld text, rnk text, kind int DEFAULT NULL, skey text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  UPDATE claims SET rank = rnk, ranked_by = 1, ranked_at = now()
   WHERE record_id = rec AND field = fld AND kind_key = coalesce(kind, 0) AND statement_key = t_key(rec, kind, fld, skey) $$;
-- a source no longer states a value: it writes a drop of the statement, which retracts the value once accepted (at
-- once for an ungated source; a gated one's waits for a curator)
CREATE OR REPLACE FUNCTION t_retract(v int) RETURNS void LANGUAGE sql AS $$
  INSERT INTO claim_versions (claim_id, dropped, asserted_run_id, asserted_by)
  SELECT cv.claim_id, true, CASE WHEN c.source_id <> 11 THEN (SELECT max(id) FROM runs WHERE source_id = c.source_id) END,
         CASE WHEN c.source_id = 11 THEN 1 END
    FROM claim_versions cv JOIN claims c ON c.id = cv.claim_id WHERE cv.id = v $$;
CREATE OR REPLACE FUNCTION pt(lon float, lat float) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT format('POINT(%s %s)', lon, lat) $$;
CREATE OR REPLACE FUNCTION box(w float, s float, e float, n float) RETURNS geometry LANGUAGE sql IMMUTABLE AS $$
  SELECT ST_Multi(ST_MakeEnvelope(w, s, e, n, 4326)) $$;
-- the canon regions a place's ground, a statement or a whole places it in, in a release, with the cause:
-- 'Zealand:point' the rows a reader reads, offered; a curator's fallback and scope rows are read by the cases that ask
CREATE OR REPLACE FUNCTION t_regions(p int, rel int DEFAULT NULL) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT string_agg(DISTINCT crr.name || ':' || pc.cause, ',' ORDER BY crr.name || ':' || pc.cause)
    FROM place_canon pc JOIN canon_region_releases crr ON crr.region_id = pc.region_id AND crr.release_id = pc.release_id
   WHERE pc.place_id = p AND pc.release_id = coalesce(rel, current_release()) AND pc.days @> today_day() AND pc.listing = 'offered' $$;
-- the test-only t_place_regions view is gone; a case reads the stored pair the readers read (place_view_regions, which
-- region_places and view_counts read alone), joined to regions to name a view a region drawn by hand is a member that
-- names only its cut, an own geometry (the writer's import of a drawing); its outline is derived from its ground like
-- every region's (w_outline, the geometry computation's stand-in)
CREATE OR REPLACE FUNCTION w_draw(v int, nm text, g geometry, until text DEFAULT NULL, parent int DEFAULT NULL) RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  rid int;
  k text := 'drawn/' || v || '/' || nm;
  h text := encode(sha256(ST_AsBinary(g)), 'hex');
BEGIN
  INSERT INTO regions (world_view_id, name, valid_until, parent_region_id) VALUES (v, nm, until, parent) RETURNING id INTO rid;
  INSERT INTO own_geometries (key, sha256, shape, geom, publisher, licence) VALUES (k, h, 'area', g, 'fixture', 'fixture') ON CONFLICT DO NOTHING;
  INSERT INTO region_members (region_id, cut_key, cut_sha256) VALUES (rid, k, h);
  RETURN rid;
END $$;
-- a drawn region redrawn: its member names the new drawing (the old one stays, as an own geometry does)
CREATE OR REPLACE FUNCTION w_redraw(rid int, g geometry) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  k text := (SELECT m.cut_key FROM region_members m WHERE m.region_id = rid AND m.cut_key IS NOT NULL AND m.canon_external_id IS NULL AND m.provider_key IS NULL);
  h text := encode(sha256(ST_AsBinary(g)), 'hex');
BEGIN
  INSERT INTO own_geometries (key, sha256, shape, geom, publisher, licence) VALUES (k, h, 'area', g, 'fixture', 'fixture') ON CONFLICT DO NOTHING;
  UPDATE region_members SET cut_sha256 = h WHERE region_id = rid AND cut_key = k;
END $$;
-- the geometry computation of a view's outlines from their ground (ADR-0122), the fixture's stand-in: deepest first, as
-- the computation goes; writing an outline clears nothing (derive_view() clears the outlines whose ground changed)
CREATE OR REPLACE FUNCTION w_outline(v int) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  r record;
BEGIN
  FOR r IN WITH RECURSIVE t (id, depth) AS (
             SELECT g.id, 0 FROM regions g WHERE g.world_view_id = v AND g.parent_region_id IS NULL AND NOT g.ended
             UNION ALL
             SELECT g.id, t.depth + 1 FROM regions g JOIN t ON g.parent_region_id = t.id WHERE NOT g.ended)
           SELECT t.id, region_ground_geom(t.id) AS g FROM t ORDER BY t.depth DESC, t.id LOOP
    UPDATE regions g SET geom = r.g, geom_area_km2 = geo_area_km2(r.g)
     WHERE g.id = r.id AND r.g IS NOT NULL AND g.geom IS DISTINCT FROM r.g;
  END LOOP;
END $$;
-- a place's countries today under a point of view (the default: the canon's neutral view), as keys
CREATE OR REPLACE FUNCTION t_countries(p int, v text DEFAULT NULL) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT string_agg(DISTINCT c.key, ',' ORDER BY c.key) FROM place_countries(ARRAY[p], coalesce(pov(v), neutral_pov())) pc JOIN countries c ON c.id = pc.country_id $$;
-- whether a view's region lists a place (region_places)
CREATE OR REPLACE FUNCTION t_in(p int, region int) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM t_region_places(region) x WHERE x.place_id = p) $$;
CREATE OR REPLACE FUNCTION crid(p_ext text) RETURNS int LANGUAGE sql STABLE AS $$ SELECT id FROM canon_regions WHERE external_id = p_ext $$;
CREATE OR REPLACE FUNCTION ccid(p_key text) RETURNS smallint LANGUAGE sql STABLE AS $$ SELECT id FROM countries WHERE key = p_key $$;
-- the canon regions whose bricks hold a point in a release, by external id ('none' where none does)
CREATE OR REPLACE FUNCTION t_held_at(rel int, lon float, lat float) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(DISTINCT cr.external_id, ',' ORDER BY cr.external_id), 'none') FROM canon_region_bricks c JOIN bricks b ON b.id = c.brick_id
    JOIN canon_regions cr ON cr.id = c.region_id
   WHERE c.release_id = rel AND ST_Intersects(b.geom, ST_SetSRID(ST_MakePoint(lon, lat), 4326)) $$;
-- a traveller's ground in the release rel under the view pv: what the stored rows hold where rel is the release they read
-- or today's (or none is named) and the view is one they hold; any other release (a staged one, a withdrawn one) or
-- view read as if it spoke today, as the rule derives it on the day the rows were derived on (visit_ground_of())
CREATE OR REPLACE FUNCTION t_ground_in(u int, rel smallint, pv smallint DEFAULT NULL)
RETURNS TABLE (visit_id int, region_id int, state text, place_id int, own_point geometry, own_radius_m int, view_region_id int)
LANGUAGE sql STABLE AS $$
  WITH t AS (SELECT t.day, rel IS NULL OR rel = t.release_id OR rel = current_release() AS today,
                    pv IS NULL OR pv = neutral_pov() OR pv = ANY (t.povs || t.povs_same) AS held
               FROM traveller_basis(u) t)
  SELECT g.* FROM t CROSS JOIN LATERAL visit_ground(u, pv) g WHERE t.today AND t.held
  UNION ALL
  SELECT DISTINCT d.visit_id, d.region_id, d.state, d.place_id, d.own_point, d.own_radius_m, d.view_region_id
    FROM t CROSS JOIN LATERAL visit_ground_of(u, CASE WHEN t.today THEN current_release(int4range(t.day, t.day + 1)) ELSE rel END,
                                              coalesce(pv, neutral_pov()), t.day, NULL) d
   WHERE NOT (t.today AND t.held) $$;
-- a country's "k of N" in the release rel under the view pv, counted on t_ground_in()'s ground (country_lines())
CREATE OR REPLACE FUNCTION t_progress_in(u int, ckey text, rel smallint, pv smallint DEFAULT NULL)
RETURNS TABLE (access text, k int, n int)
LANGUAGE sql STABLE AS $$
  SELECT x.* FROM (SELECT CASE WHEN rel IS NULL OR rel = current_release()
                               THEN coalesce((SELECT g.release_id FROM traveller_basis(u) g), current_release()) ELSE rel END AS r) rr
   CROSS JOIN LATERAL country_lines(ckey, rr.r, pv, ARRAY(SELECT DISTINCT g.region_id FROM t_ground_in(u, rel, pv) g WHERE g.state = 'counted')) x $$;
-- "k of N" as the screen prints it
CREATE OR REPLACE FUNCTION t_progress(u int, country_key text, rel int DEFAULT NULL, p text DEFAULT NULL) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT k || ' of ' || n FROM t_progress_in(u, country_key, rel::smallint, pov(p)) $$;
-- a key on a canon region (the placement writer's): one per region, read in each release through key_canon()
CREATE OR REPLACE FUNCTION t_canon_key(ext text) RETURNS int LANGUAGE sql AS $$
  INSERT INTO region_keys (canon_region_id, label)
  SELECT crid(ext), ext
  ON CONFLICT (canon_region_id) WHERE canon_region_id IS NOT NULL DO UPDATE SET label = region_keys.label
  RETURNING id $$;
-- a key on a view's region: its one key, made where it has none; a tick names a region through it
CREATE OR REPLACE FUNCTION t_view_key(region int) RETURNS int LANGUAGE sql AS $$ SELECT region_view_key(region) $$;

-- ---------------------------------------------------------------- helpers shared by several domains
-- a place, and a work, with the id given (a fixture's own id range)
CREATE OR REPLACE FUNCTION t_place(i int) RETURNS int LANGUAGE sql AS $$
  INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (i) RETURNING id $$;
CREATE OR REPLACE FUNCTION t_work(i int) RETURNS int LANGUAGE sql AS $$
  INSERT INTO works (id) OVERRIDING SYSTEM VALUE VALUES (i) RETURNING id $$;
-- a place as Wikidata states it (source 12, ungated): its name, its pin, the countries it names (P17), an outline; its
-- item is Q + item, or Q + 7900000 + the place's own id where none is given
CREATE OR REPLACE FUNCTION t_wd_place(item int, nm text, lon float DEFAULT NULL, lat float DEFAULT NULL, ctry text[] DEFAULT '{}',
                                      outl geometry DEFAULT NULL) RETURNS int LANGUAGE plpgsql AS $$
DECLARE p int; rec int; c text;
BEGIN
  p := t_place();
  rec := t_record(12, 'Q' || coalesce(item, 7900000 + p), p);
  PERFORM t_say(rec, 'name', nm);
  IF lon IS NOT NULL THEN PERFORM t_say(rec, 'location', pt(lon, lat)); END IF;
  IF outl IS NOT NULL THEN PERFORM t_say(rec, 'outline', ST_AsText(outl)); END IF;
  FOREACH c IN ARRAY ctry LOOP PERFORM t_say(rec, 'country', c, skey => c); END LOOP;
  RETURN p;
END $$;
-- a work as Wikidata states it (source 12, ungated): its name
CREATE OR REPLACE FUNCTION t_wd_work(item int, nm text) RETURNS int LANGUAGE plpgsql AS $$
DECLARE w int;
BEGIN
  w := t_work();
  PERFORM t_say(t_record(12, 'Q' || item, NULL, w), 'name', nm);
  RETURN w;
END $$;
-- a traveller of the id given
CREATE OR REPLACE FUNCTION t_user(uid int, nm text) RETURNS int LANGUAGE sql AS $$
  INSERT INTO users (id, uuid, display_name, role) VALUES (uid, md5('traveller ' || uid)::uuid, nm, 'user') RETURNING id $$;
-- an arrival point with its name and role (ADR-0218 d7), in the record's source's latest run (a curator: user 1,
-- answering ans)
CREATE OR REPLACE FUNCTION t_arrival(rec int, skey text, g text, rl text, nm text, ans int DEFAULT NULL) RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  src int;
  cid int;
  vid int;
BEGIN
  SELECT source_id INTO src FROM records WHERE id = rec;
  SELECT id INTO cid FROM claims WHERE record_id = rec AND kind_key = 0 AND field = 'arrival_point' AND statement_key = skey;
  IF cid IS NULL THEN
    INSERT INTO claims (record_id, field, statement_key) VALUES (rec, 'arrival_point', skey) RETURNING id INTO cid;
  END IF;
  INSERT INTO claim_versions (claim_id, value_text, value_geom, role, asserted_run_id, asserted_by, answers_version_id)
  VALUES (cid, nm, ST_SetSRID(ST_GeomFromText(g), 4326), rl,
          CASE WHEN src <> 11 THEN (SELECT max(id) FROM runs WHERE source_id = src) END, CASE WHEN src = 11 THEN 1 END, ans)
  RETURNING id INTO vid;
  RETURN vid;
END $$;
-- the rows a fixture block leaves behind: those of its id range (places, works, their identifiers, questions, the
-- curation log, suggestions) and of its item pattern (identifiers, hand-overs)
CREATE OR REPLACE FUNCTION t_left(lo int, hi int, item_like text DEFAULT NULL) RETURNS bigint LANGUAGE sql AS $$
  SELECT (SELECT count(*) FROM places WHERE id BETWEEN lo AND hi)
       + (SELECT count(*) FROM works WHERE id BETWEEN lo AND hi)
       + (SELECT count(*) FROM identifiers WHERE place_id BETWEEN lo AND hi OR work_id BETWEEN lo AND hi OR value LIKE item_like)
       + (SELECT count(*) FROM questions WHERE place_id BETWEEN lo AND hi)
       + (SELECT count(*) FROM hand_overs WHERE item LIKE item_like)
       + (SELECT count(*) FROM curation_log WHERE place_id BETWEEN lo AND hi)
       + (SELECT count(*) FROM suggestions WHERE place_id BETWEEN lo AND hi) $$;
-- a release's problems, of one kind ('subject; subject'), or of every kind ('problem: subject; ...'); 'none' where it has none
CREATE OR REPLACE FUNCTION t_problems(rel int, kind text DEFAULT NULL) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(coalesce(CASE WHEN kind IS NULL THEN problem || ': ' END, '') || subject, '; ' ORDER BY problem, subject), 'none')
    FROM release_problems(rel::smallint) WHERE kind IS NULL OR problem = kind $$;
-- runs stmt in a subtransaction and answers 'ok', or the SQLSTATE it failed with
CREATE OR REPLACE FUNCTION t_try(stmt text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE stmt;
  EXCEPTION WHEN OTHERS THEN
    RETURN SQLSTATE;
  END;
  RETURN 'ok';
END $$;
-- the worker's batches after a register change (settle_later_batch()), each settled at once, until none is left
CREATE OR REPLACE FUNCTION t_settle_later() RETURNS int LANGUAGE plpgsql AS $$
DECLARE n int := 0; k int;
BEGIN
  LOOP
    k := settle_later_batch(1000);
    EXIT WHEN k = 0;
    PERFORM settle_now();
    n := n + k;
  END LOOP;
  RETURN n;
END $$;
-- the background pass as the application runs it: settle_traveller(NULL) until it answers NULL or n travellers are
-- derived, in the caller's transaction; the number derived
CREATE OR REPLACE FUNCTION t_settle_travellers(n int) RETURNS int LANGUAGE plpgsql AS $$
DECLARE k int := 0;
BEGIN
  WHILE k < n LOOP
    EXIT WHEN settle_traveller(NULL) IS NULL;
    k := k + 1;
  END LOOP;
  RETURN k;
END $$;
-- the drawing worker as the application runs it: draw_region_sets() until it answers 0, in the caller's transaction;
-- the number of sets it took
CREATE OR REPLACE FUNCTION t_draw() RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  n int := 0;
BEGIN
  WHILE draw_region_sets() > 0 LOOP
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;
-- a gated source no longer states an accepted value: the writer's "drop" version; the version's id, NULL when nothing
-- stands to drop or a curator refused the same drop
CREATE OR REPLACE FUNCTION t_drop(rec int, fld text, kind int DEFAULT NULL, skey text DEFAULT '') RETURNS int LANGUAGE sql AS $$
  INSERT INTO claim_versions (claim_id, dropped, asserted_run_id)
  SELECT c.id, true, (SELECT max(id) FROM runs WHERE source_id = c.source_id)
    FROM claims c WHERE c.record_id = rec AND c.field = fld AND c.kind_key = coalesce(kind, 0) AND c.statement_key = t_key(rec, kind, fld, skey)
  RETURNING id $$;
-- a query's plan, as the text of EXPLAIN (COSTS OFF)
CREATE OR REPLACE FUNCTION t_plan(q text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  l text;
  o text := '';
BEGIN
  FOR l IN EXECUTE 'EXPLAIN (COSTS OFF) ' || q LOOP
    o := o || l || E'\n';
  END LOOP;
  RETURN o;
END $$;
-- One side of a border that winds 0.15 degrees either side of 7 W from 37 N to 42 N (Spain's and Portugal's), out to
-- the meridian given: the two sides share every vertex of it, as two units or two regions of one coverage do.
CREATE OR REPLACE FUNCTION t_side(outer_lon float) RETURNS geometry LANGUAGE sql IMMUTABLE AS $$
  SELECT ST_Multi(ST_MakePolygon(ST_AddPoint(ST_AddPoint(ST_AddPoint(b.l, ST_SetSRID(ST_MakePoint(outer_lon, 42), 4326)),
                                                         ST_SetSRID(ST_MakePoint(outer_lon, 37), 4326)), ST_StartPoint(b.l))))
    FROM (SELECT ST_SetSRID(ST_MakeLine(array_agg(ST_MakePoint(-7 + 0.15 * sin(k * 0.7), 37 + k / 20.0) ORDER BY k)), 4326) AS l
            FROM generate_series(0, 100) k) b $$;
-- Two shapes along their shared border, rung by rung (medium, coarse, overview): the invalid edges of the pair as one
-- coverage, then the overlap and the gap within 3 km of the border, in km2 on the spheroid
CREATE OR REPLACE FUNCTION t_seam(a int, b int) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT (SELECT count(*) FROM (SELECT ST_CoverageInvalidEdges(s.medium, 1000) OVER () AS m, ST_CoverageInvalidEdges(s.coarse, 1000) OVER () AS c,
                                       ST_CoverageInvalidEdges(s.overview, 1000) OVER () AS o
                                  FROM shapes s WHERE s.region_id IN (a, b) OR s.division_id IN (a, b)) x
           WHERE num_nonnulls(x.m, x.c, x.o) > 0)
         || '/' || string_agg(round((ST_Area(ST_Transform(ST_Intersection(x.ra, x.rb), 4326)::geography) / 1e6)::numeric, 1)
                              || ':' || round((ST_Area(ST_Transform(ST_Intersection(ST_Difference(ST_Union(sa.geom, sb.geom), ST_Union(x.ra, x.rb)), n.near), 4326)::geography) / 1e6)::numeric, 1),
                              ',' ORDER BY x.k)
    FROM shapes sa, shapes sb,
         LATERAL (VALUES (1, sa.medium, sb.medium), (2, sa.coarse, sb.coarse), (3, sa.overview, sb.overview)) x(k, ra, rb),
         LATERAL (SELECT ST_Buffer(ST_Intersection(sa.geom, sb.geom), 3000) AS near) n
   WHERE (sa.region_id = a OR sa.division_id = a) AND (sb.region_id = b OR sb.division_id = b) $$;
-- a place's asks in a release (the current one where none is given), as a curator reads them: the ask, its reason, the
-- countries it names, the leaves offered; and every row of its placement there, with its cause and whether a reader reads it
CREATE OR REPLACE FUNCTION t_asks(p int, rel int DEFAULT NULL) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(pa.ask || ' ' || pa.reason
                    || coalesce(' ' || (SELECT string_agg(c.key, ',' ORDER BY c.key) FROM countries c WHERE c.id = ANY (pa.countries)), '')
                    || coalesce(' ' || (SELECT string_agg(crr.name, ',' ORDER BY crr.name) FROM canon_region_releases crr
                                         WHERE crr.release_id = pa.release_id AND crr.region_id = ANY (pa.offered)), ''), '; ' ORDER BY pa.ask),
                  'nothing asked')
    FROM placement_asks pa WHERE pa.place_id = p AND pa.release_id = coalesce(rel, current_release()) $$;
CREATE OR REPLACE FUNCTION t_listing(p int, rel int DEFAULT NULL) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(crr.name || ':' || pc.cause || ':' || pc.listing, ',' ORDER BY crr.name, pc.cause), 'none')
    FROM place_canon pc JOIN canon_region_releases crr ON crr.region_id = pc.region_id AND crr.release_id = pc.release_id
   WHERE pc.place_id = p AND pc.release_id = coalesce(rel, current_release()) $$;
-- the maps' cases: a map and a node by slug and key (or English name), a classification statement under its property as
-- the role, keyed as the Wikidata run keys one, and whether a subject is offered in a kind a map reads
CREATE OR REPLACE FUNCTION mp(slug text) RETURNS smallint LANGUAGE sql STABLE AS $$ SELECT id FROM maps WHERE maps.slug = mp.slug $$;
CREATE OR REPLACE FUNCTION nd(map text, k text) RETURNS int LANGUAGE sql STABLE AS $$
  (SELECT n.id FROM map_nodes n WHERE n.map_id = mp(map) AND n.key = k
   UNION ALL
   SELECT n.id FROM map_nodes n JOIN map_texts t ON t.node_id = n.id AND t.lang = 'en' WHERE n.map_id = mp(map) AND t.name = k)
  LIMIT 1 $$;
CREATE OR REPLACE FUNCTION t_clskey(rec int, prop text, val text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT i.value || '$' || upper(md5(prop || ':' || val)) FROM records r JOIN identifiers i ON i.id = r.identifier_id WHERE r.id = rec $$;
CREATE OR REPLACE FUNCTION t_cls(rec int, prop text, val text, wd boolean DEFAULT false, k text DEFAULT NULL) RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  src int := (SELECT source_id FROM records WHERE id = rec);
  skey text := coalesce(k, t_clskey(rec, prop, val));
  cid int;
  vid int;
BEGIN
  SELECT id INTO cid FROM claims WHERE record_id = rec AND kind_key = 0 AND field = 'classified_as' AND statement_key = skey;
  IF cid IS NULL THEN
    INSERT INTO claims (record_id, field, statement_key) VALUES (rec, 'classified_as', skey) RETURNING id INTO cid;
  END IF;
  INSERT INTO claim_versions (claim_id, value_item, value_node_id, role, withdrawn, asserted_run_id, asserted_by)
  VALUES (cid, CASE WHEN val ~ '^Q' THEN val END, CASE WHEN val !~ '^Q' THEN val::int END, prop, wd,
          CASE WHEN src <> 11 THEN (SELECT max(id) FROM runs WHERE source_id = src) END, CASE WHEN src = 11 THEN 1 END)
  RETURNING id INTO vid;
  RETURN vid;
END $$;
CREATE OR REPLACE FUNCTION m_offered(p int, w int DEFAULT NULL) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM offered_subject_kinds(p, w)) $$;
-- a subject's name, a place a curator admits to a kind at a point (with its fixture item where it has one), a class
-- admitted to a kind and placed in canon regions, a traveller's tick on a class answered where (a place, or a region by
-- its key with the traveller's mark), a node's representatives as its page lists them (a seen one marked *, each with the
-- node whose own list names it) and a region's slice, line by line
CREATE OR REPLACE FUNCTION t_name(p int, w int) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce((SELECT name FROM places WHERE id = p), (SELECT name FROM works WHERE id = w)) $$;
CREATE OR REPLACE FUNCTION t_admitted_place(nm text, k int, lon float, lat float, itm text DEFAULT NULL) RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  p int := t_place();
BEGIN
  IF itm IS NOT NULL THEN
    INSERT INTO identifiers (scheme, value, place_id) VALUES ('wikidata', itm, p);
  END IF;
  PERFORM t_say(t_cur(p), 'name', nm), t_say(t_cur(p), 'location', pt(lon, lat)), t_say(t_cur(p), 'admission', 'admitted', k, rsn => 'curator-word');
  RETURN p;
END $$;
CREATE OR REPLACE FUNCTION t_class(kind int, nm text, itm text, VARIADIC places_in text[]) RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  p int := t_place();
  e text;
BEGIN
  INSERT INTO identifiers (scheme, value, place_id) VALUES ('wikidata', itm, p);
  PERFORM t_say(t_cur(p), 'name', nm), t_say(t_cur(p), 'is_class'), t_say(t_cur(p), 'admission', 'admitted', kind, rsn => 'curator-word');
  FOREACH e IN ARRAY places_in LOOP
    PERFORM t_say(t_cur(p), 'placed_in', t_canon_key('mirror:' || e)::text, skey => 'placed-' || e);
  END LOOP;
  RETURN p;
END $$;
CREATE OR REPLACE FUNCTION t_saw(u int, cls int, at_place int DEFAULT NULL, at_key int DEFAULT NULL, mark boolean DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  t int := (SELECT v.id FROM visits v WHERE v.user_id = u AND v.place_id = cls);
  a int := (SELECT v.id FROM visits v WHERE v.user_id = u AND (v.place_id = at_place OR v.region_key_id = at_key));
BEGIN
  IF t IS NULL THEN
    INSERT INTO visits (user_id, place_id) VALUES (u, cls) RETURNING id INTO t;
  END IF;
  IF a IS NULL THEN
    INSERT INTO visits (user_id, place_id, region_key_id) VALUES (u, at_place, at_key) RETURNING id INTO a;
  END IF;
  INSERT INTO visit_answers (visit_id, user_id, question, answer_visit_id, made_by_answer, captive) VALUES (t, u, 'where', a, true, mark);
END $$;
CREATE OR REPLACE FUNCTION t_reps(node int, u int DEFAULT NULL) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(r.ord || ' ' || t_name(r.place_id, r.work_id) || CASE WHEN r.seen THEN '*' ELSE '' END
                             || ' (' || (SELECT n.key FROM map_nodes n WHERE n.id = r.from_node_id) || ')', ', ' ORDER BY r.ord), 'none')
    FROM node_representatives(node, u) r $$;
CREATE OR REPLACE FUNCTION t_slice(u int, map text, k int, cty text DEFAULT NULL, pv smallint DEFAULT NULL) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(s.level || ': ' || s.n || ', ' || s.seen_anywhere || ' anywhere, ' || s.seen_here || ' here', ' | ' ORDER BY s.level), 'none')
    FROM map_slice(u, mp(map), k, cty, pv) s $$;

\ir smoke/01-base.sql
\ir smoke/02-time.sql
\ir smoke/03-accounts.sql
\ir smoke/04-regions.sql
\ir smoke/05-registers.sql
\ir smoke/06-entities-sources.sql
\ir smoke/06-entities-facts.sql
\ir smoke/06-entities-wholes.sql
\ir smoke/07-statements-values.sql
\ir smoke/07-statements-gate.sql
\ir smoke/07-statements-time.sql
\ir smoke/08-queue.sql
\ir smoke/09-traveller.sql
\ir smoke/10-settle.sql
\ir smoke/11-kept.sql
\ir smoke/12-grants.sql
\ir smoke/13-sessions.sql
\ir smoke/14-regions-first-release.sql
\ir smoke/14-regions-later-releases.sql
\ir smoke/14-regions-guards-and-mirror.sql
\ir smoke/14-regions-several-providers.sql
\ir smoke/14-regions-ground-and-outlines.sql
\ir smoke/14-regions-lists-and-counts.sql
\ir smoke/14-regions-release-format.sql
\ir smoke/14-regions-added-land.sql
\ir smoke/15-geometry.sql
\ir smoke/16-accounts.sql
\ir smoke/17-registers.sql
\ir smoke/18-entities.sql
\ir smoke/19-maps-load.sql
\ir smoke/19-maps-cases.sql
\ir smoke/19-maps-committed.sql
\ir smoke/20-statements.sql
\ir smoke/21-queue.sql
\ir smoke/22-traveller-ticks.sql
\ir smoke/22-traveller-background.sql
\ir smoke/22-traveller-walks-and-nodes.sql
\ir smoke/22-traveller-sightings.sql
\ir smoke/22-traveller-goals-and-badges.sql
\ir smoke/23-settle-placement.sql
\ir smoke/23-settle-memberships.sql
\ir smoke/23-settle-reach.sql
\ir smoke/23-settle-commit.sql
\ir smoke/24-kept.sql
\ir smoke/25-grants.sql
\ir smoke/26-cost.sql
\ir smoke/27-traveller-store.sql
\ir smoke/27-settle-store.sql
\ir smoke/27-traveller-days.sql
\ir smoke/27-time-days.sql
\ir smoke/27-maps-lists.sql
\ir smoke/27-regions-lists.sql
\ir smoke/27-settle-lists.sql
\ir smoke/27-geometry-drawing.sql

SELECT 'SMOKE END';
