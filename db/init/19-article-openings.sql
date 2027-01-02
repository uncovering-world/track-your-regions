-- The opening of a Wikipedia article about a monument or a work of public art, kept as it was read
-- (#3439, ADR-0303). Two readings of what a place commemorates start from it, and before it was kept
-- a pass over these two kinds asked for about 1,700 openings each time.
-- What a card shows is not read from here. Writer and reader: services/sync/places/articleOpenings.ts.
CREATE TABLE IF NOT EXISTS workbench.article_openings (
    wiki      text NOT NULL CONSTRAINT article_openings_wiki_check CHECK (wiki <> ''),   -- the edition: en, th
    title     text NOT NULL CONSTRAINT article_openings_title_check CHECK (title <> ''), -- as the run asked it
    -- the revision read and the wikitext of its section 0; both NULL where the edition has no such article
    revid     bigint,
    wikitext  text,
    read_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT article_openings_pkey PRIMARY KEY (wiki, title),
    CONSTRAINT article_openings_read_whole_check CHECK ((revid IS NULL) = (wikitext IS NULL))
);

COMMENT ON TABLE workbench.article_openings IS 'The opening (section 0, as wikitext) of a Wikipedia article a run read to say what a place commemorates, by edition and title (#3439, ADR-0303): read once, renewed a few at a time after ninety days. A row with no revision is an answer too: the edition has no such article.';

-- The same opening in plain words, as the check of a Commemorates line sends it to two models (#3365,
-- ADR-0295): cut to what was measured, and kept so that a run asks for it once. Writer and reader:
-- services/sync/places/articleOpenings.ts.
CREATE TABLE IF NOT EXISTS workbench.article_plain_openings (
    wiki      text NOT NULL CONSTRAINT article_plain_openings_wiki_check CHECK (wiki <> ''),   -- the edition: en, th
    title     text NOT NULL CONSTRAINT article_plain_openings_title_check CHECK (title <> ''), -- as the run asked it
    -- the revision read and its opening; both NULL where the edition has no such article, or one without an opening
    revid     bigint,
    plain     text,
    read_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT article_plain_openings_pkey PRIMARY KEY (wiki, title),
    CONSTRAINT article_plain_openings_read_whole_check CHECK ((revid IS NULL) = (plain IS NULL))
);

COMMENT ON TABLE workbench.article_plain_openings IS 'The opening of a Wikipedia article in plain words, its first 1,500 characters, a run read to check what a place commemorates, by edition and title (#3365, ADR-0303): read once, renewed a few at a time after ninety days. A row with no revision is an answer too: the edition has no such article, or one without an opening.';

-- A whole Wikipedia article as wikitext, for the reading of when each part of an extended World
-- Heritage site joined the List (#3562, ADR-0322), where the sentence that names a part's decision
-- stands anywhere in the article, often in a table of the parts, and of the year a place was finished
-- (#3477, ADR-0362), which most often stands in the article's table of facts. Kept so that it is asked for once, and so
-- that a site whose parts changed is read again without asking Wikipedia. Writer and reader:
-- services/sync/places/articleOpenings.ts.
CREATE TABLE IF NOT EXISTS workbench.article_texts (
    wiki      text NOT NULL CONSTRAINT article_texts_wiki_check CHECK (wiki <> ''),   -- the edition: en, ja
    title     text NOT NULL CONSTRAINT article_texts_title_check CHECK (title <> ''), -- as the run asked it
    -- the revision read and its wikitext; both NULL where the edition has no such article
    revid     bigint,
    wikitext  text,
    read_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT article_texts_pkey PRIMARY KEY (wiki, title),
    CONSTRAINT article_texts_read_whole_check CHECK ((revid IS NULL) = (wikitext IS NULL))
);

COMMENT ON TABLE workbench.article_texts IS 'A whole Wikipedia article, as wikitext, read to date the parts of an extended World Heritage site (#3562) or to say when a place was finished (#3477), by edition and title (ADR-0303): read once, renewed a few at a time after ninety days. A row with no revision is an answer too: the edition has no such article.';

-- Which Wikidata item an article a run asked an edition about is of (#3439, ADR-0303). Asked only
-- where the local copies do not say it: the article Монумент is of no item the copy keeps.
-- Writer and reader: services/sync/places/articleItems.ts.
CREATE TABLE IF NOT EXISTS workbench.article_items (
    wiki      text NOT NULL CONSTRAINT article_items_wiki_check CHECK (wiki <> ''),   -- the edition: en, th
    title     text NOT NULL CONSTRAINT article_items_title_check CHECK (title <> ''), -- as the run asked it
    item      text CONSTRAINT article_items_item_check CHECK (item ~ '^Q[1-9][0-9]*$'), -- NULL where the edition names none
    read_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT article_items_pkey PRIMARY KEY (wiki, title)
);

COMMENT ON TABLE workbench.article_items IS 'Which Wikidata item an article is about, as its edition of Wikipedia says it, for the articles the local copies name no item for (#3439, ADR-0303): read once, renewed a few at a time after ninety days. A row with no item is an answer too.';
