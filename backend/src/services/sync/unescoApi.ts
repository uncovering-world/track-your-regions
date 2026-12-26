/**
 * The World Heritage list as the run reads it: UNESCO's `whc001` export, from
 * its local copy in `DUMPS_DIR` (#2075).
 *
 * The export is an entry of the dump catalog (`unesco-whc001` in
 * `services/dumps/catalog.ts`): one file a day it is taken, fetched whole by
 * the pipeline's own code under the host's rules, with the sha256 of its bytes
 * recorded on the fetch, since UNESCO publishes none (`heldCopies.ts`). A copy
 * in place stands for a week (`UNESCO_FRESH_DAYS`) and is read from disk,
 * held to its recorded sha256, asking the portal nothing; an older one, one
 * taken before the run read a field it now reads, or none, is fetched first. A deployment with no dumps directory reads the export
 * straight from the portal, as every dump is read there, and keeps nothing.
 *
 * `data.unesco.org` runs Opendatasoft's Explore API v2.1, and its rules are
 * published in its own response headers: 10 000 calls a day, anonymous, which
 * a run now spends at most one of a week. `/exports` is what the platform
 * documents for taking a dataset whole, one call for the 1273 records, where
 * `/records` is capped at 100 rows and `offset + limit <= 10000`. The fields
 * asked for are the ones the run reads (`unescoFields.ts`).
 *
 * The portal's `robots.txt` closes `/api/` to every agent but Googlebot. That is
 * Opendatasoft's default file, written for crawlers, and it does not decide this
 * call (ADR-0148): the dataset page lists this export as its download, and the
 * platform documents it for programs. UNESCO's terms bar API clients from bulk
 * download save under an applicable licence, and the dataset is CC BY-SA 4.0.
 * The source's record holds the reading and the terms, with their dates
 * (`docs/sources/global/unesco-world-heritage-list.md`).
 *
 * The pipeline never retries a request; the run does, around the fetch, so one
 * 502 from the portal's front end waits rather than ends the run.
 */

import { readFile } from 'node:fs/promises';
import { HostAnswered, hostFailure } from '../dumps/fetch.js';
import { holdCopy, readFromHost } from '../dumps/heldCopies.js';
import { dumpsDir } from '../dumps/localCopies.js';
import { CutDownload, isDamagedRead } from '../dumps/read.js';
import { recordCopyRead } from '../dumps/runInputs.js';
import {
  withRetries,
  abortOn,
  backoffFromRetryAfter,
  exponentialBackoff,
  RetrySignal,
  WaitBudget,
  type SourceWait,
} from './sourceRetry.js';
import { waitMessage } from './wikidataUtils.js';
import type { SyncProgress, UnescoApiRecord } from './types.js';
import { UNESCO_EXPORT_FIELDS } from './unescoFields.js';
import { feedParagraphs, feedText, withComponentMarks } from './unescoText.js';

const LOG_PREFIX = '[UNESCO Sync]';

/** How long a copy of the list stands before the run takes a new one: the other copies' weekly interval (`keepers.ts`). */
export const UNESCO_FRESH_DAYS = 7;

/**
 * Long, because the whole list in one answer is megabytes and their portal is
 * not fast every day; still finite, because a socket that never closes would
 * otherwise hang the run with nothing on screen.
 */
const UNESCO_TIMEOUT_MS = 120000;
const UNESCO_MAX_RETRIES = 6;
/** Their portal is not Wikidata's query cluster; a minute between attempts is patient enough. */
const UNESCO_BACKOFF_CEILING_MS = 60000;

/** A body read from the portal's stream that would not parse: retried like a 502, for the same reason. */
class MalformedUnescoBody extends Error {}

/**
 * The verified copy was gone when it was read: a build that took a newer one
 * between the verification and the read retired it (`retireOlderCopies`), and
 * the next attempt reads the newer.
 */
class CopyRetired extends Error {}

/** How much of an unparseable body to quote: enough to see, bounded so a log stays a log. */
const BODY_CONTEXT = 200;

/**
 * What a failure of a read says: worth waiting out, with its label, or not (a
 * 4xx, a refusal). Every 5xx is the portal's trouble, a 500 as much as a 502.
 */
