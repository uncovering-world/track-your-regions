-- What is derived across tables is derived once, at commit, for the places a write marked (#3351,
-- ADR-0283 decision 2.3): where a place's ground lies in every world view, what a curator's hand
-- placement lists it in (db/init/11-hand-placement.sql), and from there the regions it is in
-- (db/init/09-placement.sql); and what lies within what for the two places of a pair a curator
-- answered (db/init/08-ground.sql). A write marks and derives nothing. The commit
-- derives for every place marked, so an outline and the regions it gives are written together or not
-- at all: a part of a serial site whose outline went is never left in the regions of that outline.
-- What is derived from the row itself (shape, coordinate, standing) stays immediate.

-- The places a transaction's writes marked. A row lives inside its transaction: the commit's
-- settling takes it out, so a reader finds the table empty. The transaction is part of the row
-- because two writers may mark one place at once, and neither may wait on the other's mark.
CREATE TABLE IF NOT EXISTS place_ground_marks (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    marked_in xid8 NOT NULL DEFAULT pg_current_xact_id(),
    place_id integer NOT NULL
);
-- The one world view to place it in: a region closed or opened in it. NULL: the place moved, in every view.
ALTER TABLE place_ground_marks ADD COLUMN IF NOT EXISTS world_view_id integer;
CREATE INDEX IF NOT EXISTS idx_place_ground_marks_marked_in ON place_ground_marks (marked_in);
COMMENT ON TABLE place_ground_marks IS 'The places a transaction''s writes moved, and those around a region it closed or opened, in that region''s world view alone (world_view_id), until its commit places them (#3351, ADR-0283 decision 2.3). Written by mark_place_ground, mark_place_of_record and mark_region_ground, emptied by settle_place_ground(); empty to every reader.';

-- Class (b): a write that changes where a place lies marks it: its coordinate, outline, line or pin,
-- or its being folded into another place, which is placed nowhere. The pin says whether a record of
-- shape none is placed by its kind records' points. A changed shape marks it too: only a point is
-- asked about the leaves near it (place_border_leaves_expected()), and Palace Square, an area while
-- it is a square, may become a point where it stands.
CREATE OR REPLACE FUNCTION mark_place_ground() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO place_ground_marks (place_id) VALUES (NEW.id);
  RETURN NULL;
END;
$$;

-- Class (b): a place without a pin lies where its kind records report it (place_record_regions()), so
-- a write that adds, moves or takes away such a point marks the places the record is and was of:
-- Wudang, whose parts are not read yet, is in Hubei by its World Heritage record. A place with a pin
-- reads none of these points and is not marked. One whose pin comes or goes is marked by that write,
-- so this may read the pin at any moment of the transaction. A place deleted with its records is gone.
CREATE OR REPLACE FUNCTION mark_place_of_record() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO place_ground_marks (place_id)
  SELECT e.id FROM experiences e
   WHERE e.id IN (OLD.experience_id, NEW.experience_id) AND e.pin IS NULL AND e.merged_into_id IS NULL;
  RETURN NULL;
END;
$$;

-- Class (c): the places a region's closing or opening may place elsewhere in its world view, a search by
-- box over every place's ground. A closed region holds no place, is no place's nearest leaf and is no
-- side of a border, and an open one may be each, so both ways the same places are read again: every
-- one whose ground lies in it or as near as a nearest leaf is looked for, and whatever it still lists.
-- Closing Azerbaijan leaves the platforms off its coast in no region, and opening it takes them back;
-- a chapel in Armenia is no longer asked whether it stands across the line. The boxes hold more than
-- the ground does, never less. Its hand placements are listed by hand_placement_marks.
CREATE OR REPLACE FUNCTION places_around_region(region integer) RETURNS SETOF integer
LANGUAGE sql STABLE AS $$
  WITH pieces AS MATERIALIZED (
    SELECT p.geom FROM region_geom_pieces p WHERE p.region_id = region
    UNION ALL
    SELECT r.geom FROM regions r
     WHERE r.id = region AND r.geom IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM region_geom_pieces p WHERE p.region_id = region)),
  near AS MATERIALIZED (
    SELECT ST_Expand(ST_Envelope(pieces.geom),
                     nearest_leaf_reach(least(greatest(abs(ST_YMin(pieces.geom)), abs(ST_YMax(pieces.geom))) + 1, 90))) AS box
      FROM pieces)
  SELECT e.id FROM near JOIN experiences e ON e.location && near.box
  UNION SELECT e.id FROM near JOIN experiences e ON e.boundary && near.box
  UNION SELECT e.id FROM near JOIN experiences e ON e.path && near.box
  UNION SELECT e.id FROM near JOIN source_records m ON m.reported_location && near.box
                     JOIN experiences e ON e.id = m.experience_id AND e.pin IS NULL
  UNION SELECT esr.experience_id FROM experience_shape_regions esr WHERE esr.region_id = region AND esr.basis <> 'named'
  UNION SELECT bl.experience_id FROM experience_border_leaves bl WHERE bl.region_id = region
