-- 346-shown-values.sql
--
-- The picture accepted of a World Heritage site is the one it shows (#3350, ADR-0287,
-- ADR-0130): on a site whose item carries several best-ranked pictures the run kept the
-- one the place held and recorded the item's first as its reading, which 345 accepted.
-- The Ancient City of Bosra shows its Nabatean pillars and its record names its columns.
-- Only the site's own record gives such a place a picture, so the shown one came from it;
-- a site whose picture a curator claimed, or another source gives, is left alone. From
-- here on a run reports the accepted picture while the item carries it
-- (withItsAcceptedPicture, backend/src/services/sync/sourceView.ts).
--
-- What every place shows is then derived for the first time by
-- db/init/17-shown-values.sql, which the runner applies after this file and which
-- settles every place once on a database that has not had it.
--
-- Re-runnable: a record whose accepted picture is the one shown is not written.

BEGIN;

UPDATE source_records r
   SET accepted_image_url = e.image_url,
       accepted_image_credit = CASE WHEN jsonb_typeof(e.metadata -> 'imageCredit') = 'object' THEN e.metadata -> 'imageCredit' END,
       updated_at = now()
  FROM experiences e
 WHERE e.id = r.experience_id AND r.source_id = 1 AND r.kind_id IS NOT NULL
   AND r.missing_since IS NULL AND r.source_membership = 'present'
   AND NOT 'image_url' = ANY (e.curated_fields)
   AND e.image_url <> '' AND r.accepted_image_url <> e.image_url
   AND NOT EXISTS (SELECT 1 FROM source_records other
                    WHERE other.experience_id = e.id AND other.id <> r.id
                      AND num_nonnulls(nullif(other.accepted_image_url, ''), nullif(other.reported_image_url, '')) > 0);

COMMIT;
