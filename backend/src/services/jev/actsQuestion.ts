/**
 * What Jev is asked of a marker already read as part of a famous person's life
 * (`lifeQuestion.ts`, ADR-0279, ADR-0280): which of five acts its inscription
 * says they did there, whether it speaks of a house or a site near the marker,
 * and in which years they were first and last there. Six yes/no questions and
 * two that pick among the years written in the inscription, in one ask, worded
 * and sent as they were measured together. ADR-0279 holds how often the acts were
 * right under version 1, and ADR-0280 what version 2 changed and how often the
 * years were.
 * *Studied* never offers "taught": it then takes a teacher for a student. Any
 * change of a question, of the years offered, of how the inscription is sent or
 * of `ACT_COUNTS_AT` moves `ACTS_QUESTION_VERSION`, and every pair is asked again.
 *
 * The inscription is text any OpenStreetMap mapper can write, so it is the
 * questions' state and never their instructions. Of it only the years it writes,
 * digits alone (`yearsWritten`), are offered as options.
 */

import { ASKED_ACTS, type AskedAct } from '@tyr/shared/commemorates';
import type { JevChoiceAsked, JevChoiceOutcome } from './jevClient.js';
import { sentInscription } from './lifeQuestion.js';

/** The version of the questions an answer is kept under. */
export const ACTS_QUESTION_VERSION = 2;

/** How sure a yes, or a year, has to be to count. */
export const ACT_COUNTS_AT = 0.6;

const INTRO = 'A small marker carries this inscription about the person. The place is the house or site where it stands, or one it calls near, next door or opposite. Read it in its own language. ';

/** One yes/no question, after the words that say what is being read. */
export const yesOrNo = (intro: string, ask: string, yes: string, no: string): JevChoiceAsked => ({ instructions: intro + ask, criteria: { yes, no } });

const QUESTIONS: Readonly<Record<AskedAct | 'near', JevChoiceAsked>> = {
  born: yesOrNo(
    INTRO,
    'Does the inscription say the person was born at this place?',
    'It says they were born here or near here, in this house or in one near this site, or calls this the house of their birth.',
    'It does not say so. A year of birth beside a year of death, or a birth in some other place, is not enough.',
  ),
  lived: yesOrNo(
    INTRO,
    'Does the inscription say the person lived at this place?',
    'It says they lived, resided, lodged, stayed for weeks or longer, or spent their childhood here or near here, or calls it their home. A bare name with a few years from the middle of the life says so too.',
    'It says only something else of them here, such as being born, dying, studying or working, or it ties their living to some other place.',
  ),
  studied: yesOrNo(
    INTRO,
    'Does the inscription say the person studied at this place?',
    'It says they went to school, were educated, trained or studied here.',
    'It does not say so. That they were a student while living here is not enough.',
  ),
  worked: yesOrNo(
    INTRO,
    'Does the inscription say the person worked at this place?',
    'It says they worked, practised, taught, had an office or a workshop here, or wrote, composed, painted or began a work here.',
    'It does not say so. A profession, a title or a famous work named without saying it was done here is not enough.',
  ),
  died: yesOrNo(
    INTRO,
    'Does the inscription say the person died at this place?',
    'It says they died or were killed here.',
    'It does not say so. A year of death, or living here until the year of death, is not enough.',
  ),
  near: yesOrNo(
    INTRO,
    'Does the inscription say that the house or site it speaks of is somewhere near, and not the very spot where the marker stands?',
    'It says near here, near this site, close by, next door, opposite, or names another address or a building some way off.',
    'It says here, in this house, on this site, on this spot, or that a house which stood here is gone, or it says nothing of where. An inscription that names a second house beside this one is this too.',
  ),
};

/** A year as a marker writes it, and the short end of a span after it: "1904-08", "1933–5", "1835/36". */
const WRITTEN_YEAR = /(?<!\d)(1\d{3}|20[0-2]\d)(?!\d)(?:\s?([-‑‒–/])\s?(\d{1,2})(?!\d))?/g;

