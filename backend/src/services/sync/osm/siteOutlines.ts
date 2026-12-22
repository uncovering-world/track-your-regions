/**
 * A place's own outline as OpenStreetMap draws it, read from the layer after
 * each swap, and after a run for the places it moved (`placesOutlines.ts`,
 * #3293), and held on the record of the source that names the place
 * (`record_geometries`, ADR-0232 decision 2): a World Heritage site's on its
 * World Heritage record, a square's on its Squares & streets record.
 *
 * - **A World Heritage site** is outlined by the areas tagged with its number
 *   (`ref:whc=233`, or `233rev` for an extension of the same property), joined
 *   into one outline: the Qutb complex's way 818709474; a site with no such
 *   area, by the areas among its site relation's members. A component's own
 *   reference (`1360-063K`) is the component's, not the site's, and is not
 *   read; nor is an area that only carries one of the site's items, which is
 *   as often the park or the town around it. A serial site, one the list gives
 *   components to, holds none: it has no ground of its own, and its areas are
 *   its parts' (`partOutlines.ts`, ADR-0242).
 * - **A square** is outlined by the areas carrying its item, or drawn as its
 *   line (`street_item`, ADR-0194), within `SURFACE_REACH_M` of its point:
 *   Naqsh-e Jahan Square's relation 15540548. Only its own ground counts
 *   (`squareGroundSql`, ADR-0237): not the protected zone, the district or the
 *   building that carries the same item.
 *
 * Only area geometry is an outline, never a hull (ADR-0233): a closed way, as
 * Museum Island's way 330840129, or a multipolygon or boundary relation. A
 * site relation groups objects and draws nothing itself: the layer keeps each
 * of its members that is an area whole and names the relation on it
 * (`site_relations`, `dumps/osm/layerSites.ts`), so Bremen's Town Hall and
 * Roland, whose number only relation 16138006 carries, is outlined by the
 * Town Hall's multipolygon and the Roland's way (#2742). A site relation whose
 * members are only lines and points, as the Old Town of Galle's two ways,
 * outlines nothing. The layer keeps these areas whole (`layerSelection.ts`). The views are written by
 * `db/recordGeometryWriter.ts`; whether a place then gives up its coordinate
 * for its outline is `place_ground()`'s.
 *
 * A record its kind admits is outlined whether or not a curator has passed
 * its arrival (`membershipAdmittedInKindSql`, ADR-0235): a square waiting on
 * the review card shows the curator its surface. A refused record is read for
 * none, so the layer keeps none of its objects whole; it keeps the outline
 * already read for it while another kind admits its place, and holds none once
 * no kind does (`refusedKeepsGroundSql`, ADR-0236).
 */

import { pool } from '../../../db/index.js';
import {
  liveShapesJoinSql, liveShapeSql, liveShapesParam, liveViewStandsSql, pointOnlyObjects, recordsScopeSql,
  type LiveRead, type PointOnlyObject,
} from '../../../db/liveShapes.js';
import { membershipAdmittedInKindSql, MEMBERSHIPS, refusedKeepsGroundSql, WORLD_HERITAGE_SOURCE_ID } from '../../../db/membership.js';
import { placesScopeSql, writeRecordViews, type ViewsWritten } from '../../../db/recordGeometryWriter.js';
import { SQUARES_SOURCE_ID } from '../squares/source.js';

/** How far from a square's point an area carrying its item may lie and still be its surface: an outline's reach (`outline_reaches_place()`). */
export const SURFACE_REACH_M = 1000;

/** A Wikidata item as a record of a Wikidata source holds it. */
const ITEM = '^Q[1-9][0-9]*$';

/** The layer object `o` is an area: a closed way kept whole, or an area relation. */
export function isAreaSql(o: string): string {
  return `(ST_Dimension(${o}.geom) = 2 AND (${o}.osm_type = 'W' OR ${o}.tags->>'type' IN ('multipolygon', 'boundary')))`;
}

/** The object `o` as a person quotes it: `way/818709474`. */
export function objectRefSql(o: string): string {
  return `CASE ${o}.osm_type WHEN 'N' THEN 'node/' WHEN 'W' THEN 'way/' ELSE 'relation/' END || ${o}.osm_id`;
}

