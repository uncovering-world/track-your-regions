/**
 * When a work was at a place, as a works run reads it off Wikidata's dated
 * location (`P276`) and collection (`P195`) statements (#2622, ADR-0217
 * decision 4): the source's view of a link's periods, which
 * `linkPeriodWrites.ts` writes and passes through the gate.
 *
 * Read off the real cases in the subset (2026-12-01). *The Concert* is located
 * in the Isabella Stewart Gardner Museum from 1892 by a statement that ended on
 * 18 March 1990, and since that day at an unknown value, preferred; its
 * collection names the Gardner from 1892 and an unknown owner from the same
 * day. *The Storm on the Sea of Galilee* names the Gardner as its collection
 * with no date, and an unknown owner, preferred, from 18 March 1990. So:
 *
 * 1. A statement that ended gives a period until its end time.
 * 2. A statement with no end, at a venue the work is not at today, ends where
 *    the next statement of the same property begins that names somewhere else
 *    or an unknown value: the Storm left the Gardner on 18 March 1990.
 * 3. A venue the work is at today gets one open period, from the earliest
 *    start any statement naming it gives, and none where no statement gives
 *    one. A work lent away in 1960 and back in 1961 is at home since its first
 *    start, so its home museum never lists it as gone.
 * 4. The periods of one venue that share a day are one: the location's and the
 *    collection's of the Concert are one period, 1892 to 18 March 1990.
 * 5. How it ended is the statement's end cause (`P1534`) where it is one of
 *    `CAUSE_ENDINGS`; otherwise lost where the next value is unknown, moved
 *    where it names another place, and not said where there is no next value.
 * 6. A departure with no date gives nothing: the link stays as placement left
 *    it, marked missing and hidden where no statement places the work there.
 *
 * Every date is read as precisely as it is stated (`dateOfStatement`, the rule
 * a place's periods and a work's made date are read by), and an end that may
 * fall after today is no end yet.
 */

import { SOURCE_ID_SHAPES } from '@tyr/shared/identifiers';
import { latestDayOnEarth, periodOf, type LinkEnding, type PlaceDate } from '@tyr/shared/lifetime';
import { linkPeriodsFault, type LinkPeriod } from '../../../db/linkPeriodsWriter.js';
import type { SourcedDate } from '../../../db/placePeriodsWriter.js';
import { dateOfStatement, type StatedDate } from '../statedDate.js';
import type { RawStatement, StatementTime } from './queries.js';

/**
 * Wikidata's end causes (`P1534`) a venue statement states, read as how the
 * work left, each item checked by its label in the subset on 2026-12-01. Any
 * other cause (an emperor, a treaty, a fire) says nothing of how the work
 * left, and the next statement decides (rule 5).
 */
const CAUSE_ENDINGS: Readonly<Record<string, LinkEnding>> = {
  Q2727213: 'stolen', // theft
  Q17781833: 'destroyed', // destruction
  Q181543: 'destroyed', // iconoclasm
  Q331483: 'destroyed', // demolition
  Q2918584: 'moved', // relocation
  Q27229605: 'moved', // moved
  Q194189: 'moved', // sale
  Q1151709: 'moved', // seizure
  Q1156800: 'moved', // restitution
  Q2146005: 'moved', // restitution of Nazi-looted art
  Q211557: 'moved', // bequest
  Q707482: 'moved', // gift
  Q14903979: 'moved', // change of ownership
  Q94796160: 'moved', // long-term loan
  Q4413401: 'moved', // state seizing of church property
};

/**
 * The earliest of the dates by their first day, or the latest by their last;
 * null for none. Where two bound alike (a year 1900 and 1 January 1900 begin
 * on one day), the more precise, then the one that reads first: one answer
 * whatever order a door gave the qualifiers in.
 */
function pick(dates: readonly PlaceDate[], which: 'first' | 'last'): PlaceDate | null {
  const width = (date: PlaceDate) => periodOf(date).last - periodOf(date).first;
  const sorted = [...dates].sort((a, b) => (which === 'first'
    ? periodOf(a).first - periodOf(b).first
    : periodOf(b).last - periodOf(a).last)
    || width(a) - width(b)
    || JSON.stringify(a).localeCompare(JSON.stringify(b)));
  return sorted[0] ?? null;
}

