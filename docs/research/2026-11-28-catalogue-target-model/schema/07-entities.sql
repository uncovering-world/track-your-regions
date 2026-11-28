-- =============================================================================================
-- 7. Entities: a place, a work, their identifiers, the moves of an identifier, and each source's record.
-- =============================================================================================

-- A place: anything the catalogue offers (today experiences): a building, a site, a line, a festival, a dish. Its
-- own columns are its identity and whether it was folded into another (the move writer). Every other column is a
-- cache of its shown claims, written by settle() only, for the readers that list, map and search many places.
CREATE TABLE IF NOT EXISTS places (
    id                  int GENERATED ALWAYS AS IDENTITY CONSTRAINT places_pkey PRIMARY KEY,
    merged_into_id      int CONSTRAINT places_merged_into_id_fkey REFERENCES places,
    created_at          timestamptz NOT NULL DEFAULT now(),
    -- the cache (settle). A value is the shown claim's valid today (London Bridge stands at Lake Havasu).
    name                text,
    other_names         text[] NOT NULL DEFAULT '{}',          -- the Hippodrome is found as Sultanahmet Square too
    search_text         text,                                  -- name and other names, folded, for the trigram search
    description         text,
    description_source  smallint CONSTRAINT places_description_source_fkey REFERENCES sources,  -- whose text, for its credit (ADR-0149)
    description_adapted boolean NOT NULL DEFAULT false,        -- a curator's edit of UNESCO's text, credited as an adaptation
    subtitle            text,
    picture_url         text,                                  -- the picture and its credit come from one version (ADR-0043)
    picture_credit      jsonb,
    wikipedia_url       text,
    location            geometry(Point, 4326),                 -- the pin: NULL exactly when the shape is none (a whole shown by its parts, a class, an event)
    located_at          timestamptz,                           -- when the cached point last moved: the pairing pass reads it
    outline             geometry(MultiPolygon, 4326),
    line                geometry(MultiLineString, 4326),
    extent_source       smallint CONSTRAINT places_extent_source_fkey REFERENCES sources,  -- the outline's source: an OSM outline credits OSM (ADR-0059)
    line_source         smallint CONSTRAINT places_line_source_fkey REFERENCES sources,    -- the line's own owner beside the outline's
    -- ADR-0218 d5, d11: the box a reader frames the place by, [west, south, east, north] (west > east across the
    -- antimeridian, geometry_focus(), as a region's focus_bbox): its own outline or line, else a whole's leaves
    -- (Seville's cathedral, Alcázar and Archivo de Indias found from search); NULL for a point. shape_min_zoom: the
    -- zoom from which the outline or line reads on screen (bbox_min_zoom()). Written with the pin
    focus_bbox          double precision[] CONSTRAINT places_focus_bbox_check CHECK (focus_bbox IS NULL OR array_length(focus_bbox, 1) = 4),
    shape_min_zoom      smallint,
    is_class            boolean NOT NULL DEFAULT false,        -- a class object, stated, never inferred (#2248)
    has_parts           boolean NOT NULL DEFAULT false,
    -- ADR-0218 d1: what the place is on the ground, stated (a source's or a curator's shape) or derived by
    -- default_shape(); a serial object ('none') has no pin and is shown by its parts, an extended object keeps its
    -- own (Museum Island, the Canal du Midi). The shape follows the geometry present (d4): a pin for every shape
    -- but none, so a stated point with no coordinate is none (places_shape_has_its_pin)
    shape               varchar(5) CONSTRAINT places_shape_check CHECK (shape IN ('point', 'area', 'line', 'none')),
    -- a serial object (ADR-0218 d13: the one test, which the registry and placement read): parts and no shape of its
    -- own. The Canal du Midi with its locks is a line, no serial object; a class object has no parts
    is_serial           boolean GENERATED ALWAYS AS (has_parts AND coalesce(shape = 'none', false)) STORED,
    stood_days          int4multirange NOT NULL DEFAULT '{(,)}',
    closed_days         int4multirange NOT NULL DEFAULT '{}',  -- its closures in every kind: "closed until 2027"
    -- what placement read last time: the shown ground versions and their days. Settle re-places a place only when
    -- it differs, or when a view's derivation cut a brick under it (derive_view)
    ground_key          text,
    -- the curator's queue reads an arrival's proposed name and point before anything is accepted; no visitor
    -- reader reads them
    proposed_name       text,
    proposed_location   geometry(Point, 4326),
    CONSTRAINT places_not_own_survivor CHECK (merged_into_id IS DISTINCT FROM id),
    CONSTRAINT places_picture_with_credit CHECK ((picture_url IS NULL) = (picture_credit IS NULL)),
    CONSTRAINT places_shape_has_its_pin CHECK (shape IS NULL OR (shape = 'none') = (location IS NULL))
);
CREATE INDEX IF NOT EXISTS places_location ON places USING gist (location);
CREATE INDEX IF NOT EXISTS places_proposed_location ON places USING gist (proposed_location) WHERE proposed_location IS NOT NULL;
CREATE INDEX IF NOT EXISTS places_outline ON places USING gist (outline) WHERE outline IS NOT NULL;
CREATE INDEX IF NOT EXISTS places_line ON places USING gist (line) WHERE line IS NOT NULL;
CREATE INDEX IF NOT EXISTS places_search ON places USING gin (search_text gin_trgm_ops);
CREATE INDEX IF NOT EXISTS places_merged_into ON places (merged_into_id) WHERE merged_into_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS places_located_at ON places (located_at);
CREATE INDEX IF NOT EXISTS places_unnamed ON places (id) WHERE name IS NULL AND merged_into_id IS NULL;   -- the queue's 'unnamed'

-- A work: a trackable item inside a venue (today treasures; ADR-0040 already says works). Where it is held is a
-- held_at claim with periods; the cache is settle's.
CREATE TABLE IF NOT EXISTS works (
    id             int GENERATED ALWAYS AS IDENTITY CONSTRAINT works_pkey PRIMARY KEY,
    merged_into_id int CONSTRAINT works_merged_into_id_fkey REFERENCES works,
    created_at     timestamptz NOT NULL DEFAULT now(),
    name           text,
    picture_url    text,
    picture_credit jsonb,
    makers         text[] NOT NULL DEFAULT '{}',
    is_iconic      boolean NOT NULL DEFAULT false,
    -- a set of copies: its card shows no count. A copy is a copy_of with no role; a version the artist made
    -- again is a work of its own, no copy (role 'version', #1733, #2138: Matisse's Dance II)
    has_copies     boolean NOT NULL DEFAULT false,
    -- the kinds a curator answered the work is of (kind_answer, #1753): each venue holding it today is a member
    -- of each, through the work (memberships.admitted_through_work), wherever it moves
    kind_answers   smallint[] NOT NULL DEFAULT '{}',
    CONSTRAINT works_not_own_survivor CHECK (merged_into_id IS DISTINCT FROM id),
    CONSTRAINT works_picture_with_credit CHECK ((picture_url IS NULL) = (picture_credit IS NULL))
);
CREATE INDEX IF NOT EXISTS works_merged_into ON works (merged_into_id) WHERE merged_into_id IS NOT NULL;

-- An outside id and what it names. role 'identifies': the id is the thing (whc 292bis is Cologne Cathedral);
-- 'refers': the thing holds an item it is not (a serial site keeps its article's item); 'removed':
-- a curator said the place or the work does not carry it (the Great Wave's impression does not carry the design's
-- item), and the row keeps that word so no run writes the id back. One identifying row per id and subject type, so
-- the Pergamon Altar's item identifies one place and one work, and Baalbek's item may identify
-- Archaeology's Baalbek while the World Heritage whole refers to it; one row per id and subject, whatever its
-- role, so a merge that brings an id to a place already holding it keeps one row, the one a record hangs on (the
-- Khajuraho temples' item, on the site that referred to it).
-- A curator's word on an id (ADR-0143 d5) is its role with decided_by, decided_at and the note: it moves with the id
-- in a merge, and stands over the registry's rule. That rule (ADR-0203 d1, d2, narrowed by ADR-0218 d13): a serial
-- object (parts, shape none) holds its Wikidata items as referring, so a run's lookup never follows one to it, and any
-- other place identifies by them; settle() turns the role wherever no curator spoke, a record hanging on the id or not
-- (ADR-0218 d14: the temples' record stays on the site, which refers to their item again).
-- A component list line is keyed by its own line id (whc_line '985ter-001#2'); its reference is a claim, so one
-- reference may name two standing places (Maloti-Drakensberg). Writer: the record writer (a run's
-- resolver, which never writes a role over a curator's word), the move writer, the identifier card (the word) and
-- settle() (a whole's items).
CREATE TABLE IF NOT EXISTS identifiers (
    id       int GENERATED ALWAYS AS IDENTITY CONSTRAINT identifiers_pkey PRIMARY KEY,
    scheme   varchar(12) NOT NULL,
    value    varchar(120) NOT NULL,
    role     varchar(10) NOT NULL DEFAULT 'identifies' CONSTRAINT identifiers_role_check CHECK (role IN ('identifies', 'refers', 'removed')),
    place_id int CONSTRAINT identifiers_place_id_fkey REFERENCES places,
    work_id  int CONSTRAINT identifiers_work_id_fkey REFERENCES works,
    -- the curator's word (answered_by_a_curator() holds decided_by to a curator's when the word is written)
    decided_by int CONSTRAINT identifiers_decided_by_fkey REFERENCES users ON DELETE SET NULL,
    decided_at timestamptz,
    note       text,
    CONSTRAINT identifiers_one_subject CHECK (num_nonnulls(place_id, work_id) = 1),
    CONSTRAINT identifiers_removed_by_a_word CHECK (role <> 'removed' OR decided_at IS NOT NULL),
    CONSTRAINT identifiers_note_with_a_word CHECK (note IS NULL OR decided_at IS NOT NULL),
    CONSTRAINT identifiers_value_fits_scheme CHECK (CASE scheme
        WHEN 'whc'        THEN value ~ '^[0-9]{1,4}(bis|ter|quater|quinquies|sexies)?$'
        -- a component's list line: its reference, the component_ref field's pattern (today's
        -- SOURCE_ID_SHAPES['whc-component']: 823-001B, 540-003a 1, a bare 775, 1142-01bis), then the line's ordinal
        -- BEGIN GENERATED by scripts/db-fields.mjs from @tyr/shared/fields (component references): do not edit here
        WHEN 'whc_line'   THEN value ~ '^[0-9]+[a-z]*(-[0-9]+[A-Za-z]*( [0-9]+)?)?#[1-9][0-9]*$'
        -- END GENERATED
        WHEN 'wikidata'   THEN value ~ '^Q[1-9][0-9]*$'
        WHEN 'osm'        THEN value ~ '^(node|way|relation)/[1-9][0-9]*$'
        WHEN 'wikivoyage' THEN value ~ '^[a-z]{2,3}:.+$'
        WHEN 'tyr'        THEN value ~ '^[1-9][0-9]*$'
        -- a canon release's special place: 'place/siachen', 'place/olivenza'
        WHEN 'canon'      THEN value ~ '^place/[a-z0-9-]+$'
        ELSE false END),
    CONSTRAINT identifiers_id_scheme_role_place_id_key UNIQUE (id, scheme, role, place_id),
    CONSTRAINT identifiers_id_scheme_role_work_id_key UNIQUE (id, scheme, role, work_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS identifiers_identifies_place ON identifiers (scheme, value) WHERE role = 'identifies' AND place_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS identifiers_identifies_work ON identifiers (scheme, value) WHERE role = 'identifies' AND work_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS identifiers_once_per_place ON identifiers (scheme, value, place_id) WHERE place_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS identifiers_once_per_work ON identifiers (scheme, value, work_id) WHERE work_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS identifiers_place ON identifiers (place_id);
CREATE INDEX IF NOT EXISTS identifiers_work ON identifiers (work_id) WHERE work_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS identifiers_value ON identifiers (scheme, value);

-- One run of one source (today experience_sync_logs; the changeset it wrote is now its claim versions).
CREATE TABLE IF NOT EXISTS runs (
    id                       int GENERATED ALWAYS AS IDENTITY CONSTRAINT runs_pkey PRIMARY KEY,
    source_id                smallint NOT NULL CONSTRAINT runs_source_id_fkey REFERENCES sources,
    pass_run_id              int CONSTRAINT runs_pass_run_id_fkey REFERENCES runs ON DELETE SET NULL,
    -- moves only as @tyr/shared/runStatuses lists: running -> success / partial / failed / cancelled, and success ->
    -- partial (guard_run_status_move)
    -- BEGIN GENERATED by scripts/db-fields.mjs from @tyr/shared/runStatuses (runs): do not edit here
    status                   varchar(12) NOT NULL DEFAULT 'running'
                             CONSTRAINT runs_status_check CHECK (status IN ('running', 'success', 'partial', 'failed', 'cancelled')),
    -- END GENERATED
    -- 'preview' writes its versions in a transaction it rolls back after reading them (settle_now()), so no preview
    -- row reaches the catalogue; its report is this row. 'no-cache' asks Wikidata again past the workbench's query
    -- cache (workbench.wikidata_query_cache and the lifetimes of workbench.wikidata_cache_policy, kept outside the
    -- model as they are, each keyed on sources (id))
    mode                     varchar(10) NOT NULL DEFAULT 'live' CONSTRAINT runs_mode_check CHECK (mode IN ('live', 'preview', 'no-cache')),
    code_version             varchar(40),
    triggered_by             int CONSTRAINT runs_triggered_by_fkey REFERENCES users ON DELETE SET NULL,
    started_at               timestamptz NOT NULL DEFAULT now(),
    completed_at             timestamptz,
    phase                    varchar(20) CONSTRAINT runs_phase_check CHECK (phase IN ('fetching', 'processing', 'assigning')),
    status_message           text,
    progress_done            int CONSTRAINT runs_progress_done_check CHECK (progress_done >= 0),
    progress_total           int CONSTRAINT runs_progress_total_check CHECK (progress_total >= 0),
    progress_at              timestamptz,
    total_fetched            int NOT NULL DEFAULT 0,
    total_errors             int NOT NULL DEFAULT 0,
    quota_remaining          int CONSTRAINT runs_quota_remaining_check CHECK (quota_remaining >= 0),
    detection_skipped_reason text,                 -- "saw 81% of the previous rows" (ADR-0020 d3)
    -- The run history's other notes. Why the run took no work away from a museum (works coverage under the floor,
    -- ADR-0044: the run is partial); why its admission sweep refused nothing its rule would have (ADR-0024); the dump
    -- date of each copy it read, the one home of what a version's run read ({"wikidata-entities": "2026-10-26",
    -- "enwiki": "2026-11-01"}, #2415), while an OpenStreetMap fact names its own door and instant, since one run may
    -- read the layer and ask Overpass (claim_versions.evidence); a World Heritage run's account of its components'
    -- items (#1269). The last two are printed only
    withdrawal_skipped_reason      text,
    admission_sweep_skipped_reason text,
    copies_read              jsonb,
    component_items          jsonb,
    error_details            jsonb,                -- printed only
    CONSTRAINT runs_closed_has_end CHECK (status = 'running' OR completed_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS runs_source ON runs (source_id, started_at DESC);
-- A run's status move the lifecycle does not allow is refused (#794): a run closes from running and never runs again,
-- and a restart marks a run it stopped while placing partial (closeStoppedPlacements); an import goes running ->
-- matching -> reviewing, or to failed from either of the first two (RUN_STATUS_MOVES of @tyr/shared/runStatuses).
-- BEGIN GENERATED by scripts/db-fields.mjs from @tyr/shared/runStatuses (moves): do not edit here
CREATE OR REPLACE FUNCTION guard_run_status_move() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF (TG_TABLE_NAME::text, OLD.status::text, NEW.status::text) NOT IN (
        ('runs', 'running', 'success'), ('runs', 'running', 'partial'), ('runs', 'running', 'failed'), ('runs', 'running', 'cancelled'),
        ('runs', 'success', 'partial'), ('import_runs', 'running', 'matching'), ('import_runs', 'matching', 'reviewing'), ('import_runs', 'running', 'failed'),
        ('import_runs', 'matching', 'failed')) THEN
        RAISE EXCEPTION 'status may not move from % to % on %', OLD.status, NEW.status, TG_TABLE_NAME
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;
-- END GENERATED

DROP TRIGGER IF EXISTS guard_run_status_move ON import_runs;
CREATE TRIGGER guard_run_status_move
    BEFORE UPDATE OF status ON import_runs
    FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
    EXECUTE FUNCTION guard_run_status_move();

DROP TRIGGER IF EXISTS guard_run_status_move ON runs;
CREATE TRIGGER guard_run_status_move
  BEFORE UPDATE OF status ON runs
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION guard_run_status_move();

-- A run's pools and the bars it measured on each (ADR-0175 d1, d5; today experience_sync_pools / _bars): a kind's line
-- is the bar of its last real, closed run that read the pool. The review card shows a membership's figures beside the
-- kind's medians (#2179): its editions, readers and guide editions beside the medians of the run's pool here, and its
-- score beside the median of membership_fame.fame over the kind's admitted memberships, the population the fame step
-- scores after the run, read when shown. Writer (ADR-0069): the run's admission step (services/sync/admissionStep.ts)
-- at the run's close, and nothing else; a run with no readership year names the run whose readers it kept (ADR-0175 d6).
CREATE TABLE IF NOT EXISTS run_pools (
    run_id        int NOT NULL CONSTRAINT run_pools_run_id_fkey REFERENCES runs ON DELETE CASCADE,
    tier          varchar(12) NOT NULL CONSTRAINT run_pools_tier_check CHECK (tier IN ('world', 'surroundings')),
    pool_size     int NOT NULL CONSTRAINT run_pools_pool_size_check CHECK (pool_size >= 0),
    readers_from  date,
    readers_until date,
    readers_kept_from_run_id int CONSTRAINT run_pools_readers_kept_from_run_id_fkey REFERENCES runs ON DELETE SET NULL,
    CONSTRAINT run_pools_pkey PRIMARY KEY (run_id, tier),
    CONSTRAINT run_pools_readers_window CHECK ((readers_from IS NULL) = (readers_until IS NULL)
        AND (readers_from IS NULL OR (extract(day FROM readers_from) = 1 AND extract(day FROM readers_until) = 1
                                      AND readers_until >= readers_from)))
);
CREATE TABLE IF NOT EXISTS run_bars (
    run_id    int NOT NULL,
    tier      varchar(12) NOT NULL,
    signal    varchar(16) NOT NULL CONSTRAINT run_bars_signal_check CHECK (signal IN ('editions', 'readers', 'guided_readers', 'guide_editions')),
    statistic varchar(8)  NOT NULL CONSTRAINT run_bars_statistic_check CHECK (statistic IN ('enter', 'stay', 'median')),
    value     real NOT NULL CONSTRAINT run_bars_value_check CHECK (value >= 0),
    -- the readers a guided place enters by is a bar only, and guide editions a figure only, its median
    CONSTRAINT run_bars_statistic_of_signal CHECK (CASE signal WHEN 'guided_readers' THEN statistic <> 'median'
                                                               WHEN 'guide_editions' THEN statistic = 'median' ELSE true END),
    CONSTRAINT run_bars_pkey PRIMARY KEY (run_id, tier, signal, statistic),
    CONSTRAINT run_bars_pool_fkey FOREIGN KEY (run_id, tier) REFERENCES run_pools (run_id, tier) ON DELETE CASCADE
);

-- One source's record of one place or work (today source_records), keyed by one identifier. Its status is the
-- arrival gate (fail closed): a gated source's record arrives 'proposed' and a writer cannot name it accepted;
-- only a curator's answer moves it, once and never back (records_gate).
-- Everything the source says is a claim. Writer: the record writer (runs; the missing detection sets missing_since
-- and the run that lists the record again clears it); the answer dispatch writes status and decided_*, and clears
-- missing_since on a missing question's answer 'listed' (a false alarm, ADR-0216 d3: the next run that still leaves
-- it out sets it again, and asks anew).
CREATE TABLE IF NOT EXISTS records (
    id                int GENERATED ALWAYS AS IDENTITY CONSTRAINT records_pkey PRIMARY KEY,
    source_id         smallint NOT NULL,
    scheme            varchar(12) NOT NULL,
    identifier_id     int NOT NULL,
    -- the id's role, a copy the key below holds: a record arrives on an identifying id (records_gate) and stays on it
    -- whatever role settle turns it to (ADR-0218 d14: Places of worship's record of the Khajuraho temples, on the site
    -- that refers to their item), never on a removed one (an id a source's record is keyed by is moved, not removed)
    identifier_role   varchar(10) NOT NULL DEFAULT 'identifies' CONSTRAINT records_identifier_role_check CHECK (identifier_role IN ('identifies', 'refers')),
    place_id          int,
    work_id           int,
    status            varchar(10) NOT NULL CONSTRAINT records_status_check CHECK (status IN ('proposed', 'accepted', 'refused')),
    decided_by        int CONSTRAINT records_decided_by_fkey REFERENCES users ON DELETE SET NULL,
    decided_at        timestamptz,
    first_seen_run_id int CONSTRAINT records_first_seen_run_id_fkey REFERENCES runs,
    last_seen_run_id  int CONSTRAINT records_last_seen_run_id_fkey REFERENCES runs,
    missing_since     timestamptz,                 -- the source stopped listing it (ADR-0022): transaction time
    created_at        timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT records_source_id_identifier_id_key UNIQUE (source_id, identifier_id),
    CONSTRAINT records_id_place_id_key UNIQUE (id, place_id),
    CONSTRAINT records_id_work_id_key UNIQUE (id, work_id),
    CONSTRAINT records_id_source_id_key UNIQUE (id, source_id),
    CONSTRAINT records_source_scheme_fkey FOREIGN KEY (source_id, scheme) REFERENCES sources (id, id_scheme),
    CONSTRAINT records_identifier_place_fkey FOREIGN KEY (identifier_id, scheme, identifier_role, place_id)
        REFERENCES identifiers (id, scheme, role, place_id) ON UPDATE CASCADE DEFERRABLE INITIALLY IMMEDIATE,
    CONSTRAINT records_identifier_work_fkey FOREIGN KEY (identifier_id, scheme, identifier_role, work_id)
        REFERENCES identifiers (id, scheme, role, work_id) ON UPDATE CASCADE DEFERRABLE INITIALLY IMMEDIATE,
    CONSTRAINT records_one_subject CHECK (num_nonnulls(place_id, work_id) = 1),
    CONSTRAINT records_decided_pair CHECK ((decided_by IS NULL OR decided_at IS NOT NULL) AND (status <> 'refused' OR decided_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS records_place ON records (place_id);
CREATE INDEX IF NOT EXISTS records_work ON records (work_id) WHERE work_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS records_identifier ON records (identifier_id, scheme, place_id);
CREATE INDEX IF NOT EXISTS records_identifier_work ON records (identifier_id, scheme, work_id) WHERE work_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS records_arrivals ON records (created_at) WHERE status = 'proposed';
CREATE INDEX IF NOT EXISTS records_source_seen ON records (source_id, last_seen_run_id);

-- A region as a value a claim may hold (a curator's placement, a hidden_in, an event held in a region),
-- a traveller's tick on a region and a curator's scope (one way to refer to a region): a view's region or
-- a canon region, one key each. A claim, a tick and a scope name the key, never the region.
--   A canon key names the region alone, and each release reads it through key_canon(): where the release holds the
--   region, there, whatever ground it gained or lost (ADR-0219 d6: thieboudienne stays in Senegal); where it does not,
--   carried from the nearest release that does (beshbarmak placed in Kazakhstan). It is never re-pointed.
--   A view key follows its region through the editor's changes (repoint_region_keys(), ADR-0219 d6, d7): a merge or a
--   flatten onto a successor holding the same bricks lands it there, folded into the successor's key
--   (land_region_key()); any other change moves its ticks and scopes as ADR-0219 d6 says and leaves its statements on
--   it, marked with the change (region_change_id), which the queue asks of a curator, offering the regions the change
--   produced (region_gone_offers()). A re-import of the view lands the key on the new region the same way, and every
--   claim and tick follows. A key the curators' history names (curation_log.region_key_id, the region open
--   when acting) outlives every change: folded into its successor's, or left naming nothing, it stays emptied, with its
--   label and the change, so the act still names its region ("Zealand", merged into Denmark, ADR-0040 d7). Deleting a
--   world view nulls only region_id (it never fails) and the
--   claim is asked again, its value untouched; a key a tick or a scope still names refuses it (region_keys_held:
--   the delete's one refusal), so the world-view writer moves the ticks first (move_view_ticks()). A traveller
--   view's region is its owner's: only the owner ticks it or holds a scope on it, no statement names it, and its keys
--   go with the view (world_view_delete_clears_derived()).
-- Writer: the placement writer, the visit writer (a tick, a scope), move_view_ticks() and region_view_key() create a
-- key; the world-view import (land_region_key()) and repoint_region_keys() re-point, mark and delete it.
CREATE TABLE IF NOT EXISTS region_keys (
    id               int GENERATED ALWAYS AS IDENTITY CONSTRAINT region_keys_pkey PRIMARY KEY,
    -- a view's region (ADR-0225 d34: a curator's placement on it lists the record in that view only)
    region_id        int CONSTRAINT region_keys_region_id_fkey REFERENCES regions ON DELETE SET NULL,
    world_view_id    int CONSTRAINT region_keys_world_view_id_fkey REFERENCES world_views ON DELETE SET NULL,
    -- or a canon region, whatever release first named it: Ukraine ticked under 2022 and again under 2024 is one tick
    canon_region_id  int CONSTRAINT region_keys_canon_region_id_fkey REFERENCES canon_regions,
    label            text NOT NULL,                 -- the region's name when the key was made: "Malmö shore", "Senegal"
    -- the editor's change that left the key's statements to be asked (a split, a deletion, a closing, a merge onto other
    -- ground: "Tuscany was divided in three"): the queue's region_gone offers what it produced while that stands; on a
    -- key emptied for the history alone, the change that folded or emptied it (its successor is the change's)
    region_change_id int CONSTRAINT region_keys_region_change_id_fkey REFERENCES region_changes ON DELETE SET NULL,
    mapped_at        timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT region_keys_one_space CHECK (canon_region_id IS NULL OR (region_id IS NULL AND world_view_id IS NULL AND region_change_id IS NULL)),
    -- one key per view region (one tick per region): checked at commit, so a merge folds the merged region's key
    -- into the successor's within its transaction (land_region_key())
    CONSTRAINT region_keys_one_per_region UNIQUE (region_id) DEFERRABLE INITIALLY DEFERRED
);
CREATE UNIQUE INDEX IF NOT EXISTS region_keys_one_per_canon_region ON region_keys (canon_region_id) WHERE canon_region_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS region_keys_change ON region_keys (region_change_id) WHERE region_change_id IS NOT NULL;


