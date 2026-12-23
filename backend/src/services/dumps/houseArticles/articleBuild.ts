/**
 * A keeping build of the articles of the houses that may have been a famous
 * person's (#3426, ADR-0300), cut from the weekly search index of thirty
 * Wikipedias: some 170 GB read for some 12,000 articles.
 *
 * The places are found first, the way the run that reads them finds them
 * (`lifeHomes/pool.ts`), and each is looked for in one edition. An edition's
 * files are then read three at a time, and of each article two things are kept: its item under
 * its title and its redirects' titles, and, where it is one of the places, its
 * first characters and the links they name. With the last file of an edition
 * the titles tell which items those links are, and the edition is kept.
 *
 * Kept as it goes, on two levels. A file read and verified is not read again
 * by a build that goes on after a cut, and an edition kept stays kept, so only
 * the files being read are lost. Such a build goes on with the run it began with,
 * as long as the host lists it, though a newer one is out by then. A file's local copy goes once the file is read:
 * the whole of a run is more than the disk should hold, and nothing reads it twice.
 */

import { join } from 'node:path';
import { readFamousPeople } from '../../famousPeople/people.js';
import { FURTHER_CHARS, OPENING_CHARS, sentText } from '../../jev/homeQuestion.js';
import { editionsOf } from '../../sync/lifeHomes/articleStore.js';
import { titlesNamed } from '../../sync/lifeHomes/named.js';
import { candidateHomes, heldHomes } from '../../sync/lifeHomes/pool.js';
import { delay, SPARQL_DELAY_MS, SPARQL_WAIT_BUDGET_MS, WaitBudget, wikidataDoor } from '../../sync/wikidataUtils.js';
import { isoDate, searchIndexPartOf, searchIndexParts, searchIndexRuns, type DumpFile } from '../catalog.js';
import { fetchText } from '../fetch.js';
import { removeCopies } from '../localCopies.js';
import { bytesHeld } from '../rangedDownload.js';
import { readDump, type DumpConsumer, type ReadOptions, type ReadResult } from '../read.js';
import { shapeChecked } from '../shapeCheck.js';
import type { KeptResult } from '../keepers.js';
import { inLanes } from '../lanes.js';
import { swapWhenNoRunReads } from '../swapGuard.js';
import { assertRoomFor } from '../wikidata/diskRoom.js';
import { Batches, type TableBuildOptions } from '../wikipedia/tableRead.js';
import {
  articlesFound, dropFile, fileLeft, filesRead, keepEdition, keptEditions, recordFile, servesRunOf, stageArticles, stagedBytes, stageTitles,
  type FileRead, type KeptEdition, type StagedArticle, type StagedTitle,
} from './articleTables.js';
import { HOUSE_EDITIONS, type HouseEdition } from './editions.js';
import { articleOfLine, INDEX_SHAPE, type IndexedArticle } from './indexLine.js';

/**
 * Of the places looked for in an edition, the share it may lack, beyond a few.
 * A page moves or goes, and a house is added to Wikidata every day, which is no
 * reason to read an edition again; a field that moved loses nearly all.
 */
const MISSING_SHARE = 0.1;
const MISSING_FEW = 5;
const lacksFew = (missing: number, lookedFor: number): boolean => missing <= Math.max(MISSING_FEW, lookedFor * MISSING_SHARE);

/** Whether what was read for the places of `then` serves those looked for now. */
function serves(then: readonly string[], now: readonly string[]): boolean {
  const had = new Set(then);
  return lacksFew(now.filter(item => !had.has(item)).length, now.length);
}

/**
 * How many files of an edition are read at once. They share the host's
 * connections (`fetch.ts`), so more would wait for one another; one at a time
 * leaves the connections idle while bzip2, a core a file, unpacks it.
 */
const FILES_AT_ONCE = 3;

/**
 * What a build takes of the database's disk at most: every title of English
 * Wikipedia, some 18 million short rows, in the staging table until that edition
 * is kept, and the articles beside them.
 */
const STAGING_BYTES = 4 * 1024 ** 3;

/** An article with its text is some kilobytes, so fewer go to a write than titles. */
const ARTICLES_A_WRITE = 200;

/** The places that may be somebody's home, by the edition each one's article is read in. */
async function placesByEdition({ signal, onPhase }: TableBuildOptions): Promise<Map<string, string[]>> {
  const progress = {
    get cancel() { return signal.aborted; },
    set statusMessage(message: string) { onPhase(message); },
  };
  const door = wikidataDoor(progress, new WaitBudget(SPARQL_WAIT_BUDGET_MS), '[Dumps]');
  const step = async () => {
    signal.throwIfAborted();
    await delay(SPARQL_DELAY_MS);
  };
  const listed = readFamousPeople();
  const places = await candidateHomes(listed, await heldHomes(), {
    wikidata: { sparql: query => door(query), phase: onPhase, step }, onPhase,
  });
  signal.throwIfAborted();
  const byEdition = new Map<string, string[]>();
  for (const [item, { wiki }] of editionsOf(places)) byEdition.set(wiki, [...(byEdition.get(wiki) ?? []), item]);
  return byEdition;
}

