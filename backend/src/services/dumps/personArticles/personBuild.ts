/**
 * A keeping build of the articles about the world's most read people (#3384,
 * ADR-0336): the wikitext of the two longest articles about each, over ten
 * Wikipedias.
 *
 * A Wikipedia's articles are one file of up to 27 GB, many bzip2 streams end to
 * end, and its index says at which byte the stream of a page starts
 * (`multistream.ts`). So the index is read whole, and of the articles only the
 * streams that hold a person's, one after another. An index is verified by its
 * published checksum. A range of the articles' file cannot be: a stream counts
 * as read once every byte asked for came, it ended cleanly and it held every
 * page looked for (`readStreams`, `pagesOfBlock`).
 *
 * The parts are some five thousand requests, one after another. Where the host
 * answers that it is asked too much, the build waits as long as it says and asks
 * again (`askedToWait`), for no more than `MOST_WAITING_MS` in all.
 *
 * An edition read is not read again by a build that goes on after a cut from
 * the same run, for the same articles. The copy in place is replaced with the
 * last edition, whole or not at all.
 */

import { join } from 'node:path';
import { multistreamFiles, type DumpFile } from '../catalog.js';
import { fetchText, HostAnswered, hostFailure } from '../fetch.js';
import type { KeptResult } from '../keepers.js';
import { bytesHeld } from '../rangedDownload.js';
import { CutDownload, readDump, readStreams, type ReadOptions, type ReadResult } from '../read.js';
import { RetrySignal, WaitBudget, withRetries } from '../../sync/sourceRetry.js';
import { shapeChecked } from '../shapeCheck.js';
import { swapWhenNoRunReads } from '../swapGuard.js';
import { assertRoomFor } from '../wikidata/diskRoom.js';
import { Batches, type TableBuildOptions } from '../wikipedia/tableRead.js';
import { PERSON_EDITIONS, type PersonEdition } from './editions.js';
import { lettersOf, longestOfEach, type Measured } from './length.js';
import { articlesLookedFor, type LookedFor, type PeopleByTitle } from './lookedFor.js';
import { BlockFinder, INDEX_SHAPE, pagesOfBlock, type Block, type FoundPage } from './multistream.js';
import { editionIsRead, keepArticles, recordEdition, redirectsMet, stageArticles, staged, stagedArticles, type PersonArticle } from './personTables.js';

/**
 * What a build takes of the database's disk, by estimate: every article found
 * in the staging table, some five thousand, the new copy beside the one it
 * replaces, and the new copy's write-ahead log.
 */
const TABLE_BYTES = 2 * 1024 ** 3;

/** An article's text runs to some hundred kilobytes, so few go to a write. */
const ARTICLES_A_WRITE = 20;

/** The share of the people who must have an article for the copy to be kept: fewer is a file whose form changed, not people forgotten. */
const PEOPLE_SHARE = 0.9;

/** How long a build waits in all where the host asks it to. */
const MOST_WAITING_MS = 60 * 60_000;
/** How often one part is asked for again. */
const MOST_WAITS = 60;
/** The wait where the host names none. */
const UNNAMED_WAIT_MS = 60_000;

/** An edition to read: where its articles stand, the articles themselves, and whose are looked for. */
interface Edition { wiki: PersonEdition; index: DumpFile; articles: DumpFile; lookedFor: PeopleByTitle }

/** What the build read of the host's files, and the waiting it has left. */
interface Totals { own: ReadResult | null; bytes: number; blocks: number; waiting: WaitBudget }

/**
 * The files of every edition in the run of `own`, found before any is read. The
 * copy is of one run, so an edition whose run is not finished fails the build,
 * which names every such one.
 */
async function editionsOfRun(own: DumpFile, { titles }: LookedFor, signal: AbortSignal): Promise<Edition[]> {
  const dir = own.date.replaceAll('-', '');
  const editions: Edition[] = [];
  const unfinished: string[] = [];
  for (const wiki of PERSON_EDITIONS) {
    const files = await multistreamFiles(url => fetchText(url, signal), wiki, dir);
    signal.throwIfAborted();
    if (files) editions.push({ wiki, ...files, lookedFor: titles.get(wiki)! });
    else unfinished.push(wiki);
  }
  if (unfinished.length > 0) {
    throw new Error(`The ${own.date} run has not finished the articles of ${unfinished.join(', ')}, so the copy in place stays. Build again once it has`);
  }
  return editions;
}

