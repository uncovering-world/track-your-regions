-- perf.sql — the model (model.sql) on the review-use fixture's plan: 25,000 places drawn by
-- v4/review-use-fixture/load.sql's generator with its seed (0.42), so the place mix, the Rome cluster of 900, the
-- 150 serial sites and their 900 components, the queue's share and the history are the plan v4 to v7 were measured
-- on. Every row goes in through the model's own gate (records_gate, claims_fill, claim_versions_gate), and each
-- batch's places are settled by its commit (settle_at_commit), as a run would. Values are fixture values.
-- The base: a provider layer of GADM's size, 356,250 leaf units (GADM 4.1 has 356,508 rows) under 3,735
-- units of level 1 and 251 top units, every leaf one brick; the mirror of it is the live release, its Stage 2 GADM's
-- level 1 (L5); five views stand over it (two groupings of its regions, a division below them, an overlay of units
-- and one of areas drawn by hand). A place's ground is its bricks (place_bricks), its leaves in each release
-- (place_canon) and its regions in each view (place_view_regions). What is timed: the mirror is built as a loader builds it (a region per GADM GID_0 with its attribution under the 'gadm'
-- point of view, then mirror_provider(), which reads levels 0 and 1 of the provider's own tree); a view is derived at the commit of the
-- region and member writes that mark it (dirty_views), so a view's WRITE line is its writes (statements) and its
-- derivation (commit), and G0, G1 and G4 time the commit of the write, never a hand call; a region drawn by hand is a
-- member naming only a cut; the counts R3 reads are view_counts(), checked against t_region_places(); every read of
-- place_canon and place_view_regions reads the offered listing; a page's danger is its World Heritage inscription's; the asks are
-- counted by their type; mark_all() marks the views as well, so the mark of places and works alone (ground included)
-- is its own line before it; the
-- settles compare place_view_regions, region_canon and region_bricks too. Kept: the load with ANALYZE between batches,
-- the fame after-step once after the load as a run's end (F), the reads of the cards, the review queue and the search, the runs W1-W7, the museum
-- works runs (F1), two clients committing in one crowded kind at the same instant (F6, R5-3), the settles with and
-- without their ground (rule 4), the placement through the bricks, "k of N" of a country and of a view's region, a whole
-- view's paint (K6, failing past its budget, k6_budget_ms), the
-- by-region list and the markers under a point of view, the release's own check (release_problems), and the region
-- writes: a view regrouped, a region drawn by hand, a view's geometry computed by the dump worker, and the canon's
-- first release derived over the loaded catalogue and published over the five views, with a border moved through
-- Rome and a party's point of view.
-- Run on a fresh database named perf (the two concurrent clients connect to it by that name), after model.sql:
--   psql -U postgres -d perf -X -q -f model.sql -f perf.sql             (psql on the database's own host: the clients
--                                                                     are started with \! and connect by its socket)
-- Size: -v n=2000 -v batch=700 -v lc=3 -v lr=2 for a quick run (default n=25000, batch=1000, and 19 x 5 leaf units
-- in each unit of level 1); the plan's segments scale with n.
-- Lines starting LOAD, BENCH, WRITE and CHECK are the results; a BENCH is the median Execution Time of 7 runs of
-- EXPLAIN (ANALYZE); a WRITE is wall time from the client (or from the procedure that ran it), its statements and its
-- commit (where settle runs) apart.
-- The scaling lane, a run of its own (-v scale=1; -v scale_top, scale_heavy, scale_runs, scale_clock and
-- scale_paint_ms size it): after the maps' budgets it drops the travellers above and writes its own through the model's
-- gate, at 1 (the two it measures) and scale_top (1,000, the target's registered travellers: targets.md) with a long
-- tail (the median 50 place ticks, the heaviest 2,300, about 3,000 ticks in all; ticks of places, works, regions,
-- countries, pins, classes seen at places, trails walked, side and where answers, trips dated across releases). Each line of the inventory perf.sql reads from scale-inventory.tsv
-- (run/scale-inventory.mjs: every function taking a traveller or reading their rows, every view over them, every
-- trigger a traveller's act fires) is measured for the median and the heaviest traveller, and fails past 1.2 times
-- its cost at 1 (2 ms slack under 10 ms), past its screen's budget (the time measured times scale_clock, 1.7, the
-- measuring machine's thread against the target box's; the heaviest traveller's lines against twice the budget: targets.md
-- § 3 and § 4), on a sequential scan of a traveller's table or on reading other travellers' rows; the aggregates over
-- every traveller are measured apart, against their budget at scale_top. Its lines start SCALE (one per line and traveller: the times, budget, rows read and the verdict); the
-- run ends there.
-- The workload lane (run/workload/, started by run/workload-run.sh) stands on the scaling lane's population:
-- -v scale=1 -v work=1 -v work_travellers=N -v work_held=K loads the plan but its last K places (the catalogue run the
-- lane sends in its period loads them, in batches of the load's size), writes N travellers through the gate as the
-- scaling lane writes them, and stops there; the lane's mix of traveller, curator and rare writes then runs against
-- that database (run/workload/period.sh).
\set ON_ERROR_STOP 1
\pset tuples_only on
\pset format unaligned
SET client_min_messages = warning;
SET track_functions = 'pl';   -- settle's calls, counted by the function statistics (settles so far)
\if :{?n}
\else
\set n 25000
\endif
\if :{?batch}
\else
-- a run's driver writes batches of at most 1,000 places: a batch is the unit of the wait, so another writer waits at
-- most one batch (about 2.6 s)
\set batch 1000
\endif
\if :{?lc}
\else
\set lc 19
\endif
\if :{?lr}
\else
\set lr 5
\endif
\if :{?work_held}
\else
\set work_held 0
\endif

CREATE OR REPLACE FUNCTION bench(label text, q text, n int DEFAULT 7) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  t float8[] := '{}';
  j json;
  nrows bigint;
BEGIN
  FOR i IN 1..n LOOP
    EXECUTE 'EXPLAIN (ANALYZE, FORMAT JSON) ' || q INTO j;
    t := t || (j->0->>'Execution Time')::float8;
    nrows := (j->0->'Plan'->>'Actual Rows')::numeric;   -- 18 prints a node's rows with two decimals
  END LOOP;
  RETURN format('BENCH %s | %s ms | %s rows', label,
                round((SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY x) FROM unnest(t) x)::numeric, 2), nrows);
END $$;
CREATE OR REPLACE FUNCTION ms(a text, b text) RETURNS numeric LANGUAGE sql AS $$
  SELECT round((extract(epoch FROM b::timestamptz - a::timestamptz) * 1000)::numeric, 1) $$;
CREATE OR REPLACE FUNCTION msd(a timestamptz, b timestamptz) RETURNS numeric LANGUAGE sql AS $$
  SELECT round((extract(epoch FROM b - a) * 1000)::numeric, 1) $$;
CREATE OR REPLACE FUNCTION box(w float, s float, e float, n float) RETURNS geometry LANGUAGE sql IMMUTABLE AS $$
  SELECT ST_Multi(ST_MakeEnvelope(w, s, e, n, 4326)) $$;
-- the drawing worker as the application runs it (ADR-0122): draw_region_sets() a transaction a call, until it answers 0
CREATE OR REPLACE PROCEDURE perf_draw_sets(INOUT sets int DEFAULT 0) LANGUAGE plpgsql AS $p$
BEGIN
  LOOP
    EXIT WHEN draw_region_sets() = 0;
    sets := sets + 1;
    COMMIT;
  END LOOP;
END $p$;
-- the endpoint's grouping of a list's rows (region_place_kinds(), canon_listing_kinds()): a place once a cause, with the
-- kinds it is offered in, lowest first, as the by-region page reads it
CREATE OR REPLACE FUNCTION t_region_places(view_region int, on_days int4range DEFAULT NULL)
RETURNS TABLE (place_id int, how text, kinds int[]) LANGUAGE sql STABLE AS $$
  SELECT k.place_id, k.how, array_agg(k.kind_id ORDER BY k.kind_id) FROM region_place_kinds(view_region, on_days) k GROUP BY k.place_id, k.how $$;
CREATE OR REPLACE FUNCTION t_canon_listing(regions int[], rel smallint DEFAULT NULL, on_days int4range DEFAULT NULL)
RETURNS TABLE (region_id int, place_id int, how text, kinds int[]) LANGUAGE sql STABLE AS $$
  SELECT k.region_id, k.place_id, k.how, array_agg(k.kind_id ORDER BY k.kind_id)
    FROM canon_listing_kinds(regions, rel, on_days) k GROUP BY k.region_id, k.place_id, k.how $$;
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
  WITH sig AS (
    SELECT m.place_id, m.kind_id, coalesce(m.type, '') AS type, m.state, e.readers, e.guide, e.editions,
           m.state = 'admitted' AND m.offered_days @> (SELECT today_day()) AND p.location IS NOT NULL AS cand
      FROM memberships m JOIN places p ON p.id = m.place_id
      LEFT JOIN (SELECT ev.place_id,
                        max(ev.value_num) FILTER (WHERE ev.field = 'readers')::real AS readers,
                        max(ev.value_num) FILTER (WHERE ev.field = 'guide_editions')::real AS guide,
                        max(ev.value_num) FILTER (WHERE ev.field = 'editions')::real AS editions
                   FROM (SELECT ev.place_id, ev.field, ev.value_num FROM eligible_versions ev
                          WHERE ev.field IN ('readers', 'guide_editions', 'editions')
                            AND ev.place_id IN (SELECT mm.place_id FROM memberships mm WHERE mm.kind_id = t_score_fame.kind AND mm.state = 'admitted')
                         UNION ALL
                         SELECT r.place_id, c.field, v.value_num
                           FROM memberships mm JOIN records r ON r.place_id = mm.place_id AND r.status = 'proposed'
                           JOIN sources so ON so.id = r.source_id AND so.kind_id = mm.kind_id
                           JOIN claims c ON c.record_id = r.id AND c.field IN ('readers', 'guide_editions', 'editions')
                           JOIN claim_versions v ON v.claim_id = c.id AND v.status <> 'refused' AND v.retracted_at IS NULL AND NOT v.dropped
                          WHERE mm.kind_id = t_score_fame.kind AND mm.state = 'waiting') ev
                  GROUP BY ev.place_id) e ON e.place_id = m.place_id
     WHERE m.kind_id = t_score_fame.kind AND m.state IN ('admitted', 'waiting')),
  ranked AS (
    -- each percentile among the candidates that have the signal
    SELECT sig.place_id, sig.kind_id, sig.readers, sig.guide, sig.editions,
           CASE WHEN sig.cand THEN
             ((coalesce(CASE WHEN sig.readers IS NOT NULL THEN percent_rank() OVER (PARTITION BY sig.type, sig.cand, sig.readers IS NULL ORDER BY sig.readers) END, 0)
             + coalesce(CASE WHEN sig.guide IS NOT NULL THEN percent_rank() OVER (PARTITION BY sig.type, sig.cand, sig.guide IS NULL ORDER BY sig.guide > 0) END, 0)
             + coalesce(CASE WHEN sig.editions IS NOT NULL THEN percent_rank() OVER (PARTITION BY sig.type, sig.cand, sig.editions IS NULL ORDER BY sig.editions) END, 0))
             / nullif(num_nonnulls(sig.readers, sig.guide, sig.editions), 0))::real END AS fame
      FROM sig WHERE sig.state = 'admitted'
    UNION ALL
    -- a waiting one where it would stand among the candidates: on each signal it has, the share of those that have it
    -- below it
    SELECT w.place_id, w.kind_id, w.readers, w.guide, w.editions,
           ((SELECT coalesce(CASE WHEN w.readers IS NOT NULL
                                  THEN coalesce(count(*) FILTER (WHERE a.readers < w.readers)::real / nullif(count(a.readers), 0), 0) END, 0)
                  + coalesce(CASE WHEN w.guide IS NOT NULL
                                  THEN coalesce(count(*) FILTER (WHERE w.guide > 0 AND NOT a.guide > 0)::real / nullif(count(a.guide), 0), 0) END, 0)
                  + coalesce(CASE WHEN w.editions IS NOT NULL
                                  THEN coalesce(count(*) FILTER (WHERE a.editions < w.editions)::real / nullif(count(a.editions), 0), 0) END, 0)
               FROM sig a WHERE a.cand AND a.type = w.type)
            / nullif(num_nonnulls(w.readers, w.guide, w.editions), 0))::real
      FROM sig w WHERE w.state = 'waiting'),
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
-- the lines a procedure writes (it commits inside, so it cannot return them); printed after each CALL
CREATE TABLE perf_out (id int GENERATED ALWAYS AS IDENTITY, line text NOT NULL);
CREATE TABLE perf_printed (upto int NOT NULL);
INSERT INTO perf_printed VALUES (0);
CREATE OR REPLACE FUNCTION perf_lines() RETURNS SETOF text LANGUAGE sql AS $$
  WITH p AS (UPDATE perf_printed SET upto = coalesce((SELECT max(id) FROM perf_out), 0) RETURNING upto),
       o AS (SELECT upto FROM perf_printed)
  SELECT po.line FROM perf_out po, o WHERE po.id > o.upto AND po.id <= (SELECT upto FROM p) ORDER BY po.id $$;

-- Crowding recounted from the memberships and the cached points, by the rule (kinds.crowd_limit within
-- crowd_radius_m, strictly better fame or a 'list' pin; a 'shadow' pin crowded; a place holding works, an exempt
-- type or no fame never crowded and never a rival; a waiting arrival a candidate at its proposed point, against admitted
-- rivals only, DEC-491), independently of settle's incremental steps: the flags that differ from it.
CREATE OR REPLACE FUNCTION crowd_check(k int) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  kk kinds%ROWTYPE;
  res text;
BEGIN
  SELECT * INTO kk FROM kinds WHERE id = k;
  DROP TABLE IF EXISTS cc_m;
  CREATE TEMP TABLE cc_m AS
  SELECT m.place_id, coalesce(m.type, '') AS type, f.fame, m.crowding_pin AS pin, m.crowded, coalesce(p.location, p.proposed_location) AS g,
         ((m.state = 'admitted' AND m.offered_days @> (SELECT today_day()) OR m.state = 'waiting')
          AND coalesce(p.location, p.proposed_location) IS NOT NULL AND NOT m.holds_works
          AND NOT (coalesce(m.type, '') = ANY (kk.crowd_exempt_types))) AS eligible,
         (m.state = 'admitted' AND m.offered_days @> (SELECT today_day()) AND p.location IS NOT NULL AND f.fame IS NOT NULL
          AND NOT m.holds_works AND m.crowding_pin IS DISTINCT FROM 'shadow'
          AND NOT (coalesce(m.type, '') = ANY (kk.crowd_exempt_types))) AS rival
    FROM memberships m JOIN places p ON p.id = m.place_id
    LEFT JOIN membership_fame f ON f.place_id = m.place_id AND f.kind_id = m.kind_id WHERE m.kind_id = k;
  CREATE INDEX ON cc_m USING gist (g) WHERE rival;
  ANALYZE cc_m;
  SELECT format('%s: %s memberships, %s crowded, recount %s, %s differ', kk.name, count(*), count(*) FILTER (WHERE crowded),
                count(*) FILTER (WHERE want), count(*) FILTER (WHERE want IS DISTINCT FROM crowded))
    INTO res
    FROM (SELECT c.crowded, coalesce(c.eligible AND (c.pin IS NOT DISTINCT FROM 'shadow' OR (c.pin IS NULL AND c.fame IS NOT NULL AND (
            SELECT count(*) FROM cc_m o
             WHERE o.rival AND o.type = c.type AND o.place_id <> c.place_id
               AND o.g && ST_Expand(c.g, kk.crowd_radius_m / 111320.0 / greatest(cos(radians(ST_Y(c.g))), 0.05), kk.crowd_radius_m / 111320.0)
               AND ST_DWithin(o.g::geography, c.g::geography, kk.crowd_radius_m)
               AND (o.pin IS NOT DISTINCT FROM 'list' OR o.fame > c.fame)) >= kk.crowd_limit)), false) AS want
            FROM cc_m c) x;
  DROP TABLE cc_m;
  RETURN res;
END $$;

-- Placement recounted: every standing place's shown point against the release's bricks whose pieces hold it (a point
-- on a shared edge is in both): the (place, leaf) pairs that differ from place_canon's ground today.
CREATE OR REPLACE FUNCTION canon_check(rel smallint) RETURNS text LANGUAGE sql AS $$
  WITH want AS (
    SELECT DISTINCT p.id AS place_id, crb.region_id FROM places p
      JOIN brick_pieces bp ON bp.geom && p.location AND ST_Intersects(bp.geom, p.location)
      JOIN canon_region_bricks crb ON crb.release_id = rel AND crb.brick_id = bp.brick_id
     WHERE p.merged_into_id IS NULL AND p.location IS NOT NULL AND NOT (p.shape = 'none' AND p.has_parts)),
  have AS (SELECT DISTINCT place_id, region_id FROM place_canon WHERE release_id = rel AND cause = 'point' AND listing = 'offered' AND days @> (SELECT today_day()))
  SELECT format('%s placed points, %s (place, leaf) pairs differ from a direct test; %s placed nearest, %s asked where they lie, %s asked their country (%s named, %s near a border)',
                (SELECT count(DISTINCT place_id) FROM want),
                (SELECT count(*) FROM ((SELECT * FROM want EXCEPT SELECT * FROM have) UNION ALL (SELECT * FROM have EXCEPT SELECT * FROM want)) d),
                (SELECT count(DISTINCT place_id) FROM place_canon WHERE release_id = rel AND cause = 'nearest' AND listing = 'offered'),
                (SELECT count(DISTINCT place_id) FROM placement_asks WHERE release_id = rel AND ask IN ('unplaced', 'placement')),
                (SELECT count(DISTINCT place_id) FROM placement_asks WHERE release_id = rel AND ask = 'country'),
                (SELECT count(*) FROM placement_asks WHERE release_id = rel AND ask = 'country' AND reason = 'named'),
                (SELECT count(*) FROM placement_asks WHERE release_id = rel AND ask = 'country' AND reason = 'border')) $$;
-- A view region's places as the list reads them (region_places), against its leaves held whole and its bricks
CREATE OR REPLACE FUNCTION region_line(region int) RETURNS text LANGUAGE sql AS $$
  SELECT format('%s holds %s leaves whole and %s places', (SELECT name FROM regions WHERE id = region),
                (SELECT count(*) FROM region_canon WHERE region_id = region AND whole),
                (SELECT count(DISTINCT place_id) FROM t_region_places(region))) $$;
-- A page of the by-region list from a by-region list (region_places, canon_listing, country_places: each place with
-- the kinds it is offered in, the predicate read once), with the whole row a card in the list draws, from the caches
-- only. The page is cut first; only the rows it shows then read their memberships (the lowest kind's type), whether
-- each is in danger on the day (the one statement of it, read by one places_in_danger() call over the page) and, a
-- whole only, its leaves standing today (UV9-07). With a point of view, each row's countries under it (the flag the card
-- shows), read by one place_countries() call over the page.
CREATE OR REPLACE FUNCTION page_q(src text, today int, p_pov text DEFAULT NULL) RETURNS text LANGUAGE sql AS $f$
  SELECT replace(replace(replace(replace($q$
WITH pg AS (
  SELECT p.id, p.name, ST_X(p.location) lon, ST_Y(p.location) lat, p.picture_url, p.picture_credit, p.subtitle, p.has_parts, pr.kinds
    FROM (SELECT DISTINCT ON (s.place_id) s.place_id, s.kinds FROM SRC s) pr
    JOIN places p ON p.id = pr.place_id
   ORDER BY p.name, p.id LIMIT 500)
SELECT pg.id, pg.name, pg.lon, pg.lat, pg.picture_url, pg.picture_credit, pg.subtitle, pg.kinds[1] kind_id, pg.kinds, m.type,
       pg.id IN (SELECT d.place_id FROM places_in_danger(ARRAY(SELECT id FROM pg), TODAY) d) in_danger, CASE WHEN pg.has_parts THEN (SELECT count(*) FROM whole_leaves wl WHERE wl.whole_id = pg.id AND wl.leaf_days @> TODAY) END leaf_count,
       CTRY
  FROM pg JOIN LATERAL (SELECT (array_agg(m.type ORDER BY m.kind_id))[1] type
                          FROM memberships m WHERE m.place_id = pg.id AND m.kind_id = ANY (pg.kinds)) m ON true
  PCS
 ORDER BY pg.name, pg.id $q$, 'SRC', src), 'TODAY', today::text),
    'CTRY', CASE WHEN p_pov IS NULL THEN 'NULL::text AS countries' ELSE 'ctry.countries' END),
    'PCS', CASE WHEN p_pov IS NULL THEN ''
                ELSE 'LEFT JOIN (SELECT x.place_id, string_agg(c.key, '','' ORDER BY c.key) AS countries FROM place_countries(ARRAY(SELECT id FROM pg), '
                     || p_pov || ') x JOIN countries c ON c.id = x.country_id GROUP BY x.place_id) ctry ON ctry.place_id = pg.id' END) $f$;
-- The same page read the long way, for the CHECK that page_q shows the same rows: before the page is cut, each row's
-- kinds and type through offered_kinds() and its memberships, its danger from the shown danger statements, a whole's
-- leaves counted; page_sig() is the md5 of every column a card draws, in the page's order, and the row count
CREATE OR REPLACE FUNCTION page_long(src text, today int) RETURNS text LANGUAGE sql AS $f$
  SELECT replace(replace($q$
SELECT p.id, p.name, m.kind_id, m.kinds, m.type, wl.n leaf_count,
       EXISTS (SELECT 1 FROM shown_claims s WHERE s.place_id = p.id AND s.kind_key = 1 AND s.field = 'danger' AND s.shown_days @> TODAY) in_danger
  FROM (SELECT DISTINCT s.place_id FROM SRC s) pr JOIN places p ON p.id = pr.place_id
  JOIN LATERAL (SELECT min(m.kind_id) kind_id, array_agg(m.kind_id ORDER BY m.kind_id) kinds, (array_agg(m.type ORDER BY m.kind_id))[1] type
                  FROM offered_kinds(p.id, int4range(TODAY, TODAY, '[]')) k JOIN memberships m ON m.place_id = p.id AND m.kind_id = k.kind_id
                HAVING count(*) > 0) m ON true
  LEFT JOIN LATERAL (SELECT count(*) n FROM whole_leaves wl WHERE wl.whole_id = p.id AND wl.leaf_days @> TODAY) wl ON p.has_parts
 ORDER BY p.name, p.id LIMIT 500 $q$, 'SRC', src), 'TODAY', today::text) $f$;
CREATE OR REPLACE FUNCTION page_sig(q text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE s text;
BEGIN
  EXECUTE 'SELECT md5(string_agg(concat_ws(''|'', id, kind_id, kinds, type, in_danger, leaf_count), '','' ORDER BY name, id)) || '':'' || count(*) FROM ('
          || q || ') x' INTO s;
  RETURN s;
END $$;
CREATE OR REPLACE FUNCTION page_rows(q text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE s text;
BEGIN
  EXECUTE 'SELECT count(*) || '' rows shown, '' || count(leaf_count) || '' of them wholes'' FROM (' || q || ') x' INTO s;
  RETURN s;
END $$;
-- How many times a query's plan read a table: the Actual Loops of every node that scans it, subplans included
CREATE OR REPLACE FUNCTION plan_loops(q text, rel text) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE j jsonb;
BEGIN
  EXECUTE 'EXPLAIN (ANALYZE, FORMAT JSON) ' || q INTO j;
  RETURN (WITH RECURSIVE n(p) AS (SELECT j -> 0 -> 'Plan' UNION ALL SELECT c FROM n CROSS JOIN LATERAL jsonb_array_elements(n.p -> 'Plans') c)
          SELECT coalesce(sum((p ->> 'Actual Loops')::bigint), 0) FROM n WHERE p ->> 'Relation Name' = rel);
END $$;

-- ---------------------------------------------------------------- the base: two curators, a layer of GADM's size, its mirror, five views
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000000001', 'curator', 'curator');
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000000002', 'second curator', 'curator');
-- The provider layer (fixture rows of provider 1): 251 top units (fixture codes XAA-XJQ), 250 of them on a 25 x 10
-- grid of 2 x 3 degree units over the fixture's box (-9..41 E, 35..65 N) and the 251st east of it; each of fifteen
-- units of level 1 (2/3 x 0.6 degrees), each of lc x lr leaf units. Fifteen units of level 1 south of Calabria
-- (15..17.7 E, 37.4..39.2 N) are sea, held by no unit: a place there is placed nearest or asked. Only a leaf carries
-- a geometry, as GADM's loader and the smoke's fixture have it; every edge is computed from one integer grid, so
-- neighbours share it exactly.
SELECT clock_timestamp() AS t0 \gset
CREATE TABLE lay_top AS
SELECT t, CASE WHEN t < 250 THEN t % 25 ELSE 25 END AS col, CASE WHEN t < 250 THEN t / 25 ELSE 0 END AS rw,
       chr(65 + t / 26) || chr(65 + t % 26) AS ck
  FROM generate_series(0, 250) t;
CREATE TABLE lay_l1 AS
SELECT t.t, t.ck, t.col, j, 3 * t.col + j % 3 AS lx, 5 * t.rw + j / 3 AS ly
  FROM lay_top t CROSS JOIN generate_series(0, 14) j
 WHERE NOT (t.t < 250 AND 3 * t.col + j % 3 BETWEEN 36 AND 40 AND 5 * t.rw + j / 3 BETWEEN 4 AND 6);
INSERT INTO division_providers (id, name, coverage, label, pin, read_on, licence) VALUES (1, 'GADM', 'land', '4.1', md5('4.1'), '2026-11-23', 'fixture');
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children)
SELECT 1000 + t, NULL, 'Fixture country ' || ck, 1, 'X' || ck, 0, true FROM lay_top;
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_key, provider_level, has_children)
SELECT 10000 + t * 15 + j, 1000 + t, 'Unit ' || ck || '.' || (j + 1), 1, 'X' || ck || '.' || (j + 1) || '_1', 1, true FROM lay_l1;
INSERT INTO administrative_divisions (id, parent_id, name, provider_id, provider_level, provider_key, geom, geom_area_km2)
SELECT 100000 + (l.t * 15 + l.j) * (:lc * :lr) + k, 10000 + l.t * 15 + l.j, 'Leaf ' || l.ck || '.' || (l.j + 1) || '.' || (k + 1), 1, 2,
       'X' || l.ck || '.' || (l.j + 1) || '.' || (k + 1) || '_1', b.g, geo_area_km2(b.g)
  FROM lay_l1 l CROSS JOIN generate_series(0, :lc * :lr - 1) k
 CROSS JOIN LATERAL (SELECT box(-9 + (l.lx * :lc + k % :lc) * (2.0 / 3 / :lc), 35 + (l.ly * :lr + k / :lc) * (0.6 / :lr),
                                -9 + (l.lx * :lc + k % :lc + 1) * (2.0 / 3 / :lc), 35 + (l.ly * :lr + k / :lc + 1) * (0.6 / :lr)) AS g) b;
SELECT clock_timestamp() AS t1 \gset
SELECT seed_bricks() AS n_bricks \gset
SELECT format('CHECK the layer: %s top units, %s of level 1, %s leaves (written in %s ms, the division triggers included), %s bricks of %s pieces (seed_bricks %s ms)',
  (SELECT count(*) FROM lay_top), (SELECT count(*) FROM lay_l1), (SELECT count(*) FROM administrative_divisions WHERE geom IS NOT NULL),
  ms(:'t0', :'t1'), :n_bricks, (SELECT count(*) FROM brick_pieces), ms(:'t1', clock_timestamp()::text));
-- the registry's countries (fixture keys AA-JQ; fixture values, not ISO's)
INSERT INTO countries (key, iso_code, item, name, kind)
SELECT ck, ck, 'Q' || (9000001 + t), 'Fixture country ' || ck, 'iso_entry' FROM lay_top;
-- The mirror (L5, M02), as the smoke's fixture builds it: the GADM loader's statements written into the staged mirror
-- release (a region per GID_0 unit, the country the loader reads the code as under the 'gadm' view), then
-- mirror_provider(), a Stage 2 region per unit of level 1, each its GID_0's country; drawn (build_canon_shapes) and
-- published as the live release, through its guard (release_problems, guard_release_live).
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id)
VALUES (1, 'gadm-4.1 (perf fixture)', 'provisional', '2022-07-16', pov('gadm'));
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (1, 1, md5('4.1'));   -- cut from GADM 4.1 alone
-- mirror_provider's budget (mirror_budget_ms, 70 s unless given) is checked with the readers' at the end; past it and a
-- minute the mirror is cancelled, so a derivation planned on a layer whose statistics it never read fails the lane in
-- minutes, not hours
\if :{?mirror_budget_ms}
\else
\set mirror_budget_ms 70000
\endif
SELECT (:mirror_budget_ms + 60000)::int AS mirror_timeout_ms \gset
SET statement_timeout = :mirror_timeout_ms;
SELECT clock_timestamp() AS t0 \gset
INSERT INTO canon_regions (external_id) SELECT 'mirror:X' || ck FROM lay_top;
INSERT INTO attributions (release_id, pov_id, region_id, country_id)
SELECT 1, pov('gadm'), cr.id, c.id FROM lay_top t JOIN canon_regions cr ON cr.external_id = 'mirror:X' || t.ck JOIN countries c ON c.key = t.ck;
SELECT clock_timestamp() AS t1 \gset
SELECT mirror_provider(1::smallint) AS n_mirror \gset
SELECT derive_release(1::smallint) > 0 AS m_derived \gset
SELECT clock_timestamp() AS t2 \gset
RESET statement_timeout;
SELECT format('WRITE M mirror_provider | %s ms', ms(:'t1', :'t2')) AS m_mirror \gset
SELECT build_canon_shapes(1::smallint) AS n_shapes \gset
SELECT clock_timestamp() AS t3 \gset
UPDATE canon_releases SET state = 'live' WHERE id = 1;
DO $$ BEGIN WHILE derive_view_due() > 0 LOOP COMMIT; END LOOP; END $$;
SELECT format('WRITE M the mirror: %s regions (%s leaves), %s bricks held, %s attributions | the loader''s statements %s ms, mirror_provider (leaves, rules, attributions, derive_release) %s ms | build_canon_shapes (%s shapes, the dump worker''s) %s ms | going live (the guard''s release_problems, the commit''s withdrawal and marks) %s ms',
  :n_mirror, (SELECT count(*) FROM canon_region_releases WHERE release_id = 1 AND stage = 2),
  (SELECT count(*) FROM canon_region_bricks WHERE release_id = 1), (SELECT count(*) FROM attributions WHERE release_id = 1),
  ms(:'t0', :'t1'), ms(:'t1', :'t2'), :n_shapes, ms(:'t2', :'t3'), ms(:'t3', clock_timestamp()::text));
SELECT bench('RP release_problems of the mirror, the check its publish runs', 'SELECT * FROM release_problems(1::smallint)', 3);
-- autovacuum's reading of the layer, before curators make views over it (the catalogue's tables stay unread: the load
-- below starts from them empty, as v6's did)
ANALYZE administrative_divisions, bricks, brick_pieces, canon_regions, canon_region_releases, canon_region_bricks, canon_rules, attributions;

-- Five views over the mirror (ADR-0224): two groupings of its regions, a division below them, an overlay of units and
-- one of areas drawn by hand. A grouping's member names a mirror region; the canon's first release carries it by its
-- ground (member_bricks), as a view made before that release follows it. Each view's regions and members are written in
-- one transaction, as the region writer writes them: the rows mark the view (dirty_views), and the commit derives it
-- (settle_at_commit, derive_view: V01), so a WRITE's statements are the writes and its commit the derivation.
-- the places in the bricks a derivation cut for the first time, which it marks for its commit's settle: read after the
-- commit from their rows on the cut bricks' parents (place_bricks keeps the whole chain)
-- a check's line, or the run stopped with it when what should be equal differs
CREATE OR REPLACE FUNCTION perf_holds(line text, differ bigint) RETURNS text LANGUAGE plpgsql AS $h$
BEGIN
  IF differ <> 0 THEN RAISE EXCEPTION '%', line; END IF;
  RETURN line;
END $h$;
CREATE OR REPLACE FUNCTION cut_marked(b0 bigint) RETURNS bigint LANGUAGE sql AS $$
  SELECT count(DISTINCT pb.place_id) FROM bricks nb JOIN place_bricks pb ON pb.brick_id = nb.parent_brick_id WHERE nb.id > b0 $$;
CREATE OR REPLACE FUNCTION view_line(label text, views int[], t0 text, t1 text, b0 bigint) RETURNS text LANGUAGE sql AS $$
  SELECT format('WRITE %s | statements (the region and member writes) %s ms | commit (settle: derive_view) %s ms | %s regions, %s region bricks, %s leaves reached (%s whole), %s bricks cut, %s places marked',
                label, ms(t0, t1), ms(t1, clock_timestamp()::text), (SELECT count(*) FROM regions g WHERE g.world_view_id = ANY (views)),
                (SELECT count(*) FROM region_bricks rb JOIN regions g ON g.id = rb.region_id WHERE g.world_view_id = ANY (views)),
                (SELECT count(*) FROM region_canon rc JOIN regions g ON g.id = rc.region_id WHERE g.world_view_id = ANY (views)),
                (SELECT count(*) FROM region_canon rc JOIN regions g ON g.id = rc.region_id WHERE g.world_view_id = ANY (views) AND rc.whole),
                (SELECT count(*) FROM bricks WHERE id > b0), cut_marked(b0)) $$;
-- a region drawn by hand (V04): a member that names only its cut, an own geometry keyed by its file and checksum, as
-- the region writer's saveDrawnOutline writes it (the smoke's w_draw)
CREATE OR REPLACE FUNCTION p_draw(v int, nm text, g geometry) RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  rid int;
  k text := 'drawn/' || v || '/' || nm;
  h text := encode(sha256(ST_AsBinary(g)), 'hex');
BEGIN
  INSERT INTO regions (world_view_id, name) VALUES (v, nm) RETURNING id INTO rid;
  INSERT INTO own_geometries (key, sha256, shape, geom, publisher, licence) VALUES (k, h, 'area', g, 'fixture', 'fixture') ON CONFLICT DO NOTHING;
  INSERT INTO region_members (region_id, cut_key, cut_sha256) VALUES (rid, k, h);
  RETURN rid;
END $$;
INSERT INTO world_views (name, description, kind) VALUES ('Continents (perf)', 'five groupings of fifty countries', 'grouping') RETURNING id AS wv_cont \gset
SELECT clock_timestamp() AS t0, (SELECT coalesce(max(id), 0) FROM bricks) AS b0 \gset
BEGIN;
INSERT INTO regions (world_view_id, name) SELECT :wv_cont, 'Continent ' || k FROM generate_series(0, 4) k;
INSERT INTO region_members (region_id, canon_external_id)
SELECT g.id, 'mirror:X' || t.ck FROM lay_top t JOIN regions g ON g.world_view_id = :wv_cont AND g.name = 'Continent ' || least(t.col / 5, 4);
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT view_line('V1 a grouping of the mirror''s countries (Continents)', ARRAY[:wv_cont], :'t0', :'t1', :b0);
INSERT INTO world_views (name, description, kind) VALUES ('Grid (perf)', 'cells of ten units of level 1, across the countries', 'grouping') RETURNING id AS wv \gset
SELECT clock_timestamp() AS t0, (SELECT coalesce(max(id), 0) FROM bricks) AS b0 \gset
BEGIN;
INSERT INTO regions (world_view_id, name) VALUES (:wv, 'root') RETURNING id AS root \gset
INSERT INTO regions (world_view_id, parent_region_id, name)
SELECT DISTINCT :wv, :root, 'cell ' || (lx / 5) || '-' || (ly / 2) FROM lay_l1;
INSERT INTO region_members (region_id, canon_external_id)
SELECT g.id, 'mirror:X' || l.ck || '.' || (l.j + 1) || '_1'
  FROM lay_l1 l JOIN regions g ON g.world_view_id = :wv AND g.name = 'cell ' || (l.lx / 5) || '-' || (l.ly / 2);
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT view_line('V2 a grouping of its units of level 1 (Grid, a root over its cells)', ARRAY[:wv], :'t0', :'t1', :b0);
INSERT INTO world_views (name, description, kind) VALUES ('Provinces (perf)', 'every 70th unit of level 1 divided into its rows of leaf units', 'division') RETURNING id AS wv_prov \gset
CREATE TABLE lay_prov AS SELECT l.*, kr FROM lay_l1 l CROSS JOIN generate_series(0, :lr - 1) kr WHERE (l.t * 15 + l.j) % 70 = 0;
SELECT clock_timestamp() AS t0, (SELECT coalesce(max(id), 0) FROM bricks) AS b0 \gset
BEGIN;
INSERT INTO regions (world_view_id, name) SELECT :wv_prov, 'Province ' || ck || '.' || (j + 1) || '/' || (kr + 1) FROM lay_prov;
INSERT INTO region_members (region_id, provider_id, provider_key)
SELECT g.id, 1, 'X' || p.ck || '.' || (p.j + 1) || '.' || (p.kr * :lc + kc + 1) || '_1'
  FROM lay_prov p CROSS JOIN generate_series(0, :lc - 1) kc
  JOIN regions g ON g.world_view_id = :wv_prov AND g.name = 'Province ' || p.ck || '.' || (p.j + 1) || '/' || (p.kr + 1);
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT view_line('V3 a division below them (Provinces of leaf units)', ARRAY[:wv_prov], :'t0', :'t1', :b0);
INSERT INTO world_views (name, description, kind) VALUES ('Wine regions (perf)', 'an overlay of leaf units', 'overlay') RETURNING id AS wv_wine \gset
CREATE TABLE lay_wine AS SELECT row_number() OVER (ORDER BY t, j) - 1 AS w, l.* FROM lay_l1 l WHERE (l.t * 15 + l.j) % 18 = 7;
SELECT clock_timestamp() AS t0, (SELECT coalesce(max(id), 0) FROM bricks) AS b0 \gset
BEGIN;
INSERT INTO regions (world_view_id, name) SELECT :wv_wine, 'Wine region ' || w FROM lay_wine WHERE w < 200;
INSERT INTO region_members (region_id, provider_id, provider_key)
SELECT g.id, 1, 'X' || l.ck || '.' || (l.j + 1) || '.' || (k + 1) || '_1'
  FROM lay_wine l CROSS JOIN generate_series(0, least(40, :lc * :lr) - 1) k
  JOIN regions g ON g.world_view_id = :wv_wine AND g.name = 'Wine region ' || l.w
 WHERE l.w < 200;
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT view_line('V4 an overlay of leaf units (Wine regions)', ARRAY[:wv_wine], :'t0', :'t1', :b0);
INSERT INTO world_views (name, description, kind) VALUES ('Drawn areas (perf)', 'twenty areas drawn by hand, 30 km around a city', 'overlay') RETURNING id AS wv_drawn \gset
SELECT clock_timestamp() AS t0, (SELECT coalesce(max(id), 0) FROM bricks) AS b0 \gset
BEGIN;
SELECT count(p_draw(:wv_drawn, 'Around ' || nm, ST_Multi(ST_Buffer(ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography, 30000, 16)::geometry))) AS n_drawn
  FROM (VALUES ('Madrid', -3.7, 40.42), ('Paris', 2.35, 48.86), ('London', -0.13, 51.5), ('Amsterdam', 4.9, 52.37), ('Berlin', 13.4, 52.52),
               ('Vienna', 16.37, 48.21), ('Prague', 14.42, 50.08), ('Barcelona', 2.17, 41.39), ('Istanbul', 28.97, 41.01), ('Athens', 23.73, 37.98),
               ('Milan', 9.19, 45.46), ('Florence', 11.25, 43.77), ('Porto', -8.61, 41.15), ('Stockholm', 18.07, 59.33), ('Helsinki', 24.94, 60.17),
               ('Kyiv', 30.52, 50.45), ('Warsaw', 21.01, 52.23), ('Budapest', 19.04, 47.5), ('Bucharest', 26.1, 44.43), ('Moscow', 37.62, 55.75)) c(nm, lon, lat) \gset
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT view_line('V5 an overlay drawn by hand (twenty areas of 30 km)', ARRAY[:wv_drawn], :'t0', :'t1', :b0);
INSERT INTO runs (source_id) SELECT id FROM sources WHERE id NOT IN (11, 15) ORDER BY id;   -- curators and travellers' reports run no run
CREATE TABLE run_of AS SELECT source_id, max(id) AS run_id FROM runs GROUP BY source_id;
CREATE TABLE kind_types (kind_id smallint PRIMARY KEY, types text[] NOT NULL);
INSERT INTO kind_types VALUES
 (1, '{cultural,natural,mixed}'),
 (3, '{sculpture,fountain,religious-statue,equestrian-statue,street-art,clock,installation}'),
 (4, '{church,cathedral,chapel,monastery,mosque,temple,shrine,synagogue}'), (5, '{site,museum}'),
 (6, '{memorial,arch,column,obelisk,monument}'), (7, '{tower,clock-tower,bell-tower,observation-tower,minaret,pagoda}'),
 (8, '{bridge,aqueduct,dam,tunnel,lock}'), (9, '{square,street,promenade,stairway}');

