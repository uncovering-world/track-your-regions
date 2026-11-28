-- model.sql § 16, a map's progress: how it closes, how much of it a traveller has seen and the regions it suggests.

-- The closing of each map given that the traveller, its reader, may see (#911, maps_shown(); a traveller's profile
-- reads every public map's at once, the seen set read once for them all): its goals counted one level at a time, never summed ("styles: 23 of 78", closed at k = N),
-- over the map as it stands, so a goal added reopens a closed map (78 of 79) and no "closed on" is kept. A goal is seen
-- as nodes_seen() says, every map reader's one rule: a unit counted under it on any day seen, so who saw the Buddhas of
-- Bamiyan before 2001 saw them. The day read (p_day, today by default) puts each goal on a line, as a country's count
-- puts its regions (D075), in the release that day reads (current_release() of the day: a day of 1980 reads the release of 1980, so
-- a region closed since does not close it then): ordinary where a subject counted at it that day stands in an ordinary
-- region, or in none (a class object, which stands nowhere; a work stands at its venue); expedition or closed where its
-- subjects stand only in such regions; gone where none it lists stands that day and one it listed before has a lifetime
-- that ended on or before it (a place's stood_days, a work's days at its venues: the World Trade Center on a day of 2005),
-- the subject destroyed counting by date. A goal none of whose subjects had stood yet is not on that day's closing, in
-- no N and not gone (the Burj Khalifa on a day of 2005, Soviet modernism on one of 1950). Each line but the first is a
-- line of its own that never lowers the main one. A goal no subject has ever stood at is its editor's defect
-- (map_findings()), on no traveller's line. wild: of the goals seen, those seen in
-- the wild, the count beside the tick ("Big Five 5 of 5, 3 in the wild"), never a lesser tick; NULL on a line none of
-- whose goals was seen through a class, so a map of buildings says nothing of the wild.
CREATE OR REPLACE FUNCTION map_closing(p_user int, p_maps smallint[], p_day int DEFAULT NULL)
RETURNS TABLE (map_id smallint, level smallint, line text, k int, n int, wild int)
LANGUAGE sql STABLE AS $$
  WITH d AS (SELECT coalesce(p_day, (SELECT today_day())) AS day),
  -- the release of the day, read once (a subquery the planner pulls up would ask it a row at a time)
  r AS MATERIALIZED (SELECT current_release(int4range(d.day, d.day, '[]')) AS rel FROM d),
  g AS (SELECT mn.id, mn.map_id, mn.goal FROM map_nodes mn
         WHERE mn.map_id = ANY (p_maps) AND mn.map_id IN (SELECT ms.map_id FROM maps_shown(p_user) ms) AND mn.goal IS NOT NULL AND mn.merged_into_id IS NULL),
  ns AS MATERIALIZED (SELECT * FROM nodes_seen(p_user, ARRAY(SELECT g.id FROM g))),
  that_day AS (SELECT l.list_id AS id, l.place_id, l.work_id FROM d CROSS JOIN LATERAL node_lists(ARRAY(SELECT g.id FROM g), int4range(d.day, d.day, '[]')) l),
  stands AS (
    SELECT t.id, min(CASE coalesce(crr.access, 'ordinary') WHEN 'ordinary' THEN 0 WHEN 'expedition' THEN 1 ELSE 2 END) AS r
      FROM that_day t CROSS JOIN d CROSS JOIN r
      LEFT JOIN LATERAL (SELECT t.place_id AS at_id WHERE t.place_id IS NOT NULL
                         UNION ALL
                         SELECT wv.place_id FROM work_venues wv WHERE wv.work_id = t.work_id AND wv.days @> d.day) a ON true
      LEFT JOIN place_canon pc ON pc.place_id = a.at_id AND pc.release_id = r.rel AND pc.listing = 'offered' AND pc.days @> d.day
      LEFT JOIN canon_region_releases crr ON crr.release_id = pc.release_id AND crr.region_id = pc.region_id
     GROUP BY t.id),
  before AS (
    SELECT l.list_id AS id, l.place_id, l.work_id
      FROM d CROSS JOIN LATERAL node_lists(ARRAY(SELECT g.id FROM g WHERE g.id NOT IN (SELECT s.id FROM stands s)), int4range(NULL, d.day)) l),
  gone AS (
    SELECT DISTINCT b.id FROM before b CROSS JOIN d
     WHERE NOT EXISTS (SELECT 1 FROM places p WHERE p.id = b.place_id AND p.stood_days && int4range(d.day, NULL))
       AND NOT EXISTS (SELECT 1 FROM work_venues wv WHERE wv.work_id = b.work_id AND wv.days && int4range(d.day, NULL))),
  lines AS (
    SELECT g.map_id, g.goal, CASE s.r WHEN 0 THEN 'ordinary' WHEN 1 THEN 'expedition' WHEN 2 THEN 'closed' ELSE 'gone' END AS line,
           ns.seen > 0 AS seen, ns.wild
      FROM g JOIN ns ON ns.node_id = g.id LEFT JOIN stands s ON s.id = g.id
     WHERE s.id IS NOT NULL OR g.id IN (SELECT gone.id FROM gone))
  SELECT l.map_id, l.goal, l.line, (count(*) FILTER (WHERE l.seen))::int, count(*)::int,
         CASE WHEN bool_or(l.wild IS NOT NULL) THEN (count(*) FILTER (WHERE l.wild > 0))::int END
    FROM lines l
   GROUP BY l.map_id, l.goal, l.line
   ORDER BY l.map_id, l.goal, array_position(ARRAY['ordinary', 'expedition', 'closed', 'gone'], l.line)
$$;

-- A map's sighting scope as its page states it ("counts wild sightings in Kenya and Tanzania"): whether it counts only
-- sightings known wild, and the regions it counts them in, each by its key with the name it goes by (a canon region's
-- in the latest release that holds it, a view's region's own). No row: the map counts every sighting, anywhere, or the
-- reader (p_user) may not see the map (maps_shown()).
CREATE OR REPLACE FUNCTION map_scope(p_map smallint, p_user int DEFAULT NULL) RETURNS TABLE (wild boolean, region_key_ids int[], region_names text[])
LANGUAGE sql STABLE AS $$
  SELECT m.scope_wild, coalesce(array_agg(x.id ORDER BY x.nm, x.id) FILTER (WHERE x.id IS NOT NULL), '{}'),
         coalesce(array_agg(x.nm ORDER BY x.nm, x.id) FILTER (WHERE x.id IS NOT NULL), '{}')
    FROM maps m
    LEFT JOIN LATERAL (SELECT rk.id, coalesce(canon_region_name(rk.canon_region_id), (SELECT r.name FROM regions r WHERE r.id = rk.region_id), rk.label) AS nm
                         FROM map_scope_regions sr JOIN region_keys rk ON rk.id = sr.region_key_id WHERE sr.map_id = m.id) x ON true
   WHERE m.id = p_map AND m.id IN (SELECT ms.map_id FROM maps_shown(p_user) ms)
   GROUP BY m.scope_wild
  HAVING m.scope_wild OR count(x.id) > 0
$$;

-- A region's slice of a map (#911): the map's goals with a subject in the region today (a place the region lists, a
-- class placed in it, a work at a venue it lists: key_places()), per level, each counted twice, since "close the Big
-- Five" and "my list for Tanzania" are both a traveller's questions: seen anywhere and seen here (nodes_seen(), the
-- rule the map's closing and a node's page read: Gothic architecture seen at Cologne Cathedral is seen anywhere and not
-- here in a slice of France; who saw the Buddhas of Bamiyan before 2001 has seen Gandhara art anywhere and here in
-- Afghanistan). The region is named as a traveller's count names it, by the reference the tick readers take: a region
-- key (a view's region or a canon region), or a country under a point of view (p_country, p_pov, with no key: Crimea's
-- slice under Ukraine's view and under Russia's). n is the goals the slice holds; a node is never closed. A map the
-- traveller, its reader, may not see has no slice (maps_shown()).
CREATE OR REPLACE FUNCTION map_slice(p_user int, p_map smallint, p_key int, p_country text DEFAULT NULL, p_pov smallint DEFAULT NULL)
RETURNS TABLE (level smallint, n int, seen_anywhere int, seen_here int)
LANGUAGE sql STABLE AS $$
  WITH g AS (SELECT mn.id, mn.goal FROM map_nodes mn
              WHERE mn.map_id = p_map AND mn.map_id IN (SELECT ms.map_id FROM maps_shown(p_user) ms) AND mn.goal IS NOT NULL AND mn.merged_into_id IS NULL),
  k AS MATERIALIZED (SELECT kp.place_id FROM key_places(p_key, NULL, p_country, p_pov) kp),
  -- the goals listing a place the region lists or a work at a venue it lists, asked of those subjects alone
  there AS (
    SELECT DISTINCT x.list_id AS id
      FROM node_lists(ARRAY(SELECT g.id FROM g), NULL, ARRAY(SELECT k.place_id FROM k),
                      ARRAY(SELECT DISTINCT wv.work_id FROM work_venues wv WHERE wv.days @> (SELECT today_day()) AND wv.place_id IN (SELECT k.place_id FROM k))) x),
  ns AS MATERIALIZED (SELECT * FROM nodes_seen(p_user, ARRAY(SELECT there.id FROM there), p_key, p_country, p_pov))
  SELECT g.goal, count(*)::int, (count(*) FILTER (WHERE ns.seen > 0))::int, (count(*) FILTER (WHERE ns.here > 0))::int
    FROM g JOIN ns ON ns.node_id = g.id
   GROUP BY g.goal
   ORDER BY g.goal
