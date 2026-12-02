/**
 * What must be true of the outlines the sources give a place (ADR-0232
 * decision 2): each source's outline is a view on its record
 * (`record_geometries`), and the place shows one of them, a curator's choice
 * or else the source first in display order. These checks read the views, so
 * an outline the place does not show is still looked at.
 */

import { membershipOfferedSql, MEMBERSHIPS, WORLD_HERITAGE_SOURCE_ID } from '../../../db/membership.js';
import { isAreaSql } from '../../../services/sync/osm/siteOutlines.js';
import { count, text } from './assertion.js';
import type { AssertionRow, CatalogueAssertion } from './assertion.js';

/** How many times the inscribed area an outline may cover before it is more likely the buffer zone. */
export const OVER_THE_INSCRIBED_AREA = 3;

/** How much of the land two outlines of one place hold between them they must share to agree. */
export const OUTLINES_AGREE_AT = 0.5;

/** A distance the way a curator reads it: metres up close, kilometres past one. */
const distance = (metres: number) =>
  metres < 1000 ? `${metres} m` : `${Number((metres / 1000).toFixed(1))} km`;

/** An area the way a curator reads it, in hectares. */
const hectares = (row: AssertionRow, column: string) => `${Number(Number(row[column]).toFixed(1))} ha`;

/**
 * A source's outline of a place lying more than a kilometre from its point.
 *
 * Such an outline is another object of the same name, which the source matched
 * by its item: the Pergamon Altar stands in Berlin and Archaeology's outline
 * was the ancient city's in Izmir, 1,827 km away; Trelleborg's was the Swedish
 * town's, 119 km from the Danish fortress. It places nothing and does not
 * take the place's coordinate (`outline_reaches_place()`, ADR-0207, ADR-0218
 * decision 6), but the place still draws it while it is the one shown. The
 * point is the place's coordinate, else the one it would take back
 * (`place_reference_point()`).
 */
const outlineAwayFromItsPlace: CatalogueAssertion = {
  id: 'outline-away-from-its-place',
  area: 'regions',
  title: 'A place whose outline lies away from its point',
  kind: 'invariant',
  meaning:
    'An outline a source gives this place lies more than 1 km from its point, most likely around another place '
    + 'of the same name. It does not decide where the place is listed, but the map draws it while the place '
    + 'shows it. A developer looks at how the source matched it.',
  sql: `SELECT e.id AS experience_id,
               e.name AS experience_name,
               s.name AS source_name,
               round(ST_Distance(g.geom::geography, here.point::geography))::int AS metres
          FROM record_geometries g
          JOIN ${MEMBERSHIPS} r ON r.id = g.record_id
          JOIN experience_sources s ON s.id = r.source_id
          JOIN experiences e ON e.id = g.experience_id
          CROSS JOIN LATERAL (SELECT COALESCE(e.location, place_reference_point(e.id, e.claimed_location)) AS point) here
         WHERE g.role = 'outline' AND here.point IS NOT NULL AND NOT outline_reaches_place(g.geom, here.point)
         ORDER BY metres DESC, e.name, s.name`,
  describe: row => `${text(row, 'experience_name')}: the outline ${text(row, 'source_name')} gives it lies `
    + `${distance(count(row, 'metres'))} from its point (experience ${count(row, 'experience_id')})`,
};

/**
 * A source's outline of a World Heritage site covering more than three times
 * the area the property was inscribed with (`record_heritage_inscriptions.area_ha`),
 * the one the site shows or not.
 *
 * The outline is then most likely the buffer zone, or a park the property lies
 * in: on the development catalogue Archaeology's outline of Mount Carmel held
 * 36.6 times its inscribed caves, Bet She'arim's 6.2 times, while the area
 * OpenStreetMap tags with Mount Carmel's number is the caves' 1.6 ha. A buffer
 * zone is never a place's outline (ADR-0218 decision 6), and no source gives
 * one apart yet.
 */
const outlineOverTheInscribedArea: CatalogueAssertion = {
  id: 'outline-over-the-inscribed-area',
  area: 'places',
  title: 'A World Heritage site with an outline far larger than the property',
  kind: 'invariant',
  meaning:
    `An outline a source gives this site covers over ${OVER_THE_INSCRIBED_AREA} times its inscribed area: most likely `
    + 'the buffer zone or a park around it. While the site shows it, the map draws the site far larger than it '
    + 'is. A developer looks at the object it was read from.',
  sql: `SELECT e.id AS experience_id,
               e.name AS experience_name,
               s.name AS source_name,
               ST_Area(g.geom::geography) / 10000 AS outline_ha,
               i.area_ha AS inscribed_ha
          FROM record_geometries g
          JOIN ${MEMBERSHIPS} r ON r.id = g.record_id
          JOIN experience_sources s ON s.id = r.source_id
          JOIN experiences e ON e.id = g.experience_id
          JOIN ${MEMBERSHIPS} site ON site.experience_id = e.id
           AND site.source_id = ${WORLD_HERITAGE_SOURCE_ID} AND site.kind_id IS NOT NULL
          JOIN record_heritage_inscriptions i ON i.record_id = site.id
         WHERE g.role = 'outline' AND i.area_ha IS NOT NULL
           AND ST_Area(g.geom::geography) / 10000 > ${OVER_THE_INSCRIBED_AREA} * i.area_ha
         ORDER BY ST_Area(g.geom::geography) / 10000 / i.area_ha DESC, e.name, s.name`,
  describe: row => `${text(row, 'experience_name')}: the outline ${text(row, 'source_name')} gives it covers `
    + `${hectares(row, 'outline_ha')}, the property was inscribed with ${hectares(row, 'inscribed_ha')} `
    + `(experience ${count(row, 'experience_id')})`,
};

