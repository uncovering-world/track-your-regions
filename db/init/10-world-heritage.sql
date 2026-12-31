-- World Heritage (#2648, ADR-0227): what UNESCO's list says of a site, held on the site's World
-- Heritage membership (its record in source_records). Two tables: the inscription's criteria and
-- area, and the stays on the List of World Heritage in Danger. The first also holds the areas of a
-- serial site's components (#2811), each on the component's record in the site. The
-- periods the membership is on the List are its listings, which every membership holds
-- (record_listings, 05-time.sql). The UNESCO run fills them and a curator answers them, both
-- through db/heritageWriter.ts under the place's lock (ADR-0069). And the curator's questions
-- about a component, asked of its record of World Heritage components (a part's in its site, or a
-- site's of its own list line): which Wikidata item it is, and where a line the list placed only
-- roughly really stands, with Jev's judgements of both (five tables, created
-- empty and filled by the runs). The last table keeps what Jev read of when each part of an extended
-- site joined.

-- What UNESCO's list says of an inscription: one row per World Heritage membership, and one per
-- component's record in its site that a source gives an area (#2811). A row says the record has an
-- inscribed figure, never that its place is a World Heritage site: a reader picks the record first,
-- a site's by its kind (kind_id), a component's by its whole (whole_id). Writer:
-- db/heritageWriter.ts, for the UNESCO run (services/sync/unescoSyncService.ts, and
-- services/sync/componentAreas.ts for the components) and for a curator's publish of a held change.
-- Readers: db/inscription.ts (placement's reach, the review card, and whether a site's areas add
-- up), and outline_over_its_property() (08-ground.sql), which tells a site's outline from its buffer
-- zone and reads the site's own row alone.
CREATE TABLE IF NOT EXISTS record_heritage_inscriptions (
    record_id integer CONSTRAINT record_heritage_inscriptions_pkey PRIMARY KEY
        CONSTRAINT record_heritage_inscriptions_record_id_fkey REFERENCES source_records(id) ON DELETE CASCADE,
    -- The criteria the site is inscribed under, a set in the List's order (@tyr/shared/heritage
    -- criteriaSet): Cologne Cathedral {'(i)','(ii)','(iv)'}. NULL where the source gives none:
    -- UNESCO's dataset gives Auschwitz Birkenau, inscribed under (vi) alone, no criterion.
    criteria varchar(6)[]
        CONSTRAINT record_heritage_inscriptions_criteria_check CHECK (criteria IS NULL OR (cardinality(criteria) > 0
            AND criteria <@ ARRAY['(i)', '(ii)', '(iii)', '(iv)', '(v)', '(vi)', '(vii)', '(viii)', '(ix)', '(x)']::varchar[])),
    -- The inscribed area in hectares, the property's on a site's row and the component's on a
    -- component's (Fort Henry of the Rideau Canal), the core zone and never its buffer zone: Seville
    -- 12, Liverpool 136 (its buffer zone of 750.5 is not it), to the four places the dataset gives,
    -- so the Rietveld Schroder House stays 0.0075 (75 square metres). NULL where none is given: the
    -- dataset's 0.0 for the Struve Geodetic Arc, and for 84 other sites, is no area, and is read as none.
    area_ha numeric(16,4) CONSTRAINT record_heritage_inscriptions_area_ha_check CHECK (area_ha > 0)
);
-- A component's buffer zone in hectares (the Roman Theatre of Orange 116, beside its 9.41 inscribed),
-- NULL where none is given and on every site's own row, whose dataset gives none.
ALTER TABLE record_heritage_inscriptions ADD COLUMN IF NOT EXISTS buffer_ha numeric(16,4)
    CONSTRAINT record_heritage_inscriptions_buffer_ha_check CHECK (buffer_ha > 0);
-- Where a component's areas come from: the Wikidata item they were read from, whose editors copied
-- them from UNESCO's pages (Orange's theatre, Q958961). NULL on a site's own row, whose area is the
-- List's, or, on a delisted site, its item's (services/sync/delistedSites.ts).
ALTER TABLE record_heritage_inscriptions ADD COLUMN IF NOT EXISTS areas_item varchar(20)
    CONSTRAINT record_heritage_inscriptions_areas_item_check CHECK (areas_item ~ '^Q[1-9][0-9]*$');

