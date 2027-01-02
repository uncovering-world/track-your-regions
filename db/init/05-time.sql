-- A place's time (#2578, #2649, ADR-0217, ADR-0227): the periods in which it stood, was used, was
-- closed or was held, each source's view of them and the periods each membership is listed, with
-- the columns derived from them that say whether a place and each of its memberships stand today,
-- whether they are gone and whether they are listed. The tables are created empty and filled by
-- the runs.
--
-- A period says that something was so from one date until another. Each end is a date, or is not
-- known (a NULL year). A date is not a Postgres date, which stops at 4713 BC while Göbekli Tepe
-- begins about 10,000 BC: it is a year with a month and a day where known, a span (decade, century,
-- millennium) where the source knows it no closer, and whether it is circa. The year is numbered as
-- the Wikidata subset gives it, from Wikidata's JSON: 250 BC is -250, and there is no year zero; a
-- day is a day of the proleptic Gregorian calendar. A period also says whether it has an end: an
-- open one still holds with no end in sight, and an end may have no date, for a place a curator
-- knows is gone without knowing when. The Cathedral of Christ the Saviour in Moscow stood from 1883
-- until 5 December 1931 and stands again since 2000: two periods, the second open. Nelson's Pillar
-- in Dublin stood from 1809 until 8 March 1966 and has no open period.
--
-- Beside its ends a period keeps the outer days it may cover, generated from them: the first day
-- its start may be (from_first) and the last day its end may be (until_last), counted by date_first
-- and date_last, the SQL twins of periodOf in @tyr/shared/lifetime. A read as of a date compares them.
--
-- A stood or a closed period may name a kind (kind_id): it then holds for the place's membership in
-- that kind only. The Rodin Gallery in Seoul was an art museum until 31 August 2016 while the
-- building stands: its Art Museums membership ended, the place did not.
--
-- A place stands today when its stood periods that name no kind are none, or one is open and has
-- begun (experiences.stands_today); it is gone when it has such periods and none is open
-- (experiences.gone). A membership stands and is gone the same way by its place's periods and its
-- kind's own (source_records.stands_today, source_records.gone). A place whose only standing period
-- begins on a day still ahead neither stands nor is gone: it opens on that day. The four columns
-- are derived here and written by nothing else.
--
-- A membership, and a part's record in its whole, is also listed or not: its listing periods
-- (record_listings) say when its source listed it, and source_records.source_membership is
-- derived from them here, in every kind. A listing's dates are the list's and never the place's:
-- Liverpool left the World Heritage List on 21 July 2021 and stands.
--
-- What a period says, the spans and the endings are the vocabularies @tyr/shared/lifetime declares;
-- curationLogActions.test.ts holds the two to each other.
--
-- A closure and a season are proposed by a source and written only on a curator's word (ADR-0217
-- decisions 9 and 13): experience_time_proposals holds what OpenStreetMap's opening_hours proposes,
-- and a curator's yes writes a closed period (place_periods) or a season (place_seasons). A curator
-- enters one by hand too, of the whole place or of a named part of it (#3378, ADR-0321).

-- Class (a): whether date a is stated later than date b: wholly after it, or under a later year. The twin of
-- statedAfter() (@tyr/shared/lifetime), held to it by backend/src/db/lifetimeTwin.db.test.ts. NULL
-- where either is not known: such a date is stated after nothing.
CREATE OR REPLACE FUNCTION date_stated_after(
    a_year INTEGER, a_month SMALLINT, a_day SMALLINT, a_span TEXT,
    b_year INTEGER, b_month SMALLINT, b_day SMALLINT, b_span TEXT
) RETURNS BOOLEAN
LANGUAGE sql IMMUTABLE AS $$
    SELECT public.date_first(a_year, a_month, a_day, a_span) > public.date_last(b_year, b_month, b_day, b_span)
        OR a_year > b_year
$$;

-- Class (a): the periods of one list hold apart, in every table that keeps lists of periods. Of two
-- periods of a list the one with the lower ordinal comes first: it has ended, and no date of the two
-- is stated the other way round (date_stated_after()). The twin of comesBefore()
-- (@tyr/shared/lifetime). A date that is not known holds nothing apart and refuses nothing: The
-- Concert, stolen on a day nobody knows and back in 1995, is two periods.
-- The trigger names what makes a list, its first column one an index starts with; after it, where the
-- table says what a period says, the sayings that hold apart (stood, ruined and secular: a place has
-- two uses at once) and those that do in any order (sited, whose ordinals say nothing of time).
-- Deferred, so a writer may renumber a list inside one transaction.
CREATE OR REPLACE FUNCTION periods_hold_apart() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  before CONSTANT text := '(%1$s.ended
      AND date_stated_after(%1$s.from_year, %1$s.from_month, %1$s.from_day, %1$s.from_span, %2$s.from_year, %2$s.from_month, %2$s.from_day, %2$s.from_span) IS NOT TRUE
      AND date_stated_after(%1$s.until_year, %1$s.until_month, %1$s.until_day, %1$s.until_span, %2$s.from_year, %2$s.from_month, %2$s.from_day, %2$s.from_span) IS NOT TRUE
      AND date_stated_after(%1$s.from_year, %1$s.from_month, %1$s.from_day, %1$s.from_span, %2$s.until_year, %2$s.until_month, %2$s.until_day, %2$s.until_span) IS NOT TRUE)';
  list text[] := string_to_array(TG_ARGV[0], ',');
  apart text := 'NOT ' || format(before, 'a', 'b');
  earlier smallint;
  later smallint;
BEGIN
  IF TG_NARGS > 1 THEN
    apart := format('CASE WHEN a.says = ANY (%1$L) THEN %2$s WHEN a.says = ANY (%3$L) THEN %2$s AND NOT %4$s ELSE false END',
                    string_to_array(TG_ARGV[1], ','), apart, string_to_array(TG_ARGV[2], ','), format(before, 'b', 'a'));
  END IF;
  EXECUTE format(
    'SELECT a.ordinal, b.ordinal FROM %1$s a JOIN %1$s b ON b.%2$I = a.%2$I AND b.ordinal > a.ordinal AND %3$s
      WHERE a.%2$I = ($1).%2$I AND %4$s AND %5$s LIMIT 1',
    TG_RELID::regclass, list[1],
    (SELECT string_agg(format('a.%1$I IS NOT DISTINCT FROM b.%1$I', c), ' AND ') FROM unnest(list) c),
    (SELECT string_agg(format('a.%1$I IS NOT DISTINCT FROM ($1).%1$I', c), ' AND ') FROM unnest(list) c),
    apart) INTO earlier, later USING NEW;
  IF earlier IS NOT NULL THEN
    RAISE EXCEPTION 'periods % and % of one list in % overlap (%)', earlier, later, TG_TABLE_NAME,
      (SELECT string_agg(c || ' ' || coalesce(to_jsonb(NEW) ->> c, 'none'), ', ') FROM unnest(list) c)
      USING ERRCODE = 'exclusion_violation';
  END IF;
  RETURN NULL;
END;
$$;

-- An event's time at each venue (experience_relation_periods, 01-schema.sql): the periods of one
-- relation hold apart, two relations of one event may overlap, a festival held at two venues at once.
DROP TRIGGER IF EXISTS periods_hold_apart ON experience_relation_periods;
CREATE CONSTRAINT TRIGGER periods_hold_apart
    AFTER INSERT OR UPDATE ON experience_relation_periods
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION periods_hold_apart('relation_id');

