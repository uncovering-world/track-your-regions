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

-- What Jev read of a place in a person's biographies: whether it was part of their life, and which of five acts
-- they tell. One row per call, since the rows are what the calls cost, found and asked again by the rule of
-- life_home_act_readings: an article that changes the words around the place is asked about again. Writer and
-- reader: services/sync/lifeHomes/readingStore.ts, for the run of source 15; services/jev/jevSpend.ts sums what
-- the calls cost.
CREATE TABLE IF NOT EXISTS workbench.life_biography_readings (
    id            integer GENERATED ALWAYS AS IDENTITY CONSTRAINT life_biography_readings_pkey PRIMARY KEY,
    -- the person the article is about, and the place it names: Pablo Picasso's item, and that of the Bateau-Lavoir
    person        varchar(16) NOT NULL CONSTRAINT life_biography_readings_person_check CHECK (person ~ '^Q[1-9][0-9]*$'),
    item          varchar(16) NOT NULL CONSTRAINT life_biography_readings_item_check CHECK (item ~ '^Q[1-9][0-9]*$'),
    -- the place as Jev was told of it: 'Conciergerie (court; prison; in 1st arrondissement of Paris, France)'
    place         text NOT NULL CONSTRAINT life_biography_readings_place_check CHECK (place <> ''),
    -- SHA-256 of that description and the passages as they were sent (articleKey in services/jev/homeQuestion.ts);
    -- the articles they are of are in person_articles until a later build brings others
    text_sha256   char(64) NOT NULL CONSTRAINT life_biography_readings_text_sha256_check CHECK (text_sha256 ~ '^[0-9a-f]{64}$'),
    -- the version of the questions asked (BIOGRAPHY_QUESTION_VERSION in services/jev/biographyQuestion.ts)
    question      smallint NOT NULL CONSTRAINT life_biography_readings_question_check CHECK (question > 0),
    model         varchar(40) NOT NULL,
    -- whether it was read as a place of the life, and the acts told surely enough, in the order of a life, as the
    -- answers were read when they came; both NULL for an ask with an answer the client refused. A run reads them
    -- from the answers, and of these whether they are NULL, and the newest life where it asks by whom a place is held
    life          boolean,
    acts          varchar(8)[]
        CONSTRAINT life_biography_readings_acts_check CHECK (acts <@ ARRAY['born', 'lived', 'studied', 'worked', 'died']::varchar[]),
    answers       jsonb NOT NULL,
    input_tokens  integer NOT NULL CONSTRAINT life_biography_readings_input_tokens_check CHECK (input_tokens >= 0),
    asked_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT life_biography_readings_read_whole CHECK ((life IS NULL) = (acts IS NULL))
);
CREATE INDEX IF NOT EXISTS life_biography_readings_person ON workbench.life_biography_readings (person, asked_at DESC);

-- What Jev read of somebody at a castle, a fortress, a prison or a camp: whether they were held there against
-- their will, as Nelson Mandela at Pollsmoor Prison, and whether they were ever there free (#3910). Asked over the
-- text that brings them there, the place's own article or the passages of their biographies. One row per call,
-- found and asked again by the rule of life_home_act_readings. Writer and reader:
-- services/sync/lifeHomes/readingStore.ts, for the run of source 15; services/jev/jevSpend.ts sums what the calls cost.
CREATE TABLE IF NOT EXISTS workbench.life_captivity_readings (
    id            integer GENERATED ALWAYS AS IDENTITY CONSTRAINT life_captivity_readings_pkey PRIMARY KEY,
    person        varchar(16) NOT NULL CONSTRAINT life_captivity_readings_person_check CHECK (person ~ '^Q[1-9][0-9]*$'),
    -- the article's title, or the place as Jev was told of it: 'Bastille (castle; prison; in Paris, France)'
    place         text NOT NULL CONSTRAINT life_captivity_readings_place_check CHECK (place <> ''),
    text_sha256   char(64) NOT NULL CONSTRAINT life_captivity_readings_text_sha256_check CHECK (text_sha256 ~ '^[0-9a-f]{64}$'),
    -- the version of the questions asked (CAPTIVITY_QUESTION_VERSION in services/jev/captivityQuestion.ts)
    question      smallint NOT NULL CONSTRAINT life_captivity_readings_question_check CHECK (question > 0),
    model         varchar(40) NOT NULL,
    -- as the answers were read when they came; both NULL for an ask with an answer the client refused. A run reads
    -- them from the answers, and of these only whether captive is NULL
    captive       boolean,
    free          boolean,
    answers       jsonb NOT NULL,
    input_tokens  integer NOT NULL CONSTRAINT life_captivity_readings_input_tokens_check CHECK (input_tokens >= 0),
    asked_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT life_captivity_readings_read_whole CHECK ((captive IS NULL) = (free IS NULL))
);
CREATE INDEX IF NOT EXISTS life_captivity_readings_person ON workbench.life_captivity_readings (person, asked_at DESC);

COMMENT ON TABLE workbench.person_articles IS 'The wikitext of the two longest articles about each famous person of the world list, over ten Wikipedias (#3384, ADR-0336). The text is Wikipedia''s, CC BY-SA 4.0, and is never shown.';
