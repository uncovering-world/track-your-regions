-- =============================================================================================
-- 6. The catalogue's registers: kinds, sources, the kinds each source may speak of, and the fields a claim may
--    state. The fields are declared once in @tyr/shared and emitted here by scripts/db-fields.mjs, which also emits the
--    value CHECK of claim_versions (§ 8); db:fields:check regenerates both and diffs them, as db:types:check does
--    for the row types, so the registry has no twin (ADR-0065). Kinds, sources and source_kinds are the schema's
--    reference rows (§ 18). Written by the schema only, but where a table or a column names another writer.
-- =============================================================================================

-- What a traveller browses by. crowd_limit and crowd_radius_m are the crowding rule of the maintainer's 2026-11-01
-- ruling: a place of a type with crowd_limit better-known places of its type within crowd_radius_m is kept out
-- of lists, maps and counts, and stays in the catalogue.
CREATE TABLE IF NOT EXISTS kinds (
    id                smallint CONSTRAINT kinds_pkey PRIMARY KEY,
    name              varchar(60) NOT NULL CONSTRAINT kinds_name_key UNIQUE,
    -- the slug of the kind in the coverage register and in @tyr/shared/placeTypes ('places-of-worship')
    slug              varchar(40) NOT NULL CONSTRAINT kinds_slug_key UNIQUE,
    -- World Heritage: leaving the list is "no longer listed" and keeps the place (the list is kept outside)
    list_kept_outside boolean NOT NULL DEFAULT false,
    -- its sources declare its types on their records, so a first type and a type moved within its words pass the gate
    -- (ADR-0135 d1, ADR-0193 d4: the five kinds of the landmark pass); Places of worship and Archaeology declare none
    types_pass        boolean NOT NULL DEFAULT false,
    crowd_limit       smallint CONSTRAINT kinds_crowd_limit_check CHECK (crowd_limit > 0),
    crowd_radius_m    integer CONSTRAINT kinds_crowd_radius_m_check CHECK (crowd_radius_m > 0),
    -- types the crowding never thins (Archaeology's museums, ADR-0179)
    crowd_exempt_types text[] NOT NULL DEFAULT '{}',
    -- what a tick on a place of the kind says: a festival is attended, a dish tasted, a route walked
    verb              varchar(10) NOT NULL DEFAULT 'visited'
                      CONSTRAINT kinds_verb_check CHECK (verb IN ('visited', 'attended', 'tasted', 'walked', 'seen')),
    -- whether a tick on a place of the kind paints the region of its ground (ADR-0224 d6: a dish tasted at home paints
    -- nothing)
    tick_paints       boolean NOT NULL DEFAULT true,
    -- what a place of the kind shows is held captive (a zoo, an aquarium): a sighting such a place answers is a
    -- captive one, counted beside the tick and never a lesser tick (ADR-0219 d2; place_captive())
    captive           boolean NOT NULL DEFAULT false,
    -- a kind decided and not yet built: planning it is a schema change that adds its row,
    -- not live, with the curators' source_kinds line, and names it on its register line (coverage_kinds.kind_id), since
    -- code and the register know a kind by its id; building it sets live. A curator's answer "this belongs to Caves" is
    -- the curators' admission of the place in it, which files the place under it and counts as the kind's demand, and
    -- nothing offers it until the kind goes live. A curator's answer on a work ("Lucy belongs to Archaeology",
    -- works.kind_answers) files each venue holding the work under the kind the same way, through the work
    live              boolean NOT NULL DEFAULT true,
    display_priority  smallint NOT NULL DEFAULT 100,   -- the order a place's kinds are listed in on its card
    CONSTRAINT kinds_crowding_pair CHECK ((crowd_limit IS NULL) = (crowd_radius_m IS NULL))
);

