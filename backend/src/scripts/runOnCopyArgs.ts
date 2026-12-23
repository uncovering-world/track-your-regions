/** What `rule-copy.sh run` is given, checked before anything runs (`runOnCopy.ts`, #3459). */

import { isBranchCopy } from '../services/dumps/databaseCopies.js';

/** Refuses a database that is not a branch's copy, the stand's own above all. */
export function copyToRunOn(database: string): void {
  if (!isBranchCopy(database)) throw new Error(`${database} is not a branch's copy: a run on the stand is started from its admin panel.`);
}

export function sourcesAsked(args: readonly string[]): number[] {
  const ids = args.map(Number);
  if (ids.length === 0 || ids.some(id => !Number.isInteger(id) || id < 1)) throw new Error('Name the sources to run by their ids, e.g. 1 for World Heritage.');
  return [...new Set(ids)];
}
