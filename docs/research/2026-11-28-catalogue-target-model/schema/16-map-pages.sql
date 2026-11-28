-- model.sql § 16, a map's pages: its names, its nodes, what a traveller has seen of each and the lists a node's page
--   shows.

-- A text of the map's in the reader's languages, then the map's, then any (the name rule of places):
-- of a node (p_node), of a term (p_vocab, p_term) or of the map itself (neither). The editor's text before
-- the item's label or Wikipedia edition in each language; a node's name falls back on its key, and a term's on none, so
-- a traveller is drawn no unlabelled term. A gloss is a traveller's only once reviewed (drafts: a curator's screen).
CREATE OR REPLACE FUNCTION map_text(p_map smallint, p_node int, p_vocab text, p_term text, p_langs text[], p_what text,
                                    p_drafts boolean DEFAULT false)
RETURNS TABLE (txt text, lang text)
LANGUAGE sql STABLE AS $$
  WITH m AS (SELECT mp.lang AS map_lang FROM maps mp WHERE mp.id = p_map),
  n AS (SELECT mn.id, mn.key, mn.item FROM map_nodes mn WHERE mn.id = p_node),
  c AS (
    SELECT CASE p_what WHEN 'name' THEN t.name WHEN 'gloss' THEN t.gloss WHEN 'article' THEN t.article END AS txt,
           t.lang::text AS lang, 0 AS from_item
      FROM map_texts t
     WHERE t.map_id = p_map AND t.node_id IS NOT DISTINCT FROM p_node AND t.vocab IS NOT DISTINCT FROM p_vocab
       AND t.term IS NOT DISTINCT FROM p_term AND (p_what <> 'gloss' OR t.gloss_status = 'reviewed' OR p_drafts)
    UNION ALL
    SELECT l.label, l.lang::text, 1 FROM n JOIN item_labels l ON l.item = n.item WHERE p_what = 'name'
    UNION ALL
    SELECT w.title, regexp_replace(w.wiki, 'wiki$', ''), 1 FROM n JOIN wikipedia_editions w ON w.item = n.item
     WHERE p_what = 'article' AND w.wiki ~ '^[a-z][a-z-]*wiki$'
    UNION ALL
    SELECT n.key, NULL, 2 FROM n WHERE p_what = 'name'
    UNION ALL
    SELECT p_term, NULL, 2 WHERE p_drafts AND p_what = 'name' AND p_term IS NOT NULL)
  SELECT c.txt, c.lang FROM c, m WHERE c.txt IS NOT NULL
   ORDER BY coalesce(array_position(p_langs, c.lang), cardinality(p_langs) + CASE WHEN c.lang = m.map_lang THEN 1 WHEN c.lang IS NOT NULL THEN 2 ELSE 3 END),
            c.from_item, c.lang
   LIMIT 1
$$;

-- A node's place in its tree, as a card prints it: "medieval architecture > Gothic architecture > Brick Gothic", in the
-- reader's languages (map_text()). The walk up is bounded by map_depth_max().
CREATE OR REPLACE FUNCTION node_path(p_node int, p_langs text[] DEFAULT '{}') RETURNS text
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE up AS (SELECT p_node AS id, 0 AS depth
                        UNION ALL
                        SELECT t.parent_id, up.depth + 1 FROM up JOIN map_tree t ON t.node_id = up.id
                         WHERE up.depth < map_depth_max())
  SELECT string_agg((SELECT t.txt FROM map_text(n.map_id, n.id, NULL, NULL, p_langs, 'name') t), ' > ' ORDER BY up.depth DESC)
    FROM up JOIN map_nodes n ON n.id = up.id
$$;

