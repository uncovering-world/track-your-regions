-- Works (#2651, ADR-0225 decisions 7, 11, 12 and 26, ADR-0227): the artworks and finds a place holds,
-- the links that say a work is at a place and what placed it there, where a find came from, and
-- what another kind handed over. The Mona Lisa is a work, made in 1503, linked to the Louvre; the
-- Pergamon Altar, found at Pergamon, is linked to the Pergamon Museum by the museum's own statements.
-- A work is one row however many places hold it: The Great Wave off Kanagawa hangs in eleven. The
-- tables are created empty and filled by the Art Museums, Archaeology and Places of worship runs.
--
-- A table of another area that names a work and is created before this file (experience_held_decisions)
-- has its key into these tables added at its end, so a database built from db/init alone and one the
-- migrations brought here hold the same; the visits' keys are added by 12-visits.sql.

-- A work, global by its Wikidata item (external_id), passed by a curator once for every place that
-- holds it (curation_state, ADR-0025 decision 2). When it was made is a date as precisely as its
-- source states it (the made_* block, the shape of a period's end in 05-time.sql): the Rosetta Stone
-- 196 BC, a work of the 16th century as 1550 'century', the Lion man about 38,000 BC; no year, a work
-- nobody dates. Where its source dates it to a range, made_* is the first date and made_until_* the
-- last (#3354, ADR-0306): the Last Supper 1494 and 1498, the Venus de Milo 150 and 125 BC. The range
-- says neither how long the making took nor how sure the date is, and a work of one date holds no
-- made_until_year. Where a find was dug up is its own place of discovery (P189): the Rosetta Stone at
-- Fort Julien. metadata holds the picture's credit and nothing else (ADR-0225 decision 7). Writer:
-- services/sync/museum/treasureWriter.ts, the works runs' upsert; a curator's correction and the
-- publish of a held field through controllers/experience/workWriter.ts, under the place's lock.
-- Readers: controllers/experience/experienceTreasureController.ts (a place's works), the review queue
-- and the finds of a site.
CREATE TABLE IF NOT EXISTS treasures (
    id serial CONSTRAINT treasures_pkey PRIMARY KEY,
    -- the work's Wikidata item: 'Q12418'; 'curator-<user>-<time>' for one a curator typed in (#3741)
    external_id varchar(255) NOT NULL CONSTRAINT treasures_external_id_key UNIQUE,
    name varchar(500) NOT NULL,
    -- The Wikidata class the work was collected under, as a label: 'painting', 'woodblock print',
    -- clipped to this width by the run, since a class label can be longer (Q574422 is 68 characters).
    treasure_type varchar(50) NOT NULL,
    -- Every maker the source names (ADR-0040); the stored order is not the source's and asserts
    -- nothing until a curator claims the column.
    artists varchar(500)[] NOT NULL DEFAULT '{}',
    made_year integer,
    made_month smallint,
    made_day smallint,
    made_span varchar(10) CONSTRAINT treasures_made_span_check CHECK (made_span IN ('decade', 'century', 'millennium')),
    made_circa boolean NOT NULL DEFAULT false,
    made_until_year integer,
    made_until_month smallint,
    made_until_day smallint,
    made_until_span varchar(10) CONSTRAINT treasures_made_until_span_check CHECK (made_until_span IN ('decade', 'century', 'millennium')),
    made_until_circa boolean NOT NULL DEFAULT false,
    -- the place of discovery's item and its label: 'Q1065445', 'Fort Julien'
    found_at_item varchar(20) CONSTRAINT treasures_found_at_item_check CHECK (found_at_item ~ '^Q[1-9][0-9]*$'),
    found_at_label varchar(500),
    -- a Wikimedia Commons file (ADR-0043), never downloaded
    image_url varchar(1000),
    sitelinks_count integer NOT NULL DEFAULT 0,
    -- the Highlight badge, kept on works alone (ADR-0225 decision 12)
    is_iconic boolean NOT NULL DEFAULT false,
    metadata jsonb,
    curation_state varchar(10) NOT NULL DEFAULT 'auto'
        CONSTRAINT treasures_curation_state_check CHECK (curation_state IN ('pending', 'auto', 'verified')),
    -- The fields a curator claimed (ADR-0029); not sitelinks_count or is_iconic, which are a
    -- measurement and a threshold on it, and not external_id, which is identity.
    curated_fields varchar(40)[] NOT NULL DEFAULT '{}'
        CONSTRAINT treasures_curated_fields_check CHECK (curated_fields <@ ARRAY['name', 'artists', 'made', 'image_url']::varchar[]),
    -- The Wikipedia article the work links, as the last works run chose it (#1608, #2717, #2736):
    -- the English one where it has one, else the one read most; the host is its edition ('https://de.wikipedia.org/wiki/...'), which the link is
    -- labelled with. NULL: no article, or no run has read the work yet, and no link is shown.
    wikipedia_url varchar(1000),
    created_at timestamptz DEFAULT now(),
    updated_at timestamptz DEFAULT now(),
    CONSTRAINT treasures_made_ok CHECK (approx_date_ok(made_year, made_month, made_day, made_span::text, made_circa)
        -- EARLIEST_MADE_YEAR of @tyr/shared/lifetime: the Lomekwi stone tools, 3.3 million years old.
        AND (made_year IS NULL OR made_year >= -3300000)),
    -- The last date stands only beside a first, and never before it, as period_ok() holds a period's ends.
    CONSTRAINT treasures_made_until_ok CHECK (
        approx_date_ok(made_until_year, made_until_month, made_until_day, made_until_span::text, made_until_circa)
        AND (made_until_year IS NULL OR (made_year IS NOT NULL
            AND date_first(made_year, made_month, made_day, made_span::text)
                <= date_last(made_until_year, made_until_month, made_until_day, made_until_span::text)))),
    CONSTRAINT treasures_found_at_label CHECK (found_at_item IS NULL OR found_at_label IS NOT NULL),
    CONSTRAINT treasures_found_at_label_has_item CHECK (found_at_label IS NULL OR found_at_item IS NOT NULL),
    CONSTRAINT treasures_metadata_is_credit CHECK (
        metadata IS NULL OR (jsonb_typeof(metadata) = 'object' AND metadata - 'imageCredit' = '{}'::jsonb))
);
-- The names of artists held by attribution alone (ADR-0320): Francisco Goya for the Prado's Colossus,
-- one of the two van Eycks for the Ghent Altarpiece. A curator's claim on artists covers them too.
-- Added here so a database that already holds the table gains it when the file is re-applied.
ALTER TABLE treasures ADD COLUMN IF NOT EXISTS attributed_artists varchar(500)[] NOT NULL DEFAULT '{}';
ALTER TABLE treasures DROP CONSTRAINT IF EXISTS treasures_attributed_artists_named;
ALTER TABLE treasures ADD CONSTRAINT treasures_attributed_artists_named CHECK (attributed_artists <@ artists);
CREATE INDEX IF NOT EXISTS idx_treasures_type ON treasures (treasure_type);
CREATE INDEX IF NOT EXISTS idx_treasures_sitelinks ON treasures (sitelinks_count DESC);
CREATE INDEX IF NOT EXISTS idx_treasures_iconic ON treasures (is_iconic) WHERE is_iconic;
-- The finds of a site, asked per site row by a region's list for its "finds on view" count (#907).
CREATE INDEX IF NOT EXISTS idx_treasures_found_at ON treasures (found_at_item) WHERE found_at_item IS NOT NULL;

-- A work at a place (ADR-0025): passed as being here (curation_state), refused by a curator while
-- unread (refused_at, ADR-0053), and marked once no run places it here any more (missing_since,
-- ADR-0044), never deleted, since a traveller's record points at it. here_today is whether the work
-- is here today by the link's periods (experience_treasure_periods below), derived by
-- refresh_link_here_today() and written by nothing else: a link with no period is here, The Concert
-- at the Gardner, stolen in 1990, is not. Writer: services/sync/museum/treasureWriter.ts, the run's
-- insert, with services/sync/museum/linkWithdrawal.ts marking and restoring it; a curator's answer
-- and a merge through controllers/experience/workWriter.ts. Reader:
-- controllers/experience/experienceTreasureController.ts, through offeredLinkSql.
CREATE TABLE IF NOT EXISTS experience_treasures (
    id serial CONSTRAINT experience_treasures_pkey PRIMARY KEY,
    experience_id integer NOT NULL
        CONSTRAINT experience_treasures_experience_id_fkey REFERENCES experiences(id) ON DELETE CASCADE,
    treasure_id integer NOT NULL
        CONSTRAINT experience_treasures_treasure_id_fkey REFERENCES treasures(id) ON DELETE CASCADE,
    created_at timestamptz DEFAULT now(),
    curation_state varchar(10) NOT NULL DEFAULT 'auto'
        CONSTRAINT experience_treasures_curation_state_check CHECK (curation_state IN ('pending', 'auto', 'verified')),
    refused_at timestamptz,
    missing_since timestamptz,
    here_today boolean NOT NULL DEFAULT true,
    CONSTRAINT experience_treasures_experience_id_treasure_id_key UNIQUE (experience_id, treasure_id)
);
-- What the place holds of a work made in several copies from one matrix, a print or a cast (#1733).
-- holds_copy says that the work is one and that the place's is one copy of several; copy_item is that
-- copy's own Wikidata item, and copy_image_url its own picture with whose it is. The Rijksmuseum shows
-- its own Great Wave; the MAK has no picture of its own, so its row says holds_copy alone and shows the
-- work's. copy_curated says that a curator chose the picture, or that there is none (#3823), and a run
-- leaves the whole of it. Writers: services/sync/museum/linkCopies.ts, for the Art Museums run, and a
-- curator's correction through controllers/experience/workWriter.ts. Reader:
-- controllers/experience/shownPicture.ts.
ALTER TABLE experience_treasures ADD COLUMN IF NOT EXISTS holds_copy boolean NOT NULL DEFAULT false;
ALTER TABLE experience_treasures ADD COLUMN IF NOT EXISTS copy_item varchar(20);
ALTER TABLE experience_treasures ADD COLUMN IF NOT EXISTS copy_image_url varchar(1000);
ALTER TABLE experience_treasures ADD COLUMN IF NOT EXISTS copy_image_credit jsonb;
ALTER TABLE experience_treasures ADD COLUMN IF NOT EXISTS copy_curated boolean NOT NULL DEFAULT false;
ALTER TABLE experience_treasures DROP CONSTRAINT IF EXISTS experience_treasures_copy_check;
ALTER TABLE experience_treasures ADD CONSTRAINT experience_treasures_copy_check CHECK (
    (holds_copy OR (copy_item IS NULL AND copy_image_url IS NULL AND NOT copy_curated))
    AND (copy_image_url IS NOT NULL OR copy_image_credit IS NULL)
    AND copy_item ~ '^Q[1-9][0-9]*$');
CREATE INDEX IF NOT EXISTS idx_experience_treasures_experience ON experience_treasures (experience_id);
CREATE INDEX IF NOT EXISTS idx_experience_treasures_treasure ON experience_treasures (treasure_id);
-- The turned-down list, asked per place (#859).
CREATE INDEX IF NOT EXISTS idx_experience_treasures_refused ON experience_treasures (experience_id) WHERE refused_at IS NOT NULL;
-- Every reader's read of a place's works, and the withdrawal arm of every run.
CREATE INDEX IF NOT EXISTS idx_experience_treasures_offered ON experience_treasures (experience_id) WHERE missing_since IS NULL;

-- Which memberships place a link, and what placed it (ADR-0084, ADR-0225 narrowing ADR-0166
-- decision 3). A run adds its own placement on every link it offers and, past the coverage floor,
-- takes it away from a link it no longer offers; the link is marked missing once none is left. What
-- placed it (evidence): the work's own location or collection statement ('statement'), the venue's
-- statements about what it holds ('venue_side', #890: the Pergamon Altar, typed altar, which no
-- class of find names), English Wikipedia's collection shelf where Wikidata places the work nowhere
-- ('shelf', ADR-0166: the Discobolus in the Museo Nazionale Romano), or another kind that refused it
-- as held here ('hand_over', ADR-0102: Bernini's Ecstasy of Saint Teresa, which Public art refused as
-- held in the Cornaro chapel), with that kind's source; or a curator said where it is shown
-- ('curator', ADR-0345: no run writes over such a one or takes it away). A work shelved at one museum and stated at
-- another reads right at each. Writer: services/sync/museum/treasureWriter.ts, with
-- services/sync/museum/linkWithdrawal.ts taking a run's own away, and a merge or a separation moving
-- them (controllers/experience/workWriter.ts, controllers/experience/membershipSeparation.ts).
-- Reader: the review queue's arrival row (controllers/experience/reviewQueueContents.ts).
CREATE TABLE IF NOT EXISTS experience_treasure_placements (
    link_id integer NOT NULL
        CONSTRAINT experience_treasure_placements_link_id_fkey REFERENCES experience_treasures(id) ON DELETE CASCADE,
    membership_id integer NOT NULL
        CONSTRAINT experience_treasure_placements_membership_id_fkey REFERENCES source_records(id) ON DELETE CASCADE,
    evidence varchar(12) NOT NULL
        CONSTRAINT experience_treasure_placements_evidence_check CHECK (evidence IN ('statement', 'venue_side', 'shelf', 'hand_over', 'curator')),
    handed_by_source_id integer
        CONSTRAINT experience_treasure_placements_handed_by_source_id_fkey REFERENCES experience_sources(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT experience_treasure_placements_pkey PRIMARY KEY (link_id, membership_id),
    CONSTRAINT experience_treasure_placements_hand_over CHECK ((evidence = 'hand_over') = (handed_by_source_id IS NOT NULL))
);
-- CREATE TABLE IF NOT EXISTS leaves a table that exists as it is, so a word added to the list is applied here.
ALTER TABLE experience_treasure_placements DROP CONSTRAINT IF EXISTS experience_treasure_placements_evidence_check;
ALTER TABLE experience_treasure_placements ADD CONSTRAINT experience_treasure_placements_evidence_check
    CHECK (evidence IN ('statement', 'venue_side', 'shelf', 'hand_over', 'curator'));
CREATE INDEX IF NOT EXISTS idx_experience_treasure_placements_membership ON experience_treasure_placements (membership_id);

-- Where a find came from when its Wikidata item names no place of discovery (#2242): a link from a
-- work to the archaeological or World Heritage site its own coordinate stands on, proposed by a run
-- (origin coordinate, distance_m from the site's point) or made by a curator (origin curator), then
-- confirmed or refused by a curator; a refused pair is never proposed again. The Dendera zodiac in
-- the Louvre reads "from the Dendera Temple complex" once confirmed. Writer:
-- services/sync/findSiteProposals.ts, the run's proposals; a curator's answer through
-- controllers/experience/findSiteLinkWriter.ts. Reader: controllers/experience/siteFinds.ts.
CREATE TABLE IF NOT EXISTS find_site_links (
    id serial CONSTRAINT find_site_links_pkey PRIMARY KEY,
    treasure_id integer NOT NULL
        CONSTRAINT find_site_links_treasure_id_fkey REFERENCES treasures(id) ON DELETE CASCADE,
    site_id integer NOT NULL
        CONSTRAINT find_site_links_site_id_fkey REFERENCES experiences(id) ON DELETE CASCADE,
    state text NOT NULL CONSTRAINT find_site_links_state_check CHECK (state IN ('proposed', 'confirmed', 'refused')),
    origin text NOT NULL CONSTRAINT find_site_links_origin_check CHECK (origin IN ('coordinate', 'curator')),
    distance_m integer,
    proposed_at timestamptz NOT NULL DEFAULT now(),
    decided_by integer CONSTRAINT find_site_links_decided_by_fkey REFERENCES users(id) ON DELETE SET NULL,
    decided_at timestamptz,
    CONSTRAINT find_site_links_treasure_id_site_id_key UNIQUE (treasure_id, site_id)
);
CREATE INDEX IF NOT EXISTS idx_find_site_links_site ON find_site_links (site_id, state);

-- A work a source's rule refused as held by another place (ADR-0102), and the places it found it held
-- in, item ids nearest first: Public art refuses the Bamberg Horseman as inside Bamberg Cathedral.
-- Written by the refusing source's run whether or not the source ever held the work as a row; a
-- works kind admitting one of the places takes the work, and its placement says who handed it over.
-- Writer: services/sync/handOvers.ts, which drops on a complete run what the source no longer
-- refuses this way. Reader: the works runs' venue-side read (services/sync/museum/venueSide.ts).
CREATE TABLE IF NOT EXISTS experience_hand_overs (
    source_id integer NOT NULL
        CONSTRAINT experience_hand_overs_source_id_fkey REFERENCES experience_sources(id) ON DELETE CASCADE,
    external_id varchar(255) NOT NULL,
    name text,
    reason text NOT NULL,
    held_in text[] NOT NULL CONSTRAINT experience_hand_overs_held_in_check CHECK (cardinality(held_in) > 0),
    sync_log_id integer
        CONSTRAINT experience_hand_overs_sync_log_id_fkey REFERENCES experience_sync_logs(id) ON DELETE SET NULL,
    recorded_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT experience_hand_overs_pkey PRIMARY KEY (source_id, external_id)
);

-- When a work was at a place (#2622, ADR-0217 decision 4, ADR-0225 decision 27): the periods of a
-- link, in the period block of 05-time.sql, as the catalogue holds them. The Concert hung in the
-- Isabella Stewart Gardner Museum from 1892 until 18 March 1990, when it was stolen; Guernica was in
-- New York from 1939 until 1981 and is in Madrid since 1992, two links with a period each. A link
-- with no period is here at every date, which is what most links hold: Wikidata dates few of them.
-- How a period ended is LINK_ENDINGS of @tyr/shared/lifetime: moved, stolen, lost (where it went is
-- not known), destroyed. Read from Wikidata's dated location and collection statements by the works
-- runs and settled through the gate as a place's periods are (services/sync/museum/
-- linkPeriodWrites.ts): a view that only fills in passes, an end that takes a link a reader sees off
-- today's list is asked. Writer: db/linkPeriodsWriter.ts, for a run's fill and a curator's answer,
-- under the place's lock. Readers: offeredLinkSql and linkStoodOnSql (db/readerPredicates.ts)
-- through here_today and the outer days, and the works answer's section of what is no longer here
-- (controllers/experience/experienceTreasureController.ts).
CREATE TABLE IF NOT EXISTS experience_treasure_periods (
    link_id integer NOT NULL
        CONSTRAINT experience_treasure_periods_link_id_fkey REFERENCES experience_treasures(id) ON DELETE CASCADE,
    -- time order among the link's periods, from 1
    ordinal smallint NOT NULL CONSTRAINT experience_treasure_periods_ordinal_check CHECK (ordinal > 0),
    from_year integer, from_month smallint, from_day smallint,
    from_span varchar(10) CONSTRAINT experience_treasure_periods_from_span_check CHECK (from_span IN ('decade', 'century', 'millennium')),
    from_circa boolean NOT NULL DEFAULT false,
    -- the statement's property (P276 location, P195 collection) and the statement a date was read from
    from_property varchar(12) CONSTRAINT experience_treasure_periods_from_property_check CHECK (from_property ~ '^P[1-9][0-9]*$'),
    from_statement text CONSTRAINT experience_treasure_periods_from_statement_check CHECK (source_id_fits_scheme('wikidata-statement', from_statement)),
    ended boolean NOT NULL DEFAULT false,
    until_year integer, until_month smallint, until_day smallint,
    until_span varchar(10) CONSTRAINT experience_treasure_periods_until_span_check CHECK (until_span IN ('decade', 'century', 'millennium')),
    until_circa boolean NOT NULL DEFAULT false,
    until_property varchar(12) CONSTRAINT experience_treasure_periods_until_property_check CHECK (until_property ~ '^P[1-9][0-9]*$'),
    until_statement text CONSTRAINT experience_treasure_periods_until_statement_check CHECK (source_id_fits_scheme('wikidata-statement', until_statement)),
    ending varchar(10) CONSTRAINT experience_treasure_periods_ending_check CHECK (ending IN ('moved', 'stolen', 'lost', 'destroyed')),
    from_first integer GENERATED ALWAYS AS (public.date_first(from_year, from_month, from_day, from_span)) STORED,
    until_last integer GENERATED ALWAYS AS (public.date_last(until_year, until_month, until_day, until_span)) STORED,
    -- The source whose view the periods were taken from; Curators (11) for a curator's.
    source_id integer NOT NULL
        CONSTRAINT experience_treasure_periods_source_id_fkey REFERENCES experience_sources(id),
    decided_by integer CONSTRAINT experience_treasure_periods_decided_by_fkey REFERENCES users(id) ON DELETE SET NULL,
    decided_at timestamptz,
    CONSTRAINT experience_treasure_periods_pkey PRIMARY KEY (link_id, ordinal),
    CONSTRAINT experience_treasure_periods_period CHECK (public.period_ok(
        from_year, from_month, from_day, from_span, from_circa, ended,
        until_year, until_month, until_day, until_span, until_circa, from_first, until_last)),
    CONSTRAINT experience_treasure_periods_ending_of_end CHECK (ending IS NULL OR ended),
    CONSTRAINT experience_treasure_periods_curator_decides CHECK (source_id <> 11 OR decided_at IS NOT NULL),
    CONSTRAINT experience_treasure_periods_decided_pair CHECK (decided_by IS NULL OR decided_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_experience_treasure_periods_decided_by
    ON experience_treasure_periods (decided_by) WHERE decided_by IS NOT NULL;

COMMENT ON TABLE experience_treasure_periods IS 'When a work was at a place (#2622, ADR-0217 decision 4): a link''s periods as the catalogue holds them. Written by db/linkPeriodsWriter.ts alone (ADR-0069); read through offeredLinkSql and linkStoodOnSql, and by controllers/experience/experienceTreasureController.ts.';

-- Each source's view of a link's periods (ADR-0217 decision 3, ADR-0084), in the shape of the
-- link's own, written whole by the source's run on every pass: the Art Museums run and the
-- Archaeology run both place an antiquity in the Louvre, and each says when it was there. Writer:
-- db/linkPeriodsWriter.ts. Reader: controllers/experience/publishHeldParts.ts, which writes the
-- proposing source's view onto the link on a curator's yes.
CREATE TABLE IF NOT EXISTS experience_treasure_period_views (
    link_id integer NOT NULL
        CONSTRAINT experience_treasure_period_views_link_id_fkey REFERENCES experience_treasures(id) ON DELETE CASCADE,
    source_id integer NOT NULL
        CONSTRAINT experience_treasure_period_views_source_id_fkey REFERENCES experience_sources(id),
    ordinal smallint NOT NULL CONSTRAINT experience_treasure_period_views_ordinal_check CHECK (ordinal > 0),
    from_year integer, from_month smallint, from_day smallint,
    from_span varchar(10) CONSTRAINT experience_treasure_period_views_from_span_check CHECK (from_span IN ('decade', 'century', 'millennium')),
    from_circa boolean NOT NULL DEFAULT false,
    from_property varchar(12) CONSTRAINT experience_treasure_period_views_from_property_check CHECK (from_property ~ '^P[1-9][0-9]*$'),
    from_statement text CONSTRAINT experience_treasure_period_views_from_statement_check CHECK (source_id_fits_scheme('wikidata-statement', from_statement)),
    ended boolean NOT NULL DEFAULT false,
    until_year integer, until_month smallint, until_day smallint,
    until_span varchar(10) CONSTRAINT experience_treasure_period_views_until_span_check CHECK (until_span IN ('decade', 'century', 'millennium')),
    until_circa boolean NOT NULL DEFAULT false,
    until_property varchar(12) CONSTRAINT experience_treasure_period_views_until_property_check CHECK (until_property ~ '^P[1-9][0-9]*$'),
    until_statement text CONSTRAINT experience_treasure_period_views_until_statement_check CHECK (source_id_fits_scheme('wikidata-statement', until_statement)),
    ending varchar(10) CONSTRAINT experience_treasure_period_views_ending_check CHECK (ending IN ('moved', 'stolen', 'lost', 'destroyed')),
    from_first integer GENERATED ALWAYS AS (public.date_first(from_year, from_month, from_day, from_span)) STORED,
    until_last integer GENERATED ALWAYS AS (public.date_last(until_year, until_month, until_day, until_span)) STORED,
    CONSTRAINT experience_treasure_period_views_pkey PRIMARY KEY (link_id, source_id, ordinal),
    CONSTRAINT experience_treasure_period_views_period CHECK (public.period_ok(
        from_year, from_month, from_day, from_span, from_circa, ended,
        until_year, until_month, until_day, until_span, until_circa, from_first, until_last)),
    CONSTRAINT experience_treasure_period_views_ending_of_end CHECK (ending IS NULL OR ended)
);

COMMENT ON TABLE experience_treasure_period_views IS 'Each source''s view of a link''s periods (#2622, ADR-0217 decision 3, ADR-0084), written whole by its run. Written by db/linkPeriodsWriter.ts alone (ADR-0069); read by controllers/experience/publishHeldParts.ts.';

-- Class (a): none of a link's periods lies after today, since a work's time at a place is what
-- happened (ADR-0217 decision 2's rule, for links): an end in a year still ahead is refused.
CREATE OR REPLACE FUNCTION link_periods_hold() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF greatest(NEW.from_first, NEW.until_last) > current_day_index() THEN
    RAISE EXCEPTION 'a period of work link % lies after today', NEW.link_id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS link_periods_hold ON experience_treasure_periods;
CREATE CONSTRAINT TRIGGER link_periods_hold
    AFTER INSERT OR UPDATE ON experience_treasure_periods
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION link_periods_hold();

-- A link's periods hold apart, and so do each source's view of them: Guernica's link to MoMA holds
-- 1939 to 1981 and no second period from 1958.
DROP TRIGGER IF EXISTS periods_hold_apart ON experience_treasure_periods;
CREATE CONSTRAINT TRIGGER periods_hold_apart
    AFTER INSERT OR UPDATE ON experience_treasure_periods
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION periods_hold_apart('link_id');
DROP TRIGGER IF EXISTS periods_hold_apart ON experience_treasure_period_views;
CREATE CONSTRAINT TRIGGER periods_hold_apart
    AFTER INSERT OR UPDATE ON experience_treasure_period_views
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION periods_hold_apart('link_id,source_id');

-- Class (b): whether a work is at its place today (experience_treasures.here_today), derived from
-- the link's periods: a link with none is here at every date, one with an open period is here, and
-- one whose periods have all ended is not (The Concert at the Gardner, stolen in 1990). No period
-- lies after today (link_periods_hold), so the day alone never moves it. Only where it differs.
CREATE OR REPLACE FUNCTION refresh_link_here_today(links integer[]) RETURNS void
LANGUAGE sql AS $$
  WITH wanted AS (
    SELECT l.id,
           NOT EXISTS (SELECT 1 FROM public.experience_treasure_periods p WHERE p.link_id = l.id)
           OR EXISTS (SELECT 1 FROM public.experience_treasure_periods p WHERE p.link_id = l.id AND NOT p.ended) AS here
      FROM unnest(links) AS l(id))
  UPDATE public.experience_treasures et SET here_today = w.here
    FROM wanted w
   WHERE et.id = w.id AND et.here_today IS DISTINCT FROM w.here
$$;

-- Class (b): after every write to a link's periods, here_today follows for the link written.
CREATE OR REPLACE FUNCTION link_here_today() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM refresh_link_here_today(ARRAY[NEW.link_id]);
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM refresh_link_here_today(ARRAY[OLD.link_id]);
  ELSE
    PERFORM refresh_link_here_today(ARRAY[OLD.link_id, NEW.link_id]);
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS link_here_today ON experience_treasure_periods;
CREATE TRIGGER link_here_today
    AFTER INSERT OR UPDATE OR DELETE ON experience_treasure_periods
    FOR EACH ROW EXECUTE FUNCTION link_here_today();

-- Class (a): experience_treasures.here_today is derived and never set: a new link holds no period,
-- so it is here, and an update may only write what the periods say, which is what
-- refresh_link_here_today() writes. Fires only for a statement that names a value other than the
-- one the row would hold anyway, after the row is written.
CREATE OR REPLACE FUNCTION link_here_today_is_derived() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  here boolean := NOT EXISTS (SELECT 1 FROM public.experience_treasure_periods p WHERE p.link_id = NEW.id)
                  OR EXISTS (SELECT 1 FROM public.experience_treasure_periods p WHERE p.link_id = NEW.id AND NOT p.ended);
BEGIN
  IF NEW.here_today IS DISTINCT FROM here THEN
    RAISE EXCEPTION 'experience_treasures.here_today is derived from experience_treasure_periods: link % is here %',
      NEW.id, here USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS new_link_here_today ON experience_treasures;
CREATE TRIGGER new_link_here_today
    AFTER INSERT ON experience_treasures
    FOR EACH ROW WHEN (NOT NEW.here_today) EXECUTE FUNCTION link_here_today_is_derived();

DROP TRIGGER IF EXISTS link_here_today_is_derived ON experience_treasures;
CREATE TRIGGER link_here_today_is_derived
    AFTER UPDATE OF here_today ON experience_treasures
    FOR EACH ROW WHEN (OLD.here_today IS DISTINCT FROM NEW.here_today)
    EXECUTE FUNCTION link_here_today_is_derived();

-- A curation_state move the gate does not allow is refused (ADR-0070): guard_curation_state_move() of
-- 01-schema.sql holds the moves @tyr/shared/lifecycle lists for a work and for a link.
DROP TRIGGER IF EXISTS guard_curation_state_move ON treasures;
CREATE TRIGGER guard_curation_state_move
  BEFORE UPDATE OF curation_state ON treasures
  FOR EACH ROW WHEN (OLD.curation_state IS DISTINCT FROM NEW.curation_state)
  EXECUTE FUNCTION guard_curation_state_move();
DROP TRIGGER IF EXISTS guard_curation_state_move ON experience_treasures;
CREATE TRIGGER guard_curation_state_move
  BEFORE UPDATE OF curation_state ON experience_treasures
  FOR EACH ROW WHEN (OLD.curation_state IS DISTINCT FROM NEW.curation_state)
  EXECUTE FUNCTION guard_curation_state_move();

-- A place holding a work a reader is shown is never crowded out (ADR-0173): a link that comes, goes
-- or changes what a reader sees recounts the crowding around its place, and a work passed by a curator
-- around every place that holds it (crowding_follows_link() and crowding_follows_work() of
-- 01-schema.sql, which read place_shows_works()).
DROP TRIGGER IF EXISTS crowding_follows_link_change ON experience_treasures;
CREATE CONSTRAINT TRIGGER crowding_follows_link_change
  AFTER UPDATE OF missing_since, here_today, curation_state, experience_id, treasure_id ON experience_treasures
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  WHEN ((OLD.missing_since IS NULL) IS DISTINCT FROM (NEW.missing_since IS NULL)
        OR OLD.here_today IS DISTINCT FROM NEW.here_today
        OR (OLD.curation_state = 'pending') IS DISTINCT FROM (NEW.curation_state = 'pending')
        OR OLD.experience_id IS DISTINCT FROM NEW.experience_id OR OLD.treasure_id IS DISTINCT FROM NEW.treasure_id)
  EXECUTE FUNCTION crowding_follows_link();
DROP TRIGGER IF EXISTS crowding_follows_link_insert ON experience_treasures;
CREATE CONSTRAINT TRIGGER crowding_follows_link_insert
  AFTER INSERT OR DELETE ON experience_treasures
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION crowding_follows_link();
DROP TRIGGER IF EXISTS crowding_follows_work_change ON treasures;
CREATE CONSTRAINT TRIGGER crowding_follows_work_change
  AFTER UPDATE OF curation_state ON treasures
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  WHEN ((OLD.curation_state = 'pending') IS DISTINCT FROM (NEW.curation_state = 'pending'))
  EXECUTE FUNCTION crowding_follows_work();

-- The key of another area's table into these, added here since that table is created first: a
-- curator's answer to a held field of a work (experience_held_decisions). Dropped and added again on
-- every load, so a database whose works tables were dropped and created again holds it.
ALTER TABLE experience_held_decisions DROP CONSTRAINT IF EXISTS experience_held_decisions_treasure_id_fkey;
ALTER TABLE experience_held_decisions ADD CONSTRAINT experience_held_decisions_treasure_id_fkey
    FOREIGN KEY (treasure_id) REFERENCES treasures(id) ON DELETE CASCADE;
