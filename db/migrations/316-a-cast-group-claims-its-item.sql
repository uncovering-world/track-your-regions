-- 316-a-cast-group-claims-its-item.sql
--
-- A cast group claims its work's Wikidata item (#2868, ADR-0253, which narrows ADR-0203 decision 1
-- and ADR-0218 decision 14). A cast group is a serial object, a whole of its casts of the reason
-- copy with shape none, and place_is_whole() made it hold its item as referring. On the
-- development catalogue on 2026-12-13 that left the Burghers of Calais (Q978987) two places: Public
-- art's 41395 with its casts at Calais, Westminster and Stanford, and 56188, which the Monuments &
-- memorials run 1196 made on 2026-12-07 with three more cast places at the same three points,
-- since the run found no place for the item and its cast writer found no cast under its own source.
-- Maman (1581) is one place because both kinds' records came on 2026-07-26, before its casts made
-- it a serial object. What the file does:
--
--   1. place_is_cast_group(), the test of a cast group, and wikidata_identifier_claims(), whose
--      membership arm now claims a kind's own id on a cast group.
--   2. The registry follows a place that takes its first cast or loses its last
--      (place_identifiers_follow_wholes(), the function of trg_whole_identifiers_part_*), and a
--      part whose reason turns to copy or from it (refresh_part_relation()). No trigger is added.
--   3. The registry is refreshed once, for the cast groups. Nothing else is written.
--
-- On the development catalogue that turns 4 cast groups from referring to claiming: Maman then
-- identifies Q180887 and the Gates of Hell Q2003287, and the two Burghers claim Q978987 together,
-- which identifies neither until the refill (#2129) makes them one. No place is merged and no
-- record moved here.
--
-- Re-runnable: the functions are replaced, and a second refresh finds no claim left to change.

BEGIN;

-- 1. The rule.
-- Class (e): read inside the registry's derivation, place_identifier_claims(), which the
-- registry's triggers keep, in the statement that asks whether a place claims its item.
CREATE OR REPLACE FUNCTION place_is_cast_group(p_place INTEGER)
RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM experience_parts cast_of WHERE cast_of.whole_id = p_place AND cast_of.reason = 'copy')
$$;
COMMENT ON FUNCTION place_is_cast_group(INTEGER) IS 'Whether the place is a cast group: it has a part of the reason copy (ADR-0225 decision 24, ADR-0232 decision 4). Read by place_identifier_claims(), so a cast group claims a kind''s own Wikidata id though it is a serial object (ADR-0253), the readers spelling the same test inline (castGroupSql, backend/src/db/visits.ts); followed by trg_whole_identifiers_part_* and refresh_part_relation() when a place takes its first cast or loses its last.';
COMMENT ON FUNCTION place_is_whole(INTEGER) IS 'Whether the place is a serial object: it has a part and its shape is none (ADR-0203, narrowed by ADR-0218 decision 13). Read by place_identifier_claims(), so a serial object claims no Wikidata item but a cast group''s (place_is_cast_group(), ADR-0253), and by the merge and its checks; followed by trg_whole_identifiers_part_* and trg_place_identifiers_place_change when a place becomes one or stops being one.';

-- Class (e): the Wikidata arms of the registry's derivation, read by place_identifier_claims()
-- in the statement the registry's triggers refresh it with.
CREATE OR REPLACE FUNCTION wikidata_identifier_claims(p_values TEXT[])
RETURNS TABLE (experience_id INTEGER, value TEXT, basis TEXT, claims BOOLEAN)
LANGUAGE sql STABLE AS $$
  SELECT m.experience_id, m.external_id::text, 'membership',
         NOT place_is_whole(m.experience_id) OR place_is_cast_group(m.experience_id)
    FROM source_records m
    JOIN experiences e ON e.id = m.experience_id AND e.merged_into_id IS NULL
   WHERE m.external_id = ANY(p_values) AND m.external_id ~ '^Q[0-9]+$'
  UNION ALL
  SELECT m.experience_id, item, 'site-items',
         cardinality(m.wikidata_items) = 1 AND NOT place_is_whole(m.experience_id)
    FROM source_records m
    JOIN experiences e ON e.id = m.experience_id AND e.merged_into_id IS NULL
    CROSS JOIN LATERAL unnest(m.wikidata_items) AS item
   WHERE m.wikidata_items && p_values::text[] AND item = ANY(p_values)
     AND m.kind_id IS NOT NULL
  UNION ALL
  SELECT rec.experience_id, item, 'component-item',
         NOT EXISTS (SELECT 1 FROM source_records other
                       JOIN experiences other_place ON other_place.id = other.experience_id
                        AND other_place.merged_into_id IS NULL
                      WHERE other.source_id = 10 AND other.whole_id IS NOT NULL AND other.wikidata_items @> ARRAY[item]
                        AND other.experience_id <> rec.experience_id
                        AND other.source_membership = 'present')
         AND NOT place_is_whole(rec.experience_id)
    FROM source_records rec
    JOIN experiences e ON e.id = rec.experience_id AND e.merged_into_id IS NULL
    CROSS JOIN LATERAL unnest(rec.wikidata_items) AS item
   WHERE rec.source_id = 10 AND rec.whole_id IS NOT NULL
     AND rec.wikidata_items && p_values::text[] AND item = ANY(p_values)
     -- A line a curator judged gone from the list names nothing by its item.
     AND rec.source_membership = 'present'
$$;

-- 2. What follows it.
-- Class (b): the registry rows a statement on experience_parts changes, which
-- trg_whole_identifiers_part_insert and trg_whole_identifiers_part_delete keep.
CREATE OR REPLACE FUNCTION place_identifiers_follow_wholes() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  changed INTEGER[];
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- A whole all of whose parts, or all of whose casts, this statement wrote
    -- had none before it.
    changed := ARRAY(SELECT DISTINCT n.whole_id FROM new_parts n
                      WHERE NOT EXISTS (SELECT 1 FROM experience_parts held
                                         WHERE held.whole_id = n.whole_id
                                           AND held.id NOT IN (SELECT again.id FROM new_parts again)
                                           AND (n.reason <> 'copy' OR held.reason = 'copy')));
  END IF;
  IF TG_OP = 'DELETE' THEN
    changed := ARRAY(SELECT DISTINCT o.whole_id FROM old_parts o
                      WHERE NOT place_is_whole(o.whole_id)
                         OR (o.reason = 'copy' AND NOT place_is_cast_group(o.whole_id)));
  END IF;
  IF cardinality(changed) > 0 THEN
    PERFORM refresh_place_identifiers_of(changed);
  END IF;
  RETURN NULL;
END;
$$;

-- Class (b): experience_parts derived from the records in a whole, which
-- parts_follow_records() and trg_cast_part_follows_listing keep, one pair at a time.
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
    -- A cast makes its whole a cast group, which claims its item (place_is_cast_group(),
    -- ADR-0253), and the part triggers follow a first or a last cast on an insert or a delete only.
    IF (held = 'copy') <> (wanted = 'copy') THEN
      PERFORM refresh_place_identifiers_of(ARRAY[p_whole]);
    END IF;
  END IF;
END;
$$ LANGUAGE plpgsql;

-- 3. The places it changes, refreshed once.
SELECT refresh_place_identifiers_of(ARRAY(
  SELECT DISTINCT cast_of.whole_id FROM experience_parts cast_of WHERE cast_of.reason = 'copy'));

COMMIT;
