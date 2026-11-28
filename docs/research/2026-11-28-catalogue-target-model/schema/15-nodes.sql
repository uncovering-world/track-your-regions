-- model.sql § 15, a map's nodes: the subjects a node holds and the dates of a node, settled.

-- settle_nodes()'s work table's row type (plpgsql_check_pragma(), § 0). A DO block, because CREATE TYPE has no
-- IF NOT EXISTS.
DO $$ BEGIN
    IF to_regtype('settle_node_pairs_row') IS NULL THEN
        CREATE TYPE settle_node_pairs_row AS (node_id int, place_id int, work_id int, basis text, by_curator boolean);
    END IF;
    IF to_regtype('settle_lists_due_row') IS NULL THEN
        CREATE TYPE settle_lists_due_row AS (place_id int, work_id int);
    END IF;
END $$;

-- Writes the pairs of a scope, the only writer of node_subjects (as tyr_settle, § 17's definer list): the places and
-- works settled, with the works a map's place feed places at a settled place, since that place's ground is the date
-- rule's input, in every map; or every subject of the maps given. A pair is
--   value: a shown classification statement, of a property a map's feed reads for the subject on some day
--          (feed_read_kinds(): a subject destroyed keeps its pairs, and the readers read them by date), that
--          lands on a node: the node a person's word names (read through a merge in eligible_versions, once); the
--          map's answer for the item for a scale whose regions hold the subject (a place by its ground, a work by the
--          place one of the map's place feeds names), which stands in for the next two: Neolithic (Q36422) at Göbekli
--          Tepe is the Near East's Neolithic, at Skara Brae Britain's; else the map's answer for every scale; else the
--          node whose item it is (Djenne's P149 Q489021: Sudano-Sahelian architecture; Neolithic at a site no regional
--          timeline holds). A source's and a curator's statement are one field; the pair keeps whether a curator's is
--          among those that put it there;
--   item:  the subject's own item under an own_item feed, landing the same way (a class object whose item is the
--          humpback whale's sits at the humpback whale);
--   date:  a subject at a scale, by a value or by its ground lying in the scale's regions (a work's: the place one of
--          the map's place feeds names; a place's own, on a map of the year, where a feed of the map reads it), and
--          placed by nothing below the scale, is placed at the deepest periods its time on the map's axis falls in,
--          descending through the periods that are scales themselves. On a map of years that is a work's year of
--          making (#914: the Warka Vase, found at Uruk and made about -3100, in the Uruk period; the Mona Lisa, of the
--          Italian Renaissance and begun in 1503, in the High Renaissance); a place is never dated in years, since it
--          stands across periods (the Pantheon of 125 is a Roman temple, a church since 609 and a tomb of kings). On a
--          map of the year it is a place's days, the windows of its shown seasons that are not closed (ADR-0217 d9:
--          Cologne's street carnival, held between 29 January and 10 March as Easter falls, in the window of carnival
--          time) and the days of its shown occurrence statements, each read as a window of the year (its Rose Monday
--          procession of 8 February 2027 there too); a work holds no season. A year or a day on a boundary is in both periods. Nothing fills the periods
--          between two a subject's values name (the Grand Canyon's Cambrian and Devonian, never its missing Ordovician
--          and Silurian).
-- A curator's "no value" hides the value it names, as in every union field; a curator's more specific value places the
-- subject below its scale, so the date rule then places nothing (the Mona Lisa's High Renaissance). The value and item
-- pairs are node_stated_pairs(), the date pairs settle_node_dates(), over the times subject_times() reads.
CREATE OR REPLACE FUNCTION settle_nodes(p_places int[], p_works int[], p_maps smallint[] DEFAULT NULL) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  ws int[] := p_works;
BEGIN
  IF p_maps IS NULL THEN
    ws := ARRAY(SELECT unnest(coalesce(p_works, '{}'))
                UNION
                SELECT e.work_id FROM eligible_versions e
                 WHERE e.value_place_id = ANY (p_places) AND e.work_id IS NOT NULL
                   AND e.field IN (SELECT f.feed FROM map_feeds f WHERE f.feed !~ '^P' AND f.feed <> 'own_item')
                -- a work is read where it is offered (feed_read_kinds()), so its venue's offer moves it: the Louvre
                -- admitted, the Mona Lisa is read
                UNION
                SELECT wv.work_id FROM work_venues wv WHERE wv.place_id = ANY (p_places));
    IF coalesce(cardinality(p_places), 0) + cardinality(ws) = 0 THEN
      RETURN;
    END IF;
  END IF;
  -- its own work table (own_work_tables(), as settle()'s)
  IF NOT own_work_tables('settle_node_pairs') THEN
    CREATE TEMP TABLE settle_node_pairs (LIKE settle_node_pairs_row) ON COMMIT DELETE ROWS;
  END IF;
  PERFORM plpgsql_check_pragma('table: settle_node_pairs(LIKE settle_node_pairs_row)');
  DELETE FROM settle_node_pairs;
  INSERT INTO settle_node_pairs (node_id, place_id, work_id, basis, by_curator)
  SELECT st.node_id, st.place_id, st.work_id, st.basis, st.by_curator FROM node_stated_pairs(p_places, ws, p_maps) st;
  PERFORM settle_node_dates(p_places, ws, p_maps);
  DELETE FROM node_subjects ns
   WHERE CASE WHEN p_maps IS NOT NULL THEN ns.node_id IN (SELECT n.id FROM map_nodes n WHERE n.map_id = ANY (p_maps))
              ELSE ns.place_id = ANY (p_places) OR ns.work_id = ANY (ws) END
     AND NOT EXISTS (SELECT 1 FROM settle_node_pairs x
                      WHERE x.node_id = ns.node_id AND x.basis = ns.basis AND x.by_curator = ns.by_curator
                        AND x.place_id IS NOT DISTINCT FROM ns.place_id AND x.work_id IS NOT DISTINCT FROM ns.work_id);
  -- a pair that stands as it stood keeps its row (only a changed curator mark is written), so a settle of a whole map
  -- leaves its readers no dead rows to step over
  INSERT INTO node_subjects (node_id, place_id, work_id, basis, by_curator)
  SELECT x.node_id, x.place_id, x.work_id, x.basis, x.by_curator FROM settle_node_pairs x
  ON CONFLICT (node_id, place_id, work_id, basis) DO UPDATE SET by_curator = EXCLUDED.by_curator
   WHERE node_subjects.by_curator <> EXCLUDED.by_curator;
  -- what the nodes list and compose of the subjects settled, named for the one write after the commit's loop
  -- (settle_lists_due, settle_at_commit()); a map's whole is its mark's
  IF p_maps IS NULL THEN
    PERFORM plpgsql_check_pragma('table: settle_lists_due(LIKE settle_lists_due_row)');
    INSERT INTO settle_lists_due (place_id, work_id)
    SELECT x, NULL FROM unnest(p_places) x UNION ALL SELECT NULL, x FROM unnest(ws) x;
  END IF;
END $$;

-- A subject's time on a map's axis, for settle_nodes()'s date rule over a scope (the places p_places and the works
-- ws, or every subject of the maps p_maps): a work's year of making, the start of its shown standing (the Mona Lisa's
-- 1503), never a place's, whose standing (Uruk's -3199) is no period; a place's days of the year, the windows of
-- its shown seasons that are not closed (when it is held or open, every year) and the days of its shown occurrence
-- statements (when it was or will be held in a year), each read as a window of the year, one of a year or more as
-- the whole year.
CREATE OR REPLACE FUNCTION subject_times(p_places int[], ws int[], p_maps smallint[])
RETURNS TABLE (place_id int, work_id int, years int8multirange, days int4multirange)
LANGUAGE sql STABLE AS $$
  SELECT NULL::int AS place_id, s.work_id, range_agg(edtf_years(s.valid_from, s.valid_from)) AS years,
         NULL::int4multirange AS days
    FROM shown_claims s
   WHERE s.field = 'stood' AND s.work_id IS NOT NULL AND s.kind_key = 0 AND s.valid_from <> ''
     AND (p_maps IS NOT NULL OR s.work_id = ANY (ws))
   GROUP BY s.work_id
  UNION ALL
  SELECT d.place_id, NULL, NULL, range_agg(d.days)
    FROM (SELECT s.place_id, season_days(s.value_code) AS days
            FROM shown_claims s
           WHERE s.field = 'season' AND s.place_id IS NOT NULL AND s.work_id IS NULL AND s.value_code !~ '^closed:'
             AND s.shown_days @> (SELECT today_day()) AND (p_maps IS NOT NULL OR s.place_id = ANY (p_places))
          UNION ALL
          SELECT s.place_id, CASE WHEN upper(o) - lower(o) >= 365 THEN int4multirange(int4range(1, 366, '[]'))
                                  ELSE season_days(to_char(DATE '1970-01-01' + lower(o), 'MM-DD') || '/'
                                                   || to_char(DATE '1970-01-01' + upper(o) - 1, 'MM-DD')) END
            FROM shown_claims s CROSS JOIN LATERAL unnest(s.shown_days) o
           WHERE s.field = 'occurrence' AND s.place_id IS NOT NULL AND s.work_id IS NULL
             AND NOT lower_inf(o) AND NOT upper_inf(o) AND (p_maps IS NOT NULL OR s.place_id = ANY (p_places))) d
   GROUP BY d.place_id
