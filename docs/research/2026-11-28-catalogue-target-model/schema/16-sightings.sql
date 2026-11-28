-- model.sql § 16, what a traveller has seen of a class and of a subject.

-- "I saw one" (ADR-0218 d9): the class objects a traveller has met, one row a sighting, with where it was and whether
-- captive. A tick on the class object itself (the khachkar; a species, the lion, #1676) is decided as it stands,
-- though it paints nothing until it says where (visit_ground: asked); each "where" answer it got is a sighting there,
-- a place (Látrabjarg, where puffins can be seen; the Nairobi Animal Orphanage), a region by its key (the Maasai
-- Mara) or an own point with its radius (a camp set on the map in the Mara, ADR-0219 d8), and with none it is one
-- sighting of no where. A tick on a place that is one of them (part_of role member:
-- Su Nuraxi, one nuraghe; Noratus, made of khachkars) ticks the type too, there. A place where one can be seen (role
-- seen_here: a museum holding one khachkar; Látrabjarg) ticks nothing by itself, since a day at a reserve implies no
-- lion: it answers where (the maintainer, #2581, #2248; ADR-0218 d9). Captive is the answering place's kind's
-- (place_captive(): a zoo), else the traveller's mark on the answer (visit_answers.captive), NULL where nothing says. A
-- class has no parts and counts no leaf: its sighting is this, never k of N, and how much of it was wild is a count
-- beside the tick, never a lesser tick (ADR-0219 d2). where_answer_id names the sighting a side may locate: its
-- "where" answer, and where_visit_id the visit answering it. Of the ticks p_ticks only, every one when NULL: the rule
-- the stored sightings are derived by (seen_of()).
CREATE OR REPLACE FUNCTION class_sightings(p_user int, p_ticks int[] DEFAULT NULL)
RETURNS TABLE (class_id int, visit_id int, where_place_id int, where_region_key_id int, where_point geometry, where_radius_m int,
               captive boolean, where_answer_id int, where_visit_id int)
LANGUAGE sql STABLE AS $$
  -- the traveller's ticks, read once for both kinds of sighting
  WITH lv AS (SELECT l.id, l.place_id, l.visit_ids FROM live_visits l WHERE l.user_id = p_user AND (p_ticks IS NULL OR l.id = ANY (p_ticks))),
  s AS (
    SELECT p.id AS class_id, lv.id AS visit_id, w.place_id, w.region_key_id, w.own_point_location, w.own_point_radius_m, w.captive AS mark,
           w.answer_id, w.answer_visit_id
      FROM lv JOIN places p ON p.id = lv.place_id
      LEFT JOIN LATERAL (
        SELECT (SELECT coalesce(f.merged_into_id, f.id) FROM places f WHERE f.id = av.place_id) AS place_id, av.region_key_id,
               av.own_point_location, av.own_point_radius_m, a.captive, a.id AS answer_id, av.id AS answer_visit_id
          FROM visit_answers a JOIN visits av ON av.id = a.answer_visit_id
         WHERE a.visit_id = ANY (lv.visit_ids) AND a.question = 'where') w ON true
     WHERE p.is_class
    UNION
    SELECT coalesce(c.merged_into_id, c.id), lv.id, lv.place_id, NULL::int, NULL::geometry, NULL::int, NULL::boolean, NULL::int, NULL::int
      FROM lv
      -- the rule reads only the places that state a part of a class, not every place's part of
      JOIN shown_claims s ON s.place_id = ANY (ARRAY(SELECT m.place_id FROM claim_versions v JOIN claims m ON m.id = v.claim_id
                                                     JOIN places k ON k.id = v.value_place_id AND k.is_class
                                                    WHERE v.field = 'part_of' AND v.retracted_at IS NULL))
                         AND s.place_id = lv.place_id AND s.work_id IS NULL AND s.field = 'part_of' AND s.role = 'member'
      JOIN places c ON c.id = s.value_place_id
     WHERE c.is_class)
  SELECT s.class_id, s.visit_id, s.place_id, s.region_key_id, s.own_point_location, s.own_point_radius_m,
         CASE WHEN s.place_id IS NOT NULL THEN place_captive(s.place_id) ELSE s.mark END, s.answer_id,
         s.answer_visit_id
    FROM s
$$;

-- What a traveller has seen (#911), the one rule of "seen" every map's reader reads and none restates, a row a
-- subject and where it was seen: the places visited_places holds, each seen where its tick stood (Old Faithful's tick
-- sees Yellowstone, at Old Faithful), a class object only by its sightings (class_sightings(), each with its where and
-- captive mark, so a lion placed in Kenya and seen at Yala is never seen in Kenya); and the works ticked, each with the
-- work a copy of it counts as (live_visits.seen_work_id: the cast of The Thinker in Buenos Aires is The Thinker seen),
-- seen at the place ticked or at the venue a trip names (the Great Wave at the British Museum), no where when none is
-- named. Where a place is the where, captive is its kind's (place_captive()); a map's sighting scope filters these rows.
-- The where is a place, a region by its key, or an own point with its radius, never a country (a claim under a point
-- of view, never ground, refused as a class tick's where at entry), and map_seen() locates it on the ground. A place
-- whose tick the traveller answered with a side is where that side is, a row a side: its answer is a tick of its own,
-- on a region or a point (the Øresund Bridge's Swedish side, Scania; Victoria Falls's Zambian side, where a hippo was
-- seen from it), so "seen" and "seen here" read the side, and a place with no side its own ground. A sighting at a
-- place (a class seen, a work seen there) is where its own side is whenever it has one, whatever the place's tick
-- holds: a class's side names the sighting it locates (visit_answers.where_answer_id: a hippo seen at the falls from
-- the Zambian bank leaves its sighting at the Øresund Bridge where it was), a work's is on its own tick; with none,
-- where the place's sides are: one sighting however many sides the tick
-- holds, its rows sharing a sighting number, which map_seen() locates only where every side lies (Victoria Falls
-- ticked from both banks: the hippo is here in neither country until the traveller answers, visit_ground() asking),
-- while the place's own tick, where the traveller stood on each side, has none and is where any side is. The rule,
-- derived from the traveller's stored ticks and reach (p_ticks: the rows of those ticks only, every one when NULL), which
-- fills the stored sightings (traveller_seen): a row's tick, the place it was seen at (at_place_id), the "where" answer
-- of a class sighting (answer_id), the visit naming its region key or own point (a side's, else the answer's), and
-- whether a side locates it; a place reached keeps a row for each tick it is reached from.
CREATE OR REPLACE FUNCTION seen_of(p_user int, p_ticks int[])
RETURNS TABLE (tick_id int, place_id int, work_id int, at_place_id int, answer_id int, where_visit_id int, captive boolean,
               own_tick boolean, sided boolean)
LANGUAGE sql STABLE AS $$
  WITH g AS (SELECT t.user_id FROM traveller_basis(p_user) t),
  -- every side answered, on the tick it was answered on and the sighting it locates (none: the tick's own)
  side AS (
    SELECT t.id AS tick_id, t.place_id, a.where_answer_id, a.answer_visit_id
      FROM g JOIN traveller_ticks t ON t.user_id = g.user_id CROSS JOIN LATERAL unnest(t.visit_ids) tv (vid)
      JOIN visit_answers a ON a.visit_id = tv.vid AND a.user_id = p_user AND a.question = 'side'),
  x AS (
    SELECT r.tick_id, r.place_id, NULL::int AS work_id, r.ticked_id AS at_place_id, NULL::int AS answer_id, NULL::int AS where_visit_id,
           place_captive(r.ticked_id) AS captive, true AS own_tick
      FROM g JOIN traveller_reach r ON r.user_id = g.user_id JOIN places p ON p.id = r.place_id AND NOT p.is_class
     WHERE p_ticks IS NULL OR r.tick_id = ANY (p_ticks)
    UNION
    SELECT lv.id, NULL, w.work_id, coalesce(lv.place_id, t.at_place), NULL, NULL,
           place_captive(coalesce(lv.place_id, t.at_place)), false
      FROM g JOIN traveller_ticks lv ON lv.user_id = g.user_id
     CROSS JOIN LATERAL (VALUES (lv.work_id), (lv.seen_work_id)) w (work_id)
      LEFT JOIN LATERAL (SELECT DISTINCT coalesce(f.merged_into_id, f.id) AS at_place
                           FROM visit_trips vt JOIN places f ON f.id = vt.at_place_id
                          WHERE vt.visit_id = ANY (lv.visit_ids)) t ON lv.place_id IS NULL
     WHERE w.work_id IS NOT NULL AND (p_ticks IS NULL OR lv.id = ANY (p_ticks))
    UNION
    SELECT cs.visit_id, cs.class_id, NULL, cs.where_place_id, cs.where_answer_id,
           CASE WHEN cs.where_region_key_id IS NOT NULL OR cs.where_point IS NOT NULL THEN cs.where_visit_id END, cs.captive, false
      FROM class_sightings(p_user, p_ticks) cs)
  SELECT x.tick_id, x.place_id, x.work_id, x.at_place_id, x.answer_id, coalesce(o.answer_visit_id, sd.answer_visit_id, x.where_visit_id),
         x.captive, x.own_tick, o.tick_id IS NOT NULL OR sd.tick_id IS NOT NULL
    FROM x
    -- a sighting's own side, whatever the place's tick holds; else the place's own sides
    LEFT JOIN side o ON o.tick_id = x.tick_id AND o.where_answer_id IS NOT DISTINCT FROM x.answer_id AND NOT x.own_tick
    LEFT JOIN side sd ON sd.place_id = x.at_place_id AND sd.where_answer_id IS NULL
                     AND NOT EXISTS (SELECT 1 FROM side o2
                                      WHERE o2.tick_id = x.tick_id AND o2.where_answer_id IS NOT DISTINCT FROM x.answer_id AND NOT x.own_tick)
$$;

-- What a traveller has seen, read from their stored rows (traveller_seen, derived by seen_of()): a row a subject
-- and where it was seen, the where's region key and own point read from the visit naming them, and where_id the where's
-- identity, which its stored ground is kept by (traveller_seen_ground). A sighting a side locates numbers its rows alike
-- (sighting), one number however many sides; a place reached from more than one tick is one row a where.
CREATE OR REPLACE FUNCTION seen_subjects(p_user int)
RETURNS TABLE (place_id int, work_id int, where_place_id int, where_region_key_id int, where_point geometry, where_radius_m int,
               captive boolean, sighting int, where_id int)
LANGUAGE sql STABLE AS $$
  WITH s AS (SELECT x.* FROM traveller_basis(p_user) t JOIN traveller_seen x ON x.user_id = t.user_id)
  SELECT DISTINCT s.place_id, s.work_id, CASE WHEN NOT s.sided THEN s.at_place_id END, v.region_key_id, v.own_point_location,
         v.own_point_radius_m, s.captive, NULL::int, s.w
    FROM s LEFT JOIN visits v ON v.id = s.where_visit_id
   WHERE s.own_tick
  UNION ALL
  SELECT s.place_id, s.work_id, CASE WHEN NOT s.sided THEN s.at_place_id END, v.region_key_id, v.own_point_location, v.own_point_radius_m,
         s.captive, CASE WHEN s.sided THEN (dense_rank() OVER (ORDER BY s.tick_id, s.place_id, s.work_id, s.at_place_id, s.answer_id))::int END,
         s.w
    FROM s LEFT JOIN visits v ON v.id = s.where_visit_id
   WHERE NOT s.own_tick
$$;

-- The ground of the wheres p_ws (every one when NULL) of the traveller's stored sightings, in their release p_rel
-- (where_ground()): a place's, or the region key's or own point's of the visit naming it.
CREATE OR REPLACE FUNCTION seen_ground_of(p_user int, p_rel smallint, p_ws int[])
RETURNS SETOF where_brick
LANGUAGE sql STABLE AS $$
  WITH ws AS (SELECT DISTINCT s.w FROM traveller_seen s WHERE s.user_id = p_user AND s.w IS NOT NULL AND (p_ws IS NULL OR s.w = ANY (p_ws))),
  a AS (SELECT array_agg(ws.w ORDER BY ws.w) AS ids, array_agg(CASE WHEN ws.w > 0 THEN ws.w END ORDER BY ws.w) AS places,
               array_agg(v.region_key_id ORDER BY ws.w) AS keys, array_agg(v.own_point_location ORDER BY ws.w) AS points,
               array_agg(v.own_point_radius_m ORDER BY ws.w) AS radii
          FROM ws LEFT JOIN visits v ON v.id = -ws.w)
  SELECT a.ids[g.w], g.how, g.region_id, g.brick_id, g.root, g.share
    FROM a CROSS JOIN LATERAL where_ground(a.places, a.keys, a.points, a.radii, p_rel) g
$$;

-- The traveller's sightings and their ground (release p_rel) derived again: every one when p_all, else the rows
-- of the tick groups made and gone, closed back over answers once (a side's tick or a sighting answered at a tick made:
-- a tick two answers away is made itself, since a write that moves a tick rewrites the answers naming it and asks their
-- fit again) and over the places they stand at (a sighting at a place is where that place's sides are), and the
-- ground of every where those rows name, before and after.
CREATE OR REPLACE FUNCTION traveller_derive_seen(p_user int, p_rel smallint, p_gone int[], p_made int[], p_all boolean)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  ts int[];
  ws int[];
BEGIN
  IF p_all THEN
    DELETE FROM traveller_seen s WHERE s.user_id = p_user;
    DELETE FROM traveller_seen_ground s WHERE s.user_id = p_user;
  ELSE
    ts := p_gone || p_made;
    ts := ts || answer_ticks(p_user, ts, true);
    ts := ts || ARRAY(SELECT s.tick_id FROM traveller_seen s
                       WHERE s.user_id = p_user
                         AND s.at_place_id IN (SELECT t.place_id FROM traveller_ticks t WHERE t.user_id = p_user AND t.id = ANY (ts)
                                               UNION
                                               SELECT o.at_place_id FROM traveller_seen o WHERE o.user_id = p_user AND o.own_tick AND o.tick_id = ANY (ts)));
    WITH x AS (DELETE FROM traveller_seen s WHERE s.user_id = p_user AND s.tick_id = ANY (ts) RETURNING s.w)
    SELECT array_agg(DISTINCT x.w) INTO ws FROM x;
  END IF;
  WITH x AS (INSERT INTO traveller_seen (user_id, tick_id, place_id, work_id, at_place_id, answer_id, where_visit_id, captive, own_tick, sided)
             SELECT p_user, d.tick_id, d.place_id, d.work_id, d.at_place_id, d.answer_id, d.where_visit_id, d.captive, d.own_tick, d.sided
               FROM seen_of(p_user, CASE WHEN NOT p_all THEN ts END) d
             RETURNING traveller_seen.w)
  SELECT coalesce(ws, '{}') || coalesce(array_agg(DISTINCT x.w) FILTER (WHERE x.w IS NOT NULL), '{}') INTO ws FROM x;
  DELETE FROM traveller_seen_ground s WHERE s.user_id = p_user AND s.w = ANY (ws);
  INSERT INTO traveller_seen_ground (user_id, w, how, region_id, brick_id, root, share)
  SELECT p_user, g.w, g.how, g.region_id, g.brick_id, g.root, g.share FROM seen_ground_of(p_user, p_rel, CASE WHEN NOT p_all THEN ws END) g;
END $$;
