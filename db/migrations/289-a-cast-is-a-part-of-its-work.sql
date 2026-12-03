-- 289-a-cast-is-a-part-of-its-work.sql
--
-- A work cast more than once is a whole of its casts (#2652, ADR-0225 decision 24, ADR-0232
-- decision 4). Each cast is a place of its own, a part of the reason copy, through Public art's
-- record of it in the work: a record of the part_role copy, keyed by the id of the coordinate
-- statement the cast is read from (Maman's cast in Bilbao is
-- Q180887$7aa67150-4bde-58b7-c2eb-17ae6f3926e0). The work holds no coordinate and shows its
-- casts, and experiences.cast_points, which made the casts the work's own points, goes.
--
-- No data moves (docs/tech/model-transition.md): the casts the work held as points are deleted
-- with the column, and the next Public art run writes them as its parts. On the development
-- catalogue they are the points of Maman (4), the Burghers of Calais (4), the Thinker and the
-- Gates of Hell (1 each); no traveller's visit stands on those four places.
--
-- db/init/08-ground.sql, re-applied after this file, makes a whole of copies none
-- (default_shape()); this file holds what 01-schema.sql changes for a database made before it.

BEGIN;

-- Guarded on the column, so a re-run after a commit its ledger row missed finds nothing to do.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'experiences' AND column_name = 'cast_points') THEN
    DELETE FROM experience_locations el USING experiences e WHERE e.id = el.experience_id AND e.cast_points;
  END IF;
END;
$$;

ALTER TABLE experiences DROP COLUMN IF EXISTS cast_points;

ALTER TABLE experience_parts DROP CONSTRAINT IF EXISTS experience_parts_reason_check;
ALTER TABLE experience_parts ADD CONSTRAINT experience_parts_reason_check
    CHECK (reason IN ('component', 'copy', 'wikidata_part_of', 'curator'));

-- Class (b): a record's id fits its source's scheme, and a Wikidata source's record in a whole may
-- carry the id of the statement it reads the part from (a cast's coordinate statement). The legacy
-- trigger function of 01-schema.sql with that arm added.
CREATE OR REPLACE FUNCTION source_record_fits_scheme() RETURNS trigger AS $$
DECLARE
  scheme TEXT;
BEGIN
  SELECT s.id_scheme INTO scheme FROM experience_sources s WHERE s.id = NEW.source_id;
  IF NOT (source_id_fits_scheme(scheme, NEW.external_id) OR source_id_fits_scheme('curator', NEW.external_id)
          OR (NEW.whole_id IS NOT NULL AND scheme = 'wikidata'
              AND source_id_fits_scheme('wikidata-statement', NEW.external_id))) THEN
    RAISE EXCEPTION 'source record id % does not fit the % scheme of source %', NEW.external_id, scheme, NEW.source_id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Class (b): the reason the records of one pair claim, which experience_parts derives: a record of
-- the part_role copy makes the pair a cast's (reason copy), while its source still lists the cast:
-- a cast whose listing ended claims nothing, so a work whose every cast ended is no whole of copies.
-- The rule the legacy refresh_part_relation of 01-schema.sql spelled inline, with that arm added;
-- null where no record claims the pair or a curator's refuses it.
CREATE OR REPLACE FUNCTION part_claim_reason(p_whole INTEGER, p_part INTEGER) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN count(*) = 0 OR (bool_or(s.id_scheme = 'curator') AND NOT bool_or(s.id_scheme = 'curator' AND rec.admission = 'admitted'))
      THEN NULL
    WHEN bool_or(s.id_scheme = 'whc-component') THEN 'component'
    WHEN bool_or(rec.part_role = 'copy') THEN 'copy'
    WHEN bool_or(s.id_scheme = 'wikidata-statement') THEN 'wikidata_part_of'
    ELSE 'curator' END
    FROM source_records rec JOIN experience_sources s ON s.id = rec.source_id
   WHERE rec.whole_id = p_whole AND rec.experience_id = p_part
     AND (rec.part_role IS DISTINCT FROM 'copy' OR rec.missing_since IS NULL);
$$;

-- Class (b): "part of" is derived from the records that claim it; this writes the pair's row only
-- where it differs from part_claim_reason, so the triggers on experience_parts fire on a change.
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
  END IF;
END;
$$ LANGUAGE plpgsql;

COMMIT;
