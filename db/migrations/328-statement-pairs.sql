-- 328-statement-pairs.sql
--
-- A pair the near-places pass finds by a Wikidata part statement (#3073,
-- ADR-0259): a place whose item states P361 "part of" toward an item of a
-- place that has parts, or whose item that place's states P527 "has part"
-- toward, is asked whatever the names and the distance, and keeps the
-- statement it was found by. Hadrian's Wall states P361 toward the Frontiers
-- of the Roman Empire, which no near rule pairs.
-- db/init/01-schema.sql declares the same column and checks.
--
-- Answers no pair: the pairing rule's version moves to 11 with this change,
-- and the first drain pairs the catalogue again (ADR-0150 decision 5).
-- A pair a curator's no to lying within takes over keeps its statement,
-- so the check asks the statement of a statement pair only, and taking
-- that no back gives the pair its statement again. A pair one item
-- proposed keeps its item the same way: its check, which asked that no
-- other pair carry one, refused the no on such a pair answered unrelated.
-- And the pairing records the Wikidata subset build whose part statements it
-- last read: a build adds and drops statements without marking a place, so a
-- newer one has the next drain pair the places of every statement pair again.
--
-- And a whole's "k of N" counts the places its list names, stored (ADR-0259
-- decision 5): whole_counted_places, walked down the component and copy parts
-- only, through a part of shape none and stopping at a part with a shape of
-- its own, never a part a Wikidata statement or a curator claims, which the
-- pairs this pass answers add. The Old City of Dubrovnik keeps its two places
-- when Wikidata statements put churches inside its old town. Written by
-- refresh_whole_leaves() beside whole_leaves; this file declares the table,
-- place_descendants() and refresh_whole_leaves() as db/init/01-schema.sql does,
-- and whole_counted_expected() and refresh_whole_counted() as
-- db/init/09-placement.sql does, since the
-- refresh it ends with reads it before the domain files are re-applied, which
-- add the trigger that follows a part's shape (trg_place_leaves_shape,
-- db/init/08-ground.sql). It ends by rewriting every whole's rows.
--
-- Re-runnable: each column and the table are added where they are not there
-- yet, each check is dropped before it is added, and the refresh writes only
-- what differs.

BEGIN;

ALTER TABLE experience_merge_proposals ADD COLUMN IF NOT EXISTS found_statement JSONB;
ALTER TABLE experience_pairing_rule ADD COLUMN IF NOT EXISTS statements_build_id INTEGER;

ALTER TABLE experience_merge_proposals DROP CONSTRAINT IF EXISTS experience_merge_proposals_found_by_check;
ALTER TABLE experience_merge_proposals ADD CONSTRAINT experience_merge_proposals_found_by_check
    CHECK (found_by IN ('similar', 'words', 'outline', 'within', 'shared_item', 'statement'));

ALTER TABLE experience_merge_proposals DROP CONSTRAINT IF EXISTS experience_merge_proposals_found_statement_check;
ALTER TABLE experience_merge_proposals ADD CONSTRAINT experience_merge_proposals_found_statement_check
    CHECK ((found_by <> 'statement' OR found_statement IS NOT NULL)
           AND (found_statement IS NULL OR (found_statement->>'partId')::int IN (place_a, place_b)));

ALTER TABLE experience_merge_proposals DROP CONSTRAINT IF EXISTS experience_merge_proposals_found_by_shared_item_check;
ALTER TABLE experience_merge_proposals ADD CONSTRAINT experience_merge_proposals_found_by_shared_item_check
    CHECK (found_by <> 'shared_item' OR shared_item IS NOT NULL);

-- A whole's counted places (ADR-0259 decision 5), as db/init/01-schema.sql declares them.
CREATE TABLE IF NOT EXISTS whole_counted_places (
    whole_id INTEGER NOT NULL,
    place_id INTEGER NOT NULL REFERENCES experiences(id) ON DELETE CASCADE,
    leaf_id INTEGER NOT NULL,
    PRIMARY KEY (whole_id, place_id, leaf_id),
    FOREIGN KEY (whole_id, leaf_id) REFERENCES whole_leaves (whole_id, leaf_id) ON DELETE CASCADE,
    CHECK (whole_id <> place_id)
);
CREATE INDEX IF NOT EXISTS idx_whole_counted_places_place ON whole_counted_places(place_id);
COMMENT ON TABLE whole_counted_places IS 'The places a whole''s k of N counts (ADR-0259 decision 5): the places the World Heritage list names for a site in the whole''s line, or a cast group''s casts, walked over the component and copy parts only, through a part of shape none and stopping at a part with a shape of its own; never a part a Wikidata statement or a curator claims (ADR-0246 decision 3). One row per counted place and leaf of the whole that stands for it. Written by refresh_whole_counted() alone, which refresh_whole_leaves() calls once it has written whole_leaves.';