/**
 * Two sources' outlines of one place that share less than half of the land
 * they hold between them (the intersection over the union, on the spheroid).
 *
 * The place shows one of them (ADR-0232 decision 2) and raises no question
 * about the other: this is the number to watch until the sources' outlines
 * have been read in full and measured, as Copan's dig against its property.
 */
const outlinesDisagree: CatalogueAssertion = {
  id: 'outlines-disagree',
  area: 'places',
  title: 'Two sources whose outlines of one place disagree',
  kind: 'watch',
  meaning:
    `Two sources give this place outlines that share less than ${OUTLINES_AGREE_AT * 100}% of the land they `
    + 'cover between them. The place shows the first source in display order, unless a curator chose. '
    + 'How often this happens decides whether two outlines need a question of their own.',
  sql: `SELECT e.id AS experience_id,
               e.name AS experience_name,
               sa.name AS first_source,
               sb.name AS second_source,
               round((ST_Area(ST_Intersection(a.geom, b.geom)::geography)
                      / ST_Area(ST_Union(a.geom, b.geom)::geography) * 100)::numeric)::int AS shared_percent
          FROM record_geometries a
          JOIN record_geometries b ON b.experience_id = a.experience_id AND b.role = 'outline' AND b.id > a.id
          JOIN ${MEMBERSHIPS} ra ON ra.id = a.record_id
          JOIN ${MEMBERSHIPS} rb ON rb.id = b.record_id
          JOIN experience_sources sa ON sa.id = ra.source_id
          JOIN experience_sources sb ON sb.id = rb.source_id
          JOIN experiences e ON e.id = a.experience_id
         WHERE a.role = 'outline'
           AND ST_Area(ST_Intersection(a.geom, b.geom)::geography)
               < ${OUTLINES_AGREE_AT} * ST_Area(ST_Union(a.geom, b.geom)::geography)
         ORDER BY shared_percent, e.name`,
  describe: row => `${text(row, 'experience_name')}: the outlines ${text(row, 'first_source')} and `
    + `${text(row, 'second_source')} give it share ${count(row, 'shared_percent')}% of their land `
    + `(experience ${count(row, 'experience_id')})`,
};

/**
 * A World Heritage site whose number OpenStreetMap carries only on a site
 * relation, and that holds no outline.
 *
 * A site relation groups objects and draws nothing itself; its members that
 * are areas are the site's ground, but the layer keeps them as points, so the
 * site stays a pin (ADR-0233 decision 2, #2742). Bremen's Town Hall and Roland
 * is one: relation 16138006 groups the Roland and the Town Hall. 180 sites on
 * the development layer on 2026-12-02. A number to watch until the layer keeps
 * a site relation's members whole.
 */
const outlineOnlyInASiteRelation: CatalogueAssertion = {
  id: 'outline-only-in-a-site-relation',
  area: 'places',
  title: 'A World Heritage site OpenStreetMap only groups, with no outline',
  kind: 'watch',
  meaning:
    'OpenStreetMap carries this site\'s number only on a site relation, which groups its buildings and draws '
    + 'no area itself. The layer does not read the relation\'s members yet, so the site shows as a pin.',
  sql: `SELECT DISTINCT ON (e.id) e.id AS experience_id,
               e.name AS experience_name,
               o.osm_id AS relation_id
          FROM ${MEMBERSHIPS} r
          JOIN experiences e ON e.id = r.experience_id
          JOIN osm_objects o ON o.tags ? 'ref:whc' AND o.tags->>'ref:whc' IN (r.external_id, r.external_id || 'rev')
           AND o.osm_type = 'R' AND o.tags->>'type' = 'site'
         WHERE r.source_id = ${WORLD_HERITAGE_SOURCE_ID} AND r.kind_id IS NOT NULL AND ${membershipOfferedSql('r')}
           AND e.merged_into_id IS NULL
           AND NOT EXISTS (SELECT 1 FROM record_geometries g WHERE g.experience_id = e.id AND g.role = 'outline')
           -- An area carrying the number is an outline the next layer read writes, not this case.
           AND NOT EXISTS (SELECT 1 FROM osm_objects a
                            WHERE a.tags ? 'ref:whc' AND a.tags->>'ref:whc' IN (r.external_id, r.external_id || 'rev')
                              AND ${isAreaSql('a')})
         ORDER BY e.id, o.osm_id`,
  describe: row => `${text(row, 'experience_name')}: OpenStreetMap carries its number only on relation/`
    + `${count(row, 'relation_id')}, a site relation (experience ${count(row, 'experience_id')})`,
};

export const outlineAssertions: CatalogueAssertion[] = [
  outlineAwayFromItsPlace, outlineOverTheInscribedArea, outlinesDisagree, outlineOnlyInASiteRelation,
];
