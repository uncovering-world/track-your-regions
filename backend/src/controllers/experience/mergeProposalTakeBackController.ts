/**
 * A curator taking back a near pair's *part of* or *two places* (#1991).
 * POST /api/experiences/:id/merge-proposals/:proposalId/take-back
 *
 * The answer may be the pass's, read off Wikidata's statement that one
 * place's item is part of the other's (ADR-0150) or off the World Heritage
 * list's two components of one site (ADR-0272), the catalogue's *two places*
 * on a reading Jev was sure of (ADR-0291), or a curator's. Either way
 * the take-back opens the pair again, so it is back on the review queue, and
 * marks it, so the catalogue never answers it a second time: a curator who said
 * no to the catalogue's answer is not overruled by the next drain.
 * *One place* is not taken back here: its merge is undone from the history,
 * which opens the pair with it (`reopenMergedPair`). A *part of* takes the
 * part out with it (#2125): the record the answer stands on is withdrawn, the
 * statement's for the pass's answer and the curator's admission for a
 * curator's, so the part leaves the whole unless another record claims it;
 * since that changes both places, the caller's scope reaches each as a place,
 * as the answer's did.
 *
 * Behind the pair's advisory lock, as an answer is (`answerMergeProposalsOneByOne`), then
 * both places' locks; scoped by the sources of both places' memberships, as
 * the answer was, falling back to the place as a whole where neither has one.
 */

import type { PoolClient } from 'pg';
import type { z } from 'zod/v4';
import type { MergeProposalTakenBack } from '../../api/responses/curation.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { holdPairingShared, lockTwoExperiences, type LockedExperience } from '../../db/experienceWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { CURATOR_SOURCE_ID, MEMBERSHIPS } from '../../db/membership.js';
import { createError, notFound, Refusal } from '../../middleware/errorHandler.js';
import type { mergeProposalParamsSchema } from '../../types/index.js';
import { resolveExperienceScope } from './experienceScope.js';
import { catalogueWordSql, takeBackMergeProposal, type TakenBackPair } from './mergeProposalAnswers.js';
import { withdrawCuratorPartRecord } from './membershipWriter.js';
import { withdrawStatementPartRecord } from '../../services/sync/statementPartWriter.js';
import { holdPartWords } from './partRecordController.js';

/** The answered pair as the request finds it, with the sources of both places' memberships. */
interface AnsweredPair {
  id: number;
  place_a: number;
  place_b: number;
  answer: string | null;
  part_id: number | null;
  found_by: string;
  other_id: number;
  other_name: string;
  source_ids: number[] | null;
}

const RELOAD = ' — reload the history to see where it stands';

export async function takeBackMergeProposalAnswer(
  { params: { id, proposalId }, caller }: { params: z.output<typeof mergeProposalParamsSchema>; caller: Express.User },
): Promise<MergeProposalTakenBack> {
  // Taken back from the place its answer was logged on: the card's anchor
  // (`pairAnchorSql`), which for a pair one item proposed follows the shape
  // and moves when a curator pins the serial object an area, so either of
  // its places is read rather than today's anchor.
  const found = await pool.query<AnsweredPair>(
    `SELECT p.id, p.place_a, p.place_b, p.answer, p.part_id, p.found_by, b.id AS other_id, b.name AS other_name,
            (SELECT array_agg(DISTINCT m.source_id) FROM ${MEMBERSHIPS} m
              WHERE m.experience_id IN (p.place_a, p.place_b)) AS source_ids
       FROM experience_merge_proposals p
       JOIN experiences b ON b.id = CASE WHEN p.place_a = $2 THEN p.place_b ELSE p.place_a END
      WHERE p.id = $1 AND ($2 = p.place_a OR (p.found_by = 'shared_item' AND $2 = p.place_b))`,
    [proposalId, id],
  );
  const pair = found.rows[0];
  if (!pair) throw notFound('Pair not found');
  const logRegionId = await takeBackScope(pair, caller, id);

  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    const refuse = async (status: number, error: string): Promise<never> => {
      unusable = await rollbackQuietly(client);
      throw new Refusal(status, { error });
    };
    // The pair's own lock first, as an answer takes it: a take-back and an
    // answer of one pair serialise rather than one overwriting the other.
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`merge_proposal:${pair.id}`]);
    // Then the pairing key, shared, before the objects and any mark: a drain's
    // batch and the take-back never overlap (`PAIRING_LOCK`). After the pair's
    // key, which an answer holds across two transactions and the drain never
    // waits on, so a take-back never holds the pairing key while it waits.
    await holdPairingShared(client);
    const locked = await lockTwoExperiences(client, pair.place_a, pair.place_b);
    if (!locked) return await refuse(404, `One of the two places is gone${RELOAD}`);
    const locks = { a: locked.get(pair.place_a)!.lock, b: locked.get(pair.place_b)!.lock };
    // The keys a part's record takes, after the objects and before any row.
    await holdPartWords(client);
    await client.query('SELECT lock_place_regions(ARRAY[$1::int, $2::int])', [pair.place_a, pair.place_b]);
    const taken = await takeBackMergeProposal(client, locks, pair.id, { answer: pair.answer, foundBy: pair.found_by });
    if (!taken) {
      return await refuse(409, `This pair is not answered part of or two places — a merge is undone from its own row${RELOAD}`);
    }
    await undoWhatItMade(client, pair, locks, taken);
    await logCurationAct(client, {
      experienceId: id, curatorId: caller.id, action: 'merge_proposal_taken_back', regionId: logRegionId,
      details: takenBackDetails(pair, taken, taken.catalogue ? await catalogueWord(client, pair.id) : null),
    });
    await client.query('COMMIT');
    return { proposalId: pair.id, answer: taken.answer, partId: taken.partId, catalogue: taken.catalogue };
  } catch (error) {
    if (!(error instanceof Refusal)) unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}

