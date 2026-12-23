-- 350-houses-articles-come-from-the-dump.sql
--
-- Famous people's houses reads the articles about them from the copy cut from Wikimedia's weekly
-- search indexes (#3426, ADR-0300), so the two tables its runs kept what they asked Wikipedia for
-- in go. db/init/15-life-markers.sql declares them no longer. Whatever a run left in them is a copy
-- of Wikipedia's text that no code reads, so it goes with them.
--
-- Re-runnable: a table that is gone is passed over.

BEGIN;

DROP TABLE IF EXISTS workbench.life_home_articles, workbench.life_home_links;

COMMIT;
