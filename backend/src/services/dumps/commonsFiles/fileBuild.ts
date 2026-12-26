/**
 * A keeping build of what Wikimedia Commons says of the pictures that may show
 * a place of the catalogue or a plaque (#3463, ADR-0332), cut from the weekly
 * search index of its files: some 150 GB in 133 files, read three at a time.
 *
 * What is looked for is written down as a build begins (`sought.ts`), and every
 * file is read for it, so a place added meanwhile waits for the next build. A
 * file read and verified is not read again by a build that goes on after a cut,
 * which reads on for the same places and from the run it began with, as long as
 * the host lists it. The copy in place is replaced with the last file. How the
 * files are read, and the record of them, is every search index's (`searchIndex/`).
 */

import { COMMONS_WIKI, searchIndexParts, type DumpFile } from '../catalog.js';
import { fetchText } from '../fetch.js';
import type { KeptResult } from '../keepers.js';
import type { DumpConsumer } from '../read.js';
import { checkRoom, readFiles, runsToTry, Totals } from '../searchIndex/readFiles.js';
import { swapWhenNoRunReads } from '../swapGuard.js';
import { Batches, type TableBuildOptions } from '../wikipedia/tableRead.js';
import { fileOfLine, FILE_SHAPE } from './fileLine.js';
import { beginWith, filesRead, keepFiles, recordFile, soughtSinceBegun, staged, stagedCounts, stageFiles, type KeptFile } from './fileTables.js';
import { keeperOfFiles, type KeptFor } from './keeping.js';
import { whatIsSought } from './sought.js';

/**
 * What a build takes of the database's disk, by estimate from one file of the
 * index (`docs/tech/dumps.md`): the staging, the new copy beside the one it
 * replaces, and the new copy's write-ahead log.
 */
const TABLE_BYTES = 4 * 1024 ** 3;

/** A file's categories are some hundreds of bytes, so fewer go to a write than short rows. */
const FILES_A_WRITE = 2000;

/** The files of the run to read: of the one a build cut short began with, else of the newest the host has finished. */
async function filesOfRun(own: DumpFile, read: readonly string[], signal: AbortSignal): Promise<DumpFile[]> {
  for (const dir of await runsToTry(own, read[0] ?? null, signal)) {
    const files = await searchIndexParts(url => fetchText(url, signal), COMMONS_WIKI, dir, 'file');
    if (files) return files;
  }
  throw new Error('No run on the host has finished the search index of the files of Wikimedia Commons. Build again once one has');
}

/** What the files are read for: what the build cut short had written down where this one goes on with its run, else what is wanted now. */
async function soughtFor(goesOn: boolean, onPhase: (message: string) => void): Promise<ReturnType<typeof keeperOfFiles>> {
  if (goesOn) return keeperOfFiles(await soughtSinceBegun());
  onPhase('Listing the places and markers to find pictures of...');
  const sought = await whatIsSought();
  await beginWith(sought);
  return keeperOfFiles(sought);
}

/** Stages the pictures of one file that are kept. */
function fileConsumer(fileName: string, reasonsOf: ReturnType<typeof keeperOfFiles>): DumpConsumer {
  const kept = new Batches<KeptFile>(rows => stageFiles(fileName, rows), FILES_A_WRITE);
  return {
    async line(text) {
      const file = fileOfLine(text);
      const keptFor = file ? reasonsOf(file) : [];
      if (file && keptFor.length > 0) await kept.add({ ...file, keptFor });
    },
    async commit() {
      await kept.flush();
      await recordFile(fileName);
    },
    abort: () => staged.drop(fileName),
  };
}

/** Each reason as the build's closing line names it. */
const REASONS: Record<KeptFor, string> = {
  category: 'in the category of a place', depicts: 'depicting a place', near: 'taken beside a place or a marker that needs one', plaque: 'of a plaque',
};

/**
 * What was kept, in words. Over the whole index each reason keeps thousands, so
 * one that kept nothing is a field that moved: the staging is emptied, since a
 * next build would find every file read, and the copy in place stands.
 */
async function keptWords(): Promise<string> {
  const counts = await stagedCounts();
  const reasons = Object.entries(REASONS) as [KeptFor, string][];
  const none = reasons.filter(([reason]) => counts[reason] === 0).map(([, words]) => words);
  if (none.length > 0) {
    await staged.empty();
    throw new Error(`The index held no picture ${none.join(' and none ')}, so its form has changed and the copy in place stays`);
  }
  return reasons.map(([reason, words]) => `${counts[reason].toLocaleString('en')} ${words}`).join(', ');
}

/** Keep the pictures from the run of `own`, the first file of the index, or from the older one a build began with. */
export async function buildFiles(own: DumpFile, options: TableBuildOptions): Promise<KeptResult> {
  if (options.trial) throw new Error('The pictures of Commons have no trial build: the copy is cut from the whole index');
  const { signal, onPhase, buildId } = options;
  onPhase('Finding the files of the index...');
  const read = await filesRead();
  const files = await filesOfRun(own, read, signal);
  const had = new Set(read.filter(name => files.some(({ fileName }) => fileName === name)));
  await staged.leaveOnly([...had]);
  const reasonsOf = await soughtFor(had.size > 0, onPhase);
  const toRead = files.filter(({ fileName }) => !had.has(fileName));
  if (toRead.length > 0) await checkRoom('Keeping the pictures of Commons', TABLE_BYTES - await staged.sizeOnDisk(), toRead, options);
  const totals = new Totals();
  await readFiles(toRead, {
    own, shape: FILE_SHAPE, totals, consumerOf: ({ fileName }) => fileConsumer(fileName, reasonsOf),
    onStart: nth => onPhase(`Reading what Commons says of its files: file ${had.size + nth} of ${files.length}...`),
  }, options);
  const words = await keptWords();
  onPhase('Keeping the new copy...');
  const kept = await swapWhenNoRunReads(options, () => keepFiles({ dumpDate: files[0].date, buildId }));
  return { ...totals.ofOwnFile(), summary: `kept ${kept.toLocaleString('en')} pictures of the run of ${files[0].date}: ${words}. Read ${totals.words()}` };
}
