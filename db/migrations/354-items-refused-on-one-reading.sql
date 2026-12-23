-- 354-items-refused-on-one-reading.sql
--
-- An item a part of a World Heritage site holds by its number is refused as another place only where
-- Jev is sure of it twice, the second time told every name the item has (#1944, ADR-0305). The first
-- run refused on one reading, and three of its twelve refusals were wrong for want of an alias. This
-- lifts the catalogue's refusals written so, for the next World Heritage run to give the item by its
-- number and ask both questions. A curator's refusal stays, and so does the catalogue's where the
-- part holds an item: the right one it has found since, or the refused one a pass has yet to take off.
--
-- Re-runnable: a refusal written on two readings is left.

BEGIN;

DELETE FROM experience_component_item_proposals refused
 USING source_records rec
 WHERE rec.id = refused.record_id
   AND refused.basis = 'own_number' AND refused.answer = 'refused' AND refused.answered_by_catalogue
   AND refused.taken_back_at IS NULL
   AND COALESCE(cardinality(rec.wikidata_items), 0) = 0
   AND NOT EXISTS (SELECT 1 FROM experience_component_item_suggestions again
                    WHERE again.record_id = refused.record_id AND again.wikidata_item = refused.wikidata_item
                      AND again.asked ? 'confirms');

COMMIT;