-- When the property stood on the List of World Heritage in Danger: a period per stay, in the period
-- block place_periods uses. Cologne Cathedral 2004 -> 2006; Liverpool 2012 -> 21 July 2021 (its
-- delisting); the Bamiyan Valley 2003 -> open. Writer: db/heritageWriter.ts, for the UNESCO run (the
-- dataset's open stay and the stays Wikidata dates) and for a curator. Reader: db/inscription.ts
-- (the badge and its year).
CREATE TABLE IF NOT EXISTS record_danger_periods (
    record_id integer NOT NULL CONSTRAINT record_danger_periods_record_id_fkey REFERENCES source_records(id) ON DELETE CASCADE,
    ordinal smallint NOT NULL CONSTRAINT record_danger_periods_ordinal_check CHECK (ordinal > 0),
    from_year integer, from_month smallint, from_day smallint,
    from_span varchar(10) CONSTRAINT record_danger_periods_from_span_check CHECK (from_span IN ('decade', 'century', 'millennium')),
    from_circa boolean NOT NULL DEFAULT false,
    from_property varchar(12) CONSTRAINT record_danger_periods_from_property_check CHECK (from_property ~ '^P[1-9][0-9]*$'),
    from_statement text CONSTRAINT record_danger_periods_from_statement_check CHECK (source_id_fits_scheme('wikidata-statement', from_statement)),
    ended boolean NOT NULL DEFAULT false,
    until_year integer, until_month smallint, until_day smallint,
    until_span varchar(10) CONSTRAINT record_danger_periods_until_span_check CHECK (until_span IN ('decade', 'century', 'millennium')),
    until_circa boolean NOT NULL DEFAULT false,
    until_property varchar(12) CONSTRAINT record_danger_periods_until_property_check CHECK (until_property ~ '^P[1-9][0-9]*$'),
    until_statement text CONSTRAINT record_danger_periods_until_statement_check CHECK (source_id_fits_scheme('wikidata-statement', until_statement)),
    from_first integer GENERATED ALWAYS AS (public.date_first(from_year, from_month, from_day, from_span)) STORED,
    until_last integer GENERATED ALWAYS AS (public.date_last(until_year, until_month, until_day, until_span)) STORED,
    -- Who said it: UNESCO (1) for the run's stays, Curators (11) for a curator's.
    source_id integer NOT NULL CONSTRAINT record_danger_periods_source_id_fkey REFERENCES experience_sources(id),
    decided_by integer CONSTRAINT record_danger_periods_decided_by_fkey REFERENCES users(id) ON DELETE SET NULL,
    decided_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT record_danger_periods_pkey PRIMARY KEY (record_id, ordinal),
    CONSTRAINT record_danger_periods_period CHECK (period_ok(
        from_year, from_month, from_day, from_span, from_circa, ended,
        until_year, until_month, until_day, until_span, until_circa, from_first, until_last)),
    CONSTRAINT record_danger_periods_curator_decides CHECK (source_id <> 11 OR decided_at IS NOT NULL),
    CONSTRAINT record_danger_periods_decided_pair CHECK (decided_by IS NULL OR decided_at IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_record_danger_periods_open ON record_danger_periods (record_id) WHERE NOT ended;

-- Class (a): an inscription stands on a World Heritage membership, of source 1 in a kind whose list is
-- kept outside the catalogue, or on a component's record in its whole (World Heritage components, 10),
-- which a CHECK cannot read off another row: Cologne Cathedral's World Heritage membership holds
-- criteria (i)(ii)(iv), its Places of worship one none. A component's row holds areas alone, since
-- the criteria are the whole property's, and only a component's row holds a buffer zone and an item.
CREATE OR REPLACE FUNCTION inscription_on_heritage_record() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  of_component boolean;
BEGIN
  SELECT r.whole_id IS NOT NULL INTO of_component
    FROM source_records r LEFT JOIN experience_kinds k ON k.id = r.kind_id
   WHERE r.id = NEW.record_id
     AND ((r.source_id = 1 AND k.list_kept_outside) OR (r.source_id = 10 AND r.whole_id IS NOT NULL));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'inscription on record %: neither a World Heritage membership of source 1 nor a component''s record in its site', NEW.record_id
      USING ERRCODE = 'check_violation';
  END IF;
  IF of_component AND NEW.criteria IS NOT NULL THEN
    RAISE EXCEPTION 'inscription on component record %: the criteria are the whole property''s', NEW.record_id
      USING ERRCODE = 'check_violation';
  END IF;
  IF NOT of_component AND (NEW.buffer_ha IS NOT NULL OR NEW.areas_item IS NOT NULL) THEN
    RAISE EXCEPTION 'inscription on record %: a buffer zone and an item are a component''s', NEW.record_id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_inscription_on_heritage_record ON record_heritage_inscriptions;
CREATE TRIGGER trg_inscription_on_heritage_record
    BEFORE INSERT OR UPDATE OF record_id, criteria, buffer_ha, areas_item ON record_heritage_inscriptions
    FOR EACH ROW EXECUTE FUNCTION inscription_on_heritage_record();

-- Class (a): a stay on the Danger List stands only on a World Heritage membership of source 1, which a
-- CHECK cannot read off another row. The Committee lists a property whole, so a component's record
-- holds none: the Bamiyan Valley's stay from 2003 is the site's, never the Buddhas'.
CREATE OR REPLACE FUNCTION danger_stay_on_heritage_record() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM source_records r
                   JOIN experience_kinds k ON k.id = r.kind_id
                  WHERE r.id = NEW.record_id AND r.source_id = 1 AND k.list_kept_outside) THEN
    RAISE EXCEPTION 'danger stay on record %: not a World Heritage membership of source 1', NEW.record_id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_inscription_on_heritage_record ON record_danger_periods;
CREATE TRIGGER trg_inscription_on_heritage_record
    BEFORE INSERT OR UPDATE OF record_id ON record_danger_periods
    FOR EACH ROW EXECUTE FUNCTION danger_stay_on_heritage_record();

-- Class (a): a curator's stay on the Danger List (Curators, 11) stands only on a membership whose
-- curated_fields claim 'heritage.danger', so the next run leaves it. Deferred, so a writer claims the
-- field and writes the stays in either order.
CREATE OR REPLACE FUNCTION danger_periods_hold() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM record_danger_periods d WHERE d.record_id = NEW.record_id AND d.ordinal = NEW.ordinal) THEN
    RETURN NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM record_danger_periods d
              WHERE d.record_id = NEW.record_id AND d.ordinal = NEW.ordinal AND d.source_id = 11)
     AND NOT EXISTS (SELECT 1 FROM source_records s
                      WHERE s.id = NEW.record_id AND 'heritage.danger' = ANY(s.curated_fields)) THEN
    RAISE EXCEPTION 'a curator''s danger stay on record % needs the record''s claim on ''heritage.danger'' (curated_fields)', NEW.record_id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_danger_periods_hold ON record_danger_periods;
