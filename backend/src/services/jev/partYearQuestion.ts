/**
 * The question Jev is asked of a World Heritage site's Wikipedia articles
 * (#3562, ADR-0322): of each part, which of UNESCO's decisions on the site
 * brought it to the List. One call holds the articles' passages once and a
 * question for each of up to `PARTS_PER_CALL` parts.
 *
 * Any change of the words, the options or how the passages are chosen
 * (`sync/partYears/passages.ts`) moves `PART_YEAR_QUESTION_VERSION`, and every
 * site is asked again; so are `YEAR_TAKEN_AT` and `OUT_OF_ORDER` measured
 * again (`npm run part-years:measure -- --ask`).
 *
 * An article is text anybody can edit, and a part's name is a source's, so
 * both are the question's state and never its instructions or its options.
 */

import { createHash } from 'node:crypto';
import type { Passages } from '../sync/partYears/passages.js';
import type { JevChoiceAsked, JevChoiceOutcome } from './jevClient.js';

/** The version of the question an answer is kept under. */
export const PART_YEAR_QUESTION_VERSION = 1;

/** Parts asked about in one call: with the passages, within Jev's context. */
export const PARTS_PER_CALL = 30;

/** A part as the question names it. */
export interface AskedPart {
  /** Its own number on the list, without the nomination's: `008`. A list renumbered under a new suffix asks nothing again. */
  number: string;
  /** The name UNESCO's list gives it. */
  listed: string | null;
  /** The name the catalogue gives it, where it says more: *Białowieża Forest (Poland)*. */
  name: string;
}

/** One call about some parts of a site. */
export interface PartYearAsk {
  parts: readonly AskedPart[];
  state: Record<string, unknown>;
  questions: Record<string, JevChoiceAsked>;
}

/** The site as the question tells it. */
export interface AskedSite {
  name: string;
  inscribed: number;
  later: readonly number[];
  /** The numbers speak of a decision UNESCO's years do not name. */
  unnamed: boolean;
}

const yearKey = (year: number): string => `y${year}`;
const OTHER = 'other';
const NOT_SAID = 'not-said';

function criteriaOf({ inscribed, later, unnamed }: AskedSite): Record<string, string> {
  return {
    [yearKey(inscribed)]: `The part was in the site from its first inscription in ${inscribed}.`,
    ...Object.fromEntries(later.map((year) => [
      yearKey(year), `The part was added to the site by the decision of ${year} and was not in it before.`,
    ])),
    ...(unnamed ? { [OTHER]: 'The part was added to the site by a decision of another year than these.' } : {}),
    [NOT_SAID]: 'The articles do not let one tell which decision brought this part.',
  };
}

const instructionsFor = (key: string): string =>
  `When did the part ${key} of \`parts\` join the World Heritage site? Judge from the articles only. `
  + 'A site may be extended with new parts, or an existing part may only grow or gain criteria.';

/** The calls about `parts` of `site`, each with every passage. */
export function partYearAsks(site: AskedSite, parts: readonly AskedPart[], articles: readonly Passages[]): PartYearAsk[] {
  const asks: PartYearAsk[] = [];
  const criteria = criteriaOf(site);
  for (let from = 0; from < parts.length; from += PARTS_PER_CALL) {
    const some = parts.slice(from, from + PARTS_PER_CALL);
    const keys = some.map((_part, at) => `p${at}`);
    asks.push({
      parts: some,
      state: {
        site: site.name, first_inscribed: site.inscribed, later_decisions: site.later, number_of_parts: parts.length,
        parts: Object.fromEntries(keys.map((key, at) => {
          const { number, listed, name } = some[at];
          return [key, { number, name: listed ?? name, ...(listed !== null && name !== listed ? { also_named: name } : {}) }];
        })),
        articles,
      },
      questions: Object.fromEntries(keys.map((key) => [key, { instructions: instructionsFor(key), criteria }])),
    });
  }
  return asks;
}

/** What an answer is kept by: everything the call sends, as SHA-256. */
export const partYearAskKey = ({ state, questions }: PartYearAsk): string =>
  createHash('sha256').update(JSON.stringify([state, questions])).digest('hex');

/** One part's answer as it is kept: a share for each option, or null for one refused. */
export type KeptAnswer = Record<string, number> | null;

/** An ask's answers in the order of its parts. */
export const keptAnswers = (ask: PartYearAsk, answers: Readonly<Record<string, JevChoiceOutcome>>): KeptAnswer[] =>
  ask.parts.map((_part, at) => {
    const outcome = answers[`p${at}`];
    if (!outcome || 'refused' in outcome) return null;
    // The client holds only the choice and its confidence to what was offered, and each share is weighed.
    const { criteria } = ask.questions[`p${at}`];
    if (Object.entries(outcome.probabilities).some(([option, share]) => !Object.hasOwn(criteria, option) || !(share >= 0 && share <= 1))) return null;
    // An answer without its probabilities gives its option what it is sure of.
    return Object.keys(outcome.probabilities).length > 0 ? outcome.probabilities : { [outcome.choice]: outcome.confidence };
  });

/** What a kept answer says of the part: the share of each year, and of a decision UNESCO's years do not name. */
export function saidOf(answer: Record<string, number>, years: readonly number[]): { said: Record<number, number>; other: number } {
  return {
    said: Object.fromEntries(years.map((year) => [year, answer[yearKey(year)] ?? 0])),
    other: answer[OTHER] ?? 0,
  };
}
