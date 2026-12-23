/**
 * A place's past positions in the curate dialog's Dates section (#2893):
 * "Stood earlier at 37.9369, 58.3800, Ashgabat, from 12 Dec 1998 until 2010
 * (Wikidata, confirmed by you)" [Remove]; [Add an earlier site…]. A position is
 * written only on a curator's word: the review card writes a source's view
 * (`heldPeriods.ts`), and this adds one by hand or takes one off. The list a
 * curator changes here becomes their own, which a run keeps and asks about.
 */

import type { z } from 'zod/v4';
import type { ClosuresChanged, PlacePastPositions } from '../../api/responses/periods.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { CURATOR_SOURCE_ID, MEMBERSHIPS } from '../../db/membership.js';
import { createError, notFound, Refusal } from '../../middleware/errorHandler.js';
import { loggedRegion } from '../../middleware/auth.js';
import type { idParamSchema, pastPositionChangeBodySchema } from '../../types/index.js';
import { answeredSourceId, resolveExperienceScope } from './experienceScope.js';
import { lockExperience } from '../../db/experienceWriter.js';
import {
  pastPositionsOf, refuseRecordedPositions, writePastPositions, type SourcedDate, type SourcedPeriod,
} from '../../db/placePeriodsWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { positionOrder } from '@tyr/shared/lifetime';
import { regionsHoldingPoints } from '../../services/sync/regionAssignmentService.js';
import { sourcedDay } from './kindListingController.js';
import { PAST_POSITION_REFUSED } from './heldPeriods.js';

type PastPositionChange = z.output<typeof pastPositionChangeBodySchema>;

/** The place's membership in a kind, by its id; null where the place holds none there. */
async function membershipInKind(experienceId: number, kindId: number): Promise<number | null> {
  const { rows: [row] } = await pool.query<{ id: number }>(
    `SELECT m.id FROM ${MEMBERSHIPS} m WHERE m.experience_id = $1 AND m.kind_id = $2`, [experienceId, kindId],
  );
  return row?.id ?? null;
}

/**
 * The scope check every act here makes, a dated fact's (`datedFactsController.ts`) and a standing's
 * (`standingController.ts`): where, how and whether a place stood is the place's as a whole, and what
 * names a kind is that kind's source's.
 */
export async function placeScope(experienceId: number, caller: Express.User, kindId?: number | null): Promise<{ logRegionId: number | null }> {
  const membershipId = kindId == null ? undefined : await membershipInKind(experienceId, kindId);
  if (membershipId === null) throw notFound('The place is not offered in that kind');
  const sourceId = await answeredSourceId(experienceId, membershipId, 'named');
  if (sourceId === null) throw notFound('Experience not found');
  // A kind's membership taken from the place since it was read: never the place's scope instead.
  if (membershipId !== undefined && sourceId === 'place') throw notFound('The place is not offered in that kind');
  const { permitted, logRegionId } = await resolveExperienceScope(caller.id, caller.role, experienceId, sourceId);
  if (!permitted) throw createError('You do not have curator permissions for this experience', 403);
  return { logRegionId };
}

/**
 * The place's past positions, each with the region a reader finds its site in
 * and whose word it is.
 * GET /api/experiences/:id/past-positions
 */
export async function getPlacePastPositions(
  { params: { id: experienceId }, caller }: { params: z.output<typeof idParamSchema>; caller: Express.User },
): Promise<PlacePastPositions> {
  await placeScope(experienceId, caller);
  const held = await pastPositionsOf(pool, experienceId);
  const { rows: [here] } = await pool.query<{ lat: number | null; lon: number | null }>(
    'SELECT ST_Y(pin) AS lat, ST_X(pin) AS lon FROM experiences WHERE id = $1', [experienceId],
  );
  const today = here && here.lat !== null && here.lon !== null ? { lat: here.lat, lon: here.lon } : null;
  const { rows: sources } = await pool.query<{ id: number; name: string }>(
    'SELECT id, name FROM experience_sources WHERE id = ANY($1::int[])', [held.map((one) => one.sourceId)],
  );
  const placed = await regionsHoldingPoints([
    ...held.flatMap((one, k) => (one.period.at ? [{ id: k + 1, ...one.period.at }] : [])),
    ...(today ? [{ id: 0, ...today }] : []),
  ]);
  const regionOf = (id: number) => placed.find((hit) => hit.pointId === id)?.region ?? null;
  return {
    positions: held.map((one, k) => {
      const { at, from, ended, until, ending } = one.period;
      return {
        id: one.id,
        period: {
          from, ended, until, ending,
          ...(at ? { at: { latitude: at.lat, longitude: at.lon, region: regionOf(k + 1) } } : {}),
        },
        source: sources.find((source) => source.id === one.sourceId)?.name ?? 'Curators',
      };
    }),
    today: today ? { latitude: today.lat, longitude: today.lon, region: regionOf(0) } : null,
  };
}

/** The list as the act leaves it, in time order, or null where the position to take off is gone. */
export function positionsAfter(held: readonly { id: number; period: SourcedPeriod }[], body: PastPositionChange): SourcedPeriod[] | null {
  if (body.act === 'remove') {
    if (!held.some((one) => one.id === body.positionId)) return null;
    return held.filter((one) => one.id !== body.positionId).map((one) => one.period);
  }
  const added: SourcedPeriod = {
    from: sourcedDay(body.from), ended: true, until: sourcedDay(body.until), ending: null, what: null,
    at: { lat: body.latitude, lon: body.longitude },
  };
  return [...held.map((one) => one.period), added]
    .sort(positionOrder);
}

/** The site the act added or took off, as the place's history names it: its point and its days. */
function changedSite(held: readonly { id: number; period: SourcedPeriod }[], body: PastPositionChange): Record<string, unknown> {
  if (body.act === 'add') {
    return { act: 'add', latitude: body.latitude, longitude: body.longitude, from: body.from, until: body.until };
  }
  const { at, from, until } = held.find((one) => one.id === body.positionId)!.period;
  // Its span and circa too: a site the source dated to the 1960s is named as the 1960s, not as 1960.
  const day = (d: SourcedDate | null) => (d ? { year: d.year, month: d.month, day: d.day, span: d.span, circa: d.circa } : null);
  return { act: 'remove', latitude: at?.lat ?? null, longitude: at?.lon ?? null, from: day(from), until: day(until) };
}

/**
 * Add a site the place stood at, or take one off.
 * POST /api/experiences/:id/past-positions
 */
export async function changePlacePastPosition(
  { params: { id: experienceId }, body, caller }: {
    params: z.output<typeof idParamSchema>; body: PastPositionChange; caller: Express.User;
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
    const held = await pastPositionsOf(client, experienceId);
    const next = positionsAfter(held, body);
    if (!next) return await refuse(409, 'That site is no longer there. Reload to see it');
    if (await writePastPositions(client, locked.lock, next, { sourceId: CURATOR_SOURCE_ID, decidedBy: caller.id })) {
      return await refuse(400, PAST_POSITION_REFUSED);
    }
    await refuseRecordedPositions(client, locked.lock, caller.id);
    await logCurationAct(client, {
      experienceId, curatorId: caller.id, regionId, action: 'past_position_changed', reasonCode: body.reasonCode,
      details: { ...changedSite(held, body), note: body.note ?? null },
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
