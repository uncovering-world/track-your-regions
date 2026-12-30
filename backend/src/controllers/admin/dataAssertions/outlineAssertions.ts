/**
 * What must be true of the outlines and lines the sources give a place
 * (ADR-0232 decision 2): each source's outline or line is a view on its record
 * (`record_geometries`), and the place shows one of them, a curator's choice
 * or else the source first in display order. These checks read the views, so
 * an outline or a line the place does not show is still looked at. A place whose
 * outline a curator removed or replaced (ADR-0354) is answered: the checks of
 * its sources' outlines pass over it.
 */

import { claimedSql } from '../../../db/claims.js';
import { areasAreYardstickSql } from '../../../db/inscription.js';
import { membershipOfferedSql, MEMBERSHIPS, WORLD_HERITAGE_SOURCE_ID } from '../../../db/membership.js';
import { PART_OUTLINES_HELD_SQL, PART_OVER_ITS_OWN_AREA, PART_POINTS_HELD_SQL } from '../../../services/sync/osm/partOutlines.js';
import { isAreaSql } from '../../../services/sync/osm/siteOutlines.js';
import { count, hectares, text } from './assertion.js';
import type { AssertionRow, CatalogueAssertion } from './assertion.js';

/** How much of the land two outlines of one place hold between them they must share to agree. */
export const OUTLINES_AGREE_AT = 0.5;

/** The share of its inscribed area under which a World Heritage site's outline is one object of the property. */
export const UNDER_THE_PROPERTY = 0.1;

/** How far a source's line may lie from its place's point before the check names it, whatever its length. */
export const LINE_AWAY_AT = 1000;

/** How far a line shorter than its distance from the place's point may lie before the check names it. */
export const SHORT_LINE_AWAY_AT = 100;

/**
 * The point a place's outline or line is measured from: its coordinate, else
 * the one it would take back (`place_reference_point()`, a curator's claimed
 * point, else its kind records' reported one). A claim, a curator's or a
 * source's, and never the pin, which a place holding its own line stands on
 * (ADR-0218 decision 6). NULL where the place has neither.
 */
const PLACE_POINT_SQL =
  'CROSS JOIN LATERAL (SELECT COALESCE(e.location, place_reference_point(e.id, e.claimed_location)) AS point) here';

/** A distance the way a curator reads it: metres up close, kilometres past one. */
const distance = (metres: number) =>
  metres < 1000 ? `${metres} m` : `${Number((metres / 1000).toFixed(1))} km`;

/** A point the way a curator reads it and pastes it into a map: latitude, longitude, to the metre. */
const latLonSql = (point: string) =>
  `round(ST_Y(${point})::numeric, 5) || ', ' || round(ST_X(${point})::numeric, 5)`;

/**
 * A source's outline of a place lying more than a kilometre from its point.
 *
 * A place stands on the outline it shows where the outline carries the
 * place's own name (`place_stands_at()`, ADR-0352), so what is left is an
 * outline of another name or of none, one the place does not show, or one on a
 * place whose point a curator set. One of the two is wrong, and a row does not
 * say which: the outline is one piece of a serial or long place, a tower of the
 * Limes Tripolitanus; or another object the source matched by the item, as the
 * ancient city in Izmir was for the Pergamon Altar in Berlin; or the place
 * under a name the catalogue does not hold, El-Lahun as "El-Lahuun". The
 * outline places nothing and does not take the place's coordinate
 * (`outline_reaches_place()`, ADR-0207, ADR-0218 decision 6), but the place
 * still draws it while it is the one shown. The point is the place's
 * coordinate, else the one it would take back (`place_reference_point()`).
 */
