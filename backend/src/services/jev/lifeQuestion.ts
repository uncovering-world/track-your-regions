/**
 * The question Jev is asked of a famous person's marker (ADR-0277 decision 5),
 * in the words 44 right answers of 45 were measured on. Any change of
 * `INSTRUCTIONS`, `CRITERIA` or how the inscription is sent moves
 * `LIFE_QUESTION_VERSION`, and every inscription is asked again.
 *
 * The inscription is text any OpenStreetMap mapper can write, so it is the
 * question's state and never its instructions or its options.
 */

import type { JevChoiceQuestion } from './jevClient.js';

/** The version of the question an answer is kept under. */
export const LIFE_QUESTION_VERSION = 1;

const INSTRUCTIONS = 'A small marker carries this inscription about the person. Decide what the inscription says the person did at the place the marker marks: the house or site where it stands, or one it calls near, next door or opposite. Read it in its own language.';

const CRITERIA = {
  life: 'The marked place was part of the person\'s own life for a time: they were born, lived, lodged for weeks or longer, spent childhood, went to school, studied, worked, created a work or died there. A bare name with a few years from the middle of the life, as university towns put on a house, says they lived there in those years.',
  passed: 'The person was there only briefly: a visit, a speech, a concert, a prayer, a meeting, a night or a few days, a landing, a battle.',
  honour: 'The inscription honours the person, quotes them, names something after them, marks a grave, or tells their life story without tying this place to it. A bare name with the years of birth and death is this too, and so is a text about someone else.',
} as const;

/** Part of their life, there briefly, or merely honoured. */
export type LifeReading = keyof typeof CRITERIA;

/** The most of an inscription that is sent, in characters. */
const MAX_INSCRIPTION_CHARS = 900;

/**
 * The inscription as it is sent and kept: on one line, as the question was
 * measured. The line breaks of a plaque move an unsure answer (Therese
 * Brunsvik's in Budapest reads "life" at 0.74 on one line and at 0.4 on four).
 * Cut between characters, never within one, which the table could not keep as sent.
 */
export const sentInscription = (inscription: string): string =>
  [...inscription.trim().replace(/\s+/g, ' ')].slice(0, MAX_INSCRIPTION_CHARS).join('').trimEnd();

/** What the inscription says `name` did at the marked place, as Jev is asked it. */
export function lifeQuestion(name: string, inscription: string): JevChoiceQuestion {
  return { state: { person: name, inscription: sentInscription(inscription) }, instructions: INSTRUCTIONS, criteria: { ...CRITERIA } };
}
