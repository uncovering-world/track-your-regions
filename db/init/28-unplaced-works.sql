-- The famous works a run collected and could place nowhere (#1751, ADR-0345): the Book of Kells,
-- whose library the catalogue does not hold, or a painting in a private collection.
-- A row is a question about the work, "Where is this shown?", and not a work of the catalogue: the
-- work becomes a row of treasures only when it is placed.
--
-- A run writes what it read, again on every run, and takes back the unanswered rows it no longer
-- reads, but for one it could not read: the writer says which. An answered row stays, so its question
-- is not asked again. Whether a row is asked is decided where it is read (unplacedWorkOpenSql): not
-- while a place shows the work today, and not while the item is a place itself.
-- Writer: backend/src/db/unplacedWorkWriter.ts, for the Art Museums run.
CREATE TABLE IF NOT EXISTS unplaced_works (
    id             serial CONSTRAINT unplaced_works_pkey PRIMARY KEY,
    -- the work's Wikidata item: 'Q204221', the Book of Kells
    item           varchar(20) NOT NULL CONSTRAINT unplaced_works_item_key UNIQUE
                   CONSTRAINT unplaced_works_item_check CHECK (item ~ '^Q[1-9][0-9]*$'),
    -- the source whose run collected it
    source_id      integer NOT NULL CONSTRAINT unplaced_works_source_id_fkey REFERENCES experience_sources(id),
    name           varchar(500) NOT NULL,
    work_type      varchar(50) NOT NULL,          -- the class it was collected under: 'illuminated manuscript'
    makers         varchar(500)[] NOT NULL DEFAULT '{}',
    image_url      varchar(1000),                 -- a Wikimedia Commons file (ADR-0043)
    image_credit   jsonb,                         -- who took it and its licence, as metadata.imageCredit of a work holds it
    sitelinks_count integer NOT NULL,             -- how many Wikipedias write about it: the order of the questions
    -- where its item says it is, as the run read it: {"Library of Trinity College Dublin"}; empty where it says nothing
    stated_at      varchar(500)[] NOT NULL DEFAULT '{}',
    asked_at       timestamptz NOT NULL DEFAULT now(),
    read_at        timestamptz NOT NULL DEFAULT now(),
    -- the run that first asked
    sync_log_id    integer CONSTRAINT unplaced_works_sync_log_id_fkey REFERENCES experience_sync_logs(id) ON DELETE SET NULL,
    -- what a curator said: it is shown at a place; it is not one object ('Sunflowers', a series); a
    -- visitor can see it nowhere, as in a private collection. NULL is a question nobody has answered
    answer         varchar(20) CONSTRAINT unplaced_works_answer_check CHECK (answer IN ('shown_at', 'not_one_object', 'nowhere')),
    answered_by    integer CONSTRAINT unplaced_works_answered_by_fkey REFERENCES users(id) ON DELETE SET NULL,
    answered_at    timestamptz,
    CONSTRAINT unplaced_works_answered_check CHECK ((answer IS NULL) = (answered_at IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_unplaced_works_sync_log ON unplaced_works (sync_log_id);
CREATE INDEX IF NOT EXISTS idx_unplaced_works_source ON unplaced_works (source_id);
-- The review queue reads this table: a write marks its kept keys stale (14-review-queue.sql).
DROP TRIGGER IF EXISTS trg_review_queue_dirty ON unplaced_works;
CREATE TRIGGER trg_review_queue_dirty AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON unplaced_works
    FOR EACH STATEMENT EXECUTE FUNCTION review_queue_marks_dirty();
