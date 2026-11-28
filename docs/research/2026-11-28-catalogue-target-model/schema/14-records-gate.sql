-- model.sql § 14, the gate on records: when a record arrives, waits or goes back to waiting, and the components it
--   publishes.

-- The arrival gate, failing closed: a gated source's record arrives proposed and a writer cannot name it accepted;
-- an answer moves it once and never back (an accepted arrival is never asked again; ADR-0070). A record arrives on
-- an identifying id: a run finds a referring id's records through it, never hangs a new one on it (ADR-0218 d14:
-- Archaeology's record of the Khajuraho temples' item is a new place, or a pair question, never the serial site). An
-- arrival no curator answered goes back to waiting only before a list was read for it, as it could have arrived
-- waiting: the version gate sends a record of a kind whose list is kept outside back when its first listing ended
-- before today.
-- A record of a source its runs read names the run of that source that first saw it, written or moved.
-- It states no planner setting either: its lookups read sources and runs, never the records a bulk write is adding.
CREATE OR REPLACE FUNCTION records_gate() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  src record;
BEGIN
  -- a component line's record follows its whole's source: World Heritage components wait while UNESCO does
  SELECT so.role, so.gated OR coalesce(w.gated, false) AS gated INTO src
    FROM sources so LEFT JOIN sources w ON w.id = so.components_of WHERE so.id = NEW.source_id;
  -- only the curators' and the travellers' reports have no run
  IF src.role NOT IN ('curator', 'traveller')
     AND (TG_OP = 'INSERT' OR (NEW.source_id, NEW.first_seen_run_id) IS DISTINCT FROM (OLD.source_id, OLD.first_seen_run_id))
     AND (SELECT ru.source_id FROM runs ru WHERE ru.id = NEW.first_seen_run_id) IS DISTINCT FROM NEW.source_id THEN
    RAISE EXCEPTION 'a record of source % is first seen by a run of that source, never another source''s', NEW.source_id USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'INSERT' THEN
    RETURN record_arrives(NEW, src.gated);
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    -- a World Heritage site the list no longer held when it was read waits for a curator (ADR-0217 d10), whatever its
    -- writer sent: claim_versions_gate moves an arrival nobody answered back, before its first listing is written
    IF record_back_to_waiting(OLD, NEW) THEN
      RETURN NEW;
    END IF;
    IF (OLD.status, NEW.status) NOT IN (('proposed', 'accepted'), ('proposed', 'refused'), ('refused', 'accepted')) THEN
      RAISE EXCEPTION 'an arrival is answered once: % never goes back to %', OLD.status, NEW.status USING ERRCODE = 'check_violation';
    END IF;
    -- an arrival is answered by a curator, who is named
    IF NOT is_curator(NEW.decided_by) THEN
      RAISE EXCEPTION 'an arrival is answered by a curator, who is named' USING ERRCODE = 'check_violation';
    END IF;
    NEW.decided_at := coalesce(NEW.decided_at, now());
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS records_gate ON records;
CREATE TRIGGER records_gate
  BEFORE INSERT OR UPDATE OF status, source_id, first_seen_run_id ON records
  FOR EACH ROW EXECUTE FUNCTION records_gate();


-- records_gate()'s arrival: a record of a gated source arrives proposed and a writer cannot name it accepted, nor
-- refused, nor decided; and it arrives on an identifying id. The record as it is stored.
CREATE OR REPLACE FUNCTION record_arrives(n records, gated boolean) RETURNS records
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  arrival records := n;
BEGIN
  IF n.status <> 'proposed' AND gated THEN
    RAISE EXCEPTION 'an arrival of a gated source waits for a curator' USING ERRCODE = 'check_violation';
  ELSIF n.status = 'refused' THEN
    RAISE EXCEPTION 'a record is refused by a curator''s answer' USING ERRCODE = 'check_violation';
  END IF;
  IF n.decided_at IS NOT NULL OR n.decided_by IS NOT NULL THEN
    RAISE EXCEPTION 'a new record is undecided' USING ERRCODE = 'check_violation';
  END IF;
  IF n.identifier_role <> 'identifies' THEN
    RAISE EXCEPTION 'a record arrives on an identifying id: a referring one leads a run to its own record only'
      USING ERRCODE = 'check_violation';
  END IF;
  arrival.status := coalesce(n.status, CASE WHEN gated THEN 'proposed' ELSE 'accepted' END);
  RETURN arrival;
END $$;

-- Whether an accepted arrival nobody answered goes back to waiting: only a record of a kind whose list is kept outside,
-- before a listing was written for it, as it could have arrived waiting (records_gate(), ADR-0217 d10).
CREATE OR REPLACE FUNCTION record_back_to_waiting(o records, n records) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT (o.status, n.status) = ('accepted', 'proposed') AND o.decided_at IS NULL
     AND coalesce((SELECT k.list_kept_outside FROM sources so JOIN kinds k ON k.id = so.kind_id WHERE so.id = n.source_id), false)
     AND NOT EXISTS (SELECT 1 FROM claims c JOIN claim_versions v ON v.claim_id = c.id WHERE c.record_id = n.id AND c.field = 'listed')
$$;

-- Publishing a site's arrival publishes its waiting component lines: the records of a source of its components
-- (World Heritage components of a UNESCO site) whose current part_of names the site, accepted by the same curator.
-- One statement for every arrival the writing statement answered, after its rows are in, planned on their number
-- (EXECUTE), so a curator's batch of answers reads the waiting lines once, never once an answer.
CREATE OR REPLACE FUNCTION publish_component_lines() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  answered boolean;
BEGIN
  -- the lines' own publishing answers no arrival of a site: it ends here
  EXECUTE $q$
    SELECT EXISTS (SELECT 1 FROM new_rows n JOIN sources so ON so.components_of = n.source_id
                    WHERE n.status = 'accepted' AND n.id NOT IN (SELECT o.id FROM old_rows o WHERE o.status <> 'proposed'))$q$
    INTO answered;
  IF NOT answered THEN
    RETURN NULL;
  END IF;
  EXECUTE $q$
    UPDATE records r SET status = 'accepted', decided_by = s.decided_by
      FROM (SELECT so.id AS source_id, n.place_id, n.decided_by
              FROM new_rows n JOIN sources so ON so.components_of = n.source_id
             WHERE n.status = 'accepted' AND n.id NOT IN (SELECT o.id FROM old_rows o WHERE o.status <> 'proposed')) s
     WHERE r.source_id = s.source_id AND r.status = 'proposed'
       AND EXISTS (SELECT 1 FROM claims c JOIN claim_versions v ON v.claim_id = c.id
                    WHERE c.record_id = r.id AND c.field = 'part_of' AND v.value_place_id = s.place_id
                      AND v.retracted_at IS NULL)$q$;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS records_publish_components ON records;
CREATE TRIGGER records_publish_components
  AFTER UPDATE ON records REFERENCING NEW TABLE AS new_rows OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION publish_component_lines();