/**
 * The caller's scope for taking the pair back, answering the region the log
 * row names: the sources of both places' memberships, as the answer was, or
 * the place where neither has one; and, for a *part of* or a no to lying
 * within, which change both places' cards (#2125), the scope of each place.
 */
async function takeBackScope(pair: AnsweredPair, caller: Express.User, id: number): Promise<number | null> {
  let logRegionId: number | null = null;
  let permitted = false;
  for (const sourceId of pair.source_ids?.length ? pair.source_ids : ['place' as const]) {
    const scope = await resolveExperienceScope(caller.id, caller.role, id, sourceId);
    if (scope.permitted) { ({ permitted, logRegionId } = scope); break; }
  }
  if (!permitted) throw createError('You do not have curator permissions for this experience', 403);
  const within = pair.answer === 'two' && pair.found_by === 'within';
  if ((pair.answer === 'part_of' && pair.part_id !== null) || within) {
    const both = await Promise.all([pair.place_a, pair.place_b].map(place =>
      resolveExperienceScope(caller.id, caller.role, place, 'place')));
    if (!both.every(scope => scope.permitted)) {
      throw createError(`Taking back ${within ? 'not within' : 'part of'} changes both places, and you do not curate both`, 403);
    }
  }
  return logRegionId;
}

/**
 * Undo what the answer made: a *part of* takes its part out; and the pair,
 * open again or given back the answer a no replaced, is derived again at
 * once, since an open pair lies within nothing and a taken-back no or part
 * keeps the two apart no longer.
 */
async function undoWhatItMade(
  client: PoolClient, pair: AnsweredPair, locks: { a: LockedExperience; b: LockedExperience }, taken: TakenBackPair,
): Promise<void> {
  if (taken.answer === 'part_of' && taken.partId !== null) {
    const part = taken.partId === pair.place_a ? locks.a : locks.b;
    const whole = taken.partId === pair.place_a ? locks.b : locks.a;
    await takePartOut(client, whole, part, taken.catalogue, pair.id);
  }
  await client.query('SELECT refresh_lies_within(ARRAY[$1::int, $2::int])', [pair.place_a, pair.place_b]);
}

/** What the catalogue answered the pair from, as its history row named it (`catalogueWordSql`). */
async function catalogueWord(client: PoolClient, proposalId: number): Promise<string | null> {
  const said = await client.query<{ word: string | null }>(
    `SELECT ${catalogueWordSql('p')} AS word FROM experience_merge_proposals p WHERE p.id = $1`, [proposalId],
  );
  return said.rows[0]?.word ?? null;
}

/**
 * The take-back's log row: the pair and the answer taken back, as the answer's
 * row named them. `word` is what the catalogue's *two places* was from, the
 * World Heritage list or Jev's reading; its *part of* is Wikidata's alone, and
 * an answer whose part's record stood already left no row that says so.
 */
function takenBackDetails(pair: AnsweredPair, taken: TakenBackPair, word: string | null): Record<string, unknown> {
  const from = taken.answer === 'part_of' ? 'wikidata' : word;
  return {
    proposalId: pair.id, otherId: pair.other_id, otherName: pair.other_name, answer: taken.answer,
    ...(taken.foundBy === 'shared_item' ? { foundBy: 'shared_item' } : {}),
    ...(taken.partId === null ? {} : { partId: taken.partId }),
    ...(taken.catalogue && from !== null ? { catalogue: from } : {}),
    ...(taken.foundBy === 'within' ? { foundBy: 'within', innerId: taken.innerId, outerId: taken.outerId } : {}),
  };
}

/**
 * Withdraw the record a *part of* stood on: the statement's, for the pass's
 * answer; for a curator's, the admission the answer wrote, as its history row
 * names it (`recordId`), and never one the answer found standing, written by
 * *Add part*, nor a curator's refusal, which is the curator's own word on the
 * pair. A refusal the answer replaced is not given back: the curator refuses
 * the part again from its card.
 */
async function takePartOut(
  client: PoolClient, whole: LockedExperience, part: LockedExperience,
  catalogue: boolean, proposalId: number,
): Promise<void> {
  if (catalogue) {
    await withdrawStatementPartRecord(client, whole, part);
    return;
  }
  const word = await client.query<{ admission: string }>(
    `SELECT r.admission FROM ${MEMBERSHIPS} r
      WHERE r.source_id = ${CURATOR_SOURCE_ID} AND r.whole_id = $1 AND r.experience_id = $2
        AND r.id = (SELECT (l.details->>'recordId')::int FROM experience_curation_log l
                     WHERE l.action = 'merge_proposal_answered' AND (l.details->>'proposalId')::int = $3
                       AND l.details->>'answer' = 'part_of'
                     ORDER BY l.id DESC LIMIT 1)`,
    [whole.id, part.id, proposalId],
  );
  if (word.rows[0]?.admission === 'admitted') await withdrawCuratorPartRecord(client, whole, part);
}
