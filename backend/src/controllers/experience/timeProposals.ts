/**
 * The proposal card (#2649, mock C6, ADR-0217 decisions 9 and 13): a closure
 * or a season OpenStreetMap's opening hours propose for a place readers see,
 * which a run's pass wrote (`services/sync/timeProposals.ts`). Nothing of it
 * is shown until a curator says yes here.
 *
 * "Is the Pergamon Museum closed?": OpenStreetMap says `off` and gives no
 * end. Yes writes the closure with the reason and the end the curator gives
 * ("until 2027"), or none ("Closed for now"). "Is Verla open only from May to
 * September?": yes writes the season, with the months the curator gives
 * instead where they differ, and whether they shift from year to year. No
 * refuses the proposal, and its value is never proposed again.
 */

import type { PoolClient, QueryResult } from 'pg';
import type { z } from 'zod/v4';
import type { TimeProposalAnswered } from '../../api/responses/reviewQueue.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { CURATOR_SCOPED_REGIONS_CTE, loggedRegion } from '../../middleware/auth.js';
import { KINDS, MEMBERSHIPS, membershipOfferedSql } from '../../db/membership.js';
import { lifecycleSelectSql, wholePlaceSql } from '../../db/readerPredicates.js';
import { lockExperience, type LockedExperience } from '../../db/experienceWriter.js';
import { writeClosure, type SourcedDate } from '../../db/placePeriodsWriter.js';
import { removeSeason, writeSeason } from '../../db/seasonWriter.js';
import { answerTimeProposal } from '../../db/timeProposalWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { createError, notFound, Refusal } from '../../middleware/errorHandler.js';
import type { idParamSchema, timeProposalAnswerBodySchema } from '../../types/index.js';
import {
  CLOSURE_CONFIRM_REASON_CODES, SEASON_CONFIRM_REASON_CODES, TIME_PROPOSAL_REFUSE_REASON_CODES,
} from '@tyr/shared/curationLog';
import { isSeason } from '@tyr/shared/lifetime';
import { objectContextSelectSql } from './reviewQueueContext.js';
import { answeredSourceId, resolveExperienceScope } from './experienceScope.js';
import { endHasPassed } from './closureMarks.js';
import { timeProposalOpenSql } from './timeProposalPredicates.js';
import type { AnswerRefusal } from './lifecycleController.js';

/** The filters every card statement of the page carries, and the parameters they bind. */
export interface TimeProposalsContext {
  params: unknown[];
  membershipSourceFilter: string;
  membershipScopeFilter: string;
}

/** A day of a proposal's, as JSON, or null. */
const dayJsonSql = (end: 'from' | 'until') => `CASE WHEN p.${end}_year IS NULL THEN NULL ELSE jsonb_build_object(
    'year', p.${end}_year, 'month', p.${end}_month, 'day', p.${end}_day) END`;

/**
 * The cards: one row per open proposal, under the first kind in scope that
 * offers the place, which names the place's kind on the card.
 */
export async function queryTimeProposals(ids: number[], ctx: TimeProposalsContext): Promise<QueryResult> {
  return pool.query(`${CURATOR_SCOPED_REGIONS_CTE}
    SELECT e.id, m.external_id, e.name, m.id AS membership_id, m.kind_id, kd.name AS kind_name, m.type AS kind_type,
           ${lifecycleSelectSql()}, ${objectContextSelectSql()},
           'time-proposals' AS kind, NULL::jsonb AS proposed, p.sync_log_id,
           jsonb_build_object(
             'proposalId', p.id, 'what', p.what, 'from', ${dayJsonSql('from')}, 'until', ${dayJsonSql('until')},
             'fromMonth', p.season_from_month, 'untilMonth', p.season_until_month,
             'osmRef', p.osm_ref, 'openingHours', p.opening_hours, 'osmName', p.osm_name,
             'osmDescription', p.osm_description, 'layerAsOf', p.layer_as_of, 'proposedAt', p.created_at
           ) AS time_proposal
    FROM experiences e
    JOIN experience_time_proposals p ON p.experience_id = e.id
    JOIN LATERAL (
      SELECT m.* FROM ${MEMBERSHIPS} m JOIN ${KINDS} k ON k.id = m.kind_id
       WHERE m.experience_id = e.id AND ${membershipOfferedSql('m')}
         ${ctx.membershipSourceFilter}
         AND ${ctx.membershipScopeFilter}
       ORDER BY k.display_priority, m.id
       LIMIT 1
    ) m ON true
    JOIN ${KINDS} kd ON kd.id = m.kind_id
    WHERE e.id = ANY($${ctx.params.length + 1}::int[])
      AND ${timeProposalOpenSql('p')}
    ORDER BY e.id, p.what, p.id
  `, [...ctx.params, ids]);
}

