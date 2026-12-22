/**
 * What a house's article says a person did at the place, read by Jev as one
 * closed question per person and text, and what they did there for those it
 * admits (ADR-0293 decision 3), asked and kept as `jev/askPairs.ts` says.
 *
 * The article is text anybody can edit. It goes in as data beside the person's
 * name, and the answer is held to the options, so the most a hostile edit can
 * do is make its own house one of them.
 */

import { askJevChoice, askJevChoices, JevAnswerRefused, JEV_MODEL } from '../../jev/jevClient.js';
import { askPairs, type Answered, type AskOptions, type Readings } from '../../jev/askPairs.js';
import { actsOf, type ActsReading } from '../../jev/actsQuestion.js';
import { articleKey, homeQuestion, HOME_QUESTION_VERSION, type HomeReading } from '../../jev/homeQuestion.js';
import { homeActsQuestion, HOME_ACTS_QUESTION_VERSION } from '../../jev/homeActsQuestion.js';
import { LIFE_ADMITS_AT } from '../lifeMarkers/reading.js';
import { keyOfHome, type HomePair } from './homeText.js';
import type { HomeReadingStore } from './readingStore.js';

/** What was read of one person in one text. */
export interface HomePairReading {
  reading: HomeReading;
  confidence: number;
}

/** Whether a reading admits its house: `life`, as sure as a marker's inscription has to be. */
export const admitsHome = (reading: HomePairReading | undefined): boolean =>
  reading?.reading === 'life' && reading.confidence >= LIFE_ADMITS_AT;

export interface HomeReadOptions extends AskOptions {
  store: HomeReadingStore;
}

/** One pair asked; an answer outside its options was still paid for, and is kept with no reading. */
async function askHome({ person, name, article }: HomePair, store: HomeReadingStore): Promise<Answered<HomePairReading>> {
  const asked = { person, place: article.place, key: articleKey(article), question: HOME_QUESTION_VERSION };
  try {
    const { choice, confidence, probabilities, model, inputTokens } = await askJevChoice(homeQuestion(name, article));
    // As the table keeps it, to three places, so a kept answer admits what the new one did.
    const reading = { reading: choice as HomeReading, confidence: Math.round(confidence * 1000) / 1000 };
    return { reading, keep: () => store.keep({ ...asked, model, ...reading, probabilities, inputTokens }) };
  } catch (error) {
    if (!(error instanceof JevAnswerRefused)) throw error;
    const { model, inputTokens } = error;
    return { reading: null, keep: () => store.keep({ ...asked, model, reading: null, confidence: 0, probabilities: {}, inputTokens }) };
  }
}

/** What each pair's text is read as (`askPairs`). */
export function readHomes(pairs: readonly HomePair[], { store, ...options }: HomeReadOptions): Promise<Readings<HomePairReading>> {
  return askPairs(pairs, {
    keyOf: keyOfHome,
    kept: async people => new Map((await store.kept(people, HOME_QUESTION_VERSION, JEV_MODEL))
      .map(({ person, key, reading, confidence }) => [`${person}\n${key}`, { reading, confidence }])),
    ask: pair => askHome(pair, store),
  }, options);
}

/** One pair asked its questions; an answer outside its options leaves the pair unread, and is kept for its cost. */
async function askHomeActs({ person, name, article }: HomePair, store: HomeReadingStore): Promise<Answered<ActsReading>> {
  const { state, questions } = homeActsQuestion(name, article);
  const { answers, model, inputTokens } = await askJevChoices(state, questions);
  const reading = actsOf(questions, answers);
  return {
    reading,
    keep: () => store.keepActs({
      person, place: article.place, key: articleKey(article), question: HOME_ACTS_QUESTION_VERSION, model, reading, answers, inputTokens,
    }),
  };
}

/** What each admitted person did at their house, and how many of them were left unread. */
export async function readHomeActs(
  pairs: readonly HomePair[], { store, ...options }: HomeReadOptions,
): Promise<Readings<ActsReading> & { unread: number }> {
  const { byPair, why } = await askPairs(pairs, {
    keyOf: keyOfHome,
    kept: async people => new Map((await store.keptActs(people, HOME_ACTS_QUESTION_VERSION, JEV_MODEL))
      .map(({ person, key, reading }) => [`${person}\n${key}`, reading])),
    ask: pair => askHomeActs(pair, store),
  }, options);
  return { byPair, why, unread: pairs.filter(pair => !byPair.has(keyOfHome(pair))).length };
}
