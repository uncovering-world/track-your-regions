-- Subjects (#2650, ADR-0225 decisions 7 and 11, ADR-0227): whom a monument commemorates and the
-- people and figures a work depicts, the two lines of its card. The Lincoln Memorial commemorates
-- Abraham Lincoln; Christ the Redeemer depicts Jesus Christ; the Neptune Fountain in Berlin
-- depicts the Rhine, the Elbe, the Oder and the Vistula as women. Each line is the place's,
-- whichever kind offers it, and names where each of its subjects was read. The tables are created
-- empty and filled by the runs of Public art, Monuments & memorials and the two sources of Famous
-- people's places.

-- A line the run or a curator wrote, with the step that named its subjects (COMMEMORATION_STEPS,
-- WarNarrowing and CURATOR_COMMEMORATION of @tyr/shared/commemorates): the Statue of Unity's
-- 'memorials-category', Shaheed Minar in Dhaka's 'lead', Ada Lovelace's plaque in London
-- 'map-subject', the Casa Azul's 'life-house', a curator's list 'curator'. No row: no
-- step named anyone, or the line was never read; a run writes no line that names nobody, since no
-- reader yet tells the two apart (ADR-0225 decision 7). A row with no subjects is a curator's word
-- that the place commemorates nobody, which their claim on the line (subjects.commemorates or
-- subjects.depicts in experiences.curated_fields) keeps through every run. Writer: db/subjectWriter.ts, for a run's step (services/sync/subjectWrites.ts) and a
-- curator's edit, under the place's lock. Readers: controllers/experience/experienceQueryController.ts
-- (the place's answer), the run's step and the publish of a held line.
CREATE TABLE IF NOT EXISTS experience_subject_lines (
    experience_id integer NOT NULL
        CONSTRAINT experience_subject_lines_experience_id_fkey REFERENCES experiences(id) ON DELETE CASCADE,
    line          varchar(12) NOT NULL
        CONSTRAINT experience_subject_lines_line_check CHECK (line IN ('commemorates', 'depicts')),
    via           varchar(24) NOT NULL,
    read_at       timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT experience_subject_lines_pkey PRIMARY KEY (experience_id, line)
);
ALTER TABLE experience_subject_lines DROP CONSTRAINT IF EXISTS experience_subject_lines_via_check;
ALTER TABLE experience_subject_lines ADD CONSTRAINT experience_subject_lines_via_check CHECK (via IN (
    'commemorates', 'memorials-category', 'main-subject', 'named-after', 'statues-category',
    'depicts', 'lead', 'war-narrowed-by-event', 'war-narrowed-by-lead', 'war-narrowed-to-person',
    'map-subject', 'life-house', 'curator'));

-- One subject of a line, in the line's order, and where it was read: a statement of the place's
-- item (P547 commemorates, P921 main subject, P138 named after, P180 depicts, P793 significant
-- event), with the statement's id; a category of its English Wikipedia article ('Monuments and
-- memorials to Abraham Lincoln'); the lead of its article, read by two language models alike
-- (ADR-0201, ADR-0208) or as the event within a war it links; the subject:wikidata tag of the
-- marker's OpenStreetMap object (ADR-0277), alone or with the photo of Wikimedia Commons that says
-- what they did there ('photo', ADR-0294); the article of a house, read by Jev, or a statement of
-- the person's own item that names the house (ADR-0293); or a curator's list. A subject is
-- a Wikidata item: the card links its name to its article. Writer: db/subjectWriter.ts, with its
-- line. Readers: controllers/experience/experienceQueryController.ts, the run's step and the publish.
CREATE TABLE IF NOT EXISTS experience_subjects (
    experience_id integer NOT NULL,
    line          varchar(12) NOT NULL,
    ordinal       smallint NOT NULL CONSTRAINT experience_subjects_ordinal_check CHECK (ordinal >= 0),
    -- the subject's item: Abraham Lincoln's on the Lincoln Memorial
    item          varchar(16) NOT NULL CONSTRAINT experience_subjects_item_check CHECK (item ~ '^Q[1-9][0-9]*$'),
    -- the shown name, tidied, within Wikidata's 250-character limit: 'Abraham Lincoln'
    label         varchar(250) NOT NULL CONSTRAINT experience_subjects_label_check CHECK (label <> ''),
    -- the subject's Wikipedia article, which the card links the name to: the English one, or for a
    -- famous person without one an article in another language
    article_url   varchar(1000),
    -- the form the work shows the subject in (P3831), without the 'as' the card says:
    -- 'equestrian' on the Lady Godiva statue in Coventry, on whichever line the figure stands
    role          varchar(60) CONSTRAINT experience_subjects_role_check CHECK (role <> ''),
    -- the source whose run read it (Monuments & memorials, 6; Famous people's markers, 14, and houses, 15), or 11 for a curator's line
    source_id     integer NOT NULL CONSTRAINT experience_subjects_source_id_fkey REFERENCES experience_sources(id),
    read_from     varchar(12) NOT NULL,
    -- the statement read, where read_from = 'statement': the Lincoln Memorial's P547 statement, or the
    -- P19 statement of the person whose birthplace it names
    statement     varchar(80)
        CONSTRAINT experience_subjects_statement_check CHECK (source_id_fits_scheme('wikidata-statement', statement)),
    CONSTRAINT experience_subjects_pkey PRIMARY KEY (experience_id, line, ordinal),
    CONSTRAINT experience_subjects_experience_id_line_fkey FOREIGN KEY (experience_id, line)
        REFERENCES experience_subject_lines (experience_id, line) ON DELETE CASCADE,
    CONSTRAINT experience_subjects_statement_read CHECK ((read_from = 'statement') = (statement IS NOT NULL)),
    CONSTRAINT experience_subjects_curator_read CHECK ((read_from = 'curator') = (source_id = 11)),
    -- MAX_COMMEMORATED_SUBJECTS of @tyr/shared/commemorates, which no reading or list passes
    CONSTRAINT experience_subjects_cap CHECK (ordinal < 50)
);
ALTER TABLE experience_subjects DROP CONSTRAINT IF EXISTS experience_subjects_read_from_check;
ALTER TABLE experience_subjects ADD CONSTRAINT experience_subjects_read_from_check
    CHECK (read_from IN ('statement', 'category', 'lead-reading', 'map-tag', 'photo', 'article', 'biography', 'curator'));
ALTER TABLE experience_subjects DROP CONSTRAINT IF EXISTS experience_subjects_article_url_check;
ALTER TABLE experience_subjects ADD CONSTRAINT experience_subjects_article_url_check
    CHECK (article_url ~ '^https://[a-z][a-z-]{1,15}\.wikipedia\.org/wiki/.+');
-- Who the subject was, as Wikidata's short English description says it (#3363): 'Austrian dramatist and
-- poet (1791-1872)' of Franz Grillparzer in Vienna. Written by the runs of sources 14 and 15, and by a curator's
-- list for whomever they find by name. NULL where Wikidata has none, and on what the other runs wrote,
-- which read none.
ALTER TABLE experience_subjects ADD COLUMN IF NOT EXISTS description varchar(250);
ALTER TABLE experience_subjects DROP CONSTRAINT IF EXISTS experience_subjects_description_check;
ALTER TABLE experience_subjects ADD CONSTRAINT experience_subjects_description_check CHECK (description <> '');
-- What the inscription of a famous person's marker, the article of their house or their own statement
-- says they did there (ADR-0279, ADR-0293), a list of
-- LIFE_ACTS of @tyr/shared/commemorates in the order of a life: {lived,worked,died} on Elin Pelin's
-- stele in Sofia, {held} for Nelson Mandela at Pollsmoor Prison (#3910). Empty where the inscription says none of them: J. R. R. Tolkien's in Oxford.
-- At a marker with no words a photo beside it says it: {lived} on Albert Einstein's in Berlin (ADR-0294).
-- NULL on every other subject and on a place whose acts no run has read yet. The runs of sources 14
-- and 15 write them with the line and leave the ones the place holds where no answer came; a curator who
-- corrects them writes them on their own list: Giacomo Leopardi {died} at his marker in Naples.
ALTER TABLE experience_subjects ADD COLUMN IF NOT EXISTS acts varchar(8)[];
-- Whether they did it near the marker and not at it: Charles Dickens lived near his plaque in Portsmouth.
-- NULL where the acts are.
ALTER TABLE experience_subjects ADD COLUMN IF NOT EXISTS near boolean;
ALTER TABLE experience_subjects DROP CONSTRAINT IF EXISTS experience_subjects_acts_check;
ALTER TABLE experience_subjects ADD CONSTRAINT experience_subjects_acts_check
    CHECK (acts <@ ARRAY['born', 'lived', 'studied', 'worked', 'held', 'died']::varchar[]);
ALTER TABLE experience_subjects DROP CONSTRAINT IF EXISTS experience_subjects_acts_read;
ALTER TABLE experience_subjects ADD CONSTRAINT experience_subjects_acts_read
    CHECK ((acts IS NULL) = (near IS NULL) AND NOT (near AND acts = '{}')
        AND (acts IS NULL OR (line = 'commemorates' AND read_from IN ('map-tag', 'photo', 'article', 'biography', 'statement', 'curator'))));
-- The years the inscription or the article says they were there (ADR-0280): 1723 and 1759 on George Frideric Handel's
-- plaque in London, the same year twice where it names one, and one of the two where it says only when
-- they came or left: Golda Meir lived at her marker in Kyiv until 1903. NULL where it says neither, on
-- every other subject, and never a life's years beside a name. Written and corrected as the acts are.
ALTER TABLE experience_subjects ADD COLUMN IF NOT EXISTS from_year smallint;
ALTER TABLE experience_subjects ADD COLUMN IF NOT EXISTS until_year smallint;
ALTER TABLE experience_subjects DROP CONSTRAINT IF EXISTS experience_subjects_years_check;
ALTER TABLE experience_subjects ADD CONSTRAINT experience_subjects_years_check
    CHECK (from_year BETWEEN 1 AND 2100 AND until_year BETWEEN 1 AND 2100 AND from_year <= until_year);
ALTER TABLE experience_subjects DROP CONSTRAINT IF EXISTS experience_subjects_years_read;
ALTER TABLE experience_subjects ADD CONSTRAINT experience_subjects_years_read
    CHECK (acts IS NOT NULL OR (from_year IS NULL AND until_year IS NULL));
-- A subject stands on one line only (#2421): Big Vishnu's Garuda is whom it commemorates or what
-- it depicts, never both. A curator's edit that would list one twice is refused by this index.
CREATE UNIQUE INDEX IF NOT EXISTS experience_subjects_one_line ON experience_subjects (experience_id, item);

-- The lines are rows, never keys of the place's metadata (ADR-0225 decision 7).
ALTER TABLE experiences DROP CONSTRAINT IF EXISTS experiences_metadata_holds_no_subject_line_check;
ALTER TABLE experiences ADD CONSTRAINT experiences_metadata_holds_no_subject_line_check
    CHECK (NOT (metadata ?| ARRAY['commemorates', 'depicts']));

-- What one language model answered about one place's whole Commemorates line, read against the lead
-- of the place's article (#3365, ADR-0295): for every subject of the line, whether the text says the
-- place commemorates it. Two models are asked, and a subject they refuse is no value of the line:
-- the Vaillancourt Fountain in San Francisco is named after the sculptor who made it, which
-- Wikidata's 'named after' alone cannot tell. One row per article, set of subjects, model and
-- question: a model is asked again only once the article has a later revision, and its answer then
-- replaces the row. A call that failed keeps none. Writer and reader:
-- services/sync/places/lineCheckStore.ts.
CREATE TABLE IF NOT EXISTS workbench.subject_line_checks (
    -- the edition as Wikidata's sitelinks name it: enwiki, or the edition a lead's pick was read on (ADR-0208)
    wiki     varchar(40) NOT NULL,
    -- the article's title on that edition, as the run asked it: 'Vaillancourt Fountain'
    title    text NOT NULL,
    -- the items of the line, by number: {Q2861981}
    subjects varchar(16)[] NOT NULL CONSTRAINT subject_line_checks_subjects_check CHECK (cardinality(subjects) > 0),
    model    varchar(60) NOT NULL,
    -- the version of the question asked (LINE_QUESTION_VERSION in services/sync/places/lineCheck.ts)
    question smallint NOT NULL CONSTRAINT subject_line_checks_question_check CHECK (question > 0),
    -- the revision of the article whose lead was read
    revid    bigint NOT NULL,
    -- one answer per subject: [{"item": "Q2861981", "verdict": "not_this", "subject": "", "evidence": "designed by"}]
    answers  jsonb NOT NULL CONSTRAINT subject_line_checks_answers_check CHECK (jsonb_typeof(answers) = 'array'),
    asked_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT subject_line_checks_pkey PRIMARY KEY (wiki, title, subjects, model, question)
);
