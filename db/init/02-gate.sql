-- The curation gate (#2650, ADR-0225, ADR-0227): who answered what, and when. The curation log
-- (experience_curation_log, created in 01-schema.sql with its act vocabulary) is carried whole and
-- altered in place, never recreated (ADR-0225 decision 16): what an act was about and how it came
-- about are typed columns a reader filters by, and details keeps only what the act prints.

-- What an act was about and how it came about. record_id is the membership (a place's record in a
-- kind) the act answered, kept while the record lives; kind_id is that kind, kept after a merge or
-- a separation moved or removed the record, so what curators decided about one kind's rule is read
-- by the kind (#819). reason_code is the curator's why, from CURATION_REASON_CODES
-- (@tyr/shared/curationLog), with their own words in reason_text or details.note. An act one
-- click made over many rows names its scope, at most one: batch_id, one batch call's rows (one
-- answer over a selection on the review page, a publish of everything waiting); sync_log_id, the
-- run whose own act it is (a run that refused a membership it had admitted, admission_changed). A
-- considered act carries neither. Writer: db/curationLogWriter.ts, in the step it logs; nothing
-- else writes the log.
ALTER TABLE experience_curation_log ADD COLUMN IF NOT EXISTS record_id integer;
ALTER TABLE experience_curation_log ADD COLUMN IF NOT EXISTS kind_id integer;
ALTER TABLE experience_curation_log ADD COLUMN IF NOT EXISTS reason_code varchar(20);
ALTER TABLE experience_curation_log ADD COLUMN IF NOT EXISTS reason_text text;
ALTER TABLE experience_curation_log ADD COLUMN IF NOT EXISTS batch_id uuid;
ALTER TABLE experience_curation_log ADD COLUMN IF NOT EXISTS sync_log_id integer;
-- Who acted: a curator, named by curator_id, or the catalogue, which names no one and takes only
-- its own acts (CATALOGUE_ACTIONS): a merge of two places on one Wikidata item (ADR-0086), an exact
-- component candidate its rule accepts (ADR-0141), a near pair Wikidata answers "part of"
-- (ADR-0150), and a run's refusal of a membership it had admitted, which asks the curator again
-- (admission_changed, ADR-0067).
ALTER TABLE experience_curation_log ADD COLUMN IF NOT EXISTS actor varchar(10) NOT NULL DEFAULT 'curator';

ALTER TABLE experience_curation_log DROP CONSTRAINT IF EXISTS experience_curation_log_actor_check;
ALTER TABLE experience_curation_log ADD CONSTRAINT experience_curation_log_actor_check
    CHECK (actor IN ('curator', 'catalogue'));
ALTER TABLE experience_curation_log DROP CONSTRAINT IF EXISTS experience_curation_log_curator_check;
ALTER TABLE experience_curation_log ADD CONSTRAINT experience_curation_log_curator_check
    CHECK ((actor = 'curator') = (curator_id IS NOT NULL)
       AND (actor = 'curator' OR action IN ('merged', 'component_items_answered', 'merge_proposal_answered', 'admission_changed')));
ALTER TABLE experience_curation_log DROP CONSTRAINT IF EXISTS experience_curation_log_reason_code_check;
ALTER TABLE experience_curation_log ADD CONSTRAINT experience_curation_log_reason_code_check
    CHECK (reason_code IN ('not-this-kind', 'not-worth-a-visit', 'not-one-place', 'wrong-place', 'duplicate', 'gone',
                           'source-text', 'missing-from-rule', 'never-gone', 'rebuilt', 'source-page', 'place-history',
                           'own-website', 'official-notice', 'reopened', 'never-closed', 'no-longer-seasonal',
                           'never-seasonal', 'other'));
ALTER TABLE experience_curation_log DROP CONSTRAINT IF EXISTS experience_curation_log_reason_text_reason_code_check;
ALTER TABLE experience_curation_log ADD CONSTRAINT experience_curation_log_reason_text_reason_code_check
    CHECK (reason_text IS NULL OR reason_code IS NOT NULL);
ALTER TABLE experience_curation_log DROP CONSTRAINT IF EXISTS experience_curation_log_batch_id_sync_log_id_check;
ALTER TABLE experience_curation_log ADD CONSTRAINT experience_curation_log_batch_id_sync_log_id_check
    CHECK (batch_id IS NULL OR sync_log_id IS NULL);
-- A record names its kind: the kind stays when the record goes.
ALTER TABLE experience_curation_log DROP CONSTRAINT IF EXISTS experience_curation_log_record_has_kind;
ALTER TABLE experience_curation_log ADD CONSTRAINT experience_curation_log_record_has_kind
    CHECK (record_id IS NULL OR kind_id IS NOT NULL);
-- Only a run's own act names a run; one whose run was deleted since names none.
ALTER TABLE experience_curation_log DROP CONSTRAINT IF EXISTS experience_curation_log_run_act;
ALTER TABLE experience_curation_log ADD CONSTRAINT experience_curation_log_run_act
    CHECK (sync_log_id IS NULL OR action = 'admission_changed');

ALTER TABLE experience_curation_log DROP CONSTRAINT IF EXISTS experience_curation_log_record_id_fkey;
ALTER TABLE experience_curation_log ADD CONSTRAINT experience_curation_log_record_id_fkey
    FOREIGN KEY (record_id) REFERENCES source_records(id) ON DELETE SET NULL;
ALTER TABLE experience_curation_log DROP CONSTRAINT IF EXISTS experience_curation_log_kind_id_fkey;
ALTER TABLE experience_curation_log ADD CONSTRAINT experience_curation_log_kind_id_fkey
    FOREIGN KEY (kind_id) REFERENCES experience_kinds(id);
ALTER TABLE experience_curation_log DROP CONSTRAINT IF EXISTS experience_curation_log_sync_log_id_fkey;
ALTER TABLE experience_curation_log ADD CONSTRAINT experience_curation_log_sync_log_id_fkey
    FOREIGN KEY (sync_log_id) REFERENCES experience_sync_logs(id) ON DELETE SET NULL;

-- A record's acts, newest first: whether its refusal is answered (admissionAnsweredSql in
-- backend/src/db/membership.ts) and who pinned it.
CREATE INDEX IF NOT EXISTS idx_curation_log_record ON experience_curation_log (record_id, id DESC)
    WHERE record_id IS NOT NULL;
-- What one batch call did, read back as one act.
CREATE INDEX IF NOT EXISTS idx_curation_log_batch ON experience_curation_log (batch_id) WHERE batch_id IS NOT NULL;
