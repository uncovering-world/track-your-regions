/**
 * The outlines and lines of some places read from the OpenStreetMap layer in
 * place (#3293): the places a run created or moved, read as one of the steps
 * after the run (`controllers/admin/afterRun.ts`), so a place does not wait
 * for the layer's next build for an outline or a line the layer already
 * holds.
 *
 * The read is the layer build's (`outlinesFrom` and `linesFrom`,
 * `dumps/osm/layerBuild.ts`) kept to those places: the outline of each World
 * Heritage site and square among them (`writeSiteOutlines`), and of every part
 * of each serial site one of them is or is a part of (`readPartOutlines`),
 * with the parts following the outlines they stand on; the line of each
 * bridge (`writeLines`) and of each street and promenade (`writeStreetLines`)
 * among them, and the outline of each place OpenStreetMap maps away from its
 * point (`writeNamedOutlines`), by the rules the layer was cut by. Each write places the places
 * it changed at its commit (`settle_place_ground()`). A place outside them
 * keeps what it holds: a read over the whole world takes minutes on a busy
 * host, and is the layer build's.
 *
 * The layer draws only the items it was cut for (`drawnItems`): a bridge, a
 * street or a square admitted after the cut stands in it as a point, and its
 * line or outline is read live (`liveOutlines.ts`, ADR-0278). A part of a
 * serial site admitted after the cut takes its item's outline from the next
 * build.
 */

import { pool } from '../../../db/index.js';
import { writeLines } from '../../../db/pathWriter.js';
import { layerState } from '../../dumps/osm/layerTables.js';
import { BRIDGES_SOURCE_ID } from '../bridges/source.js';
import { readLiveOutlines, STREET_CUT } from './liveOutlines.js';
import { writeNamedOutlines } from './namedOutlines.js';
import { readPartOutlines } from './partOutlines.js';
import type { OsmDoor } from './readOsmObjects.js';
import { writeSiteOutlines } from './siteOutlines.js';
import { writeStreetLines } from './streetLines.js';

/** What one read of some places' outlines and lines did. */
export interface PlacesOutlinesRead {
  /** The World Heritage sites, the squares and the places mapped away from their point whose outline was added, changed or removed. */
  sites: number[];
  /** The parts of serial sites whose outline was added, changed or removed. */
  parts: number[];
  /** The bridges, streets and promenades whose line was added, changed or removed. */
  lines: number[];
  /** The bridges, streets and squares whose line or outline waits for the layer's next build: the live read could not give it. */
  waiting: number[];
}

/**
 * The instant the layer in place is current to, or null where no layer is
 * held: none was ever swapped in, or the one in place holds no object. A read
 * over a layer holding nothing would take every outline away.
 */
export async function layerHeld(): Promise<Date | null> {
  const state = await layerState();
  if (!state) return null;
  const objects = await pool.query('SELECT 1 FROM osm_objects LIMIT 1');
  return (objects.rowCount ?? 0) > 0 ? state.currentTo : null;
}

/**
 * Read the outlines and lines of the places `places` from the layer in place,
 * and let the parts among them follow theirs. What the layer holds as a point
 * only is read through `door`, after the layer, so a mirror that does not
 * answer leaves what the layer gave. Null where no layer is held, which reads nothing.
 */
export async function readPlacesOutlines(places: readonly number[], door: Pick<OsmDoor, 'send'>): Promise<PlacesOutlinesRead | null> {
  const currentTo = await layerHeld();
  if (!currentTo) return null;
  const sites = await writeSiteOutlines(currentTo, places);
  const parts = await readPartOutlines(currentTo, places);
  const bridges = await writeLines(BRIDGES_SOURCE_ID, currentTo, places);
  const streets = await writeStreetLines(currentTo, STREET_CUT, places);
  const named = await writeNamedOutlines(currentTo, places);
  const live = await readLiveOutlines(places, door);
  const outlined = [...new Set([...sites.changed, ...named.changed, ...live.squares])].sort((a, b) => a - b);
  const lines = [...new Set([...bridges.changed, ...streets.changed, ...live.lines])].sort((a, b) => a - b);
  return { sites: outlined, parts: parts.changed, lines, waiting: live.waiting };
}

/** A count and its noun, singular for one. */
const counted = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

/**
 * What the read of the places' outlines and lines did, as a clause of the
 * run's closing line: null where nothing changed, which says nothing.
 */
export function placesOutlinesSentence(read: PlacesOutlinesRead | null): string | null {
  if (read === null) return 'no OpenStreetMap layer is held, so the outlines and lines wait for its first build';
  const outlines = read.sites.length + read.parts.length;
  const lines = read.lines.length;
  const said = [...(outlines ? [counted(outlines, 'outline')] : []), ...(lines ? [counted(lines, 'line')] : [])];
  const waiting = read.waiting.length;
  const clauses = [
    ...(said.length ? [`${said.join(' and ')} read again from OpenStreetMap`] : []),
    ...(waiting ? [`${counted(waiting, 'place')} ${waiting === 1 ? 'waits' : 'wait'} for the next OpenStreetMap layer build, since ${waiting === 1 ? 'its' : 'their'} line or outline could not be read from OpenStreetMap`] : []),
  ];
  return clauses.length ? clauses.join('; ') : null;
}
