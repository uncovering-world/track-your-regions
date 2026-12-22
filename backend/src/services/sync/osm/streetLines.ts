/**
 * A street's or a promenade's own line as OpenStreetMap draws it, read from
 * the layer after each swap and held on its Squares & streets record
 * (`record_geometries`, role `line`, ADR-0232 decision 2, ADR-0240). A street
 * a traveller walks is a line (ADR-0218 decision 1): La Rambla, Nevsky
 * Prospect, Khaosan Road.
 *
 * The line is what the mapper drew as the street, from the objects carrying
 * its item (`wikidata`) or drawn as its line by name (`street_item`, ADR-0194):
 *
 * - **its ways**: a way of a street's `highway` type (`STREET_HIGHWAYS`),
 *   never a sidewalk, a crossing or a traffic island drawn beside it
 *   (`footway=sidewalk|crossing|traffic_island`). A footway, a path, a
 *   cycleway, steps, a bridleway or a corridor matched by its name alone
 *   counts only where no carriageway of the street is matched: beside a road
 *   it is the road's pavement, while The Shambles or a stair street is its
 *   footway. La Rambla is its carriageways and its middle, not its 39
 *   sidewalks and 30 crossings named after it;
 * - **its relations**: the open linear members of a `route`, `street` or
 *   `associatedStreet` relation, the carriageways the mapper grouped as the
 *   street. A closed member is a house, a node an address: the
 *   associatedStreet of Fifth Avenue lists both. Nevsky Prospect's whole
 *   4.5 km is its street relation's; its name reaches only the ways within a
 *   kilometre of its point. A site or multipolygon relation draws no line;
 * - **its pedestrian areas**: the outer ring of a highway area carrying it
 *   (`highway=pedestrian` drawn as an area, or `area:highway`), as a bridge's
 *   area gives its ring (ADR-0212): Stradun is a 3,451 m² area and 13 m of
 *   ways.
 *
 * The pieces are grouped where they lie within `STREET_GAP_DEG` of each
 * other, measured with the longitudes scaled by the cosine of the street's
 * latitude so the gap is about a kilometre east–west as north–south, at Nevsky
 * Prospect's 60° as at the equator, and only the groups that come within `STREET_REACH_M` of the point
 * are the street: a long avenue stays whole (Broadway, 39 km), while a
 * namesake tagged with the item in another town is no part of it (the 27
 * ways of another Národní 290 km from Prague's). They are merged into as few
 * lines as they make.
 *
 * The layer keeps the objects carrying these items whole (`streetLinedItems`,
 * `layerSelection.ts`), so a relation and a way beyond the street cut are
 * drawn. A record its kind admits is read whether or not a curator has passed
 * it (ADR-0235); a refused one is read for none and keeps the line already
 * read while another kind admits its place (`refusedKeepsGroundSql`,
 * ADR-0236). The views are written by `db/recordGeometryWriter.ts`; whether
 * the place then gives up its coordinate for its line is `place_ground()`'s.
 */

import { pool } from '../../../db/index.js';
import {
  liveShapesJoinSql, liveShapeSql, liveShapesParam, liveViewStandsSql, pointOnlyObjects, recordsScopeSql,
  type LiveRead, type PointOnlyObject,
} from '../../../db/liveShapes.js';
import { membershipAdmittedInKindSql, MEMBERSHIPS, refusedKeepsGroundSql } from '../../../db/membership.js';
import { placesScopeSql, writeRecordViews, type ViewsWritten } from '../../../db/recordGeometryWriter.js';
import { SQUARES_SOURCE_ID } from '../squares/source.js';

/**
 * How far apart two pieces of one street may lie and still be one street, in
 * degrees of latitude: about a kilometre, a stretch the mapper left untagged.
 * The pieces are clustered with their longitudes scaled by the cosine of the
 * street's latitude, so a degree of longitude counts for what it spans there.
 */
export const STREET_GAP_DEG = 0.01;

/** The types of Squares & streets that are a line (ADR-0218 decision 3, `default_shape()`). */
const LINE_TYPES = `('street', 'promenade')`;

/** A Wikidata item as a record of a Wikidata source holds it. */
const ITEM = '^Q[1-9][0-9]*$';

/** The `highway` values one walks along beside a road rather than on it: a pavement where a road carries the name. */
const PATH_HIGHWAYS = `('footway', 'path', 'cycleway', 'bridleway', 'steps', 'corridor')`;

/** What is drawn beside a street rather than as it, though it carries its name or its item. */
const BESIDE = `('sidewalk', 'crossing', 'traffic_island')`;

/**
 * The records whose place takes a street's line: `$1` is Squares & streets,
 * admitted in the kind, passed or waiting (ADR-0235), and known by an item.
 */
