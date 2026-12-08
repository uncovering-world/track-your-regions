-- 299-a-moved-component-settles-its-site.sql
--
-- A component whose record a curator moves to another site, while a Wikidata statement still
-- claims the pair, changes the pair's reason rather than deleting it, and no part trigger sees that
-- (#2847, ADR-0246 decision 3). refresh_part_relation() now settles the whole's shape on that
-- update, and passes it to settle_place_shapes() as a whole that lost a listed component, so a World
-- Heritage site whose last component left is shaped by the parts it keeps.
--
-- db/init/01-schema.sql declares the function, and db:migrate re-applies only the domain files, so a
-- database that holds data gets it here. The call resolves at run time against the two-argument
-- settle_place_shapes() db/init/08-ground.sql declares, which db:migrate re-applies after this file.

BEGIN;

-- Class (b): the pair of a whole and a part is derived from the source records that claim it, kept
-- by the record trigger parts_follow_records(), and the whole's shape follows the pair's reason.
CREATE OR REPLACE FUNCTION refresh_part_relation(p_whole INTEGER, p_part INTEGER) RETURNS void AS $$
DECLARE
  wanted TEXT;
  held TEXT;
BEGIN
  IF p_whole IS NULL OR p_part IS NULL OR p_whole = p_part THEN
    RETURN;
  END IF;
  wanted := part_claim_reason(p_whole, p_part);
  SELECT p.reason INTO held FROM experience_parts p WHERE p.whole_id = p_whole AND p.part_id = p_part;
  IF wanted IS NULL AND held IS NOT NULL THEN
    DELETE FROM experience_parts WHERE whole_id = p_whole AND part_id = p_part;
  ELSIF wanted IS NOT NULL AND held IS NULL THEN
    INSERT INTO experience_parts (whole_id, part_id, reason) VALUES (p_whole, p_part, wanted);
  ELSIF wanted IS DISTINCT FROM held THEN
    UPDATE experience_parts SET reason = wanted WHERE whole_id = p_whole AND part_id = p_part;
    -- A component or a cast decides the whole's shape (default_shape(), 08-ground.sql), which the
    -- part triggers settle on an insert or a delete only: a component's record moved to another
    -- site leaves the pair a Wikidata statement's, and the whole is asked again as a point, as a
    -- whole is that loses a component's pair (settle_place_shapes()).
    PERFORM settle_place_shapes(ARRAY[p_whole],
                                CASE WHEN held = 'component' AND wanted <> 'component'
                                     THEN ARRAY[p_whole] ELSE '{}'::integer[] END);
  END IF;
END;
$$ LANGUAGE plpgsql;

COMMIT;
