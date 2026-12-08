-- 302-a-world-view-says-it-adapts-its-source.sql
--
-- A world view taken from a source under a share-alike licence says whose work it is, under which
-- licence, and that it adapts it (#2086, ADR-0248): a Wikivoyage hierarchy an admin regrouped,
-- renamed or redrew, its ground assembled from administrative divisions, is "adapted from Wikivoyage
-- contributors" and offered under CC BY-SA 4.0. The credit and the licence came with the model's
-- world_views columns; this adds whether the view adapts them. Only a credited view is an
-- adaptation. The import writes all three on the views it creates, and nothing is backfilled.

BEGIN;

ALTER TABLE world_views ADD COLUMN IF NOT EXISTS source_adapted boolean NOT NULL DEFAULT false;
ALTER TABLE world_views DROP CONSTRAINT IF EXISTS world_views_adapted_credited;
ALTER TABLE world_views ADD CONSTRAINT world_views_adapted_credited
    CHECK (NOT source_adapted OR source_credit IS NOT NULL);

COMMIT;
