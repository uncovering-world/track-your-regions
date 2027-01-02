/**
 * The question Jev is asked of a place's English Wikipedia article (#3477,
 * ADR-0362): in which of the years the article names the place was finished.
 * One question an article, with an option for each year and one for a text
 * that does not say.
 *
 * Any change of the words, the options or how the text is chosen
 * (`sync/articleYears/text.ts`) moves `ARTICLE_YEAR_QUESTION_VERSION`, every
 * article is asked about again, and `FINISHED_AT` is measured again
 * (`npm run article-years:measure -- --ask`).
 *
 * An article is text anybody can edit, so it is the question's state and never
 * its instructions; an option holds no word of it but the year's digits.
 */

import { createHash } from 'node:crypto';
import { sentOf, yearsIn } from '../sync/articleYears/text.js';
import type { JevChoiceAsked, JevChoiceOutcome } from './jevClient.js';

/** The version of the question an answer is kept under. */
export const ARTICLE_YEAR_QUESTION_VERSION = 1;

/** How sure Jev has to be of a year for it to count. */
export const FINISHED_AT = 0.9;

/** The most years offered. */
const YEARS_OFFERED = 40;

const NOT_SAID = 'not-said';

const INSTRUCTIONS = 'By the text, in which year was the building, monument or site that stands at `place` today finished, or opened '
  + 'where the text does not say when it was finished? The year its works began is not it, and neither is the year of a later repair, '
  + 'restoration, extension or renaming. Where an earlier one on the spot was lost and a new one built, the new one counts.';

/** One call about one article. */
export interface ArticleYearAsk {
  state: { place: string; text: string };
  questions: { year: JevChoiceAsked };
}

/** A year as the text names it, in words: "1617", "the 1880s", "250 BC". */
function yearWords(year: string): string {
  const era = year.startsWith('-') ? ' BC' : '';
  const digits = year.replace('-', '');
  return digits.endsWith('X') ? `the ${Number(digits.slice(0, 3))}0s${era}` : `${Number(digits)}${era}`;
}

/** The call about an article, or null where the text sent names no year, so there is nothing to choose among. */
export function articleYearAsk(title: string, wikitext: string): ArticleYearAsk | null {
  const text = sentOf(wikitext);
  const years = yearsIn(text).slice(0, YEARS_OFFERED);
  if (years.length === 0) return null;
  return {
    state: { place: title, text },
    questions: {
      year: {
        instructions: INSTRUCTIONS,
        criteria: {
          ...Object.fromEntries(years.map((year) => [`y${year}`, `It was finished, or opened, in ${yearWords(year)}.`])),
          [NOT_SAID]: 'The text does not say in which year, or gives no one year.',
        },
      },
    },
  };
}

/** What an answer is kept by: everything the call sends, as SHA-256. The version and the model are kept beside it. */
export const articleYearAskKey = ({ state, questions }: ArticleYearAsk): string =>
  createHash('sha256').update(JSON.stringify([state, questions])).digest('hex');

/** An answer as it is kept: the option, and how sure Jev is of it. */
export interface YearAnswer {
  answer: string;
  sure: number;
}

/** The answer of a call, or null for one the client refused. */
export function yearAnswer(outcome: JevChoiceOutcome | undefined): YearAnswer | null {
  return !outcome || 'refused' in outcome ? null : { answer: outcome.choice, sure: outcome.confidence };
}

/** A year as an article names it. */
export interface NamedYear {
  /** Negative before the common era; of a decade, its first year. */
  year: number;
  decade: boolean;
}

/** The year an answer is sure enough of (`FINISHED_AT`), or null. */
export function yearFinished({ answer, sure }: YearAnswer, line = FINISHED_AT): NamedYear | null {
  const named = /^y(-?)(\d{3})([\dX])$/.exec(answer);
  if (!named || sure < line) return null;
  const [, before, head, last] = named;
  const year = Number(`${head}${last === 'X' ? '0' : last}`);
  return { year: before ? -year : year, decade: last === 'X' };
}
