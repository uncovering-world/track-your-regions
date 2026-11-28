-- A CHECK that reaches, through an operator, a function naming a table with no schema and pinning no
-- search_path: a restore, which runs with an empty one, does not find it.
CREATE TABLE IF NOT EXISTS limits (n int NOT NULL);

-- Class (a): a reading stays between a floor and the highest limit, which a CHECK states only through
-- a query.
CREATE OR REPLACE FUNCTION within(v int, floor int) RETURNS boolean LANGUAGE sql STABLE
AS $$ SELECT v <= (SELECT max(n) FROM limits) AND v >= floor $$;

DO $$
BEGIN
  CREATE OPERATOR public.=== (FUNCTION = public.within, LEFTARG = int, RIGHTARG = int);
EXCEPTION WHEN duplicate_function THEN NULL;
END
$$;

CREATE TABLE IF NOT EXISTS readings (v int CHECK (v OPERATOR(public.===) 0));
