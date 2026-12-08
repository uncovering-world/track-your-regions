-- 301-a-moved-tick-keeps-its-change.sql
--
-- A tick whose region a hierarchy edit deletes moves instead of refusing the edit (#2653, ADR-0219
-- decision 6): plainly where it still counts, and otherwise as a lighter tick that keeps the name of
-- the region it was on, the change that moved it and the regions now on that ground, which the
-- traveller is asked to choose from. db/init/12-visits.sql declares the columns, as migration 297 did
-- for a hand placement.

BEGIN;

ALTER TABLE user_visits ADD COLUMN IF NOT EXISTS former_region_name varchar(255);
ALTER TABLE user_visits ADD COLUMN IF NOT EXISTS former_change_id integer
    CONSTRAINT user_visits_former_change_id_fkey REFERENCES region_changes(id) ON DELETE SET NULL;
ALTER TABLE user_visits ADD COLUMN IF NOT EXISTS offered_region_ids integer[];
ALTER TABLE user_visits DROP CONSTRAINT IF EXISTS user_visits_asked_on_a_region;
ALTER TABLE user_visits ADD CONSTRAINT user_visits_asked_on_a_region
    CHECK (offered_region_ids IS NULL OR region_id IS NOT NULL);
ALTER TABLE user_visits DROP CONSTRAINT IF EXISTS user_visits_asked_names_its_region;
ALTER TABLE user_visits ADD CONSTRAINT user_visits_asked_names_its_region
    CHECK ((offered_region_ids IS NULL) = (former_region_name IS NULL));

COMMIT;
