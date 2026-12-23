/**
 * The question Jev is asked of a house's Wikipedia article (ADR-0293 decision
 * 3, ADR-0299): of each person it names, whether the place was part of their own life. One
 * call holds the text once and a yes/no question a person, in the words the 162
 * places of #3427 were measured on. Any change of `INSTRUCTIONS`, `CRITERIA`
 * or how the text is sent moves `HOME_QUESTION_VERSION`, and every article is
 * asked again; so is `HOME_ADMITS_AT` measured again.
 *
 * The article is text anybody can edit, and a person's name is Wikidata's, so
 * both are the question's state and never its instructions or its options.
 */

import { createHash } from 'node:crypto';
import type { JevChoiceAsked } from './jevClient.js';

/** The version of the question an answer is kept under. */
export const HOME_QUESTION_VERSION = 2;

/**
 * How sure a yes has to be to make the place part of a life. Measured on the 162
 * places read by hand (#3427): from 0.4 to 0.5 the most homes and surveyed places come
 * in with no more wrong ones, at 0.6 a surveyed place is lost, and at 0.7 a home read by hand.
 */
export const HOME_ADMITS_AT = 0.5;

const instructionsFor = (key: string): string =>
  `By the text, was ${key} born, or did ${key} live, study, work or die, in this very building or on this site?`;

const CRITERIA = {
  yes: 'It was part of their own life for a time.',
  no: 'They only built, owned or visited it, it is a museum about them elsewhere, or the text says so of somebody else.',
} as const;

/** Whether the place was part of the person's life. */
export type HomeReading = 'life' | 'none';

/** An answer as it is kept. */
export const homeReadingOf = (choice: string): HomeReading => (choice === 'yes' ? 'life' : 'none');

/** The most of an article's opening, and of its whole text, that is sent, in characters. */
export const OPENING_CHARS = 1500;
export const FURTHER_CHARS = 4000;

/** The first `chars` characters of an article on one line, as the question was measured. */
export const sentText = (text: string, chars: number): string =>
  [...text.trim().replace(/\s+/g, ' ')].slice(0, chars).join('').trimEnd();

/** What is read of one place: its article's title and the text as it is sent. */
export interface ReadArticle {
  place: string;
  text: string;
}

/** What an answer is kept by: the title and the text, as SHA-256. */
export const articleKey = ({ place, text }: ReadArticle): string =>
  createHash('sha256').update(`${place}\n${text}`).digest('hex');

/** What one call asks of an article: its text once, and a question for each person, keyed as they stand. */
export interface HomeAsk {
  state: Record<string, unknown>;
  questions: Record<string, JevChoiceAsked>;
}

/** The key a person of a call is asked and answered under. */
export const personKey = (at: number): string => `p${at}`;

/** Whether the place was part of the life of each of `names`, as Jev is asked it. */
export function homeQuestions(names: readonly string[], { place, text }: ReadArticle): HomeAsk {
  const keys = names.map((_name, at) => personKey(at));
  return {
    state: { place, text, people: Object.fromEntries(keys.map((key, at) => [key, names[at]])) },
    questions: Object.fromEntries(keys.map(key => [key, { instructions: instructionsFor(key), criteria: { ...CRITERIA } }])),
  };
}
