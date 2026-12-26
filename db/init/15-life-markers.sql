-- Famous people's places (#3333, ADR-0281, ADR-0227): the kind of the places where a famous person
-- was born, lived, studied, worked or died, and the two sources that fill it. Famous people's
-- markers (#1884, ADR-0277) fills it with the places a plaque, a stone, a stele or a tablet marks, because the person it names is famous and the
-- marked place was part of their life. The plaque at Fordhook in London, where Ada Lovelace lived,
-- has no Wikidata item and is little known itself, so a rule that asks how famous a place is never
-- meets it. Who counts is committed data (db/famous-people/people.jsonl); the markers are read from the
-- OpenStreetMap layer. Famous people's houses (#3349, ADR-0293) fills it with the houses themselves:
-- those a listed person's data names, and those whose own Wikipedia article says whose life they
-- were part of, such as the Casa Azul in Mexico City.

-- A source may know its places by their OpenStreetMap object (node/12853567920), the shape
-- source_id_fits_scheme() already holds an id to: the markers' source is the first.
ALTER TABLE experience_sources DROP CONSTRAINT IF EXISTS experience_sources_id_scheme_check;
ALTER TABLE experience_sources ADD CONSTRAINT experience_sources_id_scheme_check
    CHECK (id_scheme IN ('whc-site', 'whc-component', 'wikidata', 'wikidata-statement', 'curator', 'osm-object'));
COMMENT ON COLUMN experience_sources.id_scheme IS 'The shape of the ids this source knows a place by (ADR-0198), declared once in @tyr/shared/identifiers (SOURCE_ID_SCHEMES): whc-site, a World Heritage property''s number (383); whc-component, a component''s reference (383bis-001); wikidata, an item (Q42); wikidata-statement, a statement''s id; curator, a curator''s own key (curator-<user>-<n>); osm-object, an OpenStreetMap object (node/12853567920). A record in a whole fits its source''s scheme or the curator''s (source_record_fits_scheme).';

-- The eleventh kind. It takes no crowding limit (ADR-0172), which ranks places by their own fame:
-- these are here for the person's, and nothing measures their own.
INSERT INTO experience_kinds (id, name, display_priority)
SELECT 11, 'Famous people''s places', 11
 WHERE NOT EXISTS (SELECT 1 FROM experience_kinds k WHERE k.id = 11);
SELECT setval('experience_kinds_id_seq', GREATEST((SELECT MAX(id) FROM experience_kinds), 1));

-- The markers' source. Not gated: a reading that errs once in 45 asks no
-- curator about every marker (ADR-0277 decision 5), and a curator can still refuse any. An admin's
-- change of the row stands, since the seed is re-applied by every db:migrate and inserts only where
-- the source is new.
INSERT INTO experience_sources (id, name, description, api_endpoint, api_config, display_priority, requires_curation, kind_id, id_scheme)
SELECT 14, 'Famous people''s markers',
       'Plaques, stones, steles and tablets that mark a place of a famous person''s life worldwide, sourced from OpenStreetMap',
       'https://planet.openstreetmap.org', '{}'::jsonb, 14, false, 11, 'osm-object'
 WHERE NOT EXISTS (SELECT 1 FROM experience_sources s WHERE s.id = 14);
SELECT setval('experience_sources_id_seq', GREATEST((SELECT MAX(id) FROM experience_sources), 1));

-- What Jev read in one marker's inscription about one person it names: the marked place was part of
-- their life (life), they were there only briefly (passed), or they are merely honoured there
-- (honour). One row per call, since the rows are what the calls cost. A run reads the newest row that
-- holds a reading for the person, the inscription, the question's version and the model, and asks Jev
-- only where there is none: an inscription a mapper corrected is asked again, and so is every one
-- after the question or the model changes. Writer and reader: services/sync/lifeMarkers/readingStore.ts,
-- for the run of source 14; services/jev/jevSpend.ts sums what the calls cost.
CREATE TABLE IF NOT EXISTS workbench.life_marker_readings (
    id            integer GENERATED ALWAYS AS IDENTITY CONSTRAINT life_marker_readings_pkey PRIMARY KEY,
    -- the person the question names: Ada Lovelace's item
    person        varchar(16) NOT NULL CONSTRAINT life_marker_readings_person_check CHECK (person ~ '^Q[1-9][0-9]*$'),
    -- the inscription as Jev was sent it, on one line: 'Ada, Countess of Lovelace (1815-1852). Pioneer of Computing lived here'
    inscription   text NOT NULL CONSTRAINT life_marker_readings_inscription_check CHECK (inscription <> ''),
    -- the version of the question asked (LIFE_QUESTION_VERSION in services/jev/lifeQuestion.ts)
    question      smallint NOT NULL CONSTRAINT life_marker_readings_question_check CHECK (question > 0),
    model         varchar(40) NOT NULL,
    -- NULL for an answer the client refused, which was paid for and says nothing: asked again
    reading       varchar(8) CONSTRAINT life_marker_readings_reading_check CHECK (reading IN ('life', 'passed', 'honour')),
    confidence    numeric(4, 3) NOT NULL
        CONSTRAINT life_marker_readings_confidence_check CHECK (confidence >= 0 AND confidence <= 1),
    probabilities jsonb NOT NULL,
    input_tokens  integer NOT NULL CONSTRAINT life_marker_readings_input_tokens_check CHECK (input_tokens >= 0),
    asked_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS life_marker_readings_person ON workbench.life_marker_readings (person, asked_at DESC);

-- The photos of Wikimedia Commons taken within 60 m of a listed person's marker whose words the map
-- does not hold, each with every category it shows (ADR-0294): beside node/671785382 in Berlin stands
-- 'Gedenktafel Haberlandstr 8 (Schöb) Albert Einstein.JPG', filed under 'Here-lived plaques in Berlin'.
-- One row per marker, which counts only while the marker stands where it stood. A marker with no row is
-- unread, never without a photo. Writer: nothing, since no run asks Commons for them (ADR-0300 decision 6).
-- Reader: services/sync/lifeMarkers/photoStore.ts, for the run of source 14.
CREATE TABLE IF NOT EXISTS workbench.life_marker_photos (
    -- the marker's OpenStreetMap object: 'node/671785382'
    marker   varchar(40) NOT NULL CONSTRAINT life_marker_photos_pkey PRIMARY KEY
        CONSTRAINT life_marker_photos_marker_check CHECK (source_id_fits_scheme('osm-object', marker)),
    -- where the marker stood when Commons was asked
    lon      double precision NOT NULL,
    lat      double precision NOT NULL,
    -- the photos, the nearest first; empty where there is none:
    -- [{"file": "Schild Einstein.JPG", "distanceM": 0.4, "categories": ["Here-lived plaques in Berlin"]}]
    photos   jsonb NOT NULL CONSTRAINT life_marker_photos_photos_check CHECK (jsonb_typeof(photos) = 'array'),
    asked_at timestamptz NOT NULL DEFAULT now()
);

-- The address each listed person's marker hangs at (#3462, ADR-0309): node/6035389440, the plaque that says
-- Pushkin lived there in 1831, hangs at 53 Галерная улица. One row per marker of the layer a build replaced,
-- and a marker the map gives no address of has a row of NULLs: one with no row was not looked at. Filled whole by
-- every build of the OpenStreetMap layer. Writer and reader: services/sync/lifeMarkers/addressStore.ts, for the
-- run of source 14, which gives each address to its place (db/init/20-addresses.sql).
CREATE TABLE IF NOT EXISTS workbench.life_marker_addresses (
    -- the marker's OpenStreetMap object: 'node/6035389440'
    marker        varchar(40) NOT NULL CONSTRAINT life_marker_addresses_pkey PRIMARY KEY
        CONSTRAINT life_marker_addresses_marker_check CHECK (source_id_fits_scheme('osm-object', marker)),
    -- as the map names them there, and in English where the map does: 'ელენე ახვლედიანის ქუჩა', 'Elene Akhvlediani Street'
    street        text CONSTRAINT life_marker_addresses_street_check CHECK (street <> ''),
    street_en     text CONSTRAINT life_marker_addresses_street_en_check CHECK (street_en <> ''),
    -- the number of the house the marker hangs on, null where the map leaves a doubt: '53', '39-41', '34 bis'
    house_number  text CONSTRAINT life_marker_addresses_house_number_check CHECK (house_number <> ''),
    -- that house's name: 'Palais Wilczek'
    house_name    text CONSTRAINT life_marker_addresses_house_name_check CHECK (house_name <> ''),
    house_name_en text CONSTRAINT life_marker_addresses_house_name_en_check CHECK (house_name_en <> ''),
    -- the object the address was read from, which its credit names (ADR-0059): the marker itself, the building
    -- or the address point that holds the number, else the named house, else the object that says the street
    read_from     varchar(40) CONSTRAINT life_marker_addresses_read_from_check CHECK (source_id_fits_scheme('osm-object', read_from)),
    -- the build of the OpenStreetMap layer that read it
    build_id      integer NOT NULL REFERENCES workbench.dump_builds(id),
    CONSTRAINT life_marker_addresses_number_on_a_street CHECK (house_number IS NULL OR street IS NOT NULL),
    CONSTRAINT life_marker_addresses_english_beside_local
        CHECK ((street_en IS NULL OR street IS NOT NULL) AND (house_name_en IS NULL OR house_name IS NOT NULL)),
    CONSTRAINT life_marker_addresses_read_from_an_object CHECK ((read_from IS NULL) = (street IS NULL AND house_name IS NULL))
);

-- What Jev read a listed person did at the place their marker marks, for a pair life_marker_readings
-- holds as life: which of the five acts the inscription says, and whether it speaks of a house or a
-- site near the marker rather than at it. Ada Lovelace's plaque at Fordhook in London says she lived
-- near it. One row per call, which asks the questions together, found and asked again by the rule
-- of life_marker_readings. Writer and reader: services/sync/lifeMarkers/actsStore.ts, for the run of
-- source 14; services/jev/jevSpend.ts sums what the calls cost.
CREATE TABLE IF NOT EXISTS workbench.life_act_readings (
    id            integer GENERATED ALWAYS AS IDENTITY CONSTRAINT life_act_readings_pkey PRIMARY KEY,
    -- the person the questions name: Ada Lovelace's item
    person        varchar(16) NOT NULL CONSTRAINT life_act_readings_person_check CHECK (person ~ '^Q[1-9][0-9]*$'),
    -- the inscription as Jev was sent it, on one line
    inscription   text NOT NULL CONSTRAINT life_act_readings_inscription_check CHECK (inscription <> ''),
    -- the version of the questions asked (ACTS_QUESTION_VERSION in services/jev/actsQuestion.ts)
    question      smallint NOT NULL CONSTRAINT life_act_readings_question_check CHECK (question > 0),
    model         varchar(40) NOT NULL,
    -- the acts answered yes surely enough (ACT_COUNTS_AT), in the order of a life, and empty where none
    -- was; NULL for an ask with an answer the client refused, which was paid for and is asked again
    acts          varchar(8)[]
        CONSTRAINT life_act_readings_acts_check CHECK (acts <@ ARRAY['born', 'lived', 'studied', 'worked', 'died']::varchar[]),
    -- whether the inscription was answered, surely enough, to speak of somewhere near
    near          boolean,
    -- each question's answer as Jev gave it: {"born": {"choice": "no", "confidence": 1, "probabilities": {"yes": 0, "no": 1}}}
    answers       jsonb NOT NULL,
    input_tokens  integer NOT NULL CONSTRAINT life_act_readings_input_tokens_check CHECK (input_tokens >= 0),
    asked_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT life_act_readings_read_whole CHECK ((acts IS NULL) = (near IS NULL))
);
-- The years they were first and last there, picked from the years written in the inscription, each NULL
-- where none was picked surely enough (ADR-0280): 1904 and 1908 of "lived here 1904-08".
ALTER TABLE workbench.life_act_readings ADD COLUMN IF NOT EXISTS from_year smallint;
ALTER TABLE workbench.life_act_readings ADD COLUMN IF NOT EXISTS until_year smallint;
ALTER TABLE workbench.life_act_readings DROP CONSTRAINT IF EXISTS life_act_readings_years_check;
ALTER TABLE workbench.life_act_readings ADD CONSTRAINT life_act_readings_years_check
    CHECK (from_year <= until_year AND (acts IS NOT NULL OR (from_year IS NULL AND until_year IS NULL)));
CREATE INDEX IF NOT EXISTS life_act_readings_person ON workbench.life_act_readings (person, asked_at DESC);

-- The houses' source, keyed by the house's Wikidata item (ADR-0293 decision 1), so a house another
-- kind already holds is the same place with one more record: Sir John Soane's Museum in London is in
-- Archaeology too. Not gated, as the markers' source is not. Its places' facts are read from the
-- local Wikidata subset.
INSERT INTO experience_sources (id, name, description, api_endpoint, api_config, display_priority, requires_curation, kind_id, id_scheme, wikidata_reader)
SELECT 15, 'Famous people''s houses',
       'Houses and museums that were part of a famous person''s life worldwide, sourced from Wikidata and the places'' Wikipedia articles',
       'https://www.wikidata.org', '{}'::jsonb, 15, false, 11, 'wikidata', 'subset'
 WHERE NOT EXISTS (SELECT 1 FROM experience_sources s WHERE s.id = 15);
SELECT setval('experience_sources_id_seq', GREATEST((SELECT MAX(id) FROM experience_sources), 1));

-- The Wikipedia articles of the places that may have been somebody's home, cut from Wikimedia's weekly
-- search indexes (#3426, ADR-0300). Logged, with the links and the record of the editions, unlike the other
-- copies of dumps: ten thousand short texts cost the log little, a build reads for hours to find them, and a crash
-- of the database empties what is unlogged. Writer: services/dumps/houseArticles/articleTables.ts. Reader:
-- services/sync/lifeHomes/articleStore.ts.
CREATE TABLE IF NOT EXISTS workbench.house_articles (
    -- the place's item: Finca Vigía's
    item     varchar(16) NOT NULL CONSTRAINT house_articles_pkey PRIMARY KEY
        CONSTRAINT house_articles_item_check CHECK (item ~ '^Q[1-9][0-9]*$'),
    -- the edition it is read in, the first of HOUSE_EDITIONS that has an article, and the title there
    wiki     varchar(40) NOT NULL,
    title    text NOT NULL,
    revision bigint NOT NULL,
    -- as much of the opening and of the whole text as Jev is sent, each on one line; empty where the index has none
    opening  text NOT NULL,
    further  text NOT NULL,
    -- the titles the article links and one of the two texts names: 'Martha Gellhorn'
    links    text[] NOT NULL
);
CREATE INDEX IF NOT EXISTS house_articles_wiki ON workbench.house_articles (wiki);

-- The item of each title those articles link and name, a redirect's title giving the item of the
-- article it leads to. A title of a page with no item, or of no page, has no row.
-- Writer: services/dumps/houseArticles/articleTables.ts. Readers: services/sync/lifeHomes/articleStore.ts
-- and services/dumps/wikidata/askedItems.ts, whose items the Wikidata copy keeps.
CREATE TABLE IF NOT EXISTS workbench.house_article_links (
    wiki  varchar(40) NOT NULL,
    title text NOT NULL,
    item  varchar(16) NOT NULL CONSTRAINT house_article_links_item_check CHECK (item ~ '^Q[1-9][0-9]*$'),
    CONSTRAINT house_article_links_pkey PRIMARY KEY (wiki, title)
);

-- Each edition kept: the run its articles are of, and every place that was looked for in it, found or
-- not, so a build knows whether a place that joined the candidates since has to be looked for.
-- Writer and reader: services/dumps/houseArticles/articleTables.ts.
CREATE TABLE IF NOT EXISTS workbench.house_article_editions (
    wiki       varchar(40) NOT NULL CONSTRAINT house_article_editions_pkey PRIMARY KEY,
    dump_date  date NOT NULL,
    build_id   integer NOT NULL REFERENCES workbench.dump_builds(id),
    looked_for text[] NOT NULL,
    found      integer NOT NULL,
    kept_at    timestamptz NOT NULL DEFAULT now()
);

-- The files read so far of the one edition being read, and what they held: a build the network cut
-- goes on after them. Emptied once the edition is kept. UNLOGGED as the two staging tables are: a crash empties
-- all three together, so no file counts as read whose rows are gone. Writer and reader: services/dumps/houseArticles/articleTables.ts.
CREATE UNLOGGED TABLE IF NOT EXISTS workbench.house_article_parts (
    file_name  text NOT NULL CONSTRAINT house_article_parts_pkey PRIMARY KEY,
    looked_for text[] NOT NULL,
    read_at    timestamptz NOT NULL DEFAULT now()
);
-- The places' articles of those files. Writer and reader: services/dumps/houseArticles/articleTables.ts.
CREATE UNLOGGED TABLE IF NOT EXISTS workbench.house_article_staging (
    file_name text NOT NULL,
    item      varchar(16) NOT NULL,
    title     text NOT NULL,
    revision  bigint NOT NULL,
    opening   text NOT NULL,
    further   text NOT NULL,
    links     text[] NOT NULL
);
-- Every title of the edition with its article's item, a redirect's too: some 18 million of English Wikipedia.
-- Writer and reader: services/dumps/houseArticles/articleTables.ts.
CREATE UNLOGGED TABLE IF NOT EXISTS workbench.house_title_staging (
    file_name text NOT NULL,
    title     text NOT NULL,
    item      varchar(16) NOT NULL,
    redirect  boolean NOT NULL
);

-- What Jev read in one place's article about one person: the place was part of their life (life) or
-- not (none). One row per person asked about, since a call asks of everybody an article names and each
-- row holds its share of what the call cost. Found and asked again by the rule of life_marker_readings,
-- by the text the answer was read in. Writer and reader: services/sync/lifeHomes/readingStore.ts, for the run of
-- source 15; services/jev/jevSpend.ts sums what the calls cost.
CREATE TABLE IF NOT EXISTS workbench.life_home_readings (
    id            integer GENERATED ALWAYS AS IDENTITY CONSTRAINT life_home_readings_pkey PRIMARY KEY,
    -- the person the question names: Frida Kahlo's item
    person        varchar(16) NOT NULL CONSTRAINT life_home_readings_person_check CHECK (person ~ '^Q[1-9][0-9]*$'),
    -- the article's title, which the question names the place by
    place         text NOT NULL CONSTRAINT life_home_readings_place_check CHECK (place <> ''),
    -- SHA-256 of the title and the text as Jev was sent them (articleKey in services/jev/homeQuestion.ts);
    -- the text itself is in house_articles until a later build brings another
    text_sha256   char(64) NOT NULL CONSTRAINT life_home_readings_text_sha256_check CHECK (text_sha256 ~ '^[0-9a-f]{64}$'),
    -- the version of the question asked (HOME_QUESTION_VERSION in services/jev/homeQuestion.ts)
    question      smallint NOT NULL CONSTRAINT life_home_readings_question_check CHECK (question > 0),
    model         varchar(40) NOT NULL,
    -- NULL for an answer the client refused, which was paid for and says nothing: asked again
    reading       varchar(8) CONSTRAINT life_home_readings_reading_check CHECK (reading IN ('life', 'none')),
    confidence    numeric(4, 3) NOT NULL
        CONSTRAINT life_home_readings_confidence_check CHECK (confidence >= 0 AND confidence <= 1),
    probabilities jsonb NOT NULL,
    input_tokens  integer NOT NULL CONSTRAINT life_home_readings_input_tokens_check CHECK (input_tokens >= 0),
    asked_at      timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE workbench.life_home_readings DROP CONSTRAINT IF EXISTS life_home_readings_reading_check;
ALTER TABLE workbench.life_home_readings ADD CONSTRAINT life_home_readings_reading_check CHECK (reading IN ('life', 'none'));
CREATE INDEX IF NOT EXISTS life_home_readings_person ON workbench.life_home_readings (person, asked_at DESC);

-- What Jev read a person did at the house, for a pair life_home_readings holds as life: which of the
-- five acts the article says of them there, and in which years, and, in answers under whom, whether
-- it means that person or a namesake (ADR-0317). One row per call, as life_act_readings
-- holds a marker's; an article speaks of the house itself, so nothing here is near it. Writer and
-- reader: services/sync/lifeHomes/readingStore.ts; services/jev/jevSpend.ts sums what the calls cost.
CREATE TABLE IF NOT EXISTS workbench.life_home_act_readings (
    id            integer GENERATED ALWAYS AS IDENTITY CONSTRAINT life_home_act_readings_pkey PRIMARY KEY,
    person        varchar(16) NOT NULL CONSTRAINT life_home_act_readings_person_check CHECK (person ~ '^Q[1-9][0-9]*$'),
    place         text NOT NULL CONSTRAINT life_home_act_readings_place_check CHECK (place <> ''),
    text_sha256   char(64) NOT NULL CONSTRAINT life_home_act_readings_text_sha256_check CHECK (text_sha256 ~ '^[0-9a-f]{64}$'),
    -- the version of the questions asked (HOME_ACTS_QUESTION_VERSION in services/jev/homeActsQuestion.ts)
    question      smallint NOT NULL CONSTRAINT life_home_act_readings_question_check CHECK (question > 0),
    model         varchar(40) NOT NULL,
    -- the acts as the answers were read when they came: those answered yes surely enough, in the order of
    -- a life, else the likeliest (LIKELY_ACT_AT), and empty where that was not likely either; NULL for an
    -- ask with an answer the client refused. A run reads the acts from the answers, and of this only
    -- whether it is NULL
    acts          varchar(8)[]
        CONSTRAINT life_home_act_readings_acts_check CHECK (acts <@ ARRAY['born', 'lived', 'studied', 'worked', 'died']::varchar[]),
    -- the years they were first and last there, each NULL where none was picked surely enough
    from_year     smallint,
    until_year    smallint,
    answers       jsonb NOT NULL,
    input_tokens  integer NOT NULL CONSTRAINT life_home_act_readings_input_tokens_check CHECK (input_tokens >= 0),
    asked_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT life_home_act_readings_years_check
        CHECK (from_year <= until_year AND (acts IS NOT NULL OR (from_year IS NULL AND until_year IS NULL)))
);
CREATE INDEX IF NOT EXISTS life_home_act_readings_person ON workbench.life_home_act_readings (person, asked_at DESC);
