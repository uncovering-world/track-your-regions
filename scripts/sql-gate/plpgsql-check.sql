-- plpgsql-check.sql: plpgsql_check over the PL/pgSQL functions the domain files create (#2654), in the
-- database they were loaded into with check_function_bodies on. scripts/sql-db-check.mjs runs it as
--   psql -X -v 'fns=["\"SCHEMA\".\"NAME\"(\"TYPE\", ...)", ...]' -f plpgsql-check.sql
-- and fns names the functions of the domain files by signature, so a legacy function of 01-schema.sql,
-- which the gates leave out, is never read, not even an overload of a domain function's name; a
-- signature no function answers is a finding. One line per finding, tab-separated: level, function, line,
-- message (with its detail and hint), then one verdict line: PLPGSQL_CHECK CLEAN or PLPGSQL_CHECK
-- FAILED. Every finding fails: no domain file has met an exception yet, and the slice that does
-- ports a list of them, each with its reason, as the target model's snapshot holds one
-- (docs/research/2026-11-28-catalogue-target-model/run/sql-gate/plpgsql-check-allowed.tsv).
-- fatal_errors is off, so a function's first error does not hide the rest, and all_warnings is on:
-- the other, extra, performance, security and compatibility warnings (extra: an unused variable or
-- parameter, an OUT parameter never set; performance: a cast that stops an index; security: text
-- spliced into an EXECUTE unsanitised). An option written in a function's own comment
-- (@plpgsql_check_options) is ignored: an exception comes with a ported list, never from the body. A trigger function is checked once
-- for each table that carries it, with that table's transition tables.
\set ON_ERROR_STOP on
\pset format unaligned
\pset tuples_only on
\pset fieldsep '\t'
CREATE EXTENSION IF NOT EXISTS plpgsql_check;

-- A parameter declared as table.column%TYPE comes as %TYPE("table" "column"): the column's type is
-- put in its place before the signature is resolved. A column that is not there, or a signature
-- to_regprocedure cannot read, resolves to no function, which is a finding.
CREATE FUNCTION pg_temp.resolved(sig text) RETURNS regprocedure LANGUAGE plpgsql AS $fn$
DECLARE
  m text[];
  t text;
BEGIN
  LOOP
    m := regexp_match(sig, '%TYPE\(([^()]*) ("(?:[^"]|"")*")\)');
    EXIT WHEN m IS NULL;
    SELECT format_type(a.atttypid, a.atttypmod) INTO t FROM pg_attribute a
     WHERE a.attrelid = to_regclass(m[1]) AND a.attnum > 0 AND NOT a.attisdropped
       AND a.attname = replace(substr(m[2], 2, length(m[2]) - 2), '""', '"');
    IF t IS NULL THEN RETURN NULL; END IF;
    sig := replace(sig, '%TYPE(' || m[1] || ' ' || m[2] || ')', t);
  END LOOP;
  RETURN to_regprocedure(sig);
EXCEPTION WHEN others THEN
  RETURN NULL;
END
$fn$;

CREATE TEMP TABLE gate_fns AS
  SELECT s AS sig, pg_temp.resolved(s) AS fid FROM json_array_elements_text(:'fns'::json) s;
CREATE TEMP TABLE gate_findings (fn text, lineno int, level text, message text, detail text, hint text);
INSERT INTO gate_findings
  SELECT sig, NULL, 'error', 'the domain files create no function of this signature', NULL, NULL FROM gate_fns WHERE fid IS NULL;

DO $gate$
DECLARE
  f record;
  r record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS fid, t.tgrelid AS relid, t.tgoldtable, t.tgnewtable
      FROM pg_proc p
      JOIN pg_language l ON l.oid = p.prolang AND l.lanname = 'plpgsql'
      JOIN gate_fns g ON g.fid = p.oid
      LEFT JOIN LATERAL (
        SELECT DISTINCT tg.tgrelid, tg.tgoldtable, tg.tgnewtable
          FROM pg_trigger tg WHERE tg.tgfoid = p.oid AND NOT tg.tgisinternal
      ) t ON true
     WHERE NOT EXISTS (SELECT 1 FROM pg_depend d
                        WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
     ORDER BY p.oid::regprocedure::text, t.tgrelid
  LOOP
    BEGIN
      FOR r IN
        SELECT * FROM plpgsql_check_function_tb(
          funcoid => f.fid, relid => COALESCE(f.relid, 0),
          fatal_errors => false, all_warnings => true, use_incomment_options => false,
          oldtable => f.tgoldtable, newtable => f.tgnewtable)
      LOOP
        INSERT INTO gate_findings VALUES (f.fid::text, r.lineno, r.level, r.message, r.detail, r.hint);
      END LOOP;
    EXCEPTION WHEN others THEN
      INSERT INTO gate_findings VALUES (f.fid::text, NULL, 'error', 'plpgsql_check itself failed: ' || SQLERRM, NULL, NULL);
    END;
  END LOOP;
END
$gate$;

SELECT DISTINCT level, fn, COALESCE(lineno::text, ''),
       replace(message, E'\n', ' ') || COALESCE(' | ' || replace(detail, E'\n', ' '), '')
         || COALESCE(' | hint: ' || replace(hint, E'\n', ' '), '')
  FROM gate_findings
 ORDER BY 1, 2, 3, 4;
SELECT CASE WHEN EXISTS (SELECT 1 FROM gate_findings) THEN 'PLPGSQL_CHECK FAILED' ELSE 'PLPGSQL_CHECK CLEAN' END;