-- How a kind is filled. The curators are a source (id 11, scheme tyr): a curator's statement is a claim like any
-- other and wins by rank and priority. gated: its arrivals into its kind wait for a curator, and its versions of a
-- field a reader is shown arrive proposed (ADR-0025, ADR-0139).
CREATE TABLE IF NOT EXISTS sources (
    id        smallint CONSTRAINT sources_pkey PRIMARY KEY,
    name      varchar(60) NOT NULL CONSTRAINT sources_name_key UNIQUE,
    kind_id   smallint CONSTRAINT sources_kind_id_fkey REFERENCES kinds,   -- the kind it fills (ADR-0198: at most one)
    id_scheme varchar(12) NOT NULL CONSTRAINT sources_id_scheme_check
              CHECK (id_scheme IN ('whc', 'whc_line', 'wikidata', 'osm', 'wikivoyage', 'tyr', 'canon')),
    gated     boolean NOT NULL DEFAULT false,
    priority  smallint NOT NULL,                  -- lower wins among claims of one rank
    licence   varchar(40) CONSTRAINT sources_licence_check CHECK (licence IN ('CC0 1.0', 'CC BY-SA 4.0', 'CC BY 4.0', 'ODbL 1.0', 'OGL 3.0', 'own')),   -- 'CC0 1.0' (Wikidata), 'CC BY-SA 4.0' (UNESCO's dataset whc001)
    description     text,                                   -- the admin panel's line about the source
    is_active       boolean NOT NULL DEFAULT true,          -- a source switched off runs no more
    wikidata_reader varchar(6) CONSTRAINT sources_wikidata_reader_check CHECK (wikidata_reader IN ('live', 'subset')),
    new_badge_days  smallint NOT NULL DEFAULT 30 CONSTRAINT sources_new_badge_days_check CHECK (new_badge_days > 0),
    -- The fame line a Wikidata source states for itself (ADR-0052), hysteretic (ADR-0023): a row enters the world tier
    -- at enter_editions Wikipedia editions and is refused by name once it falls below stay_editions (Places of worship:
    -- 22 and 18). A kind whose finds are thinner than its places states its finds' own pair (ADR-0058 d5: Archaeology's
    -- 18 and 15, so the Warka Vase brings the National Museum of Iraq in at 20). NULL: the source keeps its line in code.
    -- Written by the admin's line control (the sync panel's PUT /sync/sources/:id/line); read by the run's admission.
    enter_editions      smallint,
    stay_editions       smallint,
    find_enter_editions smallint,
    find_stay_editions  smallint,
    -- The role a rule names the source by, stated here alone: 'run', a source its runs read; 'curator' and
    -- 'traveller', the curators' statements and the travellers' reports, each version a person's and none a run's;
    -- 'components', the list of the parts of another source's wholes (World Heritage components, of UNESCO's sites),
    -- whose arrivals wait while that source's do and are published with them, components_of naming it
    role          varchar(10) NOT NULL DEFAULT 'run'
                  CONSTRAINT sources_role_check CHECK (role IN ('run', 'curator', 'traveller', 'components')),
    components_of smallint CONSTRAINT sources_components_of_fkey REFERENCES sources,
    CONSTRAINT sources_components_of_role CHECK ((role = 'components') = (components_of IS NOT NULL)),
    CONSTRAINT sources_id_id_scheme_key UNIQUE (id, id_scheme),
    -- a count a person could have meant: a line above 1000 admits nothing, which is a typo
    CONSTRAINT sources_line_counts CHECK (enter_editions BETWEEN 1 AND 1000 AND stay_editions BETWEEN 1 AND 1000
                                          AND find_enter_editions BETWEEN 1 AND 1000 AND find_stay_editions BETWEEN 1 AND 1000),
    -- a pair is stated whole, a finds' pair only beside the places', and only by a source that reads Wikidata
    CONSTRAINT sources_line_pairs CHECK ((enter_editions IS NULL) = (stay_editions IS NULL)
                                         AND (find_enter_editions IS NULL) = (find_stay_editions IS NULL)
                                         AND (find_enter_editions IS NULL OR enter_editions IS NOT NULL)
                                         AND (enter_editions IS NULL OR id_scheme = 'wikidata')),
    -- equal is a line without hysteresis; a stay line above the enter line would refuse what the same run admitted
    CONSTRAINT sources_line_hysteresis CHECK (stay_editions <= enter_editions AND find_stay_editions <= find_enter_editions)
);

