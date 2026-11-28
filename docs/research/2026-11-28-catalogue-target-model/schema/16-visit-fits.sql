-- =============================================================================================
-- 16. The traveller's checks and readers: what a tick, a trip, an answer and a walk must fit, checked when they are
--     written (the triggers below call them), and what a traveller has been to and how much of it, read, never
--     stored (ADR-0219 d9).
-- =============================================================================================

-- model.sql § 16, what a tick, a trip, an answer and a walk must fit, checked when they are written, and what a
--   repeated tick folds into.

-- Whether a dated trip fits its referent: NULL when it does,
-- else what it does not fit. A place by its standing (Nelson's Pillar: a trip of 1966 fits, of 1970 does not); a view's
-- region by its period (regions.valid: the Estonian SSR in 2005 does not); a canon region by the release that speaks for the trip's days, which holds it
-- or carries it there and did not replace it (key_canon(): a tick on Artsakh takes no trip of 2025); a country by
-- its registry period (Kosovo, from 2008-02-17: a trip of 1999 does not fit) and, where a release speaks for the days,
-- by a leaf its point of view gives it then; a work by the days a venue held it and was open, the venue named, else
-- exactly one such venue (the Pergamon Altar in 2025, its museum closed from 2023-10-23 to 2027: none; the Great Wave in
-- 2022 with no venue: two). A day no release speaks for is never refused for a canon region or a country: nothing
-- states it. The one rule visit_trips_fit holds at entry and visit_trips_unfit flags after a change.
CREATE OR REPLACE FUNCTION visit_trip_misfit(p_visit int, p_days int4range, p_at_place int) RETURNS text
LANGUAGE sql STABLE AS $$
  -- the visit's one referent (visits_one_referent) and whether the days fit it
  SELECT m.what
    FROM visits v LEFT JOIN region_keys rk ON rk.id = v.region_key_id
    CROSS JOIN (SELECT r.id, coalesce(release_days(r.id) && p_days, false) AS speaks FROM (SELECT current_release(p_days) AS id) r) s
    CROSS JOIN LATERAL (
      SELECT 'place' AS what, (SELECT p.stood_days && int4multirange(p_days) FROM places p
                                WHERE p.id = (SELECT coalesce(f.merged_into_id, f.id) FROM places f WHERE f.id = v.place_id)) AS fits
       WHERE v.place_id IS NOT NULL
      UNION ALL
      SELECT 'region', (SELECT g.valid && p_days FROM regions g WHERE g.id = rk.region_id) WHERE rk.region_id IS NOT NULL
      UNION ALL
      SELECT 'canon region', NOT s.speaks OR EXISTS (SELECT 1 FROM key_canon(rk.canon_region_id, s.id) c WHERE NOT c.replaced)
       WHERE rk.canon_region_id IS NOT NULL
      UNION ALL
      SELECT 'country', EXISTS (SELECT 1 FROM countries c WHERE c.id = v.country_id AND c.valid && p_days)
                        AND (NOT s.speaks
                             OR EXISTS (SELECT 1 FROM country_leaves(v.country_id, s.id, v.country_pov_id,
                                                                     greatest(lower(p_days), lower(release_days(s.id))))))
       WHERE v.country_id IS NOT NULL
      UNION ALL
      SELECT 'work at its venue', (SELECT count(*) FROM work_venues w JOIN places vp ON vp.id = w.place_id
                                    WHERE w.work_id = (SELECT coalesce(x.merged_into_id, x.id) FROM works x WHERE x.id = v.work_id)
                                      AND w.days && int4multirange(p_days) AND NOT (vp.closed_days @> int4multirange(p_days))
                                      AND (p_at_place IS NULL
                                           OR w.place_id = (SELECT coalesce(f.merged_into_id, f.id) FROM places f WHERE f.id = p_at_place))) = 1
       WHERE v.work_id IS NOT NULL) m
   WHERE v.id = p_visit AND p_days IS NOT NULL AND m.fits IS NOT TRUE
$$;

-- A dated trip fits the days its referent stood, or is refused at entry
-- (visit_trip_misfit), and it is dated from 1900 (the column's check) to next year (ADR-0202 d2, a trip of 2150 is
-- refused). A dated sighting of a work that names no venue records the one open venue that held it then, so
-- a later change of that venue flags it (visit_trips_unfit). An undated trip is never checked.
CREATE OR REPLACE FUNCTION visit_trips_fit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  w int;
  misfit text;
  trip_days int4range := edtf_days(NEW.trip_date, NEW.trip_date);   -- a BEFORE trigger sees no generated column
BEGIN
  SELECT (SELECT coalesce(x.merged_into_id, x.id) FROM works x WHERE x.id = vi.work_id) INTO w FROM visits vi WHERE vi.id = NEW.visit_id;
  IF NEW.at_place_id IS NOT NULL AND w IS NULL THEN
    RAISE EXCEPTION 'a venue is named on a work''s trip only' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.trip_date IS NULL THEN
    RETURN NEW;
  END IF;
  IF lower(trip_days) >= civil_day(extract(year FROM DATE '1970-01-01' + (SELECT today_day()))::int + 2, 1, 1) THEN
    RAISE EXCEPTION 'a trip of % is later than next year (ADR-0202 d2)', NEW.trip_date USING ERRCODE = 'check_violation';
  END IF;
  misfit := visit_trip_misfit(NEW.visit_id, trip_days, NEW.at_place_id);
  IF misfit IS NOT NULL THEN
    RAISE EXCEPTION 'a trip of % does not fit the days its % stood', NEW.trip_date, misfit USING ERRCODE = 'check_violation';
  END IF;
  IF w IS NOT NULL AND NEW.at_place_id IS NULL THEN
    NEW.at_place_id := (SELECT wv.place_id FROM work_venues wv JOIN places vp ON vp.id = wv.place_id
                         WHERE wv.work_id = w AND wv.days && int4multirange(trip_days) AND NOT (vp.closed_days @> int4multirange(trip_days)));
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS visit_trips_fit ON visit_trips;
CREATE TRIGGER visit_trips_fit
  BEFORE INSERT OR UPDATE OF trip_date, at_place_id, visit_id ON visit_trips
  FOR EACH ROW EXECUTE FUNCTION visit_trips_fit();


-- A tick needs a referent the traveller can have met and may name, checked when the tick is made or moved, never
-- later:
--   a place gone before 1900 is history and takes no tick (Old St. Peter's, which stood until 1506), dated or
--   not; a place takes one once a reader is offered it (place_tickable(): a membership offered today, or an accepted
--   record, the curators' own only on a place no other source records). An arrival waiting in one kind takes nothing
--   from a place another source holds: the Chora in Istanbul, a museum until 2020 whose mosque waits for a curator, or
--   a church that is a part of a serial World Heritage Site; a work once a record of it is accepted;
--   a region holds ground (one with neither bricks nor an outline holds none to have been on); a canon region
--   stands in a live release (a staged or a withdrawn one is read by no reader); a traveller's own view's region
--   is ticked by its owner alone (anyone else's tick would hold their private map and refuse their erasure);
--   a country names a live release, and a point of view under which it holds a leaf of that release on the release's
--   days, not only today (x-artsakh's Artsakh under 2022, ended on 2024-01-01; Northern Cyprus
--   under Cyprus's view holds none);
--   an own point given as an answer that moves stays within what it answers (answer_misfit(): Montepulciano moved to
--   Perugia is no longer where in Tuscany one was).
CREATE OR REPLACE FUNCTION visits_fit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- each referent is checked where the row names it anew (OLD is null on an insert)
  IF NEW.place_id IS NOT NULL AND NEW.place_id IS DISTINCT FROM OLD.place_id THEN
    PERFORM visit_place_fits(NEW.place_id);
  END IF;
  IF NEW.work_id IS NOT NULL AND NEW.work_id IS DISTINCT FROM OLD.work_id
     AND NOT EXISTS (SELECT 1 FROM records r
                      WHERE r.work_id = (SELECT coalesce(x.merged_into_id, x.id) FROM works x WHERE x.id = NEW.work_id) AND r.status = 'accepted') THEN
    RAISE EXCEPTION 'work % is seen by no reader yet (an arrival waits): it takes no tick', NEW.work_id USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.region_key_id IS NOT NULL AND (NEW.region_key_id, NEW.user_id) IS DISTINCT FROM (OLD.region_key_id, OLD.user_id) THEN
    PERFORM visit_region_fits(NEW.region_key_id, NEW.user_id);
  END IF;
  IF NEW.country_id IS NOT NULL
     AND (NEW.country_id, NEW.country_pov_id, NEW.country_release_id) IS DISTINCT FROM (OLD.country_id, OLD.country_pov_id, OLD.country_release_id) THEN
    PERFORM visit_country_fits(NEW.country_id, NEW.country_pov_id, NEW.country_release_id);
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.own_point_location IS NOT NULL
     AND (OLD.own_point_location IS NULL OR NOT ST_Equals(NEW.own_point_location, OLD.own_point_location)
          OR NEW.own_point_radius_m IS DISTINCT FROM OLD.own_point_radius_m)
     AND EXISTS (SELECT 1 FROM visit_answers a
                  WHERE a.answer_visit_id = NEW.id
                    AND answer_misfit(a.visit_id, a.question, a.where_answer_id, NEW.own_point_location, NEW.own_point_radius_m, NULL)) THEN
    RAISE EXCEPTION 'the point moved lies outside what it answers, beyond its own % m', NEW.own_point_radius_m USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS visits_fit ON visits;
CREATE TRIGGER visits_fit
  BEFORE INSERT OR UPDATE OF user_id, place_id, work_id, region_key_id, country_id, country_pov_id, country_release_id,
                             own_point_location, own_point_radius_m ON visits
  FOR EACH ROW EXECUTE FUNCTION visits_fit();


-- visits_fit()'s place: standing after 1900, and offered to a reader (place_tickable()).
CREATE OR REPLACE FUNCTION visit_place_fits(p_place int) RETURNS void LANGUAGE plpgsql STABLE AS $$
DECLARE
  p int := (SELECT coalesce(f.merged_into_id, f.id) FROM places f WHERE f.id = p_place);
BEGIN
  IF EXISTS (SELECT 1 FROM places x WHERE x.id = p AND NOT isempty(x.stood_days) AND upper(x.stood_days) IS NOT NULL
                AND upper(x.stood_days) <= civil_day(1900, 1, 1)) THEN
    RAISE EXCEPTION 'a place gone before 1900 is history and takes no tick' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT place_tickable(p) THEN
    RAISE EXCEPTION 'place % is offered to no reader yet (an arrival waits): it takes no tick', p_place USING ERRCODE = 'check_violation';
  END IF;
END $$;

-- visits_fit()'s region, by its key, for the traveller p_user: a region the key still names, with ground; on another
-- traveller's own map never; a canon region standing in a live release.
CREATE OR REPLACE FUNCTION visit_region_fits(p_key int, p_user int) RETURNS void LANGUAGE plpgsql STABLE AS $$
DECLARE
  k record;
BEGIN
  SELECT rk.region_id, rk.canon_region_id, w.kind, w.owner_user_id INTO k
    FROM region_keys rk LEFT JOIN regions g ON g.id = rk.region_id LEFT JOIN world_views w ON w.id = g.world_view_id
   WHERE rk.id = p_key;
  IF k.region_id IS NULL AND k.canon_region_id IS NULL THEN
    RAISE EXCEPTION 'region key % names no region any more', p_key USING ERRCODE = 'check_violation';
  END IF;
  IF k.region_id IS NOT NULL AND NOT region_has_ground(k.region_id) THEN
    RAISE EXCEPTION 'a region with no bricks and no outline takes no tick' USING ERRCODE = 'check_violation';
  END IF;
  IF k.kind = 'traveller' AND k.owner_user_id <> p_user THEN
    RAISE EXCEPTION 'region % is on another traveller''s own map: only its owner ticks it', k.region_id USING ERRCODE = 'check_violation';
  END IF;
  IF k.canon_region_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM canon_region_releases c JOIN canon_releases r ON r.id = c.release_id AND r.state = 'live'
                      WHERE c.region_id = k.canon_region_id) THEN
    RAISE EXCEPTION 'canon region % stands in no live release', k.canon_region_id USING ERRCODE = 'check_violation';
  END IF;
END $$;

-- visits_fit()'s country: under a live release, holding a leaf under its point of view on the release's days.
CREATE OR REPLACE FUNCTION visit_country_fits(p_country smallint, p_pov smallint, p_release smallint) RETURNS void
LANGUAGE plpgsql STABLE AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM canon_releases r WHERE r.id = p_release AND r.state = 'live') THEN
    RAISE EXCEPTION 'a country is ticked under a live release, and release % is not one', p_release USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM country_leaves(p_country, p_release, p_pov, lower(release_days(p_release)))) THEN
    RAISE EXCEPTION 'country % holds no leaf under that point of view in release %', p_country, p_release
      USING ERRCODE = 'check_violation';
  END IF;
END $$;

-- A key a traveller's tick, a curator's scope, a map's region label or its sighting scope names holds its region:
-- the delete of the region, which empties the key, is refused while any of them names it, so the region writer moves
-- them to the successor's key and the world-view writer calls move_view_ticks() first; a label on a region split in
-- two is re-pointed by its map's writer, to a result or to the region holding both. A key a claim alone names is
-- emptied and asked again.
CREATE OR REPLACE FUNCTION region_keys_held() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM visits v WHERE v.region_key_id = OLD.id)
     OR EXISTS (SELECT 1 FROM curator_assignments a WHERE a.region_key_id = OLD.id)
     OR EXISTS (SELECT 1 FROM map_terms t WHERE t.region_key_id = OLD.id)
     OR EXISTS (SELECT 1 FROM map_scope_regions s WHERE s.region_key_id = OLD.id) THEN
    RAISE EXCEPTION 'region % (%) holds a traveller''s tick, a curator''s scope, a map''s region label or its sighting scope: they are moved first', OLD.region_id, OLD.label
      USING ERRCODE = 'foreign_key_violation';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS region_keys_held ON region_keys;
CREATE TRIGGER region_keys_held
  BEFORE UPDATE OF region_id ON region_keys
  FOR EACH ROW WHEN (OLD.region_id IS NOT NULL AND NEW.region_id IS NULL)
  EXECUTE FUNCTION region_keys_held();


-- Whether an answer lies off what it answers (#1171): an own point by its own radius, a "where" for a region tick off
-- that region's ground (a point in Umbria is not where in Tuscany one was), a "side" off every leaf the asked tick lies
-- on (visit_ground's several: Lake Baikal's side is Irkutsk or Buryatia, never Paris); a side named by a region's key by
-- its ground (key_ground()), off those leaves when it shares none of them (the Capital Region of Denmark is no side of
-- Victoria Falls). A sighting's side (p_where, the "where" answer it locates) is asked of the place the sighting was
-- seen at, any other side of the visit's own tick. A view region's ground is its bricks and the bricks of the leaves it
-- holds whole, as its view was derived, never its computed outline, which a publish clears; a canon region's is its
-- leaves in the release readers read (key_canon()). Anything else an answer names is no place on the map to test, and
-- a region with no ground read tests nothing. Every answer a traveller writes runs its one statement, which differs only
-- in its parameters: planned once a session and kept (force_generic_plan), never planned again on every answer, where
-- its plan cost more than running it.
CREATE OR REPLACE FUNCTION answer_misfit(p_visit int, p_question text, p_where int, g geometry, m int, p_key int) RETURNS boolean
LANGUAGE plpgsql STABLE SET plan_cache_mode = force_generic_plan AS $$
DECLARE
  rel smallint := current_release();
  uid int := (SELECT v.user_id FROM visits v WHERE v.id = p_visit);
BEGIN
  -- a where named by a region is not tested: a key is tested against a side's leaves only
  IF num_nonnulls(g, p_key) = 0 OR p_question NOT IN ('where', 'side') THEN
    RETURN false;
  END IF;
  RETURN (
  WITH q AS (SELECT rk.region_id, rk.canon_region_id FROM visits v LEFT JOIN region_keys rk ON rk.id = v.region_key_id
              WHERE v.id = p_visit),
  -- the asked tick, among the traveller's stored ticks (the traveller a value, so no other traveller's tick is
  -- read), and the leaves it lies on
  tick AS (SELECT t.id FROM traveller_ticks t
            WHERE t.user_id = uid AND p_question = 'side'
              AND coalesce((SELECT wa.answer_visit_id FROM visit_answers wa WHERE wa.id = p_where), p_visit) = ANY (t.visit_ids)),
  leaves AS (SELECT vg.region_id FROM tick CROSS JOIN LATERAL visit_ground(uid) vg
              WHERE p_question = 'side' AND vg.visit_id = tick.id AND vg.state = 'several'),
  ground AS (
  SELECT bp.geom FROM q CROSS JOIN LATERAL key_canon(q.canon_region_id, rel) c
    JOIN canon_region_releases l ON l.release_id = rel AND c.region_id IN (l.region_id, l.parent_region_id)
    JOIN canon_region_bricks crb ON crb.release_id = rel AND crb.region_id = l.region_id
    JOIN brick_pieces bp ON bp.brick_id = crb.brick_id
   WHERE p_question = 'where' AND q.canon_region_id IS NOT NULL AND NOT c.replaced
  UNION ALL
  SELECT bp.geom FROM q JOIN region_bricks rb ON rb.region_id = q.region_id JOIN brick_pieces bp ON bp.brick_id = rb.brick_id
   WHERE p_question = 'where'
  UNION ALL
  SELECT bp.geom FROM q JOIN region_canon rc ON rc.region_id = q.region_id AND rc.whole
    JOIN regions rg ON rg.id = rc.region_id JOIN world_views w ON w.id = rg.world_view_id
    JOIN canon_region_bricks crb ON crb.release_id = w.derived_release_id AND crb.region_id = rc.canon_region_id
    JOIN brick_pieces bp ON bp.brick_id = crb.brick_id
   WHERE p_question = 'where'
  UNION ALL
  SELECT bp.geom FROM leaves JOIN canon_region_bricks crb ON crb.release_id = rel AND crb.region_id = leaves.region_id
    JOIN brick_pieces bp ON bp.brick_id = crb.brick_id)
  SELECT CASE WHEN p_key IS NOT NULL
              THEN EXISTS (SELECT 1 FROM leaves)
                   AND NOT EXISTS (SELECT 1 FROM key_ground(p_key) k WHERE k.region_id IN (SELECT leaves.region_id FROM leaves))
              ELSE EXISTS (SELECT 1 FROM ground)
                   AND NOT EXISTS (SELECT 1 FROM ground x
                                    WHERE ST_DWithin(x.geom, g, reach_deg(m, ST_Y(g)))
                                      AND ST_DWithin(x.geom::geography, g::geography, m)) END);
END $$;

-- The answer a traveller gives is checked as answer_misfit() reads it, when given (or asked anew: its question
-- changed) and when its point moves (visits_fit). A fold moves an answer to the tick it was folded into (fold_visit(),
-- the one writer that re-points an answer), whose region holds the ground the answer was given on: it is not asked
-- again, and is never refused, since a fold is a region's merge or a view's deletion, which one traveller's answer does
-- not stop; one that no longer fits is flagged (visit_answers_unfit). A captive mark is the traveller's only where no
-- place answers: a place's kind says whether what was seen there was captive (place_captive()), and one fact has one
-- owner. A country
-- is no where of a sighting: it is a claim under a point of view, never ground, so a lion "somewhere in Kenya" says the
-- Maasai Mara, a camp on the map or nothing, and is never written to count on no map. A class object has no ground of
-- its own, so its side is a sighting's (where_answer_id): the hippo seen at the falls from the Zambian bank, its
-- sighting at the Øresund Bridge left to be asked.
CREATE OR REPLACE FUNCTION visit_answers_fit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  a record;
  cls boolean := EXISTS (SELECT 1 FROM visits c JOIN places p ON p.id = c.place_id WHERE c.id = NEW.visit_id AND p.is_class);
BEGIN
  SELECT v.own_point_location AS g, v.own_point_radius_m AS m, v.place_id, v.country_id, v.region_key_id INTO a
    FROM visits v WHERE v.id = NEW.answer_visit_id;
  IF NEW.question = 'side' AND NEW.where_answer_id IS NULL AND cls THEN
    RAISE EXCEPTION 'a species or a type seen has no ground of its own: its side names the sighting it locates' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.where_answer_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM visit_answers w WHERE w.id = NEW.where_answer_id AND w.question = 'where') THEN
    RAISE EXCEPTION 'a side locates a sighting, a "where" answer of its tick' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.question = 'where' AND a.country_id IS NOT NULL AND cls THEN
    RAISE EXCEPTION 'a sighting is where a place, a region or a point on the map says, never a country, which is a claim under a point of view'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.captive IS NOT NULL AND a.place_id IS NOT NULL THEN
    RAISE EXCEPTION 'a place''s kind says whether what was seen there was captive: the traveller marks it where a region or a point answers'
      USING ERRCODE = 'check_violation';
  END IF;
  IF (TG_OP = 'INSERT' OR NEW.question IS DISTINCT FROM OLD.question)
     AND answer_misfit(NEW.visit_id, NEW.question, NEW.where_answer_id, a.g, a.m, a.region_key_id) THEN
    RAISE EXCEPTION '%', CASE WHEN a.g IS NULL THEN 'the region given lies off every leaf the asked tick lies on'
                              ELSE format('the point given lies outside what it answers, beyond its own %s m', a.m) END
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS visit_answers_fit ON visit_answers;
CREATE TRIGGER visit_answers_fit
  BEFORE INSERT OR UPDATE OF answer_visit_id, question, captive, where_answer_id ON visit_answers
  FOR EACH ROW EXECUTE FUNCTION visit_answers_fit();


