-- A traveller's visits (#2653, ADR-0219 decisions 1 and 2, ADR-0225 decision 40, ADR-0227): one row per
-- traveller and thing met, on exactly one of three: a place of the catalogue (the Uffizi; a station of
-- the Struve Geodetic Arc; a whole ticked as a whole, read "? of N"), a work seen in a museum (the Mona
-- Lisa), or a region of a world view (Toscana). Trips hang under a visit of any of the three, the same
-- way: "somewhere in Tuscany, around 2015" is a tick on Toscana with one trip of the year 2015. The
-- traveller's own data: read and written only under /api/users/me, by its owner.

-- What the traveller met. A tick on a place is a row on that place and nothing else: a whole is read
-- visited through its parts' rows (ADR-0199), a place a ticked place lies within through the relation
-- (ADR-0246). Seeing a work writes the work's row and its venue's (ADR-0199 decision 6). A row on a
-- region is the region that was clicked, nothing more (ADR-0219 decision 3); a region with neither a
-- division nor an outline takes no tick (region_placeable()), which the writer refuses. Deleting a
-- region that carries a tick is refused by the key, whichever region writer asks (#764); a world
-- view's deletion takes its ticks with it, in the statement that deletes it.
-- Writer: db/visitWriter.ts. Reader: db/visits.ts.
CREATE TABLE IF NOT EXISTS user_visits (
    id            SERIAL CONSTRAINT user_visits_pkey PRIMARY KEY,
    user_id       integer NOT NULL CONSTRAINT user_visits_user_id_fkey REFERENCES users(id) ON DELETE CASCADE,
    experience_id integer CONSTRAINT user_visits_experience_id_fkey REFERENCES experiences(id) ON DELETE CASCADE,
    treasure_id   integer,
    region_id     integer CONSTRAINT user_visits_region_id_fkey REFERENCES regions(id) ON DELETE NO ACTION,
    -- When the tick was made, never when the traveller was there: that is a trip's.
    marked_at     timestamptz NOT NULL DEFAULT now(),
    notes         text,
    rating        integer CONSTRAINT user_visits_rating_check CHECK (rating BETWEEN 1 AND 5),
    CONSTRAINT user_visits_one_referent CHECK (num_nonnulls(experience_id, treasure_id, region_id) = 1)
);
COMMENT ON TABLE user_visits IS 'A traveller''s visits, one row per thing met: a place, a work or a region, exactly one (#2653, ADR-0219 decision 1). A whole is read visited through its parts'' rows, never written; a row on a place a merge folded is kept for the undo and never read. Written by db/visitWriter.ts alone; read by db/visits.ts.';
COMMENT ON COLUMN user_visits.region_id IS 'The region ticked. ON DELETE NO ACTION: a hierarchy edit that would delete a ticked region is refused (#764), and a world view''s deletion removes its ticks in the same statement.';

-- The key into a work, added here and again on every load, so a database whose works tables were
-- dropped and created again holds it.
ALTER TABLE user_visits DROP CONSTRAINT IF EXISTS user_visits_treasure_id_fkey;
ALTER TABLE user_visits ADD CONSTRAINT user_visits_treasure_id_fkey
    FOREIGN KEY (treasure_id) REFERENCES treasures(id) ON DELETE CASCADE;

-- One row per traveller and thing met.
CREATE UNIQUE INDEX IF NOT EXISTS user_visits_place ON user_visits (user_id, experience_id) WHERE experience_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS user_visits_work ON user_visits (user_id, treasure_id) WHERE treasure_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS user_visits_region ON user_visits (user_id, region_id) WHERE region_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS user_visits_user ON user_visits (user_id);
-- What a curator's card asks of a place, and what a delete of a place, a work or a region checks.
CREATE INDEX IF NOT EXISTS user_visits_on_place ON user_visits (experience_id) WHERE experience_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS user_visits_on_work ON user_visits (treasure_id) WHERE treasure_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS user_visits_on_region ON user_visits (region_id) WHERE region_id IS NOT NULL;

-- A visit's trips (ADR-0202, ADR-0219 decision 2): each a time the traveller was there, with a date
-- known to a day, a month, a year or not at all. Which of the three are set is the precision; all
-- three empty is "I don't remember". A visit with no trip is a visit with no date. A trip of a work
-- seen names the venue it was seen at, by the link of the venue's list the work was ticked from
-- (at_link_id, ADR-0225 decision 43): the Mona Lisa seen at the Louvre in 2015.
-- Writer: db/visitWriter.ts. Reader: controllers/experience/tripController.ts.
CREATE TABLE IF NOT EXISTS user_visit_trips (
    id         SERIAL CONSTRAINT user_visit_trips_pkey PRIMARY KEY,
    visit_id   integer NOT NULL CONSTRAINT user_visit_trips_visit_id_fkey REFERENCES user_visits(id) ON DELETE CASCADE,
    year       smallint CONSTRAINT user_visit_trips_year_check CHECK (year >= 1900),
    month      smallint CONSTRAINT user_visit_trips_month_check CHECK (month BETWEEN 1 AND 12),
    day        smallint CONSTRAINT user_visit_trips_day_check CHECK (day BETWEEN 1 AND 31),
    -- The outer days of the date, by periodOf (@tyr/shared/lifetime): March 2022 is 1 to 31 March,
    -- 2022 the whole year, no date none. Written by the writer beside the date, and held to it below.
    first_day  integer,
    last_day   integer,
    at_link_id integer,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT user_visit_trips_month_in_year CHECK (month IS NULL OR year IS NOT NULL),
    CONSTRAINT user_visit_trips_day_in_month CHECK (day IS NULL OR month IS NOT NULL),
    -- A day the month has: make_date refuses 29 February 2023.
    CONSTRAINT user_visit_trips_real_day CHECK (day IS NULL OR make_date(year, month, day) IS NOT NULL),
    CONSTRAINT user_visit_trips_outer_days CHECK (
        first_day IS NOT DISTINCT FROM date_first(year::integer, month, day, NULL)
        AND last_day IS NOT DISTINCT FROM date_last(year::integer, month, day, NULL))
);
COMMENT ON TABLE user_visit_trips IS 'A traveller''s trips under a visit of any of its three, each with an approximate date: year, month and day each optional, a month only within a year and a day only within a month; all three empty is a trip they do not remember the date of (ADR-0202, #2653). Owner-only. Written by db/visitWriter.ts alone; read by controllers/experience/tripController.ts.';
COMMENT ON COLUMN user_visit_trips.first_day IS 'The first day the trip''s date may be, in the count periodOf (@tyr/shared/lifetime) orders days by; NULL on a trip with no date. Held to date_first() by user_visit_trips_outer_days.';
COMMENT ON COLUMN user_visit_trips.last_day IS 'The last day the trip''s date may be, counted as first_day; NULL on a trip with no date. Held to date_last() by user_visit_trips_outer_days.';
COMMENT ON COLUMN user_visit_trips.at_link_id IS 'On a trip of a work seen, the link of the venue it was seen at (ADR-0225 decision 43); NULL on any other trip, and where the link has gone: the trip stays.';
CREATE INDEX IF NOT EXISTS user_visit_trips_visit ON user_visit_trips (visit_id);
CREATE INDEX IF NOT EXISTS user_visit_trips_at_link ON user_visit_trips (at_link_id) WHERE at_link_id IS NOT NULL;

-- The key into a work's link, added again on every load as the key into a work is.
ALTER TABLE user_visit_trips DROP CONSTRAINT IF EXISTS user_visit_trips_at_link_id_fkey;
ALTER TABLE user_visit_trips ADD CONSTRAINT user_visit_trips_at_link_id_fkey
    FOREIGN KEY (at_link_id) REFERENCES experience_treasures(id) ON DELETE SET NULL;

-- The question which of two places a traveller visited, raised when a curator separated the place
-- they ticked into two (ADR-0144, #1887): the visit stays on the original place until they answer.
-- Writer: db/visitWriter.ts, for a separation and its reopening.
CREATE TABLE IF NOT EXISTS separated_visit_questions (
    id            SERIAL CONSTRAINT separated_visit_questions_pkey PRIMARY KEY,
    separation_id integer NOT NULL CONSTRAINT separated_visit_questions_separation_id_fkey
                  REFERENCES experience_separations(id) ON DELETE CASCADE,
    visit_id      integer NOT NULL CONSTRAINT separated_visit_questions_visit_id_fkey
                  REFERENCES user_visits(id) ON DELETE CASCADE,
    user_id       integer NOT NULL CONSTRAINT separated_visit_questions_user_id_fkey REFERENCES users(id) ON DELETE CASCADE,
    asked_at      timestamptz NOT NULL DEFAULT now(),
    answer        varchar(10) CONSTRAINT separated_visit_questions_answer_check CHECK (answer IN ('original', 'separated', 'both')),
    answered_at   timestamptz,
    CONSTRAINT separated_visit_questions_answered CHECK ((answer IS NULL) = (answered_at IS NULL)),
    CONSTRAINT separated_visit_questions_separation_id_visit_id_key UNIQUE (separation_id, visit_id)
);
COMMENT ON TABLE separated_visit_questions IS 'A traveller''s question which of two places they visited, raised when a curator separated the place they ticked (ADR-0144, #1887): the visit stays on the original place until they answer. Written by db/visitWriter.ts alone.';
CREATE INDEX IF NOT EXISTS separated_visit_questions_user ON separated_visit_questions (user_id) WHERE answer IS NULL;
