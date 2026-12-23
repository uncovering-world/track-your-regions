/**
 * The copies of the database a changed rule is run on (`scripts/rule-copy.sh`, #3459, ADR-0308): the
 * base the stand's keeper makes, and a branch's own, cloned from it. They share their blocks with
 * the database they were made from, so they cost no disk until a build rewrites a copy of a dump:
 * the old one's blocks, up to tens of GB, then stay on the disk for as long as a copy holds them.
 * A build that swaps something in is therefore refused while one stands, and one a schedule makes due
 * is neither queued nor taken: a refusal would count as its try, and put it off by a whole interval.
 */

import { pool } from '../../db/index.js';

/** `scripts/rule-copy.sh` makes the databases of these two shapes and no other. */
const BASE = 'track_regions_base';
const COPY = /^track_regions_copy_[a-z0-9_]+$/;

/** Whether a database is a branch's copy, the only one a run may be started on by hand. */
export const isBranchCopy = (database: string): boolean => COPY.test(database);

/** The copies of the database that stand on this server. */
export async function copiesStanding(): Promise<string[]> {
  const { rows } = await pool.query<{ datname: string }>('SELECT datname FROM pg_database ORDER BY datname');
  return rows.map(row => row.datname).filter(name => name === BASE || isBranchCopy(name));
}

/** Throws, naming them and how they are dropped, while a copy stands. */
export async function refuseWhileCopiesStand(): Promise<void> {
  const standing = await copiesStanding();
  if (standing.length === 0) return;
  throw new Error(
    `Copies of the database stand: ${standing.join(', ')}. They would keep on the disk all the data this build replaces. Drop them with scripts/rule-copy.sh, then build again.`,
  );
}
