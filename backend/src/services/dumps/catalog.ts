/**
 * The public dumps the catalogue reads (ADR-0101), and how the newest complete
 * file of each is found. Every URL the pipeline fetches is built here from a
 * fixed host and a name the host's own listing gave: nothing a caller sends
 * becomes a URL.
 *
 * A dated directory, never a `latest-` link: a `latest-` link can be repointed
 * while a 100 GB download is in flight, and on 2026-10-13 Wikidata's
 * `latest-all.json.gz` was a 38-byte stub while the new dump was written. A
 * file counts as complete when its host has published its checksum (Wikidata's
 * `sha1sums.txt`, a Wikipedia run's `dumpstatus.json`, a content export's
 * `SHA256SUMS`); the monthly pageview
 * files have none, so their size and a clean end of the compressed stream are
 * what verifies them (`read.ts`).
 *
 * OpenStreetMap's planet is on a host of its own (ADR-0134). Its server's
 * `robots.txt` keeps every agent but `wget` off its listings, so the planet is
 * found without one: its weekly files are named by the Monday they start
 * (`planet-261012.osm.pbf`), and the newest is the most recent Monday whose
 * `.md5` the host serves.
 *
 * GADM's GeoPackage and UNESCO's `whc001` export are each one file with no
 * listing and no published checksum (#2075): GADM's is the one version the
 * loader reads, UNESCO's is made afresh on each request and dated by the day
 * it was taken. Neither is asked of its host to resolve: a sha256 is recorded
 * on the first verified fetch of the file instead (`checksumRecorded`).
 */

import { readFile } from 'node:fs/promises';
import { UNESCO_EXPORT_FIELDS } from '../sync/unescoFields.js';
import { zipEntryNames } from './zipEntries.js';

export const WIKIMEDIA_DUMPS = 'https://dumps.wikimedia.org';
export const OSM_PLANET = 'https://planet.openstreetmap.org';
export const GADM_HOST = 'https://geodata.ucdavis.edu';
export const UNESCO_DATA = 'https://data.unesco.org';

/** Every dump the catalog knows, by key: what a route accepts and a build is named by. */
export const DUMP_KEYS = [
  'wikidata-entities', 'enwiki-page', 'enwiki-page-props', 'enwiki-linktarget', 'enwiki-categorylinks',
  'pageviews-user', 'wikipedia-redirects', 'wikidata-redirects', 'wikivoyage-usage', 'wikivoyage-pages',
  'wikipedia-articles', 'person-articles', 'commons-files', 'osm-planet', 'gadm', 'unesco-whc001',
] as const;
export type DumpKey = typeof DUMP_KEYS[number];

/** One dated file of a dump, as its host lists it. */
export interface DumpFile {
  key: DumpKey;
  fileName: string;
  url: string;
  /** The dump's own date, `YYYY-MM-DD`. */
  date: string;
  checksum: { kind: 'sha1' | 'md5' | 'sha256'; value: string } | null;
  expectedBytes: number | null;
  /**
   * How the file's text is decoded to lines, or `none` for a binary file a
   * tool reads whole (the planet's PBF): that one is kept as a verified local
   * copy and never read by lines (`holdVerifiedCopy` in `read.ts`).
   */
  compression: 'gzip' | 'bzip2' | 'none';
}

/**
 * The host has no such file: it answered 404. A resolver passes over a file
 * the host does not have yet, and fails on any other error, since a host
 * that is down or limiting is no answer about which file is newest.
 */
export class NotOnHost extends Error {}

/** Reads a host's page as text: `fetchText` in `fetch.ts`, a fake in the specs. It throws `NotOnHost` on a 404. */
export type TextReader = (url: string) => Promise<string>;
/** The size a host answers for a file (`Content-Length`), or null. */
export type SizeReader = (url: string) => Promise<number | null>;

