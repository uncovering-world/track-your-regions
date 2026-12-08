/**
 * The held-period card (#2649, ADR-0217 decision 3): a source's view of a
 * place's time that its run held back for a curator, on a place readers see.
 * The end of a place's standing (the Kakhovka Dam, 6 June 2023), a museum's
 * closing as its kind's (Frick Madison, 3 March 2024), a gap of more than a
 * century (the Odeon of Herodes Atticus, 267 to 1953), an end the kind's rule
 * cannot settle (St. Nicholas Church, Hamburg, 1943) and any other difference a gated source
 * reports, a list it no longer reports at all among them (the Historic Sanctuary of Machu
 * Picchu, held as standing since 1981, a designation's year, #2865). The run marks the list
 * asked on its record (`services/sync/lifetimeWrites.ts`); this asks it and writes the answer.
 *
 * Two answers. Yes writes the source's list onto the place, as the source's
 * and decided by the curator, or, where the curator gives another day or says
 * otherwise how it ended, as the curator's own. No keeps what the place holds
 * and refuses the view, which the run asks again only once it reports another.
 */

import type { QueryResult } from 'pg';
import type { z } from 'zod/v4';
import type { HeldPeriodAnswered } from '../../api/responses/reviewQueue.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { CURATOR_SCOPED_REGIONS_CTE, loggedRegion } from '../../middleware/auth.js';
import { CURATOR_SOURCE_ID, KINDS, MEMBERSHIPS } from '../../db/membership.js';
import { heldPeriodOpenSql } from './heldPeriodPredicates.js';
import { lifecycleSelectSql } from '../../db/readerPredicates.js';
import { lockExperience } from '../../db/experienceWriter.js';
import {
  recordListOf, refuseRecordPeriods, setRecordAsked, writePlacePeriods,
  type RecordList, type SourcedPeriod,
} from '../../db/placePeriodsWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { createError, notFound, Refusal } from '../../middleware/errorHandler.js';
import type { heldPeriodAnswerBodySchema, idParamSchema } from '../../types/index.js';
import { PERIOD_CONFIRM_REASON_CODES, PERIOD_REFUSE_REASON_CODES } from '@tyr/shared/curationLog';
import { latestDayOnEarth, periodsFault } from '@tyr/shared/lifetime';
import { objectContextSelectSql } from './reviewQueueContext.js';
import { answeredSourceId, resolveExperienceScope } from './experienceScope.js';
import { sourcedDay } from './kindListingController.js';
import type { AnswerRefusal } from './lifecycleController.js';

/** One period as JSON, from the columns both tables hold under `alias`. */
function periodJsonSql(alias: string): string {
  const date = (end: 'from' | 'until') => `CASE WHEN ${alias}.${end}_year IS NULL THEN NULL ELSE jsonb_build_object(
      'year', ${alias}.${end}_year, 'month', ${alias}.${end}_month, 'day', ${alias}.${end}_day,
      'span', ${alias}.${end}_span, 'circa', ${alias}.${end}_circa,
      'property', ${alias}.${end}_property, 'statement', ${alias}.${end}_statement) END`;
  return `jsonb_build_object('from', ${date('from')}, 'ended', ${alias}.ended, 'until', ${date('until')}, 'ending', ${alias}.ending)`;
}

/** The filters every card statement of the page carries, and the parameters they bind. */
export interface HeldPeriodsContext {
  params: unknown[];
  membershipSourceFilter: string;
  membershipScopeFilter: string;
}

/**
 * The cards: one row per held list, with what the place holds of it now and
 * what the source says, each in time order.
 */
