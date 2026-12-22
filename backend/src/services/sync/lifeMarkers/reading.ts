/**
 * What an inscription says a listed person did at the place its marker marks
 * (ADR-0277 decision 5), read by Jev as one closed question per person and
 * inscription.
 *
 * - **An answer is kept** (`readingStore.ts`) and asked again only when the
 *   inscription, the question's version or the model changes. An unsure one
 *   comes out differently when asked twice, so asking every run would take
 *   places off and put them back.
 * - **An answer that did not come is never a no.** Jev not configured, over the
 *   AI spending limit, failing, or answering outside its options leaves the
 *   pair unread, which the caller treats as nothing known.
 * - **The inscription is somebody else's text.** It goes in as data beside the
 *   person's name, and the answer is held to the three options, so the most a
 *   hostile inscription can do is name its own marker one of them.
 */

import { askJevChoice, jevConfigured, JevAnswerRefused, JEV_MODEL, type JevChoiceAnswer } from '../../jev/jevClient.js';
import { lifeQuestion, LIFE_QUESTION_VERSION, sentInscription, type LifeReading } from '../../jev/lifeQuestion.js';
import { AISpendingLimitReached } from '../../ai/spendingLimit.js';
import type { ReadingStore } from './readingStore.js';

/** How sure an answer of `life` has to be to admit the marker. */
export const LIFE_ADMITS_AT = 0.6;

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

/** What was read of one pair. */
export interface PairReading {
  reading: LifeReading;
  confidence: number;
}

/** Why the pairs left unread were: the first cause met, for the run's closing line. */
export type UnreadWhy = 'not-configured' | 'spending-limit' | 'failed';

/** The readings of a run's pairs, by `pairKey`, and why any is missing. */
export interface PairReadings {
  byPair: Map<string, PairReading>;
  why: UnreadWhy | null;
}

/** What a pair is known by: the person and the inscription as sent. */
export const pairKey = (person: string, inscription: string): string => `${person}\n${sentInscription(inscription)}`;

/** Whether a reading admits its marker: `life`, sure enough. */
export const admits = (reading: PairReading | undefined): boolean =>
  reading?.reading === 'life' && reading.confidence >= LIFE_ADMITS_AT;

export interface ReadOptions {
  store: ReadingStore;
  isCancelled?: () => boolean;
  /** Told after each answer how many are asked, of how many. */
  onAsked?: (asked: number, of: number) => void;
}

/** What the workers of one run share. */
interface Asking extends ReadOptions {
  byPair: Map<string, PairReading>;
  why: UnreadWhy | null;
  /** Nothing more is asked: the limit was reached, or the service is down. */
  stopped: boolean;
  failuresInARow: number;
}

/** Nothing came of a call: why, and whether anything more is asked this run. */
function noteFailure(error: unknown, pair: Pair, asking: Asking): void {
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
async function askOne(pair: Pair, asking: Asking): Promise<void> {
  const asked = { person: pair.person, inscription: sentInscription(pair.inscription), question: LIFE_QUESTION_VERSION, model: JEV_MODEL };
  let answer: JevChoiceAnswer;
  try {
    answer = await askJevChoice(lifeQuestion(pair.name, pair.inscription));
  } catch (error) {
    noteFailure(error, pair, asking);
    // An answer outside its options was still paid for: kept with no reading, for what it cost.
    if (error instanceof JevAnswerRefused) {
      await asking.store.keep({ ...asked, reading: null, confidence: 0, probabilities: {}, inputTokens: error.inputTokens });
    }
    return;
  }
  asking.failuresInARow = 0;
  // As the table keeps it, to three places, so a kept answer admits what the new one did.
  const reading = { reading: answer.choice as LifeReading, confidence: Math.round(answer.confidence * 1000) / 1000 };
  asking.byPair.set(pairKey(pair.person, pair.inscription), reading);
  await asking.store.keep({ ...asked, ...reading, probabilities: answer.probabilities, inputTokens: answer.inputTokens });
}

/**
 * What is read of every pair: the answer kept for it, or a new one. The pairs
 * missing from the answer are unread, for the one cause named.
 */
export async function readPairs(pairs: readonly Pair[], options: ReadOptions): Promise<PairReadings> {
  const wanted = new Map(pairs.map(pair => [pairKey(pair.person, pair.inscription), pair]));
  const byPair = new Map<string, PairReading>();
  for (const kept of await options.store.kept([...new Set(pairs.map(pair => pair.person))], LIFE_QUESTION_VERSION, JEV_MODEL)) {
    const key = pairKey(kept.person, kept.inscription);
    if (wanted.has(key)) byPair.set(key, { reading: kept.reading, confidence: kept.confidence });
  }
  const left = [...wanted].filter(([key]) => !byPair.has(key)).map(([, pair]) => pair);
  if (left.length === 0) return { byPair, why: null };
  if (!jevConfigured()) return { byPair, why: 'not-configured' };

  const asking: Asking = { ...options, byPair, why: null, stopped: false, failuresInARow: 0 };
  let next = 0;
  const work = async () => {
    while (next < left.length && !asking.stopped && !options.isCancelled?.()) {
      await askOne(left[next++], asking);
      options.onAsked?.(next, left.length);
    }
  };
  // Every worker settles before a failure of the store is passed on, so no answer paid for is left unkept.
  const settled = await Promise.allSettled(Array.from({ length: Math.min(CONCURRENT_ASKS, left.length) }, work));
  const failed = settled.find(result => result.status === 'rejected');
  if (failed) throw failed.reason;
  return { byPair, why: asking.why };
}
