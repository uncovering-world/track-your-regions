/**
 * A curator's no to one place lying within another (#2125, ADR-0232 decision
 * 6). POST /api/experiences/:id/lies-within/:outerId/refuse
 *
 * What lies within what is derived from geometry (`refresh_lies_within()`),
 * and geometry is sometimes wrong on the ground: a point inside a temple
 * complex's outline that stands outside its walls. The no is one of the
 * pair's answers, *two places* on the question of lying within (ADR-0225
 * decision 22), so the pass never derives the pair again until a curator
 * takes the answer back from the history, as any *two places* is
 * (`mergeProposalTakeBackController.ts`). The pair is derived again at once,
 * in the same transaction, so the card the curator stands on no longer says
 * it.
 *
 * Scoped to both places: the no changes the inner place's card and the outer
 * one's list, so the caller's scope reaches each as a place (`notWithinScope`,
 * which the card's read asks too, so it offers the no only where it would be
 * taken, #2842). The act is one row of the lower id's history, where the
 * history's take-back finds the pair.
 */

import type { z } from 'zod/v4';
import type { LiesWithinRefused } from '../../api/responses/curation.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { holdPairingShared, lockTwoExperiences } from '../../db/experienceWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { createError, notFound, Refusal } from '../../middleware/errorHandler.js';
import type { liesWithinParamsSchema } from '../../types/index.js';
import { resolveExperienceScope } from './experienceScope.js';
import { refuseLiesWithin } from './mergeProposalAnswers.js';
import { placeInSentence } from '@tyr/shared/commemorates';

const RELOAD = ' Reload the card to see where it stands.';

/** The caller's scope over a place, as `resolveExperienceScope` answers it. */
type Scope = Awaited<ReturnType<typeof resolveExperienceScope>>;

/**
 * Whether the caller may say the place `innerId` is not within `outerId`, and
 * the scope over each: the no changes both places, so the caller's scope
 * reaches each as a place.
 */
export async function notWithinScope(
  caller: Pick<Express.User, 'id' | 'role'>, innerId: number, outerId: number,
): Promise<{ permitted: boolean; inner: Scope; outer: Scope }> {
  const [inner, outer] = await Promise.all([innerId, outerId].map(place =>
    resolveExperienceScope(caller.id, caller.role, place, 'place')));
  return { permitted: inner.permitted && outer.permitted, inner, outer };
}

export async function refuseLiesWithinAnswer(
  { params: { id: innerId, outerId }, caller }: { params: z.output<typeof liesWithinParamsSchema>; caller: Express.User },
): Promise<LiesWithinRefused> {
  if (innerId === outerId) throw notFound('Place not found');
  const found = await pool.query<{ id: number; name: string }>(
    'SELECT id, name FROM experiences WHERE id = ANY($1::int[])', [[innerId, outerId]],
  );
  if (found.rows.length < 2) throw notFound('Place not found');
  const scope = await notWithinScope(caller, innerId, outerId);
  if (!scope.permitted) {
    throw createError('Saying a place is not within another changes both places, and you do not curate both', 403);
  }
  const placeA = Math.min(innerId, outerId);
  const logRegionId = (innerId === placeA ? scope.inner : scope.outer).logRegionId;

  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    // The pairing key first, shared: a drain's batch and this write never overlap (`PAIRING_LOCK`).
    await holdPairingShared(client);
    const refuse = async (status: number, error: string): Promise<never> => {
      unusable = await rollbackQuietly(client);
      throw new Refusal(status, { error });
    };
    const locked = await lockTwoExperiences(client, innerId, outerId);
    if (!locked) return await refuse(404, `One of the two places is gone.${RELOAD}`);
    const inner = locked.get(innerId)!;
    const outer = locked.get(outerId)!;
    if (inner.mergedInto !== null || outer.mergedInto !== null) {
      return await refuse(409, `One of the two places has been merged into another.${RELOAD}`);
    }
    const standing = await client.query(
      'SELECT 1 FROM experience_lies_within WHERE inner_id = $1 AND outer_id = $2', [innerId, outerId],
    );
    const names = new Map(found.rows.map(row => [row.id, row.name]));
    if (standing.rowCount === 0) {
      return await refuse(409, `${placeInSentence(names.get(innerId)!, 'start')} is not within ${placeInSentence(names.get(outerId)!)} now.${RELOAD}`);
    }
    const refused = await refuseLiesWithin(client, { inner: inner.lock, outer: outer.lock }, caller.id);
    if (refused === null) return await refuse(409, `This pair is answered already.${RELOAD}`);
    const proposalId = refused.id;
    await client.query('SELECT refresh_lies_within(ARRAY[$1::int, $2::int])', [innerId, outerId]);
    const placeB = Math.max(innerId, outerId);
    await logCurationAct(client, {
      experienceId: placeA, curatorId: caller.id, action: 'merge_proposal_answered', regionId: logRegionId,
      details: {
        proposalId, otherId: placeB, otherName: names.get(placeB), answer: 'two', foundBy: 'within', innerId, outerId,
        // The two places on the names this no replaced, which a take-back gives back.
        replaced: refused.replaced,
      },
    });
    await client.query('COMMIT');
    return { proposalId, innerId, outerId };
  } catch (error) {
    if (!(error instanceof Refusal)) unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}