$$;

-- What a map's editor and its curators are shown of its data, never a traveller (#911): a representative the catalogue
-- lacks (representative_absent: Chartres Cathedral named before it arrives, or still waiting), a coverage finding for
-- curators; one the catalogue holds that its node counts on no day (representative_not_counted: a statement changed
-- since it was written moved it off the node), which the editor moves or drops; and a goal no subject has ever stood at
-- (goal_empty), the editor's defect.
CREATE OR REPLACE FUNCTION map_findings(p_map smallint)
RETURNS TABLE (node_id int, finding text, ord smallint, item text, place_id int, work_id int)
LANGUAGE sql STABLE AS $$
  WITH s AS MATERIALIZED (
    SELECT r.node_id, r.ord, x.place_id, x.work_id FROM map_representatives r
     CROSS JOIN LATERAL representative_subjects(r.item, r.place_id, r.work_id) x WHERE r.map_id = p_map),
  -- the entries' subjects their nodes list on some day, and the goals listing any, each read once (node_lists())
  listed AS MATERIALIZED (
    SELECT DISTINCT l.list_id, coalesce(l.place_id, -l.work_id) AS subject
      FROM node_lists(ARRAY(SELECT DISTINCT s.node_id FROM s), '(,)', ARRAY(SELECT DISTINCT s.place_id FROM s WHERE s.place_id IS NOT NULL),
                      ARRAY(SELECT DISTINCT s.work_id FROM s WHERE s.work_id IS NOT NULL)) l),
  g AS (SELECT mn.id FROM map_nodes mn WHERE mn.map_id = p_map AND mn.goal IS NOT NULL AND mn.merged_into_id IS NULL),
  goals_listed AS MATERIALIZED (SELECT DISTINCT l.list_id FROM node_lists(ARRAY(SELECT g.id FROM g), '(,)') l)
  SELECT r.node_id,
         CASE WHEN EXISTS (SELECT 1 FROM s WHERE s.node_id = r.node_id AND s.ord = r.ord
                              AND EXISTS (SELECT 1 FROM offered_subject_kinds(s.place_id, s.work_id, '(,)')))
              THEN 'representative_not_counted' ELSE 'representative_absent' END,
         r.ord, r.item::text, r.place_id, r.work_id
    FROM map_representatives r
   WHERE r.map_id = p_map
     AND NOT EXISTS (SELECT 1 FROM s WHERE s.node_id = r.node_id AND s.ord = r.ord
                        AND (s.node_id, coalesce(s.place_id, -s.work_id)) IN (SELECT listed.list_id, listed.subject FROM listed))
  UNION ALL
  SELECT g.id, 'goal_empty', NULL, NULL, NULL, NULL FROM g WHERE g.id NOT IN (SELECT goals_listed.list_id FROM goals_listed)
