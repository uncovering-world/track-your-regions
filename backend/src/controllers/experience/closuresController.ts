/**
 * A place's closures and seasons in the curate dialog (#2649, mock C7):
 * "Closed until 2027 (renovation, OpenStreetMap, confirmed by you on
 * 2 December)" [End this closure] [Correct…]; "Usually open from May to
 * September" [Correct…] [Remove]. A closure or a season is written only on a
 * curator's word (ADR-0217 decision 13): a yes on the proposal card
 * (`timeProposals.ts`), or one entered here by hand, and this ends, corrects or
 * removes it.
 *
 * Each may be of a named part of the place (#3378, ADR-0321): "Closed: the
 * inside of the pyramid" on the Pyramid of Menkaure. It is listed, corrected
 * and ended as the place's own, under the same scope, lock and log entry, and
 * marks no place.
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
import { correctSeason, removeSeason, writeSeason, type Season } from '../../db/seasonWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { latestDayOnEarth } from '@tyr/shared/lifetime';
import { endHasPassed, periodInForceSql } from './closureMarks.js';
import type { AnswerRefusal } from './lifecycleController.js';

/** The scope check every act here makes: a closure and a season, a part's too, are the place's and no kind's. */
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
      id: number; part: string | null; from_year: number | null; from_month: number | null; from_day: number | null;
      until_year: number | null; until_month: number | null; until_day: number | null; what: PlaceClosuresAndSeasons['closures'][number]['why'];
      in_force: boolean; ahead: boolean; osm_ref: string | null; opening_hours: string | null; layer_as_of: Date | null;
      decided_by_name: string | null; decided_by: number | null; decided_at: Date | null;
    }>(
      `SELECT x.id, x.part, x.from_year, x.from_month, x.from_day, x.until_year, x.until_month, x.until_day, x.what,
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
      id: number; part: string | null; from_month: number; until_month: number; shifts: boolean;
      osm_ref: string | null; opening_hours: string | null; layer_as_of: Date | null;
      decided_by_name: string | null; decided_by: number | null; decided_at: Date | null;
    }>(
      `SELECT x.id, x.part, x.from_month, x.until_month, x.shifts, ${read}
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
      part: row.part,
      from: day(row.from_year, row.from_month, row.from_day),
      until: day(row.until_year, row.until_month, row.until_day),
      why: row.what,
      inForce: row.in_force,
      ahead: row.ahead,
      ...provenance(row),
    })),
    seasons: seasons.rows.map((row) => ({
      id: row.id, part: row.part, fromMonth: row.from_month, untilMonth: row.until_month, shifts: row.shifts, ...provenance(row),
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
  add: 'That end comes before the closure begins. Choose another',
  end: 'It began after yesterday. Answer that it was never closed',
  correct: 'That end comes before the closure begins. Choose another',
} as const;

type ClosureChange = z.output<typeof closureChangeBodySchema>;
type SeasonChange = z.output<typeof seasonChangeBodySchema>;

/** A day a curator gave, as a period holds it. */
const given = (day: { year: number; month: number | null; day: number | null } | null): SourcedDate | null =>
  day && { ...day, span: null, circa: false, property: null, statement: null };

/** The closure a curator enters by hand (#3378): it was read from no proposal. */
export function closureEntered(body: Extract<ClosureChange, { act: 'add' }>): SourcedPeriod {
  const until = given(body.until);
  return { from: given(body.from), ended: until !== null, until, ending: null, what: body.why, part: body.part };
}

/**
 * The closure as the act leaves it: ended yesterday where the place reopened,
 * gone where it never was closed (null), or with the reason and end given, and
 * the part and the start where the curator gave them.
 */
export function closureAfter(current: SourcedPeriod, body: Exclude<ClosureChange, { act: 'add' }>): SourcedPeriod | null {
  if (body.act === 'end') return body.reasonCode === 'never-closed' ? null : { ...current, ended: true, until: yesterday() };
  const until = given(body.until);
  return {
    ...current, ended: until !== null, until, what: body.why,
    ...(body.from === undefined ? {} : { from: given(body.from) }),
    ...(body.part === undefined ? {} : { part: body.part }),
  };
}

/** The place's closure the act names, as it stands, and as the act leaves it: none before one is entered, none after one is taken off. */
async function closureActed(
  client: PoolClient, experienceId: number, body: ClosureChange,
): Promise<{ current: SourcedPeriod | null; next: SourcedPeriod | null } | null> {
  if (body.act === 'add') return { current: null, next: closureEntered(body) };
  const current = await closureAt(client, experienceId, body.closureId);
  return current && { current, next: closureAfter(current, body) };
}

const GONE_CLOSURE = 'That closure is no longer there. Reload to see it';

/** A day as a log entry keeps it. */
const loggedDay = (day: SourcedDate | null | undefined) => (day ? { year: day.year, month: day.month, day: day.day } : null);

/**
 * Enter a closure of the place or of a named part of it, or end or correct one.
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
    const acted = await closureActed(client, experienceId, body);
    if (!acted) return { status: 409, error: GONE_CLOSURE };
    const { current, next } = acted;
    if (body.act === 'add' && next?.until && endHasPassed(next.until)) {
      return { status: 400, error: 'That end has passed. Enter a closure that still holds or is still to come' };
    }
    let closureId = body.act === 'add' ? null : body.closureId;
    if (next === null) await removeClosure(client, lock, closureId!);
    else {
      const written = await writeClosure(client, lock, closureId, next, caller.id);
      if (!written) return { status: 409, error: GONE_CLOSURE };
      if ('fault' in written) return { status: 400, error: FAULT_WORDS[body.act] };
      closureId = written.id;
    }
    await logCurationAct(client, {
      experienceId, curatorId: caller.id, regionId, action: 'closure_changed', reasonCode: body.reasonCode,
      details: {
        act: body.act, closureId, part: (next ?? current)?.part ?? null,
        from: loggedDay((next ?? current)?.from), until: loggedDay(next?.until),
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
    ended: boolean; what: string | null; proposal_id: number | null; part: string | null;
  }>(
    `SELECT from_year, from_month, from_day, until_year, until_month, until_day, ended, what, proposal_id, part
       FROM place_periods WHERE experience_id = $1 AND kind_id IS NULL AND says = 'closed' AND id = $2`,
    [experienceId, closureId],
  );
  if (!row) return null;
  const day = (year: number | null, month: number | null, d: number | null): SourcedDate | null =>
    (year === null ? null : { year, month, day: d, span: null, circa: false, property: null, statement: null });
  return {
    from: day(row.from_year, row.from_month, row.from_day), ended: row.ended,
    until: day(row.until_year, row.until_month, row.until_day), ending: null, what: row.what, proposalId: row.proposal_id, part: row.part,
  };
}

interface HeldSeason { id: number; part: string | null }

/** What a second season of one part is refused for: the place holds one as a whole, and one for each part it names. */
function seasonTaken(held: readonly HeldSeason[], part: string | null, own?: number): string | null {
  const same = held.some((season) => season.id !== own && season.part?.toLowerCase() === part?.toLowerCase());
  if (!same) return null;
  return part === null ? 'This place already has a season. Correct that one' : 'That part already has a season. Correct that one';
}

/** Write what the act says of the place's seasons: the season it was of, or why it is refused. */
async function actOnSeason(
  client: PoolClient, lock: LockedExperience, body: SeasonChange, curatorId: number,
): Promise<{ id: number; part: string | null } | AnswerRefusal> {
  const { rows: held } = await client.query<HeldSeason>('SELECT id, part FROM place_seasons WHERE experience_id = $1', [lock.id]);
  const current = body.act === 'add' ? null : held.find((season) => season.id === body.seasonId);
  if (current === undefined) return { status: 409, error: 'That season is no longer there. Reload to see it' };
  if (body.act === 'remove') {
    await removeSeason(client, lock, body.seasonId);
    return { id: body.seasonId, part: current!.part };
  }
  const part = body.part === undefined ? current!.part : body.part;
  const taken = seasonTaken(held, part, current?.id);
  if (taken) return { status: 409, error: taken };
  const season: Season = { part, fromMonth: body.fromMonth, untilMonth: body.untilMonth, shifts: body.shifts };
  if (body.act === 'add') return { id: await writeSeason(client, lock, season, null, curatorId), part };
  await correctSeason(client, lock, body.seasonId, season, curatorId);
  return { id: body.seasonId, part };
}

/**
 * Enter a season of the place or of a named part of it, or correct or remove one.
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
    const acted = await actOnSeason(client, lock, body, caller.id);
    if ('error' in acted) return acted;
    await logCurationAct(client, {
      experienceId, curatorId: caller.id, regionId, action: 'season_changed', reasonCode: body.reasonCode,
      details: {
        act: body.act, seasonId: acted.id, part: acted.part,
        ...(body.act !== 'remove' ? { fromMonth: body.fromMonth, untilMonth: body.untilMonth, shifts: body.shifts } : {}),
        note: body.note ?? null,
      },
    });
    return null;
  });
}
