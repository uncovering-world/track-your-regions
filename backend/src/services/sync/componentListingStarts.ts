/**
 * The listing periods a World Heritage run writes on a serial site's parts
 * (#2662, #3562, ADR-0217 decision 4, ADR-0322): one open period from the year
 * of the decision that brought the part, with what the run knew the year by, or
 * from a year not known. A part listed with a site of one decision holds none:
 * its dates are the site's. A part a curator dated, or judged former, is never
 * rewritten. The end of a part's listing is no run's: the run marks the line
 * the list stopped giving, and a curator answers (ADR-0216).
 */

import type { PoolClient } from 'pg';
import type { LockedExperience } from '../../db/experienceWriter.js';
import { writeListings } from '../../db/listingWriter.js';
import { COMPONENT_SOURCE_ID } from '../../db/membership.js';
import type { Extension } from './decisionYears.js';
import type { ListingStart } from './partYears/heldStart.js';

/** A start to write on a record. */
export interface StartToWrite {
  recordId: number;
  start: ListingStart;
}

/**
 * When a line the site's records did not hold joined. On a site of one
 * decision it came with the site, and holds no listing (null). A line added to
 * a list already held, just after a decision, came with that decision. Any
 * other may be older than it looks: the first run of a new database holds no
 * list to compare, and a line that arrives as another leaves may be that one
 * renamed and renumbered. Those are read after the sites are written
 * (`partYears/pass.ts`). `extension` is undefined where the run does not know
 * the site's decisions, and nothing is said.
 */
export function startOfNewLine(
  extension: Extension | null | undefined, list: { held: boolean; loses: boolean },
): ListingStart | null {
  if (!extension) return null;
  return extension.recent && list.held && !list.loses ? { year: extension.year, basis: 'arrival' } : 'not-known';
}

/** Write each start on its record, under the site's lock. */
export async function writeStarts(client: PoolClient, site: LockedExperience, starts: readonly StartToWrite[]): Promise<void> {
  for (const { recordId, start } of starts) {
    const known = start === 'not-known' ? null : start;
    await writeListings(client, site, recordId, [{
      from: known && { year: known.year, month: null, day: null, span: null, circa: false, property: null, statement: null },
      basis: known?.basis ?? null, ended: false, until: null, ending: null, sourceId: COMPONENT_SOURCE_ID, decidedBy: null,
    }]);
  }
}
