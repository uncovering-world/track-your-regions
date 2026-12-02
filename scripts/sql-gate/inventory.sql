-- inventory.sql: what a database holds, one line per object, for the dump check of
-- scripts/sql-db-check.mjs (#2652). A database dumped with pg_dump and restored with pg_restore into an
-- empty one must list the same lines as the database it was dumped from: an object the restore could
-- not create again (a trigger whose condition finds no operator under the archive's empty
-- search_path), or a table whose rows its constraints refused on the way in, is a line one side lacks.
-- The whole database is listed, 01-schema.sql's objects and the database's own settings included,
-- since a clone of the development database restores all of them. Run as  psql -X -f inventory.sql  in the database to list.
\set ON_ERROR_STOP on
\pset format unaligned
\pset tuples_only on

-- Every name with its schema, whatever search_path the database sets for its sessions.
SELECT set_config('search_path', '', false) \g /dev/null

CREATE TEMP TABLE inventory_schemas AS
  SELECT oid FROM pg_namespace WHERE nspname NOT LIKE 'pg\_%' AND nspname <> 'information_schema';

SELECT line FROM (
  SELECT 'schema ' || n.nspname AS line FROM pg_namespace n WHERE n.oid IN (SELECT oid FROM inventory_schemas)
  UNION ALL
  SELECT 'extension ' || e.extname FROM pg_extension e
  UNION ALL
  -- What the database sets for every session, the search_path that finds the workbench among it.
  SELECT 'setting ' || s FROM pg_db_role_setting r CROSS JOIN LATERAL unnest(r.setconfig) s
   WHERE r.setdatabase = (SELECT oid FROM pg_database WHERE datname = current_database()) AND r.setrole = 0
  UNION ALL
  SELECT CASE c.relkind WHEN 'r' THEN 'table ' WHEN 'p' THEN 'partitioned table ' WHEN 'v' THEN 'view '
              WHEN 'm' THEN 'materialized view ' WHEN 'S' THEN 'sequence ' WHEN 'f' THEN 'foreign table '
              ELSE 'index ' END || c.oid::regclass::text
    FROM pg_class c
   WHERE c.relnamespace IN (SELECT oid FROM inventory_schemas) AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'i', 'I', 'f')
  UNION ALL
  -- A table's constraint by its table, a domain's by its domain.
  SELECT 'constraint ' || CASE WHEN k.conrelid <> 0 THEN k.conrelid::regclass::text ELSE k.contypid::regtype::text END
         || ' ' || k.conname
    FROM pg_constraint k
   WHERE k.connamespace IN (SELECT oid FROM inventory_schemas)
  UNION ALL
  SELECT 'trigger ' || t.tgrelid::regclass::text || ' ' || t.tgname FROM pg_trigger t WHERE NOT t.tgisinternal
  UNION ALL
  SELECT 'function ' || p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace IN (SELECT oid FROM inventory_schemas)
  UNION ALL
  -- Domains, enums, ranges and composite types, a standalone composite (CREATE TYPE ... AS) among
  -- them; a table's own row type comes with its table.
  SELECT 'type ' || t.oid::regtype::text FROM pg_type t
   WHERE t.typnamespace IN (SELECT oid FROM inventory_schemas) AND t.typtype IN ('d', 'e', 'c', 'r')
     AND (t.typrelid = 0 OR EXISTS (SELECT 1 FROM pg_class r WHERE r.oid = t.typrelid AND r.relkind = 'c'))
  UNION ALL
  -- The rows of every table: a row a constraint refused while the restore copied it in is missing here.
  SELECT 'rows ' || c.oid::regclass::text || ': '
         || (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM ONLY %s', c.oid::regclass), false, true, '')))[1]::text
    FROM pg_class c WHERE c.relnamespace IN (SELECT oid FROM inventory_schemas) AND c.relkind = 'r'
) x
ORDER BY line;