/**
 * When one statement held, from its start and end times as either door reads
 * them: the earliest start and the latest end a date can hold, whether it
 * carries an end at all (an end of unknown value among them), and its end
 * causes. One rule for the live service and the subset, so the two doors
 * answer alike (`queries.ts`, `subset/museum.ts`).
 */
export function statementTimeOf(
  statement: string, starts: readonly StatedDate[], ends: readonly StatedDate[], causes: readonly string[],
  now: Date = new Date(),
): StatementTime {
  const latestYear = latestDayOnEarth(now).year;
  const dates = (stated: readonly StatedDate[]) =>
    stated.map((one) => dateOfStatement(one, latestYear)).filter((date): date is PlaceDate => date !== null);
  return { statement, from: pick(dates(starts), 'first'), until: pick(dates(ends), 'last'), causes: [...new Set(causes)].sort() };
}

/** A date as the period holds it, with the statement it was read from where its id has a statement's shape. */
const sourced = (date: PlaceDate, property: string, statement: string): SourcedDate => ({
  ...date, property, statement: SOURCE_ID_SHAPES['wikidata-statement'].test(statement) ? statement : null,
});

/** A statement's venue as the run's venue (resolved and folded), or null: an unknown value, or nothing the run admits. */
export type VenueOf = (qid: string) => string | null;

/** The first day a date may be, with no date earliest. */
const firstDay = (date: PlaceDate | null): number => (date ? periodOf(date).first : Number.MIN_SAFE_INTEGER);

/**
 * The statement that follows `s`: of the same property, naming another venue
 * or an unknown value, beginning on or after `s` began, the earliest such.
 */
function successorOf(s: RawStatement, all: readonly RawStatement[], venueOf: VenueOf): RawStatement | null {
  const venue = s.venue === null ? null : venueOf(s.venue);
  const after = all.filter((other) => other !== s && other.property === s.property && other.held?.from
    && (other.venue === null || venueOf(other.venue) !== venue)
    && periodOf(other.held.from).first >= firstDay(s.held?.from ?? null));
  return after.sort((a, b) => firstDay(a.held?.from ?? null) - firstDay(b.held?.from ?? null))[0] ?? null;
}

/**
 * What holds the work on the day a statement's own end time names: of the
 * statements of its property naming somewhere else, the latest that began by
 * then and had not ended, else the first to begin after it. A loan that was
 * over before the end never says how it ended: a stay from 1900 to 2000, with
 * a loan of 1950 to 1960 in it, ended where an unknown value of 2000 began, lost.
 */
function successorAt(s: RawStatement, all: readonly RawStatement[], venueOf: VenueOf, end: PlaceDate): RawStatement | null {
  const venue = s.venue === null ? null : venueOf(s.venue);
  const { first, last } = periodOf(end);
  const others = all.filter((other) => other !== s && other.property === s.property && other.held?.from
    && (other.venue === null || venueOf(other.venue) !== venue));
  const start = (other: RawStatement) => firstDay(other.held?.from ?? null);
  const holding = others.filter((other) => start(other) <= last
    && !(other.ended && other.held?.until && periodOf(other.held.until).last < first));
  if (holding.length > 0) return holding.sort((a, b) => start(b) - start(a))[0];
  return others.filter((other) => start(other) > last).sort((a, b) => start(a) - start(b))[0] ?? null;
}

/** How the work left by the statement's end cause, or by what follows it (rule 5). */
function endingOf(s: RawStatement, next: RawStatement | null): LinkEnding | null {
  const cause = s.held?.causes.map((item) => CAUSE_ENDINGS[item]).find((ending) => ending !== undefined);
  if (cause) return cause;
  if (!next) return null;
  return next.venue === null ? 'lost' : 'moved';
}

/** A period a statement gave, and whether its end is the statement's own end time rather than the start of the one after it. */
interface Departure {
  period: LinkPeriod;
  ownEnd: boolean;
}