/** Leave staged only the editions a build cut short had read, and answer the ones still to read. */
async function editionsToRead(editions: readonly Edition[]): Promise<Edition[]> {
  const toRead: Edition[] = [];
  for (const edition of editions) if (!await editionIsRead(edition.articles.fileName, edition.lookedFor)) toRead.push(edition);
  await staged.leaveOnly(editions.filter(edition => !toRead.includes(edition)).map(({ articles }) => articles.fileName));
  return toRead;
}

/** Refuse to start where a disk is too short for the tables or for the indexes still to come. */
async function checkRoom(editions: readonly Edition[], { dumpsDir, onNote }: TableBuildOptions): Promise<void> {
  const held = async ({ index }: Edition, dir: string) => bytesHeld(join(dir, index.fileName), index.expectedBytes ?? 0);
  const copies = dumpsDir ? [{
    dir: dumpsDir,
    bytes: (await Promise.all(editions.map(async edition => Math.max(0, (edition.index.expectedBytes ?? 0) - await held(edition, dumpsDir))))).reduce((sum, bytes) => sum + bytes, 0),
  }] : [];
  for (const note of await assertRoomFor('Keeping the articles', Math.max(0, TABLE_BYTES - await staged.sizeOnDisk()), undefined, copies)) onNote?.(note);
}

/** The streams of an edition that hold the articles looked for, from its index. */
async function blocksOf({ index, articles, lookedFor }: Edition, own: DumpFile, totals: Totals, options: TableBuildOptions): Promise<Block[]> {
  const isOwn = index.fileName === own.fileName;
  const finder = new BlockFinder(lookedFor);
  const reading: ReadOptions = isOwn ? options : {
    ...options, onProgress: ({ downloaded, read }) => options.onMeasure?.(Math.max(downloaded, read), index.expectedBytes ?? 0),
  };
  const read = await readDump(index, shapeChecked({
    line: text => finder.line(text), commit: async () => undefined, abort: async () => undefined,
  }, index, INDEX_SHAPE, { writesAsItReads: false }), reading);
  if (articles.expectedBytes === null) throw new Error(`The host gives no size for ${articles.fileName}, so where its last stream ends cannot be told`);
  finder.finish(articles.expectedBytes);
  totals.bytes += read.bytes;
  if (isOwn) totals.own = read;
  return finder.blocks;
}

/** An article as it is kept, with its length. */
function articleOf(wiki: PersonEdition, { person, title, id, revision, timestamp, wikitext }: FoundPage): PersonArticle {
  if (revision === null || timestamp === null) throw new Error(`Page ${id} of ${wiki} names no revision, so its form has changed`);
  return { person, wiki, title, pageId: id, revision, revisedAt: timestamp, letters: lettersOf(wikitext), wikitext };
}

/**
 * The wait a host asks for: a 429, or a 503 that names one. Any other failure is
 * thrown on as it came, and so is a wait the build has no time or no attempt
 * left for: a 503 is then the network's, which the build is started again after.
 */
function askedToWait(error: unknown, attempt: number, { remainingMs }: WaitBudget): RetrySignal | Error {
  if (error instanceof HostAnswered && (error.status === 429 || (error.status === 503 && error.retryAfter !== null))) {
    const said = Number(error.retryAfter);
    const wait = said > 0 ? said * 1000 : UNNAMED_WAIT_MS;
    return attempt < MOST_WAITS && wait <= remainingMs ? new RetrySignal(wait, `The host answered ${error.status}`) : error;
  }
  return error instanceof Error ? error : new Error(String(error));
}

/** The text of one block, asked for again after a wait where the host asks for one. */
async function textOfBlock(articles: DumpFile, { from, to }: Block, reading: string, { waiting }: Totals, { signal, onPhase }: TableBuildOptions): Promise<string> {
  let waited = false;
  const text = await withRetries(() => readStreams(articles, from, to, signal), {
    logPrefix: '[Articles about famous people]', retries: MOST_WAITS, budget: waiting, isCancelled: () => signal.aborted,
    classify: (error, attempt) => askedToWait(error, attempt, waiting),
    onWait: ({ backoffMs }) => {
      waited = true;
      onPhase(`Waiting ${Math.ceil(backoffMs / 1000)} s, as the host asked...`);
    },
  });
  if (waited) onPhase(reading);
  return text;
}