/**
 * The World Heritage sites the layer outlines, by record: `$1` is the World
 * Heritage source. The areas tagged with the site's number are found through
 * the layer's index on `ref:whc`; a site with none takes the areas among the
 * members of its site relation, found through the index on `site_relations`
 * (#2742): Bremen's Town Hall and the Roland. Its own area wins where it has
 * one, since a site relation also groups what stands inside it. A serial site,
 * one the list gives components to, is left out: its areas are its parts'
 * (ADR-0242 decision 1), and the Berlin Modernism Housing Estates' eight are
 * seven estates, never one place's outline. A part by a Wikidata statement or
 * a curator's word does not make a site serial, as `shape_rule()` reads it:
 * Bremen's Roland is a place of its own and the site keeps its outline.
 * `scope` is a condition on the site's record `m` that keeps the read to some
 * places (`placesScopeSql`), or `TRUE`, which reads every site.
 */
function siteAreasSql(scope: string): string {
  return `
  sites AS MATERIALIZED (
    SELECT m.id AS record_id, m.external_id AS whc
      FROM ${MEMBERSHIPS} m
     WHERE m.source_id = $1 AND ${membershipAdmittedInKindSql('m')} AND m.external_id ~ '^[0-9]+$' AND ${scope}
       AND NOT EXISTS (SELECT 1 FROM experience_parts its_parts
                        WHERE its_parts.whole_id = m.experience_id AND its_parts.reason = 'component')),
  own_areas AS MATERIALIZED (
    SELECT sites.record_id, ${objectRefSql('o')} AS ref, o.geom, 'ref:whc=' || (o.tags->>'ref:whc') AS tag
      FROM sites JOIN osm_objects o ON o.tags ? 'ref:whc' AND o.tags->>'ref:whc' IN (sites.whc, sites.whc || 'rev')
     WHERE ${isAreaSql('o')}),
  member_areas AS (
    SELECT sites.record_id, ${objectRefSql('member')} AS ref, member.geom, 'type=site ref:whc=' || (r.tags->>'ref:whc') AS tag
      FROM sites
      JOIN osm_objects r ON r.tags ? 'ref:whc' AND r.tags->>'ref:whc' IN (sites.whc, sites.whc || 'rev')
       AND r.osm_type = 'R' AND r.tags->>'type' = 'site'
      JOIN osm_objects member ON member.site_relations @> ARRAY['relation/' || r.osm_id]
     WHERE ${isAreaSql('member')}
       AND NOT EXISTS (SELECT 1 FROM own_areas own WHERE own.record_id = sites.record_id)),
  site_areas AS (SELECT * FROM own_areas UNION ALL SELECT * FROM member_areas)`;
}

/** The districts of a town an area may be drawn as (`place=…`), as a SQL list: never a square's own ground. */
const DISTRICTS_SQL = `('neighbourhood', 'quarter', 'suburb', 'city_block', 'borough')`;

/**
 * The layer object `o` is a square's own ground, the open space a traveller
 * stands on, and not something drawn around it that carries the square's item
 * too (ADR-0237): a zone (`boundary=*`), as the World Heritage protected area
 * around Grand-Place that takes in the guild houses (way 991425177), or the
 * place boundary of Union Square's neighbourhood (relation 8398106); a
 * district (`place=neighbourhood` and the like), as Monastiraki's; or a
 * building (`building=*`), as Plaza de España's semicircle in Seville. A park
 * or a garden is ground, even with a boundary tag: the garden of Union Square
 * or Russell Square is the square, and the National Mall is drawn as a park
 * and a protected area at once. An area the mapper drew as the square itself
 * (`place=square`) is its ground whatever else it carries: Pisa's Piazza del
 * Duomo is also its World Heritage zone. A square whose item only such areas
 * carry holds no outline and stays a pin.
 */
function squareGroundSql(o: string): string {
  return `(${o}.tags->>'place' = 'square'
           OR NOT (${o}.tags ? 'building'
                   OR (${o}.tags ? 'boundary' AND NOT ${o}.tags ? 'leisure')
                   OR COALESCE(${o}.tags->>'place' IN ${DISTRICTS_SQL}, false)))`;
}

