/**
 * The outline of an object a curator named (#2471, ADR-0354), read from its
 * own service, never from the curator's browser: the preview draws what this
 * answers and the save reads it again.
 *
 * An OpenStreetMap way or relation is read off the layer in place where that
 * holds its shape, which asks nobody, else by one question to the QLever
 * mirror. A Commons map file is read through Commons' Action API, and taken
 * only under a licence that lets us show it with a credit
 * (`@tyr/shared/outlineCredits`). Each service is asked once at the address
 * its own reader names, with a time limit, a limit on the answer's size and no
 * redirect followed.
 *
 * What comes is somebody else's data: PostGIS repairs it, only its polygons are
 * kept, and a shape past `OUTLINE_VERTICES`, off the globe or too intricate to
 * repair in time is refused in words the curator reads.
 */

import { outlineLicence } from '@tyr/shared/outlineCredits';
import { userAgent } from '../../config/userAgent.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import type { ViewDoor } from '../../db/recordGeometryWriter.js';
import { createError, failure } from '../../middleware/errorHandler.js';
import { askCommonsMap, plainWikitext, type CommonsMapData } from '../commonsMap.js';
import { layerCurrentTo } from '../dumps/osm/layerTables.js';
import { ANSWER_MEGABYTES } from '../outsideAnswer.js';
import { askQleverOnce, osmObjectQuery } from '../sync/osm/qleverOsm.js';
import { outlineObjectOf, type OutlineObject } from './outlineObject.js';

/** The most vertices an outline is taken with: nearly twice the largest the catalogue holds, a lake's 133,023. */
export const OUTLINE_VERTICES = 250_000;
/** How long OpenStreetMap's mirror is waited on while a curator looks at the dialog. */
const OSM_WAIT_S = 20;
/** How long the database may work on one shape. */
const SHAPE_MS = 15_000;
const NAME_MAX = 200;

/** An outline as it was read: where from, under what licence, and its shape. */
export interface NamedOutline {
  origin: OutlineObject['origin'];
  /** `way/1155256213`, `Data:Ayutthaya.map`. */
  ref: string;
  /** What its service calls it, the English name first; null where it names it nothing. */
  name: string | null;
  /** The code of the licence a Commons file states; null for OpenStreetMap's. */
  licence: string | null;
  door: ViewDoor;
  readAt: Date;
  /** The polygons as one multipolygon in longitude and latitude, as PostGIS writes it (hex EWKB). */
  geom: string;
}

/** What a service answered of an object, its shapes as text PostGIS reads: well-known text, GeoJSON or hex EWKB. */
type Answered = Pick<NamedOutline, 'name' | 'licence' | 'door' | 'readAt'> & { shapes: string[] };

const unfit = (message: string) => createError(message, 422);
const nameOf = (...names: unknown[]): string | null => {
  const named = names.find((name): name is string => typeof name === 'string' && name.trim() !== '');
  return named === undefined ? null : named.trim().slice(0, NAME_MAX);
};

/** The way or relation as the layer in place draws it, or null where it holds none or only its point. */
async function layerOutline(osmType: 'W' | 'R', osmId: string): Promise<Answered | null> {
  const readAt = await layerCurrentTo();
  if (readAt === null) return null;
  const { rows: [held] } = await pool.query<{ geom: string; name: string | null; name_en: string | null }>(
    `SELECT encode(ST_AsEWKB(geom), 'hex') AS geom, tags->>'name' AS name, tags->>'name:en' AS name_en
       FROM osm_objects WHERE osm_type = $1 AND osm_id = $2::bigint AND ST_Dimension(geom) = 2`,
    [osmType, osmId],
  );
  return held ? { name: nameOf(held.name_en, held.name), licence: null, door: 'local', readAt, shapes: [held.geom] } : null;
}

async function osmOutline(object: Extract<OutlineObject, { origin: 'osm' }>): Promise<Answered> {
  const held = await layerOutline(object.osmType, object.osmId);
  if (held) return held;
  let rows;
  try {
    rows = await askQleverOnce(osmObjectQuery(object, OSM_WAIT_S), ANSWER_MEGABYTES.curatorOutline);
  } catch (error) {
    console.error('[Outline] OpenStreetMap was not read for %s:', object.ref, error);
    throw failure('OpenStreetMap did not give this outline. Try again in a few minutes.', 502);
  }
  const wkt = rows[0]?.wkt?.value;
  if (!wkt) throw createError(`OpenStreetMap has no ${object.ref}. Check the number.`, 404);
  return { name: nameOf(rows[0].nameEn?.value, rows[0].name?.value), licence: null, door: 'qlever', readAt: new Date(), shapes: [wkt] };
}

