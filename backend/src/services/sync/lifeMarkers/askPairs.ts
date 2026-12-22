/**
 * How a run asks Jev about its markers' inscriptions, whatever the question
 * (`reading.ts`, `acts.ts`): one ask per person and inscription, a dozen at once.
 *
 * - **An answer is kept** and asked again only when the inscription, the
 *   question's version or the model changes. An unsure one comes out
 *   differently when asked twice, so asking every run would change places back
 *   and forth. It is kept under the model Jev says answered, and looked for
 *   under the one asked, so an answer of another model is not used again.
 * - **An answer that did not come is never a no.** Jev not configured, over the
 *   AI spending limit, failing, or answering outside its options leaves the
 *   pair unread, which the caller treats as nothing known.
 */

import { jevConfigured } from '../../jev/jevClient.js';
import { sentInscription } from '../../jev/lifeQuestion.js';
import { AISpendingLimitReached } from '../../ai/spendingLimit.js';

/** Inscriptions asked about at once. */
const CONCURRENT_ASKS = 12;

/** Failures in a row after which the service is taken as down, and nothing more is asked this run. */
const FAILURES_IN_A_ROW = 12;

/** One question: a person, by their item and name, and what the marker says. */
export interface Pair {
  person: string;
  name: string;
  inscription: string;
}

/** Why the pairs left unread were: the first cause met, for the run's closing line. */
export type UnreadWhy = 'not-configured' | 'spending-limit' | 'failed';

/** The readings of a run's pairs, by `pairKey`, and why any is missing. */
export interface Readings<R> {
  byPair: Map<string, R>;
  why: UnreadWhy | null;
}

/** What a pair is known by: the person and the inscription as sent. */
export const pairKey = (person: string, inscription: string): string => `${person}\n${sentInscription(inscription)}`;

export interface AskOptions {
  isCancelled?: () => boolean;
  /** Told after each answer how many are asked, of how many. */
  onAsked?: (asked: number, of: number) => void;
}

/** What came of one call: the reading, null for an answer outside its options, and how the call is kept. */
export interface Answered<R> {
  reading: R | null;
  keep: () => Promise<void>;
}

/** One question put to pairs: the answers already kept about these people, and how one pair is asked. */
export interface PairQuestion<R> {
  kept: (people: readonly string[]) => Promise<ReadonlyArray<{ person: string; inscription: string; reading: R }>>;
  /** One call; it throws where the call failed. */
  ask: (pair: Pair) => Promise<Answered<R>>;
}

/** What the workers of one run share. */
interface Asking<R> extends Readings<R> {
  /** Nothing more is asked: the limit was reached, or the service is down. */
  stopped: boolean;
  failuresInARow: number;
}

/** Nothing came of a call: why, and whether anything more is asked this run. */
function noteFailure(error: unknown, pair: Pair, asking: Asking<unknown>): void {
  if (error instanceof AISpendingLimitReached) {
    asking.why = 'spending-limit';
    asking.stopped = true;
    return;
  }
  asking.why ??= 'failed';
  asking.failuresInARow += 1;
  if (asking.failuresInARow >= FAILURES_IN_A_ROW) asking.stopped = true;
  console.error('[jev] no reading of a marker of %s:', pair.person, error);
}

/** One pair asked and its answer kept; a call that fails leaves the pair unread. */
async function askOne<R>(pair: Pair, question: PairQuestion<R>, asking: Asking<R>): Promise<void> {
  let answered: Answered<R>;
  try {
    answered = await question.ask(pair);
  } catch (error) {
    noteFailure(error, pair, asking);
    return;
  }
  if (answered.reading === null) {
    noteFailure('an answer outside its options', pair, asking);
  } else {
    asking.failuresInARow = 0;
    asking.byPair.set(pairKey(pair.person, pair.inscription), answered.reading);
  }
  // Kept either way, for what the call cost.
  await answered.keep();
}

/**
 * What is read of every pair: the answer kept for it, or a new one. The pairs
 * missing from the answer are unread, for the one cause named.
 */
export async function askPairs<R>(pairs: readonly Pair[], question: PairQuestion<R>, options: AskOptions): Promise<Readings<R>> {
  const wanted = new Map(pairs.map(pair => [pairKey(pair.person, pair.inscription), pair]));
  const byPair = new Map<string, R>();
  for (const kept of await question.kept([...new Set(pairs.map(pair => pair.person))])) {
    const key = pairKey(kept.person, kept.inscription);
    if (wanted.has(key)) byPair.set(key, kept.reading);
  }
  const left = [...wanted].filter(([key]) => !byPair.has(key)).map(([, pair]) => pair);
  if (left.length === 0) return { byPair, why: null };
  if (!jevConfigured()) return { byPair, why: 'not-configured' };

  const asking: Asking<R> = { byPair, why: null, stopped: false, failuresInARow: 0 };
  let next = 0;
  const work = async () => {
    while (next < left.length && !asking.stopped && !options.isCancelled?.()) {
      await askOne(left[next++], question, asking);
      options.onAsked?.(next, left.length);
    }
  };
  // Every worker settles before a failure of the store is passed on, so no answer paid for is left unkept.
  const settled = await Promise.allSettled(Array.from({ length: Math.min(CONCURRENT_ASKS, left.length) }, work));
  const failed = settled.find(result => result.status === 'rejected');
  if (failed) throw failed.reason;
  return { byPair, why: asking.why };
}
