/**
 * What the rows, the form and the buttons of each dated fact say in the curate
 * dialog's Dates section (#3353, ADR-0302): `useDatedFact` and `PeriodDialog`
 * correct every fact, and this is what differs between them on the screen. What
 * its period may hold and the reasons it offers are `DATED_FACTS`
 * (`@tyr/shared/datedFacts`).
 */

import type { DATED_FACTS, DatedFact, DatedFactReason } from '@tyr/shared/datedFacts';
import { startWord, type PlaceEnding } from '@tyr/shared/lifetime';
import { FIRST_VISIT_YEAR } from '@tyr/shared/visits';
import type { HeldDatedFact } from '../../api/datedFacts';
import { roleWords } from '../../utils/experienceTypes';
import { HERITAGE_REASON_WORDS } from '../../utils/heritageWords';
import { dayWords, type PickedDay } from './DayChoice';
import { KIND_ENDING_CHOICES, PLACE_ENDING_CHOICES } from './EndingChoice';
import { onTheDatesLine, wordsOfUse } from './noLongerWords';
import { endingWord } from './periodWords';
import { periodDays } from './stayWords';

/** A period as the form holds it, an end undefined until it is a day. */
export interface TypedPeriod {
  what: string;
  from: PickedDay | null | undefined;
  ended: boolean;
  until: PickedDay | null | undefined;
}

/** What the form of every fact says. */
interface FormWords {
  /** Its title while a period is added, or ended. */
  addTitle: string;
  /** Its title on a change of a day held. */
  changeTitle: string;
  /** What its first day is, or the one day it has. */
  since: string;
  /** Its reasons where the fact words one its own way. */
  reasons?: Partial<Record<DatedFactReason, string>>;
}

/** The words of a fact held from one day until another (`days: 'span'`). */
export interface SpanWords extends FormWords {
  /** What a period is, which opens its row and, in small letters, what the button records: "In ruins", "A mosque". */
  row: (what?: string) => string;
  /** The link that opens the form to add one. */
  link: string;
  /** What a row of its own says where none is held; without it, no row. */
  nothing?: string;
  /** The form's one sentence of what it means for a reader. */
  meaning: (period: TypedPeriod, changing: boolean) => string;
  until: string;
  /** The end of a period that still holds. */
  still: string;
  /** Whether a new period opens as one that still holds, or as one that ended on a day to type. */
  addsStill: boolean;
  removeHeading: string;
}

/** The words of a fact that is one day alone (`days: 'start'`), which the form's list of days takes off. */
export interface StartWords extends FormWords {
  /** The choice of no day, offered where one is held, which takes it off. */
  none: string;
  /** Whether the list of days is drawn while one is added too, where it holds no choice of none. */
  listedOnAdd: boolean;
  /** What the button records: "founded 1830", "opened 1902" (#3355), "no founding". */
  records: (day: PickedDay | null, opening: boolean) => string;
}

/** The words of a fact that is an end alone (`days: 'end'`), how it ended beside it. */
export interface EndWords extends FormWords {
  /** How it may have ended: a kind closes too, a place does not. */
  endings: readonly PlaceEnding[];
  /** What the button records: "destroyed 8 March 1966", "ended, date not known". */
  ended: (day: PickedDay | null, ending: PlaceEnding | null) => string;
}

/** The words of a fact, whichever days its period takes. */
export type FactWords = SpanWords | StartWords | EndWords;
type WordsOfDays = { span: SpanWords; start: StartWords; end: EndWords };
/** The facts whose periods are rows of their own (`DatedFactRows`). */
export type SpanFact = { [F in DatedFact]: (typeof DATED_FACTS)[F]['days'] extends 'span' ? F : never }[DatedFact];
type KindOfFact = NonNullable<HeldDatedFact['of']>;
/** A fact of a kind (`ofKind`) is worded by the kind it is in, and one of either by whether it is in one. */
type WordsFor<F extends DatedFact, Words = WordsOfDays[(typeof DATED_FACTS)[F]['days']]> = {
  true: (of: KindOfFact) => Words; false: Words; either: (of?: KindOfFact) => Words;
}[`${(typeof DATED_FACTS)[F]['ofKind']}`];

/** Whether the card's dates show the use (`onTheDatesLine`); a day not typed yet leaves it unsaid. */
function shownOnCard({ from, ended, until }: TypedPeriod): boolean {
  if (from === undefined || until === undefined) return true;
  const dated = (day: PickedDay | null) => (day ? { ...day, span: null, circa: false, property: null, statement: null } : null);
  return onTheDatesLine({ from: dated(from), ended, until: dated(until) });
}

