-- The articles about famous people, cut from the monthly dumps of ten Wikipedias (#3384, ADR-0336). Where
-- somebody was born, lived, worked and died is read in them.
--
-- The copy itself is logged and the staging beside it is not: only an admin starts the build, so a copy a crash
-- of the database emptied would stay empty, and a crash that empties the staging empties the record of the
-- editions read together with their rows.

-- The two longest articles about each person of the world list. Writer: services/dumps/personArticles/personTables.ts.
CREATE TABLE IF NOT EXISTS workbench.person_articles (
    -- the person's Wikidata item: 'Q5593' is Pablo Picasso
    person     text NOT NULL,
    wiki       text NOT NULL,
    title      text NOT NULL,
    page_id    integer NOT NULL,
    -- the revision the text is of, and when it was saved
    revision   bigint NOT NULL,
    revised_at timestamptz NOT NULL,
    -- how long the article is: the letters of its prose, with no reference, template, table or comment
    letters    integer NOT NULL,
    wikitext   text NOT NULL,
    CONSTRAINT person_articles_pkey PRIMARY KEY (person, wiki)
);

-- Each build kept, the newest of which is the one in place: the run it was cut from, how many people have an
-- article and how many articles it kept. Writer and reader: services/dumps/personArticles/personTables.ts.
CREATE TABLE IF NOT EXISTS workbench.person_article_builds (
    build_id  integer NOT NULL CONSTRAINT person_article_builds_pkey PRIMARY KEY REFERENCES workbench.dump_builds(id),
    dump_date date NOT NULL,
    people    integer NOT NULL,
    articles  integer NOT NULL,
    kept_at   timestamptz NOT NULL DEFAULT now()
);

-- The editions read so far by the build at work, or by one cut short, each by the file of its articles.
-- Writer and reader: services/dumps/personArticles/personTables.ts.
CREATE UNLOGGED TABLE IF NOT EXISTS workbench.person_article_parts (
    file_name  text NOT NULL CONSTRAINT person_article_parts_pkey PRIMARY KEY,
    -- the person by the title looked for: {"Pablo Picasso": "Q5593"}
    looked_for jsonb NOT NULL,
    -- how many of those titles only lead to another article
    redirects  integer NOT NULL,
    read_at    timestamptz NOT NULL DEFAULT now()
);

-- Every article found in the editions read. Writer and reader: services/dumps/personArticles/personTables.ts.
CREATE UNLOGGED TABLE IF NOT EXISTS workbench.person_article_staging (
    file_name  text NOT NULL,
    person     text NOT NULL,
    wiki       text NOT NULL,
    title      text NOT NULL,
    page_id    integer NOT NULL,
    revision   bigint NOT NULL,
    revised_at timestamptz NOT NULL,
    letters    integer NOT NULL,
    wikitext   text NOT NULL,
    CONSTRAINT person_article_staging_pkey PRIMARY KEY (person, wiki)
);

COMMENT ON TABLE workbench.person_articles IS 'The wikitext of the two longest articles about each famous person of the world list, over ten Wikipedias (#3384, ADR-0336). The text is Wikipedia''s, CC BY-SA 4.0, and is never shown.';
