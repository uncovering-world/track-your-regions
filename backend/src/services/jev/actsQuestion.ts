/**
 * What Jev is asked of a marker already read as part of a famous person's life
 * (`lifeQuestion.ts`, ADR-0279): which of five acts its inscription says they
 * did there, and whether it speaks of a house or a site near the marker. Six
 * yes/no questions in one ask, worded and sent as they were measured together
 * on 2026-12-22 on all 631 inscriptions read as a life. With a yes counted from
 * `ACT_COUNTS_AT` up, all five acts were right on 64 of 70 drawn at random: four
 * of the others lack an act and two say *lived* where the inscription does not.
 * *Studied* never offers "taught": it then takes a teacher for a student. Any
 * change of a question, of how the inscription is sent or of `ACT_COUNTS_AT`
 * moves `ACTS_QUESTION_VERSION`, and every pair is asked again.
 *
 * The inscription is text any OpenStreetMap mapper can write, so it is the
 * questions' state and never their instructions or their options.
 */

import { LIFE_ACTS, type LifeAct } from '@tyr/shared/commemorates';
import type { JevChoiceAsked, JevChoiceOutcome } from './jevClient.js';
import { sentInscription } from './lifeQuestion.js';

/** The version of the questions an answer is kept under. */
export const ACTS_QUESTION_VERSION = 1;

/** How sure a yes has to be to count. */
export const ACT_COUNTS_AT = 0.6;

const INTRO = 'A small marker carries this inscription about the person. The place is the house or site where it stands, or one it calls near, next door or opposite. Read it in its own language. ';

const yesOrNo = (ask: string, yes: string, no: string): JevChoiceAsked => ({ instructions: INTRO + ask, criteria: { yes, no } });

const QUESTIONS: Readonly<Record<LifeAct | 'near', JevChoiceAsked>> = {
  born: yesOrNo(
    'Does the inscription say the person was born at this place?',
    'It says they were born here or near here, in this house or in one near this site, or calls this the house of their birth.',
    'It does not say so. A year of birth beside a year of death, or a birth in some other place, is not enough.',
  ),
  lived: yesOrNo(
    'Does the inscription say the person lived at this place?',
    'It says they lived, resided, lodged, stayed for weeks or longer, or spent their childhood here or near here, or calls it their home. A bare name with a few years from the middle of the life says so too.',
    'It says only something else of them here, such as being born, dying, studying or working, or it ties their living to some other place.',
  ),
  studied: yesOrNo(
    'Does the inscription say the person studied at this place?',
    'It says they went to school, were educated, trained or studied here.',
    'It does not say so. That they were a student while living here is not enough.',
  ),
  worked: yesOrNo(
    'Does the inscription say the person worked at this place?',
    'It says they worked, practised, taught, had an office or a workshop here, or wrote, composed, painted or began a work here.',
    'It does not say so. A profession, a title or a famous work named without saying it was done here is not enough.',
  ),
  died: yesOrNo(
    'Does the inscription say the person died at this place?',
    'It says they died or were killed here.',
    'It does not say so. A year of death, or living here until the year of death, is not enough.',
  ),
  near: yesOrNo(
    'Does the inscription say that the house or site it speaks of is somewhere near, and not the very spot where the marker stands?',
    'It says near here, near this site, close by, next door, opposite, or names another address or a building some way off.',
    'It says here, in this house, on this site, on this spot, or that a house which stood here is gone, or it says nothing of where. An inscription that names a second house beside this one is this too.',
  ),
};

/** What the inscription says `name` did at the marked place, as Jev is asked it. */
export function actsQuestion(name: string, inscription: string): { state: Record<string, unknown>; questions: Record<string, JevChoiceAsked> } {
  return { state: { person: name, inscription: sentInscription(inscription) }, questions: { ...QUESTIONS } };
}

/** What was read of one person and one inscription: the acts in the order of a life, and whether somewhere near. */
export interface ActsReading {
  acts: LifeAct[];
  near: boolean;
}

/** The reading of the six answers, or null where any is missing or was refused: an act not answered is not a no. */
export function actsOf(answers: Readonly<Record<string, JevChoiceOutcome>>): ActsReading | null {
  const yes = new Map<string, boolean>();
  for (const key of Object.keys(QUESTIONS)) {
    const answer = answers[key];
    if (!answer || 'refused' in answer) return null;
    yes.set(key, answer.choice === 'yes' && answer.confidence >= ACT_COUNTS_AT);
  }
  return { acts: LIFE_ACTS.filter(act => yes.get(act)), near: yes.get('near') === true };
}
