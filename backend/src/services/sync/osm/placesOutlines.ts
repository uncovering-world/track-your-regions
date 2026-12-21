/**
 * The outlines of some places read from the OpenStreetMap layer in place
 * (#3293): the places a run created or moved, read as one of the steps after
 * the run (`controllers/admin/afterRun.ts`), so a place does not wait for the
 * layer's next build for an outline the layer already holds.
 *
 * The read is the layer build's (`outlinesFrom`, `dumps/osm/layerBuild.ts`)
 * kept to those places: the outline of each World Heritage site and square
 * among them (`writeSiteOutlines`), and of every part of each serial site one
 * of them is or is a part of (`readPartOutlines`), with the parts following
 * the outlines they stand on; then the places whose outline changed and the
 * parts that followed are placed again. A place outside them keeps the
 * outline it holds: a read over the whole world takes minutes on a busy host,
 * and is the layer build's.
 */

import { pool } from '../../../db/index.js';
import { layerState } from '../../dumps/osm/layerTables.js';
import { assignRegionsForExperiences, worldViewsWithGeometry } from '../regionAssignmentService.js';
import { readPartOutlines } from './partOutlines.js';
import { writeSiteOutlines } from './siteOutlines.js';

/** What one read of some places' outlines did. */
export interface PlacesOutlinesRead {
  /** The World Heritage sites and squares whose outline was added, changed or removed. */
  sites: number[];
  /** The parts of serial sites whose outline was added, changed or removed. */
  parts: number[];
  /** The places placed again: those whose outline changed, and the parts that followed theirs. */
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
 * Read the outlines of the places `places` from the layer in place, let the
 * parts among them follow theirs, and place again every place whose outline
 * changed. Null where no layer is held, which reads nothing.
 */
export async function readPlacesOutlines(places: readonly number[]): Promise<PlacesOutlinesRead | null> {
  const currentTo = await layerHeld();
  if (!currentTo) return null;
  const sites = await writeSiteOutlines(currentTo, places);
  const parts = await readPartOutlines(currentTo, places);
  const placed = [...new Set([...sites.changed, ...parts.followed])].sort((a, b) => a - b);
  if (placed.length > 0) {
    for (const worldView of await worldViewsWithGeometry()) await assignRegionsForExperiences(placed, worldView);
  }
  return { sites: sites.changed, parts: parts.changed, placed };
}

/**
 * What the read of the places' outlines did, as a clause of the run's
 * closing line: null where no outline changed, which says nothing.
 */
export function placesOutlinesSentence(read: PlacesOutlinesRead | null): string | null {
  if (read === null) return 'no OpenStreetMap layer is held, so the outlines wait for its first build';
  const changed = read.sites.length + read.parts.length;
  if (changed === 0) return null;
  return `${changed} outline${changed === 1 ? '' : 's'} read again from the OpenStreetMap layer`;
}