function retryLabel(error: unknown): string | null {
  if (error instanceof MalformedUnescoBody) return 'UNESCO malformed body';
  if (error instanceof CopyRetired) return 'UNESCO copy replaced';
  if (isDamagedRead(error)) return 'UNESCO export damaged';
  if (error instanceof Error && error.name === 'AbortError') return 'UNESCO timeout';
  if (error instanceof HostAnswered && (error.status === 429 || error.status >= 500)) return `UNESCO ${error.status}`;
  const failure = error instanceof CutDownload ? error.failure : hostFailure(error);
  return failure ? 'UNESCO network error' : null;
}

/** The wait before the next attempt: what a 429 asked for in its `Retry-After`, else the doubling. */
function backoffOf(error: unknown, attempt: number): number {
  if (error instanceof HostAnswered && error.status === 429) {
    return backoffFromRetryAfter(Number(error.retryAfter), attempt, UNESCO_BACKOFF_CEILING_MS);
  }
  return exponentialBackoff(attempt, UNESCO_BACKOFF_CEILING_MS);
}

function classifyUnescoException(error: unknown, attempt: number, retries: number): RetrySignal | Error {
  if (error instanceof RetrySignal) return error;
  const label = retryLabel(error);
  if (attempt < retries && label) return new RetrySignal(backoffOf(error, attempt), label);
  const message = error instanceof Error ? error.message : String(error);
  return new Error(`UNESCO's list could not be read: ${message}`);
}

/** The records a body holds, refused where it is not the list's array. */
function parseRecords(body: string): UnescoApiRecord[] {
  try {
    const parsed: unknown = JSON.parse(body);
    // A cast is not a check: a 200 carrying an error envelope would otherwise
    // become a `records.length` of `undefined` and an orchestrator iterating a
    // non-array.
    if (!Array.isArray(parsed)) throw new MalformedUnescoBody(`expected an array of records, got ${typeof parsed}`);
    return parsed as UnescoApiRecord[];
  } catch (error) {
    if (error instanceof MalformedUnescoBody) throw error;
    throw new MalformedUnescoBody(
      `${error instanceof Error ? error.message : String(error)} — `
      + `${Buffer.byteLength(body, 'utf8')} bytes, near: ${JSON.stringify(body.slice(0, BODY_CONTEXT))}`,
    );
  }
}

/** The list read from the portal's stream, where no dumps directory is kept: named on the run's row as today's export. */
async function readLive(progress: SyncProgress, signal: AbortSignal): Promise<UnescoApiRecord[]> {
  const live = await readFromHost('unesco-whc001', signal);
  const records = parseRecords(live.text);
  // The list read is today's export, whatever copy a ledger last recorded.
  if (progress.logId !== null) await recordCopyRead(progress.logId, live.file.key, live.file.date);
  return records;
}

/** The fields the run reads and no record carries: the portal sends a field it was asked for on every record, `null` where it is empty. */
const fieldsLacking = (records: readonly UnescoApiRecord[]): string[] =>
  UNESCO_EXPORT_FIELDS.filter((field) => !records.some((record) => field in record));

/**
 * The list read from its copy, the one in place where it stands, else one
 * fetched now. A copy lacks a field where it was taken before the run read it,
 * and it does not stand then, however young: the field would read as empty on
 * every site. One taken today is kept, since a day has one file.
 */
async function readHeld(progress: SyncProgress, signal: AbortSignal): Promise<UnescoApiRecord[]> {
  const { records, takenOn } = await readCopy(progress, signal, UNESCO_FRESH_DAYS);
  const lacking = fieldsLacking(records);
  if (lacking.length === 0) return records;
  const ofToday = takenOn === new Date().toISOString().slice(0, 10);
  console.warn(`${LOG_PREFIX} The copy of ${takenOn} does not hold ${lacking.join(', ')}, ${ofToday ? 'and a day has one' : 'so today\'s is taken'}`);
  return ofToday ? records : (await readCopy(progress, signal, 0)).records;
}

