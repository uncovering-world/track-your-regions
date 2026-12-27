-- 373-a-website-is-in-several-languages.sql
--
-- One address of a place's official website may be in more than one language (#1799): Nishi Hongan-ji's
-- https://www.hongwanji.kyoto/ is its Japanese site and its English one. So experience_websites holds the
-- list of an address's languages where it held one, as db/init/01-schema.sql declares it. Nothing has
-- written the table yet, and the end of the next run fills it.
--
-- Re-runnable: the column is added and dropped only where it is still due.

BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE experience_websites ADD COLUMN IF NOT EXISTS languages varchar(16)[] NOT NULL;
ALTER TABLE experience_websites DROP CONSTRAINT IF EXISTS experience_websites_name_a_language;
ALTER TABLE experience_websites ADD CONSTRAINT experience_websites_name_a_language CHECK (cardinality(languages) > 0);
ALTER TABLE experience_websites DROP COLUMN IF EXISTS language;

COMMIT;
