/**
 * A place's time (#2578, ADR-0217; #1719, ADR-0214 decision 2): the periods in
 * which it stood, was used, was closed or was held, each from one date until
 * another.
 *
 * What a period says matters, and only one thing takes a place off today's
 * catalogue: that it stood, in periods none of which is open. Göbekli Tepe
 * began about 10,000 BC and was abandoned about 7000 BC, and the site stands
 * and is visited: its abandonment ends a use. Bath Abbey's monastery was
 * dissolved in 1539, and the church stands. The Arch of Reunification in
 * Pyongyang was destroyed in January 2024: the place stood until then. The
 * Cathedral of Christ the Saviour in Moscow stood from 1883 until it was blown
 * up on 5 December 1931, and stands again since 2000: two periods and a gap.
 *
 * A date is a trip's approximate date (`@tyr/shared/approximateDates`, ADR-0202
 * decision 2: a month only within a year, a day only within a month the month
 * has), with two fields a history needs and a trip does not: a `span` where the source knows the year no closer than a
 * decade, a century or a millennium (Göbekli Tepe's start is known to the
 * millennium, Stonehenge's to the century), and `circa`. Two dates are ordered
 * by the days they may be (`comparePlaceDates`): one follows another only
 * where those days do not overlap. That is the one order of dates: a place's
 * own, and a trip's against a place's (#2008).
 *
 * The year is numbered as the subset gives it, from Wikidata's JSON: 250 BC is
 * -250, and there is no year zero. The query service numbers a BC year at a
 * year's precision or finer one higher (astronomically), and a reader of it
 * shifts it back before it is written here.
 *
 * A day is a day of the proleptic Gregorian calendar, the calendar
 * `isValidPlaceDate` counts in. Wikidata's JSON keeps a date to the day in the
 * calendar its source used, Julian for most dates before 1582 (and Russia's
 * before 1918); a reader turns such a date into the Gregorian one
 * (`julianToGregorian`) before it is written here, as the query service does,
 * so a stored date means one calendar and compares with a trip's (#2008). A
 * day the Julian calendar does not have comes back null, and the reader
 * writes nothing of that statement. A date known only to the month or coarser
 * is kept as it is given.
 *
 * The schema states what a period says, the spans and the endings too, as
 * CHECK lists on the tables that hold periods and the questions about them;
 * the backend holds each to this module by a type (`curationLogActions.test.ts`).
 */

/** How coarsely a year is known, where coarser than a year. */
export const DATE_SPANS = ['decade', 'century', 'millennium'] as const;
export type DateSpan = (typeof DATE_SPANS)[number];

/**
 * How a place stopped standing, where its source says, and `closed` for a
 * membership whose own standing ended while the place stands: the Rodin Gallery
 * in Seoul closed as a museum on 31 August 2016.
 */
export const PLACE_ENDINGS = ['destroyed', 'demolished', 'removed', 'collapsed', 'closed'] as const;

/**
 * How a place's listing ended (`record_listings.ending`). On a list kept
 * outside the catalogue: the list struck it off (`delisted`, Liverpool, 2021),
 * or it stopped giving the place under its own entry, which another took in
 * (`dropped`, Château de Chambord, inside the Loire Valley since 2000, #2838).
 * On any other kind every ended listing is `dropped`, the record's removal,
 * with no other entry behind it.
 */
export const LISTING_ENDINGS = ['delisted', 'dropped'] as const;
export type ListingEnding = (typeof LISTING_ENDINGS)[number];
export type PlaceEnding = (typeof PLACE_ENDINGS)[number];

/** The ending a membership's own standing period ends with: what ended is the museum, not the building. */
export const MEMBERSHIP_ENDING: PlaceEnding = 'closed';

/**
 * Each ending as a mark and a choice print it: "Destroyed in 1966", "Closed on
 * 3 March 2024". One word for one thing on every screen, the curator's choice
 * of how a place ended among them; an end the source does not tell has no word.
 */