export interface DumpDescriptor {
  key: DumpKey;
  /** Who publishes the dump, which the admin panel groups by. */
  source: string;
  title: string;
  /** Whether a file is a day's dump or a month's counts, which its date stands for. */
  datedBy: 'day' | 'month';
  /** What the dump holds, for the admin panel, in a plain sentence or two (`DUMP_WORDS`). */
  about: string;
  /** How a file of it is read and verified, which the panel shows behind an info mark (`DUMP_WORDS`). */
  how: string;
  /**
   * The copy whose build reads this dump's file as one of its inputs, where it
   * keeps nothing of its own: English Wikipedia's page properties, link targets
   * and category links are read by the structure build of `enwiki-page`. The
   * panel names it under that copy, not as a row that was never built (#2415).
   */
  inputOf?: DumpKey;
  /** Whether a name is one of the dump's dated files, which a local copy keeps (#1456). */
  isFileName: (name: string) => boolean;
  /**
   * Whether a name is one of the other files a build of the dump reads beside
   * its own, each kept in the local copy too: every counted edition's redirect
   * and page tables, Wikidata's page table, every Wikivoyage edition's usage
   * and page tables, English Wikivoyage's page properties (#2419). A newer one
   * replaces the older copy as the dump's own file does.
   */
  readsAlso?: (name: string) => boolean;
  /**
   * False where a build the network cut is never tried again: the planet,
   * whose failed update waits for the next one (ADR-0134 decision 1,
   * ADR-0136 decision 3). Every other dump's build is (#2419).
   */
  retriesACut?: false;
  /**
   * A dump whose host publishes no checksum and no newer file to look for
   * (#2075): GADM's one version and UNESCO's export. A sha256 is recorded on
   * the first verified fetch of a file, on its ledger row, and every later
   * read of the file is held to it (`recordedChecksums.ts`). A copy that has
   * one is read in place and never fetched again (`holdVerifiedCopy`), and the
   * worker never asks the host for a newer file (`newestOnHost.ts`).
   */
  checksumRecorded?: true;
  /**
   * False for a file the host makes afresh on each request and names no size
   * of (UNESCO's export): it is fetched whole from its first byte
   * (`downloadWhole`), since a range of a second answer is no part of the first.
   */
  resumes?: false;
  /**
   * What is wrong with a fetched copy whose bytes no checksum vouches for yet,
   * or null: read before its sha256 is recorded, so an error the host answered
   * with a 200 is never recorded as the file (`holdVerifiedCopy`).
   */
  wrongWith?: (path: string) => Promise<string | null>;
  /**
   * The newest complete file the host lists, or, with `only`, the newest of
   * those whose name it accepts: a build from the local copy resolves the
   * copy's own file, so its checksum and size are still the host's.
   */
  resolve(read: TextReader, size: SizeReader, only?: (fileName: string) => boolean): Promise<DumpFile | null>;
  /**
   * The date (`YYYY-MM-DD`) of the newest run the host lists whose job for
   * this dump is still waiting or running, or null where it lists none: the
   * run of 1 December with English Wikipedia's table jobs waiting (#2716).
   * Only a host that states a run's jobs says it; another dump has none.
   */
  writing?(read: TextReader): Promise<string | null>;
}

/** A dump as its resolver knows it, before the panel's words are put to it (`DUMP_WORDS`). */
type DumpSource = Omit<DumpDescriptor, 'about' | 'how' | 'inputOf'>;

const DIGITS = /^\d+$/;

/** `prefix`, then a date of `digits` digits, then `suffix`: the name of one of a dump's dated files. */
function datedName(prefix: string, digits: number, suffix: string): (name: string) => boolean {
  return name => name.length === prefix.length + digits + suffix.length
    && name.startsWith(prefix) && name.endsWith(suffix)
    && DIGITS.test(name.slice(prefix.length, prefix.length + digits));
}

/** A name the pipeline will write to disk or put in a URL: one path segment, nothing else. */
const SAFE_NAME = /^[A-Za-z0-9._-]+$/;

export function safeFileName(name: string): string {
  if (!SAFE_NAME.test(name)) throw new Error(`Refusing a dump file name that is not one plain segment: ${name}`);
  return name;
}

export const isoDate = (yyyymmdd: string) => `${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6, 8)}`;

/** The dated directories a listing names (`20261012/`), newest first. */
export function datedDirectories(html: string): string[] {
  const dates = [...html.matchAll(/href="(\d{8})\/"/g)].map(m => m[1]);
  return [...new Set(dates)].sort().reverse();
}

/** The sha1 a `sha1sums.txt` gives a file, or null where it lists none. */
export function sha1Of(sums: string, fileName: string): string | null {
  for (const line of sums.split('\n')) {
    const [hash, name] = line.trim().split(/\s+/);
    if (name === fileName && /^[0-9a-f]{40}$/.test(hash ?? '')) return hash;
  }
  return null;
}

/** The sha256 a `SHA256SUMS` gives a file, or null where it lists none. */
export function sha256Of(sums: string, fileName: string): string | null {
  for (const line of sums.split('\n')) {
    const [hash, name] = line.trim().split(/\s+/);
    if (name === fileName && /^[0-9a-f]{64}$/.test(hash ?? '')) return hash;
  }
  return null;
}

/** The md5 a `.md5` file gives for `fileName` (`<hash>  <name>`), or null where it names another file. */
export function md5Of(text: string, fileName: string): string | null {
  const [hash, name] = text.trim().split(/\s+/);
  return name === fileName && /^[0-9a-f]{32}$/.test(hash ?? '') ? hash : null;
}

/** How many dated directories back a resolver looks before it says there is none. */
const DIRECTORIES_TRIED = 6;

function wikidataJson(key: DumpKey, part: 'all', title: string): DumpSource {
  const base = `${WIKIMEDIA_DUMPS}/wikidatawiki/entities`;
  return {
    key, source: 'Wikidata', title, datedBy: 'day', isFileName: datedName('wikidata-', 8, `-${part}.json.gz`),
    async resolve(read, size, only) {
      for (const dir of datedDirectories(await read(`${base}/`)).slice(0, DIRECTORIES_TRIED)) {
        const fileName = safeFileName(`wikidata-${dir}-${part}.json.gz`);
        if (only && !only(fileName)) continue;
        const sha1 = sha1Of(await read(`${base}/${dir}/wikidata-${dir}-sha1sums.txt`).catch(() => ''), fileName);
        if (!sha1) continue;
        const url = `${base}/${dir}/${fileName}`;
        return { key, fileName, url, date: isoDate(dir), checksum: { kind: 'sha1', value: sha1 }, expectedBytes: await size(url), compression: 'gzip' };
      }
      return null;
    },
  };
}

