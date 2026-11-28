-- A domain file that loads on its own and fails inside a transaction, as db:migrate re-applies it:
-- CREATE INDEX CONCURRENTLY cannot run in one.
CREATE TABLE IF NOT EXISTS sites (id int);
CREATE INDEX CONCURRENTLY IF NOT EXISTS sites_id ON sites (id);
