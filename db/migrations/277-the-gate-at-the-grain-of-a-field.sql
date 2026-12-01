-- 277-the-gate-at-the-grain-of-a-field.sql
--
-- The curation gate at the grain of one field (#2650, ADR-0225 decisions 3 and 7):
-- db/init/02-gate.sql, re-applied after this file, creates the run's changeset with one row per
-- field and the evidence each was proposed on (experience_sync_changes,
-- experience_sync_change_fields), a curator's answers to held fields keyed by the record, the
-- work or the point they are about (experience_held_decisions) and to claimed fields
-- (experience_conflict_decisions), all empty, and the closed lists a curator's claims are words
-- of. This file drops what they replace:
--
-- * the three gate tables as they stood, with the changeset's fields as one JSON list per row,
--   its first-asked map, and the held answers' part key (part_kind, part_ref, part_name); the
--   runs refill the changeset (docs/tech/model-transition.md rule 3);
-- * the functions that read the JSON list (proposal_entries, first_asked_runs);
-- * curated_fields as JSON on the four tables that hold claims, re-added as a list of words,
--   empty: no curator decision is carried (#2586), the pins, held and conflict answers included,
--   so a membership's pin verdict and the question a run asks about it are cleared with it.
--
-- A membership whose held proposal was in the dropped changeset holds nothing until its source's
-- next live run holds it again, so its pointer to that proposal is cleared.
--
-- part_site_components() and shape_follows_parts() of 01-schema.sql read the claims in their new
-- shape once 01-schema.sql is re-applied after this file, which the keeper's refill does before
-- the first run.

BEGIN;

-- Each step runs only on the old shape, so a file applied again after the domain file created the
-- new tables (its ledger row not written) leaves them and the claims written since.
DO $$
DECLARE
  claims regclass;
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = current_schema() AND table_name = 'experience_sync_changes'
                AND column_name = 'changed_fields') THEN
    DROP TABLE experience_sync_changes;
    DROP TABLE IF EXISTS experience_held_decisions;
    DROP TABLE IF EXISTS experience_conflict_decisions;
    UPDATE source_records SET pending_change_sync_log_id = NULL WHERE pending_change_sync_log_id IS NOT NULL;
  END IF;
  FOREACH claims IN ARRAY ARRAY['experiences', 'source_records', 'experience_locations', 'treasures']::regclass[] LOOP
    IF EXISTS (SELECT 1 FROM pg_attribute a
                WHERE a.attrelid = claims AND a.attname = 'curated_fields' AND a.atttypid = 'jsonb'::regtype) THEN
      -- A pin and the question a run asks about it stand only on the membership's admission
      -- claim (source_records_question_check), which goes with the column: cleared with it.
      IF claims = 'source_records'::regclass THEN
        UPDATE source_records
           SET admission_pin_verdict = NULL, admission_question_verdict = NULL,
               admission_questioned_at = NULL, admission_question_sync_log_id = NULL
         WHERE admission_pin_verdict IS NOT NULL OR admission_questioned_at IS NOT NULL;
      END IF;
      EXECUTE format('ALTER TABLE %s DROP COLUMN curated_fields', claims);
      EXECUTE format('ALTER TABLE %s ADD COLUMN curated_fields varchar(40)[] NOT NULL DEFAULT ''{}''', claims);
    END IF;
  END LOOP;
END;
$$;

DROP FUNCTION IF EXISTS first_asked_runs(integer, integer, integer, jsonb, jsonb, text);
DROP FUNCTION IF EXISTS proposal_entries(jsonb, jsonb, text);

COMMIT;
