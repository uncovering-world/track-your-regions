-- 323-a-places-shape-follows-what-it-holds.sql
--
-- A place's shape is a function of what it holds as it stands, never of the order its records,
-- parts, outline and line arrived in (ADR-0255, which narrows ADR-0218 decision 3 and ADR-0246
-- decision 3). settle_place_shapes() no longer takes the wholes a component left as a second
-- argument: what it asked of them, a none asked again as a point, is what every whole now gets.
-- What the file does:
--
--   1. refresh_part_relation(), in 01-schema.sql, which db:migrate does not re-apply, settles the
--      whole with one argument. 08-ground.sql, re-applied after this file, drops the two-argument
--      settle_place_shapes() and declares the one-argument one, with shape_rule() and the
--      default_shape() that reads it.
--   2. Nothing is written here (docs/tech/model-transition.md: no data migration). A place whose
--      shape the rule changes takes it on its next write or the next refill, and the catalogue
--      check whole-shape-drift names it until then. On the development catalogue on 2026-12-13
--      that was one place of 528 unpinned wholes: the Old town of Regensburg with Stadtamhof, held
--      none, whose parts claimed in it now lie within a walk of each other, which makes it an area.
--
-- Re-runnable: the function is replaced.

BEGIN;

-- Class (b): a place's part relation follows the records in its whole that claim it, and the whole's
-- shape follows a part whose reason changes, which the part triggers do not see.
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
    -- site leaves the pair a Wikidata statement's, and the whole is settled again by what it still
    -- holds (settle_place_shapes()).
    PERFORM settle_place_shapes(ARRAY[p_whole]);
    -- A cast makes its whole a cast group, which claims its item (place_is_cast_group(),
    -- ADR-0253), and the part triggers follow a first or a last cast on an insert or a delete only.
    IF (held = 'copy') <> (wanted = 'copy') THEN
      PERFORM refresh_place_identifiers_of(ARRAY[p_whole]);
    END IF;
  END IF;
END;
$$ LANGUAGE plpgsql;

COMMIT;
