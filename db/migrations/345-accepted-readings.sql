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

COMMENT ON COLUMN source_records.accepted_name IS 'The name of this record''s source that is accepted (ADR-0287): reported_name as a run the gate did not hold brought it, or as a curator accepted it. A held run leaves it as it was, so it is the name before the change while a curator is asked. NULL where no name of the source is accepted. An acceptance is written on every record of the place under the same Wikidata item (ADR-0085); two such records brought together by a merge may differ until the next one. Written by acceptReadings (backend/src/db/acceptedReadings.ts) and the writers of a record in a whole.';
COMMENT ON COLUMN source_records.accepted_subtitle IS 'The subtitle of this record''s source that is accepted (ADR-0287), beside reported_subtitle as accepted_name is beside reported_name.';
COMMENT ON COLUMN source_records.accepted_image_url IS 'The picture of this record''s source that is accepted (ADR-0287), beside reported_image_url as accepted_name is beside reported_name; a picture an admin''s repair put on the place is accepted before the source''s next run reports it. Its credit is accepted_image_credit.';
COMMENT ON COLUMN source_records.accepted_image_credit IS 'The credit of accepted_image_url (ADR-0287), in the shape of reported_image_credit: it is accepted with its picture, or read again for the same one.';
COMMENT ON COLUMN source_records.accepted_location IS 'The coordinate of this record''s source that is accepted (ADR-0287), beside reported_location as accepted_name is beside reported_name.';
COMMENT ON COLUMN source_records.accepted_wikipedia_url IS 'The Wikipedia article of this record''s source that is accepted (ADR-0287), beside reported_wikipedia_url as accepted_name is beside reported_name.';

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
              AND CASE k.field
                    WHEN 'name' THEN o.reported_name = k.shown
                    WHEN 'subtitle' THEN o.reported_subtitle = k.shown
                    WHEN 'imageUrl' THEN o.reported_image_url = k.shown
                    WHEN 'metadata.wikipediaUrl' THEN o.reported_wikipedia_url = k.shown
                    WHEN 'location' THEN ST_AsText(o.reported_location) = k.shown
                    ELSE false END) THEN k.shown END) AS fields
    FROM kept_out k
   GROUP BY k.experience_id, k.external_id
), filled AS (
  SELECT m.id,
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
