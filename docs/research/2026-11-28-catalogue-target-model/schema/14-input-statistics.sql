-- model.sql § 14, the statistics of the catalogue's inputs: they follow the statements that write them.

-- The model's one rule for statistics: they follow the write that outgrows them, so nothing is planned on statistics
-- that read a table smaller than it is, no writer has to remember an ANALYZE, and no run waits on another's commit for
-- them. A statement that writes a catalogue input whose statistics read it as empty (a database-wide ANALYZE or
-- vacuumdb before a first import, a vacuum after a rolled-back one) clears them first, leaving the table as never
-- analysed, which the planner takes at its live size and ten pages at least: the version gate's lookups, planned on the
-- statement's first rows, then probe by index rather than scan the table for every row a bulk write adds. The statement
-- that leaves the table over twice the pages its statistics read (ten at least) reads them again, sampling its own rows,
-- and the plans kept on the old ones are dropped with them: the batch's later statements and its commit's settle plan on
-- what it wrote. Clearing and reading both take the table's maintenance lock first, without waiting, held to the commit;
-- a run whose statement finds it held by another run's batch leaves the statistics to that batch and goes on, silently
-- (the planner scales what they read to the table's live pages meanwhile), so two runs writing at once never wait on
-- each other, never deadlock over two tables and never warn. A derivation that fills shared tables in bulk (a
-- release's load, a whole view's ground) is not a run: it reads them with a plain ANALYZE before it plans on them, since
-- its plans need the statistics of the rows it wrote, and so waits for another derivation's maintenance lock to that
-- one's commit; derivations are an admin's jobs, taken one at a time. Settle's work tables are temporary, each its own
-- session's. Runs as tyr_settle, which may maintain the catalogue's inputs (§ 17).
CREATE OR REPLACE FUNCTION follow_statistics() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  c pg_class;
BEGIN
  SELECT * INTO c FROM pg_class WHERE oid = TG_RELID;
  IF (CASE WHEN TG_WHEN = 'AFTER'
           THEN pg_relation_size(TG_RELID) / current_setting('block_size')::int > greatest(2 * c.relpages, 10)
           ELSE c.reltuples = 0 END) THEN
    BEGIN
      EXECUTE format('LOCK TABLE %I.%I IN SHARE UPDATE EXCLUSIVE MODE NOWAIT', TG_TABLE_SCHEMA, TG_TABLE_NAME);
      IF TG_WHEN = 'AFTER' THEN
        EXECUTE format('ANALYZE %I.%I', TG_TABLE_SCHEMA, TG_TABLE_NAME);
      ELSE
        PERFORM pg_clear_relation_stats(TG_TABLE_SCHEMA, TG_TABLE_NAME);
      END IF;
    EXCEPTION WHEN lock_not_available THEN
      NULL;
    END;
  END IF;
  RETURN NULL;
END $$;

-- the catalogue's inputs' statistics follow the statements that write them (follow_statistics()): cleared before a
-- statement writes a table they read as empty, read again after one that outgrew them
DROP TRIGGER IF EXISTS places_statistics ON places;
CREATE TRIGGER places_statistics
  BEFORE INSERT ON places
  FOR EACH STATEMENT EXECUTE FUNCTION follow_statistics();

DROP TRIGGER IF EXISTS places_statistics_read ON places;
CREATE TRIGGER places_statistics_read
  AFTER INSERT ON places
  FOR EACH STATEMENT EXECUTE FUNCTION follow_statistics();

DROP TRIGGER IF EXISTS identifiers_statistics ON identifiers;
CREATE TRIGGER identifiers_statistics
  BEFORE INSERT ON identifiers
  FOR EACH STATEMENT EXECUTE FUNCTION follow_statistics();

DROP TRIGGER IF EXISTS identifiers_statistics_read ON identifiers;
CREATE TRIGGER identifiers_statistics_read
  AFTER INSERT ON identifiers
  FOR EACH STATEMENT EXECUTE FUNCTION follow_statistics();

DROP TRIGGER IF EXISTS records_statistics ON records;
CREATE TRIGGER records_statistics
  BEFORE INSERT ON records
  FOR EACH STATEMENT EXECUTE FUNCTION follow_statistics();

DROP TRIGGER IF EXISTS records_statistics_read ON records;
CREATE TRIGGER records_statistics_read
  AFTER INSERT ON records
  FOR EACH STATEMENT EXECUTE FUNCTION follow_statistics();

DROP TRIGGER IF EXISTS claims_statistics ON claims;
CREATE TRIGGER claims_statistics
  BEFORE INSERT ON claims
  FOR EACH STATEMENT EXECUTE FUNCTION follow_statistics();

DROP TRIGGER IF EXISTS claims_statistics_read ON claims;
CREATE TRIGGER claims_statistics_read
  AFTER INSERT ON claims
  FOR EACH STATEMENT EXECUTE FUNCTION follow_statistics();

DROP TRIGGER IF EXISTS claim_versions_statistics ON claim_versions;
CREATE TRIGGER claim_versions_statistics
  BEFORE INSERT ON claim_versions
  FOR EACH STATEMENT EXECUTE FUNCTION follow_statistics();

DROP TRIGGER IF EXISTS claim_versions_statistics_read ON claim_versions;
CREATE TRIGGER claim_versions_statistics_read
  AFTER INSERT ON claim_versions
  FOR EACH STATEMENT EXECUTE FUNCTION follow_statistics();