-- ---------------------------------------------------------------- the plan (review-use-fixture/load.sql; its segments scaled by n)
-- At n = 25,000: places 1-1272 UNESCO sites, 1273-2172 their 900 components under the first 150, 2173-3072 the Rome
-- cluster of Places of worship, then the mix of the kind sources (the plan v4 and v5 were measured on).
SELECT round(1272 * :n / 25000.0)::int AS u_end, greatest(round(150 * :n / 25000.0), 1)::int AS nwholes \gset
SELECT :u_end + round(900 * :n / 25000.0)::int AS c_end \gset
SELECT :c_end + round(900 * :n / 25000.0)::int AS r_end \gset
CREATE TABLE cities (i int, lon float8, lat float8);
INSERT INTO cities VALUES (0,2.35,48.86),(1,-0.13,51.5),(2,13.4,52.52),(3,-3.7,40.42),(4,16.37,48.21),(5,14.42,50.08),(6,2.17,41.39),(7,4.9,52.37),(8,28.97,41.01),(9,23.73,37.98);

SELECT format('== the plan of the fixture: %s places (UNESCO 1-%s, components -%s under %s wholes, Rome -%s), batches of %s', :n, :u_end, :c_end, :nwholes, :r_end, :batch);
SELECT setseed(0.42);
CREATE TABLE gen AS
WITH b AS (SELECT n, random() r1, random() r2, random() r3, random() r4, random() r5, random() r6, random() r7, random() r8, random() r9 FROM generate_series(1, :n) n)
SELECT b.*, (CASE WHEN n <= :u_end THEN 1 WHEN n <= :c_end THEN 10 WHEN n <= :r_end THEN 4
                  ELSE (ARRAY[2,2,3,3,3,3,4,4,4,4,4,4,5,5,5,6,6,6,6,7,8,9])[1 + n % 22] END)::smallint AS src
  FROM b;
ALTER TABLE gen ADD PRIMARY KEY (n);
ALTER TABLE gen ADD src2 smallint, ADD src3 smallint, ADD lon float8, ADD lat float8, ADD whole int,
  ADD refused bool, ADD arrival_open bool, ADD change_open bool, ADD missing bool, ADD conflict bool, ADD danger bool, ADD history bool,
  ADD wline text, ADD cref text;
UPDATE gen SET
  src2 = CASE WHEN src <> 10 AND r1 < 0.5 THEN 12 END,
  src3 = CASE WHEN src = 1 AND r2 < 0.12 THEN 4
              WHEN n > :r_end AND r2 < 0.17 THEN CASE src WHEN 4 THEN 5 WHEN 5 THEN 4 WHEN 3 THEN 6 WHEN 6 THEN 3 WHEN 2 THEN 5 WHEN 7 THEN 6 WHEN 8 THEN 6 WHEN 9 THEN 3 END END,
  whole = CASE WHEN src = 10 THEN 1 + (n - (:u_end + 1)) % :nwholes END,
  refused = src BETWEEN 2 AND 9 AND r7 < 0.08,
  arrival_open = src BETWEEN 4 AND 9 AND r7 >= 0.08 AND r7 < CASE WHEN n BETWEEN :c_end + 1 AND :r_end THEN 0.18 ELSE 0.11 END,
  change_open = src BETWEEN 4 AND 9 AND r8 >= 0.25 AND r8 < 0.32,
  missing = src BETWEEN 2 AND 9 AND r9 < 0.005,
  conflict = r1 < 0.5 AND src <> 10 AND r9 >= 0.5 AND r9 < 0.51,
  danger = src = 1 AND r9 < 0.05,
  history = src BETWEEN 2 AND 9 AND r8 < 0.25;
UPDATE gen SET cref = whole || '-' || lpad(((n - (:u_end + 1)) / :nwholes + 1)::text, 3, '0') WHERE src = 10;
UPDATE gen SET wline = cref || '#1' WHERE src = 10;
UPDATE gen SET lon = 12.4964 + 8 * sqrt(r3) * cos(2 * pi() * r4) / (111.32 * cos(radians(41.9028))),
               lat = 41.9028 + 8 * sqrt(r3) * sin(2 * pi() * r4) / 111.32 WHERE n BETWEEN :c_end + 1 AND :r_end;
UPDATE gen g SET lon = c.lon + sqrt(-2 * ln(greatest(g.r5, 1e-9))) * cos(2 * pi() * g.r6) * 0.35,
                 lat = c.lat + sqrt(-2 * ln(greatest(g.r5, 1e-9))) * sin(2 * pi() * g.r6) * 0.35
  FROM cities c WHERE c.i = floor(g.r4 * 10)::int AND g.lon IS NULL AND g.src <> 10 AND g.r3 < 0.4;
UPDATE gen SET lon = -9 + 50 * r5, lat = 35 + 30 * r6 WHERE lon IS NULL AND src <> 10;
UPDATE gen g SET lon = w.lon + (g.r5 - 0.5) * 0.6, lat = w.lat + (g.r6 - 0.5) * 0.6 FROM gen w WHERE w.n = g.whole;
UPDATE gen SET lon = least(greatest(lon, -8.99), 40.99), lat = least(greatest(lat, 35.01), 64.99);

-- What each source states. kind: sources 2-9 (a kind's run); wd: Wikidata statements (12); whc: UNESCO (1);
-- part: World Heritage components (10). A skey starting with @ is computed per place. A single-valued field's key
-- is its slot: '' for these (R5-2); a many-valued field's tells its values apart.
CREATE TABLE fieldset (cls text, field text, skey text);
INSERT INTO fieldset VALUES
 ('kind','name',''),('kind','description',''),('kind','location',''),('kind','picture',''),('kind','subtitle',''),
 ('kind','wikipedia_url',''),('kind','website','w1'),('kind','stood',''),('kind','admission',''),('kind','type',''),('kind','tier',''),
 ('wd','name',''),('wd','picture',''),('wd','wikipedia_url',''),('wd','website','w1'),('wd','location',''),('wd','stood',''),('wd','editions',''),
 ('whc','name',''),('whc','description',''),('whc','location',''),('whc','picture',''),('whc','wikipedia_url',''),('whc','listed',''),
 ('whc','criterion','@c1'),('whc','criterion','@c2'),('whc','criterion','@c3'),('whc','area_ha',''),('whc','buffer_ha',''),('whc','type',''),
 ('part','name',''),('part','location',''),('part','picture',''),('part','part_of','@whole'),('part','component_ref','');

-- One batch's statements, as a run's writer sends them (the plan's places lo-hi). Sources 2-9 are gated (DEC-374):
-- their records arrive proposed and their values wait with them; the curator's answer accepts all but the arrivals
-- the plan leaves open, in the batch, as smoke.sql's helpers do.
-- (each statement sent as the client would: its own plan, with the batch's bounds as literals)
CREATE OR REPLACE FUNCTION perf_load_statements(lo int, hi int) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE replace(replace($s$INSERT INTO places (id) OVERRIDING SYSTEM VALUE SELECT n FROM gen WHERE n BETWEEN {lo} AND {hi}$s$, '{lo}', lo::text), '{hi}', hi::text);
  EXECUTE replace(replace($s$INSERT INTO identifiers (scheme, value, place_id)
SELECT 'whc', n::text, n FROM gen WHERE n BETWEEN {lo} AND {hi} AND src = 1
UNION ALL SELECT 'whc_line', wline, n FROM gen WHERE n BETWEEN {lo} AND {hi} AND src = 10
UNION ALL SELECT 'wikidata', 'Q' || n, n FROM gen WHERE n BETWEEN {lo} AND {hi} AND src <> 10$s$, '{lo}', lo::text), '{hi}', hi::text);
  EXECUTE replace(replace($s$INSERT INTO records (source_id, scheme, identifier_id, place_id, first_seen_run_id, last_seen_run_id)
SELECT s.src, so.id_scheme, i.id, g.n, ro.run_id, ro.run_id
  FROM gen g CROSS JOIN LATERAL (VALUES (g.src), (g.src2), (g.src3)) s(src)
  JOIN sources so ON so.id = s.src JOIN run_of ro ON ro.source_id = s.src
  JOIN identifiers i ON i.place_id = g.n AND i.scheme = so.id_scheme AND i.role = 'identifies'
 WHERE g.n BETWEEN {lo} AND {hi} AND s.src IS NOT NULL$s$, '{lo}', lo::text), '{hi}', hi::text);
  EXECUTE replace(replace($s$INSERT INTO claims (record_id, kind_id, field, statement_key)
SELECT r.id, CASE WHEN f.scope = 'membership' THEN so.kind_id END, fs.field,
       CASE fs.skey WHEN '@whole' THEN g.whole::text
                    WHEN '@c1' THEN (ARRAY['i','ii','iii','iv','v','vi','vii','viii','ix','x'])[1 + (g.n + 3) % 10]
                    WHEN '@c2' THEN (ARRAY['i','ii','iii','iv','v','vi','vii','viii','ix','x'])[1 + (g.n + 6) % 10]
                    WHEN '@c3' THEN (ARRAY['i','ii','iii','iv','v','vi','vii','viii','ix','x'])[1 + (g.n + 9) % 10]
                    ELSE fs.skey END
  FROM records r JOIN gen g ON g.n = r.place_id JOIN sources so ON so.id = r.source_id
  JOIN fieldset fs ON fs.cls = CASE r.source_id WHEN 1 THEN 'whc' WHEN 10 THEN 'part' WHEN 12 THEN 'wd' ELSE 'kind' END
  JOIN fields f ON f.name = fs.field
 WHERE r.place_id BETWEEN {lo} AND {hi}
   AND (fs.field <> 'type' OR EXISTS (SELECT 1 FROM kind_types kt WHERE kt.kind_id = coalesce(so.kind_id, 1)))
UNION ALL
SELECT r.id, 1, 'danger', '' FROM records r JOIN gen g ON g.n = r.place_id
 WHERE r.place_id BETWEEN {lo} AND {hi} AND r.source_id = 1 AND g.danger$s$, '{lo}', lo::text), '{hi}', hi::text);
  -- a quarter of the kind records said something else before (the history a card's pane reads)
  EXECUTE replace(replace($s$INSERT INTO claim_versions (claim_id, value_text, value_geom, credit, asserted_run_id)
SELECT c.id,
       CASE c.field WHEN 'name' THEN 'Place ' || g.n || ' (earlier)' WHEN 'description' THEN 'An earlier description of place ' || g.n
                    WHEN 'picture' THEN 'https://commons.wikimedia.org/wiki/Special:FilePath/Place_' || g.n || '_earlier.jpg' END,
       CASE c.field WHEN 'location' THEN ST_SetSRID(ST_MakePoint(g.lon + 0.01, g.lat), 4326) END,
       CASE c.field WHEN 'picture' THEN jsonb_build_object('author', 'Photographer ' || (g.n % 991), 'license', 'CC BY 4.0', 'licenseUrl', 'https://creativecommons.org/licenses/by/4.0/', 'detailsUrl', 'https://commons.wikimedia.org/wiki/File:Place_' || g.n || '_earlier.jpg') END,
       ro.run_id
  FROM claims c JOIN gen g ON g.n = c.place_id JOIN run_of ro ON ro.source_id = c.source_id
 WHERE c.place_id BETWEEN {lo} AND {hi} AND g.history AND c.source_id = g.src AND c.field IN ('name', 'description', 'picture', 'location')$s$, '{lo}', lo::text), '{hi}', hi::text);
  EXECUTE replace(replace($s$INSERT INTO claim_versions (claim_id, value_text, value_code, value_num, value_place_id, value_geom, credit, role, valid_from, asserted_run_id)
SELECT c.id,
       CASE c.field
         WHEN 'name' THEN 'Place ' || g.n || CASE c.source_id WHEN 12 THEN ' (Wikidata label)' WHEN 10 THEN ' (component)' ELSE '' END
         WHEN 'description' THEN 'A description of place ' || g.n || ' as its source writes it, long enough to be a real paragraph about the place and why a traveller goes there.'
         WHEN 'picture' THEN 'https://commons.wikimedia.org/wiki/Special:FilePath/Place_' || g.n || '_s' || c.source_id || '.jpg'
         WHEN 'subtitle' THEN 'Subtitle of ' || g.n
         WHEN 'wikipedia_url' THEN 'https://en.wikipedia.org/wiki/Place_' || g.n
         WHEN 'website' THEN 'https://example.org/place/' || g.n END,
       CASE c.field
         WHEN 'admission' THEN CASE WHEN g.refused AND c.source_id = g.src THEN 'refused' ELSE 'admitted' END
         WHEN 'type' THEN (SELECT kt.types[1 + g.n % cardinality(kt.types)] FROM kind_types kt WHERE kt.kind_id = c.kind_id)
         WHEN 'tier' THEN CASE WHEN g.n % 5 = 0 THEN 'surroundings' ELSE 'world' END
         WHEN 'criterion' THEN c.statement_key
         WHEN 'component_ref' THEN g.cref END,
       CASE c.field WHEN 'area_ha' THEN 10 + g.n % 5000 WHEN 'buffer_ha' THEN 100 + g.n % 9000 WHEN 'editions' THEN 1 + floor(g.r5 * 120) END,
       CASE c.field WHEN 'part_of' THEN g.whole END,
       CASE c.field WHEN 'location' THEN ST_SetSRID(ST_MakePoint(g.lon + (c.source_id % 3) * 0.0001, g.lat), 4326) END,
       CASE c.field WHEN 'picture' THEN jsonb_build_object('author', 'Photographer ' || (g.n % 997), 'license', 'CC BY-SA 4.0', 'licenseUrl', 'https://creativecommons.org/licenses/by-sa/4.0/', 'detailsUrl', 'https://commons.wikimedia.org/wiki/File:Place_' || g.n || '_s' || c.source_id || '.jpg') END,
       CASE c.field WHEN 'part_of' THEN 'component' END,
       CASE c.field WHEN 'stood' THEN (1100 + g.n % 900)::text WHEN 'listed' THEN (1978 + g.n % 46)::text WHEN 'danger' THEN '2010' END,
       ro.run_id
  FROM claims c JOIN gen g ON g.n = c.place_id JOIN run_of ro ON ro.source_id = c.source_id
 WHERE c.place_id BETWEEN {lo} AND {hi}$s$, '{lo}', lo::text), '{hi}', hi::text);
  -- the curator answered the gated arrivals, all but the ones still open
  EXECUTE replace(replace($s$UPDATE records r SET status = 'accepted', decided_by = 1
  FROM gen g WHERE g.n = r.place_id AND r.place_id BETWEEN {lo} AND {hi} AND r.status = 'proposed'
   AND NOT (g.arrival_open AND r.source_id = g.src)$s$, '{lo}', lo::text), '{hi}', hi::text);
  -- a later run's changes held for a curator (the gate makes them proposed)
  EXECUTE replace(replace($s$INSERT INTO claim_versions (claim_id, value_text, asserted_run_id)
SELECT c.id, 'Proposed name of place ' || g.n, ro.run_id
  FROM claims c JOIN gen g ON g.n = c.place_id JOIN run_of ro ON ro.source_id = c.source_id
  JOIN records r ON r.id = c.record_id AND r.status = 'accepted'
 WHERE c.place_id BETWEEN {lo} AND {hi} AND g.change_open AND c.source_id = g.src AND c.field = 'name'$s$, '{lo}', lo::text), '{hi}', hi::text);
  EXECUTE replace(replace($s$UPDATE records r SET missing_since = now() - interval '20 days'
  FROM gen g WHERE g.n = r.place_id AND g.missing AND r.source_id = g.src AND r.place_id BETWEEN {lo} AND {hi}$s$, '{lo}', lo::text), '{hi}', hi::text);
  EXECUTE replace(replace($s$INSERT INTO questions (ask, place_id, record_id, opener, opened_run_id)
SELECT 'missing', r.place_id, r.id, 'run', r.last_seen_run_id FROM records r JOIN gen g ON g.n = r.place_id
 WHERE g.missing AND r.source_id = g.src AND r.place_id BETWEEN {lo} AND {hi}$s$, '{lo}', lo::text), '{hi}', hi::text);
  EXECUTE replace(replace($s$INSERT INTO questions (ask, place_id, other_place_id, basis, opener)
SELECT 'pair', g.n, g.n + 1, 'similar', 'pass' FROM gen g WHERE g.conflict AND g.n BETWEEN {lo} AND {hi} - 1 AND g.src <> 10$s$, '{lo}', lo::text), '{hi}', hi::text);
END $f$;

-- The load: each batch committed (and settled) as one run would, then ANALYZE (a driver's own, unless the lane asks for
-- none: the model's rule is the statement triggers', which read again each table a statement outgrew). The fame
-- after-step is a run's end, never a batch's: it is measured once after the load (F, below).
CREATE OR REPLACE PROCEDURE perf_load(total int, batch int, driver_analyzes boolean DEFAULT true, from_place int DEFAULT 1) LANGUAGE plpgsql AS $p$
DECLARE
  lo int := from_place;
  hi int;
  t0 timestamptz; t1 timestamptz; t2 timestamptz; t3 timestamptz;
BEGIN
  WHILE lo <= total LOOP
    hi := least(lo + batch - 1, total);
    t0 := clock_timestamp();
    PERFORM perf_load_statements(lo, hi);
    t1 := clock_timestamp();
    COMMIT;
    t2 := clock_timestamp();
    IF driver_analyzes THEN
      ANALYZE;
    END IF;
    t3 := clock_timestamp();
    INSERT INTO perf_out (line) VALUES (format('LOAD places %s-%s | statements %s ms | commit (settle) %s ms | ANALYZE %s ms',
      lo, hi, msd(t0, t1), msd(t1, t2), msd(t2, t3)));
    COMMIT;
    lo := hi + 1;
  END LOOP;
END $p$;

-- The refill lane (-v refill=1): the plan loaded in batches, each committed (and settled) as a run commits its own,
-- on statistics read while the catalogue's tables were empty (the state a database-wide ANALYZE leaves a fresh
-- catalogue in: vacuumdb --analyze after an upgrade or a restore, and a vacuum after a first import that rolled back),
-- and with no ANALYZE of the driver's own: the first batch's statements write claim_versions on statistics that read it
-- as empty, which their first statement clears and each statement that outgrows them reads again (follow_statistics()),
-- so each batch's commit plans on what the batch wrote, the first batch's whatever its size. A trigger's lookup planned on the empty table and kept
-- would scan it for every row of the batch that planned it (108.6 s of the first batch's statements at n = 25,000 in
-- batches of 3,000, against 4.2 s). Every batch is measured, the first and those after it. The lane fails when the batches' commits exceed their budget (refill_budget_ms, by
-- default 4.8 ms a place, 120 s at n = 25,000) or their statements exceed theirs (refill_statements_budget_ms, by
-- default 4.0 ms a place, 100 s: about twice what the batches of 3,000 take, under what one scanning batch adds), then
-- stops: the rest of perf reads the load with a driver's ANALYZE.
\if :{?refill}
\if :{?refill_budget_ms}
\else
SELECT (:n * 4.8)::int AS refill_budget_ms \gset
\endif
\if :{?refill_statements_budget_ms}
\else
SELECT (:n * 4.0)::int AS refill_statements_budget_ms \gset
\endif
CREATE OR REPLACE FUNCTION perf_refill_check(n int, budget numeric, statements_budget numeric) RETURNS text LANGUAGE plpgsql AS $r$
DECLARE s numeric; c numeric;
BEGIN
  SELECT sum((regexp_match(line, '\| statements ([0-9.]+) ms'))[1]::numeric), sum((regexp_match(line, 'commit \(settle\) ([0-9.]+) ms'))[1]::numeric) INTO s, c
    FROM perf_out WHERE line LIKE 'LOAD places %';
  IF s IS NULL OR s > statements_budget THEN
    RAISE EXCEPTION 'CHECK refill: the statements of the batches of % places took % ms, over their budget of % ms', n, s, statements_budget;
  END IF;
  IF c IS NULL OR c > budget THEN
    RAISE EXCEPTION 'CHECK refill: the commits of the batches of % places took % ms, over their budget of % ms', n, c, budget;
  END IF;
  RETURN format('CHECK refill: the statements of the batches of %s places took %s ms, within their budget of %s ms; the commits %s ms, within their budget of %s ms | records %s | statements %s | queue %s', n, s, statements_budget, c, budget,
    (SELECT count(*) FROM records), (SELECT count(*) FROM claims),
    (SELECT string_agg(ask || ' ' || k, ', ' ORDER BY ask) FROM (SELECT ask, count(*) k FROM queue GROUP BY ask) q));
END $r$;
ANALYZE places, identifiers, records, claims, claim_versions, memberships, place_bricks, place_canon, placement_asks;
\echo == refill: the plan in batches on statistics read empty, no ANALYZE of the driver itself
-- past both budgets and a minute the load is cancelled, so a plan that grows with the square of n fails the lane in
-- minutes, not hours
SELECT (:refill_statements_budget_ms + :refill_budget_ms + 60000)::int AS refill_timeout_ms \gset
SET statement_timeout = :refill_timeout_ms;
CALL perf_load(:n, :batch, false);
RESET statement_timeout;
SELECT perf_lines();
SELECT perf_refill_check(:n, :refill_budget_ms, :refill_statements_budget_ms);
-- The first batch (-v first_batch=1, with n = batch: the whole load one batch on a fresh database). A batch of 1,000
-- places is within 3 s, its statements and its commit together; a larger one is held to its size, not to the clock: run
-- after the batch of 1,000 with that run's figures (-v first_ref_statements_ms, -v first_ref_commit_ms), its statements
-- and its commit each within 3.3 times theirs for 3,000 places (the ratio of the sizes, 3, and a tenth for the noise of
-- one run), so a plan that grows with the square of the batch fails it. The floor of a batch is the version gate's row
-- trigger (about 25 us a version, 47,906 versions in a batch of 3,000), the foreign-key checks and the inserts with
-- their indexes; the commit is the settle.
\if :{?first_batch}
\if :{?first_ref_statements_ms}
\else
\set first_ref_statements_ms ''
\set first_ref_commit_ms ''
\endif
CREATE OR REPLACE FUNCTION perf_first_batch_check(n int, ref_s text, ref_c text) RETURNS text LANGUAGE plpgsql AS $r$
DECLARE s numeric; c numeric; k numeric;
BEGIN
  SELECT (regexp_match(line, '\| statements ([0-9.]+) ms'))[1]::numeric, (regexp_match(line, 'commit \(settle\) ([0-9.]+) ms'))[1]::numeric INTO s, c
    FROM perf_out WHERE line LIKE 'LOAD places 1-%' LIMIT 1;
  IF s IS NULL OR c IS NULL THEN
    RAISE EXCEPTION 'CHECK first batch: no first batch was measured';
  END IF;
  IF coalesce(ref_s, '') = '' THEN
    IF n > 1000 OR s + c > 3000 THEN
      RAISE EXCEPTION 'CHECK first batch: % places took % ms (statements % + commit %), over 3,000 ms for a batch of at most 1,000', n, s + c, s, c;
    END IF;
    RETURN format('CHECK first batch: %s places in %s ms (statements %s + commit %s), within 3,000 ms', n, s + c, s, c);
  END IF;
  k := 3.3 * n / 3000;
  IF s > k * ref_s::numeric OR c > k * ref_c::numeric THEN
    RAISE EXCEPTION 'CHECK first batch: % places took statements % ms and commit % ms, over % times the batch of 1,000 (% and % ms)', n, s, c, k, ref_s, ref_c;
  END IF;
  RETURN format('CHECK first batch: %s places in statements %s ms and commit %s ms, %s and %s times the batch of 1,000 (within %s)', n, s, c,
                round(s / ref_s::numeric, 2), round(c / ref_c::numeric, 2), round(k, 2));
END $r$;
SELECT perf_first_batch_check(:n, :'first_ref_statements_ms', :'first_ref_commit_ms');
\endif
\quit
\endif

\echo == load: the plan in batches, each committed (and settled) as one run would, ANALYZE between
CALL perf_load(:n - :work_held, :batch);
SELECT perf_lines();
-- F the fame after-step as the application runs it (ADR-0172): once after a run of a crowded kind. Every crowded kind
-- but the largest is scored as its run's end scores it; the largest is scored while a curator's write in that kind (a
-- held change of one of its places accepted, as W5) is sent beside it. The step holds the kind's crowding lock to its
-- commit, which settles every membership whose score moved, and the write's commit settles its place under the same
-- lock, so it waits for the step: its wall time is what a curator sees once a run of the kind ends. The write's wall
-- time is held to fame_budget_ms (5,000 ms unless given), read after the last line as the readers' budgets are.
\if :{?fame_budget_ms}
\else
\set fame_budget_ms 5000
\endif
\if :{?load_only}
\else
SELECT m.kind_id AS fame_kind, count(*) AS fame_kind_n FROM memberships m JOIN kinds k ON k.id = m.kind_id AND k.crowd_limit IS NOT NULL
 GROUP BY m.kind_id ORDER BY count(*) DESC, m.kind_id LIMIT 1 \gset
CREATE TABLE fame_plan (kind int NOT NULL, version_id int NOT NULL, start_at timestamptz NOT NULL);
CREATE TABLE fame_log (tag text, t0 timestamptz, t1 timestamptz, t2 timestamptz, n int);
CREATE OR REPLACE PROCEDURE fame_rest(skip int) LANGUAGE plpgsql AS $p$
DECLARE
  k int;
  n int;
  t0 timestamptz;
BEGIN
  FOR k IN SELECT id FROM kinds WHERE crowd_limit IS NOT NULL AND id <> skip ORDER BY id LOOP
    t0 := clock_timestamp();
    n := t_score_fame(k);
    COMMIT;
    INSERT INTO perf_out (line) VALUES (format('WRITE F the fame after-step of kind %s, after its run | with its commit (settle) %s ms | %s memberships rescored',
      k, msd(t0, clock_timestamp()), n));
    COMMIT;
  END LOOP;
END $p$;
CREATE OR REPLACE PROCEDURE fame_session(tag text) LANGUAGE plpgsql AS $p$
DECLARE
  f fame_plan;
  n int := 1;
  t0 timestamptz; t1 timestamptz; t2 timestamptz;
BEGIN
  SELECT * INTO f FROM fame_plan;
  -- the curator answers a moment after the step began, so the step already holds the kind's lock
  PERFORM pg_sleep_until(f.start_at + CASE WHEN tag = 'curator' THEN interval '100 milliseconds' ELSE interval '0' END);
  t0 := clock_timestamp();
  IF tag = 'step' THEN
    n := t_score_fame(f.kind);
  ELSE
    UPDATE claim_versions SET status = 'accepted', decided_by = 1 WHERE id = f.version_id;
  END IF;
  t1 := clock_timestamp();
  COMMIT;
  t2 := clock_timestamp();
  INSERT INTO fame_log VALUES (tag, t0, t1, t2, n);
  COMMIT;
END $p$;
CALL fame_rest(:fame_kind);
SELECT perf_lines();
INSERT INTO fame_plan
SELECT :fame_kind, q.version_id, clock_timestamp() + interval '3 seconds' FROM queue q
 WHERE q.ask = 'change' AND EXISTS (SELECT 1 FROM memberships m WHERE m.place_id = q.place_id AND m.kind_id = :fame_kind)
 ORDER BY q.asked_at DESC, q.version_id LIMIT 1;
SELECT count(*) = 1 AS fame_has_write FROM fame_plan \gset
\if :fame_has_write
\! psql -X -q -U postgres -d perf -c "CALL fame_session('step')" > /tmp/fame_step.out 2>&1 & psql -X -q -U postgres -d perf -c "CALL fame_session('curator')" > /tmp/fame_cur.out 2>&1 & wait
SELECT format('CHECK F the clients said: step %s, curator %s', coalesce(nullif(btrim(pg_read_file('/tmp/fame_step.out')), ''), 'nothing'),
  coalesce(nullif(btrim(pg_read_file('/tmp/fame_cur.out')), ''), 'nothing'));
SELECT format('WRITE F the fame after-step of the largest crowded kind (%s, %s memberships), after its run | statements %s ms | commit (settle) %s ms | %s memberships rescored',
  :fame_kind, :fame_kind_n, msd(s.t0, s.t1), msd(s.t1, s.t2), s.n) AS fame_step FROM fame_log s WHERE s.tag = 'step' \gset
SELECT format('WRITE F a curator''s write in that kind beside it (a held change accepted) | %s ms | statements %s ms, commit (settle) %s ms, of which waiting on the step''s commit %s ms',
  msd(c.t0, c.t2), msd(c.t0, c.t1), msd(c.t1, c.t2), greatest(msd(c.t1, s.t2), 0)) AS fame_curator
  FROM fame_log c, fame_log s WHERE c.tag = 'curator' AND s.tag = 'step' \gset
\else
SELECT 'CHECK F no held change in the largest crowded kind' AS fame_step,
       'WRITE F a curator''s write in that kind beside it | 0 ms | not measured: no held change in the kind' AS fame_curator \gset
\endif
SELECT :'fame_step' UNION ALL SELECT :'fame_curator';
-- R a rule re-applied to a whole kind (targets.md § 6): the largest crowded kind's limit raised by one, then set back,
-- each a register change that commits at once and names the kind's places (mark_register()), then the worker's batches
-- (settle_later_batch(200), a transaction each, ADR-0122, sized so a batch holds the placement lock under about 300 ms),
-- timed, while a curator's write in the kind (a held change
-- accepted, as W5) is sent a second after the first batch starts: it waits for one batch's commit at most
CREATE TABLE rule_log (tag text, n int, t0 timestamptz, t1 timestamptz, t2 timestamptz);
CREATE OR REPLACE PROCEDURE rule_worker(tag text) LANGUAGE plpgsql AS $p$
DECLARE
  k int;
  t0 timestamptz; t1 timestamptz;
BEGIN
  LOOP
    t0 := clock_timestamp();
    k := settle_later_batch(200);
    t1 := clock_timestamp();
    COMMIT;
    INSERT INTO rule_log VALUES (tag, k, t0, t1, clock_timestamp());
    COMMIT;
    EXIT WHEN k = 0;
  END LOOP;
END $p$;
CREATE OR REPLACE PROCEDURE rule_curator() LANGUAGE plpgsql AS $p$
DECLARE
  v int := (SELECT version_id FROM rule_plan);
  t0 timestamptz; t1 timestamptz;
BEGIN
  PERFORM pg_sleep(1);
  t0 := clock_timestamp();
  UPDATE claim_versions SET status = 'accepted', decided_by = 1 WHERE id = v;
  t1 := clock_timestamp();
  COMMIT;
  INSERT INTO rule_log VALUES ('curator', 1, t0, t1, clock_timestamp());
  COMMIT;
END $p$;
SELECT crowd_limit AS rule_limit FROM kinds WHERE id = :fame_kind \gset
CREATE TABLE rule_plan AS
SELECT q.version_id FROM queue q
 WHERE q.ask = 'change' AND EXISTS (SELECT 1 FROM memberships m WHERE m.place_id = q.place_id AND m.kind_id = :fame_kind)
 ORDER BY q.asked_at DESC, q.version_id LIMIT 1;
SELECT count(*) = 1 AS rule_has_write FROM rule_plan \gset
SELECT clock_timestamp() AS t0 \gset
UPDATE kinds SET crowd_limit = crowd_limit + 1 WHERE id = :fame_kind;
SELECT format('%s', ms(:'t0', clock_timestamp()::text)) AS rule_change_ms, (SELECT count(*) FROM settle_later) AS rule_named \gset
\if :rule_has_write
\! psql -X -q -U postgres -d perf -c "CALL rule_worker('raised')" > /tmp/rule_w.out 2>&1 & psql -X -q -U postgres -d perf -c "CALL rule_curator()" > /tmp/rule_c.out 2>&1 & wait
\else
CALL rule_worker('raised');
\endif
UPDATE kinds SET crowd_limit = :rule_limit WHERE id = :fame_kind;
CALL rule_worker('restored');
SELECT format('WRITE R a rule re-applied to the largest crowded kind (%s, its limit %s): the change with its commit %s ms | %s places named | the worker: %s batches of 200, each with its commit p95 %s ms, max %s ms, %s ms in all',
  :fame_kind, x.tag, CASE WHEN x.tag = 'raised' THEN :'rule_change_ms' ELSE '-' END, :rule_named, x.n, x.p95, x.mx, x.total)
  FROM (SELECT tag, count(*) FILTER (WHERE n > 0) AS n,
               round(percentile_cont(0.95) WITHIN GROUP (ORDER BY extract(epoch FROM t2 - t0) * 1000)::numeric, 1) AS p95,
               round(max(extract(epoch FROM t2 - t0) * 1000)::numeric, 1) AS mx,
               round(extract(epoch FROM max(t2) - min(t0)) * 1000::numeric, 1) AS total
          FROM rule_log WHERE tag IN ('raised', 'restored') GROUP BY tag) x ORDER BY x.tag;
SELECT coalesce((SELECT format('WRITE R a curator''s write in that kind beside the worker (a held change accepted) | %s ms | statements %s ms, commit %s ms; the clients said: %s %s',
  msd(c.t0, c.t2), msd(c.t0, c.t1), msd(c.t1, c.t2), coalesce(nullif(btrim(pg_read_file('/tmp/rule_w.out')), ''), 'nothing'), coalesce(nullif(btrim(pg_read_file('/tmp/rule_c.out')), ''), 'nothing'))
  FROM rule_log c WHERE c.tag = 'curator'), 'WRITE R a curator''s write in that kind beside the worker | 0 ms | not measured: no held change in the kind');
SELECT 'CHECK R nothing left for the worker: ' || count(*) FROM settle_later;
\endif
-- -v load_only=1: the load's lines alone (measure-r1310.sh reads them)
\if :{?load_only}
\quit
\endif

-- past the plan's last place, so a place made later never takes the id of one the workload lane holds back
SELECT setval(pg_get_serial_sequence('places', 'id'), (SELECT max(n) FROM gen)) AS places_seq \gset
ANALYZE;
SELECT format('CHECK volume | places %s | records %s (proposed %s) | statements %s | versions %s (current %s, proposed %s) | memberships offered today %s, crowded %s | place_bricks %s | whole_leaves %s',
  (SELECT count(*) FROM places), (SELECT count(*) FROM records), (SELECT count(*) FROM records WHERE status = 'proposed'),
  (SELECT count(*) FROM claims), (SELECT count(*) FROM claim_versions), (SELECT count(*) FROM claim_versions WHERE retracted_at IS NULL),
  (SELECT count(*) FROM claim_versions WHERE status = 'proposed' AND retracted_at IS NULL),
  (SELECT count(*) FROM memberships WHERE offered_days @> (SELECT today_day())), (SELECT count(*) FROM memberships WHERE crowded),
  (SELECT count(*) FROM place_bricks), (SELECT count(*) FROM whole_leaves));
SELECT format('CHECK volume, round 7 | memberships with a fame %s of %s admitted | place_canon %s rows | settles so far %s | database %s',
  (SELECT count(*) FROM membership_fame WHERE fame IS NOT NULL), (SELECT count(*) FROM memberships WHERE state = 'admitted'),
  (SELECT count(*) FROM place_canon), (SELECT coalesce(pg_stat_get_function_calls(f), 0) + coalesce(pg_stat_get_xact_function_calls(f), 0) FROM (SELECT 'settle(int[], int[])'::regprocedure::oid AS f) x), pg_size_pretty(pg_database_size(current_database())));
SELECT format('CHECK volume, round 8 | place_view_regions %s rows (offered %s, fallback %s, scope %s) | place_canon offered %s, fallback %s, scope %s',
  (SELECT count(*) FROM place_view_regions), (SELECT count(*) FROM place_view_regions WHERE listing = 'offered'),
  (SELECT count(*) FROM place_view_regions WHERE listing = 'fallback'), (SELECT count(*) FROM place_view_regions WHERE listing = 'scope'),
  (SELECT count(*) FROM place_canon WHERE listing = 'offered'), (SELECT count(*) FROM place_canon WHERE listing = 'fallback'),
  (SELECT count(*) FROM place_canon WHERE listing = 'scope'));
SELECT format('CHECK placement through the bricks after the load (the mirror): %s', canon_check(1::smallint));
SELECT 'CHECK queue | ' || string_agg(ask || ' ' || n, ', ' ORDER BY ask) FROM (SELECT ask, count(*) n FROM queue GROUP BY ask) q;
SELECT format('CHECK a serial whole has no dot: %s of %s wholes have a location', count(*) FILTER (WHERE location IS NOT NULL), count(*)) FROM places WHERE has_parts;
SELECT 'CHECK crowding after the load equals a recount: ' || string_agg(crowd_check(id), '; ' ORDER BY id) FROM kinds WHERE crowd_limit IS NOT NULL;
SELECT :c_end + 28 AS rome_card, :r_end + 28 AS hist_card \gset

-- ---------------------------------------------------------------- visits: a traveller of 1,000 places, 200 of 125
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000000003', 'traveller', 'user') RETURNING id AS traveller \gset
INSERT INTO users (uuid, display_name, role) SELECT md5('perf user ' || i)::uuid, 'user ' || i, 'user' FROM generate_series(0, 199) i;
SELECT id AS user7 FROM users WHERE display_name = 'user 7' \gset
SELECT clock_timestamp() AS t0 \gset
-- a place a reader sees takes a tick (visits_fit): one offered today, never one whose arrival still waits
INSERT INTO visits (user_id, place_id) SELECT :traveller, p.id FROM places p WHERE p.id % 25 = 0 AND p.merged_into_id IS NULL
   AND EXISTS (SELECT 1 FROM memberships m WHERE m.place_id = p.id AND m.offered_days @> (SELECT today_day()));
INSERT INTO visits (user_id, place_id)
SELECT u.id, p.id FROM users u JOIN places p ON p.id % 200 = substr(u.display_name, 6)::int AND p.merged_into_id IS NULL
 WHERE u.display_name LIKE 'user %' AND EXISTS (SELECT 1 FROM memberships m WHERE m.place_id = p.id AND m.offered_days @> (SELECT today_day()));
SELECT format('CHECK visits: %s, the traveller''s %s, user 7''s %s (written in %s ms)', (SELECT count(*) FROM visits),
  (SELECT count(*) FROM visits WHERE user_id = :traveller), (SELECT count(*) FROM visits WHERE user_id = :user7), ms(:'t0', clock_timestamp()::text));
ANALYZE;

-- ---------------------------------------------------------------- reads: what a visitor's and a curator's screens ask
-- A reader passes the day it reads (today_day() is only the default a reader of today passes), so each read below
-- carries the day as a literal, as a bound parameter would. Rome lies in the fixture country CI (11..13 E, 41..44 N).
SELECT (SELECT today_day()) AS today \gset
-- the cell whose ground holds most places (a leaf held whole stores no brick, V07: read from the stored pairs)
SELECT pv.region_id AS cell FROM place_view_regions pv JOIN regions g ON g.id = pv.region_id AND g.parent_region_id = :root
 WHERE pv.cause IN ('point', 'line', 'outline') GROUP BY 1 ORDER BY count(DISTINCT pv.place_id) DESC, 1 LIMIT 1 \gset
SELECT id AS cont2 FROM regions WHERE world_view_id = :wv_cont AND name = 'Continent 2' \gset
SELECT 'CHECK the busiest cell: ' || region_line(:cell) || '; the continent of Rome: ' || region_line(:cont2) || '; the grid''s root: ' || region_line(:root);

SELECT bench('R1 by-region list, the busiest cell, page of 500, full row', page_q('t_region_places(' || :cell || ')', :today));
SELECT bench('R1b the same page, each row''s countries under the reader''s point of view (the mirror''s)', page_q('t_region_places(' || :cell || ')', :today, 'neutral_pov()'));
SELECT bench('R1c by-region list of a country under the mirror''s point of view (CI), page of 500, its countries', page_q('country_places(''CI'')', :today, 'neutral_pov()'));
SELECT bench('R2 by-region list, a continent (fifty countries), page of 500, full row', page_q('t_region_places(' || :cont2 || ')', :today));
SELECT bench('R2b by-region list, the grid''s root (every cell), page of 500, full row', page_q('t_region_places(' || :root || ')', :today));
SELECT format('CHECK R1 the page shows the rows the long way reads (md5 of every column a card draws:rows): the busiest cell %s, the long way %s; the continent %s, %s; the root %s, %s',
  page_sig(page_q('t_region_places(' || :cell || ')', :today)), page_sig(page_long('t_region_places(' || :cell || ')', :today)),
  page_sig(page_q('t_region_places(' || :cont2 || ')', :today)), page_sig(page_long('t_region_places(' || :cont2 || ')', :today)),
  page_sig(page_q('t_region_places(' || :root || ')', :today)), page_sig(page_long('t_region_places(' || :root || ')', :today)));
-- UV9-07: the leaves are counted for the wholes the page shows, never for every row it reads
SELECT format('CHECK R2b over the root''s %s pairs, the page reads memberships %s times and whole_leaves %s times, for %s (the long way: %s and %s)',
  (SELECT count(*) FROM t_region_places(:root) x),
  plan_loops(page_q('t_region_places(' || :root || ')', :today), 'memberships'), plan_loops(page_q('t_region_places(' || :root || ')', :today), 'whole_leaves'),
  page_rows(page_q('t_region_places(' || :root || ')', :today)),
  plan_loops(page_long('t_region_places(' || :root || ')', :today), 'memberships'), plan_loops(page_long('t_region_places(' || :root || ')', :today), 'whole_leaves'));
-- the tree's counts: every cell's places by kind, as region_places lists them, from the stored pair alone
-- (view_counts, V03)
SELECT bench('R3 counts, every cell x kinds, as the list counts them (view_counts)', 'SELECT * FROM view_counts(' || :wv || ', ' || :root || ', int4range(' || :today || ', ' || :today || ', ''[]''))');
SELECT format('CHECK R3 the counts equal the list: %s of %s cells count as many places of each kind as region_places lists (%s places listed in the cells)',
  count(*) FILTER (WHERE a IS NOT DISTINCT FROM b), count(*), sum(n))
  FROM (WITH vc AS MATERIALIZED (SELECT * FROM view_counts(:wv, :root, int4range(:today, :today, '[]')))
        SELECT g.id,
               (SELECT array_agg(vc.kind_id || ':' || vc.places ORDER BY vc.kind_id) FROM vc WHERE vc.region_id = g.id) a,
               (SELECT array_agg(x.kind_id || ':' || x.n ORDER BY x.kind_id) FROM (
                  SELECT k.kind_id, count(DISTINCT rp.place_id) n FROM t_region_places(g.id, int4range(:today, :today, '[]')) rp
                   CROSS JOIN LATERAL offered_kinds(rp.place_id, int4range(:today, :today, '[]')) k GROUP BY k.kind_id) x) b,
               (SELECT count(DISTINCT rp.place_id) FROM t_region_places(g.id, int4range(:today, :today, '[]')) rp) n
          FROM regions g WHERE g.parent_region_id = :root) z;
-- R1 and R1b on a cell of round 8's size: round 8's busiest cell listed 143 places (its page read 143 rows), the
-- fixture's lists 502 since a membership with no fame signal crowds nothing (ADR-0055). The grid's cell listing the
-- number of places nearest 143, read by the same page, so the readers are compared on the rows round 8 read. R2, R2b
-- and R3 need no such cell: their regions list no more than round 8's did (its continent 6,651 places, its root 24,718,
-- and R3 the same 378 cells in 3,048 rows), so they are compared with round 8 as they stand.
SELECT g.id AS cell8 FROM regions g CROSS JOIN LATERAL t_region_places(g.id) rp
 WHERE g.parent_region_id = :root GROUP BY g.id ORDER BY abs(count(DISTINCT rp.place_id) - 143), g.id LIMIT 1 \gset
