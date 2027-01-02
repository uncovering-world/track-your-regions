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
 * Of somebody on no list two questions more are asked (ADR-0328): what they are
 * known for, and why a traveller would come. That many Wikipedias write about
 * the house says little of the person.
 *
 * Any change of a question, of the years offered, of how the text is sent or of
 * `ACT_COUNTS_AT` moves `HOME_ACTS_QUESTION_VERSION`, and every pair is asked
 * again. `NAMESAKE_AT`, `LIKELY_ACT_AT` and `DRAWS_AT` are laid over the kept answer, so moving one asks nothing.
 * Of the article only the years it writes are offered as options.
 */

import { ASKED_ACTS, type AskedAct } from '@tyr/shared/commemorates';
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

/**
 * How likely both answers of `DRAWS` have to be for a house to be told of for
 * somebody on no list. Read against 100 of the 606 such houses, judged by hand
 * before Jev was asked (2026-12-26, ADR-0328).
 */
export const DRAWS_AT = 0.5;

const INTRO = 'This is the text of an encyclopedia article about a house, a museum or a site. The place is that very building or site. Read it in its own language. ';

const QUESTIONS: Readonly<Record<AskedAct, JevChoiceAsked>> = {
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

/** The keys of the two questions about somebody on no list, each with the answer that speaks for the house. */
export const DRAWS = { knownFor: 'deeds', comesFor: 'person' } as const;

const ABOUT_THEM = 'This is about a person and a building or site they were part of the history of, described by the start of an encyclopedia article. Read it in its own language. ';

const DRAWS_ASKED: Readonly<Record<keyof typeof DRAWS, JevChoiceAsked>> = {
  knownFor: {
    instructions: `${ABOUT_THEM}What is the person under person known for, by who they were and by the text?`,
    criteria: {
      deeds: 'For what they themselves made, wrote, discovered, led, fought for or did: an artist, a writer, a scientist, a musician, an explorer, an inventor, a head of state, a leader, a notorious criminal.',
      station: 'For their station or means more than for anything they did: an heir or a holder of a title, a rich owner or merchant, a landowner, a local settler or official, a collector, a relative or spouse of somebody, a member of the staff.',
    },
  },
  comesFor: {
    instructions: `${ABOUT_THEM}Why would a traveller who comes to this place come?`,
    criteria: {
      person: 'Because of the person under person: the place is kept, named or shown as their home, their birthplace, their workplace or a museum of their life and work, or it is where they did what they are known for.',
      place: 'Because of something else: the architecture, the garden, a collection of other things, the history of the place or of other people. The person is one of its owners, builders, residents or staff.',
    },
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

/** Somebody an article is asked about: their name, who they were where that is known, and whether a list names them. */
export interface AskedPerson { name: string; who: string | null; onList: boolean }

/** What the article says a person did at the place, and when, as Jev is asked it, whether it means them, and whether they draw anybody there. */
export function homeActsQuestion({ name, who, onList }: AskedPerson, { place, text }: ReadArticle): ActsAsk {
  return {
    state: { person: name, ...(who === null ? {} : { who }), place, text },
    questions: { ...(who === null ? {} : { [WHOM]: WHOM_ASKED }), ...QUESTIONS, ...yearQuestions(yearsWritten(text)), ...(onList ? {} : DRAWS_ASKED) },
  };
}

/** What an article says a person did at the house, and whether it means somebody else of their name: null where that was not asked. */
export interface HomeActsReading extends ActsReading {
  namesake: boolean | null;
  /** Whether the act is only the likeliest (`LIKELY_ACT_AT`), none being said surely enough. */
  likely: boolean;
  /** Whether they are known for what they did and a traveller would come for them: null where that was not asked, a list naming them. */
  draws: boolean | null;
}

/** Whether the answer to `WHOM` says the text means somebody else, surely enough. */
export const namesakeOf = (answer: JevChoiceOutcome | null | undefined): boolean | null =>
  (!answer || 'refused' in answer ? null : answer.choice === 'another' && answer.confidence >= NAMESAKE_AT);

/** Whether both answers of `DRAWS` speak for the house, likely enough; null where they were not asked. */
function drawsOf(answers: Readonly<Record<string, JevChoiceOutcome>>): boolean | null {
  const likely = Object.entries(DRAWS).map(([key, speaksFor]) => {
    const answer = answers[key];
    return !answer || 'refused' in answer ? null : answer.probabilities[speaksFor] ?? 0;
  });
  return likely.includes(null) ? null : likely.every(one => one !== null && one >= DRAWS_AT);
}

/** The likeliest of the acts by their answers, where it is likely enough; none where it is not. */
function likelyAct(answers: Readonly<Record<string, JevChoiceOutcome>>): AskedAct[] {
  const said = ASKED_ACTS.map((act) => {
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
  return { ...sure, acts, likely: likely.length > 0, ...yearsOf(acts, sure.fromYear, sure.untilYear), namesake: namesakeOf(answers[WHOM]), draws: drawsOf(answers) };
}
