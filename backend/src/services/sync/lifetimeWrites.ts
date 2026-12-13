/**
 * What a run writes of a place's periods (#2578, #2649, ADR-0217 decision 3):
 * its source's view on its record, always, and the place's own periods through
 * the gate. The gate decides a list whole per thing it says, the periods in
 * which the place stood as one field and the end of a use as another, and the
 * membership's own standing, where the kind reads one, as a third.
 *
 * - **A fill passes the gate** (the maintainer, 2026-11-15), as an item, a
 *   subtitle and a credit do (ADR-0129, ADR-0133, ADR-0151): a view that
 *   leaves every date the place holds as it is, and the place standing or
 *   not as it was, is written and filed as passed (`first-date`). The
 *   Cathedral of Christ the Saviour held as "1883 → open" and reported as
 *   "1883 → 1931, 2000 → open" is one.
 * - **The end of the last standing period is never a fill**, the place's or
 *   a membership's, since it takes the place off today's lists: on a place
 *   readers see it is asked whatever the source, gated or not, and on a new
 *   place it is written with the arrival (Nelson's Pillar in Dublin, blown up
 *   in 1966, arrives with its end). Three of six museum end dates read on
 *   2026-11-17 dated the prison or the station the museum is in, the
 *   Hamburger Bahnhof's among them, so a trusted source asks it too.
 * - **Any other difference is asked** under a gated source where a reader
 *   sees the place: the run does not write it, and its record keeps the view
 *   it reports for the curator's answer. Under a trusted source, or on a
 *   place no reader sees yet, it is written as any other field is.
 * - **A gap longer than a century is never a fill either** (`opensLongGap`).
 *   An item that states a destruction and a rebuilding more than a hundred
 *   years apart cannot say what stood in between: the Odeon of Herodes
 *   Atticus in Athens, destroyed in 267 and rebuilt by 1953, was a ruin
 *   travellers visited for all of that time, where Bethlehem Chapel in
 *   Prague, pulled down in 1786 and rebuilt by 1952, was not there. So the
 *   list is asked on a place readers see under a gated source, and written
 *   with the arrival on a new one.
 * - **An end the kind's rule cannot settle is asked, never written**
 *   (`LifetimeView.asked`): a place of worship whose item ends its existence
 *   with nothing that says the building went or stands, St. Nicholas Church
 *   in Hamburg among them, keeps standing in what the run writes, and its record holds
 *   the end the item states, which is asked once on a place readers see.
 * - **Periods a curator set, or another source set, are the place's to
 *   keep**: the run records its own view and leaves them. Over a curator's
 *   list it asks nothing (`decidedByCurator`); over another source's it asks
 *   only an end of the place's standing on a place readers see. A curator's
 *   *it still stands* is such a list (the Barmaley Fountain's replica,
 *   standing since 2013), so no run takes it back or asks about it again.
 * - Periods the source no longer reports are taken off the place only where
 *   the source wrote them, by the same gate as any other difference.
 *
 * - **A past position is never written by a run** (#2893): the item's
 *   coordinate dated with an end time is the record's view, asked on a place
 *   readers see where the place holds no past position yet, and only a
 *   curator's yes writes it. A list a curator set is kept, as any other.
 *
 * A list the gate holds back is marked asked on the record (`setRecordAsked`),
 * which the held-period card reads; one it no longer holds back is unmarked.
 */

import type { PoolClient } from 'pg';
import {
  latestDayOnEarth, periodOf, PLACE_SITED, PLACE_STOOD, REPORTED_SAYS, samePlaceDate, standsBy,
  type CalendarDay, type PeriodSays,
} from '@tyr/shared/lifetime';
import type { LockedExperience } from '../../db/experienceWriter.js';
import { CURATOR_SOURCE_ID } from '../../db/membership.js';
import {
  heldPeriodsOf, setRecordAsked, strandedPosition, writePlacePeriods, writeRecordPeriods,
  type HeldPeriods, type RecordPeriods, type SourcedDate, type SourcedPeriod,
} from '../../db/placePeriodsWriter.js';
import type { ChangeSetResult, FieldChange } from './changeSet.js';

/** A run's reading of one place's time (`places/lifetime.ts`). */
export interface LifetimeView {
  /** The place's periods as the run may write them. */
  place: RecordPeriods;
  /**
   * The place's standing as its item states it, where the kind's rule cannot
   * settle whether that holds: an end, or an opening beside a sign that the
   * place is open. The record holds it as its view, and it is asked, never
   * written; `place.stood` is what the run writes meanwhile.
   */
  asked?: readonly SourcedPeriod[];
  /** The membership's own standing in the run's kind, where the kind reads one: a museum's closing. */
  membership?: readonly SourcedPeriod[];
  /** The sites the place stood at before, which the record holds and a curator is asked about (#2893). */
  positions?: readonly SourcedPeriod[];
}

