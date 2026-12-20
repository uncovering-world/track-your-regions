/**
 * When a place's membership in a kind began, where it began after the place
 * itself (#3133, ADR-0273): a memorial in an older building begins at its
 * opening or its dedication, never at the building's beginning. The Valentin
 * submarine pens in Bremen were built from 1943 and have been a memorial
 * since 2015; the Buddenbrookhaus in Lübeck, built in 1758, a memorial since
 * 1993. A run reports it as its membership's own standing, which the gate asks
 * (`lifetimeWrites.ts`): the place stands from its own beginning, and the kind
 * offers it from the membership's.
 *
 * - **Its start** is the earliest of what the kind reads (`BeginsRead`): an
 *   official opening (`P1619`); where the kind reads them, a dated dedication,
 *   inauguration, opening, opening ceremony or unveiling (`DEDICATION_EVENTS`);
 *   and the start of a dated class of the kind's role that still holds (a
 *   *memorial* since 1993). The earliest, because a later opening is as often
 *   a reopening: the National September 11 Memorial opened on 12 September
 *   2011, and its museum on 21 May 2014.
 * - **It is read only where it says something**: a year or more after the
 *   place's beginning, so the Genbaku Dome, begun in April 1915 and opened as
 *   an exhibition hall in August 1915, reads none; after 1900, the first year
 *   a trip is recorded in (`FIRST_VISIT_YEAR`, ADR-0202); not
 *   ahead; and within the place's last standing period, which is still open.
 *   A place that reports no beginning (a designation's item, #2850) reads none.
 * - **It is not read where the place was plainly built as its role**
 *   (`BuiltAsRead`, ADR-0275): Mount Rushmore, begun in 1925 and dedicated in
 *   1941, was a memorial from its first day of works, and asking whether it
 *   became one in 1941 has one answer, *No, since it was built*.
 *
 * Writes nothing.
 */

import { comparePlaceDates, periodOf, standsBy, type CalendarDay, type PlaceDate } from '@tyr/shared/lifetime';
import { FIRST_VISIT_YEAR } from '@tyr/shared/visits';
import type { SourcedDate, SourcedPeriod } from '../../../db/placePeriodsWriter.js';
import { dateOfStatement, statementId } from '../statedDate.js';
import { DEDICATION_EVENTS, type DatedEvent, type StandingFacts } from '../subset/standing.js';

/** What a kind reads a membership's start from, beside an official opening. */
export interface BeginsRead {
  /** A dated dedication, inauguration, opening, opening ceremony or unveiling (`DEDICATION_EVENTS`). */
  dedications: boolean;
  /** The classes of the kind's role whose dated statement starts it: Monuments & memorials' *memorial* and the classes under it. */
  classes: ReadonlySet<string>;
  /** What says a place was built as the kind's role, where the kind reads it (Monuments & memorials); none reads every start. */
  builtAs?: BuiltAsRead | null;
}

/**
 * What says a place was plainly built as the kind's role (ADR-0275), so its
 * later start is the end of its works and no change of use: every condition
 * of `builtAsItsRole` holds.
 */
export interface BuiltAsRead {
  /** The classes of the role: under *monument*, *memorial*, *statue*, *sculpture* or *war memorial*. */
  role: ReadonlySet<string>;
  /** The classes of another use, none of the role's: under *building*, *fortification*, *aerodrome* or *organisation*, but a plain *building*. */
  otherUse: ReadonlySet<string>;
  /** The most years the start may come after the place's beginning: works that long build a monument, not a second life. */
  years: number;
}

/** The property a start read from a class is cited by: the class statement (`P31`) whose qualifier dates it. */
const CLASS_PROPERTY = 'P31';

/** The property an event is stated under. */
const EVENT_PROPERTY = 'P793';

/** The qualifier a dedication is dated by, each read only where the one before it is not stated: when it happened, then when it began. */
const DEDICATION_DATES: readonly DatedEvent['qualifier'][] = ['P585', 'P580', 'P582'];

/** The last day of the first year a visit is recorded in: a start must come after it. */
const LAST_YEAR_BEFORE: PlaceDate = { year: FIRST_VISIT_YEAR, month: null, day: null, span: null, circa: false };

/** Each official opening the item states, as a date. */
function openingsOf(facts: StandingFacts, today: CalendarDay): SourcedDate[] {
  return facts.dated.filter((statement) => statement.property === 'P1619').flatMap((statement) => {
    const at = dateOfStatement(statement, today.year);
    return at ? [{ ...at, property: statement.property, statement: statementId(statement.statement) }] : [];
  });
}

/** Each dated dedication the item states, by the first qualifier its statement carries (`DEDICATION_DATES`). */
function dedicationsOf(facts: StandingFacts, today: CalendarDay): SourcedDate[] {
  const events = facts.datedEvents.filter((event) => DEDICATION_EVENTS[event.event]);
  return events.flatMap((event) => {
    const carried = DEDICATION_DATES.find((qualifier) => events.some((other) => other.statement === event.statement && other.qualifier === qualifier));
    if (event.qualifier !== carried) return [];
    const at = dateOfStatement(event, today.year);
    return at ? [{ ...at, property: EVENT_PROPERTY, statement: statementId(event.statement) }] : [];
  });
}

