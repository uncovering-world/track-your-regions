-- 360-a-placement-keeps-its-own-listings.sql
--
-- Each hand placement holds the regions of the other world views it lists its place in
-- (experience_regions.listed_region_ids, #3351, #2836), as db/init/09-placement.sql declares it. A
-- placement a curator is asked about keeps that list until the answer, so it has to be known for the
-- placements asked about today, and for the others in case an edit asks about one before it is read
-- again: it is filled from the named rows of the place, those of the views other than the placement's.
--
-- A merge that stands wrote the folded place's named rows on the survivor and noted them on its record,
-- which its undo no longer reads. So a placement that moved with a merge takes what the first such merge
-- noted for its place, and one of the survivor's own takes none of what a merge added.
--
-- The column has no default, so the table is not rewritten; the check reads it once under its lock.
-- Re-runnable: a placement that holds its list is left as it is.

BEGIN;

ALTER TABLE experience_regions
  ADD COLUMN IF NOT EXISTS listed_region_ids integer[],
  DROP CONSTRAINT IF EXISTS experience_regions_listed_by_hand,
  ADD CONSTRAINT experience_regions_listed_by_hand
    CHECK (listed_region_ids IS NULL OR assignment_type IS NOT DISTINCT FROM 'manual');

UPDATE experience_regions er
   SET listed_region_ids = ARRAY(
         SELECT n.region_id
           FROM experience_shape_regions n JOIN regions l ON l.id = n.region_id
          WHERE n.experience_id = er.experience_id AND n.basis = 'named' AND l.world_view_id <> r.world_view_id
            AND CASE WHEN carried.named IS NOT NULL THEN carried.named @> to_jsonb(n.region_id)
                     ELSE NOT EXISTS (SELECT 1 FROM experience_merges m
                                       WHERE m.survivor_id = er.experience_id AND m.undone_at IS NULL
                                         AND m.moved -> 'namedAdded' @> to_jsonb(n.region_id)) END
          ORDER BY n.region_id)
  FROM experience_regions own
  JOIN regions r ON r.id = own.region_id
  LEFT JOIN LATERAL (
    SELECT m.moved -> 'named' AS named FROM experience_merges m
     WHERE m.undone_at IS NULL AND m.moved -> 'assignments' @> to_jsonb(own.id) AND m.moved ? 'named'
     ORDER BY m.id LIMIT 1) carried ON true
 WHERE own.id = er.id AND er.assignment_type = 'manual' AND er.listed_region_ids IS NULL;

COMMIT;
