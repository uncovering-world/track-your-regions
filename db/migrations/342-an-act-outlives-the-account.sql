-- 342-an-act-outlives-the-account.sql
--
-- An account can be deleted, and what its curator did stays (#1176, ADR-0225): the ten columns that
-- referenced users with no ON DELETE are set null with the account, so three of them may be null.
-- They are declared inside CREATE TABLEs, which a database that holds the tables never runs again.
-- db/init/ declares the same; the domain files, re-applied after this file, loosen the curation log's
-- check on its curator, which a new act still names, and read a pinned shape by when it was pinned.
--
-- Re-runnable: each key is replaced, and a column already nullable stays so.
--
-- It locks ten tables until it commits and rewrites none, so it gives up rather than wait behind a
-- run that holds one of them.

BEGIN;

SET LOCAL lock_timeout = '10s';

ALTER TABLE curator_assignments ALTER COLUMN assigned_by DROP NOT NULL;
ALTER TABLE experience_rejections ALTER COLUMN rejected_by DROP NOT NULL;
ALTER TABLE data_assertion_acceptances ALTER COLUMN accepted_by DROP NOT NULL;

ALTER TABLE experiences DROP CONSTRAINT IF EXISTS experiences_created_by_fkey,
    ADD CONSTRAINT experiences_created_by_fkey FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE experience_sync_logs DROP CONSTRAINT IF EXISTS experience_sync_logs_triggered_by_fkey,
    ADD CONSTRAINT experience_sync_logs_triggered_by_fkey FOREIGN KEY (triggered_by) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE curator_assignments DROP CONSTRAINT IF EXISTS curator_assignments_assigned_by_fkey,
    ADD CONSTRAINT curator_assignments_assigned_by_fkey FOREIGN KEY (assigned_by) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE experience_curation_log DROP CONSTRAINT IF EXISTS experience_curation_log_curator_id_fkey,
    ADD CONSTRAINT experience_curation_log_curator_id_fkey FOREIGN KEY (curator_id) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE experience_merges DROP CONSTRAINT IF EXISTS experience_merges_merged_by_fkey,
    ADD CONSTRAINT experience_merges_merged_by_fkey FOREIGN KEY (merged_by) REFERENCES users(id) ON DELETE SET NULL,
    DROP CONSTRAINT IF EXISTS experience_merges_undone_by_fkey,
    ADD CONSTRAINT experience_merges_undone_by_fkey FOREIGN KEY (undone_by) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE place_identifier_verdicts DROP CONSTRAINT IF EXISTS place_identifier_verdicts_curator_id_fkey,
    ADD CONSTRAINT place_identifier_verdicts_curator_id_fkey FOREIGN KEY (curator_id) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE experience_rejections DROP CONSTRAINT IF EXISTS experience_rejections_rejected_by_fkey,
    ADD CONSTRAINT experience_rejections_rejected_by_fkey FOREIGN KEY (rejected_by) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE data_assertion_acceptances DROP CONSTRAINT IF EXISTS data_assertion_acceptances_accepted_by_fkey,
    ADD CONSTRAINT data_assertion_acceptances_accepted_by_fkey FOREIGN KEY (accepted_by) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE experience_regions DROP CONSTRAINT IF EXISTS experience_regions_assigned_by_fkey,
    ADD CONSTRAINT experience_regions_assigned_by_fkey FOREIGN KEY (assigned_by) REFERENCES users(id) ON DELETE SET NULL;

COMMIT;