-- A section's length (#1948, "length from source claim"), what a walk's kilometres are counted against: the
-- length its source states, none where no source states one. The line is a drawing for the map, never measured.
CREATE OR REPLACE FUNCTION section_length_km(p_place int) RETURNS numeric
LANGUAGE sql STABLE AS $$
  SELECT round(s.value_num, 1) FROM shown_claims s WHERE s.place_id = p_place AND s.work_id IS NULL AND s.field = 'length_km' LIMIT 1 $$;

-- Whether a place takes walks (#1948: sections and kilometres are held only for kinds whose point is the journey):
-- it, or a route it is a section of (a part_of with the role section), is offered
-- today in a kind whose verb is walked. A section of anything else takes a plain tick, as a canal or a street does: a
-- section of the Canal du Midi, a World Heritage Site, is no stage of a trail. The one rule visit_walks_fit holds at
-- entry and walk_progress() reads.
CREATE OR REPLACE FUNCTION takes_walks(p int) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM memberships m JOIN kinds k ON k.id = m.kind_id
                  WHERE k.verb = 'walked' AND m.offered_days @> (SELECT today_day())
                    AND m.place_id IN (SELECT p
                                       UNION ALL
                                       SELECT coalesce(f.merged_into_id, f.id) FROM shown_claims s JOIN places f ON f.id = s.value_place_id
                                        WHERE s.place_id = p AND s.work_id IS NULL AND s.field = 'part_of' AND s.role = 'section')) $$;

