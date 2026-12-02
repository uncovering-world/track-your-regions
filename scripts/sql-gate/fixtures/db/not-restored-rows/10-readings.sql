-- Rows a restore cannot copy in: a CHECK whose function names a table with no schema and pins no
-- search_path is created again, but every row it checks under the restore's empty one is refused. The
-- table's name holds the ': ' the row counts are printed with.
CREATE TABLE IF NOT EXISTS limits (n int NOT NULL);
INSERT INTO limits SELECT 10 WHERE NOT EXISTS (SELECT 1 FROM limits);

-- Class (a): a reading stays under the highest limit, which a CHECK states only through a query.
CREATE OR REPLACE FUNCTION under_limit(v int) RETURNS boolean LANGUAGE sql STABLE
AS $$ SELECT v <= (SELECT max(n) FROM limits) $$;

CREATE TABLE IF NOT EXISTS "read: ings" (v int CHECK (under_limit(v)));
INSERT INTO "read: ings" SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM "read: ings");