const outlineAwayFromItsPlace: CatalogueAssertion = {
  id: 'outline-away-from-its-place',
  area: 'regions',
  title: 'A place whose outline lies away from its point',
  kind: 'invariant',
  meaning:
    'An outline a source gives this place lies more than 1 km from its point, and the point did not move onto it. '
    + 'The outline carries another name or none, or the place does not show it, or a curator set the point. '
    + 'A developer looks at which of the two is wrong.',
  sql: `SELECT e.id AS experience_id,
               e.name AS experience_name,
               s.name AS source_name,
               round(ST_Distance(g.geom::geography, here.point::geography))::int AS metres
          FROM record_geometries g
          JOIN ${MEMBERSHIPS} r ON r.id = g.record_id
          JOIN experience_sources s ON s.id = r.source_id
          JOIN experiences e ON e.id = g.experience_id
          ${PLACE_POINT_SQL}
         WHERE g.role = 'outline' AND here.point IS NOT NULL AND NOT outline_reaches_place(g.geom, here.point)
           AND NOT ${claimedSql('e', 'boundary')}
         ORDER BY metres DESC, e.name, s.name`,
  describe: row => `${text(row, 'experience_name')}: the outline ${text(row, 'source_name')} gives it lies `
    + `${distance(count(row, 'metres'))} from its point (experience ${count(row, 'experience_id')})`,
};

/**
 * A source's line of a place lying more than 1 km from its point, or a line
 * lying over 100 m from it and farther than it spans end to end.
 *
 * The distance is to the nearest point of the whole line, every piece of it,
 * so a long route its point lies beside passes: the Moscow Ring Road's point is
 * 1 m from the road and 14.9 km from its centre, the Lake Pontchartrain
 * Causeway's 16 m from the deck and 20 km from its nearer end. What is named
 * is a wrong point, or a line that is another object or a piece of the place:
 * Puclaro Dam's line lies 4.2 km from its point, Vushtrri Stone Bridge's 2 km,
 * and Bolshaya Pokrovskaya Street's 123 m of street 774 m off, where the rest
 * of the street is missing from the source. The span, end to end as
 * `kinds_shape()` measures it, names that short piece below 1 km: a line
 * spanning 1 km or more is named only past 1 km. A place with no point to
 * measure from has no distance, and is never named.
 *
 * A line within 5 km still stands for its place (`line_reaches_place()`,
 * ADR-0218 decision 6), so the check moves nothing: it is a number to watch,
 * and each row is a developer's look at which of the two is wrong. 19 lines
 * of 1,790 on the development catalogue on 2026-12-20, 7 of them over 1 km;
 * the 99th percentile was 628 m.
 *
 * Each line is measured once, in `measured`: inlined, the distance asks
 * `place_reference_point()` again at each use, 3.2 s against 0.9 s on that
 * catalogue.
 */
const lineAwayFromItsPlace: CatalogueAssertion = {
  id: 'line-away-from-its-place',
  area: 'regions',
  title: 'A place whose line lies away from its point',
  kind: 'watch',
  meaning:
    'A line a source gives this place lies over 1 km from its point. Nearer than that, it is named from 100 m '
    + 'when the line is shorter than the distance. A developer checks whether the point is wrong, or the line '
    + 'is another object or only a piece of it.',
  sql: `WITH measured AS MATERIALIZED (
          SELECT g.experience_id, g.record_id, g.object_refs,
                 ST_Distance(g.geom::geography, here.point::geography) AS metres,
                 ST_Length(ST_LongestLine(g.geom, g.geom)::geography) AS span
            FROM record_geometries g
            JOIN experiences e ON e.id = g.experience_id
            ${PLACE_POINT_SQL}
           WHERE g.role = 'line'
        )
        SELECT e.id AS experience_id,
               e.name AS experience_name,
               s.name AS source_name,
               m.record_id,
               array_to_string(m.object_refs, ', ') AS objects,
               round(m.metres)::int AS metres,
               round(m.span)::int AS span_metres
          FROM measured m
          JOIN ${MEMBERSHIPS} r ON r.id = m.record_id
          JOIN experience_sources s ON s.id = r.source_id
          JOIN experiences e ON e.id = m.experience_id
         WHERE m.metres > ${LINE_AWAY_AT} OR (m.metres > ${SHORT_LINE_AWAY_AT} AND m.metres > m.span)
         ORDER BY m.metres DESC, e.name, s.name`,
  describe: row => `${text(row, 'experience_name')}: the line ${text(row, 'source_name')} gives it on record `
    + `${count(row, 'record_id')}, ${text(row, 'objects')}, lies ${distance(count(row, 'metres'))} from its point `
    + `and spans ${distance(count(row, 'span_metres'))} (experience ${count(row, 'experience_id')})`,
};