/** The records of the copy younger than `freshForDays`, or of today's fetched now, named on the run's row. */
async function readCopy(
  progress: SyncProgress, signal: AbortSignal, freshForDays: number,
): Promise<{ records: UnescoApiRecord[]; takenOn: string }> {
  const held = await holdCopy('unesco-whc001', {
    runner: 'sync:unesco', signal, isCancelled: () => progress.cancel, freshForDays,
  });
  console.log(`${LOG_PREFIX} ${held.fetched ? 'Took' : 'Reading'} ${held.file.fileName}`);
  const text = await readFile(held.path, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    throw new CopyRetired(`${held.file.fileName} was replaced by a newer copy before it was read`, { cause: error });
  });
  const records = parseRecords(text);
  if (progress.logId !== null) await recordCopyRead(progress.logId, held.file.key, held.file.date);
  return { records, takenOn: held.file.date };
}

/** One attempt, under the request's timeout and the run's cancel: the copy where a dumps directory is kept, else the portal's stream. */
async function attemptRead(progress: SyncProgress): Promise<UnescoApiRecord[]> {
  const { signal, release } = abortOn(UNESCO_TIMEOUT_MS, () => progress.cancel);
  try {
    return await (dumpsDir() ? readHeld(progress, signal) : readLive(progress, signal));
  } finally {
    release();
  }
}

/**
 * The whole World Heritage list. No page count to report: the list is one
 * file, and what the panel can honestly say while it is fetched is that it is
 * waiting, which is also what it says when the portal is having a bad day,
 * through the same reporter the Wikidata collectors use.
 */
export async function readUnescoRecords(
  progress: SyncProgress,
  budget = new WaitBudget(900000),
): Promise<UnescoApiRecord[]> {
  progress.status = 'fetching';
  progress.statusMessage = 'Reading the World Heritage list from the copy of UNESCO\'s export...';

  const records = await withRetries(
    () => attemptRead(progress),
    {
      logPrefix: LOG_PREFIX,
      retries: UNESCO_MAX_RETRIES,
      budget,
      isCancelled: () => progress.cancel,
      onWait: (wait: SourceWait) => {
        progress.statusMessage = waitMessage('UNESCO', wait, budget);
      },
      classify: classifyUnescoException,
    },
  );

  // The denominator, not the numerator. `progress` is how many records have been
  // *processed*, and setting it here would park the bar at 100% through the
  // Wikipedia-link query and the whole write phase.
  progress.total = records.length;
  progress.statusMessage = `Read ${records.length} records`;
  console.log(`${LOG_PREFIX} Read ${records.length} records`);
  return records.map(recordAsText);
}

/**
 * The record's names and short descriptions as plain text, the feed's inline
 * markup read once here for every reader after (#1610, #1179).
 *
 * The English name takes the marks its components' names keep
 * (`withComponentMarks`), and a name in another language follows it only where
 * it is the English name as sent: SGang Gwaay's French and Spanish names are
 * the English one, while the Spanish *Sitio Roberto Burle Marx* translates the
 * Portuguese *Sítio* its component keeps, and stays a translation.
 */
export function recordAsText(record: UnescoApiRecord): UnescoApiRecord {
  const read = { ...record };
  const english = typeof record.name_en === 'string' ? feedText(record.name_en) : null;
  const marked = english === null ? null : withComponentMarks(english, componentNames(record.components_list));
  for (const field of NAME_FIELDS) {
    const value = read[field];
    if (typeof value !== 'string') continue;
    const text = feedText(value);
    read[field] = text === english && marked !== null ? marked : text;
  }
  for (const field of DESCRIPTION_FIELDS) {
    const value = read[field];
    if (typeof value === 'string') read[field] = feedParagraphs(value);
  }
  return read;
}

/**
 * The names the components list gives, read as text. Nothing where the list is
 * not the JSON the export writes: the run's own parser
 * (`parseComponentsList`) says so for the site by name, and a name is no reason
 * to fail the read here.
 */
function componentNames(componentsList: string | undefined): string[] {
  if (!componentsList) return [];
  let entries: unknown;
  try {
    entries = JSON.parse(componentsList);
  } catch {
    return [];
  }
  if (!Array.isArray(entries)) return [];
  return entries
    .map(entry => (entry !== null && typeof entry === 'object' && 'name' in entry ? entry.name : null))
    .filter((name): name is string => typeof name === 'string')
    .map(feedText);
}

const NAME_FIELDS = ['name_en', 'name_fr', 'name_es', 'name_ru', 'name_ar', 'name_zh'] as const;
const DESCRIPTION_FIELDS = ['short_description_en', 'short_description_fr'] as const;
