-- 337-an-item-registry-change-marks-pairing.sql
--
-- A change of the item registry (place_identifiers) marks its places for the near-places drain
-- (#3207). Before this, no writer of the registry marked a place due: a part's item released or
-- chosen on the component-items card, a curator's verdict, or a shape that moves a place's claims.
-- So a pair the registry now proposes, drops or makes answerable waited for an unrelated write to
-- one of its places. L'Arc and Cova de l'Arc both carry Q43128537; once a curator releases the item
-- from one of them, their pair stayed open. A Wikidata row that comes or goes, or changes
-- claims_identity or basis, now marks its place through mark_pairing_due(). db/init/01-schema.sql
-- declares the same.
--
-- The changes made before this migration marked nothing, so it marks once the places that may hold
-- one: those sharing a Wikidata item with another place, and those holding an open pair.
--
-- Re-runnable: the function is replaced, the triggers are dropped and created again, the comment
-- replaced, and a mark that is already there is only touched.
BEGIN;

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
    -- source_records and place_identifiers: the row's place, and the place it
    -- left where it moved.
    ids := ARRAY[CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE NEW.experience_id END,
                 CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD.experience_id END];
  END IF;
  -- DO UPDATE, not DO NOTHING: it locks a mark that is already there, so a
  -- drain deleting it waits for this transaction to commit and then pairs the
  -- place as this transaction left it.
  INSERT INTO experience_pairing_due (experience_id)
  SELECT DISTINCT i FROM unnest(places_with_their_casts(ids)) AS i
   WHERE i IS NOT NULL AND EXISTS (SELECT 1 FROM experiences e WHERE e.id = i)
  ON CONFLICT (experience_id) DO UPDATE SET marked_at = NOW();
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS pairing_due_identifier ON place_identifiers;
CREATE TRIGGER pairing_due_identifier AFTER INSERT ON place_identifiers
  FOR EACH ROW WHEN (NEW.scheme = 'wikidata')
  EXECUTE FUNCTION mark_pairing_due();
DROP TRIGGER IF EXISTS pairing_due_identifier_gone ON place_identifiers;
CREATE TRIGGER pairing_due_identifier_gone AFTER DELETE ON place_identifiers
  FOR EACH ROW WHEN (OLD.scheme = 'wikidata')
  EXECUTE FUNCTION mark_pairing_due();
DROP TRIGGER IF EXISTS pairing_due_identifier_update ON place_identifiers;
CREATE TRIGGER pairing_due_identifier_update AFTER UPDATE ON place_identifiers
  FOR EACH ROW WHEN (NEW.scheme = 'wikidata'
                     AND (OLD.claims_identity IS DISTINCT FROM NEW.claims_identity
                          OR OLD.basis IS DISTINCT FROM NEW.basis))
  EXECUTE FUNCTION mark_pairing_due();

COMMENT ON TABLE experience_pairing_due IS 'The places whose near-places pairing inputs changed since the pass last read them (#1950): a name, a source''s name or a local name, the pin, the reach, whether a reader is offered the place, its kinds, its parts, its Wikidata items in the registry, a merge or a separation. Marked by mark_pairing_due(), drained by the backend (drainPairing), which pairs them again.';

INSERT INTO experience_pairing_due (experience_id)
SELECT DISTINCT a.experience_id
  FROM place_identifiers a
  JOIN place_identifiers b ON b.scheme = a.scheme AND b.value = a.value AND b.experience_id <> a.experience_id
 WHERE a.scheme = 'wikidata'
UNION
SELECT x.place
  FROM experience_merge_proposals p, LATERAL (VALUES (p.place_a), (p.place_b)) AS x(place)
 WHERE p.answer IS NULL AND p.taken_back_at IS NULL
ON CONFLICT (experience_id) DO UPDATE SET marked_at = NOW();

COMMIT;
