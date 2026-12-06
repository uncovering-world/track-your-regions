-- 293-the-runs-write-the-place.sql
--
-- The runs write the place and its records, never a point (#2652, ADR-0218 decision 5,
-- ADR-0232): a museum, a church, an archaeological site, a landmark and a cast hold their coordinate
-- on experiences.location and each record its view in source_records.reported_location, and a short
-- move is a change of the place's field through the gate (ADR-0140). Only World Heritage keeps
-- stored points: a site's components, and one at a site's coordinate where the list gives it none,
-- which the identifier registry reads the site's item by, until both are paired over records.
--
-- What follows from that, for a database made before it:
-- - a whole's leaves are offered by the leaf's standing and its records in a whole, not by a stored
--   point (whole_leaves_expected(), declared here as db/init/09-placement.sql declares it), and
--   follow those records (whole_leaves_follow_records()); the triggers that followed a point go;
-- - the near-places pass is marked by a part's record in its whole as well, and no longer by a
--   point (mark_pairing_due()); a place's pin and its standing mark it from db/init/08-ground.sql;
-- - the points only other sources' records place, and every placement by a record of another
--   source, are deleted: no reader shows them, the place holds the coordinate, and a pending one
--   would only ask a curator about a point nothing writes any more. A point a kept point was folded
--   into stays, so the fold stands; so does a point no record places, among them the folds made
--   before placements, which the World Heritage run's component listing still reads
--   (foldedPointsSql), until the point tables go;
-- - every whole's leaves are rewritten once.
--
-- db/init/01-schema.sql declares what this file declares, except whole_leaves_expected(), which
-- moved to db/init/09-placement.sql; the domain files re-applied after this file add the standing
-- and pin triggers.

BEGIN;

DROP TRIGGER IF EXISTS trg_place_leaves_point_insert ON experience_locations;
DROP TRIGGER IF EXISTS trg_place_leaves_point_update ON experience_locations;
DROP TRIGGER IF EXISTS trg_place_leaves_point_delete ON experience_locations;
DROP FUNCTION IF EXISTS whole_leaves_follow_points();
DROP TRIGGER IF EXISTS pairing_due_location ON experience_locations;
DROP TRIGGER IF EXISTS pairing_due_location_update ON experience_locations;

-- Class (c): as db/init/09-placement.sql declares it.
CREATE OR REPLACE FUNCTION whole_leaves_expected(wholes integer[])
RETURNS TABLE (whole_id integer, leaf_id integer, offered boolean)
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE down (whole_id, place_id, path) AS (
    SELECT prt.whole_id, prt.part_id, ARRAY[prt.whole_id, prt.part_id]
      FROM experience_parts prt WHERE wholes IS NULL OR prt.whole_id = ANY(wholes)
    UNION ALL
    SELECT down.whole_id, prt.part_id, down.path || prt.part_id
      FROM down JOIN experience_parts prt ON prt.whole_id = down.place_id
     WHERE NOT prt.part_id = ANY(down.path) AND cardinality(down.path) <= 8),
  leaves AS (
    SELECT DISTINCT down.whole_id, down.place_id FROM down
     WHERE (SELECT true FROM experience_parts below WHERE below.whole_id = down.place_id LIMIT 1) IS NULL)
  SELECT leaves.whole_id, leaves.place_id,
         (SELECT leaf.stands_today FROM experiences leaf WHERE leaf.id = leaves.place_id)
         AND ((SELECT true FROM source_records rec
                WHERE rec.experience_id = leaves.place_id AND rec.whole_id <> rec.experience_id
                LIMIT 1) IS NULL
              OR (SELECT true FROM source_records rec
                   WHERE rec.experience_id = leaves.place_id AND rec.whole_id <> rec.experience_id
                     AND rec.admission <> 'refused' AND rec.curation_state <> 'pending'
                     AND rec.source_membership = 'present'
                   LIMIT 1) IS NOT NULL)
         AND COALESCE((SELECT bool_or(read_rec.curation_state <> 'pending') FROM source_records read_rec
                        WHERE read_rec.experience_id = leaves.place_id AND read_rec.source_id <> 11), TRUE)
    FROM leaves
   WHERE (SELECT true FROM experiences whole WHERE whole.id = leaves.whole_id) IS NOT NULL
     AND (SELECT true FROM experiences leaf WHERE leaf.id = leaves.place_id) IS NOT NULL
$$;

