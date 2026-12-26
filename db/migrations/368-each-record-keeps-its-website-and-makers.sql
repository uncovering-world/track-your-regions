-- 368-each-record-keeps-its-website-and-makers.sql
--
-- The website and the makers a place shows are derived from what each of its sources says (#3549,
-- ADR-0287), as its name and picture are, so each record keeps what its source reports of them and what
-- of that is accepted. Until now a run wrote both on the place, the website there alone.
--
-- The columns are declared in db/init/07-makers.sql and 17-shown-values.sql, whose functions derive
-- the shown values once the migrations are through. They are added and filled here, so that no place loses either
-- before the next run of its source: a record of a source that reads a Wikidata item in a kind takes
-- the website its place holds, which only such a record can have given. Where a run's website waits for
-- a curator, its source reports that one, none included, and what the place holds is accepted:
-- publishing accepts what is reported. A website a curator claimed is theirs and says nothing of the
-- source. Where no record in a kind counts yet, the place's line in its World Heritage site takes the
-- website beside the one of the same item that waits: the Guggenheim in New York, a part of Frank Lloyd
-- Wright's site whose Art Museums record nobody has published. A record whose source read the makers has the list its place
-- holds accepted, an empty one included, unless a curator claimed that list.
--
-- No column a trigger of source_records compares is written, so no place is marked for pairing, placed
-- again or shown another value. Re-runnable: a record that has a website or accepted makers is not written.

BEGIN;

SET LOCAL lock_timeout = '10s';

ALTER TABLE source_records ADD COLUMN IF NOT EXISTS reported_website TEXT;
ALTER TABLE source_records ADD COLUMN IF NOT EXISTS accepted_website TEXT;

UPDATE source_records rec
   SET reported_website = CASE WHEN filled.asked THEN filled.proposed ELSE filled.shown END, accepted_website = filled.shown
  FROM (SELECT own.id, nullif(e.metadata ->> 'website', '') AS shown, coalesce(waits.asked, false) AS asked, waits.proposed
          FROM source_records own
          JOIN experiences e ON e.id = own.experience_id
          JOIN experience_sources s ON s.id = own.source_id
          LEFT JOIN LATERAL (
            SELECT true AS asked, nullif(cf.new #>> '{}', '') AS proposed
              FROM experience_sync_changes ch
              JOIN experience_sync_change_fields cf ON cf.change_id = ch.id AND cf.field = 'metadata.website' AND cf.held
             WHERE ch.experience_id = own.experience_id AND ch.sync_log_id = own.pending_change_sync_log_id
             ORDER BY ch.id DESC LIMIT 1) waits ON true
         WHERE own.kind_id IS NOT NULL AND s.id_scheme = 'wikidata'
           AND own.reported_website IS NULL AND own.accepted_website IS NULL
           AND NOT 'metadata.website' = ANY (e.curated_fields)) filled
 WHERE rec.id = filled.id AND coalesce(filled.proposed, filled.shown) IS NOT NULL;

-- A part shown for its line in a site, as listed_in_its_site() and record_counts() read it, whose
-- kinds' records with a website count for nobody yet: its line takes the website of the one that reads
-- its item, as it holds that item's picture and article.
UPDATE source_records part
   SET reported_website = own.accepted_website, accepted_website = own.accepted_website
  FROM source_records own
  JOIN experiences e ON e.id = own.experience_id
 WHERE own.experience_id = part.experience_id AND own.kind_id IS NOT NULL AND own.accepted_website IS NOT NULL
   AND part.wikidata_items = ARRAY[own.external_id::text]
   AND part.source_id = 10 AND part.kind_id IS NULL AND part.whole_id <> part.experience_id
   AND part.missing_since IS NULL AND part.source_membership = 'present'
   AND part.admission <> 'refused' AND part.curation_state <> 'pending'
   AND part.reported_website IS NULL AND part.accepted_website IS NULL
   AND NOT 'metadata.website' = ANY (e.curated_fields)
   AND EXISTS (SELECT 1 FROM experience_parts p
                WHERE p.part_id = part.experience_id AND p.whole_id = part.whole_id AND p.reason = 'component')
   AND EXISTS (SELECT 1 FROM source_records site
                WHERE site.experience_id = part.whole_id AND site.source_id = 1 AND site.missing_since IS NULL
                  AND site.source_membership = 'present' AND site.admission <> 'refused' AND site.curation_state <> 'pending')
   AND NOT EXISTS (SELECT 1 FROM source_records counts
                    WHERE counts.experience_id = part.experience_id AND counts.kind_id IS NOT NULL AND counts.accepted_website IS NOT NULL
                      AND counts.missing_since IS NULL AND counts.source_membership = 'present'
                      AND counts.admission <> 'refused' AND counts.curation_state <> 'pending');

ALTER TABLE source_records ADD COLUMN IF NOT EXISTS accepted_makers jsonb;

UPDATE source_records rec
   SET accepted_makers = held.makers
  FROM experiences e
 CROSS JOIN LATERAL (
   SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
            'item', m.maker_item, 'label', m.maker_label, 'role', m.role, 'article', m.maker_article_url,
            'attributed', CASE WHEN m.attributed THEN true END)) ORDER BY m.ordinal), '[]') AS makers
     FROM experience_makers m WHERE m.experience_id = e.id) held
 WHERE e.id = rec.experience_id AND rec.kind_id IS NOT NULL
   AND rec.reported_makers IS NOT NULL AND rec.accepted_makers IS NULL
   AND NOT 'makers' = ANY (e.curated_fields);

COMMIT;
