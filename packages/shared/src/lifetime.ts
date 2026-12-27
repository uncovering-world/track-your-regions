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
 * How long the words may be that name the part of a place a closure or a
 * season holds for (#3378, ADR-0321): "the inside of the pyramid". The schema
 * holds `place_periods.part` and `place_seasons.part` to it.
 */
export const PART_WORDS_MAX = 100;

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

/** Wikidata's date of official opening, as which a start read from one, or said to be one by a curator, is stored. */
export const OPENING_PROPERTY = 'P1619';

/**
 * The first year a start reads as an opening (#3355). Westminster Bridge opened
 * in 1750 and the Louvre in 1793, while an older place was built, though its
 * item states an opening: the tomb of Tughrul (1140), the Selimiye Mosque (1574).
 */
const FIRST_OPENING_YEAR = 1700;

/** Whether a place could have opened then: a day known to a year at least, as nobody opened Takht-e Soleyman in its century. */
export const couldOpen = ({ year, span }: { year: number; span: DateSpan | null }): boolean => span === null && year >= FIRST_OPENING_YEAR;

/** What says of a start whether it is an opening. */
type StatedStart = { property: string | null; year: number; span: DateSpan | null };

/**
 * Whether a start is an opening (#3355): stated as one, of a day a place could
 * open on (`couldOpen`). The Shard opened on 5 July 2012 and Galleria Borghese
 * in 1902. Any other start is when the place was made, whatever states it.
 */
export const isOpening = (from: StatedStart | null): boolean => from?.property === OPENING_PROPERTY && couldOpen(from);

/** A period as every answer gives it: beside its start's days, whether that is an opening, so that no reader compares a property. */
export const withOpening = <D extends StatedStart, P extends { from: D | null }>(period: P & { from: D | null }) =>
  ({ ...period, from: period.from && { ...period.from, opening: isOpening(period.from) } });

/** Whose start is worded: the place's own standing, its standing in one kind, or the institution it is. */
export type StartOf = 'place' | 'kind' | 'founding';

/** The first start and a later one, in a pair for each word. */
const START_WORDS = {
  built: ['Built', 'Rebuilt'],
  opened: ['Opened', 'Reopened'],
  founded: ['Founded', 'Founded'],
} as const;

/**
 * The one word for a start, on the card, in the curate dialog, on the review
 * card and in the history alike (#3355): "Opened" where it is an opening, and
 * else what the place is: a building was built, an institution founded, and a
 * kind always opens (a museum opened in Art Museums). `again` is a later
 * period's start: "Rebuilt", "Reopened".
 */
export function startWord(of: StartOf, from: { opening?: boolean } | null, again = false): string {
  const made = of === 'founding' ? 'founded' : 'built';
  return START_WORDS[of === 'kind' || from?.opening ? 'opened' : made][again ? 1 : 0];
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
 * The order a list of uses is held and shown in (#3133): the one whose start
 * is not known first, then by the year each start is stated under, then by
 * the first day it may be. It is the order `periodsFault` holds a list to
 * (`statedAfter`), so a sorted list is never refused for its order: a museum
 * since the century of 2000, which may have begun in 1901, still comes after
 * a use since 1950. A sort's comparator: `[...uses].sort(startOrder)`.
 */
export function startOrder(a: { from: PlaceDate | null }, b: { from: PlaceDate | null }): number {
  if (!a.from || !b.from) return (a.from ? 1 : 0) - (b.from ? 1 : 0);
  if (a.from.year !== b.from.year) return a.from.year < b.from.year ? -1 : 1;
  const left = periodOf(a.from).first;
  const right = periodOf(b.from).first;
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

/** A use as it is told from another (#3133): what it says, a type, and its days as stated; and of a start, whether it is an opening. */
interface UseShape {
  from: PlaceDate & { opening?: boolean } | null;
  ended: boolean;
  until: PlaceDate | null;
  what?: string | null;
  useClass?: string | null;
  ending?: string | null;
}

/**
 * A use's identity as one string: what it says (`what`: a type of the kind's
 * vocabulary, `@tyr/shared/placeTypes`), whether it ended, and its days as stated,
 * whichever class it was read from. What a curator's answer names each use
 * the place holds by, so a list that changed under the card is told from the
 * one the card showed (`samePeriod`).
 */
export function keyOfUse(use: UseShape): string {
  const day = (date: PlaceDate | null) => (date ? [date.year, date.month ?? '', date.day ?? '', date.span ?? '', date.circa ? 'c' : ''].join('.') : '');
  return [use.what ?? '', use.ended ? 'ended' : 'open', day(use.from), day(use.until)].join('|');
}

/**
 * Whether a use names what the place was used as (#3133): Hagia Sophia's
 * mosque, read from a class or given by a curator,
 * does; Göbekli Tepe's end of use does not. A use list where one does is
 * answered use by use.
 */
export function namesUse(use: { what?: string | null }): boolean {
  return (use.what ?? null) !== null;
}

/**
 * Whether two periods of one list are the same: the same days as stated, ended
 * or not, for a use the same type (`keyOfUse`), and for a standing the same way
 * it ended. Hagia Sophia's mosque from
 * 1453 until 1931 that the place holds and the one a source reads are one; one
 * from 1453 still open is another, and so is one from around 1453. How the
 * period a curator corrects is found from the one their form opened on
 * (#3353, ADR-0302).
 *
 * Whether a start is an opening is part of what a period says (#3355): readers
 * see it as a word, so an answer on "Founded 1902" is not one on "Opened 1902",
 * which another curator set meanwhile. It is compared where both say, so a
 * period that does not say is found by its days.
 */
export function samePeriod(a: UseShape, b: UseShape): boolean {
  const [opened, other] = [a.from?.opening, b.from?.opening];
  return keyOfUse(a) === keyOfUse(b) && (a.ending ?? null) === (b.ending ?? null)
    && (opened === undefined || other === undefined || opened === other);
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
 * closed, an event was held there, it stood at a site it has since left
 * (`sited`, a past position, #2893): the Arch of Neutrality stood in the
 * centre of Ashgabat from 1998 until 2010 and was set up again 7 km south;
 * or the institution it is was founded (`founded`, #3105). Last, the place's
 * conditions (`PLACE_CONDITIONS`): it stood in ruins (`ruined`, #3135,
 * ADR-0267), the Church of Our Lady in Dresden from 1945 until it was rebuilt
 * in 2005; and a place of worship was not in worship (`secular`, #3254,
 * ADR-0274), Hagia Sophia from 1935 until 2020.
 */
export const PERIOD_SAYS = ['stood', 'used', 'closed', 'held', 'sited', 'founded', 'ruined', 'secular'] as const;
export type PeriodSays = (typeof PERIOD_SAYS)[number];

/** The one thing a place is gone by: it has periods that say it stood, and none is open. */
export const PLACE_STOOD: PeriodSays = 'stood';

/**
 * What the place was used as, and when (ADR-0217 decision 2): a use that
 * bears on a kind the place is in, named by a type of the kind (`what`) and
 * the class it was read from, Hagia Sophia a mosque from 1453 until 1931
 * (#3133); or the end of a use no source names, Göbekli Tepe abandoned about
 * 7000 BC. A use moves no list. A span not in worship is no use but a
 * condition (`PLACE_SECULAR`, #3254).
 */
export const PLACE_USED: PeriodSays = 'used';

/**
 * A past position (#2893, ADR-0217 decision 11, ADR-0225 decision 19): the
 * place stood at a point it has since left, from one date until another. Its
 * coordinate today is where it stands now; a read as of a past date draws and
 * places it at a past position on the days that position covers. London Bridge
 * stood in London from 1831 until 1968.
 */
export const PLACE_SITED: PeriodSays = 'sited';

/**
 * The founding of the institution a place is (#3105): one open period from
 * the day the museum was founded, wherever it stood then. The Gemäldegalerie
 * was founded in 1830 in the Altes Museum and has stood at the Kulturforum
 * since 1998. A founding is no standing: the place's standing periods say
 * when it was there, and the founding bounds them from below, since a museum
 * was nowhere before it was founded.
 */
export const PLACE_FOUNDED: PeriodSays = 'founded';

/**
 * A ruin (#3135, ADR-0267): a condition of the place, from one date until
 * another, never an end of it. A ruin stands, so a place in ruins is on
 * today's lists, in every kind it is offered in, and a trip in a ruin's years
 * is a trip while the place stood: the Kaiser-Wilhelm-Gedächtniskirche in
 * Berlin is in ruins since 1943, and the Church of Our Lady in Dresden was in
 * ruins from 1945 until 2005. A ruin names no kind, starts and ends no role,
 * and lies within the time the place stood (`conditionsFault`).
 */
export const PLACE_RUINED = 'ruined' as const satisfies PeriodSays;

/**
 * A place of worship not in worship (#3254, ADR-0274): a condition of the
 * place, from one date until another, which starts and ends no role and
 * changes no type. Hagia Sophia is a mosque that was not in worship from 1935
 * until 2020; the Tykocin synagogue has not been in worship since 1941. It
 * names no kind, lies within the time the place stood, and, unlike a ruin,
 * closes no gap in it (`conditionsFault`).
 */
export const PLACE_SECULAR = 'secular' as const satisfies PeriodSays;

/**
 * Places of worship: the kind a place not in worship stays in, and the only
 * one a span not in worship is added on (#3254). The Dates row offers the
 * span on a place offered in it, and the endpoint refuses one on any other: a
 * museum that never held services is never "not in worship".
 */
export const PLACES_OF_WORSHIP_KIND_ID = 4;

/**
 * A place's conditions (ADR-0267, ADR-0274): periods that say how the place
 * stood, never whether it did. One rule holds each list (`conditionsFault`),
 * and one writer writes it (`writeConditions`).
 */
export const PLACE_CONDITIONS = [PLACE_RUINED, PLACE_SECULAR] as const;
export type PlaceCondition = (typeof PLACE_CONDITIONS)[number];

/** Whether a period says a condition of the place (`PLACE_CONDITIONS`). */
export const isCondition = (says: PeriodSays): says is PlaceCondition => (PLACE_CONDITIONS as readonly PeriodSays[]).includes(says);

/**
 * What a run reports of a place: the periods in which it stood, the end of a
 * use, and the founding of the institution it is. A closure is written on a
 * curator's word alone: a yes to what OpenStreetMap's `opening_hours` proposes
 * (#2649), or an entry of their own (#3378). An occurrence has no source yet (ADR-0217 decision 9).
 */
export const REPORTED_SAYS: readonly PeriodSays[] = ['stood', 'used', 'founded'];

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
 * - Standing periods do not overlap: each but the last has ended, and every two
 *   of the list hold apart (`comesBefore`), neighbours or not.
 * - Later and before are as the dates are stated (`statedAfter`): wholly
 *   after, or under a later year, whatever span either is known to. Uses and closures may overlap.
 * - A standing period may begin on a day still ahead, and is then open: a
 *   place opens on its opening day, and is offered from that day on (the
 *   schema's `stands_on_day`). It never ends ahead. A use lies wholly in the
 *   past or holds today; a closure and an occurrence may lie ahead (ADR-0217
 *   decision 2).
 * - Past positions are a set, in whatever order they are given
 *   (`positionsFault`).
 * - A founding is one period, open, from a known date (`PLACE_FOUNDED`).
 * - A condition's periods, a ruin's or a span not in worship, do not overlap
 *   either, and never lie ahead (`conditionsFault` adds that each lies within
 *   the time the place stood).
 */
export function periodsFault(says: PeriodSays, periods: readonly PlacePeriod[], today: CalendarDay): string | null {
  // Past positions are a set whose verdict no order decides; the order they are held in is `positionOrder`'s.
  if (says === PLACE_SITED) return positionsFault(periods, [], today);
  if (says === PLACE_FOUNDED && (periods.length > 1 || periods.some((period) => !period.from || period.ended))) {
    return 'a founding is one open period from a known date';
  }
  for (const [index, period] of periods.entries()) {
    const fault = periodFault(period, says, today)
      ?? followersFault(says, period, periods.slice(index + 1));
    if (fault) return fault;
  }
  return null;
}

/**
 * What is wrong with the periods that follow `period` in a list of `says`, or
 * null: the order of the next one, and an overlap with any of them where none
 * may be. All of them, as the schema asks: a period with no known date between
 * two others holds apart from both and says nothing of the two.
 */
function followersFault(says: PeriodSays, period: PlacePeriod, later: readonly PlacePeriod[]): string | null {
  const [next] = later;
  if (!next) return null;
  if (period.from && next.from && statedAfter(period.from, next.from)) return 'the periods are not in time order';
  if (says !== PLACE_STOOD && !isCondition(says)) return null;
  if (!period.ended) return 'a period that has not ended is followed by another';
  return later.every((other) => comesBefore(period, other)) ? null : 'two periods overlap';
}

/**
 * Whether two periods of one list hold apart, `earlier` first: it has ended,
 * and no date of the two is stated the other way round (`statedAfter`). A date
 * that is not known refuses nothing: *The Concert*, stolen on a day nobody
 * knows and back in 1995, is two periods. The one overlap rule: the schema's
 * `periods_hold_apart()` holds every table that keeps lists of periods to it.
 */
export function comesBefore(earlier: PlacePeriod, later: PlacePeriod): boolean {
  const after = (a: PlaceDate | null, b: PlaceDate | null): boolean => a !== null && b !== null && statedAfter(a, b);
  return earlier.ended && !after(earlier.from, later.from) && !after(earlier.until, later.from) && !after(earlier.from, later.until);
}

/**
 * Whether a period lies within one of the place's standing periods: it starts
 * no earlier than that period and ends no later, as the dates are stated
 * (`statedAfter`). An end that is not known, or a start, leaves its side open.
 */
function withinStanding(period: PlacePeriod, stood: PlacePeriod): boolean {
  if (stood.from && period.from && statedAfter(stood.from, period.from)) return false;
  // A position whose start is not known lies within a standing that has a start only where it ends inside it.
  if (stood.from && !period.from && period.until && statedAfter(stood.from, period.until)) return false;
  if (stood.ended && stood.until && period.until && statedAfter(period.until, stood.until)) return false;
  if (stood.ended && stood.until && period.from && statedAfter(period.from, stood.until)) return false;
  return true;
}

/**
 * What is wrong with one of a place's conditions (#3135, #3254, ADR-0267,
 * ADR-0274), its ruins or its spans not in worship, given its standing periods
 * that name no kind, or null. Every writer of a condition and the curator's
 * form ask this, so both sides refuse the same list:
 *
 * - the list is one `periodsFault` holds: in time order, none overlapping,
 *   none ending or beginning ahead;
 * - each lies within one of the place's standing periods, where it has any,
 *   and one that is still open within one that is open too: the Church of Our
 *   Lady could not be in ruins from 1945 while the place is held as gone from
 *   1945 until 2005. For a ruin, `bridgedStanding` closes that gap first; a
 *   span not in worship closes none.
 */
export function conditionsFault(
  says: PlaceCondition, periods: readonly PlacePeriod[], stood: readonly PlacePeriod[], today: CalendarDay,
): string | null {
  const fault = periodsFault(says, periods, today);
  if (fault || stood.length === 0) return fault;
  const within = (one: PlacePeriod) => stood.some((period) => withinStanding(one, period) && (one.ended || !period.ended));
  return periods.every(within) ? null : 'it lies outside the time the place stood';
}

/** The order a place's condition is held in: the period whose start is not known first, then by the first day each may have begun. */
export function conditionOrder(a: PlacePeriod, b: PlacePeriod): number {
  const first = (one: PlacePeriod) => (one.from ? periodOf(one.from).first : -Infinity);
  return Math.sign(first(a) - first(b)) || 0;
}

/** How long a gap in a place's standing may be, in years, before the years between are asked rather than filled (#3093). */
export const LONGEST_GAP_FILLED = 100;

/** The days of `LONGEST_GAP_FILLED` years, in the count `periodOf` orders days by: every month has 31. */
const LONGEST_GAP_DAYS = LONGEST_GAP_FILLED * 12 * 31;

/**
 * The days between the last day one period may have ended and the first day
 * the next may have begun. The count `periodOf` orders days by holds a year
 * zero that no calendar has, so a gap from a BC day to an AD one is a year
 * shorter than the difference: 31 December 50 BC to 1 January AD 51 is 99
 * years and a day.
 */
function gapDays(until: PlaceDate, from: PlaceDate): number {
  const last = periodOf(until).last;
  const first = periodOf(from).first;
  const yearZero = { first: dayIndex(0, 1, 1), last: dayIndex(0, 12, 31) };
  return first - last - (last < yearZero.first && first > yearZero.last ? yearZero.last - yearZero.first + 1 : 0);
}

/**
 * The gaps in a standing list that are certainly longer than
 * `LONGEST_GAP_FILLED` years, each by the end before it and the start after:
 * from the last day one period may have ended to the first day the next may
 * have begun. A gap with an end not known has no length, and one that ends in
 * the century of 1800 and reopens in 1960 may be as short as 60 years. The
 * Odeon of Herodes Atticus: 267 to 1953. A run asks such a gap rather than
 * filling it, the held card asks it as a gap, and a curator's *Yes, its ruin
 * stood* writes a ruin over it (#3135): one rule for all three.
 */
export function longGapsOf<D extends PlaceDate>(periods: readonly { from: D | null; until: D | null }[]): { until: D; from: D }[] {
  return periods.flatMap((period, index) => {
    const until = period.until;
    const from = periods[index + 1]?.from;
    return until && from && gapDays(until, from) > LONGEST_GAP_DAYS ? [{ until, from }] : [];
  });
}

/**
 * The place's standing periods with every gap a ruin spans closed (#3135): a
 * ruin stands, so where one begins no later than a standing period ends and
 * ends no earlier than the next begins, the two are one, from the first's
 * start to the later end (`endsLater`). The Church of Our Lady, held as standing from
 * 1726 until 1945 and again from 2005, in ruins from 1945 until 2005, stands
 * from 1726. A gap a ruin does not span stays, and so does one whose ends
 * are not dated or that a ruin with no start spans: an undated ruin says
 * nothing of the Cathedral of Christ the Saviour's years from 1931 to 2000.
 */
export function bridgedStanding<P extends PlacePeriod>(stood: readonly P[], ruins: readonly PlacePeriod[]): P[] {
  const spans = (until: PlaceDate, from: PlaceDate) => ruins.some((ruin) => ruin.from !== null && !statedAfter(ruin.from, until)
    && (!ruin.ended || (ruin.until !== null && !statedAfter(from, ruin.until))));
  return stood.reduce<P[]>((out, period) => {
    const last = out.at(-1);
    if (last?.ended && last.until && period.from && spans(last.until, period.from)) {
      out[out.length - 1] = endsLater(last, period) ? last : { ...period, from: last.from };
      return out;
    }
    return [...out, period];
  }, []);
}

/**
 * Whether the first of two periods ends later than the second, an open one
 * latest: the joined period then keeps the first's end, and how it ended. Held
 * in order, the second ends later, save at a seam where the first's end is the
 * less precise date: a standing until 1945 and another from March until June
 * 1945 still stood all 1945.
 */
function endsLater(first: PlacePeriod, second: PlacePeriod): boolean {
  const last = (period: PlacePeriod): number => {
    if (!period.ended) return Infinity;
    return period.until ? periodOf(period.until).last : -Infinity;
  };
  return last(first) > last(second);
}

/** Whether a date is one day, known to the day: 1 January 2010, never 2010 or January 2010. */
function oneDay(date: PlaceDate): number | null {
  const { first, last } = periodOf(date);
  return first === last ? first : null;
}

/**
 * Whether the place may have stood at `earlier`'s site before `later`'s, as
 * the dates are stated (`statedAfter`): `earlier` ends no later than `later`
 * starts, on the day of the move at the latest, which is in both, and starts
 * no later than it. Two sites from the same day never follow each other: the
 * first would be a site of that one day, the day it was left. A position whose
 * start is not known may have begun any time before its end, so none precedes it.
 */
function mayPrecede(earlier: PlacePeriod, later: PlacePeriod): boolean {
  if (!earlier.until || !later.from || statedAfter(earlier.until, later.from)) return false;
  if (!earlier.from) return true;
  const day = oneDay(earlier.from);
  return !statedAfter(earlier.from, later.from) && (day === null || day !== oneDay(later.from));
}

/**
 * What is wrong with a place's past positions (#2893), given its standing
 * periods that name no kind, or null. Every writer of a position and the
 * curator's forms ask this, so both sides refuse the same list, and the order
 * the positions come in never changes the answer:
 *
 * - each is a period the tables hold: it has ended, on a known date, and not
 *   in the future;
 * - no two overlap for certain: of every two, one may have come first
 *   (`mayPrecede`), whichever order a source states them in;
 * - each lies within one of the place's standing periods, where it has any:
 *   the Arch of Neutrality stood from 1998, so a position from 1990 is
 *   refused. A place that moved keeps one standing period: it was moved, not
 *   lost.
 */
export function positionsFault(
  positions: readonly PlacePeriod[], stood: readonly PlacePeriod[], today: CalendarDay,
): string | null {
  // In the order they are held in, so two positions at fault for different reasons name the same one.
  const held = [...positions].sort(positionOrder);
  for (const position of held) {
    const fault = periodFault(position, PLACE_SITED, today)
      ?? (!position.ended || !position.until ? 'a past position ends on a known date' : null);
    if (fault) return fault;
  }
  const overlapping = held.some((one, i) => held.slice(i + 1).some((other) => !mayPrecede(one, other) && !mayPrecede(other, one)));
  if (overlapping) return 'two periods overlap';
  if (stood.length === 0) return null;
  const outside = held.some((position) => !stood.some((period) => withinStanding(position, period)));
  return outside ? 'it lies outside the time the place stood' : null;
}

/** A position as a writer holds it: its period, and the site where it has one. */
type SitedPeriod = PlacePeriod & { at?: { lat: number; lon: number } | null };

/** The keys a position is held in order by, each a number, compared in turn. */
function positionKeys(position: SitedPeriod): number[] {
  const { from, until, at } = position;
  const days = (date: PlaceDate | null) => (date ? periodOf(date) : { first: Infinity, last: Infinity });
  return [
    from ? 1 : 0, days(until).first, days(until).last, days(from).first, days(from).last,
    until?.circa ? 1 : 0, from?.circa ? 1 : 0, at?.lat ?? Infinity, at?.lon ?? Infinity,
  ];
}

/**
 * The order a place's past positions are held in (#2893): the one whose start
 * is not known first, as nothing may precede it, then by the days each may
 * have ended on, then by the days it may have started on, and last by its
 * site. Every key is a number, so the order is total and the same whatever
 * order a source states them in: two positions are left as given only where
 * they are the same in every key, and either order then reads the same.
 */
export function positionOrder(a: SitedPeriod, b: SitedPeriod): number {
  const [left, right] = [positionKeys(a), positionKeys(b)];
  const at = left.findIndex((key, i) => key !== right[i]);
  return at === -1 ? 0 : Math.sign(left[at] - right[at]);
}

/** Whether two dates are the same date, every field compared. */
export function samePlaceDate(a: PlaceDate | null, b: PlaceDate | null): boolean {
  if (a === null || b === null) return a === b;
  return a.year === b.year && a.month === b.month && a.day === b.day && a.span === b.span && a.circa === b.circa;
}

/**
 * A place's standing beside the founding of the institution it is (#3105,
 * #3174), as the card's dates line and the curate dialog's Dates section
 * both read it: a first start that is the founding's says nothing more, one
 * later than the founding is when the museum came to this building
 * (`arrived`), and every one earlier is its building's own date and stays a
 * start, of when it was built: the Albertinum, a museum founded in 1887 in an
 * arsenal of 1563, did not open in 1563 (#3355). Two openings that may be the same day
 * are one: a museum that opened in 1902 does not open again on 5 May 1902.
 * The Gemäldegalerie, founded in 1830 and at the Kulturforum since 1998,
 * reads "Founded in 1830. In this building since 1998."; founded in 1830 and
 * standing from 1830, it reads "Founded in 1830." alone. `stood` is the
 * standing with that first start left out.
 */
export function besideFounding<D extends PlaceDate & { opening?: boolean }, P extends { from: D | null }>(
  founded: D | null | undefined, stood: readonly P[],
): { arrived: D | null; stood: readonly P[] } {
  const [first] = stood;
  const ofBuilding = (one: P): P => (founded && one.from && comparePlaceDates(one.from, founded) < 0 ? { ...one, from: { ...one.from, opening: false } } : one);
  const apart = { arrived: null, stood: stood.map(ofBuilding) };
  if (!founded || !first?.from) return apart;
  const order = comparePlaceDates(first.from, founded);
  const arrived = order > 0 ? first.from : null;
  const oneEvent = samePlaceDate(first.from, founded) || (first.from.opening && founded.opening && order === 0);
  if (!arrived && !oneEvent) return apart;
  return { arrived, stood: [{ ...first, from: null }, ...stood.slice(1)] };
}

/**
 * When a work was made (`treasures.made_*`, #3354, ADR-0306): one date, or the
 * range its source dates it to, with the last date beside the first. The
 * Last Supper is dated from 1494 to 1498. The range says neither how long the
 * making took nor how sure the date is, since a source writes both alike. A
 * work with no `until` holds one date.
 */
export interface MadeDate extends PlaceDate {
  until?: PlaceDate;
}

/**
 * The made date two dates of a work are: the range from `first` to `last`, one
 * date where the two are the same or no last one is given, and null where the
 * last is stated before the first (`statedAfter`), which no work holds.
 */
export function madeDateFrom(first: PlaceDate, last: PlaceDate | null): MadeDate | null {
  if (!last || samePlaceDate(first, last)) return { ...first };
  return statedAfter(first, last) ? null : { ...first, until: last };
}

/** A day a curator gives: a year, or its month, or its day. `kept` where it is the stored day, left as the form showed it. */
export type GivenDay = Pick<PlaceDate, 'year' | 'month' | 'day'> & { kept?: true };

/** A made date as a curator's form sends it: one day, or the first and the last. */
export interface GivenMade extends GivenDay {
  until?: GivenDay;
}

/**
 * What a curator's correction makes of the made date `held` (#3354): each day
 * as given, exact. An end the curator left as it was (`kept`) keeps its span
 * and its circa, as an end of a place's period does (ADR-0302 decision 4). The
 * same day typed again is the curator's word that it is exact: about 1494 to
 * about 1498, its first date typed as 1494, is 1494 to about 1498. Null where
 * the last date is before the first (`madeDateFrom`).
 */
export function correctedMade(held: MadeDate | null, given: GivenMade): MadeDate | null {
  const same = (day: GivenDay, was: PlaceDate | undefined): boolean =>
    day.year === was?.year && day.month === was.month && day.day === was.day;
  const endOf = (end: GivenDay, was: PlaceDate | undefined): PlaceDate => {
    const { year, month, day } = end;
    const kept = end.kept === true && same(end, was);
    return { year, month, day, span: kept ? was?.span ?? null : null, circa: kept && was?.circa === true };
  };
  return madeDateFrom(endOf(given, held ?? undefined), given.until ? endOf(given.until, held?.until) : null);
}

/** Whether two made dates are the same, the last date of each with the first. */
export function sameMadeDate(a: MadeDate | null, b: MadeDate | null): boolean {
  return samePlaceDate(a, b) && samePlaceDate(a?.until ?? null, b?.until ?? null);
}