function streetRecordsSql(alias: string): string {
  return `${alias}.source_id = $1 AND ${alias}.type IN ${LINE_TYPES} AND ${membershipAdmittedInKindSql(alias)}
          AND ${alias}.external_id ~ '${ITEM}'`;
}

/** The highway types a street's line is drawn with, as the statement's parameter `$2`. */
const STREET_TYPES = '$2::text[]';

/** The layer object `o` groups the ways of a street: its open linear members are the line. */
function streetRelationSql(o: string): string {
  return `(${o}.osm_type = 'R' AND COALESCE(${o}.tags->>'type', '') IN ('route', 'street', 'associatedStreet'))`;
}

/** The layer object `o` is a way or an area of a street itself, not a thing drawn beside it. */
function streetWaySql(o: string): string {
  return `((${o}.osm_type = 'W' OR COALESCE(${o}.tags->>'type', '') = 'multipolygon')
           AND (COALESCE(${o}.tags->>'highway', '') = ANY(${STREET_TYPES}) OR ${o}.tags ? 'area:highway')
           AND COALESCE(${o}.tags->>'footway', '') NOT IN ${BESIDE})`;
}

/** The layer object `o` draws a street: its relation, or one of its ways or areas. */
const drawsAStreetSql = (o: string) => `(${streetRelationSql(o)} OR ${streetWaySql(o)})`;

/**
 * Every street's line as the layer in place draws it, keyed by record: the
 * statement the writer runs, over every street, or with `scope` over those of
 * some places only (#3293). `$1` is the source, `$2` the street highway
 * types, `$3` the reach in metres, `$4` the gap in degrees. The reach is
 * measured from the place's coordinate, else from the point it would take
 * back, else from its pin, as a bridge's is (`linesSql`). The items are
 * handed to the layer's indexes as one array, as the bridges' are. With
 * `live`, the shapes read live, the parameter of that number, stand in for
 * the layer's points (ADR-0278).
 */
function streetLinesSql(scope: string, live?: number): string {
  const geom = live ? liveShapeSql('o') : 'o.geom';
  const shapes = live ? liveShapesJoinSql('o', live) : '';
  return `
  WITH streets AS MATERIALIZED (
    SELECT m.id AS record_id, m.external_id AS item,
           COALESCE(e.location, place_reference_point(e.id, e.claimed_location), e.pin) AS location
      FROM ${MEMBERSHIPS} m JOIN experiences e ON e.id = m.experience_id
     WHERE ${streetRecordsSql('m')} AND e.merged_into_id IS NULL AND ${scope}),
  carried AS (
    SELECT s.record_id, s.location, o.osm_type, o.osm_id, o.tags, ${geom} AS geom, true AS tagged
      FROM streets s JOIN osm_objects o ON o.wikidata = s.item ${shapes}
     WHERE o.wikidata = ANY(ARRAY(SELECT item FROM streets))
    UNION
    SELECT s.record_id, s.location, o.osm_type, o.osm_id, o.tags, ${geom}, o.wikidata IS NOT DISTINCT FROM s.item
      FROM streets s JOIN osm_objects o ON o.street_item = s.item ${shapes}
     WHERE o.street_item = ANY(ARRAY(SELECT item FROM streets))),
  own AS (
    SELECT c.record_id, c.location, c.geom, c.tagged,
           CASE c.osm_type WHEN 'W' THEN 'way/' ELSE 'relation/' END || c.osm_id AS ref,
           CASE WHEN ${streetRelationSql('c')} THEN 'relation'
                WHEN ${streetWaySql('c')} THEN 'way' END AS what,
           COALESCE(c.tags->>'highway' IN ${PATH_HIGHWAYS}, false) AS path
      FROM carried c),
  pieces AS (
    SELECT own.record_id, own.location, own.ref, own.tagged, own.path, piece.geom
      FROM own CROSS JOIN LATERAL (
        SELECT line.geom FROM ST_Dump(ST_CollectionExtract(own.geom, 2)) line
         WHERE own.what = 'way' OR NOT ST_IsClosed(line.geom)
        UNION ALL
        SELECT ST_ExteriorRing(area.geom) FROM ST_Dump(ST_CollectionExtract(own.geom, 3)) area
         WHERE own.what = 'way'
      ) piece
     WHERE own.what IS NOT NULL),
  chosen AS (
    SELECT p.* FROM pieces p
     WHERE p.tagged OR NOT p.path
        OR NOT EXISTS (SELECT 1 FROM pieces road WHERE road.record_id = p.record_id AND NOT road.path)),
  grouped AS (
    SELECT chosen.*,
           ST_ClusterDBSCAN(ST_Scale(chosen.geom, cosd(ST_Y(chosen.location)), 1), eps := $4, minpoints := 1)
             OVER (PARTITION BY chosen.record_id) AS street
      FROM chosen),
  near AS (
    SELECT DISTINCT grouped.record_id, grouped.street FROM grouped
     WHERE ST_DWithin(grouped.geom::geography, grouped.location::geography, $3))
  SELECT grouped.record_id,
         ST_LineMerge(ST_UnaryUnion(ST_Collect(grouped.geom))) AS geom,
         array_agg(DISTINCT grouped.ref ORDER BY grouped.ref) AS object_refs,
         NULL::text AS tag_read
    FROM grouped JOIN near USING (record_id, street)
   GROUP BY grouped.record_id`;
}