-- Class (c): the places below the places named, as db/init/01-schema.sql declares it.
CREATE OR REPLACE FUNCTION place_descendants(places INTEGER[]) RETURNS SETOF INTEGER
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE down (place_id, path) AS (
    SELECT prt.part_id, ARRAY[prt.whole_id, prt.part_id]
      FROM experience_parts prt WHERE prt.whole_id = ANY(places)
    UNION ALL
    SELECT prt.part_id, down.path || prt.part_id
      FROM down JOIN experience_parts prt ON prt.whole_id = down.place_id
     WHERE NOT prt.part_id = ANY(down.path) AND cardinality(down.path) <= 8)
  SELECT DISTINCT down.place_id FROM down
$$;
COMMENT ON FUNCTION place_descendants(INTEGER[]) IS 'The places below these places at any depth, the places themselves left out: cycle-safe, eight levels at most. The wholes among them are what refresh_whole_leaves() rewrites the counted places of below a change, since their count reads the sites above them (ADR-0259 decision 5).';

-- Class (c): the counted places the wholes named are expected to hold, as db/init/09-placement.sql declares it.
CREATE OR REPLACE FUNCTION whole_counted_expected(wholes integer[])
RETURNS TABLE (whole_id integer, place_id integer, leaf_id integer)
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE counting AS (
    SELECT DISTINCT wl.whole_id FROM whole_leaves wl WHERE wholes IS NULL OR wl.whole_id = ANY(wholes)),
  below (whole_id, place_id, path) AS (
    SELECT counting.whole_id, prt.part_id, ARRAY[counting.whole_id, prt.part_id]
      FROM counting JOIN experience_parts prt ON prt.whole_id = counting.whole_id
    UNION ALL
    SELECT below.whole_id, prt.part_id, below.path || prt.part_id
      FROM below JOIN experience_parts prt ON prt.whole_id = below.place_id
     WHERE NOT prt.part_id = ANY(below.path) AND cardinality(below.path) <= 8),
  line (whole_id, site_id, side) AS (
    SELECT counting.whole_id, counting.whole_id, 'self' FROM counting
    UNION
    SELECT counting.whole_id, up.place_id, 'above'
      FROM counting CROSS JOIN LATERAL place_ancestors(ARRAY[counting.whole_id]) AS up(place_id)
    UNION
    SELECT below.whole_id, below.place_id, 'below' FROM below),
  walk (whole_id, site_id, side, place_id, path) AS (
    SELECT line.whole_id, line.site_id, line.side, prt.part_id, ARRAY[line.site_id, prt.part_id]
      FROM line JOIN experience_parts prt ON prt.whole_id = line.site_id
     WHERE prt.reason = 'component' OR (prt.reason = 'copy' AND line.side = 'self')
    UNION ALL
    SELECT walk.whole_id, walk.site_id, walk.side, prt.part_id, walk.path || prt.part_id
      FROM walk JOIN experience_parts prt ON prt.whole_id = walk.place_id AND prt.reason = 'component'
     WHERE (SELECT through.shape FROM experiences through WHERE through.id = walk.place_id) = 'none'
       AND NOT prt.part_id = ANY(walk.path) AND cardinality(walk.path) <= 8),
  counted AS (
    SELECT DISTINCT walk.whole_id, walk.place_id FROM walk
     WHERE walk.place_id <> walk.whole_id
       AND ((SELECT stop.shape FROM experiences stop WHERE stop.id = walk.place_id) <> 'none'
            OR (SELECT true FROM experience_parts further
                 WHERE further.whole_id = walk.place_id AND further.reason = 'component' LIMIT 1) IS NULL)
       AND CASE walk.side
             WHEN 'above' THEN (walk.whole_id, walk.place_id) IN (SELECT below.whole_id, below.place_id FROM below)
             WHEN 'below' THEN (walk.whole_id, walk.site_id) NOT IN (SELECT reached.whole_id, reached.place_id FROM walk reached)
             ELSE true END)
  SELECT counted.whole_id, counted.place_id, wl.leaf_id
    FROM counted JOIN whole_leaves wl ON wl.whole_id = counted.whole_id AND wl.leaf_id = counted.place_id
  UNION
  SELECT counted.whole_id, counted.place_id, wl.leaf_id
    FROM counted JOIN whole_leaves own ON own.whole_id = counted.place_id
    JOIN whole_leaves wl ON wl.whole_id = counted.whole_id AND wl.leaf_id = own.leaf_id
$$;
COMMENT ON FUNCTION whole_counted_expected(integer[]) IS 'The whole_counted_places rows these wholes are expected to hold, read off their whole_leaves rows; NULL names every whole (ADR-0259 decision 5): what refresh_whole_counted() writes.';

