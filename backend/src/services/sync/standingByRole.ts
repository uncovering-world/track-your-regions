/**
 * Whether a place stands is read by the role each kind offers it in (#3093,
 * ADR-0217 decisions 2 and 5, the maintainer's ruling of 2026-12-17). "Stood"
 * means "was there to visit as what it is offered as", and standing is kept
 * per membership:
 *
 * - **Each kind's reading is its membership's standing.** The Temple of
 *   Antoninus and Faustina in the Roman Forum, destroyed as a temple and
 *   walked through as a ruin, is "no longer there" in Places of worship and
 *   stands in Archaeology.
 * - **The place stands while any kind offers it as something still there to
 *   see.** Its own standing periods, those that name no kind, are the union of
 *   its memberships' standings (`unionOfStandings`). Nelson's Pillar, gone in
 *   every kind that offers it, is gone; the Temple stands. A kind that ended
 *   *closed* ended a use, not the building, so the place may stand while every
 *   kind it is offered in is closed: the Rodin Gallery's building stands after
 *   its museum closed, and a building whose museum and church both closed
 *   stands on a curator's word. A kind destroyed, demolished or gone any other
 *   way never leaves the place standing alone. So a kind's list that ends
 *   *closed* takes no part in the union, in its own kind's run as in every
 *   other (`ofTheBuilding`), never by its closing, which no place's own list
 *   may hold, nor by its run's reading of the building, which would reopen a
 *   building another kind reads gone on every run of the closed kind; where
 *   no kind takes part, the place keeps its list.
 * - **A kind's start is the role's, not the building's** (#3133): a memorial
 *   in an older building is offered from its dedication, and the place stands
 *   from its own beginning, so a kind's standing that begins later counts in
 *   the union from the building's (`fromTheBuilding`).
 * - **A kind of the spot outlasts its building** (ADR-0293 decision 8): Famous
 *   people's places offers where a life happened, and people walk in Einstein's
 *   quarter of Berlin though his house is gone. While it offers the place, the
 *   place's own list never ends (`theSpotOf`), and the end stays the other
 *   kind's own. Only a curator's word that the place is gone in that kind, or
 *   gone altogether, ends it.
 * - **A kind's own list is held only where its standing differs from the
 *   place's** (`settleMemberships`), so a place offered in one kind, or in
 *   kinds that agree, holds its periods once; a curator's word on a kind is
 *   held as its own list whatever it says (`writeStandingInKind`). A kind
 *   that reads no dates of the place holds none and follows the others.
 * - **A run of one kind moves only its own membership's standing.** Where the
 *   place's periods move, every other membership keeps the standing it had:
 *   one that followed the place is given the place's earlier periods as its
 *   own. The standings after every kind has read the item are the same
 *   whatever order the runs came in.
 *
 * From when a kind that offers a place as its remains stands — the site's
 * start as the item states it, or its building's end — is open (#3093): a run
 * reads it as the item states it, and no kind takes its start from another
 * kind's end.
 *
 * Pure: `lifetimeWrites.ts` applies it for a run, and
 * `controllers/experience/heldPeriods.ts` for a curator's answer.
 */

import { MEMBERSHIP_ENDING, periodOf, periodsFault, samePlaceDate, standsBy, statedAfter, type CalendarDay } from '@tyr/shared/lifetime';
import { FAMOUS_PEOPLES_PLACES_KIND_ID } from '@tyr/shared/placeTypes';
import { standingTakenBack, type HeldPeriods, type PeriodsBy, type SourcedDate, type SourcedPeriod } from '../../db/placePeriodsWriter.js';
import { statedByCurator } from '../../db/statedBy.js';

/**
 * What the gate compares of a period, a place's or a work's at a place
 * (`museum/linkPeriodWrites.ts`, #2622): its dates, whether it ended, how,
 * and what it is called where it is named.
 */
export interface GatedPeriod {
  from: SourcedPeriod['from'];
  ended: boolean;
  until: SourcedPeriod['until'];
  ending: string | null;
  what?: string | null;
  useClass?: string | null;
}

/** The same period: its dates, whether it ended, how, what it is called and the use it names. Where it was read from is not compared. */
const samePeriod = (a: GatedPeriod, b: GatedPeriod): boolean =>
  a.ended === b.ended && samePlaceDate(a.from, b.from) && samePlaceDate(a.until, b.until) && a.ending === b.ending
  && (a.what ?? null) === (b.what ?? null) && (a.useClass ?? null) === (b.useClass ?? null);

export const sameList = (a: readonly GatedPeriod[], b: readonly GatedPeriod[]): boolean =>
  a.length === b.length && a.every((period, index) => samePeriod(period, b[index]));

/**
 * Whether a curator set the list or decided it: no run writes over that, a
 * source's list a curator said yes to among them.
 */
export const decidedByCurator = (held: HeldPeriods | undefined): boolean => held !== undefined && statedByCurator(held);

