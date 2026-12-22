/**
 * A curator's answer to pairs of near places with similar names (#1249,
 * ADR-0046 decisions 2 to 4). POST /api/experiences/:id/merge-proposals
 *
 * A pair is a proposal by place and name, never a fact (ADR-0046 decision
 * 2): the curator says what the two are. The card asks about a group of near
 * places at once (#2829) and sends an answer for each of its pairs. *One
 * place* runs the merge the catalogue's join runs for a shared item
 * (`mergePlaces`, ADR-0086), the higher id folded into the lower; the merge is
 * undone from the history like any other. *Two places* keeps the pair apart and never
 * proposed again (decision 4). *Part of* makes the place named a part of the
 * other and merges nothing (decision 6, #2125): the curator's word is a record
 * of the Curators source in the whole, as the card's own *Add a part* writes
 * it (`setCuratorPartRecord`), held to the same rules (`addRefusal`,
 * `serialRefusal`) and to the caller's scope over both places, since it
 * changes both. Each answer is one act of the curation log on the pair's
 * anchor (`pairAnchorSql`), beside the merged row the merge itself writes,
 * even where the merge folded it.
 *
 * Each pair is its own act, behind an advisory lock on the pair: the merge
 * owns its transaction (ADR-0086) and a pair it refuses — both places in one
 * kind, one already merged — is reported with why while the other pairs
 * stand; two curators answering one pair at once serialise, and the second
 * reads it as answered and writes nothing. Each pair is scoped on its own, by
 * the sources of its two places and the regions of its own place, as it was
 * when each pair had a card of its own: a curator the card admits through one
 * pair may not answer another outside their sources or their regions.
 */

import type { PoolClient } from 'pg';
import type { z } from 'zod/v4';
import type { MergeProposalsAnswered } from '../../api/responses/curation.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { holdPairingShared, lockTwoExperiences, type LockedExperience } from '../../db/experienceWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { MEMBERSHIPS } from '../../db/membership.js';
import { createError, notFound, Refusal } from '../../middleware/errorHandler.js';
import type { answerMergeProposalsBodySchema, idParamSchema } from '../../types/index.js';
import { resolveExperienceScope } from './experienceScope.js';
import { answerMergeProposal, type MergeProposalAnswer } from './mergeProposalAnswers.js';
import { wholeAnswerRefusal } from './mergeAnswerRefusals.js';
import { mergePlaces } from './placeMerge.js';
import { setCuratorPartRecord, withdrawCuratorPartRecord } from './membershipWriter.js';
import { addRefusal, holdPartWords, readPair, serialRefusal } from './partRecordController.js';
import {
  mergeProposalOpenSql, pairAnchorSql, pairMembershipSql, pairOnCardSql, pairOtherSql,
} from './reviewQueuePredicates.js';
import { SAME_GROUP } from '../../db/placeWholes.js';
import { placeInSentence } from '@tyr/shared/commemorates';

/**
 * One pair and the answer the curator gives it; `partId` names the part for
 * `part_of`, `withPartId` the whole's part for `one_with_part` (#2126).
 */
export interface PairAnswer {
  proposalId: number;
  answer: MergeProposalAnswer;
  partId?: number;
  withPartId?: number;
}

interface Refused {
  proposalId: number;
  error: string;
}

const RELOAD = ' — reload to see where it stands';

/**
 * An open pair, as it stands:
 * `anchor_id` is the place its history row is written on (`pairAnchorSql`),
 * `other_id` the other, and a pair one item proposes (`shared_item`, #2126)
 * has the kind's place as its anchor and the place made of parts as the
 * other. `one_a` and `one_b` are the places *one place* makes one: the pair's
 * own, or, where this answer already folded one of them into another place,
 * that place (`Folded`).
 */
interface OpenPair {
  id: number;
  place_a: number;
  place_b: number;
  anchor_id: number;
  anchor_name: string;
  other_id: number;
  other_name: string;
  shared_item: boolean;
  one_a: number;
  one_b: number;
}

/**
 * The places this answer folded, each with the place it went into at last
 * (#2829). A group answered *all one place* folds its places one pair at a
 * time, and a pair one of whose places already went into another is made one
 * with that place: a place whose only pair was with the one folded is not
 * left out.
 */
