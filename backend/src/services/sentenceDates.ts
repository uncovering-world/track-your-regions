/**
 * A date of a place's time in the English of a backend sentence, to its
 * precision: what a traveller reads when a trip does not fit what stood
 * (`controllers/experience/tripMisfit.ts`), and what a curator reads when a
 * change of the standing would leave a ruin outside it
 * (`db/placePeriodsWriter.ts`). The span and the year are
 * `@tyr/shared/dateWords`', as the web app prints them; a month and a day are
 * worded here.
 */

import { readsAbout, spanWords, yearWords, type SpannedDate } from '@tyr/shared/dateWords';

/** A date as a sentence words it: its precision, and whether its source gives it as approximate. */
export interface SentenceDate extends SpannedDate {
  circa: boolean;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
  'November', 'December'];

/** A date's words, to its precision: "8 March 1966", "October 2023", "1966", "AD 320", "the 1960s", "the 19th century", "about 1503". */
export function dateWords(date: SentenceDate): string {
  const spanned = spanWords(date);
  if (spanned !== null || date.month === null) {
    return date.span && !readsAbout(date) ? `the ${spanned}` : spanned ?? yearWords(date.year);
  }
  const month = `${MONTHS[date.month - 1]} ${yearWords(date.year)}`;
  return date.day === null ? month : `${date.day} ${month}`;
}

/**
 * A date's words where the sentence gives it no preposition ("stood until",
 * "since", "from"), with "about" on a date its source gives as approximate:
 * "stood until about 1966", never "until 1966" of a circa end. A span that
 * already reads "about" its year is not said twice.
 */
export function bareWords(date: SentenceDate): string {
  return date.circa && !readsAbout(date) ? `about ${dateWords(date)}` : dateWords(date);
}
