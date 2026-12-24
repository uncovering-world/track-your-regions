/**
 * What each famous person did at the place their marker marks, for its card
 * and when (ADR-0279, ADR-0280): "Elin Pelin lived, worked and died here". Read by Jev in one ask
 * per person and inscription (`jev/actsQuestion.ts`), asked and kept as
 * `askPairs.ts` says, and only of the lives the run has already chosen, since a
 * marker that brought no life shows no card.
 *
 * The reading admits and refuses nothing. A pair it leaves unread keeps the
 * acts its place holds (`withHeldFacts`), and a new place's card says only that
 * the place belongs to the person's life until a later run reads them.
 */

import { askJevChoices, JEV_MODEL } from '../../jev/jevClient.js';
import { actsOf, actsQuestion, ACTS_QUESTION_VERSION, type ActsReading } from '../../jev/actsQuestion.js';
import { sentInscription } from '../../jev/lifeQuestion.js';
import type { ActsStore } from './actsStore.js';
import { askPairs, type Answered, type AskOptions, type Readings } from '../../jev/askPairs.js';
import { keyOfPair, pairKey, type Pair } from './pairs.js';
import type { ChosenMarker } from './choice.js';

export interface ActsOptions extends AskOptions {
  store: ActsStore;
}

/** The pairs whose acts are read: each life of each chosen marker, with what the marker says. */
const pairsOf = (chosen: readonly ChosenMarker[]): Pair[] => chosen.flatMap(({ marker: { inscription }, lives }) =>
  (inscription === null ? [] : lives.map(({ person }) => ({ person: person.wikidata, name: person.name, inscription }))));

/** One pair asked its questions; an answer outside its options leaves the pair unread, and is kept for its cost. */
async function askActs(pair: Pair, store: ActsStore): Promise<Answered<ActsReading>> {
  const { state, questions } = actsQuestion(pair.name, pair.inscription);
  const { answers, model, inputTokens } = await askJevChoices(state, questions);
  const reading = actsOf(questions, answers);
  return {
    readings: [reading],
    inputTokens,
    keep: () => store.keep({
      person: pair.person, inscription: sentInscription(pair.inscription), question: ACTS_QUESTION_VERSION, model,
      reading, answers, inputTokens,
    }),
  };
}

/** What was read of one run's lives, and how many of them were left unread. */
export interface ReadActs extends Readings<ActsReading> {
  unread: number;
}

/** What each chosen marker's people did there (`askPairs`). */
export async function readActs(chosen: readonly ChosenMarker[], { store, ...options }: ActsOptions): Promise<ReadActs> {
  const pairs = pairsOf(chosen);
  const { byPair, why } = await askPairs(pairs, {
    keyOf: keyOfPair,
    kept: async people => new Map((await store.kept(people, ACTS_QUESTION_VERSION, JEV_MODEL))
      .map(({ person, inscription, reading }) => [pairKey(person, inscription), reading])),
    ask: ([pair]) => askActs(pair, store),
  }, options);
  return { byPair, why, unread: pairs.filter(pair => !byPair.has(keyOfPair(pair))).length };
}