export const DATED_FACT_WORDS: { readonly [F in DatedFact]: WordsFor<F> } = {
  ruined: {
    row: () => 'In ruins',
    link: 'It stood in ruins…', addTitle: 'It stood in ruins', changeTitle: 'Change the ruin',
    meaning: (_period, changing) => `A ruin still counts as standing: readers see the place on today's map, and its card says it is in ruins.${
      changing ? ' Shortening it leaves the place standing in those years.' : ''}`,
    since: 'In ruins since', until: 'In ruins until', still: 'Still in ruins', addsStill: true,
    removeHeading: 'Why? The place stays standing in its years',
  },
  secular: {
    row: () => 'Not in worship',
    link: 'It was not in worship…', addTitle: 'It was not in worship', changeTitle: 'Change when it was not in worship',
    meaning: () => 'It stays in Places of worship. Its card and its rows say it is not in worship.',
    since: 'Not in worship since', until: 'Not in worship until', still: 'Still not in worship', addsStill: true,
    removeHeading: 'Why? It stays in Places of worship either way',
  },
  // Worded as the card's dates line words it: one that ended on a day not known reads "from 1920", never "since 1920".
  used: {
    row: (what) => (what ? wordsOfUse(what) ?? what : 'In use'),
    link: 'Add a use…', addTitle: 'Add a use', changeTitle: 'Change the use',
    meaning: (period) => (shownOnCard(period)
      ? 'Readers see it in the card\'s dates. Its lists do not change.'
      : `The card's dates show uses held since ${FIRST_VISIT_YEAR}, so readers do not see this one. Its lists do not change.`),
    since: 'From', until: 'Until', still: 'Still in use', addsStill: false,
    removeHeading: 'Why? Its lists stay as they are',
  },
  founded: {
    addTitle: 'Add a founding', changeTitle: 'Change the founding', since: 'Founded', none: 'No founding', listedOnAdd: true,
    records: (day, opening) => (day ? `${startWord('founding', { opening }).toLowerCase()} ${dayWords(day)}` : 'no founding'),
  },
  // In the words of the held-period card's no: a start taken off is one since it was built.
  began: ({ kindId, kindName, type }) => {
    const role = roleWords(kindId, kindName, type);
    return {
      addTitle: `When it became ${role}`, changeTitle: `Change when it became ${role}`,
      since: `${role.charAt(0).toUpperCase()}${role.slice(1)} since`, none: 'Since it was built', listedOnAdd: false,
      records: (day) => `${role} since ${day ? dayWords(day) : 'it was built'}`,
    };
  },
  // An empty list proves nothing: UNESCO's data says nothing of Cologne Cathedral's 2004 to 2006.
  endangered: () => ({
    row: () => 'On the Danger List', nothing: 'None recorded',
    link: 'Add a stay on the Danger List…', addTitle: 'Add a stay on the Danger List', changeTitle: 'Change the stay on the Danger List',
    meaning: ({ ended }) => (ended
      ? 'Its card shows only a stay the site is still on, so readers do not see this one.'
      : 'Readers see "In Danger" on its card, and since when.'),
    since: 'On the list since', until: 'On the list until', still: 'Still on the list', addsStill: false,
    removeHeading: 'Why? A later run that reads it asks you first', reasons: HERITAGE_REASON_WORDS,
  }),
  stood: (of) => ({
    addTitle: of ? `It no longer stands in ${of.kindName}` : 'It no longer stands', changeTitle: 'Change the end', since: 'Ended on',
    endings: of ? KIND_ENDING_CHOICES : PLACE_ENDING_CHOICES,
    ended: (day, ending) => endingWord(ending).toLowerCase() + (day ? ` ${dayWords(day)}` : ', date not known'),
  }),
};

/** The words of a fact as the read gave it, its kind's where it is a fact of one. */
export function wordsOf({ fact, of }: HeldDatedFact): FactWords {
  const words = DATED_FACT_WORDS[fact];
  return typeof words === 'function' ? words(of!) : words;
}

/** What the form's one button records: "in ruins from 1945 until 2005", "a memorial since 1966", "destroyed 8 March 1966". */
export function recordsWords(
  words: FactWords,
  { what, from = null, ended, until, ending = null, opening = false }: {
    what?: string; from?: PickedDay | null; ended: boolean; until: PickedDay | null; ending?: PlaceEnding | null; opening?: boolean;
  },
): string {
  if ('none' in words) return words.records(from, opening);
  if ('ended' in words) return words.ended(until, ending);
  const row = words.row(what);
  return `${row.charAt(0).toLowerCase()}${row.slice(1)} ${periodDays(from, ended, until)}`;
}
