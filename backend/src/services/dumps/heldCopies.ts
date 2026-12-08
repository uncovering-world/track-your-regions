/**
 * The local copy of a dump that a reader outside the dump worker takes whole
 * (#2075): GADM's GeoPackage, which `npm run db:load-gadm` loads, and UNESCO's
 * `whc001` export, which the World Heritage run reads. Both hosts publish no
 * checksum (`checksumRecorded` in `catalog.ts`).
 *
 * A copy in `DUMPS_DIR` whose sha256 its first fetch recorded is read in place
 * and held to it, asking its host nothing. One with none, or none at all, is
 * fetched by the pipeline's own code (`holdVerifiedCopy`: the host's rules in
 * `fetch.ts`, a cut download resumed where the host allows it) under a ledger
 * row of its own (`openFetch`), which records the sha256 when it closes. The
 * reader fetches it itself rather than queue a build for the worker, whose one
 * build at a time may be a day's Wikidata subset.
 */

import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { dumpNamed, NotOnHost, type DumpFile, type DumpKey } from './catalog.js';
import { bodyFailure, openStream } from './fetch.js';
import { BEAT_EVERY_MS, beat, closeBuild, openFetch, recordFile, type BuildProgressRecord } from './ledger.js';
import { dumpsDir, newestLocalCopy, type LocalCopy } from './localCopies.js';
import { holdVerifiedCopy } from './read.js';
import { withRecordedChecksum } from './recordedChecksums.js';

export interface HeldCopy {
  /** The verified copy's path in `DUMPS_DIR`. */
  path: string;
  file: DumpFile;
  /** Whether it was fetched now, rather than read in place. */
  fetched: boolean;
}

