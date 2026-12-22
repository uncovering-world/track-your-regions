/**
 * The lines of a source that draws lines (ADR-0207, ADR-0212): a bridge, a
 * tunnel, a causeway, a dam or an aqueduct drawn from the OpenStreetMap layer,
 * held on the source's record of the place (`record_geometries`, ADR-0232
 * decision 2). The place shows one source's line in `experiences.path`, which
 * places it in every leaf it crosses. This module says which places take a
 * line, so the layer keeps whole the objects it reads (`drawnItems`,
 * `layerSelection.ts`), and reads them; `recordGeometryWriter.ts` writes them.
 *
 * A place takes a line when a kind that draws lines admits it, passed by a
 * curator or still waiting for one (ADR-0235): today
 * Bridges & engineering marvels, whose records know a place by its Wikidata
 * item. Its line is read after each layer swap, in one statement, from the
 * ways and relations that carry its item within `LINE_REACH_M` of its point
 * and draw the structure itself (`drawsTheStructureSql`): a closed way or an
 * area gives its outer ring, the rest their lines, merged into as few lines
 * as they make. A record whose objects are gone, or that its kind refuses,
 * holds no line, unless another kind admits its place: a refused record is read
 * for none, so the layer keeps none of its objects whole, and it keeps the line
 * already read for it while that kind admits the place (ADR-0236).
 */

import { pool } from './index.js';
import {
  liveShapesJoinSql, liveShapeSql, liveShapesParam, liveViewStandsSql, pointOnlyObjects, recordsScopeSql,
  type LiveRead, type PointOnlyObject,
} from './liveShapes.js';
import { membershipAdmittedInKindSql, MEMBERSHIPS, refusedKeepsGroundSql } from './membership.js';
import { hasPinSql } from './readerPredicates.js';
import { placesScopeSql, writeRecordViews, type ViewsWritten } from './recordGeometryWriter.js';

/** How far from a place's point an object carrying its item may lie and still be its line: the Øresund Bridge's ways run 4 km from its point. */
export const LINE_REACH_M = 5000;

/** A Wikidata item as a record of a Wikidata source holds it. */
const ITEM = '^Q[1-9][0-9]*$';

/**
 * The records whose place takes a line, from the source `$1`: admitted in its
 * kind (`membershipAdmittedInKindSql`), and known by an item. An arrival still
 * waiting for a curator takes its line too, so the card that asks about it
 * shows the curator the bridge on the ground (ADR-0235); a refused one, by
 * the kind's rule or a curator's no, takes none.
 */
function linedRecordsSql(alias: string): string {
  return `${alias}.source_id = $1 AND ${membershipAdmittedInKindSql(alias)} AND ${alias}.external_id ~ '${ITEM}'`;
}

/**
 * The layer object `o` draws the structure itself, not a thing the item also
 * names: a way that is a highway, a railway, a dam or a bridge; an area
 * relation that is one of those; and a route or a tunnel relation, whose ways
 * are the line through (the Channel Tunnel's railway route). A bridge
 * relation is left out, since its members include what passes under the
 * bridge: Charles Bridge's names 40 km of the Vltava. So are a site relation
 * (Hoover Dam's groups its power station and visitor centre), a street
 * relation's houses, a pipeline laid on a bridge, and the reservoir behind a
 * dam: Katse Dam's lies 24 m from its point, and its 198 km of shore would put
 * the dam in every district around the lake.
 */
function drawsTheStructureSql(o: string): string {
  const structure = `(${o}.tags ? 'highway' OR ${o}.tags ? 'railway' OR ${o}.tags->>'waterway' = 'dam'
                      OR ${o}.tags->>'man_made' = 'bridge')`;
  return `((${o}.osm_type = 'W' AND ${structure})
           OR (${o}.osm_type = 'R' AND ${o}.tags->>'type' = 'multipolygon' AND ${structure})
           OR (${o}.osm_type = 'R' AND ${o}.tags->>'type' IN ('route', 'tunnel')))`;
}

/**
 * Every record's line as the layer in place draws it, keyed by record: the
 * statement the writer runs, over every record, or with `scope` over those of
 * some places only (#3293). `$1` is the source, `$2` the reach in metres.
 * The reach is measured from the place's coordinate, or, where its own line
 * took the coordinate away (the Øresund Bridge, ADR-0218 decision 5), from
 * the point it would take back (`place_reference_point()`,
 * `db/init/08-ground.sql`). Its pin, which stands on the line being tested,
 * is the reach only for a place that has neither, so a run never takes away
 * the line of a place it reports no point for. The objects are named as a
 * person quotes them (`way/4815559`), for the line's ODbL credit (ADR-0059).
 * The items are also handed to the layer's item index as one array: over the
 * thousand-odd records of a kind with its arrivals, the planner otherwise
 * merges the records with the whole index: 18 s against 57 ms on the
 * development layer. With `live`, the objects' shapes read live, the
 * parameter of that number, stand in for the layer's points (ADR-0278).
 */
