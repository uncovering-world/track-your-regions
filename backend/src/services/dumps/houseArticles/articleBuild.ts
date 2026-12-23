/**
 * A keeping build of the articles of the houses that may have been a famous
 * person's (#3426, ADR-0300), cut from the weekly search index of thirty
 * Wikipedias: some 170 GB read for some 12,000 articles.
 *
 * The places are found first, the way the run that reads them finds them
 * (`lifeHomes/pool.ts`), and each is looked for in one edition. An edition's
 * files are then read one after another, and of each article two things are kept: its item under
 * its title and its redirects' titles, and, where it is one of the places, its
 * first characters and the links they name. With the last file of an edition
 * the titles tell which items those links are, and the edition is kept.
 *
 * Kept as it goes, on two levels. A file read and verified is not read again
 * by a build that goes on after a cut, and an edition kept stays kept, so only
 * the file being read is lost. Such a build goes on with the run it began with,
 * as long as the host lists it, though a newer one is out by then. A file's local copy goes once the file is read:
 * the whole of a run is more than the disk should hold, and nothing reads it twice.
 */

import { readFamousPeople } from '../../famousPeople/people.js';
import { FURTHER_CHARS, OPENING_CHARS, sentText } from '../../jev/homeQuestion.js';
import { editionsOf } from '../../sync/lifeHomes/articleStore.js';
import { titlesNamed } from '../../sync/lifeHomes/named.js';
import { candidateHomes, heldHomes } from '../../sync/lifeHomes/pool.js';
import { delay, SPARQL_DELAY_MS, SPARQL_WAIT_BUDGET_MS, WaitBudget, wikidataDoor } from '../../sync/wikidataUtils.js';
import { isoDate, searchIndexPartOf, searchIndexParts, searchIndexRuns, type DumpFile } from '../catalog.js';
import { fetchText } from '../fetch.js';
import { removeCopies } from '../localCopies.js';
import { readDump, type DumpConsumer, type ReadResult } from '../read.js';
import { shapeChecked } from '../shapeCheck.js';
import type { KeptResult } from '../keepers.js';
import { swapWhenNoRunReads } from '../swapGuard.js';
import { Batches, type TableBuildOptions } from '../wikipedia/tableRead.js';
import {
  articlesFound, dropFile, fileLeft, filesRead, keepEdition, keptEditions, recordFile, servesRunOf, stageArticles, stageTitles,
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

async function readEdition({ wiki, files, lookedFor }: Edition, own: DumpFile, totals: Totals, options: TableBuildOptions): Promise<string> {
  const had = await filesRead(files.map(({ fileName }) => fileName), lookedFor);
  for (const [i, file] of files.entries()) {
    if (had.has(file.fileName)) continue;
    options.onPhase(`Reading ${file.fileName}, file ${i + 1} of ${files.length} of ${wiki}...`);
    const consumer = shapeChecked(fileConsumer(file.fileName, lookedFor), file, INDEX_SHAPE, { writesAsItReads: true });
    const isOwn = file.fileName === own.fileName;
    // The build's own file is its row's read; any other is a step measured against its own size.
    const read = await readDump(file, consumer, isOwn ? options : {
      ...options,
      onProgress: ({ downloaded, read: done }) => options.onMeasure?.(done > 0 ? done : downloaded, file.expectedBytes ?? 0),
    });
    totals.add(read, isOwn);
    if (options.dumpsDir) await removeCopies(options.dumpsDir, [file.fileName]);
  }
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
  for (const edition of await editionsToRead(own, options)) said.push(await readEdition(edition, own, totals, options));
  return {
    // The build's row records its own file, which a build before this one may have read, or no build had to.
    ...(totals.own ?? { bytes: 0, lines: 0, checksumActual: null, ownUnread: true }),
    summary: said.length === 0 ? 'nothing to read: every edition kept is recent enough' : `kept the articles found in ${said.join(', ')}, `
      + `from ${totals.files} files, ${totals.lines.toLocaleString('en')} lines and ${totals.bytes.toLocaleString('en')} bytes`,
  };
}
