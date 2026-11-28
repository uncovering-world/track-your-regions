-- model.sql § 15, settle(): the scope it settles, its work tables and the steps over places, their shapes, drawings
--   and views' asks, and wholes.

-- Settles places: their cached columns, their memberships, the wholes above them and what each counts, their
-- crowding, their regions and what lies within what, one step after another, each a function over the whole set:
-- settle_scope() (what is settled, locked, and its shown versions read once), settle_parts(),
-- settle_cached_columns(), settle_wholes(), settle_memberships(), settle_crowding(), place_places() and
-- settle_lies_within(); a step reads the work tables the steps before it filled, so none is called but by settle(),
-- and each runs as tyr_settle, closed to the application (§ 17). Grouped and linear in the places settled: every step
-- is one statement over the set, or a few. Its only caller is settle_at_commit() (and settle_now()); a reader never
-- calls it. Runs under READ COMMITTED: it reads what others committed, shares the placement lock, locks the places it
-- writes, then the crowded kinds they are in, in order (lock_space()): a commit that settles a neighbour waits for this
-- one, and its next statement reads what this one committed. The step that reads the ground (placement, which the
-- countries are read from) runs only for the places whose ground changed or that a region write marked (ground).
CREATE OR REPLACE FUNCTION settle(ids int[], ground int[] DEFAULT '{}') RETURNS void
LANGUAGE plpgsql SET plan_cache_mode = force_custom_plan AS $$
DECLARE
  s      int[];   -- the places settled: marked, folded into them or they into, every whole above, and every place
                  -- one of them is seen only inside (a component carries it into a kind: the memberships' step)
  d      int[];   -- s and every part below its wholes: whose shown part_of claims the wholes' counts read
  grounded int[]; -- the places of s whose ground is derived again
  edges  part_edge[]; -- the part_of edges kept (settle_edges), as whole_walk() and parts_span_m() read them
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'settle() reads what other transactions committed: run it under READ COMMITTED'
      USING ERRCODE = 'invalid_transaction_state';
  END IF;
  IF ids IS NULL OR cardinality(ids) = 0 THEN
    RETURN;
  END IF;
  -- its inputs' statistics followed the statements that wrote them (follow_statistics())
  SELECT sc.s, sc.d INTO s, d FROM settle_scope(ids) sc;
  edges := settle_parts(s, d);
  grounded := settle_cached_columns(s, edges, ground);
  PERFORM settle_wholes(s, edges);
  PERFORM settle_memberships(s);
  -- 4a. Each pair of two sources' accepted outlines of a place (outline_pairs()) that no opener has measured
  --    (outline_agreements) is marked due for the outline question with its two versions (questions_due, ADR-0146 d3,
  --    #2583), whichever write brought it: a run's version, a curator's acceptance of it or of its record. The opener
  --    measures it once, and asks a curator which is shown where the two disagree: the Nazca Lines' World Heritage
  --    protected area against OpenStreetMap's outline of the lines alone. A pair asked is a pair measured.
  INSERT INTO questions_due (ask, place_id, version_id, other_version_id)
  SELECT 'outline', p.place_id, p.version_id, p.other_version_id
    FROM outline_pairs(s) p
   WHERE NOT EXISTS (SELECT 1 FROM outline_agreements m WHERE m.version_id = p.version_id AND m.other_version_id = p.other_version_id)
  ON CONFLICT ON CONSTRAINT questions_due_once DO NOTHING;
  PERFORM settle_crowding(s);
  -- 6. Placement (place_places): the places whose ground moved, onto bricks, then in every release readers or a
  --    staged release read; and, for every whole settled, where its leaves are.
  PERFORM place_places(grounded, ARRAY(SELECT r.id FROM canon_releases r WHERE r.state <> 'withdrawn' ORDER BY r.id),
                       grounded, s);
  PERFORM settle_lies_within(s);
  -- 8. A folded venue's works are settled again (their venue now reads the survivor).
  PERFORM mark_works(ARRAY(SELECT DISTINCT wv.work_id FROM work_venues wv JOIN places p ON p.id = wv.place_id
                            WHERE p.id = ANY (s) AND p.merged_into_id IS NOT NULL));
END $$;

-- settle()'s work tables: settle_shown is of the view shown_claims, settle_edges of part_edge, settle_before of the
-- row type below; settle_work_tables() makes each, and each step that reads one states it to the checker by that type
-- (plpgsql_check_pragma(), § 0). A DO block, because CREATE TYPE has no IF NOT EXISTS.
DO $$ BEGIN
    IF to_regtype('settle_before_row') IS NULL THEN
        CREATE TYPE settle_before_row AS (place_id int, kind_id smallint, type text, location geometry, crowd text,
                                          own_admitted boolean);
    END IF;
END $$;

-- settle()'s first step: what is settled (s: the places marked, folded into them or they into, every whole above, and
-- every place one of them is seen only inside) and every part below their wholes (d), the placement lock shared, the
-- places locked in id order, then the crowded kinds they are in; and, into the work tables the later steps read
-- (settle_work_tables()), the shown versions of d and what crowding read before.
CREATE OR REPLACE FUNCTION settle_scope(ids int[], OUT s int[], OUT d int[])
LANGUAGE plpgsql AS $$
DECLARE
  k      smallint;
BEGIN
  WITH RECURSIVE up(id, depth) AS (
      SELECT x, 0 FROM unnest(ids) x
      UNION
      SELECT n.id, n.depth FROM up u CROSS JOIN LATERAL (
          SELECT p.merged_into_id, u.depth FROM places p WHERE p.id = u.id AND p.merged_into_id IS NOT NULL
          UNION ALL
          SELECT f.id, u.depth FROM places f WHERE f.merged_into_id = u.id
          UNION ALL
          -- each step reads the place's statements (claims_place), then their current versions (claim_versions_current).
          -- A within statement of the role only_inside is a step too: the component's relation and its whole's offer
          -- are inputs of the container's admission (settle_memberships())
          SELECT coalesce(w.merged_into_id, v.value_place_id), u.depth + 1
            FROM (SELECT c.id, c.field FROM claims c WHERE c.place_id = u.id AND c.field IN ('part_of', 'within')) c
           CROSS JOIN LATERAL (SELECT v.value_place_id FROM claim_versions v
                                WHERE v.claim_id = c.id AND v.retracted_at IS NULL
                                  AND (c.field = 'part_of' OR v.role = 'only_inside')) v
            JOIN places w ON w.id = v.value_place_id) n(id, depth)
       WHERE u.depth < whole_depth() + 2)
  SELECT array_agg(DISTINCT id ORDER BY id) INTO s FROM up WHERE id IS NOT NULL;
  -- before any place's row and any kind: a views' derivation in progress, which rewrites the holdings these places'
  -- pairs read without locking the places, commits first, and one that starts waits for this commit
  PERFORM pg_advisory_xact_lock_shared(lock_space('placement'));
  PERFORM 1 FROM places WHERE id = ANY (s) ORDER BY id FOR NO KEY UPDATE;
  FOR k IN
    SELECT DISTINCT x.kind_id FROM (
        SELECT m.kind_id FROM memberships m WHERE m.place_id = ANY (s)
        UNION SELECT so.kind_id FROM records r JOIN sources so ON so.id = r.source_id WHERE r.place_id = ANY (s)
        UNION SELECT c.kind_id FROM claims c WHERE c.place_id = ANY (s) AND c.kind_id IS NOT NULL) x
      JOIN kinds kk ON kk.id = x.kind_id AND kk.crowd_limit IS NOT NULL
     ORDER BY x.kind_id
  LOOP
    PERFORM pg_advisory_xact_lock(lock_space('kind_crowding'), k);
  END LOOP;
  -- after the locks: a part another commit added to one of these wholes is read
  WITH RECURSIVE down(id, depth) AS (
      SELECT x, 0 FROM unnest(s) x
      UNION
      SELECT x.place_id, dn.depth + 1
        FROM down dn
       CROSS JOIN LATERAL (SELECT dn.id UNION ALL SELECT f.id FROM places f WHERE f.merged_into_id = dn.id) t(id)
       -- the parts naming the place (claim_versions_part_of)
       CROSS JOIN LATERAL (
         SELECT c.place_id FROM claim_versions v JOIN claims c ON c.id = v.claim_id
          WHERE v.value_place_id = t.id AND v.field = 'part_of' AND v.retracted_at IS NULL) x
       -- a class has instances, not parts; its thousands of nuraghi are not read with it
       WHERE dn.depth < whole_depth() + 2 AND NOT EXISTS (SELECT 1 FROM places pc WHERE pc.id = t.id AND pc.is_class))
  SELECT array_agg(DISTINCT id) INTO d FROM down WHERE id IS NOT NULL;
  PERFORM settle_work_tables(s, d);
END $$;

-- settle_scope()'s last part: the shown versions of the places read (d), computed once by the rule (the view), and
-- what crowding and admission read before (s), into settle's own work tables (own_work_tables()), the ones more than
-- one step reads; made once a session, emptied here.
CREATE OR REPLACE FUNCTION settle_work_tables(s int[], d int[]) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  today  int := today_day();
BEGIN
  IF NOT own_work_tables('settle_shown', 'settle_edges', 'settle_before') THEN
    CREATE TEMP TABLE settle_shown ON COMMIT DELETE ROWS AS SELECT * FROM shown_claims WITH NO DATA;
    CREATE INDEX settle_shown_place_field ON settle_shown (place_id, field);
    CREATE TEMP TABLE settle_edges OF part_edge ON COMMIT DELETE ROWS;
    CREATE TEMP TABLE settle_before OF settle_before_row ON COMMIT DELETE ROWS;
  END IF;
  PERFORM plpgsql_check_pragma('table: settle_shown(LIKE shown_claims)', 'table: settle_edges(LIKE part_edge)',
                               'table: settle_before(LIKE settle_before_row)');
  DELETE FROM settle_shown; DELETE FROM settle_edges; DELETE FROM settle_before;
  INSERT INTO settle_shown SELECT * FROM shown_claims WHERE place_id = ANY (d);
  -- a score the fame step wrote in this transaction is a move, though its row holds the new score already; and
  -- whether the membership stood admitted on its own, so a refusal that takes it out is asked (settle_memberships())
  INSERT INTO settle_before (place_id, kind_id, type, location, crowd, own_admitted)
  SELECT p.id, m.kind_id, coalesce(m.type, ''), coalesce(p.location, p.proposed_location),
         concat_ws('|', m.state, m.offered_days @> today, m.type,
                   CASE WHEN f.scored_at = now() THEN 'rescored' ELSE f.fame::text END, m.crowding_pin, m.holds_works),
         m.state = 'admitted' AND m.admitted_through IS NULL AND m.admitted_through_work IS NULL
    FROM places p LEFT JOIN memberships m ON m.place_id = p.id
    LEFT JOIN membership_fame f ON f.place_id = m.place_id AND f.kind_id = m.kind_id
   WHERE p.id = ANY (s);
END $$;

-- settle()'s step 1, the parts (below): the edges it keeps, cut where a walk goes bad, returned as whole_walk() and
-- parts_span_m() read them.
CREATE OR REPLACE FUNCTION settle_parts(s int[], d int[]) RETURNS part_edge[]
LANGUAGE plpgsql AS $$
DECLARE
  cuts   int;
  rounds int := 0;
  edges  part_edge[];
BEGIN
  -- 1. Parts. The edges are part_edges()' (the shown component, member and copy part_of versions: a feature makes no
  --    whole; a cast group is a whole of its casts, ADR-0225 d24), read once the cuts listed for these parts are
  --    cleared, so each is judged again. Each round
  --    cuts, at once, the edge of every bad walk it finds: the newest edge of a cycle, the fifth step of a chain;
  --   101 cycles cost one round. The tenth round cuts every edge still on a bad walk, so the loop
  --    ends whatever the data. Each cut is listed for a curator (part_cycles, read by the queue): a data error never
  --    fails a writer's transaction.
  --    a part_of to a class object is no edge. "This place is one of them" (member) and "one can be seen
  --    here" (seen_here) are ADR-0218 d9's "met at", its two strengths: the khachkar has no parts and counts no leaf, and
  --    Noratus stays a place of its own (the maintainer, #2581, #2248: "one record, one tick, 'I saw one'").
  PERFORM plpgsql_check_pragma('table: settle_edges(LIKE part_edge)');
  DELETE FROM part_cycles WHERE part_id = ANY (d);
  -- read once into a variable: unnest() of the call would run the call again for the planner's estimate of its rows
  edges := part_edges(s);
  INSERT INTO settle_edges SELECT * FROM unnest(edges);
  LOOP
    rounds := rounds + 1;
    WITH RECURSIVE walk(top, node, depth, path, edges, cyc) AS (
        SELECT w, w, 0, ARRAY[w], ARRAY[]::int[], false FROM unnest(s) w
        UNION ALL
        SELECT walk.top, e.part, walk.depth + 1, walk.path || e.part, walk.edges || e.version_id, e.part = ANY (walk.path)
          FROM walk JOIN settle_edges e ON e.whole = walk.node
         WHERE NOT walk.cyc AND walk.depth < whole_depth() + 1),
    bad AS MATERIALIZED (SELECT walk.cyc, walk.path, walk.edges FROM walk WHERE walk.cyc OR walk.depth > whole_depth()),
    cut AS MATERIALIZED (
      SELECT DISTINCT ON (c.version_id) c.version_id, c.cyc, c.path FROM (
        SELECT CASE WHEN bad.cyc
                    THEN (SELECT max(y) FROM unnest(bad.edges[array_position(bad.path, bad.path[cardinality(bad.path)]) :]) y)
                    ELSE bad.edges[whole_depth() + 1] END AS version_id, bad.cyc, bad.path
          FROM bad WHERE rounds < 10
        UNION ALL
        SELECT y, bad.cyc, bad.path FROM bad CROSS JOIN LATERAL unnest(bad.edges) y WHERE rounds >= 10) c
       ORDER BY c.version_id),
    listed AS (
      INSERT INTO part_cycles (version_id, claim_id, part_id, whole_id, reason, path)
      SELECT e.version_id, e.claim_id, e.part, e.whole, CASE WHEN cut.cyc THEN 'cycle' ELSE 'depth' END, cut.path
        FROM cut JOIN settle_edges e ON e.version_id = cut.version_id
      ON CONFLICT (version_id) DO NOTHING)
    DELETE FROM settle_edges e USING cut WHERE e.version_id = cut.version_id;
    GET DIAGNOSTICS cuts = ROW_COUNT;
    EXIT WHEN cuts = 0;
  END LOOP;
  RETURN ARRAY(SELECT ROW(e.version_id, e.claim_id, e.source_id, e.part, e.whole, e.role, e.days)::part_edge FROM settle_edges e);
END $$;

-- settle()'s step 2, the cached columns (below); returns the places whose ground is derived again (grounded). What
-- each column holds is settle_place_columns()'s; step 2b, the views asks, is settle_views_asks().
CREATE OR REPLACE FUNCTION settle_cached_columns(s int[], edges part_edge[], ground int[]) RETURNS int[]
LANGUAGE plpgsql AS $$
DECLARE
  grounded int[];
BEGIN
  -- 2. The cached columns: each the shown value of today (else the latest one shown), a picture with its own credit,
  --    every name the place is known by for search, its shape, stated or by default_shape() (ADR-0218 d3),
  --    and no pin for a serial object, its standing and its closures in every kind, an arrival's proposed name and
  --    point for the queue, and the key of its ground: the places whose key moved are placed again (grounded).
  WITH x AS MATERIALIZED (SELECT * FROM settle_place_columns(s, edges)),
  upd AS (
    UPDATE places p SET
           name = x.name, other_names = x.other_names, search_text = x.search_text,
           description = x.description, description_source = x.dsrc, description_adapted = x.dadapted,
           subtitle = x.subtitle, picture_url = x.picture_url, picture_credit = x.picture_credit, wikipedia_url = x.wikipedia_url,
           location = x.location,
           located_at = CASE WHEN p.location IS DISTINCT FROM x.location THEN now() ELSE p.located_at END,
           outline = x.outline, line = x.line, extent_source = x.esrc, line_source = x.lsrc, is_class = x.is_class, has_parts = x.has_parts,
           shape = x.shape, stood_days = x.stood, closed_days = x.closed, proposed_name = x.proposed_name,
           proposed_location = x.proposed_location, ground_key = x.gkey
      FROM x
     WHERE p.id = x.id
       AND ((p.name, p.other_names, p.search_text, p.description, p.description_source, p.description_adapted, p.subtitle,
             p.picture_url, p.picture_credit, p.wikipedia_url, p.extent_source, p.line_source, p.is_class, p.has_parts, p.shape, p.stood_days,
             p.closed_days, p.proposed_name, p.ground_key)
            IS DISTINCT FROM
            (x.name, x.other_names, x.search_text, x.description, x.dsrc, x.dadapted, x.subtitle,
             x.picture_url, x.picture_credit, x.wikipedia_url, x.esrc, x.lsrc, x.is_class, x.has_parts, x.shape, x.stood,
             x.closed, x.proposed_name, x.gkey)
            OR p.location IS DISTINCT FROM x.location OR p.outline IS DISTINCT FROM x.outline
            OR p.line IS DISTINCT FROM x.line OR p.proposed_location IS DISTINCT FROM x.proposed_location)
    RETURNING p.id)
  SELECT coalesce(array_agg(x.id), '{}') INTO grounded FROM x JOIN places pp ON pp.id = x.id
   WHERE x.gkey IS DISTINCT FROM pp.ground_key OR x.id = ANY (ground);
  PERFORM settle_views_asks(s);
  RETURN grounded;
END $$;

-- What each cached column of the places settled holds (settle_cached_columns()): the values settle_pick() picks, the
-- names a search finds, the shape and pin (settle_place_shape()), the standing and closures, an arrival's proposed
-- name and point, and the key of the ground placement read.
CREATE OR REPLACE FUNCTION settle_place_columns(s int[], edges part_edge[])
RETURNS TABLE (id int, name text, other_names text[], search_text text, description text, dsrc smallint, dadapted boolean,
               subtitle text, picture_url text, picture_credit jsonb, wikipedia_url text, location geometry,
               outline geometry, line geometry, esrc smallint, lsrc smallint, is_class boolean, has_parts boolean,
               shape text, stood int4multirange, closed int4multirange, proposed_name text, proposed_location geometry,
               gkey text)
LANGUAGE plpgsql STABLE AS $$
#variable_conflict use_column
BEGIN
  PERFORM plpgsql_check_pragma('table: settle_shown(LIKE shown_claims)');
  RETURN QUERY
  SELECT b.id, n.value_text AS name, coalesce(nm.names, '{}') AS other_names,
         lower(immutable_unaccent(array_to_string(coalesce(nm.names, '{}'), ' '))) AS search_text,
         ds.value_text AS description, ds.source_id AS dsrc,
         coalesce(ds.curator AND ds.reason = 'adapted-from-unesco', false) AS dadapted,
         st.value_text AS subtitle, pc.value_text AS picture_url, pc.credit AS picture_credit, wp.value_text AS wikipedia_url,
         g.location, g.outline, g.line, g.esrc, g.lsrc, g.is_class, g.has_parts, g.shape,
         coalesce(sd.stood, '{(,)}') AS stood, coalesce(sd.closed, '{}') AS closed,
         ar.name AS proposed_name, ar.location AS proposed_location,
         -- the unread positions too: an arrival's proposed point and a source's proposed move are placed as
         -- fallback or scope, so a new one places the place again
         md5(concat_ws('|', g.shape, g.has_parts, pp.merged_into_id, gk.k, ST_AsEWKT(ar.location),
                       (SELECT string_agg(v.id::text, ',' ORDER BY v.id) FROM claims c JOIN claim_versions v ON v.claim_id = c.id
                         WHERE c.place_id = b.id AND c.field = 'location' AND v.status = 'proposed' AND v.retracted_at IS NULL))) AS gkey
    FROM unnest(s) b(id)
    JOIN places pp ON pp.id = b.id
    JOIN settle_place_shape(s, edges) g ON g.id = b.id
    LEFT JOIN settle_pick(s, 'name') n ON n.place_id = b.id
    LEFT JOIN settle_pick(s, 'description') ds ON ds.place_id = b.id
    LEFT JOIN settle_pick(s, 'subtitle') st ON st.place_id = b.id
    LEFT JOIN settle_pick(s, 'picture') pc ON pc.place_id = b.id
    LEFT JOIN settle_pick(s, 'wikipedia_url') wp ON wp.place_id = b.id
    LEFT JOIN LATERAL (
      SELECT range_agg(t.shown_days) FILTER (WHERE t.field = 'stood' AND t.kind_key = 0) AS stood,
             range_agg(t.shown_days) FILTER (WHERE t.field = 'closure' AND t.kind_key = 0) AS closed,
             string_agg(t.version_id || ':' || t.shown_days::text, ',' ORDER BY t.version_id)
               FILTER (WHERE t.field IN ('location', 'outline', 'line', 'stop', 'placed_in', 'held_in', 'hidden_in', 'country')) AS k
        FROM settle_shown t WHERE t.place_id = b.id) sd ON true
    LEFT JOIN LATERAL (SELECT sd.k) gk(k) ON true
    LEFT JOIN (SELECT ev.place_id, array_agg(DISTINCT ev.value_text ORDER BY ev.value_text) AS names FROM eligible_versions ev
                WHERE ev.place_id = ANY (s) AND ev.field IN ('name', 'alias') AND NOT ev.withdrawn GROUP BY ev.place_id) nm ON nm.place_id = b.id
    LEFT JOIN (
      SELECT r.place_id, max(v.value_text) FILTER (WHERE c.field = 'name') AS name,
             (array_agg(v.value_geom ORDER BY v.id) FILTER (WHERE c.field = 'location'))[1] AS location
        FROM records r JOIN claims c ON c.record_id = r.id AND c.field IN ('name', 'location')
        JOIN claim_versions v ON v.claim_id = c.id AND v.retracted_at IS NULL AND v.status = 'accepted' AND NOT v.withdrawn
       WHERE r.place_id = ANY (s) AND r.status = 'proposed'
       GROUP BY r.place_id) ar ON ar.place_id = b.id;
END $$;

-- A place's shape and pin (settle_place_columns()): its shape, stated or by default_shape() (ADR-0218 d3), and the
-- pin that shape keeps (d4), over its own drawings (settle_place_drawings()). One row per place of s.
CREATE OR REPLACE FUNCTION settle_place_shape(s int[], edges part_edge[])
RETURNS TABLE (id int, location geometry, outline geometry, line geometry, esrc smallint, lsrc smallint, is_class boolean,
               has_parts boolean, shape text)
LANGUAGE plpgsql STABLE AS $$
#variable_conflict use_column
DECLARE
  wholes int[];
BEGIN
  PERFORM plpgsql_check_pragma('table: settle_shown(LIKE shown_claims)', 'table: settle_edges(LIKE part_edge)');
  -- a place with no part below it spans nothing, so the span is measured for the wholes alone, and for none when the
  -- settle holds no whole (the measure is then not even planned)
  wholes := ARRAY(SELECT DISTINCT ed.whole FROM settle_edges ed WHERE ed.whole = ANY (s));
  RETURN QUERY
  WITH spans AS MATERIALIZED (SELECT sp.whole_id, sp.span_m FROM parts_span_m(wholes, edges) sp WHERE cardinality(wholes) > 0)
  SELECT dr.id, pin.g, ST_Multi(dr.outline), ST_Multi(dr.line), dr.esrc, dr.lsrc, cl.place_id IS NOT NULL, e.has_parts,
         sh.shape::text
    FROM settle_place_drawings(s) dr
    LEFT JOIN settle_pick(s, 'is_class') cl ON cl.place_id = dr.id
    LEFT JOIN settle_pick(s, 'shape') ss ON ss.place_id = dr.id
    CROSS JOIN LATERAL (
      SELECT EXISTS (SELECT 1 FROM settle_edges ed WHERE ed.whole = dr.id) AS has_parts,
             EXISTS (SELECT 1 FROM settle_edges ed JOIN sources eso ON eso.id = ed.source_id AND eso.role = 'components'
                      WHERE ed.whole = dr.id) AS listed_parts,
             (SELECT sp.span_m FROM spans sp WHERE sp.whole_id = dr.id) AS span,
             ARRAY(SELECT t.value_code FROM settle_shown t WHERE t.place_id = dr.id AND t.field = 'type') AS types,
             -- the kinds the place is held in, by its records' sources and its shown admissions, are all ones whose
             -- tick meets no ground: an event attended, a dish tasted (ADR-0218 d8, d9)
             coalesce((SELECT bool_and(kk.verb IN ('attended', 'tasted')) FROM kinds kk
                        WHERE kk.id IN (SELECT so.kind_id FROM records r JOIN sources so ON so.id = r.source_id WHERE r.place_id = dr.id
                                        UNION SELECT t.kind_key FROM settle_shown t
                                               WHERE t.place_id = dr.id AND t.field = 'admission' AND t.kind_key <> 0)), false) AS no_ground
      OFFSET 0) e   -- fenced: the shape expression names e's columns five times, and each would call again
    -- a class object is none (ADR-0218 d9). A curator's stated shape stands over every other rule (the
    -- maintainer's ruling of 2026-11-19: a curator sets any value of any field by hand): a whole whose parts source 10
    -- lists is a series, none, whatever a source states, until a curator states its shape (d3); a
    -- curator states a collection of its parts none (#1723, #1948: Hadrian's Wall and its forts), and a line or
    -- point any source gives it stays a drawing, never its shape or its pin. A shape a source states for a whole whose
    -- parts lie over 1 km apart, holding no line or outline of its own, is none
    CROSS JOIN LATERAL (SELECT coalesce(CASE WHEN cl.place_id IS NOT NULL THEN 'none' END,
                                        CASE WHEN ss.curator THEN ss.value_code END,
                                        CASE WHEN e.listed_parts THEN 'none' END,
                                        CASE WHEN NOT ss.curator AND ss.value_code <> 'none' AND e.has_parts AND dr.outline IS NULL
                                                  AND dr.line IS NULL AND e.span > whole_span_m() THEN 'none' END,
                                        ss.value_code,
                                        default_shape(e.has_parts, e.span, e.types, dr.line, dr.outline, dr.point IS NOT NULL, e.no_ground)) AS shape) sh0
    -- the shape follows the geometry present (ADR-0218 d4): a shape whose pin is not there is none (thieboudienne
    -- stated a point with no coordinate; a curator's such shape is asked, the queue's unpinned arm)
    CROSS JOIN LATERAL (SELECT place_pin(sh0.shape, dr.point, dr.outline, dr.line) AS g) pin
    CROSS JOIN LATERAL (SELECT CASE WHEN pin.g IS NULL THEN 'none' ELSE sh0.shape END AS shape) sh;
END $$;

-- A place's own drawings (settle_place_shape()): its stated point, and its outline and line where they are its own,
-- each credited to whoever drew it. One row per place of s.
CREATE OR REPLACE FUNCTION settle_place_drawings(s int[])
RETURNS TABLE (id int, point geometry, outline geometry, line geometry, esrc smallint, lsrc smallint)
LANGUAGE plpgsql STABLE AS $$
#variable_conflict use_column
BEGIN
  RETURN QUERY
  SELECT b.id, lo.value_geom, og.g, lg.g,
         -- credited to whoever drew it: a curator's correction of OpenStreetMap's outline names the version it
         -- answers, and the drawing is still OpenStreetMap's (ADR-0059 d3, #2471: Yellowstone's polygon)
         CASE WHEN og.g IS NOT NULL THEN coalesce((SELECT o.source_id FROM claim_versions av JOIN claims o ON o.id = av.claim_id
                                                   WHERE av.id = ol.answers_version_id), ol.source_id) END,
         CASE WHEN lg.g IS NOT NULL THEN coalesce((SELECT o.source_id FROM claim_versions av JOIN claims o ON o.id = av.claim_id
                                                   WHERE av.id = ln.answers_version_id), ln.source_id) END
    FROM unnest(s) b(id)
    LEFT JOIN settle_pick(s, 'location') lo ON lo.place_id = b.id
    LEFT JOIN settle_pick(s, 'outline') ol ON ol.place_id = b.id
    LEFT JOIN settle_pick(s, 'line') ln ON ln.place_id = b.id
    -- an outline or a line is the place's own ground only where it reaches the place's stated point, or the place
    -- states none, or a curator drew it (the Pergamon Altar's Bergama outline is not its ground)
    LEFT JOIN LATERAL (SELECT ol.value_geom AS g WHERE ol.value_geom IS NOT NULL
                         AND (ol.curator OR lo.value_geom IS NULL OR outline_reaches_place(ol.value_geom, lo.value_geom))) og ON true
    LEFT JOIN LATERAL (SELECT ln.value_geom AS g WHERE ln.value_geom IS NOT NULL
                         AND (ln.curator OR lo.value_geom IS NULL OR line_reaches_place(ln.value_geom, lo.value_geom))) lg ON true;
END $$;

-- The value of a field of each place settled that the cache shows (settle_cached_columns()): its shown version of
-- today, else the latest one shown; of two, the newer version.
CREATE OR REPLACE FUNCTION settle_pick(s int[], want text)
RETURNS TABLE (place_id int, value_text text, value_code varchar, value_num numeric, value_geom geometry, credit jsonb,
               source_id smallint, curator boolean, reason varchar, answers_version_id int)
LANGUAGE plpgsql STABLE AS $$
#variable_conflict use_column
DECLARE
  today  int := today_day();
BEGIN
  PERFORM plpgsql_check_pragma('table: settle_shown(LIKE shown_claims)');
  RETURN QUERY
  SELECT DISTINCT ON (t.place_id) t.place_id, t.value_text, t.value_code, t.value_num, t.value_geom, t.credit, t.source_id,
         t.curator, t.reason, t.answers_version_id
    FROM settle_shown t
   WHERE t.place_id = ANY (s) AND t.kind_key = 0 AND t.field = want
   ORDER BY t.place_id, (t.shown_days @> today) DESC, upper(t.shown_days) DESC NULLS FIRST, t.version_id DESC;
END $$;

-- settle_cached_columns()'s step 2b, the queue's views asks (below).
CREATE OR REPLACE FUNCTION settle_views_asks(s int[]) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  -- 2b. The queue's views asks of these places (views_asks): two readings of a place's name (in one language),
  --     subtitle, picture or Wikipedia article that differ on a day, read under different ids (UNESCO's "Pilgrimage
  --     Church of Wies" beside Places of worship's "Wieskirche"; two items a merge left on one place; ADR-0085 d2: two
  --     readings of one item are one, and the newer shows), until a curator states the field or ranks one of them. A
  --     source that sends something newer than that answer is asked again (ADR-0085 d3: UNESCO's 2023 Kyiv beside a
  --     curator's earlier choice). The newer version of a pair is the one asked; only the rows that changed are written
  WITH ev AS MATERIALIZED (
    SELECT e.version_id, e.claim_id, e.record_id, e.source_id, e.place_id, e.kind_id, e.kind_key, e.field, e.lang, e.valid,
           e.value_text, e.identifier_id, e.curator, e.withdrawn, e.asserted_at
      FROM eligible_versions e WHERE e.place_id = ANY (s) AND e.field IN ('name', 'subtitle', 'picture', 'wikipedia_url')),
  -- a curator's latest statement of each field: one stated since both readings answers the pair
  said AS (
    SELECT a.place_id, a.kind_key, a.field, max(a.asserted_at) AS at FROM ev a WHERE a.curator GROUP BY a.place_id, a.kind_key, a.field),
  want AS MATERIALIZED (
    SELECT x.version_id, x.place_id, x.claim_id, x.record_id, x.source_id, x.kind_id, x.field, x.asserted_at
      FROM ev x LEFT JOIN said a ON a.place_id = x.place_id AND a.kind_key = x.kind_key AND a.field = x.field
     WHERE NOT x.curator AND NOT x.withdrawn
       AND EXISTS (SELECT 1 FROM ev y
                    WHERE y.place_id = x.place_id AND y.kind_key = x.kind_key AND y.field = x.field AND NOT y.curator AND NOT y.withdrawn
                      AND y.version_id < x.version_id AND y.identifier_id <> x.identifier_id AND y.valid && x.valid
                      AND (x.lang IS NULL OR y.lang IS NULL OR x.lang = y.lang) AND y.value_text IS DISTINCT FROM x.value_text
                      AND coalesce(a.at < greatest(x.asserted_at, y.asserted_at), true)
                      AND NOT EXISTS (SELECT 1 FROM claims k WHERE k.id IN (x.claim_id, y.claim_id) AND k.rank = 'preferred'
                                         AND k.ranked_at >= greatest(x.asserted_at, y.asserted_at)))),
  gone AS (
    DELETE FROM views_asks va WHERE va.place_id = ANY (s) AND NOT EXISTS (SELECT 1 FROM want w WHERE w.version_id = va.version_id))
  INSERT INTO views_asks (version_id, place_id, claim_id, record_id, source_id, kind_id, field, asked_at)
  SELECT w.version_id, w.place_id, w.claim_id, w.record_id, w.source_id, w.kind_id, w.field, w.asserted_at FROM want w
   WHERE NOT EXISTS (SELECT 1 FROM views_asks va WHERE va.version_id = w.version_id AND va.place_id = w.place_id)
  ON CONFLICT (version_id) DO UPDATE SET place_id = EXCLUDED.place_id;
END $$;

-- settle()'s step 3, what a whole counts (below), with the box a reader frames a place by and the registry's roles.
CREATE OR REPLACE FUNCTION settle_wholes(s int[], edges part_edge[]) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  -- 3. What a whole counts ("k of N"): its leaves through its serial parts, a part with a shape of its own counted as
  --    one (ADR-0218 d2), with the days each counted (its standing on the way down every part_of period).
  --    No country is stored: a place's countries are read per point of view from its leaves (place_countries(), § 13).
  DELETE FROM whole_leaves WHERE whole_id = ANY (s);
  INSERT INTO whole_leaves (whole_id, leaf_id, depth, leaf_days) SELECT * FROM whole_walk(s, edges);

  --    The box a reader frames a place by and the zoom from which its shape reads (ADR-0218 d5, d11):
  -- its own outline or line, else the leaves a whole counts (Seville's cathedral, Alcázar and Archivo de
  --    Indias, framed together when the site is found from search); none for a place that is a point.
  UPDATE places p SET focus_bbox = f.ext, shape_min_zoom = bbox_min_zoom(f.ext)
    FROM (SELECT b.id, CASE WHEN g.g IS NOT NULL THEN ARRAY[gf.west, gf.south, gf.east, gf.north] END AS ext
            FROM unnest(s) b(id) JOIN places pb ON pb.id = b.id
           CROSS JOIN LATERAL (
             SELECT coalesce(pb.outline::geometry, pb.line::geometry,
                             (SELECT ST_Collect(coalesce(lp.outline::geometry, lp.line::geometry, lp.location::geometry))
                                FROM whole_leaves wl JOIN places lp ON lp.id = wl.leaf_id WHERE wl.whole_id = b.id)) AS g) g
           CROSS JOIN LATERAL geometry_focus(g.g) gf) f
   WHERE p.id = f.id AND (p.focus_bbox IS DISTINCT FROM f.ext OR p.shape_min_zoom IS DISTINCT FROM bbox_min_zoom(f.ext));

  --    The registry follows a place becoming a whole (ADR-0203 d1, d2, narrowed by ADR-0218 d13): a serial object (parts,
  --    shape none) holds its Wikidata items as referring, so a run's lookup never follows one to it, except an item a
  --    work also identifies by, because then the object is that work (place_work_ties: The Thinker's cast group is The
  --    Thinker); a place that is none identifies by them again (a curator states the Canal du Midi a line). The records
  --    hanging on an id turn with it (their key's copy of the role, ADR-0218 d14: Places of worship's record of the
  --    Khajuraho temples stays on the site, which refers to their item, and the next run of Archaeology reading that item
  --    finds no place by it); a curator's word stands, and so does an id another place identifies by.
  UPDATE identifiers i SET role = CASE WHEN i.role = 'identifies' THEN 'refers' ELSE 'identifies' END
    FROM places p
   WHERE p.id = ANY (s) AND i.place_id = p.id AND i.scheme = 'wikidata' AND i.decided_at IS NULL AND i.role <> 'removed'
     AND (i.role = 'identifies') = (p.is_serial
                                    AND NOT EXISTS (SELECT 1 FROM identifiers w WHERE w.scheme = i.scheme AND w.value = i.value
                                                       AND w.role = 'identifies' AND w.work_id IS NOT NULL))
     AND (i.role = 'identifies'
          OR NOT EXISTS (SELECT 1 FROM identifiers o WHERE o.scheme = i.scheme AND o.value = i.value
                            AND o.role = 'identifies' AND o.place_id IS NOT NULL));
END $$;