export const ENDING_WORDS = {
  destroyed: 'Destroyed',
  demolished: 'Demolished',
  removed: 'Removed',
  collapsed: 'Collapsed',
  closed: 'Closed',
} as const satisfies Record<PlaceEnding, string>;

/**
 * How a work's time at a place ended (#2622, `experience_treasure_periods`):
 * it moved to another place (Guernica left New York for Madrid in 1981), it was
 * stolen, it was lost, where nobody can say where it went since (The Concert,
 * gone from the Isabella Stewart Gardner Museum on 18 March 1990), or it was
 * destroyed. An end the source does not tell has none.
 */
export const LINK_ENDINGS = ['moved', 'stolen', 'lost', 'destroyed'] as const;
export type LinkEnding = (typeof LINK_ENDINGS)[number];

/**
 * The field a link's periods are proposed, asked and answered under, as one of
 * a work's part fields on its museum's change row: the run files it, the review
 * card asks it, publishing writes it.
 */
export const LINK_PERIODS_FIELD = 'periods';

/**
 * Why a place is closed for a time (#2649, mock C6): a closed list, so that a
 * curator's answers can be counted. The Pergamon Museum is closed for
 * renovation. The schema keeps a closure's reason in `place_periods.what` and
 * holds it to this list.
 */
export const CLOSURE_REASONS = ['renovation', 'repair', 'safety', 'other'] as const;
export type ClosureReason = (typeof CLOSURE_REASONS)[number];

/** Each reason as the curator's pop-up list offers it. */
export const CLOSURE_REASON_WORDS = {
  renovation: 'Renovation',
  repair: 'Repair after damage',
  safety: 'Safety',
  other: 'Other',
} as const satisfies Record<ClosureReason, string>;

/**
 * Whether a season's months are a season: each a month of the year, and the
 * window from the first to the last (which may wrap over the new year) leaves
 * at least one month out. Verla opens from May to September; a window from
 * May to April is the whole year and no season.
 */
export function isSeason(fromMonth: number, untilMonth: number): boolean {
  const month = (m: number) => Number.isInteger(m) && m >= 1 && m <= 12;
  return month(fromMonth) && month(untilMonth) && (untilMonth - fromMonth + 12) % 12 !== 11;
}

/**
 * The earliest year a place may begin. The Cave of Altamira's paintings are
 * dated to about 35,000 BC; a work in a museum may be older, and its made date
 * is held to `EARLIEST_MADE_YEAR` instead.
 */
export const EARLIEST_PLACE_YEAR = -100_000;

/**
 * The earliest year a work may be made (`treasures.made_year`, #2651): the
 * Lomekwi stone tools, the oldest known made objects, are 3.3 million years
 * old. The Clacton Spear in the Natural History Museum is 400,000 BC.
 */
export const EARLIEST_MADE_YEAR = -3_300_000;

/** One date of a place's time: an end of a period. A date that is not known is no date, `null` where one is asked. */
export interface PlaceDate {
  /** Signed, 250 BC is -250, never 0. */
  year: number;
  month: number | null;
  day: number | null;
  /** Null where the date is as precise as the year, month and day set. */
  span: DateSpan | null;
  circa: boolean;
}

const isWhole = (value: number | null, low: number, high: number): boolean =>
  value === null || (Number.isInteger(value) && value >= low && value <= high);

/** A year with no year zero as the astronomers number it: 1 BC is 0, 2 BC is -1. */
const astronomicalOf = (year: number): number => (year < 0 ? year + 1 : year);

/**
 * The days of a month of the proleptic Gregorian calendar, in a year numbered
 * with no year zero. A BC year is a leap year one later than an AD one would
 * be: 1 BC is year 0 to the astronomers, and so a leap year, as 5 BC is.
 */
function daysIn(year: number, month: number): number {
  if (month !== 2) return [4, 6, 9, 11].includes(month) ? 30 : 31;
  const astronomical = astronomicalOf(year);
  const leap = (astronomical % 4 === 0 && astronomical % 100 !== 0) || astronomical % 400 === 0;
  return leap ? 29 : 28;
}