-- Class (b): as db/init/01-schema.sql declares it.
CREATE OR REPLACE FUNCTION whole_leaves_follow_records() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  places INTEGER[];
BEGIN
  IF TG_OP = 'INSERT' THEN
    places := ARRAY(SELECT DISTINCT n.experience_id FROM new_records n);
  END IF;
  IF TG_OP = 'UPDATE' THEN
    places := ARRAY(
      SELECT x.place FROM old_records o JOIN new_records n ON n.id = o.id
       CROSS JOIN LATERAL (VALUES (o.experience_id), (n.experience_id)) AS x(place)
       WHERE (o.experience_id, o.whole_id, o.admission, o.curation_state, o.source_membership)
             IS DISTINCT FROM (n.experience_id, n.whole_id, n.admission, n.curation_state, n.source_membership));
  END IF;
  IF TG_OP = 'DELETE' THEN
    places := ARRAY(SELECT DISTINCT o.experience_id FROM old_records o);
  END IF;
  places := ARRAY(SELECT DISTINCT p.part_id FROM experience_parts p WHERE p.part_id = ANY(places));
  IF cardinality(places) > 0 THEN
    PERFORM refresh_whole_leaves(places);
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_place_leaves_record_insert ON source_records;
CREATE TRIGGER trg_place_leaves_record_insert
  AFTER INSERT ON source_records
  REFERENCING NEW TABLE AS new_records
  FOR EACH STATEMENT EXECUTE FUNCTION whole_leaves_follow_records();
DROP TRIGGER IF EXISTS trg_place_leaves_record_update ON source_records;
CREATE TRIGGER trg_place_leaves_record_update
  AFTER UPDATE ON source_records
  REFERENCING OLD TABLE AS old_records NEW TABLE AS new_records
  FOR EACH STATEMENT EXECUTE FUNCTION whole_leaves_follow_records();
DROP TRIGGER IF EXISTS trg_place_leaves_record_delete ON source_records;
CREATE TRIGGER trg_place_leaves_record_delete
  AFTER DELETE ON source_records
  REFERENCING OLD TABLE AS old_records
  FOR EACH STATEMENT EXECUTE FUNCTION whole_leaves_follow_records();

-- Class (b): as db/init/01-schema.sql declares it.
CREATE OR REPLACE FUNCTION mark_pairing_due() RETURNS TRIGGER AS $$
DECLARE
  ids INTEGER[];
BEGIN
  IF TG_TABLE_NAME = 'experiences' THEN
    ids := ARRAY[CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE NEW.id END,
                 CASE WHEN TG_OP = 'UPDATE' THEN NEW.merged_into_id END];
  ELSIF TG_TABLE_NAME = 'experience_parts' THEN
    ids := CASE WHEN TG_OP = 'DELETE' THEN ARRAY[OLD.whole_id, OLD.part_id] ELSE ARRAY[NEW.whole_id, NEW.part_id] END;
  ELSIF TG_TABLE_NAME = 'experience_separations' THEN
    ids := ARRAY[NEW.original_id, NEW.separated_id];
  ELSE
    -- source_records: the row's place, and the place it left where it moved.
    ids := ARRAY[CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE NEW.experience_id END,
                 CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD.experience_id END];
  END IF;
  -- DO UPDATE, not DO NOTHING: it locks a mark that is already there, so a
  -- drain deleting it waits for this transaction to commit and then pairs the
  -- place as this transaction left it.
  INSERT INTO experience_pairing_due (experience_id)
  SELECT DISTINCT i FROM unnest(ids) AS i
   WHERE i IS NOT NULL AND EXISTS (SELECT 1 FROM experiences e WHERE e.id = i)
  ON CONFLICT (experience_id) DO UPDATE SET marked_at = NOW();
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS pairing_due_membership_update ON source_records;
CREATE TRIGGER pairing_due_membership_update AFTER UPDATE ON source_records
  -- A part's record in its whole decides whether the part is offered, and the pairing reads nothing
  -- else of it: its name or its view changes nothing.
  FOR EACH ROW WHEN (OLD.experience_id IS DISTINCT FROM NEW.experience_id
                     OR OLD.admission IS DISTINCT FROM NEW.admission
                     OR OLD.curation_state IS DISTINCT FROM NEW.curation_state
                     OR OLD.source_membership IS DISTINCT FROM NEW.source_membership
                     OR (NEW.kind_id IS NOT NULL AND (OLD.reported_name IS DISTINCT FROM NEW.reported_name
                                                      OR OLD.kind_id IS DISTINCT FROM NEW.kind_id)))
  EXECUTE FUNCTION mark_pairing_due();

-- The points World Heritage keeps, and the ones a kept point was folded into.
WITH kept AS (
  SELECT el.id FROM experience_locations el
   WHERE EXISTS (SELECT 1 FROM experience_location_placements pl JOIN source_records rec ON rec.id = pl.membership_id
                  WHERE pl.location_id = el.id AND rec.source_id IN (1, 10))
), doomed AS (
  SELECT el.id FROM experience_locations el
   WHERE el.id NOT IN (SELECT id FROM kept)
     AND EXISTS (SELECT 1 FROM experience_location_placements pl WHERE pl.location_id = el.id)
)
DELETE FROM experience_locations el
 USING doomed
 WHERE el.id = doomed.id
   AND NOT EXISTS (SELECT 1 FROM experience_locations folded
                    WHERE folded.merged_into_id = el.id AND folded.id NOT IN (SELECT id FROM doomed));

DELETE FROM experience_location_placements pl
 USING source_records rec
 WHERE rec.id = pl.membership_id AND rec.source_id NOT IN (1, 10);

SELECT refresh_whole_leaves(NULL);

COMMIT;
