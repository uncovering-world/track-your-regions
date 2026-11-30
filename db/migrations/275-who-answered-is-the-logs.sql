-- 275-who-answered-is-the-logs.sql
--
-- Who answered a membership's admission, and when, is the curation log's (#2650, ADR-0225
-- decision 16, ADR-0067). The log is carried whole and altered in place: db/init/02-gate.sql,
-- re-applied after this file, declares its typed columns (record_id, kind_id, reason_code,
-- batch_id, sync_log_id) and who acted (actor), and the act a run logs when it refuses a
-- membership it had admitted (admission_changed). This file restates what the log's rows already
-- say in their typed shape, as a structural backfill of the same rows, not a copy of one area into
-- another:
--
-- * actor: the catalogue where an act names no curator (a merge on one Wikidata item, a component
--   candidate its rule accepted, a near pair Wikidata answered), a curator everywhere else;
-- * record_id, kind_id and reason_code from details' membershipId, kindId and reasonCode, the kind
--   read through the record where the act named the record alone; a record since deleted is left
--   unnamed, as the foreign key's ON DELETE SET NULL would have left it;
-- * batch_id for an act one click made over many places (details' bulk), one per curator and
--   instant: a click wrote each place in its own transaction, at its own instant, so an act
--   from before the column says only that it was not considered, not which click it shared;
--
-- and then drops those keys from details, which keeps only what an act prints.
--
-- source_records.admission_answered_at goes: a refusal is answered while the newest of the
-- curator's answers on its record is newer than the newest admission_changed
-- (admissionAnsweredSql), and the rows where the column and the log disagree are written or
-- counted first. refresh_part_record_gates() of 01-schema.sql no longer writes it, and is
-- created again here for a database that holds the old body.

BEGIN;

ALTER TABLE experience_curation_log ADD COLUMN IF NOT EXISTS actor varchar(10) NOT NULL DEFAULT 'curator';
UPDATE experience_curation_log SET actor = 'catalogue' WHERE curator_id IS NULL;

UPDATE experience_curation_log l
   SET kind_id = COALESCE(CASE WHEN jsonb_typeof(l.details->'kindId') = 'number' THEN (l.details->>'kindId')::int END,
                          rec.kind_id),
       record_id = CASE WHEN COALESCE(CASE WHEN jsonb_typeof(l.details->'kindId') = 'number'
                                           THEN (l.details->>'kindId')::int END, rec.kind_id) IS NOT NULL
                        THEN rec.id END,
       reason_code = l.details->>'reasonCode',
       batch_id = CASE WHEN l.details ? 'bulk'
                       THEN md5(COALESCE(l.curator_id::text, '') || '|' || l.created_at::text)::uuid END,
       details = NULLIF(l.details - '{membershipId,kindId,reasonCode,bulk,syncLogId}'::text[], '{}'::jsonb)
  FROM experience_curation_log src
  LEFT JOIN source_records rec
    ON jsonb_typeof(src.details->'membershipId') = 'number' AND rec.id = (src.details->>'membershipId')::int
 WHERE src.id = l.id
   AND l.details ?| '{membershipId,kindId,reasonCode,bulk,syncLogId}'::text[];

ALTER TABLE experience_curation_log DROP CONSTRAINT IF EXISTS experience_curation_log_action_check;
ALTER TABLE experience_curation_log ADD CONSTRAINT experience_curation_log_action_check
    CHECK (action IN ('created', 'rejected', 'unrejected', 'edited', 'added_to_region', 'removed_from_region', 'marked_former', 'marked_lost', 'state_restored', 'accepted_source', 'declined_source', 'declined_held', 'missing_dismissed', 'admission_confirmed', 'admission_overridden', 'published', 'location_marked_former', 'location_marked_lost', 'location_state_restored', 'location_missing_dismissed', 'location_edited', 'work_edited', 'arrival_refused', 'contents_refused', 'contents_unrefused', 'merged', 'merge_undone', 'views_chosen', 'component_items_answered', 'component_item_taken_back', 'admission_pin_released', 'admission_pin_kept', 'admission_pin_handed_back', 'merge_proposal_answered', 'visit_question_answered', 'identifier_settled', 'separated', 'kept_out', 'merge_proposal_taken_back', 'kind_added', 'find_site_answered', 'crowding_answered', 'part_added', 'part_taken_out', 'part_put_back', 'part_replaced', 'held_period_answered', 'time_proposal_answered', 'closure_changed', 'season_changed', 'admission_changed'));

-- The old check named a curator on every act but the catalogue's three; 02-gate.sql, re-applied
-- after this file, states who acted with actor, and the run's own act among the catalogue's.
ALTER TABLE experience_curation_log DROP CONSTRAINT IF EXISTS experience_curation_log_curator_check;

-- The column said "answered" and the log must say the same before the column goes. A refusal
-- the log reads as answered whose column was cleared is one a run refused again after the
-- curator's answer, before runs logged that: it gets the run's act, so it stays asked. The other
-- way, a column that says answered where the log holds no answer, has no act to restore it: it
-- is counted, and such a refusal is asked again. Both read the column, so both run only while it
-- stands: a file applied again after the column went (its ledger row not written) skips them.
DO $$
DECLARE
  unlogged integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = current_schema() AND table_name = 'source_records'
                    AND column_name = 'admission_answered_at') THEN
    RETURN;
  END IF;

  INSERT INTO experience_curation_log (experience_id, actor, action, record_id, kind_id, details)
  SELECT m.experience_id, 'catalogue', 'admission_changed', m.id, m.kind_id,
         jsonb_build_object('systemNote', 'A run turned it down again before the history recorded runs')
    FROM source_records m
   WHERE m.admission = 'refused' AND m.kind_id IS NOT NULL
     AND m.admission_answered_at IS NULL
     AND NOT (m.curated_fields ? 'admission')
     AND COALESCE((SELECT answer.action <> 'admission_changed'
                     FROM experience_curation_log answer
                    WHERE (answer.record_id = m.id
                           OR (answer.experience_id = m.experience_id AND answer.record_id IS NULL AND answer.kind_id IS NULL))
                      AND answer.action IN ('admission_confirmed', 'admission_overridden', 'admission_pin_released',
                                            'admission_pin_kept', 'admission_pin_handed_back', 'arrival_refused',
                                            'kept_out', 'admission_changed')
                    ORDER BY answer.id DESC LIMIT 1), false);

  SELECT count(*) INTO unlogged
    FROM source_records m
   WHERE m.admission = 'refused' AND m.kind_id IS NOT NULL
     AND m.admission_answered_at IS NOT NULL
     AND NOT (m.curated_fields ? 'admission')
     AND NOT EXISTS (SELECT 1 FROM experience_curation_log answer
                      WHERE (answer.record_id = m.id
                             OR (answer.experience_id = m.experience_id AND answer.record_id IS NULL AND answer.kind_id IS NULL))
                        AND answer.action IN ('admission_confirmed', 'admission_overridden', 'admission_pin_released',
                                              'admission_pin_kept', 'admission_pin_handed_back', 'arrival_refused',
                                              'kept_out'));
  RAISE NOTICE '275: % answered refusal(s) with no answer in the log, asked again', unlogged;
END;
$$;

ALTER TABLE source_records DROP COLUMN IF EXISTS admission_answered_at;

-- Class (b): a part's record keeps the gate its line points hold, the derived state the point
-- writers' triggers refresh; its body is 01-schema.sql's, without the dropped column.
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
           CASE WHEN gate.refused THEN 'kept out by a curator' END AS admission_reason
      FROM gate JOIN source_records rec ON rec.id = gate.record_id
  )
  UPDATE source_records rec
     SET curation_state = wanted.curation_state,
         admission = wanted.admission,
         admission_reason = wanted.admission_reason,
         updated_at = NOW()
    FROM wanted
   WHERE rec.id = wanted.id
     AND (rec.curation_state, rec.admission, rec.admission_reason)
         IS DISTINCT FROM
         (wanted.curation_state, wanted.admission, wanted.admission_reason);
END;
$$;

COMMIT;
