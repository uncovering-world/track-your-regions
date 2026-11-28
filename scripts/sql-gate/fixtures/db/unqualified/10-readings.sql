-- A CHECK whose function names a table with no schema and pins no search_path: a restore, which runs
-- with an empty one, does not find it.
CREATE TABLE IF NOT EXISTS limits (n int NOT NULL);

-- Class (a): a reading stays under the highest limit, which a CHECK states only through a query.
CREATE OR REPLACE FUNCTION under_limit(v int) RETURNS boolean LANGUAGE sql STABLE
AS $$ SELECT v <= (SELECT max(n) FROM limits) $$;

CREATE TABLE IF NOT EXISTS readings (v int CHECK (under_limit(v)));
