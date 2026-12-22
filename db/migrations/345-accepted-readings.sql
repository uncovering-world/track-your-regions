-- 345-accepted-readings.sql
--
-- What of a source's view of a place is accepted (#3350, ADR-0287): beside each
-- reported_* column of the five view fields and the picture's credit, the
-- accepted reading. 01-schema.sql declares the same columns.
--
-- The fill: every reading a record holds is accepted, except one the gate holds
-- or a curator turned down. Such a reading is told by the place not showing it, and
-- by one of these:
--   - the change rows of the run the record's pointer names file the field as held;
--   - a curator's refusal of that very value stands (experience_held_decisions);
--   - a curator claimed the field on the place, which refuses every other value.
-- Two records of a place under one Wikidata item read one thing (ADR-0085), so
-- a reading held on one is held on both: Shanti Stupa in Pokhara, in two kinds, whose
-- item lost its picture. What is accepted there is what the place shows, the value the
-- source gave before (Marble Arch, while "Marble Arch (London)" waits), and nothing
-- where the place shows none, or where the value shown is another source's or a
-- curator's own (a claimed field).
-- Only a gated source's record a curator has passed holds anything back.
--
-- No column a trigger of source_records compares is written, so no place is marked
-- for pairing, placed again or shown another value. Re-runnable: a record whose
-- accepted readings are already as the fill makes them is not written.

BEGIN;

-- The columns wait for every reader of the table and block the ones after: give up rather than queue.
SET LOCAL lock_timeout = '10s';

ALTER TABLE source_records ADD COLUMN IF NOT EXISTS accepted_name TEXT;
ALTER TABLE source_records ADD COLUMN IF NOT EXISTS accepted_subtitle TEXT;
ALTER TABLE source_records ADD COLUMN IF NOT EXISTS accepted_image_url TEXT;
ALTER TABLE source_records ADD COLUMN IF NOT EXISTS accepted_location geometry(Point, 4326);
ALTER TABLE source_records ADD COLUMN IF NOT EXISTS accepted_image_credit JSONB;
ALTER TABLE source_records ADD COLUMN IF NOT EXISTS accepted_wikipedia_url TEXT;

COMMENT ON COLUMN source_records.reported_subtitle IS 'The subtitle this record''s source last reported for the place (its view, #1246, #1795). On a part''s record of World Heritage components it is what the part''s Wikidata item gives, as are the picture, its credit and the article (writeItemReadings, backend/src/db/partFieldsWriter.ts, #3350); a site''s record of its own list line holds none of them.';
COMMENT ON COLUMN source_records.accepted_name IS 'The name of this record''s source that is accepted (ADR-0287): reported_name as a run the gate did not hold brought it, or as a curator accepted it. A held run leaves it as it was, so it is the name before the change while a curator is asked. NULL where no name of the source is accepted. An acceptance is written on every record of the place under the same Wikidata item (ADR-0085); two such records brought together by a merge may differ until the next one. Written by acceptReadings (backend/src/db/acceptedReadings.ts) and the writers of a record in a whole.';
COMMENT ON COLUMN source_records.accepted_subtitle IS 'The subtitle of this record''s source that is accepted (ADR-0287), beside reported_subtitle as accepted_name is beside reported_name.';
COMMENT ON COLUMN source_records.accepted_image_url IS 'The picture of this record''s source that is accepted (ADR-0287), beside reported_image_url as accepted_name is beside reported_name; a picture an admin''s repair put on the place is accepted before the source''s next run reports it. Its credit is accepted_image_credit.';
COMMENT ON COLUMN source_records.accepted_image_credit IS 'The credit of accepted_image_url (ADR-0287), in the shape of reported_image_credit: it is accepted with its picture, or read again for the same one.';
COMMENT ON COLUMN source_records.accepted_location IS 'The coordinate of this record''s source that is accepted (ADR-0287), beside reported_location as accepted_name is beside reported_name.';
COMMENT ON COLUMN source_records.accepted_wikipedia_url IS 'The Wikipedia article of this record''s source that is accepted (ADR-0287), beside reported_wikipedia_url as accepted_name is beside reported_name.';

