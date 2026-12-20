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
 *
 * A time stated coarser than a year that the statement bounds by an earliest
 * date (`P1319`) to the year or finer is read as that year, circa (#2724): the
 * Prado's copy of the Mona Lisa states the 16th century from 1507 to 1516 and
 * reads about 1507; the Coatlicue states 1487 to the millennium, from 1487 to
 * 1520, and reads about 1487. A bound outside the period the time states says nothing about it, and
 * the time is read as stated.
 */

import { SOURCE_ID_SHAPES } from '@tyr/shared/identifiers';
import {
  comparePlaceDates, EARLIEST_MADE_YEAR, EARLIEST_PLACE_YEAR, isValidPlaceDate, julianToGregorian, latestDayOnEarth,
  type DateSpan, type PlaceDate,
} from '@tyr/shared/lifetime';
import type { StatedTime } from './subset/standing.js';

/** A time as a statement states it: its value with its precision, its calendar and whether it is circa. */
export interface StatedDate {
  time: StatedTime;
  /** The time is a day of the Julian calendar, which the date turns into the Gregorian one. */
  julian: boolean;
  /** The statement says the date is approximate (`P1480` circa). */
  circa: boolean;
  /** The earliest date the statement bounds its time by (`P1319`), where it states one. */
  earliest?: StatedTime | null;
}

/** A statement's id in the shape the tables hold (`Q214944$899b…`), or null for one in any other. */
export function statementId(id: string): string | null {
  const upper = id.replace(/^q/, 'Q');
  return SOURCE_ID_SHAPES['wikidata-statement'].test(upper) ? upper : null;
}

/** Wikidata's precisions coarser than a year, as spans; ten millennia and coarser read as a millennium. */
const SPANS: Readonly<Record<number, DateSpan>> = { 8: 'decade', 7: 'century', 6: 'millennium' };
const precisionSpan = (precision: number): DateSpan | null => SPANS[Math.max(precision, 6)] ?? null;

/**
 * The year a time stated coarser than a year is bounded from (`P1319`), circa,
 * or null where no bound to the year or finer falls in the period it states.
 */
function boundedYear(stated: StatedDate): PlaceDate | null {
  const { time, earliest } = stated;
  if (time.precision >= 9 || !earliest || earliest.precision < 9) return null;
  const year: PlaceDate = { year: earliest.year, month: null, day: null, span: null, circa: true };
  const period: PlaceDate = { year: time.year, month: null, day: null, span: precisionSpan(time.precision), circa: false };
  return comparePlaceDates(period, year) === 0 ? year : null;
}

/** One stated time as a date from `earliestYear` to `latestYear`, or null for a time no date can hold. */
export function dateOfStatement(stated: StatedDate, latestYear: number, earliestYear = EARLIEST_PLACE_YEAR): PlaceDate | null {
  const bounded = boundedYear(stated);
  if (bounded && isValidPlaceDate(bounded, latestYear, earliestYear)) return bounded;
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
 * inceptions (`P571`) a date can hold, as precisely as it is stated. The
 * Rosetta Stone reads 196 BC; a work stated to its century reads the century,
 * never a year it was not given, unless its statement bounds it by an earliest
 * year (`dateOfStatement`, #2724). A work may be older than any place (the Clacton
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