$$;
-- settle_nodes()'s value and item pairs of a scope (the places p_places and the works ws, or every subject of the
-- maps p_maps): each shown classification statement a map's feed reads, and each own item, landed on its node, with
-- whether a curator's statement is among those that put it there.
CREATE OR REPLACE FUNCTION node_stated_pairs(p_places int[], ws int[], p_maps smallint[])
RETURNS TABLE (node_id int, place_id int, work_id int, basis text, by_curator boolean)
LANGUAGE sql STABLE AS $$
  WITH
  live AS (SELECT n.id, n.map_id, n.item FROM map_nodes n
            WHERE n.merged_into_id IS NULL AND (p_maps IS NULL OR n.map_id = ANY (p_maps))),
  said AS MATERIALIZED (
    SELECT s.place_id, s.work_id, s.role::text AS feed, s.value_item::text AS value_item, s.value_node_id, s.curator, 'value'::text AS basis
      FROM shown_claims s
     WHERE s.field = 'classified_as' AND s.shown_days @> (SELECT today_day())
       AND (p_maps IS NOT NULL OR s.place_id = ANY (p_places) OR s.work_id = ANY (ws))
    UNION ALL
    SELECT o.place_id, o.work_id, 'own_item', o.item, NULL, false, 'item'
      FROM own_items o
     WHERE p_maps IS NOT NULL OR o.place_id = ANY (p_places) OR o.work_id = ANY (ws)),
  fed AS (SELECT s.*, f.map_id FROM said s JOIN map_feeds f ON f.feed = s.feed AND (p_maps IS NULL OR f.map_id = ANY (p_maps))
           WHERE EXISTS (SELECT 1 FROM feed_read_kinds(f.map_id, f.feed, s.place_id, s.work_id, '(,)'))),
  -- an answer for a scale whose regions hold the subject (a refusal there lands it nowhere); a value it answers
  -- reads no answer for every scale and no node of its item
  answered AS MATERIALIZED (
    SELECT fd.place_id, fd.work_id, fd.map_id, fd.feed, fd.value_item, fd.basis, fd.curator, mv.node_id, mv.scale_id
      FROM fed fd JOIN map_values mv ON mv.map_id = fd.map_id AND mv.feed = fd.feed AND mv.item = fd.value_item
                                    AND mv.scale_id IS NOT NULL),
  -- the place that bounds each subject at a scale (the place itself, or the work's under a place feed), and those of
  -- them that lie in the scale's regions, asked once a scale (grounds_within())
  bp AS MATERIALIZED (
    SELECT DISTINCT an.scale_id, wp.place_id AS where_id
      FROM answered an CROSS JOIN LATERAL (SELECT an.place_id WHERE an.place_id IS NOT NULL
                                           UNION SELECT f.place_id FROM work_feed_places(an.map_id, an.work_id) f) wp),
  bin AS MATERIALIZED (
    SELECT b.scale_id, b.wheres[g.w] AS where_id
      FROM (SELECT bp.scale_id, array_agg(bp.where_id) AS wheres, ARRAY(SELECT nk.region_key_id FROM node_region_keys(bp.scale_id) nk) AS keys
              FROM bp GROUP BY bp.scale_id) b
     CROSS JOIN LATERAL grounds_within(b.wheres, NULL, NULL, NULL, b.keys) g),
  scaled AS MATERIALIZED (
    SELECT an.place_id, an.work_id, an.map_id, an.feed, an.value_item, an.basis, an.curator, an.node_id
      FROM answered an
     WHERE an.place_id IN (SELECT bin.where_id FROM bin WHERE bin.scale_id = an.scale_id)
        OR EXISTS (SELECT 1 FROM work_feed_places(an.map_id, an.work_id) wp
                    WHERE wp.place_id IN (SELECT bin.where_id FROM bin WHERE bin.scale_id = an.scale_id))),
  unscaled AS (
    SELECT fd.* FROM fed fd
     WHERE NOT EXISTS (SELECT 1 FROM scaled sc
                        WHERE sc.map_id = fd.map_id AND sc.feed = fd.feed AND sc.value_item = fd.value_item
                          AND coalesce(sc.place_id, 0) = coalesce(fd.place_id, 0) AND coalesce(sc.work_id, 0) = coalesce(fd.work_id, 0))),
  landed AS (
    SELECT n.id AS node_id, fd.place_id, fd.work_id, fd.basis, fd.curator
      FROM fed fd JOIN live n ON n.id = fd.value_node_id AND n.map_id = fd.map_id
    UNION ALL
    SELECT n.id, sc.place_id, sc.work_id, sc.basis, sc.curator FROM scaled sc JOIN live n ON n.id = sc.node_id
    UNION ALL
    SELECT n.id, fd.place_id, fd.work_id, fd.basis, fd.curator
      FROM unscaled fd JOIN map_values mv ON mv.map_id = fd.map_id AND mv.feed = fd.feed AND mv.item = fd.value_item
                                         AND mv.scale_id IS NULL
      JOIN live n ON n.id = mv.node_id
    UNION ALL
    SELECT n.id, fd.place_id, fd.work_id, fd.basis, fd.curator
      FROM unscaled fd JOIN live n ON n.map_id = fd.map_id AND n.item = fd.value_item)
  SELECT l.node_id, l.place_id, l.work_id, l.basis, bool_or(l.curator) AS by_curator
    FROM landed l GROUP BY 1, 2, 3, 4
$$;

-- settle_nodes()'s date pairs of a scope (the places p_places and the works ws, or every subject of the maps p_maps):
-- each subject at a scale and placed by none of its pairs below it (settle_node_pairs, which holds the value and item
-- pairs here) placed at the deepest periods its time (subject_times()) falls in, descending through the scales.
CREATE OR REPLACE FUNCTION settle_node_dates(p_places int[], ws int[], p_maps smallint[]) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM plpgsql_check_pragma('table: settle_node_pairs(LIKE settle_node_pairs_row)');
  INSERT INTO settle_node_pairs (node_id, place_id, work_id, basis, by_curator)
    WITH RECURSIVE
    live AS (SELECT n.id, n.map_id, n.item, n.is_scale, n.years, n.axis, season_days(n.season) AS days FROM map_nodes n
              WHERE n.merged_into_id IS NULL AND (p_maps IS NULL OR n.map_id = ANY (p_maps))),
    tree AS (SELECT t.node_id, t.parent_id FROM map_tree t WHERE p_maps IS NULL OR t.map_id = ANY (p_maps)),
    stated AS (SELECT x.node_id, x.place_id, x.work_id FROM settle_node_pairs x),
    up AS (SELECT l.id AS node_id, l.id AS anc_id, 0 AS depth FROM live l
           UNION ALL
           SELECT up.node_id, t.parent_id, up.depth + 1 FROM up JOIN tree t ON t.node_id = up.anc_id
            WHERE up.depth < map_depth_max()),
    made AS (SELECT t.place_id, t.work_id, t.years, t.days FROM subject_times(p_places, ws, p_maps) t),
    -- a subject at a scale by its ground: the place that bounds it (a work's under a place feed, or the place itself on
    -- a map of the year where a feed of the map reads it), lying in the scale's regions, asked once a scale
    -- (grounds_within())
    bounds AS MATERIALIZED (
      SELECT NULL::int AS place_id, m.work_id, k.id AS scale_id, wp.place_id AS where_id FROM made m JOIN live k ON k.is_scale
       CROSS JOIN LATERAL work_feed_places(k.map_id, m.work_id) wp
       WHERE m.work_id IS NOT NULL
      UNION
      SELECT m.place_id, NULL, k.id, m.place_id FROM made m CROSS JOIN live k
       WHERE k.is_scale AND k.axis = 'day_of_year' AND m.place_id IS NOT NULL
         AND EXISTS (SELECT 1 FROM feed_read_kinds(k.map_id, NULL, m.place_id, NULL, '(,)'))),
    bin AS MATERIALIZED (
      SELECT b.scale_id, b.wheres[g.w] AS where_id
        FROM (SELECT x.scale_id, array_agg(DISTINCT x.where_id) AS wheres, ARRAY(SELECT nk.region_key_id FROM node_region_keys(x.scale_id) nk) AS keys
                FROM bounds x GROUP BY x.scale_id) b
       CROSS JOIN LATERAL grounds_within(b.wheres, NULL, NULL, NULL, b.keys) g),
    at_scale AS (
      SELECT st.place_id, st.work_id, st.node_id AS scale_id FROM stated st JOIN live k ON k.id = st.node_id WHERE k.is_scale
      UNION
      SELECT x.place_id, x.work_id, x.scale_id FROM bounds x JOIN bin ON bin.scale_id = x.scale_id AND bin.where_id = x.where_id),
    open_scale AS (
      SELECT a.place_id, a.work_id, a.scale_id FROM at_scale a
       WHERE NOT EXISTS (SELECT 1 FROM stated st JOIN up ON up.node_id = st.node_id AND up.anc_id = a.scale_id AND up.depth > 0
                          WHERE (coalesce(st.place_id, 0), coalesce(st.work_id, 0)) = (coalesce(a.place_id, 0), coalesce(a.work_id, 0)))),
    epoch AS (
      SELECT o.place_id, o.work_id, c.id AS node_id, c.is_scale, 1 AS depth FROM open_scale o
        JOIN made m ON (coalesce(m.place_id, 0), coalesce(m.work_id, 0)) = (coalesce(o.place_id, 0), coalesce(o.work_id, 0))
        JOIN tree t ON t.parent_id = o.scale_id JOIN live c ON c.id = t.node_id
       WHERE c.years && m.years OR c.days && m.days
      UNION ALL
      SELECT e.place_id, e.work_id, c.id, c.is_scale, e.depth + 1 FROM epoch e
        JOIN made m ON (coalesce(m.place_id, 0), coalesce(m.work_id, 0)) = (coalesce(e.place_id, 0), coalesce(e.work_id, 0))
        JOIN tree t ON t.parent_id = e.node_id JOIN live c ON c.id = t.node_id
       WHERE e.is_scale AND e.depth < map_depth_max() AND (c.years && m.years OR c.days && m.days)),
    dated AS (
      SELECT DISTINCT e.node_id, e.place_id, e.work_id, 'date'::text AS basis, false AS by_curator FROM epoch e
       WHERE NOT (e.is_scale AND EXISTS (SELECT 1 FROM tree t JOIN live c ON c.id = t.node_id
                                           JOIN made m ON (coalesce(m.place_id, 0), coalesce(m.work_id, 0))
                                                          = (coalesce(e.place_id, 0), coalesce(e.work_id, 0))
                                          WHERE t.parent_id = e.node_id AND (c.years && m.years OR c.days && m.days))))
    SELECT dt.node_id, dt.place_id, dt.work_id, dt.basis, dt.by_curator FROM dated dt;
END $$;

-- The lists that hold the subjects given or may hold them (settle_node_lists()): every node a node pairing one counts
-- under (node_reach()'s walk, upward, by the edges of every kind that counts), and those whose stored rows held one.
CREATE OR REPLACE FUNCTION lists_holding(ps int[], ws int[]) RETURNS int[]
LANGUAGE sql STABLE AS $$
  SELECT ARRAY(WITH RECURSIVE r (id) AS (
                 SELECT ns.node_id FROM node_subjects ns WHERE ns.place_id = ANY (ps) OR ns.work_id = ANY (ws)
                 UNION
                 SELECT e.target_id FROM r JOIN map_edges e ON e.node_id = r.id
                   JOIN map_terms t ON t.map_id = e.map_id AND t.vocab = 'link' AND t.term = e.kind AND t.counts)
               SELECT r.id FROM r
               UNION
               SELECT l.list_id FROM node_listings l WHERE l.place_id = ANY (ps) OR l.work_id = ANY (ws))
$$;

-- The nodes whose compositions the subjects given reach (settle_node_lists()): every node an entry of which names one
-- (representative_subjects()'s reading, through a merge and an item) or a stored composition of which holds one, and
-- every node above it up to its tree's top. A node off them composes nothing they change: no entry of it or of a node
-- under it names one, so its stored rows stand and its parent reads them.
CREATE OR REPLACE FUNCTION nodes_composing(ps int[], ws int[]) RETURNS int[]
LANGUAGE sql STABLE AS $$
  SELECT ARRAY(WITH RECURSIVE up (id) AS (
                 SELECT r.node_id FROM map_representatives r
                  WHERE r.place_id IN (SELECT p.id FROM places p WHERE p.id = ANY (ps) OR p.merged_into_id = ANY (ps))
                     OR r.work_id IN (SELECT w.id FROM works w WHERE w.id = ANY (ws) OR w.merged_into_id = ANY (ws))
                     OR r.item IN (SELECT o.item FROM own_items o JOIN places p ON p.id = o.place_id WHERE p.id = ANY (ps) OR p.merged_into_id = ANY (ps)
                                   UNION
                                   SELECT o.item FROM own_items o JOIN works w ON w.id = o.work_id WHERE w.id = ANY (ws) OR w.merged_into_id = ANY (ws))
                 UNION
                 SELECT c.node_id FROM node_compositions c WHERE c.place_id = ANY (ps) OR c.work_id = ANY (ws)
                 UNION
                 SELECT t.parent_id FROM up JOIN map_tree t ON t.node_id = up.id)
               SELECT up.id FROM up JOIN map_nodes mn ON mn.id = up.id AND mn.merged_into_id IS NULL)
$$;

-- Writes what the nodes list and compose (node_listings, node_compositions), their only writer (as tyr_settle, § 17's
-- definer list), once a commit, after settle_at_commit()'s loop: every composition of the maps given (p_maps: an edit of
-- a map, after its pairs) and every list of those of them whose lists an edit moved (p_relist); and the rows of the
-- subjects given in every other list holding them before or after (a subject settled, after its pairs: the days it is
-- offered, its ground under a bounded node, its whole's leaves, a crowded mark moved; lists_holding()), the places closed
-- over their wholes and those wholes' leaves, since a whole counts through the leaves listed beside it; then, in every
-- tree composing one of them, the nodes they reach and those above them (nodes_composing()), each composed again from
-- its own entries and its children's rows, the rest of the tree's read as stored: a node passes its children's
-- representatives up, so a settle pays for its subjects' paths, never for a whole tree (Buddhist art's page follows
-- Mes Aynak under Gandhara art, and a sibling's rows stand). Each tree it writes, by its top node, and each tree holding
-- a list it writes is locked first, in id order (lock_space('map_tree')), and the paths are read after the locks, so
-- two commits that settle places of one tree take turns and the second composes its paths from the first's committed
-- rows: a curator's settle and a run's batch under one node both commit, and the tree holds what a composition of it
-- gives.
CREATE OR REPLACE FUNCTION settle_node_lists(p_places int[], p_works int[], p_maps smallint[] DEFAULT NULL, p_relist smallint[] DEFAULT NULL) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  ps int[] := coalesce(p_places, '{}');
  ws int[] := coalesce(p_works, '{}');
  ms smallint[] := coalesce(p_maps, '{}');
  rl smallint[] := coalesce(p_relist, '{}');
  relists int[];
  lists int[];
  tops int[];
  path int[];
  t int;
BEGIN
  IF cardinality(ps) + cardinality(ws) + cardinality(ms) = 0 THEN
    RETURN;
  END IF;
  ps := ARRAY(SELECT x FROM unnest(ps) x UNION SELECT wl.whole_id FROM whole_leaves wl WHERE wl.leaf_id = ANY (ps));
  ps := ARRAY(SELECT x FROM unnest(ps) x UNION SELECT wl.leaf_id FROM whole_leaves wl WHERE wl.whole_id = ANY (ps));
  relists := ARRAY(SELECT n.id FROM map_nodes n WHERE n.map_id = ANY (rl) AND n.merged_into_id IS NULL);
  -- a subject's lists in a map relisted whole are that map's
  lists := ARRAY(SELECT x FROM unnest(lists_holding(ps, ws)) x
                  WHERE NOT EXISTS (SELECT 1 FROM map_nodes n WHERE n.id = x AND n.map_id = ANY (rl)));
  -- a map an edit touched is composed whole
  tops := ARRAY(SELECT n.id FROM map_nodes n WHERE n.map_id = ANY (ms) AND n.merged_into_id IS NULL
                   AND NOT EXISTS (SELECT 1 FROM map_tree mt WHERE mt.node_id = n.id));
  -- the trees written, by their top nodes, in id order, before any row of them is read for the rewrite
  FOR t IN
    WITH RECURSIVE up (id) AS (
        SELECT x FROM unnest(tops || lists || relists || nodes_composing(ps, ws)) x
        UNION
        SELECT mt.parent_id FROM up JOIN map_tree mt ON mt.node_id = up.id)
    SELECT up.id FROM up WHERE NOT EXISTS (SELECT 1 FROM map_tree mt WHERE mt.node_id = up.id) ORDER BY up.id
  LOOP
    PERFORM pg_advisory_xact_lock(lock_space('map_tree'), t);
  END LOOP;
  -- read under the locks: a commit that composed one of these trees first has committed its rows
  path := ARRAY(SELECT x FROM unnest(nodes_composing(ps, ws)) x
                 WHERE NOT EXISTS (SELECT 1 FROM map_nodes n WHERE n.id = x AND n.map_id = ANY (ms)));
  DELETE FROM node_listings l USING map_nodes n WHERE n.id = l.list_id AND n.map_id = ANY (rl);
  DELETE FROM node_listings l WHERE l.place_id = ANY (ps) OR l.work_id = ANY (ws);
  DELETE FROM node_compositions c WHERE c.node_id IN (SELECT tr.id FROM node_tree(tops) tr) OR c.node_id = ANY (path);
  INSERT INTO node_listings (list_id, node_id, place_id, work_id, unit_place_id, unit_work_id, days)
  SELECT x.list_id, x.node_id, x.place_id, x.work_id, x.unit_place_id, x.unit_work_id, x.days
    FROM node_listings_of(relists, NULL, NULL) x WHERE cardinality(relists) > 0;
  INSERT INTO node_listings (list_id, node_id, place_id, work_id, unit_place_id, unit_work_id, days)
  SELECT x.list_id, x.node_id, x.place_id, x.work_id, x.unit_place_id, x.unit_work_id, x.days
    FROM node_listings_of(lists, ps, ws) x WHERE cardinality(lists) > 0;
  INSERT INTO node_compositions (node_id, ord, place_id, work_id, from_node_id, unit_id, days)
  SELECT x.node_id, x.ord, x.place_id, x.work_id, x.from_node_id, x.unit_id, x.days FROM node_compositions_of(tops) x
  UNION ALL
  SELECT x.node_id, x.ord, x.place_id, x.work_id, x.from_node_id, x.unit_id, x.days
    FROM node_compositions_of(ARRAY(SELECT y FROM unnest(path) y WHERE NOT EXISTS (SELECT 1 FROM map_tree mt WHERE mt.node_id = y)), path) x;
END $$;
