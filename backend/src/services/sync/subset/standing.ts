/**
 * What the subset's compact entities say of whether a place still stands, as
 * `fetchStandingFacts` (`places/gone.ts`) answers it on the live service: the
 * best-ranked end of existence (`P576`), state of use (`P5817`), state of
 * conservation (`P5816`), inceptions (`P571`) and significant events
 * (`P793`), the start time of each coordinate (`P625`) that still holds, and
 * each heritage designation (`P1435`) that still holds, with its start time,
 * and whether the item names who made it (`MAKER_PROPERTIES`); and every dated statement and dated event a place's lifetime is read from
 * (#1719, #2578, `places/lifetime.ts`), every coordinate with the times it
 * held (#2893, `places/pastPositions.ts`), and every dated class and use
 * whatever its rank (#3133, `places/uses.ts`).
 */

import type { PlaceEnding } from '@tyr/shared/lifetime';
import type { CompactStatement, CompactValue } from '../../dumps/wikidata/compactEntity.js';
import { entitiesOf } from './entities.js';
import { bestStatements, hasEnded, isNoValue, itemOf, itemsOf, standingStatements, yearOf } from './values.js';

/**
 * A time a statement gives, as precisely as Wikidata states it: `precision` is
 * Wikidata's (9 a year, 10 a month, 11 a day), and a part finer than it is 0.
 */
export interface StatedTime {
  year: number;
  month: number;
  day: number;
  precision: number;
}

/** What an item's own statements say of whether it still stands, at their best rank (`places/gone.ts`). */
export interface StandingFacts {
  /** An end of existence (`P576`) with a value. */
  ended: boolean;
  /** Its year, where the statement gives one. */
  endedYear: number | null;
  /** Its time, where the statement gives one, for comparing with the times below. */
  endedAt: StatedTime | null;
  /** What it is an instance of (`P31`), read for a class that says it went (`places/lifetime.ts`). */
  classes: readonly string[];
  /**
   * Of those, the ones that hold today: a best-rank class statement with no
   * end time (`P582`), as a location or a designation is read (#3255). The
   * Lala Mustafa Pasha Mosque is a *cathedral* until 1571 and a *mosque* since
   * 1571, and only the mosque holds.
   */
  standingClasses: readonly string[];
  /**
   * The classes the item dates (#3135): since when it has been one, by the
   * class statement's own start time, else its point in time. A ruin's start
   * is read from its ruin class's (`places/ruins.ts`): Coventry's old
   * cathedral is *ruins* since 1940.
   */
  classTimes: readonly ClassTime[];
  /** The state of use (`P5817`). */
  use: readonly string[];
  /** The state of conservation (`P5816`). */
  conservation: readonly string[];
  /** Whether a heritage designation (`P1435`) holds with no end time. */
  heritage: boolean;
  /** The start time (`P580`) of each designation that holds, or null where it states none. */
  designatedSince: readonly (StatedTime | null)[];
  /** The inceptions (`P571`) that give a time: a work set up again states a second one. */
  inceptions: readonly StatedTime[];
  /** The start time (`P580`) of each coordinate (`P625`) that holds: a work moved is placed since then. */
  placedSince: readonly StatedTime[];
  /** The significant events (`P793`). */
  events: readonly string[];
  /** Whether the item names who made it (`MAKER_PROPERTIES`), known or not, as `wdt:` reads it (#2855). */
  made: boolean;
  /** The best-rank statements a place's lifetime is read from, each with its time (#1719). */
  dated: readonly DatedStatement[];
  /** The dated significant events that say the place was destroyed, stands again (#2578), was given up unbuilt (#3173) or was dedicated (#3133). */
  datedEvents: readonly DatedEvent[];
  /**
   * Every coordinate (`P625`) the item states at a rank not deprecated, with
   * the times it held (#2893): the Arch of Neutrality's central Ashgabat site,
   * normal rank, until 2010, beside its preferred site today.
   */
  coordinates: readonly StatedCoordinate[];
  /**
   * Every dated class (`P31`) and use (`P366`) statement at a rank not
   * deprecated (#3133): what the place was used as, and when, read by
   * `places/uses.ts`. Hagia Sophia's museum from 1935 until 2020 is a
   * normal-rank statement beside its preferred mosque since 2020, so the
   * best rank alone would never see it.
   */
  datedUses: readonly DatedUse[];
}