SELECT 'CHECK the cell of round 8''s size: ' || region_line(:cell8);
SELECT bench('R1-8 by-region list, the cell of round 8''s size, page of 500, full row', page_q('t_region_places(' || :cell8 || ')', :today));
SELECT bench('R1b-8 the same page, each row''s countries under the reader''s point of view (the mirror''s)', page_q('t_region_places(' || :cell8 || ')', :today, 'neutral_pov()'));
-- R3 against round 8's own reader on this database: round 8's view_counts (one join of the pair and the memberships,
-- the offered predicate spelled inline, by kind only, no total line), so R3's distance to round 8's figure is split
-- into what the data and the engine cost (R3-r8 against round 8's 21.3 ms) and what the reader costs (R3 against R3-r8)
CREATE OR REPLACE FUNCTION perf_r3_r8(world_view int, parent int, on_day int) RETURNS TABLE (region_id int, kind_id int, places bigint)
LANGUAGE sql STABLE AS $f$
  SELECT g.id, m.kind_id::int, count(DISTINCT pv.place_id)
    FROM regions g JOIN place_view_regions pv ON pv.region_id = g.id AND pv.listing = 'offered' AND pv.days @> on_day
    JOIN memberships m ON m.place_id = pv.place_id AND m.offered_days @> on_day AND NOT m.crowded
   WHERE g.world_view_id = world_view AND g.parent_region_id IS NOT DISTINCT FROM parent AND NOT g.ended
   GROUP BY 1, 2 $f$;
SELECT format('CHECK R3-r8 round 8''s reader counts what view_counts counts by kind: %s rows, %s differ',
  (SELECT count(*) FROM perf_r3_r8(:wv, :root, :today)),
  (SELECT count(*) FROM ((SELECT * FROM view_counts(:wv, :root, int4range(:today, :today, '[]')) EXCEPT ALL SELECT * FROM perf_r3_r8(:wv, :root, :today))
                         UNION ALL (SELECT * FROM perf_r3_r8(:wv, :root, :today) EXCEPT ALL SELECT * FROM view_counts(:wv, :root, int4range(:today, :today, '[]')))) d));
SELECT bench('R3-r8 round 8''s reader on this database: by kind only, the predicate spelled inline (no total line)', 'SELECT * FROM perf_r3_r8(' || :wv || ', ' || :root || ', ' || :today || ')');
-- V9-09: the statements on a view's region of every place, its ids read as a table once (round 8 measured the
-- placement of 12,000 places at 38.7 s here, an index rescanned with the id array 23,992 times)
SELECT bench('V9-09 the view statements of every place''s id (view_statements, the ids a table)', 'SELECT count(*) FROM view_statements(ARRAY(SELECT id FROM places))');
-- the state R4's probes read: its plan probes memberships once a place in the box, so its time moves with the dead rows
-- settle's rewrites leave until autovacuum has read the table
SELECT 'CHECK the tables R4 reads (dead rows, autovacuum''s runs so far): ' || string_agg(format('%s %s live, %s dead, %s autovacuums', relname, n_live_tup, n_dead_tup, autovacuum_count), '; ' ORDER BY relname)
  FROM pg_stat_user_tables WHERE relname IN ('memberships', 'places');
SELECT bench('R4 markers, a 16.5 x 8 degree box (western Europe)', replace($q$
SELECT p.id, round(ST_X(p.location)::numeric, 5) lon, round(ST_Y(p.location)::numeric, 5) lat, p.name, m.kind_id, m.type
  FROM places p
  JOIN LATERAL (SELECT m.kind_id, m.type FROM memberships m
                 WHERE m.place_id = p.id AND m.offered_days @> TODAY AND NOT m.crowded ORDER BY m.kind_id LIMIT 1) m ON true
 WHERE p.location && ST_MakeEnvelope(-1, 45, 15.5, 53, 4326) $q$, 'TODAY', :'today'));
SELECT bench('R5 card of a serial site (place 6): its shown statements', $q$
SELECT field, kind_id, source_id, value_text, value_code, value_num, value_place_id, ST_AsGeoJSON(value_geom) g, credit, valid
  FROM shown_claims WHERE place_id = 6 $q$);
SELECT bench('R5b card of a serial site (place 6): memberships, parts today, open questions', replace($q$
SELECT (SELECT json_agg(m) FROM memberships m WHERE m.place_id = 6),
       (SELECT count(*) FROM whole_leaves WHERE whole_id = 6 AND leaf_days @> TODAY),
       (SELECT json_agg(q) FROM queue q WHERE q.place_id = 6) $q$, 'TODAY', :'today'));
SELECT bench('R5c card of a place in Rome (' || :rome_card || '): its shown statements', $q$
SELECT field, kind_id, source_id, value_text, value_code, value_num, value_place_id, ST_AsGeoJSON(value_geom) g, credit, valid
  FROM shown_claims WHERE place_id = $q$ || :rome_card);
SELECT bench('R5d card history pane (place ' || :hist_card || '): every version of every statement', $q$
SELECT c.field, c.source_id, v.status, v.value_text, v.asserted_at, v.retracted_at
  FROM claims c JOIN claim_versions v ON v.claim_id = c.id WHERE c.place_id = $q$ || :hist_card || ' ORDER BY c.field, v.id');
SELECT bench('R6 review page: the 50 oldest open items, with the place and the value proposed and shown', $q$
WITH pg AS MATERIALIZED (SELECT * FROM queue ORDER BY asked_at, ask, coalesce(version_id, question_id, record_id) LIMIT 50)
SELECT pg.ask, pg.place_id, coalesce(p.name, p.proposed_name) AS name, so.name AS source, pg.field,
       v.value_text AS proposed, cur.value_text AS shown_now
  FROM pg JOIN places p ON p.id = pg.place_id LEFT JOIN sources so ON so.id = pg.source_id
  LEFT JOIN claim_versions v ON v.id = pg.version_id
  LEFT JOIN claim_versions cur ON cur.claim_id = pg.claim_id AND cur.status = 'accepted' AND cur.retracted_at IS NULL
 ORDER BY pg.asked_at $q$);
SELECT bench('R6b review page filtered to one source (Places of worship), 50 oldest', $q$
WITH pg AS MATERIALIZED (SELECT * FROM queue WHERE source_id = 4 ORDER BY asked_at, ask, coalesce(version_id, question_id, record_id) LIMIT 50)
SELECT pg.ask, pg.place_id, coalesce(p.name, p.proposed_name) AS name, pg.field, v.value_text AS proposed
  FROM pg JOIN places p ON p.id = pg.place_id LEFT JOIN claim_versions v ON v.id = pg.version_id ORDER BY pg.asked_at $q$);
SELECT bench('R7 review facets: open items by ask and source', $q$
SELECT ask, source_id, count(*) FROM queue GROUP BY 1, 2 $q$);
SELECT bench('R8 search: trigram on the cached name', $q$
SELECT id, name FROM places WHERE search_text % 'place 12345' ORDER BY similarity(search_text, 'place 12345') DESC LIMIT 20 $q$);
SELECT bench('R4b markers of a country in a box (CI under the mirror''s point of view, 10..16 E, 40..44 N)', $q$
SELECT cp.place_id, round(ST_X(cp.location)::numeric, 5) lon, round(ST_Y(cp.location)::numeric, 5) lat, p.name, m.kind_id, m.type
  FROM (SELECT DISTINCT ON (c.place_id) c.place_id, c.location FROM country_places('CI', NULL, NULL, ST_MakeEnvelope(10, 40, 16, 44, 4326)) c) cp
  JOIN places p ON p.id = cp.place_id
  JOIN LATERAL (SELECT m.kind_id, m.type FROM memberships m
                 WHERE m.place_id = cp.place_id AND m.offered_days @> (SELECT today_day()) AND NOT m.crowded ORDER BY m.kind_id LIMIT 1) m ON true $q$);
SELECT bench('R5e card of a place in Rome (' || :rome_card || '): its countries under a point of view', 'SELECT * FROM place_countries(ARRAY[' || :rome_card || '], neutral_pov())');

-- "k of N" (ADR-0219): a country's leaves under a point of view, a view region's leaves held whole, the traveller's
-- counted ground. The mirror counts GADM's level 1 (L5): a country reads k of its fifteen units, never of its leaves.
SELECT bench('K1 k of N of a country under the mirror (CI), the traveller of 1,000 visits', 'SELECT * FROM country_progress(' || :traveller || ', ''CI'')');
SELECT bench('K1b the same, user 7 (125 visits)', 'SELECT * FROM country_progress(' || :user7 || ', ''CI'')');
SELECT bench('K2 k of N of a continent (fifty countries), the traveller', 'SELECT * FROM view_paint(' || :traveller || ', (SELECT g.world_view_id FROM regions g WHERE g.id = ' || :cont2 || '), NULL, ' || :cont2 || ')');
SELECT bench('K3 k of N of the busiest cell, the traveller', 'SELECT * FROM view_paint(' || :traveller || ', (SELECT g.world_view_id FROM regions g WHERE g.id = ' || :cell || '), NULL, ' || :cell || ')');
SELECT bench('K4 k of N of the grid''s root (every cell), the traveller', 'SELECT * FROM view_paint(' || :traveller || ', (SELECT g.world_view_id FROM regions g WHERE g.id = ' || :root || '), NULL, ' || :root || ')');
SELECT bench('K5 the traveller''s ground: every leaf a visit counts (the map''s paint)', 'SELECT * FROM visit_ground(' || :traveller || ')');
-- K6 (FUT-650): a whole view's paint, every open region's paint and k of N in one read, as the map reads it once per view
-- shown: the grid (its root over every cell, each cell holding its units whole) and the provinces (rows of leaf units,
-- each leaf held in part). Its budget is the map's, k6_budget_ms a view (1,000 ms unless given): the lane fails past it.
\if :{?k6_budget_ms}
\else
\set k6_budget_ms 1000
\endif
CREATE OR REPLACE FUNCTION perf_within(line text, budget numeric) RETURNS text LANGUAGE plpgsql AS $b$
DECLARE
  t numeric := split_part(split_part(line, ' | ', 2), ' ', 1)::numeric;
BEGIN
  IF t > budget THEN
    RAISE EXCEPTION 'CHECK % took % ms, over its budget of % ms', substr(split_part(line, ' | ', 1), 7), t, budget;
  END IF;
  RETURN format('CHECK %s: %s ms, within its budget of %s ms', substr(split_part(line, ' | ', 1), 7), t, budget);
END $b$;
-- the same line read without stopping the lane: whether a reader is within its budget, for a check made later
CREATE OR REPLACE FUNCTION perf_budget(line text, budget numeric) RETURNS text LANGUAGE sql AS $b$
  SELECT format('CHECK %s: %s ms, %s its budget of %s ms', substr(split_part(line, ' | ', 1), 7), split_part(split_part(line, ' | ', 2), ' ', 1),
                CASE WHEN split_part(split_part(line, ' | ', 2), ' ', 1)::numeric > budget THEN 'OVER' ELSE 'within' END, budget) $b$;
SELECT bench('K6 a whole view''s paint: the grid''s every region, the traveller', 'SELECT * FROM view_paint(' || :traveller || ', ' || :wv || ')') AS k6_grid \gset
SELECT bench('K6b a whole view''s paint: the provinces'' every region, the traveller', 'SELECT * FROM view_paint(' || :traveller || ', ' || :wv_prov || ')') AS k6_prov \gset
SELECT :'k6_grid' UNION ALL SELECT :'k6_prov' UNION ALL SELECT perf_within(:'k6_grid', :k6_budget_ms) UNION ALL SELECT perf_within(:'k6_prov', :k6_budget_ms);
SELECT format('CHECK K the mirror counts GADM level 1: CI reads %s of %s (its leaf units: %s); the continent of Rome %s of %s; the busiest cell %s of %s',
  a.k, a.n, (SELECT count(*) FROM administrative_divisions d JOIN administrative_divisions u ON u.id = d.parent_id WHERE u.parent_id = 1000 + 60),
  b.k, b.n, c.k, c.n)
  FROM country_progress(:traveller, 'CI') a, view_paint(:traveller, (SELECT g.world_view_id FROM regions g WHERE g.id = :cont2), NULL, :cont2) b, view_paint(:traveller, (SELECT g.world_view_id FROM regions g WHERE g.id = :cell), NULL, :cell) c;

-- ---------------------------------------------------------------- writes: runs, answers, a merge
-- W1 a run, worst case: an ungated kind source renames 3,000 of its places; every one settles. Public art is gated on a
-- fresh seed (DEC-374): the fixture opens its gate for W1 and W2, as smoke.sql's P does, and closes it after
UPDATE sources SET gated = false WHERE id = 3;
INSERT INTO runs (source_id) VALUES (3) RETURNING id AS run3 \gset
SELECT clock_timestamp() AS t0 \gset
BEGIN;
INSERT INTO claim_versions (claim_id, value_text, valid_from, asserted_run_id)
SELECT c.id, 'Place ' || c.place_id || ' (renamed)', NULL, :run3
  FROM claims c JOIN records r ON r.id = c.record_id AND r.status = 'accepted'
 WHERE c.source_id = 3 AND c.field = 'name' ORDER BY c.place_id LIMIT 3000;
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT count(*) AS w1_n FROM claim_versions WHERE asserted_run_id = :run3 \gset
SELECT format('WRITE W1 a run, worst case: 3,000 places renamed by an ungated source | statements %s ms | commit (settle) %s ms | %s',
  ms(:'t0', :'t1'), ms(:'t1', clock_timestamp()::text), (SELECT count(*) || ' places now carry the new name' FROM places WHERE name LIKE '% (renamed)'));

-- W2 a run in which nothing changed: the same source restates the 3,000 names it holds; the gate writes nothing
SELECT clock_timestamp() AS t0 \gset
BEGIN;
INSERT INTO claim_versions (claim_id, value_text, valid_from, asserted_run_id)
SELECT c.id, v.value_text, v.valid_from, :run3
  FROM claims c JOIN claim_versions v ON v.claim_id = c.id AND v.status = 'accepted' AND v.retracted_at IS NULL
 WHERE c.source_id = 3 AND c.field = 'name' AND v.asserted_run_id = :run3;
SELECT clock_timestamp() AS t1 \gset
SELECT count(*) AS w2_marked FROM dirty_places \gset
COMMIT;
SELECT format('WRITE W2 a run, nothing changed: 3,000 names restated | statements %s ms | commit (settle) %s ms | %s versions written, %s places marked',
  ms(:'t0', :'t1'), ms(:'t1', clock_timestamp()::text), (SELECT count(*) FROM claim_versions WHERE asserted_run_id = :run3) - :w1_n, :w2_marked);
UPDATE sources SET gated = true WHERE id = 3;

-- W3 a gated run, typical: 3,000 records seen, 198 names changed (held for a curator), 50 new arrivals
INSERT INTO runs (source_id) VALUES (6) RETURNING id AS run6 \gset
SELECT clock_timestamp() AS t0 \gset
BEGIN;
UPDATE records SET last_seen_run_id = :run6
 WHERE id IN (SELECT id FROM records WHERE source_id = 6 ORDER BY id LIMIT 3000);
INSERT INTO claim_versions (claim_id, value_text, asserted_run_id)
SELECT c.id, 'Gated rename of place ' || c.place_id, :run6
  FROM claims c JOIN records r ON r.id = c.record_id AND r.status = 'accepted'
 WHERE c.source_id = 6 AND c.field = 'name' ORDER BY c.place_id LIMIT 198;
CREATE TEMP TABLE w3_new ON COMMIT DROP AS SELECT NULL::int AS place_id, k FROM generate_series(1, 50) k;
WITH np AS (INSERT INTO places (merged_into_id) SELECT NULL FROM generate_series(1, 50) RETURNING id)
UPDATE w3_new w SET place_id = x.id FROM (SELECT id, row_number() OVER (ORDER BY id) k FROM np) x WHERE x.k = w.k;
INSERT INTO identifiers (scheme, value, place_id) SELECT 'wikidata', 'Q' || (900000 + k), place_id FROM w3_new;
INSERT INTO records (source_id, scheme, identifier_id, place_id, first_seen_run_id, last_seen_run_id)
SELECT 6, 'wikidata', i.id, i.place_id, :run6, :run6 FROM identifiers i JOIN w3_new w ON w.place_id = i.place_id;
INSERT INTO claims (record_id, kind_id, field, statement_key)
SELECT r.id, CASE WHEN f.field IN ('admission', 'type') THEN 6 END, f.field, ''
  FROM records r JOIN w3_new w ON w.place_id = r.place_id
 CROSS JOIN (VALUES ('name'), ('location'), ('picture'), ('admission'), ('type')) f(field);
INSERT INTO claim_versions (claim_id, value_text, value_code, value_geom, credit, asserted_run_id)
SELECT c.id,
       CASE c.field WHEN 'name' THEN 'New monument ' || w.k WHEN 'picture' THEN 'https://commons.wikimedia.org/wiki/Special:FilePath/New_' || w.k || '.jpg' END,
       CASE c.field WHEN 'admission' THEN 'admitted' WHEN 'type' THEN 'memorial' END,
       CASE c.field WHEN 'location' THEN ST_SetSRID(ST_MakePoint(12.45 + w.k * 0.002, 41.88), 4326) END,
       CASE c.field WHEN 'picture' THEN jsonb_build_object('author', 'Photographer', 'license', 'CC BY-SA 4.0', 'licenseUrl', 'https://creativecommons.org/licenses/by-sa/4.0/', 'detailsUrl', 'https://commons.wikimedia.org/wiki/File:New_' || w.k || '.jpg') END,
       :run6
  FROM claims c JOIN w3_new w ON w.place_id = c.place_id;
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT format('WRITE W3 a gated run, typical: 3,000 seen, 198 changes held, 50 arrivals | statements %s ms | commit (settle) %s ms | queue now: %s changes, %s arrivals of this run; shown names unchanged: %s',
  ms(:'t0', :'t1'), ms(:'t1', clock_timestamp()::text),
  (SELECT count(*) FROM queue WHERE ask = 'change' AND run_id = :run6), (SELECT count(*) FROM queue WHERE ask = 'arrival' AND run_id = :run6),
  (SELECT count(*) = 0 FROM places WHERE name LIKE 'Gated rename of place %'));

-- W3b the gate's restatement path: the source's next run restates its 3,000 names, 198 of them still held. A
-- restatement of the current value, or of the open proposal, writes nothing (claim_versions_gate)
INSERT INTO runs (source_id) VALUES (6) RETURNING id AS run6b \gset
SELECT clock_timestamp() AS t0 \gset
BEGIN;
UPDATE records SET last_seen_run_id = :run6b
 WHERE id IN (SELECT id FROM records WHERE source_id = 6 ORDER BY id LIMIT 3000);
INSERT INTO claim_versions (claim_id, value_text, valid_from, asserted_run_id)
SELECT c.id, coalesce(pv.value_text, av.value_text), coalesce(pv.valid_from, av.valid_from), :run6b
  FROM claims c JOIN records r ON r.id = c.record_id AND r.status = 'accepted'
  LEFT JOIN claim_versions av ON av.claim_id = c.id AND av.status = 'accepted' AND av.retracted_at IS NULL
  LEFT JOIN claim_versions pv ON pv.claim_id = c.id AND pv.status = 'proposed' AND pv.retracted_at IS NULL
 WHERE c.source_id = 6 AND c.field = 'name' AND r.id IN (SELECT id FROM records WHERE source_id = 6 ORDER BY id LIMIT 3000)
   AND coalesce(pv.value_text, av.value_text) IS NOT NULL;
SELECT clock_timestamp() AS t1 \gset
SELECT count(*) AS w3b_marked FROM dirty_places \gset
COMMIT;
SELECT format('WRITE W3b a gated run restates its names, the held ones as held | statements %s ms | commit (settle) %s ms | %s versions written, %s places marked, queue still %s changes of run W3',
  ms(:'t0', :'t1'), ms(:'t1', clock_timestamp()::text), (SELECT count(*) FROM claim_versions WHERE asserted_run_id = :run6b), :w3b_marked,
  (SELECT count(*) FROM queue WHERE ask = 'change' AND run_id = :run6));

-- W4 50 curator answers in Rome, in one transaction: the dispatch's statements one by one, one settle at the commit
SELECT clock_timestamp() AS t0 \gset
BEGIN;
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT q.record_id FROM queue q JOIN places p ON p.id = q.place_id
            WHERE q.ask = 'arrival' AND p.proposed_location && ST_MakeEnvelope(12.23, 41.65, 12.86, 42.14, 4326)
            ORDER BY q.asked_at, q.record_id LIMIT 50 LOOP
    UPDATE records SET status = 'accepted', decided_by = 1 WHERE id = r.record_id;
  END LOOP;
END $$;
SELECT clock_timestamp() AS t1 \gset
SELECT count(*) AS w4_marked FROM dirty_places \gset
COMMIT;
SELECT format('WRITE W4 50 arrivals in Rome accepted in one transaction | statements %s ms | commit (settle) %s ms | %s places settled',
  ms(:'t0', :'t1'), ms(:'t1', clock_timestamp()::text), :w4_marked);

-- W5 one curator answer: a held change accepted
SELECT version_id AS w5v, place_id AS w5p FROM queue WHERE ask = 'change' ORDER BY asked_at LIMIT 1 \gset
SELECT clock_timestamp() AS t0 \gset
BEGIN;
UPDATE claim_versions SET status = 'accepted', decided_by = 1 WHERE id = :w5v;
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT format('WRITE W5 one held change accepted | statements %s ms | commit (settle) %s ms | shown: %s',
  ms(:'t0', :'t1'), ms(:'t1', clock_timestamp()::text), (SELECT name FROM places WHERE id = :w5p));

-- W6 a merge: two places in Rome a curator answered "same"; the identifier moves and its records follow
SELECT a.id AS ma, b.id AS mb FROM places a JOIN places b ON b.id = a.id + 1
 WHERE a.id BETWEEN :c_end + 1 AND :r_end - 2 AND NOT a.has_parts AND NOT b.has_parts AND a.merged_into_id IS NULL AND b.merged_into_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM questions q WHERE q.ask = 'pair' AND (q.place_id IN (a.id, b.id) OR q.other_place_id IN (a.id, b.id)))
   AND NOT EXISTS (SELECT 1 FROM records r WHERE r.place_id IN (a.id, b.id) AND r.status <> 'accepted')
 ORDER BY a.id LIMIT 1 \gset
SELECT clock_timestamp() AS t0 \gset
BEGIN;
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', :ma, :mb, 'curator', 'curator', 1, 'same', 1, now(), now()) RETURNING id AS mq \gset
WITH m AS (UPDATE identifiers SET place_id = :ma WHERE place_id = :mb RETURNING id)
INSERT INTO identifier_moves (identifier_id, from_place_id, to_place_id, cause, question_id, moved_by) SELECT id, :mb, :ma, 'merge', :mq, 1 FROM m;
UPDATE places SET merged_into_id = :ma WHERE id = :mb;
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT format('WRITE W6 a merge of two places (identifier, records and statements follow) | statements %s ms | commit (settle) %s ms | survivor in %s kinds, folded in %s',
  ms(:'t0', :'t1'), ms(:'t1', clock_timestamp()::text),
  (SELECT count(*) FROM memberships WHERE place_id = :ma AND offered_days @> (SELECT today_day())),
  (SELECT count(*) FROM memberships WHERE place_id = :mb AND offered_days @> (SELECT today_day())));

-- W7 the daily job: the places whose shown dates have a bound in the days since its watermark (mark_bounds_passed(), F10)
SELECT clock_timestamp() AS t0 \gset
BEGIN;
SELECT mark_bounds_passed() AS w7_marked \gset
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT format('WRITE W7 the daily job (places with a bound today) | statements %s ms | commit (settle) %s ms | %s places', ms(:'t0', :'t1'), ms(:'t1', clock_timestamp()::text), :w7_marked);


-- ---------------------------------------------------------------- F1: a museum works run (review-use v5 probe-w.sql)
-- N works, each a record of Art Museums (source 2) with a name, a picture, two makers and held_at one of the fixture's
-- museums. Art Museums is gated on a fresh seed (DEC-374, V11: its works and their venues wait); the bulk load opens
-- its gate, as smoke.sql's P does for Public art, so the measured shape is v5's (every work accepted and settled).
UPDATE sources SET gated = false WHERE id = 2;
INSERT INTO runs (source_id) VALUES (2) RETURNING id AS wrun \gset
CREATE TABLE museums AS SELECT m.place_id AS id, row_number() OVER (ORDER BY m.place_id) AS k FROM memberships m WHERE m.kind_id = 2 AND m.state = 'admitted';
SELECT count(*) AS nmus FROM museums \gset
CREATE OR REPLACE FUNCTION works_batch(n int, base int) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE run int := (SELECT max(id) FROM runs WHERE source_id = 2); nm int := (SELECT count(*) FROM museums);
BEGIN
  CREATE TEMP TABLE wb ON COMMIT DROP AS SELECT g AS k, NULL::int AS work_id FROM generate_series(1, n) g;
  WITH nw AS (INSERT INTO works (merged_into_id) SELECT NULL FROM generate_series(1, n) RETURNING id)
  UPDATE wb SET work_id = x.id FROM (SELECT id, row_number() OVER (ORDER BY id) k FROM nw) x WHERE x.k = wb.k;
  INSERT INTO identifiers (scheme, value, work_id) SELECT 'wikidata', 'Q' || (base + k), work_id FROM wb;
  INSERT INTO records (source_id, scheme, identifier_id, work_id, first_seen_run_id, last_seen_run_id)
  SELECT 2, 'wikidata', i.id, i.work_id, run, run FROM identifiers i JOIN wb ON wb.work_id = i.work_id;
  INSERT INTO claims (record_id, field, statement_key)
  SELECT r.id, f.field, f.skey FROM records r JOIN wb ON wb.work_id = r.work_id
   CROSS JOIN (VALUES ('name', ''), ('picture', ''), ('maker', 'm1'), ('maker', 'm2'), ('held_at', 'h1')) f(field, skey);
  INSERT INTO claim_versions (claim_id, value_text, value_place_id, credit, asserted_run_id)
  SELECT c.id,
         CASE c.field WHEN 'name' THEN 'Work ' || wb.k WHEN 'picture' THEN 'https://commons.wikimedia.org/wiki/Special:FilePath/Work_' || (base + wb.k) || '.jpg'
                      WHEN 'maker' THEN 'Maker ' || ((wb.k + length(c.statement_key)) % 997) || c.statement_key END,
         CASE c.field WHEN 'held_at' THEN (SELECT mu.id FROM museums mu WHERE mu.k = 1 + wb.k % nm) END,
         CASE c.field WHEN 'picture' THEN jsonb_build_object('author', 'A', 'license', 'CC BY 4.0', 'licenseUrl', 'https://creativecommons.org/licenses/by/4.0/', 'detailsUrl', 'https://commons.wikimedia.org/wiki/File:Work_' || (base + wb.k) || '.jpg') END,
         run
    FROM claims c JOIN wb ON wb.work_id = c.work_id;
END $f$;
SELECT format('CHECK museums in the fixture: %s', :nmus);
SELECT clock_timestamp() AS t0 \gset
BEGIN; SELECT works_batch(1000, 5000000) \gset
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT format('WRITE WK a museum works run of 1,000 works | statements %s ms | commit (settle) %s ms', ms(:'t0', :'t1'), ms(:'t1', clock_timestamp()::text));
SELECT clock_timestamp() AS t0 \gset
BEGIN; SELECT works_batch(2000, 5100000) \gset
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT format('WRITE WK a museum works run of 2,000 works | statements %s ms | commit (settle) %s ms', ms(:'t0', :'t1'), ms(:'t1', clock_timestamp()::text));
SELECT clock_timestamp() AS t0 \gset
BEGIN; SELECT works_batch(4000, 5200000) \gset
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT format('WRITE WK a museum works run of 4,000 works | statements %s ms | commit (settle) %s ms', ms(:'t0', :'t1'), ms(:'t1', clock_timestamp()::text));
SELECT format('CHECK works: %s, named %s, with a venue %s, venues holding works today %s, museums whose holds_works flag disagrees %s',
  (SELECT count(*) FROM works), (SELECT count(*) FROM works WHERE name IS NOT NULL), (SELECT count(DISTINCT work_id) FROM work_venues),
  (SELECT count(DISTINCT place_id) FROM work_venues WHERE days @> (SELECT today_day())),
  (SELECT count(*) FROM memberships m WHERE m.kind_id = 2 AND m.holds_works IS DISTINCT FROM EXISTS (SELECT 1 FROM work_venues wv WHERE wv.place_id = m.place_id AND wv.days @> (SELECT today_day()))));
