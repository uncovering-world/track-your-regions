/**
 * The catalogue's answer to a pair of near places Jev is sure are two places
 * (#3370, ADR-0291): an open pair a near rule found by its names is answered
 * *two places* without a curator when all of these hold.
 * - Jev's judgement kept for the pair as it stands is *two* at `SURE_READING`
 *   or more, by a model and to the question version the rule was measured on,
 *   and the two stand as far apart as the pair says: a pair whose place was
 *   moved keeps the old distance until it is paired again.
 * - Neither place's own outline holds the other's pin: Saint Isaac's Cathedral
 *   stands 153 m from Saint Isaac's Square's pin, inside the square.
 * - The two stand `SURE_OTHER_DISTANCE_M` or more apart; or one alone is in
 *   Squares & streets and drawn there, and the other's ground stands
 *   `CLEAR_OF_DRAWING_M` or more from the drawing. A church on its own square
 *   is the commonest pair of the queue, and its distance to the square's pin
 *   says nothing of whether it stands on the square.
 * - Nothing on its card speaks for one place: not *exact*, not drawn with one
 *   outline, no Wikidata item on both, and no question of an item's or a
 *   statement's, which Jev is not asked.
 * - No curator has answered it or taken an answer back (`curatorHadPairSql`).
 * *One place* and *part of the other* stay a curator's, whatever Jev reads.
 *
 * Measured on the development catalogue on 2026-12-22: of the 379 open pairs
 * Jev had read, 110 were *two* at 0.9 or more, and each of those was read by
 * hand. None was one place entered twice; five were a place standing on, over
 * or in the other, and the two clauses leave all five to a curator.
 *
 * The answer goes through the pair's one writer under both places' locks
 * (`answerMergeProposal`), where the rule is asked again, and is taken back
 * from the history as any *two places*.
 */

import type { PoolClient } from 'pg';
import { SQUARES_KIND_ID } from '@tyr/shared/placeTypes';
import { pool, rollbackQuietly } from '../../db/index.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { holdPairingShared, lockTwoExperiences } from '../../db/experienceWriter.js';
import { MEMBERSHIPS, membershipAdmittedSql } from '../../db/membership.js';
import { hasPinSql } from '../../db/readerPredicates.js';
import { jevConfigured } from '../../services/jev/jevClient.js';
import { shareAnItemSql } from '../../services/sync/componentPairs.js';
import { SURE_READING } from './candidateReading.js';
import type { Queryable } from './exactCandidates.js';
import { ON_JEVS_READING, answerMergeProposal, curatorHadPairSql } from './mergeProposalAnswers.js';
import { PAIR_QUESTION_VERSION, pairReadingSql } from './mergeProposalSuggestions.js';
import { mergeProposalOpenSql } from './reviewQueuePredicates.js';
import { SURE_OTHER_DISTANCE_M } from './sureReadings.js';

/**
 * How far from a square's or a street's drawing the other place's ground must
 * stand: the Gros Horloge spans the Rue du Gros-Horloge, and San Gregorio
 * Armeno stands 9 m from the street of its name.
 */
export const CLEAR_OF_DRAWING_M = 5;

/**
 * The models the rule was measured on: jev-1.16.0, whose every *two places* at
 * the line was read by hand on #3370. Another model's stays a suggestion until
 * the line is measured on its answers.
 */
export const MEASURED_PAIR_MODELS: readonly string[] = ['jev-1.16.0'];

/** The near-pair question version the rule was measured on (`PAIR_QUESTION_VERSION`). */
export const MEASURED_PAIR_QUESTION = 1;

/** The own outline of the place `outer` holds the pin of the place `inner`. */
const outlineHoldsPinSql = (outer: string, inner: string): string =>
  `COALESCE(ST_Covers(${outer}.boundary, ${inner}.pin), false)`;

/** The place `e` is in Squares & streets, by a record the kind admits. */
const inSquaresSql = (e: string): string => `EXISTS (SELECT 1 FROM ${MEMBERSHIPS} sq
        WHERE sq.experience_id = ${e}.id AND sq.kind_id = ${SQUARES_KIND_ID} AND ${membershipAdmittedSql('sq')})`;

/**
 * The place `square` alone of the two is in Squares & streets and has an
 * outline or a line of its own, and all of the ground of `other`, its pin,
 * its outline and its line, stands `CLEAR_OF_DRAWING_M` or more from it.
 */
const clearOfDrawingSql = (square: string, other: string): string => `(
      ${inSquaresSql(square)} AND NOT ${inSquaresSql(other)}
      AND COALESCE(${square}.boundary, ${square}.path) IS NOT NULL AND ${hasPinSql(other)}
      AND NOT EXISTS (SELECT 1 FROM unnest(ARRAY[${square}.boundary, ${square}.path]) AS drawn(geom),
                                    unnest(ARRAY[${other}.pin, ${other}.boundary, ${other}.path]) AS ground(geom)
                       WHERE ST_Distance(drawn.geom::geography, ground.geom::geography) < ${CLEAR_OF_DRAWING_M}))`;

/** A pair the rule answers: its places, and for the history the other's name and how sure Jev is. */
interface SurePair {
  id: number;
  placeA: number;
  placeB: number;
  otherName: string;
  confidence: number;
}

