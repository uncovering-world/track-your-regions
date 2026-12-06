-- 294-the-point-tables-go.sql
--
-- A World Heritage list line is its record in World Heritage components (#2652, ADR-0198,
-- ADR-0200): the run pairs the list's lines with a site's records and writes each record's view,
-- and a part stands where part_stands_at() puts its record's coordinate (ADR-0244). No point is
-- stored any more, and a place holds no source's id of its own (ADR-0084): a run finds a place by
-- the id on its record.
--
-- So, for a database made before it:
-- - experience_locations and experience_location_placements go, with the triggers on them, and
--   the functions that followed a point: a part's record is its gate (is_part_line_point,
--   refresh_part_record_gates, part_record_gates_follow_points, part_record_gate_follows_its_place),
--   the identifier registry follows records alone (place_identifiers_follow_point), and the run
--   pairs and parts a site in code (part_site_components);
-- - a held answer about a point (experience_held_decisions.location_id) goes: a part's field is
--   answered on its record, a place's on the place;
-- - experiences.source_id and external_id go, with their key and indexes;
-- - the functions that read a point read records (component_part_name_apart(), the site-items and
--   component-item arms of place_identifier_claims()), the curation-state guard loses its point
--   arm, and the registry follows a line's listing on its record;
-- - the registry's World Heritage items are rewritten once by the new claims.
--
-- db/init/01-schema.sql and db/init/02-gate.sql declare what this file declares.

BEGIN;

DROP TRIGGER IF EXISTS trg_part_record_gate_follows_its_place ON source_records;
DROP FUNCTION IF EXISTS part_record_gate_follows_its_place();
DROP FUNCTION IF EXISTS refresh_part_record_gates(integer[]);
DROP FUNCTION IF EXISTS is_part_line_point(integer, integer);
DROP FUNCTION IF EXISTS part_site_components(integer, integer);
DROP FUNCTION IF EXISTS component_part_name_apart(text, integer, integer);

DELETE FROM experience_held_decisions WHERE location_id IS NOT NULL;
ALTER TABLE experience_held_decisions DROP COLUMN IF EXISTS location_id;
ALTER TABLE experience_held_decisions DROP CONSTRAINT IF EXISTS experience_held_decisions_one_object;
ALTER TABLE experience_held_decisions ADD CONSTRAINT experience_held_decisions_one_object
    CHECK (num_nonnulls(record_id, treasure_id) <= 1);
ALTER TABLE experience_held_decisions DROP CONSTRAINT IF EXISTS experience_held_decisions_kind_source;
ALTER TABLE experience_held_decisions ADD CONSTRAINT experience_held_decisions_kind_source
    CHECK ((source_id IS NOT NULL) = (field = 'type' AND num_nonnulls(record_id, treasure_id) = 0));
ALTER TABLE experience_held_decisions DROP CONSTRAINT IF EXISTS experience_held_decisions_key;
ALTER TABLE experience_held_decisions ADD CONSTRAINT experience_held_decisions_key
    UNIQUE NULLS NOT DISTINCT (experience_id, record_id, treasure_id, field, source_id);

DROP TABLE IF EXISTS experience_location_placements;
DROP TABLE IF EXISTS experience_locations;
DROP FUNCTION IF EXISTS part_record_gates_follow_points();
DROP FUNCTION IF EXISTS place_identifiers_follow_point();

ALTER TABLE experiences DROP COLUMN IF EXISTS source_id;
ALTER TABLE experiences DROP COLUMN IF EXISTS external_id;

-- Class (b): as db/init/01-schema.sql declares it.
CREATE OR REPLACE FUNCTION component_part_name_apart(base TEXT, part INTEGER, site INTEGER)
RETURNS TEXT LANGUAGE plpgsql STABLE AS $$
DECLARE
  site_name TEXT;
  site_key TEXT;
  at GEOMETRY;
  namesakes GEOMETRY[];
  others GEOMETRY[];
  hint TEXT;
