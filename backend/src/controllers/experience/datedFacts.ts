/**
 * What each dated fact of a place brings to the one path a curator corrects it
 * by (`datedFactsController.ts`, #3353, ADR-0302): the words of one period,
 * whose word its list is, what a period of it may be on this place, the write
 * with what moves with it, and how the place's history names the act. What
 * the form and the endpoint must agree on is `DATED_FACTS`
 * (`@tyr/shared/datedFacts`); a new fact is an entry there and one here.
 */

import type { PoolClient } from 'pg';
import type { CurationLogAction } from '@tyr/shared/curationLog';
import type { DatedFact, DatedFactAct } from '@tyr/shared/datedFacts';
import { FIRST_LIST_YEAR } from '@tyr/shared/heritage';
import {
  isOpening, keyOfUse, latestDayOnEarth, periodsFault, PLACE_FOUNDED, PLACE_RUINED, PLACE_SECULAR, PLACE_USED, PLACES_OF_WORSHIP_KIND_ID, startOrder,
  type PeriodSays, type PlaceCondition,
} from '@tyr/shared/lifetime';
import { usesOfKinds } from '@tyr/shared/placeTypes';
import type { LockedExperience } from '../../db/experienceWriter.js';
import { WORLD_HERITAGE_KIND_ID } from '../../db/inscription.js';
import { CURATOR_SOURCE_ID } from '../../db/membership.js';
import {
  heldPeriodsOf, refuseAskedStanding, writeConditions, writePlacePeriods, type HeldPeriods, type SourcedDate, type SourcedPeriod,
} from '../../db/placePeriodsWriter.js';
import type { StatedBy } from '../../db/statedBy.js';
import { MOST_USES } from '../../types/index.js';
import { heldStaysOf, writeStays } from './dangerStays.js';
import { settleOtherUses } from './heldPeriods.js';
import { ART_MUSEUMS_KIND_ID, KINDS_READING_A_START } from '../../services/sync/places/kindStarts.js';
import { factKindsOf, heldStartOf, loggedDate, loggedStarts, NO_START_IN_KIND, NOTHING_DIFFERS, sourceNameOf, whoseWord, writeKindStart, type FactKind } from './kindStart.js';
import { writeFounding } from './placeFounding.js';
import { heldStandingOf, kindsHoldingStanding, writeStanding, writeStandingStart } from './standingController.js';

/** Why an act writes nothing, as the curator reads it. */
export interface DatedFactRefusal { status: 400 | 409; error: string }

/** The act as the place's history names it: the period before, absent on an add, and after, absent on a removal. */
export interface DatedFactMove { act: DatedFactAct; was?: SourcedPeriod; now?: SourcedPeriod }

/** What an act writes: the list as it leaves it, the period before and after, who acts, and the kind the fact is of. */
export interface DatedFactWrite { periods: readonly SourcedPeriod[]; move: DatedFactMove; curatorId: number; kind: FactKind | null }

type Client = Pick<PoolClient, 'query'>;

export interface DatedFactRule {
  /** "ruin", "span not in worship", "use", "founding", "start", "standing", "stay on the Danger List": what a refusal calls one period. */
  one: string;
  /** What the place's history calls the act. */
  action(move: DatedFactMove): Extract<CurationLogAction, 'ruin_changed' | 'worship_changed' | 'edited' | 'marked_lost' | 'state_restored'>;
  /** What the read lists it for: the place (null), kinds of it, or both. */
  listedFor(client: Client, experienceId: number): Promise<readonly (FactKind | null)[]>;
  /** The kinds a fact of a kind (`ofKind`) may be corrected in, and why another takes none; none where every kind takes it, or no kind does. */
  kinds?: { ids: readonly number[]; none: string };
  /** The list the place holds, or the kind named does. */
  held(client: Client, experienceId: number, kind: FactKind | null): Promise<HeldPeriods | undefined>;
  /** Whose word the list is, or a period stated apart (`SourcedPeriod.by`), as its rows name it. */
  whose(client: Client, stated: StatedBy | undefined): Promise<string | null>;
  /** What a period may be named on a place offered in these kinds; none where a period has no name. */
  choices(kindIds: readonly number[]): readonly { value: string; label: string }[];
  /** Whether a period may be added on a place offered in these kinds, with these fields its curators claimed. */
  addable(kindIds: readonly number[], claims: readonly string[]): boolean;
  /** Why the period sent may not be one of this place's, or null. */
  barred(move: DatedFactMove, kindIds: readonly number[]): DatedFactRefusal | null;
  /**
   * Write the list as the curator's, with what moves with it, and what of
   * that the log names; or why it was not written.
   */
  write(client: PoolClient, lock: LockedExperience, act: DatedFactWrite):
  Promise<{ refusal: DatedFactRefusal } | { moved: Record<string, unknown> }>;
  /** The act as the log's `details` keep it, the note aside. */
  logged(move: DatedFactMove): Record<string, unknown>;
}

/** A fact of the place alone. */
const ofThePlace: DatedFactRule['listedFor'] = async () => [null];