/** The period one statement gives at a venue the work is not at today, or null for none (rules 1, 2 and 6). */
function departureOf(s: RawStatement, all: readonly RawStatement[], venueOf: VenueOf, today: number): Departure | null {
  if (!s.held) return null;
  const next = successorOf(s, all, venueOf);
  const end = s.ended ? s.held.until : next?.held?.from ?? null;
  // An end not dated, or one that may still lie ahead, is no departure to show.
  if (!end || periodOf(end).last > today) return null;
  const from = s.held.from;
  if (from && periodOf(end).last < periodOf(from).first) return null;
  // The day it left is read from the statement's own end, or from the start of the one that follows it.
  const endStatement = s.ended || !next?.held ? s.held.statement : next.held.statement;
  return {
    period: {
      from: from && sourced(from, s.property, s.held.statement),
      ended: true,
      until: sourced(end, s.property, endStatement),
      ending: endingOf(s, s.ended && s.held.until ? successorAt(s, all, venueOf, s.held.until) : next),
    },
    ownEnd: s.ended === true,
  };
}

/** Whether `b`, starting no earlier than `a`, shares a day with it, or begins on a day not known. */
const meets = (a: LinkPeriod, b: LinkPeriod): boolean =>
  !a.ended || !a.until || !b.from || periodOf(b.from).first <= periodOf(a.until).last;

/** Of two dates, the one beginning first; where both begin on one day, the more precise, then `preferred`'s. */
function earlierStart(a: SourcedDate | null, b: SourcedDate | null, preferred: SourcedDate | null): SourcedDate | null {
  if (!a || !b) return null;
  const [left, right] = [periodOf(a), periodOf(b)];
  if (left.first !== right.first) return left.first < right.first ? a : b;
  if (left.last !== right.last) return left.last < right.last ? a : b;
  return preferred === b ? b : a;
}

/**
 * Of two periods that share a day, the one whose end stands for both: the
 * later end, and between two on one day the one a statement's own end time
 * dates, whether or not its start is known, so the Concert's reads "location
 * (P276), ended" and a theft's own end keeps its "stolen".
 */
function laterEnd(a: Departure, b: Departure): Departure {
  const [left, right] = [periodOf(a.period.until as PlaceDate).last, periodOf(b.period.until as PlaceDate).last];
  if (left !== right) return left > right ? a : b;
  return b.ownEnd && !a.ownEnd ? b : a;
}

/** One venue's periods, in time order, those sharing a day made one (rule 4). */
function merged(departures: readonly Departure[]): Departure[] {
  const sorted = [...departures].sort((a, b) => firstDay(a.period.from) - firstDay(b.period.from));
  const out: Departure[] = [];
  for (const one of sorted) {
    const last = out.at(-1);
    if (!last || !meets(last.period, one.period)) {
      out.push(one);
      continue;
    }
    const later = laterEnd(last, one);
    out[out.length - 1] = {
      period: { ...later.period, from: earlierStart(last.period.from, one.period.from, later.period.from) },
      ownEnd: later.ownEnd,
    };
  }
  return out;
}

/** The start of the stay a venue's standing statements give: the earliest any of them states, or null for none. */
function stayStart(statements: readonly RawStatement[], today: number): SourcedDate | null {
  const starts = statements.flatMap((s) => (!s.ended && s.held?.from && periodOf(s.held.from).first <= today
    ? [sourced(s.held.from, s.property, s.held.statement)]
    : []));
  return starts.sort((a, b) => periodOf(a).first - periodOf(b).first)[0] ?? null;
}

/**
 * A venue the work is at today (rule 3): one open period from the earliest
 * start its standing statements give, so a loan away and back leaves no gap
 * while the home statement stands. A stay its own ended statements close before
 * that start is kept before it, so a work back at the Louvre in 1913 after the
 * theft of 1911 holds both; one that meets the open period is part of it. With
 * no start stated, or with a stay before it whose start is not known, none: the
 * work is here at every date, as before anything was read.
 */
function hereAt(own: readonly RawStatement[], all: readonly RawStatement[], venueOf: VenueOf, today: number): LinkPeriod[] {
  const start = stayStart(own, today);
  if (!start) return [];
  const closed = merged(own.filter((s) => s.ended)
    .map((s) => departureOf(s, all, venueOf, today))
    .filter((one): one is Departure => one !== null));
  const opens = periodOf(start).first;
  const before = closed.filter(({ period }) => period.until && periodOf(period.until).last < opens).map(({ period }) => period);
  const meeting = closed.filter(({ period }) => !(period.until && periodOf(period.until).last < opens)).map(({ period }) => period);
  if (meeting.some((period) => !period.from)) return [];
  const from = meeting.reduce<SourcedDate>((earliest, period) => earlierStart(earliest, period.from, earliest) ?? earliest, start);
  return [...before, { from, ended: false, until: null, ending: null }];
}