type Folded = ReadonlyMap<number, number>;

/**
 * The pair, read on `client` so the read sits behind the pair's advisory lock:
 * open, each place this answer folded read as the place it went into
 * (`folded`), which only *one place* passes.
 */
async function openPair(client: PoolClient, proposalId: number, folded: Folded): Promise<OpenPair | null> {
  const result = await client.query<OpenPair>(
    `WITH went(folded_id, into_id) AS (SELECT * FROM unnest($2::int[], $3::int[]))
     SELECT p.id, p.place_a, p.place_b, anchor.id AS anchor_id, anchor.name AS anchor_name,
            other.id AS other_id, other.name AS other_name,
            p.found_by = 'shared_item' AS shared_item,
            a.id AS one_a, b.id AS one_b
       FROM experience_merge_proposals p
       JOIN experiences anchor ON anchor.id = ${pairAnchorSql('p')}
       JOIN experiences other ON other.id = ${pairOtherSql('p')}
       JOIN experiences a ON a.id = COALESCE((SELECT into_id FROM went WHERE folded_id = p.place_a), p.place_a)
       JOIN experiences b ON b.id = COALESCE((SELECT into_id FROM went WHERE folded_id = p.place_b), p.place_b)
      WHERE p.id = $1 AND ${mergeProposalOpenSql('p', 'a', 'b')}`,
    [proposalId, [...folded.keys()], [...folded.values()]],
  );
  return result.rows[0] ?? null;
}

/**
 * The open pairs asked with the place (`pairOnCardSql`): its group's, and the
 * pairs one item proposes that it is the kind's place of. Read once, before
 * anything is written, since a merge an answer runs closes pairs of the group
 * on the way.
 */
async function pairsOnCard(placeId: number): Promise<Set<number>> {
  const result = await pool.query<{ id: number }>(
    `SELECT p.id FROM experience_merge_proposals p
       JOIN experiences a ON a.id = p.place_a
       JOIN experiences b ON b.id = p.place_b
      WHERE ${pairOnCardSql('p', '$1')} AND ${mergeProposalOpenSql('p', 'a', 'b')}`,
    [placeId],
  );
  return new Set(result.rows.map(row => row.id));
}

/** The part of a pair answered *part of*, `partId`, made one of the other: `makePart` with the pair's locks. */
function makePairPart(
  client: PoolClient, pair: OpenPair, locks: { a: LockedExperience; b: LockedExperience }, partId: number, caller: Answerer,
): ReturnType<typeof makePart> {
  const part = partId === pair.place_a ? locks.a : locks.b;
  const whole = partId === pair.place_a ? locks.b : locks.a;
  return makePart(client, whole, part, caller);
}

/** The whole's part a pair answered *the same place as one of its parts* names (#2126). */
interface WithPart {
  id: number;
  name: string;
}

/** The history's row of an answer: the pair, the other place, and what the answer made or named. */
function answeredDetails(
  pair: OpenPair, answer: MergeProposalAnswer,
  made: { partId: number | null; mergeId: number | null; recordId: number | null; withPart: WithPart | null },
): Record<string, unknown> {
  const { partId, mergeId, recordId, withPart } = made;
  return {
    proposalId: pair.id, placeName: pair.anchor_name, otherId: pair.other_id, otherName: pair.other_name, answer,
    ...(partId === null ? {} : { partId }), ...(mergeId === null ? {} : { mergeId }),
    ...(recordId === null ? {} : { recordId }),
    ...(pair.shared_item ? { foundBy: 'shared_item' } : {}),
    ...(withPart === null ? {} : { withPartId: withPart.id, withPartName: withPart.name }),
  };
}

/**
 * Record one answer under both places' locks, with its log row: the pair is
 * read again under the lock, so one answered meanwhile is refused with
 * nothing written. `mergeId` is the merge *one place* or *the same place as
 * one of its parts* ran before this, and `withPart` the part the latter named.
 */