export async function queryHeldPeriods(ids: number[], ctx: HeldPeriodsContext): Promise<QueryResult> {
  return pool.query(`${CURATOR_SCOPED_REGIONS_CTE}
    SELECT e.id, m.external_id, e.name, m.id AS membership_id, m.kind_id, kd.name AS kind_name, m.type AS kind_type,
           ${lifecycleSelectSql()}, ${objectContextSelectSql()},
           'held-periods' AS kind, NULL::jsonb AS proposed, NULL::int AS sync_log_id,
           jsonb_build_object(
             'recordId', l.record_id, 'ofMembership', l.of_membership, 'says', l.says,
             'source', src.name, 'askedAt', l.asked_at,
             'proposed', l.proposed,
             'current', COALESCE((SELECT jsonb_agg(${periodJsonSql('pp')} ORDER BY pp.ordinal)
                 FROM place_periods pp
                WHERE pp.experience_id = e.id AND pp.says = l.says
                  AND pp.kind_id IS NOT DISTINCT FROM (CASE WHEN l.of_membership THEN m.kind_id END)), '[]'::jsonb)
           ) AS held_period
    FROM experiences e
    JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id
    JOIN ${KINDS} kd ON kd.id = m.kind_id
    JOIN experience_sources src ON src.id = m.source_id
    JOIN LATERAL (
      -- A list the source no longer reports at all is asked too, against no period (#2865).
      SELECT q.record_id, q.of_membership, q.says, q.asked_at,
             COALESCE((SELECT jsonb_agg(${periodJsonSql('rp')} ORDER BY rp.ordinal)
                 FROM record_periods rp
                WHERE rp.record_id = q.record_id AND rp.of_membership = q.of_membership AND rp.says = q.says), '[]'::jsonb) AS proposed
        FROM record_period_questions q
       WHERE q.record_id = m.id AND ${heldPeriodOpenSql('q', 'm')}
    ) l ON true
    WHERE e.id = ANY($${ctx.params.length + 1}::int[])
      ${ctx.membershipSourceFilter}
      AND ${ctx.membershipScopeFilter}
    ORDER BY e.id, kd.display_priority, l.of_membership, l.says
  `, [...ctx.params, ids]);
}

type HeldPeriodAnswer = z.output<typeof heldPeriodAnswerBodySchema>;

/**
 * The source's list as the curator's yes writes it: as it stands, or with the
 * day it ended, how it ended or the day it opened the curator gave instead.
 * Null where what the curator gave does not fit the list.
 */
export function answeredList(
  proposed: readonly SourcedPeriod[], answer: Pick<HeldPeriodAnswer, 'until' | 'ending' | 'from'>,
): { periods: readonly SourcedPeriod[]; changed: boolean } | null {
  const last = proposed.at(-1);
  const endGiven = answer.until !== undefined || answer.ending !== undefined;
  if (!endGiven && answer.from === undefined) return { periods: proposed, changed: false };
  if (!last || (endGiven && !last.ended) || (answer.from !== undefined && last.ended)) return null;
  const next: SourcedPeriod = {
    ...last,
    ...(answer.until !== undefined ? { until: sourcedDay(answer.until) } : {}),
    ...(answer.ending !== undefined ? { ending: answer.ending } : {}),
    ...(answer.from !== undefined ? { from: sourcedDay(answer.from) } : {}),
  };
  return { periods: [...proposed.slice(0, -1), next], changed: JSON.stringify(next) !== JSON.stringify(last) };
}

/**
 * A curator's answer to one held list.
 * POST /api/experiences/:id/held-periods
 */
export async function answerHeldPeriod(
  { params: { id: experienceId }, body, caller }: {
    params: z.output<typeof idParamSchema>; body: HeldPeriodAnswer; caller: Express.User;
  },
): Promise<HeldPeriodAnswered> {
  // The record's source's curators answer its view, as they answer its other questions.
  const sourceId = await answeredSourceId(experienceId, body.recordId, 'named');
  if (sourceId === null) throw notFound('Experience not found');
  const { permitted, logRegionId } = await resolveExperienceScope(caller.id, caller.role, experienceId, sourceId);
  if (!permitted) throw createError('You do not have curator permissions for this experience', 403);
  const regionId = await loggedRegion(caller, experienceId, body.regionId, logRegionId);
  const outcome = await answerHeldPeriodUnderLock(experienceId, caller.id, regionId, body);
  if (outcome.refusal) {
    const { status, ...payload } = outcome.refusal;
    throw new Refusal(status, payload);
  }
  return outcome.result!;
}

