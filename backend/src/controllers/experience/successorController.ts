/**
 * A curator's word on what stands where a place stood (#3022, ADR-0351):
 * the Spire of Dublin where Nelson's Pillar stood, stated by hand, since no
 * source has to say it. POST and DELETE
 * /api/experiences/:id/replaced-by/:successorId, `:id` the place that stood.
 *
 * The word changes both cards, so the caller's scope reaches each place, and
 * each has to be one readers are shown: a card that named an unread place would
 * offer it before its curator did. The act is a row in both places' histories.
 * It moves no visit: the two are different places, and a traveller who saw one did not see the other.
 */

import type { z } from 'zod/v4';
import type { SuccessorAnswered } from '../../api/responses/curation.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { lockTwoExperiences } from '../../db/experienceWriter.js';
import { logCurationActs } from '../../db/curationLogWriter.js';
import { placeOrPartOfferedSql } from '../../db/readerPredicates.js';
import { removeSuccessor, stateSuccessor, type Replacement } from '../../db/relationWriter.js';
import { createError, notFound, Refusal } from '../../middleware/errorHandler.js';
import type { successorParamsSchema } from '../../types/index.js';
import { resolveExperienceScope } from './experienceScope.js';
import { placeInSentence } from '@tyr/shared/commemorates';

const RELOAD = ' Reload the card to see where it stands.';

interface Asked { params: z.output<typeof successorParamsSchema>; caller: Express.User }
interface Named { id: number; name: string }

/** The two places by id, and the region the caller's scope over each comes from. */
async function asked({ params: { id: goneId, successorId }, caller }: Asked) {
  if (goneId === successorId) throw createError('A place does not stand in its own stead', 400);
  const found = await pool.query<Named>(
    'SELECT id, name FROM experiences WHERE id = ANY($1::int[])', [[goneId, successorId]],
  );
  const gone = found.rows.find(row => row.id === goneId);
  const successor = found.rows.find(row => row.id === successorId);
  if (!gone || !successor) throw notFound('Place not found');
  const [ofGone, ofSuccessor] = await Promise.all([goneId, successorId].map(place =>
    resolveExperienceScope(caller.id, caller.role, place, 'place')));
  if (!ofGone.permitted || !ofSuccessor.permitted) {
    throw createError('What stands where a place stood is said on both places, and you do not curate both', 403);
  }
  return { gone, successor, regions: { gone: ofGone.logRegionId, successor: ofSuccessor.logRegionId } };
}

/** Write under both places' locks, and log it on both; `write` answers why it cannot, or whether the pair was a source's proposal. */
async function answer(
  request: Asked, action: 'successor_stated' | 'successor_removed',
  write: (client: Parameters<typeof stateSuccessor>[0], pair: Replacement, names: { gone: Named; successor: Named }) => Promise<string | { proposed: boolean }>,
): Promise<SuccessorAnswered> {
  const { gone, successor, regions } = await asked(request);
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    const refuse = async (status: number, error: string): Promise<never> => {
      unusable = await rollbackQuietly(client);
      throw new Refusal(status, { error });
    };
    const locked = await lockTwoExperiences(client, gone.id, successor.id);
    if (!locked) return await refuse(404, `One of the two places is gone.${RELOAD}`);
    const [first, second] = [locked.get(gone.id)!, locked.get(successor.id)!];
    if (first.mergedInto !== null || second.mergedInto !== null) {
      return await refuse(409, `One of the two places has been merged into another.${RELOAD}`);
    }
    const written = await write(client, { gone: first.lock, successor: second.lock }, { gone, successor });
    if (typeof written === 'string') return await refuse(409, written);
    const details = { goneId: gone.id, goneName: gone.name, successorId: successor.id, successorName: successor.name, ...written };
    await logCurationActs(client, [
      { experienceId: gone.id, curatorId: request.caller.id, action, regionId: regions.gone, details },
      { experienceId: successor.id, curatorId: request.caller.id, action, regionId: regions.successor, details },
    ]);
    await client.query('COMMIT');
    return { goneId: gone.id, successorId: successor.id };
  } catch (error) {
    if (!(error instanceof Refusal)) unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}

export function sayReplacedBy(request: Asked): Promise<SuccessorAnswered> {
  return answer(request, 'successor_stated', async (client, pair, { gone, successor }) => {
    const { rows: [unread] } = await client.query<Named>(
      `SELECT e.id, e.name FROM experiences e WHERE e.id = ANY($1::int[]) AND NOT ${placeOrPartOfferedSql('e')} ORDER BY e.id LIMIT 1`,
      [[gone.id, successor.id]],
    );
    if (unread) return `${placeInSentence(unread.name, 'start')} is not shown to readers yet. Publish it first.`;
    const reverse = await client.query(
      `SELECT 1 FROM experience_relations WHERE from_id = $1 AND to_id = $2 AND relation = 'replaced_by' AND state = 'standing'`,
      [successor.id, gone.id],
    );
    if ((reverse.rowCount ?? 0) > 0) {
      return `The card says the opposite: ${placeInSentence(gone.name)} stands where ${placeInSentence(successor.name)} stood. Remove that first.`;
    }
    const waiting = await client.query(
      `SELECT 1 FROM experience_relations WHERE from_id = $1 AND to_id = $2 AND relation = 'replaced_by' AND state = 'proposed'`,
      [gone.id, successor.id],
    );
    return await stateSuccessor(client, pair, request.caller.id)
      ? { proposed: (waiting.rowCount ?? 0) > 0 } : `Both cards say so already.${RELOAD}`;
  });
}

export function takeReplacedByOff(request: Asked): Promise<SuccessorAnswered> {
  return answer(request, 'successor_removed', async (client, pair) => {
    const was = await removeSuccessor(client, pair, request.caller.id);
    return was === null ? `The cards no longer say so.${RELOAD}` : { proposed: was === 'proposed' };
  });
}
