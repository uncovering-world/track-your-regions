/**
 * A place's closures and seasons in the curate dialog (#2649, mock C7):
 * "Closed until 2027 (renovation, OpenStreetMap, confirmed by you on
 * 2 December)" [End this closure] [Correct…]; "Usually open from May to
 * September" [Correct…] [Remove]. A closure or a season is written only on a
 * curator's word (ADR-0217 decision 13): the proposal card writes the first
 * (`timeProposals.ts`), and this ends, corrects or removes it.
 *
 * Ending a closure because the place reopened closes it yesterday, so the
 * record stays and the mark goes; ending one that never was takes it off.
 */

import type { PoolClient } from 'pg';
import type { z } from 'zod/v4';
import type { ClosuresChanged, PlaceClosuresAndSeasons } from '../../api/responses/periods.js';
import { actorNameSql } from '../../db/actorName.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { createError, notFound, Refusal } from '../../middleware/errorHandler.js';
import { loggedRegion } from '../../middleware/auth.js';
import type { closureChangeBodySchema, idParamSchema, seasonChangeBodySchema } from '../../types/index.js';
import { answeredSourceId, resolveExperienceScope } from './experienceScope.js';
import { lockExperience, type LockedExperience } from '../../db/experienceWriter.js';
import { removeClosure, writeClosure, type SourcedDate, type SourcedPeriod } from '../../db/placePeriodsWriter.js';
import { correctSeason, removeSeason } from '../../db/seasonWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { latestDayOnEarth } from '@tyr/shared/lifetime';
import { periodInForceSql } from './closureMarks.js';
import type { AnswerRefusal } from './lifecycleController.js';

/** The scope check every act here makes: a closure and a season are the place's as a whole. */
async function placeScope(experienceId: number, caller: Express.User): Promise<{ logRegionId: number | null }> {
  const sourceId = await answeredSourceId(experienceId, undefined, 'named');
  if (sourceId === null) throw notFound('Experience not found');
  const { permitted, logRegionId } = await resolveExperienceScope(caller.id, caller.role, experienceId, sourceId);
  if (!permitted) throw createError('You do not have curator permissions for this experience', 403);
  return { logRegionId };
}

const iso = (date: Date | null): string | null => date?.toISOString() ?? null;

/**
 * The place's closures and seasons, each with where it was read and who
 * confirmed it.
 * GET /api/experiences/:id/closures
 */
