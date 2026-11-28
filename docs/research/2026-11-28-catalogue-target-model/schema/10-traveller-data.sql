-- =============================================================================================
-- 10. The traveller's data (#2653): one visit table whose referent is a place, a work, a region (through its key),
--    a country or an own point; trips under every referent; the walks on a section; the answers a visit's questions
--    got. A visit names the place it was made on and is read through places.merged_into_id: a merge moves no visit and
--    its undo moves none back (ADR-0046 d5), and the twins' ticks read as one (live_visits). Owner-only
--    content: never logged, part of the export and the erasure (users ON DELETE CASCADE).
-- =============================================================================================

-- A traveller's tick. Writer: the visit writer (putVisit); fold_visit(), move_key_holders() and move_view_ticks() when
-- two ticks become one or a region changes; world_view_delete_clears_derived() when an erasure takes a traveller's own
-- view.
CREATE TABLE IF NOT EXISTS visits (
    id                  int GENERATED ALWAYS AS IDENTITY CONSTRAINT visits_pkey PRIMARY KEY,
    user_id             int NOT NULL CONSTRAINT visits_user_id_fkey REFERENCES users ON DELETE CASCADE,
    place_id            int CONSTRAINT visits_place_id_fkey REFERENCES places,
    work_id             int CONSTRAINT visits_work_id_fkey REFERENCES works,
    -- a region, by its key (the one way to refer to a region): a view's region, or a canon region, read in each
    -- release through key_canon() ("somewhere in Tuscany"), so a new release rewrites no tick (a split into other
    -- regions reads as somewhere in, a replacement as closed) and Ukraine ticked under two releases is one tick. The key
    -- holds its region: a merge or a flatten moves the tick to the successor's key (repoint_region_keys()), the region
    -- writer moves it before it deletes a region, and the world-view writer calls move_view_ticks() before it deletes a
    -- view (ADR-0219 d6); a tick left is the refusal (region_keys_held)
    region_key_id       int CONSTRAINT visits_region_key_id_fkey REFERENCES region_keys,
    -- a country, as the point of view it was ticked under names it: "I've been to Cyprus" is the traveller's
    -- claim, never ground; it counts a leaf only where the country is one. country_release_id is the release it was
    -- ticked in; a dated trip reads the release of its own days (Artsakh in 2022, x-artsakh's view)
    country_id          smallint CONSTRAINT visits_country_id_fkey REFERENCES countries,
    country_pov_id      smallint CONSTRAINT visits_country_pov_id_fkey REFERENCES points_of_view,
    country_release_id  smallint CONSTRAINT visits_country_release_id_fkey REFERENCES canon_releases,
    -- an own point (ADR-0219 d8): Siena from the settlement list, "a beach near Vernazza" set on the map
    own_point_name      varchar(200) CONSTRAINT visits_own_point_name_check CHECK (btrim(own_point_name) <> ''),
    own_point_location  geometry(Point, 4326),
    own_point_radius_m  int CONSTRAINT visits_own_point_radius_m_check CHECK (own_point_radius_m > 0),
    own_point_made_from varchar(10) CONSTRAINT visits_own_point_made_from_check CHECK (own_point_made_from IN ('settlement', 'map')),
    marked_at           timestamptz NOT NULL DEFAULT now(),   -- when the tick was first made, never when the trip was
    updated_at          timestamptz NOT NULL DEFAULT now(),
    notes               text CONSTRAINT visits_notes_check CHECK (length(notes) <= 4000),
    rating              smallint CONSTRAINT visits_rating_check CHECK (rating BETWEEN 1 AND 5),
    -- a region tick an edit of the map moved and could not place exactly: "Tuscany was divided in three. Which were you in?"
    region_change_id    int CONSTRAINT visits_region_change_id_fkey REFERENCES region_changes ON DELETE SET NULL,
    CONSTRAINT visits_one_referent CHECK (num_nonnulls(place_id, work_id, region_key_id, country_id, own_point_location) = 1),
    CONSTRAINT visits_country_whole CHECK (num_nonnulls(country_id, country_pov_id, country_release_id) IN (0, 3)),
    CONSTRAINT visits_own_point_whole CHECK (num_nonnulls(own_point_name, own_point_location, own_point_radius_m, own_point_made_from) IN (0, 4)),
    CONSTRAINT visits_region_change_on_region_ticks CHECK (region_change_id IS NULL OR region_key_id IS NOT NULL),
    CONSTRAINT visits_id_user_id_key UNIQUE (id, user_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS visits_one_per_place ON visits (user_id, place_id) WHERE place_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS visits_one_per_work ON visits (user_id, work_id) WHERE work_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS visits_one_per_region_key ON visits (user_id, region_key_id) WHERE region_key_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS visits_one_per_country ON visits (user_id, country_id, country_pov_id) WHERE country_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS visits_place ON visits (place_id) WHERE place_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS visits_work ON visits (work_id) WHERE work_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS visits_region_key ON visits (region_key_id) WHERE region_key_id IS NOT NULL;
-- every reader of a traveller's visits reads them by traveller (live_visits, a user's erasure): the per-referent keys
-- above are partial, so none serves a read of all of one traveller's ticks, which would scan every traveller's
CREATE INDEX IF NOT EXISTS visits_user ON visits (user_id);
-- the ticks a region change names: a view's deletion takes its change rows, and each lets go of the ticks naming it
CREATE INDEX IF NOT EXISTS visits_region_change ON visits (region_change_id) WHERE region_change_id IS NOT NULL;

-- A trip under a visit: when, as an EDTF date ('2022-03'; NULL: "I don't remember"), from 1900 to next year (ADR-0202
-- d2; the next-year bound is visit_trips_fit's, as it moves with today). A dated trip to
-- a place, a region, a canon region, a country or a work's venue that did not stand on its days is refused at entry
-- (visit_trips_fit), so no stored flag marks it. On a work's visit, the venue it was seen at (the Great
-- Wave at the British Museum in 2022 and at the Met in 2024 are two trips, each counting its venue): named by the
-- traveller, or, on a dated trip, the one venue that held the work and was open then, which visit_trips_fit records
-- (the Pergamon Altar in 2025, its museum closed, is refused). An undated sighting of a work two venues hold
-- leaves it open and is asked which (ADR-0225 d41: visit_ground's asked). Writer: the visit writer (putVisit),
-- with the venue visit_trips_fit() records; fold_visit() moves a folded tick's trips.
CREATE TABLE IF NOT EXISTS visit_trips (
    id          int GENERATED ALWAYS AS IDENTITY CONSTRAINT visit_trips_pkey PRIMARY KEY,
    visit_id    int NOT NULL CONSTRAINT visit_trips_visit_id_fkey REFERENCES visits ON DELETE CASCADE,
    -- a year, a month or a day (ADR-0202 d2): "2022", "2022-03", "2022-03-14"; never "19XX", "196X" or "1965~"
    trip_date   text CONSTRAINT visit_trips_trip_date_check CHECK (trip_date ~ '^[0-9]{4}(-[0-9]{2}(-[0-9]{2})?)?$' AND edtf_ok(trip_date)
                                                                   AND edtf_day(trip_date, true) >= civil_day(1900, 1, 1)),
    days        int4range GENERATED ALWAYS AS (CASE WHEN trip_date IS NULL THEN NULL ELSE edtf_days(trip_date, trip_date) END) STORED,
    at_place_id int CONSTRAINT visit_trips_at_place_id_fkey REFERENCES places,
    created_at  timestamptz NOT NULL DEFAULT now(),   -- "saved as today in the last 2 hours"
    updated_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT visit_trips_id_visit_id_key UNIQUE (id, visit_id)
);
CREATE INDEX IF NOT EXISTS visit_trips_visit ON visit_trips (visit_id);
CREATE INDEX IF NOT EXISTS visit_trips_at_place ON visit_trips (at_place_id) WHERE at_place_id IS NOT NULL;

-- The traveller's answers to a visit's questions, one table: "which side" (a place whose ground lies on two
-- leaves: the Øresund Bridge, the Walls of Nicosia, Victoria Falls; a region drawn over two, Lake Baikal),
-- "where" (a dish, a class object, an event held at two places, a tick on a region the canon divides or a
-- split one), each answered by a tick of its own, made by the answer, which counts as a tick does (a lion seen at the
-- Nairobi Animal Orphanage and in the Maasai Mara is one tick on the lion with two answers); and "which" (a visit
-- made before its place was separated: the original, the separated one, or both, the second a tick of its own). An
-- own point given as "where" lies within the region it refines, or on its border on the side chosen
-- (#1171: visit_answers_fit). A side belongs to what it locates: the tick's own ground, or one sighting, a "where"
-- answer of the same tick that it qualifies (a hippo seen at Victoria Falls and at the Øresund Bridge is one tick with
-- two sightings, the falls seen from the Zambian bank and the bridge from Lernacken). Writer: the visit writer; a
-- "separated" answer re-points the visit to the other place.
CREATE TABLE IF NOT EXISTS visit_answers (
    id              int GENERATED ALWAYS AS IDENTITY CONSTRAINT visit_answers_pkey PRIMARY KEY,
    visit_id        int NOT NULL,
    user_id         int NOT NULL,
    question        varchar(5) NOT NULL CONSTRAINT visit_answers_question_check CHECK (question IN ('side', 'where', 'which')),
    answer_visit_id int,                  -- the tick the answer is: a side, a where, the second of "both"
    -- a side's sighting: the "where" answer of this visit it locates; NULL, the side of the visit's own tick
    where_answer_id int,
    made_by_answer  boolean NOT NULL DEFAULT false,
    other_place_id  int CONSTRAINT visit_answers_other_place_id_fkey REFERENCES places,   -- which: the place separated from it
    choice          varchar(9) CONSTRAINT visit_answers_choice_check CHECK (choice IN ('original', 'separated', 'both')),
    -- the traveller's mark on a "where" that names no place, a region or a point: whether what they saw was captive
    -- (a lion in the Maasai Mara, false). Where a place answers, its kind says it (place_captive()), so the mark is
    -- refused there (visit_answers_fit); NULL where the traveller has not said
    captive         boolean,
    answered_at     timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT visit_answers_shape CHECK (CASE WHEN question = 'which'
                                               THEN other_place_id IS NOT NULL AND choice IS NOT NULL AND (answer_visit_id IS NOT NULL) = (choice = 'both')
                                               ELSE answer_visit_id IS NOT NULL AND other_place_id IS NULL AND choice IS NULL END),
    CONSTRAINT visit_answers_two_visits CHECK (visit_id <> answer_visit_id),
    CONSTRAINT visit_answers_captive_on_where CHECK (captive IS NULL OR question = 'where'),
    CONSTRAINT visit_answers_sighting_on_side CHECK (where_answer_id IS NULL OR question = 'side'),
    CONSTRAINT visit_answers_id_visit_id_key UNIQUE (id, visit_id),
    CONSTRAINT visit_answers_visit_fkey FOREIGN KEY (visit_id, user_id) REFERENCES visits (id, user_id) ON DELETE CASCADE,
    CONSTRAINT visit_answers_answer_visit_fkey FOREIGN KEY (answer_visit_id, user_id) REFERENCES visits (id, user_id) ON DELETE CASCADE,
    -- a side locates a sighting of its own tick, and goes with it
    CONSTRAINT visit_answers_where_answer_fkey FOREIGN KEY (where_answer_id, visit_id) REFERENCES visit_answers (id, visit_id) ON DELETE CASCADE
);
-- one answer per tick it is, per sighting: one region may be the side of two sightings of one species
CREATE UNIQUE INDEX IF NOT EXISTS visit_answers_one_per_answer ON visit_answers (visit_id, answer_visit_id, where_answer_id) NULLS NOT DISTINCT
 WHERE answer_visit_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS visit_answers_where_answer ON visit_answers (where_answer_id) WHERE where_answer_id IS NOT NULL;
-- a tick's answers, read by the tick that asks and found by its deletion's cascade (the unique key above holds only
-- the answers that name a tick)
CREATE INDEX IF NOT EXISTS visit_answers_visit ON visit_answers (visit_id);
-- the answers a tick is (a side, a where): read by the tick, and found by its deletion's cascade
CREATE INDEX IF NOT EXISTS visit_answers_answer ON visit_answers (answer_visit_id) WHERE answer_visit_id IS NOT NULL;
-- a traveller's answers, read by the traveller (the answers that no longer fit: visit_answers_unfit)
CREATE INDEX IF NOT EXISTS visit_answers_user ON visit_answers (user_id);
CREATE UNIQUE INDEX IF NOT EXISTS visit_answers_one_per_separation ON visit_answers (visit_id, other_place_id) WHERE question = 'which';

-- A walk on a long object (#1948, decided by the maintainer on 2026-10-28):
-- a visit on a place that takes walks (takes_walks(): a trail offered in a kind whose point is
-- the journey, kinds.verb walked, or one of its stages, a part_of it with the role section) plus "walked it all" or
-- "walked N km", optionally from one point of the section to another; a canal or a street, or a section of one,
-- takes a plain tick (visit_walks_fit). A free point A and B, a stop, a GPX file are only ways to enter it: they become kilometres along
-- the section, rounded to 100 m (numeric(6,1)), and the file and the points are discarded; no line version is kept and
-- no end is logged. The kilometres are the length the section's source states: a walk's points lie within
-- it, a section no source gives a length is not capped, and the line is a drawing. Progress per section is the
-- kilometres walked, capped at that length (kilometres alone are capped there, never refused); a walk that covers it,
-- with the visit's other walks, is stored as walked in full when entered and stays walked (walk_progress); a stretch is
-- walked when the traveller's sections walked in full and walks' two points cover it together
-- (walked_stretches). Owner-only content, as a visit is. Writer: the visit writer;
-- fold_visit() moves a folded tick's walks.
CREATE TABLE IF NOT EXISTS visit_walks (
    id         int GENERATED ALWAYS AS IDENTITY CONSTRAINT visit_walks_pkey PRIMARY KEY,
    visit_id   int NOT NULL,
    user_id    int NOT NULL,
    trip_id    int,                                   -- the trip it was walked on, when the traveller says
    walked_all boolean NOT NULL DEFAULT false,        -- "walked it all"
    km         numeric(6,1) CONSTRAINT visit_walks_km_check CHECK (km > 0),
    from_km    numeric(6,1) CONSTRAINT visit_walks_from_km_check CHECK (from_km >= 0),   -- along the section's line
    to_km      numeric(6,1) CONSTRAINT visit_walks_to_km_check CHECK (to_km >= 0),
    walked_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT visit_walks_what CHECK (walked_all OR km IS NOT NULL),
    CONSTRAINT visit_walks_ends CHECK ((from_km IS NULL) = (to_km IS NULL) AND (from_km IS NULL OR (from_km <> to_km AND km = abs(to_km - from_km)))),
    CONSTRAINT visit_walks_all_has_no_ends CHECK (NOT walked_all OR (km IS NULL AND from_km IS NULL)),
    CONSTRAINT visit_walks_visit_fkey FOREIGN KEY (visit_id, user_id) REFERENCES visits (id, user_id) ON DELETE CASCADE,
    -- a trip folded into another tick takes its walks along (fold_visit())
    CONSTRAINT visit_walks_trip_fkey FOREIGN KEY (trip_id, visit_id) REFERENCES visit_trips (id, visit_id) ON UPDATE CASCADE ON DELETE SET NULL (trip_id)
);
CREATE INDEX IF NOT EXISTS visit_walks_visit ON visit_walks (visit_id);
-- the walks a trip folded into another tick carries along, or one deleted lets go of
CREATE INDEX IF NOT EXISTS visit_walks_trip ON visit_walks (trip_id) WHERE trip_id IS NOT NULL;


-- =============================================================================================
-- A traveller's state, stored (derived state the database keeps, ADR-0219 d9 as narrowed): what the readers of a
-- traveller would otherwise compose from the visits and the catalogue on every call (the tick groups, the places they
-- reach, the ground each tick stands on, the paint of each region) is derived by the traveller's own writes and by the
-- catalogue's events, and read as rows. Every stored row is keyed by its traveller; the traveller's state row names the
-- basis they were derived under (the release epoch, the releases that speak for each stretch of days, the day), and a
-- derivation replaces them in one transaction under that row's lock, so a reader reads them whole, the rows before it
-- until it commits. The state row is keyed to its account, and an erasure takes every stored row with it
-- (traveller_state_erased(), traveller_drop_rows()); the stored rows carry no key to it, which a derivation would check
-- row by row (a third of a write storing thousands of rows). Writers: the derivation functions of § 16
-- (traveller_write(), rederive_traveller()), as tyr_settle.
-- =============================================================================================

-- The release epoch: one count, moved by every change of a release's state (a release going live, one withdrawn), so a
-- traveller's rows derived before the change are told from rows derived after it, whatever release today reads (a backfill
-- going live changes the release of a trip's days and leaves today's). Writer: releases_move_epoch().
CREATE TABLE IF NOT EXISTS canon_epoch (
    one   boolean NOT NULL DEFAULT true CONSTRAINT canon_epoch_pkey PRIMARY KEY CONSTRAINT canon_epoch_one_check CHECK (one),
    epoch bigint NOT NULL DEFAULT 0
);
INSERT INTO canon_epoch DEFAULT VALUES ON CONFLICT DO NOTHING;

-- A basis: the ground travellers' stored rows are derived under, one row for every traveller derived on it. The release
-- epoch, the release today read (NULL before any release is live) and the day; the points of view a reader may pick on
-- that day, other than the canon's: those whose exceptions are stored (povs), and those that read every region of every
-- live release as the canon's view does, whose ground is the canon's (povs_same, pov_agrees()). Written once by the first
-- derivation of a day that needs it (traveller_basis_today()); a basis no traveller names any more stays, a row a day
-- derivations ran. Writer: traveller_basis_today().
CREATE TABLE IF NOT EXISTS traveller_bases (
    id         int GENERATED ALWAYS AS IDENTITY CONSTRAINT traveller_bases_pkey PRIMARY KEY,
    epoch      bigint NOT NULL,
    release_id smallint,
    day        int NOT NULL,
    povs       smallint[] NOT NULL,
    povs_same  smallint[] NOT NULL,
    CONSTRAINT traveller_bases_key UNIQUE (epoch, day, povs, povs_same)
);

-- A basis's time axis (release_stretches() on its day): each stretch of days one release speaks for, that release, and
-- the day the stretch is read on (the day itself in the day's stretch, else its last day, or its first), a row a
-- stretch, the stretches covering every day once. Writer: traveller_basis_today().
CREATE TABLE IF NOT EXISTS traveller_basis_stretches (
    basis_id   int NOT NULL CONSTRAINT traveller_basis_stretches_basis_id_fkey REFERENCES traveller_bases ON DELETE CASCADE,
    days       int4range NOT NULL,
    release_id smallint,
    read_day   int NOT NULL,
    CONSTRAINT traveller_basis_stretches_pkey PRIMARY KEY (basis_id, days WITHOUT OVERLAPS)
);

-- A traveller's state row: the basis their stored rows were derived under, which a reader reads them by. The row is the
-- traveller's lock: a traveller's write and a derivation of the traveller whole each take it (traveller_write(),
-- rederive_traveller()), so one waits for the other and neither reads the other's rows half written. Writer:
-- rederive_traveller(); the erasure's cascade.
CREATE TABLE IF NOT EXISTS traveller_state (
    user_id      int CONSTRAINT traveller_state_pkey PRIMARY KEY CONSTRAINT traveller_state_user_id_fkey REFERENCES users ON DELETE CASCADE,
    basis_id     int NOT NULL CONSTRAINT traveller_state_basis_id_fkey REFERENCES traveller_bases,
    derived_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS traveller_state_basis ON traveller_state (basis_id);

-- A rare event's mark on a traveller it reaches (a catalogue run's batch, a curator's change, a release's state, a merge
-- moving ticks, a point of view added, moved or deleted, a key moved, a day passing a release's or a view's bound), or
-- the traveller's own write that found them held by a derivation ('write', traveller_write()): the
-- traveller is derived again whole by a background pass (settle_traveller()) and is read meanwhile in the rows derived
-- before it, stale and whole. A row an event and traveller, insert-only, so two events reaching one traveller never wait
-- on each other; a derivation deletes the marks it read, by their ids, in its own transaction, and a mark committed while
-- it ran stays for the next pass. Writer: reach_travellers(); rederive_traveller() deletes. A vacuum that finds it
-- drained keeps its pages (vacuum_truncate off): a queue every rare event fills and every pass empties is never
-- truncated under the ACCESS EXCLUSIVE lock an event's insert would wait on, and its emptied pages take the next marks.
CREATE TABLE IF NOT EXISTS traveller_marks (
    id      bigint GENERATED ALWAYS AS IDENTITY CONSTRAINT traveller_marks_pkey PRIMARY KEY,
    user_id int NOT NULL CONSTRAINT traveller_marks_user_id_fkey REFERENCES users ON DELETE CASCADE,
    cause   varchar(9) NOT NULL CONSTRAINT traveller_marks_cause_check CHECK (cause IN ('catalogue', 'keys', 'ticks', 'release', 'views', 'day', 'write')),
    at      timestamptz NOT NULL DEFAULT now()
) WITH (vacuum_truncate = false);
CREATE INDEX IF NOT EXISTS traveller_marks_user ON traveller_marks (user_id, id);

-- A traveller's ticks as a reader counts them (live_visits): one row a group of visits on one referent, named by its
-- earliest visit (id), whose row holds the referent, the mark, the own point and the country; only what is derived is
-- kept here: the visits of the group, the place or the work it is a tick of after folds, hand-overs and ties, and the
-- work it counts as seen. The indexes find a group by its visits, the travellers an event reaches by a place or a work,
-- and a traveller's own groups on a place or a work (the traveller their second column), so a write reads no other
-- traveller's.
CREATE TABLE IF NOT EXISTS traveller_ticks (
    user_id      int NOT NULL,
    id           int NOT NULL,
    visit_ids    int[] NOT NULL,
    place_id     int,
    work_id      int,
    seen_work_id int,
    CONSTRAINT traveller_ticks_pkey PRIMARY KEY (user_id, id)
);
CREATE INDEX IF NOT EXISTS traveller_ticks_visits ON traveller_ticks USING gin (visit_ids);
CREATE INDEX IF NOT EXISTS traveller_ticks_place ON traveller_ticks (place_id, user_id) WHERE place_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS traveller_ticks_work ON traveller_ticks (work_id, user_id) WHERE work_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS traveller_ticks_seen_work ON traveller_ticks (seen_work_id) WHERE seen_work_id IS NOT NULL;

-- What a traveller has been to (visited_places): a row a place a tick reaches and the tick it is reached from, one for
-- each way it is reached.
CREATE TABLE IF NOT EXISTS traveller_reach (
    user_id   int NOT NULL,
    tick_id   int NOT NULL,
    place_id  int NOT NULL,
    ticked_id int NOT NULL
);
CREATE INDEX IF NOT EXISTS traveller_reach_tick ON traveller_reach (user_id, tick_id);
CREATE INDEX IF NOT EXISTS traveller_reach_place ON traveller_reach (place_id);

-- The ground a traveller's ticks stand on (visit_ground()) over time (ADR-0217: time as periods), under the canon's
-- point of view: a row a tick and canon region with what it does there and the days it stands for, one row over the
-- stretches of the traveller's time axis (traveller_state) that agree on it (a tick in Dubrovnik on Yugoslavia's leaf until the 1992
-- release speaks, on Croatia's after), so the map of any day is a read of the rows holding it. An own point's row takes
-- its point from the tick's visit.
CREATE TABLE IF NOT EXISTS traveller_ground (
    user_id        int NOT NULL,
    visit_id       int NOT NULL,
    region_id      int,
    state          varchar(7) NOT NULL CONSTRAINT traveller_ground_state_check CHECK (state IN ('counted', 'several', 'lighter', 'closed', 'asked')),
    place_id       int,
    view_region_id int,
    -- the row is the tick's own point's (its point and radius are read from the visit)
    own_point      boolean NOT NULL DEFAULT false,
    -- the days of the dated trip the row comes from (a trip's page opens on its own day's ground, ADR-0224); NULL for an
    -- undated trip, a tick with none, and a row no trip gives
    trip_days      int4range,
    valid_days     int4range NOT NULL
);
CREATE INDEX IF NOT EXISTS traveller_ground_tick ON traveller_ground (user_id, visit_id);
CREATE INDEX IF NOT EXISTS traveller_ground_days ON traveller_ground USING gist (user_id, valid_days);
CREATE INDEX IF NOT EXISTS traveller_ground_place ON traveller_ground (place_id) WHERE place_id IS NOT NULL;

-- What the map paints for a traveller (visit_paint()), a row a region and the days it stands for, on the traveller's
-- ground over time: the map of a day reads the rows holding it.
CREATE TABLE IF NOT EXISTS traveller_paint (
    user_id    int NOT NULL,
    region_id  int NOT NULL,
    paint      varchar(7) NOT NULL CONSTRAINT traveller_paint_paint_check CHECK (paint IN ('visited', 'lighter')),
    valid_days int4range NOT NULL,
    CONSTRAINT traveller_paint_pkey PRIMARY KEY (user_id, region_id, valid_days WITHOUT OVERLAPS)
);

-- Where a pickable point of view reads a traveller's ground otherwise than the canon's (a dated trip whose country
-- changed under it: Crimea visited in 2013, closed under the canon's view and counted under Ukraine's), a row the
-- view adds (added) or a stored row it drops, at the grain visit_ground() reads, over the days it stands for as the
-- ground's rows are; a view with no row here reads the canon's ground. Writer: the traveller's derivation (traveller_derive_povs()).
CREATE TABLE IF NOT EXISTS traveller_ground_pov (
    user_id        int NOT NULL,
    pov_id         smallint NOT NULL,
    added          boolean NOT NULL,
    visit_id       int NOT NULL,
    region_id      int,
    state          varchar(7) NOT NULL CONSTRAINT traveller_ground_pov_state_check CHECK (state IN ('counted', 'several', 'lighter', 'closed', 'asked')),
    place_id       int,
    view_region_id int,
    own_point      boolean NOT NULL,
    valid_days     int4range NOT NULL
);
CREATE INDEX IF NOT EXISTS traveller_ground_pov_days ON traveller_ground_pov USING gist (user_id, pov_id, valid_days);
CREATE INDEX IF NOT EXISTS traveller_ground_pov_tick ON traveller_ground_pov (user_id, visit_id);

-- Where a pickable point of view paints a traveller's map otherwise than the canon's (the paint of their ground under
-- the view, traveller_ground_pov applied: Crimea visited in 2013 paints visited under Ukraine's view and nothing under
-- the canon's), a row the view adds (added) or a stored paint row it drops, over the days it stands for as the paint's
-- rows are; a view with no row here paints as the canon's. Writer: the traveller's derivation
-- (traveller_derive_paint_povs()).
CREATE TABLE IF NOT EXISTS traveller_paint_pov (
    user_id    int NOT NULL,
    pov_id     smallint NOT NULL,
    added      boolean NOT NULL,
    region_id  int NOT NULL,
    paint      varchar(7) NOT NULL CONSTRAINT traveller_paint_pov_paint_check CHECK (paint IN ('visited', 'lighter')),
    valid_days int4range NOT NULL
);
CREATE INDEX IF NOT EXISTS traveller_paint_pov_days ON traveller_paint_pov USING gist (user_id, pov_id, valid_days);

-- What a traveller has seen (seen_subjects()), a row a subject seen and where it was: the tick it comes from (the place
-- ticked, for a place reached; the work's tick; the class's tick), the place it was seen at (at_place_id), the "where"
-- answer a class sighting is (answer_id), the visit naming the region key or the own point it was seen in (a side, or a
-- class sighting answered by a region or a pin), whether a side locates it (sided), and whether captive. Derived
-- columns only: the key and the point are read from that visit. w is the where's identity, the place or the visit
-- (negated), which the sightings' ground is kept by.
CREATE TABLE IF NOT EXISTS traveller_seen (
    user_id        int NOT NULL,
    tick_id        int NOT NULL,
    place_id       int,
    work_id        int,
    at_place_id    int,
    answer_id      int,
    where_visit_id int,
    captive        boolean,
    -- a place reached by its own tick, which is where any side of the tick is
    own_tick       boolean NOT NULL,
    sided          boolean NOT NULL,
    w              int GENERATED ALWAYS AS (coalesce(-where_visit_id, at_place_id)) STORED
);
CREATE INDEX IF NOT EXISTS traveller_seen_tick ON traveller_seen (user_id, tick_id);

-- The ground each where of a traveller's sightings stands on in the release the traveller's rows read (where_ground()), which "here"
-- and a map's scope test (wheres_within()): a brick of a place's or a pin's ground on the leaf it is laid in (how b), a
-- leaf the release names a place in where it has none (n), a leaf or a brick of a region key's ground (k).
CREATE TABLE IF NOT EXISTS traveller_seen_ground (
    user_id   int NOT NULL,
    w         int NOT NULL,
    how       char(1) NOT NULL CONSTRAINT traveller_seen_ground_how_check CHECK (how IN ('b', 'n', 'k')),
    region_id int NOT NULL,
    brick_id  bigint,
    root      boolean,
    share     float8
);
CREATE INDEX IF NOT EXISTS traveller_seen_ground_w ON traveller_seen_ground (user_id, w);

-- The places whose line a traveller's walks cover together (walked_stretches()).
CREATE TABLE IF NOT EXISTS traveller_walked (
    user_id    int NOT NULL,
    stretch_id int NOT NULL,
    CONSTRAINT traveller_walked_pkey PRIMARY KEY (user_id, stretch_id)
);

-- When the "new" badge was first shown to a traveller on a place. Writer: the badge reader.
CREATE TABLE IF NOT EXISTS new_badge_views (
    user_id        int NOT NULL CONSTRAINT new_badge_views_user_id_fkey REFERENCES users ON DELETE CASCADE,
    place_id       int NOT NULL CONSTRAINT new_badge_views_place_id_fkey REFERENCES places,
    first_shown_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT new_badge_views_pkey PRIMARY KEY (user_id, place_id)
);

-- GeoNames' settlements an own point is picked from (kept from today). Writer: the settlement loader.
CREATE TABLE IF NOT EXISTS settlements (
    id INTEGER CONSTRAINT settlements_pkey PRIMARY KEY,           -- GeoNames' geonameid: 3166548 (Siena)
    name VARCHAR(200) NOT NULL,                  -- 'Siena', GeoNames' name
    -- no country: the picker labels a settlement by where its point lies, under the reader's point of view
    -- (settlement_where); GeoNames' country code is the loader's filter, never kept
    location geometry(Point, 4326) NOT NULL,
    population INTEGER NOT NULL CONSTRAINT settlements_population_check CHECK (population >= 0),
    radius_m INTEGER NOT NULL                    -- the size a pick brings, from population by settlementRadius() (@tyr/shared/ownPoints), the loader's
        CONSTRAINT settlements_radius_m_check CHECK (radius_m > 0),
    loaded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS settlement_names (
    settlement_id INTEGER NOT NULL CONSTRAINT settlement_names_settlement_id_fkey REFERENCES settlements(id) ON DELETE CASCADE,
    language VARCHAR(16) NOT NULL
        CONSTRAINT settlement_names_language_check CHECK (language ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$'),
    name VARCHAR(200) NOT NULL,
    CONSTRAINT settlement_names_pkey PRIMARY KEY (settlement_id, language, name)
);
CREATE INDEX IF NOT EXISTS settlements_location ON settlements USING gist (location);
CREATE INDEX IF NOT EXISTS settlement_names_name ON settlement_names USING gin (lower(name) gin_trgm_ops);

-- One table for every model's judgement. Never applied: a suggestion is shown beside what it
-- helps answer, which it names (a visit task names its visit, a merge its pair), and a curator who takes
-- it states the value (an access state, #2134: Jev reads it from the catalogue's data and the OpenStreetMap tag; a
-- type, #2218: Christ the Redeemer read as a statue; a dedication, ADR-0201: whom a place of worship is dedicated to,
-- where two providers read it alike). A pass asks again only when what it would put to the model
-- changes (asked_key, ADR-0087 d4: the same views are not paid for twice). Writer: the suggestion passes.
CREATE TABLE IF NOT EXISTS suggestions (
    id             int GENERATED ALWAYS AS IDENTITY CONSTRAINT suggestions_pkey PRIMARY KEY,
    task           varchar(16) NOT NULL CONSTRAINT suggestions_task_check
                   CHECK (task IN ('point_hint', 'view', 'kind', 'visit', 'merge', 'component_item', 'visitability', 'access', 'type',
                                   'dedication')),
    place_id       int CONSTRAINT suggestions_place_id_fkey REFERENCES places,
    work_id        int CONSTRAINT suggestions_work_id_fkey REFERENCES works,
    other_place_id int CONSTRAINT suggestions_other_place_id_fkey REFERENCES places,
    question_id    int CONSTRAINT suggestions_question_id_fkey REFERENCES questions ON DELETE SET NULL,
    record_id      int CONSTRAINT suggestions_record_id_fkey REFERENCES records,
    version_id     int CONSTRAINT suggestions_version_id_fkey REFERENCES claim_versions,
    visit_id       int CONSTRAINT suggestions_visit_id_fkey REFERENCES visits ON DELETE CASCADE,
    asked          jsonb NOT NULL,        -- what was put to the model: printed only
    asked_key      text GENERATED ALWAYS AS (md5(asked::text)) STORED,   -- what a pass compares to ask again
    -- NULL: an answer refused at the boundary (an option the model was not given, ADR-0087 d3, d4), kept with no pick
    judgement      varchar(40),
    confidence     real CONSTRAINT suggestions_confidence_check CHECK (confidence BETWEEN 0 AND 1),
    probabilities  jsonb,
    model          varchar(60) NOT NULL,
    input_tokens   int NOT NULL DEFAULT 0,
    asked_at       timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT suggestions_names_a_subject CHECK (num_nonnulls(place_id, work_id, visit_id) >= 1),
    CONSTRAINT suggestions_visit_names_visit CHECK ((task = 'visit') = (visit_id IS NOT NULL)),
    item           varchar(16) CONSTRAINT suggestions_item_check CHECK (item ~ '^Q[1-9][0-9]*$'),   -- component_item: a Wikidata item no place holds yet
    CONSTRAINT suggestions_pair_names_two CHECK (task <> 'merge' OR (place_id IS NOT NULL AND other_place_id IS NOT NULL)),
    CONSTRAINT suggestions_component_names_one CHECK (task <> 'component_item' OR (place_id IS NOT NULL AND num_nonnulls(other_place_id, item) = 1)),
    CONSTRAINT suggestions_kind_names_record CHECK (task <> 'kind' OR record_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS suggestions_place ON suggestions (place_id) WHERE place_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS suggestions_question ON suggestions (question_id) WHERE question_id IS NOT NULL;
-- a visit task's suggestions, found by the visit's deletion (a traveller's erasure) and moved by fold_visit()
CREATE INDEX IF NOT EXISTS suggestions_visit ON suggestions (visit_id) WHERE visit_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS suggestions_asked ON suggestions (task, asked_key);


