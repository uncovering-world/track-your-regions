-- model.sql § 14, the history of a statement's versions: the versions a write supersedes, and what a retraction may
--   leave.

-- The one writer of a version's retraction (retracted_*): a version that becomes current and accepted, or current and
-- proposed, supersedes what it replaces, after the writing statement's rows are in. A version written supersedes the
-- older current versions of its statement that are open (a proposal or a refusal), and an accepted one the accepted one
-- too, the run or the person that wrote it named on the retraction; an answer that accepts a version supersedes the
-- statement's other accepted one, the curator who answered named. An accepted drop has done its work once the value it
-- drops is retracted: it is retracted too, by the same statement. With the deferred exclusions
-- claim_versions_one_accepted and claim_versions_one_proposal, a statement holds one accepted and one proposed current
-- version. The statement is planned when it runs (EXECUTE), on the size of the rows the writing statement holds.
CREATE OR REPLACE FUNCTION claim_versions_supersede() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  nw text := CASE TG_OP
    WHEN 'INSERT' THEN 'SELECT n.id, n.claim_id, n.status, n.dropped, false AS answer, n.asserted_run_id AS run, n.asserted_by AS by
                         FROM new_rows n'
    ELSE 'SELECT n.id, n.claim_id, n.status, n.dropped, true AS answer, NULL::int AS run, n.decided_by AS by
            FROM new_rows n WHERE n.status = ''accepted''
             AND n.id NOT IN (SELECT o.id FROM old_rows o WHERE o.status = ''accepted'')' END;
  any_row boolean;
BEGIN
  -- the retraction is itself an update of the versions, which accepts none: it ends here
  EXECUTE format('SELECT EXISTS (%s)', nw) INTO any_row;
  IF NOT any_row THEN
    RETURN NULL;
  END IF;
  EXECUTE format($q$
    WITH nw AS (%s),
    x AS (
      SELECT DISTINCT ON (o.id) o.id, nw.run, nw.by
        FROM nw JOIN claim_versions o ON o.claim_id = nw.claim_id AND o.id <> nw.id AND o.retracted_at IS NULL
             AND CASE WHEN nw.answer THEN o.status = 'accepted'
                      ELSE o.id < nw.id AND (o.status <> 'accepted' OR nw.status = 'accepted') END
      UNION
      SELECT nw.id, nw.run, nw.by FROM nw WHERE nw.dropped AND nw.status = 'accepted')
    UPDATE claim_versions v SET retracted_at = now(), retracted_run_id = x.run, retracted_by = x.by
      FROM (SELECT DISTINCT ON (x.id) x.id, x.run, x.by FROM x ORDER BY x.id) x
     WHERE v.id = x.id$q$, nw);
  RETURN NULL;
END $$;

-- the versions a writing statement supersedes, retracted once its rows are in, and those an answer's acceptance
-- supersedes (claim_versions_supersede, the one writer of retracted_*): one trigger per event, since a trigger with
-- transition tables fires on one event
DROP TRIGGER IF EXISTS claim_versions_supersede ON claim_versions;
CREATE TRIGGER claim_versions_supersede
  AFTER INSERT ON claim_versions REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION claim_versions_supersede();

DROP TRIGGER IF EXISTS claim_versions_supersede_answer ON claim_versions;
CREATE TRIGGER claim_versions_supersede_answer
  AFTER UPDATE ON claim_versions REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION claim_versions_supersede();


