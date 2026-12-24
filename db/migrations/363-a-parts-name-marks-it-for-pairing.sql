-- 363-a-parts-name-marks-it-for-pairing.sql
--
-- The near-places pass compares a place by each name its records give it, a part's record in its
-- serial site included (foldedNamesSql()). A change of that record's name marked nothing (#3351), so
-- the trigger asks for it whatever the record is of, as db/init/01-schema.sql declares it. The parts
-- whose line names them otherwise today are marked once, since such a name may have come unmarked; the
-- backend's next drain pairs them.
--
-- Re-runnable: the trigger is dropped and made again, and a mark already there is moved.

BEGIN;

DROP TRIGGER IF EXISTS pairing_due_membership_update ON source_records;
CREATE TRIGGER pairing_due_membership_update AFTER UPDATE ON source_records
  -- A record's name is one of the names a place is compared by (foldedNamesSql()), a part's record in
  -- its whole included: its list may name a component otherwise than a curator does.
  FOR EACH ROW WHEN (OLD.experience_id IS DISTINCT FROM NEW.experience_id
                     OR OLD.admission IS DISTINCT FROM NEW.admission
                     OR OLD.curation_state IS DISTINCT FROM NEW.curation_state
                     OR OLD.source_membership IS DISTINCT FROM NEW.source_membership
                     OR OLD.reported_name IS DISTINCT FROM NEW.reported_name
                     OR OLD.kind_id IS DISTINCT FROM NEW.kind_id)
  EXECUTE FUNCTION mark_pairing_due();

INSERT INTO experience_pairing_due (experience_id)
SELECT DISTINCT r.experience_id
  FROM source_records r JOIN experiences e ON e.id = r.experience_id
 WHERE r.whole_id IS NOT NULL AND r.whole_id <> r.experience_id AND r.reported_name IS DISTINCT FROM e.name
ON CONFLICT (experience_id) DO UPDATE SET marked_at = NOW();

COMMIT;
