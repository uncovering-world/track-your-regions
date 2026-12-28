/**
 * A Wikidata time as a date of the catalogue (`PlaceDate`, `@tyr/shared/lifetime`):
 * the one rule a place's periods (`places/lifetime.ts`) and a work's made date
 * (`madeDateOf`) are read by, so the Rosetta Stone's 196 BC and
 * Notre-Dame's 1163 are read alike.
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
 * date (`P1319`) to the year or finer is read as that year, circa (#2724):
 * Cardiff Castle states the 1080s from 1081 and reads about 1081. A bound
 * outside the period the time states says nothing about it, and the time is
 * read as stated.
 *
 * A work alone reads both ends of the range its statement gives (`madeDateOf`,
 * ADR-0306): the Prado's copy of the Mona Lisa, stated to the 16th century from
 * 1507 to 1516, is dated 1507 to 1516.
 */

import { SOURCE_ID_SHAPES } from '@tyr/shared/identifiers';
import {
  comparePlaceDates, EARLIEST_MADE_YEAR, EARLIEST_PLACE_YEAR, isValidPlaceDate, julianToGregorian, latestDayOnEarth, madeDateFrom,
  type DateSpan, type MadeDate, type PlaceDate,
} from '@tyr/shared/lifetime';
import type { InceptionBounds, StatedTime } from './subset/standing.js';

/**
 * A time as a statement states it: its value with its precision, its calendar, whether it is circa, and
 * the dates it is bounded by, where it states them.
 */
export interface StatedDate extends Partial<InceptionBounds> {
  time: StatedTime;
  /** The time is a day of the Julian calendar, which the date turns into the Gregorian one. */
  julian: boolean;
  /** The statement says the date is approximate (`P1480` circa). */
  circa: boolean;
}

/** A statement's id in the shape the tables hold (`Q214944$899b…`), or null for one in any other. */
export function statementId(id: string): string | null {
  const upper = id.replace(/^q/, 'Q');
  return SOURCE_ID_SHAPES['wikidata-statement'].test(upper) ? upper : null;
}

/** Wikidata's precisions coarser than a year, as spans; ten millennia and coarser read as a millennium. */
const SPANS: Readonly<Record<number, DateSpan>> = { 8: 'decade', 7: 'century', 6: 'millennium' };
const precisionSpan = (precision: number): DateSpan | null => SPANS[Math.max(precision, 6)] ?? null;

/** The span a time reads as: its precision's, but none after AD 1000 where it is coarser than a century, an entry error. */
const spanOf = ({ year, precision }: StatedTime): DateSpan | null => (precision <= 6 && year > 1000 ? null : precisionSpan(precision));

/** The period a time states, whatever it reads as: what a bound of it must meet. */
const periodStated = ({ year, precision }: StatedTime): PlaceDate =>
  ({ year, month: null, day: null, span: precisionSpan(precision), circa: false });

/**
 * The year a time stated coarser than a year is bounded from (`P1319`), circa,
 * or null where no bound to the year or finer falls in the period it states.
 */
function boundedYear(stated: StatedDate): PlaceDate | null {
  const { time, earliest } = stated;
  if (time.precision >= 9 || !earliest || earliest.precision < 9) return null;
  const year: PlaceDate = { year: earliest.year, month: null, day: null, span: null, circa: true };
  return comparePlaceDates(periodStated(time), year) === 0 ? year : null;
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
    span: spanOf(stated.time),
    circa: stated.circa,
  };
  return isValidPlaceDate(date, latestYear, earliestYear) ? date : null;
}

/**
 * The range a statement dates a work to (ADR-0306): from its earliest date to
 * its latest (`P1319`, `P1326`), else from its start to its end (`P580`,
 * `P582`), or null where it gives neither pair, or one that is no range of
 * dates or lies wholly outside the time it qualifies. Each end is read to the
 * year at the finest, as a museum's label gives it: Veronese's *Wedding at
 * Cana*, 6 June 1562 to 6 October 1563, reads 1562 to 1563. Circa on the
 * statement is said of both ends. Ends of one year are one date, and the
 * statement's own time where that is as precise.
 */
function rangeOf(stated: StatedDate, latestYear: number): MadeDate | null {
  const endOf = (time: StatedTime): PlaceDate =>
    ({ year: time.year, month: null, day: null, span: spanOf(time), circa: stated.circa });
  const period = periodStated(stated.time);
  for (const [first, last] of [[stated.earliest, stated.latest], [stated.start, stated.end]]) {
    if (!first || !last) continue;
    const [from, until] = [endOf(first), endOf(last)];
    if (![from, until].every((end) => isValidPlaceDate(end, latestYear, EARLIEST_MADE_YEAR))) continue;
    const made = madeDateFrom(from, until);
    const meets = comparePlaceDates(period, from) >= 0 && comparePlaceDates(period, until) <= 0;
    if (made && meets) return made.until || stated.time.precision < 9 ? made : null;
  }
  return null;
}

/**
 * When a work was made (`treasures.made_*`, #2651): the first of its best-rank
 * inceptions (`P571`) a date can hold, as the range its statement gives
 * (`rangeOf`, #3354) or as precisely as it is stated. The *Last Supper* reads
 * 1494 to 1498, the Rosetta Stone 196 BC; a work stated to its century reads
 * the century, never a year it was not given, and one bounded from one side
 * alone reads by `dateOfStatement`. Two inceptions of one work are a
 * disagreement and never a range. A work may be older than any place (the
 * Clacton Spear, 400,000 BC): its floor is `EARLIEST_MADE_YEAR`. None, a work
 * nobody dates.
 */
export function madeDateOf(inceptions: readonly (StatedDate | null)[], now: Date = new Date()): MadeDate | null {
  return madeDatesOf(inceptions, now)[0] ?? null;
}

/** The date of each of a work's best-rank inceptions a date can hold, in their order, each read as `madeDateOf` reads the first. */
export function madeDatesOf(inceptions: readonly (StatedDate | null)[], now: Date = new Date()): MadeDate[] {
  const latestYear = latestDayOnEarth(now).year;
  return inceptions.flatMap(stated =>
    (stated && (rangeOf(stated, latestYear) ?? dateOfStatement(stated, latestYear, EARLIEST_MADE_YEAR))) ?? []);
}