/** The properties a named use is read from: what the item is an instance of, and what it is used as. */
export const USE_PROPERTIES = ['P31', 'P366'] as const;
export type UseProperty = (typeof USE_PROPERTIES)[number];

/**
 * One class or use statement that carries a start time (`P580`) or an end
 * time (`P582`), dated or of a value not known, at a rank not deprecated
 * (#3133).
 */
export interface DatedUse {
  property: UseProperty;
  /** The class it names: Hagia Sophia's *museum* (`Q33506`). */
  cls: string;
  /** The statement's id, as Wikidata's JSON gives it. */
  statement: string;
  /** Its start time, where it states exactly one. */
  from: QualifierTime | null;
  /** It carries an end time, dated or not. */
  ended: boolean;
  /** Its end time, where it states exactly one. */
  until: QualifierTime | null;
}

/** One best-rank class statement's time, with the statement it is read from. */
export interface ClassTime {
  cls: string;
  time: StatedTime;
  julian: boolean;
  /** The class statement's id (`Q47250692$…`), as Wikidata's JSON gives it. */
  statement: string;
  /**
   * The statement carries an end time (`P582`), dated or not: the item is no
   * longer one (#3133). The Old State House in Hartford was a *war memorial*
   * from 1921 to 1949.
   */
  ended: boolean;
}

/** The qualifiers a class statement is dated by, the first it carries read: its start time, then its point in time. */
export const CLASS_TIME_QUALIFIERS = ['P580', 'P585'] as const;
export type ClassTimeQualifier = (typeof CLASS_TIME_QUALIFIERS)[number];

/** A time a coordinate's qualifier states, and whether it is a day of the Julian calendar. */
export interface QualifierTime {
  time: StatedTime;
  julian: boolean;
}

/** One coordinate statement on Earth, with its start time (`P580`) and end time (`P582`). */
export interface StatedCoordinate {
  lat: number;
  lon: number;
  /** The statement's id (`Q2564552$…`), as Wikidata's JSON gives it. */
  statement: string;
  from: QualifierTime | null;
  /** It carries an end time, dated or not: no longer where the place stands. */
  ended: boolean;
  until: QualifierTime | null;
}

/**
 * The properties that name who made a thing: its architect (`P84`), its
 * creator (`P170`) and who designed it (`P287`). The Jefferson Memorial names
 * John Russell Pope, the United States Air Force Memorial James Ingo Freed;
 * the Coronado National Memorial, ground set aside, names nobody.
 */
export const MAKER_PROPERTIES = ['P84', 'P170', 'P287'] as const;

/** The properties a place's lifetime is read from: its starts, then its ends. */
export const LIFETIME_PROPERTIES = ['P571', 'P1619', 'P580', 'P576', 'P3999', 'P582'] as const;
export type LifetimeProperty = (typeof LIFETIME_PROPERTIES)[number];

/** Wikidata's item for the proleptic Julian calendar, the calendar model of most dates before 1582. */
export const JULIAN_CALENDAR = 'Q1985786';

/** Wikidata's item for *circa*, the value of the sourcing circumstances (`P1480`) of an approximate date. */
export const CIRCA = 'Q5727902';

/**
 * One best-rank statement of a lifetime property, with its time as the item
 * states it, in the item's own numbering of years.
 */
export interface DatedStatement {
  property: LifetimeProperty;
  time: StatedTime;
  /** The time is a day of the Julian calendar, which the place's date turns into the Gregorian one. */
  julian: boolean;
  /** The statement says the date is approximate (`P1480` circa). */
  circa: boolean;
  /** An inception's earliest date (`P1319`), which a time coarser than a year is read from (`StatedDate`). */
  earliest?: StatedTime | null;
  /** The statement's id (`Q214944$899b…`), as Wikidata's JSON gives it. */
  statement: string;
}

