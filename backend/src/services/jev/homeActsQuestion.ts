/**
 * What Jev is asked of an article already read as saying that a house was part
 * of a person's life (`homeQuestion.ts`, ADR-0293): whether it speaks of that
 * person or of a namesake (ADR-0317), which of five acts it says
 * they did there, and in which years they were first and last there. The twin of
 * a marker's questions (`actsQuestion.ts`), asked in one call and read by the
 * same rule (`actsOf`). An article is of the house itself, so nothing is asked
 * of somewhere near it. A museum's article tells of its founding, its
 * restoration and its other owners too, so each answer has to be tied to the
 * person in this building.
 *
 * Which person is meant is known from who they were, in Wikidata's words with
 * the years, sent beside the name. `homeQuestion.ts` has the name alone, and the
 * musician Prince is then read into every palace of a prince. Of somebody
 * Wikidata says nothing of there is nothing to tell a namesake by, and the
 * question is left out.
 *
 * Any change of a question, of the years offered, of how the text is sent or of
 * `ACT_COUNTS_AT` moves `HOME_ACTS_QUESTION_VERSION`, and every pair is asked
 * again. `NAMESAKE_AT` and `LIKELY_ACT_AT` are laid over the kept answer, so moving one asks nothing.
 * Of the article only the years it writes are offered as options.
 */

import { LIFE_ACTS, type LifeAct } from '@tyr/shared/commemorates';
import { actsOf, NO_YEAR, yearsOf, yearsWritten, yesOrNo, type ActsAsk, type ActsReading } from './actsQuestion.js';
import type { ReadArticle } from './homeQuestion.js';
import type { JevChoiceAsked, JevChoiceOutcome } from './jevClient.js';

/** The version of the questions an answer is kept under. */
export const HOME_ACTS_QUESTION_VERSION = 2;

/** How sure the answer has to be that the text speaks of somebody else to take the place from the person. */
export const NAMESAKE_AT = 0.6;

/**
 * How likely an act has to be to stand where the text says none of them surely
 * enough: an article already read as saying that the place was part of the
 * person's life has them doing something there, and "the former residence of"
 * is a likely `lived` that is not a sure one. Read against 264 people of the
 * trial run of 2026-12-25 whom no act was said of.
 */
export const LIKELY_ACT_AT = 0.4;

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

/** The key of the question of whom the text means, among the acts and the years. */
export const WHOM = 'whom';

const WHOM_ASKED: JevChoiceAsked = {
  instructions: `${INTRO}The person is the one described under who. Where the text uses this name, does it speak of that very person, or of somebody or something else of the same name?`,
  criteria: {
    them: 'It speaks of the person described: the time, the country, the work or the family it tells of fits them, or nothing in it speaks against them.',
    another: 'It speaks of somebody else who has this name or a part of it, of another time, country or work, or the word is a title, such as prince, a part of a longer name, an animal or a thing.',
  },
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

/** What the article says `name` did at the place, and when, as Jev is asked it, and, where it is known who they were, whether it means them. */
export function homeActsQuestion(name: string, who: string | null, { place, text }: ReadArticle): ActsAsk {
  return {
    state: { person: name, ...(who === null ? {} : { who }), place, text },
    questions: { ...(who === null ? {} : { [WHOM]: WHOM_ASKED }), ...QUESTIONS, ...yearQuestions(yearsWritten(text)) },
  };
}

/** What an article says a person did at the house, and whether it means somebody else of their name: null where that was not asked. */
export interface HomeActsReading extends ActsReading {
  namesake: boolean | null;
  /** Whether the act is only the likeliest (`LIKELY_ACT_AT`), none being said surely enough. */
  likely: boolean;
}

/** Whether the answer to `WHOM` says the text means somebody else, surely enough. */
export const namesakeOf = (answer: JevChoiceOutcome | null | undefined): boolean | null =>
  (!answer || 'refused' in answer ? null : answer.choice === 'another' && answer.confidence >= NAMESAKE_AT);

/** The likeliest of the acts by their answers, where it is likely enough; none where it is not. */
function likelyAct(answers: Readonly<Record<string, JevChoiceOutcome>>): LifeAct[] {
  const said = LIFE_ACTS.map((act) => {
    const answer = answers[act];
    return { act, yes: !answer || 'refused' in answer ? 0 : answer.probabilities.yes ?? 0 };
  });
  const best = said.reduce((one, other) => (other.yes > one.yes ? other : one));
  return best.yes >= LIKELY_ACT_AT ? [best.act] : [];
}

/**
 * The reading of the answers to `questions`, known by their keys, or null where any is missing
 * or was refused: none of them is a no. A kept row's answers are read by it again.
 */
export function homeActsOf(questions: Readonly<Record<string, unknown>>, answers: Readonly<Record<string, JevChoiceOutcome>>): HomeActsReading | null {
  const sure = actsOf(questions, answers);
  if (!sure) return null;
  const likely = sure.acts.length === 0 ? likelyAct(answers) : [];
  const acts = [...sure.acts, ...likely];
  return { ...sure, acts, likely: likely.length > 0, ...yearsOf(acts, sure.fromYear, sure.untilYear), namesake: namesakeOf(answers[WHOM]) };
}
