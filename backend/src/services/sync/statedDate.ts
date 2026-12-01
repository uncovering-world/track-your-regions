/**
 * A Wikidata time as a date of the catalogue (`PlaceDate`, `@tyr/shared/lifetime`):
 * the one rule a place's periods (`places/lifetime.ts`) and a work's made date
 * (`madeDateOf`) are read by, so the Mona Lisa's 1503 and Notre-Dame's
 * 1163 are read alike.
 *
 * A time becomes a date as precisely as the item states it: a day, a month or a
 * year, or a span of a decade, a century or a millennium (a precision of ten
 * millennia and coarser reads as a millennium). A date after AD 1000 stated
 * coarser than a century is an entry error read as its year: the Tomb of the
 * Unknown Soldier in Paris states 11 November 1920 to the ten thousand years.
 * A Julian date to the day becomes the Gregorian day it is
 * (`julianToGregorian`), and a day the Julian calendar does not have is
 * read as no date, as is any date the shared rule refuses (`isValidPlaceDate`).
 */

import {
  EARLIEST_MADE_YEAR, EARLIEST_PLACE_YEAR, isValidPlaceDate, julianToGregorian, latestDayOnEarth, type DateSpan, type PlaceDate,
} from '@tyr/shared/lifetime';
import type { StatedTime } from './subset/standing.js';

/** A time as a statement states it: its value with its precision, its calendar and whether it is circa. */
export interface StatedDate {
  time: StatedTime;
  /** The time is a day of the Julian calendar, which the date turns into the Gregorian one. */
  julian: boolean;
  /** The statement says the date is approximate (`P1480` circa). */
  circa: boolean;
}

/** Wikidata's precisions coarser than a year, as spans; ten millennia and coarser read as a millennium. */
const SPANS: Readonly<Record<number, DateSpan>> = { 8: 'decade', 7: 'century', 6: 'millennium' };
const precisionSpan = (precision: number): DateSpan | null => SPANS[Math.max(precision, 6)] ?? null;

/** One stated time as a date from `earliestYear` to `latestYear`, or null for a time no date can hold. */
export function dateOfStatement(stated: StatedDate, latestYear: number, earliestYear = EARLIEST_PLACE_YEAR): PlaceDate | null {
  const { precision } = stated.time;
  let { year, month, day } = stated.time;
  if (precision >= 11 && stated.julian) {
    const gregorian = julianToGregorian(year, month, day);
    if (!gregorian) return null;
    ({ year, month, day } = gregorian);
  }
  const date: PlaceDate = {
    year,
    month: precision >= 10 && month > 0 ? month : null,
    day: precision >= 11 && month > 0 && day > 0 ? day : null,
    span: precision <= 6 && year > 1000 ? null : precisionSpan(precision),
    circa: stated.circa,
  };
  return isValidPlaceDate(date, latestYear, earliestYear) ? date : null;
}

/**
 * When a work was made (`treasures.made_*`, #2651): the first of its best-rank
 * inceptions (`P571`) a date can hold, as precisely as it is stated. The Mona
 * Lisa reads 1503; a work stated to its century reads the century, never a
 * year it was not given. A work may be older than any place (the Clacton
 * Spear, 400,000 BC): its floor is `EARLIEST_MADE_YEAR`. None, a work nobody
 * dates.
 */
export function madeDateOf(inceptions: readonly (StatedDate | null)[], now: Date = new Date()): PlaceDate | null {
  const latestYear = latestDayOnEarth(now).year;
  for (const stated of inceptions) {
    const date = stated && dateOfStatement(stated, latestYear, EARLIEST_MADE_YEAR);
    if (date) return date;
  }
  return null;
}