-- Class (b): rewrites the counted places of the wholes named, as db/init/09-placement.sql declares it.
CREATE OR REPLACE FUNCTION refresh_whole_counted(wholes INTEGER[]) RETURNS INTEGER
LANGUAGE sql AS $$
  WITH expected AS MATERIALIZED (
    SELECT x.whole_id, x.place_id, x.leaf_id FROM whole_counted_expected(wholes) x
  ),
  removed AS (
    DELETE FROM whole_counted_places wc
     WHERE wc.whole_id = ANY(wholes)
       AND NOT EXISTS (SELECT 1 FROM expected x
                        WHERE x.whole_id = wc.whole_id AND x.place_id = wc.place_id AND x.leaf_id = wc.leaf_id)
    RETURNING 1
  ),
  put AS (
    INSERT INTO whole_counted_places (whole_id, place_id, leaf_id)
    SELECT x.whole_id, x.place_id, x.leaf_id FROM expected x
     WHERE NOT EXISTS (SELECT 1 FROM whole_counted_places stored
                        WHERE stored.whole_id = x.whole_id AND stored.place_id = x.place_id
                          AND stored.leaf_id = x.leaf_id)
     ORDER BY x.whole_id, x.place_id, x.leaf_id
    ON CONFLICT DO NOTHING
    RETURNING 1
  )
  SELECT ((SELECT count(*) FROM removed) + (SELECT count(*) FROM put))::integer
$$;
COMMENT ON FUNCTION refresh_whole_counted(INTEGER[]) IS 'Rewrites the whole_counted_places rows of these wholes, as whole_counted_expected() makes them from their whole_leaves rows (ADR-0259 decision 5); called by refresh_whole_leaves() alone, under its keys, once it has written the leaves.';

-- Class (b): rewrites a whole's leaves and counted places, as db/init/01-schema.sql declares it.
CREATE OR REPLACE FUNCTION refresh_whole_leaves(places INTEGER[]) RETURNS INTEGER
LANGUAGE plpgsql AS $$
DECLARE
  affected INTEGER[];
  below INTEGER[] := '{}';
  wholes INTEGER[];
  held INTEGER[] := '{}';
  wanted INTEGER[];
  place_key INTEGER;
  written INTEGER;
BEGIN
  LOOP
    IF places IS NULL THEN
      affected := ARRAY(SELECT prt.whole_id FROM experience_parts prt
                        UNION SELECT wl.whole_id FROM whole_leaves wl);
    ELSE
      affected := ARRAY(SELECT p FROM unnest(places) AS p WHERE p IS NOT NULL
                        UNION SELECT place_ancestors(places));
      below := ARRAY(SELECT d FROM place_descendants(affected) AS d
                      WHERE EXISTS (SELECT 1 FROM experience_parts prt WHERE prt.whole_id = d));
    END IF;
    wanted := ARRAY(SELECT DISTINCT p % 1024 FROM unnest(affected || below) AS p
                     WHERE NOT (p % 1024) = ANY(held) ORDER BY 1);
    EXIT WHEN cardinality(wanted) = 0;
    FOREACH place_key IN ARRAY wanted LOOP
      PERFORM pg_advisory_xact_lock(1197, place_key);
    END LOOP;
    held := held || wanted;
  END LOOP;

  -- The wholes among them, and the places that held rows and may be none now.
  wholes := ARRAY(SELECT p FROM unnest(affected) AS p
                   WHERE EXISTS (SELECT 1 FROM experience_parts prt WHERE prt.whole_id = p)
                      OR EXISTS (SELECT 1 FROM whole_leaves wl WHERE wl.whole_id = p));
  IF cardinality(wholes) = 0 THEN
    RETURN 0;
  END IF;

  WITH expected AS MATERIALIZED (
    SELECT x.whole_id, x.leaf_id, x.offered FROM whole_leaves_expected(wholes) x
  ),
  removed AS (
    DELETE FROM whole_leaves wl
     WHERE wl.whole_id = ANY(wholes)
       AND NOT EXISTS (SELECT 1 FROM expected x WHERE x.whole_id = wl.whole_id AND x.leaf_id = wl.leaf_id)
    RETURNING 1
  ),
  put AS (
    INSERT INTO whole_leaves AS wl (whole_id, leaf_id, offered)
    SELECT x.whole_id, x.leaf_id, x.offered FROM expected x
     WHERE NOT EXISTS (SELECT 1 FROM whole_leaves held
                        WHERE held.whole_id = x.whole_id AND held.leaf_id = x.leaf_id AND held.offered = x.offered)
     ORDER BY x.whole_id, x.leaf_id
    ON CONFLICT (whole_id, leaf_id) DO UPDATE SET offered = EXCLUDED.offered
     WHERE wl.offered IS DISTINCT FROM EXCLUDED.offered
    RETURNING 1
  )
  SELECT (SELECT count(*) FROM removed) + (SELECT count(*) FROM put) INTO written;

  -- The places their counts count, read off the leaves just written, of
  -- these wholes and of the wholes below them.
  RETURN written + refresh_whole_counted(ARRAY(SELECT w FROM unnest(wholes) AS w UNION SELECT b FROM unnest(below) AS b));
END;
$$;
COMMENT ON FUNCTION refresh_whole_leaves(INTEGER[]) IS 'Rewrites the whole_leaves rows of these places and of every whole above them, as whole_leaves_expected() makes them, and the whole_counted_places rows of those wholes and of every whole below them, as whole_counted_expected() makes them, under their region keys (ADR-0206, ADR-0259 decision 5); NULL names every whole. Called by the triggers that follow a part relation, a record in a whole and a place''s standing or shape.';

SELECT refresh_whole_leaves(NULL);

COMMIT;