interface DumpStatus {
  jobs?: Record<string, { status?: string; files?: Record<string, { size?: number; sha1?: string; url?: string }> }>;
}

/**
 * One file of a wiki's dated dump run, where its status file says the job that
 * wrote it is done and gives its sha1: `wiki` is the edition's database name
 * (`enwiki`, `zh_min_nanwiki`, `enwikivoyage`), `dir` the run's date
 * (`20261001`), `suffix` what follows the date in the file's name. Null where
 * the run has not finished it.
 */
export async function wikiRunFile(
  read: TextReader, key: DumpKey, wiki: string, dir: string, job: string, suffix: string, compression: DumpFile['compression'],
): Promise<DumpFile | null> {
  if (!/^[a-z_]+wiki(voyage)?$/.test(wiki) || !DIGITS.test(dir)) throw new Error(`Refusing a wiki dump directory that is not one: ${wiki}/${dir}`);
  const base = `${WIKIMEDIA_DUMPS}/${wiki}/${dir}`;
  let status: DumpStatus;
  try {
    status = JSON.parse(await read(`${base}/dumpstatus.json`)) as DumpStatus;
  } catch {
    return null;
  }
  const entry = status.jobs?.[job];
  const fileName = `${wiki}-${dir}-${suffix}`;
  const file = entry?.files?.[fileName];
  if (entry?.status !== 'done' || !file?.sha1 || !/^[0-9a-f]{40}$/.test(file.sha1)) return null;
  return {
    key, fileName: safeFileName(fileName), url: `${base}/${fileName}`, date: isoDate(dir),
    checksum: { kind: 'sha1', value: file.sha1 }, expectedBytes: file.size ?? null, compression,
  };
}

/** The states a run's status file gives a job it has not finished: not started, or started. */
const UNFINISHED_JOB = new Set(['waiting', 'in-progress']);

/**
 * The date of a wiki's newest run, where its status file says the job is not
 * finished yet (`waiting`, `in-progress`), or null: a newest run that wrote the
 * job, or one that failed it, is no run being written.
 */
export async function wikiRunWriting(read: TextReader, wiki: string, job: string): Promise<string | null> {
  const base = `${WIKIMEDIA_DUMPS}/${wiki}`;
  const [dir] = datedDirectories(await read(`${base}/`));
  if (!dir) return null;
  let status: DumpStatus;
  try {
    status = JSON.parse(await read(`${base}/${dir}/dumpstatus.json`)) as DumpStatus;
  } catch {
    return null;
  }
  return UNFINISHED_JOB.has(status.jobs?.[job]?.status ?? '') ? isoDate(dir) : null;
}

/** How the newest file one job of a wiki's runs writes is found: in the newest run that has finished the job. */
function newestOfRuns(wiki: string, key: DumpKey, job: string, suffix: string, compression: DumpFile['compression']): Pick<DumpSource, 'resolve' | 'writing'> {
  const base = `${WIKIMEDIA_DUMPS}/${wiki}`;
  return {
    async resolve(read, _size, only) {
      for (const dir of datedDirectories(await read(`${base}/`)).slice(0, DIRECTORIES_TRIED)) {
        if (only && !only(`${wiki}-${dir}-${suffix}`)) continue;
        const file = await wikiRunFile(read, key, wiki, dir, job, suffix, compression);
        if (file) return file;
      }
      return null;
    },
    writing: read => wikiRunWriting(read, wiki, job),
  };
}

/** The file of one table in a Wikipedia edition's dump directory, as `wikiRunFile` finds it. */
export async function wikipediaTableFile(
  read: TextReader, key: DumpKey, wiki: string, dir: string, job: string, table: string,
): Promise<DumpFile | null> {
  if (!/^[a-z_]+wiki$/.test(wiki)) throw new Error(`Refusing a Wikipedia dump directory that is not one: ${wiki}/${dir}`);
  return wikiRunFile(read, key, wiki, dir, job, `${table}.sql.gz`, 'gzip');
}

/** The job of a wiki's run that writes which Wikidata items each page uses, and the file it writes. */
export const USAGE_JOB = 'wbcentityusagetable';
export const USAGE_SUFFIX = 'wbc_entity_usage.sql.gz';

/**
 * English Wikivoyage's item usage, the build's own file: a build reads every
 * edition's usage table of the same date (#1768).
 */
const wikivoyageUsage: DumpSource = {
  key: 'wikivoyage-usage',
  source: 'Wikivoyage editions',
  title: 'Item usage',
  datedBy: 'day',
  isFileName: datedName('enwikivoyage-', 8, `-${USAGE_SUFFIX}`),
  readsAlso: name => /^[a-z_]+wikivoyage-\d{8}-(wbc_entity_usage|page)\.sql\.gz$/.test(name),
  ...newestOfRuns('enwikivoyage', 'wikivoyage-usage', USAGE_JOB, USAGE_SUFFIX, 'gzip'),
};

/** The job that writes a wiki's page properties, among them each page's Wikidata item. */
export const PAGE_PROPS_JOB = 'pagepropstable';

