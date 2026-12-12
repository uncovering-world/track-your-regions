-- 315-an-area-with-parts-claims-its-item.sql
--
-- A record with parts claims its Wikidata item unless it has no shape of its own (#2934,
-- ADR-0218 decision 13, which narrows ADR-0203 decisions 1 and 3). Until now place_is_whole()
-- answered "has any part", so an area or a line that gained a part stopped being found by its item:
-- a later kind reading Q202494 would have made a second Canal du Midi the day the Fonserannes locks
-- became its part, and the merge that repaired it would have been refused. What the file does:
--
--   1. place_is_whole() is true for a record with a part whose shape is none, a serial object, as
--      db/init/01-schema.sql states it. place_identifier_claims() and every other reader ask it.
--   2. The registry follows a place whose shape turns to none or from it
--      (trg_place_identifiers_place_change, the trigger that followed a merge alone, widened and
--      renamed, so no trigger is added; db/init/08-ground.sql now creates it, after the shape
--      column it reads).
--   3. The registry is refreshed once, for the places with parts that are no serial object: one
--      call, so their keys are taken once, in key order. Nothing else is written.
--
-- On the development catalogue on 2026-12-12 that turns 33 rows on 33 areas with parts from
-- referring to identifying (the Historic Centre of Vienna, Place Stanislas in Nancy, Seokguram and
-- Bulguksa among them), and no item is then claimed by two live places.
--
-- Re-runnable: the function is replaced, the triggers dropped first, and a second refresh finds
-- no claim left to change.

BEGIN;

-- 1. The rule.
-- Class (e): read inside the registry's derivation, place_identifier_claims(), which the
-- registry's triggers keep, and by the merge's checks in the statement that asks them.
CREATE OR REPLACE FUNCTION place_is_whole(p_place INTEGER)
RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM experiences serial
                  WHERE serial.id = p_place AND serial.shape = 'none'
                    AND EXISTS (SELECT 1 FROM experience_parts made_of WHERE made_of.whole_id = p_place))
$$;
COMMENT ON FUNCTION place_is_whole(INTEGER) IS 'Whether the place is a serial object: it has a part and its shape is none (ADR-0203, narrowed by ADR-0218 decision 13). Read by place_identifier_claims(), so a serial object claims no Wikidata item, and by the merge and its checks; followed by trg_whole_identifiers_part_* and trg_place_identifiers_place_change when a place becomes one or stops being one.';

-- 2. The trigger that follows it.
DROP TRIGGER IF EXISTS trg_place_identifiers_place_merged ON experiences;
CREATE OR REPLACE TRIGGER trg_place_identifiers_place_change
  AFTER UPDATE ON experiences
  FOR EACH ROW
  WHEN ((OLD.merged_into_id IS NULL) IS DISTINCT FROM (NEW.merged_into_id IS NULL)
        OR (OLD.shape = 'none') IS DISTINCT FROM (NEW.shape = 'none'))
  EXECUTE FUNCTION place_identifiers_follow_place();

-- 3. The places it changes, refreshed once.
SELECT refresh_place_identifiers_of(ARRAY(
  SELECT e.id FROM experiences e
   WHERE e.merged_into_id IS NULL AND e.shape <> 'none'
     AND EXISTS (SELECT 1 FROM experience_parts made_of WHERE made_of.whole_id = e.id)));

COMMIT;