/** The list of a fact of the place. */
const heldAs = (says: PeriodSays): DatedFactRule['held'] =>
  async (client, experienceId) => (await heldPeriodsOf(client, experienceId))[says];

const refusal = (status: 400 | 409, error: string) => ({ refusal: { status, error } });

/** What a curator reads for each fault the rule of periods that hold apart finds (`periodsFault`, `conditionsFault`), keyed by the rule's own words. */
function faultWords(fault: string, one: string): string {
  const words: Readonly<Record<string, string>> = {
    'it ends before it starts': `That ${one} ends before it starts. Choose other dates`,
    'a period that has not ended is followed by another':
      `A ${one} that has not ended would come before another. End the earlier one first, or choose other dates`,
    'two periods overlap': `Those dates overlap another ${one}. Choose other dates`,
    'it lies outside the time the place stood': 'Those dates fall outside the time the place stood. Choose other dates',
    'it lies in the future': 'Those dates lie ahead. Choose a day up to today',
    'it begins on a day still ahead and has ended': 'Those dates lie ahead. Choose a day up to today',
  };
  return words[fault] ?? 'Those dates do not fit the place\'s other dates. Choose other dates';
}

/** The days of a condition's period as its history keeps them, to their precision. */
const loggedDays = (period: SourcedPeriod | undefined) =>
  ({ from: loggedDate(period?.from ?? null), until: loggedDate(period?.until ?? null) });

/**
 * A condition of the place (ADR-0267, ADR-0274): never an end, held within the
 * time the place stood. A dated ruin that spans a gap in the place's standing
 * closes it (`writeConditions`): the Church of Our Lady in Dresden, held as
 * gone from 1945 until 2005, stands from 1726 once a curator says it was in
 * ruins all that time, and a source's held view of its standing is settled
 * with it.
 */
const condition = (says: PlaceCondition, one: string, action: 'ruin_changed' | 'worship_changed'): DatedFactRule => ({
  one,
  action: () => action,
  listedFor: ofThePlace,
  held: heldAs(says),
  whose: async (client, stated) => (stated ? sourceNameOf(client, stated.sourceId) : null),
  choices: () => [],
  addable: () => true,
  barred: () => null,
  async write(client, lock, { periods, curatorId }) {
    const written = await writeConditions(client, lock, says, periods, { sourceId: CURATOR_SOURCE_ID, decidedBy: curatorId });
    if ('fault' in written) return refusal(400, faultWords(written.fault, one));
    if (written.bridged) await refuseAskedStanding(client, lock, curatorId);
    return { moved: { bridged: written.bridged } };
  },
  logged: ({ act, was, now }) => ({ act, ...loggedDays(now ?? was), ...(act === 'change' ? { was: loggedDays(was) } : {}) }),
});

const inWorship = (kindIds: readonly number[]): boolean => kindIds.includes(PLACES_OF_WORSHIP_KIND_ID);

/** A use as the log keeps it: what it says, its days, and whether it ended. */
function loggedUse(use: SourcedPeriod | undefined) {
  const day = (d: SourcedDate | null) => (d ? { year: d.year, month: d.month, day: d.day } : null);
  return use ? { what: use.what, from: day(use.from), until: use.ended ? day(use.until) : null, ended: use.ended } : null;
}

const STAY = 'stay on the Danger List';

/** Whether the act says of a standing that its start is an opening, or is not one (#3355), and nothing of its end. */
const rewords = ({ was, now }: DatedFactMove): boolean => isOpening(was?.from ?? null) !== isOpening(now?.from ?? null);