/** What the gate needs to know of the run and the place. */
export interface LifetimeGate {
  sourceId: number;
  /** The source holds what it finds for a curator (`requires_curation`). */
  gated: boolean;
  /** A reader sees the place now, whatever the source (`PLACE_SEEN`, `experienceUpsert.ts`). */
  held: boolean;
}

/** The lifetime gate over a place the run creates: no reader sees it. */
export const newPlaceGate = (sourceId: number, gated: boolean): LifetimeGate => ({ sourceId, gated, held: false });

/** The lifetime gate over a stored place, as the upsert's read (`storedPlaceSql`) answers it; none for a place the run creates. */
export const storedPlaceGate = (sourceId: number, stored: Record<string, unknown> | null): LifetimeGate => ({
  sourceId,
  gated: Boolean(stored?.gated),
  held: Boolean(stored?.seen),
});

/** One list of a record's view: the place's, by what it says, or the membership's own standing. */
export interface ViewList {
  says: PeriodSays;
  ofMembership: boolean;
}

export interface LifetimeDecision {
  /** The place's lists the run writes, each whole; an empty one takes the place's off. */
  write: Partial<Record<PeriodSays, readonly SourcedPeriod[]>>;
  /** The membership's own standing the run writes, where it reads one. */
  writeMembership?: readonly SourcedPeriod[];
  /** What it filed: every list it writes, a fill marked as passed. */
  changes: FieldChange[];
  /** The record's lists it asks a curator about. */
  asked: ViewList[];
}

/** The field a membership's own standing is filed under. */
export const MEMBERSHIP_STOOD_FIELD = 'stood-in-kind';

/**
 * What the gate compares of a period, a place's or a work's at a place
 * (`museum/linkPeriodWrites.ts`, #2622): its dates, whether it ended, how,
 * and what it is called where it is named.
 */
export interface GatedPeriod {
  from: SourcedDate | null;
  ended: boolean;
  until: SourcedDate | null;
  ending: string | null;
  what?: string | null;
}

/** The same period: its dates, whether it ended, how, and what it is called. Where it was read from is not compared. */
const samePeriod = (a: GatedPeriod, b: GatedPeriod): boolean =>
  a.ended === b.ended && samePlaceDate(a.from, b.from) && samePlaceDate(a.until, b.until) && a.ending === b.ending
  && (a.what ?? null) === (b.what ?? null);

export const sameList = (a: readonly GatedPeriod[], b: readonly GatedPeriod[]): boolean =>
  a.length === b.length && a.every((period, index) => samePeriod(period, b[index]));

/**
 * Whether `next` only fills `held` in (ADR-0217 decision 3), a place's list or
 * a work's at a place (`museum/linkPeriodWrites.ts`): no period fewer,
 * every start the place holds still a start, every end still an end and told
 * the same way where the place says how, an end with no date among them, and
 * the place standing or not today as it was. A view that drops a held date, moves 1883 to 1881, closes the last
 * standing period or opens the place's only one on a day still ahead (a museum
 * with no period, reported as opening on 1 May 2027) is not one.
 */
export function fills(standing: boolean, held: readonly GatedPeriod[], next: readonly GatedPeriod[], today: CalendarDay): boolean {
  if (next.length < held.length) return false;
  if (standing && standsBy(held, today) !== standsBy(next, today)) return false;
  const toldTheSame = (period: GatedPeriod, other: GatedPeriod): boolean =>
    other.ended && (period.ending === null || period.ending === other.ending);
  return held.every((period) =>
    (period.from === null || next.some((other) => samePlaceDate(period.from, other.from)))
    && (!period.ended || next.some((other) =>
      toldTheSame(period, other) && (period.until === null || samePlaceDate(period.until, other.until)))));
}

/** How long a gap in a place's standing a run may fill in unasked, in years. */
export const LONGEST_GAP_FILLED = 100;

/** The days of `LONGEST_GAP_FILLED` years, in the count `periodOf` orders days by: every month has 31. */
const LONGEST_GAP_DAYS = LONGEST_GAP_FILLED * 12 * 31;

/**
 * Whether `next` opens a gap in the place's standing that is certainly longer
 * than `LONGEST_GAP_FILLED` years and that the place does not hold: from the
 * last day one period may have ended to the first day the next may have
 * begun. A gap with an end not known has no length.
 */
function opensLongGap(held: readonly SourcedPeriod[], next: readonly SourcedPeriod[]): boolean {
  const holds = (until: SourcedDate, from: SourcedDate) => held.some((period, index) =>
    samePlaceDate(period.until, until) && samePlaceDate(held[index + 1]?.from ?? null, from));
  return next.some((period, index) => {
    const until = period.until;
    const from = next[index + 1]?.from;
    if (!until || !from || holds(until, from)) return false;
    return periodOf(from).first - periodOf(until).last > LONGEST_GAP_DAYS;
  });
}