/** The records whose place takes a square's outline from the source `source`: admitted in the kind, and known by an item. */
function squareRecordsSql(alias: string, source: string): string {
  return `${alias}.source_id = ${source} AND ${alias}.type = 'square' AND ${membershipAdmittedInKindSql(alias)}
       AND ${alias}.external_id ~ '${ITEM}'`;
}

/** The layer object `o` may be a square's surface once its shape is known: its tags say an area's, and its own ground. */
function mayDrawASquareSql(o: string): string {
  return `((${o}.osm_type = 'W' OR COALESCE(${o}.tags->>'type', '') IN ('multipolygon', 'boundary')) AND ${squareGroundSql(o)})`;
}

/**
 * The squares the layer outlines, by record: `params` names the parameters
 * holding Squares & streets and the reach in metres, measured from the place's coordinate, else from the
 * point it would take back, else from its pin; a square with none of them
 * has no surface, since nothing says which of its item's areas is its own.
 * `scope` is a condition on the square's record `m`, as for the sites. With
 * `live`, the shapes read live, the parameter of that number, stand in for
 * the layer's points (ADR-0278).
 */
function squareAreasSql(params: { source: string; reach: string }, scope: string, live?: number): string {
  const geom = live ? liveShapeSql('o') : 'o.geom';
  const shapes = live ? liveShapesJoinSql('o', live) : '';
  return `
  squares AS MATERIALIZED (
    SELECT m.id AS record_id, m.external_id AS item,
           COALESCE(e.location, place_reference_point(e.id, e.claimed_location), e.pin) AS location
      FROM ${MEMBERSHIPS} m JOIN experiences e ON e.id = m.experience_id
     WHERE ${squareRecordsSql('m', params.source)} AND e.merged_into_id IS NULL AND ${scope}),
  square_objects AS (
    SELECT squares.record_id, squares.location, o.osm_type, o.osm_id, o.tags, ${geom} AS geom
      FROM squares JOIN osm_objects o ON o.wikidata = squares.item ${shapes}
    UNION
    SELECT squares.record_id, squares.location, o.osm_type, o.osm_id, o.tags, ${geom}
      FROM squares JOIN osm_objects o ON o.street_item = squares.item ${shapes}),
  square_areas AS (
    SELECT s.record_id, ${objectRefSql('s')} AS ref, s.geom, NULL::text AS tag
      FROM square_objects s
     WHERE ${isAreaSql('s')} AND ${squareGroundSql('s')}
       AND ST_DWithin(s.geom::geography, s.location::geography, ${params.reach}))`;
}

/** The areas of the relation `areas`, joined into one outline per record. */
function joinedAreasSql(areas: string): string {
  return `SELECT areas.record_id, ST_Union(areas.geom) AS geom,
         array_agg(DISTINCT areas.ref ORDER BY areas.ref) AS object_refs, min(areas.tag) AS tag_read
    FROM ${areas} areas
   GROUP BY areas.record_id`;
}

/**
 * The outlines the layer in place draws for a site or a square, keyed by
 * record: the statement the writer runs, over every one, or with `scope` over
 * those of some places only.
 */
function siteOutlinesSql(scope: string): string {
  return `
  WITH ${siteAreasSql(scope)}, ${squareAreasSql({ source: '$2', reach: '$3' }, scope)},
  every_area AS (SELECT * FROM site_areas UNION ALL SELECT * FROM square_areas)
  ${joinedAreasSql('every_area')}`;
}

/**
 * Write the outline of every World Heritage site and every square the layer
 * in place draws, current to `layerInstant`: an outline where the layer draws
 * one, none where it no longer does or the kind refuses the place. A refused
 * record whose place another kind admits is left as it stands, its outline
 * the one last read (ADR-0236). Answers the places whose outline changed.
 * With `places`, only the records of those places are read and written
 * (#3293): every other record keeps the outline it holds. A square's outline
 * read live for an item the layer was not cut for stands until a build cuts it
 * (`liveViewStandsSql`).
 */