-- What a part's Wikidata item gives it, on the part's records of World Heritage
-- components, which no run before this one recorded: the subtitle, the picture with
-- its credit, and the article. The part shows it, so it is read off the part:
--   - on a part in no kind, whose shown value only its item can have given;
--   - on a part in a kind, where the kind's record is of the same item and reports
--     the value shown, so the item gives it. Zacatecas, a site of its own merged with
--     a stop of the Camino Real, shows its site's article, and its record is left empty.
-- A field a curator claimed is theirs and says nothing of the item, and a part of two
-- sites is read only where its records name one item. What is left empty the next run
-- of the source writes. The statement after this one accepts what is filled here, as
-- the kind's record of the same item has it accepted where the part has one published.
WITH part_record AS (
  SELECT rec.id, part.curated_fields AS claims, rec.wikidata_items[1] AS item,
         NULLIF(part.subtitle, '') AS subtitle, NULLIF(part.image_url, '') AS image_url,
         CASE WHEN jsonb_typeof(part.metadata -> 'imageCredit') = 'object' THEN part.metadata -> 'imageCredit' END AS image_credit,
         NULLIF(part.metadata ->> 'wikipediaUrl', '') AS wikipedia_url,
         part.id AS part_id,
         EXISTS (SELECT 1 FROM source_records k WHERE k.experience_id = part.id AND k.kind_id IS NOT NULL) AS kinded
    FROM source_records rec
    JOIN experiences part ON part.id = rec.experience_id
   WHERE rec.source_id = 10 AND rec.whole_id <> rec.experience_id
     AND NOT EXISTS (SELECT 1 FROM source_records other
                      WHERE other.experience_id = rec.experience_id AND other.source_id = 10
                        AND other.whole_id <> other.experience_id
                        AND other.id <> rec.id AND other.wikidata_items IS DISTINCT FROM rec.wikidata_items)
), item_reading AS (
  SELECT p.id,
         CASE WHEN NOT 'subtitle' = ANY(COALESCE(p.claims, '{}')) AND (NOT p.kinded OR EXISTS (
                SELECT 1 FROM source_records k WHERE k.experience_id = p.part_id AND k.kind_id IS NOT NULL
                   AND k.external_id = p.item AND k.reported_subtitle = p.subtitle)) THEN p.subtitle END AS subtitle,
         NOT 'image_url' = ANY(COALESCE(p.claims, '{}')) AND (NOT p.kinded OR EXISTS (
                SELECT 1 FROM source_records k WHERE k.experience_id = p.part_id AND k.kind_id IS NOT NULL
                   AND k.external_id = p.item AND k.reported_image_url = p.image_url)) AS pictured,
         p.image_url, p.image_credit,
         CASE WHEN NOT 'metadata.wikipediaUrl' = ANY(COALESCE(p.claims, '{}')) AND (NOT p.kinded OR EXISTS (
                SELECT 1 FROM source_records k WHERE k.experience_id = p.part_id AND k.kind_id IS NOT NULL
                   AND k.external_id = p.item AND k.reported_wikipedia_url = p.wikipedia_url)) THEN p.wikipedia_url END AS wikipedia_url
    FROM part_record p
)
UPDATE source_records rec
   SET reported_subtitle = COALESCE(rec.reported_subtitle, r.subtitle),
       reported_image_url = COALESCE(rec.reported_image_url, CASE WHEN r.pictured THEN r.image_url END),
       reported_image_credit = COALESCE(rec.reported_image_credit, CASE WHEN r.pictured AND r.image_url IS NOT NULL THEN r.image_credit END),
       reported_wikipedia_url = COALESCE(rec.reported_wikipedia_url, r.wikipedia_url)
  FROM item_reading r
 WHERE r.id = rec.id
   AND ((rec.reported_subtitle IS NULL AND r.subtitle IS NOT NULL)
     OR (rec.reported_image_url IS NULL AND r.pictured AND r.image_url IS NOT NULL)
     OR (rec.reported_wikipedia_url IS NULL AND r.wikipedia_url IS NOT NULL));

