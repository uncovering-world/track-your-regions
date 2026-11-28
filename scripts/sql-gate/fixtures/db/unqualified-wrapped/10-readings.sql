-- A CHECK that reaches, through a SQL-standard wrapper, a function naming a table with no schema and in
-- upper case, pinning no search_path: a restore, which runs with an empty one, does not find it.
CREATE TABLE IF NOT EXISTS limits (n int NOT NULL);

-- Class (a): a reading stays under the highest limit, which a CHECK states only through a query.
CREATE OR REPLACE FUNCTION under_limit(v int) RETURNS boolean LANGUAGE sql STABLE
AS $$ SELECT v <= (SELECT max(n) FROM LIMITS) $$;

-- Class (a): the same rule through a SQL-standard wrapper, whose body is kept parsed.
CREATE OR REPLACE FUNCTION within_limit(v int) RETURNS boolean LANGUAGE sql STABLE RETURN public.under_limit(v);

CREATE TABLE IF NOT EXISTS readings (v int CHECK (within_limit(v)));
