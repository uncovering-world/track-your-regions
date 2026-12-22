-- Famous people's places (#3333, ADR-0281, ADR-0227): the kind of the places where a famous person
-- was born, lived, studied, worked or died, and the source that fills it (#1884, ADR-0277) with the
-- places a plaque, a stone, a stele or a tablet marks, because the person it names is famous and the
-- marked place was part of their life. The plaque at Fordhook in London, where Ada Lovelace lived,
-- has no Wikidata item and is little known itself, so a rule that asks how famous a place is never
-- meets it. Who counts is committed data (db/famous-people/people.jsonl); the markers are read from the
-- OpenStreetMap layer.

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

-- The kind's one source. Not gated: a reading that errs once in 45 asks no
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
