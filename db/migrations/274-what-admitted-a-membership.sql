-- 274-what-admitted-a-membership.sql
--
-- What admitted a membership moves to the admission domain file (#2650, ADR-0225, ADR-0227):
-- db/init/03-admission.sql, re-applied after this file, creates record_rule_reads,
-- experience_sync_pools and experience_sync_bars empty, for the runs to fill
-- (docs/tech/model-transition.md rule 3), and declares source_records.tier and
-- experience_sync_logs.mode. This file drops what they replace:
--
-- * record_rule_reads and experience_sync_bars as migrations 265 and 266 made them (the
--   bars were a copy of world_bars that no run ever wrote again), and the trigger function
--   that checked the classes, which a CHECK states now;
-- * a membership's rule reads and its tier among its facts (wikidataClasses,
--   wikipediaCategories, archaeologyNature, artworkCount, totalArtworkSitelinks,
--   wikidataArtwork, tier), its admitted_for and the unused admitted_for_item and
--   admitted_for_label beside it, and the must-see badge no place showed (is_iconic and its
--   index, ADR-0225 decision 12);
-- * a run's world_bars and is_dry_run, and a source's copy of its last run
--   (last_sync_at, last_sync_status, last_sync_error), which the log holds.
--
-- Two facts the database holds are restated in their typed shape before their old shape goes,
-- as a structural backfill, not a copy of one area into another:
--
-- * a run's mode, from is_dry_run: 581 preview runs on the development catalogue stay
--   previews, so none of them becomes a source's last run;
-- * a membership's tier, from its facts: surroundings where the tier fact says so, world on
--   every other membership of a tiered kind (the sources 3 to 9, Public art to Squares &
--   streets), whose world-tier rows carried no tier fact. Without it the next run of each kind
--   would read no row as held in its world tier, judge every one by the entering bar alone,
--   and refuse for good the places the stay line keeps.
--
-- first_asked_runs() and stamp_first_asked() of 01-schema.sql read the run's mode in place of
-- is_dry_run, and are created again here for a database that holds the old bodies.

BEGIN;

ALTER TABLE experience_sync_logs ADD COLUMN IF NOT EXISTS mode varchar(8) NOT NULL DEFAULT 'live';
UPDATE experience_sync_logs SET mode = 'preview' WHERE is_dry_run;

ALTER TABLE source_records ADD COLUMN IF NOT EXISTS tier varchar(12);
ALTER TABLE source_records DROP CONSTRAINT IF EXISTS source_records_tier_check;
UPDATE source_records
   SET tier = CASE WHEN facts->>'tier' = 'surroundings' THEN 'surroundings' ELSE 'world' END
 WHERE source_id BETWEEN 3 AND 9 AND kind_id IS NOT NULL;
UPDATE source_records SET tier = NULL
 WHERE tier IS NOT NULL AND NOT (source_id BETWEEN 3 AND 9 AND kind_id IS NOT NULL);

UPDATE source_records
   SET facts = facts - '{tier,wikidataClasses,wikipediaCategories,archaeologyNature,artworkCount,totalArtworkSitelinks,wikidataArtwork}'::text[]
 WHERE facts ?| '{tier,wikidataClasses,wikipediaCategories,archaeologyNature,artworkCount,totalArtworkSitelinks,wikidataArtwork}'::text[];

