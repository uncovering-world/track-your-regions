-- The portrait of each famous person a place names (ADR-0313, #3462): Franz Schubert's beside his name
-- over his six places in Vienna. The picture is the person's and not the place's, so it is held once for
-- all their places, by the person's Wikidata item, and no key ties the row to a place: a person no place
-- names any more loses it with the next run of either source of Famous people's places.
-- Writer: db/personPortraitWriter.ts, for services/sync/places/personPortraits.ts. Reader:
-- controllers/experience/personPortraits.ts. A person whose item has no picture that shows a face has no row.
CREATE TABLE IF NOT EXISTS person_portraits (
    -- the person's item: Franz Schubert's 'Q7312', the item of experience_subjects
    item         varchar(16) NOT NULL CONSTRAINT person_portraits_pkey PRIMARY KEY
        CONSTRAINT person_portraits_item_check CHECK (source_id_fits_scheme('wikidata', item)),
    -- a file on Wikimedia Commons and nothing else (ADR-0043), as the catalogue writes one:
    -- http://commons.wikimedia.org/wiki/Special:FilePath/Galina%20Ulanova%201968.jpg
    image_url    text NOT NULL CONSTRAINT person_portraits_image_url_check
        CHECK (image_url ~ '^http://commons\.wikimedia\.org/wiki/Special:FilePath/[^/?#]+$'),
    -- whose picture it is, as experiences.metadata.imageCredit holds it: {author, license, licenseUrl,
    -- detailsUrl, attributionRequired}. A credit nobody has read yet is the file's own page (ADR-0303
    -- decision 5), so there is always that page, and no portrait is ever held without a credit.
    image_credit jsonb NOT NULL CONSTRAINT person_portraits_image_credit_check
        CHECK (jsonb_typeof(image_credit) = 'object'
               AND coalesce(image_credit->>'detailsUrl', '') LIKE 'https://commons.wikimedia.org/wiki/File:_%'),
    -- the statement of the item (P18, image) the picture was read from
    statement    varchar(80) NOT NULL
        CONSTRAINT person_portraits_statement_check CHECK (source_id_fits_scheme('wikidata-statement', statement)),
    -- when a run first read what the row holds now
    read_at      timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE person_portraits IS 'The portrait of each famous person a place names, one row per person whatever the number of their places (ADR-0313): a file on Wikimedia Commons their Wikidata item states, with its credit and the statement it was read from.';
