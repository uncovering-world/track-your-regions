/**
 * Standing by a curator's own value against the source's, on the record.
 *
 * The mirror of `acceptSourceController.ts`, and deliberately its own file: the two
 * answers to a conflict are opposite writes with nothing in common but the lock they
 * take. Accepting writes the source's value and releases the claim; refusing writes
 * nothing at all to the row, because the stored value has already won every run since
 * the disagreement began. What it writes is the *question* being closed.
 *
 * Until this existed, standing by your own edit was the absence of an action, so the
 * card came back after every sync — Aksum's arrived three times in two days with the
 * source proposing the identical text each time.
 */

import { changeFieldsSql } from '../../db/changeFields.js';
import type { z } from 'zod/v4';
import type { DeclineSourceResult } from '../../api/responses/curation.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { createError, notFound, Refusal } from '../../middleware/errorHandler.js';
import type { declineSourceBodySchema, idParamSchema } from '../../types/index.js';
import { resolveExperienceScope } from './experienceScope.js';
import { mayAnswerHeritage, openAnswerRefusal } from './heritageScope.js';
import { claimKeyFor } from '../../services/sync/changeSet.js';
import { conflictChangeOpenSql } from './reviewQueuePredicates.js';
import { MEMBERSHIPS } from '../../db/membership.js';
import { membershipClaimsBy } from './membershipWriter.js';
import { recordConflictRefusals } from './conflictDecisions.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { logCurationAct, membershipRead } from '../../db/curationLogWriter.js';
import type { CurationReasonCode } from '@tyr/shared/curationLog';

/**
 * Refuse the value a sync proposed for a field the curator had claimed.
 * POST /api/experiences/:id/decline-source
 * Body: { fields: string[], expectedSyncLogId: number }
 *
 * `expectedSyncLogId` is required for the same reason it is on accept-source, and the
 * cost of getting it wrong is the mirror image: accepting the wrong run writes a value
 * nobody read, refusing the wrong run *silences* a proposal nobody read. Both are
 * re-resolved under the write lock and refused rather than substituted.
 *
 * Every field is refusable, including the ones accept-source cannot write (`location`,
 * `metadata.*`). Refusing writes nothing to the row, so there is no such thing here as
 * a field the endpoint cannot answer for.
 */
export async function declineSourceValue(
  { params: { id: experienceId }, body: { fields, expectedSyncLogId, reasonCode }, caller }: {
    params: z.output<typeof idParamSchema>; body: z.output<typeof declineSourceBodySchema>; caller: Express.User;
  },
): Promise<DeclineSourceResult> {
  const userId = caller.id;
  const userRole = caller.role;

  const expResult = await pool.query(
    `SELECT id FROM experiences WHERE id = $1`,
    [experienceId],
  );
  if (expResult.rows.length === 0) {
    throw notFound('Experience not found');
  }

  // The place's fields, which every kind of it shows: the place as a whole.
  const { permitted, logRegionId } = await resolveExperienceScope(
    userId, userRole, experienceId, 'place',
  );
  if (!permitted) {
    throw createError('You do not have curator permissions for this experience', 403);
  }

  const outcome = await declineSourceUnderLock(
    experienceId, userId, logRegionId, fields, expectedSyncLogId, reasonCode,
  );
  if (outcome.refusal) {
    const { status, ...refusal } = outcome.refusal;
    throw new Refusal(status ?? 409, refusal);
  }
  return outcome.result!;
}

/**
 * The refusal under the lock — the half of `declineSourceValue` a batch
 * answer (#852) calls per row. `fields` is the fields the caller names, or
 * `'all'` for every field the proposal still holds open against a claim,
 * resolved under the same lock as the proposal.
 */
export async function declineSourceUnderLock(
  experienceId: number,
  userId: number,
  logRegionId: number | null,
  fields: string[] | 'all',
  expectedSyncLogId: number,
  reasonCode?: CurationReasonCode,
  /** Set when one answer declined the values of a selection of many (#863). */
  batchId?: string,
): Promise<{
  result?: DeclineSourceResult;
  refusal?: { status?: number; error: string; fromSyncLogId?: number };
}> {
  // A corrected World Heritage fact is the World Heritage membership's (#2648): the
  // caller's UNESCO scope, resolved before the transaction and applied to `open` under it.
  const heritageAllowed = await mayAnswerHeritage(experienceId, userId, fields);
  const outcome = await recordRefusals(experienceId, userId, logRegionId, fields, expectedSyncLogId, reasonCode, batchId, heritageAllowed);
  if (outcome.refusal) return { refusal: outcome.refusal };
  return { result: { experienceId, declined: outcome.declined, fromSyncLogId: outcome.fromSyncLogId } };
}