export interface HoldOptions {
  /** Who fetches, on the ledger row: `script:load-gadm`, `sync:unesco`. */
  runner: string;
  signal: AbortSignal;
  /** How many days a copy stands before a newer one is taken; absent, a copy stands for good (GADM's one version). */
  freshForDays?: number;
  /**
   * Whether the reader was stopped, where `signal` also aborts on a request's
   * timeout (the World Heritage run's): a fetch that timed out failed, and its
   * row says so rather than that someone cancelled it. Absent, an abort of
   * `signal` is a stop (the loader's Ctrl-C).
   */
  isCancelled?: () => boolean;
  onProgress?: (downloaded: number) => void;
  now?: Date;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** No host is asked to resolve one of these: the catalog builds the file from its name and the day alone. */
const askNothing = (url: string): Promise<string> => Promise.reject(new NotOnHost(`${url} is not asked`));
const noSize = async (): Promise<number | null> => null;

/** Whether the copy is younger than `freshForDays`, counted from the day its name carries. */
function fresh(copy: LocalCopy, freshForDays: number | undefined, now: Date): boolean {
  if (freshForDays === undefined) return true;
  return now.getTime() - Date.parse(`${copy.date}T00:00:00Z`) < freshForDays * DAY_MS;
}

/** The file the catalog names for `key`, by its name and the day alone: no host is asked. */
async function fileOf(key: DumpKey, only?: (fileName: string) => boolean): Promise<DumpFile> {
  const file = await dumpNamed(key)?.resolve(askNothing, noSize, only);
  if (!file) throw new Error(`The catalog names no file of ${key}`);
  return file;
}

/**
 * The file read straight from its host, where the deployment keeps no local
 * copy (`DUMPS_DIR` unset), as every dump is then read: nothing is kept, so
 * no sha256 is recorded and none is checked.
 */
export async function readFromHost(key: DumpKey, signal: AbortSignal): Promise<{ text: string; file: DumpFile }> {
  const file = await fileOf(key);
  const chunks: Buffer[] = [];
  const stream = await openStream(file.url, signal);
  try {
    for await (const chunk of stream) chunks.push(chunk as Buffer);
  } catch (error) {
    throw bodyFailure(file.url, error, signal);
  }
  return { text: Buffer.concat(chunks).toString('utf8'), file };
}

const isFileAt = (path: string): Promise<boolean> => stat(path).then(s => s.isFile(), () => false);

/**
 * The verified local copy of `key`: the one in place where it stands and its
 * sha256 is recorded, else one fetched now. A copy this database recorded no
 * sha256 of (a new database, `db:create`) is not fetched again under its own
 * day: the file fetched is the catalog's file of today, so a row never names
 * a day the list was not taken on. GADM's one file is the same file either
 * way, and its download stops at the copy's full size.
 */
export async function holdCopy(key: DumpKey, options: HoldOptions): Promise<HeldCopy> {
  const descriptor = dumpNamed(key);
  if (!descriptor?.checksumRecorded) throw new Error(`${key} is not a dump a reader takes whole`);
  const dir = dumpsDir();
  if (!dir) throw new Error(`${descriptor.title} is read from a local copy, and DUMPS_DIR is not set`);
  const copy = await newestLocalCopy(dir, descriptor.isFileName, descriptor.datedBy);
  const standing = copy && fresh(copy, options.freshForDays, options.now ?? new Date())
    ? await withRecordedChecksum(await fileOf(key, name => name === copy.fileName))
    : null;
  if (standing?.checksum && await isFileAt(join(dir, standing.fileName))) {
    const held = await holdVerifiedCopy(standing, { dumpsDir: dir, signal: options.signal });
    return { path: held.path, file: standing, fetched: false };
  }
  const file = await withRecordedChecksum(await fileOf(key));
  return { path: await fetchUnderLedger(file, dir, options), file, fetched: true };
}

/**
 * Fetch and verify the copy under a ledger row of its own, which beats,
 * follows a cancel, and records the sha256. The recorded sha256 is asked
 * again once the row is held: a build that verified the same file while this
 * reader waited for the dump's one active row has recorded it, and the copy
 * it left is then read in place and held to it, never downloaded over.
 */
async function fetchUnderLedger(asked: DumpFile, dir: string, options: HoldOptions): Promise<string> {
  const id = await openFetch(asked.key, options.runner);
  const controller = new AbortController();
  const signal = AbortSignal.any([options.signal, controller.signal]);
  const progress: BuildProgressRecord = {
    phase: 'reading', message: `Reading ${asked.fileName} into the local copy...`, downloaded: 0, read: 0, lines: 0, etaSeconds: null,
  };
  const heart = setInterval(() => {
    beat(id, progress)
      .then(({ cancelRequested }) => { if (cancelRequested) controller.abort(new Error('Cancelled.')); })
      .catch(error => console.error('[Dumps] Could not beat the fetch row:', error));
  }, BEAT_EVERY_MS);
  const notes: string[] = [];
  let file = asked;
  try {
    file = await withRecordedChecksum(asked);
    await recordFile(id, file);
    const held = await holdVerifiedCopy(file, {
      dumpsDir: dir, signal,
      onProgress: ({ downloaded, read }) => {
        progress.downloaded = downloaded;
        progress.read = read;
        options.onProgress?.(downloaded);
      },
      onNote: note => notes.push(note),
    });
    const how = file.checksum ? 'its sha256 matches the one recorded on its first download' : 'its sha256 is recorded';
    await closeBuild(id, {
      status: 'success', bytes: held.bytes, lines: 0, checksumActual: held.checksumActual, error: null,
      // Nothing downloaded: the copy was in place at full size, GADM's after a new database, or another fetch's.
      outcome: [`${file.fileName} ${progress.downloaded > 0 ? 'fetched' : 'found in place'} by ${options.runner} and kept: ${how}`, ...notes].join('; '),
    });
    return held.path;
  } catch (error) {
    const cancelled = controller.signal.aborted || (options.isCancelled?.() ?? options.signal.aborted);
    await closeBuild(id, {
      status: cancelled ? 'cancelled' : 'failed', bytes: progress.read, lines: 0, checksumActual: null,
      error: [(error as Error).message, ...notes].join('; '),
    }).catch(err => console.error('[Dumps] Could not close the fetch row:', err));
    throw error;
  } finally {
    clearInterval(heart);
  }
}
