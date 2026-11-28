-- plpgsql-check.sql: runs plpgsql_check over every PL/pgSQL function and trigger of the loaded model (R14-23).
-- psql -X -f plpgsql-check.sql, in the database the model was loaded into (check_function_bodies on when it was).
-- A finding passes only when plpgsql-check-allowed.tsv (beside this file, or the file named by -v allowed_file=PATH) lists
-- it with its reason: level, function, message, reason, tab-separated, a header row first. The run ends with one line,
-- PLPGSQL_CHECK CLEAN, or PLPGSQL_CHECK FAILED with the findings no row lists and the rows no finding matches any more
-- (a list holds exactly the exceptions the model has).
-- One line per finding, tab-separated: level, function, line, message (detail and hint after it when there are any).
-- Levels are plpgsql_check's own: error, warning, warning extra, warning performance, warning other, ... .
-- fatal_errors is off so a function's first error does not hide the rest of it; other, extra and performance warnings
-- are on (extra: unused variables and parameters, a never-modified OUT parameter; performance: a function call in a
-- WHERE or a type cast that stops an index). A trigger function is checked once for each table that carries it, and a
-- finding identical across those tables is printed once.
\set ON_ERROR_STOP on
\pset format unaligned
\pset tuples_only on
\pset fieldsep '\t'
CREATE EXTENSION IF NOT EXISTS plpgsql_check;

CREATE TEMP TABLE gate_findings (
  fn text, lineno int, level text, message text, detail text, hint text
);

\if :{?allowed_file}
\else
  \set allowed_file /c/plpgsql-check-allowed.tsv
\endif
\set allowed_text `cat :allowed_file`
CREATE TEMP TABLE gate_allowed AS
SELECT split_part(l, E'\t', 1) AS level, split_part(l, E'\t', 2) AS fn, split_part(l, E'\t', 3) AS message, split_part(l, E'\t', 4) AS reason
FROM regexp_split_to_table(:'allowed_text', E'\n') WITH ORDINALITY AS t(l, n)
WHERE n > 1 AND l <> '';

DO $gate$
DECLARE
  f record;
  r record;
  n_checked int := 0;
BEGIN
  FOR f IN
    -- every PL/pgSQL function of the model: not a system or extension object; a trigger function once per carrying table
    SELECT p.oid::regprocedure AS fid, p.oid AS foid, t.tgrelid AS relid, t.tgoldtable, t.tgnewtable
    FROM pg_proc p
    JOIN pg_language l ON l.oid = p.prolang AND l.lanname = 'plpgsql'
    LEFT JOIN LATERAL (
      SELECT DISTINCT tg.tgrelid, tg.tgoldtable, tg.tgnewtable
      FROM pg_trigger tg WHERE tg.tgfoid = p.oid AND NOT tg.tgisinternal
    ) t ON true
    WHERE p.pronamespace NOT IN ('pg_catalog'::regnamespace, 'information_schema'::regnamespace)
      AND NOT EXISTS (SELECT 1 FROM pg_depend d
                      WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
    ORDER BY p.oid::regprocedure::text, t.tgrelid
  LOOP
    n_checked := n_checked + 1;
    BEGIN
      FOR r IN
        SELECT * FROM plpgsql_check_function_tb(
          funcoid => f.fid, relid => COALESCE(f.relid, 0),
          fatal_errors => false, other_warnings => true, performance_warnings => true, extra_warnings => true,
          oldtable => f.tgoldtable, newtable => f.tgnewtable)
      LOOP
        INSERT INTO gate_findings VALUES (f.fid::text, r.lineno, r.level, r.message, r.detail, r.hint);
      END LOOP;
    EXCEPTION WHEN others THEN
      INSERT INTO gate_findings VALUES (f.fid::text, NULL, 'error', 'plpgsql_check itself failed: ' || SQLERRM, NULL, NULL);
    END;
  END LOOP;
  RAISE NOTICE 'plpgsql_check: % function(s) and trigger attachment(s) checked', n_checked;
END
$gate$;

SELECT DISTINCT level, fn, COALESCE(lineno::text, ''),
       replace(message, E'\n', ' ') || COALESCE(' | ' || replace(detail, E'\n', ' '), '') || COALESCE(' | hint: ' || replace(hint, E'\n', ' '), '')
FROM gate_findings
ORDER BY 1, 2, 3, 4;

\echo == summary by level
SELECT level, count(DISTINCT (fn, lineno, message)) AS findings, count(DISTINCT fn) AS functions FROM gate_findings GROUP BY level ORDER BY level;
\echo == summary by kind
SELECT CASE WHEN level = 'error' AND message ~ '^relation ".*" does not exist' THEN 'error: relation missing (a temp table made by another function or by EXECUTE)'
            WHEN level = 'error' AND message ~ '^record ".*" has no field' THEN 'error: record has no field (a trigger function shared by tables of different columns)'
            WHEN level = 'error' AND message ~ 'is not assigned yet' THEN 'error: record not assigned yet'
            WHEN level = 'error' THEN 'error: other'
            WHEN message ~* '^(unused|never read) ' THEN 'unused variable or parameter'
            WHEN level ~* 'performance' THEN 'performance'
            ELSE 'other: ' || level END AS kind,
       count(DISTINCT (fn, lineno, message)) AS findings, count(DISTINCT fn) AS functions
FROM gate_findings GROUP BY 1 ORDER BY 1;

\echo == listed findings (plpgsql-check-allowed.tsv)
SELECT DISTINCT a.level, a.fn, a.message, 'reason: ' || a.reason
FROM gate_allowed a JOIN gate_findings f ON (f.level, f.fn, f.message) = (a.level, a.fn, a.message)
ORDER BY 1, 2, 3;
\echo == unlisted findings
SELECT DISTINCT 'unlisted', f.level, f.fn, COALESCE(f.lineno::text, ''), f.message
FROM gate_findings f
WHERE NOT EXISTS (SELECT 1 FROM gate_allowed a WHERE (a.level, a.fn, a.message) = (f.level, f.fn, f.message))
ORDER BY 2, 3, 4, 5;
\echo == listed rows no finding matches any more
SELECT 'stale', a.level, a.fn, a.message FROM gate_allowed a
WHERE NOT EXISTS (SELECT 1 FROM gate_findings f WHERE (a.level, a.fn, a.message) = (f.level, f.fn, f.message))
ORDER BY 2, 3, 4;
SELECT CASE WHEN (SELECT count(*) FROM gate_findings f
                  WHERE NOT EXISTS (SELECT 1 FROM gate_allowed a WHERE (a.level, a.fn, a.message) = (f.level, f.fn, f.message))) = 0
             AND (SELECT count(*) FROM gate_allowed a
                  WHERE NOT EXISTS (SELECT 1 FROM gate_findings f WHERE (a.level, a.fn, a.message) = (f.level, f.fn, f.message))) = 0
            THEN 'PLPGSQL_CHECK CLEAN'
            ELSE 'PLPGSQL_CHECK FAILED' END;
