-- 313-a-part-relation-holds-no-role.sql
--
-- experience_parts.role is a column nothing wrote (#2871): parts_follow_records() derives the relation
-- and sets no role, so every row held the default 'part', the casts of a work among them, whose reason
-- is copy. A record's role in its whole is source_records.part_role (ADR-0225 decision 24, ADR-0232
-- decision 4) and the relation's strongest claim is experience_parts.reason; a reader that took the
-- column would have called a cast of The Burghers of Calais a plain part.
--
-- Dropping the column drops its check with it. db/init/01-schema.sql no longer adds either.

BEGIN;

ALTER TABLE experience_parts DROP CONSTRAINT IF EXISTS experience_parts_role_check;
ALTER TABLE experience_parts DROP COLUMN IF EXISTS role;

COMMIT;