-- the same 7,000 works settled again with nothing changed (mark_all's works half)
SELECT clock_timestamp() AS t0 \gset
BEGIN; SELECT mark_works(ARRAY(SELECT id FROM works)) \gset
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT format('WRITE WK settle of all %s works again | statements %s ms | commit (settle) %s ms', (SELECT count(*) FROM works), ms(:'t0', :'t1'), ms(:'t1', clock_timestamp()::text));
UPDATE sources SET gated = true WHERE id = 2;

-- ---------------------------------------------------------------- F6, R5-3: two sessions commit in one crowded kind at once
-- Two curators each accept a batch of held moves into Rome (Places of worship, a crowded kind: ten better-known of a
-- type within 10 km). A run of the source first states, for the 2K best-known churches outside Rome, a new point in
-- Rome; the source is gated, so each waits as a held change. Then two psql clients, started together, each accept
-- their K (alternate ranks) in one transaction and commit at one shared instant; a third client samples pg_locks
-- every few milliseconds. Settle locks its places, then each crowded kind they are in (the kind's crowding lock, lock_space('kind_crowding') with the kind), so the second commit waits for the first and its next statement reads what the first committed.
SELECT least(250, greatest(round(250 * :n / 25000.0), 10))::int AS conc_k \gset
CREATE TABLE conc_pick AS
SELECT m.place_id, c.id AS claim_id, row_number() OVER (ORDER BY f.fame DESC, m.place_id) AS k
  FROM memberships m JOIN membership_fame f ON f.place_id = m.place_id AND f.kind_id = m.kind_id JOIN places p ON p.id = m.place_id
  JOIN claims c ON c.place_id = m.place_id AND c.source_id = 4 AND c.field = 'location' AND c.kind_key = 0
  JOIN records r ON r.id = c.record_id AND r.status = 'accepted'
 WHERE m.kind_id = 4 AND m.state = 'admitted' AND m.offered_days @> (SELECT today_day()) AND f.fame IS NOT NULL
   AND p.merged_into_id IS NULL AND NOT p.has_parts AND p.location IS NOT NULL
   AND NOT (p.location && ST_MakeEnvelope(11.5, 41.2, 13.5, 42.6, 4326))
   AND NOT EXISTS (SELECT 1 FROM claim_versions v WHERE v.claim_id = c.id AND v.status = 'proposed' AND v.retracted_at IS NULL)
   -- the moved point is the one shown: no other source's point ranks with it
   AND NOT EXISTS (SELECT 1 FROM claims c2 JOIN sources s2 ON s2.id = c2.source_id
                    WHERE c2.place_id = m.place_id AND c2.field = 'location' AND c2.source_id <> 4 AND s2.priority <= 30)
 ORDER BY f.fame DESC, m.place_id LIMIT 2 * :conc_k;
INSERT INTO runs (source_id) VALUES (4) RETURNING id AS crun \gset
SELECT clock_timestamp() AS t0 \gset
BEGIN;
CREATE TABLE conc_moves AS SELECT CASE WHEN k % 2 = 0 THEN 'A' ELSE 'B' END AS tag, place_id, claim_id, NULL::int AS version_id,
       ST_SetSRID(ST_MakePoint(12.4964 + 6 * sqrt((hashint4(place_id) & 1023) / 1023.0) * cos(2 * pi() * (hashint4(place_id * 7 + 1) & 1023) / 1023.0) / (111.32 * cos(radians(41.9028))),
                               41.9028 + 6 * sqrt((hashint4(place_id) & 1023) / 1023.0) * sin(2 * pi() * (hashint4(place_id * 7 + 1) & 1023) / 1023.0) / 111.32), 4326) AS g
  FROM conc_pick;
WITH v AS (INSERT INTO claim_versions (claim_id, value_geom, asserted_run_id) SELECT claim_id, g, :crun FROM conc_moves RETURNING id, claim_id)
UPDATE conc_moves m SET version_id = v.id FROM v WHERE v.claim_id = m.claim_id;
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT format('WRITE C setup: a run of Places of worship moves %s churches into Rome, each held | statements %s ms | commit (settle) %s ms | held %s of %s',
  (SELECT count(*) FROM conc_moves), ms(:'t0', :'t1'), ms(:'t1', clock_timestamp()::text),
  (SELECT count(*) FROM conc_moves m JOIN claim_versions v ON v.id = m.version_id AND v.status = 'proposed'), (SELECT count(*) FROM conc_moves));
CREATE TABLE conc_before AS SELECT place_id, crowded FROM memberships WHERE kind_id = 4;
CREATE TABLE conc_plan (commit_at timestamptz NOT NULL);
CREATE TABLE conc_log (tag text, pid int, t0 timestamptz, t1 timestamptz, t2 timestamptz, t3 timestamptz, n int);
CREATE TABLE conc_samples (at timestamptz, pid int, locktype text, mode text, classid oid, objid oid, granted boolean);
CREATE OR REPLACE PROCEDURE conc_session(tag text, curator int) LANGUAGE plpgsql AS $p$
DECLARE
  ids int[];
  due timestamptz;
  t0 timestamptz; t1 timestamptz; t2 timestamptz; t3 timestamptz;
BEGIN
  SELECT commit_at INTO due FROM conc_plan;
  SELECT array_agg(m.version_id ORDER BY m.version_id) INTO ids FROM conc_moves m WHERE m.tag = conc_session.tag;
  t0 := clock_timestamp();
  UPDATE claim_versions SET status = 'accepted', decided_by = curator WHERE id = ANY (ids);   -- the queue's batch answer
  t1 := clock_timestamp();
  PERFORM pg_sleep_until(due);
  t2 := clock_timestamp();
  COMMIT;
  t3 := clock_timestamp();
  INSERT INTO conc_log VALUES (tag, pg_backend_pid(), t0, t1, t2, t3, cardinality(ids));
  COMMIT;
END $p$;
CREATE OR REPLACE PROCEDURE conc_sampler() LANGUAGE plpgsql AS $p$
DECLARE
  deadline timestamptz := clock_timestamp() + interval '180 seconds';
BEGIN
  LOOP
    INSERT INTO conc_samples
    SELECT clock_timestamp(), l.pid, l.locktype, l.mode, l.classid, l.objid, l.granted FROM pg_locks l
     WHERE l.pid <> pg_backend_pid() AND (NOT l.granted OR (l.locktype = 'advisory' AND l.classid = lock_space('kind_crowding')));
    EXIT WHEN (SELECT count(*) FROM conc_log) >= 2 OR clock_timestamp() > deadline;
    PERFORM pg_sleep(0.002);
  END LOOP;
  COMMIT;
END $p$;
INSERT INTO conc_plan VALUES (clock_timestamp() + interval '4 seconds');
\! psql -X -q -U postgres -d perf -c "CALL conc_session('A', 1)" > /tmp/conc_A.out 2>&1 & psql -X -q -U postgres -d perf -c "CALL conc_session('B', 2)" > /tmp/conc_B.out 2>&1 & psql -X -q -U postgres -d perf -c "CALL conc_sampler()" > /tmp/conc_S.out 2>&1 & wait
SELECT format('CHECK C the clients said: A %s, B %s, sampler %s', coalesce(nullif(btrim(pg_read_file('/tmp/conc_A.out')), ''), 'nothing'),
  coalesce(nullif(btrim(pg_read_file('/tmp/conc_B.out')), ''), 'nothing'), coalesce(nullif(btrim(pg_read_file('/tmp/conc_S.out')), ''), 'nothing'));
SELECT format('WRITE C session %s (pid %s): a curator accepts %s held moves into Rome | statements %s ms | commit (settle) %s ms | wall %s ms without the sleep to the shared commit instant; commit began at +%s ms and ended at +%s ms of it',
  l.tag, l.pid, l.n, msd(l.t0, l.t1), msd(l.t2, l.t3), msd(l.t0, l.t1) + msd(l.t2, l.t3), msd(p.commit_at, l.t2), msd(p.commit_at, l.t3))
  FROM conc_log l, conc_plan p ORDER BY l.tag;
SELECT format('WRITE C lock waits (pg_locks, %s samples, every %s ms on average): %s', (SELECT count(DISTINCT at) FROM conc_samples),
  (SELECT round((msd(min(at), max(at)) / greatest(count(DISTINCT at) - 1, 1))::numeric, 1) FROM conc_samples),
  coalesce((SELECT string_agg(format('session %s waited on %s %s (%s/%s) from +%s to +%s ms: about %s ms', l.tag, w.locktype, w.mode, w.classid, w.objid,
                                     msd(p.commit_at, w.first_at), msd(p.commit_at, w.last_at), msd(w.first_at, w.last_at)), '; ' ORDER BY l.tag, w.first_at)
              FROM (SELECT pid, locktype, mode, classid, objid, min(at) AS first_at, max(at) AS last_at FROM conc_samples WHERE NOT granted
                     GROUP BY pid, locktype, mode, classid, objid) w
              JOIN conc_log l ON l.pid = w.pid, conc_plan p), 'no session was seen waiting'));
SELECT format('WRITE C lock holders: %s', coalesce((SELECT string_agg(format('session %s held (crowding lock of kind %s) from +%s to +%s ms', l.tag, h.objid, msd(p.commit_at, h.first_at), msd(p.commit_at, h.last_at)), '; ' ORDER BY h.first_at)
              FROM (SELECT pid, objid, min(at) AS first_at, max(at) AS last_at FROM conc_samples WHERE granted AND locktype = 'advisory' AND classid = lock_space('kind_crowding')
                     GROUP BY pid, objid) h JOIN conc_log l ON l.pid = h.pid, conc_plan p), 'none seen'));
SELECT format('CHECK C after both commits: %s moved points shown in Rome of %s; %s crowded flags of Places of worship moved through the two commits; crowding of %s',
  (SELECT count(*) FROM conc_moves m JOIN places p ON p.id = m.place_id AND p.location && ST_MakeEnvelope(12.23, 41.65, 12.86, 42.14, 4326)), (SELECT count(*) FROM conc_moves),
  (SELECT count(*) FROM memberships m JOIN conc_before b ON b.place_id = m.place_id AND m.kind_id = 4 WHERE m.crowded IS DISTINCT FROM b.crowded),
  crowd_check(4));

-- ---------------------------------------------------------------- region writes: a view regrouped, a region drawn, a view's geometry, a release
-- A view's write settles no place unless it cuts a brick: its regions stand on the release's leaves and bricks
-- (region_canon, region_bricks) and a place's ground is its bricks (place_bricks), so a regrouping moves no place, only
-- the pairs of the places on what moved (place_view_regions); a region drawn by hand cuts the bricks under it, and
-- derive_view marks the places in them. Both run at the write's commit (settle_at_commit), which derives the regions the
-- write marked (dirty_views) and settles what that marked. A release derived places every place in it
-- (derive_release); published, it marks every view, and its commit derives them over it.
ANALYZE;
CREATE TABLE snap_pc AS SELECT * FROM place_canon;
CREATE TABLE snap_pb AS SELECT * FROM place_bricks;
CREATE OR REPLACE FUNCTION ground_diff() RETURNS text LANGUAGE sql AS $$
  SELECT format('place_canon %s, place_bricks %s rows differ',
  (SELECT count(*) FROM ((SELECT * FROM place_canon EXCEPT SELECT * FROM snap_pc) UNION ALL (SELECT * FROM snap_pc EXCEPT SELECT * FROM place_canon)) x),
  (SELECT count(*) FROM ((SELECT * FROM place_bricks EXCEPT SELECT * FROM snap_pb) UNION ALL (SELECT * FROM snap_pb EXCEPT SELECT * FROM place_bricks)) x)) $$;

-- G0: a view regrouped. Ten countries (the fifth column) move from Continent 0 to Continent 1 in one statement on the
-- members; the rows mark the two continents (dirty_views), and the commit derives them, deepest first, their leaves held
-- whole and no brick of them stored (V07), and re-pairs the places on the leaves that moved. The whole view marked and
-- derived again afterwards is the check that the rest kept its rows and its pairs.
SELECT id AS cont0 FROM regions WHERE world_view_id = :wv_cont AND name = 'Continent 0' \gset
SELECT id AS cont1 FROM regions WHERE world_view_id = :wv_cont AND name = 'Continent 1' \gset
CREATE TABLE snap_pv AS SELECT pv.* FROM place_view_regions pv JOIN regions g ON g.id = pv.region_id AND g.world_view_id = :wv_cont;
CREATE OR REPLACE FUNCTION cont_pairs_diff(wv int) RETURNS text LANGUAGE sql AS $$
  WITH now_pv AS (SELECT pv.* FROM place_view_regions pv JOIN regions g ON g.id = pv.region_id AND g.world_view_id = wv),
  d AS ((SELECT * FROM now_pv EXCEPT SELECT * FROM snap_pv) UNION ALL (SELECT * FROM snap_pv EXCEPT SELECT * FROM now_pv))
  SELECT format('the regroup moved %s pairs of the continents, of %s places', (SELECT count(*) FROM d), (SELECT count(DISTINCT place_id) FROM d)) $$;
SELECT 'CHECK G0 before: ' || region_line(:cont0) || '; ' || region_line(:cont1);
SELECT clock_timestamp() AS t0, (SELECT coalesce(max(id), 0) FROM bricks) AS b0 \gset
BEGIN;
UPDATE region_members SET region_id = :cont1
 WHERE region_id = :cont0 AND canon_external_id IN (SELECT 'mirror:X' || ck FROM lay_top WHERE col = 4);
SELECT clock_timestamp() AS t1 \gset
SELECT count(*) AS g0_views FROM dirty_views WHERE txid = pg_current_xact_id() \gset
COMMIT;
SELECT format('WRITE G0 a view regrouped: ten countries moved between two continents (the member write; its commit derives the regions it marked) | statements %s ms | commit (settle: derive_view) %s ms | %s regions marked, %s places marked',
  ms(:'t0', :'t1'), ms(:'t1', clock_timestamp()::text), :g0_views, cut_marked(:b0));
SELECT 'CHECK G0 after: ' || region_line(:cont0) || '; ' || region_line(:cont1) || '; the ground: ' || ground_diff() || '; ' || cont_pairs_diff(:wv_cont);
CREATE FUNCTION view_rows(wv int) RETURNS SETOF text LANGUAGE sql AS $$
  SELECT 'b' || rb.region_id || ':' || rb.brick_id FROM region_bricks rb JOIN regions g ON g.id = rb.region_id WHERE g.world_view_id = wv
  UNION ALL
  SELECT 'c' || rc.region_id || ':' || rc.canon_region_id || ':' || rc.whole
    FROM region_canon rc JOIN regions g ON g.id = rc.region_id WHERE g.world_view_id = wv $$;
CREATE TEMP TABLE g0_rows AS SELECT * FROM view_rows(:wv_cont) x;
CREATE TEMP TABLE g0_pv AS SELECT pv.* FROM place_view_regions pv JOIN regions g ON g.id = pv.region_id AND g.world_view_id = :wv_cont;
SELECT clock_timestamp() AS t0 \gset
BEGIN;
SELECT mark_views(ARRAY[:wv_cont]) \gset
COMMIT;
SELECT format('CHECK G0 the whole view derived again (%s ms, marked whole and derived at its commit) gives the rows the regroup wrote: %s rows, %s differ; its pairs: %s rows, %s differ', ms(:'t0', clock_timestamp()::text),
  (SELECT count(*) FROM g0_rows),
  (SELECT count(*) FROM ((SELECT * FROM g0_rows EXCEPT SELECT * FROM view_rows(:wv_cont)) UNION ALL (SELECT * FROM view_rows(:wv_cont) EXCEPT SELECT * FROM g0_rows)) x),
  (SELECT count(*) FROM g0_pv),
  (SELECT count(*) FROM ((SELECT * FROM g0_pv EXCEPT SELECT pv.* FROM place_view_regions pv JOIN regions g ON g.id = pv.region_id AND g.world_view_id = :wv_cont)
                         UNION ALL (SELECT pv.* FROM place_view_regions pv JOIN regions g ON g.id = pv.region_id AND g.world_view_id = :wv_cont EXCEPT SELECT * FROM g0_pv)) x));
DROP TABLE g0_rows, g0_pv, snap_pv;

-- G1: a region drawn by hand around Rome (10 km), a member naming only its drawing (V04): its commit derives the
-- view, cuts the bricks under it and settles the places in them onto the cut bricks
SELECT clock_timestamp() AS t0, (SELECT coalesce(max(id), 0) FROM bricks) AS b0 \gset
BEGIN;
SELECT p_draw(:wv_drawn, 'Rome within 10 km', ST_Multi(ST_Buffer(ST_SetSRID(ST_MakePoint(12.4964, 41.9028), 4326)::geography, 10000, 16)::geometry)) AS g_rome \gset
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT format('WRITE G1 a region drawn by hand around Rome (10 km), its view derived and the bricks under it cut | statements %s ms | commit (settle: derive_view, settle) %s ms | %s bricks cut, %s places marked, settled at this commit',
  ms(:'t0', :'t1'), ms(:'t1', clock_timestamp()::text), (SELECT count(*) FROM bricks WHERE id > :b0), cut_marked(:b0));
-- the list holds a place with a kind offered and not crowded (V9-03), so the direct test asks the same of a point inside
WITH inside AS (SELECT p.id FROM places p JOIN region_members rm ON rm.region_id = :g_rome
                  JOIN own_geometries og ON og.key = rm.cut_key AND og.sha256 = rm.cut_sha256 AND ST_Intersects(og.geom, p.location)
                 WHERE p.merged_into_id IS NULL AND NOT (p.shape = 'none' AND p.has_parts)),
     listed AS (SELECT i.id FROM inside i WHERE EXISTS (SELECT 1 FROM offered_kinds(i.id, read_days(NULL)))),
     held AS (SELECT DISTINCT place_id AS id FROM t_region_places(:g_rome) WHERE how IN ('point', 'line', 'outline'))
SELECT perf_holds(format('CHECK G1 the drawn region holds %s places by their ground, a direct test %s (a point inside it, with a kind offered and not crowded; %s more inside are crowded or offered in none), %s differ',
  (SELECT count(*) FROM held), (SELECT count(*) FROM listed), (SELECT count(*) FROM inside) - (SELECT count(*) FROM listed), d.n), d.n)
  FROM (SELECT count(*) AS n FROM ((SELECT id FROM held EXCEPT SELECT id FROM listed) UNION ALL (SELECT id FROM listed EXCEPT SELECT id FROM held)) x) d;

DROP TABLE snap_pc, snap_pb;
CREATE TABLE snap_pc AS SELECT * FROM place_canon;
CREATE TABLE snap_pb AS SELECT * FROM place_bricks;
-- G2: a view's geometry computed (ADR-0122, the dump worker): each cell's from its bricks, the root's from its cells,
-- then its sets drawn by the drawing worker. No place is marked: placement reads the bricks, never a region's geometry;
-- and no view: an outline computed moves nothing a derivation reads (mark_region_views).
SELECT clock_timestamp() AS t0 \gset
BEGIN;
UPDATE regions SET geom = region_ground_geom(id) WHERE world_view_id = :wv AND parent_region_id = :root;
UPDATE regions SET geom = (SELECT ST_Multi(ST_CollectionExtract(ST_UnaryUnion(ST_Collect(c.geom)), 3)) FROM regions c WHERE c.parent_region_id = :root)
 WHERE id = :root;
SELECT clock_timestamp() AS t1 \gset
SELECT (SELECT count(*) FROM dirty_places WHERE txid = pg_current_xact_id()) AS g2_marked,
       (SELECT count(*) FROM dirty_views WHERE txid = pg_current_xact_id()) AS g2_views \gset
COMMIT;
SELECT clock_timestamp() AS t2 \gset
CALL perf_draw_sets() \gset
SELECT format('WRITE G2 a view''s geometry computed (the dump worker): its %s cells from their bricks, its root from them | statements %s ms | commit %s ms | %s places marked, %s regions marked | the drawing worker after it: %s sets in %s ms',
  (SELECT count(*) FROM regions WHERE parent_region_id = :root), ms(:'t0', :'t1'), ms(:'t1', :'t2'), :g2_marked, :g2_views, :sets, ms(:'t2', clock_timestamp()::text));
SELECT 'CHECK G2 the geometry moved nothing: ' || ground_diff() || '; cells without a geometry: '
  || (SELECT count(*) FROM regions WHERE parent_region_id = :root AND geom IS NULL);

-- G3: the canon's first release (fixture), derived over the loaded catalogue: a region per country with its units of
-- level 1 under it, as the mirror has them but under the canon's own ids; the border of CI/06 and CJ/04 moved west
-- to 12.5 E through Rome by an own area of CJ/04 taken from CI/06 (the bricks it crosses cut, D072); under CI's own
-- point of view (a party's) CJ/01 and CJ/04 are CI's; JQ/15 is nobody's (unclaimed).
SELECT count(*) AS g3_cont_whole FROM region_canon rc JOIN regions g ON g.id = rc.region_id WHERE g.world_view_id = :wv_cont AND rc.whole \gset
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id) VALUES (2, 'canon-2026.07 (perf fixture)', 'release', '2026-07-01', pov('canon'));
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (2, 1, md5('4.1'));
INSERT INTO points_of_view (key, kind, party_country_id, source) SELECT 'CI', 'party', id, 'Natural Earth POV' FROM countries WHERE key = 'CI';
INSERT INTO canon_regions (external_id) SELECT ck FROM lay_top;
INSERT INTO canon_regions (external_id) SELECT ck || '/' || lpad((j + 1)::text, 2, '0') FROM lay_l1;
INSERT INTO canon_region_releases (region_id, release_id, stage, parent_region_id, name, access, access_evidence)
SELECT cr.id, 2, 1, NULL, 'Fixture country ' || t.ck, 'ordinary', 'unverified' FROM lay_top t JOIN canon_regions cr ON cr.external_id = t.ck;
-- JP's units are an expedition's (no permanent residents, no scheduled transport) and JO's closed (D075), so a map's
-- closing below has goals on those lines; neither country lies in the continent of Rome
INSERT INTO canon_region_releases (region_id, release_id, stage, parent_region_id, name, access, access_evidence)
SELECT cr.id, 2, 2, pr.id, 'Unit ' || l.ck || '.' || (l.j + 1),
       CASE l.ck WHEN 'JP' THEN 'expedition' WHEN 'JO' THEN 'closed' ELSE 'ordinary' END,
       CASE l.ck WHEN 'JP' THEN 'fixture: no permanent residents, no scheduled transport' WHEN 'JO' THEN 'fixture: entry forbidden' ELSE 'unverified' END
  FROM lay_l1 l JOIN canon_regions cr ON cr.external_id = l.ck || '/' || lpad((l.j + 1)::text, 2, '0') JOIN canon_regions pr ON pr.external_id = l.ck;
INSERT INTO canon_rules (release_id, region_id, division_id, role)
SELECT 2, cr.id, 10000 + l.t * 15 + l.j, 'include' FROM lay_l1 l JOIN canon_regions cr ON cr.external_id = l.ck || '/' || lpad((l.j + 1)::text, 2, '0');
INSERT INTO own_geometries (key, sha256, shape, geom, whose_line)
VALUES ('perf-border-through-rome', 'v1', 'area', ST_MakeEnvelope(12.5, 41.6, 13.0, 42.2, 4326), 'a fixture line');
-- the own area takes from its donor, CI/06 (canon_rule_donors, R02); it applies after the units' includes
INSERT INTO canon_rules (release_id, region_id, own_geometry_id, role)
SELECT 2, (SELECT id FROM canon_regions WHERE external_id = 'CJ/04'), g.id, 'include' FROM own_geometries g WHERE g.ref = 'perf-border-through-rome@v1'
RETURNING id AS g3_rule \gset
INSERT INTO canon_rule_donors (rule_id, release_id, donor_region_id) SELECT :g3_rule, 2, id FROM canon_regions WHERE external_id = 'CI/06';
-- every leaf's country under the canon's view, for the days the release speaks for (D049), and the two units CI's
-- view gives CI
INSERT INTO attributions (release_id, pov_id, region_id, country_id)
SELECT 2, pov('canon'), crr.region_id, c.id
  FROM canon_region_releases crr JOIN canon_regions cr ON cr.id = crr.region_id JOIN countries c ON c.key = left(cr.external_id, 2)
 WHERE crr.release_id = 2 AND cr.external_id <> 'JQ/15';
INSERT INTO attributions (release_id, pov_id, region_id, no_country_basis)
SELECT 2, pov('canon'), id, 'unclaimed' FROM canon_regions WHERE external_id = 'JQ/15';
INSERT INTO attributions (release_id, pov_id, region_id, country_id)
SELECT 2, pov('CI'), cr.id, (SELECT id FROM countries WHERE key = 'CI') FROM canon_regions cr WHERE cr.external_id IN ('CJ/01', 'CJ/04');
SELECT clock_timestamp() AS t0 \gset
BEGIN;
SELECT derive_release(2::smallint) AS g3_held \gset
SELECT clock_timestamp() AS t1 \gset
SELECT count(*) AS g3_marked FROM dirty_places WHERE txid = pg_current_xact_id() \gset
COMMIT;
SELECT format('WRITE G3 the canon''s first release derived (staged): %s bricks held, %s cut by its own area, every place placed in it | statements %s ms | commit (settle) %s ms | %s places marked',
  :g3_held, (SELECT count(*) FROM bricks WHERE first_release_id = 2), ms(:'t0', :'t1'), ms(:'t1', clock_timestamp()::text), :g3_marked);
SELECT format('CHECK G3 placement in the staged release: %s', canon_check(2::smallint));
SELECT format('CHECK G3 the border moved through Rome: of the %s placed points of the Rome cluster east of 12.5 E, %s lie in CJ/04 and %s in CI/06; west of it %s of %s in CI/06',
  count(*) FILTER (WHERE east), count(*) FILTER (WHERE east AND in_cj), count(*) FILTER (WHERE east AND in_ci),
  count(*) FILTER (WHERE NOT east AND in_ci), count(*) FILTER (WHERE NOT east))
  FROM (SELECT ST_X(p.location) > 12.5 AS east,
               EXISTS (SELECT 1 FROM place_canon pc JOIN canon_regions cr ON cr.id = pc.region_id WHERE pc.place_id = p.id AND pc.release_id = 2 AND pc.listing = 'offered' AND cr.external_id = 'CJ/04') AS in_cj,
               EXISTS (SELECT 1 FROM place_canon pc JOIN canon_regions cr ON cr.id = pc.region_id WHERE pc.place_id = p.id AND pc.release_id = 2 AND pc.listing = 'offered' AND cr.external_id = 'CI/06') AS in_ci
          FROM places p WHERE p.id BETWEEN :c_end + 1 AND :r_end AND p.merged_into_id IS NULL AND p.location IS NOT NULL
           AND ST_X(p.location) NOT BETWEEN 12.4999999 AND 12.5000001) x;

-- G4: the release published: its guard (release_problems), the mirror withdrawn, the five views derived over it. A
-- release is checked before it is published, so autovacuum has read the staged one by then (ANALYZE stands in for it),
-- and drawn (build_canon_shapes, the dump worker's, untimed here).
SELECT build_canon_shapes(2::smallint) > 0;
ANALYZE;
SELECT clock_timestamp() AS t0, (SELECT coalesce(max(id), 0) FROM bricks) AS b0 \gset
BEGIN;
SET CONSTRAINTS release_goes_live IMMEDIATE;
UPDATE canon_releases SET state = 'live' WHERE id = 2;
SELECT clock_timestamp() AS t1 \gset
SELECT count(*) AS g4_views FROM dirty_views WHERE txid = pg_current_xact_id() \gset
COMMIT;
SELECT format('WRITE G4 the release published: the guard, the mirror withdrawn and its members re-keyed, every view named due for the worker; its commit derives none | statements %s ms | commit %s ms | %s views marked whole, %s bricks cut, %s places marked',
  ms(:'t0', :'t1'), ms(:'t1', clock_timestamp()::text), :g4_views, (SELECT count(*) FROM bricks WHERE id > :b0), cut_marked(:b0));
-- the views the publish named due, derived by the worker one a transaction (derive_view_due())
SELECT clock_timestamp() AS tv, (SELECT count(*) FROM views_due) AS g4_due \gset
DO $$ BEGIN WHILE derive_view_due() > 0 LOOP COMMIT; END LOOP; END $$;
SELECT format('WRITE G4v the worker derives the %s views the publish named due, one a transaction: %s ms in all', :g4_due, ms(:'tv', clock_timestamp()::text));
-- the release going live marks every traveller it reaches; the background pass derives them again on its basis (a
-- point of view the release makes pickable among them), as the application's job does, each step its own transaction
SELECT clock_timestamp() AS tp, (SELECT count(DISTINCT user_id) FROM traveller_marks) AS g3_reached \gset
DO $$ BEGIN LOOP EXIT WHEN settle_traveller(NULL) IS NULL; COMMIT; END LOOP; END $$;
SELECT format('WRITE G3p the background pass after the release went live: %s travellers derived again in %s ms', :g3_reached, ms(:'tp', clock_timestamp()::text));
SELECT format('CHECK G4 readers read release %s under the %s view, the mirror %s; the continents hold %s leaves whole (%s under the mirror); %s',
  current_release(), (SELECT key FROM points_of_view WHERE id = neutral_pov()), (SELECT state FROM canon_releases WHERE id = 1),
  (SELECT count(*) FROM region_canon rc JOIN regions g ON g.id = rc.region_id JOIN world_views w ON w.id = g.world_view_id AND w.derived_release_id = 2
    WHERE g.world_view_id = :wv_cont AND rc.whole),
  :g3_cont_whole, region_line(:cell));
SELECT bench('RP2 release_problems of the canon''s release, the check its publish ran', 'SELECT * FROM release_problems(2::smallint)', 3);

-- reads under the release and a party's point of view
SELECT bench('R1p by-region list of a country under the canon''s view (CI), page of 500, its countries', page_q('country_places(''CI'')', :today, 'neutral_pov()'));
SELECT bench('R1q the same under CI''s own view (CJ/01 and CJ/04 with it)', page_q('country_places(''CI'', pov(''CI''))', :today, 'pov(''CI'')'));
-- the busiest cell's page over the release, read right after the views were derived over it: within 15 ms (about 9 on
-- the statistics a whole view's derivation reads again, about 21 on those from before it, which scan every membership)
SELECT bench('R1r by-region list, the busiest cell over the release, page of 500, its countries under CI''s view', page_q('t_region_places(' || :cell || ')', :today, 'pov(''CI'')')) AS r1r \gset
SELECT :'r1r' UNION ALL SELECT perf_budget(:'r1r', 15);
-- the default view: the canon browsed as itself (canon_listing), a country's page and every Stage 1 region's counts
SELECT id AS ci_canon FROM canon_regions WHERE external_id = 'CI' \gset
SELECT bench('R1s the canon''s by-region list of a country (CI, the default view), page of 500, full row', page_q('t_canon_listing(ARRAY[' || :ci_canon || '])', :today));
SELECT bench('R3c the canon''s tree counts, every Stage 1 region x kinds, as its list counts them (canon_region_counts)', 'SELECT * FROM canon_region_counts(NULL, NULL, int4range(' || :today || ', ' || :today || ', ''[]''))');
-- the canon's list expands the regions given to the regions under them once, materialized (canon_listing_kinds, ru),
-- whatever the plan's estimate of the placed rows: at full size the step runs in one loop (the smoke holds the same
-- assertion on its fixture)
CREATE OR REPLACE FUNCTION cte_loops(q text, cte text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE j jsonb;
BEGIN
  EXECUTE 'EXPLAIN (ANALYZE, FORMAT JSON) ' || q INTO j;
  RETURN (WITH RECURSIVE n(p) AS (SELECT j -> 0 -> 'Plan' UNION ALL SELECT c FROM n CROSS JOIN LATERAL jsonb_array_elements(n.p -> 'Plans') c)
          SELECT coalesce(string_agg(p ->> 'Actual Loops', ','), 'none') FROM n WHERE p ->> 'Subplan Name' = 'CTE ' || cte);
END $$;
SELECT cte_loops(format('SELECT * FROM canon_listing_kinds(%L::int[], NULL, int4range(%s, %s, ''[]''))',
                        (SELECT array_agg(crr.region_id ORDER BY crr.region_id) FROM canon_region_releases crr WHERE crr.release_id = current_release() AND crr.parent_region_id IS NULL),
                        :today, :today), 'ru') AS r3c_ru \gset
SELECT perf_holds(format('CHECK R3c the canon''s list expands the %s Stage 1 regions of the live release once: its step ru runs in %s loop(s)',
                         (SELECT count(*) FROM canon_region_releases crr WHERE crr.release_id = current_release() AND crr.parent_region_id IS NULL), :'r3c_ru'),
                  CASE WHEN :'r3c_ru' = '1' THEN 0 ELSE 1 END);
SELECT bench('R4p markers of a country in a box under CI''s view (10..16 E, 40..44 N)', $q$
SELECT cp.place_id, round(ST_X(cp.location)::numeric, 5) lon, round(ST_Y(cp.location)::numeric, 5) lat, p.name, m.kind_id, m.type
  FROM (SELECT DISTINCT ON (c.place_id) c.place_id, c.location FROM country_places('CI', NULL, pov('CI'), ST_MakeEnvelope(10, 40, 16, 44, 4326)) c) cp
  JOIN places p ON p.id = cp.place_id
  JOIN LATERAL (SELECT m.kind_id, m.type FROM memberships m
                 WHERE m.place_id = cp.place_id AND m.offered_days @> (SELECT today_day()) AND NOT m.crowded ORDER BY m.kind_id LIMIT 1) m ON true $q$);
SELECT bench('K1p k of N of a country under CI''s view over the release, the traveller', 'SELECT * FROM country_progress(' || :traveller || ', ''CI'', pov(''CI''))');
SELECT bench('K2p k of N of the continent of Rome over the release, the traveller', 'SELECT * FROM view_paint(' || :traveller || ', (SELECT g.world_view_id FROM regions g WHERE g.id = ' || :cont2 || '), NULL, ' || :cont2 || ')');
SELECT format('CHECK K over the release: CI reads %s of %s under the canon''s view and %s of %s under its own; CJ %s of %s and %s of %s; the continent of Rome %s of %s',
  a.k, a.n, b.k, b.n, c.k, c.n, d.k, d.n, e.k, e.n)
  FROM country_progress(:traveller, 'CI') a, country_progress(:traveller, 'CI', pov('CI')) b,
       country_progress(:traveller, 'CJ') c, country_progress(:traveller, 'CJ', pov('CI')) d, view_paint(:traveller, (SELECT g.world_view_id FROM regions g WHERE g.id = :cont2), NULL, :cont2) e;
SELECT format('CHECK the Rome card''s countries: %s under the canon''s view, %s under CI''s',
  (SELECT string_agg(c.key, ',' ORDER BY c.key) FROM place_countries(ARRAY[:rome_card], neutral_pov()) x JOIN countries c ON c.id = x.country_id),
  (SELECT string_agg(c.key, ',' ORDER BY c.key) FROM place_countries(ARRAY[:rome_card], pov('CI')) x JOIN countries c ON c.id = x.country_id));

-- ---------------------------------------------------------------- settle at scale: N places marked, settled by one commit
-- mark_places(ids) settles what the inputs decide; the ground steps (countries, placement, what lies within what,
-- the crowding pins) run only for a place whose ground key moved (rule 4). mark_places(ids, true) forces them, as a
-- region's drain does.
ANALYZE;

SELECT clock_timestamp() AS t0 \gset
BEGIN;
SELECT mark_places(ARRAY(SELECT id FROM places WHERE merged_into_id IS NULL ORDER BY id LIMIT 300)) \gset
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT format('WRITE S settle of %s places | statements %s ms | commit (settle) %s ms', 300, ms(:'t0', :'t1'), ms(:'t1', clock_timestamp()::text));

SELECT clock_timestamp() AS t0 \gset
BEGIN;
SELECT mark_places(ARRAY(SELECT id FROM places WHERE merged_into_id IS NULL ORDER BY id LIMIT 1000)) \gset
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT format('WRITE S settle of %s places | statements %s ms | commit (settle) %s ms', 1000, ms(:'t0', :'t1'), ms(:'t1', clock_timestamp()::text));

SELECT clock_timestamp() AS t0 \gset
BEGIN;
SELECT mark_places(ARRAY(SELECT id FROM places WHERE merged_into_id IS NULL ORDER BY id LIMIT 3000)) \gset
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT format('WRITE S settle of %s places | statements %s ms | commit (settle) %s ms', 3000, ms(:'t0', :'t1'), ms(:'t1', clock_timestamp()::text));

SELECT clock_timestamp() AS t0 \gset
BEGIN;
SELECT mark_places(ARRAY(SELECT id FROM places WHERE merged_into_id IS NULL ORDER BY id LIMIT 3000), true) \gset
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT format('WRITE S settle of %s places, ground included | statements %s ms | commit (settle) %s ms', 3000, ms(:'t0', :'t1'), ms(:'t1', clock_timestamp()::text));

SELECT clock_timestamp() AS t0 \gset
BEGIN;
SELECT mark_places(ARRAY(SELECT id FROM places WHERE merged_into_id IS NULL AND id % 8 = 0 ORDER BY id LIMIT 3000)) \gset
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT format('WRITE S settle of %s places spread over the catalogue (every eighth) | statements %s ms | commit (settle) %s ms', 3000, ms(:'t0', :'t1'), ms(:'t1', clock_timestamp()::text));

SELECT clock_timestamp() AS t0 \gset
BEGIN;
SELECT mark_places(ARRAY(SELECT id FROM places WHERE merged_into_id IS NULL ORDER BY id LIMIT 10000)) \gset
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT format('WRITE S settle of %s places | statements %s ms | commit (settle) %s ms', 10000, ms(:'t0', :'t1'), ms(:'t1', clock_timestamp()::text));

SELECT clock_timestamp() AS t0 \gset
BEGIN;
SELECT mark_places(ARRAY(SELECT id FROM places WHERE merged_into_id IS NULL ORDER BY id LIMIT 10000), true) \gset
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT format('WRITE S settle of %s places, ground included | statements %s ms | commit (settle) %s ms', 10000, ms(:'t0', :'t1'), ms(:'t1', clock_timestamp()::text));

-- the whole catalogue, settled again from nothing but its statements: the result must not move
CREATE TABLE snap_m AS SELECT * FROM memberships;
CREATE TABLE snap_p AS SELECT id, name, other_names, description, subtitle, picture_url, picture_credit, wikipedia_url, location, outline, line, shape, stood_days, closed_days, has_parts, proposed_name, proposed_location, ground_key FROM places;
CREATE TABLE snap_wl AS SELECT * FROM whole_leaves;
CREATE TABLE snap_pg AS SELECT * FROM place_canon;
CREATE TABLE snap_pk AS SELECT * FROM place_bricks;
CREATE TABLE snap_pa AS SELECT * FROM placement_asks;
CREATE TABLE snap_lw AS SELECT * FROM lies_within;
CREATE TABLE snap_pvr AS SELECT * FROM place_view_regions;
CREATE TABLE snap_rc AS SELECT * FROM region_canon;
CREATE TABLE snap_rb AS SELECT * FROM region_bricks;
CREATE OR REPLACE FUNCTION snap_diff() RETURNS text LANGUAGE sql AS $$
  SELECT format('memberships %s, places %s, whole_leaves %s, place_canon %s, place_bricks %s, placement_asks %s, lies_within %s, place_view_regions %s, region_canon %s, region_bricks %s rows differ',
  (SELECT count(*) FROM ((SELECT * FROM memberships EXCEPT SELECT * FROM snap_m) UNION ALL (SELECT * FROM snap_m EXCEPT SELECT * FROM memberships)) x),
  (SELECT count(*) FROM ((SELECT id, name, other_names, description, subtitle, picture_url, picture_credit, wikipedia_url, location, outline, line, shape, stood_days, closed_days, has_parts, proposed_name, proposed_location, ground_key FROM places EXCEPT SELECT * FROM snap_p)
                          UNION ALL (SELECT * FROM snap_p EXCEPT SELECT id, name, other_names, description, subtitle, picture_url, picture_credit, wikipedia_url, location, outline, line, shape, stood_days, closed_days, has_parts, proposed_name, proposed_location, ground_key FROM places)) x),
  (SELECT count(*) FROM ((SELECT * FROM whole_leaves EXCEPT SELECT * FROM snap_wl) UNION ALL (SELECT * FROM snap_wl EXCEPT SELECT * FROM whole_leaves)) x),
  (SELECT count(*) FROM ((SELECT * FROM place_canon EXCEPT SELECT * FROM snap_pg) UNION ALL (SELECT * FROM snap_pg EXCEPT SELECT * FROM place_canon)) x),
  (SELECT count(*) FROM ((SELECT * FROM place_bricks EXCEPT SELECT * FROM snap_pk) UNION ALL (SELECT * FROM snap_pk EXCEPT SELECT * FROM place_bricks)) x),
  (SELECT count(*) FROM ((SELECT * FROM placement_asks EXCEPT SELECT * FROM snap_pa) UNION ALL (SELECT * FROM snap_pa EXCEPT SELECT * FROM placement_asks)) x),
  (SELECT count(*) FROM ((SELECT * FROM lies_within EXCEPT SELECT * FROM snap_lw) UNION ALL (SELECT * FROM snap_lw EXCEPT SELECT * FROM lies_within)) x),
  (SELECT count(*) FROM ((SELECT * FROM place_view_regions EXCEPT SELECT * FROM snap_pvr) UNION ALL (SELECT * FROM snap_pvr EXCEPT SELECT * FROM place_view_regions)) x),
  (SELECT count(*) FROM ((SELECT * FROM region_canon EXCEPT SELECT * FROM snap_rc) UNION ALL (SELECT * FROM snap_rc EXCEPT SELECT * FROM region_canon)) x),
  (SELECT count(*) FROM ((SELECT * FROM region_bricks EXCEPT SELECT * FROM snap_rb) UNION ALL (SELECT * FROM snap_rb EXCEPT SELECT * FROM region_bricks)) x)) $$;

-- every place, its ground unchanged (what a source's priority change marks: mark_register)
SELECT clock_timestamp() AS t0 \gset
BEGIN;
SELECT mark_places(ARRAY(SELECT id FROM places)) \gset
SELECT count(*) AS s_nog FROM dirty_places \gset
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT format('WRITE S settle of the whole catalogue, ground unchanged (%s places, a priority change) | statements %s ms | commit (settle) %s ms', :s_nog, ms(:'t0', :'t1'), ms(:'t1', clock_timestamp()::text));
SELECT 'CHECK settling everything again, ground unchanged, moves nothing: ' || snap_diff();

-- every place, ground included, and every work: round 7's mark_all (round 8's marks every view whole as well, below)
SELECT clock_timestamp() AS t0 \gset
BEGIN;
SELECT mark_places(ARRAY(SELECT id FROM places), true) \gset
SELECT mark_works(ARRAY(SELECT id FROM works)) \gset
SELECT (SELECT count(*) FROM places) + (SELECT count(*) FROM works) AS s_pw \gset
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT format('WRITE S settle of the whole catalogue, ground included, no view (round 7''s mark_all: %s places and works) | statements %s ms | commit (settle) %s ms', :s_pw, ms(:'t0', :'t1'), ms(:'t1', clock_timestamp()::text));
SELECT 'CHECK settling everything again, ground included, moves nothing: ' || snap_diff();

SELECT clock_timestamp() AS t0 \gset
BEGIN;
SELECT mark_all() AS s_all \gset
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT format('WRITE S settle of the whole catalogue, ground and views included (mark_all: %s places, works and views) | statements %s ms | commit (settle: derive_view, settle) %s ms', :s_all, ms(:'t0', :'t1'), ms(:'t1', clock_timestamp()::text));
SELECT 'CHECK settling everything again moves nothing: ' || snap_diff();
SELECT 'CHECK every traveller derived again from scratch differs from the stored state in no row: '
       || (SELECT CASE WHEN count(*) = 0 THEN 'none' ELSE count(*) || ' rows, the first ' || min(d.family || ' ' || d.side || ' ' || d.row_text) END FROM traveller_drift() d);
SELECT 'CHECK crowding at the end equals a recount: ' || string_agg(crowd_check(id), '; ' ORDER BY id) FROM kinds WHERE crowd_limit IS NOT NULL;
SELECT format('CHECK placement at the end (the release): %s', canon_check(2::smallint));
-- ---------------------------------------------------------------- maps: a map of the architecture export's shape over the styled places
-- A map of the architecture export's size (integration.md § 5: 889 nodes; here 21 families, each with six children
-- and as many grandchildren, 903 nodes) fed by P149 for places, and every fourth place with a Wikidata record
-- classified by it under one of the nodes' items, public, as every reader of a map reads only what its reader may see
-- (maps_shown()). M1 is what a change of the map's own rows asks (mark_maps): every pair of the map written again; M2
-- what the traveller saw at a family ("you saw 7", no N), its 43 nodes below it.
INSERT INTO maps (slug, is_public) VALUES ('architecture', true) RETURNING id AS pm \gset
INSERT INTO map_terms (map_id, vocab, term, counts, single, acyclic, tree) VALUES (:pm, 'link', 'variant_of', true, true, true, true);
INSERT INTO map_feeds (map_id, feed, subjects) VALUES (:pm, 'P149', '{place}');
INSERT INTO map_nodes (map_id, key, item) SELECT :pm, 'Q' || (7000000 + i), 'Q' || (7000000 + i) FROM generate_series(1, 903) i;
INSERT INTO map_edges (map_id, node_id, kind, target_id)
SELECT :pm, c.id, 'variant_of', p.id
  FROM generate_series(22, 903) i
  JOIN map_nodes c ON c.map_id = :pm AND c.key = 'Q' || (7000000 + i)
  JOIN map_nodes p ON p.map_id = :pm AND p.key = 'Q' || (7000000 + CASE WHEN i <= 147 THEN (i - 22) / 6 + 1 ELSE (i - 148) / 6 + 22 END);
SELECT id AS pm_top FROM map_nodes WHERE map_id = :pm AND key = 'Q7000001' \gset
SELECT max(id) AS pm_run FROM runs WHERE source_id = 12 \gset
BEGIN;
CREATE TEMP TABLE pm_styled ON COMMIT DROP AS
SELECT r.id AS record_id, i.value || '$' || upper(md5('P149:Q' || (7000001 + r.place_id % 903))) AS skey, 'Q' || (7000001 + r.place_id % 903) AS item
  FROM records r JOIN identifiers i ON i.id = r.identifier_id
 WHERE r.source_id = 12 AND r.place_id % 4 = 0 AND r.status = 'accepted';
WITH c AS (INSERT INTO claims (record_id, field, statement_key) SELECT record_id, 'classified_as', skey FROM pm_styled RETURNING id, record_id)
INSERT INTO claim_versions (claim_id, value_item, role, asserted_run_id)
SELECT c.id, s.item, 'P149', :pm_run FROM c JOIN pm_styled s ON s.record_id = c.record_id;
COMMIT;
SELECT clock_timestamp() AS t0 \gset
BEGIN;
SELECT mark_maps(ARRAY[:pm]::smallint[]) \gset
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT format('WRITE M1 a map-wide settle of the architecture map (%s nodes) over the catalogue''s styled places (%s) | statements %s ms | commit (settle) %s ms | %s pairs',
  (SELECT count(*) FROM map_nodes WHERE map_id = :pm), (SELECT count(DISTINCT place_id) FROM node_subjects ns JOIN map_nodes n ON n.id = ns.node_id AND n.map_id = :pm),
  ms(:'t0', :'t1'), ms(:'t1', clock_timestamp()::text), (SELECT count(*) FROM node_subjects ns JOIN map_nodes n ON n.id = ns.node_id AND n.map_id = :pm));
SELECT bench('M2 what a traveller saw at a top node of the architecture map (a family, 43 nodes), the traveller of 1,000 visits', 'SELECT * FROM nodes_seen(' || :traveller || ', ARRAY[' || :pm_top || '])');
-- ---------------------------------------------------------------- maps at a styles map's size: the node page, the closing, the suggestions, the badges
-- The architecture map grown to a styles map's size: every place with a Wikidata record classified under one of its
-- nodes (about eleven at each), and two goals of level 2 whose places stand only in the release's expedition units
-- (JP's, under family 21) and its closed ones (JO's, under family 20), 905 nodes. Then its editor's lists as the map
-- writer writes them, a node's list whole after the pairs are settled: ten representatives at each node drawn by rule
-- from the subjects counted at it, so a family names subjects its descendants name too (a unit comes once on a page,
-- the badge goes on the deepest); the 21 families its goals of level 1 and their 126 children and the two above of
-- level 2; every third node passing two leads up its tree.
-- Then what a traveller's screens read: a family's page (its representatives composed up its tree with the traveller's
-- marks, "you saw n", its card), the map's closing, what is worth seeing in the busiest cell across every public map,
-- a country's slice of the map and a place's badges. Each reader has its budget, checked after the last line.
SELECT clock_timestamp() AS t0 \gset
BEGIN;
INSERT INTO map_nodes (map_id, key, item) VALUES (:pm, 'Q7000904', 'Q7000904'), (:pm, 'Q7000905', 'Q7000905');
INSERT INTO map_edges (map_id, node_id, kind, target_id)
SELECT :pm, c.id, 'variant_of', p.id
  FROM map_nodes c JOIN map_nodes p ON p.map_id = :pm AND p.key = CASE c.key WHEN 'Q7000904' THEN 'Q7000021' ELSE 'Q7000020' END
 WHERE c.map_id = :pm AND c.key IN ('Q7000904', 'Q7000905');
CREATE TEMP TABLE pm_grown ON COMMIT DROP AS
SELECT r.id AS record_id, i.value AS ivalue, 'Q' || (7000001 + r.place_id % 903) AS item
  FROM records r JOIN identifiers i ON i.id = r.identifier_id
 WHERE r.source_id = 12 AND r.place_id % 4 <> 0 AND r.status = 'accepted'
UNION
SELECT r.id, i.value, CASE left(cr.external_id, 2) WHEN 'JP' THEN 'Q7000904' ELSE 'Q7000905' END
  FROM records r JOIN identifiers i ON i.id = r.identifier_id
  JOIN place_canon pc ON pc.place_id = r.place_id AND pc.release_id = 2 AND pc.listing = 'offered' AND pc.days @> :today
  JOIN canon_regions cr ON cr.id = pc.region_id AND left(cr.external_id, 2) IN ('JP', 'JO')
 WHERE r.source_id = 12 AND r.status = 'accepted';
WITH c AS (INSERT INTO claims (record_id, field, statement_key)
           SELECT record_id, 'classified_as', ivalue || '$' || upper(md5('P149:' || item)) FROM pm_grown RETURNING id, record_id, statement_key)
INSERT INTO claim_versions (claim_id, value_item, role, asserted_run_id)
SELECT c.id, g.item, 'P149', :pm_run FROM c JOIN pm_grown g ON g.record_id = c.record_id AND c.statement_key = g.ivalue || '$' || upper(md5('P149:' || g.item));
SELECT count(*) AS m1b_n FROM pm_grown \gset
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT format('WRITE M1b the feed grown: %s more statements classify the catalogue''s places (two new goals'' places in the expedition and closed units among them) | statements %s ms | commit (settle) %s ms | %s pairs of %s places at %s nodes',
  :m1b_n, ms(:'t0', :'t1'), ms(:'t1', clock_timestamp()::text),
  (SELECT count(*) FROM node_subjects ns JOIN map_nodes n ON n.id = ns.node_id AND n.map_id = :pm),
  (SELECT count(DISTINCT place_id) FROM node_subjects ns JOIN map_nodes n ON n.id = ns.node_id AND n.map_id = :pm),
  (SELECT count(*) FROM map_nodes WHERE map_id = :pm));
ANALYZE node_subjects, map_nodes, map_edges;
SELECT clock_timestamp() AS t0 \gset
BEGIN;
INSERT INTO map_representatives (map_id, node_id, ord, item, source)
WITH RECURSIVE d (top_id, node_id) AS (SELECT n.id, n.id FROM map_nodes n WHERE n.map_id = :pm
                                       UNION ALL
                                       SELECT d.top_id, t.node_id FROM d JOIN map_tree t ON t.parent_id = d.node_id),
s AS (SELECT DISTINCT d.top_id, ns.place_id FROM d JOIN node_subjects ns ON ns.node_id = d.node_id WHERE ns.place_id IS NOT NULL),
o AS (SELECT s.top_id, s.place_id, (SELECT min(oi.item) FROM own_items oi WHERE oi.place_id = s.place_id) AS item FROM s),
r AS (SELECT o.top_id, o.item, row_number() OVER (PARTITION BY o.top_id ORDER BY md5(o.top_id || ':' || o.place_id)) AS ord FROM o WHERE o.item IS NOT NULL)
SELECT :pm, r.top_id, r.ord, r.item, 'perf fixture' FROM r WHERE r.ord <= 10;
UPDATE map_nodes SET goal = CASE WHEN substr(key, 2)::int <= 7000021 THEN 1 WHEN substr(key, 2)::int <= 7000147 OR substr(key, 2)::int > 7000903 THEN 2 END,
                     leads = CASE WHEN substr(key, 2)::int % 3 = 0 THEN 2 ELSE 1 END
 WHERE map_id = :pm;
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT format('WRITE M1c the editor''s lists: %s representatives checked as written, %s goals, %s nodes passing two leads | statements %s ms | commit (goals checked, settle) %s ms',
  (SELECT count(*) FROM map_representatives WHERE map_id = :pm), (SELECT count(*) FROM map_nodes WHERE map_id = :pm AND goal IS NOT NULL),
  (SELECT count(*) FROM map_nodes WHERE map_id = :pm AND leads = 2), ms(:'t0', :'t1'), ms(:'t1', clock_timestamp()::text));
ANALYZE map_representatives, map_nodes, node_subjects;
SELECT format('CHECK the styles map: %s nodes (%s goals of level 1, %s of level 2; %s pass two leads), %s pairs of %s places; %s representatives naming %s places, %s of them named by more than one list; the traveller ticked %s of its places',
  (SELECT count(*) FROM map_nodes WHERE map_id = :pm), (SELECT count(*) FROM map_nodes WHERE map_id = :pm AND goal = 1),
  (SELECT count(*) FROM map_nodes WHERE map_id = :pm AND goal = 2), (SELECT count(*) FROM map_nodes WHERE map_id = :pm AND leads = 2),
  (SELECT count(*) FROM node_subjects ns JOIN map_nodes n ON n.id = ns.node_id AND n.map_id = :pm),
  (SELECT count(DISTINCT place_id) FROM node_subjects ns JOIN map_nodes n ON n.id = ns.node_id AND n.map_id = :pm),
  (SELECT count(*) FROM map_representatives WHERE map_id = :pm), (SELECT count(DISTINCT item) FROM map_representatives WHERE map_id = :pm),
  (SELECT count(*) FROM (SELECT item FROM map_representatives WHERE map_id = :pm GROUP BY item HAVING count(*) > 1) x),
  (SELECT count(DISTINCT v.place_id) FROM visits v WHERE v.user_id = :traveller
      AND v.place_id IN (SELECT ns.place_id FROM node_subjects ns JOIN map_nodes n ON n.id = ns.node_id AND n.map_id = :pm)));
\if :{?maps_stop}
\echo == stopped before the map readers (maps_stop)
\q
\endif
-- the key of a country of the release (CI), as a statement naming it makes one; the place named by the most lists
INSERT INTO region_keys (canon_region_id, label)
SELECT cr.id, 'Fixture country CI' FROM canon_regions cr
 WHERE cr.external_id = 'CI' AND NOT EXISTS (SELECT 1 FROM region_keys rk WHERE rk.canon_region_id = cr.id);
SELECT rk.id AS pm_key FROM region_keys rk JOIN canon_regions cr ON cr.id = rk.canon_region_id AND cr.external_id = 'CI' \gset
SELECT region_view_key(:cell) AS cell_key \gset
SELECT o.place_id AS pm_badge, count(*) AS pm_badge_lists FROM map_representatives r JOIN own_items o ON o.item = r.item
 WHERE r.map_id = :pm GROUP BY o.place_id ORDER BY count(*) DESC, o.place_id LIMIT 1 \gset
SELECT bench('M3 a family''s page (43 nodes): its representatives composed up its tree, with the traveller''s marks', 'SELECT * FROM node_representatives(' || :pm_top || ', ' || :traveller || ')') AS m3 \gset
SELECT bench('M3a the same page signed out: its representatives composed up its tree, no marks', 'SELECT * FROM node_representatives(' || :pm_top || ')') AS m3a \gset
SELECT bench('M3b the same page: what the traveller saw there ("you saw n"), the map grown', 'SELECT * FROM nodes_seen(' || :traveller || ', ARRAY[' || :pm_top || '])') AS m3b \gset
SELECT bench('M3c the same page: its card (name, gloss, article, picture, path)', 'SELECT * FROM node_card(' || :pm_top || ')') AS m3c \gset
SELECT bench('M4 the map''s closing: its goals per level and line, seen and in the wild, the traveller', 'SELECT * FROM map_closing(' || :traveller || ', ARRAY[' || :pm || ']::smallint[])') AS m4 \gset
SELECT bench('M5 what is worth seeing in the busiest cell across every public map (ten lines, a place once)', 'SELECT * FROM region_suggestions(' || :cell_key || ', 10)') AS m5 \gset
SELECT bench('M6 a country''s slice of the map (CI over the release), the traveller', 'SELECT * FROM map_slice(' || :traveller || ', ' || :pm || '::smallint, ' || :pm_key || ')') AS m6 \gset
SELECT bench('M7 a place''s badges (' || :pm_badge || ', named by ' || :pm_badge_lists || ' lists)', 'SELECT * FROM subject_badges(' || :pm_badge || ')') AS m7 \gset
SELECT :'m3' UNION ALL SELECT :'m3a' UNION ALL SELECT :'m3b' UNION ALL SELECT :'m3c' UNION ALL SELECT :'m4' UNION ALL SELECT :'m5' UNION ALL SELECT :'m6' UNION ALL SELECT :'m7';
SELECT format('CHECK M3 the family''s page: %s representatives (%s marked seen) from %s nodes, %s of them its own; you saw %s',
  count(*), count(*) FILTER (WHERE r.seen), count(DISTINCT r.from_node_id), count(*) FILTER (WHERE r.from_node_id = :pm_top),
  (SELECT p.seen FROM nodes_seen(:traveller, ARRAY[:pm_top]) p))
  FROM node_representatives(:pm_top, :traveller) r;
SELECT 'CHECK M4 the closing: ' || string_agg(format('level %s %s %s of %s (%s in the wild)', c.level, c.line, c.k, c.n, c.wild), '; ' ORDER BY c.level, array_position(ARRAY['ordinary', 'expedition', 'closed', 'gone'], c.line))
  FROM map_closing(:traveller, ARRAY[:pm]::smallint[]) c;
SELECT format('CHECK M5 the suggestions: %s lines (%s from the map), %s places, %s listed twice', count(DISTINCT s.line), count(DISTINCT s.line) FILTER (WHERE s.map_id = :pm),
  count(*), count(*) - count(DISTINCT coalesce(s.place_id, -s.work_id)))
  FROM region_suggestions(:cell_key, 10) s;
SELECT 'CHECK M6 the slice of CI: ' || coalesce(string_agg(format('level %s: %s goals, seen anywhere %s, here %s', s.level, s.n, s.seen_anywhere, s.seen_here), '; ' ORDER BY s.level), 'none')
  FROM map_slice(:traveller, :pm::smallint, :pm_key) s;
SELECT format('CHECK M7 the place''s badges: %s (%s)', count(*), coalesce(string_agg(b.name, ', ' ORDER BY b.name), 'none')) FROM subject_badges(:pm_badge) b;
-- the budgets: a node's page composes its representatives within 50 ms signed out; with the traveller's marks it
-- reads what the traveller saw, as "you saw n" does, so both within 100 (round 11 read it at 73 ms on a quarter of the
-- pairs), its card within 10; a slice, a page's one read, within 300; the closing and the suggestions, each a page's
-- one read too but over every goal of the map (the suggestions over every map), within 400 on the largest map the
-- fixture builds: their remaining cost is admission asked pair by pair and each representative's count check, rules
-- with one owner each, which a cache would give a second; a place's badges, one read of its card, within 20
SELECT perf_budget(l, b) FROM (VALUES (:'m3', 100), (:'m3a', 50), (:'m3b', 100), (:'m3c', 10), (:'m4', 400), (:'m5', 400), (:'m6', 300), (:'m7', 20)) v(l, b);
-- A bounded node, as Romanesque churches of Italy is bounded to Italy over a filled kind: the family whose list holds
-- the most places in CI bounded to CI by its region label, so its list holds what lies in CI's ground, decided per
-- subject at the settle (grounds_within()). M3g its page with the traveller's marks, M4b the map's closing over it.
SELECT l.list_id AS pm_bnd FROM node_lists(ARRAY(SELECT n.id FROM map_nodes n WHERE n.map_id = :pm AND n.goal = 1)) l
 GROUP BY l.list_id ORDER BY count(DISTINCT l.place_id) FILTER (WHERE l.place_id IN (SELECT kp.place_id FROM key_places(:pm_key) kp)) DESC, l.list_id
 LIMIT 1 \gset
SELECT count(DISTINCT l.place_id) AS pm_bnd_before FROM node_lists(ARRAY[:pm_bnd]) l \gset
SELECT clock_timestamp() AS t0 \gset
BEGIN;
INSERT INTO map_terms (map_id, vocab, term) VALUES (:pm, 'region', 'Fixture country CI');
UPDATE map_terms SET region_key_id = :pm_key, decided_by = (SELECT u.id FROM users u WHERE u.uuid = '00000000-0000-4000-8000-000000000001'), decided_at = now()
 WHERE map_id = :pm AND vocab = 'region' AND term = 'Fixture country CI';
INSERT INTO map_node_terms (map_id, node_id, vocab, term) VALUES (:pm, :pm_bnd, 'region', 'Fixture country CI');
UPDATE map_nodes SET bounded = true WHERE id = :pm_bnd;
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT format('WRITE M1e a family bounded to CI | statements %s ms | commit (settle) %s ms', ms(:'t0', :'t1'), ms(:'t1', clock_timestamp()::text));
ANALYZE node_subjects;
SELECT bench('M3g a bounded family''s page: its representatives composed up its tree, with the traveller''s marks', 'SELECT * FROM node_representatives(' || :pm_bnd || ', ' || :traveller || ')') AS m3g \gset
SELECT bench('M4b the map''s closing with a bounded goal, the traveller', 'SELECT * FROM map_closing(' || :traveller || ', ARRAY[' || :pm || ']::smallint[])') AS m4b \gset
SELECT :'m3g' UNION ALL SELECT :'m4b';
SELECT format('CHECK M3g the bounded family: %s subjects listed of %s before, %s of them outside CI; %s representatives (%s marked seen)',
  (SELECT count(DISTINCT l.place_id) FROM node_lists(ARRAY[:pm_bnd]) l), :pm_bnd_before,
  (SELECT count(DISTINCT l.place_id) FROM node_lists(ARRAY[:pm_bnd]) l WHERE l.place_id NOT IN (SELECT kp.place_id FROM key_places(:pm_key) kp)),
  count(*), count(*) FILTER (WHERE r.seen))
  FROM node_representatives(:pm_bnd, :traveller) r;
SELECT 'CHECK M4b the closing with a bounded goal: ' || string_agg(format('level %s %s %s of %s', c.level, c.line, c.k, c.n), '; ' ORDER BY c.level, array_position(ARRAY['ordinary', 'expedition', 'closed', 'gone'], c.line))
  FROM map_closing(:traveller, ARRAY[:pm]::smallint[]) c;
-- the bounded page and closing within the family's and the closing's budgets
SELECT perf_budget(l, b) FROM (VALUES (:'m3g', 100), (:'m4b', 400)) v(l, b);
-- Several public maps, the shapes a traveller meets. M5b: the suggestions of the busiest cell with four more public maps
-- beside the styles map, each a family's subtree taken in its key order to the size of a map ready to load (42, 31, 34
-- and 22 nodes), its subjects classified as the styles map's are and its editor's lists drawn as its, the busiest
-- cell's places first, so a cell's places land on every one: what region_suggestions() composes grows with the maps it
-- touches. M8: a traveller's profile listing the closing of every public map, one call for them all. M3d to M3f: a root's
-- page of the largest real shape, 105 nodes five levels deep: family 2 hung under a grandchild of family 1 (its goals
-- taken off, as no goal stands under one of its level), two of family 3's children with their own and five of its
-- grandchildren under family 1. Each has its budget, checked with the others last.
SELECT clock_timestamp() AS t0 \gset
BEGIN;
INSERT INTO maps (slug, is_public) SELECT 'perf-map-' || j, true FROM generate_series(1, 4) j;
INSERT INTO map_terms (map_id, vocab, term, counts, single, acyclic, tree)
SELECT m.id, 'link', 'variant_of', true, true, true, true FROM maps m WHERE m.slug LIKE 'perf-map-%';
INSERT INTO map_feeds (map_id, feed, subjects) SELECT m.id, 'P149', '{place}' FROM maps m WHERE m.slug LIKE 'perf-map-%';
CREATE TEMP TABLE pm_more ON COMMIT DROP AS
WITH RECURSIVE sizes (j, fam, n) AS (VALUES (1, 'Q7000002', 42), (2, 'Q7000003', 31), (3, 'Q7000004', 34), (4, 'Q7000005', 22)),
d (j, node_id, depth) AS (SELECT s.j, n.id, 0 FROM sizes s JOIN map_nodes n ON n.map_id = :pm AND n.key = s.fam
                          UNION ALL
                          SELECT d.j, t.node_id, d.depth + 1 FROM d JOIN map_tree t ON t.parent_id = d.node_id)
SELECT x.j, x.node_id, x.key FROM (
  SELECT d.j, d.node_id, n.key, row_number() OVER (PARTITION BY d.j ORDER BY d.depth, n.key) AS r FROM d JOIN map_nodes n ON n.id = d.node_id) x
  JOIN sizes s ON s.j = x.j WHERE x.r <= s.n;
INSERT INTO map_nodes (map_id, key, item)
SELECT m.id, p.key, p.key FROM pm_more p JOIN maps m ON m.slug = 'perf-map-' || p.j;
INSERT INTO map_edges (map_id, node_id, kind, target_id)
SELECT m.id, c.id, 'variant_of', pa.id
  FROM pm_more p JOIN maps m ON m.slug = 'perf-map-' || p.j
  JOIN map_tree t ON t.node_id = p.node_id JOIN map_nodes o ON o.id = t.parent_id
  JOIN map_nodes c ON c.map_id = m.id AND c.key = p.key JOIN map_nodes pa ON pa.map_id = m.id AND pa.key = o.key;
-- each map's root its one goal, so a profile closes every map
UPDATE map_nodes n SET goal = 1 FROM maps m
 WHERE m.id = n.map_id AND m.slug LIKE 'perf-map-%' AND n.key IN ('Q7000002', 'Q7000003', 'Q7000004', 'Q7000005');
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT format('WRITE M1d four more public maps (%s nodes) over the styled places | statements %s ms | commit (settle) %s ms | %s pairs',
  (SELECT count(*) FROM map_nodes n JOIN maps m ON m.id = n.map_id AND m.slug LIKE 'perf-map-%'), ms(:'t0', :'t1'), ms(:'t1', clock_timestamp()::text),
  (SELECT count(*) FROM node_subjects ns JOIN map_nodes n ON n.id = ns.node_id JOIN maps m ON m.id = n.map_id AND m.slug LIKE 'perf-map-%'));
ANALYZE map_nodes, map_edges, node_subjects;
BEGIN;
INSERT INTO map_representatives (map_id, node_id, ord, item, source)
WITH RECURSIVE d (map_id, top_id, node_id) AS (SELECT n.map_id, n.id, n.id FROM map_nodes n JOIN maps m ON m.id = n.map_id AND m.slug LIKE 'perf-map-%'
                                               UNION ALL
                                               SELECT d.map_id, d.top_id, t.node_id FROM d JOIN map_tree t ON t.parent_id = d.node_id),
cell AS MATERIALIZED (SELECT kp.place_id FROM key_places(:cell_key) kp),
s AS (SELECT DISTINCT d.map_id, d.top_id, ns.place_id FROM d JOIN node_subjects ns ON ns.node_id = d.node_id WHERE ns.place_id IS NOT NULL),
o AS (SELECT s.map_id, s.top_id, s.place_id, (SELECT min(oi.item) FROM own_items oi WHERE oi.place_id = s.place_id) AS item,
             s.place_id IN (SELECT cell.place_id FROM cell) AS here FROM s),
r AS (SELECT o.map_id, o.top_id, o.item, row_number() OVER (PARTITION BY o.top_id ORDER BY o.here DESC, md5(o.top_id || ':' || o.place_id)) AS ord
        FROM o WHERE o.item IS NOT NULL)
SELECT r.map_id, r.top_id, r.ord, r.item, 'perf fixture' FROM r WHERE r.ord <= 10;
COMMIT;
SELECT format('CHECK M1d the four maps'' lists: %s representatives, %s of them standing in the busiest cell',
  count(*), count(*) FILTER (WHERE o.place_id IN (SELECT kp.place_id FROM key_places(:cell_key) kp)))
  FROM map_representatives r JOIN maps m ON m.id = r.map_id AND m.slug LIKE 'perf-map-%' JOIN own_items o ON o.item = r.item;
ANALYZE map_representatives;
SELECT bench('M5b what is worth seeing in the busiest cell across five public maps (ten lines, a place once)', 'SELECT * FROM region_suggestions(' || :cell_key || ', 10)') AS m5b \gset
SELECT bench('M8 a traveller''s profile: the closing of every public map', 'SELECT * FROM map_closing(' || :traveller || ', ARRAY(SELECT m.id FROM maps m WHERE m.is_public))') AS m8 \gset
SELECT format('CHECK M5b the suggestions: %s lines from %s maps, %s places, %s listed twice', count(DISTINCT s.line), count(DISTINCT s.map_id),
  count(*), count(*) - count(DISTINCT coalesce(s.place_id, -s.work_id)))
  FROM region_suggestions(:cell_key, 10) s;
SELECT format('CHECK M8 the profile: %s maps, %s lines', count(DISTINCT c.map_id), count(*))
  FROM map_closing(:traveller, ARRAY(SELECT m.id FROM maps m WHERE m.is_public)) c;
BEGIN;
UPDATE map_nodes SET goal = NULL
 WHERE map_id = :pm AND (key = 'Q7000002' OR id IN (SELECT t.node_id FROM map_tree t JOIN map_nodes f ON f.id = t.parent_id AND f.map_id = :pm AND f.key = 'Q7000002'));
CREATE TEMP TABLE pm_hang ON COMMIT DROP AS
SELECT c.id AS node_id, p.id AS parent_id FROM map_nodes c, map_nodes p
 WHERE c.map_id = :pm AND p.map_id = :pm AND c.key = 'Q7000002'
   AND p.id = (SELECT min(t2.node_id) FROM map_tree t1 JOIN map_tree t2 ON t2.parent_id = t1.node_id WHERE t1.parent_id = :pm_top)
UNION ALL
SELECT x.node_id, :pm_top FROM (SELECT t.node_id FROM map_tree t JOIN map_nodes f ON f.id = t.parent_id AND f.map_id = :pm AND f.key = 'Q7000003'
                                 ORDER BY t.node_id LIMIT 2) x
UNION ALL
SELECT x.node_id, (SELECT min(t.node_id) FROM map_tree t WHERE t.parent_id = :pm_top)
  FROM (SELECT g.node_id FROM map_tree g
         WHERE g.parent_id = (SELECT t.node_id FROM map_tree t JOIN map_nodes f ON f.id = t.parent_id AND f.map_id = :pm AND f.key = 'Q7000003'
                               ORDER BY t.node_id OFFSET 2 LIMIT 1)
         ORDER BY g.node_id LIMIT 5) x;
DELETE FROM map_edges e USING pm_hang h WHERE e.map_id = :pm AND e.node_id = h.node_id AND e.kind = 'variant_of';
INSERT INTO map_edges (map_id, node_id, kind, target_id) SELECT :pm, h.node_id, 'variant_of', h.parent_id FROM pm_hang h;
COMMIT;
SELECT format('CHECK M3d the root''s subtree: %s nodes, %s levels below it', count(*), max(x.depth))
  FROM (WITH RECURSIVE d (id, depth) AS (SELECT :pm_top, 0 UNION ALL SELECT t.node_id, d.depth + 1 FROM d JOIN map_tree t ON t.parent_id = d.id)
        SELECT d.depth FROM d) x;
SELECT bench('M3d the root''s page (105 nodes, five levels): its representatives composed up its tree, with the traveller''s marks', 'SELECT * FROM node_representatives(' || :pm_top || ', ' || :traveller || ')') AS m3d \gset
SELECT bench('M3e the same page signed out', 'SELECT * FROM node_representatives(' || :pm_top || ')') AS m3e \gset
SELECT bench('M3f the same page: what the traveller saw there ("you saw n")', 'SELECT * FROM nodes_seen(' || :traveller || ', ARRAY[' || :pm_top || '])') AS m3f \gset
SELECT :'m5b' UNION ALL SELECT :'m8' UNION ALL SELECT :'m3d' UNION ALL SELECT :'m3e' UNION ALL SELECT :'m3f';
-- the budgets: the suggestions across five public maps within 600 ms (the four small maps add their few nodes over
-- the same places, composed in the one call); the profile, one closing per public map, within 600 (the large map's
-- closing and four of a few dozen goals); the root's page of 105 nodes within the family's budgets scaled by its
-- subtree, 200 with marks, 100 signed out, 200 for "you saw n"
SELECT perf_budget(l, b) FROM (VALUES (:'m5b', 600), (:'m8', 600), (:'m3d', 200), (:'m3e', 100), (:'m3f', 200)) v(l, b);
-- The stored lists' writers (node_listings, node_compositions, settle_node_lists()): M9 a representative added at the
-- family (its map's compositions composed again at the commit, its lists kept), M9b the map's lists derived again
-- whole, as a counting edge, a region label's view derived again or a release going live asks, M9c a settle of the place
-- the most lists name (its lists, and every tree naming it composed again), then the check that every stored row is its
-- derivation. The budgets: an editor's save of one representative within 2 s, the map's every list within the
-- map-wide settle's own order (M1) at 10 s, a place's settle within 1 s, as a run settles thousands; the check, never on
-- a reader's path, within 30 s.
SELECT (SELECT min(o.item) FROM node_lists(ARRAY[:pm_top]) l JOIN own_items o ON o.place_id = l.place_id
         WHERE o.item NOT IN (SELECT r.item FROM map_representatives r WHERE r.node_id = :pm_top AND r.item IS NOT NULL)) AS pm_new_rep \gset
SELECT clock_timestamp() AS t0 \gset
BEGIN;
INSERT INTO map_representatives (map_id, node_id, ord, item, source) VALUES (:pm, :pm_top, 11, :'pm_new_rep', 'perf fixture');
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT format('WRITE M9 a representative added at the family, the map''s compositions composed again | %s ms commit (settle) | statements %s ms | %s compositions of the map',
  ms(:'t1', clock_timestamp()::text), ms(:'t0', :'t1'),
  (SELECT count(*) FROM node_compositions c JOIN map_nodes n ON n.id = c.node_id AND n.map_id = :pm)) AS m9 \gset
SELECT clock_timestamp() AS t0 \gset
BEGIN;
SELECT mark_maps(ARRAY[:pm]::smallint[], false) \gset
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT format('WRITE M9b the map''s lists derived again whole | %s ms commit (settle) | statements %s ms | %s listings of the map',
  ms(:'t1', clock_timestamp()::text), ms(:'t0', :'t1'),
  (SELECT count(*) FROM node_listings l JOIN map_nodes n ON n.id = l.list_id AND n.map_id = :pm)) AS m9b \gset
SELECT clock_timestamp() AS t0 \gset
BEGIN;
SELECT mark_places(ARRAY[:pm_badge]) \gset
SELECT clock_timestamp() AS t1 \gset
COMMIT;
SELECT format('WRITE M9c a settle of the place %s lists name (%s), its lists and the trees naming it | %s ms commit (settle) | statements %s ms',
  :pm_badge_lists, :pm_badge, ms(:'t1', clock_timestamp()::text), ms(:'t0', :'t1')) AS m9c \gset
SELECT bench('M9d the stored lists and compositions against their derivation (node_lists_out_of_step), every map', 'SELECT * FROM node_lists_out_of_step()', 1) AS m9d \gset
SELECT :'m9' UNION ALL SELECT :'m9b' UNION ALL SELECT :'m9c' UNION ALL SELECT :'m9d';
SELECT format('CHECK M9d the stored lists in step: %s rows differ', count(*)) FROM node_lists_out_of_step();
SELECT perf_budget(l, b) FROM (VALUES (:'m9', 2000), (:'m9b', 10000), (:'m9c', 1000), (:'m9d', 30000)) v(l, b);
-- the rows of every table of the model as the fixture leaves them, counted (the sizes the ledger's (c) rows cite)
SELECT 'CHECK sizes | ' || string_agg(c.relname || ' ' || (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM %I.%I', n.nspname, c.relname), false, true, '')))[1]::text, ', ' ORDER BY c.relname)
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND c.oid NOT IN (SELECT objid FROM pg_depend WHERE deptype = 'e');
-- ---------------------------------------------------------------- scale (-v scale=1): every per-traveller case at 1, 1,000 and 10,000 travellers
-- The scaling lane, a run of its own: everything above it (the base, the load, the reads, the writes, the release and
-- the maps) builds the catalogue every reader below stands on, and the lane stops at its end, before the settle floor
-- and the tiles. It measures by inventory: scale-inventory.tsv (run/scale-inventory.mjs, from the parse trees) names the
-- traveller's tables, every view and function that reads them or takes a traveller, every function calling one, and
-- the triggers a traveller's action fires; the lane checks the file against the loaded catalogue (pg_proc, pg_trigger,
-- pg_depend) and fails when an object of it has no line below. The population is written through the model's gate as
-- a traveller's application writes it (visits, trips, answers; every trigger fires): travellers with a long tail, most
-- light and a few heavy (place ticks lognormal about a median of 50, the heaviest scale_heavy, 2,000 unless given), each
-- with ticks of places, works, regions (a view's and the canon's), countries and own points (pins), class ticks seen at
-- two of their places, a side answered on a place standing on two leaves, and trips dated across the releases. The
-- catalogue is the fixture's, with two things it lacks stated through the gate first: twelve of its places class
-- objects, and three hundred places an outline over a leaf's edge, so a tick there stands on two leaves and asks a side.
-- The measured travellers, a median one (50 place ticks) and the heaviest, are the same rows at every size; the others
-- are added around them: the size called 1 is the two alone, then scale_top (1,000) travellers.
-- Each line measures both at each size (the median of scale_runs runs, 5 unless given: a read by EXPLAIN ANALYZE's
-- execution time, a write by the wall time of its statement in a sub-transaction rolled back, triggers and cascades
-- included) with the traveller's tables' sequential scans and rows read in it (pg_stat_xact_user_tables) and the
-- outer plan's scans. A line is flagged when, at scale_top, its cost passes 1.2 times its cost at 1 (2 ms of slack
-- below 10 ms) and either its time times scale_clock passes half its budget or its rows read pass 1.2 times those at 1:
-- what grows when a read reaches other travellers is the rows it reads (a join without the traveller's key), while a
-- few milliseconds of deeper index probes into tables a thousand times larger, over the same rows, are the tables'
-- size and leave the line its room. It is flagged when its time times scale_clock passes its budget at any size, twice its budget for the heaviest
-- traveller (the target's: a write 50 ms, the map's paint and the progress scale_paint_ms, 100, the past-trip picker
-- 300; else the budget of the screen that reads it, stated beside it), when it scans a traveller's table sequentially
-- or reads more of their rows than it did at 1 (the traveller's filter applied before any join or grouping), or when its
-- outcome is not the one it expects. A line whose flag is a false positive states it (stated, the flag's words) with
-- its reason (stated_why): the verdict leaves that flag out and the report prints it with its reason, so the lane passes
-- and the statement stays in its output. The aggregates over every traveller (the region writer's moves of the ticks a key
-- holds, a view's deletion, a run's gate) are listed apart, at 1 and at scale_top, each with its budget at scale_top.
-- Lines SCALE are the table; the lane fails after printing them when a line is flagged or an object has no line.
\if :{?scale}
\if :{?scale_top}
\else
\set scale_top 1000
\endif
\if :{?scale_heavy}
\else
\set scale_heavy 2300
\endif
\if :{?scale_clock}
\else
\set scale_clock 1.7
\endif
\if :{?scale_paint_ms}
\else
\set scale_paint_ms 100
\endif
SELECT set_config('scale.clock', :'scale_clock', false) IS NOT NULL AS scale_clock_set \gset
\if :{?scale_runs}
\else
\set scale_runs 5
\endif
\echo == scale: the inventory, the classes and two-sided places of the fixture, the measured travellers
SET statement_timeout = 0;
-- the travellers of the reads above go: the lane's population is its own
DELETE FROM users WHERE role = 'user';
CREATE TABLE scale_inventory (what text NOT NULL, object text NOT NULL, why text NOT NULL);
\copy scale_inventory FROM PROGRAM 'grep -v ^# scale-inventory.tsv'
-- the file against the loaded catalogue: a function taking a traveller, a trigger on a traveller's table or on users,
-- a view over a traveller's table, that the file does not name, or an object it names that the catalogue lacks
CREATE OR REPLACE FUNCTION scale_inventory_drift() RETURNS TABLE (object text, why text) LANGUAGE sql AS $$
  WITH tt AS (SELECT i.object FROM scale_inventory i WHERE i.what = 'table'),
  fn AS (
    SELECT DISTINCT p.proname::text AS object FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace AND n.nspname = 'public'
     WHERE p.proargnames IS NOT NULL AND EXISTS (SELECT 1 FROM unnest(p.proargnames, coalesce(p.proargmodes::text[], array_fill('i'::text, ARRAY[cardinality(p.proargnames)]))) a(nm, md)
                    WHERE a.md IN ('i', 'b', 'v') AND a.nm IN ('p_user', 'user_id', 'p_user_id'))),
  tg AS (
    SELECT t.tgname::text AS object FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
     WHERE NOT t.tgisinternal AND (c.relname IN (SELECT tt.object FROM tt) OR c.relname = 'users')),
  vw AS (
    WITH RECURSIVE d (oid) AS (
      SELECT c.oid FROM pg_class c WHERE c.relname IN (SELECT tt.object FROM tt)
      UNION
      SELECT r.ev_class FROM d JOIN pg_depend x ON x.refobjid = d.oid AND x.classid = 'pg_rewrite'::regclass
        JOIN pg_rewrite r ON r.oid = x.objid WHERE r.ev_class <> d.oid)
    SELECT c.relname::text AS object FROM d JOIN pg_class c ON c.oid = d.oid WHERE c.relkind = 'v')
  SELECT x.object, x.why FROM (
    SELECT fn.object, 'a function taking a traveller' AS why FROM fn WHERE fn.object NOT IN (SELECT i.object FROM scale_inventory i WHERE i.what = 'function')
    UNION ALL SELECT tg.object, 'a trigger on a traveller''s table or on users' FROM tg WHERE tg.object NOT IN (SELECT i.object FROM scale_inventory i WHERE i.what = 'trigger')
    UNION ALL SELECT vw.object, 'a view over a traveller''s table' FROM vw WHERE vw.object NOT IN (SELECT i.object FROM scale_inventory i WHERE i.what = 'view')
    UNION ALL SELECT i.object, 'named by the file, absent from the catalogue' FROM scale_inventory i
     WHERE NOT (i.what = 'function' AND EXISTS (SELECT 1 FROM pg_proc p WHERE p.proname = i.object))
       AND NOT (i.what = 'trigger' AND EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgname = i.object AND NOT t.tgisinternal))
       AND NOT (i.what IN ('view', 'table') AND EXISTS (SELECT 1 FROM pg_class c WHERE c.relname = i.object AND c.relkind = CASE i.what WHEN 'view' THEN 'v' ELSE 'r' END))) x $$;
SELECT perf_holds(format('CHECK scale inventory: %s objects (%s tables, %s views, %s functions, %s triggers), against the loaded catalogue %s',
  (SELECT count(*) FROM scale_inventory), (SELECT count(*) FROM scale_inventory WHERE what = 'table'), (SELECT count(*) FROM scale_inventory WHERE what = 'view'),
  (SELECT count(*) FROM scale_inventory WHERE what = 'function'), (SELECT count(*) FROM scale_inventory WHERE what = 'trigger'),
  coalesce((SELECT 'differs: ' || string_agg(object || ' (' || why || ')', ', ') FROM scale_inventory_drift()), 'the same')),
  (SELECT count(*) FROM scale_inventory_drift()));
SELECT 'CHECK scale inventory ' || what || ' ' || object || ': ' || why FROM scale_inventory ORDER BY what, object;

-- An earlier release of the canon live beside today's (its days 2014 to 2026), cut from the same edition by the same
-- rules but the own area: the strip east of 12.5 E through Rome was CI/06's then, so CI's, and is CJ/04's today, while
-- CI's view holds it CI's throughout, as Ukraine's view holds Crimea. A trip dated in those years to a place on the
-- strip is closed under the canon's view and counted under CI's, so a party's view holds exceptions wherever
-- travellers went there (traveller_ground_pov), and every traveller's ground runs over two stretches of releases.
BEGIN;
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id)
SELECT max(id) + 1, 'canon-2014.07 (perf fixture)', 'release', '2014-07-01', pov('canon') FROM canon_releases
RETURNING id AS sc_rel_then \gset
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (:sc_rel_then, 1, md5('4.1'));
INSERT INTO canon_region_releases (region_id, release_id, stage, parent_region_id, name, access, access_evidence)
SELECT region_id, :sc_rel_then, stage, parent_region_id, name, access, access_evidence FROM canon_region_releases WHERE release_id = 2;
INSERT INTO canon_rules (release_id, region_id, division_id, role)
SELECT :sc_rel_then, region_id, division_id, role FROM canon_rules WHERE release_id = 2 AND own_geometry_id IS NULL;
INSERT INTO attributions (release_id, pov_id, region_id, country_id, no_country_basis)
SELECT :sc_rel_then, pov_id, region_id, country_id, no_country_basis FROM attributions WHERE release_id = 2;
SELECT derive_release(:sc_rel_then::smallint) > 0 AS sc_rel_held \gset
COMMIT;
SELECT build_canon_shapes(:sc_rel_then::smallint) > 0 AS sc_rel_drawn \gset
ANALYZE;
BEGIN;
SET CONSTRAINTS release_goes_live IMMEDIATE;
UPDATE canon_releases SET state = 'live' WHERE id = :sc_rel_then;
COMMIT;
DO $$ BEGIN WHILE derive_view_due() > 0 LOOP COMMIT; END LOOP; END $$;
SELECT format('CHECK scale the earlier release: %s, its days %s, today''s %s; the stretches of a traveller''s ground %s; the Rome cluster east of 12.5 E on CI/06 then %s of %s, on CJ/04 today %s',
  (SELECT state FROM canon_releases WHERE id = :sc_rel_then), release_days(:sc_rel_then::smallint), release_days(current_release()),
  (SELECT string_agg(s.days || ' ' || s.release_id, ', ' ORDER BY lower(s.days) NULLS FIRST) FROM release_stretches() s),
  count(*) FILTER (WHERE EXISTS (SELECT 1 FROM place_canon pc JOIN canon_regions cr ON cr.id = pc.region_id
                                  WHERE pc.place_id = p.id AND pc.release_id = :sc_rel_then AND pc.listing = 'offered' AND cr.external_id = 'CI/06')),
  count(*),
  count(*) FILTER (WHERE EXISTS (SELECT 1 FROM place_canon pc JOIN canon_regions cr ON cr.id = pc.region_id
                                  WHERE pc.place_id = p.id AND pc.release_id = current_release() AND pc.listing = 'offered' AND cr.external_id = 'CJ/04')))
  FROM places p WHERE p.id BETWEEN :c_end + 1 AND :r_end AND p.merged_into_id IS NULL AND ST_X(p.location) > 12.5001;

-- A backfill of 1990 live beside them, cut from the same edition by the same rules, speaking for its own year only: a
-- trip of 1990 reads its leaves, so the past-trip picker at a day of 1990 reads a backfill's places (T44)
BEGIN;
INSERT INTO canon_releases (id, label, kind, situation_on, own_pov_id)
SELECT max(id) + 1, 'canon-1990 backfill (perf fixture)', 'backfill', '1990-07-01', pov('canon') FROM canon_releases
RETURNING id AS sc_rel_backfill \gset
INSERT INTO canon_release_editions (release_id, provider_id, pin) VALUES (:sc_rel_backfill, 1, md5('4.1'));
INSERT INTO canon_region_releases (region_id, release_id, stage, parent_region_id, name, access, access_evidence)
SELECT region_id, :sc_rel_backfill, stage, parent_region_id, name, access, access_evidence FROM canon_region_releases WHERE release_id = 2;
INSERT INTO canon_rules (release_id, region_id, division_id, role)
SELECT :sc_rel_backfill, region_id, division_id, role FROM canon_rules WHERE release_id = 2 AND own_geometry_id IS NULL;
INSERT INTO attributions (release_id, pov_id, region_id, country_id, no_country_basis)
SELECT :sc_rel_backfill, pov_id, region_id, country_id, no_country_basis FROM attributions WHERE release_id = 2;
SELECT derive_release(:sc_rel_backfill::smallint) > 0 AS sc_backfill_held \gset
COMMIT;
SELECT build_canon_shapes(:sc_rel_backfill::smallint) > 0 AS sc_backfill_drawn \gset
ANALYZE;
BEGIN;
SET CONSTRAINTS release_goes_live IMMEDIATE;
UPDATE canon_releases SET state = 'live' WHERE id = :sc_rel_backfill;
COMMIT;
DO $$ BEGIN WHILE derive_view_due() > 0 LOOP COMMIT; END LOOP; END $$;
SELECT format('CHECK scale the backfill: %s, its days %s, a day of 1990 reads release %s',
  (SELECT state FROM canon_releases WHERE id = :sc_rel_backfill), release_days(:sc_rel_backfill::smallint),
  current_release(edtf_days('1990', '1990')));

-- What the catalogue lacks for the cases, stated by Wikidata's run (ungated) as a run states it, settled by the commit:
-- twelve places class objects (a species, a type of monument: ticked, then seen at places), and three hundred places
-- an outline over the nearest edge between two leaves, so their ground lies on both and a tick asks a side
SELECT run_id AS sc_run FROM run_of WHERE source_id = 12 \gset
BEGIN;
CREATE TEMP TABLE sc_cls ON COMMIT DROP AS
SELECT r.id AS record_id FROM records r JOIN places p ON p.id = r.place_id AND p.merged_into_id IS NULL AND NOT p.has_parts
 WHERE r.source_id = 12 AND r.status = 'accepted'
   AND EXISTS (SELECT 1 FROM memberships m WHERE m.place_id = r.place_id AND m.offered_days @> (SELECT today_day()) AND m.state = 'admitted')
 ORDER BY r.place_id DESC LIMIT 12;
WITH c AS (INSERT INTO claims (record_id, field, statement_key) SELECT record_id, 'is_class', '' FROM sc_cls RETURNING id)
INSERT INTO claim_versions (claim_id, asserted_run_id) SELECT c.id, :sc_run FROM c;
CREATE TEMP TABLE sc_side ON COMMIT DROP AS
SELECT r.id AS record_id, ST_X(p.location) AS lon, ST_Y(p.location) AS lat
  FROM places p JOIN records r ON r.place_id = p.id AND r.source_id = 12 AND r.status = 'accepted'
 WHERE p.location IS NOT NULL AND p.merged_into_id IS NULL AND NOT p.has_parts AND p.id % 50 = 7 AND r.id NOT IN (SELECT record_id FROM sc_cls)
   AND EXISTS (SELECT 1 FROM memberships m WHERE m.place_id = p.id AND m.offered_days @> (SELECT today_day()) AND m.state = 'admitted')
 ORDER BY p.id LIMIT 300;
WITH c AS (INSERT INTO claims (record_id, field, statement_key) SELECT record_id, 'outline', '' FROM sc_side RETURNING id, record_id)
INSERT INTO claim_versions (claim_id, value_geom, asserted_run_id)
SELECT c.id, box(least(s.lon, e.x) - 0.003, s.lat - 0.003, greatest(s.lon, e.x) + 0.003, s.lat + 0.003), :sc_run
  FROM c JOIN sc_side s ON s.record_id = c.record_id
 CROSS JOIN LATERAL (SELECT -9 + round((s.lon + 9) / (2.0 / 3 / :lc)) * (2.0 / 3 / :lc) AS x) e;
COMMIT;
-- the trails: a kind whose point is the journey (verb walked), as the trails' kind will be, and two hundred places a
-- curator admits to it, so a traveller's walks are written and read
BEGIN;
INSERT INTO kinds (id, name, slug, verb) SELECT max(id) + 1, 'Long-distance trails (scale)', 'long-distance-trails-scale', 'walked' FROM kinds RETURNING id AS sc_trail_kind \gset
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, :sc_trail_kind);
CREATE TEMP TABLE sc_trail ON COMMIT DROP AS
SELECT p.id AS place_id FROM places p
 WHERE p.location IS NOT NULL AND p.merged_into_id IS NULL AND NOT p.has_parts AND NOT p.is_class AND p.id % 50 = 13
   AND EXISTS (SELECT 1 FROM memberships m WHERE m.place_id = p.id AND m.offered_days @> (SELECT today_day()) AND m.state = 'admitted')
 ORDER BY p.id LIMIT 200;
INSERT INTO identifiers (scheme, value, place_id)
SELECT 'tyr', t.place_id::text, t.place_id FROM sc_trail t
 WHERE NOT EXISTS (SELECT 1 FROM identifiers i WHERE i.scheme = 'tyr' AND i.value = t.place_id::text AND i.role = 'identifies' AND i.place_id IS NOT NULL);
INSERT INTO records (source_id, scheme, identifier_id, place_id)
SELECT 11, 'tyr', i.id, i.place_id FROM sc_trail t JOIN identifiers i ON i.scheme = 'tyr' AND i.value = t.place_id::text AND i.role = 'identifies' AND i.place_id IS NOT NULL
 WHERE NOT EXISTS (SELECT 1 FROM records r WHERE r.source_id = 11 AND r.identifier_id = i.id);
WITH c AS (INSERT INTO claims (record_id, kind_id, field, statement_key)
           SELECT r.id, :sc_trail_kind, 'admission', '' FROM records r JOIN sc_trail t ON t.place_id = r.place_id WHERE r.source_id = 11 RETURNING id)
INSERT INTO claim_versions (claim_id, value_code, asserted_by)
SELECT c.id, 'admitted', (SELECT u.id FROM users u WHERE u.uuid = '00000000-0000-4000-8000-000000000001') FROM c;
-- each trail a line of 5 km east of its point with that length stated, and an inscribed stretch on its first half (a
-- place of its own, as a stage of the Camino and the stretch of it the World Heritage List names), so a walk in full
-- walks a stretch (traveller_walked)
CREATE TEMP TABLE sc_line ON COMMIT DROP AS
SELECT t.place_id, s.id AS stretch_id, ST_X(p.location) AS lon, ST_Y(p.location) AS lat
  FROM (SELECT x.place_id, row_number() OVER (ORDER BY x.place_id) AS rn FROM sc_trail x) t
  JOIN places p ON p.id = t.place_id
  JOIN (SELECT q.id, row_number() OVER (ORDER BY q.id) AS rn FROM places q
         WHERE q.location IS NOT NULL AND q.merged_into_id IS NULL AND NOT q.has_parts AND NOT q.is_class AND q.id % 50 = 17) s ON s.rn = t.rn;
-- the stretch's line is a curator's drawing on the trail (a drawing a curator makes is the place's own wherever its
-- point lies), stated on the curators' record of the stretch, as the trail's line and length are on the trail's
INSERT INTO identifiers (scheme, value, place_id)
SELECT 'tyr', x.stretch_id::text, x.stretch_id FROM sc_line x
 WHERE NOT EXISTS (SELECT 1 FROM identifiers i WHERE i.scheme = 'tyr' AND i.value = x.stretch_id::text AND i.role = 'identifies' AND i.place_id IS NOT NULL);
INSERT INTO records (source_id, scheme, identifier_id, place_id)
SELECT 11, 'tyr', i.id, i.place_id FROM sc_line x JOIN identifiers i ON i.scheme = 'tyr' AND i.value = x.stretch_id::text AND i.role = 'identifies' AND i.place_id IS NOT NULL
 WHERE NOT EXISTS (SELECT 1 FROM records r WHERE r.source_id = 11 AND r.identifier_id = i.id);
WITH c AS (INSERT INTO claims (record_id, field, statement_key)
           SELECT r.id, f.field, '' FROM sc_line x JOIN records r ON r.place_id = x.place_id AND r.source_id = 11
            CROSS JOIN (VALUES ('line'), ('length_km')) f (field)
           UNION ALL SELECT r.id, 'line', '' FROM sc_line x JOIN records r ON r.place_id = x.stretch_id AND r.source_id = 11
           RETURNING id, record_id, field)
INSERT INTO claim_versions (claim_id, value_geom, value_num, asserted_by)
SELECT c.id,
       CASE WHEN c.field = 'line' THEN ST_SetSRID(ST_MakeLine(ST_MakePoint(x.lon, x.lat), ST_MakePoint(x.lon + CASE WHEN r.place_id = x.place_id THEN 0.06 ELSE 0.03 END, x.lat)), 4326) END,
       CASE WHEN c.field = 'length_km' THEN 5 END, (SELECT u.id FROM users u WHERE u.uuid = '00000000-0000-4000-8000-000000000001')
  FROM c JOIN records r ON r.id = c.record_id JOIN sc_line x ON r.place_id IN (x.place_id, x.stretch_id);
COMMIT;
ANALYZE;
-- the pools a traveller ticks from: places a reader is offered (the classes apart), works with an accepted record,
-- region keys (the grid's cells, the provinces, every leaf of the live release), countries holding a leaf under the
-- canon's point of view in the live release, the classes, and the two-sided places with a key on one of their leaves
CREATE TABLE scale_classes AS SELECT row_number() OVER (ORDER BY p.id)::int AS rn, p.id AS place_id FROM places p WHERE p.is_class AND p.merged_into_id IS NULL;
CREATE TABLE scale_places AS
SELECT row_number() OVER (ORDER BY p.id > :u_end, p.id)::int AS rn, p.id AS place_id FROM places p
 WHERE p.merged_into_id IS NULL AND NOT p.is_class AND place_tickable(p.id);
ALTER TABLE scale_places ADD PRIMARY KEY (rn);
CREATE TABLE scale_works AS
SELECT row_number() OVER (ORDER BY w.id)::int AS rn, w.id AS work_id FROM works w
 WHERE w.merged_into_id IS NULL AND EXISTS (SELECT 1 FROM records r WHERE r.work_id = w.id AND r.status = 'accepted');
INSERT INTO region_keys (canon_region_id, label)
SELECT l.region_id, 'leaf ' || l.region_id FROM release_leaves(current_release()) l
 WHERE NOT EXISTS (SELECT 1 FROM region_keys k WHERE k.canon_region_id = l.region_id) ORDER BY l.region_id LIMIT 2000;
CREATE TABLE scale_sided AS
SELECT DISTINCT ON (pc.place_id) pc.place_id, pc.region_id AS leaf
  FROM place_canon pc
 WHERE pc.release_id = current_release() AND pc.listing = 'offered' AND pc.by_ground AND pc.days @> (SELECT today_day())
   AND pc.place_id IN (SELECT x.place_id FROM place_canon x WHERE x.release_id = current_release() AND x.listing = 'offered' AND x.by_ground
                          AND x.days @> (SELECT today_day()) GROUP BY x.place_id HAVING count(*) > 1)
   AND pc.place_id IN (SELECT place_id FROM scale_places)
 ORDER BY pc.place_id, pc.region_id;
INSERT INTO region_keys (canon_region_id, label)
SELECT DISTINCT s.leaf, 'leaf ' || s.leaf FROM scale_sided s WHERE NOT EXISTS (SELECT 1 FROM region_keys k WHERE k.canon_region_id = s.leaf);
ALTER TABLE scale_sided ADD key_id int;
UPDATE scale_sided s SET key_id = k.id FROM region_keys k WHERE k.canon_region_id = s.leaf;
CREATE TABLE scale_keys AS
SELECT row_number() OVER (ORDER BY x.key_id)::int AS rn, x.key_id FROM (
  SELECT region_view_key(g.id) AS key_id FROM regions g WHERE g.world_view_id IN (:wv, :wv_prov) AND NOT g.ended AND region_has_ground(g.id)
  UNION
  SELECT k.id FROM region_keys k JOIN release_leaves(current_release()) l ON l.region_id = k.canon_region_id) x;
CREATE TABLE scale_trails AS
SELECT row_number() OVER (ORDER BY m.place_id)::int AS rn, m.place_id FROM memberships m
 WHERE m.kind_id = :sc_trail_kind AND m.state = 'admitted' AND m.offered_days @> (SELECT today_day());
-- the places of the strip the earlier release gave CI and today's gives CJ: ground two views hold differently
CREATE TABLE scale_disputed AS
SELECT row_number() OVER (ORDER BY sp.place_id)::int AS rn, sp.place_id FROM scale_places sp
 WHERE EXISTS (SELECT 1 FROM place_canon pc JOIN canon_regions cr ON cr.id = pc.region_id
                WHERE pc.place_id = sp.place_id AND pc.release_id = :sc_rel_then AND pc.listing = 'offered' AND cr.external_id = 'CI/06')
   AND EXISTS (SELECT 1 FROM place_canon pc JOIN canon_regions cr ON cr.id = pc.region_id
                WHERE pc.place_id = sp.place_id AND pc.release_id = current_release() AND pc.listing = 'offered' AND cr.external_id = 'CJ/04');
CREATE TABLE scale_countries AS
SELECT row_number() OVER (ORDER BY c.id)::int AS rn, c.id AS country_id FROM countries c
 WHERE EXISTS (SELECT 1 FROM country_leaves(c.id, current_release(), neutral_pov(), lower(release_days(current_release()))));
ANALYZE scale_classes, scale_places, scale_works, scale_sided, scale_keys, scale_trails, scale_disputed, scale_countries, region_keys;
SELECT format('CHECK scale pools: %s places a reader is offered, %s works, %s region keys, %s countries under the canon''s view, %s classes, %s places on two leaves (of 300 outlines given), %s trails (of 200 admitted), %s of them a line with its length and %s stretches on them',
  (SELECT count(*) FROM scale_places), (SELECT count(*) FROM scale_works), (SELECT count(*) FROM scale_keys), (SELECT count(*) FROM scale_countries),
  (SELECT count(*) FROM scale_classes), (SELECT count(*) FROM scale_sided), (SELECT count(*) FROM scale_trails),
  (SELECT count(*) FROM scale_trails st JOIN places p ON p.id = st.place_id WHERE p.line IS NOT NULL AND section_length_km(p.id) IS NOT NULL),
  (SELECT count(*) FROM places p WHERE p.line IS NOT NULL AND p.id % 50 = 17));

-- a traveller's draw of the hash, in (0, 1)
CREATE OR REPLACE FUNCTION scale_h(o int, k int) RETURNS float8 LANGUAGE sql IMMUTABLE AS $$
  SELECT (('x' || substr(md5(o || ':' || k), 1, 8))::bit(32)::bigint + 0.5) / 4294967296.0 $$;
CREATE TABLE scale_travellers (ord int PRIMARY KEY, user_id int NOT NULL, n_place int NOT NULL, s1 int NOT NULL, s2 int NOT NULL);
-- Travellers lo..hi, as their application writes them: users, then their ticks, answers and trips. Traveller 1 is the
-- median (50 place ticks), 2 the heaviest; the others draw their count from a lognormal about 50 (sigma 1), below the
-- heaviest. Half a traveller's places come from the catalogue's first places (the World Heritage Sites and the places
-- most travellers share), half spread over the rest, and a tenth plus one in the city on disputed ground (the strip
-- through Rome, as Jerusalem draws travellers to ground two views hold differently); a work a twentieth of that, a region a fifteenth plus one, a
-- country a twentieth plus one (at most thirty), a pin a twenty-fifth plus one, a class a twenty-fifth (each seen at
-- two of their places); every second tick on a two-sided place answered by a tick on one of its leaves; four in ten
-- place ticks carry a trip dated from 2005 to 2025, one in ten a second, one in twenty-five an undated one; a trail a
-- twenty-fifth plus one, each walked (a third in full, the rest a few kilometres); one place tick in five has had its
-- "new" badge shown, and every pin and one tick in ten a visit task's suggestion.
CREATE OR REPLACE FUNCTION scale_add_batch(lo int, hi int, heavy int) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE
  np int := (SELECT count(*) FROM scale_places);
  nf int := least(2000, (SELECT count(*) FROM scale_places) / 2);
  nw int := (SELECT count(*) FROM scale_works);
  nk int := (SELECT count(*) FROM scale_keys);
  nc int := (SELECT count(*) FROM scale_countries);
  ncl int := (SELECT count(*) FROM scale_classes);
  nt int := (SELECT count(*) FROM scale_trails);
  nd int := (SELECT count(*) FROM scale_disputed);
  rel smallint := current_release();
  pv smallint := neutral_pov();
BEGIN
  WITH u AS (
    INSERT INTO users (uuid, display_name, role)
    SELECT md5('scale traveller ' || o)::uuid, 'scale traveller ' || o, 'user' FROM generate_series(lo, hi) o RETURNING id, display_name)
  INSERT INTO scale_travellers (ord, user_id, n_place, s1, s2)
  SELECT x.o, u.id,
         CASE x.o WHEN 1 THEN 50 WHEN 2 THEN heavy
                  ELSE least(heavy - 1, greatest(3, round(50 * exp(sqrt(-2 * ln(scale_h(x.o, 3))) * cos(2 * pi() * scale_h(x.o, 4))))::int)) END,
         floor(scale_h(x.o, 1) * 1000000)::int, floor(scale_h(x.o, 2) * 1000000)::int
    FROM u CROSS JOIN LATERAL (SELECT substr(u.display_name, 17)::int AS o) x;
  INSERT INTO visits (user_id, place_id)
  SELECT t.user_id, sp.place_id
    FROM scale_travellers t CROSS JOIN LATERAL generate_series(0, t.n_place - 1) k
    JOIN scale_places sp ON sp.rn = CASE WHEN k % 2 = 0 THEN 1 + (t.s1 + (k / 2) * 7919) % nf ELSE nf + 1 + (t.s2 + (k / 2) * 7907) % (np - nf) END
   WHERE t.ord BETWEEN lo AND hi
  ON CONFLICT (user_id, place_id) WHERE place_id IS NOT NULL DO NOTHING;
  INSERT INTO visits (user_id, place_id)
  SELECT t.user_id, sd.place_id
    FROM scale_travellers t CROSS JOIN LATERAL generate_series(0, t.n_place / 10) k JOIN scale_disputed sd ON sd.rn = 1 + (t.s1 + k * 11) % nd
   WHERE t.ord BETWEEN lo AND hi
  ON CONFLICT (user_id, place_id) WHERE place_id IS NOT NULL DO NOTHING;
  INSERT INTO visits (user_id, work_id)
  SELECT t.user_id, sw.work_id
    FROM scale_travellers t CROSS JOIN LATERAL generate_series(1, t.n_place / 20) k JOIN scale_works sw ON sw.rn = 1 + (t.s2 + k * 7919) % nw
   WHERE t.ord BETWEEN lo AND hi
  ON CONFLICT (user_id, work_id) WHERE work_id IS NOT NULL DO NOTHING;
  INSERT INTO visits (user_id, region_key_id)
  SELECT t.user_id, sk.key_id
    FROM scale_travellers t CROSS JOIN LATERAL generate_series(0, t.n_place / 15) k JOIN scale_keys sk ON sk.rn = 1 + (t.s1 + k * 7919) % nk
   WHERE t.ord BETWEEN lo AND hi
  ON CONFLICT (user_id, region_key_id) WHERE region_key_id IS NOT NULL DO NOTHING;
  INSERT INTO visits (user_id, country_id, country_pov_id, country_release_id)
  SELECT t.user_id, sc.country_id, pv, rel
    FROM scale_travellers t CROSS JOIN LATERAL generate_series(0, least(29, t.n_place / 20)) k JOIN scale_countries sc ON sc.rn = 1 + (t.s2 + k * 13) % nc
   WHERE t.ord BETWEEN lo AND hi
  ON CONFLICT (user_id, country_id, country_pov_id) WHERE country_id IS NOT NULL DO NOTHING;
  INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
  SELECT t.user_id, 'a pin ' || k, ST_SetSRID(ST_MakePoint(-8.9 + 49.8 * scale_h(t.ord, 10 + k), 35.1 + 29.8 * scale_h(t.ord, 5000 + k)), 4326), 500, 'map'
    FROM scale_travellers t CROSS JOIN LATERAL generate_series(0, t.n_place / 25) k
   WHERE t.ord BETWEEN lo AND hi;
  INSERT INTO visits (user_id, place_id)
  SELECT t.user_id, sc.place_id
    FROM scale_travellers t CROSS JOIN LATERAL generate_series(1, least(ncl, t.n_place / 25)) k JOIN scale_classes sc ON sc.rn = 1 + (t.s1 + k) % ncl
   WHERE t.ord BETWEEN lo AND hi
  ON CONFLICT (user_id, place_id) WHERE place_id IS NOT NULL DO NOTHING;
  INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question)
  SELECT c.id, w.id, c.user_id, 'where'
    FROM scale_travellers t JOIN visits c ON c.user_id = t.user_id AND c.place_id IN (SELECT sc.place_id FROM scale_classes sc)
    CROSS JOIN LATERAL (SELECT v.id FROM visits v
                         WHERE v.user_id = t.user_id AND v.place_id IS NOT NULL AND v.place_id NOT IN (SELECT sc.place_id FROM scale_classes sc)
                         ORDER BY md5(v.id || ':' || c.id) LIMIT 2) w
   WHERE t.ord BETWEEN lo AND hi;
  INSERT INTO visits (user_id, region_key_id)
  SELECT v.user_id, ss.key_id
    FROM scale_travellers t JOIN visits v ON v.user_id = t.user_id AND v.place_id IS NOT NULL JOIN scale_sided ss ON ss.place_id = v.place_id
   WHERE t.ord BETWEEN lo AND hi AND v.id % 2 = 0
  ON CONFLICT (user_id, region_key_id) WHERE region_key_id IS NOT NULL DO NOTHING;
  INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question, made_by_answer)
  SELECT v.id, a.id, v.user_id, 'side', true
    FROM scale_travellers t JOIN visits v ON v.user_id = t.user_id AND v.place_id IS NOT NULL JOIN scale_sided ss ON ss.place_id = v.place_id
    JOIN visits a ON a.user_id = v.user_id AND a.region_key_id = ss.key_id
   WHERE t.ord BETWEEN lo AND hi AND v.id % 2 = 0;
  INSERT INTO visit_trips (visit_id, trip_date)
  SELECT v.id, y.d
    FROM scale_travellers t JOIN visits v ON v.user_id = t.user_id AND v.place_id IS NOT NULL
   CROSS JOIN LATERAL (SELECT scale_h(v.id, 7) AS h) x
   CROSS JOIN LATERAL (VALUES (1, (2005 + v.id % 21)::text || CASE WHEN v.id % 3 = 0 THEN '-' || lpad((1 + v.id % 12)::text, 2, '0') ELSE '' END),
                              (2, (2006 + v.id % 19)::text), (3, NULL)) y (n, d)
   WHERE t.ord BETWEEN lo AND hi AND v.place_id NOT IN (SELECT sc.place_id FROM scale_classes sc)
     AND ((y.n = 1 AND x.h < 0.4) OR (y.n = 2 AND x.h < 0.1) OR (y.n = 3 AND x.h >= 0.4 AND x.h < 0.44));
  INSERT INTO visits (user_id, place_id)
  SELECT t.user_id, st.place_id
    FROM scale_travellers t CROSS JOIN LATERAL generate_series(0, t.n_place / 25) k JOIN scale_trails st ON st.rn = 1 + (t.s2 + k * 17) % nt
   WHERE t.ord BETWEEN lo AND hi
  ON CONFLICT (user_id, place_id) WHERE place_id IS NOT NULL DO NOTHING;
  INSERT INTO visit_walks (visit_id, user_id, km, walked_all)
  SELECT v.id, v.user_id, CASE WHEN v.id % 3 <> 0 THEN 2 + v.id % 20 END, v.id % 3 = 0
    FROM scale_travellers t JOIN visits v ON v.user_id = t.user_id JOIN scale_trails st ON st.place_id = v.place_id
   WHERE t.ord BETWEEN lo AND hi;
  INSERT INTO new_badge_views (user_id, place_id)
  SELECT v.user_id, v.place_id FROM scale_travellers t JOIN visits v ON v.user_id = t.user_id AND v.place_id IS NOT NULL
   WHERE t.ord BETWEEN lo AND hi AND v.id % 5 = 0;
  INSERT INTO suggestions (task, visit_id, asked, judgement, confidence, model)
  SELECT 'visit', v.id, jsonb_build_object('visit', v.id), 'here', 0.8, 'scale fixture'
    FROM scale_travellers t JOIN visits v ON v.user_id = t.user_id
   WHERE t.ord BETWEEN lo AND hi AND (v.own_point_location IS NOT NULL OR v.id % 10 = 0);
END $f$;
CREATE OR REPLACE PROCEDURE scale_add(lo int, hi int, heavy int) LANGUAGE plpgsql AS $p$
DECLARE
  a int := lo;
  t0 timestamptz := clock_timestamp();
BEGIN
  WHILE a <= hi LOOP
    PERFORM scale_add_batch(a, least(a + 499, hi), heavy);
    COMMIT;
    a := a + 500;
  END LOOP;
  ANALYZE;
  INSERT INTO perf_out (line)
  SELECT format('WRITE scale travellers %s-%s written through the gate | %s ms | travellers %s, visits %s (places %s, works %s, regions %s, countries %s, pins %s), answers %s (where %s, side %s), trips %s (dated %s), walks %s, badges shown %s, suggestions %s; stored: a party''s exceptions %s rows of %s travellers, stretches walked %s rows of %s travellers',
                lo, hi, msd(t0, clock_timestamp()), (SELECT count(*) FROM scale_travellers),
                (SELECT count(*) FROM visits), (SELECT count(*) FROM visits WHERE place_id IS NOT NULL), (SELECT count(*) FROM visits WHERE work_id IS NOT NULL),
                (SELECT count(*) FROM visits WHERE region_key_id IS NOT NULL), (SELECT count(*) FROM visits WHERE country_id IS NOT NULL),
                (SELECT count(*) FROM visits WHERE own_point_location IS NOT NULL),
                (SELECT count(*) FROM visit_answers), (SELECT count(*) FROM visit_answers WHERE question = 'where'), (SELECT count(*) FROM visit_answers WHERE question = 'side'),
                (SELECT count(*) FROM visit_trips), (SELECT count(*) FROM visit_trips WHERE trip_date IS NOT NULL),
                (SELECT count(*) FROM visit_walks), (SELECT count(*) FROM new_badge_views), (SELECT count(*) FROM suggestions WHERE task = 'visit'),
                (SELECT count(*) FROM traveller_ground_pov), (SELECT count(DISTINCT user_id) FROM traveller_ground_pov),
                (SELECT count(*) FROM traveller_walked), (SELECT count(DISTINCT user_id) FROM traveller_walked));
  COMMIT;
END $p$;
-- the measured travellers, then each one's own map (a region drawn around a stay, derived at its commit) and what the
-- lines below need of them: two two-sided places ticked, a pin on a leaf of the first (unanswered) and a pin answering
-- the second's side, three parts of a serial whole, the travellers' reports' record of a place they ticked
CALL scale_add(1, 2, :scale_heavy);
SELECT * FROM perf_lines();
CREATE OR REPLACE FUNCTION scale_own_view(u int, nm text) RETURNS int LANGUAGE plpgsql AS $f$
DECLARE
  w int;
BEGIN
  INSERT INTO world_views (name, description, kind, owner_user_id) VALUES (nm, 'a traveller''s own map', 'traveller', u) RETURNING id INTO w;
  RETURN p_draw(w, 'Around a stay', ST_Multi(ST_Buffer(ST_SetSRID(ST_MakePoint(12.49, 41.89), 4326)::geography, 3000, 8)::geometry));
END $f$;
BEGIN;
SELECT count(scale_own_view(user_id, 'Own map of traveller ' || ord)) FROM scale_travellers WHERE ord IN (1, 2);
COMMIT;
-- a change row of a province, as a view's editor leaves one: what a view's deletion takes, row by row, with every
-- tick naming it let go
INSERT INTO region_changes (world_view_id, region_id, region_name, kind, act)
VALUES (:wv_prov, NULL, 'a province', 'redrawn', 'split') RETURNING id AS sc_change \gset
CREATE TABLE scale_globals AS
SELECT :sc_change AS sc_change, :wv AS wv, :wv_prov AS wv_prov, :cell_key AS cell_key, :pm AS pm, :pm_top AS pm_top, :pm_key AS pm_key, :pm_bnd AS pm_bnd,
       :pm_badge AS pm_badge, :sc_run AS sc_run, current_release() AS rel, neutral_pov() AS pov;
CREATE OR REPLACE FUNCTION scale_pin_on(leaf int, u int, nm text) RETURNS int LANGUAGE sql AS $$
  INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from)
  SELECT u, nm, ST_PointOnSurface(bp.geom), 300, 'map'
    FROM canon_region_bricks crb JOIN brick_pieces bp ON bp.brick_id = crb.brick_id
   WHERE crb.release_id = current_release() AND crb.region_id = leaf ORDER BY bp.brick_id LIMIT 1
  RETURNING id $$;
CREATE OR REPLACE FUNCTION scale_prepare(o int) RETURNS jsonb LANGUAGE plpgsql AS $f$
DECLARE
  u int := (SELECT t.user_id FROM scale_travellers t WHERE t.ord = o);
  s int[] := ARRAY(SELECT ss.place_id FROM scale_sided ss WHERE NOT EXISTS (SELECT 1 FROM visits v WHERE v.user_id = u AND v.place_id = ss.place_id)
                    ORDER BY ss.place_id OFFSET 2 * o LIMIT 2);
  vs int[] := '{}';
  pins int[] := '{}';
  ptick int;
  vt int;
  iid int;
  rec int;
  rep int;
  w int := (SELECT wl.whole_id FROM whole_leaves wl WHERE wl.leaf_days @> (SELECT today_day()) AND wl.leaf_id IN (SELECT sp.place_id FROM scale_places sp)
             GROUP BY wl.whole_id HAVING count(*) >= 3 ORDER BY wl.whole_id LIMIT 1);
  -- the largest region a view holds short of every leaf of the release (a continent), and one over every leaf (the
  -- grid's root): the regions W02 and W14 tick, which the traveller ticks neither of before
  kb int := (SELECT region_view_key(x.id) FROM (SELECT g.id FROM regions g JOIN world_views vw ON vw.id = g.world_view_id AND vw.owner_user_id IS NULL
                                                  JOIN region_canon rc ON rc.region_id = g.id
                                                 WHERE NOT g.ended GROUP BY g.id
                                                HAVING count(*) < (SELECT count(*) FROM release_leaves(current_release()))
                                                 ORDER BY count(*) DESC, g.id LIMIT 1) x);
  kr int := (SELECT region_view_key(x.id) FROM (SELECT g.id FROM regions g JOIN world_views vw ON vw.id = g.world_view_id AND vw.owner_user_id IS NULL
                                                  JOIN region_canon rc ON rc.region_id = g.id
                                                 WHERE NOT g.ended GROUP BY g.id
                                                HAVING count(*) >= (SELECT count(*) FROM release_leaves(current_release()))
                                                 ORDER BY g.id LIMIT 1) x);
BEGIN
  DELETE FROM visits v WHERE v.user_id = u AND v.region_key_id IN (kb, kr);
  FOR i IN 1..2 LOOP
    INSERT INTO visits (user_id, place_id) VALUES (u, s[i]) RETURNING id INTO vt;
    vs := vs || vt;
    pins := pins || scale_pin_on((SELECT ss.leaf FROM scale_sided ss WHERE ss.place_id = s[i]), u, 'the near bank ' || i);
  END LOOP;
  INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question, made_by_answer) VALUES (vs[2], pins[2], u, 'side', true);
  INSERT INTO visits (user_id, place_id)
  SELECT u, wl.leaf_id FROM whole_leaves wl WHERE wl.whole_id = w AND wl.leaf_days @> (SELECT today_day())
     AND wl.leaf_id IN (SELECT sp.place_id FROM scale_places sp) ORDER BY wl.leaf_id LIMIT 3
  ON CONFLICT (user_id, place_id) WHERE place_id IS NOT NULL DO NOTHING;
  INSERT INTO visits (user_id, region_key_id)
  SELECT u, region_view_key(g.id) FROM regions g JOIN world_views vw ON vw.id = g.world_view_id AND vw.owner_user_id = u;
  ptick := (SELECT min(v.place_id) FROM visits v JOIN scale_places sp ON sp.place_id = v.place_id WHERE v.user_id = u);
  SELECT i.id INTO iid FROM identifiers i WHERE i.scheme = 'tyr' AND i.value = ptick::text AND i.role = 'identifies';
  IF iid IS NULL THEN
    INSERT INTO identifiers (scheme, value, place_id) VALUES ('tyr', ptick::text, ptick) RETURNING id INTO iid;
  END IF;
  SELECT r.id INTO rec FROM records r WHERE r.source_id = 15 AND r.identifier_id = iid;
  IF rec IS NULL THEN
    INSERT INTO records (source_id, scheme, identifier_id, place_id) VALUES (15, 'tyr', iid, ptick) RETURNING id INTO rec;
  END IF;
  INSERT INTO claims (record_id, field, statement_key) VALUES (rec, 'visible', '') RETURNING id INTO rep;
  RETURN (SELECT to_jsonb(g) FROM scale_globals g) || jsonb_build_object(
    'u', u, 'p_tick', ptick, 'whole', w, 'rep_claim', rep, 'v_side', vs[1], 'v_point_free', pins[1], 'v_point_move', pins[2],
    'p_trail', (SELECT min(v.place_id) FROM visits v JOIN scale_trails st ON st.place_id = v.place_id WHERE v.user_id = u),
    'v_trail', (SELECT min(v.id) FROM visits v JOIN scale_trails st ON st.place_id = v.place_id WHERE v.user_id = u),
    'p_new', (SELECT sp.place_id FROM scale_places sp WHERE NOT EXISTS (SELECT 1 FROM visits v WHERE v.user_id = u AND v.place_id = sp.place_id) ORDER BY sp.rn DESC LIMIT 1),
    'k_big', kb, 'k_root', kr,
    'c_new', (SELECT sc.country_id FROM scale_countries sc WHERE NOT EXISTS (SELECT 1 FROM visits v WHERE v.user_id = u AND v.country_id = sc.country_id) ORDER BY sc.rn DESC LIMIT 1),
    'v_trip', (SELECT min(v.id) FROM visits v JOIN scale_places sp ON sp.place_id = v.place_id WHERE v.user_id = u),
    't_trip', (SELECT min(t.id) FROM visit_trips t JOIN visits v ON v.id = t.visit_id WHERE v.user_id = u AND t.trip_date IS NOT NULL),
    'v_class', (SELECT min(v.id) FROM visits v JOIN scale_classes sc ON sc.place_id = v.place_id WHERE v.user_id = u),
    'v_where_new', (SELECT min(v.id) FROM visits v JOIN scale_places sp ON sp.place_id = v.place_id WHERE v.user_id = u
                     AND NOT EXISTS (SELECT 1 FROM visit_answers a JOIN visits c ON c.id = a.visit_id JOIN scale_classes sc ON sc.place_id = c.place_id
                                      WHERE a.answer_visit_id = v.id)));
END $f$;
CREATE TABLE scale_ctx (who text PRIMARY KEY, ord int NOT NULL, ctx jsonb NOT NULL);
INSERT INTO scale_ctx SELECT 'median', 1, scale_prepare(1);
INSERT INTO scale_ctx SELECT 'heaviest', 2, scale_prepare(2);
ANALYZE;
SELECT format('CHECK scale the %s traveller: %s visits (places %s, works %s, regions %s, countries %s, pins %s, classes %s), answers %s (where %s, side %s), trips %s (dated %s); %s',
  c.who, count(DISTINCT v.id), count(DISTINCT v.id) FILTER (WHERE v.place_id IS NOT NULL AND v.place_id NOT IN (SELECT place_id FROM scale_classes)),
  count(DISTINCT v.id) FILTER (WHERE v.work_id IS NOT NULL), count(DISTINCT v.id) FILTER (WHERE v.region_key_id IS NOT NULL),
  count(DISTINCT v.id) FILTER (WHERE v.country_id IS NOT NULL), count(DISTINCT v.id) FILTER (WHERE v.own_point_location IS NOT NULL),
  count(DISTINCT v.id) FILTER (WHERE v.place_id IN (SELECT place_id FROM scale_classes)),
  (SELECT count(*) FROM visit_answers a WHERE a.user_id = (c.ctx ->> 'u')::int), (SELECT count(*) FROM visit_answers a WHERE a.user_id = (c.ctx ->> 'u')::int AND a.question = 'where'),
  (SELECT count(*) FROM visit_answers a WHERE a.user_id = (c.ctx ->> 'u')::int AND a.question = 'side'),
  count(DISTINCT t.id), count(DISTINCT t.id) FILTER (WHERE t.trip_date IS NOT NULL), c.ctx::text)
  FROM scale_ctx c JOIN visits v ON v.user_id = (c.ctx ->> 'u')::int LEFT JOIN visit_trips t ON t.visit_id = v.id
 GROUP BY c.who, c.ord, c.ctx ORDER BY c.ord;
-- a tick at onboarding pace and the screen read after it from rows: the map's paint and the world's progress
CREATE OR REPLACE FUNCTION scale_tick_then_read(u int, p int) RETURNS bigint LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO visits (user_id, place_id) VALUES (u, p);
  RETURN (SELECT count(*) FROM visit_paint(u)) + (SELECT count(*) FROM country_progress(u, 'CI'));
END $$;
-- The lines: a traveller's reads and writes (each measured for the median and the heaviest traveller) and the
-- aggregates over every traveller (measured once). covers: the inventory's objects the line runs; q: the statement,
-- {name} a value of the traveller's context (scale_ctx) or of the aggregates' (scale_agg_ctx()).
CREATE TABLE scale_lines (id text PRIMARY KEY, ord int NOT NULL, side text NOT NULL CHECK (side IN ('traveller', 'all')), label text NOT NULL,
                          covers text[] NOT NULL, is_write boolean NOT NULL, expect text NOT NULL DEFAULT 'ok', budget numeric NOT NULL,
                          budget_why text NOT NULL, kept text, q text NOT NULL, stated text, stated_why text);
INSERT INTO scale_lines (id, ord, side, label, covers, is_write, budget, budget_why, q) VALUES
 ('T01', 1, 'traveller', 'the visits as a reader counts them (live_visits, notes and rating merged)', '{live_visits,visit_merge}', false, 300, 'the traveller''s list of visits, a page''s one read (M6: 300)', 'SELECT * FROM live_visits WHERE user_id = {u}'),
 ('T02', 2, 'traveller', 'what the traveller has been to (visited_places)', '{visited_places}', false, 300, 'the traveller''s page (M6: 300)', 'SELECT * FROM visited_places WHERE user_id = {u}'),
 ('T03', 3, 'traveller', 'the trips that no longer fit (visit_trips_unfit)', '{visit_trips_unfit,visit_trip_misfit}', false, 300, 'flagged on the traveller''s page (M6: 300)', 'SELECT * FROM visit_trips_unfit WHERE user_id = {u}'),
 ('T04', 4, 'traveller', 'each visit''s trips (visit_trips_of)', '{visit_trips_of}', false, :scale_paint_ms, 'read under the map''s paint (targets.md § 3)', 'SELECT * FROM visit_trips_of({u}, NULL)'),
 ('T05', 5, 'traveller', 'each trip''s place (visit_trip_places)', '{visit_trip_places}', false, :scale_paint_ms, 'read under the map''s paint (targets.md § 3)', 'SELECT * FROM visit_trip_places({u}, today_day(), NULL)'),
 ('T06', 6, 'traveller', 'the place and work ticks'' ground (visit_place_ground)', '{visit_place_ground}', false, 10000, 'a step of the derivation (the re-derive, T46), never a screen''s read: a screen reads the stored ground, and a point of view no reader can pick is the only one derived', 'SELECT * FROM visit_place_ground({u}, {rel}::smallint, {pov}::smallint, today_day(), NULL)'),
 ('T07', 7, 'traveller', 'the country ticks'' ground (visit_country_ground)', '{visit_country_ground}', false, :scale_paint_ms, 'read under the map''s paint (targets.md § 3)', 'SELECT * FROM visit_country_ground({u}, {rel}::smallint, today_day(), NULL)'),
 ('T08', 8, 'traveller', 'every tick''s ground (visit_tick_ground)', '{visit_tick_ground}', false, 10000, 'a step of the derivation (the re-derive, T46), never a screen''s read: a screen reads the stored ground, and a point of view no reader can pick is the only one derived', 'SELECT * FROM visit_tick_ground({u}, current_release(), neutral_pov(), today_day(), NULL)'),
 ('T09', 9, 'traveller', 'the ground the visits stand on (visit_ground, K5)', '{visit_ground}', false, :scale_paint_ms, 'the map''s paint (targets.md § 3)', 'SELECT * FROM visit_ground({u})'),
 ('T10', 10, 'traveller', 'the canon''s paint (visit_paint)', '{visit_paint}', false, :scale_paint_ms, 'the map''s paint (targets.md § 3)', 'SELECT * FROM visit_paint({u})'),
 ('T11', 11, 'traveller', 'k of N of a country (country_progress, K1)', '{country_progress}', false, :scale_paint_ms, 'read with the map (targets.md § 3)', 'SELECT * FROM country_progress({u}, ''CI'')'),
 ('T12', 12, 'traveller', 'k of N of the world (country_progress)', '{country_progress}', false, :scale_paint_ms, 'read with the map (targets.md § 3)', 'SELECT * FROM country_progress({u}, NULL)'),
 ('T13', 13, 'traveller', 'a whole view''s paint, the grid (view_paint, K6)', '{view_paint}', false, :scale_paint_ms, 'the map''s paint (targets.md § 3)', 'SELECT * FROM view_paint({u}, {wv})'),
 ('T14', 14, 'traveller', 'a whole view''s paint, the provinces (view_paint, K6b)', '{view_paint}', false, :scale_paint_ms, 'the map''s paint (targets.md § 3)', 'SELECT * FROM view_paint({u}, {wv_prov})'),
 ('T15', 15, 'traveller', 'the count per kind (kind_visits)', '{kind_visits}', false, 600, 'the profile (M8: 600)', 'SELECT * FROM kind_visits({u})'),
 ('T16', 16, 'traveller', 'k of N of a serial whole (whole_progress)', '{whole_progress}', false, 300, 'a whole''s page, its one read of the traveller (M6: 300)', 'SELECT * FROM whole_progress({u}, {whole})'),
 ('T17', 17, 'traveller', 'a trail''s walked kilometres (walk_progress)', '{walk_progress}', false, 100, 'a trail''s card (M3: 100)', 'SELECT * FROM walk_progress({u}, {p_trail})'),
 ('T18', 18, 'traveller', 'the stretches walked (walked_stretches)', '{walked_stretches}', false, 600, 'the profile (M8: 600)', 'SELECT * FROM walked_stretches({u})'),
 ('T19', 19, 'traveller', 'the classes seen (class_sightings)', '{class_sightings}', false, 100, '"you saw n" (M3b: 100)', 'SELECT * FROM class_sightings({u})'),
 ('T20', 20, 'traveller', 'what the traveller has seen (seen_subjects)', '{seen_subjects}', false, 100, '"you saw n" (M3b: 100)', 'SELECT * FROM seen_subjects({u})'),
 ('T21', 21, 'traveller', 'the maps the traveller may see (maps_shown)', '{maps_shown}', false, 10, 'every map page''s first read (M3c: 10)', 'SELECT * FROM maps_shown({u})'),
 ('T22', 22, 'traveller', 'a subject''s nodes on its card (subject_nodes)', '{subject_nodes}', false, 20, 'a place''s card (M7: 20)', 'SELECT * FROM subject_nodes({p_tick}, p_user => {u})'),
 ('T23', 23, 'traveller', 'where on the map each subject was seen (map_seen)', '{map_seen}', false, 100, '"you saw n" (M3b: 100)', 'SELECT * FROM map_seen({u}, ARRAY[{pm}]::smallint[])'),
 ('T24', 24, 'traveller', '"you saw n" at a family (nodes_seen, M3b)', '{nodes_seen}', false, 100, 'M3b', 'SELECT * FROM nodes_seen({u}, ARRAY[{pm_top}])'),
 ('T25', 25, 'traveller', 'a family''s page with the marks (node_representatives, M3)', '{node_representatives}', false, 100, 'M3', 'SELECT * FROM node_representatives({pm_top}, {u})'),
 ('T26', 26, 'traveller', 'a bounded family''s page with the marks (node_representatives, M3g)', '{node_representatives}', false, 100, 'M3g', 'SELECT * FROM node_representatives({pm_bnd}, {u})'),
 ('T27', 27, 'traveller', 'a place''s badges (subject_badges, M7)', '{subject_badges}', false, 20, 'M7', 'SELECT * FROM subject_badges({pm_badge}, p_user => {u})'),
 ('T28', 28, 'traveller', 'a node''s card (node_card, M3c)', '{node_card}', false, 10, 'M3c', 'SELECT * FROM node_card({pm_top}, p_user => {u})'),
 ('T29', 29, 'traveller', 'the map''s closing (map_closing, M4)', '{map_closing}', false, 400, 'M4', 'SELECT * FROM map_closing({u}, ARRAY[{pm}]::smallint[])'),
 ('T30', 30, 'traveller', 'the profile: every public map''s closing (map_closing, M8)', '{map_closing}', false, 600, 'M8', 'SELECT * FROM map_closing({u}, ARRAY(SELECT m.id FROM maps m WHERE m.is_public))'),
 ('T31', 31, 'traveller', 'a map''s sighting scope (map_scope)', '{map_scope}', false, 100, 'a map page''s scope line (M3: 100)', 'SELECT * FROM map_scope({pm}::smallint, {u})'),
 ('T32', 32, 'traveller', 'a country''s slice of the map (map_slice, M6)', '{map_slice}', false, 300, 'M6', 'SELECT * FROM map_slice({u}, {pm}::smallint, {pm_key})'),
 ('T33', 33, 'traveller', 'what is worth seeing in a cell across the public maps (region_suggestions, M5b)', '{region_suggestions}', false, 600, 'M5b', 'SELECT * FROM region_suggestions({cell_key}, 10, p_user => {u})'),
 ('T34', 34, 'traveller', 'the map''s drawing (map_draw)', '{map_draw}', false, :scale_paint_ms, 'read with the map (targets.md § 3)', 'SELECT * FROM map_draw({pm}::smallint, p_user => {u})'),
 ('W01', 41, 'traveller', 'a tick on a place', '{visits_fit,visits_follow_insert,visits_follow,traveller_write,traveller_derive,traveller_basis,traveller_derive_ticks,tick_closure,visit_groups,reach_of,traveller_derive_ground,answer_ticks,visit_ground_of,ground_over_time,traveller_derive_paint,paint_over_time,visit_paint_of,visit_ground_on}', true, 50, 'a traveller''s write: targets.md § 3, "a traveller''s write (a tick, an answer, a trip, a sighting) | 50 ms"; a tap at onboarding pace, hundreds in minutes, the map read from rows after each', 'INSERT INTO visits (user_id, place_id) VALUES ({u}, {p_new})'),
 ('W02', 42, 'traveller', 'a tick on a region (the largest a view holds short of every leaf of the release: a continent)', '{visits_fit,visit_region_fits}', true, 50, 'a traveller''s write: targets.md § 3, "a traveller''s write (a tick, an answer, a trip, a sighting) | 50 ms"; a tap', 'INSERT INTO visits (user_id, region_key_id) VALUES ({u}, {k_big})'),
 ('W03', 43, 'traveller', 'a tick on a country', '{visits_fit}', true, 50, 'a traveller''s write: targets.md § 3, "a traveller''s write (a tick, an answer, a trip, a sighting) | 50 ms"; a tap', 'INSERT INTO visits (user_id, country_id, country_pov_id, country_release_id) VALUES ({u}, {c_new}, {pov}, {rel})'),
 ('W04', 44, 'traveller', 'a pin set on the map', '{visits_fit}', true, 50, 'a traveller''s write: targets.md § 3, "a traveller''s write (a tick, an answer, a trip, a sighting) | 50 ms"; a tap', 'INSERT INTO visits (user_id, own_point_name, own_point_location, own_point_radius_m, own_point_made_from) VALUES ({u}, ''a beach'', ST_SetSRID(ST_MakePoint(9.7, 44.1), 4326), 500, ''map'')'),
 ('W05', 45, 'traveller', 'a trip added', '{visit_trips_fit,visit_trip_misfit,visit_trips_follow_insert}', true, 50, 'a traveller''s write: targets.md § 3, "a traveller''s write (a tick, an answer, a trip, a sighting) | 50 ms"; a tap', 'INSERT INTO visit_trips (visit_id, trip_date) VALUES ({v_trip}, ''2019-05'')'),
 ('W06', 46, 'traveller', 'a trip''s date edited', '{visit_trips_fit,visit_trip_misfit,visit_trips_follow_update}', true, 50, 'a traveller''s write: targets.md § 3, "a traveller''s write (a tick, an answer, a trip, a sighting) | 50 ms"; a tap', 'UPDATE visit_trips SET trip_date = ''2018-06-14'' WHERE id = {t_trip}'),
 ('W07', 47, 'traveller', 'a sighting''s where answered by a place', '{visit_answers_fit,answer_misfit,visit_answers_follow_insert,traveller_derive_seen,seen_of,seen_ground_of}', true, 50, 'a traveller''s write: targets.md § 3, "a traveller''s write (a tick, an answer, a trip, a sighting) | 50 ms"; a dialog''s answer', 'INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question) VALUES ({v_class}, {v_where_new}, {u}, ''where'')'),
 ('W08', 48, 'traveller', 'a side answered by a pin', '{visit_answers_fit,answer_misfit}', true, 50, 'a traveller''s write: targets.md § 3, "a traveller''s write (a tick, an answer, a trip, a sighting) | 50 ms"; the answer reads the traveller''s ground (K6)', 'INSERT INTO visit_answers (visit_id, answer_visit_id, user_id, question, made_by_answer) VALUES ({v_side}, {v_point_free}, {u}, ''side'', true)'),
 ('W09', 49, 'traveller', 'a pin answering a side moved', '{visits_fit,answer_misfit,visits_follow_update}', true, 50, 'a traveller''s write: targets.md § 3, "a traveller''s write (a tick, an answer, a trip, a sighting) | 50 ms"; the move reads the traveller''s ground (K6)', 'UPDATE visits SET own_point_location = ST_Translate(own_point_location, 0.0001, 0) WHERE id = {v_point_move}'),
 ('W10', 50, 'traveller', 'a walk entered on a trail ticked', '{visit_walks_fit,visit_walks_follow_insert,traveller_derive_walked,walked_of}', true, 50, 'a traveller''s write: targets.md § 3, "a traveller''s write (a tick, an answer, a trip, a sighting) | 50 ms"; a tap', 'INSERT INTO visit_walks (visit_id, user_id, km) VALUES ({v_trail}, {u}, 5)'),
 ('W11', 51, 'traveller', 'a report on a place ticked (the gate''s person test)', '{claim_versions_gate,version_speaker_fault,version_person_fault}', true, 50, 'a traveller''s write: targets.md § 3, "a traveller''s write (a tick, an answer, a trip, a sighting) | 50 ms"; a dialog''s answer', 'INSERT INTO claim_versions (claim_id, value_code, asserted_by) VALUES ({rep_claim}, ''nothing'', {u})'),
 ('W12', 52, 'traveller', 'the account erased (its visits, trips, answers and own map with it)', '{keep_one_admin,world_view_delete_clears_derived,visits_follow_delete,visit_trips_follow_delete,visit_answers_follow_delete,visit_walks_follow_delete,traveller_state_erased,traveller_drop_rows}', true, 5000, 'an erasure, one request the traveller waits on', 'DELETE FROM users WHERE id = {u}'),
 ('A01', 61, 'all', 'the region writer moves the busiest canon key''s ticks onto its parent''s, which holds their ground (folding a traveller''s two)', '{move_key_holders,move_key_ticks,fold_visit,visit_trips_follow_update,visit_answers_follow_update,visit_walks_follow_update,rederive_traveller}', true, 5000, 'an editor''s merge, one transaction', 'SELECT move_key_holders({k_busy}, {k_next})'),
 ('A02', 62, 'all', 'a view key landed on a region holding a key (a merge onto equal ground)', '{land_region_key,move_key_holders}', true, 5000, 'an editor''s merge, one transaction', 'SELECT land_region_key({cell_a_key}, {cell_b})'),
 ('A03', 63, 'all', 'a merge of the busiest grid cell recorded (its key''s ticks follow)', '{repoint_region_keys,move_key_holders}', true, 5000, 'an editor''s merge, one transaction', 'INSERT INTO region_changes (world_view_id, region_id, region_name, kind, act, successor_region_id) VALUES ({wv}, {cell_a}, ''a cell'', ''redrawn'', ''merged'', {cell_b})'),
 ('A04', 64, 'all', 'a view''s ticks moved before its deletion (the provinces)', '{move_view_ticks,move_tick,fold_visit}', true, 60000, 'an admin''s deletion of a view, one request', 'SELECT count(*) FROM move_view_ticks({wv_prov})'),
 ('A05', 65, 'all', 'the delete of a region ticks hold, refused', '{region_keys_held}', true, 100, 'the region writer''s check', 'UPDATE region_keys SET region_id = NULL WHERE id = {cell_a_key}'),
 ('A06', 66, 'all', 'a run restates 300 names (the gate per version)', '{claim_versions_gate,version_speaker_fault}', true, 1000, 'a run''s batch (W1: 3,000 names, statements within 300 ms)', 'INSERT INTO claim_versions (claim_id, value_text, asserted_run_id) SELECT c.id, ''Renamed '' || c.place_id, {sc_run} FROM claims c JOIN records r ON r.id = c.record_id AND r.status = ''accepted'' WHERE c.source_id = 12 AND c.field = ''name'' ORDER BY c.place_id LIMIT 300'),
 ('A07', 67, 'all', 'a view''s change row deleted with the view (the ticks naming it let go of it)', '{}', true, 50, 'a view''s deletion takes each of its change rows, hundreds in one request', 'DELETE FROM region_changes WHERE id = {sc_change}'),
 ('A08', 68, 'all', 'a catalogue write on the busiest ticked place: every traveller it reaches marked for the background (a fold, a tie, a statement, a settle)', '{follow_travellers,mark_versions,follow_identifiers,mark_register,follow_region_keys,travellers_reached,reach_travellers,settle_at_commit,settle_dirty_views}', true, 5000, 'a curator''s or a run''s statement, one transaction', 'SELECT reach_travellers(travellers_reached(ARRAY[{p_busy}], NULL), ''catalogue'')'),
 ('A09', 69, 'all', 'a release''s state changed: every traveller marked for the background (a day passing a release''s bound alike)', '{releases_move_epoch,travellers_all,traveller_basis_today,release_stretches,mark_bounds_passed}', true, 5000, 'in a release''s commit, which the background''s re-derive keeps short', 'SELECT reach_travellers(travellers_all(), ''release'')'),
 ('A12', 76, 'all', 'a cell of the grid the travellers ticked saved: its view derived at the commit, marking the holders of a key whose ground moved', '{derive_view,derive_view_outlines,refresh_world_view_ground}', true, 1000, 'an editor''s structural save (targets.md § 6: p95 1 s)', 'SELECT derive_view({wv}, ARRAY[{cell_b}])'),
 ('A11', 71, 'all', 'a step of the background pass after a release: the stalest marked traveller derived again whole, one transaction', '{settle_traveller,traveller_marked}', true, 60000, 'a background step, the readers on the rows before it meanwhile', 'SELECT settle_traveller(NULL) FROM (SELECT reach_travellers(travellers_all(), ''release'')) m'),
 ('T46', 75, 'traveller', 'the background''s re-derive of the traveller (rederive_traveller): one step of the pass, which no write of theirs waits on (a write finding them held marks them, and the next step takes them first)', '{rederive_traveller,traveller_drop_rows,traveller_derive,traveller_basis}', true, 5000, 'the background''s step; a traveller''s write never waits on it', 'SELECT rederive_traveller({u})'),
 ('T35', 35, 'traveller', 'the check of a traveller''s stored state against a derivation (traveller_drift)', '{traveller_drift}', false, 10000, 'a check, run in the background and never on a traveller''s path: it derives the whole store under every point of view a reader may pick (the pass derives a view only where it disputes the ground), so the derivation''s budget, as T08''s', 'SELECT * FROM traveller_drift({u})'),
 ('T36', 36, 'traveller', 'the answers that no longer fit (visit_answers_unfit)', '{visit_answers_unfit}', false, 300, 'flagged on the traveller''s page (M6: 300)', 'SELECT * FROM visit_answers_unfit WHERE user_id = {u}'),
 ('T37', 37, 'traveller', 'a trip''s page: the ground of the trips of 2019 (trip_ground)', '{trip_ground}', false, 300, 'a trip page, one read (M6: 300)', 'SELECT * FROM trip_ground({u}, edtf_days(''2019'', ''2019''), (SELECT today_day()))'),
 ('T38', 38, 'traveller', 'countries in 2019 (countries_in)', '{countries_in,traveller_release_on}', false, 300, 'the stats page (M6: 300)', 'SELECT * FROM countries_in({u}, edtf_days(''2019'', ''2019''))'),
 ('T39', 39, 'traveller', 'my map by the end of 2010 (map_by)', '{map_by,traveller_release_on}', false, :scale_paint_ms, 'a map''s paint (targets.md § 3)', 'SELECT * FROM map_by({u}, edtf_day(''2010'', false))'),
 ('T40', 40, 'traveller', 'the ground under a party''s point of view (visit_ground, stored exceptions)', '{pov_exceptions,traveller_derive_povs,pickable_party_povs}', false, :scale_paint_ms, 'progress under a pickable point of view (targets.md § 3)', 'SELECT * FROM visit_ground({u}, (SELECT p.pov_id FROM pickable_povs() p WHERE p.kind = ''party'' ORDER BY p.pov_id LIMIT 1))'),
 ('T47', 77, 'traveller', 'the map under a party''s point of view (visit_paint, the stored paint with its stored exceptions)', '{traveller_derive_paint_povs,paint_under_pov,paint_stored_on,traveller_povs,traveller_pov_held}', false, :scale_paint_ms, 'the map under a pickable point of view (targets.md § 3)', 'SELECT * FROM visit_paint({u}, (SELECT p.pov_id FROM pickable_povs() p WHERE p.kind = ''party'' ORDER BY p.pov_id LIMIT 1))'),
 ('T41', 53, 'traveller', 'the past-trip picker: a country''s places of 2005 with the traveller''s marks (trip_picker)', '{trip_picker}', false, 300, 'onboarding, a picker''s page (M6: 300)', 'SELECT * FROM trip_picker({u}, {pm_key}, edtf_days(''2005'', ''2005''))'),
 ('T44', 73, 'traveller', 'the past-trip picker at a day a backfill speaks for: a country''s places of 1990 with the traveller''s marks (trip_picker)', '{trip_picker}', false, 300, 'onboarding, a picker''s page (M6: 300), on the leaves of the 1990 backfill', 'SELECT * FROM trip_picker({u}, {pm_key}, edtf_days(''1990'', ''1990''))'),
 ('T45', 74, 'traveller', 'the schema owner''s comparison: the ground and k of N in another live release read as if it spoke today (visit_ground_of, country_lines), derived', '{visit_ground_of,country_lines}', false, 30000, 'the owner''s, never on a reader''s path (M9d)', 'SELECT (SELECT count(*) FROM visit_ground_of({u}, (SELECT min(r.id) FROM canon_releases r WHERE r.state = ''live'' AND r.id <> current_release()), neutral_pov(), today_day(), NULL)) + (SELECT count(*) FROM country_lines(''CI'', (SELECT min(r.id) FROM canon_releases r WHERE r.state = ''live'' AND r.id <> current_release()), NULL, ARRAY(SELECT DISTINCT g.region_id FROM visit_ground_of({u}, (SELECT min(r.id) FROM canon_releases r WHERE r.state = ''live'' AND r.id <> current_release()), neutral_pov(), today_day(), NULL) g WHERE g.state = ''counted'')))'),
 ('T43', 55, 'traveller', 'where each subject was seen, asked of a country (map_seen with a region, its stored ground tested)', '{map_seen}', false, 100, '"you saw n" here (M3b: 100)', 'SELECT * FROM map_seen({u}, ARRAY[{pm}]::smallint[], {pm_key})'),
 ('W13', 56, 'traveller', 'a tick at onboarding, then the map''s paint and the country''s progress read from rows after it', '{visits_follow_insert,visit_paint,country_progress}', true, 150, 'onboarding: the tick (50) and the map read after it (100)', 'SELECT scale_tick_then_read({u}, {p_new})'),
 ('W14', 57, 'traveller', 'a tick on a view''s root over every leaf of the release ("somewhere on Earth": the grid''s root)', '{visits_fit,visit_region_fits}', true, 100, 'the heaviest write''s budget, 100 ms (R16-24), the one figure the line is judged by; the heaviest is over it and stated (R16-24): a tick on the world is one act in a traveller''s life and paints every region of every view again (a stored row a leaf, 3,750); the heaviest''s 245 ms at x1.7 keeps the flow it opens under 1 s', 'INSERT INTO visits (user_id, region_key_id) VALUES ({u}, {k_root})'),
 ('T42', 54, 'traveller', 'a 1985 trip''s period map: the paint of a day in the borders of the release that speaks for it (visit_paint_on)', '{visit_paint_on,visit_ground_on}', false, :scale_paint_ms, 'a map''s paint (targets.md § 3)', 'SELECT * FROM visit_paint_on({u}, edtf_day(''1985'', true))'),
 ('A10', 70, 'all', 'a point of view added: every traveller marked for the background', '{povs_move}', true, 5000, 'a rare event''s statement', 'SELECT reach_travellers(travellers_all(), ''views'')'),
 ('A13', 72, 'all', 'the check of the catalogue''s stored lists and compositions against a derivation (node_lists_out_of_step)', '{node_lists_out_of_step,node_listings_of,node_compositions_of,compose_depth}', false, 30000, 'a check, never on a reader''s path (M9d)', 'SELECT * FROM node_lists_out_of_step()'),
 ('T48', 78, 'traveller', 'a tile of a view at the application''s door, which names the reader (view_tile_for), and the same tile at Martin''s (tile_view_regions)', '{view_tile_for,tile_view_regions}', false, 50, 'a tile of a walk (concepts.md § 2.8.11): warm p95 50 ms', 'SELECT length(view_tile_for({u}, 0, 0, 0, json_build_object(''world_view_id'', {wv}))) + length(tile_view_regions(0, 0, 0, json_build_object(''world_view_id'', {wv})))'),
 ('A14', 79, 'all', 'the shapes and edges of each withdrawn release no traveller''s rows read any more, deleted (release_shapes_unread)', '{release_shapes_unread}', true, 5000, 'an admin''s step after a release is withdrawn, one request', 'SELECT release_shapes_unread()');
UPDATE scale_lines SET expect = 'refused 23503' WHERE id = 'A05';
-- T03's heaviest reads more rows at 1,000 than at 1, all its own: at 1 traveller the planner reads visit_trips whole (the
-- table holds the traveller's trips alone) and the visits by the trips; at 1,000 it reads the traveller's visits by
-- visits_user, then each trip's visit again (1,279 visits fetched at 1, 4,254 at 1,000, the traveller's about 3,000 read
-- once by the index and once a trip), and its time does not move (x1.04)
UPDATE scale_lines SET stated = 'reads other travellers'' rows',
       stated_why = 'a false positive: every row read is the traveller''s own, visits by visits_user and each trip''s visit by its id; at 1 the plan reads visit_trips whole'
 WHERE id = 'T03';