$$;
COMMENT ON FUNCTION places_around_region(integer) IS 'The places whose ground lies in this region or as near as a nearest leaf is looked for, and those it lists: what its closing or opening places again (#3351, ADR-0219 decision 6).';

-- Class (b): a region closed as an entity, or opened again, marks the places around it, in its own
-- world view.
CREATE OR REPLACE FUNCTION mark_region_ground() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO place_ground_marks (place_id, world_view_id) SELECT p, NEW.world_view_id FROM places_around_region(NEW.id) AS p;
  RETURN NULL;
END;
$$;

-- What a transaction's writes changed of what hand placements list (ADR-0219 decision 7), until its
-- commit reads them again. A placement lists its place by the tree of every world view, so a write of
-- a placement names its place, and an edit of a tree names what moved, from which the commit finds the
-- placements around it (places_listed_around()). It lives inside its transaction, as the marks above.
CREATE TABLE IF NOT EXISTS hand_placement_marks (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    marked_in xid8 NOT NULL DEFAULT pg_current_xact_id(),
    -- A place a hand placement was written on.
    place_id integer,
    -- A region that gained or lost a member or a child: it and those above hold other ground.
    holder_id integer,
    -- A division a region gained or lost, whole or a cut of it.
    division_id integer,
    -- A region that moved, closed, opened or came to be, with all the ground of its branch.
    branch_id integer,
    CONSTRAINT hand_placement_marks_names_one CHECK (num_nonnulls(place_id, holder_id, division_id, branch_id) > 0)
);
CREATE INDEX IF NOT EXISTS idx_hand_placement_marks_marked_in ON hand_placement_marks (marked_in);
COMMENT ON TABLE hand_placement_marks IS 'What a transaction''s writes changed of what hand placements list in the other world views, until its commit lists them again (#3351, ADR-0219 decision 7). Written by mark_hand_placement, mark_region_tree and mark_region_member, emptied by settle_place_ground(); empty to every reader.';

-- Class (b): a hand placement made, moved to another region or place, asked about, answered or taken
-- away marks its place, and both places where a merge moved it. A place deleted with its rows is gone.
CREATE OR REPLACE FUNCTION mark_hand_placement() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO hand_placement_marks (place_id)
  SELECT e.id FROM experiences e WHERE e.id IN (OLD.experience_id, NEW.experience_id);
  RETURN NULL;
END;
$$;

-- Class (b): a region made, brought back by an undo, moved, closed, opened again or deleted: what
-- moved is its branch, and its old parent and its new one hold other ground.
CREATE OR REPLACE FUNCTION mark_region_tree() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO hand_placement_marks (holder_id, branch_id)
  SELECT m.holder, m.branch FROM (VALUES (OLD.parent_region_id, NEW.id), (NEW.parent_region_id, NEW.id)) AS m(holder, branch)
   WHERE num_nonnulls(m.holder, m.branch) > 0;
  RETURN NULL;
END;
$$;

-- Class (b): a member a region gained, lost, or holds another cut of: its region, and the ground.
CREATE OR REPLACE FUNCTION mark_region_member() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO hand_placement_marks (holder_id, division_id)
  SELECT m.holder, m.division FROM (VALUES (OLD.region_id, OLD.division_id), (NEW.region_id, NEW.division_id)) AS m(holder, division)
   WHERE m.holder IS NOT NULL;
  RETURN NULL;