export async function getPlaceClosures(
  { params: { id: experienceId }, caller }: { params: z.output<typeof idParamSchema>; caller: Express.User },
): Promise<PlaceClosuresAndSeasons> {
  await placeScope(experienceId, caller);
  const read = `p.osm_ref, p.opening_hours, p.layer_as_of, ${actorNameSql('x.decided_at IS NOT NULL')} AS decided_by_name,
    x.decided_by, x.decided_at`;
  const [closures, seasons] = await Promise.all([
    pool.query<{
      id: number; from_year: number | null; from_month: number | null; from_day: number | null;
      until_year: number | null; until_month: number | null; until_day: number | null; what: PlaceClosuresAndSeasons['closures'][number]['why'];
      in_force: boolean; ahead: boolean; osm_ref: string | null; opening_hours: string | null; layer_as_of: Date | null;
      decided_by_name: string | null; decided_by: number | null; decided_at: Date | null;
    }>(
      `SELECT x.id, x.from_year, x.from_month, x.from_day, x.until_year, x.until_month, x.until_day, x.what,
              (${periodInForceSql('x')}) AS in_force,
              (x.from_first IS NOT NULL AND x.from_first > current_day_index()) AS ahead, ${read}
         FROM place_periods x
         LEFT JOIN experience_time_proposals p ON p.id = x.proposal_id
         LEFT JOIN users u ON u.id = x.decided_by
        WHERE x.experience_id = $1 AND x.kind_id IS NULL AND x.says = 'closed'
        ORDER BY x.ordinal DESC`,
      [experienceId],
    ),
    pool.query<{
      id: number; from_month: number; until_month: number; shifts: boolean;
      osm_ref: string | null; opening_hours: string | null; layer_as_of: Date | null;
      decided_by_name: string | null; decided_by: number | null; decided_at: Date | null;
    }>(
      `SELECT x.id, x.from_month, x.until_month, x.shifts, ${read}
         FROM place_seasons x
         LEFT JOIN experience_time_proposals p ON p.id = x.proposal_id
         LEFT JOIN users u ON u.id = x.decided_by
        WHERE x.experience_id = $1
        ORDER BY x.id`,
      [experienceId],
    ),
  ]);
  const day = (year: number | null, month: number | null, d: number | null): SourcedDate | null =>
    (year === null ? null : { year, month, day: d, span: null, circa: false, property: null, statement: null });
  const provenance = (row: { osm_ref: string | null; opening_hours: string | null; layer_as_of: Date | null;
    decided_by_name: string | null; decided_by: number | null; decided_at: Date | null; }) => ({
    readFrom: row.osm_ref === null || row.opening_hours === null || row.layer_as_of === null
      ? null
      : { osmRef: row.osm_ref, openingHours: row.opening_hours, layerAsOf: row.layer_as_of.toISOString() },
    decidedBy: row.decided_by_name,
    decidedByYou: row.decided_by === caller.id,
    decidedAt: iso(row.decided_at),
  });
  return {
    closures: closures.rows.map((row) => ({
      id: row.id,
      from: day(row.from_year, row.from_month, row.from_day),
      until: day(row.until_year, row.until_month, row.until_day),
      why: row.what,
      inForce: row.in_force,
      ahead: row.ahead,
      ...provenance(row),
    })),
    seasons: seasons.rows.map((row) => ({
      id: row.id, fromMonth: row.from_month, untilMonth: row.until_month, shifts: row.shifts, ...provenance(row),
    })),
  };
}

/** Run `act` under the place's lock in one transaction, answering its refusal or the place's id. */
async function underLock(
  experienceId: number,
  act: (client: PoolClient, lock: LockedExperience) => Promise<AnswerRefusal | null>,
): Promise<ClosuresChanged> {
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    const locked = await lockExperience(client, experienceId);
    const refusal = locked ? await act(client, locked.lock) : { status: 404, error: 'Experience not found' };
    if (refusal) {
      unusable = await rollbackQuietly(client);
      const { status, ...payload } = refusal;
      throw new Refusal(status, payload);
    }
    await client.query('COMMIT');
    return { experienceId };
  } catch (error) {
    if (!(error instanceof Refusal)) unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}

/** Yesterday, as a closure that ended because the place reopened today ends. */
function yesterday(): SourcedDate {
  const today = latestDayOnEarth(new Date());
  const day = new Date(Date.UTC(today.year, today.month - 1, today.day - 1));
  return {
    year: day.getUTCFullYear(), month: day.getUTCMonth() + 1, day: day.getUTCDate(),
    span: null, circa: false, property: null, statement: null,
  };
}

/** What a closure the writer refuses is told, by the act. */
const FAULT_WORDS = {
  end: 'It began after yesterday. Answer that it was never closed',
  correct: 'That end comes before the closure begins. Choose another',
} as const;

/**
 * The closure as the act leaves it: ended yesterday where the place reopened,
 * gone where it never was closed (null), or with the reason and end given.
 */
export function closureAfter(current: SourcedPeriod, body: z.output<typeof closureChangeBodySchema>): SourcedPeriod | null {
  if (body.act === 'end') return body.reasonCode === 'never-closed' ? null : { ...current, ended: true, until: yesterday() };
  const until = body.until && { ...body.until, span: null, circa: false, property: null, statement: null };
  return { ...current, ended: until !== null, until, what: body.why };
}

/**
 * End or correct one of the place's closures.
 * POST /api/experiences/:id/closures
 */