/**
 * A source's outline of a World Heritage site covering more than three times
 * the area the property was inscribed with (`record_heritage_inscriptions.area_ha`),
 * the one the site shows or not.
 *
 * The outline is then most likely a protected area, an island or the grounds the
 * property lies in: on the development catalogue Archaeology's outline of Mount Carmel held
 * 36.6 times its inscribed caves, Bet She'arim's 6.2 times, while the area
 * OpenStreetMap tags with Mount Carmel's number is the caves' 1.6 ha. A buffer
 * zone is never a place's outline (ADR-0218 decision 6), and no source gives
 * one apart yet. The test is `outline_over_the_property()`
 * (`db/init/08-ground.sql`), which the area rule asks too (ADR-0239): an
 * outline this check names never makes its site an area. A site whose areas do
 * not add up is not measured by them (`areasAreYardstickSql`).
 */
const outlineOverTheInscribedArea: CatalogueAssertion = {
  id: 'outline-over-the-inscribed-area',
  area: 'places',
  title: 'A World Heritage site with an outline far larger than the property',
  kind: 'invariant',
  meaning:
    'An outline a source gives this site covers over three times its inscribed area: likely a protected area, '
    + 'an island or its grounds. The site stays a pin under it, and its open card draws it far larger than it is. A '
    + 'developer looks at the object it was read from.',
  sql: `SELECT e.id AS experience_id,
               e.name AS experience_name,
               s.name AS source_name,
               ST_Area(g.geom::geography) / 10000 AS outline_ha,
               i.area_ha AS inscribed_ha
          FROM record_geometries g
          JOIN ${MEMBERSHIPS} r ON r.id = g.record_id
          JOIN experience_sources s ON s.id = r.source_id
          JOIN experiences e ON e.id = g.experience_id
          JOIN ${MEMBERSHIPS} whs ON whs.experience_id = e.id
           AND whs.source_id = ${WORLD_HERITAGE_SOURCE_ID} AND whs.kind_id IS NOT NULL
          JOIN record_heritage_inscriptions i ON i.record_id = whs.id
         WHERE g.role = 'outline' AND outline_over_the_property(g.geom, i.area_ha)
           AND ${areasAreYardstickSql('e.id')} AND NOT ${claimedSql('e', 'boundary')}
         ORDER BY ST_Area(g.geom::geography) / 10000 / i.area_ha DESC, e.name, s.name`,
  describe: row => `${text(row, 'experience_name')}: the outline ${text(row, 'source_name')} gives it covers `
    + `${hectares(row, 'outline_ha')}, the property was inscribed with ${hectares(row, 'inscribed_ha')} `
    + `(experience ${count(row, 'experience_id')})`,
};

/**
 * A source's outline of a World Heritage site covering under a tenth of the
 * area the property was inscribed with, the one the site shows or not.
 *
 * The outline is then most likely one object of the property that carries the
 * property's number: the Saint Catherine Area, inscribed with 60,100 ha and
 * Mount Sinai, is outlined by its monastery's 0.3 ha, and Pontcysyllte's
 * aqueduct and 18 km of canal by 0.1 ha. The outline is still ground the
 * property holds, so it stays the site's: a floor in the area rule would turn
 * the historic centre of Venice, 45 ha of its lagoon's 70,176, into one
 * arbitrary point (#3036). The cure is the inscribed boundary (#2814) or the
 * site's parts, and this is the number to watch until they arrive. 81 sites,
 * 100 outlines, on the development catalogue on 2026-12-14. A site whose areas
 * do not add up is not measured by them (`areasAreYardstickSql`).
 */
