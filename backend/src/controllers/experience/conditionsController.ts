/**
 * A place's conditions in the curate dialog's Dates section: its ruins (#3135,
 * ADR-0267), "In ruins since 22 November 1943 (set by a curator)" [Change…]
 * [Remove], [It stood in ruins…]; and its spans not in worship (#3254,
 * ADR-0274), "Not in worship since 1958" [Change…] [Remove], [It was not in
 * worship…]. A condition is never an end: the place stands, in every kind it
 * is offered in, and keeps its type. The list a curator changes here becomes
 * their own, which a run keeps. A dated ruin that spans a gap in the place's
 * standing closes it (`writeConditions`): the Church of Our Lady in Dresden,
 * held as gone from 1945 until 2005, stands from 1726 once a curator says it
 * was in ruins all that time, and a source's held view of its standing is
 * settled with it. A span not in worship closes none, and is added only on a
 * place offered in Places of worship, the place the row offers it on: a
 * museum that never held services is refused.
 */

import { PLACE_RUINED, PLACE_SECULAR, PLACES_OF_WORSHIP_KIND_ID, type PlaceCondition as Condition } from '@tyr/shared/lifetime';
import type { CurationLogAction } from '@tyr/shared/curationLog';
import type { PoolClient } from 'pg';
import type { z } from 'zod/v4';
import type { ClosuresChanged, PlaceCondition } from '../../api/responses/periods.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { Refusal } from '../../middleware/errorHandler.js';
import { loggedRegion } from '../../middleware/auth.js';
import type { ConditionChange, idParamSchema, notInWorshipChangeBodySchema, ruinChangeBodySchema } from '../../types/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import {
  conditionsOf, refuseAskedStanding, writeConditions, type HeldCondition, type SourcedDate, type SourcedPeriod,
} from '../../db/placePeriodsWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { sourcedDay } from './kindListingController.js';
import { placeScope } from './pastPositionsController.js';
import { CURATOR_SOURCE_ID, placeOfferedInKindSql } from '../../db/membership.js';

/** What a curator reads of each condition: what one period is called, and the act its change is logged as. */
interface ConditionTerms {
  /** "That ruin", "That span not in worship": what a refusal names. */
  one: string;
  action: Extract<CurationLogAction, 'ruin_changed' | 'worship_changed'>;
  /**
   * The kind a place must be offered in for a period to be added, as the
   * Dates row offers the add (`placeOfferedInKindSql`), with the refusal a
   * curator reads on any other place; none where every place takes one.
   */
  onlyIn?: { kindId: number; refusal: string };
}

const TERMS: Readonly<Record<Condition, ConditionTerms>> = {
  [PLACE_RUINED]: { one: 'ruin', action: 'ruin_changed' },
  [PLACE_SECULAR]: {
    one: 'span not in worship',
    action: 'worship_changed',
    onlyIn: {
      kindId: PLACES_OF_WORSHIP_KIND_ID,
      refusal: 'Only a place in Places of worship can be not in worship. Nothing was saved. Add the place to Places of worship first',
    },
  },
};

/** The place is offered in the kind, read under the place's lock. */
async function offeredIn(client: PoolClient, experienceId: number, kindId: number): Promise<boolean> {
  const { rows } = await client.query<{ offered: boolean }>(
    `SELECT ${placeOfferedInKindSql('e', '$2')} AS offered FROM experiences e WHERE e.id = $1`, [experienceId, kindId],
  );
  return rows[0]?.offered === true;
}