CREATE CONSTRAINT TRIGGER trg_danger_periods_hold
    AFTER INSERT OR UPDATE ON record_danger_periods
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION danger_periods_hold();

-- And one record's stays hold apart: Cologne's 2004 to 2006 is stay 1, a stay of 1990 to 1991 cannot be stay 3.
DROP TRIGGER IF EXISTS periods_hold_apart ON record_danger_periods;
CREATE CONSTRAINT TRIGGER periods_hold_apart
    AFTER INSERT OR UPDATE ON record_danger_periods
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION periods_hold_apart('record_id');

-- Class (b): the pairing pass's due set follows its inputs, and an inscribed area is one: the reach
-- a site's area gives decides how far its points pair (candidatePairsSql), so a new area marks the
-- site's place due, as mark_pairing_due() marks a membership's other inputs. A component's area
-- (kind_id NULL) is no input of the reach, so it marks nothing.
CREATE OR REPLACE FUNCTION inscription_area_marks_pairing() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  rec integer := CASE WHEN TG_OP = 'DELETE' THEN OLD.record_id ELSE NEW.record_id END;
BEGIN
  INSERT INTO experience_pairing_due (experience_id)
  SELECT r.experience_id FROM source_records r WHERE r.id = rec AND r.kind_id IS NOT NULL
  ON CONFLICT (experience_id) DO UPDATE SET marked_at = now();
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_inscription_area_marks_pairing ON record_heritage_inscriptions;
CREATE TRIGGER trg_inscription_area_marks_pairing
    AFTER INSERT OR DELETE ON record_heritage_inscriptions
    FOR EACH ROW EXECUTE FUNCTION inscription_area_marks_pairing();

DROP TRIGGER IF EXISTS trg_inscription_area_change_marks_pairing ON record_heritage_inscriptions;
CREATE TRIGGER trg_inscription_area_change_marks_pairing
    AFTER UPDATE OF area_ha ON record_heritage_inscriptions
    FOR EACH ROW WHEN (OLD.area_ha IS DISTINCT FROM NEW.area_ha)
    EXECUTE FUNCTION inscription_area_marks_pairing();

