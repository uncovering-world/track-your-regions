-- A place's address (ADR-0312, #3462, #1193): one line as a person says it, with no town, no country
-- and no date, "Galernaya Street 53". Each record keeps the addresses its readers found for it, and the
-- place shows one of them, derived here beside the five fields of db/init/17-shown-values.sql.

-- The address each source gives of a place, one row per record and origin: '94 Piccadilly' for the plaque
-- that says Lord Palmerston lived there. A house museum's record may hold two, the map's and Wikidata's
-- (#1193), and each reader writes and deletes its own alone. It moves with its record on a merge.
-- Writer: db/recordAddressWriter.ts. Reader: settle_shown_addresses() below.
CREATE TABLE IF NOT EXISTS record_addresses (
    record_id  integer NOT NULL REFERENCES source_records(id) ON DELETE CASCADE,
    -- as it is written there, and in English where the source has that: 'ელენე ახვლედიანის ქუჩა 39',
    -- 'Elene Akhvlediani Street 39'
    text       text NOT NULL CONSTRAINT record_addresses_text_check CHECK (text <> ''),
    text_en    text CONSTRAINT record_addresses_text_en_check CHECK (text_en <> ''),
    -- who says it, and the object or item it was read from, which its credit names (ADR-0059):
    -- 'way/76628542', 'Q123'
    origin     text NOT NULL CONSTRAINT record_addresses_origin_check CHECK (origin IN ('wikidata', 'osm')),
    read_from  varchar(40) NOT NULL CONSTRAINT record_addresses_read_from_check
        CHECK (source_id_fits_scheme(CASE origin WHEN 'osm' THEN 'osm-object' ELSE 'wikidata' END, read_from)),
    -- the day the source was current to when it first said this
    read_at    date NOT NULL,
    CONSTRAINT record_addresses_pkey PRIMARY KEY (record_id, origin)
);
COMMENT ON TABLE record_addresses IS 'The address each source gives of a place, one row per record and origin (ADR-0312): a line as a person says it, as it is written there and in English where the source has that, with the object or item it was read from.';

-- The address a place shows. The origin and the object are null under a curator's own ('address' in
-- curated_fields), which covers both texts, so it never stands beside a source's English one.
ALTER TABLE experiences
    ADD COLUMN IF NOT EXISTS address           text,
    ADD COLUMN IF NOT EXISTS address_en        text,
    ADD COLUMN IF NOT EXISTS address_origin    text,
    ADD COLUMN IF NOT EXISTS address_read_from varchar(40);
COMMENT ON COLUMN experiences.address IS 'The address shown of the place, as it is written there: "Галерная улица 53". Derived from record_addresses by settle_shown_addresses() unless a curator claimed it (ADR-0312).';
COMMENT ON COLUMN experiences.address_en IS 'The same address in English, where its source has that: "Elene Akhvlediani Street 39". The interface shows it first.';
COMMENT ON COLUMN experiences.address_origin IS 'Who gave the address: wikidata or osm, whose credit it then carries (ADR-0059). NULL is a curator''s own, or no address.';
COMMENT ON COLUMN experiences.address_read_from IS 'The OpenStreetMap object or the Wikidata item the address was read from.';
ALTER TABLE experiences DROP CONSTRAINT IF EXISTS experiences_address_check;
ALTER TABLE experiences ADD CONSTRAINT experiences_address_check CHECK (address <> '' AND address_en <> '');
ALTER TABLE experiences DROP CONSTRAINT IF EXISTS experiences_address_beside_text;
ALTER TABLE experiences ADD CONSTRAINT experiences_address_beside_text
    CHECK (address IS NOT NULL OR (address_en IS NULL AND address_origin IS NULL AND address_read_from IS NULL));
ALTER TABLE experiences DROP CONSTRAINT IF EXISTS experiences_address_origin_check;
ALTER TABLE experiences ADD CONSTRAINT experiences_address_origin_check
    CHECK (address_origin IN ('wikidata', 'osm') AND (address_origin IS NULL) = (address_read_from IS NULL));

