-- The review queue's open questions as an admin sees them, kept between reads (#2728, ADR-0262).
-- The queue is one union over the gate's tables (ADR-0051, reviewQueueKeys.ts), and building it
-- took two thirds of the review page's read: 296-394 ms of about 450 on the development catalogue
-- on 2026-12-16. Its keys are kept in review_queue_admin_keys, and a write to any table the union
-- reads marks them stale (review_queue_dirty); the next read builds them again, from the same
-- union, in one snapshot, and reads them as they stand until a write marks them again. Only the
-- admin's keys are kept: a curator of some sources or regions has questions folded under that
-- scope inside the union, and reads it live.

-- The keys of every open question as an admin sees them: what the union selects. Writer:
-- controllers/experience/reviewQueueKept.ts, which replaces them whole from the live union when
-- the queue is marked stale. Reader: the same module, for the review page, its map and the
-- article leads, when the caller is an admin.
CREATE TABLE IF NOT EXISTS review_queue_admin_keys (
    kind text NOT NULL,
    rank integer NOT NULL,
    id integer NOT NULL,
    name text,
    source_ids integer[],
    run_id integer,
    asked_at timestamptz,
    subs text[]
);

-- A mark that the kept keys are stale: one row per transaction that wrote a table the union reads,
-- inserted by review_queue_marks_dirty(). Writer: that trigger, and
-- controllers/experience/reviewQueueKept.ts, which deletes the marks its rebuild's snapshot sees,
-- so a write committed after the snapshot stays marked, and which puts one at every backend start,
-- since a deploy can change the union's SQL without writing a table. Reader: the same module. A row
-- is put here each time the domain files are applied, so the keys are built on the first read after
-- a schema change.
CREATE TABLE IF NOT EXISTS review_queue_dirty (
    id bigserial CONSTRAINT review_queue_dirty_pkey PRIMARY KEY,
    marked_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO review_queue_dirty DEFAULT VALUES;

-- Class (b): derived state a trigger keeps, the mark that the review queue's kept keys are stale.
-- Once per transaction: a run writes thousands of statements, and one mark is enough. The flag is
-- local to the transaction, and a savepoint rolled back takes the mark and the flag together.
CREATE OR REPLACE FUNCTION review_queue_marks_dirty()
RETURNS trigger AS $$
BEGIN
    IF current_setting('tyr.review_queue_marked', true) IS DISTINCT FROM '1' THEN
        INSERT INTO review_queue_dirty DEFAULT VALUES;
        PERFORM set_config('tyr.review_queue_marked', '1', true);
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

-- Every table the admin's union reads, as its plan names them (reviewQueueKept.db.test.ts holds the
-- list to the plan): a statement that writes one marks the queue stale.
DROP TRIGGER IF EXISTS trg_review_queue_dirty ON experience_border_answers;
CREATE TRIGGER trg_review_queue_dirty AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON experience_border_answers
    FOR EACH STATEMENT EXECUTE FUNCTION review_queue_marks_dirty();
DROP TRIGGER IF EXISTS trg_review_queue_dirty ON experience_border_leaves;
CREATE TRIGGER trg_review_queue_dirty AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON experience_border_leaves
    FOR EACH STATEMENT EXECUTE FUNCTION review_queue_marks_dirty();
DROP TRIGGER IF EXISTS trg_review_queue_dirty ON experience_component_item_proposals;
CREATE TRIGGER trg_review_queue_dirty AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON experience_component_item_proposals
    FOR EACH STATEMENT EXECUTE FUNCTION review_queue_marks_dirty();
DROP TRIGGER IF EXISTS trg_review_queue_dirty ON experience_conflict_decisions;
CREATE TRIGGER trg_review_queue_dirty AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON experience_conflict_decisions
    FOR EACH STATEMENT EXECUTE FUNCTION review_queue_marks_dirty();
DROP TRIGGER IF EXISTS trg_review_queue_dirty ON experience_curation_log;
CREATE TRIGGER trg_review_queue_dirty AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON experience_curation_log
    FOR EACH STATEMENT EXECUTE FUNCTION review_queue_marks_dirty();
DROP TRIGGER IF EXISTS trg_review_queue_dirty ON experience_held_decisions;
CREATE TRIGGER trg_review_queue_dirty AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON experience_held_decisions
    FOR EACH STATEMENT EXECUTE FUNCTION review_queue_marks_dirty();
DROP TRIGGER IF EXISTS trg_review_queue_dirty ON experience_kinds;
CREATE TRIGGER trg_review_queue_dirty AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON experience_kinds
    FOR EACH STATEMENT EXECUTE FUNCTION review_queue_marks_dirty();
DROP TRIGGER IF EXISTS trg_review_queue_dirty ON experience_merge_proposals;
CREATE TRIGGER trg_review_queue_dirty AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON experience_merge_proposals
    FOR EACH STATEMENT EXECUTE FUNCTION review_queue_marks_dirty();
DROP TRIGGER IF EXISTS trg_review_queue_dirty ON experience_parts;
CREATE TRIGGER trg_review_queue_dirty AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON experience_parts
    FOR EACH STATEMENT EXECUTE FUNCTION review_queue_marks_dirty();
DROP TRIGGER IF EXISTS trg_review_queue_dirty ON experience_point_hints;
CREATE TRIGGER trg_review_queue_dirty AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON experience_point_hints
    FOR EACH STATEMENT EXECUTE FUNCTION review_queue_marks_dirty();