END;
$$;

-- Class (b): a region made, and a write of a member (hold_member_tree()), hold their world view's tree
-- alone, from before they touch a region to the commit, as the edits that lock a region first do
-- (VIEW_TREE_LOCK, backend/src/db/locks.ts). It is no mark: the commit lists places again, which takes
-- their keys and shares every tree first, and a write that came to that with a region's row locked
-- would wait for an editor who holds the tree and waits for the row. Here, so that an import's match or
-- a review's accept, which write one member, need not remember it.
CREATE OR REPLACE FUNCTION hold_region_tree() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(2833, NEW.world_view_id);
  RETURN NEW;
END;
$$;

-- Class (b): the same for a write of a member, by its region: both regions' trees where it moves.
CREATE OR REPLACE FUNCTION hold_member_tree() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(2833, v.world_view_id)
     FROM (SELECT DISTINCT r.world_view_id FROM regions r
            WHERE r.id IN (OLD.region_id, NEW.region_id) ORDER BY r.world_view_id) v;
  RETURN COALESCE(NEW, OLD);
END;
$$;

-- Class (b): places every place the transaction marked, in every world view with geometry, lists again
-- the hand placements it wrote or whose regions it moved, and writes the regions each place is in from
-- there. Returns how many places it settled. The transaction's first deferred mark settles them all,
-- and the marks after it find none. A writer that reads the regions before its commit calls it itself;
-- the commit then settles only what changed after that. The keys of all its places are taken in one
-- pass, before the first is written. A place marked in one world view is placed in that one alone.
CREATE OR REPLACE FUNCTION settle_place_ground() RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  moved integer[];
  moved_in integer[];
  listed integer[];
  holders integer[];
  divisions integer[];
  branches integer[];
  world_view integer;
BEGIN
  WITH taken AS (DELETE FROM place_ground_marks WHERE marked_in = pg_current_xact_id() RETURNING id, place_id, world_view_id)
  SELECT COALESCE(array_agg(t.place_id ORDER BY t.id), '{}'), COALESCE(array_agg(t.world_view_id ORDER BY t.id), '{}')
    INTO moved, moved_in FROM taken t;
  WITH taken AS (DELETE FROM hand_placement_marks WHERE marked_in = pg_current_xact_id()
                 RETURNING place_id, holder_id, division_id, branch_id)
  SELECT array_agg(DISTINCT t.place_id) FILTER (WHERE t.place_id IS NOT NULL),
         array_agg(DISTINCT t.holder_id) FILTER (WHERE t.holder_id IS NOT NULL),
         array_agg(DISTINCT t.division_id) FILTER (WHERE t.division_id IS NOT NULL),
         array_agg(DISTINCT t.branch_id) FILTER (WHERE t.branch_id IS NOT NULL)
    INTO listed, holders, divisions, branches FROM taken t;
  IF holders IS NOT NULL OR divisions IS NOT NULL OR branches IS NOT NULL THEN
    listed := listed || places_listed_around(holders, divisions, branches);
  END IF;
  listed := ARRAY(SELECT DISTINCT p FROM unnest(listed) AS p);
  IF cardinality(moved) + cardinality(listed) = 0 THEN
    RETURN 0;
  END IF;
  PERFORM lock_place_regions(moved || listed);
  IF cardinality(moved) > 0 THEN
    FOR world_view IN SELECT DISTINCT r.world_view_id FROM regions r WHERE r.geom IS NOT NULL ORDER BY 1 LOOP
      PERFORM refresh_place_shape_regions(ARRAY(
        SELECT DISTINCT m.place FROM unnest(moved, moved_in) AS m(place, view) WHERE COALESCE(m.view, world_view) = world_view),
        world_view);
    END LOOP;
    PERFORM refresh_place_regions(ARRAY(SELECT unnest(moved) EXCEPT SELECT unnest(listed)));
  END IF;
  IF cardinality(listed) > 0 THEN
    PERFORM refresh_place_named_regions(listed);
  END IF;
  RETURN (SELECT count(DISTINCT p)::integer FROM unnest(moved || listed) AS p);
