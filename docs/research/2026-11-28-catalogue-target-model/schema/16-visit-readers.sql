-- model.sql § 16, what a traveller has been to and how much of it: live visits, visited places, the progress of a
--   walk and of a whole; each a read of the traveller's stored rows beside the rule that derives it.

-- A traveller's state row (traveller_state) with the basis it names: the ground their stored rows were derived under,
-- the one row every read of a traveller's stored state starts from. A derivation replaces the traveller's rows and this
-- row in one transaction, so a read takes the rows and their ground whole: the ones before it until it commits.
CREATE OR REPLACE FUNCTION traveller_basis(p_user int)
RETURNS TABLE (user_id int, basis_id int, release_id smallint, day int, epoch bigint, povs smallint[], povs_same smallint[])
LANGUAGE sql STABLE AS $$
  SELECT s.user_id, b.id, b.release_id, b.day, b.epoch, b.povs, b.povs_same
    FROM traveller_state s JOIN traveller_bases b ON b.id = s.basis_id WHERE s.user_id = p_user $$;

-- The release a traveller's stored rows read on the day p_day: the release of their basis's stretch holding the day, so
-- a dated read pairs the rows with the release they were derived in, and never with today's while the pass has not
-- reached the traveller (the map of a day, its countries, the tile drawn under it); for a traveller with no rows, the
-- release that speaks for the day.
CREATE OR REPLACE FUNCTION traveller_release_on(p_user int, p_day int) RETURNS smallint
LANGUAGE sql STABLE AS $$
  SELECT coalesce((SELECT x.release_id FROM traveller_state s JOIN traveller_basis_stretches x ON x.basis_id = s.basis_id AND x.days @> p_day
                    WHERE s.user_id = p_user),
                  current_release(int4range(p_day, p_day + 1))) $$;

-- The points of view a traveller's screens may pick now: the canon's and those their basis holds (povs, povs_same). A
-- view made pickable appears for a traveller when the pass reaches them, as a release does.
CREATE OR REPLACE FUNCTION traveller_povs(p_user int) RETURNS TABLE (pov_id smallint)
LANGUAGE sql STABLE AS $$
  SELECT neutral_pov() FROM traveller_basis(p_user) t
  UNION
  SELECT p FROM traveller_basis(p_user) t CROSS JOIN LATERAL unnest(t.povs || t.povs_same) p $$;