async function recordAnswer(
  pair: OpenPair, caller: Answerer, logRegionId: number | null, answer: PairAnswer, mergeId: number | null,
  withPart: WithPart | null,
): Promise<Refused | null> {
  const partId = answer.answer === 'part_of' ? answer.partId ?? null : null;
  if (partId !== null) {
    const refused = await partScopeRefusal(pair, caller, partId);
    if (refused) return refused;
  }
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    // The pairing key first, shared: a drain's batch and this write never overlap (`PAIRING_LOCK`).
    await holdPairingShared(client);
    const locked = await lockTwoExperiences(client, pair.place_a, pair.place_b);
    if (!locked) {
      unusable = await rollbackQuietly(client);
      return { proposalId: pair.id, error: `One of the two places is gone${RELOAD}` };
    }
    const locks = { a: locked.get(pair.place_a)!.lock, b: locked.get(pair.place_b)!.lock };
    if (partId !== null && [...locked.values()].some(place => place.mergedInto !== null)) {
      unusable = await rollbackQuietly(client);
      return { proposalId: pair.id, error: `One of the two places was merged meanwhile${RELOAD}` };
    }
    const made = partId === null ? { recordId: null } : await makePairPart(client, pair, locks, partId, caller);
    if ('error' in made) {
      unusable = await rollbackQuietly(client);
      return { proposalId: pair.id, error: made.error };
    }
    const { recordId } = made;
    const written = await answerMergeProposal(
      client, locks, caller.id, pair.id, answer.answer, { partId, withPartId: withPart?.id ?? null, mergeId },
    );
    if (!written) {
      unusable = await rollbackQuietly(client);
      return { proposalId: pair.id, error: `This pair was answered already${RELOAD}` };
    }
    await logCurationAct(client, {
      experienceId: pair.anchor_id, curatorId: caller.id, action: 'merge_proposal_answered', regionId: logRegionId,
      details: answeredDetails(pair, answer.answer, { partId, mergeId, recordId, withPart }),
    });
    await client.query('COMMIT');
    return null;
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}

/**
 * Who answers: the curator, and their role where the answer may be *part of*,
 * which is held to the caller's scope over both places. The review queue's
 * batch answers one place or two, never part of, and names no role.
 */
interface Answerer {
  id: number;
  role: Express.User['role'] | null;
}

/**
 * Why the caller may not make one place of the pair a part of the other, or
 * null: *part of* changes both places, so the caller's scope reaches each as
 * a place, as the card's *Add a part* asks (`partRecordController.ts`).
 */
async function partScopeRefusal(pair: OpenPair, caller: Answerer, partId: number): Promise<Refused | null> {
  if (caller.role === null) return { proposalId: pair.id, error: 'Answer part of on the place\'s card' };
  const wholeId = partId === pair.place_a ? pair.place_b : pair.place_a;
  const [whole, part] = await Promise.all([
    resolveExperienceScope(caller.id, caller.role, wholeId, 'place'),
    resolveExperienceScope(caller.id, caller.role, partId, 'place'),
  ]);
  if (whole.permitted && part.permitted) return null;
  return { proposalId: pair.id, error: 'Part of changes both places, and you do not curate both' };
}

/**
 * Make `part` a part of `whole` on the curator's word, inside the answer's
 * transaction and under both places' locks: the key curators' words take in
 * turn and the region keys the relation's refresh reaches, then the pair read
 * and held to the rules the card's *Add a part* holds it to (`addRefusal`,
 * and `serialRefusal` once written, the write undone with the answer), the
 * place's first part made knowingly, since the curator answered *part of*.
 * A pair standing already writes nothing; a part the curator kept out of the
 * whole is put back. Answers the record written, or why not.
 */
async function makePart(
  client: PoolClient, whole: LockedExperience, part: LockedExperience, caller: Answerer,
): Promise<{ recordId: number | null } | { error: string }> {
  await holdPartWords(client);
  await client.query('SELECT lock_place_regions(ARRAY[$1::int, $2::int])', [whole.id, part.id]);
  const state = await readPair(client, whole.id, part.id, { id: caller.id, role: caller.role! });
  if (state.standing) return { recordId: null };
  const refusal = addRefusal(state);
  if (refusal) return { error: refusal.error };
  let recordId: number | null = null;
  if (state.curator === 'refused' && state.other_claims > 0) await withdrawCuratorPartRecord(client, whole, part);
  else recordId = await setCuratorPartRecord(client, whole, part, 'admitted', caller.id);
  // Written, the shape has followed the parts: a first part that made a merged place serial is undone.
  const madeSerial = await serialRefusal(client, whole.id, state, true);
  return madeSerial ? { error: madeSerial.error } : { recordId };
}

