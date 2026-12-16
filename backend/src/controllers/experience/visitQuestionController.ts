/**
 * A curator's answer to a run's question about an offered place with nothing
 * to see (#1770): keep the place in its kind, or refuse it from the kind,
 * which is what the card suggests.
 *
 * POST /api/experiences/:id/visit-question
 * Body: { decision: 'keep' | 'refuse' | 'gone' | 'stands', membershipId, until?, ending?, reasonCode?, note? }
 *
 * **A refusal is written as a curator's refusal of an arrival is.** The
 * membership takes `admission = 'refused'` with a reason that says a person
 * did it, and the admission pin, so the place leaves the kind at once, every
 * later run honours the answer, and the kept-out list's *Put back* is the
 * way back. Keeping writes nothing on the membership: the rule still decides
 * the place's admission, and the question, answered, is never raised again.
 * Either answer is recorded on the question, by whom and when, so how often a
 * curator agrees with the suggestion can be counted (`jevUsageController.ts`).
 *
 * The question is re-read under the place's lock: one another curator
 * answered first, or that a later refusal, pin or delisting closed, is a 409
 * with nothing written.
 *
 * **A question about a place Jev reads as gone asks its end** (#3085):
 * `gone` writes the curator's *lost* through the standing card's writer
 * (`answerStandingWithin`), on the day the curator gives or on none, so the
 * place stays with its dates under "No longer there" (ADR-0217 decision 5,
 * ADR-0228); `stands` writes nothing on the place. Whether a place stands is
 * the place's, not one kind's, so either answer answers every open gone
 * question of the place, and no kind asks it again from the same reading:
 * `gone` ends the place's standing, and the run does not read a `stands`
 * place again (`answeredStandsSql`). `keep` and `refuse` are not answers to it, and
 * `gone` and `stands` answer no other question: a 400.
 */

import type { z } from 'zod/v4';
import type { VisitQuestionAnswered } from '../../api/responses/curation.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { KINDS, MEMBERSHIPS } from '../../db/membership.js';
import { createError, notFound, Refusal } from '../../middleware/errorHandler.js';
import type { idParamSchema, visitQuestionAnswerBodySchema } from '../../types/index.js';
import { answeredSourceId, resolveExperienceScope } from './experienceScope.js';
import type { AnswerRefusal } from './lifecycleController.js';
import { refuseOnMembership } from './membershipWriter.js';
import { visitQuestionOpenSql } from './reviewQueuePredicates.js';
import { answerStandingWithin } from './standingController.js';
import { ASKS_THE_END } from '../../services/sync/visit/visitSuggestions.js';

type VisitAnswer = z.output<typeof visitQuestionAnswerBodySchema>;

/** What each decision records on the question. */
const ANSWER_OF = { keep: 'kept', refuse: 'refused', gone: 'gone', stands: 'stands' } as const;

/**
 * The 400 for an answer to another question than the one asked: `gone` and
 * `stands` answer a gone question alone, `keep` and `refuse` every other.
 */
function answerMisfit(asksTheEnd: boolean, decision: VisitAnswer['decision']): AnswerRefusal | null {
  if (asksTheEnd === (decision === 'gone' || decision === 'stands')) return null;
  return {
    status: 400,
    error: asksTheEnd ? 'This asks whether the place is gone. Answer it on its card, with the year it went if you know it'
      : 'This asks whether to keep the place or refuse it',
  };
}

/**
 * The why an answer's log entry keeps. The question asked whether there is
 * anything to see, so a refusal's is that there is not; a gone or standing
 * answer's is the one the curator chose.
 */
function loggedReason(answer: (typeof ANSWER_OF)[keyof typeof ANSWER_OF], reasonCode: VisitAnswer['reasonCode']) {
  if (answer === 'refused') return { reasonCode: 'not-worth-a-visit' as const };
  return reasonCode ? { reasonCode } : {};
}

