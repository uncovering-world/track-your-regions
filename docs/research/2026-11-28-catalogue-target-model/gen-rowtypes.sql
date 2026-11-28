-- gen-rowtypes.sql: rowtypes.generated.ts, the reader shapes (ADR-0064, #2634), read from the loaded schema's catalogue.
-- One shape per function the application may execute: in public, not an extension's, not a trigger's, executable by
-- tyr_app and never by PUBLIC (model.sql revokes PUBLIC's EXECUTE from every function it makes, so one PUBLIC may
-- execute is a test's own). Its arguments are pg_proc's (names, modes, types, and which take a default), its result its
-- TABLE or OUT columns or its result type, in the order the schema made the functions. pg_temp.rowtypes_ts() returns the
-- file's text: the smoke's runner writes the file with it after loading model.sql, and the smoke fails when the file
-- differs from what the loaded schema gives. A type the map below does not name fails the generator with the function,
-- so a new one is mapped on purpose.
CREATE OR REPLACE FUNCTION pg_temp.rowtypes_pascal(n text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(string_agg(upper(left(w, 1)) || substr(w, 2), '' ORDER BY i), '')
    FROM regexp_split_to_table(n, '[^A-Za-z0-9]+') WITH ORDINALITY s(w, i) WHERE w <> ''
$$;
-- a key of an interface: a name as it stands when it is an identifier, else quoted
CREATE OR REPLACE FUNCTION pg_temp.rowtypes_key(n text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN n ~ '^[A-Za-z_][A-Za-z0-9_]*$' THEN n ELSE to_json(n)::text END
$$;
-- the catalogue's spelling of a type: its typname, or an array's element typname and []
CREATE OR REPLACE FUNCTION pg_temp.rowtypes_catalog(t oid) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN y.typcategory = 'A' AND y.typelem <> 0 THEN e.typname || '[]' ELSE y.typname END
    FROM pg_type y LEFT JOIN pg_type e ON e.oid = y.typelem WHERE y.oid = t
$$;
-- The TypeScript type pg delivers for a type, as schema.generated.ts types a column: int8 and numeric arrive as
-- strings, timestamps as Date, a geometry as hex EWKB, JSON as unknown; ranges, multiranges, catalog names and "char"
-- as strings; an enum as the union of its labels; a composite type, or an array of one, and a table's row (a trigger's
-- step is handed the row it judges) as its text, since pg has no parser for it.
CREATE OR REPLACE FUNCTION pg_temp.rowtypes_ts_type(t oid, fn text) RETURNS text LANGUAGE plpgsql STABLE AS $$
DECLARE
  y pg_type;
  ts text;
BEGIN
  SELECT * INTO y FROM pg_type WHERE oid = t;
  IF y.typcategory = 'A' AND y.typelem <> 0 THEN
    IF (SELECT e.typtype = 'c' AND c.relkind = 'c' FROM pg_type e JOIN pg_class c ON c.oid = e.typrelid WHERE e.oid = y.typelem) THEN
      RETURN 'string';
    END IF;
    RETURN pg_temp.rowtypes_ts_type(y.typelem, fn) || '[]';
  END IF;
  IF y.typtype = 'c' THEN
    IF (SELECT relkind FROM pg_class WHERE oid = y.typrelid) IN ('c', 'r') THEN RETURN 'string'; END IF;
    RAISE EXCEPTION 'function %: a row as a value (%) is not mapped', fn, y.typname;
  END IF;
  IF y.typtype = 'e' THEN RETURN pg_temp.rowtypes_pascal(y.typname); END IF;
  SELECT m.ts INTO ts FROM (VALUES
    ('int2', 'number'), ('int4', 'number'), ('oid', 'number'), ('float4', 'number'), ('float8', 'number'),
    ('int8', 'string'), ('numeric', 'string'), ('bool', 'boolean'), ('varchar', 'string'), ('bpchar', 'string'),
    ('text', 'string'), ('name', 'string'), ('uuid', 'string'), ('daterange', 'string'), ('timestamptz', 'Date'),
    ('timestamp', 'Date'), ('date', 'Date'), ('json', 'unknown'), ('jsonb', 'unknown'), ('geometry', 'string'),
    ('geography', 'string'), ('bytea', 'Buffer'), ('int4range', 'string'), ('int8range', 'string'),
    ('int4multirange', 'string'), ('int8multirange', 'string'), ('tstzrange', 'string'), ('regclass', 'string'), ('refcursor', 'string'), ('char', 'string'), ('void', 'void')
  ) m(name, ts) WHERE m.name = y.typname;
  IF ts IS NULL THEN
    RAISE EXCEPTION 'function %: type % is not mapped: map it in gen-rowtypes.sql on purpose', fn, y.typname;
  END IF;
  RETURN ts;
END $$;
-- the functions the application may execute, one row each; overloads counts the ones of a name among them
CREATE OR REPLACE FUNCTION pg_temp.rowtypes_fns()
RETURNS TABLE (oid oid, name text, is_set boolean, rettype oid, ndefaults int, overloads bigint) LANGUAGE sql STABLE AS $$
  SELECT p.oid, p.proname::text, p.proretset, p.prorettype, p.pronargdefaults::int, count(*) OVER (PARTITION BY p.proname)
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
     AND p.prorettype NOT IN ('trigger'::regtype, 'event_trigger'::regtype)
     AND has_function_privilege('tyr_app', p.oid, 'EXECUTE') AND NOT has_function_privilege('public', p.oid, 'EXECUTE')
     AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
$$;
-- every argument of a function with its position, its name ('' when it has none), its mode and its type
CREATE OR REPLACE FUNCTION pg_temp.rowtypes_args(f oid) RETURNS TABLE (i bigint, n text, m text, t oid) LANGUAGE sql STABLE AS $$
  SELECT a.i, coalesce(p.proargnames[a.i], ''), coalesce(p.proargmodes[a.i]::text, 'i'), a.t
    FROM pg_proc p CROSS JOIN LATERAL unnest(coalesce(p.proallargtypes, p.proargtypes::oid[])) WITH ORDINALITY a(t, i)
   WHERE p.oid = f
$$;
-- the inputs, numbered among themselves (k) and counted (nin): the last ndefaults of them take a default
CREATE OR REPLACE FUNCTION pg_temp.rowtypes_ins(f oid) RETURNS TABLE (i bigint, n text, m text, t oid, k bigint, nin bigint) LANGUAGE sql STABLE AS $$
  SELECT a.*, row_number() OVER (ORDER BY a.i), count(*) OVER ()
    FROM pg_temp.rowtypes_args(f) a WHERE a.m IN ('i', 'b', 'v')
$$;
-- the result's columns: a TABLE's, else the OUT and INOUT arguments
CREATE OR REPLACE FUNCTION pg_temp.rowtypes_outs(f oid) RETURNS TABLE (i bigint, n text, m text, t oid) LANGUAGE sql STABLE AS $$
  SELECT a.* FROM pg_temp.rowtypes_args(f) a
   WHERE a.m = 't' OR (a.m IN ('o', 'b') AND NOT EXISTS (SELECT 1 FROM pg_temp.rowtypes_args(f) b WHERE b.m = 't'))
$$;
-- the name a function's shapes carry: its name in Pascal case, and its number of inputs where the name is overloaded
CREATE OR REPLACE FUNCTION pg_temp.rowtypes_base(f oid, name text, overloads bigint) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT pg_temp.rowtypes_pascal(name)
         || CASE WHEN overloads > 1 THEN coalesce((SELECT max(i.nin) FROM pg_temp.rowtypes_ins(f) i), 0)::text ELSE '' END
$$;
-- a function's signature
CREATE OR REPLACE FUNCTION pg_temp.rowtypes_sig(f oid, name text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT name || '(' || coalesce((SELECT string_agg(CASE WHEN i.n <> '' THEN i.n || ' ' ELSE '' END || pg_temp.rowtypes_catalog(i.t), ', ' ORDER BY i.i)
                                    FROM pg_temp.rowtypes_ins(f) i), '') || ')'
$$;
-- a function's result as the schema declares it
CREATE OR REPLACE FUNCTION pg_temp.rowtypes_res(f oid, is_set boolean, rettype oid) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN EXISTS (SELECT 1 FROM pg_temp.rowtypes_args(f) a WHERE a.m = 't')
              THEN 'TABLE (' || (SELECT string_agg(o.n || ' ' || pg_temp.rowtypes_catalog(o.t), ', ' ORDER BY o.i) FROM pg_temp.rowtypes_outs(f) o) || ')'
              WHEN EXISTS (SELECT 1 FROM pg_temp.rowtypes_outs(f) o)
              THEN CASE WHEN is_set THEN 'SETOF ' ELSE '' END
                   || '(' || (SELECT string_agg('OUT ' || o.n || ' ' || pg_temp.rowtypes_catalog(o.t), ', ' ORDER BY o.i) FROM pg_temp.rowtypes_outs(f) o) || ')'
              ELSE CASE WHEN is_set THEN 'SETOF ' ELSE '' END || pg_temp.rowtypes_catalog(rettype) END
$$;
-- the lines of a function's Args interface, one per input
CREATE OR REPLACE FUNCTION pg_temp.rowtypes_argl(f oid, name text, ndefaults int) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT string_agg('  ' || pg_temp.rowtypes_key(CASE WHEN i.n <> '' THEN i.n ELSE 'arg' || i.k END)
                    || CASE WHEN i.k > i.nin - ndefaults THEN '?' ELSE '' END
                    || ': ' || pg_temp.rowtypes_ts_type(i.t, name) || ' | null;', E'\n' ORDER BY i.k)
    FROM pg_temp.rowtypes_ins(f) i
$$;
-- the lines of a function's Row interface, one per result column
CREATE OR REPLACE FUNCTION pg_temp.rowtypes_rowl(f oid, name text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT string_agg('  ' || pg_temp.rowtypes_key(o.n) || ': ' || pg_temp.rowtypes_ts_type(o.t, name) || ' | null;', E'\n' ORDER BY o.i)
    FROM pg_temp.rowtypes_outs(f) o
$$;
-- a function's block of the file: its comment, its Args and its Row or Result
CREATE OR REPLACE FUNCTION pg_temp.rowtypes_block(f oid, name text, is_set boolean, rettype oid, ndefaults int, overloads bigint)
RETURNS text LANGUAGE sql STABLE AS $$
  SELECT concat_ws(E'\n',
           '/** ' || pg_temp.rowtypes_sig(f, name) || ' RETURNS ' || pg_temp.rowtypes_res(f, is_set, rettype) || ' */',
           CASE WHEN a.argl IS NOT NULL THEN 'export interface ' || b.base || 'Args {' || E'\n' || a.argl || E'\n}'
                ELSE 'export type ' || b.base || 'Args = Record<string, never>;' END,
           CASE WHEN r.rowl IS NOT NULL THEN 'export interface ' || b.base || 'Row {' || E'\n' || r.rowl || E'\n}'
                WHEN is_set THEN 'export type ' || b.base || 'Row = ' || pg_temp.rowtypes_ts_type(rettype, name) || ' | null;'
                ELSE 'export type ' || b.base || 'Result = '
                     || CASE WHEN rettype = 'void'::regtype THEN 'void' ELSE pg_temp.rowtypes_ts_type(rettype, name) || ' | null' END || ';' END,
           '')
    FROM (SELECT pg_temp.rowtypes_base(f, name, overloads) AS base) b,
         (SELECT pg_temp.rowtypes_argl(f, name, ndefaults) AS argl) a,
         (SELECT pg_temp.rowtypes_rowl(f, name) AS rowl) r
$$;
-- the enums the shapes use, each the union of its labels in their order, as lines of the file
CREATE OR REPLACE FUNCTION pg_temp.rowtypes_enums() RETURNS text[] LANGUAGE sql STABLE AS $$
  SELECT coalesce(array_agg(v.x ORDER BY e.name, v.o), '{}')
    FROM (SELECT DISTINCT y.oid, y.typname::text AS name
            FROM pg_temp.rowtypes_fns() f
            CROSS JOIN LATERAL (SELECT a.t FROM pg_temp.rowtypes_args(f.oid) a UNION ALL SELECT f.rettype) a
            JOIN pg_type t0 ON t0.oid = a.t
            JOIN pg_type y ON y.oid = CASE WHEN t0.typcategory = 'A' AND t0.typelem <> 0 THEN t0.typelem ELSE t0.oid END
           WHERE y.typtype = 'e') e
   CROSS JOIN LATERAL (VALUES (1, '/** The enum ' || e.name || '. */'),
                              (2, 'export type ' || pg_temp.rowtypes_pascal(e.name) || ' = '
                                  || (SELECT string_agg(to_json(l.enumlabel::text)::text, ' | ' ORDER BY l.enumsortorder)
                                        FROM pg_enum l WHERE l.enumtypid = e.oid) || ';'),
                              (3, '')) v(o, x)
$$;
CREATE OR REPLACE FUNCTION pg_temp.rowtypes_ts() RETURNS text LANGUAGE sql STABLE AS $$
  SELECT regexp_replace(array_to_string(
    ARRAY[
      '/**',
      ' * GENERATED from the loaded schema''s catalogue (pg_proc) by gen-rowtypes.sql (#2634, ADR-0064). Do not edit: the',
      ' * smoke''s runner writes it after loading model.sql, and the smoke fails when this file and the loaded schema differ.',
      ' *',
      ' * One shape per function the application may execute: its arguments (Args: a SQL function takes a NULL unless it is',
      ' * strict; one with a default may be left out) and its result (Row for a TABLE, OUT or SETOF row, Result for a',
      ' * scalar), typed as schema.generated.ts types a column: int8 and numeric arrive as strings, timestamps as Date, a',
      ' * geometry as hex EWKB, JSON as unknown. A result carries no NOT NULL, so every column is nullable, as a view''s.',
      ' */',
      '']
    || pg_temp.rowtypes_enums()
    || coalesce((SELECT array_agg(pg_temp.rowtypes_block(f.oid, f.name, f.is_set, f.rettype, f.ndefaults, f.overloads) ORDER BY f.name, pg_get_function_identity_arguments(f.oid))
                   FROM pg_temp.rowtypes_fns() f), '{}'),
    E'\n'), E'\n$', '')
$$;
