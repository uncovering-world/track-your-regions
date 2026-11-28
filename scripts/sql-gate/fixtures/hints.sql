-- a schema that holds every kind of hint, in a function, a view and a table
CREATE FUNCTION two_fences() RETURNS int LANGUAGE plpgsql SET plan_cache_mode = force_custom_plan AS $$
BEGIN
    RETURN (SELECT count(*) FROM (SELECT 1 OFFSET 0) a) + (SELECT count(*) FROM (SELECT 2 OFFSET 0) b);
END
$$;

CREATE FUNCTION config_in_body() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    PERFORM set_config('plan_cache_mode', 'force_custom_plan', true);
END
$$;

CREATE FUNCTION work_table() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    CREATE TEMP TABLE w (id int) ON COMMIT DELETE ROWS;
END
$$;

CREATE FUNCTION dynamic_fence() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    EXECUTE $q$ SELECT 1 FROM (SELECT 2 OFFSET 0) x $q$;
    EXECUTE 'SELECT 3 FROM (SELECT 4 OFFSET 0) y';
END
$$;

CREATE FUNCTION overloaded(a int) RETURNS int LANGUAGE sql AS $$ SELECT (SELECT a OFFSET 0) $$;
CREATE FUNCTION overloaded(a text) RETURNS text LANGUAGE sql AS $$ SELECT (SELECT a OFFSET 0) $$;

CREATE VIEW fenced AS SELECT * FROM (SELECT 1 AS a OFFSET 0) s;

CREATE TEMP TABLE top_work (id int) ON COMMIT DROP;
