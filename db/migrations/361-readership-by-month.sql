-- 361-readership-by-month.sql
--
-- Readership becomes a table partitioned by month (#3322, ADR-0284), so a build replaces a month by
-- swapping one partition instead of deleting its rows and inserting as many. The rows a database
-- holds move into the new partitions, each in order of item and edition, and the old table is
-- dropped. The key carries the views, and the index on the month goes: the partition is the month.
-- db/init/01-schema.sql declares the same table.
--
-- Run it with no build, run or dry run alive: readership_months is locked from the first statement
-- to the commit, and a table somebody reads fails the file after five seconds, with nothing changed.
-- It needs room for the whole table once more until the old one is dropped: about 14 GB for the 114
-- million rows of the development database, and up to about 10 GB of temporary files if PostgreSQL
-- sorts the rows instead of reading the old key. At a tenth of that size it took 18 seconds where the
-- rows lay in the order of the old key and 71 where refolds had scattered them, so expect about three
-- minutes, or a quarter of an hour and more.
--
-- Re-runnable: a table already partitioned is left as it is.

BEGIN;

SET LOCAL lock_timeout = '5s';

DO $$
DECLARE
    of_month DATE;
BEGIN
    IF (SELECT relkind FROM pg_class WHERE oid = to_regclass('workbench.readership_months')) = 'p' THEN
        RETURN;
    END IF;

    ALTER TABLE workbench.readership_months RENAME TO readership_months_whole;
    ALTER INDEX workbench.readership_months_pkey RENAME TO readership_months_whole_pkey;
    -- Every constraint is named as the schema file's table names it: left to PostgreSQL, a name the
    -- old table still holds would get a number.
    CREATE TABLE workbench.readership_months (
        month DATE CONSTRAINT readership_months_month_not_null NOT NULL,
        item TEXT CONSTRAINT readership_months_item_not_null NOT NULL,
        site TEXT CONSTRAINT readership_months_site_not_null NOT NULL,
        views INTEGER CONSTRAINT readership_months_views_not_null NOT NULL
            CONSTRAINT readership_months_views_check CHECK (views >= 0),
        mobile INTEGER CONSTRAINT readership_months_mobile_not_null NOT NULL,
        daily INTEGER[],
        CONSTRAINT readership_months_check CHECK (mobile >= 0 AND mobile <= views),
        CONSTRAINT readership_months_pkey PRIMARY KEY (item, site, month) INCLUDE (views, mobile)
    ) PARTITION BY LIST (month);

    SELECT min(month) INTO of_month FROM workbench.readership_months_whole;
    WHILE of_month IS NOT NULL LOOP
        EXECUTE format('CREATE UNLOGGED TABLE workbench.%I PARTITION OF workbench.readership_months FOR VALUES IN (%L)',
                       'readership_months_' || to_char(of_month, 'YYYY_MM'), of_month);
        SELECT min(month) INTO of_month FROM workbench.readership_months_whole WHERE month > of_month;
    END LOOP;

    INSERT INTO workbench.readership_months (month, item, site, views, mobile, daily)
    SELECT month, item, site, views, mobile, daily FROM workbench.readership_months_whole ORDER BY item, site, month;

    DROP TABLE workbench.readership_months_whole;
END $$;

COMMENT ON TABLE workbench.readership_months IS 'A month''s views of a Wikidata item''s article in one Wikipedia edition (ADR-0055, #1436): the article''s title and its redirects (#1650), in all three of the dump''s spellings and every access method, summed; mobile is the views on a phone (mobile web and app), for the automated-traffic check; daily is the month''s series, summed day by day over the titles whose plain spelling reaches 400 views. A title is staged where its plain spelling reaches 10 views in the month, every encoded spelling always, and kept where they sum to 10. One partition a month, readership_months_2026_09, UNLOGGED, which the readership build swaps in whole (ADR-0284); the daily series is the one column the key does not carry.';

COMMIT;

-- A read of the key alone needs the pages marked visible, which only a VACUUM does.
VACUUM (FREEZE, ANALYZE) workbench.readership_months;