-- Class (b): a place's shape follows the inscribed area its default reads (ADR-0239): an outline
-- more than three times the property is no outline of the place's own, so a new area, a changed one
-- or one taken away settles the site's place again (settle_place_shapes()). Lumbini, inscribed with
-- 2 ha, stays a pin under its 761 ha outline. No shape reads a component's area, so its row
-- (kind_id NULL) settles nothing.
CREATE OR REPLACE FUNCTION place_shape_follows_inscription() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  rec integer := CASE WHEN TG_OP = 'DELETE' THEN OLD.record_id ELSE NEW.record_id END;
BEGIN
  PERFORM settle_place_shapes(ARRAY(SELECT r.experience_id FROM source_records r WHERE r.id = rec AND r.kind_id IS NOT NULL));
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_place_shape_inscription ON record_heritage_inscriptions;
CREATE TRIGGER trg_place_shape_inscription
    AFTER INSERT OR DELETE ON record_heritage_inscriptions
    FOR EACH ROW EXECUTE FUNCTION place_shape_follows_inscription();

DROP TRIGGER IF EXISTS trg_place_shape_inscription_change ON record_heritage_inscriptions;
CREATE TRIGGER trg_place_shape_inscription_change
    AFTER UPDATE OF area_ha ON record_heritage_inscriptions
    FOR EACH ROW WHEN (OLD.area_ha IS DISTINCT FROM NEW.area_ha)
    EXECUTE FUNCTION place_shape_follows_inscription();

