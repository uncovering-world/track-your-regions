-- 332-component-item-evidence.sql
--
-- A candidate Wikidata item for a World Heritage component keeps what the item states of itself
-- (#1944): its description, its names in the other languages, what it is an instance of, what it
-- says it is part of, its heritage designations, the place it is in and its World Heritage
-- references, as the Find component items pass read them from the Wikidata subset. Jev's question
-- about the candidate reads them. The open proposals get theirs at the next pass, and until then
-- carry none. db/init/10-world-heritage.sql declares the same.
--
-- Re-runnable: the column is added only where it is not there yet.

BEGIN;

ALTER TABLE experience_component_item_proposals ADD COLUMN IF NOT EXISTS evidence jsonb;

COMMIT;
