-- model.sql § 15, the settle entry points: the commit's trigger function, the dirty views, the immediate settle, the
--   bounds marked, and the stops of an itinerary.

-- At commit, settles every subject the transaction marked, once: the views first (derive_view(), a member added,
-- a region moved or closed, a release published), whose derivation re-pairs the places on what moved and marks those
-- inside a brick cut for the first time, and marks the travellers holding a key of a region whose ground moved
-- (derive_view_outlines()), and the maps whose place
-- feeds read the view's regions through a label;
-- then the places and the works, then their nodes on every map (settle_nodes()), then each map an edit touched, whole
-- (its pairs), and names what the nodes list and compose of all of them (settle_lists_due: the subjects a settle
-- settled or whose crowded mark it moved) for one write after its loop.
-- Its loop takes what a settle marks in turn (a folded venue's works, a venue whose works changed) and stops; then it
-- writes what the nodes list and compose of everything the loop settled, once (settle_node_lists(): each map an edit
-- touched, whole or from its lists or its compositions on, and every list and every tree's path holding a subject settled), so the
-- trees it locks are locked at one step, in id order, after every place and kind it locked (lock_space()); its last
-- step, the one reach of a place's or a work's holders, marks the travellers holding what it took (reach_travellers():
-- those holding a place or a work it settled, by the stored rows' indexes, travellers_reached(); and, once any place it
-- settled has a line, every traveller with a walk, wherever they walked: a line drawn or moved over a walked stage reaches
-- the stage's walker, whose own tick is not on it, and the commit holds no line's old course to narrow it by, so a run
-- restating the Kungsleden's length re-derives the Camino's walkers too, on the rare event and never on a write), for the
-- background pass to derive again, leaving out what only a proposed version marked. It runs as
-- tyr_settle (§ 17), since a deferred trigger fires as the session's role, which may not call the settle functions; no
-- writer has a step of its own to remember. The views' step is settle_dirty_views().
CREATE OR REPLACE FUNCTION settle_at_commit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  p int[];
  pg int[];
  rp int[];
  w int[];
  rw int[];
  vs int[];
  ms smallint[];
  ml smallint[];
  mc smallint[];
  rounds int := 0;
  reach_p int[];
  reach_w int[];
  all_mc smallint[];
  all_ml smallint[];
BEGIN
  -- the subjects whose lists and trees are written after the loop (settle_nodes(), settle_crowding_count())
  IF NOT own_work_tables('settle_lists_due') THEN
    CREATE TEMP TABLE settle_lists_due OF settle_lists_due_row ON COMMIT DELETE ROWS;
  END IF;
  PERFORM plpgsql_check_pragma('table: settle_lists_due(LIKE settle_lists_due_row)');
  LOOP
    vs := settle_dirty_views();
    WITH dp AS (DELETE FROM dirty_places WHERE txid = pg_current_xact_id() RETURNING place_id, ground, reach)
    SELECT array_agg(place_id), array_agg(place_id) FILTER (WHERE ground), array_agg(place_id) FILTER (WHERE reach)
      INTO p, pg, rp FROM dp;
    WITH dw AS (DELETE FROM dirty_works WHERE txid = pg_current_xact_id() RETURNING work_id, reach)
    SELECT array_agg(work_id), array_agg(work_id) FILTER (WHERE reach) INTO w, rw FROM dw;
    WITH dm AS (DELETE FROM dirty_maps WHERE txid = pg_current_xact_id() RETURNING map_id, pairs, lists)
    SELECT array_agg(DISTINCT map_id) FILTER (WHERE pairs), array_agg(DISTINCT map_id) FILTER (WHERE lists), array_agg(DISTINCT map_id)
      INTO ms, ml, mc FROM dm;
    EXIT WHEN p IS NULL AND w IS NULL AND vs IS NULL AND mc IS NULL;
    reach_p := reach_p || rp;
    reach_w := reach_w || rw;
    rounds := rounds + 1;
    IF rounds > 5 THEN
      RAISE EXCEPTION 'settle does not converge';
    END IF;
    IF p IS NOT NULL THEN PERFORM settle(p, coalesce(pg, '{}')); END IF;
    IF w IS NOT NULL THEN PERFORM settle_works(w); END IF;
    IF p IS NOT NULL OR w IS NOT NULL THEN PERFORM settle_nodes(p, w); END IF;
    IF ms IS NOT NULL THEN PERFORM settle_nodes(NULL, NULL, ms); END IF;
    all_mc := all_mc || mc;
    all_ml := all_ml || ml;
  END LOOP;
  WITH d AS (DELETE FROM settle_lists_due RETURNING place_id, work_id)
  SELECT array_agg(DISTINCT d.place_id) FILTER (WHERE d.place_id IS NOT NULL), array_agg(DISTINCT d.work_id) FILTER (WHERE d.work_id IS NOT NULL)
    INTO p, w FROM d;
  PERFORM settle_node_lists(p, w, ARRAY(SELECT DISTINCT x FROM unnest(all_mc) x), ARRAY(SELECT DISTINCT x FROM unnest(all_ml) x));
  PERFORM reach_travellers(travellers_reached(reach_p, reach_w)
                           || ARRAY(SELECT wk.user_id FROM visit_walks wk
                                     WHERE EXISTS (SELECT 1 FROM unnest(reach_p) a(id) JOIN places p ON p.id = a.id WHERE p.line IS NOT NULL)), 'catalogue');
  DELETE FROM settle_due WHERE txid = pg_current_xact_id();
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS settle_at_commit ON settle_due;
CREATE CONSTRAINT TRIGGER settle_at_commit
  AFTER INSERT ON settle_due
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION settle_at_commit();


-- settle_at_commit()'s first step: takes the views the transaction marked, whole or by region, derives them again
-- (refresh_world_view_ground(), which marks the travellers holding a key of a region whose ground moved) and the maps whose
-- place feeds read their regions; the views it took, NULL when none.
CREATE OR REPLACE FUNCTION settle_dirty_views() RETURNS int[] LANGUAGE plpgsql AS $$
DECLARE
  vs int[];
  whole_vs int[];
  regs int[];
  part_vs int[];
BEGIN
  WITH dv AS (DELETE FROM dirty_views WHERE txid = pg_current_xact_id() RETURNING world_view_id, region_id)
  SELECT array_agg(DISTINCT world_view_id), array_agg(DISTINCT world_view_id) FILTER (WHERE region_id IS NULL),
         array_agg(DISTINCT region_id) FILTER (WHERE region_id IS NOT NULL)
    INTO vs, whole_vs, regs FROM dv;
  IF vs IS NOT NULL THEN
    IF whole_vs IS NOT NULL THEN
      PERFORM refresh_world_view_ground(whole_vs);
    END IF;
    part_vs := ARRAY(SELECT unnest(vs) EXCEPT SELECT unnest(coalesce(whole_vs, '{}')));
    IF cardinality(part_vs) > 0 THEN
      PERFORM refresh_world_view_ground(part_vs, regs);
    END IF;
    -- a view derived again may move the works a scale holds through its regions (a map with a place feed)
    PERFORM mark_maps(ARRAY(SELECT DISTINCT t.map_id FROM map_terms t JOIN region_keys rk ON rk.id = t.region_key_id
                              JOIN map_feeds f ON f.map_id = t.map_id AND f.feed !~ '^P' AND f.feed <> 'own_item'
                             WHERE t.vocab = 'region' AND rk.world_view_id = ANY (vs)));
    -- and the lists of a node bounded by a label of theirs, which hold what lies in the label's regions
    PERFORM mark_maps(ARRAY(SELECT DISTINCT n.map_id FROM map_nodes n
                              JOIN map_node_terms nt ON nt.node_id = n.id AND nt.vocab = 'region'
                              JOIN map_terms t ON t.map_id = nt.map_id AND t.vocab = 'region' AND t.term = nt.term
                              JOIN region_keys rk ON rk.id = t.region_key_id
                             WHERE n.bounded AND rk.world_view_id = ANY (vs)), false);
  END IF;
  RETURN vs;
END $$;

-- A writer that reads derived state back inside its own transaction (a dry run, a preview run) settles early; the
-- commit still settles whatever it writes afterwards.
CREATE OR REPLACE FUNCTION settle_now() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  SET CONSTRAINTS settle_at_commit IMMEDIATE;
  SET CONSTRAINTS settle_at_commit DEFERRED;
END $$;

-- The daily job marks the subjects whose shown values have a bound in the days it has not marked yet (a name that
-- changes, a position that moves, a listing, a standing or a closure that ends) and the regions whose member's period
-- starts or ends in them, so a cache read as "today" follows the day, and a day the stack was down is caught up. It
-- reaches the travellers of those subjects itself: their stored state was read on the day it was derived (a whole's leaf
-- on its days, a place's ground on them), which the day moves with no settled row moving; and every traveller where a
-- release's or a pickable view's bound falls in the days.
-- Every as-of read is a range test and needs no job.
CREATE OR REPLACE FUNCTION mark_bounds_passed(from_day int, to_day int) RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  p int[];
  w int[];
  g int[];
  vs int[];
BEGIN
  SELECT array_agg(DISTINCT c.place_id) FILTER (WHERE c.place_id IS NOT NULL), array_agg(DISTINCT c.work_id) FILTER (WHERE c.work_id IS NOT NULL)
    INTO p, w
    FROM claim_versions v JOIN claims c ON c.id = v.claim_id
   WHERE v.status = 'accepted' AND v.retracted_at IS NULL AND v.timed
     AND ((lower(v.valid) > from_day AND lower(v.valid) <= to_day) OR (upper(v.valid) > from_day AND upper(v.valid) <= to_day));
  PERFORM mark_places(p);
  PERFORM mark_works(w);
  PERFORM reach_travellers(travellers_reached(p, w), 'day');
  -- the regions a member's period starts or ends in the window: Croatia joins a Schengen area on 2023-01-01,
  -- the United Kingdom leaves the EU after 2020-01-31; their views derive them again at this commit
  SELECT array_agg(DISTINCT m.region_id), array_agg(DISTINCT g2.world_view_id) INTO g, vs
    FROM region_members m JOIN regions g2 ON g2.id = m.region_id
   WHERE (lower(m.valid) > from_day AND lower(m.valid) <= to_day) OR (upper(m.valid) > from_day AND upper(m.valid) <= to_day);
  PERFORM mark_views(vs, g);
  -- a release starting or ending to speak, or a point of view starting or ending to be one a reader may pick, in the
  -- window: every traveller's rows read today as the release and the views of the day they were derived on, so every
  -- traveller is reached
  IF EXISTS (SELECT 1 FROM canon_releases r CROSS JOIN LATERAL (VALUES (lower(release_days(r.id))), (upper(release_days(r.id)))) b(x)
              WHERE r.state = 'live' AND b.x > from_day AND b.x <= to_day)
     OR EXISTS (SELECT 1 FROM points_of_view v CROSS JOIN LATERAL (VALUES (lower(v.valid)), (upper(v.valid))) b(x)
                 WHERE v.kind IN ('canon', 'party') AND b.x > from_day AND b.x <= to_day) THEN
    PERFORM reach_travellers(travellers_all(), 'day');
  END IF;
  RETURN coalesce(cardinality(p), 0) + coalesce(cardinality(w), 0) + coalesce(cardinality(g), 0);
END $$;

CREATE OR REPLACE FUNCTION mark_bounds_passed() RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  last int;
  n int;
BEGIN
  SELECT dw.day INTO last FROM bounds_watermark dw WHERE dw.job = 'mark_bounds_passed' FOR UPDATE;
  n := mark_bounds_passed(coalesce(last, (SELECT today_day()) - 1), (SELECT today_day()));
  INSERT INTO bounds_watermark (job, day) VALUES ('mark_bounds_passed', (SELECT today_day()))
  ON CONFLICT (job) DO UPDATE SET day = EXCLUDED.day;
  RETURN n;
END $$;

-- Every subject, after a change no trigger sees (a base-layer reload, a field registry migration), ground included,
-- every view whole, and every map whole.
CREATE OR REPLACE FUNCTION mark_all() RETURNS int LANGUAGE plpgsql AS $$
BEGIN
  PERFORM mark_places(ARRAY(SELECT id FROM places), true);
  PERFORM mark_works(ARRAY(SELECT id FROM works));
  PERFORM mark_views(ARRAY(SELECT id FROM world_views));
  PERFORM mark_maps(ARRAY(SELECT id FROM maps));
  RETURN ((SELECT count(*) FROM places) + (SELECT count(*) FROM works) + (SELECT count(*) FROM world_views) + (SELECT count(*) FROM maps))::int;
END $$;

-- A catalogue check (the register's row ADR-555, data assertions over derived tables): what a whole
-- counts, derived again by settle()'s own walk (whole_walk()) over the shown edges (part_edges()), and compared with
-- whole_leaves: a row a missed mark left stale is named, its whole and leaf with whether it is stored and whether it is
-- derived. Empty when the derived table is in step. Read by the admin panel's Catalogue Checks; a long read, never on a
-- hot path.
CREATE OR REPLACE FUNCTION whole_leaves_out_of_step()
RETURNS TABLE (whole_id int, leaf_id int, stored boolean, derived boolean)
LANGUAGE sql STABLE AS $$
  WITH w AS (
    SELECT ARRAY(SELECT DISTINCT coalesce(p.merged_into_id, p.id)
                   FROM claim_versions v JOIN places p ON p.id = v.value_place_id
                  WHERE v.field = 'part_of' AND v.retracted_at IS NULL) AS ids),
  want AS (SELECT x.whole_id, x.leaf_id, x.depth, x.leaf_days FROM w CROSS JOIN LATERAL whole_walk(w.ids, part_edges(w.ids)) x)
  SELECT coalesce(s.whole_id, d.whole_id), coalesce(s.leaf_id, d.leaf_id), s.whole_id IS NOT NULL, d.whole_id IS NOT NULL
    FROM whole_leaves s FULL JOIN want d ON d.whole_id = s.whole_id AND d.leaf_id = s.leaf_id
   WHERE s.whole_id IS NULL OR d.whole_id IS NULL OR s.depth <> d.depth OR s.leaf_days <> d.leaf_days
$$;

-- An itinerary's stops in their order (#1676): the Golden Triangle reads Delhi, Agra, Jaipur. A stop is a
-- place shown today as a member of the itinerary by a statement carrying its ordinal (Wikidata's series ordinal, or a
-- curator's); of two sources' numbers for one stop the better-ranked shows, as for every relation, and a tie (a
-- source's duplicate) is read by the stop's id. A member with no ordinal is not in the order. A route's own stops are
-- its stop geometries (#1948), never read here.
CREATE OR REPLACE FUNCTION itinerary_stops(itinerary int)
RETURNS TABLE (ordinal smallint, place_id int)
LANGUAGE sql STABLE AS $$
  SELECT sc.ordinal, sc.place_id FROM shown_claims sc
   WHERE sc.place_id = ANY (ARRAY(SELECT c.place_id FROM claim_versions v JOIN claims c ON c.id = v.claim_id
                                   WHERE v.value_place_id = itinerary_stops.itinerary AND v.field = 'part_of'
                                     AND v.retracted_at IS NULL AND v.ordinal IS NOT NULL))
     AND sc.work_id IS NULL AND sc.field = 'part_of' AND sc.role = 'member' AND sc.ordinal IS NOT NULL
     AND sc.value_place_id = itinerary_stops.itinerary AND sc.shown_days @> (SELECT today_day())
   ORDER BY sc.ordinal, sc.place_id
$$;