BEGIN
  IF base IS NULL OR site IS NULL THEN
    RETURN base;
  END IF;
  SELECT e.name INTO site_name FROM experiences e WHERE e.id = site;
  site_key := name_match_key(site_name);
  IF name_match_key(base) IS DISTINCT FROM site_key THEN
    RETURN base;
  END IF;
  SELECT COALESCE(rec.reported_location, own.pin) INTO at
    FROM experiences own
    LEFT JOIN source_records rec ON rec.experience_id = own.id AND rec.whole_id = site AND rec.source_id = 10
   WHERE own.id = part;

  -- The site's other standing lines, and among them those named like it.
  SELECT array_agg(COALESCE(sr.reported_location, sp.pin)) FILTER (WHERE name_match_key(sr.reported_name) = site_key),
         array_agg(COALESCE(sr.reported_location, sp.pin))
    INTO namesakes, others
    FROM source_records sr
    JOIN experiences sp ON sp.id = sr.experience_id
   WHERE sr.whole_id = site AND sr.source_id = 10 AND sr.experience_id <> site AND sr.experience_id <> part
     AND sr.missing_since IS NULL AND sr.refused_at IS NULL AND sr.admission <> 'refused'
     AND sr.curation_state <> 'pending' AND sp.stands_today AND sp.merged_into_id IS NULL
     AND COALESCE(sr.reported_location, sp.pin) IS NOT NULL;
  WITH own AS (
    SELECT c.division_id, c.division_name, c.depth FROM divisions_holding(at) c
     WHERE position(' ' || name_match_key(c.division_name) || ' ' IN ' ' || site_key || ' ') = 0
  ), namesake_divisions AS (
    SELECT n.ord, d.division_id FROM unnest(namesakes) WITH ORDINALITY AS n(location, ord)
      LEFT JOIN LATERAL divisions_holding(n.location) d ON true
  ), other_divisions AS (
    SELECT o.ord, d.division_id FROM unnest(others) WITH ORDINALITY AS o(location, ord)
      JOIN LATERAL divisions_holding(o.location) d ON true
  )
  SELECT COALESCE(
    -- The most general division that tells it apart: no other line named like
    -- the site in it (each such line in some division, or none can be told
    -- apart), and some other part of the site outside it.
    (SELECT own.division_name FROM own
      WHERE NOT EXISTS (SELECT 1 FROM namesake_divisions nd WHERE nd.division_id IS NULL OR nd.division_id = own.division_id)
        AND EXISTS (SELECT 1 FROM other_divisions od GROUP BY od.ord HAVING NOT bool_or(od.division_id = own.division_id))
      ORDER BY own.depth DESC LIMIT 1),
    -- The only line named like the site, whose divisions all hold its other
    -- parts too: where it is, as locally as the divisions say.
    (SELECT own.division_name FROM own WHERE namesakes IS NULL ORDER BY own.depth LIMIT 1))
    INTO hint;
  RETURN CASE WHEN hint IS NULL THEN site_name ELSE site_name || ' (' || hint || ')' END;
END;
$$;

-- Class (b): as db/init/01-schema.sql declares it.
CREATE OR REPLACE FUNCTION wikidata_identifier_claims(p_values TEXT[])
RETURNS TABLE (experience_id INTEGER, value TEXT, basis TEXT, claims BOOLEAN)
LANGUAGE sql STABLE AS $$
  SELECT m.experience_id, m.external_id::text, 'membership', NOT place_is_whole(m.experience_id)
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