/** The days of a month of the Julian calendar, which leaps every fourth year, 1 BC and 5 BC among them. */
function julianDaysIn(year: number, month: number): number {
  if (month !== 2) return [4, 6, 9, 11].includes(month) ? 30 : 31;
  return astronomicalOf(year) % 4 === 0 ? 29 : 28;
}

/**
 * The Gregorian day a day of the Julian calendar is, through its Julian day
 * number: the Gregorian calendar's day for 29 February 1500 Julian is
 * 10 March 1500, and for 1 January AD 1 Julian 30 December 1 BC. Years are
 * numbered with no year zero, both ways.
 *
 * Null for a day the Julian calendar does not have (30 February, 31 April, a
 * thirteenth month, year zero), so a malformed date is refused here as
 * `isValidPlaceDate` refuses one of the Gregorian calendar, never written ten
 * days later as a day that exists. Null rather than an error: a reader skips
 * the statement and keeps reading the rest of the item.
 */
export function julianToGregorian(year: number, month: number, day: number): { year: number; month: number; day: number } | null {
  if (year === 0 || !Number.isInteger(year) || !isWhole(month, 1, 12) || !isWhole(day, 1, julianDaysIn(year, month))) return null;
  const shift = Math.floor((14 - month) / 12);
  const y = astronomicalOf(year) + 4800 - shift;
  const m = month + 12 * shift - 3;
  const julianDay = day + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - 32083;
  const a = julianDay + 32044;
  const b = Math.floor((4 * a + 3) / 146097);
  const c = a - Math.floor((146097 * b) / 4);
  const d = Math.floor((4 * c + 3) / 1461);
  const e = c - Math.floor((1461 * d) / 4);
  const n = Math.floor((5 * e + 2) / 153);
  const astronomical = 100 * b + d - 4800 + Math.floor(n / 10);
  return {
    year: astronomical <= 0 ? astronomical - 1 : astronomical,
    month: n + 3 - 12 * Math.floor(n / 10),
    day: e - Math.floor((153 * n + 2) / 5) + 1,
  };
}

/**
 * Whether a date is one the tables can hold: a year from `EARLIEST_PLACE_YEAR`
 * to `latestYear` and never 0, a month only within a year, a day only within a
 * month the month has, a span only on a year with no month.
 */
export function isValidPlaceDate(date: PlaceDate, latestYear: number, earliestYear: number = EARLIEST_PLACE_YEAR): boolean {
  const { year, month, day, span } = date;
  if (year === 0 || !isWhole(year, earliestYear, latestYear)) return false;
  if (!isWhole(month, 1, 12)) return false;
  if (day !== null && (month === null || !isWhole(day, 1, daysIn(year, month)))) return false;
  if (span !== null && (month !== null || !DATE_SPANS.includes(span))) return false;
  return true;
}

/** Days in order, a month counted as 31 of them: only the order matters. */
const dayIndex = (year: number, month: number, day: number): number => (year * 12 + (month - 1)) * 31 + (day - 1);

/** The years one span is wide. */
const SPAN_YEARS: Readonly<Record<DateSpan, number>> = { decade: 10, century: 100, millennium: 1000 };

/**
 * The first and the last day a date may be, as a count that orders days: a
 * day is itself, a month or a year all its days, and a span every year within
 * one span either side of its year, since a century is stated both by its
 * first year and by its last.
 */
export function periodOf(date: PlaceDate): { first: number; last: number } {
  const { year, month, day, span } = date;
  if (span !== null) {
    const width = SPAN_YEARS[span];
    return { first: dayIndex(year - width + 1, 1, 1), last: dayIndex(year + width - 1, 12, 31) };
  }
  if (month === null) return { first: dayIndex(year, 1, 1), last: dayIndex(year, 12, 31) };
  if (day === null) return { first: dayIndex(year, month, 1), last: dayIndex(year, month, 31) };
  const index = dayIndex(year, month, day);
  return { first: index, last: index };
}