/**
 * Where MediaWiki Content File Exports publish every wiki's current revisions
 * (#2355): one dated directory a month, `<wiki>/<YYYY-MM-DD>/xml/bzip2/`, as of
 * 00:00 UTC on the 1st and published about a week later, with a `SHA256SUMS`
 * that appears only once the whole export is written. dumps.wikimedia.org calls
 * the XML dumps of a wiki's own run deprecated and names these their
 * replacement (https://wikitech.wikimedia.org/wiki/MediaWiki_Content_File_Exports).
 */
export const CONTENT_CURRENT = `${WIKIMEDIA_DUMPS}/other/mediawiki_content_current`;

/** An export's part: the wiki, the export's date, and the page ids it holds, both ends inclusive. */
const CONTENT_PART = /^enwikivoyage-(\d{4}-\d{2}-\d{2})-p\d+p\d+\.xml\.bz2$/;

/** The dated directories an exports listing names (`2026-10-01/`), newest first. */
export function contentDirectories(html: string): string[] {
  const dates = [...html.matchAll(/href="(\d{4}-\d{2}-\d{2})\/"/g)].map(m => m[1]);
  return [...new Set(dates)].sort().reverse();
}

/**
 * English Wikivoyage's articles, the build's own file: a build reads it and
 * the same date's page properties of the wiki's own run, and keeps every
 * article's text and item, which the world-view extraction reads instead of
 * the live wiki (#2089). Read from the content exports since #2355; a wiki this
 * size is one part, and an export the host splits into more is refused by name
 * rather than read in part.
 */
const wikivoyagePages: DumpSource = {
  key: 'wikivoyage-pages',
  source: 'Wikivoyage editions',
  title: 'English Wikivoyage\'s articles',
  datedBy: 'day',
  isFileName: name => CONTENT_PART.test(name),
  readsAlso: datedName('enwikivoyage-', 8, '-page_props.sql.gz'),
  async resolve(read, size, only) {
    const base = `${CONTENT_CURRENT}/enwikivoyage`;
    for (const date of contentDirectories(await read(`${base}/`)).slice(0, DIRECTORIES_TRIED)) {
      const dir = `${base}/${date}/xml/bzip2`;
      let sums: string;
      try {
        sums = await read(`${dir}/SHA256SUMS`);
      } catch (error) {
        if (error instanceof NotOnHost) continue;
        throw error;
      }
      const parts = sums.split('\n').map(line => line.trim().split(/\s+/)[1] ?? '')
        .filter(name => CONTENT_PART.exec(name)?.[1] === date);
      if (parts.length === 0) continue;
      if (parts.length > 1) {
        throw new Error(`English Wikivoyage's ${date} export is in ${parts.length} parts, and this build reads one`);
      }
      const fileName = safeFileName(parts[0]);
      if (only && !only(fileName)) continue;
      const sha256 = sha256Of(sums, fileName);
      if (!sha256) continue;
      const url = `${dir}/${fileName}`;
      return { key: 'wikivoyage-pages', fileName, url, date, checksum: { kind: 'sha256', value: sha256 }, expectedBytes: await size(url), compression: 'bzip2' };
    }
    return null;
  },
};

/** One table of a wiki's run, found in the newest run that has written it. */
function wikiTable(
  wiki: string, key: DumpKey, job: string, table: string, title: string, source: string,
  readsAlso?: (name: string) => boolean,
): DumpSource {
  return {
    key, source, title, datedBy: 'day',
    isFileName: datedName(`${wiki}-`, 8, `-${table}.sql.gz`),
    ...(readsAlso ? { readsAlso } : {}),
    ...newestOfRuns(wiki, key, job, `${table}.sql.gz`, 'gzip'),
  };
}

function enwikiTable(
  key: DumpKey, job: string, table: string, title: string, source = 'English Wikipedia',
  readsAlso?: (name: string) => boolean,
): DumpSource {
  return wikiTable('enwiki', key, job, table, title, source, readsAlso);
}

/**
 * The file of a month's pageviews, from the month's first day: `2026-09-01` is
 * `pageviews-202609-user.bz2`. Readership's twelve are found by it (#1436), and
 * so is the last month of a year an admin asks for by its end (#2230).
 */
export const pageviewsFileName = (month: string) => `pageviews-${month.slice(0, 4)}${month.slice(5, 7)}-user.bz2`;

const pageviews: DumpSource = {
  key: 'pageviews-user',
  source: 'Wikimedia pageviews',
  title: 'Readers per article, by month',
  datedBy: 'month',
  isFileName: datedName('pageviews-', 6, '-user.bz2'),
  async resolve(read, size, only) {
    const years = [...(await read(`${PAGEVIEWS_MONTHLY}/`)).matchAll(/href="(\d{4})\/"/g)].map(m => m[1]).sort().reverse();
    return only ? pageviewsNamed(years, size, only) : newestPageviews(years, read, size);
  },
};

const PAGEVIEWS_MONTHLY = `${WIKIMEDIA_DUMPS}/other/pageview_complete/monthly`;