/** What a curator reads for each fault the condition's rule finds (`conditionsFault`), keyed by the rule's own words. */
function conditionRefusal(fault: string, { one }: ConditionTerms): string {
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

/**
 * The place's ruins, or its spans not in worship, each with whose word it is.
 * GET /api/experiences/:id/ruins, GET /api/experiences/:id/not-in-worship
 */
async function getPlaceCondition(
  says: Condition, { params: { id: experienceId }, caller }: { params: z.output<typeof idParamSchema>; caller: Express.User },
): Promise<PlaceCondition> {
  await placeScope(experienceId, caller);
  const held = await conditionsOf(pool, experienceId, says);
  const { rows: sources } = await pool.query<{ id: number; name: string }>(
    'SELECT id, name FROM experience_sources WHERE id = ANY($1::int[])', [held.map((one) => one.sourceId)],
  );
  return {
    periods: held.map((one) => {
      const { from, ended, until, ending } = one.period;
      return { id: one.id, period: { from, ended, until, ending }, source: sources.find((source) => source.id === one.sourceId)?.name ?? 'Curators' };
    }),
  };
}

export const getPlaceRuins = (request: Parameters<typeof getPlaceCondition>[1]) => getPlaceCondition(PLACE_RUINED, request);
export const getPlaceNotInWorship = (request: Parameters<typeof getPlaceCondition>[1]) => getPlaceCondition(PLACE_SECULAR, request);

/** The period an act writes: from its first day, open while `until` is null. */
const periodOf = (body: Extract<ConditionChange, { act: 'add' | 'change' }>): SourcedPeriod => {
  const until = sourcedDay(body.until);
  return { from: sourcedDay(body.from), ended: until !== null, until, ending: null, what: null };
};

/** The list as the act leaves it, or null where the period it names is gone. */
export function conditionAfter(held: readonly HeldCondition[], body: ConditionChange): SourcedPeriod[] | null {
  if (body.act === 'add') return [...held.map((one) => one.period), periodOf(body)];
  if (!held.some((one) => one.id === body.periodId)) return null;
  if (body.act === 'remove') return held.filter((one) => one.id !== body.periodId).map((one) => one.period);
  return held.map((one) => (one.id === body.periodId ? keptEnds(one.period, periodOf(body)) : one.period));
}

/**
 * A changed period keeping each end the curator left as it was: the form sends
 * a day as its year, month and day, so an end held around 1700, or one a
 * source stated, would otherwise come back exact and without its citation.
 * An end sent with another year, month or day is the curator's.
 */
function keptEnds(held: SourcedPeriod, sent: SourcedPeriod): SourcedPeriod {
  const same = (a: SourcedDate | null, b: SourcedDate | null) => (a === null || b === null
    ? a === b
    : a.year === b.year && (a.month ?? null) === (b.month ?? null) && (a.day ?? null) === (b.day ?? null));
  return {
    ...sent,
    from: same(held.from, sent.from) ? held.from : sent.from,
    until: sent.ended && held.ended && same(held.until, sent.until) ? held.until : sent.until,
  };
}

/** The period the act added, changed or took off, as the place's history names it: its days, before and after. */
export function changedPeriod(held: readonly HeldCondition[], body: ConditionChange): Record<string, unknown> {
  const day = (period: SourcedPeriod | undefined, end: 'from' | 'until') => {
    const d = period?.[end];
    return d ? { year: d.year, month: d.month, day: d.day, span: d.span, circa: d.circa } : null;
  };
  const before = body.act === 'add' ? undefined : held.find((one) => one.id === body.periodId)?.period;
  const sent = body.act === 'remove' ? undefined : periodOf(body);
  // A change names the period as written, an end it left as it was with its precision (`keptEnds`).
  const after = sent && before ? keptEnds(before, sent) : sent;
  return {
    act: body.act,
    from: day(after ?? before, 'from'), until: day(after ?? before, 'until'),
    ...(body.act === 'change' ? { was: { from: day(before, 'from'), until: day(before, 'until') } } : {}),
  };
}

/**
 * Add a period of the condition, date or end one, or take one off.
 * POST /api/experiences/:id/ruins, POST /api/experiences/:id/not-in-worship
 */
async function changePlaceCondition(
  says: Condition,
  { params: { id: experienceId }, body, caller }: { params: z.output<typeof idParamSchema>; body: ConditionChange; caller: Express.User },
): Promise<ClosuresChanged> {
  const terms = TERMS[says];
  const { logRegionId } = await placeScope(experienceId, caller);
  const regionId = await loggedRegion(caller, experienceId, body.regionId, logRegionId);
  const client = await pool.connect();
  let unusable: Error | undefined;
  const refuse = async (status: number, error: string): Promise<never> => {
    unusable = await rollbackQuietly(client);
    throw new Refusal(status, { error });
  };
  try {
    await client.query('BEGIN');
    const locked = await lockExperience(client, experienceId);
    if (!locked) return await refuse(404, 'Experience not found');
    // Only an add is bound to the kind: a span held on a place since taken out of it can still be dated or taken off.
    if (terms.onlyIn && body.act === 'add' && !(await offeredIn(client, experienceId, terms.onlyIn.kindId))) {
      return await refuse(409, terms.onlyIn.refusal);
    }
    const held = await conditionsOf(client, experienceId, says);
    const next = conditionAfter(held, body);
    if (!next) return await refuse(409, `That ${terms.one} is no longer there. Reload to see it`);
    const written = await writeConditions(client, locked.lock, says, next, { sourceId: CURATOR_SOURCE_ID, decidedBy: caller.id });
    if ('fault' in written) return await refuse(400, conditionRefusal(written.fault, terms));
    // A gap a ruin closed is the curator's word on the place's standing, which settles a source's view held back.
    if (written.bridged) await refuseAskedStanding(client, locked.lock, caller.id);
    await logCurationAct(client, {
      experienceId, curatorId: caller.id, regionId, action: terms.action, reasonCode: body.reasonCode,
      details: { ...changedPeriod(held, body), bridged: written.bridged, note: body.note ?? null },
    });
    await client.query('COMMIT');
    return { experienceId };
  } catch (error) {
    if (!(error instanceof Refusal)) unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}

type ChangeRequest<Body> = { params: z.output<typeof idParamSchema>; body: Body; caller: Express.User };

export const changePlaceRuin = (request: ChangeRequest<z.output<typeof ruinChangeBodySchema>>) => changePlaceCondition(PLACE_RUINED, request);
export const changePlaceNotInWorship = (request: ChangeRequest<z.output<typeof notInWorshipChangeBodySchema>>) =>
  changePlaceCondition(PLACE_SECULAR, request);
