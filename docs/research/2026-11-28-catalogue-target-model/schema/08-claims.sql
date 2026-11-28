-- =============================================================================================
-- 8. Claims: every fact a source states, as a statement with versions beneath it (Wikibase's model: a statement
--    keeps its GUID and rank while its value is edited). A claim is the stable statement (record, kind, field,
--    statement key); its rank and a curator's ranking belong to it and survive a restatement (Liverpool's
--    accepted end date). A version is one value the source gave, with its period and status. The gate is the
--    status: a gated source's new value of a shown field arrives 'proposed' (claim_versions_gate), and only an
--    accepted, current version of an accepted record is eligible (eligible_versions), so an unaccepted version is
--    off every reader by the view every reader reads, whatever a writer remembers.
-- =============================================================================================

-- Whether a statement's scope fits its subject (its kind, its place or its work): a statement is written only where
-- it fits (claims_guard), and one a hand-over leaves on a subject it cannot be of is moot (claims.moot).
CREATE OR REPLACE FUNCTION claim_scope_fits(sc text, kind smallint, place int, work int) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE sc
    WHEN 'membership'    THEN kind IS NOT NULL AND place IS NOT NULL
    WHEN 'place_or_kind' THEN place IS NOT NULL
    WHEN 'any_or_kind'   THEN kind IS NULL OR place IS NOT NULL
    WHEN 'place'         THEN kind IS NULL AND place IS NOT NULL
    WHEN 'work'          THEN kind IS NULL AND work IS NOT NULL
    WHEN 'work_in_kind'  THEN kind IS NOT NULL AND work IS NOT NULL
    ELSE kind IS NULL END $$;

