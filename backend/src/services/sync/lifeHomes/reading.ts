/**
 * What a house's article says a person did at the place, read by Jev in one
 * call an article, a closed question a person (ADR-0299), and what they did there
 * for those it admits, in a call each (ADR-0293 decision 3), asked and kept as
 * `jev/askPairs.ts` says.
 *
 * The article is text anybody can edit. It goes in as data beside the person's
 * name, and the answer is held to the options, so the most a hostile edit can
 * do is make its own house one of them.
 */

import { askJevChoices, estimatedTokens, JEV_MODEL } from '../../jev/jevClient.js';
import { sharedOut } from '../../jev/jevPass.js';
import { JEV_USD_PER_MILLION_INPUT_TOKENS } from '../../jev/jevSpend.js';
import { askPairs, type Answered, type AskOptions, type Readings } from '../../jev/askPairs.js';
import { actsOf, type ActsReading } from '../../jev/actsQuestion.js';
import {
  articleKey, homeQuestions, homeReadingOf, HOME_ADMITS_AT, HOME_QUESTION_VERSION, personKey, type HomeReading,
} from '../../jev/homeQuestion.js';
import { homeActsQuestion, HOME_ACTS_QUESTION_VERSION } from '../../jev/homeActsQuestion.js';
import { keyOfHome, type HomePair } from './homeText.js';
import type { HomeReadingStore } from './readingStore.js';

/** What was read of one person in one text. */
export interface HomePairReading {
  reading: HomeReading;
  confidence: number;
}

/** Whether a reading admits its house: `life`, sure enough. */
export const admitsHome = (reading: HomePairReading | undefined): boolean =>
  reading?.reading === 'life' && reading.confidence >= HOME_ADMITS_AT;

/** The calls a run is about to make about its articles, and about what they cost. */
export interface PlannedCalls { calls: number; aboutUsd: number }

export interface HomeReadOptions extends AskOptions {
  store: HomeReadingStore;
  /** Told before the first call. */
  onCalls?: (planned: PlannedCalls) => void;
}

/** One article asked about everybody it names; a person answered outside the options is kept with no reading, for what it cost. */
async function askHome(pairs: readonly HomePair[], store: HomeReadingStore): Promise<Answered<HomePairReading>> {
  const [{ article }] = pairs;
  const { state, questions } = homeQuestions(pairs.map(({ name }) => name), article);
  const { answers, model, inputTokens } = await askJevChoices(state, questions);
  const shares = sharedOut(inputTokens, pairs.length);
  const outcomes = pairs.map((_pair, at) => {
    const answer = answers[personKey(at)];
    if (!answer || 'refused' in answer) return { reading: null, probabilities: {} };
    // As the table keeps it, to three places, so a kept answer admits what the new one did.
    return { reading: { reading: homeReadingOf(answer.choice), confidence: Math.round(answer.confidence * 1000) / 1000 }, probabilities: answer.probabilities };
  });
  return {
    readings: outcomes.map(({ reading }) => reading),
    keep: async () => {
      for (const [at, { reading, probabilities }] of outcomes.entries()) {
        await store.keep({
          person: pairs[at].person, place: article.place, key: articleKey(article), question: HOME_QUESTION_VERSION, model,
          reading: reading?.reading ?? null, confidence: reading?.confidence ?? 0, probabilities, inputTokens: shares[at],
        });
      }
    },
  };
}

/** About what the calls cost, in US dollars: the estimate is high for English and low for Arabic or Japanese (`estimatedTokens`). */
const priceOf = (calls: ReadonlyArray<readonly HomePair[]>): number => calls
  .reduce((tokens, pairs) => tokens + estimatedTokens(homeQuestions(pairs.map(({ name }) => name), pairs[0].article)), 0)
  * JEV_USD_PER_MILLION_INPUT_TOKENS / 1_000_000;

/** What each pair's text is read as (`askPairs`), one call an article. */
export function readHomes(pairs: readonly HomePair[], { store, onCalls, ...options }: HomeReadOptions): Promise<Readings<HomePairReading>> {
  return askPairs(pairs, {
    keyOf: keyOfHome,
    kept: async people => new Map((await store.kept(people, HOME_QUESTION_VERSION, JEV_MODEL))
      .map(({ person, key, reading, confidence }) => [`${person}\n${key}`, { reading, confidence }])),
    togetherBy: ({ article }) => articleKey(article),
    onCalls: calls => onCalls?.({ calls: calls.length, aboutUsd: priceOf(calls) }),
    ask: asked => askHome(asked, store),
  }, options);
}

/** One pair asked its questions; an answer outside its options leaves the pair unread, and is kept for its cost. */
async function askHomeActs({ person, name, article }: HomePair, store: HomeReadingStore): Promise<Answered<ActsReading>> {
  const { state, questions } = homeActsQuestion(name, article);
  const { answers, model, inputTokens } = await askJevChoices(state, questions);
  const reading = actsOf(questions, answers);
  return {
    readings: [reading],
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
    ask: ([pair]) => askHomeActs(pair, store),
  }, options);
  return { byPair, why, unread: pairs.filter(pair => !byPair.has(keyOfHome(pair))).length };
}
