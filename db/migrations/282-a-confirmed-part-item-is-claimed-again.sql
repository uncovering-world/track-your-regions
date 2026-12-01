-- 282-a-confirmed-part-item-is-claimed-again.sql
--
-- Mends the half of one decision that migration 277 left behind (#2708). A curator who confirms a
-- World Heritage component's Wikidata item writes two things at once: the answer on the candidate
-- (experience_component_item_proposals.answer = 'accepted') and the item with its claim on the
-- record of the point's list line (source_records.wikidata_items, with 'wikidata_items' among its
-- curated_fields; claimPointItem in experienceLocationWriter.ts). 277 emptied every claim list and
-- kept the answers. The next World Heritage run then read the item as its own: a reference that
-- Wikidata numbers under another inscription (Weiße Stadt is 1239bis-005 on the list and 1239-005
-- on its item, Q251873) resolves to none, so the run took the item off the record and proposed to
-- empty the part's picture, credit and subtitle. The component item finder keeps an answered
-- candidate and never asks it again, so nothing would ever put the item back.
--
-- This is not a curator decision carried over (#2586): the answer is a live row of this database,
-- and the record is set to what that row already says. Each point whose candidate is accepted gets
-- the item and the claim on the record it reads as its line's. A take-back clears the answer, so
-- an accepted candidate is a standing confirmation, including one a curator confirmed again by
-- hand after taking it back, whose take-back mark stays. The record is picked the way
-- pointRecordSql (db/placePoints.ts) picks it: the part's record in its whole under the point's
-- reference (case aside), else the earliest whole's, or the site's record of its own line under
-- its own reference. A database with no answered candidate, a fresh one among them, is left as it
-- is.
--
-- The picture, credit and subtitle the run emptied on parts nobody had read are not written here:
-- they are what the item gives its part, read from Wikidata and Commons when the item is
-- confirmed, and a migration reads neither.

BEGIN;

WITH confirmed AS (
  SELECT DISTINCT ON (line.id) line.id AS record_id, answered.wikidata_item
    FROM experience_component_item_proposals answered
    JOIN experience_locations point ON point.id = answered.location_id
    CROSS JOIN LATERAL (
      SELECT own.id
        FROM source_records own
       WHERE own.experience_id = point.experience_id
         AND own.source_id = 10 AND own.whole_id IS NOT NULL
         AND (own.whole_id <> own.experience_id OR lower(own.external_id) = lower(point.external_ref))
       ORDER BY (lower(own.external_id) = lower(point.external_ref)) IS TRUE DESC, own.whole_id
       LIMIT 1
    ) line
   WHERE answered.answer = 'accepted'
   ORDER BY line.id, answered.answered_at DESC, answered.id DESC
)
UPDATE source_records rec
   SET wikidata_items = ARRAY[confirmed.wikidata_item]::text[],
       curated_fields = CASE WHEN 'wikidata_items' = ANY(rec.curated_fields) THEN rec.curated_fields
                             ELSE array_append(rec.curated_fields, 'wikidata_items'::varchar) END,
       updated_at = NOW()
  FROM confirmed
 WHERE rec.id = confirmed.record_id
   AND (rec.wikidata_items IS DISTINCT FROM ARRAY[confirmed.wikidata_item]::text[]
        OR NOT ('wikidata_items' = ANY(rec.curated_fields)));

COMMIT;