WITH kind_record AS (
  SELECT m.id, m.experience_id, m.external_id, s.requires_curation AS gated,
         p.name, p.subtitle, p.image_url, p.metadata, p.location, p.curated_fields AS claims,
         m.reported_name, m.reported_subtitle, m.reported_image_url, m.reported_image_credit,
         m.reported_location, m.reported_wikipedia_url,
         (SELECT max(c.id) FROM experience_sync_changes c
           WHERE c.experience_id = m.experience_id AND c.sync_log_id = m.pending_change_sync_log_id) AS held_change
    FROM source_records m
    JOIN experiences p ON p.id = m.experience_id
    JOIN experience_sources s ON s.id = m.source_id
   WHERE m.kind_id IS NOT NULL AND m.curation_state <> 'pending'
), reading AS (
  -- One row per record and field, both sides as text; a coordinate as its WKT.
  SELECT r.id, r.experience_id, r.external_id, r.held_change, f.field, f.reported, f.shown,
         f.claim = ANY(COALESCE(r.claims, '{}')) AS claimed
    FROM kind_record r
   CROSS JOIN LATERAL (VALUES
     ('name', 'name', r.reported_name, r.name::text),
     ('subtitle', 'subtitle', r.reported_subtitle, r.subtitle::text),
     ('imageUrl', 'image_url', r.reported_image_url, r.image_url::text),
     ('metadata.imageCredit', 'image_url', r.reported_image_credit::text, (r.metadata -> 'imageCredit')::text),
     ('metadata.wikipediaUrl', 'metadata.wikipediaUrl', r.reported_wikipedia_url, r.metadata ->> 'wikipediaUrl'),
     ('location', 'location', ST_AsText(r.reported_location), ST_AsText(r.location))) AS f(field, claim, reported, shown)
   WHERE r.gated
     AND (f.reported IS DISTINCT FROM f.shown
          -- A claimed picture whose credit is not the source's is not the source's either.
          OR (f.field = 'imageUrl' AND 'image_url' = ANY(COALESCE(r.claims, '{}'))
              AND r.reported_image_credit IS DISTINCT FROM NULLIF(r.metadata -> 'imageCredit', 'null'::jsonb)))
), kept_out AS (
  SELECT g.experience_id, g.external_id, g.field, g.shown, g.claimed
    FROM reading g
   WHERE (g.claimed
          -- A coordinate within ten metres of the curator's is the same spot (ADR-0027), which no claim refuses.
          AND NOT (g.field = 'location' AND g.reported IS NOT NULL AND g.shown IS NOT NULL
                   AND ST_DistanceSphere(ST_GeomFromText(g.reported, 4326), ST_GeomFromText(g.shown, 4326)) < 10))
      OR EXISTS (SELECT 1 FROM experience_sync_change_fields cf
                  WHERE cf.change_id = g.held_change AND cf.field = g.field AND cf.held)
      OR EXISTS (SELECT 1 FROM experience_held_decisions d
                  WHERE d.experience_id = g.experience_id AND d.record_id IS NULL AND d.treasure_id IS NULL
                    AND d.field = g.field AND d.answer = 'refused'
                    AND CASE g.field
                          WHEN 'location' THEN ST_AsText(ST_SetSRID(ST_MakePoint(
                                 (d.value ->> 'lon')::float8, (d.value ->> 'lat')::float8), 4326)) = g.reported
                          WHEN 'metadata.imageCredit' THEN NULLIF(d.value, 'null'::jsonb) IS NOT DISTINCT FROM g.reported::jsonb
                          ELSE (d.value #>> '{}') IS NOT DISTINCT FROM g.reported END)
), unaccepted AS (
  -- One row per item of a place, the fields kept out by name. What the place shows
  -- is this source's earlier reading, unless a curator wrote it or a source that knows the
  -- place by another id gives that value now.
  SELECT k.experience_id, k.external_id,
         jsonb_object_agg(k.field, CASE WHEN NOT k.claimed AND NOT EXISTS (
           SELECT 1 FROM source_records o
            WHERE o.experience_id = k.experience_id AND o.external_id <> k.external_id
              -- A part's component record reads the item itself: no other source in these three.
              AND (o.kind_id IS NOT NULL OR k.field IN ('name', 'location'))
              AND CASE k.field
                    WHEN 'name' THEN o.reported_name = k.shown
                    WHEN 'subtitle' THEN o.reported_subtitle = k.shown
                    WHEN 'imageUrl' THEN o.reported_image_url = k.shown
                    WHEN 'metadata.wikipediaUrl' THEN o.reported_wikipedia_url = k.shown
                    WHEN 'location' THEN ST_AsText(o.reported_location) = k.shown
                    ELSE false END) THEN k.shown END) AS fields
    FROM kept_out k
   GROUP BY k.experience_id, k.external_id
), own AS (
  SELECT m.id, m.experience_id, m.external_id, m.wikidata_items,
         m.source_id = 10 AND m.whole_id <> m.experience_id AS of_part,
         m.kind_id IS NOT NULL AND m.curation_state <> 'pending' AND m.admission <> 'refused' AND m.reported_name IS NOT NULL AS published,
         CASE WHEN u.fields ? 'name' THEN u.fields ->> 'name' ELSE m.reported_name END AS name,
         CASE WHEN u.fields ? 'subtitle' THEN u.fields ->> 'subtitle' ELSE m.reported_subtitle END AS subtitle,
         CASE WHEN u.fields ? 'imageUrl' THEN u.fields ->> 'imageUrl' ELSE m.reported_image_url END AS image_url,
         CASE WHEN u.fields ? 'location' THEN ST_GeomFromText(u.fields ->> 'location', 4326)
              ELSE m.reported_location END AS location,
         -- The credit goes with its picture: the place's beside the picture the place shows.
         CASE WHEN u.fields ? 'imageUrl'
              THEN CASE WHEN u.fields ->> 'imageUrl' IS NOT NULL THEN p.metadata -> 'imageCredit' END
              WHEN u.fields ? 'metadata.imageCredit' THEN (u.fields ->> 'metadata.imageCredit')::jsonb
              ELSE m.reported_image_credit END AS image_credit,
         CASE WHEN u.fields ? 'metadata.wikipediaUrl' THEN u.fields ->> 'metadata.wikipediaUrl'
              ELSE m.reported_wikipedia_url END AS wikipedia_url
    FROM source_records m
    JOIN experiences p ON p.id = m.experience_id
    LEFT JOIN unaccepted u ON m.kind_id IS NOT NULL AND u.experience_id = m.experience_id AND u.external_id = m.external_id
), decided AS (
  -- What a part's item gives is asked about by the kind that reads the item, never by the site.
  SELECT DISTINCT ON (c.id) c.id, k.subtitle, k.image_url, k.image_credit, k.wikipedia_url
    FROM own c
    JOIN own k ON k.experience_id = c.experience_id AND k.published AND k.external_id = ANY(c.wikidata_items)
   WHERE c.of_part
   ORDER BY c.id, k.id
), filled AS (
  SELECT o.id, o.name, o.location,
         CASE WHEN d.id IS NULL THEN o.subtitle ELSE d.subtitle END AS subtitle,
         CASE WHEN d.id IS NULL THEN o.image_url ELSE d.image_url END AS image_url,
         CASE WHEN d.id IS NULL THEN o.image_credit ELSE d.image_credit END AS image_credit,
         CASE WHEN d.id IS NULL THEN o.wikipedia_url ELSE d.wikipedia_url END AS wikipedia_url
    FROM own o LEFT JOIN decided d ON d.id = o.id
)
UPDATE source_records m
   SET accepted_name = f.name, accepted_subtitle = f.subtitle, accepted_image_url = f.image_url,
       accepted_location = f.location, accepted_image_credit = f.image_credit, accepted_wikipedia_url = f.wikipedia_url
  FROM filled f
 WHERE f.id = m.id
   AND (m.accepted_name, m.accepted_subtitle, m.accepted_image_url, m.accepted_location, m.accepted_image_credit,
        m.accepted_wikipedia_url)
       IS DISTINCT FROM (f.name, f.subtitle, f.image_url, f.location, f.image_credit, f.wikipedia_url);

COMMIT;