type TimeProposalAnswer = z.output<typeof timeProposalAnswerBodySchema>;

interface ProposalRow {
  what: 'closure' | 'season';
  from_year: number | null; from_month: number | null; from_day: number | null;
  until_year: number | null; until_month: number | null; until_day: number | null;
  season_from_month: number | null; season_until_month: number | null;
  osm_ref: string;
  opening_hours: string;
}

/** A day as the place's periods hold one a curator gave: no span, not about, read from no statement. */
const dayOf = (year: number | null, month: number | null, day: number | null): SourcedDate | null =>
  (year === null ? null : { year, month, day, span: null, circa: false, property: null, statement: null });

/** The reasons a yes or a no offers on a closure or a season. */
function reasonsFor(what: ProposalRow['what'], answer: TimeProposalAnswer['answer']): readonly string[] {
  if (answer === 'no') return TIME_PROPOSAL_REFUSE_REASON_CODES;
  return what === 'closure' ? CLOSURE_CONFIRM_REASON_CODES : SEASON_CONFIRM_REASON_CODES;
}

/**
 * A curator's answer to one proposal.
 * POST /api/experiences/:id/time-proposals
 */
export async function answerTimeProposalRoute(
  { params: { id: experienceId }, body, caller }: {
    params: z.output<typeof idParamSchema>; body: TimeProposalAnswer; caller: Express.User;
  },
): Promise<TimeProposalAnswered> {
  // A closure is the place's, so the question is the place's as a whole.
  const sourceId = await answeredSourceId(experienceId, undefined, 'named');
  if (sourceId === null) throw notFound('Experience not found');
  const { permitted, logRegionId } = await resolveExperienceScope(caller.id, caller.role, experienceId, sourceId);
  if (!permitted) throw createError('You do not have curator permissions for this experience', 403);
  const regionId = await loggedRegion(caller, experienceId, body.regionId, logRegionId);
  const outcome = await answerTimeProposalUnderLock(experienceId, caller.id, regionId, body);
  if (outcome.refusal) {
    const { status, ...payload } = outcome.refusal;
    throw new Refusal(status, payload);
  }
  return outcome.result!;
}

/** What is wrong with giving a closure's words to a season, or a season's to a closure; null where nothing is. */
function answerMismatch(what: ProposalRow['what'], answer: TimeProposalAnswer): string | null {
  if (what === 'closure' && (answer.fromMonth !== undefined || answer.shifts !== undefined)) return 'A closure takes a reason and an end';
  if (what === 'season' && (answer.why !== undefined || answer.until !== undefined)) return 'A season takes its months';
  return null;
}

type Confirmed = { written: Record<string, unknown> } | { error: string };

/**
 * A yes to a closure: written with the reason and the end the curator gives,
 * or the end OpenStreetMap states where they give none. An end already past
 * is no closure to show: the curator answers that it is not closed.
 */
