/**
 * What Jev is asked of the passages of a famous person's biography that name a
 * building or a site (ADR-0336): whether they mean this very place, what ties
 * the person to it, and which of five acts they tell. Seven questions in one
 * call, word for word as they were measured on 2026-12-27 (ADR-0336).
 *
 * A biography links a building once and names it again later, and a link can lead
 * to another place of the name: an article on Vlad the Impaler means Visegrád in
 * Hungary and links Vyšehrad in Prague. So the place is described by its name, its
 * kind, its town and its country, and the first question is whether it is this one.
 *
 * Any change of a question or of how the text is sent moves
 * `BIOGRAPHY_QUESTION_VERSION`, and every pair is asked again. `SAME_AT`, `LIFE_AT`
 * and `TOLD_AT` are laid over the kept answers, so moving one asks nothing.
 *
 * The article is text anybody can edit, and the place's description is Wikidata's,
 * so both are the questions' state and never their instructions or their options.
 */

import { ASKED_ACTS, type AskedAct } from '@tyr/shared/commemorates';
import { yesOrNo } from './actsQuestion.js';
import type { ReadArticle } from './homeQuestion.js';
import type { JevChoiceAsked, JevChoiceOutcome } from './jevClient.js';

/** The version of the questions an answer is kept under. */
export const BIOGRAPHY_QUESTION_VERSION = 1;

/** How likely it has to be that the passages mean this very place. */
export const SAME_AT = 0.5;
/** How likely it has to be that a part of the person's life went on there. */
export const LIFE_AT = 0.5;
/** How likely an act has to be to be told. */
export const TOLD_AT = 0.6;

const INTRO = 'These are passages of an encyclopedia article about the person, each with the heading it stands under. The place is the building or site named between >>> and <<<. Where the name between the signs belongs to another place than the one described in place, nothing in the passage is about this place. Say only what the passage tells of the person at that very place. Read it in its own language. ';

/** In the order they were asked in. */
const QUESTIONS: Readonly<Record<'same' | 'tie' | AskedAct, JevChoiceAsked>> = {
  same: {
    instructions: 'The place is described by its name, its kind and its country. The passages name a place between >>> and <<<. Is it this very place?',
    criteria: {
      yes: 'It is this place, or the passages say nothing against it.',
      no: 'The passages mean another place: one of a like name elsewhere, a town, a garden, a school or an event beside it, or a larger or smaller place than this one.',
    },
  },
  tie: {
    instructions: `${INTRO}What ties the person to this place?`,
    criteria: {
      life: 'A part of their life or work went on here: they were born, lived, stayed for weeks or longer, worked, studied, ruled, wrote, recorded, performed again and again, were imprisoned or died here, or did here what they are known for.',
      visit: 'They were here once or in passing: a visit, a trip, a guest performance, a ceremony, a wedding, an oath, a meeting, a stop on the way.',
      after: 'It is of the time after their death or in their honour: a grave, a funeral, a monument, a museum or an exhibition about them, a picture or a paper of theirs kept there, a name given.',
      other: 'They built, ordered, bought, gave, conquered or decided about it, or it belongs to somebody else in the passage, or it is only mentioned.',
    },
  },
  born: yesOrNo(
    INTRO,
    'Does the passage say the person was born at this place?',
    'It says they were born in this building or on this site.',
    'It does not say so, or gives it as a legend or one of several guesses.',
  ),
  lived: yesOrNo(
    INTRO,
    'Does the passage say the person lived at this place?',
    'It says they lived, resided, settled, stayed for weeks or longer, were held or spent their childhood here, or calls it their home, their residence or their estate.',
    'It says only something else of them here, such as a visit, a ceremony, or that they built, bought or owned it, or it ties their living to some other place.',
  ),
  worked: yesOrNo(
    INTRO,
    'Does the passage say the person worked at this place?',
    'It says they worked, ruled, taught, commanded, acted, had an office, a studio or a workshop here, or wrote, composed, painted, recorded or prepared a work or a deed of theirs here.',
    'It does not say so. A single appearance, a visit, or a work of theirs that hangs or is played here is not enough.',
  ),
  studied: yesOrNo(
    INTRO,
    'Does the passage say the person studied at this place?',
    'It says they went to school, were educated, trained or studied here.',
    'It does not say so.',
  ),
  died: yesOrNo(
    INTRO,
    'Does the passage say the person died at this place?',
    'It says they died or were killed here.',
    'It does not say so. A burial, a farewell or a monument here is not enough.',
  ),
};

/** What Jev is sent about one person and one place: `place` describes the place, `text` is the passages. */
export function biographyQuestion(name: string, { place, text }: ReadArticle): { state: Record<string, unknown>; questions: Record<string, JevChoiceAsked> } {
  return { state: { person: name, place, passage: text }, questions: { ...QUESTIONS } };
}

/** What a biography tells of a place: whether the person's life went on there, and what they did. */
export interface BiographyReading {
  /** Whether it is a place of their life (ADR-0336 decision 6). */
  life: boolean;
  /** The acts told, in the order of a life; `studied` alone makes no place of a life. */
  acts: AskedAct[];
}

/** The reading of the answers, kept or new, or null where any is missing or was refused: that is no no. */
export function biographyReadingOf(answers: Readonly<Record<string, JevChoiceOutcome>>): BiographyReading | null {
  const likelihood = (question: string, option: string): number | null => {
    const answer = answers[question];
    // An answer that came without its shares says nothing of how sure it is.
    return !answer || 'refused' in answer || Object.keys(answer.probabilities).length === 0 ? null : answer.probabilities[option] ?? 0;
  };
  const [same, tie] = [likelihood('same', 'yes'), likelihood('tie', 'life')];
  const told = ASKED_ACTS.map(act => ({ act, yes: likelihood(act, 'yes') }));
  if (same === null || tie === null || told.some(({ yes }) => yes === null)) return null;
  const acts = told.flatMap(({ act, yes }) => (yes !== null && yes >= TOLD_AT ? [act] : []));
  return { life: same >= SAME_AT && tie >= LIFE_AT && acts.some(act => act !== 'studied'), acts };
}
