-- What lies within what (#2125, ADR-0232 decision 6, ADR-0225 decision 22). It reads the ground of
-- 08-ground.sql, a place's shape, pin and own outline, and writes none of it.
-- A place lies within another when it stands on the other's own ground: the Alexander Column on
-- Palace Square, the Altes Museum on Museum Island, the Curia Julia in the Roman Forum. Derived from
-- geometry, unlike "part of", which a record claims (experience_parts): a pair a part relation links
-- is never also within, since the Roland would count twice on Bremen's marketplace. A visit to the
-- inner place counts the outer as visited, read and never stored (db/visits.ts); no "k of N" counts
-- a place that only lies within.
CREATE TABLE IF NOT EXISTS experience_lies_within (
    -- The place inside: the Alexander Column; the Altes Museum; Old Faithful.
    inner_id integer NOT NULL CONSTRAINT experience_lies_within_inner_id_fkey REFERENCES experiences(id) ON DELETE CASCADE,
    -- The area it stands in, by an outline of its own: Palace Square; Museum Island.
    outer_id integer NOT NULL CONSTRAINT experience_lies_within_outer_id_fkey REFERENCES experiences(id) ON DELETE CASCADE,
    -- point: the inner's pin is inside the outer's outline; outline: the inner's own outline lies in it
    -- (99.5 % of its area or more); line: the inner's own line does (99.5 % of its length or more).
    basis    varchar(8) NOT NULL,
    CONSTRAINT experience_lies_within_pkey PRIMARY KEY (inner_id, outer_id),
    CONSTRAINT experience_lies_within_inner_id_outer_id_check CHECK (inner_id <> outer_id)
);
ALTER TABLE experience_lies_within DROP CONSTRAINT IF EXISTS experience_lies_within_basis_check;
ALTER TABLE experience_lies_within ADD CONSTRAINT experience_lies_within_basis_check
    CHECK (basis IN ('point', 'outline', 'line'));
CREATE INDEX IF NOT EXISTS idx_experience_lies_within_outer ON experience_lies_within (outer_id);
COMMENT ON TABLE experience_lies_within IS 'What lies within what (#2125, ADR-0232 decision 6): a place whose pin, outline or line is inside another place''s own outline. Derived, and written by refresh_lies_within() alone, which the near-places drain calls (drainPairing) and, for the two places of a pair a curator answered or took back, the commit (pair_answer_derives()).';

-- Class (c): geometry. How the ground of an inner place lies in an outer place's outline: point,
-- outline or line; mutual, where two outlines hold each other (99.5 % of each, the Roman Forum's
-- outline and the Historic Centre of Rome's component drawn with the same polygon), which is an
-- identity question rather than a pair; NULL where it does not lie within. An outline is never
-- within a smaller one. `by_point` says whether the place may be inner by its point: a place of an
-- area type, a whole or a component is not (lies_within_by_point()). PL/pgSQL, so an intersection
-- GEOS cannot compute (a topology error, raised as internal_error) is no pair rather than a failed
-- drain.
CREATE OR REPLACE FUNCTION lies_within_basis(shape text, pin geometry, outline geometry, line geometry,
                                             by_point boolean, outer_outline geometry) RETURNS text
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  overlap double precision;
BEGIN
  IF shape = 'area' AND outline IS NOT NULL THEN
    overlap := ST_Area(ST_Intersection(outline, outer_outline));
    IF overlap >= 0.995 * ST_Area(outline) AND overlap >= 0.995 * ST_Area(outer_outline) THEN
      RETURN 'mutual';
    END IF;
    RETURN CASE WHEN overlap >= 0.995 * ST_Area(outline) AND ST_Area(outline) <= ST_Area(outer_outline)
                THEN 'outline' END;
  END IF;
  IF shape = 'line' AND line IS NOT NULL THEN
    RETURN CASE WHEN ST_Length(ST_Intersection(outer_outline, line)) >= 0.995 * ST_Length(line) THEN 'line' END;
  END IF;
  IF shape = 'point' AND by_point AND pin IS NOT NULL AND ST_Intersects(outer_outline, pin) THEN
    RETURN 'point';
  END IF;
  RETURN NULL;
EXCEPTION WHEN internal_error THEN
  RETURN NULL;
END;
$$;

-- Class (b): whether a place may lie within another by its point alone (ADR-0232 decision 6). Not a
-- place of an area type, which is an area a traveller is inside whether or not its outline is held:
-- a World Heritage site, an archaeological site, a square (Deir el-Bahari's point in Hatshepsut's
-- temple, Pumapunku's in Tiwanaku, Saint Isaac's Square's in the Historic Centre of Saint
-- Petersburg). Not a whole, whose point stands for parts elsewhere, nor a component of a serial
-- site, which is shown on its whole's card.
CREATE OR REPLACE FUNCTION lies_within_by_point(place integer) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT NOT EXISTS (SELECT 1 FROM source_records r
                      WHERE r.experience_id = place AND r.kind_id IS NOT NULL
                        AND (r.source_id = 1 OR (r.kind_id = 5 AND r.type = 'site') OR r.type = 'square'))
     AND NOT EXISTS (SELECT 1 FROM experience_parts p WHERE p.whole_id = place)
     AND NOT EXISTS (SELECT 1 FROM experience_parts p WHERE p.part_id = place AND p.reason = 'component')
$$;

-- Class (b): whether a place's outline may hold others: an area by its own outline (shape area, so
-- never a buffer zone, outline_makes_an_area(); and standing on it, so it gave its coordinate up,
-- place_ground(): the Pergamon Altar keeps its point in Berlin under an outline of Pergamon),
-- folded into no other place, and offered to a reader by a kind (place_offered()) or as a leaf of
-- a whole a reader is shown: shown by that whole (whole_leaves.offered), and the whole offered by a
-- kind, as leafOfferedSql (backend/src/db/readerPredicates.ts) asks it. A leaf's row names every
-- whole above it, so a pond of an Oshino Hakkai no kind holds is shown by Fujisan; a component of a
-- site every kind record of which was refused is shown by none, and holds nothing. PL/pgSQL, so
-- place_offered(), made in 09-placement.sql after this file, is read at call time.
CREATE OR REPLACE FUNCTION lies_within_outer(place integer) RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
BEGIN
  RETURN EXISTS (SELECT 1 FROM experiences o
                  WHERE o.id = place AND o.boundary IS NOT NULL AND o.shape = 'area' AND o.location IS NULL
                    AND o.merged_into_id IS NULL)
     AND (place_offered(place)
          OR EXISTS (SELECT 1 FROM whole_leaves wl
                      WHERE wl.leaf_id = place AND wl.offered AND place_offered(wl.whole_id)));
END;
$$;

-- Class (b): the pairs of the places `places` (NULL for every place) as geometry gives them, from
-- either end, mutual ones among them: the inner's ground tested against every outline that holds a
-- point of it, through the outlines' and the pins' spatial indexes. A place that kept its
-- coordinate stands on it, whatever outline or line it holds, so it is tested by its point.
CREATE OR REPLACE FUNCTION lies_within_candidates(places integer[])
RETURNS TABLE (inner_id integer, outer_id integer, basis text)
LANGUAGE plpgsql STABLE AS $$
BEGIN
  RETURN QUERY
  WITH near AS (
    -- the places as inner places, against every outline that touches their ground
    SELECT i.id AS i_id, o.id AS o_id
      FROM experiences i JOIN experiences o
        ON o.boundary IS NOT NULL AND o.id <> i.id
       AND ST_Intersects(o.boundary, CASE WHEN i.location IS NOT NULL THEN i.pin
                                          WHEN i.shape = 'area' THEN i.boundary WHEN i.shape = 'line' THEN i.path
                                          ELSE i.pin END)
     WHERE (places IS NULL OR i.id = ANY (places)) AND i.merged_into_id IS NULL AND i.shape <> 'none'
    UNION
    -- the places as outer places, against every ground their outline touches
    SELECT i.id, o.id
      FROM experiences o JOIN experiences i
        ON i.id <> o.id AND i.merged_into_id IS NULL AND i.shape <> 'none'
       AND (ST_Intersects(o.boundary, i.pin) OR (i.boundary IS NOT NULL AND ST_Intersects(o.boundary, i.boundary))
            OR (i.path IS NOT NULL AND ST_Intersects(o.boundary, i.path)))
     WHERE places IS NOT NULL AND o.id = ANY (places) AND o.boundary IS NOT NULL
  )
  SELECT n.i_id, n.o_id, b.basis
    FROM near n
    JOIN experiences i ON i.id = n.i_id
    JOIN experiences o ON o.id = n.o_id
   CROSS JOIN LATERAL (SELECT lies_within_basis(CASE WHEN i.location IS NULL THEN i.shape ELSE 'point' END,
                                                i.pin, i.boundary, i.path,
                                                i.location IS NOT NULL AND lies_within_by_point(i.id), o.boundary) AS basis) b
   WHERE b.basis IS NOT NULL AND lies_within_outer(o.id);
END;
$$;

-- Class (b): rewrites the rows of the places `places` (NULL: every place) to what geometry gives,
-- writing only what differs, and answers how many rows it wrote or removed. Left out:
-- - a mutual pair, which the near-places pass asks as one place or two (found_by outline);
-- - a pair a part relation links, either way: the Roland is a part of Bremen's marketplace;
-- - a pair the near-places pass holds open, merged or answered part of, since whether two places
--   are one is asked before either lies within the other;
-- - a pair a curator answered two places on a question of lying within (found_by within, the
--   curator's "Not within it") or of one outline (found_by outline): one store of a pair's
--   answers (ADR-0225 decision 22). A pair two places only because their names are alike still
--   lies within: Saint Basil's Cathedral on Red Square, in the Kremlin and Red Square site.
-- The near-places drain calls it after it has written its proposals (drainPairing), over the
-- places it pairs again, so a change of a pin, an outline, a part, an offer or an answer reaches
-- it the way it reaches the pairing.
CREATE OR REPLACE FUNCTION refresh_lies_within(places integer[]) RETURNS integer
LANGUAGE sql AS $$
  WITH wanted AS MATERIALIZED (
    SELECT c.inner_id, c.outer_id, c.basis
      FROM lies_within_candidates(places) c
     WHERE c.basis <> 'mutual'
       AND NOT EXISTS (SELECT 1 FROM experience_parts p
                        WHERE (p.whole_id, p.part_id) IN ((c.outer_id, c.inner_id), (c.inner_id, c.outer_id)))
       AND NOT EXISTS (SELECT 1 FROM experience_merge_proposals q
                        WHERE q.place_a = LEAST(c.inner_id, c.outer_id) AND q.place_b = GREATEST(c.inner_id, c.outer_id)
                          AND (q.answer IS NULL OR q.answer IN ('one', 'part_of')
                               OR (q.answer = 'two' AND q.found_by IN ('within', 'outline'))))
  ), gone AS (
    DELETE FROM experience_lies_within lw
     WHERE (places IS NULL OR lw.inner_id = ANY (places) OR lw.outer_id = ANY (places))
       AND NOT EXISTS (SELECT 1 FROM wanted w WHERE w.inner_id = lw.inner_id AND w.outer_id = lw.outer_id)
    RETURNING 1
  ), moved AS (
    UPDATE experience_lies_within lw SET basis = w.basis
      FROM wanted w
     WHERE w.inner_id = lw.inner_id AND w.outer_id = lw.outer_id AND w.basis <> lw.basis
    RETURNING 1
  ), added AS (
    INSERT INTO experience_lies_within (inner_id, outer_id, basis)
    SELECT w.inner_id, w.outer_id, w.basis FROM wanted w
     WHERE NOT EXISTS (SELECT 1 FROM experience_lies_within lw WHERE lw.inner_id = w.inner_id AND lw.outer_id = w.outer_id)
    ON CONFLICT (inner_id, outer_id) DO NOTHING
    RETURNING 1
  )
  SELECT ((SELECT count(*) FROM gone) + (SELECT count(*) FROM moved) + (SELECT count(*) FROM added))::integer;
$$;

-- Class (b): what lies within what follows the inputs the pairing does not read, marking the places
-- for the drain that refreshes it (place_pin_marks_pairing() marks the ground): a kind record's
-- type, which says whether a place may lie within another by its point (a square may not), and a
-- pair's answer, which keeps the pair apart or gives it back. One function for each table, since each reads its own table's columns.
CREATE OR REPLACE FUNCTION lies_within_type_mark() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO experience_pairing_due (experience_id) VALUES (NEW.experience_id)
  ON CONFLICT (experience_id) DO UPDATE SET marked_at = now();
  RETURN NULL;
END;
$$;

-- Class (b): the pair's two places, for an answer given or taken back, and for a pair asked on one
-- outline: an open pair lies within nothing, and its answer says whether it may.
CREATE OR REPLACE FUNCTION lies_within_answer_mark() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO experience_pairing_due (experience_id) VALUES (NEW.place_a), (NEW.place_b)
  ON CONFLICT (experience_id) DO UPDATE SET marked_at = now();
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_lies_within_type_marks ON source_records;
CREATE TRIGGER trg_lies_within_type_marks
    AFTER UPDATE OF type ON source_records
    FOR EACH ROW WHEN (NEW.kind_id IS NOT NULL AND OLD.type IS DISTINCT FROM NEW.type)
    EXECUTE FUNCTION lies_within_type_mark();

DROP TRIGGER IF EXISTS trg_lies_within_answer_marks ON experience_merge_proposals;
CREATE TRIGGER trg_lies_within_answer_marks
    AFTER INSERT OR UPDATE OF answer ON experience_merge_proposals
    FOR EACH ROW WHEN (NEW.answer IS NOT NULL OR NEW.taken_back_at IS NOT NULL OR NEW.found_by IN ('within', 'outline'))
    EXECUTE FUNCTION lies_within_answer_mark();
