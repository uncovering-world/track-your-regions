-- restore-check.sql: what a dump and a restore need of the schema (#2654). pg_restore loads the
-- rows and builds the indexes with an empty search_path, so whatever a constraint, an index, a default,
-- a generated column or a trigger's condition evaluates must find its objects without one.
-- scripts/sql-db-check.mjs runs it as
--   psql -X -v 'tables=["SCHEMA"."NAME", ...]' -v 'types=["SCHEMA"."NAME", ...]' -f restore-check.sql
-- in the database the files were loaded into; tables and types name what they create, 01-schema.sql
-- included, since a restore loads its rows too. The dump the gate restores holds the few rows the files
-- write, so a CHECK or a generated column of an empty table is asked here alone. What those objects reach is
-- followed into every schema of the database's own (public, workbench). One line per finding, then one
-- verdict line: RESTORE_CHECK CLEAN or RESTORE_CHECK FAILED.
\set ON_ERROR_STOP on
\pset format unaligned
\pset tuples_only on

CREATE TEMP TABLE gate_tables AS
  SELECT to_regclass(s)::oid AS oid FROM json_array_elements_text(:'tables'::json) s WHERE to_regclass(s) IS NOT NULL;
CREATE TEMP TABLE gate_types AS
  SELECT to_regtype(s)::oid AS oid FROM json_array_elements_text(:'types'::json) s WHERE to_regtype(s) IS NOT NULL;
-- A body with its strings and comments blanked to spaces, read the way PostgreSQL's lexer reads them:
-- a string with its doubled quotes, an E'' string with its backslash escapes, a dollar-quoted one, a
-- line comment and a block comment with the ones nested in it; a quoted identifier is kept.
CREATE FUNCTION pg_temp.code_of(src text) RETURNS text LANGUAGE plpgsql IMMUTABLE AS $fn$
DECLARE
  out text := '';
  n int := length(src);
  i int := 1;     -- where the scan is
  done int := 1;  -- where the code not yet copied to out starts
  j int;
  depth int;
  tag text;
  c text;
  escapes boolean;
BEGIN
  -- The scan jumps from one character that may open a run to the next, so a long body costs a call
  -- per run rather than per character.
  LOOP
    i := regexp_instr(src, '--|/\*|[''"$]', i);
    EXIT WHEN i = 0;
    c := substr(src, i, 2);
    IF c = '--' THEN
      out := out || substr(src, done, i - done) || ' ';
      j := regexp_instr(src, E'[\r\n]', i);
      i := CASE WHEN j = 0 THEN n + 1 ELSE j END;
      done := i;
    ELSIF c = '/*' THEN
      out := out || substr(src, done, i - done) || ' ';
      depth := 1;
      i := i + 2;
      WHILE depth > 0 LOOP
        j := regexp_instr(src, '/\*|\*/', i);
        IF j = 0 THEN i := n + 1; EXIT; END IF;
        depth := depth + CASE WHEN substr(src, j, 2) = '/*' THEN 1 ELSE -1 END;
        i := j + 2;
      END LOOP;
      done := i;
    ELSIF left(c, 1) = '"' THEN
      -- A quoted identifier is kept as written, since the name match reads it.
      j := regexp_instr(src, '"', i + 1);
      WHILE j > 0 AND substr(src, j + 1, 1) = '"' LOOP j := regexp_instr(src, '"', j + 2); END LOOP;
      i := CASE WHEN j = 0 THEN n + 1 ELSE j + 1 END;
    ELSIF left(c, 1) = '''' THEN
      escapes := lower(substr(src, i - 1, 1)) = 'e' AND (i < 3 OR substr(src, i - 2, 1) !~ '[[:alnum:]_$]|[^[:ascii:]]');
      out := out || substr(src, done, i - done) || ' ';
      i := i + 1;
      LOOP
        j := regexp_instr(src, CASE WHEN escapes THEN '[''\\]' ELSE '''' END, i);
        IF j = 0 THEN i := n + 1; EXIT; END IF;
        IF substr(src, j, 1) = '\' THEN i := j + 2;
        ELSIF substr(src, j + 1, 1) = '''' THEN i := j + 2;
        ELSE i := j + 1; EXIT;
        END IF;
      END LOOP;
      done := i;
    ELSE
      -- A tag takes the letters an identifier does, those beyond ASCII included ($clé$).
      tag := substring(substr(src, i, 130) FROM '^(\$(?:(?:[A-Za-z_]|[^[:ascii:]])(?:[A-Za-z0-9_]|[^[:ascii:]])*)?\$)');
      IF tag IS NOT NULL AND (i = 1 OR substr(src, i - 1, 1) !~ '[[:alnum:]_$]|[^[:ascii:]]') THEN
        out := out || substr(src, done, i - done) || ' ';
        j := strpos(substr(src, i + length(tag)), tag);
        i := CASE WHEN j = 0 THEN n + 1 ELSE i + 2 * length(tag) + j - 1 END;
        done := i;
      ELSE
        i := i + 1;
      END IF;
    END IF;
    EXIT WHEN i > n;
  END LOOP;
  RETURN out || substr(src, done);
END
$fn$;
-- A function's body as the name match reads it, lexed once and only for a function the walk reaches.
CREATE TEMP TABLE gate_src (fn oid PRIMARY KEY, src text);
CREATE FUNCTION pg_temp.src_of(f oid) RETURNS text LANGUAGE plpgsql AS $fn$
DECLARE
  s text;
BEGIN
  SELECT g.src INTO s FROM pg_temp.gate_src g WHERE g.fn = f;
  IF NOT FOUND THEN
    -- A qualified name is read across the space or comment around its dot (public /* x */ . limits).
    SELECT lower(regexp_replace(pg_temp.code_of(coalesce(p.prosrc, '')), '\s*\.\s*', '.', 'g')) INTO s FROM pg_proc p WHERE p.oid = f;
    INSERT INTO pg_temp.gate_src VALUES (f, s);
  END IF;
  RETURN s;
END
$fn$;
-- The name a replayed copy takes: short, plain and unused by anything the schema names.
CREATE FUNCTION pg_temp.copy_name(t text) RETURNS text LANGUAGE sql IMMUTABLE AS $fn$ SELECT 'gate_rt_' || md5(t) $fn$;
-- A name matched in a body as itself: every character that is not a letter, digit or _ escaped.
CREATE FUNCTION pg_temp.literal(t text) RETURNS text LANGUAGE sql IMMUTABLE AS $fn$ SELECT regexp_replace(t, '(\W)', '\\\1', 'g') $fn$;
-- The schemas the database's own objects live in: every one but the system's.
CREATE TEMP TABLE gate_schemas AS
  SELECT oid FROM pg_namespace WHERE nspname NOT LIKE 'pg\_%' AND nspname <> 'information_schema';
CREATE TEMP TABLE gate_findings (what text);

-- Qualified: every function such an expression reaches, itself or behind an operator it uses, or
-- through the functions it names in its body or depends on (a SQL-standard body, kept parsed, an
-- operator's function included), names the database's functions, tables, types (a standalone
-- composite one included) and operators with their schema, or carries its own SET search_path. An
-- operator a built-in shares the name of is not matched: a bare = over a type of the schema's own is
-- the replay's to find. A body is read without its strings and comments (code_of), a qualified name
-- across the space around its dot, folded to lower case as an unquoted name is, and a name is matched folded
-- too, quoted or not: a quoted mixed-case name may match more broadly than PostgreSQL resolves it,
-- which errs toward a finding the author answers by qualifying the name.
INSERT INTO gate_findings
WITH RECURSIVE own_fn AS (
    SELECT p.oid, p.proname
      FROM pg_proc p
     WHERE p.pronamespace IN (SELECT oid FROM gate_schemas)
       AND NOT EXISTS (SELECT 1 FROM pg_depend e WHERE e.classid = 'pg_proc'::regclass AND e.objid = p.oid AND e.deptype = 'e')),
  own_name AS (
    SELECT c.relname::text AS n FROM pg_class c
     WHERE c.relnamespace IN (SELECT oid FROM gate_schemas) AND c.relkind IN ('r', 'p', 'v', 'm')
       AND NOT EXISTS (SELECT 1 FROM pg_depend e WHERE e.classid = 'pg_class'::regclass AND e.objid = c.oid AND e.deptype = 'e')
    UNION
    SELECT t.typname::text FROM pg_type t
     WHERE t.typnamespace IN (SELECT oid FROM gate_schemas) AND t.typtype IN ('d', 'e', 'c', 'r')
       AND (t.typrelid = 0 OR EXISTS (SELECT 1 FROM pg_class r WHERE r.oid = t.typrelid AND r.relkind = 'c'))
       AND NOT EXISTS (SELECT 1 FROM pg_depend e WHERE e.classid = 'pg_type'::regclass AND e.objid = t.oid AND e.deptype = 'e')),
  -- An operator of the schema's own, whose name no built-in shares: a bare one finds no operator
  -- under an empty search_path.
  own_op AS (
    SELECT o.oprname::text AS n FROM pg_operator o
     WHERE o.oprnamespace IN (SELECT oid FROM gate_schemas)
       AND NOT EXISTS (SELECT 1 FROM pg_depend e WHERE e.classid = 'pg_operator'::regclass AND e.objid = o.oid AND e.deptype = 'e')
       AND NOT EXISTS (SELECT 1 FROM pg_operator b WHERE b.oprnamespace = 'pg_catalog'::regnamespace AND b.oprname = o.oprname)),
  roots AS (
    SELECT f.oid AS fn FROM pg_depend d
      LEFT JOIN pg_operator op ON d.refclassid = 'pg_operator'::regclass AND op.oid = d.refobjid
      JOIN own_fn f ON f.oid = CASE WHEN d.refclassid = 'pg_proc'::regclass THEN d.refobjid ELSE op.oprcode::oid END
     WHERE d.refclassid IN ('pg_proc'::regclass, 'pg_operator'::regclass)
       AND (EXISTS (SELECT 1 FROM pg_constraint k WHERE d.classid = 'pg_constraint'::regclass AND k.oid = d.objid
                     AND (k.conrelid IN (SELECT oid FROM gate_tables) OR k.contypid IN (SELECT oid FROM gate_types)))
         OR EXISTS (SELECT 1 FROM pg_attrdef a WHERE d.classid = 'pg_attrdef'::regclass AND a.oid = d.objid
                     AND a.adrelid IN (SELECT oid FROM gate_tables))
         OR EXISTS (SELECT 1 FROM pg_index i WHERE d.classid = 'pg_class'::regclass AND i.indexrelid = d.objid
                     AND i.indrelid IN (SELECT oid FROM gate_tables))
         OR EXISTS (SELECT 1 FROM pg_trigger t WHERE d.classid = 'pg_trigger'::regclass AND t.oid = d.objid
                     AND t.tgfoid <> d.refobjid AND t.tgrelid IN (SELECT oid FROM gate_tables)))),
  reach AS (
    SELECT r.fn FROM roots r
    UNION
    SELECT c.oid FROM reach r JOIN own_fn p ON p.oid = r.fn JOIN own_fn c ON c.oid <> p.oid
       AND (pg_temp.src_of(p.oid) ~ ('(^|[^\w$])' || pg_temp.literal(lower(c.proname)) || '"?\s*\(')
         OR EXISTS (SELECT 1 FROM pg_depend d LEFT JOIN pg_operator op ON d.refclassid = 'pg_operator'::regclass AND op.oid = d.refobjid
                     WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid
                       AND ((d.refclassid = 'pg_proc'::regclass AND d.refobjid = c.oid) OR op.oprcode::oid = c.oid))))
SELECT 'unqualified: ' || r.fn::regprocedure::text || ' names ' || u.names
       || ' with no schema and carries no search_path, so a restore does not find them'
  FROM reach r JOIN own_fn s ON s.oid = r.fn JOIN pg_proc p ON p.oid = r.fn
  CROSS JOIN LATERAL (
    SELECT string_agg(x.n, ', ' ORDER BY x.n) AS names FROM (
      SELECT m.proname::text || '()' AS n FROM own_fn m
       WHERE m.oid <> s.oid AND pg_temp.src_of(s.oid) ~ ('(^|[^.\w"])"?' || pg_temp.literal(lower(m.proname)) || '"?\s*\(')
      UNION
      SELECT o.n FROM own_name o WHERE pg_temp.src_of(s.oid) ~ ('(^|[^.\w"])"?' || pg_temp.literal(lower(o.n)) || '"?([^\w$."]|$)')
      UNION
      -- OPERATOR(public.===) is qualified by its dot; a run of operator characters is one operator.
      SELECT 'operator ' || o.n FROM own_op o
       WHERE pg_temp.src_of(s.oid) ~ ('(^|[^-+*/<>=~!@#%^&|`?.])' || pg_temp.literal(o.n) || '([^-+*/<>=~!@#%^&|`?]|$)')) x) u
 WHERE u.names IS NOT NULL AND NOT EXISTS (SELECT 1 FROM unnest(p.proconfig) g WHERE g LIKE 'search_path=%');

-- Restored: every trigger condition, CHECK (a table's or a domain's), exclusion constraint, index
-- with an expression or a predicate, column default and generated column is printed with an empty
-- search_path, as pg_dump prints it, and created again beside the original under that path (a
-- default is set again on its column), then rolled back. A restore prints IS DISTINCT
-- FROM and NULLIF without their operator's schema, so an extension's type compared that way finds no
-- operator unless the expression names it, as OPERATOR(public.=).
DO $gate$
DECLARE
  o record;
  def text;
  path text := current_setting('search_path');
BEGIN
  PERFORM set_config('search_path', '', true);
  FOR o IN
    SELECT 'trigger' AS k, t.tgname::text AS nm, pg_get_triggerdef(t.oid) AS def FROM pg_trigger t
     WHERE NOT t.tgisinternal AND t.tgqual IS NOT NULL AND t.tgrelid IN (SELECT oid FROM pg_temp.gate_tables)
    UNION ALL
    SELECT 'constraint', k.conname::text, format('ALTER TABLE %s ADD CONSTRAINT %I %s', k.conrelid::regclass, pg_temp.copy_name(k.conname), pg_get_constraintdef(k.oid))
      FROM pg_constraint k WHERE k.contype IN ('c', 'x') AND k.conrelid IN (SELECT oid FROM pg_temp.gate_tables)
    UNION ALL
    -- NOT VALID: a validated domain CHECK is refused where a column holds the domain inside a container
    -- (an array of it), and the expression is parsed under the empty path either way.
    SELECT 'domain', k.conname::text, format('ALTER DOMAIN %s ADD CONSTRAINT %I %s%s', k.contypid::regtype, pg_temp.copy_name(k.conname),
                                             pg_get_constraintdef(k.oid), CASE WHEN k.convalidated THEN ' NOT VALID' END)
      FROM pg_constraint k WHERE k.contype = 'c' AND k.contypid IN (SELECT oid FROM pg_temp.gate_types)
    UNION ALL
    SELECT CASE a.attgenerated WHEN 's' THEN 'generated' ELSE 'default' END, a.attname::text,
           CASE a.attgenerated
             WHEN 's' THEN format('ALTER TABLE %s ADD COLUMN %I %s GENERATED ALWAYS AS (%s) STORED', d.adrelid::regclass,
                                  pg_temp.copy_name(a.attname), format_type(a.atttypid, a.atttypmod), pg_get_expr(d.adbin, d.adrelid))
             ELSE format('ALTER TABLE %s ALTER COLUMN %I SET DEFAULT %s', d.adrelid::regclass, a.attname, pg_get_expr(d.adbin, d.adrelid))
           END
      FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
     WHERE d.adrelid IN (SELECT oid FROM pg_temp.gate_tables)
    UNION ALL
    SELECT 'index', c.relname::text, pg_get_indexdef(i.indexrelid) FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
     WHERE i.indrelid IN (SELECT oid FROM pg_temp.gate_tables) AND (i.indexprs IS NOT NULL OR i.indpred IS NOT NULL)
       AND NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conindid = i.indexrelid)
  LOOP
    -- The copy takes a name of its own (copy_name); the original's is matched quoted the way the
    -- deparser quotes it.
    def := CASE o.k WHEN 'trigger' THEN replace(o.def, ' TRIGGER ' || quote_ident(o.nm) || ' ', ' TRIGGER ' || quote_ident(pg_temp.copy_name(o.nm)) || ' ')
                    WHEN 'index' THEN replace(o.def, ' INDEX ' || quote_ident(o.nm) || ' ON ', ' INDEX ' || quote_ident(pg_temp.copy_name(o.nm)) || ' ON ')
                    ELSE o.def END;
    BEGIN
      EXECUTE def;
      RAISE EXCEPTION 'restored' USING ERRCODE = 'P0099';
    EXCEPTION WHEN OTHERS THEN
      IF SQLSTATE <> 'P0099' THEN
        INSERT INTO pg_temp.gate_findings VALUES ('not restored: ' || o.k || ' ' || o.nm || ': ' || SQLERRM);
      END IF;
    END;
  END LOOP;
  PERFORM set_config('search_path', path, true);
END
$gate$;

SELECT what FROM gate_findings ORDER BY what;
SELECT CASE WHEN EXISTS (SELECT 1 FROM gate_findings) THEN 'RESTORE_CHECK FAILED' ELSE 'RESTORE_CHECK CLEAN' END;