-- A walk is on a place that takes walks (takes_walks(): a stage of a trail a kind walks, or a trail with no stages); a
-- route with sections is walked on its sections. Its two points lie within the length the section's source states,
-- and a section no source gives a length is not capped; kilometres alone are capped when they are counted
-- (walk_progress()). A walk that, with the visit's other walks, covers the stated length from its start is stored as
-- walked in full, so a later restatement of the length leaves it walked.
CREATE OR REPLACE FUNCTION visit_walks_fit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  p int;
  len numeric;
BEGIN
  SELECT coalesce(f.merged_into_id, f.id) INTO p FROM visits v JOIN places f ON f.id = v.place_id WHERE v.id = NEW.visit_id;
  IF p IS NULL OR NOT takes_walks(p) THEN
    RAISE EXCEPTION 'a walk is on a trail a kind walks or on one of its stages; this one takes a plain tick' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM shown_claims s WHERE s.work_id IS NULL AND s.field = 'part_of' AND s.role = 'section' AND s.value_place_id = p) THEN
    RAISE EXCEPTION 'a route with sections is walked on its sections' USING ERRCODE = 'check_violation';
  END IF;
  len := section_length_km(p);
  IF len IS NOT NULL AND greatest(NEW.from_km, NEW.to_km) > len THEN
    RAISE EXCEPTION 'a walk''s point lies beyond the section''s % km', len USING ERRCODE = 'check_violation';
  END IF;
  IF NOT NEW.walked_all AND NEW.from_km IS NOT NULL AND len IS NOT NULL
     AND (SELECT range_agg(numrange(least(w.f, w.t), greatest(w.f, w.t)))
            FROM (SELECT x.from_km AS f, x.to_km AS t FROM visit_walks x
                   WHERE x.visit_id = NEW.visit_id AND x.from_km IS NOT NULL AND x.id IS DISTINCT FROM NEW.id
                  UNION ALL SELECT NEW.from_km, NEW.to_km) w) @> numrange(0, len) THEN
    NEW.walked_all := true;
    NEW.km := NULL;
    NEW.from_km := NULL;
    NEW.to_km := NULL;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS visit_walks_fit ON visit_walks;