/** The month's file as the host lists it, if it does: `month` is `YYYY-MM`. */
async function pageviewsFile(year: string, month: string, size: SizeReader): Promise<DumpFile | null> {
  const fileName = safeFileName(pageviewsFileName(`${month}-01`));
  const bytes = await size(`${PAGEVIEWS_MONTHLY}/${year}/${month}/${fileName}`);
  return bytes === null ? null : { key: 'pageviews-user', fileName, url: `${PAGEVIEWS_MONTHLY}/${year}/${month}/${fileName}`, date: `${month}-01`, checksum: null, expectedBytes: bytes, compression: 'bzip2' };
}

/**
 * A month asked for by name (readership's twelve, #1436; the last month of a
 * year asked for by its end, #2230) is looked for in its own directory, which
 * its name says, in whatever year the host still lists: no year's listing is
 * read, only the file's size asked.
 */
async function pageviewsNamed(years: readonly string[], size: SizeReader, only: (fileName: string) => boolean): Promise<DumpFile | null> {
  for (const year of years) {
    for (let m = 12; m >= 1; m--) {
      const month = `${year}-${String(m).padStart(2, '0')}`;
      if (!only(safeFileName(pageviewsFileName(`${month}-01`)))) continue;
      const file = await pageviewsFile(year, month, size);
      if (file) return file;
    }
  }
  return null;
}

/** The newest month the host has finished: among the last three months of the last two years listed. */
async function newestPageviews(years: readonly string[], read: TextReader, size: SizeReader): Promise<DumpFile | null> {
  for (const year of years.slice(0, 2)) {
    const months = [...(await read(`${PAGEVIEWS_MONTHLY}/${year}/`)).matchAll(/href="(\d{4}-\d{2})\/"/g)].map(m => m[1]).sort().reverse();
    for (const month of months.slice(0, 3)) {
      const file = await pageviewsFile(year, month, size);
      if (file) return file;
    }
  }
  return null;
}

const SEARCH_INDEX = `${WIKIMEDIA_DUMPS}/other/cirrus_search_index`;
/** A part of a wiki's search index: `enwiki_content-20261220-00000.json.bz2`, `commonswiki_file-20261220-00132.json.bz2`. */
const INDEX_PART = /^([a-z_]+wiki)_(content|file)-(\d{8})-(\d{5})\.json\.bz2$/;

/** The two indexes the builds read: a Wikipedia's articles and the files of Wikimedia Commons. */
const INDEX_OF = { content: 'wikipedia-articles', file: 'commons-files' } as const;
export type SearchIndex = keyof typeof INDEX_OF;

/** The wiki, the index and the run's directory a part's name tells, or null where it is no part of a search index. */
export function searchIndexPartOf(fileName: string): { wiki: string; index: SearchIndex; dir: string } | null {
  const [, wiki, index, dir] = INDEX_PART.exec(fileName) ?? [];
  return wiki ? { wiki, index: index as SearchIndex, dir } : null;
}

/** The directories of the runs the host lists, newest first, finished or not. */
export async function searchIndexRuns(read: TextReader): Promise<string[]> {
  return datedDirectories(await read(`${SEARCH_INDEX}/`)).slice(0, DIRECTORIES_TRIED);
}

/**
 * The parts of one of a wiki's search indexes in the run of `dir`, in order, or null
 * where the run has not finished them: the host writes `_SUCCESS` beside the
 * parts once all are there. It publishes no checksum, and its listing gives each
 * part's size to the byte.
 */
export async function searchIndexParts(read: TextReader, wiki: string, dir: string, index: SearchIndex = 'content'): Promise<DumpFile[] | null> {
  if (!/^[a-z_]+wiki$/.test(wiki) || !DIGITS.test(dir)) throw new Error(`Refusing a search index directory that is not one: ${wiki}/${dir}`);
  const base = `${SEARCH_INDEX}/${dir}/index_name=${wiki}_${index}`;
  const listing = await read(`${base}/`).catch((error: unknown) => {
    if (error instanceof NotOnHost) return '';
    throw error;
  });
  if (!listing.includes('href="_SUCCESS"')) return null;
  const parts = listing.split('\n').flatMap((line): DumpFile[] => {
    const fileName = /href="([^"]+)"/.exec(line)?.[1] ?? '';
    const bytes = /\s(\d+)\s*$/.exec(line)?.[1];
    if (!INDEX_PART.test(fileName) || !fileName.startsWith(`${wiki}_${index}-${dir}-`)) return [];
    if (bytes === undefined) throw new Error(`${base}/ gives no size for ${fileName}`);
    return [{
      key: INDEX_OF[index], fileName: safeFileName(fileName), url: `${base}/${fileName}`, date: isoDate(dir),
      checksum: null, expectedBytes: Number(bytes), compression: 'bzip2',
    }];
  }).sort((a, b) => a.fileName.localeCompare(b.fileName));
  if (parts.length === 0) throw new Error(`${base}/ lists no part of the index it calls finished`);
  parts.forEach(({ fileName }, i) => {
    if (Number(INDEX_PART.exec(fileName)![4]) !== i) throw new Error(`${base}/ lists ${fileName} where part ${i} is due`);
  });
  return parts;
}

/** The first part of a wiki's index in the newest run that has finished it. */
const firstIndexPart = (wiki: string, index: SearchIndex): DumpSource['resolve'] => async (read, _size, only) => {
  for (const dir of await searchIndexRuns(read)) {
    if (only && !only(`${wiki}_${index}-${dir}-00000.json.bz2`)) continue;
    const parts = await searchIndexParts(read, wiki, dir, index);
    if (parts) return parts[0];
  }
  return null;
};