-- What a source proposes of a place's closures and seasons, for a curator to confirm, complete or
-- refuse: read from the opening_hours of the OpenStreetMap object that carries the place's item
-- (ADR-0059: the object, the tag read and the layer's date). The Pergamon Museum's way/313659704
-- reads "off", a closure with no end; Turku Cathedral's "2026 Feb 09 - 2028 Dec 02 off" one with
-- both ends; Verla's "Oct-Apr: off" an open season from May to September. Writer:
-- db/timeProposalWriter.ts, for the runs' proposal pass (services/sync/timeProposals.ts) and a
-- curator's answer. Reader: the review queue's card (controllers/experience/timeProposals.ts).
CREATE TABLE IF NOT EXISTS experience_time_proposals (
    id serial CONSTRAINT experience_time_proposals_pkey PRIMARY KEY,
    experience_id integer NOT NULL CONSTRAINT experience_time_proposals_experience_id_fkey REFERENCES experiences(id) ON DELETE CASCADE,
    what varchar(7) NOT NULL CONSTRAINT experience_time_proposals_what_check CHECK (what IN ('closure', 'season')),
    -- A closure's first and last day as the source states them, each to the day, the month or the
    -- year it gives, or not known (NULL year).
    from_year integer, from_month smallint, from_day smallint,
    until_year integer, until_month smallint, until_day smallint,
    -- A season's months: open from the first to the last, which may wrap over the new year.
    season_from_month smallint, season_until_month smallint,
    -- The object read, as a person quotes it ('way/313659704'), its opening_hours as read, its name,
    -- the description it gives, and the date the layer it was read from is current to.
    osm_ref text NOT NULL CONSTRAINT experience_time_proposals_osm_ref_check CHECK (source_id_fits_scheme('osm-object', osm_ref)),
    opening_hours text NOT NULL CONSTRAINT experience_time_proposals_opening_hours_check CHECK (btrim(opening_hours) <> ''),
    osm_name text,
    osm_description text,
    layer_as_of timestamptz NOT NULL,
    -- What the proposal was read from, as one string: the object and its value. A refused
    -- fingerprint is never proposed again; another value of the tag is another proposal.
    fingerprint text NOT NULL,
    -- The run whose pass proposed it.
    sync_log_id integer CONSTRAINT experience_time_proposals_sync_log_id_fkey REFERENCES experience_sync_logs(id) ON DELETE SET NULL,
    decided_by integer CONSTRAINT experience_time_proposals_decided_by_fkey REFERENCES users(id) ON DELETE SET NULL,
    decided_at timestamptz,
    refused_by integer CONSTRAINT experience_time_proposals_refused_by_fkey REFERENCES users(id) ON DELETE SET NULL,
    refused_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT experience_time_proposals_one_answer CHECK (decided_at IS NULL OR refused_at IS NULL),
    CONSTRAINT experience_time_proposals_answer_pairs CHECK (
        (decided_by IS NULL OR decided_at IS NOT NULL) AND (refused_by IS NULL OR refused_at IS NOT NULL)),
    CONSTRAINT experience_time_proposals_closure CHECK (what <> 'closure' OR (
        season_from_month IS NULL AND season_until_month IS NULL
        AND public.approx_date_ok(from_year, from_month, from_day, NULL, false)
        AND public.approx_date_ok(until_year, until_month, until_day, NULL, false)
        AND (from_year IS NULL OR until_year IS NULL
             OR public.date_first(from_year, from_month, from_day, NULL) <= public.date_last(until_year, until_month, until_day, NULL)))),
    CONSTRAINT experience_time_proposals_season CHECK (what <> 'season' OR (
        from_year IS NULL AND until_year IS NULL
        AND season_from_month BETWEEN 1 AND 12 AND season_until_month BETWEEN 1 AND 12
        AND (season_until_month - season_from_month + 12) % 12 <> 11))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_experience_time_proposals_fingerprint ON experience_time_proposals (experience_id, what, fingerprint);
-- The review queue asks the open ones.
CREATE INDEX IF NOT EXISTS idx_experience_time_proposals_open ON experience_time_proposals (experience_id)
    WHERE decided_at IS NULL AND refused_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_experience_time_proposals_sync_log ON experience_time_proposals (sync_log_id) WHERE sync_log_id IS NOT NULL;

COMMENT ON TABLE experience_time_proposals IS 'What OpenStreetMap''s opening_hours proposes of a place''s closures and seasons (#2649, ADR-0217 decisions 9 and 13, ADR-0059), for a curator to confirm, complete or refuse; a refused fingerprint is never proposed again. Written by db/timeProposalWriter.ts alone (ADR-0069); read by controllers/experience/timeProposals.ts.';

-- A place's periods. Writer: db/placePeriodsWriter.ts, for a run's fill and a curator's answer under
-- the place's lock (ADR-0069). Readers: services/sync/lifetimeWrites.ts (what a run compares its
-- view with) and the held-period card (controllers/experience/heldPeriods.ts).
CREATE TABLE IF NOT EXISTS place_periods (
    id serial CONSTRAINT place_periods_pkey PRIMARY KEY,
    experience_id integer NOT NULL CONSTRAINT place_periods_experience_id_fkey REFERENCES experiences(id) ON DELETE CASCADE,
    -- NULL: the period holds for the place in every kind. Set: for its membership in that kind only.
    kind_id integer CONSTRAINT place_periods_kind_id_fkey REFERENCES experience_kinds(id),
    -- stood (the place itself stood), used (what it housed or was used for), closed (it could not be
    -- visited), held (an event took place there), sited (it stood at a point it has since left, a
    -- past position), ruined (it stood in ruins) and secular (a place of worship not in worship), each a
    -- condition and never an end. Only a stood period
    -- that ends takes the place, or its membership in the period's kind, off today's lists. Its
    -- CHECK is place_periods_says_check, below.
    says varchar(8) NOT NULL,
    -- Time order among the place's periods of the same kind (or none) that say the same, from 1.
    ordinal smallint NOT NULL CONSTRAINT place_periods_ordinal_check CHECK (ordinal > 0),
    from_year integer, from_month smallint, from_day smallint,
    from_span varchar(10) CONSTRAINT place_periods_from_span_check CHECK (from_span IN ('decade', 'century', 'millennium')),
    from_circa boolean NOT NULL DEFAULT false,
    -- The Wikidata property and statement the start was read from; NULL for a curator's date.
    from_property varchar(12) CONSTRAINT place_periods_from_property_check CHECK (from_property ~ '^P[1-9][0-9]*$'),
    from_statement text CONSTRAINT place_periods_from_statement_check CHECK (source_id_fits_scheme('wikidata-statement', from_statement)),
    -- false: it still holds, and the until columns are NULL. true with a NULL until_year: it ended,
    -- and when is not known. A standing period that has an end ended in the past.
    ended boolean NOT NULL DEFAULT false,
    until_year integer, until_month smallint, until_day smallint,
    until_span varchar(10) CONSTRAINT place_periods_until_span_check CHECK (until_span IN ('decade', 'century', 'millennium')),
    until_circa boolean NOT NULL DEFAULT false,
    until_property varchar(12) CONSTRAINT place_periods_until_property_check CHECK (until_property ~ '^P[1-9][0-9]*$'),
    until_statement text CONSTRAINT place_periods_until_statement_check CHECK (source_id_fits_scheme('wikidata-statement', until_statement)),
    -- On a stood period that ended, how: destroyed, demolished, removed, collapsed, or, on a
    -- membership's own standing, closed (the Rodin Gallery as a museum).
    ending varchar(12) CONSTRAINT place_periods_ending_check CHECK (ending IN ('destroyed', 'demolished', 'removed', 'collapsed', 'closed')),
    -- What a use says, a type of the kind's vocabulary (@tyr/shared/placeTypes, @tyr/shared/lifetime),
    -- or why the place is closed.
    what text,
    from_first integer GENERATED ALWAYS AS (public.date_first(from_year, from_month, from_day, from_span)) STORED,
    until_last integer GENERATED ALWAYS AS (public.date_last(until_year, until_month, until_day, until_span)) STORED,
    -- The source whose view the period was taken from; Curators (11) for a curator's.
    source_id integer NOT NULL CONSTRAINT place_periods_source_id_fkey REFERENCES experience_sources(id),
    decided_by integer CONSTRAINT place_periods_decided_by_fkey REFERENCES users(id) ON DELETE SET NULL,
    decided_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT place_periods_period CHECK (period_ok(
        from_year, from_month, from_day, from_span, from_circa, ended,
        until_year, until_month, until_day, until_span, until_circa, from_first, until_last)),
    CONSTRAINT place_periods_ending_of_standing CHECK (ending IS NULL OR (says = 'stood' AND ended)),
    CONSTRAINT place_periods_closed_of_membership CHECK (ending IS DISTINCT FROM 'closed' OR kind_id IS NOT NULL),
    CONSTRAINT place_periods_what_of_use CHECK (what IS NULL OR (says IN ('used', 'closed') AND btrim(what) <> '')),
    CONSTRAINT place_periods_kind_of_standing CHECK (kind_id IS NULL OR says IN ('stood', 'closed')),
    -- A curator's own row is a decided one; the act outlives the account (decided_by set null).
    CONSTRAINT place_periods_curator_decides CHECK (source_id <> 11 OR decided_at IS NOT NULL),
    CONSTRAINT place_periods_decided_pair CHECK (decided_by IS NULL OR decided_at IS NOT NULL),
    -- A period of a kind belongs to the place's membership in it: when the membership moves (a
    -- merge, a separation) its periods move with it, and when it goes they go. MATCH SIMPLE skips
    -- the rows that name no kind.
    CONSTRAINT place_periods_of_membership FOREIGN KEY (experience_id, kind_id)
        REFERENCES source_records (experience_id, kind_id) ON UPDATE CASCADE ON DELETE CASCADE
);
-- Time order per place, kind (or none) and what a period says.
CREATE UNIQUE INDEX IF NOT EXISTS place_periods_order ON place_periods (experience_id, kind_id, says, ordinal) NULLS NOT DISTINCT;
-- One open standing period per place, and per membership (ADR-0217 decisions 2 and 5).
CREATE UNIQUE INDEX IF NOT EXISTS idx_place_periods_open_standing ON place_periods (experience_id, kind_id) NULLS NOT DISTINCT
    WHERE says = 'stood' AND NOT ended;
