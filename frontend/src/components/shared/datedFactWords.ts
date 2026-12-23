/**
 * What the rows, the form and the buttons of each dated fact say in the curate
 * dialog's Dates section (#3353, ADR-0302): `DatedFactRows` and `PeriodDialog`
 * draw every fact, and this is what differs between them on the screen. What
 * its period may hold and the reasons it offers are `DATED_FACTS`
 * (`@tyr/shared/datedFacts`).
 */

import type { DatedFact } from '@tyr/shared/datedFacts';
import { FIRST_VISIT_YEAR } from '@tyr/shared/visits';
import type { PickedDay } from './DayChoice';
import { onTheDatesLine, wordsOfUse } from './noLongerWords';

/** A period as the form holds it, an end undefined until it is a day. */
export interface TypedPeriod {
  what: string;
  from: PickedDay | null | undefined;
  ended: boolean;
  until: PickedDay | null | undefined;
}

export interface DatedFactWords {
  /** What a period is, which opens its row and, in small letters, what the button records: "In ruins", "A mosque". */
  row: (what?: string) => string;
  /** The link that opens the form to add one, and the form's title then and on a change. */
  link: string;
  addTitle: string;
  changeTitle: string;
  /** The form's one sentence of what it means for a reader. */
  meaning: (period: TypedPeriod, changing: boolean) => string;
  since: string;
  until: string;
  /** The end of a period that still holds. */
  still: string;
  /** Whether a new period opens as one that still holds, or as one that ended on a day to type. */
  addsStill: boolean;
  removeHeading: string;
  unread: string;
}

/** Whether the card's dates show the use (`onTheDatesLine`); a day not typed yet leaves it unsaid. */
function shownOnCard({ from, ended, until }: TypedPeriod): boolean {
  if (from === undefined || until === undefined) return true;
  const dated = (day: PickedDay | null) => (day ? { ...day, span: null, circa: false, property: null, statement: null } : null);
  return onTheDatesLine({ from: dated(from), ended, until: dated(until) });
}

export const DATED_FACT_WORDS: Readonly<Record<DatedFact, DatedFactWords>> = {
  ruined: {
    row: () => 'In ruins',
    link: 'It stood in ruins…', addTitle: 'It stood in ruins', changeTitle: 'Change the ruin',
    meaning: (_period, changing) => `A ruin still counts as standing: readers see the place on today's map, and its card says it is in ruins.${
      changing ? ' Shortening it leaves the place standing in those years.' : ''}`,
    since: 'In ruins since', until: 'In ruins until', still: 'Still in ruins', addsStill: true,
    removeHeading: 'Why? The place stays standing in its years', unread: 'Could not read the ruins.',
  },
  secular: {
    row: () => 'Not in worship',
    link: 'It was not in worship…', addTitle: 'It was not in worship', changeTitle: 'Change when it was not in worship',
    meaning: () => 'It stays in Places of worship. Its card and its rows say it is not in worship.',
    since: 'Not in worship since', until: 'Not in worship until', still: 'Still not in worship', addsStill: true,
    removeHeading: 'Why? It stays in Places of worship either way', unread: 'Could not read when it was not in worship.',
  },
  // Worded as the card's dates line words it: one that ended on a day not known reads "from 1920", never "since 1920".
  used: {
    row: (what) => (what ? wordsOfUse(what) ?? what : 'In use'),
    link: 'Add a use…', addTitle: 'Add a use', changeTitle: 'Change the use',
    meaning: (period) => (shownOnCard(period)
      ? 'Readers see it in the card\'s dates. Its lists do not change.'
      : `The card's dates show uses held since ${FIRST_VISIT_YEAR}, so readers do not see this one. Its lists do not change.`),
    since: 'From', until: 'Until', still: 'Still in use', addsStill: false,
    removeHeading: 'Why? Its lists stay as they are', unread: 'Could not read its uses.',
  },
};
