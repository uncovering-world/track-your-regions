-- 307-a-shared-item-asks-a-pair-question.sql
--
-- A kind's place and a serial object that hold one Wikidata item are asked as a pair (#2126,
-- ADR-0218 decision 14): Places of worship's Khajuraho Group of Monuments and the World Heritage
-- site of that name share Q167298. The pairing pass writes the pair with found_by shared_item and
-- the item it shares, and a curator answers it one of four ways: the same group (one), a part of it
-- (part_of), the same place as one of its parts (one_with_part, naming the part), or unrelated (two).
-- The same group folds the kind's place into the serial object under a merge whose reason says so
-- (same_group), which is what lets that one merge onto a place made of parts through.
--
-- The answer and found_by columns were ten characters wide, too narrow for one_with_part and
-- shared_item. The merge_id check now lets one_with_part name the merge it ran, as one does.
--
-- db/init/01-schema.sql declares the columns and checks as they stand after this, and db:migrate
-- does not re-apply that file. No row carries a new value yet: no writer existed.

BEGIN;

-- The trigger that marks a place lying within another reads found_by, and Postgres refuses to
-- change the type of a column a trigger's WHEN names. It is dropped here and made again, as it
-- stands, by db/init/08-ground.sql, which db:migrate re-applies after the pending migrations.
DROP TRIGGER IF EXISTS trg_lies_within_answer_marks ON experience_merge_proposals;

ALTER TABLE experience_merge_proposals ALTER COLUMN found_by TYPE varchar(16);
ALTER TABLE experience_merge_proposals ALTER COLUMN answer TYPE varchar(16);

ALTER TABLE experience_merge_proposals DROP CONSTRAINT IF EXISTS experience_merge_proposals_found_by_check;
ALTER TABLE experience_merge_proposals ADD CONSTRAINT experience_merge_proposals_found_by_check
    CHECK (found_by IN ('similar', 'words', 'outline', 'within', 'shared_item'));

ALTER TABLE experience_merge_proposals DROP CONSTRAINT IF EXISTS experience_merge_proposals_answer_check;
ALTER TABLE experience_merge_proposals ADD CONSTRAINT experience_merge_proposals_answer_check
    CHECK (answer IN ('one', 'two', 'part_of', 'one_with_part'));

ALTER TABLE experience_merge_proposals DROP CONSTRAINT IF EXISTS experience_merge_proposals_check4;
ALTER TABLE experience_merge_proposals DROP CONSTRAINT IF EXISTS experience_merge_proposals_merge_id_check;
ALTER TABLE experience_merge_proposals ADD CONSTRAINT experience_merge_proposals_merge_id_check
    CHECK (merge_id IS NULL OR answer IN ('one', 'one_with_part'));

ALTER TABLE experience_merges DROP CONSTRAINT IF EXISTS experience_merges_reason_check;
ALTER TABLE experience_merges ADD CONSTRAINT experience_merges_reason_check
    CHECK (reason IN ('equal_wikidata_item', 'curator', 'same_group'));

COMMIT;
