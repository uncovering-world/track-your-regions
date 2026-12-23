-- 353-photograph-answers-kept.sql
--
-- What Commons answered about a place's photographs is kept for two years instead of a week
-- (#3439, ADR-0303): a run asks Commons fifty times at most, and Places of worship alone needs about
-- 750 answers. This gives the answers already read the same two years, counted from the day each was
-- read, so the next run does not ask for them again. A lifetime an admin set by hand stays.
--
-- Re-runnable: the day an answer was read does not move.

BEGIN;

-- The lock an admin's save of a lifetime takes (setCacheTtl), in a statement of its own: the update
-- below then sees a lifetime saved while this waited.
SELECT pg_advisory_xact_lock(kept.source_id, hashtext('photos'))
  FROM (SELECT DISTINCT source_id FROM workbench.wikidata_query_cache WHERE kind = 'photos') kept;

UPDATE workbench.wikidata_query_cache answer
   SET expires_at = answer.fetched_at + INTERVAL '730 days'
 WHERE answer.kind = 'photos'
   AND NOT EXISTS (SELECT 1 FROM workbench.wikidata_cache_policy policy
                    WHERE policy.source_id = answer.source_id AND policy.kind = answer.kind);

COMMIT;
