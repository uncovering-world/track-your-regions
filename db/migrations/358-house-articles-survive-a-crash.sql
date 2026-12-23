-- 358-house-articles-survive-a-crash.sql
--
-- What a build keeps of the articles about houses is written through the log from now on
-- (#3426). On 23 December 2026 the host went down in the build's fifth hour, and Postgres
-- emptied every unlogged table when it came back: six Wikipedias read to the end were lost
-- with the one being read. What is kept is some ten thousand short texts, so the log costs
-- little. The staging tables and the record of the files read into them stay unlogged
-- together: a crash empties both, and the edition being read is read again.
--
-- Re-runnable: a table that is logged already is left as it is.

BEGIN;

ALTER TABLE IF EXISTS workbench.house_articles SET LOGGED;
ALTER TABLE IF EXISTS workbench.house_article_links SET LOGGED;
ALTER TABLE IF EXISTS workbench.house_article_editions SET LOGGED;

COMMIT;