/**
 * Record what was refused, taking the value from the locked proposal.
 *
 * The value is never read from the request. A client naming what it refuses could
 * disagree with what the source is actually proposing — through a stale card, or a
 * value the caller composed — and the queue compares the stored refusal against the
 * live proposal by equality, so a refusal of a value nobody proposed would silence
 * nothing while looking like an answer.
 *
 * The claim is re-read under the lock for the reason accept-source re-reads it: a field
 * released while this request was in flight is not a conflict any more, and refusing on
 * behalf of a claim that is gone would suppress a card that should be showing.
 */
async function recordRefusals(
  experienceId: number,
  userId: number,
  logRegionId: number | null,
  fields: string[] | 'all',
  expectedSyncLogId: number,
  reasonCode: CurationReasonCode | undefined,
  batchId: string | undefined,
  heritageAllowed: boolean,
): Promise<{
  declined: string[];
  fromSyncLogId: number;
  refusal?: { status?: number; error: string; fromSyncLogId?: number };
}> {
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    const locked = await lockExperience<{ curated_fields: string[] | null }>(
      client, experienceId, 'curated_fields',
    );
    const placeClaims: string[] = locked?.row.curated_fields ?? [];

    // The same proposal the queue would show, withdrawal check included — a conflict a
    // later run stopped proposing is not one a curator can answer here either.
    // The proposing source's membership in its kind is what the answer is about.
    const proposal = await client.query(`
      SELECT ch.sync_log_id, l.source_id, ${changeFieldsSql('ch')} AS changed_fields, m.id AS membership_id, m.kind_id
      FROM experience_sync_changes ch
      JOIN experience_sync_logs l ON l.id = ch.sync_log_id
      JOIN experiences e ON e.id = ch.experience_id
      LEFT JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id AND m.source_id = l.source_id AND m.kind_id IS NOT NULL
      WHERE ch.experience_id = $1
        AND ${conflictChangeOpenSql('e', 'ch', 'l')}
      ORDER BY ch.id DESC
      LIMIT 1
    `, [experienceId]);

    // Awaited at every call site, as on accept-source: an un-awaited refusal settles the
    // try block while the ROLLBACK is still in flight, and `finally` releases the client
    // under it.
    const refuse = async (error: string, fromSyncLogId?: number, status?: number) => {
      unusable = await rollbackQuietly(client);
      return { declined: [], fromSyncLogId: fromSyncLogId ?? 0, refusal: { status, error, fromSyncLogId } };
    };

    // A place gone before the lock has no proposal either: the proposal joins it.
    if (!locked || proposal.rows.length === 0) {
      return await refuse('No source proposal on record for this experience');
    }
    const fromSyncLogId = proposal.rows[0].sync_log_id as number;
    if (fromSyncLogId !== expectedSyncLogId) {
      return await refuse('A newer run has proposed something else — reload to see it', fromSyncLogId);
    }
    // A claim on the type is the proposing source's membership's (ADR-0084), and
    // so is a claim on a World Heritage fact (#2648).
    const claimed = [
      ...placeClaims, ...await membershipClaimsBy(client, locked.lock, proposal.rows[0].source_id as number),
    ];

    const proposed = ((proposal.rows[0].changed_fields ?? []) as Array<{ field: string; new: unknown; curatedConflict?: boolean }>)
      .filter(f => f.curatedConflict && (fields === 'all' || fields.includes(f.field)));
    if (proposed.length === 0) {
      return await refuse('The requested fields carry no source proposal');
    }

    const open = proposed.filter(p => claimed.includes(claimKeyFor(p.field)));
    // A World Heritage fact still open here is answered only within UNESCO's scope (#2648).
    const refused = openAnswerRefusal(open.map(p => p.field), heritageAllowed);
    if (refused) return await refuse(refused.error, undefined, refused.status);

    // The standing answer, one row per field; the curation log below holds who
    // answered when, in the same transaction.
    await recordConflictRefusals(client, locked.lock, userId,
      open.map(p => ({ field: p.field, proposed: p.new })));

    await logCurationAct(client, {
      experienceId, curatorId: userId, action: 'declined_source', regionId: logRegionId,
      membership: membershipRead(proposal.rows[0]), reasonCode, batchId,
      details: { fields: open.map(p => ({ field: p.field, declined: p.new })) },
    });
    await client.query('COMMIT');
    return { declined: open.map(p => p.field), fromSyncLogId };
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}