-- Whether a read of the traveller p_user under the point of view p_pov (the canon's when NULL) is one their stored rows
-- answer: a view their basis holds neither way is refused, never derived, since no screen offers it (traveller_povs());
-- a traveller with no rows reads none. It takes the traveller, not their basis's views, so a reader calls it on its
-- parameters alone, a test the plan makes once and never on another traveller's basis.
CREATE OR REPLACE FUNCTION traveller_pov_held(p_user int, p_pov smallint) RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
BEGIN
  IF p_pov IS NULL OR p_pov = neutral_pov()
     OR NOT EXISTS (SELECT 1 FROM traveller_basis(p_user) t WHERE NOT (p_pov = ANY (t.povs || t.povs_same))) THEN
    RETURN true;
  END IF;
  RAISE EXCEPTION 'point of view % is not one this traveller''s rows hold: a screen offers those traveller_povs() names', p_pov
    USING ERRCODE = 'invalid_parameter_value';
END $$;

-- live_visits' groups, derived from a traveller's visits (p_visits: those only, every one when NULL): the one statement
-- of how ticks group, which fills the stored ticks (traveller_ticks). A visit's place is probed by its key, one
-- subquery a visit, so no join the planner would hash reads every place of the catalogue to answer a traveller's few.
CREATE OR REPLACE FUNCTION visit_groups(p_user int, p_visits int[])
RETURNS TABLE (id int, visit_ids int[], place_id int, work_id int, seen_work_id int)
LANGUAGE sql STABLE AS $$
  WITH vs AS (
    SELECT v.id, v.marked_at, v.region_key_id, v.country_id, v.country_pov_id, v.own_point_location, v.work_id,
           (SELECT coalesce(p.merged_into_id, p.id) FROM places p WHERE p.id = v.place_id) AS place_id
      FROM visits v WHERE v.user_id = p_user AND (p_visits IS NULL OR v.id = ANY (p_visits))),
  -- the work a ticked place is: one handed over to it (the latest undone by none, while no source's record of the place
  -- is left: a traveller's report keeps no place a place, and its record marks nothing, mark_records()), else one it is
  -- one object with
  cand AS (
    SELECT q.id, m.to_work_id AS work_id, 0 AS pref, m.moved_at AS at, m.id AS ord
      FROM vs q JOIN identifier_moves m ON m.from_place_id = q.place_id AND m.cause = 'hand_over' AND m.undone_at IS NULL
     WHERE NOT EXISTS (SELECT 1 FROM records r JOIN sources so ON so.id = r.source_id
                        WHERE r.place_id = m.from_place_id AND so.role IS DISTINCT FROM 'traveller')
    UNION ALL
    SELECT q.id, t.work_id, 1, NULL::timestamptz, t.work_id FROM vs q JOIN place_work_ties t ON t.place_id = q.place_id),
  h AS (SELECT DISTINCT ON (c.id) c.id, c.work_id FROM cand c ORDER BY c.id, c.pref, c.at DESC NULLS LAST, c.ord DESC),
  x AS (
    SELECT q.*, CASE WHEN h.work_id IS NULL THEN q.place_id END AS tick_place,
           (SELECT coalesce(w.merged_into_id, w.id) FROM works w WHERE w.id = coalesce(h.work_id, q.work_id)) AS tick_work
      FROM vs q LEFT JOIN h ON h.id = q.id),
  g AS (
    SELECT x.tick_place, x.tick_work, array_agg(x.id ORDER BY x.marked_at, x.id) AS ids FROM x
     GROUP BY x.tick_place, x.tick_work, x.region_key_id, x.country_id, x.country_pov_id, x.own_point_location)
  SELECT g.ids[1], g.ids, g.tick_place, g.tick_work,
         coalesce(g.tick_work,
                  (SELECT min(coalesce(o.merged_into_id, o.id))
                     FROM shown_claims s JOIN places f ON f.id = s.value_place_id
                     JOIN place_work_ties t ON t.place_id = coalesce(f.merged_into_id, f.id) JOIN works o ON o.id = t.work_id
                    WHERE s.place_id = g.tick_place AND s.work_id IS NULL AND s.field = 'part_of' AND s.role = 'copy'))
    FROM g
$$;

-- The visits as a reader counts them: one per traveller and referent. A visit on a folded place or work is on
-- its survivor, so two ticks of one traveller on two places merged since are one visit, which reads both
-- (ADR-0202 d5: the Trevi Fountain and its duplicate): id is the earliest tick, visit_ids every tick of the group,
-- whose trips are all the visit's, and its notes, rating and mark are visit_merge()'s. A tick on a place handed over to
-- a work, every record of it with it, is a sighting of the work (#2278: the Perseus), and so is one on a place
-- that is one object with a work (place_work_ties, the Pergamon Altar ticked as a place and seen as a work
-- is one visit). seen_work_id is the work a sighting counts as seen (#1733, #2081, ADR-0145): the work itself, every impression
-- or cast of it at any venue being that one work (ADR-0225 d26: any Great Wave is the Great Wave); or, for a tick on a
-- cast standing as a place, the work its cast group is one object with (a part_of of the role copy, ADR-0225 d24: the
-- cast of The Thinker in Buenos Aires is The Thinker seen). That part_of is the one statement of "this is a cast of":
-- copy_of says a work of its own, a copy by another hand (the Prado's Mona Lisa is not the Louvre's) or a version by
-- its maker (role version: Dance (I) is not Dance II), and makes nothing seen. A region is read through its key;
-- a country tick is keyed by its point of view too (Cyprus under Cyprus's view and under the canon's are two
-- ticks). Every visit reader reads this view, through visited_places where a tick visits more than its own place;
-- putVisit writes the survivor. Read from the traveller's stored rows (traveller_ticks, derived by
-- visit_groups()); the group's earliest visit holds the referent, the mark, the own point and the country. The visit is
-- joined by its traveller as well as its id, so a read of one traveller's ticks of a kind (their country ticks) finds
-- their visits by the traveller's own indexes (visits_one_per_country) and never reads every traveller's.
CREATE OR REPLACE VIEW live_visits AS
SELECT t.id, t.user_id, t.place_id, t.work_id, k.region_id,
       v.own_point_name, v.own_point_location, v.marked_at,
       (SELECT o.region_change_id FROM visits o WHERE o.id = ANY (t.visit_ids) AND o.region_change_id IS NOT NULL
         ORDER BY o.marked_at, o.id LIMIT 1) AS region_change_id,
       k.canon_region_id, v.country_id, v.country_pov_id, v.country_release_id,
       v.region_key_id, v.own_point_radius_m, t.visit_ids,
       (SELECT m.notes FROM visit_merge(t.visit_ids) m) AS notes,
       (SELECT m.rating FROM visit_merge(t.visit_ids) m) AS rating,
       t.seen_work_id
  FROM traveller_ticks t
  JOIN visits v ON v.id = t.id AND v.user_id = t.user_id
  LEFT JOIN region_keys k ON k.id = v.region_key_id;

-- What a traveller has been to: the one reader of what a tick on a place visits (ADR-0218 d10, ADR-0206 d1, #2125).
-- Each place a tick names; each place the ticked place lies within, by any basis but mutual (a tick at Old Faithful is
-- a visit to Yellowstone, one on the Alexander Column a visit to Palace Square); the inner place of a ticked one where
-- the inner is seen only inside (only_inside: a tick on the Archäologische Zone is a visit to the Praetorium of
-- Cologne), never another (a tick on Palace Square is no visit to the column); a pair of equal
-- outlines no curator has answered (basis mutual) carries nothing either way, since one of the two may be a source's
-- error: a day at Villa d'Este never counts Villa Adriana, given one outline of Tivoli, and a walk round Castel
-- Sant'Angelo counts the national museum inside it only once a curator says it is seen only inside (#2125); and every whole
-- above any of these, at every level its walk reaches (whole_leaves: a fort of Hadrian's Wall visits the Wall and the
-- Frontiers of the Roman Empire), while the part is one of it today (a fort taken off the list visits it no more); a
-- whole that is itself a part, reached, visits every whole holding all of its parts (a tick on Hadrian's Wall itself
-- visits the Frontiers, which hold its forts, the Wall being no leaf of them). A pair a curator answered as two places (the pair question's 'unrelated') carries
-- nothing. A work seen is a visit to the place that is one object with it (place_work_ties: the Pergamon Altar seen
-- visits the Pergamon Altar, The Thinker seen at the Musée Rodin visits The Thinker's cast group), read from there as
-- a tick on that place; its venue is a visit of its own, which the visit writer adds (ADR-0219 d2). ticked_id is the
-- ticked place a row is reached from, the place itself for its own tick, and visit_ids that
-- tick's visits; a place reached more than one way has a row for each. A container is visited, never a part of it: its
-- k of N reads its own leaves (whole_progress()). The paint reads the ticks themselves (visit_ground() reads
-- live_visits), since a place reached is no ground stood on: Old Faithful paints Wyoming, never Montana, and a whole
-- marks no region (ADR-0206 d7). The rule, derived from a traveller's ticks (p_ticks: those only, every one when
-- NULL) on the day p_day, which fills the stored reach (traveller_reach); tick_id is the tick a row is reached from.
CREATE OR REPLACE FUNCTION reach_of(p_user int, p_day int, p_ticks int[])
RETURNS TABLE (tick_id int, place_id int, ticked_id int)
LANGUAGE sql STABLE AS $$
  WITH ticked AS (
    SELECT lv.id, coalesce(lv.place_id, t.place_id) AS place_id
      FROM live_visits lv LEFT JOIN place_work_ties t ON lv.place_id IS NULL AND t.work_id = lv.work_id
     WHERE lv.user_id = p_user AND (p_ticks IS NULL OR lv.id = ANY (p_ticks)) AND (lv.place_id IS NOT NULL OR t.place_id IS NOT NULL))
  SELECT tk.id, x.place_id, tk.place_id
    FROM ticked tk CROSS JOIN LATERAL (
      WITH reached AS (
        SELECT tk.place_id AS place_id
        UNION ALL
        SELECT lw.outer_id FROM lies_within lw
         WHERE lw.inner_id = tk.place_id AND lw.basis <> 'mutual'
           AND NOT EXISTS (SELECT 1 FROM questions q WHERE q.ask = 'pair' AND q.answer = 'unrelated'
                              AND least(q.place_id, q.other_place_id) = least(lw.inner_id, lw.outer_id)
                              AND greatest(q.place_id, q.other_place_id) = greatest(lw.inner_id, lw.outer_id))
        UNION ALL
        SELECT lw.inner_id FROM lies_within lw
         WHERE lw.outer_id = tk.place_id AND lw.basis = 'only_inside'
           AND NOT EXISTS (SELECT 1 FROM questions q WHERE q.ask = 'pair' AND q.answer = 'unrelated'
                              AND least(q.place_id, q.other_place_id) = least(lw.inner_id, lw.outer_id)
                              AND greatest(q.place_id, q.other_place_id) = greatest(lw.inner_id, lw.outer_id)))
      SELECT r.place_id FROM reached r
      UNION ALL
      SELECT wl.whole_id FROM reached r JOIN whole_leaves wl ON wl.leaf_id = r.place_id AND wl.leaf_days @> p_day
      UNION ALL
      SELECT up.whole_id
        FROM reached r CROSS JOIN LATERAL (
          SELECT w2.whole_id FROM whole_leaves w1
            JOIN whole_leaves w2 ON w2.leaf_id = w1.leaf_id AND w2.whole_id <> w1.whole_id AND w2.leaf_days @> p_day
           WHERE w1.whole_id = r.place_id AND w1.leaf_days @> p_day
           GROUP BY w2.whole_id
          HAVING count(*) = (SELECT count(*) FROM whole_leaves w3 WHERE w3.whole_id = r.place_id AND w3.leaf_days @> p_day)) up) x
$$;

-- The places a traveller has been to, read from the traveller's stored rows (traveller_reach, derived by
-- reach_of()), with the visits of the tick each is reached from.
CREATE OR REPLACE VIEW visited_places AS
SELECT r.user_id, r.place_id, r.ticked_id, t.visit_ids
  FROM traveller_reach r JOIN traveller_ticks t ON t.user_id = r.user_id AND t.id = r.tick_id;

-- A trip that no longer fits its referent: a place whose dates moved after the trip was saved, a work's
-- venue whose end or closure came later (the Museu Nacional in Rio, 2018), a canon region or a country a later release
-- or a registry correction no longer holds on the trip's days. Flagged on the traveller's page, never deleted; the
-- rule visit_trips_fit holds at entry (visit_trip_misfit).
CREATE OR REPLACE VIEW visit_trips_unfit AS
SELECT t.id AS trip_id, t.visit_id, v.user_id, t.trip_date
  FROM visit_trips t JOIN visits v ON v.id = t.visit_id
 WHERE t.days IS NOT NULL AND visit_trip_misfit(t.visit_id, t.days, t.at_place_id) IS NOT NULL;

-- An answer that no longer fits what it answers (#1171), as answer_misfit() reads it now: a side whose tick's region key
-- moved since it was given (the region merged into one whose ground lies off every leaf the asked tick lies on), or an
-- own point whose asked ground moved from under it. Flagged on the traveller's page and asked again, never deleted,
-- and never refused where the key moves: a region's merge is a curator's change, which one traveller's answer does not
-- stop. The rule visit_answers_fit and visits_fit hold at entry.
CREATE OR REPLACE VIEW visit_answers_unfit AS
SELECT a.id AS answer_id, a.visit_id, a.user_id, a.question
  FROM visit_answers a JOIN visits av ON av.id = a.answer_visit_id
 WHERE a.question IN ('side', 'where')
   AND answer_misfit(a.visit_id, a.question, a.where_answer_id, av.own_point_location, av.own_point_radius_m, av.region_key_id);

-- The walked kilometres of a traveller on a route's sections (#1948): each section's stated
-- length, the kilometres walked on it (the union of the walks' stretches, plus the kilometres of walks with no points),
-- capped at that length where a source states one, and whether it is walked in full, which a walk records when it is
-- entered ("walked it all", or stretches covering the length: visit_walks_fit) and keeps. A section walked in full
-- reads its stated length, and no kilometres where no source states one, since nothing is measured on its drawing:
-- walked in full, the kilometres unknown, never 0. A route with no sections is
-- its own one section. Only a route that takes walks (takes_walks(), the rule a walk is held to) has any: a canal's
-- sections are no stages, and the Canal du Midi shows none.
CREATE OR REPLACE FUNCTION walk_progress(p_user int, p_route int)
RETURNS TABLE (section_id int, length_km numeric, walked_km numeric, walked_full boolean)
LANGUAGE sql STABLE AS $$
  WITH sec AS (
    SELECT DISTINCT coalesce(f.merged_into_id, f.id) AS id FROM shown_claims s JOIN places f ON f.id = s.place_id
     WHERE s.work_id IS NULL AND s.field = 'part_of' AND s.role = 'section' AND s.value_place_id = p_route
    UNION
    SELECT p_route WHERE NOT EXISTS (SELECT 1 FROM shown_claims s WHERE s.work_id IS NULL AND s.field = 'part_of' AND s.role = 'section' AND s.value_place_id = p_route)),
  w AS (
    SELECT lv.place_id, bool_or(wk.walked_all) AS walked_all,
           coalesce(sum(wk.km) FILTER (WHERE wk.from_km IS NULL AND NOT wk.walked_all), 0) AS loose_km,
           range_agg(numrange(least(wk.from_km, wk.to_km), greatest(wk.from_km, wk.to_km))) FILTER (WHERE wk.from_km IS NOT NULL) AS spans
      FROM live_visits lv JOIN visit_walks wk ON wk.visit_id = ANY (lv.visit_ids)
     WHERE lv.user_id = p_user AND lv.place_id IN (SELECT id FROM sec)
     GROUP BY lv.place_id),
  m AS (
    SELECT w.place_id, w.walked_all, w.loose_km + coalesce((SELECT sum(upper(u) - lower(u)) FROM unnest(w.spans) u), 0) AS km FROM w)
  SELECT sec.id, section_length_km(sec.id),
         CASE WHEN m.place_id IS NULL THEN 0
              WHEN m.walked_all THEN section_length_km(sec.id)
              ELSE least(m.km, coalesce(section_length_km(sec.id), m.km)) END,
         coalesce(m.walked_all, false)
    FROM sec LEFT JOIN m ON m.place_id = sec.id
   WHERE takes_walks(p_route)
$$;

-- The stretches a traveller has walked: the places with a line (an inscribed stretch of the Camino, a lake
-- shore) that the traveller's walks cover together, within 100 m: every section walked in full, and the stretch between
-- each walk's two points, on any section. A stretch two walks cover end to end is walked, and so is one across the
-- shared end of two stages walked in full (Faycelles to Cajarc, over the GR 65's stages from Figeac to Gréalou and from
-- Gréalou to Cajarc). A walk's kilometres are the source's, laid on the drawn line in proportion: km 100 of a
-- stage stated as 115 km is 100/115 of the way along the drawing, measured on the ground (a local equidistant
-- projection about the line), whatever length the drawing has. Nothing is measured on a drawing, so two points are laid
-- only on a section whose source states its length and whose line is one piece; on any other, as for kilometres
-- alone, the walk covers nothing and the app offers the stretch to tick instead. The rule, derived from the traveller's
-- stored ticks and their walks, which fills the stored stretches (traveller_walked).
CREATE OR REPLACE FUNCTION walked_of(p_user int)
RETURNS TABLE (stretch_id int)
LANGUAGE sql STABLE AS $$
  WITH piece AS (
    SELECT lv.place_id AS section_id,
           CASE WHEN wk.walked_all THEN s.line
                ELSE ST_Transform(ST_LineSubstring(ST_Transform(l.g, l.proj),
                                                   least(least(wk.from_km, wk.to_km) / l.len, 1)::float8,
                                                   least(greatest(wk.from_km, wk.to_km) / l.len, 1)::float8), l.proj, 4326) END AS g
      FROM traveller_ticks lv
      JOIN visit_walks wk ON wk.visit_id = ANY (lv.visit_ids)
     -- the walked section's line, probed by its key (a subquery a walk): a join the planner may hash reads every place's line
     CROSS JOIN LATERAL (SELECT (SELECT p.line FROM places p WHERE p.id = lv.place_id) AS line) s
     CROSS JOIN LATERAL (
       SELECT x.g, section_length_km(lv.place_id) AS len,
              format('+proj=aeqd +lat_0=%s +lon_0=%s +datum=WGS84 +units=m', ST_Y(ST_Centroid(x.g)), ST_X(ST_Centroid(x.g))) AS proj
         FROM (SELECT ST_LineMerge(s.line) AS g) x) l
     WHERE lv.user_id = p_user AND s.line IS NOT NULL
       AND (wk.walked_all OR (wk.from_km IS NOT NULL AND l.len > 0 AND ST_GeometryType(l.g) = 'ST_LineString')))
  SELECT p.id
    FROM piece pc JOIN places p ON p.line && ST_Expand(pc.g, 0.01) AND p.merged_into_id IS NULL
   WHERE p.id NOT IN (SELECT x.section_id FROM piece x)
   GROUP BY p.id
  HAVING ST_Covers(ST_Union(ST_Buffer(pc.g::geography, 100)::geometry), p.line)
$$;

-- The stretches a traveller has walked, read from their stored rows (traveller_walked, derived by walked_of()).
CREATE OR REPLACE FUNCTION walked_stretches(p_user int)
RETURNS TABLE (stretch_id int)
LANGUAGE sql STABLE AS $$
  SELECT w.stretch_id FROM traveller_walked w WHERE w.user_id = p_user
$$;

-- The stretches of the traveller derived again: every one when p_all, or when the tick groups made hold a section
-- with a line (a walk on it written, moved or taken) or a group is gone, since a stretch is covered by the walks
-- together; else none moves.
CREATE OR REPLACE FUNCTION traveller_derive_walked(p_user int, p_gone int[], p_made int[], p_all boolean)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF NOT p_all AND NOT EXISTS (SELECT 1 FROM unnest(p_gone) g (id) WHERE NOT g.id = ANY (p_made))
     AND NOT EXISTS (SELECT 1 FROM traveller_ticks t JOIN places s ON s.id = t.place_id
                      WHERE t.user_id = p_user AND t.id = ANY (p_made) AND s.line IS NOT NULL) THEN
    RETURN;
  END IF;
  DELETE FROM traveller_walked w WHERE w.user_id = p_user;
  INSERT INTO traveller_walked (user_id, stretch_id) SELECT p_user, x.stretch_id FROM walked_of(p_user) x;
END $$;

-- A cast group's casts: the leaves of a whole with no component or member part (ADR-0225 d24: a cast group is a whole
-- of its casts, and every cast is the work, ADR-0206 d6). whole_progress() and node_lists() read it, so the cast rule
-- is spelled once. The shown claims' windows are partitioned by subject, so a whole's parts are found first by the
-- versions naming it, and their shown statements read by subject.
CREATE OR REPLACE VIEW cast_groups AS
SELECT wl.whole_id AS group_id, wl.leaf_id AS cast_id FROM whole_leaves wl
 WHERE wl.leaf_days @> (SELECT today_day())
   AND NOT EXISTS (SELECT 1 FROM shown_claims sc
                    WHERE sc.place_id = ANY (ARRAY(SELECT c.place_id FROM claim_versions v JOIN claims c ON c.id = v.claim_id
                                                    WHERE v.value_place_id = wl.whole_id AND v.field = 'part_of' AND v.retracted_at IS NULL))
                      AND sc.field = 'part_of' AND sc.value_place_id = wl.whole_id AND sc.role IN ('component', 'member')
                      AND sc.shown_days @> (SELECT today_day()));

-- "k of N" for a whole (ADR-0206 d2, d3): N its leaves offered today (whole_leaves, a leaf with an offered row in the
-- release readers read), k those the traveller visited (visited_places): by a tick on the leaf, on a place below it or
-- within it, or on the place it is seen only inside (the Praetorium of Cologne is seen only inside the
-- Archäologische Zone, so a tick there is a visit to it). A place that only lies within the whole is no leaf of it, so
-- a tick there counts nothing in its k of N (#2125). No row where no count is shown: a whole none of whose leaves is offered, and a cast
-- group (cast_groups), a whole whose parts are all casts (role copy, ADR-0225 d24), since every cast is the work (ADR-0206 d6:
-- Maman in Bilbao, Ottawa and Tokyo is one sculpture seen, never "1 of 3"). A class object has no leaves (ADR-0218 d9).
-- whole_ticked: the traveller was at the whole, as the one reader of what a tick visits says (visited_places): a tick
-- on the whole itself or a place folded into it, on a whole of its parts (Hadrian's Wall, ticked as a whole, visits the
-- Frontiers of the Roman Empire, which hold its forts), or on a place within its ground (the James-Simon-Galerie on
-- Museum Island). That says they were there and not which parts, so a k of 0 reads "? of N" and asks which, where a
-- whole never visited reads "0 of N": Hadrian's Wall ticked as a whole is "? of 3", then "1 of 3" once Segedunum is
-- ticked, and the Frontiers "? of 4".
-- d is the day the screen shows (today by default): N is the list of that day, the leaves standing on it (leaf_days,
-- ADR-0217 d8: the count follows the list of the date shown), so a component that left in 2010 counts in N as of 2005
-- and not today; k is those of them the traveller has visited, whenever the tick, as a kind's count reads the day shown
-- and never a trip's date (kind_visits()).
CREATE OR REPLACE FUNCTION whole_progress(p_user int, whole int, d int DEFAULT today_day())
RETURNS TABLE (k int, n int, whole_ticked boolean)
LANGUAGE sql STABLE AS $$
  WITH leaves AS (
    SELECT wl.leaf_id FROM whole_leaves wl
     WHERE wl.whole_id = whole_progress.whole AND wl.leaf_days @> whole_progress.d
       AND EXISTS (SELECT 1 FROM place_canon pc WHERE pc.place_id = wl.leaf_id AND pc.release_id = current_release()
                      AND pc.listing = 'offered' AND pc.days @> whole_progress.d)),
  -- what the traveller visited of the whole and its leaves, read once and only for them, never every place they visited
  seen AS MATERIALIZED (
    SELECT DISTINCT vp.place_id FROM visited_places vp
     WHERE vp.user_id = p_user AND (vp.place_id = whole_progress.whole OR vp.place_id IN (SELECT l.leaf_id FROM leaves l)))
  SELECT (SELECT count(*) FROM leaves l WHERE l.leaf_id IN (SELECT s.place_id FROM seen s))::int,
         (SELECT count(*) FROM leaves)::int,
         EXISTS (SELECT 1 FROM seen s WHERE s.place_id = whole_progress.whole)
   WHERE EXISTS (SELECT 1 FROM leaves)
     AND NOT EXISTS (SELECT 1 FROM cast_groups cg WHERE cg.group_id = whole_progress.whole)
$$;

-- The places that hold what they show captive (#1676): those in a kind that says so (kinds.captive: a zoo, an
-- aquarium), by any membership not refused, so a zoo closed since still answers a sighting made there. A sighting a
-- place answers is captive where the place is one of these: the one statement of it, read by class_sightings() and
-- seen_of(). Asked of one place at a time, so a traveller's write reads that place's memberships by their key and never
-- every captive kind's.
CREATE OR REPLACE FUNCTION place_captive(p int) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM memberships m JOIN kinds k ON k.id = m.kind_id WHERE m.place_id = p AND k.captive AND m.state <> 'refused')
$$;