$$;

-- What is worth seeing in a region (#911), the region named as a traveller's count names it, by the reference the tick
-- readers take (key_places(): a view's region or a canon region by its key, or a country under a point of view, so the
-- canon's Germany and Crimea under either view have theirs), across every map the reader may see (maps_shown()): a line
-- per node, its representatives composed today (node_compositions) the region lists today (a work at its
-- venue there), and a line per class object the region lists or holds a place of: the class itself, where its own
-- placement lists it here (puffins placed in Iceland, the region's experience before any spot is known), and its
-- places here that are one of it (member: Noratus, a field of khachkars) or where one is seen (seen_here: Látrabjarg),
-- each one representative standing here. Lines rank by goal level (1, then 2, then a node with no goal and a class),
-- then by how many of their places stand in the region, then by the share of their places that stand there, so a class
-- with a spot here ranks above one placed here alone; a place goes to its first line only, a line left with none
-- drops, and p_limit lines are given across all maps, one budget.
CREATE OR REPLACE FUNCTION region_suggestions(p_key int, p_limit int, p_country text DEFAULT NULL, p_pov smallint DEFAULT NULL,
                                              p_user int DEFAULT NULL)
RETURNS TABLE (line int, map_id smallint, node_id int, class_id int, place_id int, work_id int)
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE
  here AS MATERIALIZED (SELECT DISTINCT kp.place_id FROM key_places(p_key, NULL, p_country, p_pov) kp),
  here_works AS MATERIALIZED (
    SELECT DISTINCT wv.work_id FROM work_venues wv WHERE wv.place_id IN (SELECT here.place_id FROM here) AND wv.days @> (SELECT today_day())),
  -- the nodes whose own lists name a subject standing here, and every node up their trees: those that may pass it on
  named AS (
    SELECT r.node_id FROM map_representatives r JOIN own_items o ON o.item = r.item
     WHERE o.place_id IN (SELECT here.place_id FROM here) OR o.work_id IN (SELECT here_works.work_id FROM here_works)
    UNION
    SELECT r.node_id FROM map_representatives r JOIN places p ON p.id = r.place_id
     WHERE coalesce(p.merged_into_id, p.id) IN (SELECT here.place_id FROM here)
    UNION
    SELECT r.node_id FROM map_representatives r JOIN works w ON w.id = r.work_id
     WHERE coalesce(w.merged_into_id, w.id) IN (SELECT here_works.work_id FROM here_works)),
  up (node_id, depth) AS (SELECT named.node_id, 0 FROM named
                          UNION
                          SELECT t.parent_id, up.depth + 1 FROM up JOIN map_tree t ON t.node_id = up.node_id
                           WHERE up.depth < map_depth_max()),
  cand AS (SELECT DISTINCT mn.id, mn.map_id, mn.goal FROM up JOIN map_nodes mn ON mn.id = up.node_id AND mn.merged_into_id IS NULL
            WHERE mn.map_id IN (SELECT ms.map_id FROM maps_shown(p_user) ms)),
  classes AS (
    SELECT c.id FROM places c WHERE c.is_class AND c.id IN (SELECT here.place_id FROM here)
    UNION
    SELECT s.value_place_id FROM shown_claims s JOIN places c ON c.id = s.value_place_id AND c.is_class
     WHERE s.place_id IN (SELECT here.place_id FROM here) AND s.work_id IS NULL AND s.field = 'part_of'
       AND s.role IN ('member', 'seen_here') AND s.shown_days @> (SELECT today_day())
       AND EXISTS (SELECT 1 FROM offered_subject_kinds(c.id, NULL))),
  rows_ AS MATERIALIZED (
    SELECT c.map_id, c.id AS node_id, NULL::int AS class_id, c.goal, x.ord, x.place_id, x.work_id,
           x.place_id IN (SELECT here.place_id FROM here) OR x.work_id IN (SELECT here_works.work_id FROM here_works) AS is_here
      FROM cand c JOIN node_compositions x ON x.node_id = c.id AND x.days @> (SELECT today_day())
    UNION ALL
    SELECT NULL::smallint, NULL::int, cl.id, NULL::smallint, NULL::int, s.place_id, NULL::int, s.place_id IN (SELECT here.place_id FROM here)
      FROM classes cl
      JOIN shown_claims s ON s.place_id = ANY (ARRAY(SELECT c.place_id FROM claim_versions v JOIN claims c ON c.id = v.claim_id
                                                     WHERE v.value_place_id = cl.id AND v.field = 'part_of' AND v.retracted_at IS NULL))
                         AND s.work_id IS NULL AND s.field = 'part_of' AND s.value_place_id = cl.id
                         AND s.role IN ('member', 'seen_here') AND s.shown_days @> (SELECT today_day())
     WHERE EXISTS (SELECT 1 FROM offered_subject_kinds(s.place_id, NULL))
    UNION ALL
    SELECT NULL::smallint, NULL::int, cl.id, NULL::smallint, NULL::int, cl.id, NULL::int, true
      FROM classes cl WHERE cl.id IN (SELECT here.place_id FROM here)),
  ranked AS (
    SELECT x.map_id, x.node_id, x.class_id,
           row_number() OVER (ORDER BY x.goal NULLS LAST, x.here_n DESC, x.here_n::numeric / x.all_n DESC,
                                       x.map_id NULLS LAST, x.node_id NULLS LAST, x.class_id) AS o
      FROM (SELECT y.map_id, y.node_id, y.class_id, y.goal,
                   count(DISTINCT coalesce(y.place_id, -y.work_id)) FILTER (WHERE y.is_here) AS here_n,
                   count(DISTINCT coalesce(y.place_id, -y.work_id)) AS all_n
              FROM rows_ y GROUP BY y.map_id, y.node_id, y.class_id, y.goal) x
     WHERE x.here_n > 0),
  -- each place under its first line
  firsts AS (
    SELECT DISTINCT ON (coalesce(y.place_id, -y.work_id)) r.o, y.ord, y.place_id, y.work_id
      FROM ranked r JOIN rows_ y ON y.is_here AND y.node_id IS NOT DISTINCT FROM r.node_id AND y.class_id IS NOT DISTINCT FROM r.class_id
     ORDER BY coalesce(y.place_id, -y.work_id), r.o),
  kept AS (SELECT f.*, dense_rank() OVER (ORDER BY f.o) AS line FROM firsts f)
  SELECT k.line::int, r.map_id, r.node_id, r.class_id, k.place_id, k.work_id
    FROM kept k JOIN ranked r ON r.o = k.o
   WHERE k.line <= p_limit
   ORDER BY k.line, k.ord NULLS LAST, k.place_id, k.work_id
$$;

-- A map's top scales: its scales with no scale above them in the tree (Mesopotamia's chronology at the top; the
-- Italian Renaissance under the Renaissance, which is no scale), each with every node down its periods.
CREATE OR REPLACE FUNCTION map_scale_periods(p_map smallint) RETURNS TABLE (top_id int, node_id int, parent_id int, is_scale boolean, years int8range)
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE
  top AS (SELECT k.id FROM map_nodes k
           WHERE k.map_id = p_map AND k.is_scale AND k.merged_into_id IS NULL
             AND NOT EXISTS (SELECT 1 FROM map_tree t JOIN map_nodes p ON p.id = t.parent_id AND p.is_scale WHERE t.node_id = k.id)),
  d (top_id, node_id, parent_id, is_scale, years, depth) AS (
    SELECT top.id, c.id, t.parent_id, c.is_scale, c.years, 1 FROM top JOIN map_tree t ON t.parent_id = top.id
      JOIN map_nodes c ON c.id = t.node_id AND c.merged_into_id IS NULL
    UNION ALL
    SELECT d.top_id, c.id, t.parent_id, c.is_scale, c.years, d.depth + 1 FROM d JOIN map_tree t ON t.parent_id = d.node_id
      JOIN map_nodes c ON c.id = t.node_id AND c.merged_into_id IS NULL
     WHERE d.is_scale AND d.depth < map_depth_max())
  SELECT d.top_id, d.node_id, d.parent_id, d.is_scale, d.years FROM d
$$;

-- A year on a map's scales: each top scale's deepest periods holding it ("-3100: Egypt's Predynastic Period, Sumer's
-- Uruk period"; "1503: the High Renaissance").
CREATE OR REPLACE FUNCTION scale_at(p_map smallint, p_year text) RETURNS TABLE (scale_id int, node_id int)
LANGUAGE sql STABLE AS $$
  WITH y AS (SELECT edtf_years(p_year, p_year) AS years),
  d AS (SELECT sp.* FROM map_scale_periods(p_map) sp, y WHERE sp.years && y.years)
  SELECT d.top_id, d.node_id FROM d
   WHERE NOT (d.is_scale AND EXISTS (SELECT 1 FROM d c WHERE c.parent_id = d.node_id))
$$;

-- What stands beside a node: on its scale, the periods before and after it (the High Renaissance between the Early
-- Renaissance and Mannerism); and where the map has several top scales, the deepest periods of the others that share
-- more than a boundary year with it (Egypt's Early Dynastic Period beside Mesopotamia's Jemdet Nasr and Early Dynastic
-- periods).
CREATE OR REPLACE FUNCTION node_beside(p_node int) RETURNS TABLE (node_id int, relation text)
LANGUAGE sql STABLE AS $$
  WITH n AS (SELECT mn.*, t.parent_id FROM map_nodes mn LEFT JOIN map_tree t ON t.node_id = mn.id WHERE mn.id = p_node),
  sp AS MATERIALIZED (SELECT x.* FROM n CROSS JOIN LATERAL map_scale_periods(n.map_id) x),
  sib AS (SELECT s.node_id AS id, CASE WHEN lower(s.years) < lower(n.years) THEN 'earlier' ELSE 'later' END AS relation
            FROM n JOIN sp s ON s.parent_id = n.parent_id
           WHERE s.node_id <> n.id AND s.years IS NOT NULL AND n.years IS NOT NULL),
  other AS (SELECT c.node_id AS id, 'same time'::text AS relation
              FROM n JOIN sp tn ON tn.node_id = n.id
              JOIN sp c ON c.top_id <> tn.top_id
             WHERE upper(c.years * n.years) - lower(c.years * n.years) > 1
               AND NOT (c.is_scale AND EXISTS (SELECT 1 FROM sp d WHERE d.parent_id = c.node_id
                                                  AND upper(d.years * n.years) - lower(d.years * n.years) > 1)))
  SELECT id, relation FROM sib UNION SELECT id, relation FROM other
$$;

-- A node's countries under a point of view, read from its labels' regions (#912: "regions as canon groupings, never a
-- country"): the countries of their ground in the live release (key_ground()). Brick Gothic's Northern Germany, Poland and Scandinavia are DE, PL and DK under the canon's view, as the fixture
-- resolves them.
CREATE OR REPLACE FUNCTION node_countries(p_node int, p_pov smallint DEFAULT NULL) RETURNS TABLE (country_id smallint)
LANGUAGE sql STABLE AS $$
  SELECT DISTINCT c.country_id
    FROM node_region_keys(p_node) nk CROSS JOIN LATERAL key_ground(nk.region_key_id) g
   CROSS JOIN LATERAL region_countries(current_release(), g.region_id, coalesce(p_pov, neutral_pov())) c
   WHERE c.country_id IS NOT NULL
$$;

-- How a map is drawn, as its own data says (the maintainer's direction): every standing node with its container and
-- the editor's reason, its edges of every kind with theirs, its dates as written and as years or its window of the
-- year (map_nodes.season, in its map's axis), whether it is a scale
-- or bounded, its terms with their labels and credits, its region labels and what each is resolved to, and its name,
-- gloss and article in the reader's languages. A traveller is drawn a term only where it has a label (map_text()); a
-- curator (p_drafts) every term. A tree, a timeline and a table are three drawings of these rows, of a map the reader
-- (p_user) may see (maps_shown()).
CREATE OR REPLACE FUNCTION map_draw(p_map smallint, p_langs text[] DEFAULT '{}', p_drafts boolean DEFAULT false, p_user int DEFAULT NULL)
RETURNS TABLE (node_id int, key text, item text, parent_id int, parent_why text, name text, name_lang text, gloss text,
               gloss_lang text, article text, article_lang text, valid_from text, valid_until text, first_year bigint,
               last_year bigint, season text, is_scale boolean, bounded boolean, terms jsonb, edges jsonb, regions jsonb)
LANGUAGE sql STABLE AS $$
  SELECT n.id, n.key, n.item, tr.parent_id, tr.why, nm.txt, nm.lang, gl.txt, gl.lang, ar.txt, ar.lang,
         n.valid_from, n.valid_until, lower(n.years), upper(n.years) - 1, n.season, n.is_scale, n.bounded,
         (SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('vocab', nt.vocab, 'term', nt.term, 'label', lb.txt, 'value', nt.value,
                                                                'credit', t.credit, 'licence', t.licence, 'asks', nullif(t.asks, false)))
                           ORDER BY nt.vocab, nt.term, nt.value)
            FROM map_node_terms nt JOIN map_terms t ON t.map_id = nt.map_id AND t.vocab = nt.vocab AND t.term = nt.term
            LEFT JOIN LATERAL map_text(nt.map_id, NULL, nt.vocab, nt.term, p_langs, 'name', p_drafts) lb ON true
           WHERE nt.node_id = n.id AND nt.vocab <> 'region' AND (p_drafts OR lb.txt IS NOT NULL)),
         (SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('kind', e.kind, 'label', lb.txt, 'target', e.target_id, 'why', e.why))
                           ORDER BY e.kind, e.target_id)
            FROM map_edges e JOIN map_terms t ON t.map_id = e.map_id AND t.vocab = 'link' AND t.term = e.kind AND NOT t.tree
            LEFT JOIN LATERAL map_text(e.map_id, NULL, 'link', e.kind, p_langs, 'name', p_drafts) lb ON true
           WHERE e.node_id = n.id),
         (SELECT jsonb_agg(jsonb_build_object('label', nt.term, 'key', t.region_key_id) ORDER BY nt.term)
            FROM map_node_terms nt JOIN map_terms t ON t.map_id = nt.map_id AND t.vocab = 'region' AND t.term = nt.term
           WHERE nt.node_id = n.id AND nt.vocab = 'region')
    FROM map_nodes n
    LEFT JOIN map_tree tr ON tr.node_id = n.id
    LEFT JOIN LATERAL map_text(n.map_id, n.id, NULL, NULL, p_langs, 'name') nm ON true
    LEFT JOIN LATERAL map_text(n.map_id, n.id, NULL, NULL, p_langs, 'gloss', p_drafts) gl ON true
    LEFT JOIN LATERAL map_text(n.map_id, n.id, NULL, NULL, p_langs, 'article') ar ON true
   WHERE n.map_id = p_map AND n.merged_into_id IS NULL AND n.map_id IN (SELECT ms.map_id FROM maps_shown(p_user) ms)
$$;

-- The subjects a map leaves out (#912's "the rows the source does not describe", #914's "the finds it cannot
-- place"): every subject its feeds read (feed_read_kinds()) that sits at none of its nodes, with the kinds it is read
-- in and what it carries under the map's feeds, each with the map's answer. A curator's list, by kind; the model
-- guesses nothing: a work with no movement is listed here, never placed by its date and country (#913), and the
-- Messel Pit, with no period on Wikidata, until a curator states its Eocene.
CREATE OR REPLACE FUNCTION map_uncovered(p_map smallint)
RETURNS TABLE (place_id int, work_id int, kinds smallint[], carries text)
LANGUAGE sql STABLE AS $$
  WITH cand AS (SELECT DISTINCT m.place_id, NULL::int AS work_id FROM memberships m
                UNION
                SELECT DISTINCT NULL::int, wv.work_id FROM work_venues wv),
  subj AS (SELECT c.place_id, c.work_id, array_agg(k.kind_id::smallint ORDER BY k.kind_id) AS kinds
             FROM cand c CROSS JOIN LATERAL feed_read_kinds(p_map, NULL, c.place_id, c.work_id) k
            WHERE NOT EXISTS (SELECT 1 FROM node_subjects ns JOIN map_nodes n ON n.id = ns.node_id AND n.map_id = p_map
                               WHERE ns.place_id IS NOT DISTINCT FROM c.place_id AND ns.work_id IS NOT DISTINCT FROM c.work_id)
            GROUP BY c.place_id, c.work_id)
  SELECT s.place_id, s.work_id, s.kinds,
         (SELECT string_agg(DISTINCT sc.role || ':' || coalesce(sc.value_item, 'node') || ':' || coalesce(mv.refused, 'unanswered'), ',')
            FROM shown_claims sc JOIN map_feeds f ON f.map_id = p_map AND f.feed = sc.role
            LEFT JOIN map_values mv ON mv.map_id = p_map AND mv.feed = sc.role AND mv.item = sc.value_item
           WHERE sc.field = 'classified_as' AND sc.shown_days @> (SELECT today_day())
             AND sc.place_id IS NOT DISTINCT FROM s.place_id AND sc.work_id IS NOT DISTINCT FROM s.work_id
             AND EXISTS (SELECT 1 FROM feed_read_kinds(p_map, f.feed, s.place_id, s.work_id)))
    FROM subj s
$$;

-- How much of each kind a map covers: the subjects its feeds read, by the kinds they are read in (a work by its
-- venue's: the Louvre's paintings under Art Museums), and how many of them sit at a node.
CREATE OR REPLACE FUNCTION map_coverage(p_map smallint)
RETURNS TABLE (kind_id smallint, subjects int, placed int)
LANGUAGE sql STABLE AS $$
  WITH cand AS (SELECT DISTINCT m.place_id, NULL::int AS work_id FROM memberships m
                UNION
                SELECT DISTINCT NULL::int, wv.work_id FROM work_venues wv),
  o AS (SELECT k.kind_id, c.place_id, c.work_id,
               EXISTS (SELECT 1 FROM node_subjects ns JOIN map_nodes n ON n.id = ns.node_id AND n.map_id = p_map
                        WHERE ns.place_id IS NOT DISTINCT FROM c.place_id AND ns.work_id IS NOT DISTINCT FROM c.work_id) AS placed
          FROM cand c CROSS JOIN LATERAL feed_read_kinds(p_map, NULL, c.place_id, c.work_id) k)
  SELECT o.kind_id::smallint, count(DISTINCT coalesce(o.place_id, -o.work_id))::int,
         count(DISTINCT coalesce(o.place_id, -o.work_id)) FILTER (WHERE o.placed)::int
    FROM o GROUP BY o.kind_id
$$;