-- The standing sweep finds the open standing periods that have begun.
CREATE INDEX IF NOT EXISTS idx_place_periods_begins ON place_periods (from_first) WHERE says = 'stood' AND NOT ended AND from_first IS NOT NULL;
-- The marks of a page of a list read a place's closures by its id (controllers/experience/closureMarks.ts).
CREATE INDEX IF NOT EXISTS idx_place_periods_closures ON place_periods (experience_id) WHERE says = 'closed';
-- A list's ruin marks, read by the page's place ids beside the list (#3135, closureMarks.ts).
CREATE INDEX IF NOT EXISTS idx_place_periods_ruins ON place_periods (experience_id) WHERE says = 'ruined';
-- And its marks not in worship, beside the ruins in the same statement (#3254, closureMarks.ts).
CREATE INDEX IF NOT EXISTS idx_place_periods_secular ON place_periods (experience_id) WHERE says = 'secular';
CREATE INDEX IF NOT EXISTS idx_place_periods_decided_by ON place_periods (decided_by) WHERE decided_by IS NOT NULL;

-- A place has two uses at once and may be closed for two reasons; it stands, lies in ruins and is out
-- of worship in one period at a time, and was at one past position at a time.
DROP TRIGGER IF EXISTS periods_hold_apart ON place_periods;
CREATE CONSTRAINT TRIGGER periods_hold_apart
    AFTER INSERT OR UPDATE ON place_periods
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION periods_hold_apart('experience_id,kind_id,says', 'stood,ruined,secular', 'sited');

-- A closure says why the place is closed in a closed list (CLOSURE_REASONS in @tyr/shared/lifetime),
-- so a curator's answers can be counted, and names the proposal a curator confirmed it from, which
-- carries its provenance (the Pergamon Museum: OpenStreetMap's way/313659704, "off").
ALTER TABLE place_periods ADD COLUMN IF NOT EXISTS proposal_id integer
    CONSTRAINT place_periods_proposal_id_fkey REFERENCES experience_time_proposals(id);
ALTER TABLE place_periods DROP CONSTRAINT IF EXISTS place_periods_closure_why;
ALTER TABLE place_periods ADD CONSTRAINT place_periods_closure_why
    CHECK (says <> 'closed' OR what IS NULL OR what IN ('renovation', 'repair', 'safety', 'other'));
ALTER TABLE place_periods DROP CONSTRAINT IF EXISTS place_periods_proposal_of_closure;
ALTER TABLE place_periods ADD CONSTRAINT place_periods_proposal_of_closure CHECK (proposal_id IS NULL OR says = 'closed');
CREATE INDEX IF NOT EXISTS idx_place_periods_proposal ON place_periods (proposal_id) WHERE proposal_id IS NOT NULL;

-- Class (a): whether a closure or a season is of the whole place (#3378, ADR-0321): it names no part.
-- The Pyramid of Menkaure stands open while "the inside of the pyramid" is closed. The one owner of
-- that question for both tables: a reader that asks whether the place is closed, or when it is open,
-- asks it here (venue_closed_on() and seen_within(), 12-visits.sql; wholePlaceSql(),
-- backend/src/db/readerPredicates.ts), so a part's closure marks no place and refuses no trip.
CREATE OR REPLACE FUNCTION of_the_whole_place(part text) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT part IS NULL
$$;
COMMENT ON FUNCTION of_the_whole_place(text) IS 'Whether a closure or a season is of the whole place: it names no part (#3378, ADR-0321).';

-- The part of the place a closure holds for, in a curator's words, or NULL for the whole place (#3378,
-- ADR-0321): "the inside of the pyramid". A field of its own and no text in the reason. A closure of
-- one kind's membership names none, and 100 characters are PART_WORDS_MAX in @tyr/shared/lifetime.
ALTER TABLE place_periods ADD COLUMN IF NOT EXISTS part text;
ALTER TABLE place_periods DROP CONSTRAINT IF EXISTS place_periods_part_of_closure;
ALTER TABLE place_periods ADD CONSTRAINT place_periods_part_of_closure
    CHECK (part IS NULL OR (says = 'closed' AND kind_id IS NULL AND btrim(part) <> '' AND char_length(part) <= 100));

-- A past position (#2893, ADR-0217 decision 11, ADR-0225 decision 19): a period saying the place
-- stood at a point it has since left (sited), with that point. The Arch of Neutrality stood in the
-- centre of Ashgabat, at about 37.9369, 58.3800, from 12 December 1998 until 2010, and stands 7 km
-- south today. The place's coordinate today stays where it stands now; a read as of a past date
-- draws and places it at a past position on the days that position covers (past_position_regions(),
-- 09-placement.sql). A past position names no kind and has ended, on a known date; no two of a
-- place's overlap and each lies within its standing, which the rule both sides apply holds
-- (positionsFault in @tyr/shared/lifetime). A run proposes one and only a curator's word writes it.
ALTER TABLE place_periods DROP CONSTRAINT IF EXISTS place_periods_says_check;
ALTER TABLE place_periods ADD CONSTRAINT place_periods_says_check
    CHECK (says IN ('stood', 'used', 'closed', 'held', 'sited', 'founded', 'ruined', 'secular'));
ALTER TABLE place_periods ADD COLUMN IF NOT EXISTS location geometry(Point,4326);
ALTER TABLE place_periods DROP CONSTRAINT IF EXISTS place_periods_sited_holds_a_point;
ALTER TABLE place_periods ADD CONSTRAINT place_periods_sited_holds_a_point CHECK ((says = 'sited') = (location IS NOT NULL));
ALTER TABLE place_periods DROP CONSTRAINT IF EXISTS place_periods_sited_has_ended;
ALTER TABLE place_periods ADD CONSTRAINT place_periods_sited_has_ended CHECK (says <> 'sited' OR (ended AND until_year IS NOT NULL));
-- Null Island is where a coordinate read from nothing lands (experiences_pin_off_null_island).
ALTER TABLE place_periods DROP CONSTRAINT IF EXISTS place_periods_location_off_null_island;
ALTER TABLE place_periods ADD CONSTRAINT place_periods_location_off_null_island
    CHECK (location IS NULL OR public.ST_X(location) <> 0 OR public.ST_Y(location) <> 0);
-- A read as of a past date finds the past positions that meet its days, and a place's own.
CREATE INDEX IF NOT EXISTS idx_place_periods_sited ON place_periods (experience_id, from_first, until_last)
    INCLUDE (location) WHERE says = 'sited';

-- A founding (#3105): the institution the place is was founded on a known date, wherever it stood
-- then. The Gemaeldegalerie was founded in 1830 in the Altes Museum and stands at the Kulturforum
-- since 1998. A founding names no kind, is one open period from its date, and is no standing: the
-- place's standing periods say when it was there (PLACE_FOUNDED in @tyr/shared/lifetime).
ALTER TABLE place_periods DROP CONSTRAINT IF EXISTS place_periods_founded_is_a_date;
ALTER TABLE place_periods ADD CONSTRAINT place_periods_founded_is_a_date
    CHECK (says <> 'founded' OR (from_year IS NOT NULL AND NOT ended AND kind_id IS NULL AND ordinal = 1));

-- A ruin (#3135, ADR-0267): a period saying the place stood in ruins, a condition of the place and
-- never an end of it. The Kaiser-Wilhelm-Gedächtniskirche in Berlin is in ruins since 22 November
-- 1943; the Church of Our Lady in Dresden was from 1945 until 2005. A ruin names no kind
-- (place_periods_kind_of_standing), no ending (place_periods_ending_of_standing), no words
-- (place_periods_what_of_use) and no point (place_periods_sited_holds_a_point): the checks above
-- hold all of that. That ruins do not overlap, never lie ahead, and lie within the time the place
-- stood is the rule both sides apply (conditionsFault in @tyr/shared/lifetime), asked by the writer.

-- Not in worship (#3254, ADR-0274): a period saying a place of worship was not in worship, a
-- condition of the place as a ruin is, which keeps its roles and its type. Hagia Sophia is a mosque
-- that was not in worship from 1935 until 2020; the Tykocin synagogue has not been since 1941. The
-- checks above hold it as they hold a ruin, and so does the rule both sides apply
-- (conditionsFault), except that it closes no gap in the time the place stood. It is no use, and a
-- use that says not-in-worship is refused (place_periods_worship_no_use).

-- A named use (#3133, ADR-0217 decision 2): the Wikidata class a used period was read from, beside
-- the type of the kind it says. Hagia Sophia was a mosque (Q32815) from 1453 until 1931 and is one
-- since 2020; its museum (Q33506) from 1935 until 2020 is not in worship, a condition. A run reads one from a
-- dated class or use statement (services/sync/places/uses.ts) and reports it on its record; only a
-- curator's answer writes it onto the place. A use a curator adds by hand names no item. A named use
-- names no kind (place_periods_kind_of_standing), so it moves no list.
ALTER TABLE place_periods ADD COLUMN IF NOT EXISTS use_class text;
ALTER TABLE place_periods DROP CONSTRAINT IF EXISTS place_periods_use_class_of_use;
ALTER TABLE place_periods ADD CONSTRAINT place_periods_use_class_of_use
    CHECK (use_class IS NULL OR (says = 'used' AND what IS NOT NULL AND source_id_fits_scheme('wikidata', use_class)));
ALTER TABLE place_periods DROP CONSTRAINT IF EXISTS place_periods_worship_no_use;
ALTER TABLE place_periods ADD CONSTRAINT place_periods_worship_no_use CHECK (says <> 'used' OR what IS DISTINCT FROM 'not-in-worship');

-- The article a start was read from (#3477, ADR-0362): the Blue Mosque in Istanbul was finished in 1617 by its
-- English Wikipedia article, where its Wikidata item states 1609, the year its works began. The
-- article's address and the revision read, in place of a statement: a start has one or the other, or
-- neither on a curator's date. from_property stays P1619 where the source's own start was an opening,
-- since that alone words the start.
ALTER TABLE place_periods ADD COLUMN IF NOT EXISTS from_article text;
ALTER TABLE place_periods ADD COLUMN IF NOT EXISTS from_revision bigint;
ALTER TABLE place_periods DROP CONSTRAINT IF EXISTS place_periods_from_article_read;
ALTER TABLE place_periods ADD CONSTRAINT place_periods_from_article_read CHECK (
    (from_article IS NULL) = (from_revision IS NULL)
    AND (from_article IS NULL OR (from_year IS NOT NULL AND from_statement IS NULL
        AND from_article ~ '^https://[a-z][a-z-]{1,15}[.]wikipedia[.]org/wiki/[^[:space:]]+$' AND from_revision > 0)));

COMMENT ON TABLE place_periods IS 'A place''s periods (#2578, #2649, #3135, ADR-0217, ADR-0267): one row per period, saying that the place stood, was used, was closed, was held, stood at a site it has since left, was founded as an institution, stood in ruins, or was not in worship (#3254, ADR-0274). Written by db/placePeriodsWriter.ts alone (ADR-0069); read by services/sync/lifetimeWrites.ts, controllers/experience/heldPeriods.ts and, for its closures, controllers/experience/closureMarks.ts.';

-- Each source's view of a place's periods (ADR-0217 decision 3, ADR-0084): the periods the record's
-- source last reported, in the shape of place_periods, written whole by the run beside the record's
-- reported_* columns. Writer: db/placePeriodsWriter.ts. Reader: controllers/experience/heldPeriods.ts,
-- which asks a curator where the view differs from what the place holds and a reader sees it.
CREATE TABLE IF NOT EXISTS record_periods (
    record_id integer NOT NULL CONSTRAINT record_periods_record_id_fkey REFERENCES source_records(id) ON DELETE CASCADE,
    -- true: the period is the membership's own standing in the record's kind (the Art Museums record
    -- of the Rodin Gallery reporting the museum closed on 31 August 2016); false: the place's.
    of_membership boolean NOT NULL DEFAULT false,
    -- What it says: its CHECK is record_periods_says_check, below.
    says varchar(8) NOT NULL,
    ordinal smallint NOT NULL CONSTRAINT record_periods_ordinal_check CHECK (ordinal > 0),
    from_year integer, from_month smallint, from_day smallint,
    from_span varchar(10) CONSTRAINT record_periods_from_span_check CHECK (from_span IN ('decade', 'century', 'millennium')),
    from_circa boolean NOT NULL DEFAULT false,
    from_property varchar(12) CONSTRAINT record_periods_from_property_check CHECK (from_property ~ '^P[1-9][0-9]*$'),
    from_statement text CONSTRAINT record_periods_from_statement_check CHECK (source_id_fits_scheme('wikidata-statement', from_statement)),
    ended boolean NOT NULL DEFAULT false,
    until_year integer, until_month smallint, until_day smallint,
    until_span varchar(10) CONSTRAINT record_periods_until_span_check CHECK (until_span IN ('decade', 'century', 'millennium')),
    until_circa boolean NOT NULL DEFAULT false,
    until_property varchar(12) CONSTRAINT record_periods_until_property_check CHECK (until_property ~ '^P[1-9][0-9]*$'),
    until_statement text CONSTRAINT record_periods_until_statement_check CHECK (source_id_fits_scheme('wikidata-statement', until_statement)),
    ending varchar(12) CONSTRAINT record_periods_ending_check CHECK (ending IN ('destroyed', 'demolished', 'removed', 'collapsed', 'closed')),
    what text,
    from_first integer GENERATED ALWAYS AS (public.date_first(from_year, from_month, from_day, from_span)) STORED,
    until_last integer GENERATED ALWAYS AS (public.date_last(until_year, until_month, until_day, until_span)) STORED,
    read_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT record_periods_pkey PRIMARY KEY (record_id, of_membership, says, ordinal),
    CONSTRAINT record_periods_period CHECK (period_ok(
        from_year, from_month, from_day, from_span, from_circa, ended,
        until_year, until_month, until_day, until_span, until_circa, from_first, until_last)),
    CONSTRAINT record_periods_ending_of_standing CHECK (ending IS NULL OR (says = 'stood' AND ended)),
    CONSTRAINT record_periods_closed_of_membership CHECK (ending IS DISTINCT FROM 'closed' OR of_membership),
    CONSTRAINT record_periods_what_of_use CHECK (what IS NULL OR (says IN ('used', 'closed') AND btrim(what) <> '')),
    CONSTRAINT record_periods_membership_of_standing CHECK (NOT of_membership OR says IN ('stood', 'closed'))
);

-- A source's view of the place's past positions (#2893), as place_periods holds them: a Wikidata
-- item's coordinate dated with an end time (P625 with P582).
ALTER TABLE record_periods DROP CONSTRAINT IF EXISTS record_periods_says_check;
ALTER TABLE record_periods ADD CONSTRAINT record_periods_says_check
    CHECK (says IN ('stood', 'used', 'closed', 'held', 'sited', 'founded', 'ruined', 'secular'));
-- A source's view of the institution's founding (#3105), as place_periods holds it.
ALTER TABLE record_periods DROP CONSTRAINT IF EXISTS record_periods_founded_is_a_date;
ALTER TABLE record_periods ADD CONSTRAINT record_periods_founded_is_a_date
    CHECK (says <> 'founded' OR (from_year IS NOT NULL AND NOT ended AND NOT of_membership AND ordinal = 1));
ALTER TABLE record_periods ADD COLUMN IF NOT EXISTS location geometry(Point,4326);
ALTER TABLE record_periods DROP CONSTRAINT IF EXISTS record_periods_sited_holds_a_point;
ALTER TABLE record_periods ADD CONSTRAINT record_periods_sited_holds_a_point CHECK ((says = 'sited') = (location IS NOT NULL));
ALTER TABLE record_periods DROP CONSTRAINT IF EXISTS record_periods_sited_has_ended;
ALTER TABLE record_periods ADD CONSTRAINT record_periods_sited_has_ended
    CHECK (says <> 'sited' OR (ended AND until_year IS NOT NULL AND NOT of_membership));
-- A source's view holds apart as the place's own periods do.
DROP TRIGGER IF EXISTS periods_hold_apart ON record_periods;
CREATE CONSTRAINT TRIGGER periods_hold_apart
    AFTER INSERT OR UPDATE ON record_periods
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION periods_hold_apart('record_id,of_membership,says', 'stood,ruined,secular', 'sited');
ALTER TABLE record_periods DROP CONSTRAINT IF EXISTS record_periods_location_off_null_island;
ALTER TABLE record_periods ADD CONSTRAINT record_periods_location_off_null_island
    CHECK (location IS NULL OR public.ST_X(location) <> 0 OR public.ST_Y(location) <> 0);
-- A source's view of a named use (#3133), as place_periods holds it: the class it read the use from,
-- beside what the use says.
ALTER TABLE record_periods ADD COLUMN IF NOT EXISTS use_class text;
ALTER TABLE record_periods DROP CONSTRAINT IF EXISTS record_periods_use_class_of_use;
ALTER TABLE record_periods ADD CONSTRAINT record_periods_use_class_of_use
    CHECK (use_class IS NULL OR (says = 'used' AND what IS NOT NULL AND source_id_fits_scheme('wikidata', use_class)));
ALTER TABLE record_periods DROP CONSTRAINT IF EXISTS record_periods_worship_no_use;
ALTER TABLE record_periods ADD CONSTRAINT record_periods_worship_no_use CHECK (says <> 'used' OR what IS DISTINCT FROM 'not-in-worship');
-- What a source's span not in worship was read from (#3254, ADR-0274 decision 3), for the curator it
-- is asked of: the English label of the class or the use, Sainte-Chapelle's secularized church. The
-- record's alone: the place's condition names no words.
ALTER TABLE record_periods ADD COLUMN IF NOT EXISTS class_label text;
ALTER TABLE record_periods DROP CONSTRAINT IF EXISTS record_periods_class_label_of_secular;
ALTER TABLE record_periods ADD CONSTRAINT record_periods_class_label_of_secular
    CHECK (class_label IS NULL OR (says = 'secular' AND btrim(class_label) <> ''));

-- The article a start was read from (#3477, ADR-0362), as place_periods holds it.
ALTER TABLE record_periods ADD COLUMN IF NOT EXISTS from_article text;
ALTER TABLE record_periods ADD COLUMN IF NOT EXISTS from_revision bigint;
ALTER TABLE record_periods DROP CONSTRAINT IF EXISTS record_periods_from_article_read;
ALTER TABLE record_periods ADD CONSTRAINT record_periods_from_article_read CHECK (
    (from_article IS NULL) = (from_revision IS NULL)
    AND (from_article IS NULL OR (from_year IS NOT NULL AND from_statement IS NULL
        AND from_article ~ '^https://[a-z][a-z-]{1,15}[.]wikipedia[.]org/wiki/[^[:space:]]+$' AND from_revision > 0)));

COMMENT ON TABLE record_periods IS 'Each source''s view of a place''s periods (#2578, #2649, ADR-0217 decision 3, ADR-0084), written whole by the run. Written by db/placePeriodsWriter.ts alone (ADR-0069); read by controllers/experience/heldPeriods.ts.';

-- The question a run raised about one list of a record's view (#2865, ADR-0217 decision 3): the view
-- differs from what the place holds in a way only a curator settles, on a place readers see. One row
-- per list rather than a mark on its periods, so a list the source no longer reports at all is asked
-- too: UNESCO's record of the Historic Sanctuary of Machu Picchu reports no period where the place
-- holds "since 1981", a designation's year. Cleared when the view changes. Writer:
-- db/placePeriodsWriter.ts. Reader: controllers/experience/heldPeriods.ts.
CREATE TABLE IF NOT EXISTS record_period_questions (
    record_id integer NOT NULL CONSTRAINT record_period_questions_record_id_fkey REFERENCES source_records(id) ON DELETE CASCADE,
    -- Whose standing the list reports, and what it says, as in record_periods.
    of_membership boolean NOT NULL,
    -- What it says: its CHECK is record_period_questions_says_check, below.
    says varchar(8) NOT NULL,
    -- When the run first held the list back; NULL once it no longer does while a curator's no stands.
    asked_at timestamptz,
    -- A curator's no to the list, so the same view is not asked again.
    refused_by integer CONSTRAINT record_period_questions_refused_by_fkey REFERENCES users(id) ON DELETE SET NULL,
    refused_at timestamptz,
    CONSTRAINT record_period_questions_pkey PRIMARY KEY (record_id, of_membership, says),
    CONSTRAINT record_period_questions_membership_of_standing CHECK (NOT of_membership OR says IN ('stood', 'closed')),
    CONSTRAINT record_period_questions_refused_pair CHECK (refused_by IS NULL OR refused_at IS NOT NULL),
    CONSTRAINT record_period_questions_asked_or_refused CHECK (asked_at IS NOT NULL OR refused_at IS NOT NULL)
);

ALTER TABLE record_period_questions DROP CONSTRAINT IF EXISTS record_period_questions_says_check;
ALTER TABLE record_period_questions ADD CONSTRAINT record_period_questions_says_check
    CHECK (says IN ('stood', 'used', 'closed', 'held', 'sited', 'founded', 'ruined', 'secular'));

COMMENT ON TABLE record_period_questions IS 'The question a run raised about one list of a record''s view of a place''s periods, and a curator''s no to it (#2865, ADR-0217 decision 3). Written by db/placePeriodsWriter.ts alone (ADR-0069); read by controllers/experience/heldPeriods.ts.';

-- The periods a membership is listed in its kind, and a part's record in its whole (ADR-0217
-- decision 4), in the period block place_periods uses. A record with none is listed at every date:
-- a bridge is a bridge whenever it stood. One with periods is former once none is open, which
-- source_records.source_membership follows (listing_derives_membership). Liverpool's World Heritage
-- record: 2004 -> 21 July 2021, delisted. A list kept outside the catalogue dates its listings (the
-- start is UNESCO's year of inscription); a curator's former on a record with none writes one ended
-- period whose start is not known; a run that lists a former record again opens a new one. Writer:
-- db/listingWriter.ts, for the runs and a curator's former and present, under the place's lock.
-- Readers: db/inscription.ts (the year a card says a site was inscribed) and the section of what is
-- no longer there (controllers/experience/noLongerSection.ts).
CREATE TABLE IF NOT EXISTS record_listings (
    record_id integer NOT NULL CONSTRAINT record_listings_record_id_fkey REFERENCES source_records(id) ON DELETE CASCADE,
    -- Time order of the record's listings; a site listed again after a gap would hold 2.
    ordinal smallint NOT NULL CONSTRAINT record_listings_ordinal_check CHECK (ordinal > 0),
    from_year integer,
    from_month smallint,
    from_day smallint,
    from_span varchar(10) CONSTRAINT record_listings_from_span_check CHECK (from_span IN ('decade', 'century', 'millennium')),
    from_circa boolean NOT NULL DEFAULT false,
    from_property varchar(12) CONSTRAINT record_listings_from_property_check CHECK (from_property ~ '^P[1-9][0-9]*$'),
    from_statement text CONSTRAINT record_listings_from_statement_check CHECK (source_id_fits_scheme('wikidata-statement', from_statement)),
    ended boolean NOT NULL DEFAULT false,
    until_year integer,
    until_month smallint,
    until_day smallint,
    until_span varchar(10) CONSTRAINT record_listings_until_span_check CHECK (until_span IN ('decade', 'century', 'millennium')),
    until_circa boolean NOT NULL DEFAULT false,
    until_property varchar(12) CONSTRAINT record_listings_until_property_check CHECK (until_property ~ '^P[1-9][0-9]*$'),
    until_statement text CONSTRAINT record_listings_until_statement_check CHECK (source_id_fits_scheme('wikidata-statement', until_statement)),
    -- How the listing ended: 'delisted', the list struck the whole site off (Dresden Elbe Valley,
    -- 2009); 'dropped', the source stopped listing the record (a component a site's list no longer
    -- gives, an art museum its run no longer finds). NULL on an open listing.
    ending varchar(10) CONSTRAINT record_listings_ending_check CHECK (ending IN ('delisted', 'dropped')),
    from_first integer GENERATED ALWAYS AS (public.date_first(from_year, from_month, from_day, from_span)) STORED,
    until_last integer GENERATED ALWAYS AS (public.date_last(until_year, until_month, until_day, until_span)) STORED,
    -- The record's own source for the run's row, Curators (11) for a period a curator wrote.
    source_id integer NOT NULL CONSTRAINT record_listings_source_id_fkey REFERENCES experience_sources(id),
    -- The curator who closed (former) or reopened the listing, and when.
    decided_by integer CONSTRAINT record_listings_decided_by_fkey REFERENCES users(id) ON DELETE SET NULL,
    decided_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT record_listings_pkey PRIMARY KEY (record_id, ordinal),
    CONSTRAINT record_listings_period CHECK (period_ok(
        from_year, from_month, from_day, from_span, from_circa, ended,
        until_year, until_month, until_day, until_span, until_circa, from_first, until_last)),
    CONSTRAINT record_listings_ending_of_end CHECK (ending IS NULL OR ended),
    CONSTRAINT record_listings_curator_decides CHECK (source_id <> 11 OR decided_at IS NOT NULL),
    CONSTRAINT record_listings_decided_pair CHECK (decided_by IS NULL OR decided_at IS NOT NULL)
);
-- What a run knew the start of a part's listing by, where UNESCO's list does not say it of the part
-- (#3562, ADR-0322): 'arrival', the list first gave the part as the site's newest decision was taken;
-- 'number', the part's number on the list (598bis-008 came with the first extension, 598-007 before
-- it); 'article', Jev read it in the site's Wikipedia articles. A part read as original holds the
-- year of its site. NULL where the source states the start, a curator set it, or it is not known.
ALTER TABLE record_listings ADD COLUMN IF NOT EXISTS from_basis varchar(8)
    CONSTRAINT record_listings_from_basis_check CHECK (from_basis IN ('arrival', 'number', 'article'))
    CONSTRAINT record_listings_basis_of_a_start CHECK (from_basis IS NULL OR from_year IS NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS idx_record_listings_open ON record_listings (record_id) WHERE NOT ended;
DROP TRIGGER IF EXISTS periods_hold_apart ON record_listings;
CREATE CONSTRAINT TRIGGER periods_hold_apart
    AFTER INSERT OR UPDATE ON record_listings
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION periods_hold_apart('record_id');

COMMENT ON TABLE record_listings IS 'The periods a membership, or a part''s record in its whole, is listed (#2649, ADR-0217 decision 4); source_records.source_membership is derived from them. Written by db/listingWriter.ts alone (ADR-0069); read by db/inscription.ts and controllers/experience/noLongerSection.ts.';

-- A place's seasons (ADR-0217 decision 9): the months of every year in which it can be visited,
-- from one month to another, which may wrap over the new year. Verla Groundwood and Board Mill
-- opens from May to September. A season whose months move from year to year (shifts) reads
-- "usually". A season is written only on a curator's word (decision 13): a yes to a proposal, whose
-- provenance it names, or a season they enter by hand. Writer: db/seasonWriter.ts, under the place's lock. Readers: the marks of a
-- list's page and of the card (controllers/experience/closureMarks.ts) and the curate dialog
-- (controllers/experience/closuresController.ts).
CREATE TABLE IF NOT EXISTS place_seasons (
    id serial CONSTRAINT place_seasons_pkey PRIMARY KEY,
    experience_id integer NOT NULL CONSTRAINT place_seasons_experience_id_fkey REFERENCES experiences(id) ON DELETE CASCADE,
    from_month smallint NOT NULL CONSTRAINT place_seasons_from_month_check CHECK (from_month BETWEEN 1 AND 12),
    until_month smallint NOT NULL CONSTRAINT place_seasons_until_month_check CHECK (until_month BETWEEN 1 AND 12),
    shifts boolean NOT NULL DEFAULT false,
    proposal_id integer CONSTRAINT place_seasons_proposal_id_fkey REFERENCES experience_time_proposals(id),
    decided_by integer CONSTRAINT place_seasons_decided_by_fkey REFERENCES users(id) ON DELETE SET NULL,
    decided_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    -- A window that covers every month is no season (isSeason in @tyr/shared/lifetime).
    CONSTRAINT place_seasons_not_the_year CHECK ((until_month - from_month + 12) % 12 <> 11)
);
CREATE INDEX IF NOT EXISTS idx_place_seasons_of ON place_seasons (experience_id);
CREATE INDEX IF NOT EXISTS idx_place_seasons_proposal ON place_seasons (proposal_id) WHERE proposal_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_place_seasons_decided_by ON place_seasons (decided_by) WHERE decided_by IS NOT NULL;

-- The part of the place the season holds for, or NULL for the whole place (#3378, ADR-0321): the
-- palace on Peacock Island opens from April to October and the island is open all year.
ALTER TABLE place_seasons ADD COLUMN IF NOT EXISTS part text;
ALTER TABLE place_seasons DROP CONSTRAINT IF EXISTS place_seasons_part_named;
ALTER TABLE place_seasons ADD CONSTRAINT place_seasons_part_named CHECK (part IS NULL OR (btrim(part) <> '' AND char_length(part) <= 100));

COMMENT ON TABLE place_seasons IS 'A place''s seasons (#2649, #3378, ADR-0217 decision 9, ADR-0321): the months of every year it, or the part of it named, can be visited, written on a curator''s word. Written by db/seasonWriter.ts alone (ADR-0069); read by controllers/experience/closureMarks.ts and controllers/experience/closuresController.ts.';

-- Class (b): what a record's listing periods say of it today, the value the derivation below keeps
-- and the refusal after it compares: 'present' where the record holds no listing or an open one,
-- 'former' where every listing ended (Liverpool after 21 July 2021).
CREATE OR REPLACE FUNCTION listing_says(rec integer) RETURNS varchar
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM public.record_listings l WHERE l.record_id = rec)
                  OR EXISTS (SELECT 1 FROM public.record_listings l WHERE l.record_id = rec AND NOT l.ended)
                THEN 'present' ELSE 'former' END
$$;

-- Class (b): a record's source_membership follows its listing periods on every write of them
-- (ADR-0217 decision 4), in every kind and on a part's record in its whole: a curator closing
-- Liverpool's listing makes it former, a run opening a new listing makes it present again. Only
-- where the value differs.
CREATE OR REPLACE FUNCTION listing_derives_membership() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  rec integer := CASE WHEN TG_OP = 'DELETE' THEN OLD.record_id ELSE NEW.record_id END;
BEGIN
  UPDATE source_records r
     SET source_membership = listing_says(r.id), updated_at = now()
   WHERE r.id = rec AND r.source_membership IS DISTINCT FROM listing_says(r.id);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_listing_derives_membership ON record_listings;
CREATE TRIGGER trg_listing_derives_membership
    AFTER INSERT OR UPDATE OR DELETE ON record_listings
    FOR EACH ROW EXECUTE FUNCTION listing_derives_membership();

-- Class (a): source_membership is derived from the record's listing periods and never set, in
-- every kind and on a part's record: a write of another value, or a new record written former, is
-- refused at the commit, by which a writer has written the listing that says it.
CREATE OR REPLACE FUNCTION membership_listing_is_derived() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  stored varchar;
BEGIN
  SELECT r.source_membership INTO stored FROM source_records r WHERE r.id = NEW.id;
  IF FOUND AND stored IS DISTINCT FROM listing_says(NEW.id) THEN
    RAISE EXCEPTION 'source_records.source_membership is derived from record_listings: record % says %', NEW.id, listing_says(NEW.id)
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_membership_listing_is_derived ON source_records;
CREATE CONSTRAINT TRIGGER trg_membership_listing_is_derived
    AFTER UPDATE OF source_membership ON source_records
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW WHEN (OLD.source_membership IS DISTINCT FROM NEW.source_membership)
    EXECUTE FUNCTION membership_listing_is_derived();

DROP TRIGGER IF EXISTS trg_new_record_listing_is_derived ON source_records;
CREATE CONSTRAINT TRIGGER trg_new_record_listing_is_derived
    AFTER INSERT ON source_records
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW WHEN (NEW.source_membership <> 'present')
    EXECUTE FUNCTION membership_listing_is_derived();

-- Whether a place, and each membership, is gone: it has standing periods and none of them is open.
-- Only a write of the periods moves it, since an ended period is always past. Nelson's Pillar,
-- stood until 8 March 1966: true. The Rodin Gallery's Art Museums membership, ended 31 August 2016:
-- true, while the place is not. Derived by refresh_standing() and source_record_stands(), and refused
-- otherwise (stands_today_is_derived, record_stands_is_derived).
ALTER TABLE experiences ADD COLUMN IF NOT EXISTS gone boolean NOT NULL DEFAULT false;
ALTER TABLE source_records ADD COLUMN IF NOT EXISTS gone boolean NOT NULL DEFAULT false;
ALTER TABLE experiences DROP CONSTRAINT IF EXISTS experiences_gone_not_standing;
ALTER TABLE experiences ADD CONSTRAINT experiences_gone_not_standing CHECK (NOT gone OR NOT stands_today);
ALTER TABLE source_records DROP CONSTRAINT IF EXISTS source_records_gone_not_standing;
ALTER TABLE source_records ADD CONSTRAINT source_records_gone_not_standing CHECK (NOT gone OR NOT stands_today);
CREATE INDEX IF NOT EXISTS idx_experiences_gone ON experiences (id) WHERE gone;

-- Class (b): whether a place stands on a day, the value refresh_standing() keeps in stands_today:
-- its stood rows that name no kind are none, or one of them is open and has begun on or before the
-- day; and, where a kind is given, the same of that kind's own stood rows. Only 'stood' is read: a
-- use (Göbekli Tepe, abandoned about 7000 BC), a closure or an occurrence never moves it. PL/pgSQL,
-- so its probes keep their plans across the calls of a run.
CREATE OR REPLACE FUNCTION stands_on_day(rec integer, kind integer, day integer) RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
BEGIN
  RETURN (NOT EXISTS (SELECT 1 FROM place_periods p WHERE p.experience_id = rec AND p.kind_id IS NULL AND p.says = 'stood')
          OR EXISTS (SELECT 1 FROM place_periods p WHERE p.experience_id = rec AND p.kind_id IS NULL AND p.says = 'stood'
                       AND NOT p.ended AND (p.from_first IS NULL OR p.from_first <= day)))
     AND (kind IS NULL
          OR NOT EXISTS (SELECT 1 FROM place_periods p WHERE p.experience_id = rec AND p.kind_id = kind AND p.says = 'stood')
          OR EXISTS (SELECT 1 FROM place_periods p WHERE p.experience_id = rec AND p.kind_id = kind AND p.says = 'stood'
                       AND NOT p.ended AND (p.from_first IS NULL OR p.from_first <= day)));
END;
$$;

-- Class (b): whether a place is gone, the value refresh_standing() keeps in gone: its stood rows
-- that name no kind exist and none is open; and, where a kind is given, the same of that kind's own
-- stood rows, or the place's. A place that opens on a day still ahead has an open row, so is not.
CREATE OR REPLACE FUNCTION gone_by_periods(rec integer, kind integer) RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
BEGIN
  RETURN EXISTS (SELECT 1 FROM place_periods p
                  WHERE p.experience_id = rec AND p.says = 'stood'
                    AND (p.kind_id IS NULL OR p.kind_id = kind)
                    AND NOT EXISTS (SELECT 1 FROM place_periods o
                                     WHERE o.experience_id = rec AND o.says = 'stood' AND NOT o.ended
                                       AND o.kind_id IS NOT DISTINCT FROM p.kind_id));
END;
$$;

-- Class (b): rewrites the derived standing columns of these places, only where they differ:
-- experiences.stands_today and gone from the stood rows that name no kind, and each membership's
-- from those and its kind's own (the Rodin Gallery's Art Museums membership, ended 31 August 2016:
-- gone, while the building stands). A record in a whole (no kind) stands and is never gone:
-- standing is its place's own.
CREATE OR REPLACE FUNCTION refresh_standing(recs integer[]) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  today integer := current_day_index();
BEGIN
  UPDATE experiences e
     SET stands_today = x.stands, gone = x.gone
    FROM (SELECT r AS id, stands_on_day(r, NULL, today) AS stands, gone_by_periods(r, NULL) AS gone
            FROM unnest(recs) AS r WHERE r IS NOT NULL) x
   WHERE e.id = x.id AND (e.stands_today, e.gone) IS DISTINCT FROM (x.stands, x.gone);

  UPDATE source_records s
     SET stands_today = x.stands, gone = x.gone
    FROM (SELECT sr.id,
                 sr.kind_id IS NULL OR stands_on_day(sr.experience_id, sr.kind_id, today) AS stands,
                 sr.kind_id IS NOT NULL AND gone_by_periods(sr.experience_id, sr.kind_id) AS gone
            FROM source_records sr
           WHERE sr.experience_id = ANY (recs)) x
   WHERE s.id = x.id AND (s.stands_today, s.gone) IS DISTINCT FROM (x.stands, x.gone);
END;
$$;

-- Class (b): after every write to place_periods, the derived columns follow for the places whose
-- stood rows changed (ADR-0217 decision 5). One trigger per event, since PostgreSQL refuses
-- transition tables on a trigger with several events or a column list, and one function per
-- trigger, since each reads only the transition tables its event has. The update keeps the rows
-- whose place, kind, what they say, end or outer days changed, so a write of a use's words costs one
-- join and no refresh. A merge moving a membership carries its kind's rows (ON UPDATE CASCADE from
-- source_records) and re-derives both places.
CREATE OR REPLACE FUNCTION place_periods_inserted() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  stood_recs integer[];
BEGIN
  SELECT array_agg(DISTINCT experience_id) FILTER (WHERE says = 'stood') INTO stood_recs FROM new_periods;
  IF stood_recs IS NOT NULL THEN
    PERFORM refresh_standing(stood_recs);
  END IF;
  RETURN NULL;
END;
$$;

-- Class (b): the delete's half of the derivation above, over the deleted rows alone.
CREATE OR REPLACE FUNCTION place_periods_deleted() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  stood_recs integer[];
BEGIN
  SELECT array_agg(DISTINCT experience_id) FILTER (WHERE says = 'stood') INTO stood_recs FROM old_periods;
  IF stood_recs IS NOT NULL THEN
    PERFORM refresh_standing(stood_recs);
  END IF;
  RETURN NULL;
END;
$$;

-- Class (b): the update's half of the derivation above, over the rows whose standing could move.
CREATE OR REPLACE FUNCTION place_periods_updated() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  stood_recs integer[];
BEGIN
  WITH changed AS (
    SELECT o.experience_id AS rec, o.says AS was, n.experience_id AS rec_now, n.says AS now_says
      FROM old_periods o JOIN new_periods n ON n.id = o.id
     WHERE (o.experience_id, o.kind_id, o.says, o.ended, o.from_first, o.until_last)
           IS DISTINCT FROM (n.experience_id, n.kind_id, n.says, n.ended, n.from_first, n.until_last))
  SELECT array_agg(DISTINCT rec) INTO stood_recs
    FROM (SELECT rec FROM changed WHERE was = 'stood'
          UNION ALL
          SELECT rec_now FROM changed WHERE now_says = 'stood') x;
  IF stood_recs IS NOT NULL THEN
    PERFORM refresh_standing(stood_recs);
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_derive_standing_insert ON place_periods;
CREATE TRIGGER trg_derive_standing_insert
    AFTER INSERT ON place_periods
    REFERENCING NEW TABLE AS new_periods
    FOR EACH STATEMENT EXECUTE FUNCTION place_periods_inserted();
DROP TRIGGER IF EXISTS trg_derive_standing_update ON place_periods;
CREATE TRIGGER trg_derive_standing_update
    AFTER UPDATE ON place_periods
    REFERENCING OLD TABLE AS old_periods NEW TABLE AS new_periods
    FOR EACH STATEMENT EXECUTE FUNCTION place_periods_updated();
DROP TRIGGER IF EXISTS trg_derive_standing_delete ON place_periods;
CREATE TRIGGER trg_derive_standing_delete
    AFTER DELETE ON place_periods
    REFERENCING OLD TABLE AS old_periods
    FOR EACH STATEMENT EXECUTE FUNCTION place_periods_deleted();

-- Class (a): a write that changes a period stamps updated_at (db/placePeriodsWriter.ts, ADR-0069),
-- so a period's last change is always dated; one left unstamped is refused. A membership moved by a
-- merge or a separation carries its kind's rows by ON UPDATE CASCADE, which changes experience_id
-- (and kind_id) alone: that is the move's, not a period's change, and passes. So does the deletion
-- of the account that decided a period, whose ON DELETE SET NULL clears decided_by alone: the act
-- outlives the account, and decided_at still dates it. The generated outer days are left out of the
-- comparison: a BEFORE trigger sees them not yet computed, and they follow the dates it compares.
CREATE OR REPLACE FUNCTION place_periods_stamped() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(NEW) - 'experience_id' - 'kind_id' - 'decided_by' - 'from_first' - 'until_last')
       IS DISTINCT FROM (to_jsonb(OLD) - 'experience_id' - 'kind_id' - 'decided_by' - 'from_first' - 'until_last')
     OR (NEW.decided_by IS NOT NULL AND NEW.decided_by IS DISTINCT FROM OLD.decided_by) THEN
    RAISE EXCEPTION 'place_periods row % changed without a new updated_at: the writer stamps it (placePeriodsWriter)',
      NEW.id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_place_periods_stamp ON place_periods;
CREATE TRIGGER trg_place_periods_stamp
    BEFORE UPDATE ON place_periods
    FOR EACH ROW WHEN (OLD.updated_at = NEW.updated_at)
    EXECUTE FUNCTION place_periods_stamped();

-- Class (b): a membership takes its standing when it is written or moved: Nelson's Pillar, gone
-- since 1966, gaining a Monuments & memorials membership has it written gone at once, not at the
-- next period write. A record in a whole stands and is never gone (standing is its place's own).
CREATE OR REPLACE FUNCTION source_record_stands() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.stands_today := NEW.kind_id IS NULL OR stands_on_day(NEW.experience_id, NEW.kind_id, current_day_index());
  NEW.gone := NEW.kind_id IS NOT NULL AND gone_by_periods(NEW.experience_id, NEW.kind_id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_source_record_stands ON source_records;
CREATE TRIGGER trg_source_record_stands
    BEFORE INSERT OR UPDATE OF experience_id, kind_id ON source_records
    FOR EACH ROW EXECUTE FUNCTION source_record_stands();

-- Class (a): source_records.stands_today and gone are derived and never set (ADR-0217 decision 5):
-- an update may write only what the periods say, which is what refresh_standing() and
-- source_record_stands() write.
CREATE OR REPLACE FUNCTION record_stands_is_derived() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  stands boolean := NEW.kind_id IS NULL OR stands_on_day(NEW.experience_id, NEW.kind_id, current_day_index());
  gone boolean := NEW.kind_id IS NOT NULL AND gone_by_periods(NEW.experience_id, NEW.kind_id);
BEGIN
  IF (NEW.stands_today, NEW.gone) IS DISTINCT FROM (stands, gone) THEN
    RAISE EXCEPTION 'source_records.stands_today and gone are derived from place_periods: record % stands %, gone %',
      NEW.id, stands, gone USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_record_stands_is_derived ON source_records;
CREATE TRIGGER trg_record_stands_is_derived
    AFTER UPDATE OF stands_today, gone ON source_records
    FOR EACH ROW WHEN ((OLD.stands_today, OLD.gone) IS DISTINCT FROM (NEW.stands_today, NEW.gone))
    EXECUTE FUNCTION record_stands_is_derived();

-- Class (a): experiences.stands_today and gone are derived and never set: a new place holds no
-- period, so stands and is not gone, and an update may only write what the periods say, which is
-- what refresh_standing() writes. The two triggers fire after the row is written, as every trigger
-- on experiences does, and only for a statement that names a value other than the one the row would
-- hold anyway.
CREATE OR REPLACE FUNCTION stands_today_is_derived() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  stands boolean := stands_on_day(NEW.id, NULL, current_day_index());
  gone boolean := gone_by_periods(NEW.id, NULL);
BEGIN
  IF (NEW.stands_today, NEW.gone) IS DISTINCT FROM (stands, gone) THEN
    RAISE EXCEPTION 'experiences.stands_today and gone are derived from place_periods: place % stands %, gone %',
      NEW.id, stands, gone USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_new_place_stands ON experiences;
CREATE TRIGGER trg_new_place_stands
    AFTER INSERT ON experiences
    FOR EACH ROW WHEN (NOT NEW.stands_today OR NEW.gone) EXECUTE FUNCTION stands_today_is_derived();

DROP TRIGGER IF EXISTS trg_stands_today_is_derived ON experiences;
CREATE TRIGGER trg_stands_today_is_derived
    AFTER UPDATE OF stands_today, gone ON experiences
    FOR EACH ROW WHEN ((OLD.stands_today, OLD.gone) IS DISTINCT FROM (NEW.stands_today, NEW.gone))
    EXECUTE FUNCTION stands_today_is_derived();

-- Class (b): a whole's leaves follow their standing (ADR-0206): a leaf that stops standing, or stands
-- again, stops or starts being offered (whole_leaves_expected()), so its rows are rewritten under
-- their region keys (refresh_whole_leaves()). Per row, since a statement trigger on experiences would
-- carry every update's rows; the WHEN keeps it to the rows refresh_standing() moved.
CREATE OR REPLACE FUNCTION whole_leaves_follow_standing() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM refresh_whole_leaves(ARRAY[NEW.id]);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_place_leaves_standing ON experiences;
CREATE TRIGGER trg_place_leaves_standing
    AFTER UPDATE OF stands_today ON experiences
    FOR EACH ROW WHEN (OLD.stands_today IS DISTINCT FROM NEW.stands_today)
    EXECUTE FUNCTION whole_leaves_follow_standing();

-- Class (c): a standing period may begin on a day still ahead (ADR-0217 decision 2: a place opens on
-- its opening day), so stands_today moves on that day with no write to the periods. Run every hour
-- by the backend's standing sweep (services/standingSweep.ts): re-derives every place with an open
-- stood row that has begun (idx_place_periods_begins) while the place, or its membership in the
-- row's kind, is still stored as not standing. Read from what is stored rather than from a window of
-- days, so an opening is caught however long ago its day passed. gone never moves with the day.
CREATE OR REPLACE FUNCTION refresh_standing_due() RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  today integer := current_day_index();
  due integer[];
BEGIN
  SELECT array_agg(DISTINCT p.experience_id) INTO due
    FROM place_periods p
   WHERE p.says = 'stood' AND NOT p.ended AND p.from_first IS NOT NULL AND p.from_first <= today
     AND CASE WHEN p.kind_id IS NULL
              THEN EXISTS (SELECT 1 FROM experiences e WHERE e.id = p.experience_id AND NOT e.stands_today)
              ELSE EXISTS (SELECT 1 FROM source_records s
                            WHERE s.experience_id = p.experience_id AND s.kind_id = p.kind_id AND NOT s.stands_today) END;
  IF due IS NOT NULL THEN
    PERFORM refresh_standing(due);
  END IF;
END;
$$;
