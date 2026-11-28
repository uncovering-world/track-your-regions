-- Micro functions whose metrics test/run.mjs checks one by one (lines, cognitive, nesting, cognitive with --case-arms-once).
CREATE FUNCTION m_empty() RETURNS int LANGUAGE plpgsql AS $$
BEGIN
  RETURN 1;
END;
$$;

CREATE FUNCTION m_if(a boolean) RETURNS int LANGUAGE plpgsql AS $$
BEGIN
  IF a THEN
    RETURN 1;
  END IF;
  RETURN 0;
END;
$$;

CREATE FUNCTION m_if_chain(a boolean, b boolean) RETURNS int LANGUAGE plpgsql AS $$
BEGIN
  IF a THEN RETURN 1;
  ELSIF b THEN RETURN 2;
  ELSE RETURN 3;
  END IF;
END;
$$;

CREATE FUNCTION m_if_nested(a boolean, b boolean) RETURNS int LANGUAGE plpgsql AS $$
BEGIN
  IF a THEN
    IF b THEN
      RETURN 1;
    END IF;
  END IF;
  RETURN 0;
END;
$$;

CREATE FUNCTION m_bool_same(a boolean, b boolean, c boolean) RETURNS int LANGUAGE plpgsql AS $$
BEGIN
  IF a AND b AND c THEN RETURN 1; END IF;
  RETURN 0;
END;
$$;

CREATE FUNCTION m_bool_mixed(a boolean, b boolean, c boolean) RETURNS int LANGUAGE plpgsql AS $$
BEGIN
  IF a AND b OR c THEN RETURN 1; END IF;
  RETURN 0;
END;
$$;

CREATE FUNCTION m_bool_groups(a boolean, b boolean, c boolean) RETURNS int LANGUAGE plpgsql AS $$
BEGIN
  IF (a OR b) AND (c OR a) THEN RETURN 1; END IF;
  RETURN 0;
END;
$$;

CREATE FUNCTION m_bool_not(a boolean, b boolean) RETURNS int LANGUAGE plpgsql AS $$
BEGIN
  IF NOT (a AND b) THEN RETURN 1; END IF;
  RETURN 0;
END;
$$;

CREATE FUNCTION m_loop_label() RETURNS int LANGUAGE plpgsql AS $$
BEGIN
  <<outer>>
  LOOP
    LOOP
      EXIT outer;
    END LOOP;
  END LOOP;
  RETURN 0;
END;
$$;

CREATE FUNCTION m_loop_plain(a boolean) RETURNS int LANGUAGE plpgsql AS $$
BEGIN
  LOOP
    EXIT WHEN a;
  END LOOP;
  RETURN 0;
END;
$$;

CREATE FUNCTION m_case_stmt(a boolean, b boolean, c boolean) RETURNS int LANGUAGE plpgsql AS $$
BEGIN
  CASE
    WHEN a THEN RETURN 1;
    WHEN b THEN RETURN 2;
    WHEN c THEN RETURN 3;
    ELSE RETURN 4;
  END CASE;
END;
$$;

CREATE FUNCTION m_exception() RETURNS int LANGUAGE plpgsql AS $$
BEGIN
  RETURN 1 / 0;
EXCEPTION
  WHEN division_by_zero THEN RETURN 0;
  WHEN others THEN RETURN 1;
END;
$$;

CREATE FUNCTION m_exception_if(a boolean) RETURNS int LANGUAGE plpgsql AS $$
BEGIN
  RETURN 1 / 0;
EXCEPTION WHEN others THEN
  IF a THEN RETURN 1; END IF;
  RETURN 0;
END;
$$;

CREATE FUNCTION m_sql_case(a boolean, b boolean, c boolean) RETURNS int LANGUAGE plpgsql AS $$
BEGIN
  RETURN CASE WHEN a THEN 1 WHEN b THEN 2 WHEN c THEN 3 ELSE 4 END;
END;
$$;

CREATE FUNCTION m_sql_case_nested(a boolean, b boolean, c boolean) RETURNS int LANGUAGE plpgsql AS $$
BEGIN
  IF a THEN
    RETURN CASE WHEN b THEN 1 WHEN c THEN 2 ELSE 3 END;
  END IF;
  RETURN 0;
END;
$$;

CREATE FUNCTION m_condition_subquery(a boolean, b boolean) RETURNS int LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class WHERE a AND b) THEN RETURN 1; END IF;
  RETURN 0;