/**
 * The significant events (`P793`) that say a place was destroyed: what stood
 * is gone from that day. The Old Bridge in Mostar states a *destruction* on
 * 9 November 1993, the Kintai Bridge a *demolition* on 14 September 1950,
 * Ponte Pietra in Verona a *building implosion* on 24 April 1945. An event
 * that says what happened to a place and not what was left of it is not among
 * them: Berlin Cathedral's *bombardment* of 1944 left it standing, as
 * Kinkaku-ji's *conflagration* of 1950 did not, and the item's word cannot
 * tell the two apart.
 */
export const DESTROYED_EVENTS: Readonly<Record<string, string>> = {
  Q17781833: 'destruction',
  Q331483: 'demolition',
  Q1650581: 'building implosion',
};

/**
 * The significant events that say a place stands again. The Old Bridge
 * states an *architectural reconstruction* from 2001 to 23 July 2004, the
 * Kintai Bridge a *reconstruction* in 1953, the Vizcaya Bridge a *reopening*
 * on 19 June 1941 after its destruction in 1937. Each is also the word for
 * work on a building that never fell (Berlin Cathedral, the Neues Museum), so
 * one is read only after an end (`places/lifetime.ts`).
 */
export const REBUILT_EVENTS: Readonly<Record<string, string>> = {
  Q1370468: 'architectural reconstruction',
  Q2478058: 'reconstruction',
  Q52385658: 'rebuilding',
  Q11795864: 'rebuilding, a law term in Poland',
  Q16571590: 'reopening',
};

/**
 * The failures that end a place: the word the item states (the I-35W
 * Mississippi River bridge a *bridge failure* on 1 August 2007, the KATV tower
 * a *structural failure* on 11 January 2008), or the class of an event the item
 * names (the St. Francis Dam the *St. Francis Dam disaster*, a *dam failure*, on
 * 12 March 1928; the Francis Scott Key Bridge its *collapse*, a *bridge failure*,
 * on 26 March 2024).
 */
export const FAILURE_EVENTS: Readonly<Record<string, string>> = {
  Q1033074: 'dam failure',
  Q11620651: 'bridge failure',
  Q1309431: 'structural failure',
};

/**
 * The significant events that say the place's own project was given up
 * before it was built (#3173): India Tower in Mumbai states a *cancelled* of
 * 2011, after its start of construction in 2010, and only a foundation was
 * laid. They are the three such events the subset showed on 2026-12-20, each
 * with the word a curator reads (`neverBuiltReason`, `places/gone.ts`).
 * Neither a *cancellation* of an appointment, which an exhibition or a
 * competition states, nor an *abandonment* of a place that was in use is one.
 */
export const CANCELLED_EVENTS: Readonly<Record<string, string>> = {
  Q30108381: 'cancelled',
  Q28846358: 'project cancelled',
  Q21514702: 'abandoned project',
};

/**
 * How an event that ends a place says it ended (#2666): a destruction
 * *destroyed* it, a demolition or a building implosion *demolished* it, and a
 * failure *collapsed* it. Every event that ends a place is here, so the
 * events that end one are this map's words.
 */
export type EventEnding = Extract<PlaceEnding, 'destroyed' | 'demolished' | 'collapsed'>;
export const EVENT_ENDINGS: Readonly<Record<string, EventEnding>> = {
  Q17781833: 'destroyed',
  Q331483: 'demolished',
  Q1650581: 'demolished',
  ...Object.fromEntries(Object.keys(FAILURE_EVENTS).map((event) => [event, 'collapsed' as const])),
};

/**
 * The significant events that say a place was opened or dedicated as what it
 * is (#3133): the start of a memorial's membership in a building older than
 * it. The Washington Monument states a *dedication* on 21 February 1885, the
 * George Washington Carver National Monument an *inauguration* in 1953.
 * A consecration is not among them: in a church it most often dates the end
 * of works on a building that was in use before (St. Vitus Cathedral, 1929;
 * the Sagrada Família, 2010).
 */
export const DEDICATION_EVENTS: Readonly<Record<string, string>> = {
  Q1762010: 'dedication',
  Q1417098: 'inauguration',
  Q15051339: 'opening',
  Q3010369: 'opening ceremony',
  Q55651798: 'unveiling',
};