DROP TRIGGER IF EXISTS trg_review_queue_dirty ON experience_regions;
CREATE TRIGGER trg_review_queue_dirty AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON experience_regions
    FOR EACH STATEMENT EXECUTE FUNCTION review_queue_marks_dirty();
DROP TRIGGER IF EXISTS trg_review_queue_dirty ON experience_series_proposals;
CREATE TRIGGER trg_review_queue_dirty AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON experience_series_proposals
    FOR EACH STATEMENT EXECUTE FUNCTION review_queue_marks_dirty();
DROP TRIGGER IF EXISTS trg_review_queue_dirty ON experience_sync_change_fields;
CREATE TRIGGER trg_review_queue_dirty AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON experience_sync_change_fields
    FOR EACH STATEMENT EXECUTE FUNCTION review_queue_marks_dirty();
DROP TRIGGER IF EXISTS trg_review_queue_dirty ON experience_sync_changes;
CREATE TRIGGER trg_review_queue_dirty AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON experience_sync_changes
    FOR EACH STATEMENT EXECUTE FUNCTION review_queue_marks_dirty();
DROP TRIGGER IF EXISTS trg_review_queue_dirty ON experience_relations;
CREATE TRIGGER trg_review_queue_dirty AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON experience_relations
    FOR EACH STATEMENT EXECUTE FUNCTION review_queue_marks_dirty();
DROP TRIGGER IF EXISTS trg_review_queue_dirty ON experience_sync_logs;
CREATE TRIGGER trg_review_queue_dirty AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON experience_sync_logs
    FOR EACH STATEMENT EXECUTE FUNCTION review_queue_marks_dirty();
DROP TRIGGER IF EXISTS trg_review_queue_dirty ON experience_time_proposals;
CREATE TRIGGER trg_review_queue_dirty AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON experience_time_proposals
    FOR EACH STATEMENT EXECUTE FUNCTION review_queue_marks_dirty();
DROP TRIGGER IF EXISTS trg_review_queue_dirty ON experience_treasure_placements;
CREATE TRIGGER trg_review_queue_dirty AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON experience_treasure_placements
    FOR EACH STATEMENT EXECUTE FUNCTION review_queue_marks_dirty();
DROP TRIGGER IF EXISTS trg_review_queue_dirty ON experience_treasures;
CREATE TRIGGER trg_review_queue_dirty AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON experience_treasures
    FOR EACH STATEMENT EXECUTE FUNCTION review_queue_marks_dirty();
DROP TRIGGER IF EXISTS trg_review_queue_dirty ON experience_view_choices;
CREATE TRIGGER trg_review_queue_dirty AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON experience_view_choices
    FOR EACH STATEMENT EXECUTE FUNCTION review_queue_marks_dirty();
DROP TRIGGER IF EXISTS trg_review_queue_dirty ON experience_visit_questions;
CREATE TRIGGER trg_review_queue_dirty AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON experience_visit_questions
    FOR EACH STATEMENT EXECUTE FUNCTION review_queue_marks_dirty();
DROP TRIGGER IF EXISTS trg_review_queue_dirty ON experience_visit_suggestions;
CREATE TRIGGER trg_review_queue_dirty AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON experience_visit_suggestions
    FOR EACH STATEMENT EXECUTE FUNCTION review_queue_marks_dirty();
DROP TRIGGER IF EXISTS trg_review_queue_dirty ON experiences;
CREATE TRIGGER trg_review_queue_dirty AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON experiences
    FOR EACH STATEMENT EXECUTE FUNCTION review_queue_marks_dirty();
DROP TRIGGER IF EXISTS trg_review_queue_dirty ON find_site_links;
CREATE TRIGGER trg_review_queue_dirty AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON find_site_links
    FOR EACH STATEMENT EXECUTE FUNCTION review_queue_marks_dirty();
DROP TRIGGER IF EXISTS trg_review_queue_dirty ON membership_crowding;
CREATE TRIGGER trg_review_queue_dirty AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON membership_crowding
    FOR EACH STATEMENT EXECUTE FUNCTION review_queue_marks_dirty();
DROP TRIGGER IF EXISTS trg_review_queue_dirty ON place_identifiers;
CREATE TRIGGER trg_review_queue_dirty AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON place_identifiers
    FOR EACH STATEMENT EXECUTE FUNCTION review_queue_marks_dirty();
DROP TRIGGER IF EXISTS trg_review_queue_dirty ON record_period_questions;
CREATE TRIGGER trg_review_queue_dirty AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON record_period_questions
    FOR EACH STATEMENT EXECUTE FUNCTION review_queue_marks_dirty();
DROP TRIGGER IF EXISTS trg_review_queue_dirty ON region_changes;
CREATE TRIGGER trg_review_queue_dirty AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON region_changes
    FOR EACH STATEMENT EXECUTE FUNCTION review_queue_marks_dirty();
DROP TRIGGER IF EXISTS trg_review_queue_dirty ON source_records;
CREATE TRIGGER trg_review_queue_dirty AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON source_records
    FOR EACH STATEMENT EXECUTE FUNCTION review_queue_marks_dirty();
DROP TRIGGER IF EXISTS trg_review_queue_dirty ON treasures;
CREATE TRIGGER trg_review_queue_dirty AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON treasures
    FOR EACH STATEMENT EXECUTE FUNCTION review_queue_marks_dirty();