/**
 * The order the answers are written in: the ones that keep both places
 * first, *one place* last. A merge closes every other pair of the place it
 * folds, so a *two places* written after it would find its pair gone: Dzordzor's
 * village is kept apart from its chapel before the chapel's two records are
 * made one.
 */
const WRITE_ORDER: Record<MergeProposalAnswer, number> = { two: 0, part_of: 1, one_with_part: 2, one: 3 };

/** The place `id` went into through this answer's merges, or itself. */
function wentInto(folded: Folded, id: number): number {
  return folded.get(id) ?? id;
}

/** Record a merge this answer ran: the place folded, and every place that went into it, now go into its survivor. */
function recordFold(folded: Map<number, number>, merge: { foldedId: number; survivorId: number }): void {
  for (const [place, into] of folded) if (into === merge.foldedId) folded.set(place, merge.survivorId);
  folded.set(merge.foldedId, wentInto(folded, merge.survivorId));
}

/**
 * The pairs a caller may answer, each with the region its history row names
 * (`mergeProposalsScope`).
 */
export type AdmittedPairs = Pick<ReadonlyMap<number, number | null>, 'has' | 'get'>;

/**
 * Answer the named pairs asked with the place (`pairsOnCard`), each on its
 * own: *one place* merges first (the merge's own transaction and locks,
 * ADR-0086 decision 6) and records the answer with the merge's id once it
 * stands; the other answers are recorded alone. The keeping answers are
 * written first (`WRITE_ORDER`). A *one place* whose two places an earlier
 * merge of the same answer already made one writes nothing, and its pair
 * asks nothing more. A pair the merge refuses, one answered meanwhile, or one
 * the caller is not `admitted` to, is reported and the rest go on; an answer
 * that makes a place both one with another and made of parts, or two parts of
 * one whole one place, is refused whole, before anything is written
 * (`wholeAnswerRefusal`, `mergeAnswerRefusals.ts`).
 *
 * Every pair named is held behind its advisory lock from the first write to
 * the last, on one connection: two curators answering one pair at once
 * serialise, the second reading it as answered, and the near-places drain
 * leaves a held pair alone (`writeProposals`), so a pair whose place an
 * earlier merge of this answer folded is still there to answer. The keys are
 * taken in id order, so two answers naming the same pairs never wait on each
 * other in a ring.
 */
export async function answerMergeProposalsOneByOne(
  anchorId: number, caller: Answerer, answers: readonly PairAnswer[], admitted: AdmittedPairs,
): Promise<MergeProposalsAnswered> {
  const outcome: MergeProposalsAnswered = { experienceId: anchorId, merged: [], two: 0, partOf: 0, refused: [] };
  const onCard = await pairsOnCard(anchorId);
  const contradiction = await wholeAnswerRefusal(answers.filter(answer => onCard.has(answer.proposalId)));
  if (contradiction) {
    outcome.refused = answers.map(answer => ({ proposalId: answer.proposalId, error: contradiction }));
    return outcome;
  }
  const folded = new Map<number, number>();
  const inOrder = [...answers].sort((x, y) => WRITE_ORDER[x.answer] - WRITE_ORDER[y.answer]);
  const keys = [...new Set(answers.map(answer => answer.proposalId))].sort((x, y) => x - y).map(id => `merge_proposal:${id}`);
  const client = await pool.connect();
  try {
    for (const key of keys) await client.query('SELECT pg_advisory_lock(hashtext($1))', [key]);
    for (const answer of inOrder) await answerInTurn(client, caller, answer, { onCard, admitted, folded }, outcome);
  } finally {
    // A connection that could not let its keys go is closed, never pooled still holding them.
    const held = await client.query('SELECT pg_advisory_unlock_all()').then(() => undefined, (error: unknown) => error);
    client.release(held instanceof Error ? held : undefined);
  }
  // Said in the order the answers were given, whatever order they were written in.
  const given = answers.map(answer => answer.proposalId);
  outcome.refused.sort((x, y) => given.indexOf(x.proposalId) - given.indexOf(y.proposalId));
  return outcome;
}