END;
$$;

CREATE FUNCTION m_body_subquery(a boolean, b boolean) RETURNS int LANGUAGE plpgsql AS $$
BEGIN
  IF a THEN
    RETURN (SELECT CASE WHEN b THEN 1 ELSE 2 END);
  END IF;
  RETURN 0;
END;
$$;

CREATE FUNCTION m_lateral(a boolean) RETURNS bigint LANGUAGE plpgsql AS $$
BEGIN
  RETURN (SELECT count(*) FROM pg_class c, LATERAL (SELECT 1 WHERE c.relkind = 'r' OR a) l);
END;
$$;

CREATE FUNCTION m_foreach_while(a boolean) RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  r int; s int[] := ARRAY[1, 2];
BEGIN
  FOREACH r IN ARRAY s LOOP
    WHILE a LOOP
      EXIT;
    END LOOP;
  END LOOP;
  FOR r IN 1..3 LOOP NULL; END LOOP;
  RETURN 0;
END;
$$;

CREATE FUNCTION m_assign(a boolean, b boolean) RETURNS int LANGUAGE plpgsql AS $$
DECLARE x int;
BEGIN
  x := CASE WHEN a THEN 1 WHEN b THEN 2 ELSE 3 END;
  RETURN x;
END;
$$;

CREATE FUNCTION m_declared_default(a boolean, b boolean) RETURNS int LANGUAGE plpgsql AS $$
DECLARE x int := CASE WHEN a THEN 1 WHEN b THEN 2 ELSE 3 END;
BEGIN
  RETURN x;
END;
$$;

CREATE FUNCTION m_sql_lang(a boolean, b boolean) RETURNS int LANGUAGE sql AS $$
  SELECT CASE WHEN a THEN 1 WHEN b THEN 2 END WHERE a AND b;
$$;

CREATE FUNCTION m_sql_derived(a boolean, b boolean) RETURNS int LANGUAGE sql AS $$
  SELECT 1 FROM (SELECT 1 WHERE a OR b) d;
$$;

CREATE FUNCTION m_sql_lateral(a boolean) RETURNS int LANGUAGE sql AS $$
  SELECT 1 FROM pg_class c, LATERAL generate_series(1, c.relpages) g WHERE c.relkind = 'r' AND a;
$$;

CREATE FUNCTION m_sql_cte(a boolean, b boolean) RETURNS int LANGUAGE sql AS $$
  WITH x AS (SELECT 1 WHERE a), y AS (SELECT 2 WHERE b)
  SELECT 1 FROM x UNION ALL SELECT 2 FROM y;
$$;

CREATE FUNCTION m_comments() RETURNS int LANGUAGE plpgsql AS $fn$
BEGIN -- a trailing comment leaves the line code
  /* a block
     comment */
  -- a whole-line comment

  RETURN length('-- not a comment'); /* trailing block */
  /* multi
  line */ RETURN length($q$--not
  a comment$q$);
END;
$fn$;

CREATE FUNCTION m_estring() RETURNS int LANGUAGE plpgsql AS $$
BEGIN
  RETURN length(E'it\'s -- still a string');
END;
$$;

CREATE FUNCTION m_after_estring() RETURNS int LANGUAGE plpgsql AS $$
BEGIN
  RETURN 1;
END;
$$;

CREATE FUNCTION m_trigger() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.a THEN RETURN NULL; END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION m_overload(a int) RETURNS int LANGUAGE sql AS $$ SELECT a $$;
CREATE FUNCTION m_overload(a text) RETURNS int LANGUAGE sql AS $$ SELECT length(a) $$;

CREATE FUNCTION m_out(IN a int, OUT b int) LANGUAGE plpgsql AS $$
BEGIN
  b := a;
END;
$$;

CREATE FUNCTION m_table(a int) RETURNS TABLE(x int, y text) LANGUAGE plpgsql AS $$
BEGIN
  RETURN QUERY SELECT 1, 'a' WHERE a > 1 AND a < 5;
  RETURN NEXT;
END;
$$;

CREATE FUNCTION m_array_of_records() RETURNS record[] LANGUAGE plpgsql AS $$
BEGIN
  RETURN ARRAY[]::record[];
END;
$$;

DO $$
BEGIN
  IF true THEN NULL; END IF;
END;
$$;