/**
 * The one order of two dates (#1719, #2008): -1 where `a` is wholly before
 * `b`, 1 where wholly after, and 0 where the days they may be overlap and
 * either may be the other (1859 and 6 September 1859, the 1950s and 1955). A
 * place's dates are ordered by it, and a trip is compared with them by it.
 */
export function comparePlaceDates(a: PlaceDate, b: PlaceDate): -1 | 0 | 1 {
  const left = periodOf(a);
  const right = periodOf(b);
  if (left.last < right.first) return -1;
  if (left.first > right.last) return 1;
  return 0;
}

/**
 * Whether `a` is stated later than `b`: wholly after it, or under a later
 * year. A date known to a span is ordered against another only where their
 * days cannot meet, so "the century of 1900" and 18 February 1870 may be
 * either way round; a period from the first until the second would still
 * read "1900 → 1870", and no list holds one.
 */
export function statedAfter(a: PlaceDate, b: PlaceDate): boolean {
  return comparePlaceDates(a, b) > 0 || a.year > b.year;
}

/**
 * What a period of a place says was so (ADR-0217 decision 2), in the order a
 * card reads them: the place itself stood, it was used for something, it was
 * closed, or an event was held there.
 */
export const PERIOD_SAYS = ['stood', 'used', 'closed', 'held'] as const;
export type PeriodSays = (typeof PERIOD_SAYS)[number];

/** The one thing a place is gone by: it has periods that say it stood, and none is open. */
export const PLACE_STOOD: PeriodSays = 'stood';

/**
 * What a run reports of a place: the periods in which it stood, and the end of
 * a use. A closure is a curator's: OpenStreetMap's `opening_hours` proposes
 * it, and only a curator's yes writes it (#2649). An occurrence has no source
 * yet (ADR-0217 decision 9).
 */
export const REPORTED_SAYS: readonly PeriodSays[] = ['stood', 'used'];

/** What may lie ahead of today: a closure announced until 2027, next year's Holy Week. */
const MAY_LIE_AHEAD: readonly PeriodSays[] = ['closed', 'held'];

/**
 * How far ahead of this year such a period may be dated, and a standing period
 * may begin; a year mistyped with a digit too many is refused.
 */
export const FURTHEST_YEARS_AHEAD = 50;

/**
 * A period: something was so from one date until another (ADR-0217
 * decision 1). The Cathedral of Christ the Saviour in Moscow stood from 1883
 * until 5 December 1931, and stands again from 2000, in a period still open.
 */
export interface PlacePeriod {
  /** When it began; null where that is not known. */
  from: PlaceDate | null;
  /** Whether it has ended. An open period still holds. */
  ended: boolean;
  /** When it ended; null on an open period, and on one that ended at a date not known. */
  until: PlaceDate | null;
}

/** A day of the Gregorian calendar, as the day a period is checked on. */
export interface CalendarDay {
  year: number;
  month: number;
  day: number;
}

/**
 * The latest calendar day it is anywhere on Earth at `now` (UTC+14, Kiritimati):
 * a place blown up this morning in Auckland ended on a day London has not
 * reached, and its end is not in the future.
 */
export function latestDayOnEarth(now: Date): CalendarDay {
  const ahead = new Date(now.getTime() + 14 * 60 * 60 * 1000);
  return { year: ahead.getUTCFullYear(), month: ahead.getUTCMonth() + 1, day: ahead.getUTCDate() };
}

/**
 * The outer days a period may cover, in the count `periodOf` orders days by:
 * the first day its start may be and the last day its end may be, each null
 * where that end has no date. They are what is stored beside a period and
 * compared by a read as of a date (ADR-0217 decisions 1 and 6): a trip of 1980
 * falls after `untilLast` of the cathedral's first period and before
 * `fromFirst` of its second.
 */
