/**
 * A curator's word on whether a place still stands (ADR-0217 decision 5,
 * #2649): gone, on a day or none and told how, or standing again. Whether its
 * sources still list it is the listing verdict's (`lifecycleController.ts`);
 * the two share nothing but the lock.
 *
 * The answer is a write of the place's standing periods as the curator's
 * (`setPlaceStanding`), so a run that later reports another view keeps it and
 * asks on the review page (`services/sync/lifetimeWrites.ts`). Whether the
 * place is gone is derived from those periods (`experiences.gone`), never set.
 */

import type { PoolClient } from 'pg';
import type { z } from 'zod/v4';
import type { ExperienceStandingResult } from '../../api/responses/curation.js';
import type { PlaceStanding } from '../../api/responses/periods.js';
import { CURATOR_SOURCE_ID, MEMBERSHIPS } from '../../db/membership.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { createError, notFound, Refusal } from '../../middleware/errorHandler.js';
import { loggedRegion } from '../../middleware/auth.js';
import { standingReasons, type idParamSchema, type placeStandingBodySchema } from '../../types/index.js';
import { answeredSourceId, resolveExperienceScope } from './experienceScope.js';
import { sourcedDay } from './kindListingController.js';
import { lockExperience, type LockedExperience } from '../../db/experienceWriter.js';
import { heldPeriodsOf, refuseAskedStanding, setPlaceStanding, type PeriodEnd } from '../../db/placePeriodsWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import type { AnswerRefusal } from './lifecycleController.js';
import type { CurationReasonCode } from '@tyr/shared/curationLog';
import { PLACE_STOOD, samePlaceDate, type PlaceEnding } from '@tyr/shared/lifetime';

/** What a curator sends about whether a place stands, and whether it was gone as they saw it. */
export interface StandingVerdict {
  answer: 'gone' | 'stands';
  until?: { year: number; month: number | null; day: number | null } | null;
  ending?: PlaceEnding | null;
  reasonCode: CurationReasonCode;
  note?: string;
  expected: { gone: boolean };
}

/**
 * Record whether a place still stands.
 * POST /api/experiences/:id/standing
 */
export async function setExperienceStanding(
  { params: { id: experienceId }, body, caller }: {
    params: z.output<typeof idParamSchema>; body: z.output<typeof placeStandingBodySchema>; caller: Express.User;
  },
): Promise<ExperienceStandingResult> {
  // Whether a place stands is the place's as a whole, as a listing verdict naming no kind is.
  const sourceId = await answeredSourceId(experienceId, undefined, 'named');
  if (sourceId === null) throw notFound('Experience not found');
  const { permitted, logRegionId } = await resolveExperienceScope(caller.id, caller.role, experienceId, sourceId);
  if (!permitted) throw createError('You do not have curator permissions for this experience', 403);

  const regionId = await loggedRegion(caller, experienceId, body.regionId, logRegionId);
  const outcome = await answerStandingUnderLock(experienceId, caller.id, regionId, body);
  if (outcome.refusal) {
    const { status, ...payload } = outcome.refusal;
    throw new Refusal(status, payload);
  }
  return outcome.result!;
}

/**
 * The answer itself, in one transaction under the row lock: the half a batch's
 * *lost* (`reviewAnswerDispatch.ts`) calls for each of its places, so one place
 * and a hundred are decided by the same statements.
 */
export async function answerStandingUnderLock(
  experienceId: number,
  userId: number,
  logRegionId: number | null,
  verdict: StandingVerdict,
): Promise<{ result?: ExperienceStandingResult; refusal?: AnswerRefusal }> {
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    const refuse = async (refusal: AnswerRefusal): Promise<{ refusal: AnswerRefusal }> => {
      unusable = await rollbackQuietly(client);
      return { refusal };
    };

    const locked = await lockExperience<{ gone: boolean }>(client, experienceId, 'gone');
    if (!locked) return await refuse({ status: 404, error: 'Experience not found' });
    const answered = await answerStandingWithin(client, locked.lock, locked.row.gone, userId, logRegionId, verdict);
    if ('refusal' in answered) return await refuse(answered.refusal);
    await client.query('COMMIT');
    return { result: { experienceId, gone: answered.gone } };
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}

/**
 * The answer's writes, in a transaction that already holds the place's lock,
 * the place's `gone` as the lock read it: what the standing card and a
 * question that asks whether a place is gone (`visitQuestionController.ts`,
 * #3085) both write, so a curator's *gone* is one act wherever it is given.
 * A refusal writes nothing, and the caller rolls back.
 */