/** Statements in one order whatever order a door answered in, so both doors give one view. */
const byStatement = (a: RawStatement, b: RawStatement): number =>
  a.property.localeCompare(b.property) || (a.held?.statement ?? '').localeCompare(b.held?.statement ?? '');

/**
 * One work's view of its time at each venue its statements name, by the run's
 * venue: an open period at a venue it is at today (`here`) where a start is
 * stated, none where none is, and its departures elsewhere. A venue it left on
 * no stated day is absent.
 */
export function linkViewsOf(
  statements: readonly RawStatement[], venueOf: VenueOf, here: ReadonlySet<string>, now: Date = new Date(),
): Map<string, LinkPeriod[]> {
  const day = latestDayOnEarth(now);
  const today = periodOf({ year: day.year, month: day.month, day: day.day, span: null, circa: false }).first;
  const ordered = [...statements].sort(byStatement);
  const byVenue = new Map<string, RawStatement[]>();
  for (const s of ordered) {
    const venue = s.venue === null ? null : venueOf(s.venue);
    if (venue !== null && s.held) byVenue.set(venue, [...byVenue.get(venue) ?? [], s]);
  }
  // A list the writer would refuse (two periods sharing a day, as a span's
  // stated year can make them) is read as nothing, so the run never fails on it.
  const sound = (periods: LinkPeriod[]): boolean => linkPeriodsFault(periods, day) === null;
  const views = new Map<string, LinkPeriod[]>();
  for (const venue of here) {
    const stay = hereAt(byVenue.get(venue) ?? [], ordered, venueOf, today);
    views.set(venue, sound(stay) ? stay : []);
  }
  for (const [venue, own] of byVenue) {
    if (here.has(venue)) continue;
    const departures = merged(own.map((s) => departureOf(s, ordered, venueOf, today)).filter((one): one is Departure => one !== null))
      .map(({ period }) => period);
    if (departures.length > 0 && sound(departures)) views.set(venue, departures);
  }
  return views;
}


/** What a run knows of each work's statements and where it placed it, to read every link's time by. */
export interface LinkTimeInputs {
  statements: ReadonlyMap<string, readonly RawStatement[]>;
  /** A statement's venue as the run's venue: resolved and folded, or null. */
  venueOf: VenueOf;
  /** Where the statements place each work today, before any kind's own test (`afterFolds`). */
  placedToday: Readonly<Record<string, string[]>>;
  /** Where the run writes each work: the venues it admits that hold it. */
  written: Readonly<Record<string, string[]>>;
  /** The venues the run writes works at: those it admits, and those its source holds a record of (#3236). */
  venues: ReadonlySet<string>;
}

/** The time read for each work at each venue, and the venues each work left on a stated day. */
export interface LinkTimes {
  /** The view of the work's link to a venue it is written at; an empty list where nothing is dated. */
  at(work: string, venue: string): LinkPeriod[];
  /** The venues the run writes works at that the work left on a stated day and is not placed at today, each with its view. */
  left(work: string): Map<string, LinkPeriod[]>;
}

/**
 * Every work's time at the run's venues. A venue the statements place the
 * work at today is read by rule 3 even where the kind's own test kept the work
 * off it, so a work the test refused is never shown as one that left.
 */
export function linkTimesOf(inputs: LinkTimeInputs, now: Date = new Date()): LinkTimes {
  const cache = new Map<string, Map<string, LinkPeriod[]>>();
  const views = (work: string) => {
    let one = cache.get(work);
    if (!one) {
      const here = new Set([...inputs.placedToday[work] ?? [], ...inputs.written[work] ?? []]);
      one = linkViewsOf(inputs.statements.get(work) ?? [], inputs.venueOf, here, now);
      cache.set(work, one);
    }
    return one;
  };
  return {
    at: (work, venue) => views(work).get(venue) ?? [],
    left: (work) => {
      const today = new Set(inputs.placedToday[work] ?? []);
      const written = new Set(inputs.written[work] ?? []);
      return new Map([...views(work)].filter(([venue, periods]) => inputs.venues.has(venue)
        && !today.has(venue) && !written.has(venue) && periods.length > 0));
    },
  };
}