/** Whether an event item is one of the words a dated event is read as by itself. */
const isEventWord = (event: string): boolean =>
  Boolean(DESTROYED_EVENTS[event] ?? REBUILT_EVENTS[event] ?? FAILURE_EVENTS[event] ?? CANCELLED_EVENTS[event] ?? DEDICATION_EVENTS[event]);

/** The order an event item's classes are read in where it has two: a destruction before a failure. */
const EVENT_PREFERENCE: readonly string[] = [...Object.keys(DESTROYED_EVENTS), ...Object.keys(FAILURE_EVENTS)];

/**
 * The word a dated event is read as: the event itself where it is one of the
 * words (`DESTROYED_EVENTS`, `REBUILT_EVENTS`, `FAILURE_EVENTS`,
 * `CANCELLED_EVENTS`, `DEDICATION_EVENTS`), the destruction or failure its item is an instance of
 * (`classes`, the event item's own `P31`) where it names one event, or null
 * for any other event.
 */
export function eventWordOf(event: string, classes: readonly string[]): string | null {
  if (isEventWord(event)) return event;
  // An event item of two such classes reads the one first in `EVENT_PREFERENCE`, whatever order the
  // subset's P31 or the live service's rows give them, so both doors read it alike.
  const mapped = classes.filter((cls) => DESTROYED_EVENTS[cls] ?? FAILURE_EVENTS[cls]);
  return mapped.sort((a, b) => EVENT_PREFERENCE.indexOf(a) - EVENT_PREFERENCE.indexOf(b))[0] ?? null;
}

/** The qualifiers an event's date is read from: its point in time, its end time, its start time. */
export const EVENT_DATE_QUALIFIERS = ['P585', 'P582', 'P580'] as const;
export type EventDateQualifier = (typeof EVENT_DATE_QUALIFIERS)[number];

/** The qualifier that says an event happened to a part of the place (`P518` applies to part). */
export const APPLIES_TO_PART = 'P518';

/**
 * One date of a best-rank significant event (`P793`) read as one of
 * `DESTROYED_EVENTS`, `REBUILT_EVENTS`, `CANCELLED_EVENTS` and `DEDICATION_EVENTS`, or as a
 * failure (`FAILURE_EVENTS`, `eventWordOf`), as the item states it. An event that names a part
 * (`P518`) is none: Hirano Shrine's *destruction* of 4 September 2018 is its
 * worship hall's, and the shrine was there to visit.
 */
export interface DatedEvent {
  /** The word the event is read as (`eventWordOf`): the St. Francis Dam disaster is a *dam failure*. */
  event: string;
  qualifier: EventDateQualifier;
  time: StatedTime;
  julian: boolean;
  circa: boolean;
  /** The event's statement id. */
  statement: string;
}

/**
 * A time from its value as the dump or the live service spells it
 * (`+1976-09-10T00:00:00Z`, `-1400-00-00T00:00:00Z`) and its precision, which
 * is a year's where none is given. Null for anything else.
 */
export function statedTime(time: string | undefined, precision: number | undefined): StatedTime | null {
  const match = typeof time === 'string' ? /^([+-]?)(\d+)-(\d\d)-(\d\d)/.exec(time) : null;
  if (!match) return null;
  const year = Number(match[2]);
  return {
    year: match[1] === '-' ? -year : year,
    month: Number(match[3]),
    day: Number(match[4]),
    precision: typeof precision === 'number' && Number.isFinite(precision) ? precision : 9,
  };
}

/** A compact time value's stated time, or null for a value that is none (an unknown value). */
function timeOf(value: CompactValue): StatedTime | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { time, precision } = value as { time?: string; precision?: number };
  return statedTime(time, precision);
}

const timesOf = (values: readonly CompactValue[]): StatedTime[] =>
  values.map(timeOf).filter((time): time is StatedTime => time !== null);

