-- The curation gate (#2650, ADR-0225, ADR-0227): who answered what, and when. The curation log
-- (experience_curation_log, created in 01-schema.sql with its act vocabulary) is carried whole and
-- altered in place, never recreated (ADR-0225 decision 16): what an act was about and how it came
-- about are typed columns a reader filters by, and details keeps only what the act prints. A
-- curator's claims on a row are a list of words from a closed list; what a run proposed is one row
-- per run and object with one row per field, each with what it was read from; a curator's answer
-- to a held field is keyed by the record or the work it is about. The changeset and the answers are
-- created empty and filled by the runs and the curators.

-- What an act was about and how it came about. record_id is the membership (a place's record in a
-- kind) the act answered, kept while the record lives; kind_id is that kind, kept after a merge or
-- a separation moved or removed the record, so what curators decided about one kind's rule is read
-- by the kind (#819). reason_code is the curator's why, from CURATION_REASON_CODES
-- (@tyr/shared/curationLog), with their own words in reason_text or details.note. An act one
-- click made over many rows names its scope, at most one: batch_id, one batch call's rows (one
-- answer over a selection on the review page, a publish of everything waiting); sync_log_id, the
-- run whose own act it is (a run that refused a membership it had admitted, admission_changed, or
-- let in unasked an arrival whose end its source dates, published). A considered act carries
-- neither. Writer: db/curationLogWriter.ts, in the step it logs; nothing else writes the log.
ALTER TABLE experience_curation_log ADD COLUMN IF NOT EXISTS record_id integer;
ALTER TABLE experience_curation_log ADD COLUMN IF NOT EXISTS kind_id integer;
ALTER TABLE experience_curation_log ADD COLUMN IF NOT EXISTS reason_code varchar(20);
ALTER TABLE experience_curation_log ADD COLUMN IF NOT EXISTS reason_text text;
ALTER TABLE experience_curation_log ADD COLUMN IF NOT EXISTS batch_id uuid;
ALTER TABLE experience_curation_log ADD COLUMN IF NOT EXISTS sync_log_id integer;
-- Who acted: a curator, named by curator_id until their account is deleted, or the catalogue, which
-- names no one and takes only its own acts (CATALOGUE_ACTIONS): a merge of two places on one
-- Wikidata item (ADR-0086), an exact component candidate its rule accepts (ADR-0141), a near pair
-- Wikidata answers "part of" (ADR-0150), or the World Heritage list (ADR-0272) or a reading Jev is
-- sure of (ADR-0291) answers "two places", a run's refusal of a membership it had admitted, which
-- asks the curator again (admission_changed, ADR-0067), a run's publication of an arrival whose place no longer stands
-- and whose end its source dates (published, ADR-0228), a group of places the World Heritage
-- list answers (series_question_answered, ADR-0260), and a kind's record taken off a part it
-- joined by an item that is another place (separated, ADR-0301).
ALTER TABLE experience_curation_log ADD COLUMN IF NOT EXISTS actor varchar(10) NOT NULL DEFAULT 'curator';

ALTER TABLE experience_curation_log DROP CONSTRAINT IF EXISTS experience_curation_log_actor_check;
ALTER TABLE experience_curation_log ADD CONSTRAINT experience_curation_log_actor_check
    CHECK (actor IN ('curator', 'catalogue'));
ALTER TABLE experience_curation_log DROP CONSTRAINT IF EXISTS experience_curation_log_curator_check;
ALTER TABLE experience_curation_log ADD CONSTRAINT experience_curation_log_curator_check
    CHECK ((actor = 'curator' OR curator_id IS NULL)
       AND (actor = 'curator' OR action IN ('merged', 'component_items_answered', 'merge_proposal_answered', 'admission_changed',
                                         'published', 'series_question_answered', 'separated')));
-- Class (a): a curator's act names them when it is written. Only the deletion of their account
-- takes the name off (ON DELETE SET NULL), an update, so the check above cannot ask it.
CREATE OR REPLACE FUNCTION curation_log_names_curator() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'a curator''s act (%) on place % names no curator', NEW.action, NEW.experience_id
    USING ERRCODE = 'check_violation';
END;
$$;

DROP TRIGGER IF EXISTS trg_curation_log_names_curator ON experience_curation_log;
CREATE TRIGGER trg_curation_log_names_curator
    BEFORE INSERT ON experience_curation_log
    FOR EACH ROW WHEN (NEW.actor = 'curator' AND NEW.curator_id IS NULL)
    EXECUTE FUNCTION curation_log_names_curator();
ALTER TABLE experience_curation_log DROP CONSTRAINT IF EXISTS experience_curation_log_reason_code_check;
ALTER TABLE experience_curation_log ADD CONSTRAINT experience_curation_log_reason_code_check
    CHECK (reason_code IN ('not-this-kind', 'not-worth-a-visit', 'not-one-place', 'wrong-place', 'duplicate', 'gone',
                           'source-text', 'missing-from-rule', 'never-gone', 'rebuilt', 'source-page', 'place-history',
                           'own-website', 'official-notice', 'reopened', 'never-closed', 'no-longer-seasonal',
                           'never-seasonal', 'same-spot', 'never-there', 'never-ruined', 'services-held', 'other'));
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
-- Only a run's own act names a run, and it is the catalogue's: a curator's
-- publication never does. One whose run was deleted since names none.
ALTER TABLE experience_curation_log DROP CONSTRAINT IF EXISTS experience_curation_log_run_act;
ALTER TABLE experience_curation_log ADD CONSTRAINT experience_curation_log_run_act
    CHECK (sync_log_id IS NULL OR (actor = 'catalogue' AND action IN ('admission_changed', 'published')));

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

-- A curator's claims (ADR-0225 decision 7): the fields of the row whose stored value every run keeps,
-- each a word of the table's closed list (CLAIM_FIELDS of @tyr/shared/placeFields, held to these
-- lists by a type in the backend). The Colosseum's curator-placed point is 'location' on its row; a
-- confirmed refusal is 'admission' on its membership. A claim on metadata names its key, never the
-- bare column (ADR-0077 decision 3). Read through backend/src/db/claims.ts. The column is declared at
-- each table in 01-schema.sql, and a work's list with its table (db/init/06-works.sql).
ALTER TABLE experiences DROP CONSTRAINT IF EXISTS experiences_curated_fields_check;
ALTER TABLE experiences ADD CONSTRAINT experiences_curated_fields_check CHECK (curated_fields <@ ARRAY[
    'name', 'name_local', 'subtitle', 'description', 'tags', 'location', 'boundary', 'path', 'image_url', 'address',
    'metadata.website', 'metadata.wikipediaUrl', 'metadata.imageCredit', 'metadata.descriptionAdaptedFrom',
    'metadata.unescoUrl', 'metadata.inscription',
    'subjects.commemorates', 'subjects.depicts', 'makers', 'founded', 'ruined', 'secular']::varchar[]);