async function confirmClosure(
  client: PoolClient, lock: LockedExperience, proposal: ProposalRow, answer: TimeProposalAnswer, userId: number,
): Promise<Confirmed> {
  const until = answer.until === undefined
    ? dayOf(proposal.until_year, proposal.until_month, proposal.until_day)
    : answer.until && dayOf(answer.until.year, answer.until.month, answer.until.day);
  if (until && endHasPassed(until)) {
    return { error: 'That end has passed. If it has reopened, answer that it is not closed' };
  }
  const closure = await writeClosure(client, lock, null, {
    from: dayOf(proposal.from_year, proposal.from_month, proposal.from_day),
    ended: until !== null, until, ending: null, what: answer.why ?? null, proposalId: answer.proposalId,
  }, userId);
  if (!closure || 'fault' in closure) return { error: 'That end comes before the closure begins. Choose another' };
  return { written: { why: answer.why ?? null, until: until && { year: until.year, month: until.month, day: until.day } } };
}

/**
 * A yes to a season: the months proposed or the curator's. A place keeps one season as a whole, so it replaces the one
 * it held; the seasons of its named parts stay (#3378).
 */
async function confirmSeason(
  client: PoolClient, lock: LockedExperience, proposal: ProposalRow, answer: TimeProposalAnswer, userId: number,
): Promise<Confirmed> {
  const months = {
    fromMonth: answer.fromMonth ?? proposal.season_from_month!,
    untilMonth: answer.untilMonth ?? proposal.season_until_month!,
    shifts: answer.shifts ?? false,
  };
  if (!isSeason(months.fromMonth, months.untilMonth)) return { error: 'A season leaves some months closed' };
  const { rows: held } = await client.query<{ id: number }>(`SELECT s.id FROM place_seasons s WHERE s.experience_id = $1 AND ${wholePlaceSql('s')}`, [lock.id]);
  for (const season of held) await removeSeason(client, lock, season.id);
  await writeSeason(client, lock, { part: null, ...months }, answer.proposalId, userId);
  return { written: months };
}

/** The answer under the place's lock, in one transaction. */
export async function answerTimeProposalUnderLock(
  experienceId: number, userId: number, logRegionId: number | null, answer: TimeProposalAnswer,
): Promise<{ result?: TimeProposalAnswered; refusal?: AnswerRefusal }> {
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
    const { rows: [proposal] } = await client.query<ProposalRow>(
      `SELECT p.what, p.from_year, p.from_month, p.from_day, p.until_year, p.until_month, p.until_day,
              p.season_from_month, p.season_until_month, p.osm_ref, p.opening_hours
         FROM experience_time_proposals p
        WHERE p.id = $1 AND p.experience_id = $2 AND ${timeProposalOpenSql('p')}`,
      [answer.proposalId, experienceId],
    );
    if (!proposal) return await refuse({ status: 409, error: 'Already answered, or taken back since. Reload to see it' });
    if (!reasonsFor(proposal.what, answer.answer).includes(answer.reasonCode)) {
      return await refuse({ status: 400, error: 'Choose a reason this answer offers' });
    }
    const mismatch = answerMismatch(proposal.what, answer);
    if (mismatch) return await refuse({ status: 400, error: mismatch });
    let written: Record<string, unknown> = {};
    if (answer.answer === 'yes') {
      const confirmed = proposal.what === 'closure'
        ? await confirmClosure(client, locked.lock, proposal, answer, userId)
        : await confirmSeason(client, locked.lock, proposal, answer, userId);
      if ('error' in confirmed) return await refuse({ status: 400, error: confirmed.error });
      written = confirmed.written;
    }
    await answerTimeProposal(client, locked.lock, answer.proposalId, answer.answer === 'yes' ? 'decided' : 'refused', userId);
    await logCurationAct(client, {
      experienceId, curatorId: userId, regionId: logRegionId, action: 'time_proposal_answered',
      reasonCode: answer.reasonCode,
      details: {
        answer: answer.answer, what: proposal.what, proposalId: answer.proposalId,
        osmRef: proposal.osm_ref, openingHours: proposal.opening_hours, ...written, note: answer.note ?? null,
      },
    });
    await client.query('COMMIT');
    return { result: { experienceId, proposalId: answer.proposalId } };
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}