UPDATE scale_lines SET kept = 'computed in full: the key''s holders, by visits_region_key' WHERE id IN ('A01', 'A02', 'A03');
UPDATE scale_lines SET kept = 'computed in full: each tick on the view''s regions' WHERE id = 'A04';
UPDATE scale_lines SET kept = 'computed in full: one probe of the key''s holders' WHERE id = 'A05';
UPDATE scale_lines SET kept = 'computed in full: a run''s version reads no traveller row' WHERE id = 'A06';
UPDATE scale_lines SET kept = 'computed in full: the ticks naming the change, by its key''s cascade' WHERE id = 'A07';
UPDATE scale_lines SET kept = 'marked in full: each traveller the place reaches, found by the stored rows'' place indexes' WHERE id = 'A08';
UPDATE scale_lines SET kept = 'marked in full: every traveller, one insert; derived by the background pass' WHERE id IN ('A09', 'A10');
UPDATE scale_lines SET kept = 'derived in full: the stalest marked traveller' WHERE id = 'A11';
UPDATE scale_lines SET kept = 'computed in full: one probe of the stored stretches for each withdrawn release that still has shapes' WHERE id = 'A14';
SELECT format('CHECK scale lines: %s (%s of a traveller, %s over every traveller); %s', count(*), count(*) FILTER (WHERE side = 'traveller'), count(*) FILTER (WHERE side = 'all'),
              coalesce((SELECT 'objects with no line: ' || string_agg(i.what || ' ' || i.object, ', ') FROM scale_inventory i
                         WHERE i.what <> 'table' AND NOT EXISTS (SELECT 1 FROM scale_lines l WHERE i.object = ANY (l.covers))), 'every object of the inventory has a line'))
  FROM scale_lines;