export async function answerStandingWithin(
  client: PoolClient,
  lock: LockedExperience,
  before: boolean,
  userId: number,
  logRegionId: number | null,
  verdict: StandingVerdict,
): Promise<{ gone: boolean } | { refusal: AnswerRefusal }> {
  const refuse = (refusal: AnswerRefusal) => ({ refusal });
  const experienceId = lock.id;
  // A card drawn before another curator answered reads as a deliberate
  // correction from the request alone, so the request says what it saw.
  if (before !== verdict.expected.gone) {
    return refuse({ status: 409, error: 'Someone else answered this first. Reload to see where it stands', gone: before });
  }
  const end: PeriodEnd = { until: sourcedDay(verdict.until), ending: verdict.ending ?? null };
  // A gone place's end changes to whatever the curator tells, a day not
  // known among them: a museum's end read off its building's demolition
  // is taken back to none (`closedStanding`).
  const last = before && verdict.answer === 'gone' ? (await heldPeriodsOf(client, experienceId))[PLACE_STOOD]?.periods.at(-1) : undefined;
  const moves = verdict.answer === 'stands'
    ? before
    : !before || !last || !samePlaceDate(last.until, end.until) || last.ending !== end.ending;
  if (!moves) {
    return refuse({ status: 409, error: 'Already answered: nothing here differs from what is recorded', gone: before });
  }
  if (!standingReasons(verdict.answer, before).includes(verdict.reasonCode)) {
    return refuse({ status: 400, error: 'Choose a reason this answer offers' });
  }

  const fault = await setPlaceStanding(client, lock, verdict.answer === 'gone' ? { gone: true, end } : { gone: false }, userId);
  if (fault) {
    const error = 'stranded' in fault ? fault.stranded : "That day does not fit the place's dates. Choose a day after it began, or none";
    return refuse({ status: 400, error });
  }
  await refuseAskedStanding(client, lock, userId);
  const { rows: [{ gone }] } = await client.query<{ gone: boolean }>('SELECT gone FROM experiences WHERE id = $1', [experienceId]);
  await logCurationAct(client, {
    experienceId, curatorId: userId, regionId: logRegionId,
    action: verdict.answer === 'gone' ? 'marked_lost' : 'state_restored',
    reasonCode: verdict.reasonCode,
    details: {
      gone: { old: before, new: gone },
      until: end.until && { year: end.until.year, month: end.until.month, day: end.until.day },
      ending: end.ending,
      note: verdict.note ?? null,
    },
  });
  return { gone };
}

/**
 * The place's standing as the curate dialog shows it (#2649): its standing
 * periods for every kind, whose view they are, and the item that source knows
 * the place by.
 * GET /api/experiences/:id/standing
 */
export async function getExperienceStanding(
  { params: { id: experienceId }, caller }: { params: z.output<typeof idParamSchema>; caller: Express.User },
): Promise<PlaceStanding> {
  const sourceId = await answeredSourceId(experienceId, undefined, 'named');
  if (sourceId === null) throw notFound('Experience not found');
  const { permitted } = await resolveExperienceScope(caller.id, caller.role, experienceId, sourceId);
  if (!permitted) throw createError('You do not have curator permissions for this experience', 403);
  const client = await pool.connect();
  try {
    const held = (await heldPeriodsOf(client, experienceId))[PLACE_STOOD];
    const { rows: [place] } = await client.query<{ gone: boolean; source: string | null; item: string | null }>(
      `SELECT e.gone, src.name AS source,
              (SELECT m.external_id FROM ${MEMBERSHIPS} m
                WHERE m.experience_id = e.id AND m.source_id = src.id AND m.external_id ~ '^Q[1-9][0-9]*$'
                ORDER BY m.id LIMIT 1) AS item
         FROM experiences e LEFT JOIN experience_sources src ON src.id = $2
        WHERE e.id = $1`,
      [experienceId, held?.sourceId ?? null],
    );
    if (!place) throw notFound('Experience not found');
    return {
      gone: place.gone,
      periods: (held?.periods ?? []).map(({ from, ended, until, ending }) => ({ from, ended, until, ending })),
      source: held && held.sourceId !== CURATOR_SOURCE_ID ? place.source : null,
      item: held && held.sourceId !== CURATOR_SOURCE_ID ? place.item : null,
      byCurator: held !== undefined && (held.decidedBy !== null || held.sourceId === CURATOR_SOURCE_ID),
    };
  } finally {
    client.release();
  }
}