/** The answer under the place's lock, in one transaction. */
export async function answerHeldPeriodUnderLock(
  experienceId: number, userId: number, logRegionId: number | null, answer: HeldPeriodAnswer,
): Promise<{ result?: HeldPeriodAnswered; refusal?: AnswerRefusal }> {
  const offered: readonly string[] = answer.answer === 'yes' ? PERIOD_CONFIRM_REASON_CODES : PERIOD_REFUSE_REASON_CODES;
  if (!offered.includes(answer.reasonCode)) {
    return { refusal: { status: 400, error: 'Choose a reason this answer offers' } };
  }
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    const refuse = async (refusal: AnswerRefusal): Promise<{ refusal: AnswerRefusal }> => {
      unusable = await rollbackQuietly(client);
      return { refusal };
    };
    const locked = await lockExperience(client, experienceId);
    if (!locked) return await refuse({ status: 404, error: 'Experience not found' });
    const list: RecordList = { recordId: answer.recordId, ofMembership: answer.ofMembership, says: answer.says };
    // The card as the curator saw it: the same list, still asked, asked on the same day.
    const open = await client.query<{ kind_id: number; source_id: number }>(
      `SELECT m.kind_id, m.source_id FROM ${MEMBERSHIPS} m
        WHERE m.id = $1 AND m.experience_id = $2
          AND EXISTS (SELECT 1 FROM record_period_questions q
                       WHERE q.record_id = m.id AND q.of_membership = $3 AND q.says = $4
                         AND ${heldPeriodOpenSql('q', 'm')}
                         AND date_trunc('milliseconds', q.asked_at) = date_trunc('milliseconds', $5::timestamptz))`,
      [list.recordId, experienceId, list.ofMembership, list.says, answer.expected.askedAt],
    );
    const record = open.rows[0];
    if (!record) return await refuse({ status: 409, error: 'Already answered, or the source has said something else since. Reload to see it' });

    const kindId = list.ofMembership ? record.kind_id : null;
    if (answer.answer === 'no') {
      await refuseRecordPeriods(client, locked.lock, list, userId);
    } else {
      const written = answeredList(await recordListOf(client, list), answer);
      if (!written) return await refuse({ status: 400, error: 'That day or ending does not fit what the source says' });
      if (periodsFault(list.says, written.periods, latestDayOnEarth(new Date()))) {
        return await refuse({ status: 400, error: "That day does not fit the place's other dates. Choose another day" });
      }
      // As it stands, the source's list, decided by the curator, which its runs keep; changed, the curator's own.
      const by = written.changed ? { sourceId: CURATOR_SOURCE_ID, decidedBy: userId } : { sourceId: record.source_id, decidedBy: userId };
      await writePlacePeriods(client, locked.lock, list.says, written.periods, by, kindId);
      await setRecordAsked(client, locked.lock, list, false);
    }
    const { rows: [{ gone }] } = await client.query<{ gone: boolean }>('SELECT gone FROM experiences WHERE id = $1', [experienceId]);
    await logCurationAct(client, {
      experienceId, curatorId: userId, regionId: logRegionId, action: 'held_period_answered',
      membership: { id: list.recordId, kindId: record.kind_id },
      reasonCode: answer.reasonCode,
      details: {
        answer: answer.answer, says: list.says, ofMembership: list.ofMembership,
        until: answer.until ?? null, ending: answer.ending ?? null, from: answer.from ?? null,
        note: answer.note ?? null,
      },
    });
    await client.query('COMMIT');
    return { result: { experienceId, gone } };
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}
