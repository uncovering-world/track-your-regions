-- The portrait of each famous person a place names (ADR-0313, #3462): Franz Schubert's beside his name
-- over his six places in Vienna. The picture is the person's and not the place's, so it is held once for
-- all their places, by the person's Wikidata item, and no key makes it a place's: a person no place names
-- any more loses it with the next run of either source of Famous people's places. A curator's choice of
-- another picture, or of none, is that same row (ADR-0316): no run writes over it or takes it away, also
-- while no place names the person, when nothing shows it.
-- Writer: db/personPortraitWriter.ts, for services/sync/places/personPortraits.ts and
-- controllers/experience/personPortraitController.ts. Reader: controllers/experience/personPortraits.ts. A
-- person whose item has no picture that shows a face has no row, unless a curator chose.
CREATE TABLE IF NOT EXISTS person_portraits (
    -- the person's item: Franz Schubert's 'Q7312', the item of experience_subjects
    item         varchar(16) NOT NULL CONSTRAINT person_portraits_pkey PRIMARY KEY
        CONSTRAINT person_portraits_item_check CHECK (source_id_fits_scheme('wikidata', item)),
    -- a file on Wikimedia Commons and nothing else (ADR-0043), as the catalogue writes one:
    -- http://commons.wikimedia.org/wiki/Special:FilePath/Galina%20Ulanova%201968.jpg
    -- NULL is a curator's word that the person is shown with no portrait
    image_url    text CONSTRAINT person_portraits_image_url_check
        CHECK (image_url ~ '^http://commons\.wikimedia\.org/wiki/Special:FilePath/[^/?#]+$'),
    -- whose picture it is, as experiences.metadata.imageCredit holds it: {author, license, licenseUrl,
    -- detailsUrl, attributionRequired}. A credit nobody has read yet is the file's own page (ADR-0303
    -- decision 5), so there is always that page, and no portrait is ever held without a credit.
    image_credit jsonb,
    -- the statement of the item (P18, image) the picture was read from; a curator's choice has none
    statement    varchar(80)
        CONSTRAINT person_portraits_statement_check CHECK (source_id_fits_scheme('wikidata-statement', statement)),
    -- when a run first read what the row holds now, or a curator chose it
    read_at      timestamptz NOT NULL DEFAULT now()
);

-- What tells a curator's choice from a run's row (ADR-0316).
ALTER TABLE person_portraits
    ADD COLUMN IF NOT EXISTS chosen_by_curator boolean NOT NULL DEFAULT false,
    -- the place it was chosen from, which a curator at another of the person's places is told; NULL once
    -- that place is deleted, and followed to the place that stayed where it was merged into one
    ADD COLUMN IF NOT EXISTS chosen_at_id integer
        CONSTRAINT person_portraits_chosen_at_fkey REFERENCES experiences(id) ON DELETE SET NULL;
-- A database that took this file before ADR-0316 required the three of every row.
ALTER TABLE person_portraits
    ALTER COLUMN image_url DROP NOT NULL,
    ALTER COLUMN image_credit DROP NOT NULL,
    ALTER COLUMN statement DROP NOT NULL;
-- A credit leads to its file's page on Commons.
ALTER TABLE person_portraits DROP CONSTRAINT IF EXISTS person_portraits_image_credit_check;
ALTER TABLE person_portraits ADD CONSTRAINT person_portraits_image_credit_check
    CHECK (image_credit IS NULL
           OR (jsonb_typeof(image_credit) = 'object'
               AND coalesce(image_credit->>'detailsUrl', '') LIKE 'https://commons.wikimedia.org/wiki/File:_%'));
-- A run's row has the statement it was read from, and a curator's has none.
ALTER TABLE person_portraits DROP CONSTRAINT IF EXISTS person_portraits_statement_is_a_runs;
ALTER TABLE person_portraits ADD CONSTRAINT person_portraits_statement_is_a_runs
    CHECK (chosen_by_curator = (statement IS NULL));
-- "No portrait" is a curator's alone: a run that finds none holds no row.
ALTER TABLE person_portraits DROP CONSTRAINT IF EXISTS person_portraits_none_is_a_curators;
ALTER TABLE person_portraits ADD CONSTRAINT person_portraits_none_is_a_curators
    CHECK (chosen_by_curator OR image_url IS NOT NULL);
-- A picture always has its credit, and no picture none.
ALTER TABLE person_portraits DROP CONSTRAINT IF EXISTS person_portraits_credit_beside_picture;
ALTER TABLE person_portraits ADD CONSTRAINT person_portraits_credit_beside_picture
    CHECK ((image_url IS NULL) = (image_credit IS NULL));
ALTER TABLE person_portraits DROP CONSTRAINT IF EXISTS person_portraits_chosen_at_is_a_curators;
ALTER TABLE person_portraits ADD CONSTRAINT person_portraits_chosen_at_is_a_curators
    CHECK (chosen_by_curator OR chosen_at_id IS NULL);

COMMENT ON TABLE person_portraits IS 'The portrait of each famous person a place names, one row per person whatever the number of their places (ADR-0313): a file on Wikimedia Commons their Wikidata item states, with its credit and the statement it was read from, or a curator''s choice of another file or of none (ADR-0316).';
