/**
 * What Jev is asked of a text already read as saying that a castle, a fortress,
 * a prison or a camp was part of a person's life (#3910): whether they were held
 * there against their will, and whether they ever lived or worked there free. The
 * questions of the acts (`homeActsQuestion.ts`, `biographyQuestion.ts`) say of a
 * prisoner that they "lived" there, and of their hard labour that they "worked".
 *
 * Both are asked of every such person, in one call: Anne Boleyn stayed at the
 * Tower of London before her crowning, and was held there three years later.
 *
 * Any change of a question or of how the text is sent moves
 * `CAPTIVITY_QUESTION_VERSION`, and every pair is asked again. `CAPTIVE_AT` and
 * `FREE_AT` are laid over the kept answers, so moving one asks nothing.
 *
 * The text is an article anybody can edit, so it is the questions' state and never
 * their instructions or their options.
 */

import { yesOrNo } from './actsQuestion.js';
import type { ReadArticle } from './homeQuestion.js';
import type { JevChoiceAsked, JevChoiceOutcome } from './jevClient.js';

/** The version of the questions an answer is kept under. */
export const CAPTIVITY_QUESTION_VERSION = 1;

/** How likely it has to be that they were held there. Read against 163 people's biographies and 85 people in the places' own articles, judged by hand first (2027-01-02). */
export const CAPTIVE_AT = 0.5;
/** How likely it has to be that they were also there free. */
export const FREE_AT = 0.5;

/** Whose text it is: the place's own article, or the passages of the person's biographies that name it. */
export type CaptivityText = 'article' | 'biography';

const INTRO: Readonly<Record<CaptivityText, string>> = {
  article: 'This is the text of an encyclopedia article about a castle, a prison or another site. The place is that very building or site. Say only what the text tells of the person at that very place. Read it in its own language. ',
  biography: 'These are passages of an encyclopedia article about the person, each with the heading it stands under. The place is the building or site named between >>> and <<<. Where the name between the signs belongs to another place than the one described in place, nothing in the passage is about this place. Say only what the passage tells of the person at that very place. Read it in its own language. ',
};

const questionsOf = (text: CaptivityText): Readonly<Record<'held' | 'free', JevChoiceAsked>> => ({
  held: yesOrNo(
    INTRO[text],
    'Does the passage say the person was held at this place against their will?',
    'It says they were imprisoned, jailed, interned, confined, kept under arrest or guard, or held captive or hostage here, or came here as a prisoner.',
    'It does not say so: they lived, stayed, hid or took refuge here freely, ruled, served or worked here, visited, or it was somebody else who was held here.',
  ),
  free: yesOrNo(
    INTRO[text],
    'Did the person, at some time, live or work at this place as a free person?',
    'The passage says that at some time they lived, resided, ruled, served or worked here freely: it was their home, their residence, their post or their refuge.',
    'The passage tells of them here only as a prisoner, a captive, a hostage or an inmate, work done as one included, or only of a visit, a birth or a death.',
  ),
});

/** What Jev is sent about one person and one place. */
export function captivityQuestion(
  name: string, { place, text }: ReadArticle, whose: CaptivityText,
): { state: Record<string, unknown>; questions: Record<string, JevChoiceAsked> } {
  return { state: { person: name, place, passage: text }, questions: { ...questionsOf(whose) } };
}

/** Whether the person was held at the place, and whether they were ever there free. */
export interface CaptivityReading {
  captive: boolean;
  free: boolean;
}

/** The reading of the answers, kept or new, or null where either is missing or was refused: that is no no. */
export function captivityReadingOf(answers: Readonly<Record<string, JevChoiceOutcome>>): CaptivityReading | null {
  const likelihood = (question: string): number | null => {
    const answer = answers[question];
    return !answer || 'refused' in answer || Object.keys(answer.probabilities).length === 0 ? null : answer.probabilities.yes ?? 0;
  };
  const [held, free] = [likelihood('held'), likelihood('free')];
  return held === null || free === null ? null : { captive: held >= CAPTIVE_AT, free: free >= FREE_AT };
}