export function writeSiteOutlines(layerInstant: Date, places?: readonly number[]): Promise<ViewsWritten> {
  return writeRecordViews(pool, {
    role: 'outline',
    viewsSql: siteOutlinesSql(places ? placesScopeSql('m', 4) : 'TRUE'),
    ownedSql: `SELECT r.id FROM ${MEMBERSHIPS} r
                WHERE r.source_id IN ($1, $2) AND r.kind_id IS NOT NULL AND NOT ${refusedKeepsGroundSql('r')}
                  AND NOT (${squareRecordsSql('r', '$2')} AND ${liveViewStandsSql('r', 'outline', mayDrawASquareSql)})
                  AND ${places ? placesScopeSql('r', 4) : 'TRUE'}`,
    params: [WORLD_HERITAGE_SOURCE_ID, SQUARES_SOURCE_ID, SURFACE_REACH_M, ...(places ? [[...places]] : [])],
    door: 'local',
    readAt: layerInstant,
  });
}

/** The objects that may be the surface of a square among `places` and that the layer holds as a point only. */
export function pointOnlySquareObjects(places: readonly number[]): Promise<PointOnlyObject[]> {
  return pointOnlyObjects(places, alias => squareRecordsSql(alias, '$1'), mayDrawASquareSql, [SQUARES_SOURCE_ID]);
}

/** Write the outlines of the squares in `live`, their objects' shapes read live through QLever at `readAt` (ADR-0278). */
export function writeLiveSquareOutlines(live: LiveRead, readAt: Date): Promise<ViewsWritten> {
  return writeRecordViews(pool, {
    role: 'outline',
    viewsSql: `WITH ${squareAreasSql({ source: '$1', reach: '$2' }, recordsScopeSql('m', 3), 4)} ${joinedAreasSql('square_areas')}`,
    ownedSql: `SELECT r.id FROM ${MEMBERSHIPS} r WHERE ${squareRecordsSql('r', '$1')} AND ${recordsScopeSql('r', 3)}`,
    params: [SQUARES_SOURCE_ID, SURFACE_REACH_M, [...live.records], liveShapesParam(live.shapes)],
    door: 'qlever',
    readAt,
  });
}

/**
 * The statement that lists the items of the squares Squares & streets admits,
 * passed by a curator or still waiting (ADR-0235): `$1` is the source. A rule
 * of the cut, so the layer's digest reads it (`layerRules.ts`).
 */
export const SURFACED_ITEMS_SQL = `
  SELECT DISTINCT m.external_id AS item FROM ${MEMBERSHIPS} m
   WHERE m.source_id = $1 AND m.type = 'square' AND ${membershipAdmittedInKindSql('m')}
     AND m.external_id ~ '${ITEM}'
   ORDER BY 1`;

/** The items of the squares Squares & streets admits: the objects the layer keeps whole for their surface. */
export async function surfacedItems(): Promise<string[]> {
  const result = await pool.query<{ item: string }>(SURFACED_ITEMS_SQL, [SQUARES_SOURCE_ID]);
  return result.rows.map(row => row.item);
}

/**
 * The places an outline decides the regions of, placed on every build whether
 * or not their outline changed, as `placedByLines` does for the lines: every
 * place showing an outline, whichever source's it is, and every place an
 * outline may have placed before that shows none now: an
 * `experience_shape_regions` row of basis `area`, or of basis `nearest`, which
 * an outline touching no leaf writes (ADR-0252); a coordinate's `nearest` row
 * named with it is placed where it stands. A place whose shown outline passes from one source to
 * another is among them: Mount Carmel, its caves gone from the layer, shows
 * Archaeology's outline. The outlines commit before they are placed, and a
 * world view is placed after another, so a build stopped anywhere in between
 * leaves the next build every place it did not place.
 */
export async function placedByOutlines(): Promise<number[]> {
  const result = await pool.query<{ id: number }>(
    `SELECT e.id FROM experiences e WHERE e.boundary IS NOT NULL
     UNION
     SELECT esr.experience_id FROM experience_shape_regions esr WHERE esr.basis IN ('area', 'nearest')
     ORDER BY 1`,
  );
  return result.rows.map(row => row.id);
}
