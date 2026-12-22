/**
 * What Jev is asked of an article already read as saying that a house was part
 * of a person's life (`homeQuestion.ts`, ADR-0293): which of five acts it says
 * they did there, and in which years they were first and last there. The twin of
 * a marker's questions (`actsQuestion.ts`), asked in one call and read by the
 * same rule (`actsOf`). An article is of the house itself, so nothing is asked
 * of somewhere near it. A museum's article tells of its founding, its
 * restoration and its other owners too, so each answer has to be tied to the
 * person in this building.
 *
 * Any change of a question, of the years offered, of how the text is sent or of
 * `ACT_COUNTS_AT` moves `HOME_ACTS_QUESTION_VERSION`, and every pair is asked
 * again. Of the article only the years it writes are offered as options.
 */

import type { LifeAct } from '@tyr/shared/commemorates';
import { NO_YEAR, yearsWritten, yesOrNo, type ActsAsk } from './actsQuestion.js';
import type { ReadArticle } from './homeQuestion.js';
import type { JevChoiceAsked } from './jevClient.js';

/** The version of the questions an answer is kept under. */
export const HOME_ACTS_QUESTION_VERSION = 1;

const INTRO = 'This is the text of an encyclopedia article about a house, a museum or a site. The place is that very building or site. Read it in its own language. ';

const QUESTIONS: Readonly<Record<LifeAct, JevChoiceAsked>> = {
  born: yesOrNo(
    INTRO,
    'Does the text say the person was born at this place?',
    'It says they were born in this building or on this site, or calls it the house of their birth.',
    'It does not say so. A year of birth, or a birth in the same town or in some other house, is not enough.',
  ),
  lived: yesOrNo(
    INTRO,
    'Does the text say the person lived at this place?',
    'It says they lived, resided, lodged, stayed for weeks or longer, or spent their childhood here, or calls it their home, their residence, their apartment or their estate.',
    'It says only something else of them here, such as being born, dying, studying or working, or that they built, bought or owned it, or it ties their living to some other place.',
  ),
  studied: yesOrNo(
    INTRO,
    'Does the text say the person studied at this place?',
    'It says they went to school, were educated, trained or studied in this building or on this site.',
    'It does not say so. That they were a student while living here is not enough.',
  ),
  worked: yesOrNo(
    INTRO,
    'Does the text say the person worked at this place?',
    'It says they worked, practised, taught, had an office, a studio or a workshop here, or wrote, composed, painted or began a work here.',
    'It does not say so. A profession, a title or a famous work named without saying it was done here is not enough.',
  ),
  died: yesOrNo(
    INTRO,
    'Does the text say the person died at this place?',
    'It says they died or were killed in this building or on this site.',
    'It does not say so. A year of death, or living here until the year of death, is not enough.',
  ),
};

const NO_SUCH_YEAR = 'It gives no such year. The years of the person’s birth and death, of the building, of the museum, of its owners before and after them, or of an event in some other place are not such years.';

/** The two questions of years, over the ones the text writes; none where it writes none. */
function yearQuestions(years: readonly string[]): Record<string, JevChoiceAsked> {
  if (years.length === 0) return {};
  const criteria = { ...Object.fromEntries(years.map(year => [year, `The year ${year}.`])), [NO_YEAR]: NO_SUCH_YEAR };
  return {
    from: {
      instructions: `${INTRO}In which year does it say the person first was at this place: the year they were born here, moved in, began to live, study or work here, or died here if that is all it says of them here?`,
      criteria,
    },
    until: {
      instructions: `${INTRO}In which year does it say the person last was at this place: the year they moved out, stopped living, studying or working here, or died here? Where it names a single year of their being here, that year.`,
      criteria,
    },
  };
}

/** What the article says `name` did at the place, and when, as Jev is asked it. */
export function homeActsQuestion(name: string, { place, text }: ReadArticle): ActsAsk {
  return { state: { person: name, place, text }, questions: { ...QUESTIONS, ...yearQuestions(yearsWritten(text)) } };
}
