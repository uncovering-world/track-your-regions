/**
 * Answering many review rows at once (#852).
 *
 * The review feed (ADR-0051) answers one question at a time, which was right
 * for a queue of a few dozen and is unworkable for what a first run of a gated
 * source produces: the first live run of the Places of worship source put
 * 1 078 arrivals into the feed, every one wanting the same answer. This is
 * the one route a selection is answered through — a page of rows at most,
 * one answer for all of them.
 *
 * Its shape is `publishWaitingController.ts`'s, the batch precedent: **each
 * object is its own act** — its own scope check, its own lock, its own audit
 * row, its own outcome — so one object refusing mid-batch neither abandons
 * the rest nor disappears silently. Nothing here decides what an answer does;
 * `reviewAnswerDispatch.ts` is that table, and every arm of it calls the
 * writer the single-row card calls.
 *
 * Rate-limited (`authenticatedLimiter`) on the criterion `docs/tech/
 * rate-limiting.md` § 5 states: a request is expensive to the system whoever
 * sends it. A hundred publishes, and five of the writers it dispatches to
 * re-place the object after their commit — a publish that released a deferred
 * withdrawal, an overriding admission verdict that released one, an accepted
 * source coordinate, a verdict on a withdrawn point (once per point), and a
 * turned-down point that counts toward no region any more.
 */

import { randomUUID } from 'node:crypto';
import type { z } from 'zod/v4';
import type { ReviewAnswerResult } from '../../api/responses/reviewQueue.js';
import { pool } from '../../db/index.js';
import type { reviewAnswerBodySchema } from '../../types/index.js';
import { answeredSourceId, resolveEverySourceScope, resolveExperienceScope } from './experienceScope.js';
import { componentItemsScope } from './componentItemController.js';
import { mergeProposalsScope, type AdmittedPairs } from './mergeProposalController.js';
import { pairAfterCommit } from '../../services/sync/pairingAfterCommit.js';
import {
  answerRow, type AnswerRow,
} from './reviewAnswerDispatch.js';

// The most rows one request answers — the queue's own page maximum, 100 — is
// bound where it is enforced, `reviewAnswerBodySchema` in `types/index.ts`;
// the client's `REVIEW_ANSWER_ROWS_MAX` mirrors it, and `docs/tech/experiences.md`
// names it beside the route.

/** The rows whose writer picks a membership when none is named, and how. */
const ANSWERING_MEMBERSHIP: Record<string, 'waiting' | 'refused'> = { waiting: 'waiting', refused: 'refused' };

/**
 * The scope a row is answered in: its membership's source, the place as a whole,
 * every source of the place, or — for a site's candidate component items
 * (#1272) — a source that places such a point, or for a pair of near places
 * (#1249) a source of either place, never the membership the client names,
 * since the card's endpoint and the queue scope it that way.
 */
async function scopeOfRow(
  userId: number, userRole: Parameters<typeof resolveExperienceScope>[1],
  row: { id: number; kind: string; membershipId: number | null },
): Promise<{ permitted: boolean; logRegionId: number | null; sourceIds?: number[]; pairs?: AdmittedPairs }> {
  if (row.kind === 'sources') return resolveEverySourceScope(userId, userRole, row.id);
  if (row.kind === 'component-items') return componentItemsScope(userId, userRole, row.id);
  if (row.kind === 'merge-proposals') return mergeProposalsScope(userId, userRole, row.id);
  // The membership the row's writer answers: the named one, or for a waiting or
  // refused row the one its arm picks unnamed (`reviewAnswerDispatch.ts`); a row
  // naming none of the others is the place's as a whole.
  const prefer = ANSWERING_MEMBERSHIP[row.kind] ?? 'named';
  const sourceId = await answeredSourceId(row.id, row.membershipId, prefer);
  if (sourceId === null) return { permitted: false, logRegionId: null };
  return resolveExperienceScope(userId, userRole, row.id, sourceId);
}

