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

-- A trip is held to what stood (#2653, ADR-0224 decision 6, ADR-0225 decisions 41, 43 and 44): a
-- dated trip on a place is taken only where the place may have stood on one of its days, a dated
-- sighting of a work only where the work may have been at its venue then, the venue standing and not
-- surely closed. Each date is compared by its outer days, so a date that does not settle the
-- question is taken (ADR-0217 decision 6): Nelson's Pillar, destroyed on 8 March 1966, takes a trip of
-- 1966 and refuses one of 1970. A trip with no date is never compared. Asked by db/visitWriter.ts
-- inside the statement that writes a traveller's date, and by the trips read, which marks a trip whose
-- place's dates changed after it was written; a merge's copy and an untick's Undo carry a trip as it
-- was, and are never refused by it.

-- Class (a): the rule a traveller's dated trip is held to, asked inside the writing statement. Whether
-- the place may have stood on a day from day_from to day_until, by the outer days of its stood periods
-- that name no kind; a place with none stood at every date. A membership's own end is not read: Frick
-- Madison closed as a museum in 2024 while its building stands (ADR-0225 decision 42). The Cathedral of
-- Christ the Saviour in Moscow, destroyed in 1931 and rebuilt in 2000: false for 1980.
CREATE OR REPLACE FUNCTION place_stood_within(place integer, day_from integer, day_until integer) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT NOT EXISTS (SELECT 1 FROM place_periods p
                      WHERE p.experience_id = place AND p.kind_id IS NULL AND p.says = 'stood')
      OR EXISTS (SELECT 1 FROM place_periods p
                  WHERE p.experience_id = place AND p.kind_id IS NULL AND p.says = 'stood'
                    AND period_meets(p.from_first, p.ended, p.until_last, day_from, day_until))
$$;
COMMENT ON FUNCTION place_stood_within(integer, integer, integer) IS 'Whether the place may have stood on a day of the range, by its stood periods that name no kind (#2653, ADR-0225 decision 41).';

-- Class (a): the rule a traveller's dated sighting is held to, asked inside the writing statement.
-- Whether the work may have been at the venue of its link on a day from day_from to day_until, by the
-- outer days of the link's periods; a link with none held the work at every date. The Isabella
-- Stewart Gardner Museum held The Concert until 18 March 1990: false for 2005.
CREATE OR REPLACE FUNCTION link_held_within(link integer, day_from integer, day_until integer) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT NOT EXISTS (SELECT 1 FROM experience_treasure_periods p WHERE p.link_id = link)
      OR EXISTS (SELECT 1 FROM experience_treasure_periods p
                  WHERE p.link_id = link AND period_meets(p.from_first, p.ended, p.until_last, day_from, day_until))
$$;
COMMENT ON FUNCTION link_held_within(integer, integer, integer) IS 'Whether the link may have held its work on a day of the range, by its periods (#2653, ADR-0225 decision 43).';

-- Class (a): the rule a traveller's dated sighting is held to, asked inside the writing statement.
-- Whether the venue was surely closed on the day: a closure whose start's last day is on or before it,
-- with no end or an end whose first day is on or after it. A closure whose start is not known closes
-- no day surely. The Pergamon Museum, closed from 23 October 2023 until 2027: true all through 2025.
CREATE OR REPLACE FUNCTION venue_closed_on(venue integer, day integer) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM place_periods c
                  WHERE c.experience_id = venue AND c.says = 'closed' AND c.from_year IS NOT NULL
                    AND date_last(c.from_year, c.from_month, c.from_day, c.from_span) <= day
                    AND (NOT c.ended
                         OR (c.until_year IS NOT NULL
                             AND date_first(c.until_year, c.until_month, c.until_day, c.until_span) >= day)))
$$;
COMMENT ON FUNCTION venue_closed_on(integer, integer) IS 'Whether the venue was surely closed on the day (#2653, ADR-0225 decision 43).';

-- Class (a): the rule a traveller's dated sighting is held to, asked inside the writing statement.
-- Whether one day from day_from to day_until may have had the venue standing and the work at it, and,
-- where closures counts, the venue not surely closed. Each of those changes only on a day a period
-- begins or a closure ends, so the first day of the range and those days are the only ones asked.
CREATE OR REPLACE FUNCTION work_seen_within(link integer, venue integer, day_from integer, day_until integer,
                                            closures boolean) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM (SELECT day_from AS d
                   UNION SELECT p.from_first FROM experience_treasure_periods p WHERE p.link_id = link
                   UNION SELECT s.from_first FROM place_periods s
                          WHERE s.experience_id = venue AND s.kind_id IS NULL AND s.says = 'stood'
                   UNION SELECT date_first(c.until_year, c.until_month, c.until_day, c.until_span) + 1
                           FROM place_periods c
                          WHERE c.experience_id = venue AND c.says = 'closed' AND c.ended AND c.until_year IS NOT NULL) asked
     WHERE asked.d BETWEEN day_from AND day_until
       AND place_stood_within(venue, asked.d, asked.d) AND link_held_within(link, asked.d, asked.d)
       AND NOT (closures AND venue_closed_on(venue, asked.d)))
$$;
COMMENT ON FUNCTION work_seen_within(integer, integer, integer, integer, boolean) IS 'Whether one day of the range may have had the venue standing, the work at it and, where asked, the venue open (#2653, ADR-0225 decision 43).';

-- Class (a): the rule a traveller's dated trip is held to, asked inside the writing statement and by
-- the trips read. Why a trip from day_from to day_until does not fit, or NULL where it does or has no
-- date: place where the place, or the venue of the link, did not stand on any of its days (the Sydney
-- Opera House, built in 1973, for a trip of 1965); link where the work was not at the venue while it
-- stood (The Concert at the Gardner in 2005); closed where the venue was surely closed whenever the
-- work was there (the Pergamon Altar in 2025). A trip on a work names its venue by its link; one that
-- names none, and a trip on a region, is never refused.
CREATE OR REPLACE FUNCTION trip_misfit(place integer, link integer, day_from integer, day_until integer) RETURNS text
LANGUAGE plpgsql STABLE AS $$
DECLARE
  venue integer;
BEGIN
  IF day_from IS NULL THEN
    RETURN NULL;
  END IF;
  IF link IS NULL THEN
    RETURN CASE WHEN place IS NULL OR place_stood_within(place, day_from, day_until) THEN NULL ELSE 'place' END;
  END IF;
  SELECT l.experience_id INTO venue FROM experience_treasures l WHERE l.id = link;
  IF NOT place_stood_within(venue, day_from, day_until) THEN
    RETURN 'place';
  END IF;
  IF NOT work_seen_within(link, venue, day_from, day_until, false) THEN
    RETURN 'link';
  END IF;
  IF NOT work_seen_within(link, venue, day_from, day_until, true) THEN
    RETURN 'closed';
  END IF;
  RETURN NULL;
END;
$$;
COMMENT ON FUNCTION trip_misfit(integer, integer, integer, integer) IS 'Why a trip on the place, or on a work at the venue of the link, does not fit what stood on its days: place, link or closed; NULL where it fits (#2653, ADR-0225 decisions 41 and 43).';