-- Class (b): as db/init/01-schema.sql declares it.
CREATE OR REPLACE FUNCTION whc_identifier_claims(p_values TEXT[])
RETURNS TABLE (experience_id INTEGER, value TEXT, basis TEXT, claims BOOLEAN)
LANGUAGE sql STABLE AS $$
  SELECT m.experience_id, m.external_id::text, 'membership', true
    FROM source_records m
    JOIN experiences e ON e.id = m.experience_id AND e.merged_into_id IS NULL
   WHERE m.source_id = 1 AND m.external_id = ANY(p_values)
  UNION ALL
  SELECT rec.experience_id, rec.external_id::text, 'component',
         NOT EXISTS (SELECT 1 FROM source_records other
                       JOIN experiences other_part ON other_part.id = other.experience_id
                        AND other_part.merged_into_id IS NULL
                      WHERE other.source_id = 10 AND other.whole_id IS NOT NULL AND other.whole_id <> other.experience_id
                        AND other.external_id = rec.external_id AND other.experience_id <> rec.experience_id)
    FROM source_records rec
    JOIN experiences e ON e.id = rec.experience_id AND e.merged_into_id IS NULL
   -- A site's record of its own line (ADR-0200) names the site by its site's
   -- number, which its World Heritage membership already carries.
   WHERE rec.source_id = 10 AND rec.whole_id IS NOT NULL AND rec.whole_id <> rec.experience_id
     AND rec.external_id = ANY(p_values)
$$;

-- Class (b): as db/init/01-schema.sql declares it.
CREATE OR REPLACE FUNCTION place_identifier_claims(p_scheme TEXT, p_values TEXT[])
RETURNS TABLE (experience_id INTEGER, value TEXT, basis TEXT, claims BOOLEAN)
LANGUAGE sql STABLE AS $$
  SELECT * FROM wikidata_identifier_claims(p_values) WHERE p_scheme = 'wikidata'
  UNION ALL
  SELECT * FROM whc_identifier_claims(p_values) WHERE p_scheme = 'whc'
  UNION ALL
  -- A curator's word (ADR-0143 decision 5): identifies claims whether or not a
  -- column carries the value; refers carries it without claiming; removed is
  -- applied by place_identifiers_expected(), which drops the row.
  SELECT v.experience_id, v.value::text, 'curator', v.verdict = 'identifies'
    FROM place_identifier_verdicts v
    JOIN experiences e ON e.id = v.experience_id AND e.merged_into_id IS NULL
   WHERE v.scheme = p_scheme AND v.value = ANY(p_values) AND v.verdict IN ('identifies', 'refers')
$$;

-- Class (b): as db/init/01-schema.sql declares it.
CREATE OR REPLACE FUNCTION guard_curation_state_move() RETURNS TRIGGER AS $$
DECLARE
  allowed BOOLEAN;
BEGIN
  allowed := CASE TG_TABLE_NAME
    WHEN 'source_records' THEN (OLD.curation_state, NEW.curation_state) IN
      (('pending', 'verified'), ('auto', 'verified'), ('verified', 'auto'))
    WHEN 'treasures' THEN (OLD.curation_state, NEW.curation_state) IN
      (('pending', 'verified'))
    WHEN 'experience_treasures' THEN (OLD.curation_state, NEW.curation_state) IN
      (('pending', 'verified'), ('auto', 'pending'))
    ELSE FALSE
  END;
  IF NOT allowed THEN
    RAISE EXCEPTION 'curation_state may not move from % to % on %', OLD.curation_state, NEW.curation_state, TG_TABLE_NAME
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE TRIGGER trg_place_identifiers_membership_update
  AFTER UPDATE OF experience_id, source_id, external_id, wikidata_items, source_membership ON source_records
  FOR EACH ROW
  WHEN ((OLD.experience_id, OLD.source_id, OLD.external_id, OLD.wikidata_items)
        IS DISTINCT FROM (NEW.experience_id, NEW.source_id, NEW.external_id, NEW.wikidata_items)
        OR (NEW.whole_id IS NOT NULL AND OLD.source_membership IS DISTINCT FROM NEW.source_membership))
  EXECUTE FUNCTION place_identifiers_follow_membership();

-- The registry's World Heritage items, by the claims above.
SELECT refresh_place_identifiers('wikidata', ARRAY(
  SELECT DISTINCT item FROM source_records rec CROSS JOIN LATERAL unnest(rec.wikidata_items) AS item
   WHERE rec.source_id IN (1, 10)));

COMMIT;
