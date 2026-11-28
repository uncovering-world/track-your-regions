-- =============================================================================================
-- 11. Derived state. Written by the functions that run as tyr_settle only, the one role granted a write on it (§ 17);
--    every key a place's delete would trip cascades, though a place is never deleted, only folded.
-- =============================================================================================

-- A place in a kind: one row per kind a record of the place fills or a shown admission names. The one offered
-- predicate is offered_days @> day: admitted in a live kind, not folded, named (a place no language names is offered to
-- no reader until a curator names it), standing (the place's stood_days and its stood in this
-- kind: Frick Madison closed for good as an art museum), listed (World Heritage) and still listed by a source
-- (present). present reads missing_since, which is transaction time (the day we noticed), used as the
-- valid-time end until a curator states the real date; the admission has no period of its own, so an as-of
-- read applies today's verdict to the past.
CREATE TABLE IF NOT EXISTS memberships (
    place_id     int NOT NULL CONSTRAINT memberships_place_id_fkey REFERENCES places ON DELETE CASCADE,
    kind_id      smallint NOT NULL CONSTRAINT memberships_kind_id_fkey REFERENCES kinds,
    -- waiting: every record of the kind awaits its arrival answer; refused: refused by a shown admission or every
    -- record refused; admitted otherwise (a curator's admission decides)
    state        varchar(8) NOT NULL CONSTRAINT memberships_state_check CHECK (state IN ('waiting', 'admitted', 'refused')),
    -- the reason a place its source's own rule refused is admitted (#2060): a component of a World Heritage
    -- site offered today that is seen only inside it (its within statement's role only_inside), so the place is the
    -- way to the component (the Archäologische Zone Köln, below Archaeology's line, the way to the Praetorium of
    -- Cologne); NULL where the place is admitted on its own. Carried only over a refusal below the kind's line (its
    -- reason 'below-the-line'), in a kind with type words or none: a refusal of the kind itself ('not-this-kind') stands
    admitted_through int CONSTRAINT memberships_admitted_through_fkey REFERENCES places ON DELETE CASCADE,
    -- the work whose kind answer admits the place, a venue holding it today (ADR-0084, #1753: Lucy at the
    -- National Museum of Ethiopia, in the kind a curator answered for Lucy); NULL where the place is admitted otherwise
    admitted_through_work int CONSTRAINT memberships_admitted_through_work_fkey REFERENCES works ON DELETE CASCADE,
    listed_days  int4multirange NOT NULL,
    offered_days int4multirange NOT NULL,
    type         varchar(30),
    tier         varchar(14),             -- the admission tier; the Iconic badge is a work's (#1737)
    -- its closures, its own and the place's: shown as "closed until 2027", never a reason to hide (ADR-0217 d2)
    closed_days  int4multirange NOT NULL DEFAULT '{}',
    crowding_pin varchar(6) CONSTRAINT memberships_crowding_pin_check CHECK (crowding_pin IN ('list', 'shadow')),   -- ADR-0180
    holds_works  boolean NOT NULL DEFAULT false,   -- holds a work a reader is shown: never crowded out (ADR-0173)
    holds_masterpiece boolean NOT NULL DEFAULT false,   -- holds an iconic work today: 'holds a masterpiece'
    -- kept out of lists, maps and counts by better-known places of its type close by (kinds.crowd_limit within
    -- crowd_radius_m, the maintainer's 2026-11-01 ruling): Piazza Farnese under two better-known squares
    crowded      boolean NOT NULL DEFAULT false,
    -- the count the crowding rule compares with crowd_limit (ADR-0180): the better-known places of its type within
    -- crowd_radius_m, a 'list' pin among them above it, its own pin left out, so a pinned place still shows where the
    -- rule would put it ("12 above it within 10 km"); NULL where the rule reads none (no fame, exempt, a shown work)
    better_near  int,
    CONSTRAINT memberships_pkey PRIMARY KEY (place_id, kind_id),
    CONSTRAINT memberships_offered_only_admitted CHECK (state = 'admitted' OR isempty(offered_days)),
    CONSTRAINT memberships_through_admits CHECK (num_nonnulls(admitted_through, admitted_through_work) = 0 OR state = 'admitted')
);
CREATE INDEX IF NOT EXISTS memberships_kind ON memberships (kind_id, place_id) WHERE state = 'admitted';

-- ADR-0172's fame of a place in a kind, an input the crowding reads (settle_crowding()): the mean of the percentiles of
-- the signals it has among the candidates of one kind and type worldwide (admitted, offered today, on a place with a
-- point: ADR-0172 d1), from the year's readers, whether a Wikivoyage edition uses its item (presence, ADR-0177) and its
-- Wikipedia editions; a waiting arrival is scored as the share of the candidates below it on each signal it has, so the
-- crowding can keep it out of the arrival queue. A signal no source gives is unmeasured, never zero (ADR-0055): it is
-- left out of the mean, and with none fame is NULL; a membership no candidate keeps its signals and no fame, and one
-- with no row is unscored. Written by the application's fame step (a tunable score, #2634) after a run of a crowded
-- kind: it takes the kind's crowding lock (lock_space('kind_crowding'), as settle() takes it, so a scoring and a settle
-- never interleave), reads the kind's memberships and their signals, scores them and writes the rows whose score moved,
-- in one transaction; each row written marks its place, so the crowding recounts around it at the commit.
CREATE TABLE IF NOT EXISTS membership_fame (
    place_id       int NOT NULL CONSTRAINT membership_fame_place_id_fkey REFERENCES places ON DELETE CASCADE,
    kind_id        smallint NOT NULL CONSTRAINT membership_fame_kind_id_fkey REFERENCES kinds,
    readers        real,
    guide_editions real,
    editions       real,
    fame           real CONSTRAINT membership_fame_fame_check CHECK (fame BETWEEN 0 AND 1),
    scored_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT membership_fame_pkey PRIMARY KEY (place_id, kind_id)
);

-- The World Heritage criteria a set holds, each once and in the List's order (i to x): what an inscription stores, so
-- the set is held by its own shape (world_heritage_inscriptions). It is planned by the plan cache's own choice
-- (plan_cache_mode = auto), whatever its caller forces: settle reads it for every World Heritage site it settles under
-- forced custom plans, and a forced custom plan would plan it again for each.
CREATE OR REPLACE FUNCTION criteria_set(codes text[]) RETURNS text[] LANGUAGE sql IMMUTABLE
SET plan_cache_mode = auto AS $$
  SELECT coalesce(array_agg(r.c ORDER BY r.o), '{}')
    FROM unnest(ARRAY['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x']) WITH ORDINALITY r(c, o)
   WHERE r.c = ANY (codes) $$;

-- A World Heritage site's inscription (#2127, ADR-0225 d11: a kind with facts of its own holds them in a typed table,
-- and a shared table only what means the same in every kind): one row per site, on its World Heritage membership,
-- with what the site was inscribed for and what a reader shows of it: its criteria (the M'Zab Valley's ii, iii and
-- v), its area and its buffer zone's in hectares, the buffer zone's outline where one is stated (Yakushima's, beside
-- its core), and its stays on the List of World Heritage in Danger as one period column, whose stays cannot overlap
-- (Cologne Cathedral, July 2004 to July 2006). The date the site entered the List is no column of it: it is the
-- membership's listing (listed_days). Derived at every settle of the site from its shown statements of kind 1, which
-- stay the facts' input: a source proposes, and a curator sets or corrects a fact through the gate like any field.
-- Written by settle_world_heritage() (settle_memberships()) alone. Its kind is World Heritage's by construction (a generated column, which no
-- writer names), and keys the row to the site's membership in it, so the row goes with the membership: a duplicate
-- that held UNESCO's record, folded into the site, takes its inscription with its membership. Every reader of a World
-- Heritage fact reads it: the card, the badge and its in-danger mark (places_in_danger()), the lists and the public dumps.
CREATE TABLE IF NOT EXISTS world_heritage_inscriptions (
    place_id       int NOT NULL CONSTRAINT world_heritage_inscriptions_pkey PRIMARY KEY,
    kind_id        smallint NOT NULL GENERATED ALWAYS AS (1) STORED,
    criteria       text[] NOT NULL DEFAULT '{}' CONSTRAINT world_heritage_inscriptions_criteria_check CHECK (criteria = criteria_set(criteria)),
    area_ha        numeric CONSTRAINT world_heritage_inscriptions_area_ha_check CHECK (area_ha >= 0),
    buffer_ha      numeric CONSTRAINT world_heritage_inscriptions_buffer_ha_check CHECK (buffer_ha >= 0),
    buffer_outline geometry(MultiPolygon, 4326),
    danger_days    int4multirange NOT NULL DEFAULT '{}',
    CONSTRAINT world_heritage_inscriptions_membership_fkey FOREIGN KEY (place_id, kind_id) REFERENCES memberships ON DELETE CASCADE
);

