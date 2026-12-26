/**
 * Reading the files of a search index for a build that keeps something of them
 * (ADR-0300, ADR-0332): which run to read, room for it on the disks, and the
 * files themselves, three at a time. A file is verified by its size and a clean
 * end of its bzip2 stream (`read.ts`), and its local copy goes once it is read:
 * the whole of a run is more than the disk should hold, and nothing reads it twice.
 */

import { join } from 'node:path';
import { searchIndexPartOf, searchIndexRuns, type DumpFile } from '../catalog.js';
import { fetchText } from '../fetch.js';
import type { KeptResult } from '../keepers.js';
import { inLanes } from '../lanes.js';
import { removeCopies } from '../localCopies.js';
import { bytesHeld } from '../rangedDownload.js';
import { readDump, type DumpConsumer, type ReadOptions, type ReadResult } from '../read.js';
import { shapeChecked, type DumpShape } from '../shapeCheck.js';
import { assertRoomFor } from '../wikidata/diskRoom.js';
import type { TableBuildOptions } from '../wikipedia/tableRead.js';

/**
 * How many files are read at once. They share the host's connections
 * (`fetch.ts`), so more would wait for one another; one at a time leaves the
 * connections idle while bzip2, a core a file, unpacks it.
 */
const FILES_AT_ONCE = 3;

/**
 * The runs to try, best first: the one a build cut short was reading (`begun`,
 * a file of it), as long as the host lists it, then from `own`'s back to the
 * oldest the host lists.
 */
export async function runsToTry(own: DumpFile, begun: string | null, signal: AbortSignal): Promise<string[]> {
  const newest = searchIndexPartOf(own.fileName)!.dir;
  const listed = (await searchIndexRuns(url => fetchText(url, signal))).filter(dir => dir <= newest);
  const left = begun && searchIndexPartOf(begun)?.dir;
  return left && listed.includes(left) ? [left, ...listed.filter(dir => dir !== left)] : listed;
}

/** What the files a build read came to. */
export class Totals {
  files = 0;
  bytes = 0;
  lines = 0;
  /** The read of the build's own file, where this build read it. */
  private own: ReadResult | null = null;

  add(read: ReadResult, isOwn: boolean): void {
    this.files += 1;
    this.bytes += read.bytes;
    this.lines += read.lines;
    if (isOwn) this.own = read;
  }

  /** The build's row records its own file, which a build before this one may have read, or no build had to. */
  ofOwnFile(): KeptResult {
    return this.own ?? { bytes: 0, lines: 0, checksumActual: null, ownUnread: true };
  }

  words(): string {
    return `${this.files} files, ${this.lines.toLocaleString('en')} lines and ${this.bytes.toLocaleString('en')} bytes`;
  }
}

/**
 * How far the files read at once have come together, each by the bytes of it that
 * have arrived. The build's own file is told apart besides, for its row.
 */
function measured(files: readonly DumpFile[], own: DumpFile, { onMeasure, onOwnFile }: TableBuildOptions) {
  const total = files.reduce((sum, { expectedBytes }) => sum + (expectedBytes ?? 0), 0);
  const come = new Map<string, number>();
  return ({ fileName }: DumpFile): ReadOptions['onProgress'] => ({ downloaded, read, lines }) => {
    if (fileName === own.fileName) onOwnFile?.(read, lines);
    come.set(fileName, Math.max(downloaded, read));
    onMeasure?.([...come.values()].reduce((sum, bytes) => sum + bytes, 0), total);
  };
}

/** How a build reads each of its files. */
export interface FileReading {
  /** The build's own file, which its row names. */
  own: DumpFile;
  shape: DumpShape;
  /** What takes a file's lines: it writes as it reads, and records the file on its commit. */
  consumerOf: (file: DumpFile) => DumpConsumer;
  /** Told as each file is started, the first as 1. */
  onStart?: (nth: number) => void;
  totals: Totals;
}

/** Read the files, three at a time, each judged by its shape before anything of it is staged. */
export async function readFiles(files: readonly DumpFile[], { own, shape, consumerOf, onStart, totals }: FileReading, options: TableBuildOptions): Promise<void> {
  const measure = measured(files, own, options);
  let started = 0;
  await inLanes(files, FILES_AT_ONCE, options.signal, async (file, signal) => {
    started += 1;
    onStart?.(started);
    const consumer = shapeChecked(consumerOf(file), file, shape, { writesAsItReads: true });
    const read = await readDump(file, consumer, { ...options, signal, onProgress: measure(file) });
    totals.add(read, file.fileName === own.fileName);
    if (options.dumpsDir) await removeCopies(options.dumpsDir, [file.fileName]);
  });
}

/** What the copies of the files read at once take in `dir` besides what a build cut short left there. */
async function copiesToCome(files: readonly DumpFile[], dir: string): Promise<number> {
  const largest = Math.max(...files.map(({ expectedBytes }) => expectedBytes ?? 0));
  const held = await Promise.all(files.map(({ fileName, expectedBytes }) => bytesHeld(join(dir, fileName), expectedBytes ?? 0)));
  return Math.max(0, FILES_AT_ONCE * largest - held.reduce((sum, bytes) => sum + bytes, 0));
}

/**
 * Refuse to start where a disk is too short for what is still to be written:
 * `tableBytes` on the database's, the copies of `files` on their own. `what`
 * names the work in the refusal.
 */
export async function checkRoom(what: string, tableBytes: number, files: readonly DumpFile[], { dumpsDir, onNote }: TableBuildOptions): Promise<void> {
  const copies = dumpsDir ? [{ dir: dumpsDir, bytes: await copiesToCome(files, dumpsDir) }] : [];
  for (const note of await assertRoomFor(what, Math.max(0, tableBytes), undefined, copies)) onNote?.(note);
}
