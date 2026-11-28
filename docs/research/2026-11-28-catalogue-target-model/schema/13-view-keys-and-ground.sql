-- model.sql § 13, the region keys of a view's regions (moved, landed, re-pointed), and the ground tests they and a
--   release's check read.

-- A curator's placement on a view's region is refused while the region has no ground (ADR-0219 d3): a placed_in
-- on a region whose members name nothing the release holds and draw nothing would list the place nowhere. One on a
-- region drawn at sea lists there (ADR-0219 d7: the Dogger Bank Wind Farm on the Dogger Bank). Read on
-- the ground the last commit derived (region_has_ground()); a writer that adds a region's members and places on it in
-- one transaction derives first (settle_now()). A source's placed_in is read and asked about, never refused here. No
-- statement names a region of a traveller's own view, whoever states it: the map is its owner's, private, and goes
-- with them.
CREATE OR REPLACE FUNCTION placement_has_ground() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  g int;
BEGIN
  IF EXISTS (SELECT 1 FROM region_keys rk JOIN world_views w ON w.id = rk.world_view_id
              WHERE rk.id = NEW.value_region_key AND w.kind = 'traveller') THEN
    RAISE EXCEPTION 'region key % is of a traveller''s own view: no statement names it', NEW.value_region_key
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.field = 'placed_in' AND NEW.value_region_key IS NOT NULL THEN
    SELECT rk.region_id INTO g
      FROM region_keys rk JOIN claims c ON c.id = NEW.claim_id JOIN sources so ON so.id = c.source_id AND so.role = 'curator'
     WHERE rk.id = NEW.value_region_key AND rk.region_id IS NOT NULL;
    IF g IS NOT NULL AND NOT region_has_ground(g) THEN
      RAISE EXCEPTION 'a placement on region % names no ground: the region holds nothing of the release', g
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- a curator's placement on a view's region with no ground is refused; after claim_versions_gate, which fills
-- the version's field (BEFORE triggers fire in name order)
DROP TRIGGER IF EXISTS claim_versions_placement_ground ON claim_versions;
CREATE TRIGGER claim_versions_placement_ground
  BEFORE INSERT ON claim_versions
  FOR EACH ROW WHEN (NEW.value_region_key IS NOT NULL)
  EXECUTE FUNCTION placement_has_ground();


-- A view region's key, made where it has none: the one key a tick, a scope and a statement name the region by.
CREATE OR REPLACE FUNCTION region_view_key(region integer) RETURNS integer LANGUAGE sql AS $$
  INSERT INTO region_keys (region_id, world_view_id, label)
  SELECT g.id, g.world_view_id, g.name FROM regions g
   WHERE g.id = region AND NOT EXISTS (SELECT 1 FROM region_keys k WHERE k.region_id = region);
  SELECT k.id FROM region_keys k WHERE k.region_id = region;
$$;

-- The ticks one view key holds moved to another (move_key_holders()): a traveller ticking both keeps one visit
-- (fold_visit()), and the rest move in one statement, naming the change p_change where one is given. It runs as
-- tyr_settle, so its statements are no traveller's own: they mark the travellers whose ticks they move (visits_follow()
-- reads current_user, as places_mark_merge does), never derive them in the merge's transaction.
CREATE OR REPLACE FUNCTION move_key_ticks(p_from int, p_to int, p_change int) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  t record;
BEGIN
  FOR t IN SELECT k.id AS kept, g.id AS gone FROM visits g JOIN visits k ON k.user_id = g.user_id AND k.region_key_id = p_to
            WHERE g.region_key_id = p_from LOOP
    PERFORM fold_visit(t.kept, t.gone);
  END LOOP;
  UPDATE visits SET region_key_id = p_to, region_change_id = coalesce(p_change, region_change_id), updated_at = now()
   WHERE region_key_id = p_from;
END $$;