END;
$$;
COMMENT ON FUNCTION settle_place_ground() IS 'Places every place the transaction marked and lists again the hand placements it wrote or moved ground under, once (#3351). Called at commit by the deferred triggers on place_ground_marks and hand_placement_marks, and by a writer that reads the regions before its commit.';

-- Class (b): the commit's settling, as a trigger: the first deferred mark still standing calls it, and
-- that settling takes out every mark, so each later one finds itself gone and asks by its own key
-- alone: closing a country marks ten thousand places. The two mark tables count their ids apart, so an
-- id found in the other one settles once more, over nothing.
CREATE OR REPLACE FUNCTION place_ground_settles() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM place_ground_marks m WHERE m.id = NEW.id)
     OR EXISTS (SELECT 1 FROM hand_placement_marks m WHERE m.id = NEW.id) THEN
    PERFORM settle_place_ground();
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_place_ground_settles ON place_ground_marks;
CREATE CONSTRAINT TRIGGER trg_place_ground_settles
    AFTER INSERT ON place_ground_marks
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION place_ground_settles();
DROP TRIGGER IF EXISTS trg_hand_placement_settles ON hand_placement_marks;
CREATE CONSTRAINT TRIGGER trg_hand_placement_settles
    AFTER INSERT ON hand_placement_marks
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION place_ground_settles();

-- No column list on the update: place_ground() writes the coordinate and the pin, and a column list
-- names only what the statement sets. The geometry tests are exact and name their schema, for
-- pg_restore's empty search_path (crowding_follows_place_change, db/init/08-ground.sql).
DROP TRIGGER IF EXISTS trg_place_marks_ground_new ON experiences;
CREATE TRIGGER trg_place_marks_ground_new
    AFTER INSERT ON experiences
    FOR EACH ROW EXECUTE FUNCTION mark_place_ground();
DROP TRIGGER IF EXISTS trg_place_marks_ground ON experiences;
CREATE TRIGGER trg_place_marks_ground
    AFTER UPDATE ON experiences
    FOR EACH ROW WHEN (
      (OLD.location IS NULL) <> (NEW.location IS NULL) OR NOT public.ST_OrderingEquals(OLD.location, NEW.location)
      OR (OLD.boundary IS NULL) <> (NEW.boundary IS NULL) OR NOT public.ST_OrderingEquals(OLD.boundary, NEW.boundary)
      OR (OLD.path IS NULL) <> (NEW.path IS NULL) OR NOT public.ST_OrderingEquals(OLD.path, NEW.path)
      OR (OLD.pin IS NULL) <> (NEW.pin IS NULL) OR NOT public.ST_OrderingEquals(OLD.pin, NEW.pin)
      OR OLD.shape IS DISTINCT FROM NEW.shape
      OR OLD.merged_into_id IS DISTINCT FROM NEW.merged_into_id)
    EXECUTE FUNCTION mark_place_ground();

-- Row triggers with a test of their own, since a run writes tens of thousands of records and moves
-- few: a write that leaves the point, its kind, its verdict and its place alone queues nothing.
DROP TRIGGER IF EXISTS trg_record_marks_ground_new ON source_records;
CREATE TRIGGER trg_record_marks_ground_new
    AFTER INSERT ON source_records
    FOR EACH ROW WHEN (NEW.kind_id IS NOT NULL AND NEW.admission <> 'refused' AND NEW.reported_location IS NOT NULL)
    EXECUTE FUNCTION mark_place_of_record();
DROP TRIGGER IF EXISTS trg_record_marks_ground ON source_records;
CREATE TRIGGER trg_record_marks_ground
    AFTER UPDATE ON source_records
    FOR EACH ROW WHEN ((OLD.kind_id IS NOT NULL OR NEW.kind_id IS NOT NULL) AND (
      OLD.experience_id <> NEW.experience_id
      OR (OLD.kind_id IS NULL) <> (NEW.kind_id IS NULL)
      OR (OLD.admission = 'refused') <> (NEW.admission = 'refused')
      OR (OLD.reported_location IS NULL) <> (NEW.reported_location IS NULL)
      OR NOT public.ST_OrderingEquals(OLD.reported_location, NEW.reported_location)))
    EXECUTE FUNCTION mark_place_of_record();
