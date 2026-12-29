-- 377-a-run-keeps-what-it-asked-and-paid.sql
--
-- A sync run's row keeps how many requests it sent to each outside service and what its paid
-- questions cost, by model (#3439). Until now the first stood only in the backend's log, which goes
-- with its container. Runs from before keep NULL: neither can be told afterwards.
--
-- Re-runnable: the columns are added once, and the comments are replaced.

BEGIN;

ALTER TABLE experience_sync_logs ADD COLUMN IF NOT EXISTS live_requests JSONB;
ALTER TABLE experience_sync_logs ADD COLUMN IF NOT EXISTS paid_questions JSONB;
COMMENT ON COLUMN experience_sync_logs.live_requests IS 'How many requests the run sent to outside services (ADR-0303): {"total": 21, "share": 50, "stopped": false, "byHost": {"commons.wikimedia.org": 21}}. share is the most questions it might ask Wikipedia, Commons and Wikidata''s items, and stopped says it asked them all and left some unasked. Without the steps after the run. NULL on a run from before migration 377, and on one a restart stopped.';
COMMENT ON COLUMN experience_sync_logs.paid_questions IS 'What the run''s paid questions cost, by model: {"jev-1.16.0": {"calls": 12, "usd": 0.0004}}, in US dollars, Jev''s among them. On the last run of a pass, with what the steps after the pass asked. {} where nothing was asked; NULL on a run from before migration 377, and on one a restart stopped.';

COMMIT;
