-- Works (#2651, ADR-0225 decisions 7, 11, 12 and 26, ADR-0227): the artworks and finds a place holds,
-- the links that say a work is at a place and what placed it there, where a find came from, and
-- what another kind handed over. The Mona Lisa is a work, made in 1503, linked to the Louvre; the
-- Pergamon Altar, found at Pergamon, is linked to the Pergamon Museum by the museum's own statements.
-- A work is one row however many places hold it: The Great Wave off Kanagawa hangs in eleven. The
-- tables are created empty and filled by the Art Museums, Archaeology and Places of worship runs
-- (docs/tech/model-transition.md rule 3).
--
-- The tables of other areas that name a work or a link (user_viewed_treasures, user_visit_trips,
-- experience_held_decisions) are created before this file; their keys into these tables are added at
-- its end, so a database built from db/init alone and one the migrations brought here hold the same.

-- A work, global by its Wikidata item (external_id), passed by a curator once for every place that
-- holds it (curation_state, ADR-0025 decision 2). When it was made is a date as precisely as its
-- source states it (the made_* block, the shape of a period's end in 05-time.sql): the Mona Lisa
-- 1503, a work of the 16th century as 1550 'century', the Lion man about 38,000 BC; no year, a work
-- nobody dates. Where a find was dug up is its own place of discovery (P189): the Rosetta Stone at
-- Fort Julien. metadata holds the picture's credit and nothing else (ADR-0225 decision 7). Writer:
-- services/sync/museum/treasureWriter.ts, the works runs' upsert; a curator's correction and the
-- publish of a held field through controllers/experience/workWriter.ts, under the place's lock.
-- Readers: controllers/experience/experienceTreasureController.ts (a place's works), the review queue
-- and the finds of a site.
CREATE TABLE IF NOT EXISTS treasures (
    id serial CONSTRAINT treasures_pkey PRIMARY KEY,
    -- the work's Wikidata item: 'Q12418'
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
    -- The English Wikipedia article as the last works run read it (#1608): an article, none
    -- (wikipedia_read_at set and no address), or not yet asked (wikipedia_read_at NULL).
    wikipedia_url varchar(1000),
    wikipedia_read_at timestamptz,
    created_at timestamptz DEFAULT now(),
    updated_at timestamptz DEFAULT now(),
    CONSTRAINT treasures_made_ok CHECK (approx_date_ok(made_year, made_month, made_day, made_span::text, made_circa)
        -- EARLIEST_MADE_YEAR of @tyr/shared/lifetime: the Lomekwi stone tools, 3.3 million years old.
        AND (made_year IS NULL OR made_year >= -3300000)),
    CONSTRAINT treasures_found_at_label CHECK (found_at_item IS NULL OR found_at_label IS NOT NULL),
    CONSTRAINT treasures_found_at_label_has_item CHECK (found_at_label IS NULL OR found_at_item IS NOT NULL),
    CONSTRAINT treasures_metadata_is_credit CHECK (
        metadata IS NULL OR (jsonb_typeof(metadata) = 'object' AND metadata - 'imageCredit' = '{}'::jsonb))
);
CREATE INDEX IF NOT EXISTS idx_treasures_type ON treasures (treasure_type);
CREATE INDEX IF NOT EXISTS idx_treasures_sitelinks ON treasures (sitelinks_count DESC);
CREATE INDEX IF NOT EXISTS idx_treasures_iconic ON treasures (is_iconic) WHERE is_iconic;
-- The finds of a site, asked per site row by a region's list for its "finds on view" count (#907).
CREATE INDEX IF NOT EXISTS idx_treasures_found_at ON treasures (found_at_item) WHERE found_at_item IS NOT NULL;

-- A work at a place (ADR-0025): passed as being here (curation_state), refused by a curator while
-- unread (refused_at, ADR-0053), and marked once no run places it here any more (missing_since,
-- ADR-0044), never deleted, since a traveller's record points at it. here_today is whether the work
-- is here today by the link's periods; with no period the work is here, which is every link's state
-- until its periods are built (#2622). Writer: services/sync/museum/treasureWriter.ts, the run's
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
-- held in the Cornaro chapel), with that kind's source. A work shelved at one museum and stated at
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
        CONSTRAINT experience_treasure_placements_evidence_check CHECK (evidence IN ('statement', 'venue_side', 'shelf', 'hand_over')),
    handed_by_source_id integer
        CONSTRAINT experience_treasure_placements_handed_by_source_id_fkey REFERENCES experience_sources(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT experience_treasure_placements_pkey PRIMARY KEY (link_id, membership_id),
    CONSTRAINT experience_treasure_placements_hand_over CHECK ((evidence = 'hand_over') = (handed_by_source_id IS NOT NULL))
);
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
  AFTER UPDATE OF missing_since, curation_state, experience_id, treasure_id ON experience_treasures
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  WHEN ((OLD.missing_since IS NULL) IS DISTINCT FROM (NEW.missing_since IS NULL)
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

-- The keys of other areas' tables into these, added here since those tables are created first: a
-- traveller's seen work (user_viewed_treasures), a trip's link (user_visit_trips.at_link_id, which
-- nothing writes yet) and a curator's answer to a held field of a work (experience_held_decisions).
-- Dropped and added again on every load, so a database whose works tables were dropped and created
-- again holds them.
ALTER TABLE user_viewed_treasures DROP CONSTRAINT IF EXISTS user_viewed_treasures_treasure_id_fkey;
ALTER TABLE user_viewed_treasures ADD CONSTRAINT user_viewed_treasures_treasure_id_fkey
    FOREIGN KEY (treasure_id) REFERENCES treasures(id) ON DELETE CASCADE;
ALTER TABLE user_visit_trips DROP CONSTRAINT IF EXISTS user_visit_trips_at_link_id_fkey;
ALTER TABLE user_visit_trips ADD CONSTRAINT user_visit_trips_at_link_id_fkey
    FOREIGN KEY (at_link_id) REFERENCES experience_treasures(id);
ALTER TABLE experience_held_decisions DROP CONSTRAINT IF EXISTS experience_held_decisions_treasure_id_fkey;
ALTER TABLE experience_held_decisions ADD CONSTRAINT experience_held_decisions_treasure_id_fkey
    FOREIGN KEY (treasure_id) REFERENCES treasures(id) ON DELETE CASCADE;
