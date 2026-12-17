-- 333-component-reference-carriers.sql
--
-- A candidate Wikidata item for a World Heritage component keeps the other items Wikidata gives
-- the component's own reference to (#1944), as the Find component items pass read them from the
-- Wikidata subset. Woerden-Centrum (1631-013) is offered Laurium Q2089258, while Q18813285 carries
-- the same reference: the card warns about such a candidate and no batch confirms it. The open
-- proposals get theirs at the next pass, and until then carry none. db/init/10-world-heritage.sql
-- declares the same.
--
-- Re-runnable: the column and its check are added only where they are not there yet.

BEGIN;

ALTER TABLE experience_component_item_proposals ADD COLUMN IF NOT EXISTS reference_carriers jsonb;
ALTER TABLE experience_component_item_proposals DROP CONSTRAINT IF EXISTS experience_component_item_proposals_reference_carriers_check;
ALTER TABLE experience_component_item_proposals ADD CONSTRAINT experience_component_item_proposals_reference_carriers_check
    CHECK (jsonb_typeof(reference_carriers) = 'array');

COMMIT;
