/**
 * The lines of the bridges and streets, and the outlines of the squares, that
 * the OpenStreetMap layer in place was not cut for, read live (#3293,
 * ADR-0278): a run that admits one gives it its line at once, rather than at
 * the layer's next build.
 *
 * Which objects those are is read off the layer (`db/liveShapes.ts`), and
 * only their shapes are asked of the QLever mirror, by the object's own
 * address, a batch at a time with a pause between. What a line or an outline
 * is stays the readers' own rule (`db/pathWriter.ts`, `streetLines.ts`,
 * `siteOutlines.ts`). A run that admits nothing new asks nothing, since the
 * layer was cut for the rest. The answers are kept as the views they become,
 * and not in the day's cache besides.
 *
 * A place is written only where every one of its objects was answered, so
 * half a street is never drawn as the street. The rest wait for the layer's
 * next build, which cuts them: an object the map no longer holds, and
 * whatever was left when the mirror stopped answering.
 */

import type { LiveRead, LiveShape, OsmObjectKey, PointOnlyObject } from '../../../db/liveShapes.js';
import { pointOnlyLineObjects, writeLiveLines } from '../../../db/pathWriter.js';
import type { ViewsWritten } from '../../../db/recordGeometryWriter.js';
import { STREET_HIGHWAYS, STREET_REACH_M } from '../../dumps/osm/layerStreets.js';
import { BRIDGES_SOURCE_ID } from '../bridges/source.js';
import { WaitBudget } from '../sourceRetry.js';
import { delay, SPARQL_DELAY_MS } from '../wikidataUtils.js';
import { osmShapesOf, osmShapesQuery, qleverOsmDoor } from './qleverOsm.js';
import { OSM_BATCH, type OsmDoor } from './readOsmObjects.js';
import { pointOnlySquareObjects, writeLiveSquareOutlines } from './siteOutlines.js';
import { pointOnlyStreetObjects, writeLiveStreetLines } from './streetLines.js';

/** The street rules, as the layer is cut by them. */
export const STREET_CUT = { highways: STREET_HIGHWAYS, reachM: STREET_REACH_M };

/** How long one read may wait on a mirror that is down or busy, in all: the next build reads what it did not. */
const LIVE_WAIT_BUDGET_MS = 120_000;

/** Who asks: told what the read waits for, and asked whether it was cancelled. */
export interface LiveAsker {
  cancel: boolean;
  statusMessage: string;
}

/** The mirror's door for one read. */
export function liveDoor(asker: LiveAsker): Pick<OsmDoor, 'send'> {
  return qleverOsmDoor(asker, new WaitBudget(LIVE_WAIT_BUDGET_MS), '[Outlines]');
}

/** What one live read did. */
export interface LiveOutlinesRead {
  /** The squares whose outline was added, changed or removed. */
  squares: number[];
  /** The bridges, streets and promenades whose line was added, changed or removed. */
  lines: number[];
  /** The places left for the layer's next build: their objects were not all answered, or what was answered could not be written. */
  waiting: number[];
}

/** One reader: the objects it lacks a shape for, and the writer of what they draw. */
interface LiveReader {
  what: 'lines' | 'squares';
  objects: PointOnlyObject[];
  write: (live: LiveRead, readAt: Date) => Promise<ViewsWritten>;
}

const keyOf = (object: OsmObjectKey) => `${object.osmType}${object.osmId}`;

/** The objects in batches of at most `OSM_BATCH`, each once. */
function batchesOf(objects: readonly PointOnlyObject[]): OsmObjectKey[][] {
  const named = [...new Map(objects.map(object => [keyOf(object), object])).values()];
  const batches: OsmObjectKey[][] = [];
  for (let i = 0; i < named.length; i += OSM_BATCH) batches.push(named.slice(i, i + OSM_BATCH));
  return batches;
}

/** The shapes the door answers for `objects`, up to the first batch it does not: a mirror that failed after its retries is not asked again. */
async function shapesOf(objects: readonly PointOnlyObject[], door: Pick<OsmDoor, 'send'>, pauseMs: number): Promise<Map<string, LiveShape>> {
  const shapes = new Map<string, LiveShape>();
  try {
    for (const [i, batch] of batchesOf(objects).entries()) {
      if (i > 0) await delay(pauseMs);
      for (const shape of osmShapesOf(await door.send(osmShapesQuery(batch)))) shapes.set(keyOf(shape), shape);
    }
  } catch (error) {
    console.warn('[Outlines] OpenStreetMap was not read live, and what is left waits for the next layer build: %s',
      error instanceof Error ? error.message : String(error));
  }
  return shapes;
}

/** What a reader can write whole: the records every object of which was answered, with their shapes. */
function wholeRead(reader: LiveReader, shapes: ReadonlyMap<string, LiveShape>): LiveRead {
  const lacking = new Set(reader.objects.filter(object => !shapes.has(keyOf(object))).map(object => object.recordId));
  const read = reader.objects.filter(object => !lacking.has(object.recordId));
  return {
    records: [...new Set(read.map(object => object.recordId))],
    shapes: [...new Map(read.map(object => [keyOf(object), shapes.get(keyOf(object))!])).values()],
  };
}

/**
 * The places whose view the reader's write changed, or null where it could not
 * be written: a shape the database cannot read must not cost the places the
 * layer drew their own placement, which follows this read.
 */
async function writtenBy(reader: LiveReader, live: LiveRead, readAt: Date): Promise<number[] | null> {
  if (live.records.length === 0) return [];
  try {
    return (await reader.write(live, readAt)).changed;
  } catch (error) {
    console.error('[Outlines] The shapes read live could not be written, and their places wait for the next layer build: %s',
      error instanceof Error ? error.message : String(error));
    return null;
  }
}

/**
 * Read live what the layer in place holds as a point only among the bridges,
 * streets and squares of `places`, and write their lines and outlines. A
 * mirror that does not answer fails nothing: its places are answered as
 * `waiting`.
 */
export async function readLiveOutlines(
  places: readonly number[], door: Pick<OsmDoor, 'send'>, pauseMs: number = SPARQL_DELAY_MS,
): Promise<LiveOutlinesRead> {
  const readers: LiveReader[] = [
    { what: 'lines', objects: await pointOnlyLineObjects(BRIDGES_SOURCE_ID, places), write: (live, at) => writeLiveLines(BRIDGES_SOURCE_ID, live, at) },
    { what: 'lines', objects: await pointOnlyStreetObjects(STREET_CUT, places), write: (live, at) => writeLiveStreetLines(live, STREET_CUT, at) },
    { what: 'squares', objects: await pointOnlySquareObjects(places), write: writeLiveSquareOutlines },
  ];
  const read: LiveOutlinesRead = { squares: [], lines: [], waiting: [] };
  const objects = readers.flatMap(reader => reader.objects);
  if (objects.length === 0) return read;
  const readAt = new Date();
  const shapes = await shapesOf(objects, door, pauseMs);
  for (const reader of readers) {
    const live = wholeRead(reader, shapes);
    const changed = await writtenBy(reader, live, readAt);
    const written = new Set(changed === null ? [] : live.records);
    read.waiting.push(...reader.objects.filter(object => !written.has(object.recordId)).map(object => object.placeId));
    read[reader.what].push(...(changed ?? []));
  }
  read.waiting = [...new Set(read.waiting)].sort((a, b) => a - b);
  return read;
}
