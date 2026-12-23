-- The legacy schema with a CHECK whose function calls another one with no schema. No row is written, so
-- the gate's own dump restores and only the check of the bodies finds it: a real row would stop a restore,
-- as the first region stopped the development database's.
CREATE FUNCTION day_index(y int, m int, d int) RETURNS int LANGUAGE sql IMMUTABLE AS $$ SELECT (y * 12 + m - 1) * 31 + d - 1 $$;
CREATE FUNCTION current_day_index() RETURNS int LANGUAGE sql STABLE AS $$ SELECT day_index(2026, 12, 23) $$;
CREATE TABLE regions (until_last int CHECK (until_last <= current_day_index()));
