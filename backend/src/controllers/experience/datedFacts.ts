/**
 * What each dated fact of a place brings to the one path a curator corrects it
 * by (`datedFactsController.ts`, #3353, ADR-0302): the words of one period,
 * whether this place takes one, the write with what moves with it, and how
 * the place's history names the act. What the form and the endpoint must agree
 * on is `DATED_FACTS` (`@tyr/shared/datedFacts`); a new fact is an entry there
 * and one here.
 */

import type { PoolClient } from 'pg';
import type { CurationLogAction } from '@tyr/shared/curationLog';
import type { DatedFact, DatedFactAct } from '@tyr/shared/datedFacts';
import { PLACE_RUINED, PLACE_SECULAR, PLACES_OF_WORSHIP_KIND_ID, type PlaceCondition } from '@tyr/shared/lifetime';
import type { LockedExperience } from '../../db/experienceWriter.js';
import { CURATOR_SOURCE_ID } from '../../db/membership.js';
import { refuseAskedStanding, writeConditions, type SourcedDate, type SourcedPeriod } from '../../db/placePeriodsWriter.js';

/** Why an act writes nothing, as the curator reads it. */
export interface DatedFactRefusal { status: 400 | 409; error: string }

/** The act as the place's history names it: the period before, absent on an add, and after, absent on a removal. */
export interface DatedFactMove { act: DatedFactAct; was?: SourcedPeriod; now?: SourcedPeriod }

export interface DatedFactRule {
  /** "ruin", "span not in worship": what a refusal calls one period. */
  one: string;
  action: Extract<CurationLogAction, 'ruin_changed' | 'worship_changed'>;
  /** Whether a period may be added on a place offered in these kinds. */
  addable(kindIds: readonly number[]): boolean;
  /** Why a place offered in these kinds does not take the act, or null. */
  barred(act: DatedFactAct, kindIds: readonly number[]): DatedFactRefusal | null;
  /**
   * Write the list as the curator's, with what moves with it, and what of
   * that the log names; or why it was not written.
   */
  write(client: PoolClient, lock: LockedExperience, periods: readonly SourcedPeriod[], curatorId: number):
  Promise<{ refusal: DatedFactRefusal } | { moved: Record<string, unknown> }>;
  /** The act as the log's `details` keep it, the note aside. */
  logged(move: DatedFactMove): Record<string, unknown>;
}

const refusal = (status: 400 | 409, error: string) => ({ refusal: { status, error } });

/** What a curator reads for each fault a condition's rule finds (`conditionsFault`), keyed by the rule's own words. */
function conditionFaultWords(fault: string, one: string): string {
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
function loggedDays(period: SourcedPeriod | undefined) {
  const day = (d: SourcedDate | null | undefined) => (d ? { year: d.year, month: d.month, day: d.day, span: d.span, circa: d.circa } : null);
  return { from: day(period?.from), until: day(period?.until) };
}

/**
 * A condition of the place (ADR-0267, ADR-0274): never an end, held within the
 * time the place stood. A dated ruin that spans a gap in the place's standing
 * closes it (`writeConditions`): the Church of Our Lady in Dresden, held as
 * gone from 1945 until 2005, stands from 1726 once a curator says it was in
 * ruins all that time, and a source's held view of its standing is settled
 * with it.
 */
const condition = (says: PlaceCondition, { one, action }: Pick<DatedFactRule, 'one' | 'action'>): DatedFactRule => ({
  one,
  action,
  addable: () => true,
  barred: () => null,
  async write(client, lock, periods, curatorId) {
    const written = await writeConditions(client, lock, says, periods, { sourceId: CURATOR_SOURCE_ID, decidedBy: curatorId });
    if ('fault' in written) return refusal(400, conditionFaultWords(written.fault, one));
    if (written.bridged) await refuseAskedStanding(client, lock, curatorId);
    return { moved: { bridged: written.bridged } };
  },
  logged: ({ act, was, now }) => ({ act, ...loggedDays(now ?? was), ...(act === 'change' ? { was: loggedDays(was) } : {}) }),
});

const inWorship = (kindIds: readonly number[]): boolean => kindIds.includes(PLACES_OF_WORSHIP_KIND_ID);

export const DATED_FACT_RULES: Readonly<Record<DatedFact, DatedFactRule>> = {
  ruined: condition(PLACE_RUINED, { one: 'ruin', action: 'ruin_changed' }),
  secular: {
    ...condition(PLACE_SECULAR, { one: 'span not in worship', action: 'worship_changed' }),
    addable: inWorship,
    // Only an add is bound to the kind: a span held on a place since taken out of it can still be dated or taken off.
    barred: (act, kindIds) => (act === 'add' && !inWorship(kindIds)
      ? { status: 409, error: 'Only a place in Places of worship can be not in worship. Nothing was saved. Add the place to Places of worship first' }
      : null),
  },
};
