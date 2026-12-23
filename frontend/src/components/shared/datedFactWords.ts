/**
 * What the rows, the form and the buttons of each dated fact say in the curate
 * dialog's Dates section (#3353, ADR-0302): `DatedFactRows` and `PeriodDialog`
 * draw every fact, and this is what differs between them on the screen. The
 * reasons it offers are `DATED_FACTS` (`@tyr/shared/datedFacts`).
 */

import type { DatedFact } from '@tyr/shared/datedFacts';

export interface DatedFactWords {
  /** What a period is, which opens its row and, in small letters, what the button records: "In ruins". */
  row: string;
  /** The link that opens the form to add one, and the form's title then and on a change. */
  link: string;
  addTitle: string;
  changeTitle: string;
  /** The form's one sentence of what it means for a reader. */
  meaning: (changing: boolean) => string;
  since: string;
  until: string;
  /** The end of a period that still holds. */
  still: string;
  removeHeading: string;
  unread: string;
}

export const DATED_FACT_WORDS: Readonly<Record<DatedFact, DatedFactWords>> = {
  ruined: {
    row: 'In ruins',
    link: 'It stood in ruins…', addTitle: 'It stood in ruins', changeTitle: 'Change the ruin',
    meaning: (changing) => `A ruin still counts as standing: readers see the place on today's map, and its card says it is in ruins.${
      changing ? ' Shortening it leaves the place standing in those years.' : ''}`,
    since: 'In ruins since', until: 'In ruins until', still: 'Still in ruins',
    removeHeading: 'Why? The place stays standing in its years', unread: 'Could not read the ruins.',
  },
  secular: {
    row: 'Not in worship',
    link: 'It was not in worship…', addTitle: 'It was not in worship', changeTitle: 'Change when it was not in worship',
    meaning: () => 'It stays in Places of worship. Its card and its rows say it is not in worship.',
    since: 'Not in worship since', until: 'Not in worship until', still: 'Still not in worship',
    removeHeading: 'Why? It stays in Places of worship either way', unread: 'Could not read when it was not in worship.',
  },
};
