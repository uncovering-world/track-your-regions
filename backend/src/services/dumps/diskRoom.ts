/**
 * Whether the disk can hold what a build is about to write. Every build that
 * asks does so here, and leaves the same `HEADROOM` free: a full disk stops the
 * database that shares it.
 *
 * A subset build asks before its write pass (#1466). The subset's tables are
 * unlogged (ADR-0105 decision 5), so a database that runs out of disk
 * mid-build crashes and comes back with them empty; the write pass is refused
 * before it starts instead.
 *
 * The first pass knows what every line weighs and what the kept ones do
 * (`ScopeCounts.bytes`, `keptBytes`). What the build writes follows each:
 * the tables follow the kept lines — the compact entity, stored compressed,
 * with the derived tables and their indexes beside it — and the terms spool
 * follows the lines it does not keep, whose labels and descriptions it holds.
 * `TABLES_SHARE` and `SPOOL_SHARE` are those shares: measured on the first
 * 4 GB of the 2026-10-05 dump's JSON, built into Postgres with every index,
 * at 0.37 and 0.0034, and set above that, at 0.45 and 0.005, for a part of
 * the dump whose mix differs. The sample under-counts the labels ring and the
 * class closure, which fill in only over the whole dump, so the first full
 * build's table sizes check the 0.45. `HEADROOM` is what is left free for
 * everything else on the disk.
 *
 * A disk that reads short is read again for a while before the build is
 * refused (`FREE_SPACE_SETTLE`, #2909). On btrfs the space of a file just
 * removed shows in `statfs` only once the filesystem commits, which takes up
 * to 30 s by default. Pass 1's read removes the older copies of the dump
 * (`retireOlderCopies`), and the check runs seconds later: on 2026-12-09 it
 * read 77 GB free just after a 147 GB copy went, and the disk held 224 GB.
 */

import { setTimeout as sleep } from 'node:timers/promises';
import { diskOf, sameDisk, type Disk } from './localCopies.js';
import type { ScopeCounts } from './wikidata/scope.js';

/** Bytes the tables take per byte of kept dump line. */
export const TABLES_SHARE = 0.45;
/** Bytes the spool takes per byte of dump line the build does not keep. */
export const SPOOL_SHARE = 0.005;
/** Bytes kept free beside the build. */
export const HEADROOM = 20 * 1024 ** 3;

/**
 * How long a disk that reads short is read again, and how often, before the
 * build is refused. Read at each call, so a spec that drives a whole build may
 * set `ms` to 0.
 */
export const FREE_SPACE_SETTLE = { ms: 60_000, everyMs: 5_000 };

/** What a build says of a database whose disk it cannot see. */
export const DATABASE_DISK_UNCHECKED = 'the database\'s disk was not checked: DB_DISK_DIR names no path on it';

const GB = 1024 ** 3;
const gb = (bytes: number) => `${(bytes / GB).toFixed(0)} GB`;

interface Need {
  dir: string;
  bytes: number;
}

/**
 * Throws, naming the figures, when a disk cannot hold what the build writes
 * to it and the headroom: the spool to `spoolDir`'s disk, the tables to the
 * database's (`dbDir`, a path on it the backend can see: `DB_DISK_DIR`, where
 * compose mounts the database's volume), both to one disk where they share it.
 * Answers what it could not check: without `dbDir` the database's disk is the
 * operator's to watch. A disk that reads short is read again every
 * `settle.everyMs` for `settle.ms` before it refuses; an abort of `signal`
 * ends the wait at once, with the abort's reason.
 */