const outlineUnderTheInscribedArea: CatalogueAssertion = {
  id: 'outline-under-the-inscribed-area',
  area: 'places',
  title: 'A World Heritage site with an outline far smaller than the property',
  kind: 'watch',
  meaning:
    `An outline a source gives this site covers under ${UNDER_THE_PROPERTY * 100}% of its inscribed area. It is most `
    + 'likely one building or square of the property, drawn as the whole while the site shows it. The property\'s '
    + 'own boundary, or its parts, would draw it whole.',
  sql: `SELECT e.id AS experience_id,
               e.name AS experience_name,
               s.name AS source_name,
               ST_Area(g.geom::geography) / 10000 AS outline_ha,
               i.area_ha AS inscribed_ha,
               array_to_string(g.object_refs, ', ') AS objects
          FROM record_geometries g
          JOIN ${MEMBERSHIPS} r ON r.id = g.record_id
          JOIN experience_sources s ON s.id = r.source_id
          JOIN experiences e ON e.id = g.experience_id
          JOIN ${MEMBERSHIPS} whs ON whs.experience_id = e.id
           AND whs.source_id = ${WORLD_HERITAGE_SOURCE_ID} AND whs.kind_id IS NOT NULL
          JOIN record_heritage_inscriptions i ON i.record_id = whs.id
         WHERE g.role = 'outline' AND i.area_ha IS NOT NULL
           AND ST_Area(g.geom::geography) / 10000 < ${UNDER_THE_PROPERTY} * i.area_ha
           AND ${areasAreYardstickSql('e.id')} AND NOT ${claimedSql('e', 'boundary')}
         ORDER BY i.area_ha / GREATEST(ST_Area(g.geom::geography) / 10000, 0.0001) DESC, e.name, s.name`,
  describe: row => `${text(row, 'experience_name')}: the outline ${text(row, 'source_name')} gives it, `
    + `${text(row, 'objects')}, covers ${hectares(row, 'outline_ha')}, the property was inscribed with ${hectares(row, 'inscribed_ha')} `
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
         WHERE a.role = 'outline' AND NOT ${claimedSql('e', 'boundary')}
           AND ST_Area(ST_Intersection(a.geom, b.geom)::geography)
               < ${OUTLINES_AGREE_AT} * ST_Area(ST_Union(a.geom, b.geom)::geography)
         ORDER BY shared_percent, e.name`,
  describe: row => `${text(row, 'experience_name')}: the outlines ${text(row, 'first_source')} and `
    + `${text(row, 'second_source')} give it share ${count(row, 'shared_percent')}% of their land `
    + `(experience ${count(row, 'experience_id')})`,
};

/**
 * A World Heritage site whose number OpenStreetMap carries only on a site
 * relation none of whose members is an area, and that holds no outline.
 *
 * A site relation groups objects and draws nothing itself; the layer keeps its
 * members that are areas whole, and a site with no area of its own is
 * outlined by them (ADR-0233 decision 2, #2742): Bremen's Town Hall and
 * Roland by the Town Hall's multipolygon and the Roland's way. A relation whose
 * members are only lines and points outlines nothing, and the site stays a
 * pin: the Old Town of Galle's two ways, Vieux-Québec's walls drawn as 36
 * ways, the Bernina line's tracks. 8 of the 49 sites the check named on the
 * development layer on 2026-12-13 are such; the other 41 have an area member.
 */
const outlineOnlyInASiteRelation: CatalogueAssertion = {
  id: 'outline-only-in-a-site-relation',
  area: 'places',
  title: 'A World Heritage site OpenStreetMap only groups, with no outline',
  kind: 'watch',
  meaning:
    'OpenStreetMap carries this site\'s number only on a site relation, which groups its objects and draws no area. '
    + 'None of its members is an area, only lines and points, so the site shows as a pin.',
  sql: `SELECT DISTINCT ON (e.id) e.id AS experience_id,
               e.name AS experience_name,
               o.osm_id AS relation_id
          FROM ${MEMBERSHIPS} r
          JOIN experiences e ON e.id = r.experience_id
          JOIN osm_objects o ON o.tags ? 'ref:whc' AND o.tags->>'ref:whc' IN (r.external_id, r.external_id || 'rev')
           AND o.osm_type = 'R' AND o.tags->>'type' = 'site'
         WHERE r.source_id = ${WORLD_HERITAGE_SOURCE_ID} AND r.kind_id IS NOT NULL AND ${membershipOfferedSql('r')}
           AND e.merged_into_id IS NULL
           -- A serial site holds no outline; its parts do (ADR-0242), and part-outline-held names theirs.
           -- Only a component the list gives makes it serial: Bremen's Roland, a part by a Wikidata
           -- statement, leaves the site its own outline.
           AND NOT EXISTS (SELECT 1 FROM experience_parts its_parts WHERE its_parts.whole_id = e.id AND its_parts.reason = 'component')
           AND NOT EXISTS (SELECT 1 FROM record_geometries g WHERE g.experience_id = e.id AND g.role = 'outline')
           -- An area carrying the number, or a member of the relation that is an area, is an
           -- outline the next layer read writes, not this case.
           AND NOT EXISTS (SELECT 1 FROM osm_objects a
                            WHERE a.tags ? 'ref:whc' AND a.tags->>'ref:whc' IN (r.external_id, r.external_id || 'rev')
                              AND ${isAreaSql('a')})
           AND NOT EXISTS (SELECT 1 FROM osm_objects member
                            WHERE member.site_relations @> ARRAY['relation/' || o.osm_id] AND ${isAreaSql('member')})
         ORDER BY e.id, o.osm_id`,
  describe: row => `${text(row, 'experience_name')}: OpenStreetMap carries its number only on relation/`
    + `${count(row, 'relation_id')}, a site relation (experience ${count(row, 'experience_id')})`,
};

/** Why a part's outline is held, as `part-outline-held` says it of the object. */
function whyHeld(row: AssertionRow): string {
  if (typeof row.metres === 'number') {
    return `is its own outline and lies ${distance(count(row, 'metres'))} from its pin at ${text(row, 'here')}, `
      + `which stays there. A point on the outline is ${text(row, 'on_outline')}`;
  }
  switch (text(row, 'why')) {
    case 'several': return 'holds another part of the site too';
    case 'wide': return `covers over ${PART_OVER_ITS_OWN_AREA} times the area this part was inscribed with`;
    default: return 'carries one of its ids and lies over 1 km away';
  }
}

/**
 * A part of a serial World Heritage site whose outline the layer holds for a
 * person (ADR-0242, `PART_OUTLINES_HELD_SQL`): an area that holds this part's
 * pin and another part's, or that carries only one of the part's two ids and
 * lies more than a kilometre from it, or that covers over fifteen times the
 * area the part was inscribed with (ADR-0288: the lake around the Keutschacher
 * See's pile dwelling). Pompeii's area holds the Villa dei Misteri, a part of
 * its own, and the area carrying one of Cité de Rimbert's ids (way 169651622)
 * lies over a kilometre from it. The part stays a pin until the layer holds an
 * area of its own for it, or the wrong tag is mended in OpenStreetMap. With them,
 * a part whose own outline, named by one of its ids, lies over 500 m from its
 * point, too far to stand it there unasked (`PART_POINTS_HELD_SQL`, #2816),
 * with both points: Susan-ri Tomb, 981 m from the list's point. A number
 * to watch; the card a curator answers it on is the review card's (#2181).
 */
const partOutlineHeld: CatalogueAssertion = {
  id: 'part-outline-held',
  area: 'places',
  title: 'A part of a serial World Heritage site whose outline is held',
  kind: 'watch',
  meaning:
    'An OpenStreetMap area could be this part\'s outline, but no rule gives it to the part unasked: each row says why. '
    + `It holds another part, lies too far from this one, or covers over ${PART_OVER_ITS_OWN_AREA} times its inscribed area. `
    + 'The part stays a pin until OpenStreetMap draws it apart or someone decides.',
  sql: `SELECT held.part_id AS experience_id,
               part.name AS experience_name,
               site.name AS site_name,
               held.ref AS object,
               held.why,
               round(held.metres)::int AS metres,
               ${latLonSql('held.here')} AS here,
               ${latLonSql('held.on_outline')} AS on_outline
          FROM (SELECT whole_id, part_id, ref, why, NULL::float8 AS metres, NULL::geometry AS here,
                       NULL::geometry AS on_outline
                  FROM (${PART_OUTLINES_HELD_SQL}) layer
                UNION ALL
                (${PART_POINTS_HELD_SQL})) held
          JOIN experiences part ON part.id = held.part_id
          JOIN experiences site ON site.id = held.whole_id
         ORDER BY site.name, part.name, held.ref`,
  describe: row => `${text(row, 'experience_name')} (${text(row, 'site_name')}): ${text(row, 'object')} `
    + `${whyHeld(row)} (experience ${count(row, 'experience_id')})`,
};

export const outlineAssertions: CatalogueAssertion[] = [
  outlineAwayFromItsPlace, lineAwayFromItsPlace, outlineOverTheInscribedArea, outlineUnderTheInscribedArea, outlinesDisagree, outlineOnlyInASiteRelation, partOutlineHeld,
];