CREATE TRIGGER visit_walks_fit
  BEFORE INSERT OR UPDATE OF visit_id, from_km, to_km ON visit_walks
  FOR EACH ROW EXECUTE FUNCTION visit_walks_fit();


-- Two or more ticks of one traveller read or folded as one (ADR-0046 d5): the notes of each,
-- the earliest first and a note said twice once, the rating given with the later visit (its latest trip, else its
-- later mark) where they differ, and the earliest mark. The one rule for every path that makes two ticks one: the
-- twins' ticks read together (live_visits), a region's merge or flatten, a re-import and a view's deletion
-- (fold_visit()).
CREATE OR REPLACE FUNCTION visit_merge(ids int[]) RETURNS TABLE (notes text, rating smallint, marked_at timestamptz)
LANGUAGE sql STABLE AS $$
  SELECT left(string_agg(x.notes, E'\n\n' ORDER BY x.marked_at, x.id) FILTER (WHERE x.first_said), 4000),
         (array_agg(x.rating ORDER BY x.last_trip DESC NULLS LAST, x.marked_at DESC, x.id DESC) FILTER (WHERE x.rating IS NOT NULL))[1],
         min(x.marked_at)
    FROM (SELECT v.id, v.notes, v.rating, v.marked_at,
                 (SELECT max(upper(t.days)) FROM visit_trips t WHERE t.visit_id = v.id) AS last_trip,
                 row_number() OVER (PARTITION BY v.notes ORDER BY v.marked_at, v.id) = 1 AS first_said
            FROM visits v WHERE v.id = ANY (ids)) x
