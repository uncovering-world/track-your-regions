/**
 * A place's ruins in the curate dialog's Dates section (#3135, ADR-0267):
 * "In ruins since 22 November 1943 (set by a curator)" [Change…] [Remove];
 * [It stood in ruins…]. A ruin is a condition of the place, never an end: the
 * place stands, in every kind it is offered in. The list a curator changes here
 * becomes their own, and a dated ruin that spans a gap in the place's standing
 * closes it (`writeConditions`): the Church of Our Lady in Dresden, held as gone
 * from 1945 until 2005, stands from 1726 once a curator says it was in ruins
 * all that time, and a source's held view of its standing is settled with it.
 */

import { PLACE_RUINED } from '@tyr/shared/lifetime';
import type { z } from 'zod/v4';
import type { ClosuresChanged, PlaceRuins } from '../../api/responses/periods.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { Refusal } from '../../middleware/errorHandler.js';
import { loggedRegion } from '../../middleware/auth.js';
import type { idParamSchema, ruinChangeBodySchema } from '../../types/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import {
  conditionsOf, refuseAskedStanding, writeConditions, type HeldCondition, type SourcedDate, type SourcedPeriod,
} from '../../db/placePeriodsWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { sourcedDay } from './kindListingController.js';
import { placeScope } from './pastPositionsController.js';
import { CURATOR_SOURCE_ID } from '../../db/membership.js';

type RuinChange = z.output<typeof ruinChangeBodySchema>;

/** What a curator reads for each fault the ruins rule finds (`conditionsFault`), keyed by the rule's own words. */
const RUIN_FAULT_WORDS: Readonly<Record<string, string>> = {
  'it ends before it starts': 'That ruin ends before it starts. Choose other dates',
  'a period that has not ended is followed by another':
    'A ruin that has not ended would come before another. End the earlier ruin first, or choose other dates',
  'two periods overlap': 'Those dates overlap another ruin. Choose other dates',
  'it lies outside the time the place stood': 'Those dates fall outside the time the place stood. Choose other dates',
  'it lies in the future': 'Those dates lie ahead. Choose a day up to today',
  'it begins on a day still ahead and has ended': 'Those dates lie ahead. Choose a day up to today',
};

/** The refusal a curator reads for a fault, and a general one for a fault with no words of its own. */
function ruinRefusal(fault: string): string {
  return RUIN_FAULT_WORDS[fault] ?? 'Those dates do not fit the place\'s other dates. Choose other dates';
}

/**
 * The place's ruins, each with whose word it is.
 * GET /api/experiences/:id/ruins
 */
export async function getPlaceRuins(
  { params: { id: experienceId }, caller }: { params: z.output<typeof idParamSchema>; caller: Express.User },
): Promise<PlaceRuins> {
  await placeScope(experienceId, caller);
  const held = await conditionsOf(pool, experienceId, PLACE_RUINED);
  const { rows: sources } = await pool.query<{ id: number; name: string }>(
    'SELECT id, name FROM experience_sources WHERE id = ANY($1::int[])', [held.map((one) => one.sourceId)],
  );
  return {
    ruins: held.map((one) => {
      const { from, ended, until, ending } = one.period;
      return { id: one.id, period: { from, ended, until, ending }, source: sources.find((source) => source.id === one.sourceId)?.name ?? 'Curators' };
    }),
  };
}

/** The ruin an act writes: from its first day, open while `until` is null. */
const ruinOf = (body: Extract<RuinChange, { act: 'add' | 'change' }>): SourcedPeriod => {
  const until = sourcedDay(body.until);
  return { from: sourcedDay(body.from), ended: until !== null, until, ending: null, what: null };
};

/** The list as the act leaves it, or null where the ruin it names is gone. */
export function ruinsAfter(held: readonly HeldCondition[], body: RuinChange): SourcedPeriod[] | null {
  if (body.act === 'add') return [...held.map((one) => one.period), ruinOf(body)];
  if (!held.some((one) => one.id === body.ruinId)) return null;
  if (body.act === 'remove') return held.filter((one) => one.id !== body.ruinId).map((one) => one.period);
  return held.map((one) => (one.id === body.ruinId ? keptEnds(one.period, ruinOf(body)) : one.period));
}

/**
 * A changed ruin keeping each end the curator left as it was: the form sends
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

/** The ruin the act added, changed or took off, as the place's history names it: its days, before and after. */
export function changedRuin(held: readonly HeldCondition[], body: RuinChange): Record<string, unknown> {
  const day = (period: SourcedPeriod | undefined, end: 'from' | 'until') => {
    const d = period?.[end];
    return d ? { year: d.year, month: d.month, day: d.day, span: d.span, circa: d.circa } : null;
  };
  const before = body.act === 'add' ? undefined : held.find((one) => one.id === body.ruinId)?.period;
  const sent = body.act === 'remove' ? undefined : ruinOf(body);
  // A change names the ruin as written, an end it left as it was with its precision (`keptEnds`).
  const after = sent && before ? keptEnds(before, sent) : sent;
  return {
    act: body.act,
    from: day(after ?? before, 'from'), until: day(after ?? before, 'until'),
    ...(body.act === 'change' ? { was: { from: day(before, 'from'), until: day(before, 'until') } } : {}),
  };
}

/**
 * Add a ruin, date or end one, or take one off.
 * POST /api/experiences/:id/ruins
 */
export async function changePlaceRuin(
  { params: { id: experienceId }, body, caller }: {
    params: z.output<typeof idParamSchema>; body: RuinChange; caller: Express.User;
  },
): Promise<ClosuresChanged> {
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
    const held = await conditionsOf(client, experienceId, PLACE_RUINED);
    const next = ruinsAfter(held, body);
    if (!next) return await refuse(409, 'That ruin is no longer there. Reload to see it');
    const written = await writeConditions(client, locked.lock, PLACE_RUINED, next, { sourceId: CURATOR_SOURCE_ID, decidedBy: caller.id });
    if ('fault' in written) return await refuse(400, ruinRefusal(written.fault));
    // A gap the ruin closed is the curator's word on the place's standing, which settles a source's view held back.
    if (written.bridged) await refuseAskedStanding(client, locked.lock, caller.id);
    await logCurationAct(client, {
      experienceId, curatorId: caller.id, regionId, action: 'ruin_changed', reasonCode: body.reasonCode,
      details: { ...changedRuin(held, body), bridged: written.bridged, note: body.note ?? null },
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