-- The maps a reader may see (#911): the public ones, and every map for a curator or an admin (is_curator()), who edit
-- and review the maps (every map starts hidden, as a view does). The one statement of it: every reader that takes a
-- map or a node composes it (a place card's nodes and badges, a region's suggestions, a node's card, page and count, a
-- map's drawing, scope, closing and slice), given the reader, none when signed out.
CREATE OR REPLACE FUNCTION maps_shown(p_user int) RETURNS TABLE (map_id smallint)
LANGUAGE sql STABLE AS $$
  SELECT m.id FROM maps m WHERE m.is_public OR is_curator(p_user)
$$;

-- A subject's card: its most specific nodes, each map's (a node none of whose descendants also holds the subject),
-- with every cause that put it there, and whether a curator's word is among them (stored with the pair). Malbork
-- Castle: its curator's Brick Gothic and Wikidata's Gothic Revival; Gothic architecture, Brick Gothic's ancestor, is
-- not repeated. Of the maps the reader may see (maps_shown()), so a hidden map's nodes are its curators' alone.
CREATE OR REPLACE FUNCTION subject_nodes(p_place int, p_work int DEFAULT NULL, p_langs text[] DEFAULT '{}', p_user int DEFAULT NULL)
RETURNS TABLE (node_id int, map_id smallint, path text, bases text, by_curator boolean)
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE s AS (SELECT ns.node_id, string_agg(ns.basis, ',' ORDER BY ns.basis) AS bases, bool_or(ns.by_curator) AS by_curator
               FROM node_subjects ns JOIN map_nodes mn ON mn.id = ns.node_id
              WHERE ns.place_id IS NOT DISTINCT FROM p_place AND ns.work_id IS NOT DISTINCT FROM p_work
                AND mn.map_id IN (SELECT ms.map_id FROM maps_shown(p_user) ms)
              GROUP BY ns.node_id),
  -- the containers up each node's tree: a node among them holds the subject less specifically
  up (anc_id, depth) AS (SELECT t.parent_id, 1 FROM s JOIN map_tree t ON t.node_id = s.node_id
                         UNION ALL
                         SELECT t.parent_id, up.depth + 1 FROM up JOIN map_tree t ON t.node_id = up.anc_id
                          WHERE up.depth < map_depth_max())
  SELECT s.node_id, n.map_id, node_path(s.node_id, p_langs), s.bases, s.by_curator
    FROM s JOIN map_nodes n ON n.id = s.node_id
   WHERE s.node_id NOT IN (SELECT up.anc_id FROM up)
$$;

-- What each map given counts as seen by a traveller: the one rule of "seen" (seen_subjects()), read once for all the
-- maps asked, filtered by each map's sighting scope where it declares one and read as it stands where it does not.
-- Every map reader reads it here, so none restates it. A sighting's where, a place, a region by its key or an own point,
-- is located on the ground once, as a tick's is, when the traveller's sightings are derived (traveller_seen_ground),
-- and read here against the region asked and each scope (wheres_within()). A scope's regions count it within their union: a
-- safari answered by one region across the Serengeti and the Maasai Mara counts on the Big Five scoped to Kenya and
-- Tanzania, a buffalo at a camp set on the map in the Mara counts, a leopard at Yala does not, and a sighting that says
-- no where counts on no scoped map. A wild scope (maps.scope_wild) counts one known wild (captive false: the place's
-- kind says so, or the traveller's mark), so a lion at the Nairobi Animal Orphanage is not counted and one not yet said
-- is not either. Given a region (key_ground()'s reference: a key, or a country under a point of view), here says
-- whether a sighting of the subject lies within it: the Serengeti-Mara safari is in the scope and here in neither Kenya
-- nor Tanzania, since nothing says which side, while the Øresund Bridge ticked with its Swedish side is here in Sweden.
-- A sighting located by a tick's sides (seen_subjects()' sighting) is here, and in a scope, only where every side is:
-- a hippo seen at Victoria Falls, ticked from both banks, is here in neither Zambia nor Zimbabwe, as a region answered
-- across their border is.
-- wild: some sighting of a class known wild, the count a map's closing shows beside its tick (ADR-0219 d2); NULL for
-- any other subject, since a building is never "in the wild".
CREATE OR REPLACE FUNCTION map_seen(p_user int, p_maps smallint[], p_key int DEFAULT NULL, p_country text DEFAULT NULL, p_pov smallint DEFAULT NULL)
RETURNS TABLE (map_id smallint, place_id int, work_id int, wild boolean, here boolean)
LANGUAGE sql STABLE AS $$
  WITH t AS (SELECT x.user_id, x.release_id FROM traveller_basis(p_user) x),
  m AS (SELECT mp.id, mp.scope_wild, ARRAY(SELECT sr.region_key_id FROM map_scope_regions sr WHERE sr.map_id = mp.id) AS scope,
               p_key IS NOT NULL OR p_country IS NOT NULL AS asked
          FROM maps mp WHERE mp.id = ANY (p_maps)),
  -- the sightings read once for every map, each row numbered
  s AS (SELECT (row_number() OVER ())::int AS r, x.* FROM seen_subjects(p_user) x),
  -- the stored ground of every where, in the release the traveller's rows were derived in, tested against the region asked
  -- and against each map's scope
  gr AS (SELECT t.release_id, ARRAY(SELECT row(g.w, g.how, g.region_id, g.brick_id, g.root, g.share)::where_brick
                                      FROM traveller_seen_ground g WHERE g.user_id = t.user_id) AS rows FROM t),
  here AS (
    SELECT x.w FROM gr CROSS JOIN LATERAL wheres_within(gr.rows, ARRAY[p_key], p_country, p_pov, gr.release_id) x
     WHERE p_key IS NOT NULL OR p_country IS NOT NULL),
  scoped AS (
    SELECT m.id, x.w FROM m CROSS JOIN gr CROSS JOIN LATERAL wheres_within(gr.rows, m.scope, NULL, NULL, gr.release_id) x
     WHERE cardinality(m.scope) > 0),
  -- a sighting's sides, each within: here, and in each scope
  hs AS (
    SELECT s.r FROM s WHERE s.where_id IN (SELECT here.w FROM here)
       AND NOT EXISTS (SELECT 1 FROM s o WHERE o.sighting = s.sighting AND NOT coalesce(o.where_id IN (SELECT here.w FROM here), false))),
  ss AS (
    SELECT sc.id, s.r FROM scoped sc JOIN s ON s.where_id = sc.w
     WHERE NOT EXISTS (SELECT 1 FROM s o
                        WHERE o.sighting = s.sighting AND NOT coalesce((sc.id, o.where_id) IN (SELECT scoped.id, scoped.w FROM scoped), false)))
  SELECT m.id, s.place_id, s.work_id, CASE WHEN c.id IS NOT NULL THEN bool_or(s.captive IS FALSE) END,
         CASE WHEN m.asked THEN bool_or(s.r IN (SELECT hs.r FROM hs)) END
    FROM m CROSS JOIN s LEFT JOIN places c ON c.id = s.place_id AND c.is_class
   WHERE (NOT m.scope_wild OR s.captive IS FALSE)
     AND (cardinality(m.scope) = 0 OR (m.id, s.r) IN (SELECT ss.id, ss.r FROM ss))
   GROUP BY m.id, s.place_id, s.work_id, c.id, m.asked
$$;

-- The catalogue's subjects under each node given (#911), list_id the node whose list it is, on every day it lists them
-- (days: the subject offered on them, offered_subject_kinds()'s rule read day by day: a place's memberships offered and
-- not crowded, a work's venues on the days it is held there, offered then; a subject destroyed is listed on the days
-- it stood): those paired at it or at a node that counts under it (node_reach) and counted there, each at its deepest
-- such node; and the unit each counts in on those days, by the catalogue's whole-and-parts rule: a leaf counts as
-- itself; a whole is counted by its leaves on the days one is listed beside it as its leaf, never beside them (the
-- Piazza del Duomo's three Romanesque buildings, not four), and as one on the others (the Vall de Boí, once its
-- churches carry no style of their own); a cast counts as its cast group, once however many casts are listed. Revivals
-- and influences are drawn, never counted: an edge counts only where its kind says so. The pairs under a node are read
-- before its admission is asked, so it is asked of those alone; a pair names one subject (node_subjects_one_subject),
-- so a place, or a work negated, keys it. Given subjects (p_places, p_works), only their rows, read from their own
-- pairs: their units are right where the subjects given hold every leaf of each whole among them, as the writer's do
-- (settle_node_lists()). The derivation node_listings stores, read by its writer and by the check of it
-- (node_lists_out_of_step()), never by a screen.
CREATE OR REPLACE FUNCTION node_listings_of(p_nodes int[], p_places int[] DEFAULT NULL, p_works int[] DEFAULT NULL)
RETURNS TABLE (list_id int, node_id int, place_id int, work_id int, unit_place_id int, unit_work_id int, days int4multirange)
LANGUAGE sql STABLE AS $$
  WITH
  r AS MATERIALIZED (SELECT g.id AS list_id, x.node_id FROM unnest(p_nodes) g (id) CROSS JOIN LATERAL node_reach(g.id) x),
  pr AS MATERIALIZED (
    SELECT DISTINCT r.list_id, ns.node_id, ns.place_id, ns.work_id FROM r JOIN node_subjects ns ON ns.node_id = r.node_id
     WHERE p_places IS NULL AND p_works IS NULL
    UNION
    SELECT r.list_id, ns.node_id, ns.place_id, ns.work_id FROM node_subjects ns JOIN r ON r.node_id = ns.node_id WHERE ns.place_id = ANY (p_places)
    UNION
    SELECT r.list_id, ns.node_id, ns.place_id, ns.work_id FROM node_subjects ns JOIN r ON r.node_id = ns.node_id WHERE ns.work_id = ANY (p_works)),
  -- the days each subject is offered on, read once a subject
  od AS MATERIALIZED (
    SELECT s.place_id, s.work_id,
           CASE WHEN s.place_id IS NOT NULL
                THEN (SELECT range_agg(m.offered_days) FROM memberships m WHERE m.place_id = s.place_id AND NOT m.crowded)
                ELSE (SELECT range_agg(wv.days * v.days) FROM work_venues wv
                       CROSS JOIN LATERAL (SELECT coalesce(range_agg(m.offered_days), '{}') AS days FROM memberships m
                                            WHERE m.place_id = wv.place_id AND NOT m.crowded) v
                      WHERE wv.work_id = s.work_id) END AS days
      FROM (SELECT DISTINCT pr.place_id, pr.work_id FROM pr) s),
  -- counted at the list's node on those days; and at a bounded node a place standing in its regions, and a work whose
  -- place under one of the map's place feeds stands there (the Warka Vase, found at Uruk, under Mesopotamia), while a
  -- map with no place feed bounds no work, since a painting's venue says nothing of the school it belongs to
  o AS MATERIALIZED (
    SELECT pr.*, n.bounded, n.map_id, od.days FROM pr JOIN map_nodes n ON n.id = pr.list_id
      JOIN od ON coalesce(od.place_id, -od.work_id) = coalesce(pr.place_id, -pr.work_id)
     WHERE NOT isempty(od.days)),
  -- at a bounded list, the place that bounds each subject (the place itself, or the work's under a place feed), and
  -- those of its places that lie in its regions, asked once a list (grounds_within())
  bp AS MATERIALIZED (
    SELECT o.list_id, o.place_id, o.work_id, coalesce(o.place_id, wp.place_id) AS where_id
      FROM o LEFT JOIN LATERAL (SELECT f.place_id FROM work_feed_places(o.map_id, o.work_id) f WHERE o.place_id IS NULL) wp ON true
     WHERE o.bounded),
  bin AS MATERIALIZED (
    SELECT b.list_id, b.wheres[g.w] AS where_id
      FROM (SELECT bp.list_id, array_agg(DISTINCT bp.where_id) AS wheres,
                   ARRAY(SELECT nk.region_key_id FROM node_region_keys(bp.list_id) nk) AS keys
              FROM bp WHERE bp.where_id IS NOT NULL GROUP BY bp.list_id) b
     CROSS JOIN LATERAL grounds_within(b.wheres, NULL, NULL, NULL, b.keys) g),
  a AS MATERIALIZED (
    SELECT o.list_id, o.node_id, o.place_id, o.work_id, o.days FROM o
     WHERE NOT o.bounded
        OR EXISTS (SELECT 1 FROM bp JOIN bin ON bin.list_id = bp.list_id AND bin.where_id = bp.where_id
                    WHERE bp.list_id = o.list_id AND bp.place_id IS NOT DISTINCT FROM o.place_id
                      AND bp.work_id IS NOT DISTINCT FROM o.work_id)),
  s AS MATERIALIZED (
    SELECT a.* FROM a
     WHERE NOT EXISTS (SELECT 1 FROM a o WHERE o.list_id = a.list_id AND coalesce(o.place_id, -o.work_id) = coalesce(a.place_id, -a.work_id)
                          AND o.node_id <> a.node_id AND o.node_id IN (SELECT b.node_id FROM node_reach(a.node_id) b))),
  -- each whole's days counted through its leaves: those a leaf of it is listed on while it is its leaf
  wholes AS MATERIALIZED (
    SELECT s.list_id, wl.whole_id, range_agg(s.days * wl.leaf_days) AS days FROM whole_leaves wl JOIN s ON s.place_id = wl.leaf_id
     GROUP BY s.list_id, wl.whole_id),
  casts AS MATERIALIZED (SELECT cg.cast_id, cg.group_id FROM cast_groups cg WHERE cg.cast_id IN (SELECT s.place_id FROM s)
                         UNION
                         SELECT cg.group_id, cg.group_id FROM cast_groups cg WHERE cg.group_id IN (SELECT s.place_id FROM s))
  SELECT DISTINCT s.list_id, s.node_id, s.place_id, s.work_id, u.unit_place_id, s.work_id, u.days
    FROM s LEFT JOIN casts c ON c.cast_id = s.place_id
    LEFT JOIN wholes w ON w.list_id = s.list_id AND w.whole_id = s.place_id AND c.cast_id IS NULL
   CROSS JOIN LATERAL (SELECT c.group_id AS unit_place_id, s.days WHERE c.cast_id IS NOT NULL
                       UNION ALL
                       SELECT NULL, s.days * w.days WHERE w.whole_id IS NOT NULL
                       UNION ALL
                       SELECT s.place_id, s.days - coalesce(w.days, '{}') WHERE c.cast_id IS NULL) u
   WHERE NOT isempty(u.days)
$$;

-- The catalogue's subjects under each node given (#911), list_id the node whose list it is, on the days read (today by
-- default, a trip's, or a span: a subject on any of them): node_listings' rows whose days meet them, each with the unit
-- it counts in then, so a subject read over a span is read once for each unit it counts in over it. A map's closing
-- and a slice read every goal's list in one call; given subjects (p_places, p_works), only their rows, as a
-- representative's check and a badge ask of every node and subject they read at once.
CREATE OR REPLACE FUNCTION node_lists(p_nodes int[], p_days int4range DEFAULT NULL, p_places int[] DEFAULT NULL, p_works int[] DEFAULT NULL)
RETURNS TABLE (list_id int, node_id int, place_id int, work_id int, unit_place_id int, unit_work_id int)
LANGUAGE sql STABLE AS $$
  SELECT l.list_id, l.node_id, l.place_id, l.work_id, l.unit_place_id, l.unit_work_id
    FROM node_listings l
   WHERE l.list_id = ANY (p_nodes) AND l.days && read_days(p_days)
     AND (p_places IS NULL AND p_works IS NULL OR l.place_id = ANY (p_places) OR l.work_id = ANY (p_works))
$$;

-- What a traveller has seen under each node given (#911), the one statement of a node seen, which a map's closing, a
-- slice and a node's page all read: the units counted under it on any day (node_lists() over every day, so who saw the
-- Buddhas of Bamiyan before 2001 has seen Gandhara art, on its page as in the closing and a slice) that the map counts
-- seen (map_seen(), its scope applied), by the whole-and-parts rule; the nodes may be of several maps, the seen set
-- read once for them all. A merged node is read as its survivor, as a
-- statement naming it is. seen: how many ("you saw 7 Gothic places", never of how many: a node is never closed); wild:
-- of them, those some sighting of which is known wild, where one of them is a class (NULL where none is, since a
-- building is never "in the wild"); here: of them, those seen in the region given (map_seen()'s here; NULL where none is
-- given); listed: whether any subject has counted under it on some day, so a closing leaves out the goal its editor left
-- empty. No N of a node is read here. Nothing is stored and nothing is a lesser tick. A node of a map the traveller, its
-- reader, may not see (maps_shown()) has no row.
CREATE OR REPLACE FUNCTION nodes_seen(p_user int, p_nodes int[], p_key int DEFAULT NULL, p_country text DEFAULT NULL, p_pov smallint DEFAULT NULL)
RETURNS TABLE (node_id int, seen int, wild int, here int, listed boolean)
LANGUAGE sql STABLE AS $$
  WITH g AS MATERIALIZED (SELECT x.id AS asked, coalesce(o.merged_into_id, o.id) AS id, o.map_id
                            FROM unnest(p_nodes) x (id) JOIN map_nodes o ON o.id = x.id
                           WHERE o.map_id IN (SELECT ms.map_id FROM maps_shown(p_user) ms)),
  l AS (SELECT * FROM node_lists(ARRAY(SELECT DISTINCT g.id FROM g), '(,)')),
  v AS MATERIALIZED (SELECT * FROM map_seen(p_user, ARRAY(SELECT DISTINCT g.map_id FROM g), p_key, p_country, p_pov)),
  u AS (SELECT l.list_id, coalesce(l.unit_place_id, -l.unit_work_id) AS unit,
               vp.place_id IS NOT NULL OR vw.work_id IS NOT NULL AS seen, coalesce(vp.wild, vw.wild) AS wild, coalesce(vp.here, vw.here) AS here
          FROM l JOIN (SELECT DISTINCT g.id, g.map_id FROM g) gm ON gm.id = l.list_id
          LEFT JOIN v vp ON vp.map_id = gm.map_id AND vp.place_id = l.unit_place_id
          LEFT JOIN v vw ON vw.map_id = gm.map_id AND vw.work_id = l.unit_work_id)
  SELECT g.asked, (count(DISTINCT u.unit) FILTER (WHERE u.seen))::int,
         CASE WHEN bool_or(u.seen AND u.wild IS NOT NULL) THEN (count(DISTINCT u.unit) FILTER (WHERE u.seen AND u.wild))::int END,
         CASE WHEN p_key IS NOT NULL OR p_country IS NOT NULL THEN (count(DISTINCT u.unit) FILTER (WHERE u.seen AND u.here))::int END,
         bool_or(u.list_id IS NOT NULL)
    FROM g LEFT JOIN u ON u.list_id = g.id
   GROUP BY g.asked
$$;

-- The subjects a representative names: those its item identifies (own_items: a place, a work, or both, as the Pergamon
-- Altar's item identifies one of each), or the place or the work it names by key, each read through its merge. The ids
-- are gathered first, so each place and work is read by its key.
CREATE OR REPLACE FUNCTION representative_subjects(p_item text, p_place int, p_work int)
RETURNS TABLE (place_id int, work_id int)
LANGUAGE sql STABLE AS $$
  SELECT coalesce(p.merged_into_id, p.id), NULL::int FROM places p
   WHERE p.id IN (SELECT p_place UNION ALL SELECT o.place_id FROM own_items o WHERE o.item = p_item)
  UNION
  SELECT NULL::int, coalesce(w.merged_into_id, w.id) FROM works w
   WHERE w.id IN (SELECT p_work UNION ALL SELECT o.work_id FROM own_items o WHERE o.item = p_item)
$$;

-- Every node's representatives under the nodes given, themselves included (#911), over the days they hold: a node's
-- own entries that it lists (node_listings), in its editor's order; then, child by child down its tree in the order of
-- their dates (then of their keys), the first one or two (the child's leads, map_nodes.leads) of the child's own
-- representatives so composed that the node counts, so French Gothic, with no entry of its own, passes on Rayonnant's
-- and Flamboyant's. Only the tree composes: a tradition another edge links (also_in) keeps its own list. Each unit
-- comes once, where it first comes, a cast as its cast group (cast_groups; unit_id): a lead the node names itself, or
-- one two children pass, is one representative, and ord numbers those kept. from_node_id is the node whose own list
-- names it. An entry its node does not count is left out, and named to the editor (map_findings()). Each row holds on
-- its days, a day's page being the rows holding it: a node's time is cut at every bound of its candidates' days and
-- composed on each piece, so the Buddhas of Bamiyan lead Gandhara art's page until 2001 and pass their place on after.
-- The tree is read once and composed a depth at a time from the deepest, each node once (compose_depth()); its depth
-- map_edges_fault() bounds. Given p_only, only those nodes are composed, each from its own entries and its children's
-- rows, a child off them passing its stored rows (node_compositions) up: a settle's paths (settle_node_lists()). The
-- derivation node_compositions stores, read by its writer (settle_node_lists()) and by the check of it
-- (node_lists_out_of_step()), never by a screen.
CREATE OR REPLACE FUNCTION node_compositions_of(p_nodes int[], p_only int[] DEFAULT NULL)
RETURNS TABLE (node_id int, ord int, place_id int, work_id int, from_node_id int, unit_id int, days int4multirange)
LANGUAGE plpgsql STABLE AS $$
#variable_conflict use_column
DECLARE
  lvl int;
  -- the tree under the nodes given: each node with its depth below the topmost of them, its parent, its order among its
  -- siblings and its leads
  t_node int[];
  t_parent int[];
  t_depth int[];
  t_o int[];
  t_leads int[];
  -- the rows composed so far, the deeper nodes'
  c_node int[] := '{}'::int[];
  c_ord int[] := '{}'::int[];
  c_place int[] := '{}'::int[];
  c_work int[] := '{}'::int[];
  c_from int[] := '{}'::int[];
  c_unit int[] := '{}'::int[];
  c_days int4multirange[] := '{}'::int4multirange[];
BEGIN
  SELECT array_agg(t.id), array_agg(t.parent_id), array_agg(t.depth), array_agg(t.o), array_agg(t.leads)
    INTO t_node, t_parent, t_depth, t_o, t_leads FROM node_tree(p_nodes) t;
  -- the stored rows of the children off p_only of the nodes on it, as their parents read them
  SELECT coalesce(array_agg(c.node_id), '{}'), coalesce(array_agg(c.ord), '{}'), coalesce(array_agg(c.place_id), '{}'),
         coalesce(array_agg(c.work_id), '{}'), coalesce(array_agg(c.from_node_id), '{}'), coalesce(array_agg(c.unit_id), '{}'),
         coalesce(array_agg(c.days), '{}')
    INTO c_node, c_ord, c_place, c_work, c_from, c_unit, c_days
    FROM node_compositions c
   WHERE c.node_id IN (SELECT u.id FROM unnest(t_node, t_parent) u (id, parent_id) WHERE u.parent_id = ANY (p_only) AND u.id <> ALL (p_only));
  FOR lvl IN SELECT DISTINCT x.depth FROM unnest(t_node, t_depth) x (id, depth) WHERE p_only IS NULL OR x.id = ANY (p_only) ORDER BY x.depth DESC LOOP
    SELECT c_node || coalesce(array_agg(k.node_id), '{}'), c_ord || coalesce(array_agg(k.ord), '{}'),
           c_place || coalesce(array_agg(k.place_id), '{}'), c_work || coalesce(array_agg(k.work_id), '{}'),
           c_from || coalesce(array_agg(k.from_node_id), '{}'), c_unit || coalesce(array_agg(k.unit_id), '{}'),
           c_days || coalesce(array_agg(k.days), '{}')
      INTO c_node, c_ord, c_place, c_work, c_from, c_unit, c_days
      FROM compose_depth(ARRAY(SELECT u.id FROM unnest(t_node, t_depth) u (id, depth) WHERE u.depth = lvl AND (p_only IS NULL OR u.id = ANY (p_only))),
                         t_node, t_parent, t_o, t_leads, c_node, c_ord, c_place, c_work, c_from, c_days) k;
  END LOOP;
  RETURN QUERY SELECT c.node_id, c.ord, c.place_id, c.work_id, c.from_node_id, c.unit_id, c.days
                 FROM unnest(c_node, c_ord, c_place, c_work, c_from, c_unit, c_days) c (node_id, ord, place_id, work_id, from_node_id, unit_id, days)
                WHERE p_only IS NULL OR c.node_id = ANY (p_only);
END $$;

-- One depth of node_compositions_of(): for the nodes at it (p_at), their candidates, their own entries and the rows
-- their children (in the tree t_*) composed (c_*), each on the days the node lists it (node_listings); each node's time
-- cut at every bound of its candidates' days, so a candidate holds a piece whole or not at all; on each piece a child's
-- first leads, each unit once, numbered; and each row kept over the pieces it holds with one rank.
CREATE OR REPLACE FUNCTION compose_depth(p_at int[], t_node int[], t_parent int[], t_o int[], t_leads int[],
                                         c_node int[], c_ord int[], c_place int[], c_work int[], c_from int[], c_days int4multirange[])
RETURNS TABLE (node_id int, ord int, place_id int, work_id int, from_node_id int, unit_id int, days int4multirange)
LANGUAGE sql STABLE AS $$
  WITH
  own AS MATERIALIZED (
    SELECT r.node_id AS at, s.place_id, s.work_id, r.ord::bigint AS o1
      FROM map_representatives r CROSS JOIN LATERAL representative_subjects(r.item, r.place_id, r.work_id) s
     WHERE r.node_id = ANY (p_at)),
  passed AS MATERIALIZED (
    SELECT k.parent_id AS at, k.id AS kid, k.o, k.leads, c.place_id, c.work_id, c.from_node_id, c.ord, c.days
      FROM unnest(t_node, t_parent, t_o, t_leads) k (id, parent_id, o, leads)
      JOIN unnest(c_node, c_ord, c_place, c_work, c_from, c_days) c (node_id, ord, place_id, work_id, from_node_id, days) ON c.node_id = k.id
     WHERE k.parent_id = ANY (p_at)),
  listed AS MATERIALIZED (
    SELECT l.list_id, l.subject, range_agg(l.days) AS days FROM node_listings l
     WHERE l.list_id = ANY (p_at)
       AND (l.place_id IN (SELECT own.place_id FROM own UNION SELECT passed.place_id FROM passed)
         OR l.work_id IN (SELECT own.work_id FROM own UNION SELECT passed.work_id FROM passed))
     GROUP BY l.list_id, l.subject),
  e AS MATERIALIZED (
    SELECT own.at, own.place_id, own.work_id, own.at AS from_node_id, 0 AS part, NULL::int AS kid, 0 AS leads, own.o1, 0::bigint AS o2, li.days
      FROM own JOIN listed li ON li.list_id = own.at AND li.subject = coalesce(own.place_id, -own.work_id)
    UNION ALL
    SELECT p.at, p.place_id, p.work_id, p.from_node_id, 1, p.kid, p.leads, p.o, p.ord, p.days * li.days
      FROM passed p JOIN listed li ON li.list_id = p.at AND li.subject = coalesce(p.place_id, -p.work_id)
     WHERE NOT isempty(p.days * li.days)),
  cut AS (
    SELECT b.at, int4range(b.b, lead(b.b) OVER (PARTITION BY b.at ORDER BY b.b NULLS FIRST)) AS span
      FROM (SELECT DISTINCT e.at, NULL::int AS b FROM e
            UNION
            SELECT e.at, x.b FROM e CROSS JOIN LATERAL unnest(e.days) r (span) CROSS JOIN LATERAL (VALUES (lower(r.span)), (upper(r.span))) x (b)
             WHERE x.b IS NOT NULL) b),
  pe AS (
    SELECT e.*, cut.span, row_number() OVER (PARTITION BY e.at, cut.span, e.kid ORDER BY e.o2) AS i
      FROM e JOIN cut ON cut.at = e.at AND e.days @> cut.span),
  u AS (SELECT pe.*, coalesce((SELECT cg.group_id FROM cast_groups cg WHERE cg.cast_id = pe.place_id LIMIT 1), pe.place_id, -pe.work_id) AS unit_id
          FROM pe WHERE pe.part = 0 OR pe.i <= pe.leads),
  f AS (SELECT u.*, row_number() OVER (PARTITION BY u.at, u.span, u.unit_id ORDER BY u.part, u.o1, u.o2, u.place_id, u.work_id) AS nth FROM u),
  kept AS (SELECT f.at, f.span, (row_number() OVER (PARTITION BY f.at, f.span ORDER BY f.part, f.o1, f.o2, f.place_id, f.work_id))::int AS ord,
                  f.place_id, f.work_id, f.from_node_id, f.unit_id
             FROM f WHERE f.nth = 1)
  SELECT kept.at, kept.ord, kept.place_id, kept.work_id, kept.from_node_id, kept.unit_id, range_agg(kept.span)
    FROM kept GROUP BY kept.at, kept.ord, kept.place_id, kept.work_id, kept.from_node_id, kept.unit_id
$$;

-- node_compositions_of()'s tree: the nodes given and every node under them, each with its depth below the topmost of
-- them, its parent, its order among its siblings (by years, season, key) and its leads.
CREATE OR REPLACE FUNCTION node_tree(p_nodes int[]) RETURNS TABLE (id int, parent_id int, depth int, o int, leads int)
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE
  k AS MATERIALIZED (
    SELECT t.parent_id, n.id, n.leads,
           (row_number() OVER (PARTITION BY t.parent_id ORDER BY lower(n.years) NULLS LAST, lower(season_days(n.season)) NULLS LAST, n.key))::int AS o
      FROM map_tree t JOIN map_nodes n ON n.id = t.node_id
     WHERE n.merged_into_id IS NULL AND n.map_id IN (SELECT g.map_id FROM map_nodes g WHERE g.id = ANY (p_nodes))),
  d (id, depth) AS (SELECT x.id, 0 FROM unnest(p_nodes) x (id)
                    UNION
                    SELECT k.id, d.depth + 1 FROM d JOIN k ON k.parent_id = d.id WHERE d.depth < map_depth_max()),
  m AS (SELECT d.id, max(d.depth) AS depth FROM d GROUP BY d.id)
  SELECT m.id, k.parent_id, m.depth, k.o, k.leads::int FROM m LEFT JOIN k ON k.id = m.id
$$;

-- A node's representatives as its page shows them (#911): its composed rows holding the day read (node_compositions;
-- today by default), and seen, for a traveller (p_user, the reader), whether the map counts it seen (map_seen(), the
-- one rule nodes_seen() reads), it or its cast group: the page marks those, and the rest are its "worth seeing". After
-- them, for a traveller, the representatives composed on another day that the traveller saw while they stood and that
-- the day read no longer lists, each once at its best rank, as the count that says "you saw" counts them (the Buddhas
-- of Bamiyan, seen in 1999, on Gandhara art's page). A merged node is read as its survivor, as its card and its count
-- are (node_card(), nodes_seen()); a node of a map the reader may not see has none (maps_shown()).
CREATE OR REPLACE FUNCTION node_representatives(p_node int, p_user int DEFAULT NULL, p_day int DEFAULT NULL)
RETURNS TABLE (ord int, place_id int, work_id int, from_node_id int, seen boolean)
LANGUAGE sql STABLE AS $$
  WITH n AS MATERIALIZED (SELECT coalesce(o.merged_into_id, o.id) AS id, o.map_id FROM map_nodes o
                           WHERE o.id = p_node AND o.map_id IN (SELECT ms.map_id FROM maps_shown(p_user) ms)),
  v AS MATERIALIZED (SELECT s.place_id, s.work_id FROM n CROSS JOIN LATERAL map_seen(p_user, ARRAY[n.map_id]) s WHERE p_user IS NOT NULL),
  c AS MATERIALIZED (
    SELECT c.ord, c.place_id, c.work_id, c.from_node_id, c.unit_id, c.days @> coalesce(p_day, (SELECT today_day())) AS now
      FROM n JOIN node_compositions c ON c.node_id = n.id),
  s AS (SELECT c.*, coalesce(c.place_id IN (SELECT v.place_id FROM v) OR c.work_id IN (SELECT v.work_id FROM v)
                             OR c.unit_id IN (SELECT v.place_id FROM v), false) AS seen
          FROM c WHERE c.now OR p_user IS NOT NULL),
  k AS (SELECT s.*, 0 AS later FROM s WHERE s.now
        UNION ALL
        (SELECT DISTINCT ON (s.place_id, s.work_id, s.unit_id) s.*, 1 FROM s
          WHERE NOT s.now AND s.seen
            AND NOT EXISTS (SELECT 1 FROM s t WHERE t.now AND (t.place_id, t.work_id, t.unit_id) IS NOT DISTINCT FROM (s.place_id, s.work_id, s.unit_id))
          ORDER BY s.place_id, s.work_id, s.unit_id, s.ord))
  SELECT (row_number() OVER (ORDER BY k.later, k.ord, k.place_id, k.work_id))::int, k.place_id, k.work_id, k.from_node_id, p_user IS NOT NULL AND k.seen
    FROM k
   ORDER BY k.later, k.ord, k.place_id, k.work_id
$$;

-- A subject's badges (#911): "an example of Brick Gothic", one for each node whose own list names it and counts it today,
-- leaving out a node above another such node of its tree, so the badge goes on the deepest (St. Mary's Church in Lübeck,
-- named by Brick Gothic, wears Brick Gothic's, its path Gothic architecture > Brick Gothic beside it, and not Gothic
-- architecture's though that list names it too). Every badge of every map the reader may see (maps_shown(): a public
-- map's, and a hidden map's for its curators) is returned; the screen caps them.
CREATE OR REPLACE FUNCTION subject_badges(p_place int, p_work int DEFAULT NULL, p_langs text[] DEFAULT '{}', p_user int DEFAULT NULL)
RETURNS TABLE (node_id int, map_id smallint, name text, path text)
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE
  ent AS (
    SELECT r.node_id FROM map_representatives r
     WHERE r.map_id IN (SELECT ms.map_id FROM maps_shown(p_user) ms)
       AND (r.item IN (SELECT o.item FROM own_items o JOIN places p ON p.id = o.place_id WHERE p.id = p_place OR p.merged_into_id = p_place)
        OR r.item IN (SELECT o.item FROM own_items o JOIN works w ON w.id = o.work_id WHERE w.id = p_work OR w.merged_into_id = p_work)
        OR r.place_id IN (SELECT p.id FROM places p WHERE p.id = p_place OR p.merged_into_id = p_place)
        OR r.work_id IN (SELECT w.id FROM works w WHERE w.id = p_work OR w.merged_into_id = p_work))),
  b AS MATERIALIZED (SELECT DISTINCT l.list_id AS node_id FROM node_lists(ARRAY(SELECT DISTINCT ent.node_id FROM ent), NULL, ARRAY[p_place], ARRAY[p_work]) l),
  up (anc_id, depth) AS (SELECT t.parent_id, 1 FROM b JOIN map_tree t ON t.node_id = b.node_id
                         UNION ALL
                         SELECT t.parent_id, up.depth + 1 FROM up JOIN map_tree t ON t.node_id = up.anc_id
                          WHERE up.depth < map_depth_max())
  SELECT b.node_id, n.map_id, (SELECT t.txt FROM map_text(n.map_id, n.id, NULL, NULL, p_langs, 'name') t), node_path(b.node_id, p_langs)
    FROM b JOIN map_nodes n ON n.id = b.node_id
   WHERE b.node_id NOT IN (SELECT up.anc_id FROM up)
$$;

-- A node's card (#911): its name, its reviewed gloss and its article in the reader's languages (map_text()), its picture
-- with the credit the picture carries (a Commons file or one we host, under the rules a place's picture keeps:
-- ADR-0043), and its path in its tree. A merged node's card is its survivor's, as a statement naming it reads; a node
-- of a map the reader (p_user) may not see has none (maps_shown()).
CREATE OR REPLACE FUNCTION node_card(p_node int, p_langs text[] DEFAULT '{}', p_user int DEFAULT NULL)
RETURNS TABLE (node_id int, name text, name_lang text, gloss text, gloss_lang text, article text, article_lang text,
               picture_url text, picture_credit jsonb, path text)
LANGUAGE sql STABLE AS $$
  SELECT n.id, nm.txt, nm.lang, gl.txt, gl.lang, ar.txt, ar.lang, n.picture_url, n.picture_credit, node_path(n.id, p_langs)
    FROM map_nodes n
    LEFT JOIN LATERAL map_text(n.map_id, n.id, NULL, NULL, p_langs, 'name') nm ON true
    LEFT JOIN LATERAL map_text(n.map_id, n.id, NULL, NULL, p_langs, 'gloss') gl ON true
    LEFT JOIN LATERAL map_text(n.map_id, n.id, NULL, NULL, p_langs, 'article') ar ON true
   WHERE n.id = (SELECT coalesce(o.merged_into_id, o.id) FROM map_nodes o WHERE o.id = p_node)
     AND n.map_id IN (SELECT ms.map_id FROM maps_shown(p_user) ms)
$$;

-- A catalogue check (data assertions over derived tables, as whole_leaves_out_of_step()): what the nodes list and
-- compose, derived again by the writer's own derivations (node_listings_of(), node_compositions_of()) over every
-- standing node, against node_listings and node_compositions: a row a missed mark left stale is named, by its family,
-- the side that holds it (stored or derived) and the row. Empty when the stored rows are in step. Read by the admin
-- panel's Catalogue Checks; a long read, never on a hot path.
CREATE OR REPLACE FUNCTION node_lists_out_of_step()
RETURNS TABLE (family text, side text, row_text text)
LANGUAGE sql STABLE AS $$
  WITH n AS (SELECT ARRAY(SELECT mn.id FROM map_nodes mn WHERE mn.merged_into_id IS NULL) AS ids,
                    ARRAY(SELECT mn.id FROM map_nodes mn WHERE mn.merged_into_id IS NULL
                             AND NOT EXISTS (SELECT 1 FROM map_tree t WHERE t.node_id = mn.id)) AS tops),
  stored AS (
    SELECT 'listings' AS family, row(l.list_id, l.node_id, l.place_id, l.work_id, l.unit_place_id, l.unit_work_id, l.days)::text AS r
      FROM node_listings l
    UNION ALL
    SELECT 'compositions', row(c.node_id, c.ord, c.place_id, c.work_id, c.from_node_id, c.unit_id, c.days)::text FROM node_compositions c),
  derived AS (
    SELECT 'listings' AS family, row(x.list_id, x.node_id, x.place_id, x.work_id, x.unit_place_id, x.unit_work_id, x.days)::text AS r
      FROM n CROSS JOIN LATERAL node_listings_of(n.ids) x
    UNION ALL
    SELECT 'compositions', row(x.node_id, x.ord, x.place_id, x.work_id, x.from_node_id, x.unit_id, x.days)::text
      FROM n CROSS JOIN LATERAL node_compositions_of(n.tops) x)
  (SELECT s.family, 'stored', s.r FROM stored s EXCEPT ALL SELECT d.family, 'stored', d.r FROM derived d)
  UNION ALL
  (SELECT d.family, 'derived', d.r FROM derived d EXCEPT ALL SELECT s.family, 'derived', s.r FROM stored s)
$$;