export async function changePlaceClosure(
  { params: { id: experienceId }, body, caller }: {
    params: z.output<typeof idParamSchema>; body: z.output<typeof closureChangeBodySchema>; caller: Express.User;
  },
): Promise<ClosuresChanged> {
  const { logRegionId } = await placeScope(experienceId, caller);
  const regionId = await loggedRegion(caller, experienceId, body.regionId, logRegionId);
  return underLock(experienceId, async (client, lock) => {
    const current = await closureAt(client, experienceId, body.closureId);
    if (!current) return { status: 409, error: 'That closure is no longer there. Reload to see it' };
    const next = closureAfter(current, body);
    if (next === null) await removeClosure(client, lock, body.closureId);
    else {
      const written = await writeClosure(client, lock, body.closureId, next, caller.id);
      if (!written) return { status: 409, error: 'That closure is no longer there. Reload to see it' };
      if ('fault' in written) return { status: 400, error: FAULT_WORDS[body.act] };
    }
    await logCurationAct(client, {
      experienceId, curatorId: caller.id, regionId, action: 'closure_changed', reasonCode: body.reasonCode,
      details: {
        act: body.act, closureId: body.closureId,
        until: next?.until ? { year: next.until.year, month: next.until.month, day: next.until.day } : null,
        why: next?.what ?? null, removed: next === null, note: body.note ?? null,
      },
    });
    return null;
  });
}

/** The place's closure `closureId` as the writer takes it, with the proposal it keeps. */
async function closureAt(client: PoolClient, experienceId: number, closureId: number): Promise<SourcedPeriod | null> {
  const { rows: [row] } = await client.query<{
    from_year: number | null; from_month: number | null; from_day: number | null;
    until_year: number | null; until_month: number | null; until_day: number | null;
    ended: boolean; what: string | null; proposal_id: number | null;
  }>(
    `SELECT from_year, from_month, from_day, until_year, until_month, until_day, ended, what, proposal_id
       FROM place_periods WHERE experience_id = $1 AND kind_id IS NULL AND says = 'closed' AND id = $2`,
    [experienceId, closureId],
  );
  if (!row) return null;
  const day = (year: number | null, month: number | null, d: number | null): SourcedDate | null =>
    (year === null ? null : { year, month, day: d, span: null, circa: false, property: null, statement: null });
  return {
    from: day(row.from_year, row.from_month, row.from_day), ended: row.ended,
    until: day(row.until_year, row.until_month, row.until_day), ending: null, what: row.what, proposalId: row.proposal_id,
  };
}

/**
 * Correct or remove one of the place's seasons.
 * POST /api/experiences/:id/seasons
 */
export async function changePlaceSeason(
  { params: { id: experienceId }, body, caller }: {
    params: z.output<typeof idParamSchema>; body: z.output<typeof seasonChangeBodySchema>; caller: Express.User;
  },
): Promise<ClosuresChanged> {
  const { logRegionId } = await placeScope(experienceId, caller);
  const regionId = await loggedRegion(caller, experienceId, body.regionId, logRegionId);
  return underLock(experienceId, async (client, lock) => {
    const changed = body.act === 'remove'
      ? await removeSeason(client, lock, body.seasonId)
      : await correctSeason(client, lock, body.seasonId, { fromMonth: body.fromMonth, untilMonth: body.untilMonth, shifts: body.shifts }, caller.id);
    if (!changed) return { status: 409, error: 'That season is no longer there. Reload to see it' };
    await logCurationAct(client, {
      experienceId, curatorId: caller.id, regionId, action: 'season_changed', reasonCode: body.reasonCode,
      details: {
        act: body.act, seasonId: body.seasonId,
        ...(body.act === 'correct' ? { fromMonth: body.fromMonth, untilMonth: body.untilMonth, shifts: body.shifts } : {}),
        note: body.note ?? null,
      },
    });
    return null;
  });
}
