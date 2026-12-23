-- 352-commons-credits.sql
--
-- A run asks Wikimedia Commons who took a picture only once (#3439, ADR-0303). The answers are kept
-- in workbench.commons_credits, and this fills it with those the catalogue already holds, so that the
-- first run after it asks about new pictures alone. db/init/18-commons-credits.sql declares the same
-- table; one places and works share holds one answer. A picture or a credit a curator chose is left
-- out: it is their word, not what Commons said.
--
-- Re-runnable: the table is created where it is missing, and an answer it holds is kept.

BEGIN;

CREATE TABLE IF NOT EXISTS workbench.commons_credits (
    image_url text NOT NULL CONSTRAINT commons_credits_pkey PRIMARY KEY
        CONSTRAINT commons_credits_image_url_check CHECK (image_url <> ''),
    credit    jsonb CONSTRAINT commons_credits_credit_check CHECK (jsonb_typeof(credit) = 'object'),
    read_at   timestamptz NOT NULL DEFAULT now()
);

INSERT INTO workbench.commons_credits (image_url, credit)
SELECT DISTINCT ON (shown.image_url) shown.image_url, shown.credit
  FROM (SELECT image_url, metadata -> 'imageCredit' AS credit, curated_fields FROM experiences
        UNION ALL
        SELECT image_url, metadata -> 'imageCredit', curated_fields FROM treasures) shown
 WHERE shown.image_url ~ '^https?://(commons\.wikimedia\.org/wiki/Special:FilePath|upload\.wikimedia\.org/wikipedia/commons)/.'
   AND jsonb_typeof(shown.credit) = 'object'
   AND NOT shown.curated_fields && ARRAY['image_url', 'metadata.imageCredit']::varchar[]
 ORDER BY shown.image_url
ON CONFLICT (image_url) DO NOTHING;

COMMIT;
