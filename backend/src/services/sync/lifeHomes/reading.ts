/**
 * What a house's article says a person did at the place, read by Jev in one
 * call an article, a closed question a person (ADR-0299), and, for those it
 * admits, in a call each, whether it means them or a namesake (ADR-0317) and what
 * they did there (ADR-0293 decision 3), and what a person's biography says of a
 * place it names (ADR-0336), and whether they were held at a prison or a castle (#3910), all asked and kept as `jev/askPairs.ts` says.
 *
 * The article is text anybody can edit. It goes in as data beside the person's
 * name, and the answer is held to the options, so the most a hostile edit can
 * do is make its own house one of them.
 */

import { askJevChoices, estimatedTokens, JEV_MODEL } from '../../jev/jevClient.js';
import { sharedOut } from '../../jev/jevPass.js';
import { usdOfTokens } from '../../jev/jevSpend.js';
import { askPairs, type Answered, type AskOptions, type Readings } from '../../jev/askPairs.js';
import {
  articleKey, homeQuestions, homeReadingOf, HOME_ADMITS_AT, HOME_QUESTION_VERSION, personKey, type HomeReading,
} from '../../jev/homeQuestion.js';
import { homeActsOf, homeActsQuestion, HOME_ACTS_QUESTION_VERSION, type HomeActsReading } from '../../jev/homeActsQuestion.js';
import { biographyQuestion, biographyReadingOf, BIOGRAPHY_QUESTION_VERSION, type BiographyReading } from '../../jev/biographyQuestion.js';
import { captivityQuestion, captivityReadingOf, CAPTIVITY_QUESTION_VERSION, type CaptivityReading, type CaptivityText } from '../../jev/captivityQuestion.js';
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
    inputTokens,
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
const priceOf = (calls: ReadonlyArray<readonly HomePair[]>): number => usdOfTokens(calls
  .reduce((tokens, pairs) => tokens + estimatedTokens(homeQuestions(pairs.map(({ name }) => name), pairs[0].article)), 0));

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

/** Somebody a house's article admits, with who they were as Wikidata says it; null where it says nothing. */
export interface AdmittedPair extends HomePair {
  who: string | null;
  /** Whether a list names them; of nobody else is it asked whether they draw a traveller there (ADR-0328). */
  onList: boolean;
}

/** One pair asked its questions; an answer outside its options leaves the pair unread, and is kept for its cost. */
async function askHomeActs({ person, article, ...asked }: AdmittedPair, store: HomeReadingStore): Promise<Answered<HomeActsReading>> {
  const { state, questions } = homeActsQuestion(asked, article);
  const { answers, model, inputTokens } = await askJevChoices(state, questions);
  const reading = homeActsOf(questions, answers);
  return {
    readings: [reading],
    inputTokens,
    keep: () => store.keepActs({
      person, place: article.place, key: articleKey(article), question: HOME_ACTS_QUESTION_VERSION, model, reading, answers, inputTokens,
    }),
  };
}

/**
 * Whether each admitted person is the one their house's article means, and what they did there. Somebody
 * asked about while nothing said who they were is asked again once something does, and so is somebody whom
 * a list named then and none does now.
 */
export function readHomeActs(pairs: readonly AdmittedPair[], { store, ...options }: HomeReadOptions): Promise<Readings<HomeActsReading>> {
  const known = new Set(pairs.filter(({ who }) => who !== null).map(({ person }) => person));
  const onNoList = new Set(pairs.filter(({ onList }) => !onList).map(({ person }) => person));
  return askPairs(pairs, {
    keyOf: keyOfHome,
    kept: async people => new Map((await store.keptActs(people, HOME_ACTS_QUESTION_VERSION, JEV_MODEL))
      .filter(({ person, reading }) => (reading.namesake !== null || !known.has(person)) && (reading.draws !== null || !onNoList.has(person)))
      .map(({ person, key, reading }) => [`${person}\n${key}`, reading])),
    ask: ([pair]) => askHomeActs(pair, store),
  }, options);
}

/** A person and the passages of their biographies that name one place: `article` holds the place's description and those passages. */
export interface BiographyPair extends HomePair {
  item: string;
}

async function askBiography({ person, name, item, article }: BiographyPair, store: HomeReadingStore): Promise<Answered<BiographyReading>> {
  const { state, questions } = biographyQuestion(name, article);
  const { answers, model, inputTokens } = await askJevChoices(state, questions);
  const reading = biographyReadingOf(answers);
  return {
    readings: [reading],
    inputTokens,
    keep: () => store.keepBiography({
      person, item, place: article.place, key: articleKey(article), question: BIOGRAPHY_QUESTION_VERSION, model, reading, answers, inputTokens,
    }),
  };
}

/** What each person's biographies tell of each place they name, one call a pair (ADR-0336 decision 5). */
export function readBiographies(pairs: readonly BiographyPair[], { store, ...options }: HomeReadOptions): Promise<Readings<BiographyReading>> {
  return askPairs(pairs, {
    keyOf: keyOfHome,
    kept: async people => new Map((await store.keptBiographies(people, BIOGRAPHY_QUESTION_VERSION, JEV_MODEL))
      .map(({ person, key, reading }) => [`${person}\n${key}`, reading])),
    ask: ([pair]) => askBiography(pair, store),
  }, options);
}

/** A person at a place somebody may have been held at, and the text that brings them there. */
export interface CaptivityPair extends HomePair {
  whose: CaptivityText;
}

async function askCaptivity({ person, name, article, whose }: CaptivityPair, store: HomeReadingStore): Promise<Answered<CaptivityReading>> {
  const { state, questions } = captivityQuestion(name, article, whose);
  const { answers, model, inputTokens } = await askJevChoices(state, questions);
  const reading = captivityReadingOf(answers);
  return {
    readings: [reading],
    inputTokens,
    keep: () => store.keepCaptivity({
      person, place: article.place, key: articleKey(article), question: CAPTIVITY_QUESTION_VERSION, model, reading, answers, inputTokens,
    }),
  };
}

/** Whether each person was held at the place against their will, one call a text. */
export function readCaptivity(pairs: readonly CaptivityPair[], { store, ...options }: HomeReadOptions): Promise<Readings<CaptivityReading>> {
  return askPairs(pairs, {
    keyOf: keyOfHome,
    kept: async people => new Map((await store.keptCaptivity(people, CAPTIVITY_QUESTION_VERSION, JEV_MODEL))
      .map(({ person, key, reading }) => [`${person}\n${key}`, reading])),
    ask: ([pair]) => askCaptivity(pair, store),
  }, options);
}