DROP TRIGGER IF EXISTS trg_record_marks_ground_gone ON source_records;
CREATE TRIGGER trg_record_marks_ground_gone
    AFTER DELETE ON source_records
    FOR EACH ROW WHEN (OLD.kind_id IS NOT NULL AND OLD.admission <> 'refused' AND OLD.reported_location IS NOT NULL)
    EXECUTE FUNCTION mark_place_of_record();

-- An automatic row marks nothing: the settling itself writes tens of thousands of them. What it writes on
-- a manual row, the list, is not among what these compare.
DROP TRIGGER IF EXISTS trg_hand_placement_marks_new ON experience_regions;
CREATE TRIGGER trg_hand_placement_marks_new
    AFTER INSERT ON experience_regions
    FOR EACH ROW WHEN (NEW.assignment_type = 'manual')
    EXECUTE FUNCTION mark_hand_placement();
DROP TRIGGER IF EXISTS trg_hand_placement_marks ON experience_regions;
CREATE TRIGGER trg_hand_placement_marks
    AFTER UPDATE ON experience_regions
    FOR EACH ROW WHEN ((OLD.assignment_type = 'manual' OR NEW.assignment_type = 'manual') AND (
      OLD.assignment_type IS DISTINCT FROM NEW.assignment_type
      OR OLD.experience_id <> NEW.experience_id
      OR OLD.region_id <> NEW.region_id
      OR (OLD.offered_region_ids IS NULL) <> (NEW.offered_region_ids IS NULL)))
    EXECUTE FUNCTION mark_hand_placement();
DROP TRIGGER IF EXISTS trg_hand_placement_marks_gone ON experience_regions;
CREATE TRIGGER trg_hand_placement_marks_gone
    AFTER DELETE ON experience_regions
    FOR EACH ROW WHEN (OLD.assignment_type = 'manual')
    EXECUTE FUNCTION mark_hand_placement();

-- A region's outline, name or colour changes no tree, so the geometry computations, which write tens of
-- thousands of outlines, mark nothing. A region moved, closed or deleted is locked first, with its tree
-- (lockRegion(), retireRegions(), backend/src/db/regionWriter.ts), so only a new one holds it here. A
-- parent is set by the statement or by the deletion of the one above it, and an end by the statement,
-- so both column lists name what is written.
DROP TRIGGER IF EXISTS trg_region_tree_held ON regions;
CREATE TRIGGER trg_region_tree_held
    BEFORE INSERT ON regions
    FOR EACH ROW EXECUTE FUNCTION hold_region_tree();
DROP TRIGGER IF EXISTS trg_region_member_tree_held ON region_members;
CREATE TRIGGER trg_region_member_tree_held
    BEFORE INSERT OR DELETE OR UPDATE OF region_id, division_id, custom_geom ON region_members
    FOR EACH ROW EXECUTE FUNCTION hold_member_tree();

DROP TRIGGER IF EXISTS trg_region_tree_marks ON regions;
CREATE TRIGGER trg_region_tree_marks
    AFTER INSERT OR DELETE ON regions
    FOR EACH ROW EXECUTE FUNCTION mark_region_tree();
DROP TRIGGER IF EXISTS trg_region_tree_marks_moved ON regions;
CREATE TRIGGER trg_region_tree_marks_moved
    AFTER UPDATE OF parent_region_id, ended ON regions
    FOR EACH ROW WHEN (OLD.parent_region_id IS DISTINCT FROM NEW.parent_region_id OR OLD.ended <> NEW.ended)
    EXECUTE FUNCTION mark_region_tree();
DROP TRIGGER IF EXISTS trg_region_ended_marks_ground ON regions;
CREATE TRIGGER trg_region_ended_marks_ground
    AFTER UPDATE OF ended ON regions
    FOR EACH ROW WHEN (OLD.ended <> NEW.ended)
    EXECUTE FUNCTION mark_region_ground();
DROP TRIGGER IF EXISTS trg_region_member_marks ON region_members;
CREATE TRIGGER trg_region_member_marks
    AFTER INSERT OR DELETE ON region_members
    FOR EACH ROW EXECUTE FUNCTION mark_region_member();