ALTER TABLE source_records DROP CONSTRAINT IF EXISTS source_records_curated_fields_check;
ALTER TABLE source_records ADD CONSTRAINT source_records_curated_fields_check CHECK (curated_fields <@ ARRAY[
    'admission', 'type', 'wikidata_items', 'heritage.criteria', 'heritage.area', 'heritage.danger']::varchar[]);

-- What one run did to one object (ADR-0020, ADR-0026): a place created, changed, held, gone,
-- returned, failed or filtered out, written once and never rewritten. A run that left a place as it
-- stood writes no row, or every UNESCO run would write a row per site. The row names the membership
-- the run read the object as (record_id, ADR-0225 decision 3), where it has one: a filtered
-- candidate the kind never took in has none. What the object holds that moved (its list lines, a
-- museum's works) is in contents, keyed by kind (ADR-0026 decision 4); each changed part's fields
-- carry their own flags and, on a held or claimed field, the run it was first proposed in
-- (firstAsked, stamp_first_asked()). Writer: services/sync/changeRecorder.ts, which also moves a
-- place's rows to the place a merge folds it into. Reader: controllers/experience/reviewQueueController.ts.
CREATE TABLE IF NOT EXISTS experience_sync_changes (
    id bigserial CONSTRAINT experience_sync_changes_pkey PRIMARY KEY,
    sync_log_id integer NOT NULL
        CONSTRAINT experience_sync_changes_sync_log_id_fkey REFERENCES experience_sync_logs(id) ON DELETE CASCADE,
    experience_id integer CONSTRAINT experience_sync_changes_experience_id_fkey REFERENCES experiences(id) ON DELETE SET NULL,
    record_id integer CONSTRAINT experience_sync_changes_record_id_fkey REFERENCES source_records(id) ON DELETE SET NULL,
    external_id varchar(255) NOT NULL,
    -- The name at the time of the run, so the record stays readable once the row is renamed or gone.
    name_snapshot varchar(500),
    change_type varchar(20) NOT NULL CONSTRAINT experience_sync_changes_change_type_check
        CHECK (change_type IN ('created', 'updated', 'conflict', 'held', 'contents', 'missing', 'returned', 'failed', 'filtered')),
    contents jsonb CONSTRAINT experience_sync_changes_contents_check CHECK (jsonb_typeof(contents) = 'object'),
    significance varchar(10) CONSTRAINT experience_sync_changes_significance_check CHECK (significance IN ('major', 'minor')),
    error text,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sync_changes_log ON experience_sync_changes (sync_log_id, change_type);
CREATE INDEX IF NOT EXISTS idx_sync_changes_exp ON experience_sync_changes (experience_id, sync_log_id);
CREATE INDEX IF NOT EXISTS idx_sync_changes_record ON experience_sync_changes (record_id) WHERE record_id IS NOT NULL;

-- One field a run proposed for the object itself: what it found, what the source offered, and why
-- it was not written where it was not. curated_conflict: a curator had claimed the field, so the
-- stored value won on purpose (answered by accepting the source); held: the source's gate kept it out
-- of a place a reader sees (answered by publishing). Neither on a field the run wrote; passed_as says
-- why a field written on a held place was asked of no one (GATE_PASSES, services/sync/changeSet.ts,
-- #1353). old is NULL where the place held no value, new where the source dropped one; a value is
-- compared by equality, never filtered into. evidence is what the run read the value from, printed on
-- the curator's card: the door, the item, dataset row or object, the statement, and the day it was
-- read (FieldEvidence, services/sync/fieldEvidence.ts): Aqua Virgo's proposed point is Wikidata
-- Q600139's coordinate (P625). Writer: services/sync/changeRecorder.ts, with its change row.
CREATE TABLE IF NOT EXISTS experience_sync_change_fields (
    change_id bigint NOT NULL
        CONSTRAINT experience_sync_change_fields_change_id_fkey REFERENCES experience_sync_changes(id) ON DELETE CASCADE,
    field varchar(40) NOT NULL,
    old jsonb,
    new jsonb,
    significance varchar(5) NOT NULL CONSTRAINT experience_sync_change_fields_significance_check
        CHECK (significance IN ('major', 'minor')),
    curated_conflict boolean NOT NULL DEFAULT false,
    held boolean NOT NULL DEFAULT false,
    passed_as varchar(24),
    -- The run a held or claimed value was first proposed in, the date its card carries (ADR-0174):
    -- stamped on insert by stamp_field_first_asked() and written by nothing else.
    first_asked_sync_log_id integer
        CONSTRAINT experience_sync_change_fields_first_asked_fkey REFERENCES experience_sync_logs(id) ON DELETE SET NULL,
    evidence jsonb CONSTRAINT experience_sync_change_fields_evidence_check CHECK (jsonb_typeof(evidence) = 'object'),
    CONSTRAINT experience_sync_change_fields_pkey PRIMARY KEY (change_id, field),
    -- The two refusals are answered by different endpoints, so one field never carries both.
    CONSTRAINT experience_sync_change_fields_one_refusal CHECK (NOT (curated_conflict AND held)),
    CONSTRAINT experience_sync_change_fields_passed_written CHECK (passed_as IS NULL OR NOT (curated_conflict OR held))
);
-- Re-added on every apply, so a pass the list gains reaches a database that already holds the table.
ALTER TABLE experience_sync_change_fields DROP CONSTRAINT IF EXISTS experience_sync_change_fields_passed_as_check;
ALTER TABLE experience_sync_change_fields ADD CONSTRAINT experience_sync_change_fields_passed_as_check CHECK (passed_as IN (
    'qualifier', 'same-file-credit', 'remeasured', 'own-item', 'first-subtitle', 'type-outside-vocabulary',
    'type-within-vocabulary', 'unseen', 'typography', 'short-move', 'first-date', 'first-makers', 'named-object',
    'first-name', 'first-article', 'unstated-maker', 'first-commemorates', 'commemorates-checked', 'maker-attribution',
    'article-date'));
-- The fields a curator is asked about, read by the queue and the panel's counts.
CREATE INDEX IF NOT EXISTS idx_sync_change_fields_asked ON experience_sync_change_fields (change_id)
    WHERE held OR curated_conflict;

-- Class (b): the run a held or claimed field's value was first proposed in, which every card dates
-- its question by (ADR-0174, #2229): the value the source's previous live run for the place proposed
-- the same, under the same refusal, keeps that run's first run; any other value starts at this run.
-- A run that wrote no row for the place in between leaves the value standing, and a preview is no run.
-- Where that run wrote more than one row for the place, its newest is read, as every reader reads it.
CREATE OR REPLACE FUNCTION stamp_field_first_asked() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  run integer;
  place integer;
  source integer;
  run_mode varchar;
  prev_change bigint;
  prev_run integer;
BEGIN
  SELECT c.sync_log_id, c.experience_id, l.source_id, l.mode INTO run, place, source, run_mode
    FROM experience_sync_changes c JOIN experience_sync_logs l ON l.id = c.sync_log_id
   WHERE c.id = NEW.change_id;
  NEW.first_asked_sync_log_id := run;
  IF place IS NULL OR run_mode <> 'live' THEN
    RETURN NEW;
  END IF;
  SELECT p.id, p.sync_log_id INTO prev_change, prev_run
    FROM experience_sync_changes p JOIN experience_sync_logs pl ON pl.id = p.sync_log_id
   WHERE p.experience_id = place AND pl.source_id = source AND pl.mode = 'live' AND p.sync_log_id < run
   ORDER BY p.sync_log_id DESC, p.id DESC
   LIMIT 1;
  NEW.first_asked_sync_log_id := COALESCE(
    (SELECT COALESCE(f.first_asked_sync_log_id, prev_run)
       FROM experience_sync_change_fields f
      WHERE f.change_id = prev_change AND f.field = NEW.field
        AND f.held = NEW.held AND f.curated_conflict = NEW.curated_conflict
        AND f.new IS NOT DISTINCT FROM NEW.new),
    run);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_stamp_field_first_asked ON experience_sync_change_fields;
CREATE TRIGGER trg_stamp_field_first_asked
  BEFORE INSERT ON experience_sync_change_fields
  FOR EACH ROW WHEN (NEW.held OR NEW.curated_conflict) EXECUTE FUNCTION stamp_field_first_asked();

-- Class (b): the held or claimed fields of an object's parts, the values stamp_first_asked() dates and
-- the card's date is read from: one row per field and refusal, keyed by the part's kind and the
-- reference its source knows it by (the item itself where it has none), so a renamed part keeps its
-- date. Aqua Virgo has no parts; a serial site's component renamed by UNESCO keeps its question's day.
CREATE OR REPLACE FUNCTION part_proposals(contents jsonb)
RETURNS TABLE (key text, flag text, value jsonb, first_asked integer)
LANGUAGE sql IMMUTABLE AS $$
  SELECT k.key || ':' || COALESCE(c->'item'->>'ref', (c->'item')::text) || ':' || (fl->>'field'),
         CASE WHEN (fl->>'held')::boolean THEN 'held' ELSE 'curatedConflict' END,
         COALESCE(fl->'new', 'null'::jsonb), (fl->>'firstAsked')::integer
    FROM jsonb_each(CASE WHEN jsonb_typeof(contents) = 'object' THEN contents ELSE '{}'::jsonb END) k
   CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(k.value->'changed') = 'array'
                                                THEN k.value->'changed' ELSE '[]'::jsonb END) c
   CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(c->'fields') = 'array'
                                                THEN c->'fields' ELSE '[]'::jsonb END) fl
   WHERE (fl->>'held')::boolean OR (fl->>'curatedConflict')::boolean
$$;

-- Class (b): one part's fields with the run each held or claimed one was first proposed in written
-- into it (firstAsked), from firsts (part_proposals' key and flag to a run), else this run.
CREATE OR REPLACE FUNCTION stamp_part_fields(kind text, item jsonb, fields jsonb, firsts jsonb, run integer)
RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT COALESCE(jsonb_agg(
           CASE WHEN (fl->>'held')::boolean OR (fl->>'curatedConflict')::boolean
                THEN fl || jsonb_build_object('firstAsked', COALESCE(
                       firsts->>(kind || ':' || COALESCE(item->>'ref', item::text) || ':' || (fl->>'field') || ':'
                                 || CASE WHEN (fl->>'held')::boolean THEN 'held' ELSE 'curatedConflict' END),
                       run::text)::integer)
                ELSE fl END ORDER BY o), '[]'::jsonb)
    FROM jsonb_array_elements(fields) WITH ORDINALITY AS x(fl, o)
$$;

-- Class (b): an object's contents with every changed part's fields stamped (stamp_part_fields).
CREATE OR REPLACE FUNCTION stamp_parts(contents jsonb, firsts jsonb, run integer)
RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_object_agg(k.key, CASE WHEN jsonb_typeof(k.value->'changed') <> 'array' THEN k.value
    ELSE jsonb_set(k.value, '{changed}', (
      SELECT COALESCE(jsonb_agg(CASE WHEN jsonb_typeof(c->'fields') = 'array'
                                     THEN jsonb_set(c, '{fields}', stamp_part_fields(k.key, c->'item', c->'fields', firsts, run))
                                     ELSE c END ORDER BY o), '[]'::jsonb)
        FROM jsonb_array_elements(k.value->'changed') WITH ORDINALITY AS y(c, o))) END)
    FROM jsonb_each(contents) k
$$;

-- Class (b): the run each held or claimed field of an object's parts was first proposed in, by the
-- rule stamp_field_first_asked() keeps for the object's own fields, written into the part's entry.
CREATE OR REPLACE FUNCTION stamp_first_asked() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  source integer;
  run_mode varchar;
  prev_contents jsonb;
  prev_run integer;
  firsts jsonb;
BEGIN
  -- Most rows of a changeset hold no part's question: no lookup.
  IF NOT EXISTS (SELECT 1 FROM part_proposals(NEW.contents)) THEN
    RETURN NEW;
  END IF;
  SELECT l.source_id, l.mode INTO source, run_mode FROM experience_sync_logs l WHERE l.id = NEW.sync_log_id;
  IF NEW.experience_id IS NOT NULL AND run_mode = 'live' THEN
    SELECT p.contents, p.sync_log_id INTO prev_contents, prev_run
      FROM experience_sync_changes p JOIN experience_sync_logs pl ON pl.id = p.sync_log_id
     WHERE p.experience_id = NEW.experience_id AND pl.source_id = source AND pl.mode = 'live'
       AND p.sync_log_id < NEW.sync_log_id
     ORDER BY p.sync_log_id DESC, p.id DESC
     LIMIT 1;
  END IF;
  SELECT jsonb_object_agg(e.key || ':' || e.flag, COALESCE(p.first_asked, prev_run)) INTO firsts
    FROM part_proposals(NEW.contents) e
    JOIN part_proposals(prev_contents) p ON p.key = e.key AND p.flag = e.flag AND p.value = e.value;
  NEW.contents := stamp_parts(NEW.contents, COALESCE(firsts, '{}'::jsonb), NEW.sync_log_id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_stamp_first_asked ON experience_sync_changes;
CREATE TRIGGER trg_stamp_first_asked
  BEFORE INSERT ON experience_sync_changes
  FOR EACH ROW EXECUTE FUNCTION stamp_first_asked();

-- A curator's no to a source's change of a field they claimed, by the value refused: the queue stops
-- asking while the source proposes the same value, and asks again the day it proposes another
-- (Aksum's description arrived three times in two days before this). One row per place and field,
-- the standing answer, replaced rather than appended; the history is the curation log's. Deleted when
-- the claim is released by accepting the source. Writer: controllers/experience/conflictDecisions.ts,
-- under the place's lock.
CREATE TABLE IF NOT EXISTS experience_conflict_decisions (
    id serial CONSTRAINT experience_conflict_decisions_pkey PRIMARY KEY,
    experience_id integer NOT NULL
        CONSTRAINT experience_conflict_decisions_experience_id_fkey REFERENCES experiences(id) ON DELETE CASCADE,
    field varchar(40) NOT NULL,
    declined jsonb NOT NULL,
    decided_by integer CONSTRAINT experience_conflict_decisions_decided_by_fkey REFERENCES users(id) ON DELETE SET NULL,
    decided_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT experience_conflict_decisions_experience_id_field_key UNIQUE (experience_id, field)
);

-- A curator's answer to one held field (ADR-0038), by the value answered: published (a curator's
-- click wrote it) or refused (not this, and nothing was written). The readers suppress a field only
-- while the proposal is equal to the value answered, so a source that changes its mind asks again.
-- Keyed by what the field is of (ADR-0225 decision 3, narrowing ADR-0038 decision 3): the place's own
-- field by neither, a serial site's part by its record in the site (record_id, ADR-0213 decision 4),
-- so a line UNESCO renumbers or renames keeps its answer, and a museum's work by the work
-- (treasure_id). An answer about a fact of the place or a work is about the value,
-- whichever kind's run proposed it (#1599): a no to the Apollo's made date AD 120 answers Archaeology's AD
-- 120 too. The type within a kind is the membership's (ADR-0125), so its answer names the proposing
-- source (source_id, set on the type alone): Manneken Pis's type answered for Public art answers no
-- Monuments & memorials run. NULLS NOT DISTINCT makes the place's own field one row. Writer:
-- controllers/experience/heldDecisions.ts, under the place's lock.
CREATE TABLE IF NOT EXISTS experience_held_decisions (
    id serial CONSTRAINT experience_held_decisions_pkey PRIMARY KEY,
    experience_id integer NOT NULL
        CONSTRAINT experience_held_decisions_experience_id_fkey REFERENCES experiences(id) ON DELETE CASCADE,
    record_id integer CONSTRAINT experience_held_decisions_record_id_fkey REFERENCES source_records(id) ON DELETE CASCADE,
    -- its key to treasures is added by db/init/06-works.sql, which creates the works after this file
    treasure_id integer,
    field varchar(40) NOT NULL,
    answer varchar(10) NOT NULL CONSTRAINT experience_held_decisions_answer_check CHECK (answer IN ('published', 'refused')),
    -- Read off the locked proposal, never off the request.
    value jsonb NOT NULL,
    source_id integer
        CONSTRAINT experience_held_decisions_source_id_fkey REFERENCES experience_sources(id) ON DELETE CASCADE,
    decided_by integer CONSTRAINT experience_held_decisions_decided_by_fkey REFERENCES users(id) ON DELETE SET NULL,
    decided_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT experience_held_decisions_one_object CHECK (num_nonnulls(record_id, treasure_id) <= 1),
    -- The kind's fields (KIND_FIELDS in heldDecisions.ts) and nothing else name their source.
    CONSTRAINT experience_held_decisions_kind_source CHECK (
        (source_id IS NOT NULL) = (field = 'type' AND num_nonnulls(record_id, treasure_id) = 0)),
    CONSTRAINT experience_held_decisions_key
        UNIQUE NULLS NOT DISTINCT (experience_id, record_id, treasure_id, field, source_id)
);
