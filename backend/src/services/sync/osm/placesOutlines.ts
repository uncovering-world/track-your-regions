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
 * among them, by the rules the layer was cut by; then the places whose
 * outline or line changed and the parts that followed are placed again. A
 * place outside them keeps what it holds: a read over the whole world takes
 * minutes on a busy host, and is the layer build's.
 *
 * The layer draws a line only for an item it was cut for (`drawnItems`,
 * ADR-0212, ADR-0240): a bridge or a street admitted after the cut takes its
 * line from the next build, as ADR-0194 and ADR-0212 decide.
 */

import { pool } from '../../../db/index.js';
import { writeLines } from '../../../db/pathWriter.js';
import { STREET_HIGHWAYS, STREET_REACH_M } from '../../dumps/osm/layerStreets.js';
import { layerState } from '../../dumps/osm/layerTables.js';
import { BRIDGES_SOURCE_ID } from '../bridges/source.js';
import { assignRegionsForExperiences, worldViewsWithGeometry } from '../regionAssignmentService.js';
import { readPartOutlines } from './partOutlines.js';
import { writeSiteOutlines } from './siteOutlines.js';
import { writeStreetLines } from './streetLines.js';

/** What one read of some places' outlines and lines did. */
export interface PlacesOutlinesRead {
  /** The World Heritage sites and squares whose outline was added, changed or removed. */
  sites: number[];
  /** The parts of serial sites whose outline was added, changed or removed. */
  parts: number[];
  /** The bridges, streets and promenades whose line was added, changed or removed. */
  lines: number[];
  /** The places placed again: those whose outline or line changed, and the parts that followed theirs. */
  placed: number[];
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
 * let the parts among them follow theirs, and place again every place whose
 * outline or line changed. Null where no layer is held, which reads nothing.
 */
export async function readPlacesOutlines(places: readonly number[]): Promise<PlacesOutlinesRead | null> {
  const currentTo = await layerHeld();
  if (!currentTo) return null;
  const sites = await writeSiteOutlines(currentTo, places);
  const parts = await readPartOutlines(currentTo, places);
  const bridges = await writeLines(BRIDGES_SOURCE_ID, currentTo, places);
  const streets = await writeStreetLines(currentTo, { highways: STREET_HIGHWAYS, reachM: STREET_REACH_M }, places);
  const lines = [...new Set([...bridges.changed, ...streets.changed])].sort((a, b) => a - b);
  const placed = [...new Set([...sites.changed, ...parts.followed, ...lines])].sort((a, b) => a - b);
  if (placed.length > 0) {
    for (const worldView of await worldViewsWithGeometry()) await assignRegionsForExperiences(placed, worldView);
  }
  return { sites: sites.changed, parts: parts.changed, lines, placed };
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
  if (outlines + lines === 0) return null;
  const said = [...(outlines ? [counted(outlines, 'outline')] : []), ...(lines ? [counted(lines, 'line')] : [])];
  return `${said.join(' and ')} read again from the OpenStreetMap layer`;
}