/** Read the streams one after another and stage the articles in them; answers how many were articles and how many redirects. */
async function readBlocks({ wiki, articles }: Edition, blocks: readonly Block[], reading: string, totals: Totals, options: TableBuildOptions): Promise<{ found: number; redirects: number }> {
  const rows = new Batches<PersonArticle>(batch => stageArticles(articles.fileName, batch), ARTICLES_A_WRITE);
  const total = blocks.reduce((sum, { from, to }) => sum + to - from + 1, 0);
  let read = 0;
  let redirects = 0;
  for (const block of blocks) {
    options.signal.throwIfAborted();
    const text = await textOfBlock(articles, block, reading, totals, options).catch((error: unknown) => {
      options.signal.throwIfAborted();
      const failure = hostFailure(error);
      // Of the file only these streams are wanted, so its size is no measure of what was left.
      throw failure ? new CutDownload(failure, { ...articles, expectedBytes: null }, read, false, error) : error;
    });
    for (const page of pagesOfBlock(text, block)) {
      if (page.redirectTo === null) await rows.add(articleOf(wiki, page));
      else redirects += 1;
    }
    read += block.to - block.from + 1;
    totals.blocks += 1;
    options.onMeasure?.(read, total);
  }
  await rows.flush();
  totals.bytes += read;
  return { found: rows.written, redirects };
}

/** Read one edition into the staging, and record it once all of it is there. */
async function readEdition(edition: Edition, place: string, own: DumpFile, totals: Totals, options: TableBuildOptions): Promise<void> {
  const { wiki, articles, lookedFor } = edition;
  options.onPhase(`Finding the people in the index of ${wiki}, Wikipedia ${place}...`);
  const blocks = await blocksOf(edition, own, totals, options);
  const reading = `Reading the articles of ${wiki}, Wikipedia ${place}...`;
  options.onPhase(reading);
  const { found, redirects } = await readBlocks(edition, blocks, reading, totals, options);
  if (found === 0) throw new Error(`The ${own.date} run of ${wiki} held none of the ${lookedFor.size} articles looked for, so the copy in place stays`);
  await recordEdition(articles.fileName, lookedFor, redirects);
}

/** Refuse a copy that lacks more than a tenth of the people. The staging goes with it, since a next build would find every edition read. */
async function refuseThinCopy(articles: readonly Measured[], people: number): Promise<number> {
  const had = new Set(articles.map(({ person }) => person)).size;
  if (had >= people * PEOPLE_SHARE) return had;
  await staged.empty();
  throw new Error(`Only ${had} of the ${people} people have an article in the files, so the copy in place stays`);
}

/** Keep the two longest articles about each person from the run of `own`, the index of English Wikipedia. */
export async function buildPersonArticles(own: DumpFile, options: TableBuildOptions): Promise<KeptResult> {
  if (options.trial) throw new Error('The articles about famous people have no trial build: the copy is cut from every edition');
  const { signal, onPhase, buildId } = options;
  onPhase(`Finding the articles of ${PERSON_EDITIONS.length} Wikipedias...`);
  const lookedFor = await articlesLookedFor();
  const editions = await editionsOfRun(own, lookedFor, signal);
  const toRead = await editionsToRead(editions);
  if (toRead.length > 0) await checkRoom(toRead, options);
  const totals: Totals = { own: null, bytes: 0, blocks: 0, waiting: new WaitBudget(MOST_WAITING_MS) };
  for (const edition of toRead) await readEdition(edition, `${editions.indexOf(edition) + 1} of ${editions.length}`, own, totals, options);

  const articles = await stagedArticles();
  const had = await refuseThinCopy(articles, lookedFor.people);
  const sought = editions.reduce((sum, edition) => sum + edition.lookedFor.size, 0);
  const redirects = await redirectsMet();
  const chosen = longestOfEach(articles);
  onPhase('Keeping the new copy...');
  const kept = await swapWhenNoRunReads(options, () => keepArticles(chosen, { dumpDate: own.date, buildId, people: had }));
  const byEdition = PERSON_EDITIONS.map(wiki => `${wiki} ${chosen.filter(article => article.wiki === wiki).length}`).join(', ');
  return {
    ...(totals.own ?? { bytes: 0, lines: 0, checksumActual: null, ownUnread: true as const }),
    summary: `kept ${kept.toLocaleString('en')} articles about ${had} of ${lookedFor.people} people from the run of ${own.date}: ${byEdition}. `
      + `Of ${sought.toLocaleString('en')} titles looked for, ${redirects} lead to another article and ${sought - redirects - articles.length} are in no index. `
      + `Read ${totals.blocks.toLocaleString('en')} parts of the articles' files, ${totals.bytes.toLocaleString('en')} bytes with the indexes`,
  };
}
