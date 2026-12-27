-- A traveller's visits (#2653, ADR-0219 decisions 1 and 2, ADR-0225 decision 40, ADR-0227): one row per
-- traveller and thing met, on exactly one of three: a place of the catalogue (the Uffizi; a station of
-- the Struve Geodetic Arc; a whole ticked as a whole, no place of it named), a work seen in a museum (the Mona
-- Lisa), or a region of a world view (Toscana). Trips hang under a visit of any of the three, the same
-- way: "somewhere in Tuscany, around 2015" is a tick on Toscana with one trip of the year 2015. The
-- traveller's own data: read and written only under /api/users/me, by its owner.

-- What the traveller met. A tick on a place is a row on that place and nothing else: a whole is read
-- visited through its parts' rows (ADR-0199), a place a ticked place lies within through the relation
-- (ADR-0246). Seeing a work writes the work's row and its venue's (ADR-0199 decision 6). A row on a
-- region is the region that was clicked, nothing more (ADR-0219 decision 3); a region with neither a
-- division nor an outline takes no tick (region_placeable()), which the writer refuses. A tick is never
-- lost when its region goes (ADR-0219 decision 6): the region writer moves it, in the edit's
-- transaction, to the region that takes the old one's place, plainly where it still counts, and
-- otherwise as a lighter tick that keeps the name of the region it was on, the change that moved it
-- and the regions now on that ground, for the traveller to answer ("Tuscany was divided in three.
-- Which were you in?"). A world view's deletion moves its ticks to another view's region of the same
-- ground. The key refuses the one delete that would leave a tick nowhere to go.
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
    -- A tick a region edit moved and turned lighter: the region it was on ("Tuscany"), the change that
    -- moved it, and the regions now on that ground, empty where there are none ("Tuscany is no longer
    -- on this map"). All three empty on every other row, and emptied once the traveller answers.
    former_region_name varchar(255),
    former_change_id   integer
        CONSTRAINT user_visits_former_change_id_fkey REFERENCES region_changes(id) ON DELETE SET NULL,
    offered_region_ids integer[],
    CONSTRAINT user_visits_asked_on_a_region CHECK (offered_region_ids IS NULL OR region_id IS NOT NULL),
    CONSTRAINT user_visits_asked_names_its_region CHECK ((offered_region_ids IS NULL) = (former_region_name IS NULL)),
    CONSTRAINT user_visits_one_referent CHECK (num_nonnulls(experience_id, treasure_id, region_id) = 1)
);
COMMENT ON TABLE user_visits IS 'A traveller''s visits, one row per thing met: a place, a work or a region, exactly one (#2653, ADR-0219 decision 1). A whole is read visited through its parts'' rows, never written; a row on a place a merge folded is kept for the undo and never read. Written by db/visitWriter.ts alone; read by db/visits.ts.';
COMMENT ON COLUMN user_visits.region_id IS 'The region ticked, or the one a region edit moved the tick to (ADR-0219 decision 6). ON DELETE NO ACTION: the region writer moves every tick before it deletes, so the key refuses only a delete that leaves a tick nowhere to go.';
COMMENT ON COLUMN user_visits.offered_region_ids IS 'On a tick a region edit moved and turned lighter, the regions now on the ground of the region it was on, which the traveller is asked to choose from; empty where there are none, NULL on every other row.';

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
-- The moved ticks a traveller is asked about.
CREATE INDEX IF NOT EXISTS user_visits_asked ON user_visits (user_id) WHERE offered_region_ids IS NOT NULL;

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

-- What a separation is, beside the question it raises (the table: 01-schema.sql).
COMMENT ON TABLE experience_separations IS 'One kind''s membership of a place separated into a place of its own, by a curator (ADR-0144) or by the catalogue (ADR-0301), which takes every record that joined a part by an item of another place and says so in moved (db/separations.ts): what moved, the identifier the two were set apart on and whether a curator''s word was written on it; undone by merging the two again, which merge_id names.';

-- The question which of two places a traveller visited, raised when a curator or the catalogue
-- separated the place they ticked into two (ADR-0144, ADR-0301, #1887): the visit stays on the
-- original place until they answer.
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
COMMENT ON TABLE separated_visit_questions IS 'A traveller''s question which of two places they visited, raised when a curator or the catalogue separated the place they ticked (ADR-0144, ADR-0301, #1887): the visit stays on the original place until they answer. Written by db/visitWriter.ts alone.';
CREATE INDEX IF NOT EXISTS separated_visit_questions_user ON separated_visit_questions (user_id) WHERE answer IS NULL;

-- A trip is held to what stood (#2653, #2891, ADR-0224 decision 6, ADR-0225 decisions 41, 43 and 44):
-- a dated trip on a place is taken only where the place may have stood on one of its days, a dated
-- sighting of a work only where the work may have been at its venue then, the venue standing and not
-- surely closed, and a dated trip on a region only where the region may have existed then, its
-- beginning included. Each date is compared by its outer days, so a date that does not settle the
-- question is taken (ADR-0217 decision 6): Nelson's Pillar, destroyed on 8 March 1966, takes a trip of
-- 1966 and refuses one of 1970. A trip with no date is never compared. Asked by db/visitWriter.ts
-- inside the statement that writes a traveller's date, and by the trips read, which marks a trip whose
-- place's or region's dates changed after it was written; a merge's copy and an untick's Undo carry a
-- trip as it was, and are never refused by it.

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
-- no day surely, and one of a named part closes no venue (of_the_whole_place(), 05-time.sql). The
-- Pergamon Museum, closed from 23 October 2023 until 2027: true all through 2025.
CREATE OR REPLACE FUNCTION venue_closed_on(venue integer, day integer) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM place_periods c
                  WHERE c.experience_id = venue AND c.says = 'closed' AND of_the_whole_place(c.part)
                    AND c.from_year IS NOT NULL
                    AND date_last(c.from_year, c.from_month, c.from_day, c.from_span) <= day
                    AND (NOT c.ended
                         OR (c.until_year IS NOT NULL
                             AND date_first(c.until_year, c.until_month, c.until_day, c.until_span) >= day)))
$$;
COMMENT ON FUNCTION venue_closed_on(integer, integer) IS 'Whether the venue was surely closed on the day (#2653, ADR-0225 decision 43).';

-- Class (a): the rule a traveller's dated trip is held to, asked inside the writing statement. Whether
-- one day from day_from to day_until may have had the place standing, the work of the link at it where
-- a link is named, and, where closures counts, the place not surely closed. Each of those changes only
-- on a day a period begins or a closure ends, so the first day of the range and those days are the only
-- ones asked. The place stands by the outer days of its stood periods that name no kind, and one with
-- none stood at every date. A membership's own end is not read: Frick Madison closed as a museum in
-- 2024 while its building stands (ADR-0225 decision 42). The Cathedral of Christ the Saviour in
-- Moscow, destroyed in 1931 and rebuilt in 2000: false for 1980. This is the one spelling of that rule
-- in the schema; the lists of a past year ask it in place (placeStandsSql, backend/src/db/readDays.ts),
-- and pastLists.db.test.ts holds the two to one answer.
CREATE OR REPLACE FUNCTION seen_within(place integer, link integer, day_from integer, day_until integer,
                                       closures boolean) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM (SELECT day_from AS d
                   UNION SELECT p.from_first FROM experience_treasure_periods p WHERE p.link_id = link
                   UNION SELECT s.from_first FROM place_periods s
                          WHERE s.experience_id = place AND s.kind_id IS NULL AND s.says = 'stood'
                   UNION SELECT date_first(c.until_year, c.until_month, c.until_day, c.until_span) + 1
                           FROM place_periods c
                          WHERE c.experience_id = place AND c.says = 'closed' AND of_the_whole_place(c.part)
                            AND c.ended AND c.until_year IS NOT NULL) asked
     WHERE asked.d BETWEEN day_from AND day_until
       AND (NOT EXISTS (SELECT 1 FROM place_periods s
                         WHERE s.experience_id = place AND s.kind_id IS NULL AND s.says = 'stood')
            OR EXISTS (SELECT 1 FROM place_periods s
                        WHERE s.experience_id = place AND s.kind_id IS NULL AND s.says = 'stood'
                          AND period_meets(s.from_first, s.ended, s.until_last, asked.d, asked.d)))
       AND link_held_within(link, asked.d, asked.d)
       AND NOT (closures AND venue_closed_on(place, asked.d)))
$$;
COMMENT ON FUNCTION seen_within(integer, integer, integer, integer, boolean) IS 'Whether one day of the range may have had the place standing, the work of the link at it where one is named, and, where asked, the place open (#2653, ADR-0225 decisions 41 and 43).';

-- Class (a): the rule a traveller's dated trip on a region is held to, asked inside the writing
-- statement. Whether the region may have existed on a day from day_from to day_until, by the outer days
-- of its period; a region with none existed at every date (ADR-0225 decision 41). South Sudan, from
-- 9 July 2011: false for 2005, true for 2011, since the year does not settle it.
CREATE OR REPLACE FUNCTION region_existed_within(region integer, day_from integer, day_until integer) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT NOT EXISTS (SELECT 1 FROM regions r WHERE r.id = region)
      OR EXISTS (SELECT 1 FROM regions r
                  WHERE r.id = region AND period_meets(r.from_first, r.ended, r.until_last, day_from, day_until))
$$;
COMMENT ON FUNCTION region_existed_within(integer, integer, integer) IS 'Whether the region may have existed on a day of the range, by its period (#2891, ADR-0225 decision 41).';

-- The form before a trip on a region was held to its region's period (#2891), and the two functions
-- seen_within() holds in one (#3352).
DROP FUNCTION IF EXISTS trip_misfit(integer, integer, integer, integer);
DROP FUNCTION IF EXISTS place_stood_within(integer, integer, integer);
DROP FUNCTION IF EXISTS work_seen_within(integer, integer, integer, integer, boolean);

-- Class (a): the rule a traveller's dated trip is held to, asked inside the writing statement and by
-- the trips read. Why a trip from day_from to day_until does not fit, or NULL where it does or has no
-- date: place where the place, or the venue of the link, did not stand on any of its days (the Sydney
-- Opera House, built in 1973, for a trip of 1965); link where the work was not at the venue while it
-- stood (The Concert at the Gardner in 2005); closed where the venue was surely closed whenever the
-- work was there (the Pergamon Altar in 2025); region where the region did not exist on any of its
-- days (South Sudan in 2005, Artsakh in 2025). A trip on a work names its venue by its link; one that
-- names none is never refused.
CREATE OR REPLACE FUNCTION trip_misfit(place integer, link integer, region integer, day_from integer, day_until integer)
RETURNS text
LANGUAGE plpgsql STABLE AS $$
DECLARE
  seen_at integer := place;
BEGIN
  IF day_from IS NULL THEN
    RETURN NULL;
  END IF;
  IF region IS NOT NULL THEN
    RETURN CASE WHEN region_existed_within(region, day_from, day_until) THEN NULL ELSE 'region' END;
  END IF;
  IF link IS NOT NULL THEN
    SELECT l.experience_id INTO seen_at FROM experience_treasures l WHERE l.id = link;
  END IF;
  IF NOT seen_within(seen_at, NULL, day_from, day_until, false) THEN
    RETURN 'place';
  END IF;
  IF link IS NULL THEN
    RETURN NULL;
  END IF;
  IF NOT seen_within(seen_at, link, day_from, day_until, false) THEN
    RETURN 'link';
  END IF;
  IF NOT seen_within(seen_at, link, day_from, day_until, true) THEN
    RETURN 'closed';
  END IF;
  RETURN NULL;
END;
$$;
COMMENT ON FUNCTION trip_misfit(integer, integer, integer, integer, integer) IS 'Why a trip on the place, on a work at the venue of the link, or on the region, does not fit what stood or existed on its days: place, link, closed or region; NULL where it fits (#2653, #2891, ADR-0225 decisions 41 and 43).';

-- Where a tick goes when its region does (ADR-0219 decisions 4 and 6, #2653). The region writer moves
-- every tick on a region an edit deletes to S, the region that takes its place in the view; where S
-- no longer says what the tick said, or the edit leaves no S, to a region of another world view that
-- holds the same ground; and where nothing holds it, the edit is refused. A tick turned lighter is
-- offered the regions now on its old ground. Asked by db/visitWriter.ts inside the edit's transaction,
-- before the regions go.

-- Class (c): for each of `regions`, the one region of another public world view, never `leaving_view`,
-- that a tick on it moves to: of the covering regions of each view (covering_regions()), one holding
-- the same bricks first, then the one of least ground, so the tick keeps as much of what it said as
-- any view can, then a leaf, then the earliest view. `same` says the two hold the same bricks and
-- `counted` that the haven is a leaf of its view. The Wikivoyage Tuscany goes to the Administrative
-- Toscana, same; a Greater London drawn over the division London to the Administrative London, a
-- leaf; a Tuscany no view holds but in a Central Italy and an Italy to the Central Italy; a
-- Wikivoyage Oceania whose Australia the Administrative view holds apart from its Oceania nowhere.
-- A closed region's tick goes nowhere, and a closed region is no haven (covering_regions()): Artsakh's
-- tick of 2019 is never carried to the region that holds its ground today (#2891).
CREATE OR REPLACE FUNCTION tick_havens(regions integer[], leaving_view integer)
RETURNS TABLE (region_id integer, haven integer, same boolean, counted boolean)
LANGUAGE sql STABLE AS $$
  WITH covers AS MATERIALIZED (
    SELECT c.region_id, c.cover, w.id AS view_id, h.is_leaf
      FROM world_views w
     CROSS JOIN LATERAL covering_regions(ARRAY(SELECT o.id FROM regions o WHERE o.id = ANY(regions) AND NOT o.ended), w.id) c
      JOIN regions h ON h.id = c.cover
     WHERE w.id <> leaving_view AND w.is_public),
  ground AS MATERIALIZED (
    SELECT b.region_id AS cover, sum(b.km2) AS km2
      FROM region_bricks(ARRAY(SELECT DISTINCT c.cover FROM covers c)) b GROUP BY b.region_id),
  judged AS MATERIALIZED (
    SELECT c.*, regions_hold_same_bricks(c.region_id, c.cover) AS same, g.km2
      FROM covers c JOIN ground g ON g.cover = c.cover)
  SELECT DISTINCT ON (j.region_id) j.region_id, j.cover, j.same, j.is_leaf
    FROM judged j
   ORDER BY j.region_id, j.same DESC, j.km2, j.is_leaf DESC, j.view_id, j.cover
$$;
COMMENT ON FUNCTION tick_havens(integer[], integer) IS 'For each region given, the region of another public world view a tick on it moves to when it goes: same bricks first, then the least ground, then a leaf, then the earliest view (ADR-0219 decisions 4 and 6).';

-- Class (c): the regions a tick moved onto `region` is offered, its old ground being the divisions
-- `divisions` (the bricks of the region it was on): the highest regions under `region` all of whose
-- bricks lie on that ground, each a division of it or one under one, in name order. Tuscany split
-- into Metropolitan Florence, Siena and Maremma under Central Italy offers the three, and Umbria
-- beside them none; a Tuscany whose land went with it offers nothing ("Tuscany is no longer on this
-- map"). A region it was on that held no division offers every region under `region` a tick may be
-- made on, as they stand. None of `leaving`, the regions the same edit deletes, and no closed region.
CREATE OR REPLACE FUNCTION tick_offers(region integer, divisions integer[], leaving integer[])
RETURNS integer[]
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE below (id, depth) AS (
    SELECT c.id, 1 FROM regions c WHERE c.parent_region_id = region AND NOT c.id = ANY(leaving) AND NOT c.ended
    UNION ALL
    SELECT c.id, below.depth + 1 FROM below JOIN regions c ON c.parent_region_id = below.id
     WHERE NOT c.id = ANY(leaving) AND NOT c.ended AND below.depth < 32),
  bricks AS MATERIALIZED (
    SELECT b.region_id, b.division_id FROM region_bricks(ARRAY(SELECT below.id FROM below)) b),
  brick_up (region_id, division_id, ancestor, depth) AS (
    SELECT b.region_id, b.division_id, b.division_id, 0 FROM bricks b
    UNION ALL
    SELECT u.region_id, u.division_id, d.parent_id, u.depth + 1
      FROM brick_up u JOIN administrative_divisions d ON d.id = u.ancestor
     WHERE d.parent_id IS NOT NULL AND u.depth < 16),
  on_ground AS MATERIALIZED (
    SELECT b.region_id FROM bricks b
     GROUP BY b.region_id
    HAVING bool_and(EXISTS (SELECT 1 FROM brick_up u
                             WHERE u.region_id = b.region_id AND u.division_id = b.division_id
                               AND u.ancestor = ANY(divisions)))),
  offered AS (
    SELECT g.region_id AS id FROM on_ground g JOIN regions r ON r.id = g.region_id
     WHERE r.parent_region_id NOT IN (SELECT o.region_id FROM on_ground o)
    UNION
    SELECT c.id FROM regions c
     WHERE cardinality(divisions) = 0 AND c.parent_region_id = region AND NOT c.id = ANY(leaving)
       AND NOT c.ended AND region_placeable(c.id))
  SELECT ARRAY(SELECT o.id FROM offered o JOIN regions r ON r.id = o.id ORDER BY r.name, r.id)
$$;
COMMENT ON FUNCTION tick_offers(integer, integer[], integer[]) IS 'The regions a tick moved onto the region given is offered: the highest ones under it lying on its old ground, or, where that ground held no division, every region under it that takes a tick (ADR-0219 decision 6).';

-- Class (a): a deleted account leaves nothing of its visits (ADR-0225, #1176), and a merge's record
-- keeps some no key reaches: the visits it copied onto the place that stays or changed there, with
-- their notes, ratings and days, for its undo. Those of the account go, and those of a visit already
-- taken off, which name nobody any more. An undo writes only to a visit that still stands, so it does
-- the same without them. It runs before the delete, while the account's visits still name it, and
-- holds them first: a merge under way that writes one of them commits its record before the read below.
CREATE OR REPLACE FUNCTION merges_forget_account() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM user_visits v WHERE v.user_id = OLD.id ORDER BY v.id FOR UPDATE;
  UPDATE experience_merges m
     SET moved = jsonb_set(m.moved, '{visits}', m.moved->'visits' || jsonb_build_object(
           'inserted', (SELECT coalesce(jsonb_agg(i.visit), '[]') FROM jsonb_array_elements(m.moved #> '{visits,inserted}') i(visit)
                         JOIN user_visits v ON v.id = (i.visit->>'id')::int AND v.user_id <> OLD.id),
           'updated', (SELECT coalesce(jsonb_agg(u.visit), '[]') FROM jsonb_array_elements(m.moved #> '{visits,updated}') u(visit)
                        JOIN user_visits v ON v.id = (u.visit #>> '{before,id}')::int AND v.user_id <> OLD.id)))
   WHERE m.moved #> '{visits,inserted}' <> '[]' OR m.moved #> '{visits,updated}' <> '[]';
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_merges_forget_account ON users;
CREATE TRIGGER trg_merges_forget_account
    BEFORE DELETE ON users
    FOR EACH ROW EXECUTE FUNCTION merges_forget_account();