-- The statement. Writer: the claim writer (a run's step; a curator's edit through the curators' record of the
-- place, scheme tyr). rank, ranked_by and ranked_at are the curator's (the answer dispatch, the card). The copies
-- of the record and the registry are filled by claims_fill and held by the composite keys.
CREATE TABLE IF NOT EXISTS claims (
    id            int GENERATED ALWAYS AS IDENTITY CONSTRAINT claims_pkey PRIMARY KEY,
    record_id     int NOT NULL,
    source_id     smallint NOT NULL,
    place_id      int,
    work_id       int,
    -- a kind its source speaks of (claims_source_kind_fkey), so one source_kinds holds to kinds
    kind_id       smallint,
    kind_key      smallint GENERATED ALWAYS AS (coalesce(kind_id, 0)) STORED,
    field         varchar(40) NOT NULL,
    datatype      varchar(10) NOT NULL,
    scope         varchar(13) NOT NULL,
    many          boolean NOT NULL,
    timed         boolean NOT NULL,
    -- tells two statements of one field apart. A many-valued field's statement is keyed by what tells its values
    -- apart: Wikidata's statement GUID, a criterion's code. A single-valued field's is keyed by its slot,
    -- never by a GUID: '' when the field is untimed, the ordinal of the period otherwise ('1', '2': Christ
    -- the Saviour's two standing periods), so a source that re-keys its statements restates the same slots.
    statement_key varchar(80) NOT NULL DEFAULT '',
    rank          varchar(10) NOT NULL DEFAULT 'normal' CONSTRAINT claims_rank_check CHECK (rank IN ('preferred', 'normal', 'deprecated')),
    ranked_by     int CONSTRAINT claims_ranked_by_fkey REFERENCES users ON DELETE SET NULL,
    ranked_at     timestamptz,
    created_at    timestamptz NOT NULL DEFAULT now(),
    -- a statement a hand-over left without a subject it can be of: the Perseus's membership in Public art
    -- once the Perseus is a work. Kept as history, read by nothing (eligible_versions). It is its scope against its
    -- subject, so no writer sets it and it changes only with the subject
    moot          boolean NOT NULL GENERATED ALWAYS AS (NOT claim_scope_fits(scope, kind_id, place_id, work_id)) STORED,
    CONSTRAINT claims_record_id_kind_key_field_statement_key_key UNIQUE (record_id, kind_key, field, statement_key),
    CONSTRAINT claims_version_key UNIQUE (id, record_id, kind_key, field, datatype, many, timed),
    CONSTRAINT claims_record_source_fkey FOREIGN KEY (record_id, source_id) REFERENCES records (id, source_id),
    -- deferrable for one statement's sake: a hand-over moves the claims, then the record, then the identifier,
    -- to the work, under hand_over_follow(), which defers them to its transaction's commit; every other transaction
    -- checks them at once
    CONSTRAINT claims_record_place_fkey FOREIGN KEY (record_id, place_id) REFERENCES records (id, place_id) ON UPDATE CASCADE DEFERRABLE INITIALLY IMMEDIATE,
    CONSTRAINT claims_record_work_fkey FOREIGN KEY (record_id, work_id) REFERENCES records (id, work_id) ON UPDATE CASCADE DEFERRABLE INITIALLY IMMEDIATE,
    CONSTRAINT claims_field_fkey FOREIGN KEY (field, datatype, scope, many, timed) REFERENCES fields (name, datatype, scope, many, timed),
    -- a membership fact only in a kind its source may speak of (MATCH SIMPLE: no kind, no check)
    CONSTRAINT claims_source_kind_fkey FOREIGN KEY (source_id, kind_id) REFERENCES source_kinds (source_id, kind_id),
    CONSTRAINT claims_one_subject CHECK (num_nonnulls(place_id, work_id) = 1),
    CONSTRAINT claims_one_statement_when_single CHECK (many OR timed OR statement_key = ''),
    CONSTRAINT claims_single_keyed_by_slot CHECK (many OR statement_key ~ '^([1-9][0-9]{0,2})?$'),
    CONSTRAINT claims_ranked_pair CHECK (ranked_by IS NULL OR ranked_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS claims_place ON claims (place_id) WHERE place_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS claims_work ON claims (work_id) WHERE work_id IS NOT NULL;
-- the statements of a later slot of a single field, where the queue's overlap arm starts
CREATE INDEX IF NOT EXISTS claims_later_slot ON claims (id) WHERE statement_key <> '' AND NOT many;
CREATE INDEX IF NOT EXISTS claims_shape ON claims (place_id) WHERE field = 'shape';   -- the queue's 'unpinned'
-- a place's part_of statements, probed once a tick by the work a cast standing as a place counts as seen
-- (live_visits.seen_work_id) and by the class a place is a member of (class_sightings()), never its other claims
CREATE INDEX IF NOT EXISTS claims_part_of ON claims (place_id) WHERE field = 'part_of';
CREATE INDEX IF NOT EXISTS claims_record_place ON claims (record_id, place_id);
CREATE INDEX IF NOT EXISTS claims_record_work ON claims (record_id, work_id) WHERE work_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS claims_id_place ON claims (id, place_id);
CREATE UNIQUE INDEX IF NOT EXISTS claims_id_work ON claims (id, work_id);

-- The value. A version is never edited (claim_versions_guard): a new value is a new version, which retracts the ones
-- it supersedes (claim_versions_supersede). Writer: the claim writer inserts; the answer dispatch writes status and
-- decided_*; retracted_* has one writer, claim_versions_supersede(), when a newer version or an answer's acceptance
-- supersedes it (the application holds no grant on it): a source that no longer states a value writes a drop, which
-- retracts it once accepted, at once for an ungated source.
CREATE TABLE IF NOT EXISTS claim_versions (
    id               int GENERATED ALWAYS AS IDENTITY CONSTRAINT claim_versions_pkey PRIMARY KEY,
    claim_id         int NOT NULL,
    -- copies of the statement, filled by the gate, held by the composite key, read by the exclusion below
    record_id        int NOT NULL,
    kind_key         smallint NOT NULL,
    field            varchar(40) NOT NULL,
    datatype         varchar(10) NOT NULL,
    many             boolean NOT NULL,
    timed            boolean NOT NULL,
    -- the value: the column its datatype names (claim_versions_value_fits_datatype)
    value_text       text,
    value_code       varchar(40),
    value_num        numeric,
    value_place_id   int CONSTRAINT claim_versions_value_place_id_fkey REFERENCES places,
    value_work_id    int CONSTRAINT claim_versions_value_work_id_fkey REFERENCES works,
    value_item       varchar(20),
    value_geom       geometry(Geometry, 4326),
    -- the source's own statement each end comes from, where the two differ: P571's and P576's GUIDs
    from_statement   varchar(80),
    until_statement  varchar(80),
    value_region_key int CONSTRAINT claim_versions_value_region_key_fkey REFERENCES region_keys,
    -- a concept named by a map's node, which has no item (Kerma architecture): a curator's word alone
    -- (claim_versions_node_check). A node a statement names is never deleted; it is merged, and read through the merge
    value_node_id    int CONSTRAINT claim_versions_value_node_id_fkey REFERENCES map_nodes,
    credit           jsonb,              -- a picture's credit, in the picture's own version: author, licence, file page
    -- qualifiers
    lang             varchar(16) CONSTRAINT claim_versions_lang_check CHECK (lang ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$'),
    role             text,                             -- 'visitor_centre' (an arrival point's); its bound is the generated CHECK
    -- a stop's place in its itinerary's order (#1676; Wikidata's series ordinal, P1545): the Golden Triangle's Delhi 1,
    -- Agra 2 and Jaipur 3, each on the stop's part_of statement of role member; only where fields.ts orders the role
    -- (claim_versions_ordinal_in_domain). Two stops of one number are both read, by the stop's id (itinerary_stops())
    ordinal          smallint,
    -- the months the subject is met there, a window of the year in a season's pattern (SEASON_WINDOW of @tyr/shared/fields,
    -- '~' a window that shifts): on a placement (puffins placed in Iceland, 06/08) and on a seen_here statement
    -- (Látrabjarg, 05-15/08-15~), as the registry lets them (claim_versions_months_in_domain); read by where_to_see()
    months           text,
    -- the period it held, EDTF; '..' open end said explicitly, '' an end not known (bounded by the day it was said);
    -- an unknown start is NULL. edtf_days() refuses a period that ends before it starts
    valid_from       text CONSTRAINT claim_versions_valid_from_check CHECK (edtf_ok(valid_from)),
    valid_until      text CONSTRAINT claim_versions_valid_until_check CHECK (valid_until IN ('', '..') OR edtf_ok(valid_until)),
    valid            int4range GENERATED ALWAYS AS (edtf_days(valid_from, valid_until, utc_day(asserted_at))) STORED,
    -- Wikibase's "no value": the source states that the fact does not hold (a curator's "not part of that whole"). It
    -- competes for rank like a value and shows nothing; a relation names what it denies.
    withdrawn        boolean NOT NULL DEFAULT false,
    -- the source no longer states the statement's value. Never eligible: a gated source's drop waits as a
    -- proposal, and its acceptance retracts the accepted version and the drop itself (claim_versions_guard), so the
    -- other sources' values show again. Not a "no value": stopping to say a thing is not saying it is not so.
    dropped          boolean NOT NULL DEFAULT false,
    -- why, as a code, never a sentence: a stood ending, a description's origin or a work's shelf from the field's
    -- vocabulary (the generated CHECK), else its writer's code, as an admission's rule ('below-the-line'), whose figures
    -- are the place's statements and whose bar is the run's (run_bars), so the card words them (#2446). A curator's own
    -- words are the curation log's (reason_text)
    reason           varchar(40) CONSTRAINT claim_versions_reason_check CHECK (reason ~ '^[a-z][a-z0-9]*(-[a-z0-9]+)*$'),
    -- printed only: what the run read the value from, for the history and a question's card: the source's statement
    -- and its reference ({statement, reference}: the Sursock bronze's picture and year with the Wikidata statement
    -- and the reference they come from); a many-valued statement's key and a date's ends name their statements too
    -- (claims.statement_key, from_statement, until_statement), which a reader compares, and this never is. An
    -- OpenStreetMap version's names the door that answered it and when, the layer at its replication timestamp or
    -- Overpass asked live, and the objects and tags its value was read from (OsmEvidence of @tyr/shared/fields:
    -- ADR-0134 d5, ADR-0059 d2, ADR-0212 d2), every way of the Øresund Bridge's line among them
    evidence         jsonb,
    -- the gate (claim_versions_gate)
    status           varchar(10) NOT NULL CONSTRAINT claim_versions_status_check CHECK (status IN ('proposed', 'accepted', 'refused')),
    -- the class a gated source's shown value passed the gate by, written by the gate only (claim_versions_gate lists
    -- them with their decisions: a short move of a coordinate, ADR-0140 d1; a first date; a new credit of
    -- the same picture file; a coordinate an area's own outline or a line's own line reaches, ADR-0218 d4; a
    -- first type and a type moved within its kind's words, ADR-0135 d1, ADR-0193 d4; a qualifier, ADR-0099 d1; a
    -- typographic rewrite, ADR-0139 d2), so a run's changeset names it
    passed_as        varchar(12) CONSTRAINT claim_versions_passed_as_check CHECK (passed_as IN ('short-move', 'first-date', 'new-credit', 'own-ground',
                                                                                         'type-first', 'type-within', 'qualifier', 'typography')),
    decided_by       int CONSTRAINT claim_versions_decided_by_fkey REFERENCES users ON DELETE SET NULL,
    decided_at       timestamptz,
    asserted_at      timestamptz NOT NULL DEFAULT now(),
    asserted_run_id  int CONSTRAINT claim_versions_asserted_run_id_fkey REFERENCES runs,
    asserted_by      int CONSTRAINT claim_versions_asserted_by_fkey REFERENCES users ON DELETE SET NULL,
    -- the source's version a curator's version answers (ADR-0218 d12, a curator confirms or corrects what a
    -- source proposes), the same field of the same subject; it may differ from it in any part. NULL on a curator's
    -- version is the curator's own statement: the curation log reads which from here, through its version_id
    answers_version_id int CONSTRAINT claim_versions_answers_version_id_fkey REFERENCES claim_versions,
    retracted_at     timestamptz,
    retracted_run_id int CONSTRAINT claim_versions_retracted_run_id_fkey REFERENCES runs,
    retracted_by     int CONSTRAINT claim_versions_retracted_by_fkey REFERENCES users ON DELETE SET NULL,
    CONSTRAINT claim_versions_claim_fkey FOREIGN KEY (claim_id, record_id, kind_key, field, datatype, many, timed)
        REFERENCES claims (id, record_id, kind_key, field, datatype, many, timed) ON UPDATE CASCADE,
    CONSTRAINT claim_versions_one_actor CHECK (asserted_run_id IS NULL OR asserted_by IS NULL),
    CONSTRAINT claim_versions_period_only_when_timed CHECK (timed OR (valid_from IS NULL AND valid_until IS NULL)),
    CONSTRAINT claim_versions_lang_on_text CHECK (lang IS NULL OR datatype IN ('text', 'url')),
    CONSTRAINT claim_versions_drop_is_no_statement CHECK (NOT (dropped AND withdrawn)),
    CONSTRAINT claim_versions_decided_pair CHECK ((status <> 'proposed' OR (decided_at IS NULL AND decided_by IS NULL))
        AND (status <> 'refused' OR decided_at IS NOT NULL) AND (decided_by IS NULL OR decided_at IS NOT NULL)),
    CONSTRAINT claim_versions_retracted_pair CHECK (retracted_at IS NOT NULL OR (retracted_run_id IS NULL AND retracted_by IS NULL)),
    -- the value fills exactly the column its datatype names; a "no value" fills none, except a relation's target,
    -- and a drop fills none. A country carries its item beside its code where the source names one (UNESCO's
    -- "Republic of Moldova" is MDA and Q217). A concept is an item or a node, never both.
    CONSTRAINT claim_versions_value_fits_datatype CHECK (
        -- an arrival point carries its name beside its point (ADR-0218 d7)
        num_nonnulls(CASE WHEN field = 'arrival_point' THEN NULL ELSE value_text END, value_code, value_num, value_place_id, value_work_id,
                     CASE WHEN datatype = 'country' THEN NULL ELSE value_item END, value_geom, value_region_key, value_node_id, credit)
          = CASE WHEN dropped THEN 0
                 WHEN withdrawn AND datatype NOT IN ('place', 'work', 'region', 'item', 'concept') THEN 0
                 -- a text left unnamed where the registry lets it be (claim_versions_text_named)
                 WHEN datatype = 'text' AND value_text IS NULL THEN 0
                 WHEN datatype = 'none' THEN 0 WHEN datatype = 'picture' THEN 2 ELSE 1 END
        AND (value_item IS NULL OR datatype IN ('item', 'concept', 'country'))
        AND (value_node_id IS NULL OR datatype = 'concept')
        AND (dropped OR withdrawn AND datatype NOT IN ('place', 'work', 'region', 'item', 'concept') OR CASE datatype
             WHEN 'text'     THEN value_text IS NULL OR btrim(value_text) <> ''
             WHEN 'url'      THEN value_text ~ '^https?://[^\s/]+\.[^\s]+$'
             -- a run states a file on a picture host only, never a path of ours (ADR-0043 d3: a curator's alone)
             WHEN 'picture'  THEN is_picture_url(value_text) AND (asserted_run_id IS NULL OR value_text ~ '^https://')
                                  AND is_picture_credit(credit)
             WHEN 'code'     THEN value_code IS NOT NULL
             -- a key of the registry (countries.key): 'SN', 'x-northern-cyprus'; the source's item beside it
             WHEN 'country'  THEN value_code ~ '^([A-Z]{2}|x-[a-z0-9-]+)$' AND (value_item IS NULL OR value_item ~ '^Q[1-9][0-9]*$')
             WHEN 'number'   THEN value_num IS NOT NULL
             WHEN 'place'    THEN value_place_id IS NOT NULL
             WHEN 'work'     THEN value_work_id IS NOT NULL
             WHEN 'item'     THEN value_item ~ '^Q[1-9][0-9]*$'
             WHEN 'concept'  THEN value_item ~ '^Q[1-9][0-9]*$' OR value_node_id IS NOT NULL
             WHEN 'geometry' THEN value_geom IS NOT NULL AND ST_IsValid(value_geom) AND ST_XMin(value_geom) >= -180 AND ST_XMax(value_geom) <= 180 AND ST_YMin(value_geom) >= -90 AND ST_YMax(value_geom) <= 90
             WHEN 'region'   THEN value_region_key IS NOT NULL
             WHEN 'none'     THEN true
             ELSE false END)),
    -- BEGIN GENERATED by scripts/db-fields.mjs from @tyr/shared/fields, @tyr/shared/placeTypes and @tyr/shared/commemorates: do not edit here
    -- a "no value" and a drop hold no value to bound (claim_versions_value_fits_datatype)
    CONSTRAINT claim_versions_value_in_domain CHECK (withdrawn OR dropped OR CASE field
        WHEN 'name'           THEN value_text = btrim(regexp_replace(value_text, '\s+', ' ', 'g')) AND value_text !~* '^Q[1-9][0-9]*$' AND value_text !~* '^[0-9]+[a-z]*(-([0-9]{3}[A-Za-z]*|[0-9]+[A-Za-z]+)( [0-9]+)?(#[1-9][0-9]*)?|#[1-9][0-9]*)$' AND value_text !~* '^(node|way|relation)/[1-9][0-9]*$' AND value_text !~* '<[^>]*>' AND role IS NULL
        WHEN 'description'    THEN role IS NULL AND (reason IS NULL OR reason IN ('adapted-from-unesco', 'own'))
        WHEN 'wikipedia_url'  THEN value_text ~ '^https://[a-z][a-z0-9-]*\.(m\.)?wikipedia\.org/wiki/[^\s]+$' AND role IS NULL
        WHEN 'website'        THEN value_text !~* '^https?://whc\.unesco\.org(/|$)' AND role IS NULL
        WHEN 'address'        THEN value_text = btrim(regexp_replace(value_text, '\s+', ' ', 'g')) AND role IS NULL
        WHEN 'shape'          THEN value_code IN ('point', 'area', 'line', 'none') AND role IS NULL
        WHEN 'location'       THEN GeometryType(value_geom) = 'POINT' AND role IS NULL
        WHEN 'outline'        THEN GeometryType(value_geom) IN ('POLYGON', 'MULTIPOLYGON') AND role IS NULL
        WHEN 'line'           THEN GeometryType(value_geom) IN ('LINESTRING', 'MULTILINESTRING') AND role IS NULL
        WHEN 'length_km'      THEN value_num >= 0 AND role IS NULL
        WHEN 'stop'           THEN GeometryType(value_geom) = 'POINT' AND role IS NULL
        WHEN 'arrival_point'  THEN value_text = btrim(regexp_replace(value_text, '\s+', ' ', 'g')) AND value_text !~* '^$' AND GeometryType(value_geom) = 'POINT' AND coalesce(role IN ('entrance', 'visitor_centre', 'ticket_office', 'trailhead', 'landing'), false)
        WHEN 'stood'          THEN role IS NULL AND (reason IS NULL OR reason IN ('destroyed', 'demolished', 'removed', 'collapsed', 'closed'))
        WHEN 'season'         THEN value_code ~ '^(open|held|closed):(0[1-9]|1[0-2])(-(0[1-9]|[12][0-9]|3[01]))?/(0[1-9]|1[0-2])(-(0[1-9]|[12][0-9]|3[01]))?~?$' AND role IS NULL
        WHEN 'access'         THEN value_code IN ('open', 'restricted', 'none') AND role IS NULL
        WHEN 'visible'        THEN value_code IN ('something', 'unknown', 'nothing') AND role IS NULL
        WHEN 'part_of'        THEN coalesce(role IN ('component', 'member', 'feature', 'section', 'copy', 'seen_here'), false)
        WHEN 'component_ref'  THEN value_code ~ '^[0-9]+[a-z]*(-[0-9]+[A-Za-z]*( [0-9]+)?)?$' AND role IS NULL
        WHEN 'within'         THEN (role IS NULL OR role = 'only_inside')
        WHEN 'commemorates'   THEN (role IS NULL OR (role = btrim(role) AND length(role) BETWEEN 1 AND 60)) AND (reason IS NULL OR reason IN ('commemorates', 'memorials-category', 'main-subject', 'named-after', 'statues-category', 'depicts', 'lead', 'war-narrowed-by-event', 'war-narrowed-by-lead', 'war-narrowed-to-person', 'curator'))
        WHEN 'depicts'        THEN (role IS NULL OR (role = btrim(role) AND length(role) BETWEEN 1 AND 60)) AND (reason IS NULL OR reason IN ('main-subject', 'statues-category', 'depicts', 'curator'))
        WHEN 'danger'         THEN kind_key = 1 AND role IS NULL
        WHEN 'criterion'      THEN kind_key = 1 AND value_code IN ('i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x') AND role IS NULL
        WHEN 'area_ha'        THEN kind_key = 1 AND value_num >= 0 AND role IS NULL
        WHEN 'buffer_ha'      THEN kind_key = 1 AND value_num >= 0 AND role IS NULL
        WHEN 'buffer_outline' THEN kind_key = 1 AND GeometryType(value_geom) IN ('POLYGON', 'MULTIPOLYGON') AND role IS NULL
        WHEN 'admission'      THEN value_code IN ('admitted', 'refused') AND role IS NULL
        WHEN 'type'           THEN (kind_key, value_code) IN (
            (1, 'cultural'), (1, 'natural'), (1, 'mixed'),
            (3, 'sculpture'), (3, 'religious-statue'), (3, 'equestrian-statue'), (3, 'fountain'), (3, 'street-art'), (3, 'clock'),
            (3, 'installation'), (3, 'roadside-giant'),
            (4, 'cathedral'), (4, 'church'), (4, 'chapel'), (4, 'monastery'), (4, 'mosque'), (4, 'temple'),
            (4, 'shrine'), (4, 'synagogue'), (4, 'sacred mountain'), (4, 'holy site'),
            (5, 'site'), (5, 'museum'),
            (6, 'memorial'), (6, 'arch'), (6, 'column'), (6, 'obelisk'), (6, 'monument'),
            (7, 'pagoda'), (7, 'minaret'), (7, 'clock-tower'), (7, 'bell-tower'), (7, 'mast'), (7, 'observation-tower'),
            (7, 'fortified-tower'), (7, 'tower'),
            (8, 'aqueduct'), (8, 'bridge'), (8, 'inclined-plane'), (8, 'boat-lift'), (8, 'lock-flight'), (8, 'lock'),
            (8, 'dam'), (8, 'tunnel'),
            (9, 'stairway'), (9, 'square'), (9, 'promenade'), (9, 'street'),
            (10, 'paper_claim'), (10, 'islets_for_maritime_zone'), (10, 'occupied_or_annexed'), (10, 'lease_or_base'), (10, 'no_agreed_boundary'), (10, 'line_position'),
            (10, 'own_regime'), (10, 'de_facto_state'), (10, 'resolved_recently')) AND role IS NULL
        WHEN 'tier'           THEN value_code IN ('world', 'surroundings', 'regional') AND role IS NULL
        WHEN 'crowding'       THEN value_code IN ('list', 'shadow') AND role IS NULL
        WHEN 'editions'       THEN value_num >= 0 AND value_num = trunc(value_num) AND role IS NULL
        WHEN 'readers'        THEN value_num >= 0 AND role IS NULL
        WHEN 'guide_editions' THEN value_num >= 0 AND value_num = trunc(value_num) AND role IS NULL
        WHEN 'held_at'        THEN (role IS NULL OR role = 'loan') AND (reason IS NULL OR reason IN ('wikipedia-shelf'))
        WHEN 'maker'          THEN (role IS NULL OR role IN ('creator', 'architect', 'artist', 'builder', 'designer'))
        WHEN 'copy_of'        THEN (role IS NULL OR role = 'version')
        WHEN 'list_ordinal'   THEN value_num >= 1 AND value_num = trunc(value_num) AND role IS NULL
        WHEN 'classified_as'  THEN coalesce(role ~ '^P[1-9][0-9]*$', false)
        ELSE role IS NULL END),
    -- an ordinal orders the values of a role the registry orders, never a "no value" or a drop
    CONSTRAINT claim_versions_ordinal_in_domain CHECK (ordinal IS NULL OR (NOT withdrawn AND NOT dropped AND ordinal >= 1 AND (field, role) IN (('part_of', 'member')))),
    -- months qualify the values of a role the registry lets them, a window of the year in a season's pattern (puffins in
    -- Iceland, 06/08), never a "no value" or a drop
    CONSTRAINT claim_versions_months_in_domain CHECK (months IS NULL OR (NOT withdrawn AND NOT dropped AND months ~ '^(0[1-9]|1[0-2])(-(0[1-9]|[12][0-9]|3[01]))?/(0[1-9]|1[0-2])(-(0[1-9]|[12][0-9]|3[01]))?~?$' AND ((field = 'placed_in' AND role IS NULL) OR (field = 'part_of' AND role = 'seen_here')))),
    -- a text is named, but for an end whose name and start the source does not give (an unnamed use, ADR-0217 d2)
    CONSTRAINT claim_versions_text_named CHECK (withdrawn OR dropped OR datatype <> 'text' OR value_text IS NOT NULL OR (field IN ('use') AND valid_from IS NULL AND valid_until IS NOT NULL AND valid_until <> '..')),
    -- END GENERATED
    -- a statement has at most one accepted and one proposed current version. Checked at commit: a writing statement's
    -- new versions are in before its statement trigger retracts the ones they supersede (claim_versions_supersede),
    -- and between two statements the rule always holds.
    CONSTRAINT claim_versions_one_accepted EXCLUDE USING btree (claim_id WITH =)
        WHERE (status = 'accepted' AND retracted_at IS NULL) DEFERRABLE INITIALLY DEFERRED,
    CONSTRAINT claim_versions_one_proposal EXCLUDE USING btree (claim_id WITH =)
        WHERE (status = 'proposed' AND retracted_at IS NULL) DEFERRABLE INITIALLY DEFERRED
);
-- One current accepted version per statement, and one open proposal (the gate retracts what a new version
-- supersedes before it is stored). Two current versions of one record's single-valued field that cover one day are
-- no error (Messene's two coordinates): the shown rule takes the newer on the days both cover, and the
-- queue asks a curator (its 'overlap' arm, read through this index). No run fails because of one item.
CREATE INDEX IF NOT EXISTS claim_versions_single_days ON claim_versions USING gist (record_id, kind_key, field, valid)
    WHERE NOT many AND status = 'accepted' AND retracted_at IS NULL AND NOT withdrawn AND NOT dropped;
CREATE INDEX IF NOT EXISTS claim_versions_current ON claim_versions (claim_id) WHERE retracted_at IS NULL;
-- the daily job reads the bounds that fall in the days it has not marked yet (mark_bounds_passed)
CREATE INDEX IF NOT EXISTS claim_versions_lower_day ON claim_versions (lower(valid)) WHERE status = 'accepted' AND retracted_at IS NULL AND timed;
CREATE INDEX IF NOT EXISTS claim_versions_upper_day ON claim_versions (upper(valid)) WHERE status = 'accepted' AND retracted_at IS NULL AND timed;
CREATE INDEX IF NOT EXISTS claim_versions_claim ON claim_versions (claim_id, id);
CREATE INDEX IF NOT EXISTS claim_versions_proposed ON claim_versions (asserted_at) WHERE status = 'proposed' AND retracted_at IS NULL;
CREATE INDEX IF NOT EXISTS claim_versions_value_place ON claim_versions (value_place_id) WHERE value_place_id IS NOT NULL;
-- the down-walk of settle (a whole's parts, current): one probe per place, whatever the statistics say
CREATE INDEX IF NOT EXISTS claim_versions_part_of ON claim_versions (value_place_id) WHERE field = 'part_of' AND retracted_at IS NULL;
CREATE INDEX IF NOT EXISTS claim_versions_value_work ON claim_versions (value_work_id) WHERE value_work_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS claim_versions_value_region_key ON claim_versions (value_region_key) WHERE value_region_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS claim_versions_value_node ON claim_versions (value_node_id) WHERE value_node_id IS NOT NULL;
-- the subjects an answer of a map's mapping moves (mark_map_values()): those carrying its (property, item)
CREATE INDEX IF NOT EXISTS claim_versions_classified ON claim_versions (value_item, role) WHERE field = 'classified_as';
CREATE INDEX IF NOT EXISTS claim_versions_asserted_run ON claim_versions (asserted_run_id) WHERE asserted_run_id IS NOT NULL;
-- a run's changeset reads what it wrote and what it retracted
CREATE INDEX IF NOT EXISTS claim_versions_retracted_run ON claim_versions (retracted_run_id) WHERE retracted_run_id IS NOT NULL;
-- the points of one source a coordinate is compared with (record_coordinate_approximate's 'shared')
CREATE INDEX IF NOT EXISTS claim_versions_location_geom ON claim_versions USING gist (value_geom) WHERE field = 'location' AND retracted_at IS NULL;

-- a statement naming a map's node is a curator's, of a node with no item, under a property its map reads; after
-- claim_versions_gate, which fills the version's field and role (BEFORE triggers fire in name order)
DROP TRIGGER IF EXISTS claim_versions_node_check ON claim_versions;
CREATE TRIGGER claim_versions_node_check
  BEFORE INSERT ON claim_versions
  FOR EACH ROW WHEN (NEW.value_node_id IS NOT NULL)
  EXECUTE FUNCTION claim_versions_node_check();