/** A list as the change set files it: the periods, or null for none. */
const filed = (periods: readonly SourcedPeriod[]): readonly SourcedPeriod[] | null => (periods.length > 0 ? periods : null);

type ListAction = 'keep' | 'fill' | 'write' | 'hold';

/** Whether a curator set the list or decided it: no run writes over that. */
const decidedByCurator = (held: HeldPeriods | undefined): boolean =>
  held !== undefined && (held.decidedBy !== null || held.sourceId === CURATOR_SOURCE_ID);

/**
 * What the gate does with one list: nothing, hold it back, or write the run's,
 * as a fill or as a change. `standing` says the list is a standing one, the
 * place's or a membership's.
 */
function listAction(
  standing: boolean, next: readonly SourcedPeriod[], held: HeldPeriods | undefined, gate: LifetimeGate, today: CalendarDay,
): ListAction {
  const stored = held?.periods ?? [];
  if (sameList(stored, next) || decidedByCurator(held)) return 'keep';
  const endsStanding = standing && standsBy(stored, today) && !standsBy(next, today);
  if (held && held.sourceId !== gate.sourceId) return endsStanding && gate.held ? 'hold' : 'keep';
  if (fills(standing, stored, next, today) && !(standing && opensLongGap(stored, next))) return 'fill';
  if (endsStanding && gate.held) return 'hold';
  return gate.gated && gate.held ? 'hold' : 'write';
}

/**
 * Whether a view the rule could not settle is asked: on a place readers see,
 * where the place's list is not a curator's and is not what the view says.
 */
function askedOf(asked: readonly SourcedPeriod[] | undefined, held: HeldPeriods | undefined, gate: LifetimeGate): boolean {
  if (!asked || !gate.held || decidedByCurator(held)) return false;
  return !sameList(held?.periods ?? [], asked);
}

/**
 * What the gate does with one of the place's own lists the run reads
 * (`listAction`), less a standing that would leave one of the place's
 * earlier sites outside it, which is the curator's to settle (#2893): held,
 * never written.
 */
function placeListAction(
  says: PeriodSays, next: readonly SourcedPeriod[], stored: Partial<Record<PeriodSays, HeldPeriods>>,
  gate: LifetimeGate, today: CalendarDay,
): ListAction {
  const action = listAction(says === PLACE_STOOD, next, stored[says], gate, today);
  if (says !== PLACE_STOOD || (action !== 'fill' && action !== 'write')) return action;
  return strandedPosition(stored[PLACE_SITED]?.periods ?? [], next, today) ? 'hold' : action;
}

/**
 * The gate over one place: what of the run's view it writes and holds back,
 * with the place's standing read on `today`, the day the schema derives it on.
 * `stored` is what the place holds for every kind, `storedMembership` what its
 * membership in the run's kind holds. Pure but for that default.
 */
export function decideLifetime(
  stored: Partial<Record<PeriodSays, HeldPeriods>>,
  view: LifetimeView,
  gate: LifetimeGate,
  today: CalendarDay = latestDayOnEarth(new Date()),
  storedMembership: HeldPeriods | undefined = undefined,
): LifetimeDecision {
  const decision: LifetimeDecision = { write: {}, changes: [], asked: [] };
  const file = (field: string, held: HeldPeriods | undefined, next: readonly SourcedPeriod[], action: ListAction) => {
    decision.changes.push({
      field, old: filed(held?.periods ?? []), new: filed(next), significance: 'minor', curatedConflict: false, held: false,
      ...(action === 'fill' ? { passedTheGate: 'first-date' as const } : {}),
    });
  };
  for (const says of REPORTED_SAYS) {
    const next = view.place[says] ?? [];
    const held = stored[says];
    const action = placeListAction(says, next, stored, gate, today);
    const asked = action === 'hold' || (says === PLACE_STOOD && askedOf(view.asked, held, gate));
    if (asked) decision.asked.push({ says, ofMembership: false });
    if (action !== 'fill' && action !== 'write') continue;
    decision.write[says] = next;
    file(says, held, next, action);
  }
  // A past position is asked, never written: on a place readers see that holds none yet.
  if (gate.held && (view.positions?.length ?? 0) > 0 && stored[PLACE_SITED] === undefined) {
    decision.asked.push({ says: PLACE_SITED, ofMembership: false });
  }
  if (view.membership) {
    const action = listAction(true, view.membership, storedMembership, gate, today);
    if (action === 'hold') decision.asked.push({ says: PLACE_STOOD, ofMembership: true });
    if (action === 'fill' || action === 'write') {
      decision.writeMembership = view.membership;
      file(MEMBERSHIP_STOOD_FIELD, storedMembership, view.membership, action);
    }
  }
  return decision;
}