/**
 * The search index of the Wikipedias, which holds each article's text (ADR-0300).
 * The build's own file is the first part of English Wikipedia's; it reads the
 * rest, and the other editions', of the same run.
 */
const wikipediaArticles: DumpSource = {
  key: 'wikipedia-articles',
  source: 'Wikipedia editions',
  title: 'Article texts',
  datedBy: 'day',
  isFileName: datedName('enwiki_content-', 8, '-00000.json.bz2'),
  readsAlso: name => searchIndexPartOf(name)?.index === 'content',
  resolve: firstIndexPart('enwiki', 'content'),
};

/**
 * The job that joins the parts of a wiki's multistream dump into one file of
 * all its articles and one index of them. The job before it,
 * `articlesmultistreamdump`, writes the parts alone, each named by its page ids.
 */
export const MULTISTREAM_JOB = 'articlesmultistreamdumprecombine';
const MULTISTREAM_ARTICLES = 'pages-articles-multistream.xml.bz2';
const MULTISTREAM_INDEX = 'pages-articles-multistream-index.txt.bz2';

/**
 * A Wikipedia's articles in the run of `dir`, as one bzip2 file of streams of a
 * hundred pages each, with the index of where each page's stream starts
 * (ADR-0336), or null where the run has not finished them.
 */
export async function multistreamFiles(read: TextReader, wiki: string, dir: string): Promise<{ index: DumpFile; articles: DumpFile } | null> {
  const file = (suffix: string) => wikiRunFile(read, 'person-articles', wiki, dir, MULTISTREAM_JOB, suffix, 'bzip2');
  const [index, articles] = [await file(MULTISTREAM_INDEX), await file(MULTISTREAM_ARTICLES)];
  return index && articles ? { index, articles } : null;
}

/**
 * Where each article of a Wikipedia stands in the file of them all (ADR-0336).
 * The build's own file is English Wikipedia's index; it reads the index of the
 * other editions of the same run, and of each edition's articles only the
 * streams that hold the people's.
 */
const personArticles: DumpSource = {
  key: 'person-articles',
  source: 'Wikipedia editions',
  title: 'Index of the articles',
  datedBy: 'day',
  isFileName: datedName('enwiki-', 8, `-${MULTISTREAM_INDEX}`),
  readsAlso: name => /^[a-z_]+wiki-\d{8}-pages-articles-multistream-index\.txt\.bz2$/.test(name),
  ...newestOfRuns('enwiki', 'person-articles', MULTISTREAM_JOB, MULTISTREAM_INDEX, 'bzip2'),
};

/** The wiki whose files the catalogue's pictures are. */
export const COMMONS_WIKI = 'commonswiki';

/**
 * The search index of Wikimedia Commons' files (ADR-0332). The build's own file
 * is the first part, and it reads the rest of the same run.
 */
const commonsFiles: DumpSource = {
  key: 'commons-files',
  source: 'Wikimedia Commons',
  title: 'Files',
  datedBy: 'day',
  isFileName: datedName('commonswiki_file-', 8, '-00000.json.bz2'),
  readsAlso: name => searchIndexPartOf(name)?.index === 'file',
  resolve: firstIndexPart(COMMONS_WIKI, 'file'),
};

/** How many weeks before this one the planet's resolver looks: the host keeps its weekly files far longer. */
const PLANET_WEEKS_BACK = 6;

/** `YYMMDD` of the Monday on or before `day`, `weeksBack` weeks earlier, in UTC. */
function mondayCode(day: Date, weeksBack: number): string {
  const monday = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()));
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7) - 7 * weeksBack);
  return monday.toISOString().slice(2, 10).replaceAll('-', '');
}

const planet: DumpSource = {
  key: 'osm-planet',
  source: 'OpenStreetMap',
  title: 'Planet',
  datedBy: 'day',
  retriesACut: false,
  isFileName: datedName('planet-', 6, '.osm.pbf'),
  async resolve(read, size, only) {
    const base = `${OSM_PLANET}/pbf`;
    for (let weeks = 0; weeks <= PLANET_WEEKS_BACK; weeks += 1) {
      const code = mondayCode(new Date(), weeks);
      const fileName = safeFileName(`planet-${code}.osm.pbf`);
      if (only && !only(fileName)) continue;
      // A week whose file is not out yet answers 404 for its checksum. Any
      // other failure ends the resolve: passing over it could pick an older
      // planet, a download of some 95 GB for nothing.
      const text = await read(`${base}/${fileName}.md5`).catch((error: unknown) => {
        if (error instanceof NotOnHost) return null;
        throw error;
      });
      if (text === null) continue;
      // A checksum the host serves but that names no md5 for this file is no
      // answer either: an older planet is not taken in its place.
      const md5 = md5Of(text, fileName);
      if (!md5) throw new Error(`${base}/${fileName}.md5 gives no md5 for ${fileName}`);
      const url = `${base}/${fileName}`;
      return { key: 'osm-planet', fileName, url, date: isoDate(`20${code}`), checksum: { kind: 'md5', value: md5 }, expectedBytes: await size(url), compression: 'none' };
    }
    return null;
  },
};

