-- 351-one-overlap-rule.sql
--
-- One rule holds the periods of a list apart (#3352, ADR-0283 decision 2). A database that holds data
-- takes from here what the schema files cannot change in place:
--
--   - the outer days (from_first, until_last) of the Danger List's stays, of an event's relations and
--     of the regions are generated, as every other period's are. A column becomes generated only by
--     being dropped and added, so the CHECK that reads it goes and comes back with it. Nothing is
--     lost: period_ok() held each to the day its date gives.
--   - relation_periods_no_overlap() and its trigger go: periods_hold_apart() holds every table
--     (db/init/, re-applied after this file).
--
-- Adding the columns rewrites the regions table under its lock: 3 min 23 s and 3 GB of disk for the
-- 3,831 regions of the development catalogue, on a copy of it (2026-12-23). No map answers meanwhile.
--
-- Re-runnable: a table whose days are generated already is left as it is.

BEGIN;

DO $$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT c.table_name AS name, held.conname AS checked, pg_get_constraintdef(held.oid) AS rule
      FROM information_schema.columns c
      JOIN pg_constraint held ON held.conrelid = format('public.%I', c.table_name)::regclass
       AND held.conname IN ('regions_period', 'record_danger_periods_period', 'experience_relation_periods_ok')
     WHERE c.table_schema = 'public' AND c.column_name = 'from_first' AND c.is_generated = 'NEVER'
       AND c.table_name IN ('regions', 'record_danger_periods', 'experience_relation_periods')
  LOOP
    EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I, DROP COLUMN from_first, DROP COLUMN until_last', t.name, t.checked);
    EXECUTE format('ALTER TABLE public.%I
      ADD COLUMN from_first integer GENERATED ALWAYS AS (public.date_first(from_year, from_month, from_day, from_span)) STORED,
      ADD COLUMN until_last integer GENERATED ALWAYS AS (public.date_last(until_year, until_month, until_day, until_span)) STORED,
      ADD CONSTRAINT %I %s', t.name, t.checked, t.rule);
  END LOOP;
END;
$$;

DROP TRIGGER IF EXISTS trg_relation_periods_no_overlap ON experience_relation_periods;
DROP FUNCTION IF EXISTS relation_periods_no_overlap();

COMMIT;
