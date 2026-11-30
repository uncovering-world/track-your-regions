-- 276-why-is-a-code.sql
--
-- Why a kind's rule admitted or refused a membership is a code and the figures the rule read
-- (#2650, ADR-0225 decision 7): db/init/03-admission.sql, re-applied after this file, declares
-- admission_code with admission_evidence, the pin's and the question's pairs beside them, and the
-- closed list of codes (@tyr/shared/admission). This file drops the free-text reasons they
-- replace, and the sentence a run kept for the curator in its facts (admissionNote): the reasons
-- are not restated as codes, since a sentence parsed back into a code is the reading #2650
-- removes. A refused membership has no code until its source's next live run writes one, a
-- curator's refusal gets its code here from the constant its writer wrote (the curator's own
-- reason and words are the curation log's already), and a pin with no code is one no run asks
-- about again for its reason, only for its verdict, until a curator answers anew. An admitted
-- membership's question to a curator is its code too, written by the next run.
--
-- refresh_part_record_gates() of 01-schema.sql writes a curator's refusal of a part's record as
-- the code curator, and is created again here for a database that holds the body writing the
-- dropped column.

BEGIN;

ALTER TABLE source_records ADD COLUMN IF NOT EXISTS admission_code varchar(40);
ALTER TABLE source_records ADD COLUMN IF NOT EXISTS admission_evidence jsonb;

-- A curator's refusal says so in its own words, which were constants: they become the codes
-- the curator's writers now write, so a card a curator refused never reads as a rule's. The
-- sweep's refusal was a constant too, and no later run writes it again: the sweep reads only
-- what is admitted, so a row it refused keeps the code mapped here.
-- It reads the column it drops, so it runs only while the column stands: a file applied again
-- after the column went (its ledger row not written) skips it.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = current_schema() AND table_name = 'source_records'
                AND column_name = 'admission_reason') THEN
    UPDATE source_records
       SET admission_code = CASE admission_reason
             WHEN 'kept out by a curator' THEN 'curator'
             WHEN 'kept out by a curator: not a place a visitor goes to' THEN 'nothing-to-see'
             WHEN 'no longer listed by its source' THEN 'no-longer-listed'
             WHEN 'this run selected nothing that belongs to it' THEN 'not-in-run' END
     WHERE admission = 'refused'
       AND admission_reason IN ('kept out by a curator', 'kept out by a curator: not a place a visitor goes to',
                                'no longer listed by its source', 'this run selected nothing that belongs to it');
  END IF;
END;
$$;

ALTER TABLE source_records DROP COLUMN IF EXISTS admission_reason;
ALTER TABLE source_records DROP COLUMN IF EXISTS admission_pin_reason;
ALTER TABLE source_records DROP COLUMN IF EXISTS admission_question_reason;

UPDATE source_records SET facts = facts - 'admissionNote' WHERE facts ? 'admissionNote';
COMMENT ON COLUMN source_records.facts IS 'The kind''s own facts about the place (a monument''s year and creators), written by the source''s run every pass; no reader is shown them. No other kind''s run writes them, and a refused membership keeps its own (ADR-0153, ADR-0154, #1775). What the kind''s rule read is in record_rule_reads, the tier that admitted it in source_records.tier, and why it admitted or refused it in source_records.admission_code (db/init/03-admission.sql, #2650). A World Heritage Site''s inscription is in tables of its own (db/init/10-world-heritage.sql, #2648).';

-- Class (b): a part's record keeps the gate its line points hold, the derived state the point
-- writers' triggers refresh; its body is 01-schema.sql's, writing the code for a curator's refusal.
CREATE OR REPLACE FUNCTION refresh_part_record_gates(places INTEGER[]) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF places IS NULL OR cardinality(places) = 0 THEN
    RETURN;
  END IF;
  WITH line AS (
    SELECT rec.id AS record_id, el.curation_state, el.refused_at, el.missing_since
      FROM source_records rec
      JOIN experience_locations el ON el.experience_id = rec.experience_id AND el.merged_into_id IS NULL
     WHERE rec.experience_id = ANY(places)
       AND rec.source_id = 10 AND rec.whole_id IS NOT NULL AND rec.whole_id <> rec.experience_id
       AND is_part_line_point(el.id, rec.whole_id)
  ),
  gate AS (
    SELECT record_id,
           CASE WHEN bool_or(curation_state = 'verified') THEN 'verified'
                WHEN bool_or(curation_state = 'auto') THEN 'auto'
                ELSE 'pending' END AS curation_state,
           bool_and(curation_state = 'pending')
             AND NOT bool_or(refused_at IS NULL AND missing_since IS NULL)
             AND bool_or(refused_at IS NOT NULL) AS refused
      FROM line GROUP BY record_id
  ),
  wanted AS (
    SELECT rec.id,
           CASE WHEN (rec.curation_state, gate.curation_state)
                     IN (('pending', 'verified'), ('auto', 'verified'), ('verified', 'auto'))
                THEN gate.curation_state ELSE rec.curation_state END AS curation_state,
           CASE WHEN gate.refused THEN 'refused' ELSE 'admitted' END AS admission,
           CASE WHEN gate.refused THEN 'curator' END AS admission_code
      FROM gate JOIN source_records rec ON rec.id = gate.record_id
  )
  UPDATE source_records rec
     SET curation_state = wanted.curation_state,
         admission = wanted.admission,
         admission_code = wanted.admission_code,
         admission_evidence = NULL,
         updated_at = NOW()
    FROM wanted
   WHERE rec.id = wanted.id
     AND (rec.curation_state, rec.admission, rec.admission_code)
         IS DISTINCT FROM
         (wanted.curation_state, wanted.admission, wanted.admission_code);
END;
$$;

COMMIT;