-- Moves the ticks, the curators' scopes, the maps' region labels and their sighting scopes one view key holds to another (a region's merge or
-- flatten, ADR-0219 d6: a tick is never lost, and the successor holds the ground it was on). A tick moved onto wider
-- ground waits lighter, naming the change (p_change: ADR-0219 d6, "which of these were you in?"). A traveller ticking
-- both keeps one visit (fold_visit(): both trips, both notes, the later visit's rating), a curator scoped on both one
-- scope. A label follows as a tick does (Brick Gothic's "Northern Germany" names the region it was merged into), and
-- its map is derived again (mark_map_edits()). A merge is a rare event for the travellers whose ticks it moves: its
-- tick statements are settle's own (move_key_ticks()), so they mark the travellers (visits_follow()), once each however
-- many of them moved their ticks.
CREATE OR REPLACE FUNCTION move_key_holders(p_from int, p_to int, p_change int DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM move_key_ticks(p_from, p_to, p_change);
  DELETE FROM curator_assignments a
   WHERE a.region_key_id = p_from AND EXISTS (SELECT 1 FROM curator_assignments b WHERE b.user_id = a.user_id AND b.region_key_id = p_to);
  UPDATE curator_assignments SET region_key_id = p_to WHERE region_key_id = p_from;
  UPDATE map_terms SET region_key_id = p_to WHERE region_key_id = p_from;
  DELETE FROM map_scope_regions s
   WHERE s.region_key_id = p_from AND EXISTS (SELECT 1 FROM map_scope_regions o WHERE o.map_id = s.map_id AND o.region_key_id = p_to);
  UPDATE map_scope_regions SET region_key_id = p_to WHERE region_key_id = p_from;
END $$;

-- Lands a view key on a region holding its ground (ADR-0219 d7): a merge or a flatten onto the same bricks,
-- or the world-view import re-pointing a key at the region that replaces its own (thieboudienne's Senegal re-imported
-- from Wikivoyage). Its statements, ticks and scopes follow. Where the region has a key already the two become one:
-- the statements name the survivor, their value, the region, unchanged (claim_versions_guard), the holders move
-- (move_key_holders()) and the emptied key goes, unless the curators' history names it: then it stays, naming no
-- region, with its label and the change that folded it (p_change), so an act taken in "Zealand" still names Zealand,
-- merged into Denmark (ADR-0040 d7: an act is never rewritten). Returns the key that names the region. The world-view
-- import calls it for each key it re-points; repoint_region_keys() for a merge or a flatten.
CREATE OR REPLACE FUNCTION land_region_key(p_key int, p_region int, p_change int DEFAULT NULL) RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  kept int;
BEGIN
  UPDATE region_keys k SET region_id = g.id, world_view_id = g.world_view_id, region_change_id = NULL, mapped_at = now()
    FROM regions g WHERE g.id = p_region AND k.id = p_key;
  SELECT k.id INTO kept FROM region_keys k WHERE k.region_id = p_region AND k.id <> p_key;
  IF kept IS NULL THEN
    RETURN p_key;
  END IF;
  UPDATE claim_versions SET value_region_key = kept WHERE value_region_key = p_key;
  PERFORM move_key_holders(p_key, kept);
  IF EXISTS (SELECT 1 FROM curation_log l WHERE l.region_key_id = p_key) THEN
    UPDATE region_keys SET region_id = NULL, region_change_id = p_change, mapped_at = now() WHERE id = p_key;
  ELSE
    DELETE FROM region_keys WHERE id = p_key;
  END IF;
  RETURN kept;
END $$;

-- An editor's change of a view's region, as its key reads it (ADR-0219 d6, d7), recorded before the region
-- writer moves its members or deletes it. A merge or a flatten onto a region holding the same bricks lands the key
-- there (land_region_key()): smørrebrød placed in a "Zealand" merged into an equal "Denmark" lists in Denmark, and
-- nothing is asked. Any other merge or flatten moves the key's ticks and scopes to the successor's key, which holds the
-- ground they were on (Kiviks marknad's visitors were in Skåne County), and leaves its statements on the key, which
-- keeps the change: the queue asks a curator where they go, the successor offered (region_gone, region_gone_offers()).
-- A split, a deletion, a pruning, a replaced view and a closing keep the change on the key the same way; the region
-- writer moves the ticks, scopes and maps' labels as ADR-0219 d6 says, and a closed region keeps its ticks
-- while its placements are asked (ADR-0219 d7: Artsakh). A key the change leaves naming nothing, no act of the
-- curators' history included, is deleted. The change is recorded before the region writer moves the members, so a merge
-- reads the successor's width as the members will make it: its leaves and the merged region's together.
CREATE OR REPLACE FUNCTION repoint_region_keys() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  k int := (SELECT rk.id FROM region_keys rk WHERE rk.region_id = NEW.region_id);
BEGIN
  IF k IS NULL THEN
    RETURN NULL;
  END IF;
  IF NEW.act IN ('merged', 'flattened') AND NEW.successor_region_id IS NOT NULL THEN
    -- the same bricks (ADR-0219 d4, d7): each covers the other. Tuscany re-imported over its own leaf does; Kristianstad
    -- County and the Malmöhus County it merges into do not
    IF NEW.successor_region_id IN (SELECT regions_covering(NEW.region_id))
       AND NEW.region_id IN (SELECT regions_covering(NEW.successor_region_id)) THEN
      PERFORM land_region_key(k, NEW.successor_region_id, NEW.id);
      RETURN NULL;
    END IF;
    -- a successor on the counting layer (one leaf, with the merged region's) counts the tick as it stood; any wider
    -- one waits lighter: Tuscany merged into Umbria leaves its tick lighter on a region of two leaves
    PERFORM move_key_holders(k, region_view_key(NEW.successor_region_id),
                             CASE WHEN (SELECT count(DISTINCT rc.canon_region_id) FROM region_canon rc
                                         WHERE rc.region_id IN (NEW.region_id, NEW.successor_region_id)) <> 1 THEN NEW.id END);
  END IF;
  IF EXISTS (SELECT 1 FROM claim_versions v WHERE v.value_region_key = k)
     OR EXISTS (SELECT 1 FROM visits v WHERE v.region_key_id = k)
     OR EXISTS (SELECT 1 FROM curator_assignments a WHERE a.region_key_id = k)
     OR EXISTS (SELECT 1 FROM curation_log l WHERE l.region_key_id = k)
     OR EXISTS (SELECT 1 FROM map_terms t WHERE t.region_key_id = k) THEN
    UPDATE region_keys SET region_change_id = NEW.id, mapped_at = now() WHERE id = k;
  ELSE
    DELETE FROM region_keys WHERE id = k;
  END IF;
  RETURN NULL;
END $$;

-- an editor's change of a region moves or marks its key (ADR-0219 d6, d7); a region that gains children keeps it
DROP TRIGGER IF EXISTS region_changes_repoint_keys ON region_changes;
CREATE TRIGGER region_changes_repoint_keys
  AFTER INSERT ON region_changes
  FOR EACH ROW WHEN (NEW.region_id IS NOT NULL AND NEW.act <> 'gained_children')
  EXECUTE FUNCTION repoint_region_keys();


-- The views a transaction marked (dirty_views), derived at its commit by settle_at_commit and by nothing else:
-- each view's touched regions and their ancestors, or the whole view, against the release readers read
-- (derive_view), one view at a time in id order, under the placement lock alone, taken before any view's lock: a view's
-- derivation rewrites the rows of the places on what moved without locking them, so a settle in progress commits first
-- and one that starts waits for this commit (lock_space()).
CREATE OR REPLACE FUNCTION refresh_world_view_ground(views integer[], touched integer[] DEFAULT NULL) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  v int;
BEGIN
  PERFORM pg_advisory_xact_lock(lock_space('placement'));
  FOR v IN SELECT w.id FROM world_views w WHERE w.id = ANY (views) ORDER BY w.id LOOP
    PERFORM derive_view(v, CASE WHEN touched IS NOT NULL THEN ARRAY(SELECT g.id FROM regions g WHERE g.id = ANY (touched) AND g.world_view_id = v) END);
  END LOOP;
  -- a whole view derived again rewrites its rows at once: the planner reads them from here on, never the statistics
  -- of the tables before them (a region's list planned on them scans every membership); a plain ANALYZE, which waits
  -- for another derivation's commit, as follow_statistics() says
  IF touched IS NULL THEN
    ANALYZE place_view_regions, region_canon, region_bricks;
  END IF;
END;
$$;

-- A place a traveller can tick: one a reader is offered, stated once for every side that asks it. A membership of it
-- is offered today, or a record of it is accepted, another source's or, on a place only curators record, theirs (a
-- place a curator made takes its tick; a curator's note on an arrival still waiting does not make it seen). A serial
-- site's component, recorded in its whole and offered in no kind, is one: the Roman fort at Iža, a part of the Danube
-- Limes on the river that is the border. Read by visits_fit (what a tick may name) and by the release's D074 test
-- (release_problems(), rough_pieces_near_places()): a piece the canon leaves rough is ground a tick is placed on once
-- such a place stands within 1 km of it, its region whichever neighbour the piece went to.
CREATE OR REPLACE FUNCTION place_tickable(p int) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM memberships m WHERE m.place_id = p AND m.offered_days @> (SELECT today_day()))
      OR EXISTS (SELECT 1 FROM records r JOIN sources so ON so.id = r.source_id WHERE r.place_id = p AND r.status = 'accepted'
                    AND (so.role <> 'curator' OR NOT EXISTS (SELECT 1 FROM records o JOIN sources oo ON oo.id = o.source_id
                                                             WHERE o.place_id = p AND oo.role <> 'curator')))
$$;

-- Whether an own area that placed no brick stands on ground its rule's region already holds: the region's
-- bricks cover its land (its outline, where it states none) to the cut's floor. On GADM 4.1 Northern Bhutan's outline
-- lies wholly in Bhutan's own unit (Kurtoed) and Hans Island's in Greenland's (Qaasuitsup): each rule takes nothing and
-- adds nothing because its region already has the ground, so the area is redundant on this substrate, a note and never
-- a problem, and the rule stays for a substrate that draws the units otherwise. An outline over sea alone, or one whose
-- ground another region holds in part, is not. Its callers name the rule's region and the area's ground (its land, or
-- its outline where it states none), so it is read only where a rule meets its own area, never once for each rule of
-- the release: a mirror's rules are its units', thousands of them, none with an own area.
CREATE OR REPLACE FUNCTION own_area_redundant(rel smallint, region int, ground geometry) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT ST_Area(ST_CollectionExtract(ST_Difference(own_area_redundant.ground, coalesce(
           (SELECT ST_Union(b.geom) FROM canon_under(rel, own_area_redundant.region) u
              JOIN canon_region_bricks c ON c.release_id = rel AND c.region_id = u.region_id JOIN bricks b ON b.id = c.brick_id
             WHERE b.geom && own_area_redundant.ground AND ST_Intersects(b.geom, own_area_redundant.ground)),
           'SRID=4326;GEOMETRYCOLLECTION EMPTY'::geometry)), 3)) <= cut_floor()
$$;

-- D074's two numbers (R060), one declaration each: a piece of ground of 1 km² or more matters whoever holds it, and a
-- smaller one matters where a place a traveller can tick stands within 1 km of it. Numbers of the canon's rule, moved
-- only by a change of D074.
CREATE OR REPLACE FUNCTION rough_ground_km2() RETURNS double precision
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT 1::double precision $$;
CREATE OR REPLACE FUNCTION rough_ground_m() RETURNS double precision
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT 1000::double precision $$;

-- Whether which region holds a piece of ground changes what a traveller does (D074, R060): it is 1 km² or more, or a
-- place a traveller can tick (place_tickable(), a serial site's component as any other) stands within 1 km of it, and
-- reach metres further where only its point is known (a listed piece the cut did not produce: as far as a strip of its
-- area can reach). The one test of every piece the canon may leave rough: release_problems() names such a piece only
-- where it holds, and release_notes() lists a listed strip of one edition the derivation did not produce that it lets
-- stay rough.
CREATE OR REPLACE FUNCTION ground_matters(g geometry, reach double precision, km2 double precision) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT ground_matters.km2 >= rough_ground_km2()
      OR EXISTS (SELECT 1 FROM places p
                  WHERE p.merged_into_id IS NULL
                    AND p.location && ST_Expand(ground_matters.g, reach_deg(rough_ground_m() + ground_matters.reach,
                                                                    ST_Y(ST_PointOnSurface(ground_matters.g))))
                    AND ST_DWithin(p.location::geography, ground_matters.g::geography, rough_ground_m() + ground_matters.reach)
                    AND place_tickable(p.id))
$$;