export const DATED_FACT_RULES: Readonly<Record<DatedFact, DatedFactRule>> = {
  ruined: condition(PLACE_RUINED, 'ruin', 'ruin_changed'),
  secular: {
    ...condition(PLACE_SECULAR, 'span not in worship', 'worship_changed'),
    addable: inWorship,
    // Only an add is bound to the kind: a span held on a place since taken out of it can still be dated or taken off.
    barred: ({ act }, kindIds) => (act === 'add' && !inWorship(kindIds)
      ? { status: 409, error: 'Only a place in Places of worship can be not in worship. Nothing was saved. Add the place to Places of worship first' }
      : null),
  },
  /**
   * What the place was used as (ADR-0217 decision 2, ADR-0274 decision 2),
   * each a type of a kind it is in (`usesOfKinds`): World Heritage's criteria
   * are none. A use names no kind, so no list moves. A source's asked uses are
   * settled only where the list holds them all, as the card's answer settles
   * them (`settleOtherUses`); one the list leaves out stays asked.
   */
  used: {
    one: 'use',
    action: () => 'edited',
    listedFor: ofThePlace,
    held: heldAs(PLACE_USED),
    whose: whoseWord,
    choices: usesOfKinds,
    addable: (kindIds) => usesOfKinds(kindIds).length > 0,
    // A change that keeps the use's name is dated whatever its kind offers now: a type of a kind the place has left stays its own.
    barred: ({ was, now }, kindIds) => (now && now.what !== was?.what && !usesOfKinds(kindIds).some(({ value }) => value === now.what)
      ? { status: 400, error: 'That is not a type of any kind this place is in. Nothing was saved. Choose one from the list' }
      : null),
    async write(client, lock, { periods, curatorId }) {
      const uses = [...periods].sort(startOrder);
      if (uses.length > MOST_USES) return refusal(400, `A place holds at most ${MOST_USES} uses. Take one off first`);
      if (periodsFault(PLACE_USED, uses, latestDayOnEarth(new Date()))) {
        return refusal(400, 'Those years do not fit: a use ends after it starts, and neither is still ahead');
      }
      if (new Set(uses.map(keyOfUse)).size < uses.length) return refusal(409, 'That use is already there, with those years. Nothing was saved');
      await writePlacePeriods(client, lock, PLACE_USED, uses, { sourceId: CURATOR_SOURCE_ID, decidedBy: curatorId });
      await settleOtherUses(client, lock, null, uses, curatorId);
      return { moved: {} };
    },
    logged: ({ was, now }) => ({ use: { old: loggedUse(was), new: loggedUse(now) } }),
  },
  /**
   * The founding of the institution the place is (#3174, `placeFounding.ts`):
   * offered to an art museum, since a bridge is not founded, and wherever a
   * curator took one off, or one mis-click would hold for good.
   */
  founded: {
    one: 'founding',
    action: () => 'edited',
    listedFor: ofThePlace,
    held: heldAs(PLACE_FOUNDED),
    whose: whoseWord,
    choices: () => [],
    addable: (kindIds, claims) => kindIds.includes(ART_MUSEUMS_KIND_ID) || claims.includes(PLACE_FOUNDED),
    barred: () => null,
    write: (client, lock, { move, curatorId }) => writeFounding(client, lock, move, curatorId),
    logged: ({ was, now }) => ({ [PLACE_FOUNDED]: loggedStarts(was?.from ?? null, now?.from ?? null) }),
  },
  /** When the place became what a kind offers it as (#3133, `kindStart.ts`), which its write logs as it was written. */
  began: {
    one: 'start',
    action: () => 'edited',
    listedFor: (client, experienceId) => factKindsOf(client, experienceId, KINDS_READING_A_START),
    kinds: { ids: KINDS_READING_A_START, none: NO_START_IN_KIND },
    held: (client, experienceId, kind) => heldStartOf(client, experienceId, kind!.kindId),
    whose: whoseWord,
    choices: () => [],
    addable: () => true,
    barred: () => null,
    write: (client, lock, { move, curatorId, kind }) => writeKindStart(client, lock, move, curatorId, kind!),
    logged: () => ({}),
  },
  /**
   * When a World Heritage Site stood on the List of World Heritage in Danger
   * (#2648, `dangerStays.ts`), each stay stated apart: one the curator adds or
   * changes is theirs, and every other stays whose it was. Its write logs the
   * list before and after, as the site's other facts are logged.
   */
  endangered: {
    one: STAY,
    action: () => 'edited',
    listedFor: (client, experienceId) => factKindsOf(client, experienceId, [WORLD_HERITAGE_KIND_ID]),
    kinds: { ids: [WORLD_HERITAGE_KIND_ID], none: 'Only a World Heritage Site stands on the Danger List. Nothing was saved' },
    held: (client, _experienceId, kind) => heldStaysOf(client, kind!),
    whose: whoseWord,
    choices: () => [],
    addable: () => true,
    barred: ({ now }) => ([now?.from, now?.until].some((day) => day && day.year < FIRST_LIST_YEAR)
      ? { status: 400, error: `The Danger List began with the World Heritage Convention of ${FIRST_LIST_YEAR}. Choose a day since then` }
      : null),
    async write(client, lock, { periods, curatorId, kind }) {
      const written = await writeStays(client, lock, periods, curatorId, kind!);
      return 'fault' in written ? refusal(400, faultWords(written.fault, STAY)) : written;
    },
    logged: () => ({}),
  },
  /**
   * Whether it stands, and until when it stood (#2649, `writeStanding`), the
   * place's or a kind's (#3093), which its write logs as it left it. A kind is
   * listed only where it holds a standing of its own, and answered in any.
   * Whether the place's own start is an opening is an answer beside it (#3355).
   */
  stood: {
    one: 'standing',
    action: (move) => {
      if (rewords(move)) return 'edited';
      return move.now?.ended ? 'marked_lost' : 'state_restored';
    },
    listedFor: async (client, experienceId) => [null, ...await kindsHoldingStanding(client, experienceId)],
    held: heldStandingOf,
    whose: whoseWord,
    choices: () => [],
    addable: () => false,
    // What stands is not said to stand again, on a run's list either.
    barred: (move) => (move.was?.ended || move.now?.ended || rewords(move) ? null : { status: 409, error: NOTHING_DIFFERS }),
    write: (client, lock, { periods, move, curatorId, kind }) => {
      const { was, now } = move;
      if (rewords(move)) return writeStandingStart(client, lock, periods, { old: was!.from, now: now!.from }, curatorId);
      return writeStanding(client, lock, {
        before: was!.ended, answer: now!.ended ? { gone: true, end: { until: now!.until, ending: now!.ending } } : { gone: false },
        decidedBy: curatorId, kind,
      });
    },
    logged: () => ({}),
  },
};
