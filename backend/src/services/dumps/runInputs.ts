/**
 * The copies a sync run reads, named on its log row as it starts (#2415): the
 * dump date of every copy built from a dump that is in place then, so two runs
 * compared main against a branch can be seen to stand on the same inputs, and
 * a comparison across a swap shows as one.
 *
 * The row is written holding the swap lock shared (`swapGuard.ts`), so no copy
 * is swapped in between the dates read here and the run's start: a swap under
 * way is waited for, and one that comes after sees the run and waits for it.
 * Under the same lock the start is refused while a heavy job works
 * (`heavyJobs.ts`, #3285), and a heavy job that comes after sees the run.
 */

import type { PoolClient } from 'pg';
import { pool, rollbackQuietly } from '../../db/index.js';
import { DUMPS, dumpNamed, type DumpKey } from './catalog.js';
import { HostBusy, jobsAtWork } from './heavyJobs.js';
import { keeperOf } from './keepers.js';
import { newestRecordedCopies } from './recordedChecksums.js';
import { underReadLock } from './swapGuard.js';
import { entitiesAreHeld } from './wikidata/subsetTables.js';

/**
 * Each kept copy a run reads, by its dump date, and after a `#` its revision
 * where its dump date alone does not tell two states of it apart (readership's
 * folds, `Kept.revision`); a copy not built yet is left out, and so is one no
 * run reads (`readByRuns: false`). Beside them,
 * the newest verified copy of each file a reader takes whole: GADM's, by its
 * version's day, and UNESCO's list, by the day it was taken.
 */
export async function copiesInPlace(): Promise<Record<string, string>> {
  const copies: Record<string, string> = {};
  const recorded = await newestRecordedCopies();
  for (const dump of DUMPS) {
    // GADM's version day and the day UNESCO's list was taken, from their newest verified copy (#2075).
    if (dump.checksumRecorded) {
      if (recorded[dump.key]) copies[dump.key] = recorded[dump.key];
      continue;
    }
    const keeper = keeperOf(dump.key);
    if (keeper?.readByRuns === false) continue;
    const kept = await keeper?.latest();
    if (kept) copies[dump.key] = kept.revision ? `${kept.dumpDate}#${kept.revision}` : kept.dumpDate;
  }
  return copies;
}

/** The copies each built with the one before it: the redirects are kept for the subset's articles, and readership folds the redirects. */
const BUILD_ORDER: readonly DumpKey[] = ['wikidata-entities', 'wikipedia-redirects', 'pageviews-user'];

/** The copies whose own readers look for them, and refuse to run or say what they leave out. */
const LOOKED_FOR_BY_THEIR_READERS: ReadonlySet<DumpKey> = new Set(['wikipedia-articles', 'commons-files', 'person-articles']);

/**
 * The copies a run reads that are not held, or not whole, by their keepers' titles, in the order to
 * build them (#3459). A crash of the database empties an unlogged copy, and some steps read a missing
 * one as an answer: with no readership an art museum in for what the world reads is turned away. The
 * articles about houses are left out: their one reader refuses to run without them
 * (`lifeHomes/service.ts`). So are the pictures of Commons, which Famous people's markers and houses
 * ask for themselves (`needCommonsCopy`, `lifeMarkers/photoStore.ts`), and the articles about
 * famous people, without which the run of the houses goes on and says so. `unread` leaves out what the
 * run asked for does not read.
 */
export async function copiesMissing(unread: readonly DumpKey[] = []): Promise<string[]> {
  const missing: string[] = [];
  const keys = DUMPS.map(({ key }) => key);
  const ordered = [...BUILD_ORDER.filter(key => keys.includes(key)), ...keys.filter(key => !BUILD_ORDER.includes(key))];
  for (const key of ordered) {
    const keeper = keeperOf(key);
    if (!keeper || keeper.readByRuns === false || LOOKED_FOR_BY_THEIR_READERS.has(key) || unread.includes(key)) continue;
    const kept = await keeper.latest();
    // The subset's record is logged and outlives its emptied tables (`entitiesAreHeld`).
    const held = kept !== null && kept.readable !== false && (key !== 'wikidata-entities' || await entitiesAreHeld());
    if (!held) missing.push(keeper.title);
  }
  return missing;
}

/**
 * The copies whose swap waits for the run of `logId` to end, by their keeper's
 * title (#2415): a long pass then reads as what a build waits for, and the
 * build does not read as stuck.
 */
export async function buildsWaitingFor(logId: number): Promise<string[]> {
  const result = await pool.query<{ dump: string }>(
    `SELECT dump FROM dump_builds WHERE status = 'running' AND progress->'waitsFor' @> $1::jsonb ORDER BY dump`,
    [JSON.stringify([{ logId }])],
  );
  return result.rows.map(row => copyTitle(row.dump));
}

/** A dump's copy by its keeper's title, or the dump's key where it has none. */
function copyTitle(dump: string): string {
  const descriptor = dumpNamed(dump);
  return (descriptor && keeperOf(descriptor.key)?.title) ?? dump;
}

/**
 * Write a run's log row with `insert`, holding the swap lock, and name on it
 * the copies the run will read. Answers the row's id. The row and its copies
 * are one transaction: a row written without them would stand `running` with
 * no run behind it, holding swaps back until it went stale. While a heavy job
 * works, no row is written and the start is refused with `HostBusy`, naming
 * the jobs, for the run to wait and ask again.
 */
export function openRunLog(insert: (client: PoolClient) => Promise<number>): Promise<number> {
  return underReadLock(async (client, discard) => {
    const jobs = await jobsAtWork(client);
    if (jobs.length > 0) throw new HostBusy(jobs.map(job => (job.kind === 'build' ? { ...job, name: copyTitle(job.name) } : job)));
    try {
      await client.query('BEGIN');
      const id = await insert(client);
      await client.query('UPDATE experience_sync_logs SET copies_read = $2 WHERE id = $1', [id, JSON.stringify(await copiesInPlace())]);
      await client.query('COMMIT');
      return id;
    } catch (error) {
      // A client whose ROLLBACK failed may still hold the transaction open: it never goes back to the pool.
      const failed = await rollbackQuietly(client);
      if (failed) discard(failed);
      throw error;
    }
  });
}

/**
 * Name on the run's row the copy of `dump` it read where it took one itself
 * after the row was written (#2075): the World Heritage run, which takes a new
 * copy of UNESCO's list once the one in place is a week old, so its row says
 * the list it read rather than the one in place when it started.
 */
export async function recordCopyRead(logId: number, dump: string, dumpDate: string): Promise<void> {
  await pool.query(
    `UPDATE experience_sync_logs SET copies_read = COALESCE(copies_read, '{}'::jsonb) || jsonb_build_object($2::text, $3::text) WHERE id = $1`,
    [logId, dump, dumpDate],
  );
}
