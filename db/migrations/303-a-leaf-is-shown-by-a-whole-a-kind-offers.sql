-- 303-a-leaf-is-shown-by-a-whole-a-kind-offers.sql
--
-- A leaf with no passed kind record of its own was listed as offered in its regions wherever a
-- whole showed it, whether or not any reader is shown that whole (#2862, ADR-0232 decision 5): the
-- casts of The Burghers of Calais and of The Gates of Hell, whose works wait for a curator, held 21
-- such rows on the development database. place_region_holders() now asks that a kind offer the whole
-- too, as leafOfferedSql and lies_within_outer() do, and the record triggers refresh a whole's
-- leaves when its gate changes.
--
-- db:migrate re-applies db/init/09-placement.sql after this file, which declares both; the rows are
-- rewritten here, so the function they are rewritten by is declared here first, as the domain file
-- declares it. The leaf trigger now takes the keys the region refresh will take before its own, and
-- db/init/01-schema.sql, which db:migrate does not re-apply, declares it, so a database that holds
-- data gets it here.

BEGIN;

-- Class (b): the holders of the places' rows, each with whether a reader is shown it, as
-- db/init/09-placement.sql declares it, which says why.
CREATE OR REPLACE FUNCTION place_region_holders(places integer[])
RETURNS TABLE (place_id integer, member_id integer, visible boolean)
LANGUAGE sql STABLE AS $$
  SELECT e.id, e.id, place_offered(e.id)
                     OR EXISTS (SELECT 1 FROM whole_leaves shown
                                 WHERE shown.leaf_id = e.id AND shown.offered AND place_offered(shown.whole_id))
    FROM experiences e WHERE e.id = ANY(places) AND e.merged_into_id IS NULL
  UNION ALL
  SELECT wl.whole_id, wl.leaf_id, wl.offered
    FROM whole_leaves wl
    JOIN experiences leaf ON leaf.id = wl.leaf_id AND leaf.merged_into_id IS NULL
   WHERE wl.whole_id = ANY(places)
$$;

-- Class (b): the places and the leaves of those that are wholes, as db/init/09-placement.sql
-- declares it, which says why: the trigger below calls it, and a later migration of the same batch
-- may write a record before db:migrate re-applies that file.
CREATE OR REPLACE FUNCTION with_leaves(places integer[]) RETURNS integer[]
LANGUAGE sql STABLE AS $$
  SELECT ARRAY(SELECT unnest(places) UNION SELECT wl.leaf_id FROM whole_leaves wl WHERE wl.whole_id = ANY(places))
$$;

-- Class (b): a record's leaves and regions, refreshed in one key order, as db/init/01-schema.sql
-- declares it, which says why; lock_place_regions() is 09-placement.sql's already, read at call time.
CREATE OR REPLACE FUNCTION whole_leaves_follow_records() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  places INTEGER[];
  gated INTEGER[] := '{}';
BEGIN
  IF TG_OP = 'INSERT' THEN
    places := ARRAY(SELECT DISTINCT n.experience_id FROM new_records n);
    gated := ARRAY(SELECT DISTINCT n.experience_id FROM new_records n WHERE n.kind_id IS NOT NULL);
  END IF;
  IF TG_OP = 'UPDATE' THEN
    places := ARRAY(
      SELECT x.place FROM old_records o JOIN new_records n ON n.id = o.id
       CROSS JOIN LATERAL (VALUES (o.experience_id), (n.experience_id)) AS x(place)
       WHERE (o.experience_id, o.whole_id, o.admission, o.curation_state, o.source_membership)
             IS DISTINCT FROM (n.experience_id, n.whole_id, n.admission, n.curation_state, n.source_membership));
    gated := ARRAY(
      SELECT x.place FROM old_records o JOIN new_records n ON n.id = o.id
       CROSS JOIN LATERAL (VALUES (o.experience_id), (n.experience_id)) AS x(place)
       WHERE (o.kind_id IS NOT NULL OR n.kind_id IS NOT NULL)
         AND (o.experience_id, o.kind_id, o.curation_state, o.admission)
             IS DISTINCT FROM (n.experience_id, n.kind_id, n.curation_state, n.admission));
  END IF;
  IF TG_OP = 'DELETE' THEN
    places := ARRAY(SELECT DISTINCT o.experience_id FROM old_records o);
    gated := ARRAY(SELECT DISTINCT o.experience_id FROM old_records o WHERE o.kind_id IS NOT NULL);
  END IF;
  places := ARRAY(SELECT DISTINCT p.part_id FROM experience_parts p WHERE p.part_id = ANY(places));
  IF cardinality(gated) > 0 THEN
    PERFORM lock_place_regions(with_leaves(gated) || places);
  END IF;
  IF cardinality(places) > 0 THEN
    PERFORM refresh_whole_leaves(places);
  END IF;
  RETURN NULL;
END;
$$;

-- The leaves a whole shows while no kind offers the whole, and the wholes above them: the places
-- whose rows the old rule listed for readers who are shown none of them.
SELECT refresh_place_regions(ARRAY(
  SELECT DISTINCT wl.leaf_id FROM whole_leaves wl
   WHERE wl.offered AND NOT place_offered(wl.whole_id)));

COMMIT;