export async function answerVisitQuestion(
  { params: { id: experienceId }, body, caller }: {
    params: z.output<typeof idParamSchema>; body: VisitAnswer; caller: Express.User;
  },
): Promise<VisitQuestionAnswered> {
  // The answered membership's source decides the scope, as every answer about one kind does (#1264);
  // whether a place is gone is the place's, scoped as the standing card's answer is.
  const ofThePlace = body.decision === 'gone' || body.decision === 'stands';
  const sourceId = await answeredSourceId(experienceId, ofThePlace ? undefined : body.membershipId, 'named');
  if (sourceId === null) throw notFound('Experience not found');
  const { permitted, logRegionId } = await resolveExperienceScope(caller.id, caller.role, experienceId, sourceId);
  if (!permitted) throw createError('You do not have curator permissions for this experience', 403);

  const outcome = await answerVisitQuestionUnderLock(experienceId, caller.id, logRegionId, body);
  if (outcome.refusal) {
    const { status, ...refusal } = outcome.refusal;
    throw new Refusal(status, refusal);
  }
  return outcome.result!;
}

/**
 * The answer under the place's lock: the question re-read with its open rule,
 * the membership writer's refusal for `refuse`, the answer on the question,
 * and one row of the curation log.
 */
export async function answerVisitQuestionUnderLock(
  experienceId: number,
  userId: number,
  logRegionId: number | null,
  { decision, membershipId, note, until, ending, reasonCode }: VisitAnswer,
): Promise<{ result?: VisitQuestionAnswered; refusal?: AnswerRefusal }> {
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
    // In a statement after the lock's, so the row read is the one the lock holds (`db/locks.ts`).
    const read = await client.query<{
      membership_id: number; kind: string; kind_id: number; reading: string; confidence: string; witnesses: string[];
      curated_fields: string[] | null;
    }>(
      `SELECT m.id AS membership_id, kd.name AS kind, m.kind_id, q.reading, q.confidence, q.witnesses, m.curated_fields
         FROM experience_visit_questions q
         JOIN ${MEMBERSHIPS} m ON m.id = q.membership_id
         JOIN experiences e ON e.id = m.experience_id
         JOIN ${KINDS} kd ON kd.id = m.kind_id
        WHERE m.experience_id = $2 AND ${visitQuestionOpenSql('q', 'm', 'e')}
          AND (q.membership_id = $1 OR q.reading = $3)
        ORDER BY m.id`,
      [membershipId, experienceId, ASKS_THE_END],
    );
    const question = read.rows.find((row) => row.membership_id === membershipId);
    if (!question) {
      return await refuse({ status: 409, error: 'This question is no longer open — reload to see where it stands' });
    }
    const asksTheEnd = question.reading === ASKS_THE_END;
    const misfit = answerMisfit(asksTheEnd, decision);
    if (misfit) return await refuse(misfit);

    const answer = ANSWER_OF[decision];
    if (answer === 'refused') {
      // Pinned, so no run puts it back, and in the kept-out list where one click does.
      const curated = [...new Set([...(question.curated_fields ?? []), 'admission'])];
      await refuseOnMembership(client, locked.lock, membershipId, 'nothing-to-see', curated);
    }
    if (answer === 'gone') {
      const standing = await answerStandingWithin(client, locked.lock, locked.row.gone, userId, logRegionId, {
        answer: 'gone', until, ending, reasonCode: reasonCode!, note, expected: { gone: false },
      });
      if ('refusal' in standing) return await refuse(standing.refusal);
    }
    // A gone question is the place's: its answer answers each kind's.
    const answered = asksTheEnd ? read.rows.filter((row) => row.reading === ASKS_THE_END) : [question];
    await client.query(
      `UPDATE experience_visit_questions SET answer = $2, answered_by = $3, answered_at = NOW()
        WHERE membership_id = ANY($1::int[]) AND answer IS NULL`,
      [answered.map((row) => row.membership_id), answer, userId],
    );
    for (const row of answered) {
      await logCurationAct(client, {
        experienceId, curatorId: userId, action: 'visit_question_answered', regionId: logRegionId,
        membership: { id: row.membership_id, kindId: row.kind_id },
        ...loggedReason(answer, reasonCode),
        details: {
          kind: row.kind, answer, reading: row.reading,
          confidence: Number(row.confidence), witnesses: row.witnesses, note: note ?? null,
        },
      });
    }
    await client.query('COMMIT');
    return {
      result: { experienceId, membershipId, answer, admission: answer === 'refused' ? 'refused' : 'admitted' },
    };
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}
