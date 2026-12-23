/**
 * Whether an answer moved the place, or a part of it: a place in a kind stands
 * where the order of its sources puts it (`shown_reading()`, ADR-0287), so a
 * published arrival, a released claim, a chosen source or a kind put back moves
 * it without a coordinate among the fields answered. The commit places it where
 * it then stands (`settle_place_ground()`); its outline is read from
 * OpenStreetMap, so a caller reads the ground under the lock before its writes
 * and after them, and where the two differ has the outline at the new ground
 * read after the commit (`readOutlinesAfterCommit`, #3293).
 */

import type { PoolClient } from 'pg';
import type { LockedExperience } from '../../db/experienceWriter.js';
import { madeOfSql } from '../../db/placeWholes.js';

/** Where the locked place and its parts stand, comparable with the same read later in the transaction. */
export async function groundOf(client: PoolClient, lock: LockedExperience): Promise<string | null> {
  const { rows } = await client.query<{ stands: string | null }>(
    `SELECT string_agg(e.id || ' ' || ST_AsText(e.location), ',' ORDER BY e.id) AS stands
       FROM experiences e WHERE e.id = ANY(${madeOfSql('ARRAY[$1::int]')})`,
    [lock.id],
  );
  return rows[0]?.stands ?? null;
}