SELECT 'CHECK scale no aggregate over every traveller is kept by the model: no reader counts a place''s travellers, and every line below over all of them is computed in full when its writer runs';

-- the aggregates' context at a size: the busiest canon key and the next, the busiest two grid cells and the first's key
CREATE OR REPLACE FUNCTION scale_agg_ctx() RETURNS jsonb LANGUAGE sql AS $$
  -- the busiest canon key's successor holds the ground it was on, as move_key_holders() is called: its region's parent
  -- in the release read today, keyed here if no tick named it yet
  INSERT INTO region_keys (canon_region_id, label)
  SELECT crr.parent_region_id, 'parent of the busiest key (scale lane)'
    FROM (SELECT v.region_key_id AS k FROM visits v JOIN region_keys k ON k.id = v.region_key_id AND k.canon_region_id IS NOT NULL
           GROUP BY 1 ORDER BY count(*) DESC, 1 LIMIT 1) b
    JOIN region_keys bk ON bk.id = b.k
    JOIN canon_region_releases crr ON crr.release_id = current_release() AND crr.region_id = bk.canon_region_id AND crr.parent_region_id IS NOT NULL
   WHERE NOT EXISTS (SELECT 1 FROM region_keys x WHERE x.canon_region_id = crr.parent_region_id);
  WITH ck AS (SELECT v.region_key_id AS k, count(*) AS n FROM visits v JOIN region_keys k ON k.id = v.region_key_id AND k.canon_region_id IS NOT NULL
               GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 2),
  gk AS (SELECT k.region_id AS g, k.id AS k FROM visits v JOIN region_keys k ON k.id = v.region_key_id
           JOIN regions r ON r.id = k.region_id AND r.world_view_id = (SELECT wv FROM scale_globals)
          GROUP BY 1, 2 ORDER BY count(*) DESC, 1 LIMIT 2)
  SELECT (SELECT to_jsonb(g) FROM scale_globals g) || jsonb_build_object(
    'k_busy', (SELECT ck.k FROM ck ORDER BY ck.n DESC, ck.k LIMIT 1),
    'p_busy', (SELECT v.place_id FROM visits v WHERE v.place_id IS NOT NULL GROUP BY 1 ORDER BY count(*) DESC, 1 LIMIT 1),
    'k_next', (SELECT px.id FROM ck JOIN region_keys bk ON bk.id = ck.k
                 JOIN canon_region_releases crr ON crr.release_id = current_release() AND crr.region_id = bk.canon_region_id
                 JOIN region_keys px ON px.canon_region_id = crr.parent_region_id
                ORDER BY ck.n DESC, ck.k, px.id LIMIT 1),
    'cell_a', (SELECT gk.g FROM gk LIMIT 1), 'cell_a_key', (SELECT gk.k FROM gk LIMIT 1), 'cell_b', (SELECT gk.g FROM gk OFFSET 1 LIMIT 1)) $$;
