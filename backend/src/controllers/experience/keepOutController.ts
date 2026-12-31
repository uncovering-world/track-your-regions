/**
 * A curator's word on one kind of a place, from the place's own card (#2022):
 * where each kind stands, and taking a published place out of one of them.
 *
 * GET  /api/experiences/:id/kinds
 * POST /api/experiences/:id/keep-out   { membershipId, reasonCode, note?, regionId? }
 *
 * The log entry names the region the curator had open (`regionId`) as where
 * they were working, where the place lies in it and their scope covers it
 * (`loggedRegion`); otherwise, or sent none, the region the scope check found (#863).
 *
 * The review queue answers only what a run asked about. The Theatre of Pompey
 * is published under Archaeology and no run raised a question about it, so a
 * curator who judged it not worth a visit had nowhere to say so. **Keeping it
 * out is written as every curator's refusal is**: `refuseOnMembership`, with
 * the admission pin, so the place leaves that kind's lists, counts and map at
 * once, every later run honours the answer, and the place stays in its other
 * kinds. The way back is the put-back every pinned refusal has
 * (`POST /:id/admission { decision: 'override' }`), offered on the same card
 * and on the review page's kept-out list.
 *
 * The membership is re-read under the place's lock: one that another curator
 * took out first, or that is not offered (an arrival, a rule's refusal), is a
 * 409 with nothing written. An arrival has its own no (`refuse-arrival`), and
 * a rule's refusal its own answer (`/:id/admission`).
 */

import type { z } from 'zod/v4';
import type { AdmissionWhy } from '@tyr/shared/admission';
import type { CurationReasonCode } from '@tyr/shared/curationLog';
import type { KeptOutOfKind, PlaceKindStandings } from '../../api/responses/curation.js';
import { actorNameSql } from '../../db/actorName.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { lockExperience, type UnderLock } from '../../db/experienceWriter.js';
import {
  KINDS, MEMBERSHIPS, admissionPinnedSql, admissionWhySql, membershipAdmittedSql, membershipOfferedSql,
} from '../../db/membership.js';
import { CURATOR_SCOPED_REGIONS_CTE, curatorUnrestrictedScopeExists, loggedRegion } from '../../middleware/auth.js';
import { createError, notFound, Refusal } from '../../middleware/errorHandler.js';
import type { idParamSchema, keepOutOfKindBodySchema } from '../../types/index.js';
import { answeredSourceId, resolveExperienceScope } from './experienceScope.js';
import { addableKinds } from './kindAddController.js';
import type { AnswerRefusal } from './lifecycleController.js';
import { refuseOnMembership } from './membershipWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { crowdingOf } from './reviewQueueCrowding.js';
import { queueScopeSql } from './reviewQueueKeys.js';
import { ADDED_BY, ADDED_BY_CURATOR, PINNED_BY } from './reviewQueuePinQuestions.js';

type KeepOut = z.output<typeof keepOutOfKindBodySchema>;
/** A keep-out as its writer takes it: every surface that takes a place out of a kind says why (#863, #3084). */
type KeepOutAct = Pick<KeepOut, 'membershipId' | 'note' | 'reasonCode'>;

export async function keepOutOfKind(
  { params: { id: experienceId }, body, caller }: {
    params: z.output<typeof idParamSchema>; body: KeepOut; caller: Express.User;
  },
): Promise<KeptOutOfKind> {
  // The membership's source decides the scope, as every answer about one kind does (#1264).
  const sourceId = await answeredSourceId(experienceId, body.membershipId, 'named');
  if (sourceId === null) throw notFound('Experience not found');
  const { permitted, logRegionId } = await resolveExperienceScope(caller.id, caller.role, experienceId, sourceId);
  if (!permitted) throw createError('You do not have curator permissions for this experience', 403);

  // The log names the region the curator has open where their scope covers it (#863).
  const regionId = await loggedRegion(caller, experienceId, body.regionId, logRegionId);
  const outcome = await keepOutUnderLock(experienceId, caller.id, regionId, body);
  if (outcome.refusal) {
    const { status, ...refusal } = outcome.refusal;
    throw new Refusal(status, refusal);
  }
  return outcome.result!;
}

/**
 * The refusal under the place's lock, the membership re-read in the statement
 * after it. `alsoUnderLock` is a caller's own writes in the same transaction:
 * a crowding pin the refusal clears (ADR-0180).
 */
export async function keepOutUnderLock(
  experienceId: number,
  userId: number,
  logRegionId: number | null,
  { membershipId, note, reasonCode }: KeepOutAct,
  alsoUnderLock?: UnderLock,
): Promise<{ result?: KeptOutOfKind; refusal?: AnswerRefusal }> {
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
    const read = await client.query<{ kind: string; kind_id: number; curated_fields: string[] | null }>(
      `SELECT kd.name AS kind, m.kind_id, m.curated_fields
         FROM ${MEMBERSHIPS} m
         JOIN ${KINDS} kd ON kd.id = m.kind_id
        WHERE m.id = $1 AND m.experience_id = $2 AND ${membershipOfferedSql('m')}`,
      [membershipId, experienceId],
    );
    const membership = read.rows[0];
    if (!membership) {
      return await refuse({
        status: 409, error: 'This kind no longer offers the place — reload to see where it stands',
      });
    }

    // Pinned, so no run puts it back, and in the kept-out list where one click does.
    const curated = [...new Set([...(membership.curated_fields ?? []), 'admission'])];
    await refuseOnMembership(client, locked.lock, membershipId, 'curator', curated);
    await logCurationAct(client, {
      experienceId, curatorId: userId, action: 'kept_out', regionId: logRegionId,
      membership: { id: membershipId, kindId: membership.kind_id }, reasonCode,
      details: { kind: membership.kind, note: note ?? null },
    });
    await alsoUnderLock?.(client, locked.lock);
    await client.query('COMMIT');
    return { result: { experienceId, membershipId, admission: 'refused' } };
  } catch (error) {
    // A client whose ROLLBACK also failed must be destroyed, not pooled.
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}