/**
 * Answer a selection of review rows with one answer.
 * POST /api/experiences/review/answer
 * Body: { rows: [{ kind, id, runId }], answer: 'accept' | 'reject' | 'lost', reasonCode?, note? }
 *
 * A row named twice is answered once. A row whose object is gone is refused
 * by name rather than 404ing the batch: the list the curator selected from
 * was drawn a moment ago, and one deleted object is one line in the report.
 */
export async function answerReviewRows(
  { body: { rows, answer, reasonCode, note }, caller }: {
    body: z.output<typeof reviewAnswerBodySchema>; caller: Express.User;
  },
): Promise<ReviewAnswerResult> {
  const userId = caller.id;
  const userRole = caller.role;

  const distinct = dedupe(rows);
  // One answer over a selection of many is one batch: each of its acts names it (#863).
  const batchId = distinct.length > 1 ? randomUUID() : undefined;
  const found = await pool.query(
    `SELECT id, name FROM experiences WHERE id = ANY($1::int[])`,
    [distinct.map(r => r.id)],
  );
  const objects = new Map<number, { name: string }>(
    found.rows.map(r => [r.id as number, { name: r.name as string }]));

  const result: ReviewAnswerResult = {
    answer, answered: [], refused: [], outOfScope: 0, placementFailed: [],
  };

  for (const row of distinct) {
    const object = objects.get(row.id);
    if (!object) {
      result.refused.push({ kind: row.kind, id: row.id, name: `#${row.id}`, error: 'Experience not found' });
      continue;
    }
    // Everything this iteration can fail at is inside the try, the scope read
    // included: `resolveExperienceScope` throwing must land in `refused` and
    // not in a 500 that abandons the rest, exactly as `publishWaiting` reasons.
    try {
      // A row naming a membership is scoped by that membership's source (#1264);
      // a choice between two sources' views by every source of the place (#1246).
      const { permitted, logRegionId, sourceIds, pairs } = await scopeOfRow(userId, userRole, row);
      if (!permitted) {
        result.outOfScope += 1;
        continue;
      }
      const outcome = await answerRow(
        {
          experienceId: row.id, userId, logRegionId, runId: row.runId, membershipId: row.membershipId,
          scopedSourceIds: sourceIds, scopedPairs: pairs,
          batchId,
          reasonCode, note,
        },
        row.kind, answer);
      if ('refusal' in outcome) {
        result.refused.push({ kind: row.kind, id: row.id, name: object.name, error: outcome.refusal.error });
        continue;
      }
      result.answered.push({ kind: row.kind, id: row.id, name: object.name, answer, did: outcome.did });
      if (outcome.placement) {
        result.placementFailed.push({ id: row.id, name: object.name, ...outcome.placement });
      }
    } catch (error) {
      // A literal format string: a template literal here trips the
      // unsafe-formatstring rule, and the id belongs in the arguments anyway.
      console.error('[review-answer] %s %d failed:', row.kind, row.id, error);
      result.refused.push({
        kind: row.kind, id: row.id, name: object.name,
        error: 'The answer failed on the server — reload and try this one again',
      });
    }
  }
  // What the answers changed, paired again with near places once after the loop,
  // as `publishWaiting` does (#1950), off this request (#2719).
  pairAfterCommit();

  return result;
}

/** The rows once each, in the order first named — the order the report keeps. */
function dedupe(rows: z.output<typeof reviewAnswerBodySchema>['rows']): AnswerRow[] {
  const seen = new Set<string>();
  const distinct: AnswerRow[] = [];
  for (const row of rows) {
    // A place may be asked about once per membership (#1264), so the
    // membership is part of what makes a row this one.
    const key = `${row.kind}:${row.id}:${row.membershipId ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    distinct.push({ ...row, runId: row.runId ?? null, membershipId: row.membershipId ?? null });
  }
  return distinct;
}