-- The places given that stood on the List of World Heritage in Danger on a day: their inscriptions' stays
-- (danger_days); a place with no inscription is never among them. The one statement of "in danger on a day", which the
-- card, the badge, a list and a trip compose with the day they read (the day shown, or when the traveller went):
-- Cologne Cathedral is in danger on a trip of 2005 and not on one of 2007, nor today. A set of the places asked, so a
-- list asks it once for its page and the planner inlines it, never once a row; a card asks it of its one place.
CREATE OR REPLACE FUNCTION places_in_danger(p_places int[], day int) RETURNS TABLE (place_id int)
LANGUAGE sql STABLE AS $$
  SELECT w.place_id FROM world_heritage_inscriptions w WHERE w.place_id = ANY (p_places) AND w.danger_days @> day
$$;

-- A part_of edge as a whole's walk reads it: the shown version, its statement and source, the part, the whole, the
-- role, and the days the relation is shown. part_edges() is the one rule of which versions are edges: settle() keeps
-- them in its work table, cuts the bad walks from them and hands whole_walk() and parts_span_m() the rest; the catalogue
-- check reads them as it gives them. A DO block, because CREATE TYPE has no IF NOT EXISTS.
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'part_edge') THEN
        CREATE TYPE part_edge AS (version_id int, claim_id int, source_id smallint, part int, whole int, role text,
                                  days int4multirange);
    END IF;