/**
 * Every kind of the place and where it stands, with who kept it out and why
 * where a curator did, or who added it, and the kinds it may still be added to
 * (`addableKinds`). Read by a curator whose scope reaches the place, as its
 * identifiers and its history are; a kind of it outside that scope is listed,
 * so the card says the whole truth about the place, and marked as one they
 * cannot answer.
 */
export async function listPlaceKinds(
  { params: { id: experienceId }, caller }: { params: z.output<typeof idParamSchema>; caller: Express.User },
): Promise<PlaceKindStandings> {
  const exists = await pool.query('SELECT 1 FROM experiences WHERE id = $1', [experienceId]);
  if (exists.rows.length === 0) throw notFound('Experience not found');
  const { permitted } = await resolveExperienceScope(caller.id, caller.role, experienceId, 'place');
  if (!permitted) throw createError('You do not have curator permissions for this experience', 403);
  const isAdmin = caller.role === 'admin';
  // Who answered is said for a curator's refusal, off its latest act, and for a
  // curator's add, off the add itself: a put-back since does not make it a run's.
  const keptOut = `m.admission = 'refused' AND ${admissionPinnedSql('m')}`;
  const added = `m.admission = 'admitted' AND ${admissionPinnedSql('m')} AND ${ADDED_BY_CURATOR}`;
  const answer = (column: string) => `CASE WHEN ${added} THEN added_by.${column} WHEN ${keptOut} THEN pinned_by.${column} END`;
  // The name of who answered follows the curation log's own rule, as the pins list does.
  const nameVisible = isAdmin
    ? 'TRUE'
    : `(${curatorUnrestrictedScopeExists('m.source_id')} OR ${answer('region_id')} IS NULL
        OR ${answer('region_id')} IN (SELECT id FROM curator_scoped_regions))`;
  const answered = `((${keptOut}) OR (${added}))`;
  const result = await pool.query<{
    membership_id: number; kind_id: number; kind_name: string; type: string | null;
    state: 'offered' | 'waiting' | 'kept-out' | 'refused'; why: AdmissionWhy | null; answer_reason_code: CurationReasonCode | null;
    added: boolean;
    answered_at: Date | null; note: string | null; curator_name: string | null; can_answer: boolean;
  }>(`${CURATOR_SCOPED_REGIONS_CTE}
    SELECT m.id AS membership_id, kd.id AS kind_id, kd.name AS kind_name, m.type,
           CASE WHEN ${membershipOfferedSql('m')} THEN 'offered'
                WHEN ${membershipAdmittedSql('m')} THEN 'waiting'
                WHEN ${admissionPinnedSql('m')} THEN 'kept-out'
                ELSE 'refused' END AS state,
           -- Why it is out; of one that is in, only that its ruin links to it no longer (ADR-0359).
           CASE WHEN m.admission = 'refused' OR m.admission_evidence ? 'keptObject' THEN ${admissionWhySql('m', 'admission')} END AS why,
           -- A curator's refusal is worded from the curator's own reason (#863), the log's.
           CASE WHEN ${keptOut} THEN pinned_by.reason_code END AS answer_reason_code,
           COALESCE(${added}, FALSE) AS added,
           ${answer('at')} AS answered_at,
           -- The words stay with the scope, as the pins list keeps a pin out of view outside it.
           CASE WHEN ${queueScopeSql(isAdmin, 'm.source_id')} THEN ${answer('note')} END AS note,
           CASE WHEN ${answered} AND ${nameVisible}
                THEN ${actorNameSql(`${answer('actor')} = 'curator'`)} END AS curator_name,
           ${queueScopeSql(isAdmin, 'm.source_id')} AS can_answer
      FROM experiences e
      JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id
      JOIN ${KINDS} kd ON kd.id = m.kind_id
      ${PINNED_BY}
      ${ADDED_BY}
      LEFT JOIN users u ON u.id = ${answer('curator_id')}
     WHERE e.id = $2
     ORDER BY kd.display_priority, kd.name, m.id
  `, [caller.id, experienceId]);

  // The kind row's "Squares around (22)" (#2282): the review card's own count.
  const crowding = await crowdingOf(result.rows.map(row => row.membership_id), { userId: caller.id, isAdmin });
  return {
    kinds: result.rows.map(row => ({
      membershipId: row.membership_id,
      kindId: row.kind_id,
      kindName: row.kind_name,
      type: row.type,
      state: row.state,
      why: row.why,
      answerReasonCode: row.answer_reason_code,
      added: row.added,
      answeredAt: row.answered_at?.toISOString() ?? null,
      note: row.note,
      curatorName: row.curator_name,
      canAnswer: row.can_answer,
      crowding: crowding.get(row.membership_id) ?? null,
    })),
    addable: await addableKinds(experienceId, caller),
  };
}