-- Class (b): the address a place's records give (ADR-0312 decision 4): of the records that count towards
-- what it shows (record_counts(), db/init/17-shown-values.sql), Wikidata's before the map's, and of two
-- alike the older record's. A row of nulls where they give no address, and where the place holds records
-- and none of them in a kind, unless a counting line gives one: a part in no kind has no address of its
-- own. No row, so that the place keeps what it shows, where it holds a record in a kind and none that
-- counts, and where it holds no record whatever: a join has emptied it, and undoing the join brings its
-- records back.
CREATE OR REPLACE FUNCTION address_of_records(place integer)
RETURNS TABLE (text text, text_en text, origin text, read_from varchar)
LANGUAGE sql STABLE AS $$
  WITH records AS MATERIALIZED (
    SELECT held.rec, held.in_its_site FROM records_with(place, NULL) held
  ), given AS (
    SELECT a.text, a.text_en, a.origin, a.read_from, (rec).id AS record_id
      FROM records LEFT JOIN record_addresses a ON a.record_id = (rec).id
     WHERE record_counts(rec, in_its_site, (SELECT bool_or(coalesce(in_its_site, false) OR read_in_its_kind(rec)) FROM records))
    UNION ALL
    SELECT NULL, NULL, NULL, NULL, NULL FROM records HAVING count(*) > 0 AND count((rec).kind_id) = 0
  )
  SELECT given.text, given.text_en, given.origin, given.read_from FROM given
   ORDER BY array_position(ARRAY['wikidata', 'osm'], given.origin), given.record_id
   LIMIT 1
$$;

-- Class (b): each place of places shows the address its records give (address_of_records()), written only
-- where it differs and never over a curator's own. Locked first, in the order settle_shown_values() locks them.
CREATE OR REPLACE FUNCTION settle_shown_addresses(places integer[]) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM experiences e WHERE e.id = ANY (places)
    ORDER BY (SELECT count(*) FROM place_ancestors(ARRAY[e.id])), e.id FOR NO KEY UPDATE;
  UPDATE experiences e
     SET address = given.text, address_en = given.text_en, address_origin = given.origin,
         address_read_from = given.read_from, updated_at = now()
    FROM experiences p CROSS JOIN LATERAL address_of_records(p.id) given
   WHERE p.id = ANY (places) AND e.id = p.id AND NOT 'address' = ANY (p.curated_fields)
     AND (p.address, p.address_en, p.address_origin, p.address_read_from)
         IS DISTINCT FROM (given.text, given.text_en, given.origin, given.read_from);
END;
$$;

-- Class (b): a place's address follows a reading written, changed or taken away. The day alone moves
-- nothing, so a reading found the same again is no write of the place.
CREATE OR REPLACE FUNCTION address_follows_readings() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM settle_shown_addresses(ARRAY(
    SELECT r.experience_id FROM source_records r WHERE r.id IN (OLD.record_id, NEW.record_id)));
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_address_follows_reading_write ON record_addresses;
CREATE TRIGGER trg_address_follows_reading_write
    AFTER INSERT OR DELETE ON record_addresses
    FOR EACH ROW EXECUTE FUNCTION address_follows_readings();
DROP TRIGGER IF EXISTS trg_address_follows_reading_change ON record_addresses;
CREATE TRIGGER trg_address_follows_reading_change
    AFTER UPDATE ON record_addresses
    FOR EACH ROW
    WHEN ((OLD.record_id, OLD.text, OLD.text_en, OLD.origin, OLD.read_from)
          IS DISTINCT FROM (NEW.record_id, NEW.text, NEW.text_en, NEW.origin, NEW.read_from))
    EXECUTE FUNCTION address_follows_readings();

-- Class (b): a place's address follows its records: one gained or lost, one that starts or stops counting,
-- and one a merge or a separation moved, which settles the place it left and the place it came to. A
-- site's own record that starts or stops counting settles no part of the site, as shown_follows_records()
-- does: no part takes an address from its line (#1193 leaves World Heritage sites without one).
CREATE OR REPLACE FUNCTION address_follows_records() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM settle_shown_addresses(ARRAY[OLD.experience_id, NEW.experience_id]);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_address_follows_record_write ON source_records;
CREATE TRIGGER trg_address_follows_record_write
    AFTER INSERT OR DELETE ON source_records
    FOR EACH ROW EXECUTE FUNCTION address_follows_records();
DROP TRIGGER IF EXISTS trg_address_follows_record_change ON source_records;
CREATE TRIGGER trg_address_follows_record_change
    AFTER UPDATE ON source_records
    FOR EACH ROW
    WHEN ((OLD.experience_id, OLD.kind_id, OLD.whole_id, OLD.missing_since IS NULL, OLD.source_membership,
           OLD.admission, OLD.curation_state = 'pending')
          IS DISTINCT FROM
          (NEW.experience_id, NEW.kind_id, NEW.whole_id, NEW.missing_since IS NULL, NEW.source_membership,
           NEW.admission, NEW.curation_state = 'pending'))
    EXECUTE FUNCTION address_follows_records();

-- Class (b): an address a curator lets go is its records' again.
CREATE OR REPLACE FUNCTION address_follows_claim() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM settle_shown_addresses(ARRAY[NEW.id]);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_address_follows_claim ON experiences;
CREATE TRIGGER trg_address_follows_claim
    AFTER UPDATE ON experiences
    FOR EACH ROW
    WHEN ('address' = ANY (OLD.curated_fields) AND NOT 'address' = ANY (NEW.curated_fields))
    EXECUTE FUNCTION address_follows_claim();