/** The polygons a map file holds, as GeoJSON geometries: of a collection of features, one feature or one geometry. */
function polygonsOf(node: unknown, depth = 0): object[] {
  if (typeof node !== 'object' || node === null || depth > 4) return [];
  const { type, features, geometry, geometries } = node as Record<string, unknown>;
  if (type === 'Polygon' || type === 'MultiPolygon') return [node];
  if (Array.isArray(features)) return features.flatMap(feature => polygonsOf(feature, depth + 1));
  if (Array.isArray(geometries)) return geometries.flatMap(one => polygonsOf(one, depth + 1));
  return polygonsOf(geometry, depth + 1);
}

/** The licence a map file states, where an outline may be shown under it. */
function licenceOf(map: CommonsMapData): string {
  const stated = typeof map.license === 'string' ? map.license.trim() : '';
  if (stated === '') throw unfit('This file states no licence, so its outline cannot be shown.');
  if (outlineLicence(stated) === null) {
    throw unfit(`This file is under ${stated.slice(0, 40)}, which does not let us show its outline.`);
  }
  return stated;
}

async function commonsOutline({ file }: Extract<OutlineObject, { origin: 'commons' }>): Promise<Answered> {
  const read = await askCommonsMap(file, {
    userAgent: userAgent(), logPrefix: '[Outline]', megabytes: ANSWER_MEGABYTES.curatorOutline,
  });
  if (read === 'unread') throw failure('Wikimedia Commons did not give this file. Try again in a few minutes.', 502);
  if (read.map === null) throw createError('Commons has no map file of that name. Check its spelling.', 404);
  const licence = licenceOf(read.map);
  const described = read.map.description as { en?: unknown } | undefined;
  const name = nameOf(described?.en);
  return {
    name: name === null ? null : nameOf(plainWikitext(name)), licence, door: 'commons', readAt: new Date(),
    shapes: polygonsOf(read.map.data).map(polygon => JSON.stringify(polygon)),
  };
}

/** Whether the database refused the shape itself: text that is no geometry, one it cannot repair, or its time ran out. */
function shapeRefused(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && (/^(22|XX)/.test(code) || code === '57014');
}

/** The polygons of `shapes` as one repaired multipolygon; a refusal in words where they make none. */
async function shapedOutline(shapes: readonly string[]): Promise<string> {
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN READ ONLY');
    await client.query(`SET LOCAL statement_timeout = ${SHAPE_MS}`);
    // CASE keeps the repair from a shape the counts beside it refuse. Each polygon is repaired by itself and
    // then joined: a repair of them together reads a precinct drawn inside its site as a hole in it.
    const { rows: [shaped] } = await client.query<{ vertices: number | null; on_globe: boolean | null; geom: string | null }>(
      `WITH raw AS MATERIALIZED (
         SELECT ST_Collect(ST_SetSRID(ST_Force2D(shape::geometry), 4326)) AS geom FROM unnest($1::text[]) shape),
       sized AS MATERIALIZED (
         SELECT geom, ST_NPoints(geom) AS vertices,
                ST_XMin(geom) >= -180 AND ST_XMax(geom) <= 180 AND ST_YMin(geom) >= -90 AND ST_YMax(geom) <= 90 AS on_globe
           FROM raw),
       repaired AS MATERIALIZED (
         SELECT vertices, on_globe, CASE WHEN vertices <= $2 AND on_globe THEN
                  (SELECT ST_CollectionExtract(ST_UnaryUnion(ST_Collect(ST_CollectionExtract(ST_MakeValid(piece.geom), 3))), 3)
                     FROM ST_Dump(sized.geom) piece) END AS geom
           FROM sized)
       SELECT vertices, on_globe,
              CASE WHEN ST_Area(geom::geography) > 0 THEN encode(ST_AsEWKB(ST_Multi(geom)), 'hex') END AS geom
         FROM repaired`,
      [shapes, OUTLINE_VERTICES],
    );
    unusable = await rollbackQuietly(client);
    if ((shaped.vertices ?? 0) > OUTLINE_VERTICES) {
      throw unfit(`This outline has more than ${OUTLINE_VERTICES.toLocaleString('en-US')} points. Name a simpler one.`);
    }
    if (shaped.on_globe === false) throw unfit('This outline has points off the globe, so it cannot be drawn.');
    if (shaped.geom === null) throw unfit('This is a line or a point, not an area. Name an object that encloses the place.');
    return shaped.geom;
  } catch (error) {
    unusable = await rollbackQuietly(client);
    if (!shapeRefused(error)) throw error;
    console.warn('[Outline] A shape was refused by the database: %s', (error as Error).message);
    throw unfit('The shape of this outline is broken, so it cannot be drawn.');
  } finally {
    client.release(unusable);
  }
}

/** The outline of the object `typed` names; a refusal in the curator's words where it names none that can be shown. */
export async function readNamedOutline(typed: string): Promise<NamedOutline> {
  const object = outlineObjectOf(typed);
  if (typeof object === 'string') throw createError(object, 400);
  const { shapes, ...answered } = object.origin === 'osm' ? await osmOutline(object) : await commonsOutline(object);
  return { origin: object.origin, ref: object.ref, ...answered, geom: await shapedOutline(shapes) };
}