END $$;

-- A whole's leaves, at most four steps down its component, member and copy parts: N of its k of N
-- (whole_progress(), which shows none for a cast group, ADR-0206 d6), and where a whole lists (derive_view_pairs()). A
-- feature such as the dome of St Peter's makes no whole (#1214); a cast group is a whole of its casts (ADR-0225 d24),
-- so a tick reaches them and the group lists where they lie. Each with the days it counted: its standing intersected
-- with every part_of period on the way down (a component that left the list in 2010 counts before and not after). The
-- walk goes through a serial part (shape 'none': Hadrian's Wall within the Frontiers of the Roman Empire) and stops
-- at a part with a shape of its own, which counts as one (ADR-0218 d2, the Rideau Canal is one of
-- its site's six, its lock stations are not).
CREATE TABLE IF NOT EXISTS whole_leaves (
    whole_id  int NOT NULL CONSTRAINT whole_leaves_whole_id_fkey REFERENCES places ON DELETE CASCADE,
    leaf_id   int NOT NULL CONSTRAINT whole_leaves_leaf_id_fkey REFERENCES places ON DELETE CASCADE,
    depth     smallint NOT NULL CONSTRAINT whole_leaves_depth_check CHECK (depth BETWEEN 1 AND 4),
    leaf_days int4multirange NOT NULL,
    CONSTRAINT whole_leaves_pkey PRIMARY KEY (whole_id, leaf_id)
);
CREATE INDEX IF NOT EXISTS whole_leaves_leaf ON whole_leaves (leaf_id);

-- A shown part_of edge settle left out because it closes a cycle or makes a fifth step: listed for a
-- curator in the queue instead of failing the writer's transaction.
CREATE TABLE IF NOT EXISTS part_cycles (
    version_id int CONSTRAINT part_cycles_pkey PRIMARY KEY CONSTRAINT part_cycles_version_id_fkey REFERENCES claim_versions,
    claim_id   int NOT NULL CONSTRAINT part_cycles_claim_id_fkey REFERENCES claims,
    part_id    int NOT NULL CONSTRAINT part_cycles_part_id_fkey REFERENCES places ON DELETE CASCADE,
    whole_id   int NOT NULL CONSTRAINT part_cycles_whole_id_fkey REFERENCES places ON DELETE CASCADE,
    reason     varchar(6) NOT NULL CONSTRAINT part_cycles_reason_check CHECK (reason IN ('cycle', 'depth')),
    path       int[] NOT NULL,
    found_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS part_cycles_part ON part_cycles (part_id);

-- The queue's views asks (ADR-0084 d4, ADR-0109 d3): of two readings of a place's name, subtitle, picture or Wikipedia
-- article that differ, the newer version, with what a queue row shows of it. Derived by settle (settle_views_asks())
-- for the places it settles, so a read of the queue scans the open asks rather than every reading of the catalogue.
CREATE TABLE IF NOT EXISTS views_asks (
    version_id int CONSTRAINT views_asks_pkey PRIMARY KEY CONSTRAINT views_asks_version_id_fkey REFERENCES claim_versions ON DELETE CASCADE,
    place_id   int NOT NULL CONSTRAINT views_asks_place_id_fkey REFERENCES places ON DELETE CASCADE,
    claim_id   int NOT NULL,
    record_id  int NOT NULL,
    source_id  smallint NOT NULL,
    kind_id    smallint,
    field      varchar(40) NOT NULL,
    asked_at   timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS views_asks_place ON views_asks (place_id);

-- Placement (ADR-0219 d4): a place's ground is placed once, onto bricks, never per view. place_bricks: every brick its
-- own ground touches, at every level of the chain (a whole unit's brick and the cut child it lies in), each position
-- on the days it is shown (London Bridge in London until 1968, at Lake Havasu since 1971); cause point, a
-- shown position; line, its own line, share the part of the line's length the brick holds and stop whether it holds an
-- end or a stated stop (ADR-0225 d38); outline, its own outline, share the part of its area the brick holds. A region
-- holds a line or an outline where the shares of its bricks come to ground_share_min() (ADR-0207 d1: the Canal du Midi
-- in every leaf it crosses), or one of them holds a stop (the Øresund Bridge's Swedish end): never by a shoreline's
-- sliver or a corner a road clips. The release reads what it holds of them (place_canon); a view's region sums the
-- shares of the bricks it holds the same way.
CREATE TABLE IF NOT EXISTS place_bricks (
    place_id  int NOT NULL CONSTRAINT place_bricks_place_id_fkey REFERENCES places ON DELETE CASCADE,
    brick_id  bigint NOT NULL CONSTRAINT place_bricks_brick_id_fkey REFERENCES bricks,
    cause     varchar(7) NOT NULL CONSTRAINT place_bricks_cause_check CHECK (cause IN ('point', 'line', 'outline')),
    days      int4multirange NOT NULL,
    share     double precision CONSTRAINT place_bricks_share_check CHECK (share BETWEEN 0 AND 1),
    stop      boolean NOT NULL DEFAULT false,
    CONSTRAINT place_bricks_pkey PRIMARY KEY (place_id, brick_id, cause),
    CONSTRAINT place_bricks_share_fits_cause CHECK ((share IS NULL) = (cause = 'point') AND (cause = 'line' OR NOT stop))
);
CREATE INDEX IF NOT EXISTS place_bricks_brick ON place_bricks (brick_id) INCLUDE (place_id, cause, days, share, stop);

-- Where a place lies in each release that is not withdrawn: a leaf its ground lies in (point, line, outline), the
-- leaf held nearest within reach when none is touched (nearest: Gorée, a reef off a coast, a pin in a river,
-- a brick no leaf of the release holds falls through to it), and as nearest too, ground reached rather than touched:
-- the leaf within reach of a country a source names beside the one the ground holds (a joint inscription: Victoria
-- Falls's pin on the Zambian bank is Zimbabwe's as well), and past reach the nearest leaf of the country a source names
-- (Oil Rocks, 36 km out in the Caspian, in Azerbaijan's leaf on the Absheron coast); a whole where its parts' leaves
-- are (part), and the regions a statement names rather than ground (curator: a curator's placed_in, carried forward
-- through the correspondence; source: a source's placed_in, or the country a record with no ground names, placed in
-- that country's Stage 1 regions under the release's own point of view: thieboudienne in Senegal, ADR-0219 d7,
-- never where a curator placed the record: ADR-0219 d7), and the region an event is held in (held:
-- an event paints it, ADR-0219 d5). A named region may be a Stage 1 region; ground is always a leaf. A region
-- the place is shown hidden in keeps its rows here: the readers leave the place out of it and of every region under it.
-- listing (ADR-0197 d2, ADR-0207 d3): offered, ground a reader is shown puts the place here, and readers read these rows
-- only; fallback, the place shows no read ground in the release and its unread ground puts it here (an arrival waiting
-- for a curator, at its proposed point); scope, only unread ground puts it here while read ground puts it elsewhere (a
-- move waiting for a curator; Malta's Ċentrali, where only the seventh temple, still unread, lies). Curators read every
-- row; a curator's placement is offered.
-- Written by place_places() only, for settle() and derive_release().
CREATE TABLE IF NOT EXISTS place_canon (
    place_id    int NOT NULL CONSTRAINT place_canon_place_id_fkey REFERENCES places ON DELETE CASCADE,
    release_id  smallint NOT NULL CONSTRAINT place_canon_release_id_fkey REFERENCES canon_releases ON DELETE CASCADE,
    region_id   int NOT NULL CONSTRAINT place_canon_region_id_fkey REFERENCES canon_regions,
    cause       varchar(7) NOT NULL CONSTRAINT place_canon_cause_check CHECK (cause IN ('point', 'line', 'outline', 'nearest', 'part', 'curator', 'source', 'held')),
    days        int4multirange NOT NULL,
    listing     varchar(8) NOT NULL DEFAULT 'offered' CONSTRAINT place_canon_listing_check CHECK (listing IN ('offered', 'fallback', 'scope')),
    -- the row is the place's ground (its own: point, line, outline, nearest; or its parts': part), not what a statement
    -- names (curator, source, held): the one statement of which causes are ground, read by name wherever ground is
    -- preferred to a statement, and as by_ground AND cause <> 'part' where only the place's own ground counts
    by_ground   boolean GENERATED ALWAYS AS (cause IN ('point', 'line', 'outline', 'nearest', 'part')) STORED,
    CONSTRAINT place_canon_pkey PRIMARY KEY (place_id, release_id, region_id, cause),
    CONSTRAINT place_canon_curator_offered CHECK (cause <> 'curator' OR listing = 'offered')
);
CREATE INDEX IF NOT EXISTS place_canon_region ON place_canon (release_id, region_id) INCLUDE (place_id, cause, days, listing);

-- The stored pair: each place a view's region lists, on the days it lists it, and why: its ground lies
-- there (point, line, outline: a brick of it the region holds, or a leaf it lies in the region holds whole), a pin placed in the
-- nearest leaf the region holds whole (nearest), a whole's parts lie there (part: the Medici Villas in a province view
-- of Tuscany), or a statement places it there (curator, source, held: on the region, on one under it, on a canon
-- region the region holds whole, or on a region of another view whose ground the region holds; ADR-0225 d34). A
-- place shown hidden in a region, under it or above it is in no pair of it, nor of a region holding a canon region it
-- is shown hidden in where it is placed in no other. The by-region list and the tree's
-- counts read it alone, one indexed join (region_place_kinds(), view_counts()). Written by derive_view_pairs() only, which
-- derive_view() and place_places() call for the places whose pairs moved.
CREATE TABLE IF NOT EXISTS place_view_regions (
    region_id  int NOT NULL CONSTRAINT place_view_regions_region_id_fkey REFERENCES regions ON DELETE CASCADE,
    place_id   int NOT NULL CONSTRAINT place_view_regions_place_id_fkey REFERENCES places ON DELETE CASCADE,
    cause      varchar(7) NOT NULL CONSTRAINT place_view_regions_cause_check CHECK (cause IN ('point', 'line', 'outline', 'nearest', 'part', 'curator', 'source', 'held')),
    days       int4multirange NOT NULL,
    -- as place_canon.listing (ADR-0197 d2): offered, what readers read (region_place_kinds(), view_counts()); fallback or
    -- scope, a pair only an arrival's or a waiting move's unread ground makes, which curators read
    listing    varchar(8) NOT NULL DEFAULT 'offered' CONSTRAINT place_view_regions_listing_check CHECK (listing IN ('offered', 'fallback', 'scope')),
    CONSTRAINT place_view_regions_pkey PRIMARY KEY (region_id, place_id, cause),
    CONSTRAINT place_view_regions_curator_offered CHECK (cause <> 'curator' OR listing = 'offered')
);
CREATE INDEX IF NOT EXISTS place_view_regions_place ON place_view_regions (place_id);

-- What placement leaves to a curator, per release, read by the queue (§ 14) and closed by a curator's statement, never
-- by a second mechanism. ask and its reason:
--   unplaced, strait: ground no leaf holds, between two leaves nearly as near (ADR-0207: the second within
--     strait_ratio() of the first), or on one edition's overlap the release says not whose, beside both; the candidates are counted regions, so a pin between two shores of one leaf is
--     placed and asks nothing (the Bosphorus Bridge in Istanbul), and a leaf of a country a source names is preferred
--     to one of another (the Pelješac Bridge is Croatia's, never Neum's); beyond_reach: ground no leaf holds within
--     reach, listed meanwhile in the nearest leaf of a country a source names where one has leaves, since a pin 30 km
--     out at sea may be an oil platform or a wrong coordinate (Oil Rocks; Khor Rori, a degree east of its ruins):
--     offered that leaf, else the release's nearest, and distance_m how far the ground lies from it. A placed_in, a
--     curator's or a source's, closes both;
--   country, named: a source names countries the ground holds none of (a lone P17: the Aras chapel's AZ), countries
--     the ones named; border: a point-only place within near_border_m() of its record's doubt of a leaf of another
--     country under some point of view, whose sources name no country or disagree (#1054). A curator's
--     countries close a border, and a named one where the ground holds one of them; a curator's placed_in closes
--     neither, since on a place its ground places it places nothing (#2580);
--   placement, split or replaced: a curator's placed_in the release cannot carry, region_id the region it names (it
--     lost ground to regions outside it, or was replaced as an entity: Zhingyalov hats when Artsakh is replaced).
-- offered: the canon regions a curator is offered. Written by place_places() only.
CREATE TABLE IF NOT EXISTS placement_asks (
    place_id    int NOT NULL CONSTRAINT placement_asks_place_id_fkey REFERENCES places ON DELETE CASCADE,
    release_id  smallint NOT NULL CONSTRAINT placement_asks_release_id_fkey REFERENCES canon_releases ON DELETE CASCADE,
    ask         varchar(9) NOT NULL CONSTRAINT placement_asks_ask_check CHECK (ask IN ('unplaced', 'country', 'placement')),
    reason      varchar(12) NOT NULL CONSTRAINT placement_asks_reason_check
                CHECK (reason IN ('strait', 'beyond_reach', 'named', 'border', 'split', 'replaced')),
    region_id   int CONSTRAINT placement_asks_region_id_fkey REFERENCES canon_regions,
    countries   smallint[] NOT NULL DEFAULT '{}',
    offered     int[] NOT NULL DEFAULT '{}',
    distance_m  int CONSTRAINT placement_asks_distance_m_check CHECK (distance_m >= 0),
    CONSTRAINT placement_asks_pkey PRIMARY KEY (place_id, release_id, ask),
    CONSTRAINT placement_asks_reason_fits_ask CHECK (CASE ask WHEN 'unplaced' THEN reason IN ('strait', 'beyond_reach')
                                                              WHEN 'country' THEN reason IN ('named', 'border')
                                                              ELSE reason IN ('split', 'replaced') END),
    CONSTRAINT placement_asks_region_fits_ask CHECK ((region_id IS NOT NULL) = (ask = 'placement')),
    CONSTRAINT placement_asks_countries_fit_ask CHECK (ask = 'country' OR countries = '{}'),
    CONSTRAINT placement_asks_distance_fits_reason CHECK (distance_m IS NULL OR reason = 'beyond_reach')
);
CREATE INDEX IF NOT EXISTS placement_asks_release ON placement_asks (release_id, ask);

-- A place standing inside another's outline (the Alexander Column in Palace Square): one card links the two, and a
-- visit to the inner one is a visit to the outer (visited_places), but the inner one is never counted in the outer's
-- "k of N". Derived from the cached point and outline, and from shown within statements.
CREATE TABLE IF NOT EXISTS lies_within (
    inner_id int NOT NULL CONSTRAINT lies_within_inner_id_fkey REFERENCES places ON DELETE CASCADE,
    outer_id int NOT NULL CONSTRAINT lies_within_outer_id_fkey REFERENCES places ON DELETE CASCADE,
    -- mutual: two equal outlines, one row (the lower id inner), asked in the queue as one place or two;
    -- stated: a shown within statement says so, where no point may (a component); only_inside: the
    -- statement's role says the inner place is seen only inside the outer (the Praetorium of Cologne, on the
    -- Archäologische Zone's underground route), so a visit to the outer is a visit to it too
    basis    varchar(11) NOT NULL CONSTRAINT lies_within_basis_check CHECK (basis IN ('point', 'outline', 'mutual', 'stated', 'only_inside')),
    CONSTRAINT lies_within_pkey PRIMARY KEY (inner_id, outer_id),
    CONSTRAINT lies_within_two CHECK (inner_id <> outer_id)
);
CREATE INDEX IF NOT EXISTS lies_within_outer ON lies_within (outer_id);

-- Where a work is held: its shown held_at, resolved through merges, with the days (the Great Wave at eleven
-- museums; a loan on its own days). A museum's works read this.
CREATE TABLE IF NOT EXISTS work_venues (
    work_id  int NOT NULL CONSTRAINT work_venues_work_id_fkey REFERENCES works ON DELETE CASCADE,
    place_id int NOT NULL CONSTRAINT work_venues_place_id_fkey REFERENCES places ON DELETE CASCADE,
    days     int4multirange NOT NULL,
    on_loan  boolean NOT NULL DEFAULT false,
    CONSTRAINT work_venues_pkey PRIMARY KEY (work_id, place_id)
);
CREATE INDEX IF NOT EXISTS work_venues_place ON work_venues (place_id) INCLUDE (work_id, days);


-- The last day the daily job marked (mark_bounds_passed), so a day the stack was down is marked the next time.
CREATE TABLE IF NOT EXISTS bounds_watermark (
    job  varchar(20) CONSTRAINT bounds_watermark_pkey PRIMARY KEY,
    day  int NOT NULL
);

-- The dirty set. Every write to an input marks the places and works it touched; the first mark of a transaction
-- queues one deferred trigger, which settles every marked subject once, at commit. No writer calls anything. Written
-- by mark_places(), mark_works() and mark_views(), which run as tyr_settle, and drained by settle_at_commit() alone
-- (the views through its step settle_dirty_views()): the application's role reads it and writes none of it, so no
-- statement of its transaction takes back a mark (§ 17).
CREATE UNLOGGED TABLE IF NOT EXISTS dirty_places (
    txid     xid8 NOT NULL DEFAULT pg_current_xact_id(),
    place_id int NOT NULL,
    ground   boolean NOT NULL DEFAULT false,   -- placed again whatever its ground key says (a region write's drain)
    -- its travellers reached at the commit: false only where every mark of it is a proposed version's, which moves
    -- nothing a reader is shown
    reach    boolean NOT NULL DEFAULT true,
    CONSTRAINT dirty_places_pkey PRIMARY KEY (txid, place_id)
);
CREATE UNLOGGED TABLE IF NOT EXISTS dirty_works (
    txid    xid8 NOT NULL DEFAULT pg_current_xact_id(),
    work_id int NOT NULL,
    reach   boolean NOT NULL DEFAULT true,     -- as dirty_places.reach
    CONSTRAINT dirty_works_pkey PRIMARY KEY (txid, work_id)
);
CREATE UNLOGGED TABLE IF NOT EXISTS settle_due (
    txid xid8 CONSTRAINT settle_due_pkey PRIMARY KEY
);
-- The subjects a register change re-applies its rule to (a source's priority or kind, a kind's crowding or going live,
-- mark_register()): named here by the change's own transaction, which commits at once, and settled by the worker in
-- batches, each a transaction (settle_later_batch(), ADR-0122), so a curator's write in the kind waits for one batch at
-- most and the worker shows what is left and may stop between two. Kept on a crash, unlike the dirty set: what it names
-- is owed until a batch takes it.
CREATE TABLE IF NOT EXISTS settle_later (
    id       bigint GENERATED ALWAYS AS IDENTITY CONSTRAINT settle_later_pkey PRIMARY KEY,
    place_id int CONSTRAINT settle_later_place_id_fkey REFERENCES places ON DELETE CASCADE,
    work_id  int CONSTRAINT settle_later_work_id_fkey REFERENCES works ON DELETE CASCADE,
    CONSTRAINT settle_later_one CHECK (num_nonnulls(place_id, work_id) = 1)
);
CREATE INDEX IF NOT EXISTS settle_later_place ON settle_later (place_id);
CREATE INDEX IF NOT EXISTS settle_later_work ON settle_later (work_id);
-- The views a release's publish leaves to derive again whole against what readers now read (release_goes_live()):
-- named by the publishing commit, which commits at once, and derived by the worker one view a transaction
-- (derive_view_due(), ADR-0122), each view read on the release it was derived on until then. Kept on a crash, as
-- settle_later is.
CREATE TABLE IF NOT EXISTS views_due (
    world_view_id int CONSTRAINT views_due_pkey PRIMARY KEY
                      CONSTRAINT views_due_world_view_id_fkey REFERENCES world_views ON DELETE CASCADE
);
-- The views a transaction's region and member writes touched, each with the region written, or NULL for the
-- whole view (a view's derivation the worker took, mark_all()); derived at its commit by settle_at_commit()
-- (derive_view()).
CREATE UNLOGGED TABLE IF NOT EXISTS dirty_views (
    txid          xid8 NOT NULL DEFAULT pg_current_xact_id(),
    world_view_id int NOT NULL,
    region_id     int,
    CONSTRAINT dirty_views_one UNIQUE NULLS NOT DISTINCT (txid, world_view_id, region_id)
);