/** The GADM version the loader reads, and the day it was released (gadm.org; Wikipedia's GADM article). */
export const GADM_VERSION = '4.1';
const GADM_RELEASED = '2022-07-16';
/**
 * The copy's name: GADM's own file name after the version's day, so a copy's
 * date reads off its name as every other copy's does (`localCopies.ts`).
 */
export const GADM_FILE = `gadm-${GADM_RELEASED.replaceAll('-', '')}-gadm_410-gpkg.zip`;

/**
 * What a first download of GADM's file holds where it is the file: a zip that
 * lists a GeoPackage. An error page the host answered 200 with, or a body cut
 * short where no size was named, would otherwise have its sha256 recorded for
 * good, and every true download after it refused.
 */
async function notGadmsZip(path: string): Promise<string | null> {
  const names = await zipEntryNames(path);
  if (typeof names === 'string') return names;
  return names.some(name => name.endsWith('.gpkg')) ? null : `its zip lists no GeoPackage (${names.slice(0, 5).join(', ') || 'no entry'})`;
}

/**
 * GADM's world GeoPackage, zipped (#2075): the one file `npm run db:load-gadm`
 * reads. GADM's terms forbid passing it on, so it is kept in the dumps
 * directory, read by the loader there and never served or copied out.
 */
const gadm: DumpSource = {
  key: 'gadm',
  source: 'GADM',
  title: `World boundaries, GADM ${GADM_VERSION}`,
  datedBy: 'day',
  checksumRecorded: true,
  wrongWith: notGadmsZip,
  isFileName: name => name === GADM_FILE,
  async resolve(_read, _size, only) {
    if (only && !only(GADM_FILE)) return null;
    return {
      key: 'gadm', fileName: GADM_FILE, url: `${GADM_HOST}/gadm/gadm4.1/gadm_410-gpkg.zip`, date: GADM_RELEASED,
      checksum: null, expectedBytes: null, compression: 'none',
    };
  },
};

/** UNESCO's export of the World Heritage List, the fields the run reads (`unescoFields.ts`). */
export const WHC001_EXPORT = `${UNESCO_DATA}/api/explore/v2.1/catalog/datasets/whc001/exports/json`;
/** How many days back a copy asked for by name is looked for: the run takes a new one after a week (`unescoApi.ts`). */
const WHC001_DAYS_BACK = 366;
const DAY_MS = 24 * 60 * 60 * 1000;

/** What a copy of the export holds where it is the list: an array of records, not an error the portal answered 200 with. */
async function notTheList(path: string): Promise<string | null> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    return `it is not JSON (${(error as Error).message})`;
  }
  return Array.isArray(parsed) ? null : `it holds ${typeof parsed}, not the list's array of records`;
}

/**
 * UNESCO's `whc001` export (#2075), the list the World Heritage run reads: one
 * file a day it is taken, `unesco-<yyyymmdd>-whc001.json`. The portal makes it
 * afresh on each request and names neither its size nor a checksum, so it is
 * fetched whole, and resolving it asks the portal nothing: each request counts
 * against its daily allowance.
 */
const whc001: DumpSource = {
  key: 'unesco-whc001',
  source: 'UNESCO',
  title: 'World Heritage List',
  datedBy: 'day',
  checksumRecorded: true,
  resumes: false,
  wrongWith: notTheList,
  isFileName: datedName('unesco-', 8, '-whc001.json'),
  async resolve(_read, _size, only) {
    for (let days = 0; days <= (only ? WHC001_DAYS_BACK : 0); days += 1) {
      const date = new Date(Date.now() - days * DAY_MS).toISOString().slice(0, 10);
      const fileName = safeFileName(`unesco-${date.replaceAll('-', '')}-whc001.json`);
      if (only && !only(fileName)) continue;
      const url = `${WHC001_EXPORT}?select=${encodeURIComponent(UNESCO_EXPORT_FIELDS.join(','))}`;
      return { key: 'unesco-whc001', fileName, url, date, checksum: null, expectedBytes: null, compression: 'none' };
    }
    return null;
  },
};

/**
 * What the panel says of each dump (#2415, `docs/tech/interface-writing.md`):
 * what it holds in plain words, and how a file of it is read and verified,
 * shown behind an info mark. One place for the words, so a reader of the
 * descriptors above sees the mechanics and the admin sees the sentence.
 */