/** The start of each dated class of the role that still holds. */
function classStartsOf(facts: StandingFacts, classes: ReadonlySet<string>, today: CalendarDay): SourcedDate[] {
  return facts.classTimes.filter((dated) => classes.has(dated.cls) && !dated.ended).flatMap((dated) => {
    const at = dateOfStatement({ time: dated.time, julian: dated.julian, circa: false }, today.year);
    return at ? [{ ...at, property: CLASS_PROPERTY, statement: statementId(dated.statement) }] : [];
  });
}

/**
 * Whether the place was plainly built as the kind's role (`BuiltAsRead`,
 * ADR-0275), given its beginning (`began`) and the start read (`start`):
 * - a class of the role it has held since it began: undated, or dated the
 *   year it began, by a start time or a point in time. One dated later says
 *   the place became one, the change of use ADR-0273 reads (a structure of
 *   1980, a *memorial* since 1995), and one dated earlier is the ground's,
 *   older than what stands on it. A class is undated only where no statement
 *   of it states a time: two start times (1995 and 2000) date it, though
 *   neither says it was one from the beginning;
 * - no use that ended by the start (the Buddenbrookhaus was a residential
 *   building until 1942);
 * - no class of another use (the Valentin pens are a bunker and a museum; the
 *   Auckland War Memorial Museum a museum), a plain *building* aside (Jam
 *   Gadang, a monument and a building);
 * - the start at most `years` after its beginning: Mount Rushmore's 1941 is
 *   16 years after 1925, the Big Roundabout of Palangka Raya's reopening of
 *   2024 is 74 years after 1950.
 * A class is read from the item's best-rank classes and its dated ones at any
 * rank not deprecated (`StandingFacts.datedUses`), and a best-rank class's
 * time also from `StandingFacts.classTimes`.
 */
function builtAsItsRole(facts: StandingFacts, built: BuiltAsRead, began: PlaceDate, start: PlaceDate): boolean {
  const datedClasses = facts.datedUses.filter((use) => use.property === CLASS_PROPERTY);
  const classes = new Set([...facts.classes, ...datedClasses.map((use) => use.cls)]);
  // A role class's statements by the start each states, as `classStartsOf` reads one: a start time, then a point in
  // time. Only a best-rank class no statement dates is undated; a statement whose start cannot be told (two start
  // times, 1995 and 2000) says nothing of its beginning.
  const roleTimes = [
    ...datedClasses.filter((use) => built.role.has(use.cls)).map((use) => ({ cls: use.cls, year: use.from?.time.year })),
    ...facts.classTimes.filter((dated) => built.role.has(dated.cls)).map((dated) => ({ cls: dated.cls, year: dated.time.year })),
  ];
  const undated = facts.classes.some((cls) => built.role.has(cls) && !roleTimes.some((dated) => dated.cls === cls));
  const heldSinceItBegan = undated || roleTimes.some((dated) => dated.year === began.year);
  const useEnded = facts.datedUses.some((use) => use.until !== null && use.until.time.year <= start.year);
  const otherUse = [...classes].some((cls) => built.otherUse.has(cls));
  return heldSinceItBegan && !useEnded && !otherUse && start.year - began.year <= built.years;
}

/** The earliest of `dates` by the one order of dates, the first of those the order cannot tell apart; null for none. */
const earliestOf = (dates: readonly SourcedDate[]): SourcedDate | null =>
  dates.reduce<SourcedDate | null>((first, date) => (first && comparePlaceDates(first, date) <= 0 ? first : date), null);

/**
 * The start of the place's membership in a kind that reads one (`begins`),
 * given the place's standing as the run reports it (`stood`), or null where
 * it says nothing the place's own beginning does not.
 */
export function membershipStartOf(
  facts: StandingFacts, stood: readonly SourcedPeriod[], begins: BeginsRead, today: CalendarDay,
): SourcedDate | null {
  const now = periodOf({ ...today, span: null, circa: false }).first;
  const start = earliestOf([
    ...openingsOf(facts, today),
    ...(begins.dedications ? dedicationsOf(facts, today) : []),
    ...classStartsOf(facts, begins.classes, today),
  ].filter((date) => periodOf(date).first <= now));
  const began = stood[0]?.from;
  const last = stood.at(-1);
  if (!start || !began || !last || last.ended || !standsBy(stood, today)) return null;
  // A year or more after the place began, and wholly after it: a start of the same year is the building's.
  if (comparePlaceDates(start, began) <= 0 || start.year <= began.year) return null;
  if (comparePlaceDates(start, LAST_YEAR_BEFORE) <= 0) return null;
  // Built as its role: the start is the end of its works, which the place's beginning already holds.
  if (begins.builtAs && builtAsItsRole(facts, begins.builtAs, began, start)) return null;
  // Within the last period the place stands in: a start in an earlier one, or in a gap, is no membership's today.
  return last.from === null || comparePlaceDates(start, last.from) >= 0 ? start : null;
}