export function outerDaysOf(period: PlacePeriod): { fromFirst: number | null; untilLast: number | null } {
  return {
    fromFirst: period.from ? periodOf(period.from).first : null,
    untilLast: period.until ? periodOf(period.until).last : null,
  };
}

/**
 * Whether a place with these standing periods stands on `today`: it holds
 * none, or one that is open and has begun. A place whose only standing period
 * opens on a day still ahead does not stand yet, as the schema's
 * `stands_on_day` reads it on the same day (`latestDayOnEarth`).
 */
export function standsBy(stood: readonly PlacePeriod[], today: CalendarDay): boolean {
  const now = dayIndex(today.year, today.month, today.day);
  return stood.length === 0 || stood.some((period) => !period.ended && (!period.from || periodOf(period.from).first <= now));
}

/**
 * What is wrong with a period that may not lie ahead, measured against today,
 * or null. A standing period alone may begin ahead, and is then open: the
 * place's opening day.
 */
function futureFault(period: PlacePeriod, opens: boolean, today: CalendarDay): string | null {
  const now = dayIndex(today.year, today.month, today.day);
  if (period.until && periodOf(period.until).first > now) return 'it lies in the future';
  if (!period.from || periodOf(period.from).first <= now) return null;
  if (!opens) return 'it lies in the future';
  return period.ended ? 'it begins on a day still ahead and has ended' : null;
}

/** What is wrong with one period saying `says`, or null. */
function periodFault(period: PlacePeriod, says: PeriodSays, today: CalendarDay): string | null {
  const ahead = MAY_LIE_AHEAD.includes(says);
  const opens = says === PLACE_STOOD;
  const latestYear = today.year + FURTHEST_YEARS_AHEAD;
  const { from, until } = period;
  if (from && !isValidPlaceDate(from, ahead || opens ? latestYear : today.year)) return 'its start is not a date';
  if (until && !period.ended) return 'it has an end date and has not ended';
  if (until && !isValidPlaceDate(until, ahead ? latestYear : today.year)) return 'its end is not a date';
  if (from && until && statedAfter(from, until)) return 'it ends before it starts';
  return ahead ? null : futureFault(period, opens, today);
}

/**
 * What is wrong with the periods of one place that say `says`, in the order
 * given, or null where they are a list the tables can hold. Every writer and
 * every reader of a source checks a list by this before it is written.
 *
 * - Each end is a date of the calendar (`isValidPlaceDate`), an end date is
 *   only on a period that has ended, and no period ends before it starts.
 * - The list is in time order: no period starts later than the one that
 *   follows it.
 * - Standing periods do not overlap: each but the last has ended, and the next
 *   does not start before that end.
 * - Later and before are as the dates are stated (`statedAfter`): wholly
 *   after, or under a later year, whatever span either is known to. Uses and closures may overlap.
 * - A standing period may begin on a day still ahead, and is then open: a
 *   place opens on its opening day, and is offered from that day on (the
 *   schema's `stands_on_day`). It never ends ahead. A use lies wholly in the
 *   past or holds today; a closure and an occurrence may lie ahead (ADR-0217
 *   decision 2).
 */
export function periodsFault(says: PeriodSays, periods: readonly PlacePeriod[], today: CalendarDay): string | null {
  for (const [index, period] of periods.entries()) {
    const fault = periodFault(period, says, today);
    if (fault) return fault;
    const next = periods[index + 1];
    if (!next) continue;
    if (period.from && next.from && statedAfter(period.from, next.from)) return 'the periods are not in time order';
    if (says !== PLACE_STOOD) continue;
    if (!period.ended) return 'a period that has not ended is followed by another';
    if (period.until && next.from && statedAfter(period.until, next.from)) return 'two periods overlap';
  }
  return null;
}

/** Whether two dates are the same date, every field compared. */
export function samePlaceDate(a: PlaceDate | null, b: PlaceDate | null): boolean {
  if (a === null || b === null) return a === b;
  return a.year === b.year && a.month === b.month && a.day === b.day && a.span === b.span && a.circa === b.circa;
}