-- Class (b): the run each proposal of a place was first asked in, which stamp_first_asked()
-- keeps on a changeset row: a value a preview proposed is no run's question.
CREATE OR REPLACE FUNCTION first_asked_runs(
  place integer, source integer, run integer, changed_fields jsonb, contents jsonb, flag text
) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
  prev_run integer;
  prev_values jsonb := '{}'::jsonb;
  prev_firsts jsonb := '{}'::jsonb;
  firsts jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM proposal_entries(changed_fields, contents, flag)) THEN
    RETURN NULL;
  END IF;
  IF place IS NOT NULL AND source IS NOT NULL THEN
    SELECT p.sync_log_id INTO prev_run
      FROM experience_sync_changes p
      JOIN experience_sync_logs pl ON pl.id = p.sync_log_id
     WHERE p.experience_id = place AND pl.source_id = source AND pl.mode = 'live'
       AND p.sync_log_id < run
     ORDER BY p.sync_log_id DESC
     LIMIT 1;
  END IF;
  IF prev_run IS NOT NULL THEN
    SELECT COALESCE(jsonb_object_agg(e.key, e.value), '{}'::jsonb) INTO prev_values
      FROM experience_sync_changes p, proposal_entries(p.changed_fields, p.contents, flag) e
     WHERE p.experience_id = place AND p.sync_log_id = prev_run;
    SELECT COALESCE(jsonb_object_agg(x.key, x.value), '{}'::jsonb) INTO prev_firsts
      FROM experience_sync_changes p, jsonb_each(COALESCE(p.first_asked->flag, '{}'::jsonb)) x
     WHERE p.experience_id = place AND p.sync_log_id = prev_run;
  END IF;
  SELECT jsonb_object_agg(e.key, CASE WHEN prev_values->e.key = e.value
                                      THEN COALESCE(prev_firsts->e.key, to_jsonb(prev_run))
                                      ELSE to_jsonb(run) END)
    INTO firsts
    FROM proposal_entries(changed_fields, contents, flag) e;
  RETURN firsts;
END $$;

-- Class (b): a changeset row's first-asked runs follow its proposals on every insert; a
-- preview's row asks nothing of an earlier run.
CREATE OR REPLACE FUNCTION stamp_first_asked() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  source integer;
  run_mode varchar;
  held jsonb;
  claimed jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM proposal_entries(NEW.changed_fields, NEW.contents, 'held'))
     AND NOT EXISTS (SELECT 1 FROM proposal_entries(NEW.changed_fields, NEW.contents, 'curatedConflict')) THEN
    RETURN NEW;
  END IF;
  SELECT l.source_id, l.mode INTO source, run_mode FROM experience_sync_logs l WHERE l.id = NEW.sync_log_id;
  IF run_mode = 'preview' THEN source := NULL; END IF;
  held := first_asked_runs(NEW.experience_id, source, NEW.sync_log_id, NEW.changed_fields, NEW.contents, 'held');
  claimed := first_asked_runs(NEW.experience_id, source, NEW.sync_log_id, NEW.changed_fields, NEW.contents, 'curatedConflict');
  NEW.first_asked := NULLIF(jsonb_strip_nulls(jsonb_build_object('held', held, 'curatedConflict', claimed)), '{}'::jsonb);
  NEW.held_first_sync_log_id := (SELECT max(v::int) FROM jsonb_each_text(held) AS x(k, v));
  NEW.conflict_first_sync_log_id := (SELECT max(v::int) FROM jsonb_each_text(claimed) AS x(k, v));
  RETURN NEW;
END $$;

ALTER TABLE experience_sync_logs DROP COLUMN IF EXISTS is_dry_run, DROP COLUMN IF EXISTS world_bars;
ALTER TABLE experience_sources
  DROP COLUMN IF EXISTS last_sync_at, DROP COLUMN IF EXISTS last_sync_status, DROP COLUMN IF EXISTS last_sync_error;

DROP INDEX IF EXISTS idx_source_records_iconic;
ALTER TABLE source_records
  DROP COLUMN IF EXISTS is_iconic, DROP COLUMN IF EXISTS admitted_for,
  DROP COLUMN IF EXISTS admitted_for_item, DROP COLUMN IF EXISTS admitted_for_label;

DROP TABLE IF EXISTS experience_sync_bars;
DROP TABLE IF EXISTS record_rule_reads;
DROP FUNCTION IF EXISTS rule_reads_items();

COMMIT;
