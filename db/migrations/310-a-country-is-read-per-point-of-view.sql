-- 310-a-country-is-read-per-point-of-view.sql
--
-- No division, region or place stores a country (#2135, ADR-0232 decision 5): a country is a row of
-- the registry (countries), and a base-layer leaf's country is an attribution under a point of view,
-- GADM's until the canon brings its own (db/init/13-countries.sql, which db:migrate re-applies after
-- the pending migrations and which creates the registry, the points of view and attributions).
--
-- administrative_divisions.gadm_country (migration 264, never filled on a database that has not run
-- the codes pass) goes with its CHECK and its index. source_records.reported_countries, GADM's
-- codes as char(3)[], goes too: db/init/09-placement.sql creates it again as the registry's ids,
-- empty, and each source's next run fills it (docs/tech/model-transition.md rule 3). The old
-- place_countries(integer[]) is dropped; 13-countries.sql makes place_countries(integer[], smallint).
--
-- A database may hold a table named countries that no schema file of this repository creates: an
-- abandoned branch's registry (a slug column, a class instead of a kind), with the tables that hang on
-- it (country_divisions, the disputed territories, their presets and a user's choice among them, and
-- that loader's run log) and the materialized view over two of them (division_canon_map). Nothing in
-- the code reads any of them, and the registry needs the name, so they go, only where countries has
-- that branch's shape. Nothing of them is carried over.

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'countries' AND column_name = 'slug') THEN
    DROP MATERIALIZED VIEW IF EXISTS division_canon_map;
    DROP TABLE IF EXISTS user_disputed_preferences, disputed_preset_choices, disputed_presets,
                         disputed_territory_claims, disputed_territory_members, disputed_territories,
                         country_divisions, canon_sync_logs, countries;
  END IF;
END $$;

DROP INDEX IF EXISTS idx_admin_divisions_gadm_country;
ALTER TABLE administrative_divisions DROP CONSTRAINT IF EXISTS administrative_divisions_gadm_country_check;
ALTER TABLE administrative_divisions DROP COLUMN IF EXISTS gadm_country;

ALTER TABLE source_records DROP COLUMN IF EXISTS reported_countries;

DROP FUNCTION IF EXISTS place_countries(integer[]);

COMMIT;
