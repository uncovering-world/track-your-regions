-- A CHECK whose wrapper, a quoted body PostgreSQL does not inline (it sets work_mem), calls with a
-- nested comment before its parenthesis a function naming a table with no schema and pinning no
-- search_path, after a comment, literals and a quoted name holding apostrophes.
CREATE TABLE IF NOT EXISTS limits (n int NOT NULL);
CREATE TABLE IF NOT EXISTS "cap's" (n int NOT NULL);

-- Class (a): a reading stays under the highest limit, which a CHECK states only through a query.
CREATE OR REPLACE FUNCTION under_limit(v int) RETURNS boolean LANGUAGE sql STABLE
AS $$
  -- the site's cap
  SELECT v <= (SELECT max(l.n) FROM "cap's" c, (SELECT 1 WHERE $m$can't$m$ <> 'hard' AND E'it\'s' IS NOT NULL) w, limits l)
$$;

-- Class (a): the same rule through a wrapper.
CREATE OR REPLACE FUNCTION within_limit(v int) RETURNS boolean LANGUAGE sql STABLE SET work_mem = '4MB'
AS $$ SELECT public.under_limit /* the site's /* highest */ limit */ (v) $$;

CREATE TABLE IF NOT EXISTS readings (v int CHECK (within_limit(v)));
