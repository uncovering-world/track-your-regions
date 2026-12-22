/**
 * The objects the OpenStreetMap layer in place holds as a point only, and
 * their shapes read live (#3293, ADR-0278).
 *
 * The layer keeps every object with a Wikidata item and all its tags, but its
 * shape only for the items it was cut for (`drawnItems`,
 * `services/dumps/osm/layerSelection.ts`): a bridge, a street or a square a
 * run admits after the cut stands in it as a way or a relation with a point.
 * Such an object is told by exactly that, so its shape alone is asked live and
 * laid over the layer's point, and the statement that reads the layer reads
 * the place by its own rules, unchanged. Each reader says which records it
 * reads and which objects draw one (`pathWriter.ts`,
 * `services/sync/osm/streetLines.ts`, `siteOutlines.ts`); this module holds
 * what they share, and `services/sync/osm/liveOutlines.ts` asks.
 */

import { pool } from './index.js';
import { MEMBERSHIPS } from './membership.js';
import { placesScopeSql, type ViewRole } from './recordGeometryWriter.js';

/** A way or a relation as the layer keys it; the id as text, since a bigint is. */
export interface OsmObjectKey {
  osmType: 'W' | 'R';
  osmId: string;
}

/** An object that draws a record's outline or line, and that the layer holds as a point only. */
export interface PointOnlyObject extends OsmObjectKey {
  recordId: number;
  placeId: number;
}

/** An object's shape as it was read live. */
export interface LiveShape extends OsmObjectKey {
  wkt: string;
}

/** The records a live read decides, and the shapes read for them. */
export interface LiveRead {
  records: readonly number[];
  shapes: readonly LiveShape[];
}

/** The layer object `o` is a way or a relation held as a point: the layer was not cut for its item. */
export function pointOnlySql(o: string): string {
  return `(${o}.osm_type IN ('W', 'R') AND GeometryType(${o}.geom) = 'POINT')`;
}

/** The shapes read live, the parameter `$n` (`liveShapesParam`), joined to the layer object `o`. */
export function liveShapesJoinSql(o: string, n: number): string {
  return `LEFT JOIN jsonb_to_recordset($${n}::jsonb) AS live(osm_type text, osm_id bigint, wkt text)
            ON live.osm_type = ${o}.osm_type AND live.osm_id = ${o}.osm_id`;
}

/** The shape of the layer object `o` under `liveShapesJoinSql`: the one read live, else the layer's. */
export function liveShapeSql(o: string): string {
  return `COALESCE(ST_GeomFromText(live.wkt, 4326), ${o}.geom)`;
}

/** The shapes as `liveShapesJoinSql` reads them. */
export function liveShapesParam(shapes: readonly LiveShape[]): string {
  return JSON.stringify(shapes.map(shape => ({ osm_type: shape.osmType, osm_id: shape.osmId, wkt: shape.wkt })));
}

/** The condition that keeps a live read to the records `$n` names: a place's other records are not its to decide. */
export function recordsScopeSql(record: string, n: number): string {
  return `${record}.id = ANY($${n}::int[])`;
}

/**
 * The record `record` holds a view of `role` read live, and the layer still
 * holds a point for an object that draws it (`draws`): the layer cannot say
 * what that view is, so a read of the layer leaves it as it stands until a
 * build cuts the item. Asked of the records the reader reads alone: no build
 * cuts the item of a refused one, whose view goes as any refused one's does. A CASE, so the layer is looked into only for the few
 * records with such a view, one item at a time.
 */
export function liveViewStandsSql(record: string, role: ViewRole, draws: (o: string) => string): string {
  return `(CASE WHEN EXISTS (SELECT 1 FROM record_geometries held
                              WHERE held.record_id = ${record}.id AND held.role = '${role}' AND held.door <> 'local')
                THEN EXISTS (SELECT 1 FROM osm_objects kept
                              WHERE kept.wikidata = ${record}.external_id AND ${pointOnlySql('kept')} AND ${draws('kept')})
                ELSE false END)`;
}

/**
 * The objects the layer holds as a point only among those that draw a record
 * of `places`: the records `records` accepts, with `params` its parameters,
 * and the objects `draws` accepts. The items are handed to the layer's item
 * index as one array, as the readers hand theirs.
 */
export async function pointOnlyObjects(
  places: readonly number[], records: (alias: string) => string, draws: (o: string) => string, params: readonly unknown[],
): Promise<PointOnlyObject[]> {
  const result = await pool.query<{ record_id: number; place_id: number; osm_type: 'W' | 'R'; osm_id: string }>(
    `WITH asked AS MATERIALIZED (
       SELECT m.id AS record_id, m.experience_id AS place_id, m.external_id AS item
         FROM ${MEMBERSHIPS} m
        WHERE ${records('m')} AND ${placesScopeSql('m', params.length + 1)})
     SELECT asked.record_id, asked.place_id, o.osm_type, o.osm_id
       FROM asked JOIN osm_objects o ON o.wikidata = asked.item
      WHERE o.wikidata = ANY(ARRAY(SELECT item FROM asked)) AND ${pointOnlySql('o')} AND ${draws('o')}
      ORDER BY asked.record_id, o.osm_type, o.osm_id`,
    [...params, [...places]],
  );
  return result.rows.map(row => ({ recordId: row.record_id, placeId: row.place_id, osmType: row.osm_type, osmId: row.osm_id }));
}
