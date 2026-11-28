-- A CHECK whose function names a workbench table with no schema and pins no search_path.
CREATE SCHEMA IF NOT EXISTS workbench;
CREATE TABLE IF NOT EXISTS workbench.caps (n int NOT NULL);

-- Class (a): a reading stays under the highest cap, which a CHECK states only through a query.
CREATE OR REPLACE FUNCTION under_cap(v int) RETURNS boolean LANGUAGE plpgsql STABLE AS $$
BEGIN
  RETURN v <= (SELECT max(n) FROM caps);
END
$$;

CREATE TABLE IF NOT EXISTS readings (v int CHECK (under_cap(v)));
