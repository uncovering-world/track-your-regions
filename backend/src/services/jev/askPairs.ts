/**
 * How a run of Famous people's places asks Jev about a text and a person it
 * names, whatever the question: a marker's inscription (`sync/lifeMarkers/`) or
 * a house's article (`sync/lifeHomes/`), a dozen calls at once. A call asks of
 * one pair, or of every pair its question asks together: an article's text is
 * then sent and paid for once, whoever it names (ADR-0299).
 *
 * - **An answer is kept** and asked again only when the text, the
 *   question's version or the model changes. An unsure one comes out
 *   differently when asked twice, so asking every run would change places back
 *   and forth. It is kept under the model Jev says answered, and looked for
 *   under the one asked, so an answer of another model is not used again.
 * - **An answer that did not come is never a no.** Jev not configured, over the
 *   AI spending limit, failing, or answering outside its options leaves the
 *   pair unread, which the caller treats as nothing known. So does a run that
 *   has spent what it may (`RunSpend`), where its source gives it a limit.
 */

import { AISpendingLimitReached } from '../ai/spendingLimit.js';
import { jevConfigured } from './jevClient.js';
import { isSpent, type RunSpend } from './jevSpend.js';

/** Texts asked about at once. */
const CONCURRENT_ASKS = 12;

/** Failures in a row after which the service is taken as down, and nothing more is asked this run. */
const FAILURES_IN_A_ROW = 12;

/** Whom one ask is about: a person, by their item and name. The caller adds the text. */
export interface AskedPerson {
  person: string;
  name: string;
}

/** Why the pairs left unread were: the first cause met, for the run's closing line. */
export type UnreadWhy = 'not-configured' | 'spending-limit' | 'run-limit' | 'failed';

/** The readings of a run's pairs, by the question's own key, and why any is missing. */
export interface Readings<R> {
  byPair: Map<string, R>;
  why: UnreadWhy | null;
}

export interface AskOptions {
  isCancelled?: () => boolean;
  /** Told after each answer how many are asked, of how many. */
  onAsked?: (asked: number, of: number) => void;
  /** What the run may spend, and what it has: shared by all its questions. */
  spend?: RunSpend;
}

/** What came of one call: a reading per pair asked, in their order, null for an answer outside its options, and how the call is kept. */
export interface Answered<R> {
  readings: ReadonlyArray<R | null>;
  inputTokens: number;
  keep: () => Promise<void>;
}

/** One question put to pairs of a person and a text. */
export interface PairQuestion<P extends AskedPerson, R> {
  /** What a pair is known by: the person and the text as sent. */
  keyOf: (pair: P) => string;
  /** The answers already kept about these people, by `keyOf`. */
  kept: (people: readonly string[]) => Promise<ReadonlyMap<string, R>>;
  /** What the pairs of one call share; each pair is a call of its own without it. */
  togetherBy?: (pair: P) => string;
  /** One call about the pairs it is given; it throws where the call failed. */
  ask: (pairs: readonly P[]) => Promise<Answered<R>>;
  /** Told the calls the run is about to make, before the first. */
  onCalls?: (calls: ReadonlyArray<readonly P[]>) => void;
}

/** What the workers of one run share. */
interface Asking<R> extends Readings<R> {
  /** Nothing more is asked: the limit was reached, or the service is down. */
  stopped: boolean;
  failuresInARow: number;
  spend?: RunSpend;
}

/** Nothing came of a call: why, and whether anything more is asked this run. */
function noteFailure(pair: AskedPerson, error: unknown, asking: Asking<unknown>): void {
  if (error instanceof AISpendingLimitReached) {
    asking.why = 'spending-limit';
    asking.stopped = true;
    return;
  }
  if (asking.spend) asking.spend.calls += 1;
  noteUnread(pair, error, asking);
}

/** A pair left unread, whether its call failed or its answer was none. */
function noteUnread(pair: AskedPerson, error: unknown, asking: Asking<unknown>): void {
  asking.why ??= 'failed';
  asking.failuresInARow += 1;
  if (asking.failuresInARow >= FAILURES_IN_A_ROW) asking.stopped = true;
  console.error('[jev] no reading about %s:', pair.person, error);
}

/** One call made and its answer kept; one that fails leaves its pairs unread. */
async function askOne<P extends AskedPerson, R>(pairs: readonly P[], question: PairQuestion<P, R>, asking: Asking<R>): Promise<void> {
  let answered: Answered<R>;
  try {
    answered = await question.ask(pairs);
  } catch (error) {
    noteFailure(pairs[0], error, asking);
    return;
  }
  if (asking.spend) {
    asking.spend.calls += 1;
    asking.spend.inputTokens += answered.inputTokens;
  }
  const refused = pairs.find((_pair, at) => answered.readings[at] === null);
  if (refused) noteUnread(refused, 'an answer outside its options', asking);
  else asking.failuresInARow = 0;
  for (const [at, pair] of pairs.entries()) {
    const reading = answered.readings[at];
    if (reading !== null) asking.byPair.set(question.keyOf(pair), reading);
  }
  // Kept either way, for what the call cost.
  await answered.keep();
}

/** The pairs as they are asked: together where the question says so, else each alone. */
function callsOf<P extends AskedPerson, R>(pairs: readonly P[], { togetherBy, keyOf }: PairQuestion<P, R>): P[][] {
  const calls = new Map<string, P[]>();
  for (const pair of pairs) {
    const key = (togetherBy ?? keyOf)(pair);
    const call = calls.get(key);
    if (call) call.push(pair);
    else calls.set(key, [pair]);
  }
  return [...calls.values()];
}

/**
 * What is read of every pair: the answer kept for it, or a new one. The pairs
 * missing from the answer are unread, for the one cause named.
 */
export async function askPairs<P extends AskedPerson, R>(
  pairs: readonly P[], question: PairQuestion<P, R>, options: AskOptions,
): Promise<Readings<R>> {
  const wanted = new Map(pairs.map(pair => [question.keyOf(pair), pair]));
  const byPair = new Map<string, R>();
  for (const [key, reading] of await question.kept([...new Set(pairs.map(pair => pair.person))])) {
    if (wanted.has(key)) byPair.set(key, reading);
  }
  const left = [...wanted].filter(([key]) => !byPair.has(key)).map(([, pair]) => pair);
  if (left.length === 0) return { byPair, why: null };
  if (!jevConfigured()) return { byPair, why: 'not-configured' };

  const asking: Asking<R> = { byPair, why: null, stopped: false, failuresInARow: 0, spend: options.spend };
  const calls = callsOf(left, question);
  question.onCalls?.(calls);
  let next = 0;
  let asked = 0;
  const work = async () => {
    while (next < calls.length && !asking.stopped && !options.isCancelled?.()) {
      if (asking.spend && isSpent(asking.spend)) {
        asking.why = 'run-limit';
        asking.stopped = true;
        return;
      }
      const pairs = calls[next++];
      await askOne(pairs, question, asking);
      asked += pairs.length;
      options.onAsked?.(asked, left.length);
    }
  };
  // Every worker settles before a failure of the store is passed on, so no answer paid for is left unkept.
  const settled = await Promise.allSettled(Array.from({ length: Math.min(CONCURRENT_ASKS, calls.length) }, work));
  const failed = settled.find(result => result.status === 'rejected');
  if (failed) throw failed.reason;
  return { byPair, why: asking.why };
}