/**
 * What a kind's standing says of the building, as the union counts it: a list
 * that ends *closed* ended a use, not the building, and says nothing of it: it
 * takes no part. The Rodin Gallery's museum closed in 2016; its building
 * stands.
 */
export const ofTheBuilding = (standing: readonly SourcedPeriod[]): readonly SourcedPeriod[] =>
  (standing.at(-1)?.ending === MEMBERSHIP_ENDING ? [] : standing);

/**
 * What a kind's standing says of the building, as the union counts it, where
 * it begins later than the building did (#3133): a membership's start is the
 * role's, as its closing is (`ofTheBuilding`), and says nothing of what stood
 * before it. The Valentin submarine pens are a memorial since 2015 and a
 * bunker since 1943, so Monuments & memorials' standing counts from 1943: the
 * building's periods before the kind's start, each ending no later than it,
 * then the kind's own, so a kind that reads the building gone still ends it.
 * A standing that begins no later than the building, or dates no start, is
 * counted as it is.
 */
export function fromTheBuilding(
  standing: readonly SourcedPeriod[], building: readonly SourcedPeriod[], today: CalendarDay,
): readonly SourcedPeriod[] {
  const start = standing[0]?.from;
  if (!start) return standing;
  const before = building.filter((period) => period.from === null || statedAfter(start, period.from));
  if (before.length === 0) return standing;
  const clipped = before.map((period) => (period.ended && (period.until === null || !statedAfter(period.until, start))
    ? period
    : { ...period, ended: true, until: start, ending: null }));
  return unionOfStandings([clipped, standing], today) ?? standing;
}

/** The first day a period may have begun, and none for a start not known. */
const firstDay = (period: SourcedPeriod): number => (period.from ? periodOf(period.from).first : Number.NEGATIVE_INFINITY);

/** The last day a period's start may fall on, and none for a start not known. */
const startsBy = (period: SourcedPeriod): number => (period.from ? periodOf(period.from).last : Number.NEGATIVE_INFINITY);

/** Whether a date is stated as approximate: of two that are otherwise the same days, the union keeps the one said *circa*. */
const circa = (date: SourcedDate | null): number => (date?.circa ? 1 : 0);

/**
 * The order the union reads periods in: the earlier start first, and of two
 * starts on the same first day the wider (a year before a day in it), then
 * the one said *circa*, so the start it keeps does not depend on which kind's
 * list came first.
 */
const byStart = (a: SourcedPeriod, b: SourcedPeriod): number =>
  firstDay(a) - firstDay(b) || startsBy(b) - startsBy(a) || circa(b.from) - circa(a.from);

/**
 * Whether `next`, beginning no earlier than `current`, meets it: `current` is
 * open or ended on a day not known, `next` begins on a day not known, or
 * `next` does not begin wholly after `current` ended.
 */
function meets(current: SourcedPeriod, next: SourcedPeriod): boolean {
  if (!current.ended || current.until === null || next.from === null) return true;
  return !statedAfter(next.from, current.until);
}

/**
 * Whether `b`'s end holds longer than `a`'s, both known: it may fall later,
 * or, as late, it is the wider (a year over a day in it), or, the same days,
 * it is said *circa* where `a` is not, or it says how the place ended where
 * `a` does not, so the end the union keeps is the same whichever list came
 * first (two words for it: the later in the alphabet).
 */
function endsLater(a: NonNullable<SourcedPeriod['until']>, b: NonNullable<SourcedPeriod['until']>, endings: [string | null, string | null]): boolean {
  const [x, y] = [periodOf(a), periodOf(b)];
  if (x.last !== y.last) return y.last > x.last;
  if (x.first !== y.first) return y.first < x.first;
  if (a.circa !== b.circa) return b.circa;
  return saysMore(endings[0], endings[1]);
}

/** Whether the word `b` gives for how the place ended is kept over `a`'s: a word over none, and of two the later in the alphabet. */
const saysMore = (a: string | null, b: string | null): boolean => (b ?? '') > (a ?? '');

/**
 * The end of two periods that meet that holds longer: an open one, an end not
 * known, then the later (`endsLater`); of two ends not known, the one that
 * says how the place ended, whichever came first.
 */
function laterEnd(a: SourcedPeriod, b: SourcedPeriod): Pick<SourcedPeriod, 'ended' | 'until' | 'ending'> {
  if (!a.ended || !b.ended) return { ended: false, until: null, ending: null };
  const bHolds = a.until === null || b.until === null
    ? a.until !== null || (b.until === null && saysMore(a.ending, b.ending))
    : endsLater(a.until, b.until, [a.ending, b.ending]);
  const pick = bHolds ? b : a;
  return { ended: true, until: pick.until, ending: pick.ending };
}