-- A candidate Wikidata item for a component no item records (#1272): a proposal for a curator,
-- never a fact (ADR-0046), on the component's record (a part's in its site, or a site's of its own
-- list line). What the match rests on: the item says it is part of the site (part_of), it lies near
-- the component and is of a class the site's resolved components are of (near), it carries the
-- component's number under another variant of the inscription and is named like it (numbered,
-- #1394), or it is of the site's kind near the component and its label holds a place name of the
-- component's name (toponym, #1340). Kastell Pfünz, 430ter-034 of the Frontiers of the Roman
-- Empire, is offered the fort's own item at 12 m. The last basis is no search's (own_number,
-- ADR-0301): the item the component held by its own World Heritage number, which the catalogue
-- refuses as another place. Trelleborg in Denmark, 1660-004, held the ring fort of Trelleborg in
-- Sweden. Writers: services/sync/componentItemFinder.ts, the Find component items pass, which
-- proposes, and services/sync/heldItems.ts, an item held by number; a curator answers through
-- controllers/experience/componentItemAnswers.ts under the site's lock, accepted recording the item
-- on the record as the curator's choice and refused kept so the candidate never comes back. Reader:
-- controllers/experience/reviewQueueComponentItems.ts, the review queue's card.
CREATE TABLE IF NOT EXISTS experience_component_item_proposals (
    id serial CONSTRAINT experience_component_item_proposals_pkey PRIMARY KEY,
    record_id integer NOT NULL
        CONSTRAINT experience_component_item_proposals_record_id_fkey REFERENCES source_records(id) ON DELETE CASCADE,
    wikidata_item varchar(20) NOT NULL,
    item_label text NOT NULL,
    -- Metres from the component to the item's nearest coordinate; -1 where the item states none.
    distance_m integer NOT NULL,
    name_similarity real NOT NULL,
    -- The same name, folded, within 50 m: what the catalogue accepts by its rule (ADR-0141).
    exact boolean NOT NULL DEFAULT false,
    basis varchar(10) NOT NULL,
    proposed_at timestamptz NOT NULL DEFAULT now(),
    answer varchar(10) CONSTRAINT experience_component_item_proposals_answer_check CHECK (answer IN ('accepted', 'refused')),
    answered_by integer CONSTRAINT experience_component_item_proposals_answered_by_fkey REFERENCES users(id) ON DELETE SET NULL,
    answered_at timestamptz,
    -- The item's coordinate nearest the component, as the finder read it, which the card draws beside it.
    item_location geometry(Point, 4326),
    -- When a curator took the candidate back after confirming it (#1336): open again, and skipped by
    -- both batch confirmations until a curator confirms it by hand.
    taken_back_at timestamptz,
    -- The candidate's national register code as the card shows it ("LMI CJ-I-s-A-07208"), and
    -- whether its group differs from the one most of the site's coded candidates carry: an
    -- architecture entry offered for a Roman fort sorts below the ones that agree (#1340).
    register_code text,
    register_disagrees boolean NOT NULL DEFAULT false,
    -- The catalogue accepted the candidate by its rule rather than a curator (ADR-0141); answered_by
    -- is null then, as it is for a curator since deleted, so the figures about curators read this.
    answered_by_catalogue boolean NOT NULL DEFAULT false,
    -- What the item states of itself as the finder read it from the Wikidata subset (#1944): its
    -- description, other-language names, classes, what it is part of, designations, the place it is
    -- in and its World Heritage references (services/sync/componentItemEvidence.ts). Jev's question
    -- reads it, and its reading stands while it does; null on a proposal no pass has read it for.
    evidence jsonb,
    -- The other items Wikidata gives the component's own World Heritage reference to, as the finder
    -- read them from the subset, each {item, label} (#1944): a candidate whose component's reference
    -- another item carries too is warned about on the card and left out of every batch. An empty
    -- array where no other item carries it; null on a proposal no pass has read them for.
    reference_carriers jsonb CONSTRAINT experience_component_item_proposals_reference_carriers_check
        CHECK (jsonb_typeof(reference_carriers) = 'array'),
    CONSTRAINT experience_component_item_proposals_record_id_wikidata_item_key UNIQUE (record_id, wikidata_item)
);
ALTER TABLE experience_component_item_proposals DROP CONSTRAINT IF EXISTS experience_component_item_proposals_basis_check;
ALTER TABLE experience_component_item_proposals ADD CONSTRAINT experience_component_item_proposals_basis_check
    CHECK (basis IN ('part_of', 'near', 'numbered', 'toponym', 'own_number'));
CREATE INDEX IF NOT EXISTS idx_component_item_proposals_open
    ON experience_component_item_proposals (record_id) WHERE answer IS NULL;

-- Jev's judgement of a candidate item for a component (#1272, ADR-0087), or of the item a component
-- holds by its World Heritage number (heldQuestion in asked, ADR-0301): same, the item is the
-- component; other, another place; null, an answer the client refused. One row per question, for
-- the question as recorded in asked (everything it is built from, or for the second question about a
-- held item, ADR-0305, the first one it confirms and the names it told), and stale once any of that
-- changes or the question is worded anew; input_tokens is the question's
-- share of what its call cost, Jev being priced per input token. Shown to a curator, and applied
-- only as ADR-0264, ADR-0271 and ADR-0301 say: a sure same, or a sure other standing apart, is the
-- catalogue's answer. Writer: controllers/experience/componentItemSuggestions.ts, under the site's
-- lock. Readers: controllers/experience/componentItemSuggestionController.ts, and beside it
-- sureReadings.ts and heldItemStep.ts, and the admin panel's usage figures.
CREATE TABLE IF NOT EXISTS experience_component_item_suggestions (
    id serial CONSTRAINT experience_component_item_suggestions_pkey PRIMARY KEY,
    record_id integer NOT NULL
        CONSTRAINT experience_component_item_suggestions_record_id_fkey REFERENCES source_records(id) ON DELETE CASCADE,
    wikidata_item varchar(20) NOT NULL,
    asked jsonb NOT NULL,
    judgement varchar(10),
    confidence numeric(4, 3) NOT NULL
        CONSTRAINT experience_component_item_suggestions_confidence_check CHECK (confidence >= 0 AND confidence <= 1),
    probabilities jsonb NOT NULL,
    model varchar(40) NOT NULL,
    input_tokens integer NOT NULL DEFAULT 0,
    asked_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_experience_component_item_suggestions_candidate
    ON experience_component_item_suggestions (record_id, wikidata_item, asked_at DESC);
-- Five answers (#1944): the item is the component, another place, a part inside the component (one
-- gate of the fort), a wider place that holds it (Koeln's Roman city for its Praetorium), or the
-- facts sent do not decide it. A null judgement is an answer the client refused.
ALTER TABLE experience_component_item_suggestions DROP CONSTRAINT IF EXISTS experience_component_item_suggestions_judgement_check;
ALTER TABLE experience_component_item_suggestions ADD CONSTRAINT experience_component_item_suggestions_judgement_check
    CHECK (judgement IN ('same', 'other', 'part_of', 'contains', 'unsure'));

-- Where a component the list placed only roughly may really stand (#1853): its record's
-- reported_location_rough is set and its place still stands at the record's coordinate. The
-- coordinate of the component's own Wikidata item (item, ref the item), an OpenStreetMap object of
-- the layer carrying its World Heritage reference ref:whc (osm-ref, ref like W194252618), or one
-- within 2 km named like it (osm-name), with its distance from the place in metres and an
-- OpenStreetMap object's tags, which Jev reads (#1913). Saint Gayane church carries 1011-002, 341 m
-- from the point Echmiatsin's components share. Writer: services/sync/pointHints.ts, the Find
-- component items pass, which replaces a record's hints on each pass, so the curator's card reads
-- no workbench table (ADR-0124), and services/sync/pointNamesakes.ts, a curator's question to the
-- full OpenStreetMap. Reader: controllers/experience/reviewQueueApproximatePoints.ts.
CREATE TABLE IF NOT EXISTS experience_point_hints (
    id serial CONSTRAINT experience_point_hints_pkey PRIMARY KEY,
    record_id integer NOT NULL
        CONSTRAINT experience_point_hints_record_id_fkey REFERENCES source_records(id) ON DELETE CASCADE,
    source varchar(10) NOT NULL,
    ref text NOT NULL,
    label text,
    location geometry(Point, 4326) NOT NULL,
    metres integer NOT NULL,
    found_at timestamptz NOT NULL DEFAULT now(),
    tags jsonb
);
CREATE INDEX IF NOT EXISTS idx_experience_point_hints_record ON experience_point_hints (record_id);
-- party: the row of a State Party's own table of the site's components matched to the component
-- (services/sync/componentTables/, #3110), with the row's own page as its ref: Romania's table gives
-- Varadia - Arcidava its point 1.4 km from the list's.
ALTER TABLE experience_point_hints DROP CONSTRAINT IF EXISTS experience_point_hints_source_check;
ALTER TABLE experience_point_hints ADD CONSTRAINT experience_point_hints_source_check
    CHECK (source IN ('item', 'osm-ref', 'osm-name', 'party'));

-- A roughly placed component's namesakes as the full OpenStreetMap answered when a curator asked from
-- the card (#2243): the objects within 2 km named like it that the layer does not keep (the
-- Cemetery of Congregation, a landuse=cemetery 244 m from Echmiatsin's shared point), each with its
-- ref, label, coordinate and tags. Asked once per record and kept; it stands while the record's
-- place keeps the name and coordinate it was asked with (asked_name, asked_location). Writer:
-- services/sync/pointNamesakes.ts. Reader: services/sync/pointHints.ts, which carries its objects
-- into experience_point_hints as osm-name hints.
CREATE TABLE IF NOT EXISTS experience_point_name_asks (
    record_id integer CONSTRAINT experience_point_name_asks_pkey PRIMARY KEY
        CONSTRAINT experience_point_name_asks_record_id_fkey REFERENCES source_records(id) ON DELETE CASCADE,
    asked_name text NOT NULL,
    asked_location geometry(Point, 4326) NOT NULL,
    asked_at timestamptz NOT NULL DEFAULT now(),
    asked_by integer CONSTRAINT experience_point_name_asks_asked_by_fkey REFERENCES users(id) ON DELETE SET NULL,
    objects jsonb NOT NULL DEFAULT '[]'::jsonb
);

-- Jev's judgement of a hint of where a roughly placed component stands (#1913, ADR-0087): same,
-- the hint is where it stands; other, another place; null, an answer the client refused. One row
-- per question, for the question as recorded in asked (everything it is built from, hintAskedSql), with
-- the hint's coordinate, which the agreement with the curator's placement is measured against once
-- the hint itself is gone. Never applied. Writer: controllers/experience/pointHintSuggestions.ts,
-- under the site's lock. Reader: controllers/experience/pointHintSuggestionController.ts.
CREATE TABLE IF NOT EXISTS experience_point_hint_suggestions (
    id serial CONSTRAINT experience_point_hint_suggestions_pkey PRIMARY KEY,
    record_id integer NOT NULL
        CONSTRAINT experience_point_hint_suggestions_record_id_fkey REFERENCES source_records(id) ON DELETE CASCADE,
    source varchar(10) NOT NULL,
    ref text NOT NULL,
    asked jsonb NOT NULL,
    hint_location geometry(Point, 4326) NOT NULL,
    judgement varchar(10) CONSTRAINT experience_point_hint_suggestions_judgement_check CHECK (judgement IN ('same', 'other')),
    confidence numeric(4, 3) NOT NULL
        CONSTRAINT experience_point_hint_suggestions_confidence_check CHECK (confidence >= 0 AND confidence <= 1),
    probabilities jsonb NOT NULL,
    model varchar(40) NOT NULL,
    input_tokens integer NOT NULL DEFAULT 0,
    asked_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE experience_point_hint_suggestions DROP CONSTRAINT IF EXISTS experience_point_hint_suggestions_source_check;
ALTER TABLE experience_point_hint_suggestions ADD CONSTRAINT experience_point_hint_suggestions_source_check
    CHECK (source IN ('item', 'osm-ref', 'osm-name', 'candidate', 'party'));
CREATE INDEX IF NOT EXISTS idx_experience_point_hint_suggestions_hint
    ON experience_point_hint_suggestions (record_id, source, ref, asked_at DESC);

-- What Jev read in a World Heritage site's Wikipedia articles about when its parts joined the List
-- (#3562, ADR-0322): one row per call, which asks of up to thirty parts of one site. The answers are
-- the probabilities, not a verdict: the parts are read together, in the order of their numbers, by
-- services/sync/partYears/cuts.ts, so a change of the line asks nothing again. A row answers for what
-- it was asked with (asked_sha256: the parts, the decisions' years and the passages), so an article
-- edited elsewhere is not asked again. Writer and reader: services/sync/partYears/readingStore.ts;
-- services/jev/jevSpend.ts sums what the calls cost.
CREATE TABLE IF NOT EXISTS workbench.part_year_readings (
    id            integer GENERATED ALWAYS AS IDENTITY CONSTRAINT part_year_readings_pkey PRIMARY KEY,
    -- the site's number on the List: '320', the Works of Antoni Gaudi
    site          text NOT NULL CONSTRAINT part_year_readings_site_check CHECK (site ~ '^[1-9][0-9]*$'),
    asked_sha256  char(64) NOT NULL CONSTRAINT part_year_readings_asked_sha256_check CHECK (asked_sha256 ~ '^[0-9a-f]{64}$'),
    -- the version of the question asked (PART_YEAR_QUESTION_VERSION in services/jev/partYearQuestion.ts)
    question      smallint NOT NULL CONSTRAINT part_year_readings_question_check CHECK (question > 0),
    model         varchar(40) NOT NULL,
    -- the articles the passages are of, each {"wiki": "en", "title": "Works of Antoni Gaudí", "revid": 1391551229}
    articles      jsonb NOT NULL,
    -- one entry a part, in the order asked: {"y1984": 0.98, "y2005": 0.01, "not-said": 0.01}, or null
    -- for an answer the client refused
    answers       jsonb NOT NULL,
    input_tokens  integer NOT NULL CONSTRAINT part_year_readings_input_tokens_check CHECK (input_tokens >= 0),
    asked_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS part_year_readings_site ON workbench.part_year_readings (site, asked_at DESC);

-- A list line whose longitude the list counts from an old national meridian (#3894, ADR-0360): the
-- shelters of Aldeaquemada, given at -0.32 from Madrid and shown in the sea off Alicante. The
-- meridian's name and the longitude as the list gives it, beside reported_location, which holds the
-- run's reading from Greenwich. Both NULL on every other line. Writer:
-- services/sync/componentLineWriter.ts, from services/sync/oldMeridians.ts; reader:
-- controllers/experience/experienceLocationController.ts, for the curator's Location field.
ALTER TABLE source_records ADD COLUMN IF NOT EXISTS reported_meridian varchar(16);
ALTER TABLE source_records ADD COLUMN IF NOT EXISTS published_longitude double precision;
ALTER TABLE source_records DROP CONSTRAINT IF EXISTS source_records_old_meridian_check;
ALTER TABLE source_records ADD CONSTRAINT source_records_old_meridian_check
    CHECK ((reported_meridian IS NULL) = (published_longitude IS NULL));
COMMENT ON COLUMN source_records.reported_meridian IS 'The old national meridian the list counts this line''s longitude from (ADR-0360), such as Madrid: reported_location is then the run''s reading of it from Greenwich, and published_longitude what the list gives. NULL where the list counts from Greenwich.';
COMMENT ON COLUMN source_records.published_longitude IS 'The longitude the list gives this line, where it counts it from reported_meridian (ADR-0360).';