/** One answer of a request, behind the keys the request holds, its outcome added to `outcome`. */
async function answerInTurn(
  client: PoolClient, caller: Answerer, answer: PairAnswer,
  { onCard, admitted, folded }: { onCard: ReadonlySet<number>; admitted: AdmittedPairs; folded: Map<number, number> },
  outcome: MergeProposalsAnswered,
): Promise<void> {
  if (!onCard.has(answer.proposalId)) {
    outcome.refused.push({ proposalId: answer.proposalId, error: `A pair is not one of this card's, or was answered already${RELOAD}` });
    return;
  }
  if (!admitted.has(answer.proposalId)) {
    outcome.refused.push({ proposalId: answer.proposalId, error: 'Neither place of this pair is in a source or a region you curate' });
    return;
  }
  const done = await answerLockedPair(client, caller, admitted.get(answer.proposalId) ?? null, answer, folded);
  if ('refused' in done) {
    outcome.refused.push(done.refused);
    return;
  }
  if ('alreadyOne' in done) return;
  if (done.merge !== null) {
    recordFold(folded, done.merge);
    // A merge that committed is reported as one whatever happened after it.
    outcome.merged.push({ proposalId: answer.proposalId, mergeId: done.merge.mergeId });
    if (done.unrecorded) {
      outcome.refused.push({ proposalId: answer.proposalId, error: `Merged, but the answer could not be recorded: ${done.unrecorded}` });
    }
  } else if (answer.answer === 'two') outcome.two += 1;
  else outcome.partOf += 1;
}

/** A merge an answer ran, and which place went into which. */
interface RanMerge {
  mergeId: number;
  foldedId: number;
  survivorId: number;
}

/**
 * What one pair's act came to: a refusal with nothing written; the merge it
 * ran (null for *two* and *part of*) and, where the record failed after a
 * merge stood, why; or nothing to do, its two places one already.
 */
type PairOutcome = { refused: Refused } | { merge: RanMerge | null; unrecorded?: string } | { alreadyOne: true };

/**
 * What the answer is refused for, or what it names: a *part of* names one of
 * the two places. A pair one item proposes (#2126) asks more of it, and any
 * other pair answers null: *a part of it* names the kind's place as the part, since the
 * place made of parts is never a part of it; *the same place as one of its
 * parts* names one of its parts, read here with its name
 * for the history. That answer belongs to such a pair alone.
 */
async function answerRefusal(
  client: PoolClient, pair: OpenPair, answer: PairAnswer,
): Promise<{ error: string } | { withPart: WithPart | null } | null> {
  if (answer.answer === 'part_of' && answer.partId !== pair.place_a && answer.partId !== pair.place_b) {
    return { error: 'The part named is neither place of the pair' };
  }
  if (!pair.shared_item) {
    return answer.answer === 'one_with_part' ? { error: 'Only a place and a place made of parts that share an item have parts to name' } : null;
  }
  if (answer.answer === 'part_of' && answer.partId !== pair.anchor_id) {
    return { error: `${placeInSentence(pair.other_name, 'start')} is made of parts and is a part of nothing here` };
  }
  if (answer.answer !== 'one_with_part') return { withPart: null };
  const part = await client.query<WithPart>(
    `SELECT pp.id, pp.name FROM experience_parts x JOIN experiences pp ON pp.id = x.part_id
      WHERE x.whole_id = $1 AND x.part_id = $2 AND pp.merged_into_id IS NULL`,
    [pair.other_id, answer.withPartId],
  );
  return part.rows[0] ? { withPart: part.rows[0] } : { error: `The part named is not a part of ${placeInSentence(pair.other_name)}${RELOAD}` };
}

/**
 * The merge an answer runs, or null: *one place* folds the higher id into the
 * lower (ADR-0086 decision 2), of the two places or of the places this
 * answer already folded them into (`one_a`, `one_b`); *the same group* folds the kind's place into
 * the place made of parts, which stays whichever id is lower (ADR-0218
 * decision 14), under a merge its reason tells apart; *the same place as one
 * of its parts* folds the higher of the kind's place and the part into the
 * lower, as ADR-0100 decision 4 has a part merged.
 */