/**
 * The days on which any of `lists` stood, as one standing list (#3093): the
 * place stands while any kind offers it. Periods that meet are one, from the
 * earlier start to the end that holds longer. A list with no period says
 * nothing about standing and takes no part: a kind that reads no dates
 * follows the others, so the World Heritage run's empty view leaves a place
 * another kind reads gone gone. Null where the union is not a list the rule both sides
 * apply accepts (`periodsFault`), which dates known only to a span may leave.
 */
export function unionOfStandings(lists: readonly (readonly SourcedPeriod[])[], today: CalendarDay): readonly SourcedPeriod[] | null {
  const dated = lists.filter((list) => list.length > 0);
  if (dated.length === 0) return [];
  const merged = dated.every((list) => sameList(list, dated[0])) ? dated[0] : mergedPeriods(dated);
  return periodsFault('stood', merged, today) === null ? merged : null;
}

/** The periods of every list, those that meet made one. */
function mergedPeriods(lists: readonly (readonly SourcedPeriod[])[]): SourcedPeriod[] {
  const periods = lists.flat().slice().sort(byStart);
  const out: SourcedPeriod[] = [];
  for (const period of periods) {
    const current = out.at(-1);
    if (current && meets(current, period)) {
      out[out.length - 1] = { ...current, ...laterEnd(current, period) };
    } else {
      out.push({ ...period, what: null });
    }
  }
  return out;
}

/**
 * One membership of a place in a kind, with the standing periods it holds of
 * its own, where it holds any, and whether its kind reads any dates of the
 * place (`dated`): one that reads none and holds none follows the others.
 * `refusedBy` is who took the place off the kind's list, where it is off it.
 */
export interface MembershipStanding {
  kindId: number;
  dated: boolean;
  refusedBy?: 'run' | 'curator';
  held?: HeldPeriods;
}

/**
 * Whether any of these memberships offers the spot rather than what stands on
 * it (ADR-0293 decision 8), unless a curator said the place is gone in that
 * kind. One a run or a curator refused offers nothing.
 */
export const offerTheSpot = (memberships: readonly MembershipStanding[], today: CalendarDay): boolean =>
  memberships.some(({ kindId, held, refusedBy }) => kindId === FAMOUS_PEOPLES_PLACES_KIND_ID && refusedBy === undefined
    && !(decidedByCurator(held) && !standsBy(held!.periods, today)));

/**
 * The place's list where a kind offers the spot: its last period open, however
 * the building ended. A place with no period stands, and holds none here too.
 */
export const theSpotOf = (stood: readonly SourcedPeriod[]): readonly SourcedPeriod[] =>
  (stood.length === 0 ? stood : standingTakenBack(stood));

/** A membership list to write: its periods (none takes the list off), and whose they are. */
export interface MembershipWrite {
  kindId: number;
  periods: readonly SourcedPeriod[];
  by: PeriodsBy;
}

/** What the settling is told: the place's periods before and after the write, its memberships and the one decided. */
export interface SettleInput {
  placeBefore: readonly SourcedPeriod[];
  /** Whose the place's periods were before the write: a membership kept on them keeps them as theirs. */
  placeBy: PeriodsBy;
  placeAfter: readonly SourcedPeriod[];
  /** The place's article alone moved it (#3477): a membership that followed the place follows it still. */
  movedByArticle?: boolean;
  memberships: readonly MembershipStanding[];
  /** The membership whose standing the write decided, its standing, and whose that is. */
  own: { kindId: number | null; standing: readonly SourcedPeriod[]; by: PeriodsBy };
}

/**
 * Whether a membership is left as it is: a curator decided its list, or, not
 * the one decided, its kind reads no dates of the place and it holds none,
 * so it follows the place whatever the place moves to.
 */
const keepsItsStanding = (membership: MembershipStanding, isOwn: boolean): boolean =>
  decidedByCurator(membership.held) || (!isOwn && !membership.held && !membership.dated);

/**
 * The lists of the place's memberships once its periods moved from
 * `placeBefore` to `placeAfter` and `own`'s standing was decided: `own` takes
 * its standing, every other membership keeps the standing it had, the place's
 * earlier periods where it followed them (the later, where the place's article
 * alone moved it), and a list that says what the
 * place says is taken off. A curator's list stays as it is. Returns only the
 * lists that change.
 */
export function settleMemberships(input: SettleInput): MembershipWrite[] {
  const { placeBefore, placeAfter, own } = input;
  const followed = input.movedByArticle ? placeAfter : placeBefore;
  const writes: MembershipWrite[] = [];
  for (const membership of input.memberships) {
    const isOwn = membership.kindId === own.kindId;
    if (keepsItsStanding(membership, isOwn)) continue;
    const standing = isOwn ? own.standing : membership.held?.periods ?? followed;
    const periods = sameList(standing, placeAfter) ? [] : standing;
    if (sameList(periods, membership.held?.periods ?? [])) continue;
    const kept = membership.held ? { sourceId: membership.held.sourceId, decidedBy: null } : input.placeBy;
    writes.push({ kindId: membership.kindId, periods, by: isOwn ? own.by : kept });
  }
  return writes;
}
