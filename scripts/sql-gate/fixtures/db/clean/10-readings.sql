-- A domain file every database check passes: idempotent, plpgsql_check clean, restorable.
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE IF NOT EXISTS limits (n int NOT NULL);

-- Class (a): a reading stays under the highest limit, which a CHECK states only through a query.
CREATE OR REPLACE FUNCTION under_limit(v int) RETURNS boolean LANGUAGE sql STABLE SET search_path = public
AS $$ SELECT v <= (SELECT max(n) FROM limits) $$;

-- Class (a): the same rule through a SQL-standard wrapper, whose body is kept parsed.
CREATE OR REPLACE FUNCTION within_limit(v int) RETURNS boolean LANGUAGE sql STABLE RETURN public.under_limit(v);

CREATE TABLE IF NOT EXISTS readings (
  v int CHECK (within_limit(v)),
  a geometry,
  b geometry,
  n int NOT NULL DEFAULT 0,
  positive boolean GENERATED ALWAYS AS (v > 0) STORED,
  CHECK (a OPERATOR(public.=) b OR a IS NULL OR b IS NULL)
);
CREATE INDEX IF NOT EXISTS "Readings_Positive" ON readings (v) WHERE v > 0;

-- Class (b): a reading with no value is kept as 0, on every write.
CREATE OR REPLACE FUNCTION readings_value() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.v := coalesce(NEW.v, 0);
  RETURN NEW;
END
$$;

CREATE OR REPLACE TRIGGER readings_value BEFORE INSERT ON readings FOR EACH ROW EXECUTE FUNCTION readings_value();

-- Class (b): a reading whose shape moved is counted, the derived state its trigger keeps.
CREATE OR REPLACE FUNCTION readings_moved() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE public.readings SET n = n + 1 WHERE v = NEW.v;
  RETURN NULL;
END
$$;

-- A geometry compared in a trigger's condition the way a restore creates it again: by a function
-- named with its schema, a geometry that appears or goes being a change of its own.
CREATE OR REPLACE TRIGGER readings_moved AFTER UPDATE OF a ON readings FOR EACH ROW
  WHEN ((OLD.a IS NULL) <> (NEW.a IS NULL) OR NOT public.ST_OrderingEquals(OLD.a, NEW.a)) EXECUTE FUNCTION readings_moved();

-- Class (e): a reading's value as the column holds it, the parameter typed by the column.
CREATE OR REPLACE FUNCTION reading_value(p readings.v%TYPE) RETURNS int LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  RETURN p;
END
$$;

-- Class (a): a reading stays at or above a floor, through an operator a CHECK uses; pinned.
CREATE OR REPLACE FUNCTION at_least(v int, floor int) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = public
AS $$ SELECT v >= floor $$;

DO $$
BEGIN
  CREATE OPERATOR public.=== (FUNCTION = public.at_least, LEFTARG = int, RIGHTARG = int);
EXCEPTION WHEN duplicate_function THEN NULL;
END
$$;

-- Class (a): a reading stays under the highest limit, naming the table with its schema (across a
-- comment) and the column by the table's name, beside a string whose tag is no ASCII word.
CREATE OR REPLACE FUNCTION under_cap(v int) RETURNS boolean LANGUAGE sql STABLE
AS $$ SELECT v <= (SELECT max(limits.n) FROM public /* the caps */ . limits WHERE $clé$ limits $clé$ <> '') $$;

CREATE TABLE IF NOT EXISTS gauges (v int CHECK (v OPERATOR(public.===) 0) CHECK (under_cap(v)));

CREATE INDEX IF NOT EXISTS gauges_positive_values_only_index_with_a_name_of_sixty_three_ch ON gauges (v) WHERE v > 0;

-- A domain a column holds in an array, created in a block, since CREATE DOMAIN has no IF NOT EXISTS.
DO $$
BEGIN
  CREATE DOMAIN public.positive AS int CHECK (VALUE > 0);
EXCEPTION WHEN duplicate_object THEN NULL;
END
$$;

CREATE TABLE IF NOT EXISTS tallies (counts public.positive[]);