export async function assertRoomToWrite(
  spoolDir: string, counts: Pick<ScopeCounts, 'bytes' | 'keptBytes'>, dbDir = process.env.DB_DISK_DIR?.trim() || undefined,
  /** What an earlier build of the same file already wrote, which a build picking up after it (#1493) does not write again. */
  written: { tables: number; spool: number } = { tables: 0, spool: 0 },
  settle: { ms: number; everyMs: number } = FREE_SPACE_SETTLE,
  signal?: AbortSignal,
): Promise<string[]> {
  const needs: Need[] = [{ dir: spoolDir, bytes: Math.max(0, (counts.bytes - counts.keptBytes) * SPOOL_SHARE - written.spool) }];
  if (dbDir) needs.push({ dir: dbDir, bytes: Math.max(0, counts.keptBytes * TABLES_SHARE - written.tables) });
  const short = await shortOnceSettled(needs, settle, signal);
  if (short) {
    throw new Error(
      `The subset would write about ${gb(short.need)} to the disk of ${short.dir} and keep ${gb(HEADROOM)} free, but it has ${gb(short.free)}: free some space and build again`,
    );
  }
  return dbDir ? [] : [DATABASE_DISK_UNCHECKED];
}

/** `shortDisk`, read again every `settle.everyMs` for `settle.ms` while it answers one; an abort of `signal` ends the wait with its reason. */
async function shortOnceSettled(
  needs: readonly Need[], settle: { ms: number; everyMs: number }, signal?: AbortSignal,
): ReturnType<typeof shortDisk> {
  const until = Date.now() + settle.ms;
  let short = await shortDisk(needs);
  while (short && Date.now() < until) {
    // The timer rejects with its own AbortError; the build throws the abort's reason, as `throwIfAborted` does.
    await sleep(settle.everyMs, undefined, { signal }).catch((error: unknown) => { signal?.throwIfAborted(); throw error; });
    short = await shortDisk(needs);
  }
  return short;
}

/** The first disk that cannot hold what is written to it and the headroom, as its free space reads now; null when every one can. */
async function shortDisk(needs: readonly Need[]): Promise<{ dir: string; need: number; free: number } | null> {
  const disks: Array<{ disk: Disk; dir: string; need: number }> = [];
  for (const need of needs) {
    const disk = await diskOf(need.dir);
    const seen = disks.find(entry => sameDisk(entry.disk, disk));
    // Two disks of the same size read as one keep the smaller free space, so
    // a wrong match only makes the check stricter.
    if (seen) {
      seen.need += need.bytes;
      seen.disk = { ...seen.disk, free: Math.min(seen.disk.free, disk.free) };
      seen.dir = `${seen.dir} and ${need.dir}`;
    }
    else disks.push({ disk, dir: need.dir, need: need.bytes });
  }
  const short = disks.find(({ disk, need }) => disk.free < need + HEADROOM);
  return short ? { dir: short.dir, need: short.need, free: short.disk.free } : null;
}

/**
 * Throws where the database's disk cannot hold `bytes` more and the headroom:
 * what a re-derive writes (#1526), a copy of each derived table beside the
 * live one, which it measures on the live tables rather than estimates, or what
 * a build from a search index does (`searchIndex/`). `what` names it in the refusal.
 * What it writes outside the database (`files`) is held to that directory's own
 * disk, and added up where the two are one.
 */
export async function assertRoomFor(
  what: string, bytes: number, dbDir = process.env.DB_DISK_DIR?.trim() || undefined, files: readonly Need[] = [],
): Promise<string[]> {
  const short = await shortDisk([...files, ...(dbDir ? [{ dir: dbDir, bytes }] : [])]);
  if (short) throw refusal(what, short);
  return dbDir ? [] : [DATABASE_DISK_UNCHECKED];
}

/**
 * Throws, in the same words, where a disk cannot hold what `needs` writes to
 * it and the headroom. A disk that reads short is read again first, as in
 * `assertRoomToWrite`: for a build that removed or replaced a large file just
 * before it asks.
 */
export async function assertRoomOnceSettled(what: string, needs: readonly Need[], signal?: AbortSignal): Promise<void> {
  const short = await shortOnceSettled(needs, FREE_SPACE_SETTLE, signal);
  if (short) throw refusal(what, short);
}

const refusal = (what: string, short: { dir: string; need: number; free: number }) => new Error(
  `${what} would write about ${gb(short.need)} to the disk of ${short.dir} and keep ${gb(HEADROOM)} free, but it has ${gb(short.free)}: free some space and try again`,
);
