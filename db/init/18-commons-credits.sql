-- Who took the pictures the catalogue shows, as Wikimedia Commons says it, kept by the picture
-- (#3439, ADR-0303). A run asks Commons only about a picture that has no row here, and renews a few of
-- the oldest: before, a pass over the kinds asked about 17,000 files each time for answers it had.
-- What a card shows is not read from here: a run writes the credit to the place or the work it is of.
-- Writer and reader: services/sync/commonsCredits.ts.
CREATE TABLE IF NOT EXISTS workbench.commons_credits (
    -- the picture's address as the catalogue holds it:
    -- http://commons.wikimedia.org/wiki/Special:FilePath/FujiSunriseKawaguchiko2025WP.jpg
    image_url text NOT NULL CONSTRAINT commons_credits_pkey PRIMARY KEY
        CONSTRAINT commons_credits_image_url_check CHECK (image_url <> ''),
    -- {author, license, licenseUrl, detailsUrl, attributionRequired}; NULL where Commons has no such file
    credit    jsonb CONSTRAINT commons_credits_credit_check CHECK (jsonb_typeof(credit) = 'object'),
    read_at   timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE workbench.commons_credits IS 'Who took a picture and under what licence, as Wikimedia Commons says it, by the picture''s address (#3439, ADR-0303): read once, renewed a few at a time after ninety days. A null credit is an answer too: Commons has no such file.';