function linesSql(scope: string, live?: number): string {
  return `
  WITH lined AS MATERIALIZED (
    SELECT m.id AS record_id, m.external_id AS item,
           COALESCE(e.location, place_reference_point(e.id, e.claimed_location), e.pin) AS location
      FROM ${MEMBERSHIPS} m JOIN experiences e ON e.id = m.experience_id
     WHERE ${linedRecordsSql('m')} AND ${hasPinSql('e')} AND e.merged_into_id IS NULL AND ${scope}),
  drawn AS (
    SELECT lined.record_id,
           CASE o.osm_type WHEN 'N' THEN 'node/' WHEN 'W' THEN 'way/' ELSE 'relation/' END || o.osm_id AS ref,
           ${live ? liveShapeSql('o') : 'o.geom'} AS geom
      FROM lined JOIN osm_objects o ON o.wikidata = lined.item ${live ? liveShapesJoinSql('o', live) : ''}
     WHERE o.wikidata = ANY(ARRAY(SELECT item FROM lined))
       AND ${drawsTheStructureSql('o')}
       AND ST_DWithin((${live ? liveShapeSql('o') : 'o.geom'})::geography, lined.location::geography, $2)),
  pieces AS (
    SELECT drawn.record_id, drawn.ref, piece.geom
      FROM drawn CROSS JOIN LATERAL (
        SELECT line.geom FROM ST_Dump(ST_CollectionExtract(drawn.geom, 2)) line
        UNION ALL
        SELECT ST_ExteriorRing(area.geom) FROM ST_Dump(ST_CollectionExtract(drawn.geom, 3)) area
      ) piece)
  SELECT pieces.record_id,
         ST_LineMerge(ST_UnaryUnion(ST_Collect(pieces.geom))) AS geom,
         array_agg(DISTINCT pieces.ref ORDER BY pieces.ref) AS object_refs,
         NULL::text AS tag_read
    FROM pieces
   GROUP BY pieces.record_id`;
}

/**
 * The statement that lists the items of the places the source `$1` draws a
 * line for. A rule of the cut, so the layer's digest reads it (`layerRules.ts`).
 */
export const LINED_ITEMS_SQL = `SELECT DISTINCT m.external_id AS item FROM ${MEMBERSHIPS} m WHERE ${linedRecordsSql('m')} ORDER BY 1`;

/** The items of the places the source `sourceId` draws a line for: the objects the layer keeps whole for them (ADR-0212, ADR-0235). */
export async function linedItems(sourceId: number): Promise<string[]> {
  const result = await pool.query<{ item: string }>(LINED_ITEMS_SQL, [sourceId]);
  return result.rows.map(row => row.item);
}

/**
 * Write the line of every record of the source `sourceId`, from the layer in
 * place, current to `layerInstant`: a line where the layer draws one, none
 * where it no longer does or the kind refuses the place. A refused record
 * whose place another kind admits is left as it stands, its line the one last
 * read (ADR-0236). With `places`, only those places' records are read and
 * written (#3293): what a run's after-step reads for the places it created
 * or moved, which it then places itself. A line read live for an item the
 * layer was not cut for stands until a build cuts it (`liveViewStandsSql`). Every line
 * the source holds is stamped with the layer it was read from, and the places
 * whose line changed (a new one, another, or none any more) are answered. The
 * statement commits on its own; the build then places every place
 * `placedByLines` names, so a build stopped in between leaves nothing the
 * next one does not place.
 */
export function writeLines(sourceId: number, layerInstant: Date, places?: readonly number[]): Promise<ViewsWritten> {
  return writeRecordViews(pool, {
    role: 'line',
    viewsSql: linesSql(places ? placesScopeSql('m', 3) : 'TRUE'),
    ownedSql: `SELECT r.id FROM ${MEMBERSHIPS} r
                WHERE r.source_id = $1 AND r.kind_id IS NOT NULL AND NOT ${refusedKeepsGroundSql('r')}
                  AND NOT (${linedRecordsSql('r')} AND ${liveViewStandsSql('r', 'line', drawsTheStructureSql)})
                  AND ${places ? placesScopeSql('r', 3) : 'TRUE'}`,
    params: [sourceId, LINE_REACH_M, ...(places ? [[...places]] : [])],
    door: 'local',
    readAt: layerInstant,
  });
}

/** The objects that draw a line of the source `sourceId` for one of `places` and that the layer holds as a point only. */
export function pointOnlyLineObjects(sourceId: number, places: readonly number[]): Promise<PointOnlyObject[]> {
  return pointOnlyObjects(places, linedRecordsSql, drawsTheStructureSql, [sourceId]);
}

/** Write the lines of the records of the source `sourceId` in `live`, their objects' shapes read live through QLever at `readAt` (ADR-0278). */
export function writeLiveLines(sourceId: number, live: LiveRead, readAt: Date): Promise<ViewsWritten> {
  return writeRecordViews(pool, {
    role: 'line',
    viewsSql: linesSql(recordsScopeSql('m', 3), 4),
    ownedSql: `SELECT r.id FROM ${MEMBERSHIPS} r
                WHERE ${linedRecordsSql('r')} AND ${recordsScopeSql('r', 3)}`,
    params: [sourceId, LINE_REACH_M, [...live.records], liveShapesParam(live.shapes)],
    door: 'qlever',
    readAt,
  });
}

/**
 * The places whose regions a line decides, which each build places again
 * (ADR-0212): every place that holds a line, and every place a line may have
 * placed before: an `experience_shape_regions` row of basis `line`, or of
 * basis `nearest`, which a line's end on no leaf and a line no leaf holds
 * write (ADR-0252). The second set holds a place whose line is gone and whose
 * regions still carry it; a coordinate's `nearest` row named with it is placed
 * where it stands. A build
 * stopped between writing the lines and placing them leaves both sets as
 * they were, so the next build places what the stopped one did not, though
 * no line changes then.
 */
export async function placedByLines(): Promise<number[]> {
  const result = await pool.query<{ id: number }>(
    `SELECT e.id FROM experiences e WHERE e.path IS NOT NULL
     UNION
     SELECT esr.experience_id FROM experience_shape_regions esr WHERE esr.basis IN ('line', 'nearest')
     ORDER BY 1`,
  );
  return result.rows.map(row => row.id);
}