const DUMP_WORDS: Record<DumpKey, Pick<DumpDescriptor, 'about' | 'how' | 'inputOf'>> = {
  'wikidata-entities': {
    about: 'Every Wikidata item, with all its statements. The Wikidata copy is cut from it.',
    how: 'One entity a line, verified against the sha1 Wikidata publishes beside the file.',
  },
  'enwiki-page': {
    about: 'Every page of English Wikipedia, with its title and whether it is a redirect.',
    how: 'The page table of the wiki\'s run, verified by the sha1 its status file gives. The structure build reads it with the page properties, link targets and category links of the same date.',
  },
  'enwiki-page-props': {
    about: 'The Wikidata item of each English Wikipedia article.',
    how: 'The page_props table of the wiki\'s run, verified by the sha1 its status file gives.',
    inputOf: 'enwiki-page',
  },
  'enwiki-linktarget': {
    about: 'The title each category link of English Wikipedia names.',
    how: 'The linktarget table of the wiki\'s run, verified by the sha1 its status file gives.',
    inputOf: 'enwiki-page',
  },
  'enwiki-categorylinks': {
    about: 'Which category each page of English Wikipedia is in.',
    how: 'The categorylinks table of the wiki\'s run, verified by the sha1 its status file gives.',
    inputOf: 'enwiki-page',
  },
  'wikipedia-redirects': {
    about: 'Each redirect of the Wikipedia editions readership counts, and the article it points to.',
    how: 'English Wikipedia\'s redirect table, and the redirect and page tables of the same date in every counted edition, each verified by the sha1 its status file gives.',
  },
  'wikidata-redirects': {
    about: 'Each Wikidata item merged into another, and the item it now points to.',
    how: 'Wikidata\'s redirect table and the page table of the same run, each verified by the sha1 its status file gives.',
  },
  'pageviews-user': {
    about: 'How many people read each article of every edition, month by month.',
    how: 'One file a month, people only. No checksum is published: the host\'s size and a clean end of the bzip2 stream verify it.',
  },
  'wikivoyage-usage': {
    about: 'Which Wikidata items each Wikivoyage edition\'s pages use.',
    how: 'English Wikivoyage\'s usage table, and the usage and page tables of the same date in every edition, each verified by the sha1 its status file gives.',
  },
  'wikivoyage-pages': {
    about: 'Every page of English Wikivoyage, with its text and its Wikidata item.',
    how: 'The monthly content export, verified by its sha256, and the page properties of the same date, verified by their sha1.',
  },
  'wikipedia-articles': {
    about: 'The text of every Wikipedia article. Of the houses that may have been a famous person\'s, the first of each article is kept, with the people it links.',
    how: 'The weekly search index of 30 Wikipedias, about 170 GB, three files at a time. Each file is deleted once it is read. No checksum is published: the host\'s size and a clean end of the bzip2 stream verify each one.',
  },
  'person-articles': {
    about: 'Where each article stands in the file of all articles, for ten Wikipedias. The copy keeps the two longest articles about each of the world\'s most read people.',
    how: 'Each of the ten indexes is verified by its published sha1. Of the articles, about 3 GB is fetched: only the parts that hold these people. A part counts once its bzip2 stream ends cleanly and it holds every article looked for.',
  },
  'commons-files': {
    about: 'Every file of Wikimedia Commons, with what it is filed under. Of the pictures that may show a place of the catalogue or a plaque, the copy keeps what Commons says of them.',
    how: 'The weekly search index of the files, about 150 GB, three files at a time. Each file is deleted once it is read. No checksum is published: the host\'s size and a clean end of the bzip2 stream verify each one.',
  },
  'osm-planet': {
    about: 'The whole OpenStreetMap map, released weekly. The OpenStreetMap layer is cut from it.',
    how: 'One file read whole by the layer\'s tools, verified by its md5 and kept on disk, then brought forward with the daily diffs.',
  },
  'gadm': {
    about: 'The world\'s administrative boundaries, from countries down to districts. The map\'s divisions are loaded from it.',
    how: 'One file, kept on this server and never passed on, as GADM\'s terms ask. GADM publishes no checksum: its sha256 is recorded on the first download, and every later read must match it.',
  },
  'unesco-whc001': {
    about: 'Every World Heritage site as UNESCO lists it: its names, place, criteria, danger listing and components. The World Heritage sync reads it.',
    how: 'UNESCO\'s export of the list, taken whole and dated by the day it was taken. No checksum is published: its sha256 is recorded on download, and every later read must match it. The sync takes a new copy once this one is a week old.',
  },
};

const DESCRIPTORS: readonly DumpSource[] = [
  wikidataJson('wikidata-entities', 'all', 'All entities'),
  enwikiTable('enwiki-page', 'pagetable', 'page', 'Pages'),
  enwikiTable('enwiki-page-props', PAGE_PROPS_JOB, 'page_props', 'Page properties'),
  enwikiTable('enwiki-linktarget', 'linktargettable', 'linktarget', 'Link targets'),
  enwikiTable('enwiki-categorylinks', 'categorylinkstable', 'categorylinks', 'Category links'),
  enwikiTable('wikipedia-redirects', 'redirecttable', 'redirect', 'Redirects',
    'Wikipedia editions', name => /^[a-z_]+wiki-\d{8}-(redirect|page)\.sql\.gz$/.test(name)),
  wikiTable('wikidatawiki', 'wikidata-redirects', 'redirecttable', 'redirect', 'Item redirects',
    'Wikidata', datedName('wikidatawiki-', 8, '-page.sql.gz')),
  pageviews,
  wikivoyageUsage,
  wikivoyagePages,
  wikipediaArticles,
  personArticles,
  commonsFiles,
  planet,
  gadm,
  whc001,
];

export const DUMPS: readonly DumpDescriptor[] = DESCRIPTORS.map(dump => ({ ...dump, ...DUMP_WORDS[dump.key] }));

export function dumpNamed(key: string): DumpDescriptor | undefined {
  return DUMPS.find(dump => dump.key === key);
}