-- The kinds whose membership facts a source may state: UNESCO speaks of World Heritage only, Wikidata's
-- statements of World Heritage dates (Liverpool's delisting), the curators of every kind.
CREATE TABLE IF NOT EXISTS source_kinds (
    source_id smallint NOT NULL CONSTRAINT source_kinds_source_id_fkey REFERENCES sources,
    kind_id   smallint NOT NULL CONSTRAINT source_kinds_kind_id_fkey REFERENCES kinds,
    CONSTRAINT source_kinds_pkey PRIMARY KEY (source_id, kind_id)
);

-- The units a regional source covers (ADR-0048 d3, ADR-0145's row): a source native to its unit (a
-- national register, a city's own list), or a global source read per unit, admitted only where no native one covers
-- the unit. A unit is the source's own (ADR-0048 d3, #881): a canon region where one is it (a country: Mali), else
-- the source's own geometry of it, an area (Kyoto's list of the city's cultural properties: the city, which no canon
-- region is). A unit no row names for a kind has no regional tier, and the product says so (regional_tier_sources).
-- Written by the schema's reference rows and the admin's source registration.
CREATE TABLE IF NOT EXISTS source_units (
    id              int GENERATED BY DEFAULT AS IDENTITY CONSTRAINT source_units_pkey PRIMARY KEY,
    source_id       smallint NOT NULL CONSTRAINT source_units_source_id_fkey REFERENCES sources,
    canon_region_id int CONSTRAINT source_units_canon_region_id_fkey REFERENCES canon_regions,
    own_geometry_id int CONSTRAINT source_units_own_geometry_id_fkey REFERENCES own_geometries,
    native          boolean NOT NULL,                -- the unit's own source, not a global one read per unit
    since           date,                            -- first read for the unit
    CONSTRAINT source_units_one_unit CHECK (num_nonnulls(canon_region_id, own_geometry_id) = 1),
    CONSTRAINT source_units_region_key UNIQUE (source_id, canon_region_id),
    CONSTRAINT source_units_geometry_key UNIQUE (source_id, own_geometry_id)
);
CREATE INDEX IF NOT EXISTS source_units_unit ON source_units (canon_region_id);

-- The sources of a kind's regional tier in one unit, a canon region or a source's own geometry: its native sources
-- where it has one, else the global sources read for it; none where no row names the unit, which the product shows as
-- "Mali has no regional tier yet" (ADR-0145).
CREATE OR REPLACE FUNCTION regional_tier_sources(kind smallint, canon_unit int DEFAULT NULL, own_unit int DEFAULT NULL)
RETURNS SETOF smallint
LANGUAGE sql STABLE AS $$
  WITH c AS (SELECT su.source_id, su.native FROM source_units su JOIN sources so ON so.id = su.source_id
              WHERE so.kind_id = kind AND (su.canon_region_id = canon_unit OR su.own_geometry_id = own_unit))
  SELECT c.source_id FROM c WHERE c.native OR NOT EXISTS (SELECT 1 FROM c n WHERE n.native) ORDER BY c.source_id
$$;

-- The field registry (@tyr/shared/fields). datatype names the value column a version fills ('concept': an item, or a
-- map's node where it has none); scope says whose fact
-- it is: a place's, a work's, either's ('any'), a place's in one kind ('membership', ADR-0153), a place's in every
-- kind or in one ('place_or_kind': a closure or a season, of the place or of one of its kinds: the Pergamon Museum
-- closed until 2027), or either's in every kind or in one ('any_or_kind': stood, Christ the Saviour's destruction in
-- every kind, Frick Madison's closing for good in Art Museums only, the Mona Lisa's 1503 a work's own; ADR-0217 d2).
-- many: several values shown at once; combine says whose: 'union' shows
-- each value any source states (aliases, websites, the wholes a place is part of), 'replace' the best
-- source's set (criteria, countries). Otherwise one value per day: the best-ranked version on each day.
-- timed: a version may carry a period. shown: a reader sees it, so a gated source's new value waits for a curator
-- (ADR-0139). asked: a new value waits for a curator whatever the source (a named use, ADR-0217 d2).
-- curator_only: no source but the curators states it (a crowding pin, ADR-0180): a curation control. Every other field
-- is one some source could propose (ADR-0218 d12), and a curator may state any field by hand.
-- traveller_reports: a traveller's report proposes it (whether anything is there at a part).
CREATE TABLE IF NOT EXISTS fields (
    name         varchar(40) CONSTRAINT fields_pkey PRIMARY KEY,
    -- BEGIN GENERATED by scripts/db-fields.mjs from @tyr/shared/fields (datatypes): do not edit here
    datatype     varchar(10) NOT NULL CONSTRAINT fields_datatype_check CHECK (datatype IN
                 ('text', 'code', 'number', 'place', 'work', 'item', 'geometry', 'picture', 'url', 'country', 'region', 'concept', 'none')),
    -- END GENERATED
    -- 'work_in_kind': a work's in one kind (a curator's kind answer on the work, #1753)
    scope        varchar(13) NOT NULL CONSTRAINT fields_scope_check CHECK (scope IN ('place', 'work', 'any', 'membership', 'place_or_kind', 'any_or_kind', 'work_in_kind')),
    many         boolean NOT NULL,
    combine      varchar(7) CONSTRAINT fields_combine_check CHECK (combine IN ('union', 'replace')),
    timed        boolean NOT NULL,
    shown        boolean NOT NULL,
    asked        boolean NOT NULL DEFAULT false,
    curator_only boolean NOT NULL DEFAULT false,
    -- a traveller may report it, always as a proposal (the Travellers' reports source, 15)
    traveller_reports boolean NOT NULL DEFAULT false,
    -- the role is part of the value: a classification's property, so one item under two properties is two values
    -- (Baroque as P149, a style, and as P135, a movement: shown_claims ranks each apart)
    role_is_key  boolean NOT NULL DEFAULT false,
    CONSTRAINT fields_combine_when_many CHECK (many = (combine IS NOT NULL)),
    CONSTRAINT fields_name_datatype_scope_many_timed_key UNIQUE (name, datatype, scope, many, timed)
);