-- A value is never edited: a version changes only by its answer (proposed -> accepted or refused, refused ->
-- accepted when a curator takes a no back) and by its retraction, once. A region's two keys folded into one name the
-- same region, so a statement moving from one to the other keeps its value (land_region_key(): one key per region).
-- An accepted version supersedes the accepted one of its statement, and an accepted drop retracts itself with it
-- (claim_versions_supersede, the one writer of a retraction). A superseded proposal is moot: it is never answered. A
-- gated source that no longer states a shown value writes a drop, which waits like any other, never a retraction: an
-- accepted value of a gated source's shown field is retracted only once a newer version of its statement is accepted,
-- whoever writes the retraction. Never deleted.
CREATE OR REPLACE FUNCTION claim_versions_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'a version is history: it is retracted, never deleted' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT version_unedited(NEW, OLD) THEN
    RAISE EXCEPTION 'a value is never edited: state a new version' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.retracted_at IS DISTINCT FROM OLD.retracted_at THEN
    IF OLD.retracted_at IS NOT NULL THEN
      RAISE EXCEPTION 'a retraction is never taken back' USING ERRCODE = 'check_violation';
    END IF;
    IF retraction_leaves_gated_value(OLD) THEN
      RAISE EXCEPTION 'a gated source no longer stating a shown value writes a drop, which waits for a curator'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF (OLD.status, NEW.status) NOT IN (('proposed', 'accepted'), ('proposed', 'refused'), ('refused', 'accepted')) THEN
      RAISE EXCEPTION 'a version''s answer moves % to %: not allowed', OLD.status, NEW.status USING ERRCODE = 'check_violation';
    END IF;
    IF OLD.retracted_at IS NOT NULL THEN
      RAISE EXCEPTION 'a superseded version is moot: it is not answered' USING ERRCODE = 'check_violation';
    END IF;
    -- an answer is a curator's, who is named (a Places of worship version accepted by nobody, or by a
    -- traveller, is refused)
    IF NOT is_curator(NEW.decided_by) THEN
      RAISE EXCEPTION 'a version is answered by a curator, who is named' USING ERRCODE = 'check_violation';
    END IF;
    NEW.decided_at := coalesce(NEW.decided_at, now());
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS claim_versions_guard ON claim_versions;
CREATE TRIGGER claim_versions_guard
  BEFORE UPDATE OR DELETE ON claim_versions
  FOR EACH ROW EXECUTE FUNCTION claim_versions_guard();


-- Whether two region keys name one region (land_region_key(): one key per region), read only where a version's key
-- moved.
CREATE OR REPLACE FUNCTION region_keys_meet(a int, b int) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT (SELECT ka.region_id FROM region_keys ka WHERE ka.id = a) = (SELECT kb.region_id FROM region_keys kb WHERE kb.id = b)
$$;

-- claim_versions_guard()'s rule that a value is never edited: every column of what a version says and of who said it
-- is as it was, a region key moved to the other key of the same region counting as the same value (region_keys_meet()),
-- and a person's name is cleared only by the erasure of the account (ON DELETE SET NULL). A plain expression, so the
-- guard reads no table for a version whose key stays.
CREATE OR REPLACE FUNCTION version_unedited(n claim_versions, o claim_versions) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT NOT ((n.claim_id, n.record_id, n.kind_key, n.field, n.datatype, n.many, n.timed,
               n.value_text, n.value_code, n.value_num, n.value_place_id, n.value_work_id, n.value_item,
               CASE WHEN n.value_region_key IS DISTINCT FROM o.value_region_key
                         AND region_keys_meet(n.value_region_key, o.value_region_key)
                    THEN o.value_region_key ELSE n.value_region_key END, n.value_node_id,
               n.credit, n.lang, n.role, n.ordinal, n.months, n.valid_from, n.valid_until, n.withdrawn, n.dropped,
               n.reason, n.evidence, n.asserted_at, n.asserted_run_id, n.passed_as, n.answers_version_id)
              IS DISTINCT FROM
              (o.claim_id, o.record_id, o.kind_key, o.field, o.datatype, o.many, o.timed,
               o.value_text, o.value_code, o.value_num, o.value_place_id, o.value_work_id, o.value_item,
               o.value_region_key, o.value_node_id, o.credit, o.lang, o.role, o.ordinal, o.months, o.valid_from, o.valid_until, o.withdrawn, o.dropped,
               o.reason, o.evidence, o.asserted_at, o.asserted_run_id, o.passed_as, o.answers_version_id)
              OR n.value_geom IS DISTINCT FROM o.value_geom
              OR (n.asserted_by IS DISTINCT FROM o.asserted_by AND n.asserted_by IS NOT NULL))
$$;

-- claim_versions_guard()'s rule for a gated source's shown value: an accepted value, no drop, with no newer accepted
-- version of its statement, would leave the statement no value a curator accepted were it retracted; the source writes
-- a drop instead, which waits for a curator.
CREATE OR REPLACE FUNCTION retraction_leaves_gated_value(o claim_versions) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT o.status = 'accepted' AND NOT o.dropped
     AND NOT EXISTS (SELECT 1 FROM claim_versions n WHERE n.claim_id = o.claim_id AND n.id > o.id AND n.status = 'accepted')
     AND coalesce((SELECT so.gated AND fd.shown FROM claims cl JOIN sources so ON so.id = cl.source_id JOIN fields fd ON fd.name = cl.field
                    WHERE cl.id = o.claim_id), false)
$$;
