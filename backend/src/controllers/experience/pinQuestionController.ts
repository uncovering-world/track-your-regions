/**
 * A curator's answer to a run that asked again about their admission pin
 * (#1367): keep the answer, which then answers what the run now says, or let
 * the rule decide, which writes the run's verdict in the pin's place.
 *
 * POST /api/experiences/:id/admission-pin
 * Body: { decision: 'keep' | 'release', membershipId, asked: { verdict, why }, note? }
 *
 * The question is re-read under the place's lock and must still be the one the
 * card showed (`asked`): a run that asked something else since, or another
 * curator who answered first, is a 409 with nothing written.
 */

import type { z } from 'zod/v4';
import { sameQuestion, type AdmissionWhy } from '@tyr/shared/admission';
import type { PinQuestionAnswered } from '../../api/responses/curation.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { KINDS, MEMBERSHIPS, admissionWhySql } from '../../db/membership.js';
import { createError, notFound, Refusal } from '../../middleware/errorHandler.js';
import type { idParamSchema, pinQuestionAnswerBodySchema } from '../../types/index.js';
import { answeredSourceId, resolveExperienceScope } from './experienceScope.js';
import type { AnswerRefusal } from './lifecycleController.js';
import { keepAdmissionPin, releaseAdmissionPin } from './membershipWriter.js';
import { pinQuestionOpenSql } from './reviewQueuePredicates.js';

type PinAnswer = z.output<typeof pinQuestionAnswerBodySchema>;

export async function answerPinQuestion(
  { params: { id: experienceId }, body, caller }: {
    params: z.output<typeof idParamSchema>; body: PinAnswer; caller: Express.User;
  },
): Promise<PinQuestionAnswered> {
  // The answered membership's source decides the scope, as every answer about one kind does (#1264).
  const sourceId = await answeredSourceId(experienceId, body.membershipId, 'named');
  if (sourceId === null) throw notFound('Experience not found');
  const { permitted, logRegionId } = await resolveExperienceScope(caller.id, caller.role, experienceId, sourceId);
  if (!permitted) throw createError('You do not have curator permissions for this experience', 403);

  const outcome = await answerPinQuestionUnderLock(experienceId, caller.id, logRegionId, body);
  if (outcome.refusal) {
    const { status, ...refusal } = outcome.refusal;
    throw new Refusal(status, refusal);
  }
  return outcome.result!;
}

/**
 * The answer under the place's lock: the question re-read and compared with
 * the one the card showed, the membership writer's keep or release, and one
 * row of the curation log.
 */
export async function answerPinQuestionUnderLock(
  experienceId: number,
  userId: number,
  logRegionId: number | null,
  { decision, membershipId, asked, note }: PinAnswer,
): Promise<{ result?: PinQuestionAnswered; refusal?: AnswerRefusal }> {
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
    // In a statement after the lock's, so the row read is the one the lock holds (`db/locks.ts`).
    const read = await client.query<{
      admission: 'admitted' | 'refused'; verdict: 'admitted' | 'refused'; why: AdmissionWhy | null; kind: string;
      kind_id: number;
    }>(
      `SELECT m.admission, m.admission_question_verdict AS verdict,
              ${admissionWhySql('m', 'admission_question')} AS why,
              kd.name AS kind, m.kind_id
         FROM ${MEMBERSHIPS} m JOIN ${KINDS} kd ON kd.id = m.kind_id
        WHERE m.id = $1 AND m.experience_id = $2 AND ${pinQuestionOpenSql('m')}`,
      [membershipId, experienceId],
    );
    const question = read.rows[0];
    const stale = question?.verdict !== asked.verdict || !sameQuestion(question.why, asked.why);
    if (!question || stale) {
      return await refuse({
        status: 409,
        error: question
          ? 'A run has asked something else since — reload to read the question as it stands'
          : 'Someone else answered this first — reload to see where it stands',
      });
    }

    const admitted = decision === 'keep' ? question.admission === 'admitted' : question.verdict === 'admitted';
    if (decision === 'keep') {
      await keepAdmissionPin(client, locked.lock, membershipId);
    } else {
      await releaseAdmissionPin(client, locked.lock, membershipId, {
        admitted: question.verdict === 'admitted', why: question.why,
      });
    }
    await logCurationAct(client, {
      experienceId, curatorId: userId, action: decision === 'keep' ? 'admission_pin_kept' : 'admission_pin_released',
      regionId: logRegionId, membership: { id: membershipId, kindId: question.kind_id },
      details: {
        kind: question.kind, answer: question.admission,
        verdict: question.verdict, why: question.why, note: note ?? null,
      },
    });
    await client.query('COMMIT');
    return { result: { experienceId, membershipId, admission: admitted ? 'admitted' : 'refused', pinned: decision === 'keep' } };
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}
