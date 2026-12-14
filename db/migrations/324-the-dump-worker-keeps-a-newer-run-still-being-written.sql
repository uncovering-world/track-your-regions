-- 324-the-dump-worker-keeps-a-newer-run-still-being-written.sql
--
-- The admin panel's card for a copy said "Up to date" beside a copy a month
-- old (#2716): English Wikipedia publishes its tables once a month, and the
-- run of 1 December had started with its table jobs still waiting, so the
-- newest finished dump was that of 1 November. The worker now keeps, beside
-- the newest finished dump, the date of a newer run the host is still
-- writing, so the card can say so. A workbench column (ADR-0124): the
-- pipeline's own state, read by an admin screen, never by a reader.
--
-- Re-runnable: added if absent; the comments are replaced.

BEGIN;

ALTER TABLE workbench.dump_newest_on_host ADD COLUMN IF NOT EXISTS writing_date DATE;

COMMENT ON COLUMN workbench.dump_newest_on_host.writing_date IS 'The date of a run newer than the newest finished dump that the host is still writing, as the worker last learnt it (#2716): the run of 1 December with its table jobs waiting. Null where none is, or where the dump''s host says nothing of a run in progress.';

COMMIT;
