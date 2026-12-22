/**
 * Whether an answer moved the place, or a part of it: a place in a kind stands
 * where the order of its sources puts it (`shown_reading()`, ADR-0287), so a
 * published arrival, a released claim, a chosen source or a kind put back moves
 * it without a coordinate among the fields answered. Its regions were read from
 * where it stood, so a caller reads the ground under the lock before its writes
 * and after them, and places the place again where the two differ.
 */

import type { PoolClient } from 'pg';
import type { LockedExperience } from '../../db/experienceWriter.js';
import { madeOfSql } from '../../db/placeWholes.js';
import { readOutlinesAfterCommit } from '../../services/sync/osm/outlinesAfterCommit.js';
import { placeAfterRelease } from './publishContents.js';

/** Where the locked place and its parts stand, comparable with the same read later in the transaction. */
export async function groundOf(client: PoolClient, lock: LockedExperience): Promise<string | null> {
  const { rows } = await client.query<{ stands: string | null }>(
    `SELECT string_agg(e.id || ' ' || ST_AsText(e.location), ',' ORDER BY e.id) AS stands
       FROM experiences e WHERE e.id = ANY(${madeOfSql('ARRAY[$1::int]')})`,
    [lock.id],
  );
  return rows[0]?.stands ?? null;
}

/**
 * Place the place again where an answer moved it, and have the outline at its
 * new ground read after the response (#3293). After the commit: a placement
 * inside the transaction would hold the row lock across a world-view sweep.
 * `why` is the log's line for what moved it. Answers the world views it failed in.
 */
export async function placeMoved(experienceId: number, why: string): ReturnType<typeof placeAfterRelease> {
  const failures = await placeAfterRelease(experienceId, why);
  readOutlinesAfterCommit([experienceId]);
  return failures;
}
