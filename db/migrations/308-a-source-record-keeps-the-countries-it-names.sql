-- 308-a-source-record-keeps-the-countries-it-names.sql
--
-- place_countries() now answers a country by the GADM country code of the base layer's divisions
-- (experience_id, country, name), so the old function, which answered a region one level under a
-- base-layer view's roots, is dropped here and made again by db/init/09-placement.sql, which
-- db:migrate re-applies after the pending migrations (#2135). The base layer's codes
-- (administrative_divisions.gadm_country, migration 264) are not derived here: the database holds
-- GADM's row ids, and the codes are in GADM's file, so npm run db:country-codes writes them.

BEGIN;

DROP FUNCTION IF EXISTS place_countries(integer[]);

COMMENT ON COLUMN administrative_divisions.gadm_country IS 'The GADM country code (GID_0) of the country this division belongs to, from the country''s division down; NULL on a continent and on a state''s group of territories. Written by db/init-db.py (#2135).';

COMMIT;