CREATE OR REPLACE FUNCTION scale_q(q text, ctx jsonb) RETURNS text LANGUAGE plpgsql IMMUTABLE AS $f$
DECLARE
  k text;
  v text;
BEGIN
  FOR k, v IN SELECT * FROM jsonb_each_text(ctx) LOOP
    q := replace(q, '{' || k || '}', coalesce(v, 'NULL'));
  END LOOP;
  IF q ~ '\{[a-z_0-9]+\}' THEN
    RAISE EXCEPTION 'scale: % names a value the context lacks', q;
  END IF;
  RETURN q;
END $f$;
-- each traveller's table's sequential scans and rows read so far in this transaction. A scan of a table under eight
-- pages at the lane's size is not counted as a scan (its rows are): the planner reads a table that small whole whatever
-- index it has, since one page read in order costs less than a probe of the index and then of the page, and it turns
-- to the index once the table grows past a few pages (traveller_paint_pov, a view's exceptions: 48 rows on one page at
-- 1,000 travellers)
CREATE OR REPLACE FUNCTION scale_small(t text) RETURNS boolean LANGUAGE sql AS $$
  SELECT pg_relation_size(to_regclass(t)) < 8 * current_setting('block_size')::bigint $$;
CREATE OR REPLACE FUNCTION scale_counts() RETURNS jsonb LANGUAGE sql AS $$
  SELECT coalesce(jsonb_object_agg(s.relname, jsonb_build_array(CASE WHEN scale_small(s.relname) THEN 0 ELSE coalesce(s.seq_scan, 0) END,
                                                                coalesce(s.seq_tup_read, 0) + coalesce(s.idx_tup_fetch, 0))), '{}')
    FROM pg_stat_xact_user_tables s WHERE s.relname IN (SELECT i.object FROM scale_inventory i WHERE i.what = 'table') $$;
-- what a statement added to them: per table "name scans/rows", for the tables it touched
CREATE OR REPLACE FUNCTION scale_delta(c0 jsonb, c1 jsonb, OUT seqs bigint, OUT rows_read bigint, OUT by_table text) LANGUAGE sql AS $$
  WITH d AS (SELECT k, (c1 -> k ->> 0)::bigint - coalesce((c0 -> k ->> 0)::bigint, 0) AS s, (c1 -> k ->> 1)::bigint - coalesce((c0 -> k ->> 1)::bigint, 0) AS r
               FROM jsonb_object_keys(c1) k)
  SELECT coalesce(sum(d.s), 0)::bigint, coalesce(sum(d.r), 0)::bigint,
         coalesce(string_agg(d.k || ' ' || d.s || '/' || d.r, ', ' ORDER BY d.k) FILTER (WHERE d.s > 0 OR d.r > 0), '') FROM d $$;
-- the traveller's tables an outer plan scans sequentially
CREATE OR REPLACE FUNCTION scale_plan_seqs(p jsonb) RETURNS text LANGUAGE sql AS $$
  WITH RECURSIVE n (x) AS (SELECT p UNION ALL SELECT c FROM n CROSS JOIN LATERAL jsonb_array_elements(n.x -> 'Plans') c)
  SELECT coalesce(string_agg(DISTINCT n.x ->> 'Relation Name', ','), '') FROM n
   WHERE n.x ->> 'Node Type' = 'Seq Scan' AND n.x ->> 'Relation Name' IN (SELECT i.object FROM scale_inventory i WHERE i.what = 'table')
     AND NOT scale_small(n.x ->> 'Relation Name') $$;
-- one line for one context: a run to warm the caches, then the median of runs (a read by its execution time, a write
-- by its wall time in a sub-transaction rolled back), the scans and rows of the first, the outer plan's sequential
-- scans, the outcome
CREATE OR REPLACE FUNCTION scale_run(q text, is_write boolean, runs int,
                                     OUT ms numeric, OUT seqs bigint, OUT rows_read bigint, OUT by_table text, OUT plan_seq text, OUT outcome text)
LANGUAGE plpgsql AS $f$
DECLARE
  t float8[] := '{}';
  j json;
  c0 jsonb;
  t0 timestamptz;
  e float8;
BEGIN
  outcome := 'ok';
  FOR i IN 0..runs LOOP
    c0 := scale_counts();
    IF is_write THEN
      BEGIN
        t0 := clock_timestamp();
        EXECUTE q;
        e := extract(epoch FROM clock_timestamp() - t0)::float8 * 1000;
        RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = 'scale: rolled back';
      EXCEPTION
        WHEN SQLSTATE 'P0099' THEN NULL;
        WHEN check_violation OR foreign_key_violation THEN
          e := extract(epoch FROM clock_timestamp() - t0)::float8 * 1000;
          outcome := 'refused ' || SQLSTATE;
      END;
    ELSE
      EXECUTE 'EXPLAIN (ANALYZE, FORMAT JSON) ' || q INTO j;
      e := (j -> 0 ->> 'Execution Time')::float8;
    END IF;
    IF i = 1 THEN
      SELECT d.seqs, d.rows_read, d.by_table INTO seqs, rows_read, by_table FROM scale_delta(c0, scale_counts()) d;
    END IF;
    IF i > 0 THEN
      t := t || e;
    END IF;
  END LOOP;
  ms := round((SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY x) FROM unnest(t) x)::numeric, 2);
  EXECUTE 'EXPLAIN (FORMAT JSON) ' || q INTO j;
  plan_seq := scale_plan_seqs((j -> 0 -> 'Plan')::jsonb);