/** The year a short end stands for, or null where it is no end: "1840-25" runs backwards, and "1998/2" is a number. */
function shortEnd(start: string, mark: string, end: string): string | null {
  const year = start.slice(0, 4 - end.length) + end;
  const years = Number(year) - Number(start);
  const isEnd = mark === '/' ? years === 1 : years > 0;
  return isEnd ? year : null;
}

/** The years an inscription writes, each once and in order: what the two questions of years offer. */
export function yearsWritten(inscription: string): string[] {
  const years = new Set<string>();
  for (const [, start, mark, end] of inscription.matchAll(WRITTEN_YEAR)) {
    years.add(start);
    const last = end ? shortEnd(start, mark, end) : null;
    if (last) years.add(last);
  }
  return [...years].sort();
}

/** The option of a question of years that picks none of them. */
export const NO_YEAR = 'none';
const NO_SUCH_YEAR = 'It gives no such year. The years of the person’s birth and death beside their name, of the marker, of the building, or of an event in some other place are not such years.';

/** The two questions of years, over the ones the inscription writes; none where it writes none. */
function yearQuestions(years: readonly string[]): Record<string, JevChoiceAsked> {
  if (years.length === 0) return {};
  const criteria = { ...Object.fromEntries(years.map(year => [year, `The year ${year}.`])), [NO_YEAR]: NO_SUCH_YEAR };
  return {
    from: {
      instructions: `${INTRO}In which year does it say the person first was at this place: the year they were born, moved in, began to live, study or work here, wrote a work here, or died here if that is all it says of them here?`,
      criteria,
    },
    until: {
      instructions: `${INTRO}In which year does it say the person last was at this place: the year they moved out, stopped living, studying or working here, or died here? Where it names a single year of their being here, that year.`,
      criteria,
    },
  };
}

/** What Jev is sent about one person and one inscription. */
export interface ActsAsk {
  state: Record<string, unknown>;
  questions: Record<string, JevChoiceAsked>;
}

/** What the inscription says `name` did at the marked place, and when, as Jev is asked it. */
export function actsQuestion(name: string, inscription: string): ActsAsk {
  const sent = sentInscription(inscription);
  return { state: { person: name, inscription: sent }, questions: { ...QUESTIONS, ...yearQuestions(yearsWritten(sent)) } };
}

/**
 * What was read of one person and one inscription: the acts in the order of a
 * life, whether somewhere near, and the years they were first and last there,
 * each null where it is not said or not surely enough.
 */
export interface ActsReading {
  acts: AskedAct[];
  near: boolean;
  fromYear: number | null;
  untilYear: number | null;
}

/**
 * The years read, as the acts bear them out: a birth alone has no later year and
 * a death alone no earlier one, where the inscription of Pyotr Tchaikovsky's
 * marker in Saint Petersburg names his birth in Votkinsk too. Two that run
 * backwards are none.
 */
export function yearsOf(acts: readonly AskedAct[], from: number | null, until: number | null): Pick<ActsReading, 'fromYear' | 'untilYear'> {
  const only = acts.length === 1 ? acts[0] : null;
  if (from !== null && until !== null && from > until) return { fromYear: null, untilYear: null };
  return { fromYear: only === 'died' ? null : from, untilYear: only === 'born' ? null : until };
}

/** The reading of the answers to `questions`, known by their keys, or null where any is missing or was refused: an act not answered is not a no. */
export function actsOf(questions: Readonly<Record<string, unknown>>, answers: Readonly<Record<string, JevChoiceOutcome>>): ActsReading | null {
  const sure = new Map<string, string>();
  for (const key of Object.keys(questions)) {
    const answer = answers[key];
    if (!answer || 'refused' in answer) return null;
    if (answer.confidence >= ACT_COUNTS_AT) sure.set(key, answer.choice);
  }
  const year = (key: string): number | null => {
    const said = sure.get(key) ?? NO_YEAR;
    return said === NO_YEAR ? null : Number(said);
  };
  const acts = ASKED_ACTS.filter(act => sure.get(act) === 'yes');
  return { acts, near: sure.get('near') === 'yes', ...yearsOf(acts, year('from'), year('until')) };
}
