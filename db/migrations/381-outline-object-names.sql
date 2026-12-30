-- 381-outline-object-names.sql
--
-- What OpenStreetMap calls the objects each outline was read from (#3666, ADR-0352): a place stands on the outline
-- that carries its own name, Ayla on the waterfront of Aqaba. Each writer of an outline keeps the names from its
-- next run; here the rows held take them from the OpenStreetMap layer, where one is in place, as their writers
-- read them: an Archaeology outline its object's name and English name, a World Heritage site's outline read from
-- a site relation's members the relation's names, every other one its objects'. A part's outline in its serial site
-- is told by its ids and takes none. A database with no layer keeps none until those runs.
--
-- An Archaeology outline over 1 km from its source's point takes none where the layer maps another ruin or
-- protected area under the same item within 1 km of that point: Llaqtapata holds the outline of Patallacta,
-- 17.8 km away, while its own ruins are mapped 13 m from its point. The run that chose it did not ask where the
-- objects lie; the next one takes the nearer (siteExtent(), archaeology/siteTest.ts, whose tags the condition
-- repeats) and its name with it. Named now, the far one would move the pin to the wrong ruins until then;
-- without names it moves nothing.
--
-- The places move once the domain files are applied after this file (db/init/17-shown-values.sql).
--
-- Re-runnable: the column is added only where it is missing, and only a row with no names is filled. The names are
-- read as osm_object_names() of db/init/07-place-names.sql reads them, which is not made yet when this runs.

BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE record_geometries ADD COLUMN IF NOT EXISTS object_names text[];

DO $$
BEGIN
  IF to_regclass('workbench.osm_objects') IS NOT NULL THEN
    WITH drawn AS MATERIALIZED (
      SELECT g.id, r.source_id, r.external_id, g.tag_read LIKE 'type=site ref:whc=%' AS by_relation, o.tags, o.site_relations
        FROM record_geometries g
        JOIN source_records r ON r.id = g.record_id
       CROSS JOIN LATERAL unnest(g.object_refs) AS named(ref)
        JOIN workbench.osm_objects o
          ON o.osm_type = CASE split_part(named.ref, '/', 1) WHEN 'node' THEN 'N' WHEN 'way' THEN 'W' ELSE 'R' END
         -- An outline a curator named may be a Commons map file, 'Data:Ayutthaya.map' (ADR-0354), which is
         -- no number. A CASE keeps the cast off it whatever order the joins run in.
         AND o.osm_id = CASE WHEN named.ref ~ '^(node|way|relation)/[0-9]+$' THEN split_part(named.ref, '/', 2)::bigint END
       WHERE g.role = 'outline' AND r.source_id <> 10 AND g.object_names IS NULL
         AND NOT (r.source_id = 5 AND NOT ST_DWithin(g.geom::geography, r.reported_location::geography, 1000) AND EXISTS (
           SELECT 1 FROM workbench.osm_objects nearer
            WHERE nearer.wikidata = r.external_id
              AND GeometryType(nearer.geom) IN ('POLYGON', 'MULTIPOLYGON')
              AND ST_DWithin(nearer.geom::geography, r.reported_location::geography, 1000)
              AND (nearer.tags ->> 'historic' IN ('archaeological_site', 'ruins', 'tomb', 'castle', 'fort', 'monument',
                                                  'temple', 'citywalls', 'fortification', 'theatre', 'aqueduct', 'bridge')
                   OR nearer.tags ->> 'man_made' IN ('mound', 'tell', 'geoglyph')
                   OR nearer.tags ->> 'boundary' IN ('protected_area', 'national_park')
                   OR nearer.tags ->> 'ruins' <> 'no'
                   OR nearer.tags ->> 'archaeological_site' <> 'no')))
    ), called AS (
      SELECT d.id, d.source_id, d.tags FROM drawn d WHERE d.by_relation IS NOT TRUE
      UNION ALL
      SELECT d.id, d.source_id, grouping.tags
        FROM drawn d
       CROSS JOIN LATERAL unnest(d.site_relations) AS held(ref)
        JOIN workbench.osm_objects grouping
          ON grouping.osm_type = 'R' AND grouping.osm_id = split_part(held.ref, '/', 2)::bigint
         AND grouping.tags ->> 'type' = 'site' AND grouping.tags ->> 'ref:whc' IN (d.external_id, d.external_id || 'rev')
       WHERE d.by_relation
    ), names AS (
      SELECT called.id, array_agg(DISTINCT btrim(one)) AS object_names
        FROM called
       CROSS JOIN LATERAL jsonb_each_text(called.tags) AS said(key, value)
       CROSS JOIN LATERAL regexp_split_to_table(said.value, ';') AS one
       WHERE btrim(one) <> ''
         AND said.key ~ CASE called.source_id
               WHEN 5 THEN '^name(:en)?$'
               ELSE '^(name|int_name|official_name|alt_name)(:[a-z]{2,3}([-_][A-Za-z]+)*)?$' END
       GROUP BY called.id
    )
    UPDATE record_geometries g SET object_names = names.object_names FROM names WHERE g.id = names.id;
  END IF;
END;
$$;

COMMIT;