/**
 * The street rules the layer was cut by (`STREET_HIGHWAYS`, `STREET_REACH_M`,
 * `layerStreets.ts`): the highway types a street's line is drawn with, and how
 * far from the place's point its line may be found. The build hands them in, so
 * the reader stays clear of the cut's own module.
 */
export interface StreetCut {
  highways: readonly string[];
  reachM: number;
}

/**
 * Write the line of every street and promenade the layer in place draws,
 * current to `layerInstant` and read by the rules it was cut by (`cut`): a line where the layer draws one, none where it
 * no longer does, the kind refuses the place or the record is no longer of a
 * line type. A refused record whose place another kind admits is left as it
 * stands, its line the one last read (ADR-0236). With `places`, only those
 * places' streets are read and written (#3293): what a run's after-step reads
 * for the places it created or moved. A line read live for an item the layer
 * was not cut for stands until a build cuts it (`liveViewStandsSql`). Answers the places whose line changed;
 * placing them is `placedByLines`'s after a build, as for the bridges, and
 * the after-step's for the places it read.
 */
export function writeStreetLines(layerInstant: Date, cut: StreetCut, places?: readonly number[]): Promise<ViewsWritten> {
  return writeRecordViews(pool, {
    role: 'line',
    viewsSql: streetLinesSql(places ? placesScopeSql('m', 5) : 'TRUE'),
    ownedSql: `SELECT r.id FROM ${MEMBERSHIPS} r
                WHERE r.source_id = $1 AND r.kind_id IS NOT NULL AND NOT ${refusedKeepsGroundSql('r')}
                  AND NOT (${streetRecordsSql('r')} AND ${liveViewStandsSql('r', 'line', drawsAStreetSql)})
                  AND ${places ? placesScopeSql('r', 5) : 'TRUE'}`,
    params: [SQUARES_SOURCE_ID, [...cut.highways], cut.reachM, STREET_GAP_DEG, ...(places ? [[...places]] : [])],
    door: 'local',
    readAt: layerInstant,
  });
}

/** The objects that draw the street or promenade of one of `places` and that the layer holds as a point only. */
export function pointOnlyStreetObjects(cut: StreetCut, places: readonly number[]): Promise<PointOnlyObject[]> {
  return pointOnlyObjects(places, streetRecordsSql, drawsAStreetSql, [SQUARES_SOURCE_ID, [...cut.highways]]);
}

/** Write the lines of the streets in `live`, by the rules of `cut`, their objects' shapes read live through QLever at `readAt` (ADR-0278). */
export function writeLiveStreetLines(live: LiveRead, cut: StreetCut, readAt: Date): Promise<ViewsWritten> {
  return writeRecordViews(pool, {
    role: 'line',
    viewsSql: streetLinesSql(recordsScopeSql('m', 5), 6),
    ownedSql: `SELECT r.id FROM ${MEMBERSHIPS} r WHERE ${streetRecordsSql('r')} AND ${recordsScopeSql('r', 5)}`,
    params: [SQUARES_SOURCE_ID, [...cut.highways], cut.reachM, STREET_GAP_DEG, [...live.records], liveShapesParam(live.shapes)],
    door: 'qlever',
    readAt,
  });
}

/**
 * The statement that lists the items of the streets and promenades Squares &
 * streets admits, passed or waiting (ADR-0235): `$1` is the source. A rule
 * of the cut, so the layer's digest reads it (`layerRules.ts`).
 */
export const STREET_LINED_ITEMS_SQL = `
  SELECT DISTINCT m.external_id AS item FROM ${MEMBERSHIPS} m WHERE ${streetRecordsSql('m')} ORDER BY 1`;

/** The items of the streets and promenades Squares & streets admits: the objects the layer keeps whole for their line (ADR-0240). */
export async function streetLinedItems(): Promise<string[]> {
  const result = await pool.query<{ item: string }>(STREET_LINED_ITEMS_SQL, [SQUARES_SOURCE_ID]);
  return result.rows.map(row => row.item);
}