DROP TRIGGER IF EXISTS trg_region_member_marks_moved ON region_members;
CREATE TRIGGER trg_region_member_marks_moved
    AFTER UPDATE OF region_id, division_id, custom_geom ON region_members
    FOR EACH ROW WHEN (
      OLD.region_id <> NEW.region_id OR OLD.division_id <> NEW.division_id
      OR (OLD.custom_geom IS NULL) <> (NEW.custom_geom IS NULL)
      OR NOT public.ST_OrderingEquals(OLD.custom_geom, NEW.custom_geom))
    EXECUTE FUNCTION mark_region_member();

-- Class (b): what lies within what follows a curator's answer to a pair at the answer's commit: both
-- places' pairs are derived again, so the card a curator comes back to says what the answer made of
-- them. Two places on their names may lie one within the other, a no to that keeps them apart, a part
-- is no place that lies within its whole, and a pair asked again lies within nothing. The near-places
-- drain derives what it paired as its own last step, so its answers, and its opening of one again,
-- derive nothing here; the pair is still marked for it (lies_within_answer_mark()). It reads no region
-- of a place and settle_place_ground() reads no pair, so which of the two a commit runs first is all one.
CREATE OR REPLACE FUNCTION pair_answer_derives() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM refresh_lies_within(ARRAY[COALESCE(NEW.place_a, OLD.place_a), COALESCE(NEW.place_b, OLD.place_b)]);
  RETURN NULL;
END;
$$;

-- Written by a curator: an answer the catalogue did not give, one of a curator's changed or taken back,
-- and an answer of the catalogue's a curator took back (taken_back_at). A no to lying within that
-- replaced no answer is taken back by deleting its row.
DROP TRIGGER IF EXISTS trg_pair_answer_derives_new ON experience_merge_proposals;
CREATE CONSTRAINT TRIGGER trg_pair_answer_derives_new
    AFTER INSERT ON experience_merge_proposals
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW WHEN (NEW.answer IS NOT NULL AND NOT NEW.answered_by_catalogue)
    EXECUTE FUNCTION pair_answer_derives();
DROP TRIGGER IF EXISTS trg_pair_answer_derives ON experience_merge_proposals;
CREATE CONSTRAINT TRIGGER trg_pair_answer_derives
    AFTER UPDATE ON experience_merge_proposals
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW WHEN ((OLD.answer IS DISTINCT FROM NEW.answer OR OLD.found_by <> NEW.found_by) AND (
      (OLD.answer IS NOT NULL AND NOT OLD.answered_by_catalogue)
      OR (NEW.answer IS NOT NULL AND NOT NEW.answered_by_catalogue)
      OR OLD.taken_back_at IS DISTINCT FROM NEW.taken_back_at))
    EXECUTE FUNCTION pair_answer_derives();
DROP TRIGGER IF EXISTS trg_pair_answer_derives_gone ON experience_merge_proposals;
CREATE CONSTRAINT TRIGGER trg_pair_answer_derives_gone
    AFTER DELETE ON experience_merge_proposals
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW WHEN (OLD.found_by = 'within')
    EXECUTE FUNCTION pair_answer_derives();

-- Class (b): a curator's certification of a group, or its withdrawal, changes what the group's k of N
-- counts (whole_counted_expected()). The refresh itself withdraws a set that no longer holds, which
-- fires this again and finds nothing more to write. A group deleted takes its certification with it
-- and has nothing left to count.
CREATE OR REPLACE FUNCTION whole_counted_follows_certification() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  whole integer := CASE WHEN TG_OP = 'DELETE' THEN OLD.whole_id ELSE NEW.whole_id END;
BEGIN
  IF EXISTS (SELECT 1 FROM experiences e WHERE e.id = whole) THEN
    PERFORM refresh_whole_counted(ARRAY[whole]);
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_whole_counted_certification ON group_certifications;
CREATE TRIGGER trg_whole_counted_certification
  AFTER INSERT OR DELETE ON group_certifications
  FOR EACH ROW EXECUTE FUNCTION whole_counted_follows_certification();
