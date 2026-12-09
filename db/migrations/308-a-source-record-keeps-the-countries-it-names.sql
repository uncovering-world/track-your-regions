-- 308-a-source-record-keeps-the-countries-it-names.sql
--
-- Each source's record keeps the countries the source names, as GADM's country codes (#2135,
-- ADR-0225 decision 14): source_records.reported_countries, the source's view of the place
-- (ADR-0084). The UNESCO run writes its states parties there, Victoria Falls {ZMB, ZWE}, and the
-- Wikidata kinds' runs the countries an item names. The states parties UNESCO's run kept on the
-- inscription (record_heritage_inscriptions.states_parties, ISO alpha-2) retire into it: one fact,
-- one column. Nothing is converted: the column is created empty and each source's next run fills
-- it (docs/tech/model-transition.md rule 3).
--
-- place_countries() now answers a country by the GADM country code of the base layer's divisions
-- (experience_id, country, name), so the old function, which answered a region one level under a
-- base-layer view's roots, is dropped here and made again by db/init/09-placement.sql, which
-- db:migrate re-applies after the pending migrations. The base layer's codes
-- (administrative_divisions.gadm_country, migration 264) are not derived here: the database holds
-- GADM's row ids, and the codes are in GADM's file, so npm run db:country-codes writes them.

BEGIN;

ALTER TABLE source_records ADD COLUMN IF NOT EXISTS reported_countries char(3)[];
ALTER TABLE source_records DROP CONSTRAINT IF EXISTS source_records_reported_countries_check;
ALTER TABLE source_records ADD CONSTRAINT source_records_reported_countries_check
    CHECK (reported_countries IS NULL OR (cardinality(reported_countries) > 0
        AND array_to_string(reported_countries, ',') ~ '^[A-Z0-9]{3}(,[A-Z0-9]{3})*$'));

ALTER TABLE record_heritage_inscriptions DROP COLUMN IF EXISTS states_parties;

DROP FUNCTION IF EXISTS place_countries(integer[]);

COMMENT ON COLUMN administrative_divisions.gadm_country IS 'The GADM country code (GID_0) of the country this division belongs to, from the country''s division down; NULL on a continent and on a state''s group of territories. Written by db/init-db.py (#2135).';

COMMIT;
