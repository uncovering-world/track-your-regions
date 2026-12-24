/**
 * What an inscription says a listed person did at the place its marker marks
 * (ADR-0277 decision 5), read by Jev as one closed question per person and
 * inscription, asked and kept as `askPairs.ts` says.
 *
 * The inscription is somebody else's text. It goes in as data beside the
 * person's name, and the answer is held to the three options, so the most a
 * hostile inscription can do is name its own marker one of them.
 */

import { askJevChoice, JevAnswerRefused, JEV_MODEL } from '../../jev/jevClient.js';
import { lifeQuestion, LIFE_QUESTION_VERSION, sentInscription, type LifeReading } from '../../jev/lifeQuestion.js';
import { askPairs, type Answered, type AskOptions, type Readings } from '../../jev/askPairs.js';
import { keyOfPair, pairKey, type Pair } from './pairs.js';
import type { ReadingStore } from './readingStore.js';

/** How sure an answer of `life` has to be to admit the marker. */
export const LIFE_ADMITS_AT = 0.6;

/** What was read of one pair. */
export interface PairReading {
  reading: LifeReading;
  confidence: number;
}

/** Whether a reading admits its marker: `life`, sure enough. */
export const admits = (reading: PairReading | undefined): boolean =>
  reading?.reading === 'life' && reading.confidence >= LIFE_ADMITS_AT;

export interface ReadOptions extends AskOptions {
  store: ReadingStore;
}

/** One pair asked; an answer outside its options was still paid for, and is kept with no reading. */
async function askLife(pair: Pair, store: ReadingStore): Promise<Answered<PairReading>> {
  const asked = { person: pair.person, inscription: sentInscription(pair.inscription), question: LIFE_QUESTION_VERSION };
  try {
    const { choice, confidence, probabilities, model, inputTokens } = await askJevChoice(lifeQuestion(pair.name, pair.inscription));
    // As the table keeps it, to three places, so a kept answer admits what the new one did.
    const reading = { reading: choice as LifeReading, confidence: Math.round(confidence * 1000) / 1000 };
    return { readings: [reading], inputTokens, keep: () => store.keep({ ...asked, model, ...reading, probabilities, inputTokens }) };
  } catch (error) {
    if (!(error instanceof JevAnswerRefused)) throw error;
    const { model, inputTokens } = error;
    return { readings: [null], inputTokens, keep: () => store.keep({ ...asked, model, reading: null, confidence: 0, probabilities: {}, inputTokens }) };
  }
}

/** What each pair's inscription is read as (`askPairs`). */
export function readPairs(pairs: readonly Pair[], { store, ...options }: ReadOptions): Promise<Readings<PairReading>> {
  return askPairs(pairs, {
    keyOf: keyOfPair,
    kept: async people => new Map((await store.kept(people, LIFE_QUESTION_VERSION, JEV_MODEL))
      .map(({ person, inscription, reading, confidence }) => [pairKey(person, inscription), { reading, confidence }])),
    ask: ([pair]) => askLife(pair, store),
  }, options);
}
