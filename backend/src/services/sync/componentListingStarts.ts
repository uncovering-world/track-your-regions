/**
 * The listing periods a World Heritage run writes on a serial site's parts
 * (#2662, ADR-0217 decision 4): one open period from the year of the decision
 * that added the part, or from a year not known, and none on a part listed
 * with its site, whose dates are the site's. A part a curator dated, or judged
 * former, is never rewritten. The end of a part's listing is no run's: the run
 * marks the line the list stopped giving, and a curator answers (ADR-0216).
 */

import type { PoolClient } from 'pg';
import type { LockedExperience } from '../../db/experienceWriter.js';
import { writeListings } from '../../db/listingWriter.js';
import { COMPONENT_SOURCE_ID, CURATOR_SOURCE_ID } from '../../db/membership.js';
import type { Extension, ListingStart } from './siteExtensions.js';

/** What a part's record holds of its listing's start. */
export interface HeldStart {
  held_start: ListingStart;
  /** A curator dated or closed the listing: the run leaves it. */
  start_settled: boolean;
}

/** `HeldStart` of the record `rec`, as columns over its first listing, joined as `rl` (`HELD_START_JOIN`). */
export const HELD_START_COLUMNS = `
  CASE WHEN rl.record_id IS NULL THEN to_jsonb('with-site'::text)
       WHEN rl.from_year IS NULL THEN to_jsonb('not-known'::text) ELSE to_jsonb(rl.from_year) END AS held_start,
  COALESCE(rl.ended OR rl.decided_by IS NOT NULL OR rl.source_id = ${CURATOR_SOURCE_ID}, false) AS start_settled`;
export const HELD_START_JOIN = 'LEFT JOIN record_listings rl ON rl.record_id = rec.id AND rl.ordinal = 1';

/** A start to write on a record. */
export interface StartToWrite {
  recordId: number;
  start: ListingStart;
}

/** The start to write on a line's own record, or none where the run says nothing new of it. */
export function startToWrite(recordId: number, held: HeldStart, said: ListingStart | undefined): StartToWrite[] {
  return said === undefined || held.start_settled || held.held_start === said ? [] : [{ recordId, start: said }];
}

/**
 * When a line the site's records did not hold joined, where no source says.
 * On a site of one decision it came with the site. A line added to a list
 * already held, just after a decision, came with that decision. Any other may
 * be older than it looks: the first run of a new database holds no list to
 * compare, and a line that arrives as another leaves may be that one renamed
 * and renumbered. `extension` is undefined where the run does not know the
 * site's decisions, and nothing is said.
 */
export function startOfNewLine(
  extension: Extension | null | undefined, list: { held: boolean; loses: boolean },
): ListingStart {
  if (!extension) return 'with-site';
  return extension.recent && list.held && !list.loses ? extension.year : 'not-known';
}

/** Write each start on its record, under the site's lock. */
export async function writeStarts(client: PoolClient, site: LockedExperience, starts: readonly StartToWrite[]): Promise<void> {
  for (const { recordId, start } of starts) {
    const from = typeof start === 'number'
      ? { year: start, month: null, day: null, span: null, circa: false, property: null, statement: null } : null;
    await writeListings(client, site, recordId, start === 'with-site' ? [] : [
      { from, ended: false, until: null, ending: null, sourceId: COMPONENT_SOURCE_ID, decidedBy: null },
    ]);
  }
}