/** Whether an edition needs no read: kept from this run or one a few weeks older, and looked through for all but a few of the places. */
export function editionStands(kept: KeptEdition | undefined, dumpDate: string, lookedFor: readonly string[]): boolean {
  if (!kept || !servesRunOf(kept.dumpDate, dumpDate)) return false;
  return serves(kept.lookedFor, lookedFor);
}

/** An edition to read: its files, and the places looked for in it. */
interface Edition { wiki: HouseEdition; files: DumpFile[]; lookedFor: readonly string[] }

/** The runs to try, best first: the one a build cut short was reading, then from `own`'s back to the oldest the host lists. */
async function runsToTry(own: DumpFile, left: FileRead | null, signal: AbortSignal): Promise<string[]> {
  const newest = searchIndexPartOf(own.fileName)!.dir;
  const listed = (await searchIndexRuns(url => fetchText(url, signal))).filter(dir => dir <= newest);
  const begun = left && searchIndexPartOf(left.fileName)?.dir;
  return begun && listed.includes(begun) ? [begun, ...listed.filter(dir => dir !== begun)] : listed;
}
/** What decides which editions are read: the places looked for now, what is kept, and what a build cut short had read. */
interface Standing { places: Map<string, string[]>; kept: Map<string, KeptEdition>; left: FileRead | null }

/** The places an edition begun from `dir` was begun for, where they serve those looked for now; null where none was. */
function begunFor(left: FileRead | null, wiki: string, dir: string, now: readonly string[]): readonly string[] | null {
  const begun = left && searchIndexPartOf(left.fileName);
  return begun?.wiki === wiki && begun.dir === dir && serves(left!.lookedFor, now) ? left!.lookedFor : null;
}

/** The editions to read from the run of `dir`, or the first one it has not finished. */
async function editionsOfRun(dir: string, { places, kept, left }: Standing, signal: AbortSignal): Promise<Edition[] | HouseEdition> {
  const editions: Edition[] = [];
  for (const wiki of HOUSE_EDITIONS) {
    const now = places.get(wiki) ?? [];
    const begun = begunFor(left, wiki, dir, now);
    if (!begun && editionStands(kept.get(wiki), isoDate(dir), now)) continue;
    const files = await searchIndexParts(url => fetchText(url, signal), wiki, dir);
    if (!files) return wiki;
    editions.push({ wiki, files, lookedFor: begun ?? now });
  }
  return editions;
}

/**
 * The editions to read and their files, all of one run and all found before any
 * is read: the first of the runs to try that has finished every one of them. An
 * edition begun goes on for the places it was begun for.
 */
async function editionsToRead(own: DumpFile, options: TableBuildOptions): Promise<Edition[]> {
  const standing: Standing = { places: await placesByEdition(options), kept: await keptEditions(), left: await fileLeft() };
  options.onPhase(`Finding the files of ${HOUSE_EDITIONS.length} Wikipedias...`);
  const lacks: string[] = [];
  for (const dir of await runsToTry(own, standing.left, options.signal)) {
    const editions = await editionsOfRun(dir, standing, options.signal);
    if (typeof editions !== 'string') return editions;
    lacks.push(`${editions} in that of ${isoDate(dir)}`);
  }
  throw new Error(`No run on the host has finished the search index of every edition: it lacks ${lacks.join(', ')}. Build again once one has`);
}

/** What is kept of a place's article: as much as Jev is sent, and the links those texts name. */
function stagedArticle({ item, title, revision, opening, text, links }: IndexedArticle): StagedArticle {
  const [first, further] = [sentText(opening, OPENING_CHARS), sentText(text, FURTHER_CHARS)];
  return { item, title, revision, opening: first, further, links: titlesNamed(`${first}\n${further}`, links) };
}

/** Stages the articles and the titles one file holds. */
function fileConsumer(fileName: string, lookedFor: readonly string[]): DumpConsumer {
  const places = new Set(lookedFor);
  const articles = new Batches<StagedArticle>(rows => stageArticles(fileName, rows), ARTICLES_A_WRITE);
  const titles = new Batches<StagedTitle>(rows => stageTitles(fileName, rows));
  return {
    async line(text) {
      const article = articleOfLine(text);
      if (article === null) return;
      const { item, title, redirects } = article;
      await titles.add({ title, item, redirect: false });
      for (const redirect of redirects) await titles.add({ title: redirect, item, redirect: true });
      if (places.has(item)) await articles.add(stagedArticle(article));
    },
    async commit() {
      await articles.flush();
      await titles.flush();
      await recordFile(fileName, lookedFor);
    },
    abort: () => dropFile(fileName),
  };
}

