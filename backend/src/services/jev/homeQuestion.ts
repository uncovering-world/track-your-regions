/**
 * The question Jev is asked of a house's Wikipedia article and one person it
 * names (ADR-0293 decision 3), in the words the 120 places of the ADR were
 * measured on. Any change of `INSTRUCTIONS`, `CRITERIA` or how the text is
 * sent moves `HOME_QUESTION_VERSION`, and every article is asked again.
 *
 * The article is text anybody can edit, so it is the question's state and
 * never its instructions or its options.
 */

import { createHash } from 'node:crypto';
import type { JevChoiceQuestion } from './jevClient.js';

/** The version of the question an answer is kept under. */
export const HOME_QUESTION_VERSION = 1;

const INSTRUCTIONS = 'This is the opening of an encyclopedia article about a house, a museum or a site. Decide what the text says the person did at this very place. Read it in its own language.';

const CRITERIA = {
  life: 'The place was part of the person\'s own life for a time: they were born, lived, spent childhood, studied, worked, created a work or died in this building or on this site.',
  made: 'The person only built, designed, commissioned, bought, owned, founded or restored the place, or collected what it shows. Nothing says they lived or worked in it.',
  about: 'The place is about the person or named after them, or shows their works, and the text does not say that they lived, worked, were born or died in this building or on this site. A museum in another building than theirs is this too.',
  none: 'The text names the person for something else, or they were here only for a visit.',
} as const;

/** Part of their life, made or owned by them, about them elsewhere, or none of these. */
export type HomeReading = keyof typeof CRITERIA;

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

/** What the article says `name` did at the place, as Jev is asked it. */
export function homeQuestion(name: string, { place, text }: ReadArticle): JevChoiceQuestion {
  return { state: { person: name, place, text }, instructions: INSTRUCTIONS, criteria: { ...CRITERIA } };
}
