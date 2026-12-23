-- 348-a-dump-restores.sql
--
-- A dump of the database restores again (#2458). pg_restore loads the rows with an
-- empty search_path, and the CHECK regions_end_come of regions asks
-- current_day_index(), which named day_index() without its schema: the restore
-- stopped at the first region. It names it with its schema now, as
-- date_first() and the other functions a CHECK reads already do.
--
-- Re-runnable: the function is replaced by the same one.

BEGIN;

-- Class (a): the day a CHECK of regions holds an end to, as db/init/01-schema.sql declares it.
CREATE OR REPLACE FUNCTION current_day_index() RETURNS INTEGER LANGUAGE sql STABLE AS $$
    SELECT public.day_index(EXTRACT(year FROM t)::int, EXTRACT(month FROM t)::int, EXTRACT(day FROM t)::int)
      FROM (SELECT (now() AT TIME ZONE 'Etc/GMT-14')::date AS t) x
$$;

COMMIT;
