-- A CHECK, on a table whose name holds a ;, whose function names three tables in quotes and with no
-- schema, one under a mixed-case name and one under a name holding a +, pinning no search_path: a
-- restore, which runs with an empty one, finds none of them.
CREATE TABLE IF NOT EXISTS "Limits" (n int NOT NULL);
CREATE TABLE IF NOT EXISTS floors (n int NOT NULL);
CREATE TABLE IF NOT EXISTS "rate+limits" (n int NOT NULL);

-- Class (a): a reading stays between the lowest floor and the highest limits, which a CHECK states
-- only through queries.
CREATE OR REPLACE FUNCTION in_range(v int) RETURNS boolean LANGUAGE sql STABLE
AS $$ SELECT v <= (SELECT max(n) FROM "Limits") AND v >= (SELECT min(n) FROM "floors") AND v <= (SELECT max(n) FROM "rate+limits") $$;

CREATE TABLE IF NOT EXISTS "read;ings" (v int CHECK (in_range(v)));
