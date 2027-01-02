-- What Jev read in a place's English Wikipedia article about the year it was finished (#3477,
-- ADR-0362): one row a call. A row answers for what it was asked with (asked_sha256: the article's title, the text
-- sent and the years offered), so an article edited elsewhere is not asked about again. The answer and
-- how sure Jev was of it, not a verdict: whether the year counts is the reader's line (FINISHED_AT,
-- services/jev/articleYearQuestion.ts), so a change of the line asks nothing again. Writer and
-- reader: services/sync/articleYears/readingStore.ts; services/jev/jevSpend.ts sums what the calls
-- cost.
CREATE TABLE IF NOT EXISTS workbench.article_year_readings (
    id            integer GENERATED ALWAYS AS IDENTITY CONSTRAINT article_year_readings_pkey PRIMARY KEY,
    -- the Wikidata item the article is of: Q80541, the Blue Mosque in Istanbul
    item          text NOT NULL CONSTRAINT article_year_readings_item_check CHECK (item ~ '^Q[1-9][0-9]*$'),
    asked_sha256  char(64) NOT NULL CONSTRAINT article_year_readings_asked_sha256_check CHECK (asked_sha256 ~ '^[0-9a-f]{64}$'),
    -- the version of the question asked (ARTICLE_YEAR_QUESTION_VERSION in services/jev/articleYearQuestion.ts)
    question      smallint NOT NULL CONSTRAINT article_year_readings_question_check CHECK (question > 0),
    model         varchar(40) NOT NULL,
    -- the article on English Wikipedia, and the revision its text was first asked about at
    title         text NOT NULL CONSTRAINT article_year_readings_title_check CHECK (title <> ''),
    revid         bigint NOT NULL CONSTRAINT article_year_readings_revid_check CHECK (revid > 0),
    -- the option chosen, y1617, y188X for the 1880s, y-0250 for 250 BC or not-said, and how sure Jev
    -- was of it; both NULL for an answer the client refused
    answer        varchar(10) CONSTRAINT article_year_readings_answer_check CHECK (answer ~ '^(y-?[0-9]{3}[0-9X]|not-said)$'),
    sure          double precision CONSTRAINT article_year_readings_sure_check CHECK (sure >= 0 AND sure <= 1),
    input_tokens  integer NOT NULL CONSTRAINT article_year_readings_input_tokens_check CHECK (input_tokens >= 0),
    asked_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT article_year_readings_answered_whole_check CHECK ((answer IS NULL) = (sure IS NULL))
);
CREATE INDEX IF NOT EXISTS article_year_readings_item ON workbench.article_year_readings (item, asked_at DESC);

COMMENT ON TABLE workbench.article_year_readings IS 'What Jev answered of the year a place was finished, by its English Wikipedia article (#3477, ADR-0362): one row a call, found again by everything the call sent. Written and read by services/sync/articleYears/readingStore.ts.';