/** The end of a place that no longer stands, as its source dates it: the year, and the property it was read from. */
export interface DatedEnd {
  property: string;
  year: number;
}

/**
 * The dated end of a place the run reads as gone, or null (#2682, ADR-0228).
 * A place is read as gone where every period in which it stood has ended and
 * the kind's rule settled that (nothing `asked`). Its end is dated where the
 * last of those periods ends at a year read from a property: an end of
 * existence or an official closure (`P576`, `P3999`), a destruction event
 * (`P793`), or the end time of an item that states none of them (`P582`).
 * The I-35W Mississippi River bridge ends in 2007 by its `P576`; the Colossus
 * of Rhodes, typed destroyed with no date, has no dated end, nor does the
 * Teton Dam, out of service and ruinous.
 */
export function datedEndOf(view: LifetimeView | undefined): DatedEnd | null {
  // Periods are in time order and only the last may be open, which has no end: an end is the last's.
  const until = view?.asked ? null : view?.place.stood?.at(-1)?.until;
  return until?.property ? { property: until.property, year: until.year } : null;
}

/**
 * Whether the place holds the run's reading of its standing once the gate has
 * decided (`decideLifetime`): the run writes it, or the place holds it
 * already. Not where another source's or a curator's list stays, or where the
 * end is held back for a curator, which writes nothing.
 */
export function holdsTheView(
  stored: Partial<Record<PeriodSays, HeldPeriods>>, view: LifetimeView, decision: LifetimeDecision,
): boolean {
  return decision.write[PLACE_STOOD] !== undefined || sameList(stored[PLACE_STOOD]?.periods ?? [], view.place[PLACE_STOOD] ?? []);
}

/** The run's own record of the place: its id, and the kind its membership is in. */
export interface LifetimeRecord {
  id: number;
  kindId: number;
}

/**
 * Write the run's view of the place's periods on its record, and the place's
 * periods the gate lets through, under the place's lock, and mark the lists
 * it holds back as asked. Returns the decision, whose changes the caller
 * files on the run's change set.
 */
export async function writeLifetime(
  client: PoolClient,
  lock: LockedExperience,
  record: LifetimeRecord,
  view: LifetimeView,
  gate: LifetimeGate,
): Promise<LifetimeDecision> {
  const place = { ...view.place, [PLACE_SITED]: view.positions ?? [] };
  await writeRecordPeriods(client, lock, record.id, view.asked ? { ...place, stood: view.asked } : place);
  if (view.membership) await writeRecordPeriods(client, lock, record.id, { stood: view.membership }, true);
  const storedMembership = view.membership ? (await heldPeriodsOf(client, lock.id, record.kindId))[PLACE_STOOD] : undefined;
  const decision = decideLifetime(await heldPeriodsOf(client, lock.id), view, gate, undefined, storedMembership);
  const by = { sourceId: gate.sourceId, decidedBy: null };
  for (const says of REPORTED_SAYS) {
    const periods = decision.write[says];
    if (periods) await writePlacePeriods(client, lock, says, periods, by);
  }
  if (decision.writeMembership) await writePlacePeriods(client, lock, PLACE_STOOD, decision.writeMembership, by, record.kindId);
  const lists: ViewList[] = [
    ...[...REPORTED_SAYS, PLACE_SITED].map((says) => ({ says, ofMembership: false })),
    ...(view.membership ? [{ says: PLACE_STOOD, ofMembership: true }] : []),
  ];
  for (const list of lists) {
    const asked = decision.asked.some((one) => one.says === list.says && one.ofMembership === list.ofMembership);
    await setRecordAsked(client, lock, { recordId: record.id, ...list }, asked);
  }
  return decision;
}

/**
 * The run's change set with what it wrote of the place's periods: an object
 * whose only write is a period is updated, as for any other field. One whose
 * list the gate held back is held, as for a held field (#2865); the list
 * itself is asked on the held-period card, from its record, so it is not
 * filed among the held fields, whose card is another.
 */
export function withLifetimeChanges(changeSet: ChangeSetResult, decision: LifetimeDecision): ChangeSetResult {
  const asked = decision.asked.length > 0 ? { periodsAsked: (changeSet.periodsAsked ?? 0) + decision.asked.length } : {};
  if (decision.changes.length === 0) return { ...changeSet, ...asked };
  return {
    ...changeSet,
    ...asked,
    changedFields: [...changeSet.changedFields, ...decision.changes],
    changeType: changeSet.changeType === 'created' ? 'created' : 'updated',
    significance: changeSet.significance ?? 'minor',
  };
}