function mergeOfAnswer(
  pair: OpenPair, answer: PairAnswer, withPart: WithPart | null,
): Pick<Parameters<typeof mergePlaces>[0], 'survivorId' | 'foldedId' | 'reason'> | null {
  if (answer.answer === 'one' && pair.shared_item) return { survivorId: pair.other_id, foldedId: pair.anchor_id, reason: SAME_GROUP };
  if (answer.answer === 'one') {
    return { survivorId: Math.min(pair.one_a, pair.one_b), foldedId: Math.max(pair.one_a, pair.one_b), reason: 'curator' };
  }
  if (answer.answer === 'one_with_part' && withPart) {
    return {
      survivorId: Math.min(pair.anchor_id, withPart.id), foldedId: Math.max(pair.anchor_id, withPart.id), reason: 'curator',
    };
  }
  return null;
}

/** The act itself, behind the pair's lock: the merge where the answer runs one, then the record. */
async function answerLockedPair(
  client: PoolClient, caller: Answerer, logRegionId: number | null, answer: PairAnswer, folded: Folded,
): Promise<PairOutcome> {
  const pair = await openPair(client, answer.proposalId, answer.answer === 'one' ? folded : new Map());
  if (!pair) {
    return { refused: { proposalId: answer.proposalId, error: `A pair is not one of this card's, or was answered already${RELOAD}` } };
  }
  if (answer.answer === 'one' && pair.one_a === pair.one_b) return { alreadyOne: true };
  const asked = await answerRefusal(client, pair, answer);
  if (asked && 'error' in asked) return { refused: { proposalId: pair.id, error: asked.error } };
  const withPart = asked?.withPart ?? null;
  let ran: RanMerge | null = null;
  const merge = mergeOfAnswer(pair, answer, withPart);
  if (merge) {
    const merged = await mergePlaces({ ...merge, mergedBy: caller.id, detail: { proposalId: pair.id } });
    if (merged.refusal) return { refused: { proposalId: pair.id, error: merged.refusal.error } };
    ran = { mergeId: merged.result!.mergeId, foldedId: merge.foldedId, survivorId: merge.survivorId };
  }
  return recordAfterMerge(pair, caller, logRegionId, answer, ran, withPart);
}

/**
 * The answer's record, after the merge it ran if any. A merge that committed
 * stands whatever the record does after it: the history has its row and the
 * undo, so it is reported as merged, and a record that could not be written —
 * the pair's row gone meanwhile, a failure in the write — travels beside it as
 * a note rather than turning a merge that happened into a refusal that says
 * nothing did.
 */