/** The calendar model a compact time value names, Julian or not. */
function isJulian(value: CompactValue): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const model = (value as { calendarmodel?: unknown }).calendarmodel;
  return typeof model === 'string' && model.endsWith(`/${JULIAN_CALENDAR}`);
}

/**
 * The bound an inception is read from, of two dates its statement gives one
 * qualifier (`P1319`, `P1326`): one to the year or finer before a coarser one,
 * which says no year (`dateOfStatement`), then the `outer` of two, the earlier
 * of its first dates and the later of its last. The 1500s bounded from the
 * 1500s and from 1503 are read from 1503, whichever the source lists first.
 */
function boundOf(a: StatedTime | null, b: StatedTime | null, outer: 'earlier' | 'later'): StatedTime | null {
  if (!a || !b) return a ?? b;
  const aYear = a.precision >= 9;
  if (aYear !== b.precision >= 9) return aYear ? a : b;
  const further = outer === 'earlier' ? a.year - b.year : b.year - a.year;
  return further > 0 ? b : a;
}

/** The earlier of two first dates of one time (`P1319`, `boundOf`). */
export const earlierBound = (a: StatedTime | null, b: StatedTime | null): StatedTime | null => boundOf(a, b, 'earlier');

/** The dates an inception's statement bounds its time by, each null where it states none. */
export interface InceptionBounds {
  /** Its earliest date (`P1319`). */
  earliest: StatedTime | null;
  /** Its latest date (`P1326`). */
  latest: StatedTime | null;
  /** Its start time (`P580`). */
  start: StatedTime | null;
  /** Its end time (`P582`). */
  end: StatedTime | null;
}

/** The bounds two rows of one inception give, chosen across them (`boundOf`). */
export const boundsOfBoth = (a: InceptionBounds, b: InceptionBounds): InceptionBounds => ({
  earliest: earlierBound(a.earliest, b.earliest),
  latest: boundOf(a.latest, b.latest, 'later'),
  start: earlierBound(a.start, b.start),
  end: boundOf(a.end, b.end, 'later'),
});

/** The bound a statement's qualifier gives, chosen of all its values, or null where it states none. */
const boundIn = (statement: CompactStatement, property: 'P1319' | 'P1326' | 'P580' | 'P582', outer: 'earlier' | 'later'): StatedTime | null =>
  timesOf(statement.qualifiers?.[property] ?? []).reduce<StatedTime | null>((bound, time) => boundOf(bound, time, outer), null);

/** The earliest date a statement bounds its time by (`P1319`, `earlierBound`), or null where it states none. */
export const earliestOf = (statement: CompactStatement): StatedTime | null => boundIn(statement, 'P1319', 'earlier');

/** An inception's time as a date reads it (`StatedDate`, `../statedDate.ts`), or null where it gives none. */
export function statedDateOf(statement: CompactStatement): (Pick<DatedStatement, 'time' | 'julian' | 'circa'> & InceptionBounds) | null {
  const time = timeOf(statement.value);
  if (!time) return null;
  return {
    time, julian: isJulian(statement.value), circa: (statement.qualifiers?.P1480 ?? []).includes(CIRCA),
    earliest: earliestOf(statement), latest: boundIn(statement, 'P1326', 'later'),
    start: boundIn(statement, 'P580', 'earlier'), end: boundIn(statement, 'P582', 'later'),
  };
}

/**
 * The end properties whose unknown value is dated by its point in time (`P585`):
 * Donetsk International Airport's end of existence is *unknown value*, in 2014.
 */
export const END_DATED_BY_QUALIFIER = ['P576', 'P3999'] as const;

/** A compact value that is Wikidata's *unknown value*. */
const isSomeValue = (value: CompactValue): boolean =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && (value as { somevalue?: unknown }).somevalue === true;

/**
 * The time a statement gives, from its value or, for an end whose value is
 * unknown, from its point in time (`END_DATED_BY_QUALIFIER`).
 */
function statementTimeOf(property: LifetimeProperty, statement: CompactStatement): CompactValue | null {
  if (timeOf(statement.value)) return statement.value;
  if (!(END_DATED_BY_QUALIFIER as readonly string[]).includes(property) || !isSomeValue(statement.value)) return null;
  return (statement.qualifiers?.P585 ?? []).find((value) => timeOf(value) !== null) ?? null;
}

