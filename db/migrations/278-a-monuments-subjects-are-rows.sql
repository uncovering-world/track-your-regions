-- 278-a-monuments-subjects-are-rows.sql
--
-- Whom a monument commemorates and what a work depicts move to the subjects domain file (#2650,
-- ADR-0225 decisions 7 and 11, ADR-0227): db/init/04-subjects.sql, re-applied after this file,
-- creates experience_subject_lines and experience_subjects empty, for the Public art and
-- Monuments & memorials runs to fill (docs/tech/model-transition.md rule 3), and refuses the two
-- keys in a place's metadata. This file drops what they replace:
--
-- * the two tables as migration 265 made them, which nothing wrote;
-- * the commemorates and depicts keys of every place's metadata, which the next runs write again
--   as rows, and a curator's claim on them (no curator's list is carried over);
-- * the proposals of those two keys in the changesets, where the changeset still holds its
--   fields as JSON, so no publish writes a key the metadata now refuses.

BEGIN;

DROP TABLE IF EXISTS experience_subjects;
DROP TABLE IF EXISTS experience_subject_lines;

UPDATE experiences SET metadata = metadata - '{commemorates,depicts}'::text[]
 WHERE metadata ?| '{commemorates,depicts}'::text[];

-- Each statement reads a column's old type, so it runs only while that type stands: a database
-- whose gate tables migration 277 recreated holds neither the claims nor the proposals.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = current_schema() AND table_name = 'experiences'
                AND column_name = 'curated_fields' AND data_type = 'jsonb') THEN
    UPDATE experiences SET curated_fields = curated_fields - 'metadata.commemorates' - 'metadata.depicts'
     WHERE curated_fields ?| '{metadata.commemorates,metadata.depicts}'::text[];
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = current_schema() AND table_name = 'experience_sync_changes'
                AND column_name = 'changed_fields' AND data_type = 'jsonb') THEN
    UPDATE experience_sync_changes ch
       SET changed_fields = (SELECT COALESCE(jsonb_agg(f.entry ORDER BY f.n), '[]'::jsonb)
                               FROM jsonb_array_elements(ch.changed_fields) WITH ORDINALITY AS f(entry, n)
                              WHERE f.entry->>'field' NOT IN ('metadata.commemorates', 'metadata.depicts'))
     WHERE jsonb_typeof(ch.changed_fields) = 'array'
       AND EXISTS (SELECT 1 FROM jsonb_array_elements(ch.changed_fields) AS f(entry)
                    WHERE f.entry->>'field' IN ('metadata.commemorates', 'metadata.depicts'));
  END IF;
END;
$$;

COMMIT;
