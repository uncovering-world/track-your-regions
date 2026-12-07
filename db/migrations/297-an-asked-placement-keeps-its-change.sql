-- 297-an-asked-placement-keeps-its-change.sql
--
-- A hand placement a region edit moved and asks about keeps the change that moved it (#2832, ADR-0219
-- decisions 6 and 7), so its card reads that change and no other: found by the region's name and the
-- time, it read another region's change where two regions of one name were retired and the first one's
-- successor was then deleted too.
--
-- db/init/09-placement.sql declares the column. A row asked about before this file keeps no change,
-- and its card shows none until the curator answers.

BEGIN;

ALTER TABLE experience_regions ADD COLUMN IF NOT EXISTS former_change_id integer
    CONSTRAINT experience_regions_former_change_id_fkey REFERENCES region_changes(id) ON DELETE SET NULL;

COMMIT;
