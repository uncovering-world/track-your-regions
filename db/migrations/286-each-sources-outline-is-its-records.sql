-- 286-each-sources-outline-is-its-records.sql
--
-- Each source's outline and line is its record's (#2652, ADR-0232 decision 2): a row of
-- record_geometries on that source's record, which db/init/08-ground.sql now holds, and a place's
-- boundary and path are copies of the view it shows, written by place_ground_views() alone. The
-- source columns beside them go, with the columns of the model nothing reads (an address, an access
-- state, a located reference, a simplified outline and line, a stated length) and the arrival
-- points (ADR-0218 decision 7 stands; they return with a source that proposes them).
--
-- No data moves (docs/tech/model-transition.md): record_geometries is dropped here and created
-- empty by the re-apply of the domain files after this file, and every place's outline and line
-- is cleared. The runs fill them again: the layer build's lines and site outlines, and
-- Archaeology's next run for its digs. Clearing a bridge's line gives it back its coordinate
-- (place_ground() takes back its record's point), until its line is read again.
--
-- source_id_fits_scheme() learns the osm-object form, 'way/313659704', which @tyr/shared/identifiers
-- owns, and the time proposals' reference is held to it.

BEGIN;

ALTER TABLE experiences DROP CONSTRAINT IF EXISTS experiences_boundary_view_fk;
ALTER TABLE experiences DROP CONSTRAINT IF EXISTS experiences_path_view_fk;
DROP TABLE IF EXISTS record_geometries;

DROP TABLE IF EXISTS place_arrival_points;
DROP FUNCTION IF EXISTS arrival_point_needs_ground();

ALTER TABLE experiences
  DROP COLUMN IF EXISTS boundary_source_id,
  DROP COLUMN IF EXISTS path_source_id,
  DROP COLUMN IF EXISTS path_source_ref,
  DROP COLUMN IF EXISTS path_updated_at,
  DROP COLUMN IF EXISTS boundary_simple,
  DROP COLUMN IF EXISTS path_simple,
  DROP COLUMN IF EXISTS length_m,
  DROP COLUMN IF EXISTS location_ref,
  DROP COLUMN IF EXISTS location_ref_read_at,
  DROP COLUMN IF EXISTS location_ref_tag,
  DROP COLUMN IF EXISTS address,
  DROP COLUMN IF EXISTS address_read_at,
  DROP COLUMN IF EXISTS address_ref,
  DROP COLUMN IF EXISTS address_source,
  DROP COLUMN IF EXISTS address_tag,
  DROP COLUMN IF EXISTS access,
  DROP COLUMN IF EXISTS access_decided_at,
  DROP COLUMN IF EXISTS access_decided_by,
  DROP COLUMN IF EXISTS access_from_circa,
  DROP COLUMN IF EXISTS access_from_day,
  DROP COLUMN IF EXISTS access_from_month,
  DROP COLUMN IF EXISTS access_from_span,
  DROP COLUMN IF EXISTS access_from_year,
  DROP COLUMN IF EXISTS access_read_at,
  DROP COLUMN IF EXISTS access_reason,
  DROP COLUMN IF EXISTS access_ref,
  DROP COLUMN IF EXISTS access_tag;

-- Every change of experiences' shape comes before the UPDATE (db/migrations/README.md): clearing an
-- outline or line gives the place back its record's point, which queues the deferred crowding triggers
-- on experiences, and ALTER TABLE refuses a table with pending trigger events.
UPDATE experiences
   SET boundary = NULL, area_km2 = NULL, path = NULL, boundary_view_id = NULL, path_view_id = NULL
 WHERE boundary IS NOT NULL OR area_km2 IS NOT NULL OR path IS NOT NULL
    OR boundary_view_id IS NOT NULL OR path_view_id IS NOT NULL;

-- Class (a): the CHECKs of every table holding a source's id read one shape per scheme, the
-- shapes @tyr/shared/identifiers declares; this is the legacy function with the osm-object arm added.
CREATE OR REPLACE FUNCTION source_id_fits_scheme(p_scheme TEXT, p_id TEXT) RETURNS BOOLEAN AS $$
  SELECT CASE p_scheme
           WHEN 'whc-site' THEN p_id ~ '^[0-9]+$'
           WHEN 'whc-component' THEN p_id ~ '^[0-9]+[a-z]*(-[0-9]+[A-Za-z]*( [0-9]+)?)?$'
           WHEN 'wikidata' THEN p_id ~ '^Q[1-9][0-9]*$'
           WHEN 'wikidata-statement' THEN p_id ~ '^Q[1-9][0-9]*[$][0-9A-Fa-f-]+$'
           WHEN 'curator' THEN p_id ~ '^curator-[0-9]+-[0-9]+$'
           WHEN 'osm-object' THEN p_id ~ '^(node|way|relation)/[1-9][0-9]*$'
           ELSE false
         END
$$ LANGUAGE sql IMMUTABLE;

ALTER TABLE experience_time_proposals DROP CONSTRAINT IF EXISTS experience_time_proposals_osm_ref_check;
ALTER TABLE experience_time_proposals ADD CONSTRAINT experience_time_proposals_osm_ref_check
  CHECK (source_id_fits_scheme('osm-object', osm_ref));

ALTER TABLE experience_view_choices DROP CONSTRAINT IF EXISTS experience_view_choices_field_check;
ALTER TABLE experience_view_choices ADD CONSTRAINT experience_view_choices_field_check
  CHECK (field IN ('name', 'subtitle', 'imageUrl', 'location', 'wikipediaUrl', 'outline', 'line'));

COMMIT;
