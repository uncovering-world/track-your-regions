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
 * - **A start the place's article moves passes too** (#3477, ADR-0362), by our
 *   own rule and filed as `article-date`: the Blue Mosque in Istanbul, 1609 by
 *   its item and finished in 1617 by its Wikipedia article. Only the start of
 *   the standing open today moves, or goes back where the article no longer
 *   says it (`articleMoves`, `articleYears/rule.ts`); with any other difference
 *   beside it the list is asked as any is. The kinds that follow the place
 *   follow it there (`withFollowersMoved`), and where the article could not be
 *   read the year an earlier run read stays (`withHeldArticleStart`).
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
 * - **A founding is gated as a use is** (#3105): the first a source reports
 *   passes as a fill, a curator's is kept, and any other difference is asked
 *   under a gated source on a place readers see, so the founding and the
 *   standing it bounds change together. It takes no place on or off a list,
 *   and words a card's dates line ("Founded in 1830"). A curator's is a date
 *   of theirs, or none where they took it off, which the place's claim keeps
 *   (`placeStandingsOf`, #3174), and a standing the run reads from the
 *   source's founding starts on the curator's (`withCuratorsFounding`).
 *
 * - **A membership that begins later than its place is never a fill either**
 *   (#3133): a memorial in an older building is a memorial from its opening
 *   or dedication, which its run reads as its membership's own start
 *   (`places/membershipStart.ts`). It takes the place off the kind's lists
 *   for the years before, so it is asked on a place readers see, whatever the
 *   source, and written with the arrival on a new one: the Valentin
 *   submarine pens, built from 1943, a memorial since 2015. The place stands
 *   from its own beginning (`fromTheBuilding`).
 *
 * - **A named use is never written by a run** (#3133, ADR-0217 decisions 2
 *   and 3): a use the run reads from a dated class, Hagia Sophia's mosque
 *   since 2020, is the record's view, asked on a place readers see
 *   whatever the source, where the place's uses are not a curator's
 *   (`namedUsesAsked`). The rest of the use list, the end of a use the run
 *   reads with no name, goes through the gate as before; only a curator's yes
 *   writes the named ones, and their list is the curator's from then on.
 *
 * - **A condition is gated as a ruin is** (#3135, #3254, `decideConditions`):
 *   the place's ruins and its spans not in worship, a fill passing and a
 *   curator's list kept. A span not in worship read from a use statement
 *   alone is asked, never set, on a place readers see (ADR-0274 decision 3):
 *   Hagia Sophia's museum from 1935 until 2020, a dated class, is set, and
 *   I Gesuiti's hospital since 1154, a use statement, is asked.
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
  comparePlaceDates, latestDayOnEarth, longGapsOf, periodsFault, PLACE_CONDITIONS, PLACE_FOUNDED, PLACE_SECULAR, PLACE_SITED, PLACE_STOOD, REPORTED_SAYS, conditionsFault,
  samePlaceDate, standsBy, type CalendarDay, type PeriodSays, type PlaceCondition,
} from '@tyr/shared/lifetime';
import { claimedSql } from '../../db/claims.js';
import type { LockedExperience } from '../../db/experienceWriter.js';
import { CURATOR_SOURCE_ID } from '../../db/membership.js';
import {
  heldPeriodsOf, membershipStandingsOf, recordListOf, setRecordAsked, standingFromFounding, strandedPeriod, writeConditions, writePlacePeriods,
  writeRecordPeriods, type HeldPeriods, type PeriodsBy, type RecordPeriods, type SourcedDate, type SourcedPeriod, type StrandedPeriod,
} from '../../db/placePeriodsWriter.js';
import { articleMoves, withHeldArticleStart } from './articleYears/rule.js';
import type { ChangeSetResult, FieldChange, GatePass } from './changeSet.js';
import { filedAs, nothingFiled, openVerdict, withFiled, writes, type GateQuestion, type ListAction } from './gate.js';
import {
  decidedByCurator, fromTheBuilding, offerTheSpot, ofTheBuilding, sameList, settleMemberships, theSpotOf, unionOfStandings, type GatedPeriod, type MembershipStanding,
} from './standingByRole.js';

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
  /** The membership's own standing in the run's kind, where the kind reads one: a museum's closing, a memorial's start (#3133). */
  membership?: readonly SourcedPeriod[];
  /** The sites the place stood at before, which the record holds and a curator is asked about (#2893). */
  positions?: readonly SourcedPeriod[];
  /**
   * A place of worship's spans not in worship as its item states them, where
   * one is read from a use statement alone (#3254, ADR-0274 decision 3): the
   * record holds them and they are asked, never written; `place.secular`
   * holds those a dated class states, which the run sets meanwhile.
   */
  secularAsked?: readonly SourcedPeriod[];
  /** The place is something built, and its item no designation's, so its article may say when it was finished (#3477). */
  built?: true;
  /**
   * The place's article could not be read or asked about (#3477), so nothing
   * is known of what it says now: a start an earlier run read from it stays
   * (`withHeldArticleStart`).
   */
  articleUnread?: true;
}

/** What the gate needs to know of the run and the place. */
export interface LifetimeGate {
  sourceId: number;
  /** The source holds what it finds for a curator (`requires_curation`). */
  gated: boolean;
  /** A reader sees the place now, whatever the source (`PLACE_SEEN`, `experienceUpsert.ts`). */
  held: boolean;
}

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
  /**
   * The standing of the run's membership once the gate decided, where it
   * decided one (#3093): the run's reading, or what the membership stood as.
   */
  role?: readonly SourcedPeriod[];
  /** What it filed: every list it writes, a fill marked as passed. */
  changes: FieldChange[];
  /** The record's lists it asks a curator about. */
  asked: ViewList[];
}

/** The field a membership's own standing is filed under. */
export const MEMBERSHIP_STOOD_FIELD = 'stood-in-kind';
/** The fields that say when a place stood, as itself or in a kind. */
const STANDING_FIELDS: readonly string[] = [PLACE_STOOD, MEMBERSHIP_STOOD_FIELD];

/**
 * The standings of the place's memberships in the other kinds that offer it
 * (#3093, `standingByRole.ts`): each one's own list, or the place's where it
 * holds none. None where the run's kind is the only one.
 */
export interface OtherRoles {
  others: readonly (readonly SourcedPeriod[])[];
  /** One of the others offers the spot, which the building's end does not end (`offerTheSpot`, ADR-0293 decision 8). */
  spot?: boolean;
  /** The lists a curator decided on the place's memberships, the run's own included: a long gap one holds was answered. */
  answered?: readonly (readonly SourcedPeriod[])[];
}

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

/** Whether `next` opens a gap in the place's standing longer than `LONGEST_GAP_FILLED` years (`longGapsOf`) that the place does not hold. */
function opensLongGap(held: readonly SourcedPeriod[], next: readonly SourcedPeriod[]): boolean {
  const holds = (until: SourcedDate, from: SourcedDate) => held.some((period, index) =>
    samePlaceDate(period.until, until) && samePlaceDate(held[index + 1]?.from ?? null, from));
  return longGapsOf(next).some(({ until, from }) => !holds(until, from));
}

/**
 * Whether a standing list holds a gap certainly longer than
 * `LONGEST_GAP_FILLED` years (#3093): never a fill, so a list that holds one
 * and that no curator answered is asked, once, on a place readers see.
 */
const longGapAsked = (periods: readonly SourcedPeriod[], gate: LifetimeGate, answered: readonly (readonly SourcedPeriod[])[]): boolean =>
  gate.gated && gate.held && opensLongGap([], periods) && answered.every((list) => opensLongGap(list, periods));

/** A list as the change set files it: the periods, or null for none. */
const filed = (periods: readonly SourcedPeriod[]): readonly SourcedPeriod[] | null => (periods.length > 0 ? periods : null);

/**
 * What the gate does with one list: nothing, hold it back, or write the run's,
 * as a fill or as a change. `standing` says the list is a standing one, the
 * place's or a membership's: whoever's it is, the run's reading of its own
 * kind is weighed against it (#3093). Another source's list of what the place
 * was used for is not the run's to write over, and is asked where it differs
 * on a place readers see. A standing list with a gap of over a century that
 * the run reads again is asked as well (`longGapAsked`), unless a curator
 * answered it on one of the place's memberships (`answered`): on a place two
 * kinds read with the same gap, a yes is the answering kind's list.
 */
function listAction(
  standing: boolean, next: readonly SourcedPeriod[], held: HeldPeriods | undefined, gate: LifetimeGate, today: CalendarDay,
  answered: readonly (readonly SourcedPeriod[])[] = [],
): ListAction {
  const stored = held?.periods ?? [];
  if (decidedByCurator(held)) return 'keep';
  if (sameList(stored, next)) return standing && longGapAsked(next, gate, answered) ? 'held' : 'keep';
  if (!standing && held && held.sourceId !== gate.sourceId) return gate.held ? 'held' : 'keep';
  return changeAction(standing, stored, next, gate, today);
}

/** The gate over a list no curator decided (`openVerdict`), held where the source is gated and a reader sees the place. */
const listVerdict = (gate: LifetimeGate, question: Pick<GateQuestion, 'pass' | 'asksAlways'>): ListAction =>
  openVerdict({ held: gate.gated && gate.held, ...question });

/** What a list the gate passes is filed as: a start its place's article moves (#3477, ADR-0362), else a first date. */
const passCode = (standing: boolean, stored: readonly SourcedPeriod[], next: readonly SourcedPeriod[]): GatePass =>
  (standing && articleMoves(stored, next) ? 'article-date' : 'first-date');

/**
 * What the gate does with a list the run reads otherwise than the place holds
 * it: a fill passes, and so does a start the place's article alone moves, by
 * our own rule (`articleMoves`); any other change is held on a place readers see.
 */
function changeAction(
  standing: boolean, stored: readonly SourcedPeriod[], next: readonly SourcedPeriod[], gate: LifetimeGate, today: CalendarDay,
): ListAction {
  const endsStanding = standing && standsBy(stored, today) && !standsBy(next, today);
  const gap = standing && opensLongGap(stored, next);
  const passes = !gap && ((standing && articleMoves(stored, next)) || fills(standing, stored, next, today));
  return listVerdict(gate, { pass: passes ? passCode(standing, stored, next) : null, asksAlways: endsStanding && gate.held });
}

/** Whether a period is a named use (#3133, `places/uses.ts`): a use the run read from a class, with its item. */
const isNamedUse = (period: SourcedPeriod): boolean => (period.useClass ?? null) !== null;

/**
 * Whether the named uses a run reads are asked (#3133, ADR-0217 decisions 2
 * and 3): on a place readers see, whatever the source, where the place's uses
 * are not a curator's. Hagia Sophia's mosques from 1453 until 1931 and since
 * 2020 are asked, and written only by the curator's answer;
 * once that answer is the place's list, no run asks again. On a place no
 * reader sees yet they wait on the record, and are asked once it is seen.
 */
const namedUsesAsked = (reported: readonly SourcedPeriod[], held: HeldPeriods | undefined, gate: LifetimeGate): boolean =>
  gate.held && reported.some(isNamedUse) && !decidedByCurator(held);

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
 * (`listAction`, which gates an institution's founding as it gates a use:
 * asked on a place readers see, #3105), less a standing that would leave one
 * of the place's earlier sites or ruins outside it, which is the curator's to
 * settle (#2893, #3135): held, never written.
 */
function placeListAction(
  says: PeriodSays, next: readonly SourcedPeriod[], stored: Partial<Record<PeriodSays, HeldPeriods>>,
  gate: LifetimeGate, today: CalendarDay, answered: readonly (readonly SourcedPeriod[])[],
): ListAction {
  const action = listAction(says === PLACE_STOOD, next, stored[says], gate, today, answered);
  if (says !== PLACE_STOOD || !writes(action)) return action;
  return strandedPeriod(stored, next, today) ? 'held' : action;
}

/**
 * The place's standing the run proposes (#3093): its own reading, where its
 * kind is the only one that offers the place, or the union of the
 * memberships' standings, since the place stands while any of them offers it.
 * Each membership takes part by one standing whichever kind's run is going:
 * the run's own by what its run reads it as (`ownStanding`), every other by
 * its own list, else the place's where its kind reads any dates, else none
 * (`placeStandingsOf`); one that ends *closed* takes no part, its own
 * included (`ofTheBuilding`), so no run reopens a building another kind reads
 * gone by its own reading of it, and one that begins later than the building
 * counts from the building's beginning (`fromTheBuilding`, #3133). A union the shared rule refuses leaves the
 * place's list as it is: a kind's list that ended in 1850 beside another's
 * that stands since 2000 never ends the place. Where no kind takes part, the place keeps its list
 * (`placeHolds`): the Rodin Gallery's World Heritage run, which finds no item
 * of it, beside a museum that closed, leaves its building's 1998 as it is. A
 * view emptied of its dates still proposes none where the place's list is its
 * own source's and the run's own standing is not a closing that took no part.
 * Where another kind offers the spot, the list this gives never ends (`placeStanding`).
 */
function buildingStanding(
  view: LifetimeView, storedMembership: HeldPeriods | undefined, roles: OtherRoles, today: CalendarDay,
  placeHolds: HeldPeriods | undefined, sourceId: number,
): readonly SourcedPeriod[] {
  const reading = view.place[PLACE_STOOD] ?? [];
  if (roles.others.length === 0) return reading;
  const own = fromTheBuilding(ofTheBuilding(ownStanding(view, storedMembership)), reading, today);
  const union = unionOfStandings([own, ...roles.others], today);
  // A union the shared rule refuses is no kind's reading of the place: it keeps its list, and the run's reading stays its kind's.
  if (union === null) return placeHolds?.periods ?? [];
  if (union.length > 0 || !placeHolds) return union;
  // No kind takes part: the place keeps its list, unless the run's own source emptied its view of the dates it wrote.
  return own.length === 0 && placeHolds.sourceId === sourceId ? union : placeHolds.periods;
}

/**
 * The standing the run proposes for the place: the building's (`buildingStanding`),
 * open again where another kind offers the spot (`theSpotOf`), so the end is
 * the run's own membership's.
 */
function placeStanding(...weighed: Parameters<typeof buildingStanding>): readonly SourcedPeriod[] {
  const stood = buildingStanding(...weighed);
  return weighed[2].spot ? theSpotOf(stood) : stood;
}

/**
 * The run's reading of its membership's own standing, where it reads one: on
 * a place other kinds offer, none where it dates nothing, so the membership
 * follows the place as a kind with no list of its own does. The Louvre's item
 * names no closing of the museum: its Art Museums membership stands as the
 * palace does, and is not asked as a membership that stands at no time.
 */
const membershipReading = (view: LifetimeView, shared: boolean): readonly SourcedPeriod[] | undefined =>
  (shared && view.membership?.length === 0 ? undefined : view.membership);

/**
 * The run's membership's standing as the union counts it: a curator's word on
 * it, which the run does not move (`decideRole` keeps it); else what the kind
 * reads it as (a museum's closing, else its reading of the place, as a
 * museum's reading that finds no closing is: `membershipReading`), and where
 * the run reads no dates, the list it holds of its own, else none: it follows
 * the others, as every other run counts it. So the World Heritage run's empty
 * view leaves a place another kind reads gone gone, whichever came first. A
 * standing that ends *closed* takes no part in the union (`ofTheBuilding`,
 * `placeStanding`): a museum's closing ends the museum, not the place.
 */
function ownStanding(view: LifetimeView, storedMembership: HeldPeriods | undefined): readonly SourcedPeriod[] {
  if (storedMembership && decidedByCurator(storedMembership)) return storedMembership.periods;
  const reading = membershipReading(view, true) ?? view.place[PLACE_STOOD] ?? [];
  return reading.length > 0 ? reading : storedMembership?.periods ?? [];
}

/**
 * The other memberships' standings where the place's article alone moves its
 * standing to the run's reading (`articleMoves`): each that stands as the place
 * does moves with it, since it follows the place, and the year is the
 * building's and no kind's. Otherwise the union would keep the Blue Mosque at
 * the 1609 its World Heritage membership follows, whichever run read 1617. A
 * standing a curator answered stays, and the place's with it.
 */
function withFollowersMoved(roles: OtherRoles, place: HeldPeriods | undefined, reading: readonly SourcedPeriod[]): OtherRoles {
  const stood = place?.periods ?? [];
  if (decidedByCurator(place) || !articleMoves(stood, reading) || roles.answered?.some((list) => sameList(list, stood))) return roles;
  return { ...roles, others: roles.others.map((other) => (sameList(other, stood) ? reading : other)) };
}

/**
 * The run's view with the standing its founding started moved to the
 * curator's founding (#3174, `standingFromFounding`), as the curator's edit
 * moved the place's: a run that reads the Gemäldegalerie's 1930 again, its
 * founding corrected to 1830, reads its standing from 1830 too, and keeps
 * both, unless the move would leave an earlier site or a ruin outside the
 * standing, as the edit leaves it then (`strandedPeriod`). The record still
 * holds what the source states. A membership's own
 * standing (a museum's closing) is the kind's, and is left as it reads.
 */
function withCuratorsFounding(
  view: LifetimeView, stored: Partial<Record<PeriodSays, HeldPeriods>>, today: CalendarDay,
): LifetimeView {
  const held = stored[PLACE_FOUNDED];
  const now = decidedByCurator(held) ? held!.periods[0]?.from ?? null : null;
  const was = view.place[PLACE_FOUNDED]?.[0]?.from ?? null;
  if (!now || !was) return view;
  // The curator's edit moves no standing that would leave an earlier site or a ruin outside it, and the run follows it alike.
  const follow = (list: readonly SourcedPeriod[]) => {
    const moved = standingFromFounding(list, was, now, today);
    return moved && !strandedPeriod(stored, moved, today) ? moved : list;
  };
  const stood = view.place[PLACE_STOOD];
  return {
    ...view,
    place: stood ? { ...view.place, [PLACE_STOOD]: follow(stood) } : view.place,
    ...(view.asked ? { asked: follow(view.asked) } : {}),
  };
}

/** Whether a condition's list holds one open: the place is in ruins, or not in worship, today. */
const inForce = (periods: readonly SourcedPeriod[]): boolean => periods.some((period) => !period.ended);

/** A condition as the run reports it on its record: every span not in worship where one is asked (`secularAsked`), else what it sets. */
const reportedCondition = (view: LifetimeView, says: PlaceCondition): readonly SourcedPeriod[] | undefined =>
  (says === PLACE_SECULAR ? view.secularAsked : undefined) ?? view.place[says];

/**
 * What the gate does with one of the place's conditions a run reads (#3135,
 * ADR-0267 decision 4; #3254, ADR-0274 decision 3), its ruins or its spans not
 * in worship. A condition ends nothing, so the first a source reads, or a date
 * it gives one, is a fill. A curator's list is kept, an empty one among them (a
 * ruin taken back, the place's claim on the condition): only a run that reads
 * it in force where the curator's list has none asks, once, and a no stays
 * (`setRecordAsked`). Another source's list is kept unless the run's only
 * fills it in, so two kinds that read one item alike never ask each other. The
 * run's own list it no longer reads is asked under a gated source on a place
 * readers see, as any other list is, and a list the place's standing cannot
 * hold (`conditionsFault`) is never written. `reported` is the list the
 * record holds, which a span read from a use statement alone makes longer
 * than the one the run may set (`next`).
 */
function conditionAction(
  says: PlaceCondition, next: readonly SourcedPeriod[], reported: readonly SourcedPeriod[],
  stored: Partial<Record<PeriodSays, HeldPeriods>>, standingWritten: readonly SourcedPeriod[] | undefined, gate: LifetimeGate, today: CalendarDay,
): ListAction {
  const held = stored[says];
  const periods = held?.periods ?? [];
  if (decidedByCurator(held)) return gate.held && inForce(reported) && !inForce(periods) ? 'held' : 'keep';
  if (sameList(periods, next) || conditionsFault(says, next, standingWritten ?? stored[PLACE_STOOD]?.periods ?? [], today)) return 'keep';
  const fill = fills(false, periods, next, today);
  if (!fill && held && held.sourceId !== gate.sourceId) return 'keep';
  return listVerdict(gate, { pass: fill ? 'first-date' : null });
}

/**
 * The run's conditions through the gate (`conditionAction`): written and
 * filed, asked, or kept; none where the run read none. A span not in worship
 * read from a use statement alone is asked besides, on a place readers see,
 * where the place's list is no curator's and not what the record reports:
 * I Gesuiti's hospital since 1154 waits for a curator's word, whatever the
 * source, and the spans a dated class states are set meanwhile.
 */
function decideConditions(
  decision: LifetimeDecision,
  file: (field: string, held: HeldPeriods | undefined, next: readonly SourcedPeriod[], action: ListAction) => void,
  view: LifetimeView, stored: Partial<Record<PeriodSays, HeldPeriods>>, gate: LifetimeGate, today: CalendarDay,
): void {
  for (const says of PLACE_CONDITIONS) {
    const next = view.place[says];
    const reported = reportedCondition(view, says);
    if (!next || !reported) continue;
    const held = stored[says];
    const action = conditionAction(says, next, reported, stored, decision.write[PLACE_STOOD], gate, today);
    const askedByUse = reported !== next && gate.held && !decidedByCurator(held) && !sameList(held?.periods ?? [], reported);
    if (action === 'held' || askedByUse) decision.asked.push({ says, ofMembership: false });
    if (!writes(action)) continue;
    decision.write[says] = next;
    file(says, held, next, action);
  }
}

/**
 * The gate over one place: what of the run's view it writes and holds back,
 * with the place's standing read on `today`, the day the schema derives it on.
 * `stored` is what the place holds for every kind, `storedMembership` what its
 * membership in the run's kind holds, and `roles` the standings of its
 * memberships in the other kinds (#3093): the place's standing is the union
 * of them all, and the run's reading is its own membership's standing. A kind
 * that reads the place gone leaves what it was used for as the other kinds
 * read it, and an end its rule cannot settle is asked of its own membership.
 * Pure but for the default day.
 */
export function decideLifetime(
  stored: Partial<Record<PeriodSays, HeldPeriods>>,
  view: LifetimeView,
  gate: LifetimeGate,
  today: CalendarDay = latestDayOnEarth(new Date()),
  storedMembership: HeldPeriods | undefined = undefined,
  roles: OtherRoles = { others: [] },
): LifetimeDecision {
  view = withCuratorsFounding(view, stored, today);
  roles = withFollowersMoved(roles, stored[PLACE_STOOD], view.place[PLACE_STOOD] ?? []);
  const decision: LifetimeDecision = { write: {}, changes: [], asked: [] };
  const file = (field: string, held: HeldPeriods | undefined, next: readonly SourcedPeriod[], action: ListAction) => {
    if (action === 'keep') return;
    decision.changes.push(filedAs(action, { field, old: filed(held?.periods ?? []), new: filed(next), significance: 'minor' }, passCode(STANDING_FIELDS.includes(field), held?.periods ?? [], next)));
  };
  const shared = roles.others.length > 0;
  const reading = view.place[PLACE_STOOD] ?? [];
  const answered = [...(roles.answered ?? []), ...(decidedByCurator(storedMembership) ? [storedMembership!.periods] : [])];
  for (const says of REPORTED_SAYS) {
    if (says !== PLACE_STOOD && shared && !standsBy(reading, today)) continue;
    const reported = says === PLACE_STOOD
      ? placeStanding(view, storedMembership, roles, today, stored[PLACE_STOOD], gate.sourceId)
      : view.place[says] ?? [];
    // A named use is never written by a run (ADR-0217 decision 3): the gate weighs the rest of the list.
    const next = reported.filter((period) => !isNamedUse(period));
    const held = stored[says];
    const action = placeListAction(says, next, stored, gate, today, answered);
    const asked = action === 'held' || (says === PLACE_STOOD && !shared && askedOf(view.asked, held, gate))
      || namedUsesAsked(reported, held, gate);
    if (asked) decision.asked.push({ says, ofMembership: false });
    if (!writes(action)) continue;
    decision.write[says] = next;
    file(says, held, next, action);
  }
  // A past position is asked, never written: on a place readers see that holds none yet.
  if (gate.held && (view.positions?.length ?? 0) > 0 && stored[PLACE_SITED] === undefined) {
    decision.asked.push({ says: PLACE_SITED, ofMembership: false });
  }
  decideConditions(decision, file, view, stored, gate, today);
  const conflicted = conflictsWithTheOthers(view, storedMembership, roles, today);
  decideRole(decision, file, { stored, view, gate, today, storedMembership, shared, answered, conflicted });
  return decision;
}

/**
 * The run's membership's own standing (#3093): its kind's reading, where the
 * kind reads one of its own (a museum's closing, a memorial's start) or the
 * place is offered in another kind as well, weighed against what the
 * membership stands as, its own list or the place's; a start later than that
 * is asked (`roleAction`, #3133). Held only once: where the place's standing is
 * held already, its question carries the membership's. An end the kind's rule
 * cannot settle is asked of the membership, as the run's own reading of it,
 * and so is a reading no union with the other kinds' standings can hold
 * (`conflicted`), on a place readers see, every run until a curator answers:
 * the reading the place's unseen arrival kept as the kind's own is asked once
 * readers see it, and a no stays a no (`setRecordAsked`). A kind that reads
 * its membership's own standing and finds none, on a place it alone offers,
 * takes back the start of its own its source wrote (`settledWithNoReading`).
 */
function decideRole(
  decision: LifetimeDecision,
  file: (field: string, held: HeldPeriods | undefined, next: readonly SourcedPeriod[], action: ListAction) => void,
  { stored, view, gate, today, storedMembership, shared, answered, conflicted }: {
    stored: Partial<Record<PeriodSays, HeldPeriods>>; view: LifetimeView; gate: LifetimeGate; today: CalendarDay;
    storedMembership: HeldPeriods | undefined; shared: boolean; answered: readonly (readonly SourcedPeriod[])[];
    conflicted: boolean;
  },
): void {
  const reading = view.place[PLACE_STOOD] ?? [];
  const role = roleReading(view, shared, reading);
  // A kind that holds no list of its own stands as the place does, but a curator's word on the place is not one on the kind.
  const held = shared ? storedMembership ?? followed(stored[PLACE_STOOD], gate) : storedMembership;
  if (shared && view.asked && askedOf(view.asked, held, gate)) {
    decision.asked.push({ says: PLACE_STOOD, ofMembership: true });
  }
  if (!role) return;
  if (settledWithNoReading(decision, file, { role, shared }, storedMembership, gate, today)) return;
  const action = roleAction(listAction(true, role, held, gate, today, answered), view.membership, roleStandsAs(held, decision, stored, reading), gate);
  const placeAsked = decision.asked.some((one) => one.says === PLACE_STOOD && !one.ofMembership);
  const roleAsked = decision.asked.some((one) => one.ofMembership);
  // A reading no union with the other kinds can hold is a curator's to settle, on a place readers see, unless a curator already did.
  const conflictAsked = conflicted && gate.held && !decidedByCurator(stored[PLACE_STOOD]) && !decidedByCurator(storedMembership);
  if ((action === 'held' || conflictAsked) && !placeAsked && !roleAsked) decision.asked.push({ says: PLACE_STOOD, ofMembership: true });
  if (!writes(action)) {
    if (shared) decision.role = held?.periods ?? [];
    return;
  }
  decision.role = role;
  const own = sameList(role, decision.write[PLACE_STOOD] ?? stored[PLACE_STOOD]?.periods ?? []) ? [] : role;
  if (!sameList(own, storedMembership?.periods ?? [])) file(MEMBERSHIP_STOOD_FIELD, storedMembership, own, action);
}

/** Whether the list of its own a reading of none takes back is the run's source's, and no curator's. */
const takesBackItsStart = (storedMembership: HeldPeriods, gate: LifetimeGate): boolean =>
  !decidedByCurator(storedMembership) && storedMembership.sourceId === gate.sourceId;

/**
 * Whether the run's membership is settled by a reading of none, on a place
 * its kind alone offers (`decideRole`, #3133, ADR-0275): the kind reads its
 * membership's own standing and finds none beside a list of its own that
 * stands, so nothing is asked. The list its source wrote is taken back, and
 * the membership follows the place: Mount Rushmore's start of 1941, written
 * with its arrival, goes once the run reads it as built as a monument, and
 * the place's 1925 holds (`takesBackItsStart`). A curator's list stays, and so
 * does another source's. A list that no longer stands today (a museum's
 * closing) is not settled here: the gate weighs it as any other.
 */
function settledWithNoReading(
  decision: LifetimeDecision,
  file: (field: string, held: HeldPeriods | undefined, next: readonly SourcedPeriod[], action: ListAction) => void,
  { role, shared }: { role: readonly SourcedPeriod[]; shared: boolean },
  storedMembership: HeldPeriods | undefined, gate: LifetimeGate, today: CalendarDay,
): boolean {
  if (shared || role.length > 0 || !storedMembership || !standsBy(storedMembership.periods, today)) return false;
  if (takesBackItsStart(storedMembership, gate)) {
    decision.role = [];
    file(MEMBERSHIP_STOOD_FIELD, storedMembership, [], 'written');
  }
  return true;
}

/**
 * The run's reading of its membership as the gate weighs it (`decideRole`): its kind's own, and on a place other
 * kinds offer, a reading that dates nothing follows the place, as a membership with no periods of its own does.
 */
const roleReading = (view: LifetimeView, shared: boolean, reading: readonly SourcedPeriod[]): readonly SourcedPeriod[] | undefined =>
  membershipReading(view, shared) ?? (shared && reading.length > 0 ? reading : undefined);

/** What the run's membership stands as before the run: its own list, else the place's as this run leaves it. */
function roleStandsAs(
  held: HeldPeriods | undefined, decision: LifetimeDecision, stored: Partial<Record<PeriodSays, HeldPeriods>>, reading: readonly SourcedPeriod[],
): readonly SourcedPeriod[] {
  if (held && held.periods.length > 0) return held.periods;
  return decision.write[PLACE_STOOD] ?? stored[PLACE_STOOD]?.periods ?? reading;
}

/**
 * What the gate does with the run's membership's own standing once its list
 * is weighed (`listAction`): one that begins later than what the membership
 * stands as, its own list or else the place's, is never a fill (#3133). On a
 * place readers see it is asked, under any source; on a new one it is written
 * with the arrival.
 */
function roleAction(
  action: ListAction, membership: readonly SourcedPeriod[] | undefined, standsAs: readonly SourcedPeriod[], gate: LifetimeGate,
): ListAction {
  if (!writes(action)) return action;
  const start = membership?.[0]?.from;
  const since = standsAs[0]?.from;
  if (!start || !since || comparePlaceDates(start, since) <= 0) return action;
  return gate.held ? 'held' : 'written';
}

/**
 * Whether the run's own standing is what makes the kinds' union one the shared
 * rule refuses, on a place other kinds offer: it dates something, the other
 * kinds' standings make a union without it, and none with it.
 */
function conflictsWithTheOthers(
  view: LifetimeView, storedMembership: HeldPeriods | undefined, roles: OtherRoles, today: CalendarDay,
): boolean {
  if (roles.others.length === 0) return false;
  const own = fromTheBuilding(ofTheBuilding(ownStanding(view, storedMembership)), view.place[PLACE_STOOD] ?? [], today);
  return own.length > 0 && unionOfStandings(roles.others, today) !== null && unionOfStandings([own, ...roles.others], today) === null;
}

/** The place's list as a membership that holds none of its own stands by it: its periods, decided by nobody. */
const followed = (place: HeldPeriods | undefined, gate: LifetimeGate): HeldPeriods | undefined =>
  place && { periods: place.periods, sourceId: gate.sourceId, decidedBy: null };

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
 * already, or, on a place another kind offers too, the run's membership
 * stands as it reads (#3093). Not where a curator's list stays, or where the
 * end is held back for a curator, which writes nothing. On a shared place the
 * run writes the union of the kinds' standings, which is not its reading: a
 * new kind that reads a place standing since 1900 as ended in 1850 fills the
 * place with its earlier years, and its own end still waits for a curator.
 */
export function holdsTheView(
  stored: Partial<Record<PeriodSays, HeldPeriods>>, view: LifetimeView, decision: LifetimeDecision,
): boolean {
  const reading = view.place[PLACE_STOOD] ?? [];
  const written = decision.write[PLACE_STOOD];
  return (written !== undefined && sameList(written, reading)) || sameList(stored[PLACE_STOOD]?.periods ?? [], reading)
    || (decision.role !== undefined && sameList(decision.role, reading) && !decision.asked.some((one) => one.ofMembership));
}

/** The run's own record of the place: its id, and the kind its membership is in, null for a record in a whole. */
export interface LifetimeRecord {
  id: number;
  kindId: number | null;
}

/** What the gate weighs a run's reading against: the place's periods, its membership's own and the other kinds' (#3093). */
export interface PlaceStandings {
  stored: Partial<Record<PeriodSays, HeldPeriods>>;
  storedMembership: HeldPeriods | undefined;
  roles: OtherRoles;
  memberships: readonly MembershipStanding[];
}

/**
 * A membership's standing as the union counts it: its own periods, else the
 * place's where its kind reads any dates of the place, else none, so a kind
 * that reads nothing follows the others whichever kind's run is going (#3093).
 * A list of its own that ends *closed* takes no part (`ofTheBuilding`), and
 * one that begins later than the place counts from the place's beginning: a
 * kind's start is the role's (`fromTheBuilding`, #3133).
 */
function standsAs(one: MembershipStanding, placeStood: readonly SourcedPeriod[], today: CalendarDay): readonly SourcedPeriod[] {
  if (one.held) return fromTheBuilding(ofTheBuilding(one.held.periods), placeStood, today);
  return one.dated ? placeStood : [];
}

/**
 * A founding or the ruins a curator took off (#3174, #3135): the place holds
 * none, and its claim on the list says that is the curator's word, which no
 * run fills again (`decidedByCurator`). A place read as an institution that is
 * not one keeps its building's start as its building's; a place rebuilt under
 * a ruins tag the map still holds is in ruins no longer.
 */
const CURATORS_NONE: HeldPeriods = { periods: [], sourceId: CURATOR_SOURCE_ID, decidedBy: null };

/** The lists a curator may take off whole, which the place's claim on them keeps empty: a founding and every condition. */
const CLAIMED_EMPTY = [PLACE_FOUNDED, ...PLACE_CONDITIONS] as const;

/** Which of `CLAIMED_EMPTY` a curator claimed on the place: a list of their own, or none. */
async function claimedLists(client: Pick<PoolClient, 'query'>, placeId: number): Promise<PeriodSays[]> {
  const columns = CLAIMED_EMPTY.map((says) => claimedSql('e', says) + ' AS ' + says).join(', ');
  const { rows: [row] } = await client.query<Record<string, boolean>>(`SELECT ${columns} FROM experiences e WHERE e.id = $1`, [placeId]);
  return CLAIMED_EMPTY.filter((says) => row?.[says]);
}

/**
 * The place's periods and its memberships' standings, as the gate weighs a
 * run of `kindId` against them; a founding or ruins a curator took off as the
 * curator's empty list.
 */
export async function placeStandingsOf(
  client: Pick<PoolClient, 'query'>, placeId: number, kindId: number | null,
): Promise<PlaceStandings> {
  const stored = await heldPeriodsOf(client, placeId);
  for (const says of await claimedLists(client, placeId)) stored[says] ??= CURATORS_NONE;
  const memberships = await membershipStandingsOf(client, placeId);
  const placeStood = stored[PLACE_STOOD]?.periods ?? [];
  const others = memberships.filter((one) => one.kindId !== kindId);
  const today = latestDayOnEarth(new Date());
  return {
    stored,
    storedMembership: memberships.find((one) => one.kindId === kindId)?.held,
    roles: {
      others: others.map((one) => standsAs(one, placeStood, today)),
      spot: offerTheSpot(others, today),
      answered: others.filter((one) => decidedByCurator(one.held)).map((one) => one.held!.periods),
    },
    memberships,
  };
}

/**
 * Settle the place's memberships once its standing moved or one of them was
 * decided (`settleMemberships`, #3093): each keeps the standing it had, and
 * `own` takes `standing`. `movedByArticle` where the place's article alone moved
 * it, which those that follow the place follow (#3477). Called by a run and by a curator's answer, under the
 * place's lock.
 */
export async function settleRoles(
  client: PoolClient, lock: LockedExperience,
  before: { periods: readonly SourcedPeriod[]; by: PeriodsBy },
  own: { kindId: number | null; standing: readonly SourcedPeriod[] | undefined; by: PeriodsBy },
  movedByArticle = false,
): Promise<void> {
  const { stored, memberships } = await placeStandingsOf(client, lock.id, own.kindId);
  const placeAfter = stored[PLACE_STOOD]?.periods ?? [];
  const held = memberships.find((one) => one.kindId === own.kindId)?.held;
  const writes = settleMemberships({
    movedByArticle, placeBefore: before.periods, placeBy: before.by, placeAfter, memberships,
    own: { kindId: own.kindId, standing: own.standing ?? held?.periods ?? placeAfter, by: own.by },
  });
  for (const write of writes) await writePlacePeriods(client, lock, PLACE_STOOD, write.periods, write.by, write.kindId);
}

/** Why a curator's standing in a kind wrote nothing: the place's standing it makes breaks the rule, or strands an earlier site. */
export type KindStandingFault = { day: true } | { stranded: StrandedPeriod } | { placeEnded: true };

/**
 * A curator's word on a kind's standing (#3093): a yes to a run's reading of
 * the place (`of: 'place'`) or of its membership (`'membership'`), or a
 * kind's *It still stands* and *no longer stands*. Where the kind alone
 * offers the place, a yes to the place's reading is the place's list, as the
 * curator's. Every other answer is the kind's alone: its membership holds it
 * as its own list, decided by the curator, even where it says what the place
 * says, so its kind's next run keeps it and no other kind's run moves it
 * (`settleMemberships`); where it alone offers the place, an end the building
 * takes (`ofTheBuilding`) ends the place too, as the union would
 * (`soleKindStanding`). Where other kinds offer the place, its list is the
 * union of every kind's standing again (`unionOfStandings`), written as the
 * place's list was before, or as the answered record's source where it held
 * none (`placeBy`): the Serapeum's Archaeology, which follows the place, still
 * has its own end asked or written by its run. A place's list a curator
 * decided stays a curator's, as the curator who answered (`by`), since no run
 * moves it either way. Where another kind offers the spot, the union does not
 * end with the building (`theSpotOf`). Every other membership keeps what it stood as
 * (`settleRoles`). Under the place's lock.
 */
export async function writeStandingInKind(
  client: PoolClient, lock: LockedExperience,
  answer: { kindId: number; of: 'place' | 'membership'; standing: readonly SourcedPeriod[]; by: PeriodsBy; placeBy: PeriodsBy },
): Promise<KindStandingFault | null> {
  const { kindId, standing, by } = answer;
  const today = latestDayOnEarth(new Date());
  const { stored, storedMembership, roles } = await placeStandingsOf(client, lock.id, kindId);
  const before = stored[PLACE_STOOD];
  const placeBefore = before?.periods ?? [];
  const alone = roles.others.length === 0;
  if (alone && answer.of === 'membership') {
    return soleKindStanding(client, lock, { kindId, standing, by, sourceId: answer.placeBy.sourceId }, { stored, own: storedMembership }, today);
  }
  const union = alone ? standing : unionOfStandings([fromTheBuilding(ofTheBuilding(standing), placeBefore, today), ...roles.others], today);
  // A kind closed, and every other reads nothing of the building: the place keeps its list.
  const building = union?.length === 0 && standing.length > 0 ? placeBefore : union;
  const place = building && roles.spot ? theSpotOf(building) : building;
  if (!place || periodsFault(PLACE_STOOD, place, today)) return { day: true };
  const stranded = strandedPeriod(stored, place, today);
  if (stranded) return { stranded };
  if (alone) {
    await writePlacePeriods(client, lock, PLACE_STOOD, place, by);
    return null;
  }
  const placeBy = before ?? answer.placeBy;
  // A place's list a curator decided stays a curator's, now the one who answered: no run moved it before, and none does after.
  if (!sameList(place, placeBefore)) await writePlacePeriods(client, lock, PLACE_STOOD, place, decidedByCurator(before) ? by : placeBy);
  await writePlacePeriods(client, lock, PLACE_STOOD, standing, by, kindId);
  await settleRoles(client, lock, { periods: placeBefore, by: placeBy }, { kindId, standing, by });
  return null;
}

/**
 * A curator's word on the standing of the one kind that offers a place: the
 * membership's own list, and, where it ends the building, the place's as
 * well, checked as a union is, whether the place stood or an earlier end of
 * the building already ended it: a museum corrected from closed to destroyed
 * in 2020 ends its building, corrected again to 2019 ends it then, and one
 * closed leaves it standing. A closing over the place's end that the kind's
 * own word made, its own list or the place's its run wrote where it holds
 * none, waits for that end to be taken back (`placeEnded`): the
 * building was destroyed by the kind's account, and a closing says nothing of
 * it. A closing beside an end of the place's own, as the Rodin Gallery's
 * museum beside its building demolished, is the kind's alone.
 */
async function soleKindStanding(
  client: PoolClient, lock: LockedExperience,
  answer: { kindId: number; standing: readonly SourcedPeriod[]; by: PeriodsBy; sourceId: number },
  { stored, own }: { stored: Partial<Record<PeriodSays, HeldPeriods>>; own: HeldPeriods | undefined }, today: CalendarDay,
): Promise<KindStandingFault | null> {
  const building = ofTheBuilding(answer.standing);
  const placeHeld = stored[PLACE_STOOD];
  const placeBefore = placeHeld?.periods ?? [];
  // The kind's word on the end: its own list, or, where it holds none, the place's that its own run wrote.
  const kindsWord = own ? sameList(own.periods, placeBefore) : placeHeld?.sourceId === answer.sourceId && !decidedByCurator(placeHeld);
  const placeEndIsTheKinds = !standsBy(placeBefore, today) && kindsWord;
  if (building.length === 0 && placeEndIsTheKinds) return { placeEnded: true };
  const ends = building.length > 0 && !standsBy(building, today) && !sameList(building, placeBefore);
  if (ends) {
    if (periodsFault(PLACE_STOOD, building, today)) return { day: true };
    const stranded = strandedPeriod(stored, building, today);
    if (stranded) return { stranded };
    await writePlacePeriods(client, lock, PLACE_STOOD, building, answer.by);
  }
  await writePlacePeriods(client, lock, PLACE_STOOD, answer.standing, answer.by, answer.kindId);
  return null;
}

/**
 * Write the run's view of the place's periods on its record, and the place's
 * periods the gate lets through, under the place's lock, and mark the lists
 * it holds back as asked. On a place offered in more than one kind, the
 * record's view of its membership's standing is the run's reading, or the end
 * its rule could not settle, which is asked of the membership (#3093); then
 * every membership keeps its standing (`settleRoles`). On a place only the
 * run's kind offers, a kind that reads its membership's own standing reports
 * it every run, an empty one where it reads none: the record's view of it is
 * then empty and no longer asked, so "Did Mount Rushmore become a memorial in
 * 1941?" closes once the run reads none (#3133, ADR-0275). Returns the decision,
 * whose changes the caller files on the run's change set.
 */
export async function writeLifetime(
  client: PoolClient,
  lock: LockedExperience,
  record: LifetimeRecord,
  view: LifetimeView,
  gate: LifetimeGate,
): Promise<LifetimeDecision> {
  const standings = await placeStandingsOf(client, lock.id, record.kindId);
  const shared = standings.roles.others.length > 0;
  if (view.articleUnread) {
    const reported = await recordListOf(client, { recordId: record.id, ofMembership: false, says: PLACE_STOOD });
    view = withHeldArticleStart(view, [reported, standings.stored[PLACE_STOOD]?.periods ?? []], latestDayOnEarth(new Date()));
  }
  const place = { ...view.place, [PLACE_SITED]: view.positions ?? [] };
  // A run that read nothing of a condition (no layer, an end asked beside the ruins, a kind that reads no worship)
  // keeps the record's view of it, so a no a curator gave to it stays.
  for (const says of PLACE_CONDITIONS) {
    place[says] = reportedCondition(view, says) ?? await recordListOf(client, { recordId: record.id, ofMembership: false, says });
  }
  await writeRecordPeriods(client, lock, record.id, view.asked && !shared ? { ...place, stood: view.asked } : place);
  const roleView = shared ? view.asked ?? membershipReading(view, shared) ?? view.place[PLACE_STOOD] ?? [] : view.membership;
  if (roleView) await writeRecordPeriods(client, lock, record.id, { stood: roleView }, true);
  const { stored, storedMembership, roles } = standings;
  const decision = decideLifetime(stored, view, gate, undefined, storedMembership, roles);
  const by = { sourceId: gate.sourceId, decidedBy: null };
  for (const says of REPORTED_SAYS) {
    const periods = decision.write[says];
    if (periods) await writePlacePeriods(client, lock, says, periods, by);
  }
  for (const says of PLACE_CONDITIONS) {
    const periods = decision.write[says];
    if (periods) await writeConditions(client, lock, says, periods, by);
  }
  const before = stored[PLACE_STOOD];
  await settleRoles(
    client, lock, { periods: before?.periods ?? [], by: before ?? by },
    { kindId: record.kindId, standing: decision.role, by },
    decision.write[PLACE_STOOD] !== undefined && articleMoves(before?.periods ?? [], decision.write[PLACE_STOOD]),
  );
  const lists: ViewList[] = [
    ...[...REPORTED_SAYS, PLACE_SITED, ...PLACE_CONDITIONS].map((says) => ({ says, ofMembership: false })),
    ...(roleView ? [{ says: PLACE_STOOD, ofMembership: true }] : []),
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
  return withFiled({ ...changeSet, ...asked }, { ...nothingFiled(), written: decision.changes });
}
