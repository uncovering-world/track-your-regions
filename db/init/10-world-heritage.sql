-- World Heritage (#2648, ADR-0227): what UNESCO's list says of a site, held on the site's World
-- Heritage membership (its record in source_records) and on nothing else. Three tables: the
-- inscription's criteria and area, the stays on the List of World Heritage in Danger, and the
-- periods the membership is on the list (ADR-0217 decision 4). The UNESCO run fills them and a
-- curator answers them, both through db/heritageWriter.ts under the place's lock (ADR-0069). The
-- tables are created empty and filled by the run (docs/tech/model-transition.md rule 3).

-- What UNESCO's list says of an inscription: one row per World Heritage membership. Writer:
-- db/heritageWriter.ts, for the UNESCO run (services/sync/unescoSyncService.ts) and for a curator's
-- publish of a held change. Readers: db/inscription.ts (placement's reach, the review card).
CREATE TABLE IF NOT EXISTS record_heritage_inscriptions (
    record_id integer CONSTRAINT record_heritage_inscriptions_pkey PRIMARY KEY
        CONSTRAINT record_heritage_inscriptions_record_id_fkey REFERENCES source_records(id) ON DELETE CASCADE,
    -- The criteria the site is inscribed under, a set in the List's order (@tyr/shared/heritage
    -- criteriaSet): Cologne Cathedral {'(i)','(ii)','(iv)'}. NULL where the source gives none:
    -- UNESCO's dataset gives Auschwitz Birkenau, inscribed under (vi) alone, no criterion.
    criteria varchar(6)[]
        CONSTRAINT record_heritage_inscriptions_criteria_check CHECK (criteria IS NULL OR (cardinality(criteria) > 0
            AND criteria <@ ARRAY['(i)', '(ii)', '(iii)', '(iv)', '(v)', '(vi)', '(vii)', '(viii)', '(ix)', '(x)']::varchar[])),
    -- The inscribed property's area in hectares, the core zone and never its buffer zone: Seville
    -- 12, Liverpool 136 (its buffer zone of 750.5 is not it), to the four places the dataset gives,
    -- so the Rietveld Schroder House stays 0.0075 (75 square metres). NULL where none is given: the
    -- dataset's 0.0 for the Struve Geodetic Arc, and for 84 other sites, is no area, and is read as none.
    area_ha numeric(16,4) CONSTRAINT record_heritage_inscriptions_area_ha_check CHECK (area_ha > 0)
);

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
    from_first integer, until_last integer,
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

-- The periods a membership is on a list kept outside the catalogue (ADR-0217 decision 4), in the
-- period block place_periods uses: Liverpool's World Heritage record 2004 -> 21 July 2021, delisted.
-- A record with none is listed; one with periods is former once none is open, which
-- source_records.source_membership follows (listing_derives_membership). The start is the list's own
-- (UNESCO's year of inscription); the end is a curator's, confirmed on the former card, or the
-- statement's on a delisted site taken in from Wikidata. Writer: db/heritageWriter.ts, for the UNESCO
-- run and a curator's former and present. Reader: db/inscription.ts (the year a card says it was
-- inscribed).
CREATE TABLE IF NOT EXISTS record_listings (
    record_id integer NOT NULL CONSTRAINT record_listings_record_id_fkey REFERENCES source_records(id) ON DELETE CASCADE,
    -- Time order of the record's listings; a site listed again after a gap would hold 2.
    ordinal smallint NOT NULL CONSTRAINT record_listings_ordinal_check CHECK (ordinal > 0),
    from_year integer, from_month smallint, from_day smallint,
    from_span varchar(10) CONSTRAINT record_listings_from_span_check CHECK (from_span IN ('decade', 'century', 'millennium')),
    from_circa boolean NOT NULL DEFAULT false,
    from_property varchar(12) CONSTRAINT record_listings_from_property_check CHECK (from_property ~ '^P[1-9][0-9]*$'),
    from_statement text CONSTRAINT record_listings_from_statement_check CHECK (source_id_fits_scheme('wikidata-statement', from_statement)),
    ended boolean NOT NULL DEFAULT false,
    until_year integer, until_month smallint, until_day smallint,
    until_span varchar(10) CONSTRAINT record_listings_until_span_check CHECK (until_span IN ('decade', 'century', 'millennium')),
    until_circa boolean NOT NULL DEFAULT false,
    until_property varchar(12) CONSTRAINT record_listings_until_property_check CHECK (until_property ~ '^P[1-9][0-9]*$'),
    until_statement text CONSTRAINT record_listings_until_statement_check CHECK (source_id_fits_scheme('wikidata-statement', until_statement)),
    from_first integer, until_last integer,
    -- 'delisted': the list struck the whole site off (Dresden Elbe Valley, 2009).
    ending varchar(10) CONSTRAINT record_listings_ending_check CHECK (ending IN ('delisted', 'dropped')),
    -- UNESCO (1) for the run's row, Curators (11) for a period a curator wrote.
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
CREATE UNIQUE INDEX IF NOT EXISTS idx_record_listings_open ON record_listings (record_id) WHERE NOT ended;

-- Class (a): an inscription or a stay on the Danger List stands only on a membership of source 1 in a kind
-- whose list is kept outside the catalogue, which a CHECK cannot read off another row: Cologne
-- Cathedral's World Heritage membership holds criteria (i)(ii)(iv), its Places of worship one none.
CREATE OR REPLACE FUNCTION inscription_on_heritage_record() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM source_records r
                     JOIN experience_kinds k ON k.id = r.kind_id
                    WHERE r.id = NEW.record_id AND r.source_id = 1 AND k.list_kept_outside) THEN
        RAISE EXCEPTION '% row on record %: not a World Heritage membership of source 1', TG_TABLE_NAME, NEW.record_id
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_inscription_on_heritage_record ON record_heritage_inscriptions;
CREATE TRIGGER trg_inscription_on_heritage_record
    BEFORE INSERT OR UPDATE OF record_id ON record_heritage_inscriptions
    FOR EACH ROW EXECUTE FUNCTION inscription_on_heritage_record();

DROP TRIGGER IF EXISTS trg_inscription_on_heritage_record ON record_danger_periods;
CREATE TRIGGER trg_inscription_on_heritage_record
    BEFORE INSERT OR UPDATE OF record_id ON record_danger_periods
    FOR EACH ROW EXECUTE FUNCTION inscription_on_heritage_record();

-- Class (a): one record's stays on the Danger List hold together, which no CHECK can state across
-- rows: they do not overlap, their ordinals follow their beginnings (Cologne 2004 -> 2006 is stay 1,
-- a stay of 1990 -> 1991 cannot be stay 3), and a curator's stay (Curators, 11) stands only on a
-- membership whose curated_fields claim 'heritage.danger', so the next run leaves it. Deferred, so a
-- writer claims the field and writes the stays in either order.
CREATE OR REPLACE FUNCTION danger_periods_hold() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  clash record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM record_danger_periods d WHERE d.record_id = NEW.record_id AND d.ordinal = NEW.ordinal) THEN
    RETURN NULL;
  END IF;
  SELECT a.ordinal AS one, b.ordinal AS other INTO clash
    FROM record_danger_periods a
    JOIN record_danger_periods b ON b.record_id = a.record_id AND b.ordinal > a.ordinal
   WHERE a.record_id = NEW.record_id
     AND COALESCE(a.from_first, -2147483648)
         <= CASE WHEN NOT b.ended THEN 2147483647 ELSE COALESCE(b.until_last, b.from_first, 2147483647) END
     AND COALESCE(b.from_first, -2147483648)
         <= CASE WHEN NOT a.ended THEN 2147483647 ELSE COALESCE(a.until_last, a.from_first, 2147483647) END
   LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'danger stays % and % of record % overlap', clash.one, clash.other, NEW.record_id
      USING ERRCODE = 'exclusion_violation';
  END IF;
  SELECT a.ordinal AS one, b.ordinal AS other INTO clash
    FROM record_danger_periods a
    JOIN record_danger_periods b ON b.record_id = a.record_id AND b.ordinal > a.ordinal
   WHERE a.record_id = NEW.record_id AND a.from_first > b.from_first
   LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'danger stay % of record % begins after stay %: the ordinals follow time', clash.one, NEW.record_id, clash.other
      USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM record_danger_periods d
              WHERE d.record_id = NEW.record_id AND d.ordinal = NEW.ordinal AND d.source_id = 11)
     AND NOT EXISTS (SELECT 1 FROM source_records s
                      WHERE s.id = NEW.record_id AND s.curated_fields ? 'heritage.danger') THEN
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

