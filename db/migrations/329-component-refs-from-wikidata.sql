-- 329-component-refs-from-wikidata.sql
--
-- A component of a World Heritage site the List gives no component list is
-- read from Wikidata (#3078), and its record in the site carries the site's
-- number and its inventory code (1567-FL08, Tyne Cot), or its item where it
-- has none (868-Q217452, Vezelay Abbey), which has a code's shape. The shape of a component's reference
-- widens to hold them; every reference stored before still fits it, so no row
-- changes. db/init/01-schema.sql states the same function, and
-- partRecords.db.test.ts holds it to @tyr/shared/identifiers.
--
-- Re-runnable: the function is replaced.

BEGIN;

-- Class (a): every record holds an id of its source's scheme, on every write, which the
-- source_record_fits_scheme() trigger and the statement columns' CHECKs ask of it.
CREATE OR REPLACE FUNCTION source_id_fits_scheme(p_scheme TEXT, p_id TEXT) RETURNS BOOLEAN AS $$
  SELECT CASE p_scheme
           WHEN 'whc-site' THEN p_id ~ '^[0-9]+$'
           WHEN 'whc-component' THEN p_id ~ '^[0-9]+[a-z]*(-[A-Z]{0,3}[0-9]+[A-Za-z]*( [0-9]+)?)?$'
           WHEN 'wikidata' THEN p_id ~ '^Q[1-9][0-9]*$'
           WHEN 'wikidata-statement' THEN p_id ~ '^Q[1-9][0-9]*[$][0-9A-Fa-f-]+$'
           WHEN 'curator' THEN p_id ~ '^curator-[0-9]+-[0-9]+$'
           WHEN 'osm-object' THEN p_id ~ '^(node|way|relation)/[1-9][0-9]*$'
           ELSE false
         END
$$ LANGUAGE sql IMMUTABLE;

COMMIT;