/** Every best-rank statement of the lifetime properties that gives a time. */
function datedStatementsOf(claims: Record<string, CompactStatement[]>): DatedStatement[] {
  return LIFETIME_PROPERTIES.flatMap((property) => bestStatements(claims[property]).flatMap((statement) => {
    const value = statementTimeOf(property, statement);
    const time = value && timeOf(value);
    if (!value || !time) return [];
    const circa = (statement.qualifiers?.P1480 ?? []).includes(CIRCA);
    const earliest = property === 'P571' ? earliestOf(statement) : null;
    return [{ property, time, julian: isJulian(value), circa, earliest, statement: statement.id }];
  }));
}

/** The events of an item's best-rank significant event statements that give a date and name no part. */
function datedEventStatements(claims: Record<string, CompactStatement[]>): CompactStatement[] {
  return bestStatements(claims.P793).filter((statement) => itemOf(statement.value) !== null
    && !(statement.qualifiers?.[APPLIES_TO_PART] ?? []).some((value) => !isNoValue(value))
    && EVENT_DATE_QUALIFIERS.some((qualifier) => (statement.qualifiers?.[qualifier] ?? []).length > 0));
}

/**
 * Every date of the best-rank events that say the place was destroyed, stands
 * again, was given up unbuilt or was dedicated, whole-place events only, each read as its word
 * (`eventWordOf`, with each event item's classes in `eventClasses`).
 */
function datedEventsOf(claims: Record<string, CompactStatement[]>, eventClasses: ReadonlyMap<string, readonly string[]>): DatedEvent[] {
  return datedEventStatements(claims).flatMap((statement) => {
    const item = itemOf(statement.value) as string;
    const event = eventWordOf(item, eventClasses.get(item) ?? []);
    if (!event) return [];
    const circa = (statement.qualifiers?.P1480 ?? []).includes(CIRCA);
    return EVENT_DATE_QUALIFIERS.flatMap((qualifier) => (statement.qualifiers?.[qualifier] ?? []).flatMap((value) => {
      const time = timeOf(value);
      return time ? [{ event, qualifier, time, julian: isJulian(value), circa, statement: statement.id }] : [];
    }));
  });
}

/** The globe Wikidata names for a coordinate on this planet. */
const EARTH = 'http://www.wikidata.org/entity/Q2';

/** A qualifier's first time with its calendar, or null where it states none. */
function qualifierTime(values: readonly CompactValue[] | undefined): QualifierTime | null {
  const value = (values ?? []).find((one) => timeOf(one) !== null);
  return value ? { time: timeOf(value) as StatedTime, julian: isJulian(value) } : null;
}

/**
 * A coordinate's start or end time, where the statement gives exactly one: a
 * statement that gives two ends is not read as ending on either, so the period
 * read does not hang on which of them comes first.
 */
function onlyTime(values: readonly CompactValue[] | undefined): QualifierTime | null {
  const times = (values ?? []).filter((one) => timeOf(one) !== null);
  return times.length === 1 ? qualifierTime(times) : null;
}

/** Every coordinate on Earth the item states at a rank not deprecated, with its times. */
function coordinatesOf(statements: CompactStatement[] | undefined): StatedCoordinate[] {
  return (statements ?? []).flatMap((statement) => {
    const value = statement.value as { latitude?: unknown; longitude?: unknown; globe?: unknown } | null;
    if (statement.rank === 'deprecated' || !value || typeof value !== 'object' || Array.isArray(value)) return [];
    const { latitude, longitude, globe } = value;
    if (typeof latitude !== 'number' || typeof longitude !== 'number' || (globe !== undefined && globe !== EARTH)) return [];
    return [{
      lat: latitude, lon: longitude, statement: statement.id,
      from: onlyTime(statement.qualifiers?.P580), ended: hasEnded(statement), until: onlyTime(statement.qualifiers?.P582),
    }];
  });
}

/**
 * Each class or use statement not deprecated that carries a start or an end
 * time, with the times it states (`onlyTime`, as a coordinate's).
 */