$$;

-- Folds a traveller's tick into another on the same referent (a region's merge or flatten, a re-import, a view's
-- deletion: ADR-0219 d6): the kept visit takes the other's trips, walks, answers and suggestions, and the notes, rating
-- and mark visit_merge() gives the two; the other is deleted. An answer that named one tick of the two by the other is
-- moot and goes. A "where" both ticks gave goes from the folded one, and the sides that located its sighting locate the
-- kept one's instead, a side both gave once: the hippo's sighting at Victoria Falls, seen from the Zambian bank, stays
-- seen from there.
CREATE OR REPLACE FUNCTION fold_visit(p_kept int, p_gone int) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  m record;
BEGIN
  SELECT * INTO m FROM visit_merge(ARRAY[p_kept, p_gone]);
  UPDATE visit_trips SET visit_id = p_kept, updated_at = now() WHERE visit_id = p_gone;
  UPDATE visit_walks SET visit_id = p_kept WHERE visit_id = p_gone;
  -- each "where" of the folded tick the kept one gave too, with the kept one's twin: its sides move onto the twin
  WITH twin AS (
    SELECT a.id AS gone_id, b.id AS kept_id
      FROM visit_answers a JOIN visit_answers b ON b.visit_id = p_kept AND b.question = 'where' AND b.answer_visit_id = a.answer_visit_id
     WHERE a.visit_id = p_gone AND a.question = 'where'),
  said AS (
    DELETE FROM visit_answers s USING twin f
     WHERE s.where_answer_id = f.gone_id
       AND EXISTS (SELECT 1 FROM visit_answers t WHERE t.where_answer_id = f.kept_id AND t.answer_visit_id = s.answer_visit_id)
    RETURNING s.id)
  UPDATE visit_answers s SET visit_id = p_kept, where_answer_id = f.kept_id FROM twin f
   WHERE s.where_answer_id = f.gone_id AND s.id NOT IN (SELECT said.id FROM said);
  DELETE FROM visit_answers a
   WHERE (a.visit_id = p_gone AND a.answer_visit_id = p_kept) OR (a.visit_id = p_kept AND a.answer_visit_id = p_gone)
      OR (a.visit_id = p_gone AND EXISTS (SELECT 1 FROM visit_answers b WHERE b.visit_id = p_kept
                                            AND ((b.answer_visit_id = a.answer_visit_id AND b.where_answer_id IS NOT DISTINCT FROM a.where_answer_id)
                                                 OR (b.question = 'which' AND b.other_place_id = a.other_place_id))))
      OR (a.answer_visit_id = p_gone AND EXISTS (SELECT 1 FROM visit_answers b WHERE b.visit_id = a.visit_id AND b.answer_visit_id = p_kept
                                                   AND b.where_answer_id IS NOT DISTINCT FROM a.where_answer_id));
  UPDATE visit_answers SET visit_id = p_kept WHERE visit_id = p_gone;
  UPDATE visit_answers SET answer_visit_id = p_kept WHERE answer_visit_id = p_gone;
  UPDATE suggestions SET visit_id = p_kept WHERE visit_id = p_gone;
  UPDATE visits SET notes = m.notes, rating = m.rating, marked_at = m.marked_at, updated_at = now() WHERE id = p_kept;
  DELETE FROM visits WHERE id = p_gone;
END $$;