END $f$;
CREATE TABLE scale_results (size int, line text, who text, ms numeric, seqs bigint, rows_read bigint, by_table text, plan_seq text, outcome text, PRIMARY KEY (size, line, who));
-- a read's plan as it ran, kept where it ran over its budget
CREATE OR REPLACE FUNCTION scale_plan_text(q text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE
  l text;
  o text := '';
BEGIN
  FOR l IN EXECUTE 'EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, SUMMARY ON) ' || q LOOP
    o := o || l || E'\n';
  END LOOP;
  RETURN o;
END $f$;
CREATE TABLE scale_slow_plans (size int, line text, who text, ms numeric, plan text);
CREATE OR REPLACE PROCEDURE scale_measure(sz int, runs int) LANGUAGE plpgsql AS $p$
DECLARE
  l record;
  c record;
  r record;
  q text;
  t0 timestamptz := clock_timestamp();
BEGIN
  FOR l IN SELECT * FROM scale_lines ORDER BY ord LOOP
    FOR c IN SELECT x.who, x.ctx FROM scale_ctx x WHERE l.side = 'traveller' UNION ALL SELECT 'all', scale_agg_ctx() WHERE l.side = 'all' LOOP
      q := scale_q(l.q, c.ctx);
      SELECT * INTO r FROM scale_run(q, l.is_write, CASE WHEN l.side = 'all' THEN least(runs, 3) ELSE runs END);
      INSERT INTO scale_results VALUES (sz, l.id, c.who, r.ms, r.seqs, r.rows_read, r.by_table, r.plan_seq, r.outcome);
      IF r.ms * current_setting('scale.clock')::numeric > l.budget AND NOT l.is_write THEN
        INSERT INTO scale_slow_plans VALUES (sz, l.id, c.who, r.ms, scale_plan_text(q));
      END IF;
    END LOOP;
    COMMIT;
  END LOOP;
  INSERT INTO perf_out (line) SELECT format('CHECK scale measured at %s travellers: %s lines in %s ms', (SELECT count(*) FROM scale_travellers), (SELECT count(*) FROM scale_lines), msd(t0, clock_timestamp()));
  COMMIT;
END $p$;

-- The population as a traveller's screens meet it at each size: the background pass called until it has nothing left
-- (every mark consumed); and, after the call, each traveller's table vacuumed or analysed where autovacuum's thresholds ask
-- for it (scale_autovacuum()), as autovacuum would have by then, so a size is never read with its visibility map and
-- its statistics a race with the daemon's last pass
CREATE OR REPLACE FUNCTION scale_autovacuum() RETURNS SETOF text LANGUAGE sql AS $f$
  SELECT format(CASE WHEN v.vac THEN 'VACUUM (ANALYZE) %I' ELSE 'ANALYZE %I' END, v.relname)
    FROM (SELECT s.relname,
                 s.n_dead_tup > current_setting('autovacuum_vacuum_threshold')::float8
                                + current_setting('autovacuum_vacuum_scale_factor')::float8 * greatest(c.reltuples, 0)
                 OR s.n_ins_since_vacuum > current_setting('autovacuum_vacuum_insert_threshold')::float8
                                           + current_setting('autovacuum_vacuum_insert_scale_factor')::float8 * greatest(c.reltuples, 0) AS vac,
                 s.n_mod_since_analyze > current_setting('autovacuum_analyze_threshold')::float8
                                         + current_setting('autovacuum_analyze_scale_factor')::float8 * greatest(c.reltuples, 0) AS ana
            FROM pg_stat_user_tables s JOIN pg_class c ON c.oid = s.relid
           WHERE s.relname IN (SELECT i.object FROM scale_inventory i WHERE i.what = 'table')) v
   WHERE v.vac OR v.ana
   ORDER BY v.relname
$f$;
CREATE OR REPLACE PROCEDURE scale_steady() LANGUAGE plpgsql AS $p$
BEGIN
  LOOP
    EXIT WHEN settle_traveller(NULL) IS NULL;
    COMMIT;
  END LOOP;
END $p$;

-- the workload lane's population (-v work=1): the travellers grown to work_travellers by the same writer, then the lane
-- stops and run/workload/period.sh runs its mix against this database
\if :{?work}
\if :{?work_travellers}
\else
\set work_travellers 10000
\endif
CALL scale_add(3, :work_travellers, :scale_heavy);
-- the period starts at the steady state: every traveller the population's writes marked derived by the background pass,
-- and the tables autovacuum would have vacuumed by then vacuumed (the pass replaces each traveller's rows)
CALL scale_steady();
SELECT pg_stat_force_next_flush();
SELECT * FROM scale_autovacuum() \gexec
ANALYZE;
SELECT * FROM perf_lines();
\echo == work: the population is written
\quit
\endif
\echo == scale: the two measured travellers alone
CALL scale_steady();
SELECT pg_stat_force_next_flush();
SELECT * FROM scale_autovacuum() \gexec
CALL scale_measure(1, :scale_runs);
SELECT * FROM perf_lines();
\echo == scale: grown to scale_top travellers
CALL scale_add(3, :scale_top, :scale_heavy);
SELECT * FROM perf_lines();
CALL scale_steady();
SELECT pg_stat_force_next_flush();
SELECT * FROM scale_autovacuum() \gexec
CALL scale_measure(:scale_top, :scale_runs);
SELECT * FROM perf_lines();
-- a release's background pass at scale_top travellers (targets.md § 3: reported; round16-notes R16-21: in minutes at
-- 1,000): every traveller marked, then settle_traveller(NULL) called until it answers NULL, each call its own transaction,
-- so a traveller writing meanwhile waits for none of it (their write marks them, and the next call takes them); the wall,
-- the calls and the longest, and the
-- traveller's tables' dead rows before and after a VACUUM
CREATE TABLE scale_background (k int, ms numeric, got int);
CREATE OR REPLACE PROCEDURE scale_background_run() LANGUAGE plpgsql AS $p$
DECLARE
  b0 timestamptz;
  got int;
  k int := 0;
BEGIN
  PERFORM reach_travellers(travellers_all(), 'release');
  COMMIT;
  LOOP
    b0 := clock_timestamp();
    got := CASE WHEN settle_traveller(NULL) IS NULL THEN 0 ELSE 1 END;
    COMMIT;
    k := k + 1;
    INSERT INTO scale_background VALUES (k, msd(b0, clock_timestamp()), got);
    COMMIT;
    EXIT WHEN got = 0;
  END LOOP;
END $p$;
CREATE OR REPLACE FUNCTION scale_dead_rows() RETURNS bigint LANGUAGE sql AS $$
  SELECT coalesce(sum(s.n_dead_tup), 0)::bigint FROM pg_stat_user_tables s WHERE s.relname LIKE 'traveller\_%' $$;
SELECT clock_timestamp() AS bg_t0 \gset
CALL scale_background_run();
SELECT clock_timestamp() AS bg_t1 \gset
SELECT pg_stat_force_next_flush();
SELECT scale_dead_rows() AS bg_dead0 \gset
VACUUM (ANALYZE) traveller_state, traveller_marks, traveller_ticks, traveller_reach, traveller_ground, traveller_ground_pov, traveller_paint, traveller_paint_pov, traveller_seen, traveller_seen_ground, traveller_walked;
SELECT pg_stat_force_next_flush();
SELECT perf_holds(format('CHECK scale background pass after a release at %s travellers: %s ms wall in %s calls of one traveller (the longest %s ms, the median %s ms, %s travellers derived); dead rows of the traveller''s tables %s before VACUUM, %s after; reported (an hour flags it)',
                         (SELECT count(*) FROM scale_travellers), msd(:'bg_t0', :'bg_t1'), count(*), max(b.ms), percentile_cont(0.5) WITHIN GROUP (ORDER BY b.ms) FILTER (WHERE b.got > 0), sum(b.got), :bg_dead0, scale_dead_rows()),
                  CASE WHEN msd(:'bg_t0', :'bg_t1') > 3600000 OR EXISTS (SELECT 1 FROM traveller_state s WHERE traveller_marked(s.user_id)) THEN 1 ELSE 0 END)
  FROM scale_background b;
SELECT perf_holds(format('CHECK scale ground over time: %s rows (%s MB with its indexes) over %s ticks, %s rows a tick; the heaviest traveller %s rows over %s ticks; %s stretches in an axis; %s rows overlapping a twin on a day',
                         (SELECT count(*) FROM traveller_ground), (SELECT pg_total_relation_size('traveller_ground') / 1048576),
                         (SELECT count(*) FROM traveller_ticks), round((SELECT count(*) FROM traveller_ground)::numeric / nullif((SELECT count(*) FROM traveller_ticks), 0), 2),
                         h.n, h.k, (SELECT max(x.n) FROM (SELECT count(*) AS n FROM traveller_basis_stretches s GROUP BY s.basis_id) x), o.n), o.n)
  FROM (SELECT g.user_id, count(*) AS n, count(DISTINCT g.visit_id) AS k FROM traveller_ground g GROUP BY g.user_id ORDER BY count(*) DESC LIMIT 1) h
 CROSS JOIN (SELECT count(*) AS n FROM traveller_ground a JOIN traveller_ground b ON b.user_id = a.user_id AND b.visit_id = a.visit_id
              AND b.region_id IS NOT DISTINCT FROM a.region_id AND b.place_id IS NOT DISTINCT FROM a.place_id AND b.state = a.state
              AND b.trip_days IS NOT DISTINCT FROM a.trip_days AND b.ctid < a.ctid AND b.valid_days && a.valid_days) o;

-- the verdicts: per line and traveller, at scale_top against 1 (cost), at both sizes (budget: the time times
-- scale_clock against the budget, twice it for the heaviest traveller's lines), at scale_top (scans; rows read against
-- 1), and both sizes' outcome
CREATE VIEW scale_verdicts AS
SELECT v.*, array_remove(v.raised, v.stated) AS flags, v.stated = ANY (v.raised) AS stated_raised FROM (
SELECT l.id, l.stated, l.stated_why, l.ord, l.side, l.label, l.budget, l.budget_why, l.kept, w.who, a.ms AS ms1, t.ms AS ms_top,
       round(greatest(a.ms, t.ms) * :scale_clock, 2) AS ms_box, l.budget * CASE WHEN w.who = 'heaviest' THEN 2 ELSE 1 END AS budget_for,
       round(t.ms / nullif(a.ms, 0), 2) AS ratio, a.rows_read AS rows1, t.rows_read AS rows_top, t.seqs AS seqs_top, t.plan_seq, a.by_table AS by_table1, t.by_table AS by_table_top,
       array_remove(ARRAY[
         CASE WHEN l.side = 'traveller' AND t.ms > 1.2 * a.ms AND NOT (a.ms < 10 AND t.ms - a.ms <= 2)
                   AND (greatest(a.ms, t.ms) * :scale_clock > l.budget * CASE WHEN w.who = 'heaviest' THEN 2 ELSE 1 END / 2
                        OR t.rows_read > 1.2 * a.rows_read) THEN 'cost x' || round(t.ms / nullif(a.ms, 0), 2) END,
         CASE WHEN greatest(a.ms, t.ms) * :scale_clock > l.budget * CASE WHEN w.who = 'heaviest' THEN 2 ELSE 1 END THEN 'over its budget' END,
         CASE WHEN l.side = 'traveller' AND (t.seqs > 0 OR t.plan_seq <> '') THEN 'scans a traveller''s table' || coalesce(' (' || nullif(t.plan_seq, '') || ')', '') END,
         CASE WHEN l.side = 'traveller' AND t.rows_read > 1.2 * a.rows_read + 100 THEN 'reads other travellers'' rows' END,
         CASE WHEN a.outcome <> l.expect OR t.outcome <> l.expect THEN 'outcome ' || t.outcome || ', expected ' || l.expect END], NULL) AS raised
  FROM scale_lines l
  JOIN (SELECT DISTINCT r.line, r.who FROM scale_results r) w ON w.line = l.id
  JOIN scale_results a ON a.line = l.id AND a.who = w.who AND a.size = 1
  JOIN scale_results t ON t.line = l.id AND t.who = w.who AND t.size = :scale_top) v;
SELECT format('SCALE %s %s | %s | %s ms at 1, %s at %s (x%s); x%s on the target box %s | budget %s ms (%s)%s | rows read %s at 1, %s at %s; seq scans at %s: %s | %s%s',
              v.id, v.who, v.label, v.ms1, v.ms_top, :scale_top, v.ratio, :scale_clock, v.ms_box, v.budget_for, v.budget_why,
              coalesce('; ' || v.kept, ''), v.rows1, v.rows_top, :scale_top, :scale_top, v.seqs_top,
              CASE WHEN cardinality(v.flags) = 0 THEN 'ok' ELSE 'FLAG: ' || array_to_string(v.flags, '; ')
                   || ' | per table (scans/rows) at 1: ' || v.by_table1 || '; at ' || :scale_top || ': ' || v.by_table_top END,
              CASE WHEN v.stated_raised THEN ' | stated, not a flag: ' || v.stated || ' (' || v.stated_why || ')' ELSE '' END)
  FROM scale_verdicts v ORDER BY v.ord, v.who DESC;
SELECT format(E'SCALE plan of %s %s at %s travellers, over its budget (%s ms):
%s', s.line, s.who, s.size, s.ms, s.plan) FROM scale_slow_plans s ORDER BY s.line, s.who, s.size;
SELECT perf_holds(format('CHECK scale every object of the inventory has a line: %s without one%s',
                         count(*), coalesce(': ' || string_agg(i.what || ' ' || i.object, ', '), '')), count(*))
  FROM scale_inventory i WHERE i.what <> 'table' AND NOT EXISTS (SELECT 1 FROM scale_lines l WHERE i.object = ANY (l.covers));
SELECT perf_holds(format('CHECK scale %s lines of %s flagged%s', count(DISTINCT v.id) FILTER (WHERE cardinality(v.flags) > 0), count(DISTINCT v.id),
                         coalesce(': ' || string_agg(DISTINCT v.id, ', ') FILTER (WHERE cardinality(v.flags) > 0), '')),
                  count(*) FILTER (WHERE cardinality(v.flags) > 0))
  FROM scale_verdicts v;
\echo == scale: done
\quit
\endif
-- F the settle floor: one bare place (no record, no statement) marked with its ground and settled by its commit, on the
-- full catalogue: what every settling commit pays before it settles anything (the work tables made, indexed, analysed
-- and dropped). Two commits warm it; the line is the median of the next five.
CREATE OR REPLACE PROCEDURE perf_floor() LANGUAGE plpgsql AS $f$
DECLARE
  pid int;
  t0 timestamptz;
  t1 timestamptz;
  s float8[] := '{}';
  c float8[] := '{}';
BEGIN
  INSERT INTO places DEFAULT VALUES RETURNING id INTO pid;
  COMMIT;
  FOR i IN 1..7 LOOP
    t0 := clock_timestamp();
    PERFORM mark_places(ARRAY[pid], true);
    t1 := clock_timestamp();
    COMMIT;
    IF i > 2 THEN
      s := s || extract(epoch FROM t1 - t0)::float8 * 1000;
      c := c || extract(epoch FROM clock_timestamp() - t1)::float8 * 1000;
    END IF;
  END LOOP;
  INSERT INTO perf_out (line)
  SELECT format('WRITE F the settle floor: one bare place (%s) marked with its ground, settled by its commit (median of five) | statements %s ms | commit (settle) %s ms',
                pid, round((SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY x) FROM unnest(s) x)::numeric, 1),
                round((SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY x) FROM unnest(c) x)::numeric, 1));
  COMMIT;
END $f$;
CALL perf_floor();
-- The tiles (R14-15): the base layer drawn as its loader's orderer draws it (outline_parent_units() for the parents the
-- layer leaves unoutlined, then draw_divisions(), each a call a transaction until it answers 0), the Continents view's
-- outlines computed and drawn (one set, its roots) and the view made public; then the tile lane's main-page set (z0 to
-- z4: the world, Europe, South-East Asia) and walk set (the frames from Europe down to a canton, to z11) through the
-- three tile functions: the base layer's roots (a unit's children on a walk), the live release, the view's roots. Each
-- tile is a 12-call series in one session after one discarded call; one tile of each step is also called first in a
-- new session (a pooled connection's first request). Lines TILE: the p95 and the worst of the series' medians, the
-- worst single call, and the raw size, per set and function.
CREATE PROCEDURE perf_draw_base(INOUT parents_ms numeric, INOUT parents_batches int, INOUT draw_ms numeric, INOUT draw_batches int)
LANGUAGE plpgsql AS $f$
DECLARE
  t0 timestamptz := clock_timestamp();
BEGIN
  parents_batches := 0;
  LOOP
    parents_batches := parents_batches + 1;
    EXIT WHEN outline_parent_units(1::smallint) = 0;
    COMMIT;
  END LOOP;
  COMMIT;
  parents_ms := msd(t0, clock_timestamp());
  t0 := clock_timestamp();
  draw_batches := 0;
  LOOP
    draw_batches := draw_batches + 1;
    EXIT WHEN draw_divisions(1::smallint) = 0;
    COMMIT;
  END LOOP;
  COMMIT;
  draw_ms := msd(t0, clock_timestamp());
END $f$;
CALL perf_draw_base(NULL, NULL, NULL, NULL) \gset
INSERT INTO perf_out (line)
SELECT format('WRITE T the base layer drawn: %s parents outlined (outline_parent_units, %s batches) %s ms | %s shapes (draw_divisions, %s batches) %s ms',
              (SELECT count(*) FROM administrative_divisions WHERE provider_id = 1 AND has_children AND geom IS NOT NULL), :parents_batches, :parents_ms,
              (SELECT count(*) FROM shapes WHERE division_id IS NOT NULL), :draw_batches, :draw_ms);
SELECT clock_timestamp() AS t0 \gset
SELECT compute_region_outlines(:wv_cont, ARRAY(SELECT id FROM regions WHERE world_view_id = :wv_cont AND parent_region_id IS NULL)) AS n_cont \gset
CALL perf_draw_sets() \gset
INSERT INTO perf_out (line)
SELECT format('WRITE T the Continents view''s roots outlined and drawn as one set (compute_region_outlines, then the drawing worker) | %s regions, %s shapes | %s ms',
              :n_cont, (SELECT count(*) FROM shapes s JOIN regions g ON g.id = s.region_id WHERE g.world_view_id = :wv_cont), ms(:'t0', clock_timestamp()::text));
UPDATE world_views SET is_public = true WHERE id = :wv_cont;
CREATE TABLE perf_tiles (id int GENERATED ALWAYS AS IDENTITY, grp text, step text, z int, x int, y int, cold boolean);
INSERT INTO perf_tiles (grp, step, z, x, y, cold) VALUES
  ('main', 'M z0', 0, 0, 0, true),
  ('main', 'M z1', 1, 0, 0, true),
  ('main', 'M z1', 1, 1, 0, false),
  ('main', 'M z1', 1, 0, 1, false),
  ('main', 'M z1', 1, 1, 1, false),
  ('main', 'M z2', 2, 0, 0, true),
  ('main', 'M z2', 2, 1, 0, false),
  ('main', 'M z2', 2, 2, 0, false),
  ('main', 'M z2', 2, 3, 0, false),
  ('main', 'M z2', 2, 0, 1, false),
  ('main', 'M z2', 2, 1, 1, false),
  ('main', 'M z2', 2, 2, 1, false),
  ('main', 'M z2', 2, 3, 1, false),
  ('main', 'M z2', 2, 0, 2, false),
  ('main', 'M z2', 2, 1, 2, false),
  ('main', 'M z2', 2, 2, 2, false),
  ('main', 'M z2', 2, 3, 2, false),
  ('main', 'M z2', 2, 0, 3, false),
  ('main', 'M z2', 2, 1, 3, false),
  ('main', 'M z2', 2, 2, 3, false),
  ('main', 'M z2', 2, 3, 3, false),
  ('main', 'M z3 Europe', 3, 3, 1, true),
  ('main', 'M z3 Europe', 3, 4, 1, false),
  ('main', 'M z3 Europe', 3, 5, 1, false),
  ('main', 'M z3 Europe', 3, 3, 2, false),
  ('main', 'M z3 Europe', 3, 4, 2, false),
  ('main', 'M z3 Europe', 3, 5, 2, false),
  ('main', 'M z3 Europe', 3, 3, 3, false),
  ('main', 'M z3 Europe', 3, 4, 3, false),
  ('main', 'M z3 Europe', 3, 5, 3, false),
  ('main', 'M z3 South-East Asia', 3, 6, 3, true),
  ('main', 'M z3 South-East Asia', 3, 7, 3, false),
  ('main', 'M z3 South-East Asia', 3, 6, 4, false),
  ('main', 'M z3 South-East Asia', 3, 7, 4, false),
  ('main', 'M z4 Europe', 4, 6, 3, true),
  ('main', 'M z4 Europe', 4, 7, 3, false),
  ('main', 'M z4 Europe', 4, 8, 3, false),
  ('main', 'M z4 Europe', 4, 9, 3, false),
  ('main', 'M z4 Europe', 4, 10, 3, false),
  ('main', 'M z4 Europe', 4, 6, 4, false),
  ('main', 'M z4 Europe', 4, 7, 4, false),
  ('main', 'M z4 Europe', 4, 8, 4, false),
  ('main', 'M z4 Europe', 4, 9, 4, false),
  ('main', 'M z4 Europe', 4, 10, 4, false),
  ('main', 'M z4 Europe', 4, 6, 5, false),
  ('main', 'M z4 Europe', 4, 7, 5, false),
  ('main', 'M z4 Europe', 4, 8, 5, false),
  ('main', 'M z4 Europe', 4, 9, 5, false),
  ('main', 'M z4 Europe', 4, 10, 5, false),
  ('main', 'M z4 Europe', 4, 6, 6, false),
  ('main', 'M z4 Europe', 4, 7, 6, false),
  ('main', 'M z4 Europe', 4, 8, 6, false),
  ('main', 'M z4 Europe', 4, 9, 6, false),
  ('main', 'M z4 Europe', 4, 10, 6, false),
  ('main', 'M z4 South-East Asia', 4, 12, 6, true),
  ('main', 'M z4 South-East Asia', 4, 13, 6, false),
  ('main', 'M z4 South-East Asia', 4, 14, 6, false),
  ('main', 'M z4 South-East Asia', 4, 12, 7, false),
  ('main', 'M z4 South-East Asia', 4, 13, 7, false),
  ('main', 'M z4 South-East Asia', 4, 14, 7, false),
  ('main', 'M z4 South-East Asia', 4, 12, 8, false),
  ('main', 'M z4 South-East Asia', 4, 13, 8, false),
  ('main', 'M z4 South-East Asia', 4, 14, 8, false),
  ('walk', 'W1 Europe', 2, 0, 0, true),
  ('walk', 'W1 Europe', 2, 1, 0, false),
  ('walk', 'W1 Europe', 2, 2, 0, false),
  ('walk', 'W1 Europe', 2, 3, 0, false),
  ('walk', 'W1 Europe', 2, 0, 1, false),
  ('walk', 'W1 Europe', 2, 1, 1, false),
  ('walk', 'W1 Europe', 2, 2, 1, false),
  ('walk', 'W1 Europe', 2, 3, 1, false),
  ('walk', 'W2 Italy', 5, 15, 11, true),
  ('walk', 'W2 Italy', 5, 16, 11, false),
  ('walk', 'W2 Italy', 5, 17, 11, false),
  ('walk', 'W2 Italy', 5, 18, 11, false),
  ('walk', 'W2 Italy', 5, 15, 12, false),
  ('walk', 'W2 Italy', 5, 16, 12, false),
  ('walk', 'W2 Italy', 5, 17, 12, false),
  ('walk', 'W2 Italy', 5, 18, 12, false),
  ('walk', 'W3 Toscana', 7, 66, 46, true),
  ('walk', 'W3 Toscana', 7, 67, 46, false),
  ('walk', 'W3 Toscana', 7, 68, 46, false),
  ('walk', 'W3 Toscana', 7, 66, 47, false),
  ('walk', 'W3 Toscana', 7, 67, 47, false),
  ('walk', 'W3 Toscana', 7, 68, 47, false),
  ('walk', 'W4 Firenze (province)', 9, 270, 185, true),
  ('walk', 'W4 Firenze (province)', 9, 271, 185, false),
  ('walk', 'W4 Firenze (province)', 9, 272, 185, false),
  ('walk', 'W4 Firenze (province)', 9, 273, 185, false),
  ('walk', 'W4 Firenze (province)', 9, 270, 186, false),
  ('walk', 'W4 Firenze (province)', 9, 271, 186, false),
  ('walk', 'W4 Firenze (province)', 9, 272, 186, false),
  ('walk', 'W4 Firenze (province)', 9, 273, 186, false),
  ('walk', 'W4 Firenze (province)', 9, 270, 187, false),
  ('walk', 'W4 Firenze (province)', 9, 271, 187, false),
  ('walk', 'W4 Firenze (province)', 9, 272, 187, false),
  ('walk', 'W4 Firenze (province)', 9, 273, 187, false),
  ('walk', 'W5 France', 5, 15, 10, true),
  ('walk', 'W5 France', 5, 16, 10, false),
  ('walk', 'W5 France', 5, 17, 10, false),
  ('walk', 'W5 France', 5, 15, 11, false),
  ('walk', 'W5 France', 5, 16, 11, false),
  ('walk', 'W5 France', 5, 17, 11, false),
  ('walk', 'W5 France', 5, 15, 12, false),
  ('walk', 'W5 France', 5, 16, 12, false),
  ('walk', 'W5 France', 5, 17, 12, false),
  ('walk', 'W6 Hauts-de-France', 7, 63, 42, true),
  ('walk', 'W6 Hauts-de-France', 7, 64, 42, false),
  ('walk', 'W6 Hauts-de-France', 7, 65, 42, false),
  ('walk', 'W6 Hauts-de-France', 7, 66, 42, false),
  ('walk', 'W6 Hauts-de-France', 7, 63, 43, false),
  ('walk', 'W6 Hauts-de-France', 7, 64, 43, false),
  ('walk', 'W6 Hauts-de-France', 7, 65, 43, false),
  ('walk', 'W6 Hauts-de-France', 7, 66, 43, false),
  ('walk', 'W6 Hauts-de-France', 7, 63, 44, false),
  ('walk', 'W6 Hauts-de-France', 7, 64, 44, false),
  ('walk', 'W6 Hauts-de-France', 7, 65, 44, false),
  ('walk', 'W6 Hauts-de-France', 7, 66, 44, false),
  ('walk', 'W7 Pas-de-Calais', 8, 128, 85, true),
  ('walk', 'W7 Pas-de-Calais', 8, 129, 85, false),
  ('walk', 'W7 Pas-de-Calais', 8, 130, 85, false),
  ('walk', 'W7 Pas-de-Calais', 8, 128, 86, false),
  ('walk', 'W7 Pas-de-Calais', 8, 129, 86, false),
  ('walk', 'W7 Pas-de-Calais', 8, 130, 86, false),
  ('walk', 'W8 arrondissement', 9, 258, 172, true),
  ('walk', 'W8 arrondissement', 9, 259, 172, false),
  ('walk', 'W8 arrondissement', 9, 260, 172, false),
  ('walk', 'W8 arrondissement', 9, 258, 173, false),
  ('walk', 'W8 arrondissement', 9, 259, 173, false),
  ('walk', 'W8 arrondissement', 9, 260, 173, false),
  ('walk', 'W9 canton', 11, 1035, 690, true),
  ('walk', 'W9 canton', 11, 1036, 690, false),
  ('walk', 'W9 canton', 11, 1037, 690, false),
  ('walk', 'W9 canton', 11, 1038, 690, false),
  ('walk', 'W9 canton', 11, 1035, 691, false),
  ('walk', 'W9 canton', 11, 1036, 691, false),
  ('walk', 'W9 canton', 11, 1037, 691, false),
  ('walk', 'W9 canton', 11, 1038, 691, false),
  ('walk', 'W9 canton', 11, 1035, 692, false),
  ('walk', 'W9 canton', 11, 1036, 692, false),
  ('walk', 'W9 canton', 11, 1037, 692, false),
  ('walk', 'W9 canton', 11, 1038, 692, false);
-- a walk's deep zooms over the canon: z9, z11 and z12 at the anchors of the three canon leaves with the most vertices (the
-- mirror's largest), where a tile would clip every shape whose box meets it whole if it did not read the shapes' pieces
-- (shape_pieces_drawn()); the first of each leaf's tiles is its cold sample
INSERT INTO perf_tiles (grp, step, z, x, y, cold)
SELECT 'walk', 'Z large leaf ' || l.rk, zz.z,
       least(greatest(floor((ST_X(l.a) + 180) / 360 * 2 ^ zz.z), 0), 2 ^ zz.z - 1)::int,
       least(greatest(floor((1 - ln(tan(radians(l.lat)) + 1 / cos(radians(l.lat))) / pi()) / 2 * 2 ^ zz.z), 0), 2 ^ zz.z - 1)::int,
       zz.z = 9
  FROM (SELECT s.anchor_point AS a, least(greatest(ST_Y(s.anchor_point), -85.05), 85.05) AS lat,
               row_number() OVER (ORDER BY ST_NPoints(s.geom) DESC, s.id) AS rk
          FROM shapes s
         WHERE s.release_id = current_release()
           AND NOT EXISTS (SELECT 1 FROM canon_region_releases k WHERE k.release_id = s.release_id AND k.parent_region_id = s.canon_region_id)
         ORDER BY ST_NPoints(s.geom) DESC, s.id LIMIT 3) l
 CROSS JOIN (VALUES (9), (11), (12)) zz(z)
 ORDER BY l.rk, zz.z;
-- each tile's three jobs, a walk's base-layer tile asking for the children of the top unit under the tile's centre
CREATE TABLE perf_tile_jobs AS
SELECT t.id AS tile_id, t.grp, t.step, f.fn, t.z, t.x, t.y, t.cold,
       CASE f.fn WHEN 'tile_divisions' THEN
              coalesce(CASE WHEN t.grp = 'walk' THEN (SELECT json_build_object('parent_id', d.id) FROM administrative_divisions d
                                                       WHERE d.provider_id = 1 AND d.parent_id IS NULL
                                                         AND ST_Intersects(d.geom, ST_Transform(ST_Centroid(ST_TileEnvelope(t.z, t.x, t.y)), 4326)) LIMIT 1) END,
                       json_build_object('provider_id', 1))
            WHEN 'tile_view_regions' THEN json_build_object('world_view_id', :wv_cont)
            ELSE '{}'::json END AS params
  FROM perf_tiles t CROSS JOIN (VALUES ('tile_divisions'), ('tile_canon_regions'), ('tile_view_regions')) f(fn);
CREATE TABLE perf_tile_out (tile_id int, fn text, ms float8[], bytes int, gz int, first_ms float8);
CREATE FUNCTION perf_tile_call(fn text, z int, x int, y int, params json, OUT ms float8, OUT bytes int) LANGUAGE plpgsql AS $f$
DECLARE t bytea; t0 timestamptz := clock_timestamp();
BEGIN
  EXECUTE format('SELECT %I($1, $2, $3, $4)', fn) INTO t USING z, x, y, params;
  ms := extract(epoch FROM clock_timestamp() - t0) * 1000;
  bytes := octet_length(t);
END $f$;
CREATE FUNCTION perf_tile_series() RETURNS void LANGUAGE plpgsql AS $f$
DECLARE j record; c record; s float8[];
BEGIN
  FOR j IN SELECT * FROM perf_tile_jobs ORDER BY tile_id, fn LOOP
    SELECT * INTO c FROM perf_tile_call(j.fn, j.z, j.x, j.y, j.params);
    s := '{}';
    FOR i IN 1..12 LOOP
      SELECT * INTO c FROM perf_tile_call(j.fn, j.z, j.x, j.y, j.params);
      s := s || c.ms;
    END LOOP;
    INSERT INTO perf_tile_out (tile_id, fn, ms, bytes) VALUES (j.tile_id, j.fn, s, c.bytes);
  END LOOP;
END $f$;
-- a tile called first in a new session, as a pooled connection's first request of a kind
CREATE FUNCTION perf_tile_first(tile int, f text) RETURNS void LANGUAGE sql AS $f$
  UPDATE perf_tile_out o SET first_ms = c.ms FROM perf_tile_jobs j, perf_tile_call(j.fn, j.z, j.x, j.y, j.params) c
   WHERE j.tile_id = tile AND j.fn = f AND o.tile_id = tile AND o.fn = f $f$;
ANALYZE shapes, regions, administrative_divisions;
SELECT perf_tile_series();
-- each tile's gzip size, as a client takes it compressed: the tile written through gzip -6 by the server (COPY TO PROGRAM,
-- the lane runs as the superuser, client and server in one container) and the count read back; untimed
CREATE FUNCTION perf_tile_gzip(fn text, z int, x int, y int, params json) RETURNS int LANGUAGE plpgsql AS $f$
DECLARE f text := '/tmp/perf_tile_gz_' || pg_backend_pid();
BEGIN
  EXECUTE format('COPY (SELECT translate(encode(coalesce(%I(%s, %s, %s, %L::json), ''''::bytea), ''base64''), chr(10), '''')) TO PROGRAM %L',
                 fn, z, x, y, params::text, 'base64 -d | gzip -6 | wc -c > ' || f);
  RETURN btrim(pg_read_file(f))::int;
END $f$;
UPDATE perf_tile_out o SET gz = perf_tile_gzip(j.fn, j.z, j.x, j.y, j.params) FROM perf_tile_jobs j WHERE j.tile_id = o.tile_id AND j.fn = o.fn;
\o /tmp/perf_tile_firsts.sh
SELECT format('psql -X -q -At -U postgres -d perf -c "SELECT perf_tile_first(%s, ''%s'')"', tile_id, fn) FROM perf_tile_jobs WHERE cold ORDER BY tile_id, fn;
\o
\! sh /tmp/perf_tile_firsts.sh > /tmp/perf_tile_firsts.out 2>&1
INSERT INTO perf_out (line)
SELECT format('TILE %s %s: %s tiles | p95 %s ms | worst median %s ms, worst call %s ms | first call in a new session p95 %s ms | raw KB p95 %s, max %s | gzip KB p95 %s, max %s%s',
              grp, fn, count(*), round(percentile_cont(0.95) WITHIN GROUP (ORDER BY med)::numeric, 1), round(max(med)::numeric, 1),
              round(max(worst)::numeric, 1), coalesce(round(percentile_cont(0.95) WITHIN GROUP (ORDER BY first_ms)::numeric, 1)::text, '-'),
              round((percentile_cont(0.95) WITHIN GROUP (ORDER BY bytes) / 1024.0)::numeric, 1), round((max(bytes) / 1024.0)::numeric, 1),
              round((percentile_cont(0.95) WITHIN GROUP (ORDER BY gz) / 1024.0)::numeric, 1), round((max(gz) / 1024.0)::numeric, 1),
              CASE WHEN fn = 'tile_canon_regions' THEN ' | the canon here is the mirror, a 3,750-leaf stand-in for the canon''s 329 leaves: these sizes are not the canon''s tile, which the real-layer lane (run/wr-tiles.sql) judges' ELSE '' END)
  FROM (SELECT j.grp, o.fn, o.bytes, o.gz, o.first_ms, (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY m) FROM unnest(o.ms) m) AS med,
               (SELECT max(m) FROM unnest(o.ms) m) AS worst
          FROM perf_tile_out o JOIN perf_tile_jobs j ON j.tile_id = o.tile_id AND j.fn = o.fn) x
 GROUP BY grp, fn ORDER BY grp, fn;
-- the period map's borders: the tile of the release that speaks for a day of 1985 (a past release, or the one nearest)
SELECT bench('TILE a 1985 trip''s period map: tile_canon_regions of the release that speaks for the day',
             format('SELECT tile_canon_regions(%s, %s, %s, json_build_object(''day'', edtf_day(''1985'', true)))', j.z, j.x, j.y))
  FROM perf_tile_jobs j WHERE j.fn = 'tile_canon_regions' ORDER BY j.tile_id LIMIT 1;
-- the tile budget (concepts.md § 2.8.11, decided 2026-11-24): warm, a 12-call series in one session, the p95 of the
-- tiles' medians within 25 ms on the main page and 50 ms on a walk, and every call of the main page within 100 ms; each
-- tile within 160 KB raw (p95 and max) and 64 KB gzip. Compared as measured, the figure at x1.7 (targets.md § 4's box)
-- printed beside. The canon's bytes are not judged here: the fixture's canon is the mirror, a 3,750-leaf stand-in for the
-- canon's 329 leaves; the real-layer lane (run/wr-tiles.sql) judges them, and the cold rule (150 ms after a restart),
-- since a new session here is a warm server. Printed before the maps' budgets, and the lane stops past it at its end.
CREATE FUNCTION perf_tile_checks() RETURNS TABLE (line text, is_over boolean) LANGUAGE sql AS $f$
  WITH t AS (SELECT j.grp, o.fn, o.bytes, o.gz, (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY m) FROM unnest(o.ms) m) AS med,
                    (SELECT max(m) FROM unnest(o.ms) m) AS worst
               FROM perf_tile_out o JOIN perf_tile_jobs j ON j.tile_id = o.tile_id AND j.fn = o.fn),
  g AS (SELECT t.grp, t.fn, percentile_cont(0.95) WITHIN GROUP (ORDER BY t.med) AS p95, max(t.worst) AS worst,
               percentile_cont(0.95) WITHIN GROUP (ORDER BY t.bytes) / 1024.0 AS raw95, max(t.bytes) / 1024.0 AS rawmax, max(t.gz) / 1024.0 AS gzmax
          FROM t GROUP BY t.grp, t.fn),
  c AS (SELECT g.grp, g.fn, 1 AS o, 'warm p95' AS what, g.p95 AS v, CASE g.grp WHEN 'main' THEN 25 ELSE 50 END AS budget, true AS in_ms FROM g
        UNION ALL SELECT g.grp, g.fn, 2, 'every call', g.worst, 100, true FROM g WHERE g.grp = 'main'
        UNION ALL SELECT g.grp, g.fn, 3, 'raw KB p95', g.raw95, 160, false FROM g WHERE g.fn <> 'tile_canon_regions'
        UNION ALL SELECT g.grp, g.fn, 4, 'raw KB max', g.rawmax, 160, false FROM g WHERE g.fn <> 'tile_canon_regions'
        UNION ALL SELECT g.grp, g.fn, 5, 'gzip KB max', g.gzmax, 64, false FROM g WHERE g.fn <> 'tile_canon_regions')
  SELECT format('CHECK TILE %s %s %s: %s%s, %s its budget of %s %s', c.grp, c.fn, c.what, round(c.v::numeric, 1),
                CASE WHEN c.in_ms THEN format(' ms (x1.7: %s ms)', round(c.v::numeric * 1.7, 1)) ELSE ' KB' END,
                CASE WHEN c.v > c.budget THEN 'OVER' ELSE 'within' END, c.budget, CASE WHEN c.in_ms THEN 'ms' ELSE 'KB' END),
         c.v > c.budget
    FROM c ORDER BY c.grp, c.fn, c.o $f$;
SELECT perf_lines();
SELECT line FROM perf_tile_checks();
SELECT perf_budget(:'m_mirror', :mirror_budget_ms) UNION ALL SELECT perf_budget(:'fame_curator', :fame_budget_ms);
-- the maps' budgets and the mirror's, checked last so a line over its budget stops the lane after every line is printed
SELECT perf_within(l, b) FROM (VALUES (:'m3', 100), (:'m3a', 50), (:'m3b', 100), (:'m3c', 10), (:'m4', 400), (:'m5', 400), (:'m6', 300), (:'m7', 20),
                                      (:'m5b', 600), (:'m8', 600), (:'m3d', 200), (:'m3e', 100), (:'m3f', 200), (:'m3g', 100), (:'m4b', 400),
                                      (:'m9', 2000), (:'m9b', 10000), (:'m9c', 1000), (:'m9d', 30000),
                                      (:'m_mirror', :mirror_budget_ms), (:'r1r', 15), (:'fame_curator', :fame_budget_ms)) v(l, b)
 WHERE split_part(split_part(l, ' | ', 2), ' ', 1)::numeric > b;
DO $d$ BEGIN
  IF EXISTS (SELECT 1 FROM perf_tile_checks() WHERE is_over) THEN
    RAISE EXCEPTION 'CHECK TILE over the tile budget: %', (SELECT string_agg(line, '; ') FROM perf_tile_checks() WHERE is_over);
  END IF;
END $d$;
SELECT 'PERF DONE';