function datedUsesOf(claims: Record<string, CompactStatement[]>): DatedUse[] {
  return USE_PROPERTIES.flatMap((property) => (claims[property] ?? []).flatMap((statement) => {
    const cls = itemOf(statement.value);
    const qualifiers = statement.qualifiers ?? {};
    const dated = [...(qualifiers.P580 ?? []), ...(qualifiers.P582 ?? [])].some((value) => !isNoValue(value));
    if (statement.rank === 'deprecated' || !cls || !dated) return [];
    return [{
      property, cls, statement: statement.id,
      from: onlyTime(qualifiers.P580), ended: hasEnded(statement), until: onlyTime(qualifiers.P582),
    }];
  }));
}

/** Each best-rank class statement that dates itself, by the first of `CLASS_TIME_QUALIFIERS` it carries. */
function classTimesOf(statements: CompactStatement[] | undefined): ClassTime[] {
  return bestStatements(statements).flatMap((statement) => {
    const cls = itemOf(statement.value);
    const dated = CLASS_TIME_QUALIFIERS.map((qualifier) => qualifierTime(statement.qualifiers?.[qualifier])).find((time) => time !== null);
    return cls && dated ? [{ cls, ...dated, statement: statement.id, ended: hasEnded(statement) }] : [];
  });
}

/** What one item's statements say of whether it still stands, given the classes of the events it names. */
export function standingFactsOf(
  claims: Record<string, CompactStatement[]>,
  eventClasses: ReadonlyMap<string, readonly string[]> = new Map(),
): StandingFacts {
  const ends = bestStatements(claims.P576).filter((statement) => !isNoValue(statement.value));
  const designations = standingStatements(claims.P1435).filter((statement) => !isNoValue(statement.value));
  return {
    ended: ends.length > 0,
    endedYear: ends.map((statement) => yearOf(statement.value)).find((year) => year !== null) ?? null,
    endedAt: timesOf(ends.map((statement) => statement.value))[0] ?? null,
    classes: itemsOf(bestStatements(claims.P31)),
    standingClasses: itemsOf(standingStatements(claims.P31)),
    classTimes: classTimesOf(claims.P31),
    use: itemsOf(bestStatements(claims.P5817)),
    conservation: itemsOf(bestStatements(claims.P5816)),
    heritage: designations.length > 0,
    // Every start a designation states, as the live reader binds each as its own row; one with none stands undated.
    designatedSince: designations.flatMap((statement) => {
      const times = timesOf(statement.qualifiers?.P580 ?? []);
      return times.length > 0 ? times : [null];
    }),
    inceptions: timesOf(bestStatements(claims.P571).map((statement) => statement.value)),
    placedSince: standingStatements(claims.P625).flatMap((statement) => timesOf(statement.qualifiers?.P580 ?? [])),
    events: itemsOf(bestStatements(claims.P793)),
    made: MAKER_PROPERTIES.some((property) => bestStatements(claims[property]).some((statement) => !isNoValue(statement.value))),
    dated: datedStatementsOf(claims),
    datedEvents: datedEventsOf(claims, eventClasses),
    coordinates: coordinatesOf(claims.P625),
    datedUses: datedUsesOf(claims),
  };
}

/**
 * The standing facts of each kept item; an item the subset does not keep has
 * none. The dated events that are no word themselves are looked up for the
 * classes they are instances of (`eventWordOf`).
 */
export async function subsetStandingFacts(ids: string[]): Promise<Map<string, StandingFacts>> {
  const entities = await entitiesOf(ids);
  const named = [...new Set([...entities.values()].flatMap(({ entity }) => datedEventStatements(entity.claims)
    .map((statement) => itemOf(statement.value) as string)
    .filter((event) => !isEventWord(event))))];
  const eventClasses = new Map([...await entitiesOf(named)].map(([id, { entity }]) => [id, itemsOf(bestStatements(entity.claims.P31))]));
  const out = new Map<string, StandingFacts>();
  for (const [id, { entity }] of entities) out.set(id, standingFactsOf(entity.claims, eventClasses));
  return out;
}