-- Class (b): what a membership's listing periods say of it today, the value the derivation below
-- keeps and the refusal after it compares: 'present' where the record holds no listing or an open
-- one, 'former' where every listing ended (Liverpool after 21 July 2021).
CREATE OR REPLACE FUNCTION listing_says(rec integer) RETURNS varchar
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM public.record_listings l WHERE l.record_id = rec)
                  OR EXISTS (SELECT 1 FROM public.record_listings l WHERE l.record_id = rec AND NOT l.ended)
                THEN 'present' ELSE 'former' END
$$;

-- Class (b): a membership's source_membership follows its listing periods on every write of them
-- (ADR-0217 decision 4): a curator closing Liverpool's listing makes it former, a run opening a new
-- listing makes it present again. Only where the value differs.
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

-- Class (a): on a membership of a kind whose list is kept outside the catalogue, source_membership
-- is derived from its listing periods and never set: a write of another value is refused at the
-- commit, by which a writer has written the listing that says it (a run that lists a former site
-- again opens a listing in the same transaction as its upsert).
CREATE OR REPLACE FUNCTION membership_listing_is_derived() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  stored varchar;
BEGIN
  SELECT r.source_membership INTO stored
    FROM source_records r JOIN experience_kinds k ON k.id = r.kind_id
   WHERE r.id = NEW.id AND k.list_kept_outside;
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

-- Class (b): the pairing pass's due set follows its inputs, and an inscribed area is one: the reach
-- a site's area gives decides how far its points pair (candidatePairsSql), so a new area marks the
-- site's place due, as mark_pairing_due() marks a membership's other inputs.
CREATE OR REPLACE FUNCTION inscription_area_marks_pairing() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  rec integer := CASE WHEN TG_OP = 'DELETE' THEN OLD.record_id ELSE NEW.record_id END;
BEGIN
  INSERT INTO experience_pairing_due (experience_id)
  SELECT r.experience_id FROM source_records r WHERE r.id = rec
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