/** What the files a build read came to. */
class Totals {
  files = 0;
  bytes = 0;
  lines = 0;
  /** The read of the build's own file, where this build read it. */
  own: ReadResult | null = null;

  add(read: ReadResult, isOwn: boolean): void {
    this.files += 1;
    this.bytes += read.bytes;
    this.lines += read.lines;
    if (isOwn) this.own = read;
  }
}

/** Refuse an edition whose files held far fewer of the places than were looked for: a field moved, not the houses. */
export function refuseThinEdition(wiki: string, found: number, lookedFor: number): void {
  if (lacksFew(lookedFor - found, lookedFor)) return;
  throw new Error(`The search index of ${wiki} held ${found} of the ${lookedFor} articles looked for, so what is kept of it stays`);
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

/** What the copies of the files read at once take in `dir` besides what a build cut short left there of its first edition. */
async function copiesToCome({ files }: Edition, dir: string): Promise<number> {
  const largest = Math.max(...files.map(({ expectedBytes }) => expectedBytes ?? 0));
  const held = await Promise.all(files.map(({ fileName, expectedBytes }) => bytesHeld(join(dir, fileName), expectedBytes ?? 0)));
  return Math.max(0, FILES_AT_ONCE * largest - held.reduce((sum, bytes) => sum + bytes, 0));
}

/** Refuse to start where a disk is too short for what is still to be written: the staging tables on the database's, the copies on their own. */
async function checkRoom(first: Edition, { dumpsDir, onNote }: TableBuildOptions): Promise<void> {
  const copies = dumpsDir ? [{ dir: dumpsDir, bytes: await copiesToCome(first, dumpsDir) }] : [];
  const staging = Math.max(0, STAGING_BYTES - await stagedBytes());
  for (const note of await assertRoomFor('Keeping the articles', staging, undefined, copies)) onNote?.(note);
}

/** Read one edition and keep it; `place` says which it is of those this build reads, since the time left on the panel is this edition's alone. */
async function readEdition({ wiki, files, lookedFor }: Edition, place: string, own: DumpFile, totals: Totals, options: TableBuildOptions): Promise<string> {
  const had = await filesRead(files.map(({ fileName }) => fileName), lookedFor);
  const toRead = files.filter(({ fileName }) => !had.has(fileName));
  options.onPhase(`Reading the search index of ${wiki}, Wikipedia ${place}: ${toRead.length} of its ${files.length} files...`);
  const measure = measured(toRead, own, options);
  await inLanes(toRead, FILES_AT_ONCE, options.signal, async (file, signal) => {
    const consumer = shapeChecked(fileConsumer(file.fileName, lookedFor), file, INDEX_SHAPE, { writesAsItReads: true });
    const read = await readDump(file, consumer, { ...options, signal, onProgress: measure(file) });
    totals.add(read, file.fileName === own.fileName);
    if (options.dumpsDir) await removeCopies(options.dumpsDir, [file.fileName]);
  });
  refuseThinEdition(wiki, await articlesFound(), lookedFor.length);
  options.onPhase(`Keeping the articles of ${wiki}...`);
  const { articles } = await swapWhenNoRunReads(options, () => keepEdition({ wiki, dumpDate: files[0].date, buildId: options.buildId, lookedFor }));
  return `${wiki} ${articles.toLocaleString('en')} of ${lookedFor.length.toLocaleString('en')}`;
}

/** Keep the houses' articles from the run of `own`, the first file of English Wikipedia's index, or from the older one a build began with. */
export async function buildArticles(own: DumpFile, options: TableBuildOptions): Promise<KeptResult> {
  if (options.trial) throw new Error('The articles have no trial build: an edition is kept from its whole index');
  const totals = new Totals();
  const said: string[] = [];
  const editions = await editionsToRead(own, options);
  if (editions.length > 0) await checkRoom(editions[0], options);
  for (const [at, edition] of editions.entries()) said.push(await readEdition(edition, `${at + 1} of ${editions.length}`, own, totals, options));
  return {
    // The build's row records its own file, which a build before this one may have read, or no build had to.
    ...(totals.own ?? { bytes: 0, lines: 0, checksumActual: null, ownUnread: true }),
    summary: said.length === 0 ? 'nothing to read: every edition kept is recent enough' : `kept the articles found in ${said.join(', ')}, `
      + `from ${totals.files} files, ${totals.lines.toLocaleString('en')} lines and ${totals.bytes.toLocaleString('en')} bytes`,
  };
}