async function recordAfterMerge(
  pair: OpenPair, caller: Answerer, logRegionId: number | null, answer: PairAnswer, ran: RanMerge | null, withPart: WithPart | null,
): Promise<PairOutcome> {
  const mergeId = ran?.mergeId ?? null;
  try {
    const refused = await recordAnswer(pair, caller, logRegionId, answer, mergeId, withPart);
    if (!refused) return { merge: ran };
    if (mergeId === null) return { refused };
    console.warn('[Merge proposals] Pair %d merged as merge %d, but the answer was not recorded: %s', pair.id, mergeId, refused.error);
    return { merge: ran, unrecorded: refused.error };
  } catch (error) {
    if (mergeId === null) throw error;
    console.warn('[Merge proposals] Pair %d merged as merge %d, but recording the answer failed:', pair.id, mergeId, error);
    return { merge: ran, unrecorded: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * The open near pairs asked with a place, its group's (`pairOnCardSql`), for the batch answer
 * (`reviewAnswerDispatch.ts`): the exact ones — one and the same name within
 * fifty metres, which a batch accept makes one place — or all of them, which
 * a batch reject keeps apart. A pair one item proposed (#2126) is answered on
 * the card alone, since its *two* says the two are unrelated, which "two
 * places" does not.
 */
export async function openPairs(anchorId: number, only: 'exact' | 'all'): Promise<number[]> {
  const result = await pool.query<{ id: number }>(
    `SELECT p.id
       FROM experience_merge_proposals p
       JOIN experiences a ON a.id = ${pairAnchorSql('p')}
       JOIN experiences b ON b.id = ${pairOtherSql('p')}
      WHERE ${pairOnCardSql('p', '$1')} AND ${mergeProposalOpenSql('p', 'a', 'b')}
        AND p.found_by <> 'shared_item' AND ($2::boolean OR p.exact)
      ORDER BY p.id`,
    [anchorId, only === 'all'],
  );
  return result.rows.map(row => row.id);
}

/**
 * Whether this caller may answer a place's pairs at all, the region the audit
 * row names, and which of its pairs they may answer: a pair by a curator of a
 * source of either of its places, in scope at the pair's own place
 * (`pairAnchorSql`), each pair as it was when it had a card of its own, and
 * as the queue lists the group (`mergeProposalsKeysSql`). A group's card
 * (#2829) admits no one through one pair to another outside their sources or
 * their regions. With no pair open, the place as a whole. Read before
 * anything is written, so an earlier merge of the same answer, which moves
 * the memberships of the place it folds, moves no pair out of scope. The
 * card's endpoint and the batch answer (`reviewAnswerController.ts`) both ask
 * this, never the membership a client names. `permitted: false` where there
 * is no such place.
 */
export async function mergeProposalsScope(
  userId: number, userRole: Express.User['role'], anchorId: number,
): Promise<{ permitted: boolean; logRegionId: number | null; found: boolean; pairs: Map<number, number | null> }> {
  const pairs = new Map<number, number | null>();
  const result = await pool.query<{ found: boolean; id: number | null; place_id: number | null; source_ids: number[] | null }>(
    `SELECT TRUE AS found, p.id, p.place_id, p.source_ids
       FROM experiences e
       LEFT JOIN LATERAL (
         SELECT p.id, ${pairAnchorSql('p')} AS place_id,
                (SELECT array_agg(DISTINCT m.source_id ORDER BY m.source_id) FROM ${MEMBERSHIPS} m
                  WHERE ${pairMembershipSql('p', 'm')}) AS source_ids
           FROM experience_merge_proposals p
           JOIN experiences a ON a.id = ${pairAnchorSql('p')}
           JOIN experiences b ON b.id = ${pairOtherSql('p')}
          WHERE ${pairOnCardSql('p', 'e.id')} AND ${mergeProposalOpenSql('p', 'a', 'b')}
       ) p ON TRUE
      WHERE e.id = $1
      ORDER BY p.id`,
    [anchorId],
  );
  if (result.rows.length === 0) return { permitted: false, logRegionId: null, found: false, pairs };
  const resolved = new Map<string, Promise<{ permitted: boolean; logRegionId: number | null }>>();
  const scopeAt = (placeId: number, sourceId: number | 'place') => {
    const key = `${placeId}:${sourceId}`;
    if (!resolved.has(key)) resolved.set(key, resolveExperienceScope(userId, userRole, placeId, sourceId));
    return resolved.get(key)!;
  };
  for (const row of result.rows) {
    if (row.id === null || row.place_id === null) continue;
    for (const sourceId of row.source_ids?.length ? row.source_ids : ['place' as const]) {
      const scope = await scopeAt(row.place_id, sourceId);
      if (!scope.permitted) continue;
      pairs.set(row.id, scope.logRegionId);
      break;
    }
  }
  if (result.rows.every(row => row.id === null)) {
    const scope = await scopeAt(anchorId, 'place');
    return { permitted: scope.permitted, logRegionId: scope.logRegionId, found: true, pairs };
  }
  const [first] = pairs.values();
  return { permitted: pairs.size > 0, logRegionId: first ?? null, found: true, pairs };
}

/** The card's answer: one place, two places or one part of the other, per pair, each in the scope of its own place and sources. */
export async function answerMergeProposals(
  { params: { id }, body, caller }: {
    params: z.output<typeof idParamSchema>; body: z.output<typeof answerMergeProposalsBodySchema>; caller: Express.User;
  },
): Promise<MergeProposalsAnswered> {
  const { permitted, found, pairs } = await mergeProposalsScope(caller.id, caller.role, id);
  if (!found) throw notFound('Experience not found');
  if (!permitted) throw createError('You do not have curator permissions for this experience', 403);
  const outcome = await answerMergeProposalsOneByOne(id, { id: caller.id, role: caller.role }, body.answers, pairs);
  // Every pair refused and none written is the request refused, with the first reason.
  if (outcome.merged.length === 0 && outcome.two === 0 && outcome.partOf === 0 && outcome.refused.length > 0) {
    throw new Refusal(409, { error: outcome.refused[0].error, refused: outcome.refused });
  }
  return outcome;
}
