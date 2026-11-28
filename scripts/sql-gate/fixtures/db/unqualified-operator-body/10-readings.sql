-- A CHECK reaching a quoted body PostgreSQL does not inline (it sets work_mem), which names with no
-- schema an operator and a composite type of the schema's own and pins no search_path: a restore,
-- which runs with an empty one, finds neither.
DO $$
BEGIN
  CREATE TYPE public.pair AS (a int, b int);
EXCEPTION WHEN duplicate_object THEN NULL;
END
$$;

-- Class (a): a reading stays at or above a floor, the rule the operator states; pinned.
CREATE OR REPLACE FUNCTION at_least(v int, floor int) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = public
AS $$ SELECT v >= floor $$;

DO $$
BEGIN
  CREATE OPERATOR public.=== (FUNCTION = public.at_least, LEFTARG = int, RIGHTARG = int);
EXCEPTION WHEN duplicate_function THEN NULL;
END
$$;

-- Class (a): a reading is not negative, stated through the operator over a pair of the reading and 0.
CREATE OR REPLACE FUNCTION non_negative(v int) RETURNS boolean LANGUAGE sql STABLE SET work_mem = '4MB'
AS $$ SELECT (ROW(v, 0)::pair).a === 0 $$;

CREATE TABLE IF NOT EXISTS readings (v int CHECK (public.non_negative(v)));