/** The open pairs the rule answers *two places*, or the one named, where it does. */
export async function surePairs(proposalId?: number, db: Queryable = pool): Promise<SurePair[]> {
  const result = await db.query<SurePair>(
    `WITH read AS MATERIALIZED (
       SELECT p.id, ${pairReadingSql('p', 'a', 'b')} AS reading
         FROM experience_merge_proposals p
         JOIN experiences a ON a.id = p.place_a
         JOIN experiences b ON b.id = p.place_b
        WHERE ($1::int IS NULL OR p.id = $1) AND ${mergeProposalOpenSql('p', 'a', 'b')}
          AND p.taken_back_at IS NULL AND p.found_by IN ('similar', 'words') AND NOT p.exact)
     SELECT p.id, p.place_a AS "placeA", p.place_b AS "placeB", b.name AS "otherName",
            (read.reading->>'confidence')::float AS confidence
       FROM read
       JOIN experience_merge_proposals p ON p.id = read.id
       JOIN experiences a ON a.id = p.place_a
       JOIN experiences b ON b.id = p.place_b
      WHERE read.reading->>'judgement' = 'two' AND (read.reading->>'confidence')::float >= $2
        AND read.reading->>'model' = ANY($3::text[])
        AND p.distance_m = round(ST_Distance(a.pin::geography, b.pin::geography))
        AND NOT ${curatorHadPairSql('p')} AND NOT ${shareAnItemSql('p.place_a', 'p.place_b')}
        AND NOT ${outlineHoldsPinSql('a', 'b')} AND NOT ${outlineHoldsPinSql('b', 'a')}
        AND (p.distance_m >= $4 OR ${clearOfDrawingSql('a', 'b')} OR ${clearOfDrawingSql('b', 'a')})
      ORDER BY p.id`,
    [proposalId ?? null, SURE_READING, MEASURED_PAIR_MODELS, SURE_OTHER_DISTANCE_M],
  );
  return result.rows;
}

/**
 * What a pass answered, and the pairs it left for the next pass: the ones a
 * Cancel kept it from, and the ones a curator was answering at that moment. A
 * pair the rule no longer takes under the locks is in neither.
 */
export interface PairAnswers {
  answered: number;
  left: number;
}

/**
 * Answer *two places* every open near pair the rule takes (`surePairs`), one
 * transaction a pair, naming no curator, until the run is cancelled. A pair a
 * curator is answering at that moment, or that the rule no longer takes under
 * the locks, is left. Nothing on a deployment without Jev, or while the
 * question is worded otherwise than the one the rule was measured on.
 */
export async function answerSurePairs(run: { isCancelled: () => boolean }): Promise<PairAnswers> {
  // Without Jev the deployment records nothing on its readings, stored ones included.
  if (!jevConfigured() || PAIR_QUESTION_VERSION !== MEASURED_PAIR_QUESTION) return { answered: 0, left: 0 };
  const pairs = await surePairs();
  const came: Record<PairOutcome, number> = { answered: 0, busy: 0, gone: 0 };
  let reached = 0;
  for (const pair of pairs) {
    if (run.isCancelled()) break;
    came[await answerUnderLocks(pair)] += 1;
    reached += 1;
  }
  return { answered: came.answered, left: came.busy + pairs.length - reached };
}

/** One pair in a pass: answered, held by a curator answering it, or no longer the rule's. */
type PairOutcome = 'answered' | 'busy' | 'gone';

/** One pair answered under both places' locks, with its history row; any other outcome leaves it as it stood. */
async function answerUnderLocks(pair: SurePair): Promise<PairOutcome> {
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    const outcome = await answerPair(client, pair);
    await client.query(outcome === 'answered' ? 'COMMIT' : 'ROLLBACK');
    return outcome;
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}

/**
 * The answer itself, inside the caller's transaction. The locks in the order a
 * take-back takes them: the pair's own key, which a curator answering it holds
 * (`answerMergeProposalsOneByOne`) and which is not waited for, then the
 * pairing key, shared, then the two places.
 */
async function answerPair(client: PoolClient, pair: SurePair): Promise<PairOutcome> {
  const free = await client.query<{ free: boolean }>(
    'SELECT pg_try_advisory_xact_lock(hashtext($1)) AS free', [`merge_proposal:${pair.id}`],
  );
  if (!free.rows[0].free) return 'busy';
  await holdPairingShared(client);
  const locked = await lockTwoExperiences(client, pair.placeA, pair.placeB);
  if (!locked) return 'gone';
  const [still] = await surePairs(pair.id, client);
  if (!still) return 'gone';
  const locks = { a: locked.get(still.placeA)!.lock, b: locked.get(still.placeB)!.lock };
  const written = await answerMergeProposal(client, locks, null, still.id, 'two', { partId: null, withPartId: null, mergeId: null });
  if (!written) return 'gone';
  await logCurationAct(client, {
    experienceId: still.placeA, curatorId: null, action: 'merge_proposal_answered',
    details: { proposalId: still.id, otherId: still.placeB, otherName: still.otherName, answer: 'two', catalogue: ON_JEVS_READING, confidence: still.confidence },
  });
  return 'answered';
}
