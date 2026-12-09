-- 309-a-works-casts-are-paired-again-with-its-names.sql
--
-- A cast is compared by its work's names when near places are paired (#2940),
-- so a write that marks a place marks its casts too: a work's names and its
-- kind record are what its casts are compared by,
-- and a change of a pair's reason marks its two places: refresh_part_relation()
-- moves the reason in place, and a cast's reason decides whose names it is
-- compared by. The function and the trigger are those of db/init/01-schema.sql.
BEGIN;

-- Class (b): the near-places marks a trigger keeps, through mark_pairing_due():
-- the places given and the casts of each, since a cast is compared by its
-- work's names (#2940).
CREATE OR REPLACE FUNCTION places_with_their_casts(ids INTEGER[]) RETURNS INTEGER[] AS $$
  SELECT ids || ARRAY(SELECT cp.part_id FROM experience_parts cp
                       WHERE cp.whole_id = ANY(ids) AND cp.reason = 'copy');
$$ LANGUAGE sql STABLE;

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
    ids := ARRAY[CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE NEW.experience_id END,
                 CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD.experience_id END];
  END IF;
  INSERT INTO experience_pairing_due (experience_id)
  SELECT DISTINCT i FROM unnest(places_with_their_casts(ids)) AS i
   WHERE i IS NOT NULL AND EXISTS (SELECT 1 FROM experiences e WHERE e.id = i)
  ON CONFLICT (experience_id) DO UPDATE SET marked_at = NOW();
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS pairing_due_part ON experience_parts;
CREATE TRIGGER pairing_due_part AFTER INSERT OR DELETE OR UPDATE OF reason ON experience_parts
  FOR EACH ROW EXECUTE FUNCTION mark_pairing_due();

COMMIT;
